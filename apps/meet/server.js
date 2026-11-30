// When works: the host picks days (and optionally an hour window). Guests mark when they're free.
//
// data  { title, days: ["YYYY-MM-DD", ...], hours: null | { "YYYY-MM-DD": [from, to] | [[from, to], ...] } }
//       hours null means whole days. Otherwise each day has its own time ranges (gaps allowed),
//       slots from..to-1 in each. One range is stored as [from, to], several as [[from, to], ...].
// row   { name, yes: [slot, ...], at }   slot is "YYYY-MM-DD" or "YYYY-MM-DDTHH"
// Times are wall-clock for the plan. No time zone conversion.
import { str } from "../../core/util.js";

const MAX_DAYS = 62;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const hh = (h) => String(h).padStart(2, "0");
const MAX_RANGES = 4;

// A day's hours as a list of [from, to] ranges, whichever way it was stored.
export const rangesOf = (w) => (Array.isArray(w?.[0]) ? w : [w]);

// Sorted, touching or overlapping ranges merged. Returns null if any range is bad.
function cleanRanges(w) {
  const list = Array.isArray(w) ? rangesOf(w) : [];
  if (!list.length || list.length > MAX_RANGES) return null;
  const out = [];
  for (const r of list.map((x) => (Array.isArray(x) ? x : [])).sort((a, b) => a[0] - b[0])) {
    const [f, t] = r;
    if (!Number.isInteger(f) || !Number.isInteger(t) || f < 0 || t > 24 || f >= t) return null;
    const last = out[out.length - 1];
    if (last && f <= last[1]) last[1] = Math.max(last[1], t); else out.push([f, t]);
  }
  return out.length === 1 ? out[0] : out;
}

export function slotsOf(data) {
  if (!data.hours) return data.days.slice();
  const out = [];
  for (const d of data.days) for (const [f, t] of rangesOf(data.hours[d])) for (let h = f; h < t; h++) out.push(`${d}T${hh(h)}`);
  return out;
}

export default {
  type: "meet",

  clean(input) {
    const e = {};
    e.title = str(input.title, 80);
    const days = [...new Set((Array.isArray(input.days) ? input.days : []).map(String))]
      .filter((d) => DAY_RE.test(d) && !isNaN(Date.parse(d)))
      .sort();
    if (!days.length) return [null, "Pick at least one day."];
    if (days.length > MAX_DAYS) return [null, `Pick ${MAX_DAYS} days or fewer.`];
    e.days = days;
    e.hours = null;
    if (input.hours && typeof input.hours === "object") {
      e.hours = {};
      for (const d of days) {
        const w = cleanRanges(input.hours[d]);
        if (!w) return [null, "Each time's end has to be after its start."];
        e.hours[d] = w;
      }
    }
    return [e, null];
  },

  eventDate: (data) => data.days[data.days.length - 1],

  respond(data, id, input, all, ctx = {}) {
    const name = str(input.name, 40) || (ctx.host ? "Host" : "");
    if (!name) return { error: "Add your name first." };
    const valid = new Set(slotsOf(data));
    const yes = [...new Set(Array.isArray(input.yes) ? input.yes.map(String) : [])].filter((s) => valid.has(s));
    return { row: yes.length ? { name, yes, at: Date.now() } : null };
  },

  view: (r) => ({ name: r.name, yes: r.yes || [] }),
};
