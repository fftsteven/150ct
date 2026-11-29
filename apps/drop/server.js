// Video drop: the host asks one question and sends a link. Guests record a short answer
// (or add a photo or video) in the browser, and the host gets every clip back to save.
//
// data  { q, title, date, show }
//       q: the question. title: the event (optional). show: guests can watch everyone's clips too.
// row   { n: name, c: [{ k, t: "v" | "p", at, sz }] }   one guest's clips, newest last.
//       k is the file's name inside drop/<slug>/; the file itself lives in the bucket (core/blob.js).
//
// Files go straight from the browser to the bucket. /api/drop hands out the upload URL, then
// checks the file landed before listing it. Clips are deleted with the link, and the bucket's
// lifecycle rule deletes anything 30 days old as a backstop.
import { str } from "../../core/util.js";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_CLIPS = 50;
export const MAX_PER_GUEST = 10;
export const MAX_BYTES = { v: 100 * 1024 * 1024, p: 25 * 1024 * 1024 };
// What a browser may upload, and the file ending it's saved with.
export const TYPES = {
  "video/mp4": ["v", "mp4"], "video/webm": ["v", "webm"], "video/quicktime": ["v", "mov"],
  "image/jpeg": ["p", "jpg"], "image/png": ["p", "png"], "image/heic": ["p", "heic"],
  "image/heif": ["p", "heif"], "image/webp": ["p", "webp"], "image/gif": ["p", "gif"],
};
// The bucket's lifecycle rule deletes files this old, so stop listing them too.
export const KEEP_MS = 30 * 86400e3;
export const FILE_RE = /^[a-z0-9]{12}\.(mp4|webm|mov|jpg|png|heic|heif|webp|gif)$/;

const today = () => new Date().toISOString().slice(0, 10);

export default {
  type: "drop",

  clean(input) {
    const q = str(input.q, 140);
    if (!q) return [null, "Write a question for everyone to answer."];
    const date = DAY_RE.test(input.date || "") ? input.date : today();
    return [{ q, title: str(input.title, 80), date, show: input.show === true }, null];
  },

  eventDate: (data) => data.date,

  // Clips only come in through /api/drop, which checks the file first.
  respond: () => ({ error: "Use the record or upload button." }),

  // The count is public; the clips themselves come from /api/drop with signed URLs.
  view: (row) => ({ n: row.n, count: (row.c || []).length }),
};

export const mime = (t) => String(t || "").toLowerCase().split(";")[0].trim();
export const count = (all) => Object.values(all).reduce((s, r) => s + (r.c || []).length, 0);
export const fileKey = (slug, k) => `drop/${slug}/${k}`;

// Who may watch which clips: the host sees all, guests see their own, and everyone's if show is on.
export function visible(data, all, me, host) {
  const out = [];
  for (const [id, r] of Object.entries(all)) {
    const mine = id === me;
    if (!host && !mine && !data.show) continue;
    for (const c of r.c || []) if (Date.now() - c.at < KEEP_MS) out.push({ k: c.k, t: c.t, at: c.at, sz: c.sz, n: r.n || "", mine });
  }
  return out.sort((a, b) => a.at - b.at);
}
