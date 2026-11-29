import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/shared/tz.js";
import { timeZones } from "../core/mcp.js";
import { cityZone } from "../core/places.js";

const T = globalThis.TZ;

test("typed cities, aliases and IANA ids resolve", () => {
  assert.equal(T.fromText("Tokyo"), "Asia/Tokyo");
  assert.equal(T.fromText("Seoul, South Korea"), "Asia/Seoul");
  assert.equal(T.fromText("NYC"), "America/New_York");
  assert.equal(T.fromText("São Paulo"), "America/Sao_Paulo");
  assert.equal(T.fromText("Austin, TX"), "America/Chicago");
  assert.equal(T.fromText("Asia/Kolkata"), "Asia/Kolkata");
  assert.equal(T.fromText("Narnia"), "");
});

test("time zone names work in the same box", () => {
  assert.deepEqual(T.zoneMatches("pst"), [{ name: "Pacific Time", area: "Time zone", zone: "America/Los_Angeles" }]);
  assert.equal(T.zoneMatches("PDT")[0].zone, "America/Los_Angeles");
  assert.equal(T.zoneMatches("kst")[0].name, "Korea Time");
  assert.equal(T.zoneMatches("UTC+9")[0].zone, "Etc/GMT-9");
  assert.equal(T.zoneMatches("GMT+5:30")[0].zone, "Asia/Kolkata");
  assert.equal(T.wall("Etc/GMT-9", Date.UTC(2026, 0, 1, 0)).h, 9);
  assert.deepEqual(T.zoneMatches("Seoul"), []);
  assert.equal(T.fromText("Pacific Time"), "America/Los_Angeles");
  assert.ok(T.isZoneName("Pacific Time") && T.isZoneName("pst") && T.isZoneName("UTC+9") && !T.isZoneName("Seoul"));
});

test("guess from country, state and location", () => {
  assert.equal(T.guess({ cc: "US", state: "TN", lat: 36.16, lng: -86.78 }), "America/Chicago"); // Nashville
  assert.equal(T.guess({ cc: "US", state: "TN", lat: 35.96, lng: -83.92 }), "America/New_York"); // Knoxville
  assert.equal(T.guess({ cc: "JP" }), "Asia/Tokyo");
  assert.equal(T.guess({ cc: "ES", lat: 28.1, lng: -15.4 }), "Atlantic/Canary");
});

test("clock-change days have 23 and 25 hours", () => {
  assert.equal(T.hours("America/Los_Angeles", "2026-03-08").length, 23);
  assert.equal(T.hours("America/Los_Angeles", "2026-11-01").length, 25);
  assert.equal(T.hours("Asia/Kolkata", "2026-12-03").length, 24);
});

test("MCP converts a time and lists good hours without picking", () => {
  const a = timeZones({ people: [{ city: "Los Angeles", name: "Steven" }, { city: "Seoul" }], date: "2026-12-03", time: "17:00" });
  assert.deepEqual(a.structuredContent.times.map((x) => x.local), ["5 PM", "10 AM Fri"]);
  assert.ok(a.structuredContent.link.startsWith("https://150ct.com/tz?p="));
  const b = timeZones({ people: [{ city: "Los Angeles" }, { city: "Seoul" }, { city: "NYC" }], date: "2026-12-03" });
  assert.deepEqual(b.structuredContent.goodHours, ["3 PM", "4 PM", "5 PM", "6 PM"]);
  assert.ok(timeZones({ people: [{ city: "Narnia" }] }).isError);
});

test("city details use Google's zone, or retry and guess when the field is refused", async () => {
  const place = { id: "ChIJcity1234567", displayName: { text: "Nashville" }, formattedAddress: "Nashville, TN, USA", location: { latitude: 36.16, longitude: -86.78 },
    addressComponents: [{ shortText: "TN", types: ["administrative_area_level_1"] }, { shortText: "US", types: ["country"] }] };
  const masks = [];
  const refuse = async (url, o) => { masks.push(o.headers["x-goog-fieldmask"]); return masks.length === 1 ? new Response("{}", { status: 400 }) : new Response(JSON.stringify(place)); };
  assert.equal((await cityZone("ChIJcity1234567", "sess_12345678", "KEY", refuse)).zone, "America/Chicago");
  assert.ok(masks[0].includes("timeZone") && !masks[1].includes("timeZone"));
  const google = async () => new Response(JSON.stringify({ ...place, timeZone: { id: "America/Chicago" } }));
  assert.equal((await cityZone("ChIJcity1234567", "s", "KEY", google)).zone, "America/Chicago");
});
