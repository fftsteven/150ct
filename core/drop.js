// /api/drop: uploads for Video drop (apps/drop/server.js). Files never pass through here.
//
// GET  /api/drop?slug=&me=                         clips this browser may watch, with signed URLs
// POST /api/drop?slug=  { id, act: "start", type, size }  -> { k, url }   signed PUT straight to the bucket
// POST /api/drop?slug=  { id, act: "done", k, n }         the file landed: check its size, list it
// POST /api/drop?slug=  { id, act: "del", k }             your own clip, or any clip with the host key
import { json, rand, str } from "./util.js";
import { limited } from "./ratelimit.js";
import { blob } from "./blob.js";
import { loadLink, isHostOf, loadResponses, saveResponse, RESPONDER_RE } from "./links.js";
import { MAX_CLIPS, MAX_PER_GUEST, MAX_BYTES, TYPES, FILE_RE, mime, count, fileKey, visible } from "../apps/drop/server.js";

const GONE = "This link doesn't exist or has expired.";
const NOT_SET_UP = "Uploads aren't switched on yet. Try again soon.";

const fileName = (c, i) => `${c.n.replace(/[\\/:*?"<>|\x00-\x1f]/g, "").trim() || "Guest"} ${i}.${c.k.split(".").pop()}`;

async function listFor(store, slug, link, all, me, host) {
  const seen = {};
  const clips = await Promise.all(visible(link.data, all, me, host).map(async (c) => {
    seen[c.n] = (seen[c.n] || 0) + 1;
    const key = fileKey(slug, c.k);
    return { ...c, url: await store.getUrl(key), dl: await store.getUrl(key, fileName(c, seen[c.n])) };
  }));
  return { clips, total: count(all), max: MAX_CLIPS, perGuest: MAX_PER_GUEST };
}

export async function drop(request, q, hostKey) {
  const slug = q.get("slug") || "";
  const link = await loadLink(slug);
  if (!link || link.type !== "drop") return json(404, { error: GONE });
  const host = await isHostOf(link, hostKey);
  const store = blob();

  if (request.method === "GET") {
    const all = await loadResponses(slug);
    if (!store) return json(200, { clips: [], total: count(all), max: MAX_CLIPS, off: true });
    return json(200, await listFor(store, slug, link, all, q.get("me") || "", host));
  }
  if (request.method !== "POST") return json(405, { error: "Method not allowed" }, { allow: "GET, POST" });
  if (!store) return json(503, { error: NOT_SET_UP });

  let b = {};
  try { b = await request.json(); } catch {}
  const id = String(b.id || "");
  if (!RESPONDER_RE.test(id)) return json(400, { error: "Bad id" });
  const all = await loadResponses(slug);
  const row = all[id] || { n: "", c: [] };
  row.c ||= [];

  if (b.act === "start") {
    if (await limited(request, "drop", 120)) return json(429, { error: "Slow down a little and try again." });
    const t = TYPES[mime(b.type)];
    if (!t) return json(400, { error: "That kind of file can't be added. Try a video or a photo." });
    const size = Number(b.size);
    if (!(size > 0)) return json(400, { error: "That file is empty." });
    if (size > MAX_BYTES[t[0]]) return json(400, { error: t[0] === "v" ? "That video is too big. Keep it under 100 MB." : "That photo is too big. Keep it under 25 MB." });
    if (count(all) >= MAX_CLIPS) return json(409, { error: `This drop is full (${MAX_CLIPS} clips).` });
    if (row.c.length >= MAX_PER_GUEST) return json(409, { error: `That's ${MAX_PER_GUEST} from you. Remove one to add another.` });
    const k = `${rand(12)}.${t[1]}`;
    return json(200, { k, url: await store.putUrl(fileKey(slug, k)) });
  }

  if (b.act === "done") {
    const k = String(b.k || "");
    if (!FILE_RE.test(k)) return json(400, { error: "Bad file" });
    const ext = k.split(".").pop();
    const kind = Object.values(TYPES).find(([, e]) => e === ext)[0];
    if (!Object.values(all).some((r) => (r.c || []).some((c) => c.k === k))) {
      const sz = await store.size(fileKey(slug, k));
      if (sz == null) return json(400, { error: "The upload didn't finish. Try again." });
      const full = count(all) >= MAX_CLIPS || row.c.length >= MAX_PER_GUEST;
      if (!sz || sz > MAX_BYTES[kind] || full) {
        await store.del(fileKey(slug, k));
        return json(full ? 409 : 400, { error: full ? `This drop is full (${MAX_CLIPS} clips).` : "That file is too big." });
      }
      row.c.push({ k, t: kind, at: Date.now(), sz });
    }
    const n = str(b.n, 40);
    if (n) row.n = n;
    await saveResponse(link, id, row);
    all[id] = row;
    return json(200, await listFor(store, slug, link, all, id, host));
  }

  if (b.act === "del") {
    const k = String(b.k || "");
    const owner = Object.entries(all).find(([, r]) => (r.c || []).some((c) => c.k === k));
    if (!owner) return json(200, await listFor(store, slug, link, all, id, host));
    if (owner[0] !== id && !host) return json(403, { error: "Only the host can remove someone else's clip." });
    await store.del(fileKey(slug, k));
    const r = owner[1];
    r.c = r.c.filter((c) => c.k !== k);
    await saveResponse(link, owner[0], r.c.length ? r : null);
    if (r.c.length) all[owner[0]] = r; else delete all[owner[0]];
    return json(200, await listFor(store, slug, link, all, id, host));
  }

  return json(400, { error: "Unknown action" });
}

// When the host deletes the link, the files go too.
export async function dropFiles(slug, all) {
  const store = blob();
  if (!store) return;
  const keys = Object.values(all).flatMap((r) => (r.c || []).map((c) => fileKey(slug, c.k)));
  await Promise.allSettled(keys.map((k) => store.del(k)));
}
