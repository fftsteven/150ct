// ChatGPT / Codex plugin package (plugins/chatgpt/150ct): the ZIP uploaded to the ChatGPT plugin directory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { mockRedis } from "./mock-redis.js";

globalThis.__MOCK_REDIS = mockRedis();
const { handle } = await import("../core/handler.js");

const ROOT = "plugins/chatgpt/150ct/";
const read = (p) => readFile(new URL("../" + p, import.meta.url), "utf8");
const exists = (p) => access(new URL("../" + p, import.meta.url)).then(() => true, () => false);
const plugin = JSON.parse(await read(ROOT + ".codex-plugin/plugin.json"));
const skill = await read(ROOT + "skills/group-planner/SKILL.md");

test("manifest fields and limits", async () => {
  const i = plugin.interface;
  assert.match(plugin.name, /^[a-z0-9-]+$/);
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.ok(i.displayName.length <= 30);
  assert.ok(i.shortDescription.length <= 30);
  assert.ok(i.longDescription.length <= 4000);
  assert.ok(i.defaultPrompt.length <= 3 && i.defaultPrompt.every((p) => p.length <= 128));
  for (const k of ["websiteURL", "privacyPolicyURL", "termsOfServiceURL", "supportURL"]) assert.match(i[k], /^https:\/\/150ct\.com/);
  for (const p of [plugin.skills, plugin.mcpServers, i.logo, i.composerIcon]) {
    assert.match(p, /^\.\//);
    assert.ok(await exists(ROOT + p.slice(2)), p);
  }
  const text = JSON.stringify(plugin);
  assert.ok(!/[–—]/.test(text));
});

test("MCP config points at the live server", async () => {
  const mcp = JSON.parse(await read(ROOT + ".mcp.json"));
  const server = JSON.parse(await read("server.json"));
  assert.deepEqual(mcp.mcpServers["150ct"], { type: "http", url: server.remotes[0].url });
});

test("skill frontmatter and every MCP tool covered", async () => {
  const fm = skill.match(/^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/);
  assert.ok(fm);
  assert.equal(fm[1], "group-planner");
  assert.ok(fm[2].length <= 1024 && !/[<>]/.test(fm[2]));
  assert.ok(!/[–—]/.test(skill));
  const r = await handle(new Request("http://x/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  }));
  const tools = (await r.json()).result.tools;
  for (const t of tools) {
    assert.ok(skill.includes("`" + t.name + "`"), `${t.name} missing from SKILL.md`);
    // Plugin review reads these straight from the server: all three must be explicit booleans.
    for (const h of ["readOnlyHint", "destructiveHint", "openWorldHint"]) assert.equal(typeof t.annotations[h], "boolean", `${t.name} ${h}`);
  }
  // Only tools the server really has.
  for (const [, name] of skill.matchAll(/`((?:create|compare|cups)_[a-z_]+)`/g)) assert.ok(tools.some((t) => t.name === name), name);
});
