import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mockRedis } from "./mock-redis.js";

globalThis.__MOCK_REDIS = mockRedis();
const { handle } = await import("../core/handler.js");

const read = (p) => readFile(new URL("../" + p, import.meta.url), "utf8");
const skill = await read("plugins/150ct/skills/group-planner/SKILL.md");

test("plugin and marketplace manifests", async () => {
  const market = JSON.parse(await read(".claude-plugin/marketplace.json"));
  const plugin = JSON.parse(await read("plugins/150ct/.claude-plugin/plugin.json"));
  const mcp = JSON.parse(await read("plugins/150ct/.mcp.json"));
  const server = JSON.parse(await read("server.json"));
  assert.equal(market.plugins[0].source, "./plugins/150ct");
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(market.plugins[0].version, plugin.version);
  assert.equal(mcp.mcpServers["150ct"].url, server.remotes[0].url);
});

test("skill frontmatter", () => {
  const fm = skill.match(/^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/);
  assert.ok(fm, "frontmatter");
  assert.equal(fm[1], "group-planner");
  assert.ok(fm[2].length <= 1024 && !/[<>]/.test(fm[2]));
});

test("skill covers every MCP tool", async () => {
  const r = await handle(new Request("http://x/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  }));
  const tools = (await r.json()).result.tools.map((t) => t.name);
  assert.ok(tools.length > 5);
  for (const t of tools) assert.ok(skill.includes("`" + t + "`"), `${t} missing from SKILL.md`);
});

test("skill covers every prefill page in llms.txt", async () => {
  const llms = await read("public/llms.txt");
  const section = llms.split("## Prefill links")[1].split("\n## ")[0];
  const pages = [...section.matchAll(/^- [^(]+\((https:\/\/150ct\.com\/[a-z]+)\)/gm)].map((m) => m[1]);
  assert.ok(pages.length > 5);
  for (const p of pages) assert.ok(skill.includes("`" + p + "`"), `${p} prefill missing from SKILL.md`);
});

test("skill copy has no dashes as punctuation", () => {
  assert.ok(!/[–—]/.test(skill));
});
