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
