import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mockRedis } from "./mock-redis.js";

globalThis.__MOCK_REDIS = mockRedis();
const { handle } = await import("../core/handler.js");
const { GRAMS } = await import("../core/mcp.js");

let n = 0;
const rpc = async (method, params, raw) => {
  const r = await handle(new Request("http://x/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify(raw ?? { jsonrpc: "2.0", id: ++n, method, params }),
  }));
  return { status: r.status, j: r.status === 202 ? null : await r.json(), r };
};
const call = async (name, args) => (await rpc("tools/call", { name, arguments: args })).j.result;
const get = async (path) => (await handle(new Request("http://x" + path))).json();
const slugOf = (url) => url.match(/\/([a-z0-9]{8})(#|$)/)[1];

test("handshake and tool list", async () => {
  const { j, r } = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(j.result.protocolVersion, "2025-06-18");
  assert.equal(j.result.serverInfo.name, "150ct");
  assert.ok(j.result.capabilities.tools);
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.equal((await rpc(null, null, { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const tools = (await rpc("tools/list", {})).j.result.tools;
  assert.deepEqual(tools.map((t) => t.name), ["create_potluck", "create_date_poll", "create_gift_exchange", "create_registry", "create_squares", "create_golf_scorecard", "create_expense_split", "create_party_game", "compare_time_zones", "cups_to_grams"]);
  for (const t of tools) assert.ok(t.title && t.annotations.title === t.title && t.inputSchema.type === "object", t.name);
  assert.equal((await rpc("nope", {})).j.error.code, -32601);
  assert.equal((await handle(new Request("http://x/api/mcp"))).status, 405);
});

test("potluck link works on the real API", async () => {
  const out = await call("create_potluck", { title: "Friendsgiving", date: "2026-12-05", dishes: ["Pie", "Rolls"] });
  assert.ok(!out.isError);
  const { guestLink, hostLink } = out.structuredContent;
  assert.match(guestLink, /^https:\/\/150ct\.com\/potluck\/[a-z0-9]{8}$/);
  assert.ok(hostLink.startsWith(guestLink + "#host="));
  const slug = slugOf(guestLink), key = hostLink.split("#host=")[1];
  const got = await (await handle(new Request("http://x/api/links?slug=" + slug, { headers: { "x-host-key": key } }))).json();
  assert.equal(got.isHost, true);
  assert.deepEqual(got.link.data.dishes.map((d) => d.n), ["Pie", "Rolls"]);
  assert.match((await call("create_potluck", { title: "x" })).content[0].text, /date/i);
});

test("date poll, whole days and hours", async () => {
  const days = await call("create_date_poll", { title: "Dinner", days: ["2026-12-12", "2026-12-10"] });
  const d = (await get("/api/links?slug=" + slugOf(days.structuredContent.guestLink))).link.data;
  assert.deepEqual(d.days, ["2026-12-10", "2026-12-12"]);
  assert.equal(d.hours, null);
  const hrs = await call("create_date_poll", { days: ["2026-12-10"], fromHour: 18, toHour: 22 });
  assert.deepEqual((await get("/api/links?slug=" + slugOf(hrs.structuredContent.guestLink))).link.data.hours, { "2026-12-10": [18, 22] });
  assert.ok((await call("create_date_poll", { days: [] })).isError);
});

test("gift exchange never returns pairs", async () => {
  const out = await call("create_gift_exchange", { names: ["Ana", "Ben", "Cy", "Dee"], budget: "$30", keepApart: [["ana", "Ben"]] });
  assert.ok(!out.isError);
  assert.doesNotMatch(JSON.stringify(out), /pairs|Ana.*buying/);
  const pub = (await get("/api/links?slug=" + slugOf(out.structuredContent.guestLink))).link.data;
  assert.equal(pub.budget, "$30");
  assert.equal(pub.pairs, undefined);
  assert.match((await call("create_gift_exchange", { names: ["A", "B", "C"], keepApart: [["A", "Zed"]] })).content[0].text, /Zed/);
  assert.ok((await call("create_gift_exchange", { names: ["A", "B"] })).isError);
});

test("registry", async () => {
  const out = await call("create_registry", { title: "Shower", items: [{ name: "Stroller", url: "target.com/x", price: "$200" }] });
  const d = (await get("/api/links?slug=" + slugOf(out.structuredContent.guestLink))).link.data;
  assert.equal(d.items[0].url, "https://target.com/x");
  assert.ok((await call("create_registry", { title: "Shower", items: [] })).isError);
});

test("cups to grams matches the To Grams page", async () => {
  const out = await call("cups_to_grams", { ingredient: "flour", amount: 0.5, unit: "cup" });
  assert.equal(out.structuredContent.grams, 60);
  assert.equal((await call("cups_to_grams", { ingredient: "butter", amount: 1, unit: "tsp" })).structuredContent.grams, 4.5);
  assert.ok((await call("cups_to_grams", { ingredient: "gravel", amount: 1, unit: "cup" })).isError);
  const html = await readFile(new URL("../public/apps/grams/new.html", import.meta.url), "utf8");
  const page = [...html.matchAll(/\["(\w+)","([^"]+)",(\d+)\]/g)].map(([, k, nm, g]) => [k, [nm, +g]]);
  assert.deepEqual(Object.fromEntries(page), GRAMS);
});

test("golf scorecard: players, pars and handicaps, no scores", async () => {
  const out = await call("create_golf_scorecard", { players: ["Ana", "Bo"], course: "Rancho Park", holes: 9, par: [4, 4, 3], handicaps: [10], skins: true });
  assert.match(out.structuredContent.guestLink, /^https:\/\/150ct\.com\/golf\/[a-z0-9]{8}$/);
  const d = (await get("/api/links?slug=" + slugOf(out.structuredContent.guestLink))).link.data;
  assert.deepEqual(d.players.map((p) => [p.name, p.hcp]), [["Ana", 10], ["Bo", null]]);
  assert.equal(d.holes, 9);
  assert.deepEqual(d.par.slice(0, 4), [4, 4, 3, 4]);
  assert.equal(d.skins, true);
  assert.ok((await call("create_golf_scorecard", { players: [] })).isError);
});

test("expense split: people and currency, no expenses", async () => {
  const out = await call("create_expense_split", { title: "Tahoe", people: ["Ana", "Bo", "Cy"], currency: "EUR" });
  assert.match(out.structuredContent.guestLink, /^https:\/\/150ct\.com\/split\/[a-z0-9]{8}$/);
  const j = await get("/api/links?slug=" + slugOf(out.structuredContent.guestLink));
  assert.deepEqual(j.link.data.people.map((p) => p.name), ["Ana", "Bo", "Cy"]);
  assert.equal(j.link.data.cur, "EUR");
  assert.deepEqual(j.responses, {});
  assert.ok((await call("create_expense_split", { people: ["Solo"] })).isError);
});

test("party game room: settings only, nothing dealt", async () => {
  const out = await call("create_party_game", { game: "mafia", title: "Friday", mafia: 2, detective: false });
  assert.match(out.structuredContent.guestLink, /^https:\/\/150ct\.com\/imposter\/[a-z0-9]{8}$/);
  const d = (await get("/api/links?slug=" + slugOf(out.structuredContent.guestLink))).link.data;
  assert.deepEqual([d.title, d.mode, d.mafia, d.doctor, d.detective, d.deal], ["Friday", "mafia", 2, true, false, null]);
  const own = await call("create_party_game", { ownWords: ["Lakers", "Tahoe"], topics: [] });
  const e = (await get("/api/links?slug=" + slugOf(own.structuredContent.guestLink))).link.data;
  assert.deepEqual([e.mode, e.topics, e.customN], ["imposter", [], 2]);
});

test("MCP Apps cards for every tool", async () => {
  const init = (await rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } })).j.result;
  assert.ok(init.capabilities.resources);
  const tools = (await rpc("tools/list", {})).j.result.tools;
  const uri = (n) => tools.find((t) => t.name === n)._meta?.ui?.resourceUri;
  assert.equal(uri("create_gift_exchange"), "ui://150ct/gift-exchange.html");
  assert.equal(uri("create_potluck"), "ui://150ct/potluck.html");
  const res = (await rpc("resources/list", {})).j.result.resources;
  for (const t of tools) assert.ok(res.some((r) => r.uri === uri(t.name)), t.name + " has a card");
  assert.equal(new Set(res.map((r) => r.uri)).size, tools.length);
  for (const r of res) {
    assert.equal(r.mimeType, "text/html;profile=mcp-app");
    const c = (await rpc("resources/read", { uri: r.uri })).j.result.contents[0];
    assert.equal(c.mimeType, "text/html;profile=mcp-app");
    assert.match(c.text, /^<!doctype html>/);
    assert.match(c.text, /Send to the group/);
    assert.match(c.text, /ui\/initialize/);
    assert.deepEqual(c._meta.ui.csp.connectDomains, []);
  }
  assert.equal((await rpc("resources/read", { uri: "ui://nope" })).j.error.code, -32002);
  // Text fallback stays the same for clients without UI.
  const out = await call("create_gift_exchange", { names: ["A", "B", "C"] });
  assert.match(out.content[0].text, /Send this link to the group: https:\/\/150ct\.com\/gift\//);
  assert.match(out.content[0].text, /Host link, keep it private/);
});
