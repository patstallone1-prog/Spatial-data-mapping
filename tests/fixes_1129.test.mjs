// 2026-11-29's fixes that live in the page and the city's view, pinned where they are made:
// no car on a straight line through the district, a lost car stood still, the ground asked what
// it is before anything is picked from it, a stored house's floor open over its entrance stair.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const FLEET = read("docs/city/fleet.mjs"), VIEW = read("docs/city/view.mjs");
const M23 = read("src/smc/renderer/page/module/23-pins-1-2-and-3.js"), M30 = read("src/smc/renderer/page/module/30-the-living-city.js");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };

test("a trip with no lawful way by the streets has no route: never a straight line end to end", () => {
  const leg = cut(FLEET, "  legRoute(leg) {", "  // -- days ---");
  // (``goal``: the far spot's node, or the street end it is driven in from -- docs/118 driveOut.)
  assert.match(leg, /else if \(start !== goal\) \{ leg\.route = null; return null; \}/);
  assert.match(leg, /const goal = intoOf \? intoOf\.node : b\.node;/);
  assert.doesNotMatch(leg, /push\(n\.x, n\.z, 3, "residential", b\.node\)/, "the straight line to the far node");
  // What reads a route already takes "none" (two pieces of the district were always that).
  assert.match(VIEW, /if \(!route \|\| route\.length < 1\) (continue;|\{[^}]*budgetPlans[\s\S]{0,400}?\n\s*continue;)/);
});

test("a car whose place has gone far off stands where it is, or is there unseen; none steps into a wall", () => {
  const glide = cut(VIEW, "  function glideCar(v, now, dt) {", "  //: The first and last few metres of a leg");
  assert.match(VIEW, /CAR_LOST_M = \d+/);
  assert.match(glide, /if \(d >= CAR_LOST_M\) \{\s*if \(unseenAt\(g\.x, g\.z\)\) \{ g\.x = v\.x; g\.z = v\.z;/);
  assert.match(glide, /v\.lostJump = true; return; \}/);
  // The close lock too: it brought a car to its place in a straight line at its pace.
  const lock = cut(VIEW, 'const carsLock = closeLock("cars", {', "  //: Who you are talking with");
  // (And, docs/119, never off the road as drawn: the wall rule is the first of the two.)
  assert.match(lock, /open: \(x, z, v\) => \(?!wallAt\(x, z\) \|\| Boolean\(wallAt\(v\.x, v\.z\)\)/);
  assert.match(lock, /free: \(v\) => Boolean\(v\.lostJump\)/);
  assert.match(glide, /v\.moving = false; v\.speed = 0;\s*return;\s*\}/);
  assert.match(glide, /wallAt\(to\[0\], to\[1\]\) && !wallAt\(g\.x, g\.z\) && !wallAt\(v\.x, v\.z\)/);
  // The lost-car rule comes before any step is taken.
  assert.ok(glide.indexOf("d >= CAR_LOST_M") < glide.indexOf("wheelStep(g.x, g.z, v.x, v.z, v.yaw, (Math.max"));
});

test("the ground says what it is: a painted lane is concrete, a road asphalt, the unknown nothing", () => {
  const kbGroundKindOf = new Function(`${cut(M30, "function kbGroundKindOf", "//: The attached region")}\nreturn kbGroundKindOf;`)();
  assert.equal(kbGroundKindOf("yard"), "turf");
  assert.equal(kbGroundKindOf("inferred:grass"), "turf");
  assert.equal(kbGroundKindOf("median_soil"), "soil");
  assert.equal(kbGroundKindOf("tree_pit|oak"), "soil");
  assert.equal(kbGroundKindOf("beach"), "sand");
  for (const s of ["walk", "median", "plaza", "front_walk", "parking_lot", "neutral_ground", "inferred:paving", "inferred:asphalt", "court"]) assert.equal(kbGroundKindOf(s), "concrete", s);
  assert.equal(kbGroundKindOf("park"), "turf");
  for (const s of ["", null, undefined, "terrain", "nature_terrain", "water"]) assert.equal(kbGroundKindOf(s), null, String(s));
  // The page asks the region the walker is in, and the road and anything laid over the ground first.
  const kind = cut(M30, "groundKind", "kbGroundKindOf(info.surface)");
  assert.match(kind, /walkerGroundInfo/);
});

test("nothing is picked from ground the page does not know, and a click on nothing says so", () => {
  assert.match(VIEW, /const known = GROUND_SURFACE\[ctx\.groundKind\?\.\(x, z\)\];\s*const g = known \? P\.ground\(known\) : null;/);
  assert.doesNotMatch(VIEW, /ctx\.groundKind\?\.\(x, z\) \?\? "turf"/, "unknown ground was a lawn");
  assert.match(VIEW, /takes\?\.find\(\(t\) => !t\.needs\)\?\.item \|\| null; \} catch \{ take = null; \} return take;/);
  assert.match(VIEW, /notify\("Nothing within reach to pick up there\."\)/);
  assert.match(VIEW, /now - nothingSaid > 4000/);
});

test("a stored house's floor is cut open over its entrance stair, a little wider than the stair", () => {
  assert.match(M23, /interiorsBuilt\.add\(entry\);\n    openFloorsOverEntryStairs\(entry, interior\.group, floorY\);/);
  const src = cut(M23, "const ENTRY_STAIR_FLOOR_M", "function openFloorsOverEntryStairs");
  const STEP_TREAD_M = 0.3;
  const stoopCutRing = (door) => (door.stoopPlan ? [[0, 0]] : null);
  const { entryStairRings } = new Function("stoopCutRing", "STEP_TREAD_M", `${src}\nreturn { entryStairRings };`)(stoopCutRing, STEP_TREAD_M);
  const door = { cx: 10, cz: 5, ux: 1, uz: 0, nx: 0, nz: 1, stoopPlan: { width: 1.4, steps: 6 } };
  const rings = entryStairRings({ doors: [door, { cx: 0, cz: 0, ux: 1, uz: 0, nx: 0, nz: 1, stoopPlan: null }] });
  assert.equal(rings.length, 1, "only a door with a stair");
  const xs = rings[0].map((p) => p[0]), zs = rings[0].map((p) => p[1]);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 1.4 && Math.max(...xs) - Math.min(...xs) < 1.7, "the stair's width and a pad");
  assert.ok(Math.min(...zs) < 5 && Math.abs(Math.max(...zs) - (5 + 6 * 0.3 + 0.02 + 0.06)) < 1e-9, "from the wall in to the stair's top");
  const open = cut(M23, "function openFloorsOverEntryStairs", "window.kerbsideEntryStairs");
  assert.match(open, /mesh\.geometry\?\.type !== "ShapeGeometry"/);
  assert.match(open, /cutCoverBy\(\{ geometry: baked, matrixWorld: identity \}, inside, ENTRY_STAIR_FINE_M\)/);
});
