// Golf: one shared scorecard for a round. The host sets the course, players and par for each hole,
// then sends one link. Anyone with the link can tap in scores for anyone, hole by hole, and everyone
// sees the same card and leaderboard. Last write wins per box.
//
// data  { title, course, date, holes: 9 | 18, par: [3..6] x holes, players: [{ id, name, hcp }],
//         tee, rating, slope, si, skins, np }   tee: the tees' name when picked from the course lookup.
//       hcp: handicap index (one decimal, negative for a plus handicap) or null. rating/slope: the tees'
//       course rating and slope from the scorecard, or null. si: each hole's handicap (stroke index,
//       1 = hardest) or null, only kept when every hole has a different one. np: next player number,
//       so ids never repeat. tees: the course's tees from the lookup (see cleanTees); a player's t names theirs.
//       hc: handicaps are on, so players can add their own index on the link. The page turns index + rating/slope into a course handicap and puts the
//       strokes on the hardest holes (lib.js).
// row   { s: { "<playerId>:<hole>": [strokes | null, at], "par:<hole>": [3..6, at], "hcp:<playerId>": [index, at] } }   the boxes this browser
//       last set. Par starts as data.par (4 unless the host or an AI app set it) and anyone can change it on the hole.
//       A page merges every row and the newest `at` for each box wins. null clears a box.
import { str } from "../../core/util.js";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PLAYERS = 24;
const KEY_RE = /^(p\d{1,3}|par):(\d{1,2})$/;
const HCP_RE = /^hcp:(p\d{1,3})$/;

const today = () => new Date().toISOString().slice(0, 10);
const intIn = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const blank = (v) => v == null || String(v).trim() === "";
// One decimal, inside the range, or null.
const tenth = (v, lo, hi) => { if (blank(v)) return null; const n = Math.round(Number(v) * 10) / 10; return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
// Hole handicaps: one per hole, 1 to 18, no repeats. Anything less and strokes are spread evenly instead.
// The course's tees from the lookup, already cut to this round's holes (and front nine ratings for 9),
// so each player can play their own: [{ name, rating, slope, par, si, yards }].
function cleanTees(raw, holes) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const t of raw.slice(0, 10)) {
    const name = str(t?.name, 30);
    if (!name || out.some((x) => x.name === name)) continue;
    const arr = (a, lo, hi) => Array.isArray(a) && a.length >= holes ? a.slice(0, holes).map((v) => intIn(v, lo, hi)) : null;
    const par = arr(t.par, 3, 6), yards = arr(t.yards, 40, 800);
    out.push({
      name, rating: tenth(t.rating, 20, 90), slope: intIn(blank(t.slope) ? null : Number(t.slope), 55, 155),
      par: par && par.every((v) => v != null) ? par : null, si: cleanSi(t.si, holes),
      yards: yards && yards.every((v) => v != null) ? yards : null,
    });
  }
  return out;
}
function cleanSi(raw, holes) {
  if (!Array.isArray(raw)) return null;
  const si = Array.from({ length: holes }, (_, i) => intIn(raw[i], 1, 18));
  return si.every((n) => n != null) && new Set(si).size === holes ? si : null;
}

function cleanPlayers(raw, prev) {
  const known = new Set((prev?.players || []).map((p) => p.id));
  let np = prev?.np || 1;
  const players = [];
  for (const p of Array.isArray(raw) ? raw.slice(0, MAX_PLAYERS) : []) {
    const name = str(typeof p === "string" ? p : p?.name, 24);
    if (!name) continue;
    const id = typeof p === "object" && known.has(p?.id) && !players.some((x) => x.id === p.id) ? p.id : "p" + np++;
    const h = typeof p === "object" ? tenth(p?.hcp, -10, 54) : null;
    const t = typeof p === "object" ? str(p?.t, 30) : "";
    players.push({ id, name, hcp: h, ...(t ? { t } : {}) });
  }
  return [players, np];
}

export default {
  type: "golf",

  // Create and edit send the whole form. Players keep their id across edits so scores stay put.
  clean(input, prev) {
    const holes = Number(input.holes) === 9 ? 9 : 18;
    const parIn = Array.isArray(input.par) ? input.par : [];
    const par = Array.from({ length: holes }, (_, i) => intIn(parIn[i], 3, 6) ?? 4);
    const [players, np] = cleanPlayers(input.players, prev);
    if (!players.length) return [null, "Add at least one player."];
    const course = str(input.course, 120);
    const d = str(input.date, 10);
    const date = DAY_RE.test(d) && !isNaN(Date.parse(d)) ? d : prev?.date || today();
    const title = str(input.title, 80) || course.split(",")[0].trim() || "Golf round";
    const rating = tenth(input.rating, 20, 90), slope = intIn(blank(input.slope) ? null : Number(input.slope), 55, 155);
    const si = cleanSi(input.si, holes);
    const tees = cleanTees(input.tees, holes);
    const names = new Set(tees.map((t) => t.name));
    for (const p of players) if (p.t && !names.has(p.t)) delete p.t;
    return [{ title, course, tee: str(input.tee, 30), tees, date, holes, par, players, rating, slope, si,
      hc: input.hc === true || players.some((p) => p.hcp != null) || slope != null || si != null, skins: input.skins === true, np }, null];
  },

  eventDate: (data) => data.date || today(),

  // Save the boxes this browser changed: { s: { "p1:7": 5, "p2:7": null, "par:7": 3 } }.
  respond(data, id, input, all) {
    const raw = input.s && typeof input.s === "object" && !Array.isArray(input.s) ? input.s : {};
    const ids = new Set(data.players.map((p) => p.id));
    const s = { ...(all[id]?.s || {}) };
    const now = Date.now();
    let n = 0;
    for (const [k, v] of Object.entries(raw)) {
      // A player's handicap index, typed by anyone on the link: { "hcp:p2": 7.2 }. null clears it.
      const hm = HCP_RE.exec(k);
      if (hm) {
        if (!ids.has(hm[1])) continue;
        const h = v === null ? null : tenth(v, -10, 54);
        if (v !== null && h == null) return { error: "Handicap index goes from +10 to 54." };
        s[k] = [h, now];
        continue;
      }
      const m = KEY_RE.exec(k);
      if (!m || (m[1] !== "par" && !ids.has(m[1]))) continue;
      const hole = Number(m[2]);
      if (hole < 1 || hole > data.holes) continue;
      if (m[1] === "par") { if (intIn(v, 3, 6) == null) return { error: "Par goes from 3 to 6." }; }
      else if (v !== null && intIn(v, 1, 20) == null) return { error: "Scores go from 1 to 20." };
      s[k] = [v, now];
      if (++n >= MAX_PLAYERS * 18) break;
    }
    // Drop boxes for players or holes that no longer exist.
    for (const k of Object.keys(s)) {
      const hm = HCP_RE.exec(k);
      if (hm) { if (!ids.has(hm[1])) delete s[k]; continue; }
      const m = KEY_RE.exec(k);
      if (!m || (m[1] !== "par" && !ids.has(m[1])) || Number(m[2]) > data.holes) delete s[k];
    }
    return { row: Object.keys(s).length ? { s } : null };
  },

  // The card is the group's: everyone sees every score.
  view: (r) => ({ s: r.s || {} }),
};

// Every row merged: the newest value for each box. Used by tests; the page has the same logic.
export function merge(rows) {
  const best = {};
  for (const r of rows) for (const [k, [v, at]] of Object.entries(r.s || {})) if (!best[k] || at >= best[k][1]) best[k] = [v, at];
  return Object.fromEntries(Object.entries(best).filter(([, [v]]) => v != null).map(([k, [v]]) => [k, v]));
}
