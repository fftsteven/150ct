import { test } from "node:test";
import assert from "node:assert/strict";
import { mockRedis } from "./mock-redis.js";

globalThis.__MOCK_REDIS = mockRedis();
const { handle } = await import("../core/handler.js");
const { merge } = await import("../apps/golf/server.js");

const call = async (method, path, body, headers = {}) => {
  const r = await handle(new Request("http://x" + path, {
    method, headers: { "content-type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }));
  return { status: r.status, j: await r.json() };
};
const A = "a".repeat(24), B = "b".repeat(24);
const tick = () => new Promise((r) => setTimeout(r, 3));
const card = async (q, me = A) => {
  const j = (await call("GET", "/api/links" + q + "&me=" + me)).j;
  return { ev: j.link.data, sc: merge(Object.values(j.responses)) };
};

test("make a card: players get ids, par fills in, 9 or 18", async () => {
  assert.equal((await call("POST", "/api/links", { type: "golf", data: { players: ["", " "] } })).status, 400);
  const { status, j } = await call("POST", "/api/links", { type: "golf", data: {
    course: "Rancho Park Golf Course, Los Angeles, CA", holes: 9, par: [4, 5, 3, 9, "x"],
    players: [{ name: "Ana", hcp: 12 }, { name: "Bo" }, "Cy", { name: "" }], skins: true,
  } });
  assert.equal(status, 201);
  const { ev } = await card("?slug=" + j.slug);
  assert.equal(ev.title, "Rancho Park Golf Course");
  assert.equal(ev.holes, 9);
  assert.deepEqual(ev.par, [4, 5, 3, 4, 4, 4, 4, 4, 4]);
  assert.deepEqual(ev.players.map((p) => [p.id, p.name, p.hcp]), [["p1", "Ana", 12], ["p2", "Bo", null], ["p3", "Cy", null]]);
  assert.equal(ev.skins, true);
  assert.match(ev.date, /^\d{4}-\d{2}-\d{2}$/);
});

test("anyone enters scores, newest tap wins, clears work, bad boxes ignored", async () => {
  const { j } = await call("POST", "/api/links", { type: "golf", data: { players: ["Ana", "Bo"] } });
  const q = "?slug=" + j.slug;
  assert.equal((await call("POST", "/api/responses" + q, { id: A, s: { "p1:1": 5, "p2:1": 4, "p9:1": 3, "p1:19": 3, junk: 1 } })).status, 200);
  await tick();
  assert.equal((await call("POST", "/api/responses" + q, { id: B, s: { "p1:1": 6 } })).status, 200, "another phone fixes Ana's score");
  assert.equal((await call("POST", "/api/responses" + q, { id: B, s: { "p1:2": 0 } })).status, 400);
  assert.equal((await call("POST", "/api/responses" + q, { id: B, s: { "p1:2": 25 } })).status, 400);
  let { sc } = await card(q);
  assert.deepEqual(sc, { "p1:1": 6, "p2:1": 4 });
  await tick();
  await call("POST", "/api/responses" + q, { id: A, s: { "p2:1": null } });
  ({ sc } = await card(q));
  assert.deepEqual(sc, { "p1:1": 6 });
});

test("host edits keep player ids so scores stay with the right person", async () => {
  const { j } = await call("POST", "/api/links", { type: "golf", data: { players: ["Ana", "Bo"] } });
  const q = "?slug=" + j.slug, hk = { "x-host-key": j.hostKey };
  await call("POST", "/api/responses" + q, { id: A, s: { "p1:1": 5, "p2:1": 3 } });
  assert.equal((await call("PUT", "/api/links" + q, { data: { players: [{ id: "p2", name: "Bobby" }, { name: "Cy" }] } })).status, 403);
  assert.equal((await call("PUT", "/api/links" + q, { data: { players: [{ id: "p2", name: "Bobby" }, { name: "Cy" }] } }, hk)).status, 200);
  const { ev, sc } = await card(q);
  assert.deepEqual(ev.players.map((p) => [p.id, p.name]), [["p2", "Bobby"], ["p3", "Cy"]], "new player never reuses an old id");
  assert.equal(sc["p2:1"], 3);
  assert.equal((await call("POST", "/api/responses" + q, { id: A, s: { "p3:1": 4 } })).status, 200);
});

test("anyone sets a hole's par during play, newest wins", async () => {
  const { j } = await call("POST", "/api/links", { type: "golf", data: { players: ["Ana"], holes: 9 } });
  const q = "?slug=" + j.slug;
  assert.equal((await call("POST", "/api/responses" + q, { id: A, s: { "par:3": 3, "par:12": 5 } })).status, 200);
  assert.equal((await call("POST", "/api/responses" + q, { id: B, s: { "par:4": 7 } })).status, 400);
  assert.equal((await call("POST", "/api/responses" + q, { id: B, s: { "par:4": null } })).status, 400);
  await tick();
  await call("POST", "/api/responses" + q, { id: B, s: { "par:3": 4, "p1:3": 3 } });
  const { ev, sc } = await card(q);
  assert.deepEqual(ev.par, Array(9).fill(4), "the link's own par stays the default");
  assert.deepEqual(sc, { "par:3": 4, "p1:3": 3 }, "hole 12 doesn't exist on a 9 hole card");
});

test("handicap index, rating, slope and hole handicaps are kept; bad ones dropped", async () => {
  const { j } = await call("POST", "/api/links", { type: "golf", data: {
    players: [{ name: "Ana", hcp: "12.44" }, { name: "Bo", hcp: -2 }, { name: "Cy", hcp: 99 }], holes: 9,
    rating: "35.6", slope: "128", si: [7, 1, 15, 11, 3, 17, 9, 13, 5],
  } });
  let { ev } = await card("?slug=" + j.slug);
  assert.deepEqual(ev.players.map((p) => p.hcp), [12.4, -2, null]);
  assert.deepEqual([ev.rating, ev.slope, ev.si], [35.6, 128, [7, 1, 15, 11, 3, 17, 9, 13, 5]]);
  const r2 = await call("POST", "/api/links", { type: "golf", data: { players: ["Ana"], slope: 30, rating: "", si: [1, 1, 2] } });
  ({ ev } = await card("?slug=" + r2.j.slug));
  assert.deepEqual([ev.rating, ev.slope, ev.si], [null, null, null]);
});

test("course handicap and strokes by hole (page math)", async () => {
  globalThis.window = {};
  await import("../public/apps/golf/lib.js");
  const G = globalThis.window.G;
  const si = [7, 1, 15, 11, 3, 17, 9, 13, 5, 8, 2, 16, 12, 4, 18, 10, 14, 6];
  const ev = { holes: 18, par: Array(18).fill(4), rating: 71.2, slope: 130, si,
    players: [{ id: "a", hcp: 12.4 }, { id: "b", hcp: -2 }, { id: "c", hcp: null }, { id: "d", hcp: 30 }] };
  assert.deepEqual(ev.players.map((p) => G.courseHcp(ev, p)), [13, -3, null, 34], "index x slope/113 + (rating - par)");
  const per = (p) => Array.from({ length: 18 }, (_, i) => G.strokesFor(ev, p, i + 1));
  assert.deepEqual(per(ev.players[0]).map((n, i) => n ? si[i] : 0).filter(Boolean).sort((x, y) => x - y), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], "strokes on the 13 hardest");
  assert.deepEqual(per(ev.players[1]).map((n, i) => n ? [si[i], n] : 0).filter(Boolean).sort((x, y) => x[0] - y[0]), [[16, -1], [17, -1], [18, -1]], "plus gives back on the easiest");
  assert.equal(per(ev.players[3]).filter((n) => n === 2).length, 16, "34 strokes: everything once, 16 hardest twice");
  // Net: Ana pars every hole, gets 13 strokes, so net -13; Bo pars, gives 3 back, net +3.
  const sc = {};
  for (let h = 1; h <= 18; h++) { sc["a:" + h] = 4; sc["b:" + h] = 4; }
  const t = G.totals({ ...ev, players: ev.players.slice(0, 2) }, sc);
  assert.deepEqual(t.map((x) => [x.toPar, x.net, x.netStrokes]), [[0, -13, 59], [0, 3, 75]]);
  // Net skins: all par, so gross is all ties. Net, Ana wins her 13 stroke holes and the 3 where Bo gives one back, plus the 2 carried.
  const two = { ...ev, players: ev.players.slice(0, 2) };
  assert.equal(G.skins(two, sc).won.a, undefined);
  assert.equal(G.skins(two, sc, true).won.a, 18);
  // No slope: index used as is; 9 holes halves it. No hole handicaps: spread over holes played.
  assert.equal(G.courseHcp({ holes: 18, par: [], players: [] }, { hcp: 12.4 }), 12);
  assert.equal(G.courseHcp({ holes: 9, par: [], players: [] }, { hcp: 12.4 }), 6);
  const plain = { holes: 18, par: Array(18).fill(4), players: [{ id: "a", hcp: 18 }] };
  assert.equal(G.totals(plain, { "a:1": 5, "a:2": 5 })[0].net, 0);
});

test("course tees kept per round, players keep their own tees, anyone sets a player's index on the link", async () => {
  const blue = { name: "Blue", rating: 71.2, slope: 128, par: Array(18).fill(4), si: [7, 1, 15, 11, 3, 17, 9, 13, 5, 8, 2, 16, 12, 4, 18, 10, 14, 6], yards: Array(18).fill(400) };
  const red = { ...blue, name: "Red", rating: 69.1, slope: 118, si: [1, 1], yards: [1] };
  const { j } = await call("POST", "/api/links", { type: "golf", data: {
    tee: "Blue", tees: [blue, red, { name: "" }], hc: true,
    players: [{ name: "Ana", hcp: 12.4 }, { name: "Bo", t: "Red" }, { name: "Cy", t: "Gold" }],
  } });
  const q = "?slug=" + j.slug;
  let { ev, sc } = await card(q);
  assert.deepEqual(ev.tees.map((t) => t.name), ["Blue", "Red"]);
  assert.deepEqual([ev.tees[1].si, ev.tees[1].yards], [null, null], "bad hole data dropped");
  assert.deepEqual(ev.players.map((p) => p.t ?? ""), ["", "Red", ""], "unknown tee dropped");
  assert.equal(ev.hc, true);
  assert.equal((await call("POST", "/api/responses" + q, { id: B, s: { "hcp:p2": "8.26", "hcp:p9": 3 } })).status, 200);
  assert.equal((await call("POST", "/api/responses" + q, { id: B, s: { "hcp:p2": 80 } })).status, 400);
  ({ sc } = await card(q));
  assert.deepEqual(sc, { "hcp:p2": 8.3 });
});

test("per-player tees: own rating, slope, par and stroke holes", async () => {
  globalThis.window = globalThis.window || {};
  await import("../public/apps/golf/lib.js");
  const G = globalThis.window.G;
  const si = [7, 1, 15, 11, 3, 17, 9, 13, 5, 8, 2, 16, 12, 4, 18, 10, 14, 6];
  const ev = { holes: 18, par: Array(18).fill(4), tee: "Blue", rating: 71.2, slope: 130, si,
    tees: [{ name: "Blue", rating: 71.2, slope: 130, par: Array(18).fill(4), si }, { name: "Red", rating: 70.0, slope: 113, par: [5, ...Array(17).fill(4)], si: [...si].reverse() }],
    players: [{ id: "a", hcp: 10 }, { id: "b", hcp: 10, t: "Red" }] };
  assert.equal(G.courseHcp(ev, ev.players[0]), 11, "10 x 130/113 - 0.8");
  assert.equal(G.courseHcp(ev, ev.players[1]), 7, "10 x 113/113 + (70 - 73)");
  assert.equal(G.strokesFor(ev, ev.players[1], 17), 1, "Red's hardest hole is 17");
  assert.equal(G.strokesFor(ev, ev.players[0], 17), 0, "Blue's 17 is hcp 14, no stroke at 11");
  const t = G.totals(ev, { "b:1": 5 });
  assert.equal(t[1].toPar, 0, "par 5 on Red's card");
});
