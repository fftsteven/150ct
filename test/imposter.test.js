import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mockRedis } from "./mock-redis.js";

globalThis.__MOCK_REDIS = mockRedis();
const { handle } = await import("../core/handler.js");
const { TOPICS } = await import("../apps/imposter/words.js");
const { autoMafia } = await import("../apps/imposter/server.js");

const call = async (method, path, body, headers = {}) => {
  const r = await handle(new Request("http://x" + path, {
    method, headers: { "content-type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }));
  return { status: r.status, j: await r.json() };
};
const id = (c) => c.repeat(24);
const NAMES = ["Ana", "Bo", "Cy", "Di", "Ed", "Flo", "Gus", "Hal"];

async function room(data, n) {
  const { j } = await call("POST", "/api/links", { type: "imposter", data });
  const host = { "x-host-key": j.hostKey }, q = "?slug=" + j.slug;
  const ids = NAMES.slice(0, n).map((_, i) => id(String.fromCharCode(97 + i)));
  for (const [i, me] of ids.entries()) assert.equal((await call("POST", "/api/responses" + q, { id: me, name: NAMES[i] })).status, 200);
  const get = async (me, h = {}) => (await call("GET", "/api/links" + q + "&me=" + me, null, h)).j;
  const keys = Object.values((await get(ids[0], host)).responses).map((r) => r.k);
  const act = (b) => call("PUT", "/api/links" + q, { data: b }, host);
  return { q, host, ids, keys, get, act, slug: j.slug };
}

test("join: names unique, no responder ids shown, host can remove", async () => {
  const r = await room({}, 2);
  assert.equal((await call("POST", "/api/responses" + r.q, { id: id("z"), name: "ana" })).status, 400);
  assert.equal((await call("POST", "/api/responses" + r.q, { id: id("z"), name: " " })).status, 400);
  const j = await r.get(r.ids[0], r.host);
  assert.deepEqual(Object.keys(j.responses).filter((k) => !/^g\d+$/.test(k)), [r.ids[0]], "other ids masked, even for the host");
  assert.deepEqual(Object.values(j.responses).map((x) => x.n).sort(), ["Ana", "Bo"]);
  assert.equal((await call("DELETE", "/api/responses" + r.q + "&k=" + r.keys[1], null, r.host)).status, 200);
  assert.equal(Object.keys((await r.get(r.ids[0])).responses).length, 1);
});

test("imposter: one card per phone, word hidden from the imposter, reveal shows all", async () => {
  const r = await room({ title: "Friday", topics: ["food"], hint: true }, 5);
  assert.equal((await r.act({ action: "deal", players: r.keys.slice(0, 2) })).status, 400);
  assert.equal((await r.act({ action: "deal", players: r.keys })).status, 200);
  const cards = await Promise.all(r.ids.map((me) => r.get(me)));
  const you = cards.map((c) => c.link.data.deal.you);
  const imps = you.filter((y) => y.role === "imp"), crew = you.filter((y) => y.role === "crew");
  assert.equal(imps.length, 1);
  assert.equal(crew.length, 4);
  const word = crew[0].word;
  assert.ok(TOPICS.food[1].includes(word));
  assert.ok(crew.every((y) => y.word === word && y.cat === "Food"));
  assert.equal(imps[0].word, undefined);
  assert.equal(imps[0].cat, "Food");
  for (const c of cards) {
    const s = JSON.stringify(c);
    assert.equal(c.link.data.deal.roles, undefined);
    assert.equal(c.link.data.used, undefined);
    if (c.link.data.deal.you.role === "imp") assert.ok(!s.includes(`"${word}"`), "imposter can't find the word");
    assert.notEqual(c.link.data.deal.first, imps[0].k, "imposter never goes first");
  }
  // Someone who joins mid-round waits.
  await call("POST", "/api/responses" + r.q, { id: id("y"), name: "Late" });
  assert.equal((await r.get(id("y"))).link.data.deal.you, null);
  await r.act({ action: "reveal" });
  const after = (await r.get(id("y"))).link.data.deal;
  assert.deepEqual(after.imps, [imps[0].k]);
  assert.equal(after.word, word);
  // Next deal: a new word.
  await r.act({ action: "deal", players: r.keys });
  const next = (await r.get(r.ids[0])).link.data.deal;
  assert.equal(next.n, 2);
  assert.equal(next.reveal, false);
  const w2 = next.you.word || (await r.get(r.ids[1])).link.data.deal.you.word || (await r.get(r.ids[2])).link.data.deal.you.word;
  assert.notEqual(w2, word);
});

test("imposter: own words, no hint, imposters capped", async () => {
  const r = await room({ topics: [], custom: "Lakers\nTahoe cabin", hint: false, imps: 3 }, 3);
  await r.act({ action: "deal", players: r.keys });
  const you = await Promise.all(r.ids.map(async (me) => (await r.get(me)).link.data.deal.you));
  assert.equal(you.filter((y) => y.role === "imp").length, 1);
  const imp = you.find((y) => y.role === "imp");
  assert.equal(imp.cat, undefined);
  assert.ok(["Lakers", "Tahoe cabin"].includes(you.find((y) => y.role === "crew").word));
  assert.deepEqual((await r.get(r.ids[0], r.host)).link.data.custom, ["Lakers", "Tahoe cabin"]);
  assert.deepEqual((await r.get(r.ids[0])).link.data.custom, []);
});

test("mafia: roles dealt, night picks, morning, vote, win", async () => {
  const r = await room({ mode: "mafia", mafia: 1, doctor: true, detective: true }, 6);
  assert.equal((await r.act({ action: "deal", players: r.keys.slice(0, 3) })).status, 400);
  await r.act({ action: "deal", players: r.keys });
  const me = {};
  for (const [i, rid] of r.ids.entries()) me[rid] = (await r.get(rid)).link.data.deal.you;
  const by = (role) => r.ids.filter((rid) => me[rid].role === role);
  const [mob] = by("mafia"), [doc] = by("doctor"), [det] = by("detective"), town = by("town");
  assert.ok(mob && doc && det && town.length === 3);
  assert.deepEqual(me[mob].team, [me[mob].k]);
  assert.equal(me[town[0]].team, undefined);
  const pick = (rid, k, night = 1) => call("POST", "/api/responses" + r.q, { id: rid, pick: k, night });
  const K = (rid) => me[rid].k;

  // Night 1: mafia takes town[0], doctor saves town[1]. Detective checks the mafia.
  assert.equal((await pick(mob, K(mob))).status, 400, "mafia can't pick mafia");
  assert.equal((await pick(town[0], K(town[0]))).status, 400, "town can't pick self");
  await pick(mob, K(town[1]));
  await pick(mob, K(town[0])); // mafia can change their mind
  await pick(doc, K(town[1]));
  await pick(det, K(mob));
  assert.equal((await pick(det, K(town[0]))).status, 400, "detective can't check twice");
  const d1 = (await r.get(det)).link.data.deal;
  assert.deepEqual(d1.you.checks, [{ N: 1, k: K(mob), mafia: true }]);
  assert.equal(d1.phase, "night");
  assert.equal(d1.waiting, 3);
  for (const t of town) await pick(t, K(doc));
  let s = (await r.get(town[2])).link.data.deal;
  assert.equal(s.phase, "day");
  assert.deepEqual(s.nights, [{ N: 1, taken: K(town[0]) }]);
  assert.equal(s.alive.length, 5);
  assert.equal(s.roles, undefined);
  assert.equal((await pick(town[1], K(doc))).status, 400, "night over");

  // Day 1: the group votes out town[1]. Night 2: mafia takes doc, doctor saves self.
  assert.equal((await r.act({ action: "vote", k: K(town[1]), night: 2 })).status, 400, "stale vote");
  await r.act({ action: "vote", k: K(town[1]), night: 1 });
  s = (await r.get(doc)).link.data.deal;
  assert.equal(s.night, 2);
  assert.equal(s.phase, "night");
  assert.equal(s.alive.length, 4);
  assert.equal((await pick(town[0], K(doc), 2)).status, 400, "out players don't pick");
  await pick(mob, K(doc), 2);
  await pick(doc, K(doc), 2);
  await pick(det, K(town[2]), 2);
  await pick(town[2], K(det), 2);
  s = (await r.get(doc)).link.data.deal;
  assert.deepEqual(s.nights[1], { N: 2, taken: null });

  // Day 2: they vote out the mafia. Town wins and everyone sees the roles.
  await r.act({ action: "vote", k: K(mob), night: 2 });
  s = (await r.get(town[0])).link.data.deal;
  assert.equal(s.winner, "town");
  assert.equal(s.phase, "over");
  assert.equal(s.roles[K(mob)], "mafia");
});

test("mafia: mafia wins at parity, auto count", async () => {
  assert.deepEqual([4, 6, 8, 10, 14].map(autoMafia), [1, 2, 2, 3, 4]);
  const r = await room({ mode: "mafia", mafia: 1, doctor: false, detective: false }, 4);
  await r.act({ action: "deal", players: r.keys });
  const me = {};
  for (const rid of r.ids) me[rid] = (await r.get(rid)).link.data.deal.you;
  const mob = r.ids.find((rid) => me[rid].role === "mafia"), town = r.ids.filter((rid) => rid !== mob);
  assert.equal(town.length, 3);
  const pick = (rid, k, night) => call("POST", "/api/responses" + r.q, { id: rid, pick: k, night });
  await pick(mob, me[town[0]].k, 1);
  for (const t of town) await pick(t, me[t === town[1] ? town[2] : town[1]].k, 1);
  await r.act({ action: "vote", k: me[town[1]].k, night: 1 });
  const s = (await r.get(mob)).link.data.deal;
  assert.equal(s.winner, "mafia");
});

test("topic names match the page", async () => {
  const lib = await readFile("public/apps/imposter/lib.js", "utf8");
  const page = Object.fromEntries([...lib.matchAll(/\["(\w+)","([^"]+)"\]/g)].map(([, k, n]) => [k, n]));
  assert.deepEqual(page, Object.fromEntries(Object.entries(TOPICS).map(([k, [n]]) => [k, n])));
});
