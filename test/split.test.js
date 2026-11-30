import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mockRedis } from "./mock-redis.js";

globalThis.__MOCK_REDIS = mockRedis();
const { handle } = await import("../core/handler.js");
const { merge } = await import("../apps/split/server.js");

// The page's math lives in public/apps/split/lib.js (a plain browser script). Load it with a fake window.
const window = {};
new Function("window", "crypto", await readFile(new URL("../public/apps/split/lib.js", import.meta.url), "utf8"))(window, globalThis.crypto);
const S = window.S;

const call = async (method, path, body, headers = {}) => {
  const r = await handle(new Request("http://x" + path, {
    method, headers: { "content-type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }));
  return { status: r.status, j: await r.json() };
};
const A = "a".repeat(24), B = "b".repeat(24);
const tick = () => new Promise((r) => setTimeout(r, 3));
const make = async (data) => (await call("POST", "/api/links", { type: "split", data })).j;
const send = (slug, me, s) => call("POST", "/api/responses?slug=" + slug, { id: me, s });
const tab = async (slug) => {
  const j = (await call("GET", "/api/links?slug=" + slug + "&me=" + A)).j;
  return { ev: j.link.data, m: merge(Object.values(j.responses)) };
};

test("make a tab: two people minimum, ids, currency", async () => {
  assert.equal((await call("POST", "/api/links", { type: "split", data: { people: ["Solo", " "] } })).status, 400);
  const { slug } = await make({ title: "", people: ["Ana", { name: "Bo", venmo: "@bo-b" }, "Cy", ""], cur: "XXX" });
  const { ev } = await tab(slug);
  assert.equal(ev.title, "Our tab");
  assert.equal(ev.cur, "USD");
  assert.deepEqual(ev.people.map((p) => [p.id, p.name, p.venmo]), [["p1", "Ana", ""], ["p2", "Bo", "bo-b"], ["p3", "Cy", ""]]);
});

test("anyone adds, edits and deletes expenses; newest wins; bad input refused", async () => {
  const { slug } = await make({ people: ["Ana", "Bo", "Cy"] });
  assert.equal((await send(slug, A, { "e:x1": { what: "Gas", amt: 0, by: "p1", for: ["p1"] } })).status, 400);
  assert.equal((await send(slug, A, { "e:x1": { what: "Gas", amt: 900, by: "p1", for: [] } })).status, 400);
  assert.equal((await send(slug, A, { "e:x1": { amt: 500, by: "p1", for: ["p1"], pay: true } })).status, 400);
  await send(slug, A, { "e:x1": { what: "Gas", amt: 9000, by: "p1", for: ["p1", "p2", "p3", "p3"] } });
  await tick();
  await send(slug, B, { "e:x1": { what: "Gas", amt: 6000, by: "p1", for: ["p1", "p2"] }, "p:n1": { name: "Dee", cash: "$dee" } });
  let { m } = await tab(slug);
  assert.deepEqual([m["e:x1"].amt, m["e:x1"].for], [6000, ["p1", "p2"]]);
  assert.deepEqual(m["p:n1"], { name: "Dee", venmo: "", cash: "dee", zelle: "" });
  await tick();
  await send(slug, A, { "e:x1": null });
  ({ m } = await tab(slug));
  assert.equal(m["e:x1"], undefined);
});

test("math: equal shares with leftover cents, balances, fewest payments", () => {
  const ppl = [{ id: "p1" }, { id: "p2" }, { id: "p3" }];
  assert.deepEqual(S.shares({ amt: 1000, for: ["p3", "p1", "p2"] }, "USD", ["p1", "p2", "p3"]), { p1: 334, p2: 333, p3: 333 });
  assert.deepEqual(S.shares({ amt: 100000, for: ["p1", "p2", "p3"] }, "KRW", ["p1", "p2", "p3"]), { p1: 33400, p2: 33300, p3: 33300 });
  const exps = [
    { amt: 9000, by: "p1", for: ["p1", "p2", "p3"] },
    { amt: 3000, by: "p2", for: ["p1", "p2", "p3"] },
  ];
  const { bal, spent } = S.balances(ppl, exps, "USD");
  assert.deepEqual(bal, { p1: 5000, p2: -1000, p3: -4000 });
  assert.deepEqual(spent, { p1: 4000, p2: 4000, p3: 4000 });
  assert.deepEqual(S.settle(bal), [{ from: "p3", to: "p1", amt: 4000 }, { from: "p2", to: "p1", amt: 1000 }]);
  // A payment back zeroes it out and isn't counted as spending.
  const after = S.balances(ppl, [...exps, { amt: 4000, by: "p3", for: ["p1"], pay: true }, { amt: 1000, by: "p2", for: ["p1"], pay: true }], "USD");
  assert.deepEqual(S.settle(after.bal), []);
  assert.equal(after.spent.p3, 4000);
  // Never more than n-1 payments.
  const many = { a: 700, b: 300, c: -100, d: -200, e: -300, f: -400 };
  const tr = S.settle(many);
  assert.ok(tr.length <= 5);
  const net = { ...many };
  for (const t of tr) { net[t.from] += t.amt; net[t.to] -= t.amt; }
  assert.ok(Object.values(net).every((v) => v === 0));
});

test("pay links: dollars only, amount filled in", () => {
  const [[v, vu], [c, cu]] = S.payLinks({ venmo: "bo-b", cash: "bob" }, 4210, "USD", "Tahoe trip");
  assert.equal(v, "Venmo");
  assert.equal(vu, "https://venmo.com/?txn=pay&recipients=bo-b&amount=42.10&note=Tahoe%20trip");
  assert.equal(c, "Cash App");
  assert.equal(cu, "https://cash.app/$bob/42.10");
  assert.deepEqual(S.payLinks({ venmo: "x" }, 100, "EUR", ""), []);
  assert.equal(S.cents("1,200.5"), 120050);
  assert.equal(S.money(120050, "USD"), "$1,200.50");
  assert.equal(S.money(120000, "KRW"), "₩1,200");
});

test("extras: come off the top, rest split evenly, can't exceed the total", async () => {
  const order = ["p1", "p2", "p3"];
  assert.deepEqual(S.shares({ amt: 6800, for: order, add: { p2: 800 } }, "USD", order), { p1: 2000, p2: 2800, p3: 2000 });
  assert.deepEqual(S.shares({ amt: 1000, for: order, add: { p1: 100, p2: 200 } }, "USD", order), { p1: 334, p2: 433, p3: 233 });
  const { slug } = await make({ people: ["Ana", "Bo", "Cy"] });
  assert.equal((await send(slug, A, { "e:x": { amt: 500, by: "p1", for: ["p1", "p2"], add: { p2: 600 } } })).status, 400);
  await send(slug, A, { "e:x": { what: "Bar", amt: 6800, by: "p1", for: ["p1", "p2", "p3"], add: { p2: 800, p9: 100, p3: 0 } } });
  const { m } = await tab(slug);
  assert.deepEqual(m["e:x"].add, { p2: 800 });
});

test("zelle: phone or email kept, junk dropped; pay text lists every way", async () => {
  const { slug } = await make({ people: [{ name: "Ana", zelle: "(555) 123-4567" }, { name: "Bo", zelle: "bo@x.com" }, { name: "Cy", zelle: "12345" }] });
  const { ev } = await tab(slug);
  assert.deepEqual(ev.people.map((p) => p.zelle), ["(555) 123-4567", "bo@x.com", ""]);
  await send(slug, A, { "p:p3": { name: "Cy", venmo: "@cy", zelle: "cy@y.org" } });
  const { m } = await tab(slug);
  assert.deepEqual(m["p:p3"], { name: "Cy", venmo: "cy", cash: "", zelle: "cy@y.org" });
  assert.deepEqual(S.payText({ venmo: "cy", cash: "cyc", zelle: "cy@y.org" }), ["Venmo @cy", "Cash App $cyc", "Zelle cy@y.org"]);
  assert.deepEqual(S.payText({ name: "x" }), []);
});
