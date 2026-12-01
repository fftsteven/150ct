// Golf course lookup for Scorecard. GolfCourseAPI (golfcourseapi.com) gives each course's tees with
// course rating, slope, and every hole's par and handicap. The key stays on the server (GOLFCOURSEAPI_KEY).
//
// GET /api/golf?q=<course name>&area=<city, state>  -> { courses: [{ id, name, area }] }   best match first
// GET /api/golf?id=<course id>                      -> { course: { id, name, tees: [Tee] } }
//   Tee { name, g: "m" | "f", rating, slope, yards, holes, par: [], si: [], yd: [], fr, fs }  yd: yards per hole, fr/fs: front nine rating/slope
//
// Answers are kept in Redis for 30 days, so a course costs one lookup however many rounds are played on it.
// The free plan allows 35 lookups a day; if it runs out the page just keeps the typed setup.

import { redis } from "./store.js";

const BASE = "https://api.golfcourseapi.com/v1";
const ID_RE = /^[0-9abcdefghjkmnpqrstvwxyz]{8}$/;
const TTL = 30 * 86400;

export const courseKey = () => (typeof process !== "undefined" && process.env && process.env.GOLFCOURSEAPI_KEY) || "";

const ck = (kind, v) => `150ct:golfapi2:${kind}:${v}`;
async function cached(key, fn) {
  try { const hit = await redis().get(key); if (hit) return typeof hit === "string" ? JSON.parse(hit) : hit; } catch {}
  const out = await fn();
  if (out != null) try { await redis().set(key, JSON.stringify(out), { ex: TTL }); } catch {}
  return out;
}

async function get(path, key, fetcher) {
  const r = await fetcher(BASE + path, { headers: { authorization: "Bearer " + key } });
  if (!r.ok) throw new Error("golfcourseapi " + r.status);
  return r.json();
}

// "Rancho Park Golf Course" -> "rancho park". Their search matches club or course names.
const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const GENERIC = /\b(golf|course|club|country|cc|gc|links|the|municipal|muni|resort|and|at|of)\b/g;
export const core = (s) => words(s).replace(GENERIC, " ").replace(/\s+/g, " ").trim();

const label = (c) => {
  const club = String(c.club_name || "").trim(), course = String(c.course_name || "").trim();
  return !course || words(course) === words(club) ? club : !club || words(club).includes(words(course)) ? club || course : club + " · " + course;
};
const areaOf = (c) => [c.location?.city, c.location?.state].filter(Boolean).join(", ");

// Best first: name words in common, then same city or state as the place Google gave.
function rank(list, q, area) {
  const qw = new Set(core(q).split(" ").filter(Boolean)), aw = words(area);
  const score = (c) => {
    const nw = [...new Set(core(c.club_name + " " + c.course_name).split(" "))];
    let s = nw.filter((w) => qw.has(w)).length * 10;
    const city = words(c.location?.city), st = words(c.location?.state);
    if (city && aw.includes(city)) s += 6;
    if (st && aw.split(" ").includes(st)) s += 2;
    return s;
  };
  return list.map((c) => [score(c), c]).filter(([s]) => s >= 10).sort((a, b) => b[0] - a[0]).map(([, c]) => c);
}

export async function searchCourses(q, area, key, fetcher = fetch) {
  const term = core(q) || words(q);
  if (term.length < 3) return [];
  const list = await cached(ck("q", term), async () => {
    const j = await get("/search?search_query=" + encodeURIComponent(term), key, fetcher);
    return (j.courses || []).slice(0, 25).map((c) => ({
      id: String(c.id || ""), club_name: c.club_name || "", course_name: c.course_name || "",
      location: { city: c.location?.city || "", state: c.location?.state || "" },
    })).filter((c) => ID_RE.test(c.id));
  });
  return rank(list, q, area).slice(0, 6).map((c) => ({ id: c.id, name: label(c).slice(0, 80), area: areaOf(c).slice(0, 80) }));
}

const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

function cleanTee(t, g) {
  const holes = Array.isArray(t.holes) ? t.holes : [];
  const n = holes.length >= 18 ? 18 : holes.length >= 9 ? 9 : 0;
  if (!n) return null;
  const par = holes.slice(0, n).map((h) => num(h.par, 3, 6) ?? 4);
  const si = holes.slice(0, n).map((h) => num(h.handicap, 1, 18));
  const yd = holes.slice(0, n).map((h) => num(h.yardage, 40, 800));
  const good = si.every((x) => x != null) && new Set(si).size === n;
  return {
    name: String(t.tee_name || (g === "f" ? "Forward" : "Tees")).slice(0, 30), g,
    rating: num(t.course_rating, 20, 90), slope: num(t.slope_rating, 55, 155),
    yards: num(t.total_yards, 500, 9000), holes: n, par, si: good ? si : null, yd: yd.every((x) => x != null) ? yd : null,
    fr: num(t.front_course_rating, 20, 50), fs: num(t.front_slope_rating, 55, 155),
  };
}

export async function getCourse(id, key, fetcher = fetch) {
  if (!ID_RE.test(String(id || "").toLowerCase())) return null;
  id = String(id).toLowerCase();
  return cached(ck("c", id), async () => {
    const j = await get("/courses/" + id, key, fetcher);
    const c = j.course || j;
    const tees = [
      ...(c.tees?.male || []).map((t) => cleanTee(t, "m")),
      ...(c.tees?.female || []).map((t) => cleanTee(t, "f")),
    ].filter(Boolean);
    // Men's and women's ratings often share a tee name ("Blue"); the women's one gets "(W)" so each is its own pick.
    const men = new Set(tees.filter((t) => t.g === "m").map((t) => t.name));
    for (const t of tees) if (t.g === "f" && men.has(t.name)) t.name = (t.name.slice(0, 26) + " (W)");
    tees.splice(16);
    return { id, name: label(c).slice(0, 80), area: areaOf(c).slice(0, 80), tees };
  });
}
