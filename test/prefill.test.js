import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import "../public/shared/prefill.js";

const P = globalThis.Prefill;
const qs = (o) => "?" + new URLSearchParams(o);

test("no params, or only unknown params, means no prefill", () => {
  for (const tool of ["potluck", "meet", "gift", "registry", "squares", "golf", "split", "tz", "grams", "eat", "imposter"]) {
    assert.equal(P.read(tool, ""), null, tool);
    assert.equal(P.read(tool, "?utm_source=x&foo=bar&edit="), null, tool);
  }
  assert.equal(P.read("nope", "?title=x"), null);
});

test("lists split on commas, or on | when items have commas, and repeat keys", () => {
  assert.deepEqual(P.list("?names=Mom, Dad ,,Jess", "names"), ["Mom", "Dad", "Jess"]);
  assert.deepEqual(P.list("?dishes=Mac, cheese|Pie", "dishes"), ["Mac, cheese", "Pie"]);
  assert.deepEqual(P.list("?names=Ann&names=Bo", "names"), ["Ann", "Bo"]);
  assert.deepEqual(P.list("?names=Ann,ann,Bo", "names"), ["Ann", "Bo"], "duplicates dropped");
});

test("dates and times are validated", () => {
  assert.equal(P.date("2026-12-05"), "2026-12-05");
  assert.equal(P.date("2026-02-30"), "");
  assert.equal(P.date("12/5/2026"), "");
  assert.equal(P.time("18:30"), "18:30");
  assert.equal(P.time("6:30pm"), "18:30");
  assert.equal(P.time("6pm"), "18:00");
  assert.equal(P.time("12am"), "00:00");
  assert.equal(P.time("noon"), "12:00");
  assert.equal(P.time("25:00"), "");
  assert.equal(P.time("6"), "");
});

test("potluck", () => {
  const p = P.read("potluck", qs({ title: "Friendsgiving", date: "2026-11-26", time: "5pm", where: "Sam's", dishes: "Turkey,Pie,Rolls", note: "Bring\nchairs" }));
  assert.deepEqual(p, { title: "Friendsgiving", date: "2026-11-26", time: "17:00", where: "Sam's", note: "Bring\nchairs", dishes: ["Turkey", "Pie", "Rolls"] });
  assert.deepEqual(P.read("potluck", "?date=tomorrow&title=X"), { title: "X" }, "bad date dropped");
});

test("meet: days, ranges, past days skipped, hours", () => {
  const m = P.read("meet", qs({ title: "Dinner", days: "2026-12-04,2026-12-01..2026-12-03,2026-11-01,junk", hours: "5pm-10pm" }), "2026-11-29");
  assert.deepEqual(m, { title: "Dinner", days: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"], hours: [17, 22] });
  assert.deepEqual(P.read("meet", "?days=2026-12-04&hours=18-0", "2026-11-29").hours, [18, 24], "midnight end");
  assert.equal(P.read("meet", "?days=2026-12-04&hours=22-18", "2026-11-29").hours, undefined, "backwards hours dropped");
  assert.equal(P.read("meet", "?days=2026-12-01..2027-12-01", "2026-11-29").days.length, 62, "ranges are capped");
});

test("gift: names, budget, keep-apart pairs by name", () => {
  const g = P.read("gift", qs({ names: "Mom,Dad,Jess,Rachel", budget: "$50", apart: "mom/dad,Jess/Nobody,Jess/Jess" }));
  assert.deepEqual(g, { names: ["Mom", "Dad", "Jess", "Rachel"], budget: "$50", apart: [[0, 1]] });
});

test("registry: names, prices and only http links", () => {
  const r = P.read("registry", qs({ title: "Baby shower", gifts: "Stroller~$189~https://example.com/s|Car seat|Bad~x~javascript:alert(1)", surprise: "1" }));
  assert.equal(r.title, "Baby shower");
  assert.equal(r.surprise, true);
  assert.deepEqual(r.gifts.map((g) => [g.n, g.price, g.url]), [["Stroller", "189", "https://example.com/s"], ["Car seat", "", ""], ["Bad", "", ""]]);
});

test("squares, golf, split", () => {
  assert.deepEqual(P.read("squares", qs({ top: "Chiefs", side: "Eagles", cost: "$5" })), { top: "Chiefs", side: "Eagles", cost: "$5" });
  const g = P.read("golf", qs({ course: "Rancho Park", players: "Steven:12,Dan,Priya:-2,Leo:99", holes: "9", skins: "yes", par: "4,4,3,5,4,4,3,4,5" }));
  assert.deepEqual(g.players, [{ name: "Steven", hcp: 12 }, { name: "Dan", hcp: null }, { name: "Priya", hcp: -2 }, { name: "Leo", hcp: null }]);
  assert.equal(g.holes, 9); assert.equal(g.skins, true); assert.equal(g.hcp, true);
  assert.deepEqual(g.par, [4, 4, 3, 5, 4, 4, 3, 4, 5], "repeated pars kept");
  assert.equal(P.read("golf", "?holes=12&par=4,4"), null, "bad holes and pars dropped");
  const s = P.read("split", qs({ title: "Tahoe", people: "Me,Sam,Jo", cur: "eur" }), ["USD", "EUR"]);
  assert.deepEqual(s, { title: "Tahoe", people: ["Me", "Sam", "Jo"], cur: "EUR" });
  assert.equal(P.read("split", "?cur=BTC", ["USD"]), null);
});

test("tz, grams, eat", () => {
  assert.deepEqual(P.read("tz", qs({ cities: "Los Angeles,Seoul,Seoul", names: "Steven,Jin,Min", date: "2026-12-03" })),
    { people: [{ n: "Steven", c: "Los Angeles" }, { n: "Jin", c: "Seoul" }, { n: "Min", c: "Seoul" }], date: "2026-12-03" });
  const keys = ["flour", "sugar", "butter", "salt"];
  assert.deepEqual(P.read("grams", qs({ recipe: "flour:2:cup,sugar:1/2:cups,butter:1 1/2:tablespoons,salt:1:pinch,lard:1:cup" }), keys).items,
    [{ k: "flour", q: 2, u: "cup" }, { k: "sugar", q: 0.5, u: "cup" }, { k: "butter", q: 1.5, u: "tbsp" }]);
  assert.deepEqual(P.read("grams", "?ing=butter", keys), { ing: "butter" });
  assert.equal(P.read("grams", "?ing=lard", keys), null);
  assert.deepEqual(P.read("eat", qs({ opener: "Dinner Friday?", places: "Sonoratown|Kato" })), { opener: "Dinner Friday?", places: ["Sonoratown", "Kato"] });
});

test("markup comes back as plain text, control characters and length are cut", () => {
  const x = P.read("potluck", qs({ title: '<img src=x onerror=alert(1)>\u0000' + "a".repeat(200) }));
  assert.ok(x.title.startsWith("<img src=x onerror=alert(1)>"), "kept as text; pages put it in .value or esc()");
  assert.equal([...x.title].length, 80);
  assert.ok(!/\u0000/.test(x.title));
});

test("every setup page loads prefill and reads its own tool", async () => {
  for (const tool of ["potluck", "meet", "gift", "registry", "squares", "golf", "split", "tz", "grams", "eat", "imposter"]) {
    const html = await readFile(`public/apps/${tool}/new.html`, "utf8");
    assert.ok(html.includes('<script src="/shared/prefill.js"></script>'), tool);
    assert.ok(html.includes(`Prefill.read("${tool}"`), tool);
  }
});

test("imposter: game, topics, own words, counts and switches", () => {
  const T = ["food", "animals", "jobs"];
  assert.deepEqual(P.read("imposter", qs({ game: "Imposter", topics: "Food,cars,animals", words: "Lakers|Tahoe cabin", imposters: "2", hint: "0" }), T),
    { mode: "imposter", topics: ["food", "animals"], words: ["Lakers", "Tahoe cabin"], imps: 2, hint: false });
  assert.deepEqual(P.read("imposter", qs({ game: "mafia", mafia: "2", detective: "no", doctor: "1", title: "Friday" }), T),
    { title: "Friday", mode: "mafia", mafia: 2, doctor: true, detective: false });
  assert.equal(P.read("imposter", qs({ game: "chess", imposters: "9", mafia: "0" }), T), null);
});
