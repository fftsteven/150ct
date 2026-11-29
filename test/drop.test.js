import { test } from "node:test";
import assert from "node:assert/strict";
import { mockRedis } from "./mock-redis.js";
import { mockBlob } from "./mock-blob.js";

globalThis.__MOCK_REDIS = mockRedis();
const store = globalThis.__MOCK_BLOB = mockBlob();
const { handle } = await import("../core/handler.js");
const { presignUrl } = await import("../core/blob.js");

const call = async (method, path, body, headers = {}) => {
  const r = await handle(new Request("http://x" + path, {
    method, headers: { "content-type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }));
  return { status: r.status, j: await r.json() };
};
const A = "a".repeat(24), B = "b".repeat(24), C = "c".repeat(24);
const make = async (data) => (await call("POST", "/api/links", { type: "drop", data })).j;
const act = (slug, body, key) => call("POST", "/api/drop?slug=" + slug, body, key ? { "x-host-key": key } : {});
const list = (slug, me, key) => call("GET", `/api/drop?slug=${slug}&me=${me}`, null, key ? { "x-host-key": key } : {});
// Start, "upload" like the browser does, then confirm.
async function add(slug, id, n = "", type = "video/mp4", bytes = 1000) {
  const s = await act(slug, { id, act: "start", type, size: bytes });
  if (s.status !== 200) return s;
  assert.match(s.j.url, new RegExp(`/drop/${slug}/${s.j.k.replace(".", "\\.")}\\?put=1$`));
  store.put(`drop/${slug}/${s.j.k}`, new Uint8Array(bytes), type);
  return act(slug, { id, act: "done", k: s.j.k, n });
}

test("signing matches the AWS reference example", async () => {
  const url = await presignUrl({
    method: "GET", endpoint: "https://examplebucket.s3.amazonaws.com", path: "/test.txt", region: "us-east-1",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    date: new Date("2013-05-24T00:00:00Z"), expires: 86400,
  });
  assert.equal(new URL(url).searchParams.get("X-Amz-Signature"), "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
});

test("make a drop: question required, show off by default", async () => {
  assert.equal((await call("POST", "/api/links", { type: "drop", data: { q: "  " } })).status, 400);
  const { slug } = await make({ q: "Best advice for the couple?", title: "Sam and Jo" });
  const j = (await call("GET", "/api/links?slug=" + slug)).j;
  assert.equal(j.link.data.q, "Best advice for the couple?");
  assert.equal(j.link.data.show, false);
  assert.match(j.link.data.date, /^\d{4}-\d{2}-\d{2}$/);
});

test("guests add clips; only the host sees everyone's; guests see their own", async () => {
  const { slug, hostKey } = await make({ q: "Favorite memory?" });
  assert.equal((await add(slug, A, "Ana")).status, 200);
  assert.equal((await add(slug, B, "민수", "image/jpeg")).status, 200);
  const host = (await list(slug, C, hostKey)).j;
  assert.equal(host.clips.length, 2);
  assert.deepEqual(host.clips.map((c) => [c.n, c.t]), [["Ana", "v"], ["민수", "p"]]);
  assert.match(host.clips[1].dl, /dl=%EB%AF%BC%EC%88%98%201\.jpg/);
  const a = (await list(slug, A)).j;
  assert.equal(a.total, 2);
  assert.deepEqual(a.clips.map((c) => [c.n, c.mine]), [["Ana", true]]);
  assert.equal((await list(slug, C)).j.clips.length, 0);
  // /api/links shows counts, never files.
  const pub = (await call("GET", "/api/links?slug=" + slug)).j.responses;
  assert.deepEqual(Object.values(pub).map((r) => r.count), [1, 1]);
  assert.ok(!JSON.stringify(pub).includes(".mp4"));
});

test("show on: guests watch everyone's clips", async () => {
  const { slug } = await make({ q: "Toast?", show: true });
  await add(slug, A, "Ana");
  assert.equal((await list(slug, C)).j.clips.length, 1);
  assert.equal((await list(slug, C)).j.clips[0].mine, false);
});

test("bad files refused: type, size, missing upload, someone else's key", async () => {
  const { slug } = await make({ q: "Hi?" });
  assert.equal((await act(slug, { id: A, act: "start", type: "application/pdf", size: 10 })).status, 400);
  assert.equal((await act(slug, { id: A, act: "start", type: "video/mp4", size: 101 * 1024 * 1024 })).status, 400);
  assert.equal((await act(slug, { id: A, act: "start", type: "image/png", size: 26 * 1024 * 1024 })).status, 400);
  const s = (await act(slug, { id: A, act: "start", type: "video/mp4", size: 10 })).j;
  assert.equal((await act(slug, { id: A, act: "done", k: s.k })).status, 400); // never uploaded
  assert.equal((await act(slug, { id: A, act: "done", k: "../../etc.mp4" })).status, 400);
  // Lied about the size: the real file is checked and deleted.
  store.put(`drop/${slug}/${s.k}`, { size: 200 * 1024 * 1024 });
  assert.equal((await act(slug, { id: A, act: "done", k: s.k })).status, 400);
  assert.equal(await store.size(`drop/${slug}/${s.k}`), null);
  // The generic responses route can't add clips.
  assert.equal((await call("POST", "/api/responses?slug=" + slug, { id: A, c: [{ k: "x" }] })).status, 400);
});

test("caps: 10 per guest, 50 per drop", async () => {
  const { slug } = await make({ q: "Go?" });
  for (let i = 0; i < 10; i++) assert.equal((await add(slug, A)).status, 200);
  assert.equal((await add(slug, A)).status, 409);
  for (let g = 0; g < 4; g++) for (let i = 0; i < 10; i++) await add(slug, String(g).repeat(24));
  assert.equal((await list(slug, A)).j.total, 50);
  assert.equal((await add(slug, B)).status, 409);
});

test("remove: your own, or any with the host key; deleting the link deletes the files", async () => {
  const { slug, hostKey } = await make({ q: "Bye?" });
  await add(slug, A, "Ana"); await add(slug, B, "Bo");
  const [ka, kb] = (await list(slug, C, hostKey)).j.clips.map((c) => c.k);
  assert.equal((await act(slug, { id: B, act: "del", k: ka })).status, 403);
  assert.equal((await act(slug, { id: A, act: "del", k: ka })).status, 200);
  assert.equal(await store.size(`drop/${slug}/${ka}`), null);
  assert.equal((await list(slug, C, hostKey)).j.clips.length, 1);
  await add(slug, A, "Ana");
  assert.equal((await call("DELETE", "/api/links?slug=" + slug, null, { "x-host-key": hostKey })).status, 200);
  assert.equal(await store.size(`drop/${slug}/${kb}`), null);
  assert.equal([...store.files.keys()].filter((k) => k.startsWith(`drop/${slug}/`)).length, 0);
});

test("not set up: the page can tell, uploads refused", async () => {
  const { slug } = await make({ q: "Off?" });
  globalThis.__MOCK_BLOB = null;
  try {
    assert.equal((await list(slug, A)).j.off, true);
    assert.equal((await act(slug, { id: A, act: "start", type: "video/mp4", size: 10 })).status, 503);
  } finally { globalThis.__MOCK_BLOB = store; }
});
