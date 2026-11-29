// Imposter: a party game room where each phone is its own secret card, so nobody has to sit out and moderate.
// The host makes one link, everyone opens it and types a name, and the host deals a round.
//   Imposter mode: everyone sees the secret word except the imposter(s). Talk, then vote out loud.
//   Mafia mode: each phone shows a role. At night everyone picks a name on their phone (so nobody can tell
//   who's who), and the morning shows who was taken. The group votes out loud and the host taps who went.
// The app only shuffles roles and does the narrator's bookkeeping. People still make every call.
//
// data  { title, mode, topics: [id], custom: [word], hint, imps, mafia (0 = auto), doctor, detective,
//         round, used: [word], deal }
// deal  { n, mode, players: [k], roles: { k: role }, first: k, reveal,
//         imposter: word, cat      mafia: night, out: [k | null] (one per day so far) }
// row   { k, n (name), r (deal number the picks belong to), acts: { night: k } }
//
// Roles, the word and night picks never leave the server except to the phone they belong to.
// Responder ids are never shown, not even to the host (GET ?me=<id> reveals that phone's card).
import { str, rand } from "../../core/util.js";
import { TOPICS } from "./words.js";

const MAX = 20;
const K_RE = /^p[a-z0-9]{5}$/;
const intIn = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const today = () => new Date().toISOString().slice(0, 10);
const rnd = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function cleanSettings(input, prev) {
  const p = prev || {};
  const has = (k) => input[k] !== undefined;
  const words = Array.isArray(input.custom) ? input.custom : typeof input.custom === "string" ? input.custom.split(/[\n,]/) : p.custom || [];
  const seen = new Set(), custom = [];
  for (const w of words) { const s = str(w, 40); if (s && !seen.has(s.toLowerCase())) { seen.add(s.toLowerCase()); custom.push(s); } if (custom.length >= 200) break; }
  let topics = has("topics") ? (Array.isArray(input.topics) ? input.topics : []).filter((t, i, a) => TOPICS[t] && a.indexOf(t) === i) : p.topics || Object.keys(TOPICS);
  if (!topics.length && !custom.length) topics = Object.keys(TOPICS);
  return {
    title: str(input.title, 80) || p.title || "Game night",
    mode: has("mode") ? (input.mode === "mafia" ? "mafia" : "imposter") : p.mode || "imposter",
    topics, custom,
    hint: has("hint") ? input.hint !== false : p.hint ?? true,
    imps: (has("imps") ? intIn(input.imps, 1, 3) : null) ?? p.imps ?? 1,
    mafia: (has("mafia") ? intIn(input.mafia, 0, 5) : null) ?? p.mafia ?? 0,
    doctor: has("doctor") ? input.doctor !== false : p.doctor ?? true,
    detective: has("detective") ? input.detective !== false : p.detective ?? true,
  };
}

// Pick a word nobody has had lately from the chosen topics and the host's own words.
function pickWord(s, used) {
  const pool = [...s.topics.flatMap((t) => TOPICS[t][1].map((w) => [w, TOPICS[t][0]])), ...s.custom.map((w) => [w, ""])];
  const recent = new Set(used);
  const fresh = pool.filter(([w]) => !recent.has(w));
  return (fresh.length ? fresh : pool)[rnd(fresh.length || pool.length)];
}

// Mafia count when the host leaves it on auto: about one in four.
export const autoMafia = (n) => Math.max(1, Math.round(n / 4));

function deal(data, keys) {
  const players = [...new Set((Array.isArray(keys) ? keys : []).filter((k) => K_RE.test(k)))].slice(0, MAX);
  const n = players.length, round = (data.round || 0) + 1;
  const order = shuffle(players.slice()), roles = {};
  if (data.mode === "imposter") {
    if (n < 3) return [null, "You need at least 3 players."];
    const imps = Math.max(1, Math.min(data.imps, Math.floor((n - 1) / 2)));
    order.forEach((k, i) => (roles[k] = i < imps ? "imp" : "crew"));
    const [word, cat] = pickWord(data, data.used || []);
    const crew = players.filter((k) => roles[k] === "crew");
    return [{ ...data, round, used: [...(data.used || []), word].slice(-120),
      deal: { n: round, mode: "imposter", players, roles, word, cat, first: crew[rnd(crew.length)], reveal: false } }, null];
  }
  if (n < 4) return [null, "Mafia needs at least 4 players."];
  const m = Math.min(data.mafia || autoMafia(n), Math.floor((n - 1) / 2));
  const special = [data.doctor && "doctor", data.detective && "detective"].filter(Boolean).slice(0, Math.max(0, n - m - 1));
  order.forEach((k, i) => (roles[k] = i < m ? "mafia" : special[i - m] || "town"));
  return [{ ...data, round, deal: { n: round, mode: "mafia", players, roles, first: null, reveal: false, night: 1, out: [] } }, null];
}

// Replay the game from the deal and everyone's night picks. Nothing here decides anything a person
// should: it only applies the picks people made and the votes the host tapped.
export function mafiaState(deal, all) {
  const rowOf = {};
  for (const r of Object.values(all)) if (r && r.k) rowOf[r.k] = r;
  const role = (k) => deal.roles[k];
  const pickOf = (k, N) => { const r = rowOf[k]; return r && r.r === deal.n ? r.acts?.[N] : undefined; };
  const alive = new Set(deal.players.filter((k) => rowOf[k])); // a player who left the room is out
  const nights = [];
  let winner = null, phase = "night", waiting = 0;
  const check = () => {
    const mob = [...alive].filter((k) => role(k) === "mafia").length;
    winner = mob === 0 ? "town" : mob >= alive.size - mob ? "mafia" : null;
    return winner;
  };
  if (!check()) for (let N = 1; N <= deal.night; N++) {
    const live = [...alive];
    const picks = Object.fromEntries(live.map((k) => [k, pickOf(k, N)]).filter(([, p]) => p && alive.has(p)));
    const mob = live.filter((k) => role(k) === "mafia");
    const targets = new Set(mob.map((k) => picks[k]));
    const target = targets.size === 1 && !targets.has(undefined) ? [...targets][0] : null;
    if (N === deal.night) waiting = live.filter((k) => !picks[k]).length;
    if (live.some((k) => !picks[k]) || !target) { phase = "night"; break; }
    const doc = live.find((k) => role(k) === "doctor");
    const taken = doc && picks[doc] === target ? null : target;
    if (taken) alive.delete(taken);
    nights.push({ N, taken });
    phase = "day";
    if (check()) break;
    if (N < deal.night) {
      const v = deal.out[N - 1];
      if (v && alive.has(v)) alive.delete(v);
      if (check()) break;
    }
  }
  if (winner) phase = "over";
  return { alive: [...alive], nights, phase, winner, waiting, pickOf };
}

export default {
  type: "imposter",
  private: true,

  // Create sends the settings. The host page sends { action } for everything after.
  clean(input, prev) {
    if (!prev) return [{ ...cleanSettings(input, null), round: 0, used: [], deal: null }, null];
    const d = prev.deal;
    switch (input.action) {
      case "deal": return deal(prev, input.players);
      case "reveal": return [d ? { ...prev, deal: { ...d, reveal: true } } : prev, null];
      case "end": return [{ ...prev, deal: null }, null];
      case "vote": {
        if (!d || d.mode !== "mafia") return [prev, null];
        if (Number(input.night) !== d.night) return [null, "Someone already moved the game on. Take a look and try again."];
        const k = input.k == null ? null : String(input.k);
        if (k !== null && !d.players.includes(k)) return [null, "Pick a player."];
        return [{ ...prev, deal: { ...d, out: [...d.out, k], night: d.night + 1 } }, null];
      }
      default: return [{ ...prev, ...cleanSettings(input, prev) }, null];
    }
  },

  eventDate: () => today(),

  // Join with a name, change it, leave, or make a night pick.
  respond(data, id, input, all) {
    const mine = all[id];
    if (input.leave) return { row: null };
    if (input.pick !== undefined) {
      const d = data.deal;
      if (!mine || !d || d.mode !== "mafia" || !d.players.includes(mine.k)) return { error: "You're not in this game." };
      if (Number(input.night) !== d.night) return { error: "That night is over." };
      const st = mafiaState(d, all);
      if (st.phase !== "night") return { error: "That night is over." };
      if (!st.alive.includes(mine.k)) return { error: "You're out, so no pick this time." };
      const k = String(input.pick), role = d.roles[mine.k];
      if (!st.alive.includes(k)) return { error: "Pick someone still in." };
      if (role === "mafia" && d.roles[k] === "mafia") return { error: "Pick someone who isn't mafia." };
      if (role !== "doctor" && role !== "mafia" && k === mine.k) return { error: "Pick someone else." };
      const acts = mine.r === d.n ? { ...(mine.acts || {}) } : {};
      if (acts[d.night] && role !== "mafia") return { error: "You already picked." };
      acts[d.night] = k;
      return { row: { ...mine, r: d.n, acts } };
    }
    const n = str(input.name, 24);
    if (!n) return { error: "Type your name." };
    const others = Object.entries(all).filter(([rid]) => rid !== id);
    if (others.some(([, r]) => r.n.toLowerCase() === n.toLowerCase())) return { error: `Someone's already called ${n}. Add a last initial.` };
    if (!mine && others.length >= MAX) return { error: `The room is full (${MAX} players).` };
    let k = mine?.k;
    if (!k) { const ks = new Set(others.map(([, r]) => r.k)); do k = "p" + rand(5); while (ks.has(k)); }
    return { row: { k, n, r: mine?.r || 0, acts: mine?.acts || {}, at: mine?.at || Date.now() } };
  },

  // Everyone sees who's in the room, in the order they joined.
  view: (r) => ({ k: r.k, n: r.n, at: r.at }),

  // What this phone may see: its own card, plus whatever the whole table is allowed to know.
  publicData(data, { me, all, host }) {
    const { deal: d, used, custom, ...pub } = data;
    pub.custom = host ? custom : [];
    pub.customN = custom.length;
    if (!d) return { ...pub, deal: null };
    const myK = me && all[me]?.k;
    const inDeal = !!myK && d.players.includes(myK);
    const role = inDeal ? d.roles[myK] : null;
    const out = { n: d.n, mode: d.mode, players: d.players, reveal: d.reveal, you: inDeal ? { k: myK, role } : null };
    if (d.mode === "imposter") {
      out.first = d.first;
      if (role === "crew") Object.assign(out.you, { word: d.word, cat: d.cat });
      if (role === "imp" && data.hint && d.cat) out.you.cat = d.cat;
      if (d.reveal) Object.assign(out, { imps: d.players.filter((k) => d.roles[k] === "imp"), word: d.word, cat: d.cat });
      return { ...pub, deal: out };
    }
    const st = mafiaState(d, all);
    Object.assign(out, {
      night: d.night, out: d.out, alive: st.alive, nights: st.nights, phase: st.phase, winner: st.winner, waiting: st.waiting,
      counts: { mafia: d.players.filter((k) => d.roles[k] === "mafia").length, doctor: Object.values(d.roles).includes("doctor"), detective: Object.values(d.roles).includes("detective") },
    });
    if (inDeal) {
      out.you.pick = st.pickOf(myK, d.night) || null;
      if (role === "mafia") {
        const team = d.players.filter((k) => d.roles[k] === "mafia");
        out.you.team = team;
        out.you.picks = Object.fromEntries(team.map((k) => [k, st.pickOf(k, d.night) || null]));
      }
      if (role === "detective") {
        out.you.checks = [];
        for (let N = 1; N <= d.night; N++) { const k = st.pickOf(myK, N); if (k) out.you.checks.push({ N, k, mafia: d.roles[k] === "mafia" }); }
      }
    }
    if (st.winner || d.reveal) out.roles = d.roles;
    return { ...pub, deal: out };
  },

  // Host removes a player by their key.
  responderFor(all, k) {
    return Object.keys(all).find((id) => all[id].k === k) || "";
  },
};
