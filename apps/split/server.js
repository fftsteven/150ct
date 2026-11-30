// Split: one shared tab for a trip, a dinner or a house. Anyone with the link adds what they paid
// and who it was for, and the page shows who owes who in the fewest payments.
//
// data  { title, cur: "USD" | ..., date, people: [{ id, name, venmo, cash, zelle }], np }
//       The host's starting list. np: next person number, so ids never repeat.
// row   { s: { "e:<id>": [expense | null, at], "p:<id>": [person | null, at] } }   the boxes this browser last set.
//       expense { what, amt (cents), by: personId, for: [personIds], pay?: true }   pay: a payback, not a cost.
//       person  { name, venmo, cash, zelle }   anyone can add a person or set their own pay handles.
//       zelle is a phone number or email, shown to copy (Zelle has no pay link). 150ct doesn't check any of them.
//       A page merges every row and the newest `at` for each box wins. null deletes.
import { str } from "../../core/util.js";

export const CURRENCIES = ["USD", "CAD", "EUR", "GBP", "AUD", "MXN", "JPY", "KRW", "INR"];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PEOPLE = 40;
const MAX_BOXES = 600;
const KEY_RE = /^(e|p):([a-z0-9]{1,16})$/;
const ID_RE = /^[a-z0-9]{1,16}$/;

const today = () => new Date().toISOString().slice(0, 10);
const handle = (v, re) => { const s = str(v, 32).replace(/^[@$]/, ""); return re.test(s) ? s : ""; };
const venmo = (v) => handle(v, /^[A-Za-z0-9_-]{2,30}$/);
const cash = (v) => handle(v, /^[A-Za-z][A-Za-z0-9_]{0,19}$/);
const zelle = (v) => {
  const s = str(v, 60);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return s;
  return /^\+?[\d\s().-]{7,20}$/.test(s) && s.replace(/\D/g, "").length >= 10 ? s : "";
};

function cleanPerson(p) {
  const name = str(typeof p === "string" ? p : p?.name, 24);
  return name ? { name, venmo: venmo(p?.venmo), cash: cash(p?.cash), zelle: zelle(p?.zelle) } : null;
}

function cleanPeople(raw, prev) {
  const known = new Set((prev?.people || []).map((p) => p.id));
  let np = prev?.np || 1;
  const people = [];
  for (const p of Array.isArray(raw) ? raw.slice(0, MAX_PEOPLE) : []) {
    const c = cleanPerson(p);
    if (!c) continue;
    const id = typeof p === "object" && known.has(p?.id) && !people.some((x) => x.id === p.id) ? p.id : "p" + np++;
    people.push({ id, ...c });
  }
  return [people, np];
}

function cleanExpense(v) {
  if (!v || typeof v !== "object") return null;
  const amt = Math.round(Number(v.amt));
  if (!Number.isInteger(amt) || amt < 1 || amt > 1e10) return null;
  if (!ID_RE.test(v.by || "")) return null;
  const fr = [...new Set(Array.isArray(v.for) ? v.for.filter((x) => ID_RE.test(x || "")) : [])].slice(0, MAX_PEOPLE);
  if (!fr.length) return null;
  const pay = v.pay === true;
  if (pay && (fr.length !== 1 || fr[0] === v.by)) return null;
  const what = str(v.what, 60) || (pay ? "" : "Something");
  if (pay) return { what, amt, by: v.by, for: fr, pay };
  // Extras: what someone had on top (a beer), taken off before the even split.
  const add = {};
  if (v.add && typeof v.add === "object" && !Array.isArray(v.add)) {
    for (const [id, c] of Object.entries(v.add)) {
      const n = Math.round(Number(c));
      if (fr.includes(id) && Number.isInteger(n) && n > 0) add[id] = n;
    }
  }
  if (Object.values(add).reduce((a, b) => a + b, 0) > amt) return null;
  return Object.keys(add).length ? { what, amt, by: v.by, for: fr, add } : { what, amt, by: v.by, for: fr };
}

export default {
  type: "split",

  clean(input, prev) {
    const [people, np] = cleanPeople(input.people, prev);
    if (people.length < 2) return [null, "Add at least two people."];
    const cur = CURRENCIES.includes(input.cur) ? input.cur : prev?.cur || "USD";
    const d = str(input.date, 10);
    const date = DAY_RE.test(d) && !isNaN(Date.parse(d)) ? d : prev?.date || today();
    const title = str(input.title, 80) || "Our tab";
    return [{ title, cur, date, people, np }, null];
  },

  eventDate: (data) => data.date || today(),

  // Save the boxes this browser changed: { s: { "e:k3x9": {...}, "e:old": null, "p:a1": {...} } }.
  respond(data, id, input, all) {
    const raw = input.s && typeof input.s === "object" && !Array.isArray(input.s) ? input.s : {};
    const s = { ...(all[id]?.s || {}) };
    const now = Date.now();
    let n = 0;
    for (const [k, v] of Object.entries(raw)) {
      const m = KEY_RE.exec(k);
      if (!m) continue;
      let val = null;
      if (v !== null) {
        val = m[1] === "e" ? cleanExpense(v) : cleanPerson(v);
        if (!val) return { error: m[1] === "e" ? "Add an amount, who paid and who it's for." : "Add a name." };
      }
      s[k] = [val, now];
      if (++n >= 100) break;
    }
    if (Object.keys(s).length > MAX_BOXES) return { error: "This tab is full." };
    return { row: Object.keys(s).length ? { s } : null };
  },

  // The tab is the group's: everyone sees everything.
  view: (r) => ({ s: r.s || {} }),
};

// Every row merged: the newest value for each box. The page has the same logic in lib.js.
export function merge(rows) {
  const best = {};
  for (const r of rows) for (const [k, [v, at]] of Object.entries(r.s || {})) if (!best[k] || at >= best[k][1]) best[k] = [v, at];
  return Object.fromEntries(Object.entries(best).filter(([, [v]]) => v != null).map(([k, [v]]) => [k, v]));
}
