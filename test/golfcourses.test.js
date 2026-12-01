import { test } from "node:test";
import assert from "node:assert/strict";
import { mockRedis } from "./mock-redis.js";

globalThis.__MOCK_REDIS = mockRedis();
const { searchCourses, getCourse, core } = await import("../core/golfcourses.js");

const holes = (n) => Array.from({ length: n }, (_, i) => ({ par: i % 4 === 3 ? 3 : 4, yardage: 380, handicap: [7, 1, 15, 11, 3, 17, 9, 13, 5, 8, 2, 16, 12, 4, 18, 10, 14, 6][i] }));
const SEARCH = { courses: [
  { id: "aaaa1111", club_name: "Rancho Park Golf Course", course_name: "Rancho Park Golf Course", location: { city: "Los Angeles", state: "CA" } },
  { id: "bbbb2222", club_name: "Rancho Park Golf Course", course_name: "Par 3", location: { city: "Los Angeles", state: "CA" } },
  { id: "cccc3333", club_name: "Rancho Park Golf Course", course_name: "Rancho Park", location: { city: "Bigfork", state: "MT" } },
  { id: "dddd4444", club_name: "Willow Creek", course_name: "Willow Creek", location: { city: "Los Angeles", state: "CA" } },
] };
const COURSE = { id: "aaaa1111", club_name: "Rancho Park Golf Course", course_name: "Rancho Park Golf Course", location: { city: "Los Angeles", state: "CA" },
  tees: { male: [{ tee_name: "Blue", course_rating: 71.2, slope_rating: 128, total_yards: 6585, number_of_holes: 18, par_total: 71, front_course_rating: 35.4, front_slope_rating: 126, holes: holes(18) }],
    female: [{ tee_name: "Blue", course_rating: 76.1, slope_rating: 130, holes: holes(18) }, { tee_name: "Red", course_rating: 73.1, slope_rating: 125, total_yards: 5800, holes: holes(18).map((h) => ({ ...h, handicap: 1 })) }] } };

test("search: drops golf words, sends the key, ranks same city first, caches", async () => {
  assert.equal(core("The Rancho Park Golf Course"), "rancho park");
  let calls = 0, sent;
  const fake = async (url, o) => { calls++; sent = { url, o }; return new Response(JSON.stringify(SEARCH)); };
  const out = await searchCourses("Rancho Park Golf Course", "11500 W Pico Blvd, Los Angeles, CA 90064", "KEY", fake);
  assert.equal(sent.o.headers.authorization, "Bearer KEY");
  assert.ok(sent.url.endsWith("/v1/search?search_query=rancho%20park"));
  assert.deepEqual(out.map((c) => c.id), ["aaaa1111", "bbbb2222", "cccc3333"], "LA first, Montana last, unrelated course dropped");
  assert.equal(out[1].name, "Rancho Park Golf Course · Par 3");
  await searchCourses("rancho park golf club", "", "KEY", fake);
  assert.equal(calls, 1, "same search from cache");
  assert.deepEqual(await searchCourses("GC", "", "KEY", fake), []);
});

test("course: tees with rating, slope, par and hole handicaps; bad handicaps dropped", async () => {
  let calls = 0;
  const fake = async () => { calls++; return new Response(JSON.stringify(COURSE)); };
  const c = await getCourse("AAAA1111", "KEY", fake);
  assert.equal(c.tees.length, 3);
  const [blue, blueW, red] = c.tees;
  assert.deepEqual([blueW.name, red.name], ["Blue (W)", "Red"], "women's tee with a men's name gets (W)");
  assert.deepEqual([blue.name, blue.g, blue.rating, blue.slope, blue.yards, blue.holes, blue.fr, blue.fs], ["Blue", "m", 71.2, 128, 6585, 18, 35.4, 126]);
  assert.equal(blue.par.length, 18); assert.equal(blue.si[1], 1);
  assert.equal(red.si, null, "repeated hole handicaps are not used");
  await getCourse("aaaa1111", "KEY", fake);
  assert.equal(calls, 1, "cached");
  assert.equal(await getCourse("../x", "KEY", fake), null);
});
