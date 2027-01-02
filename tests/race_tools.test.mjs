// The tools that lay out, draw and drive the racing club's courses (tools/race, docs/222-racing.md).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PLAN, TOURS, judge, lay, roomOf, theCity } from "../tools/race/courses.mjs";
import { drive } from "../tools/race/drive.mjs";
import { mapOf } from "../tools/race/map.mjs";
import { RACE_PLACES } from "../docs/city/race-places.mjs";

const { courses } = JSON.parse(readFileSync(new URL("../docs/city/race-courses.json", import.meta.url), "utf8"));
//: A street of 10 m from west to east.
const street = (x, z) => x > 0 && x < 120 && Math.abs(z) < 5;

test("how far a place is from the kerb", () => {
  const room = roomOf(street, [-10, -20, 130, 20]);
  assert.ok(Math.abs(room(60, 0) - 5) < 0.6, `the middle: ${room(60, 0)}`); assert.ok(Math.abs(room(60, 3) - 2) < 0.6, `three meters aside: ${room(60, 3)}`); assert.equal(room(60, 9), 0, "no roadway");
});

test("a course is judged by its tightest bend and its narrowest place, and the ones there are pass", () => {
  const n = 120, r = 40, ring = { ring: true, laps: 1, length: 251, lap_m: 251, left: Array(n).fill(2), right: Array(n).fill(3), pts: [...Array(n)].map((_, i) => [Math.cos(i / n * 2 * Math.PI) * r, Math.sin(i / n * 2 * Math.PI) * r]) };
  const q = judge(ring); assert.ok(Math.abs(q.tightest_bend_m - r) < 1, `a circle of 40 m: ${q.tightest_bend_m}`); assert.equal(q.narrowest_m, 5);
  for (const c of courses) assert.ok(judge(c).tightest_bend_m > (c.id.includes("lombard") ? 3 : 5), `${c.id}: ${judge(c).tightest_bend_m}`);
  assert.deepEqual(new Set(courses.map((c) => c.id)), new Set(PLAN.map((p) => p.id)), "every plan is laid out"); for (const t of TOURS) for (const leg of t.legs) assert.ok(courses.some((c) => c.id === leg));
});

test("no course runs along an island or a curb with a car's side on it, where there is room on the other side", () => {
  // (Round the island at the end of Cervantes Boulevard it did: the car was in the sign that stands on it, every time.)
  for (const c of courses) { if (c.id.includes("lombard")) continue; const n = c.pts.length, shut = (i) => i >= 0 && i < n && Math.min(c.left[i], c.right[i]) < 0.3 && c.left[i] + c.right[i] > 1.5; for (let i = 0; i < n; i += 1) assert.ok(!(shut(i) && shut(i + 1) && shut(i + 2)), `${c.id} at ${c.pts[i]}: ${c.left[i]} and ${c.right[i]} m`); }
});

test("laid out again, a course is the one that is driven", () => {
  const live = theCity(), plan = PLAN.find((p) => p.id === "ghirardelli"), xs = plan.by.map((q) => q[0]), zs = plan.by.map((q) => q[1]), was = courses.find((c) => c.id === plan.id);
  const c = lay(live, roomOf((x, z) => live.city.kerbside.onRoad(x, z), [Math.min(...xs) - 60, Math.min(...zs) - 60, Math.max(...xs) + 60, Math.max(...zs) + 60]), plan);
  assert.equal(c.pts.length, was.pts.length); c.pts.forEach((p, i) => assert.ok(Math.hypot(p[0] - was.pts[i][0], p[1] - was.pts[i][1]) < 0.5, `place ${i}: ${p} and ${was.pts[i]}`));
});

test("a map of a small piece of street: where the roadway is, and its name", () => {
  const live = { city: { kerbside: { onRoad: street } }, streets: { nodes: [{ x: 0, z: 0 }, { x: 120, z: 0 }], edges: [[{ to: 1, drive: true, name: "Test Street" }], []] } };
  const { px, info } = mapOf(live, { id: "t", pts: [[10, 0], [110, 0]] }), at = (x, z) => px[Math.floor((z - info.z0) / info.R) * info.w + Math.floor((x - info.x0) / info.R)];
  assert.equal(px.length, info.w * info.h); assert.equal(at(60, 0), 150); assert.equal(at(60, 20), 238); assert.deepEqual(info.names, [["Test Street", 0, 0, 120, 0]]);
});

test("the first ten seconds of a race, driven in the city", async () => {
  const [r] = await drive("ghirardelli", { skills: [0.9], most: 180, calm: 10, say: () => {} });
  assert.ok(RACE_PLACES.some((p) => p.id === "ghirardelli")); assert.ok(r.s > 30, `${r.s} m along`); assert.equal(r.people, 0); assert.match(r.line, /^ghirardelli skill 0.9: place \d of \d/);
});
