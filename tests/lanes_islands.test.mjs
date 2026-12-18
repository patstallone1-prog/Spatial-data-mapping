// The lanes' paint carried on to the islands built (module 15, docs/136a): a line that ends with an
// island's nose straight ahead, over the roadway, meets the nose; one with a junction, a crossing,
// a cross street or the kerb between, or nothing ahead, is left as it is.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { LANE, ISLAND_EDGE_COST_S, ISLAND_LANE_CLEAR_M, Streets, islandSpans, laneClearOfIslands, laneOffset, setLaneIslands } from "../docs/city/people.mjs";

const M15 = readFileSync(new URL("../src/smc/renderer/page/module/15-interchanges-every-deck-s-height.js", import.meta.url), "utf8");
const a = M15.indexOf("//: ---- lines to the islands' noses (pure; tests/lanes_islands.test.mjs) ----");
const b = M15.indexOf("//: ---- lines to the islands' noses end ----");
assert.ok(a > 0 && b > a, "the noses block is marked");
const K = new Function(`${M15.slice(a, b)}\nreturn { KB_NOSE, kbNoseStats, kbNoseAhead, kbLineToNoses, KB_OPENING, kbMedianOpening };`)();

// An island's nose at x = 20 (it runs east from there), the road everywhere else; a junction from
// x = 40 on.
const probe = ({ island = (x) => x >= 20, stop = () => false } = {}) => () => (x, z) =>
  (island(x, z) ? "island" : stop(x, z) ? "stop" : "road");

test("a line ending short of a nose is carried on to it, the clearance kept", () => {
  const line = [[0, 0], [10, 0]];
  const out = K.kbLineToNoses(line, probe());
  assert.equal(out.length, 3);
  const tip = out[2];
  // The last point on the road before the island's clearance: 9.75 m on, within a step of it.
  assert.ok(tip[0] > 19.5 && tip[0] < 20, `tip at ${tip[0]}`);
  assert.equal(tip[1], 0);
  // The start (heading west, away from the island) is not moved.
  assert.deepEqual(out[0], [0, 0]);
});

test("not across a junction, a crossing or off the road", () => {
  const line = [[0, 0], [10, 0]];
  assert.equal(K.kbLineToNoses(line, probe({ stop: (x) => x > 15 && x < 17 })).length, 2);
  // Off the road (the probe's "stop" for anything not the roadway).
  assert.equal(K.kbLineToNoses(line, () => (x) => (x > 12 ? "kerb" : "road")).length, 2);
});

test("nothing ahead within reach: left as it is", () => {
  const line = [[0, 0], [10, 0]];
  assert.equal(K.kbLineToNoses(line, probe({ island: (x) => x >= 10 + K.KB_NOSE.reach_m + 1 })).length, 2);
  // Already at the nose (closer than the least worth carrying): left too.
  assert.equal(K.kbLineToNoses([[0, 0], [19.8, 0]], probe()).length, 2);
});

test("both ends, and the start's heading read back over the line", () => {
  // A line from x 5 to 15 with islands at x <= 0 and x >= 20: carried on both ways.
  const both = () => (x) => (x <= 0 || x >= 20 ? "island" : "road");
  const out = K.kbLineToNoses([[5, 0], [10, 0], [15, 0]], both, K.KB_NOSE, [true, false]);
  assert.equal(out.length, 5);
  assert.ok(out[0][0] > 0 && out[0][0] < 0.5);
  assert.ok(out[4][0] > 19.5 && out[4][0] < 20);
  // Only the end asked for.
  assert.equal(K.kbLineToNoses([[5, 0], [10, 0], [15, 0]], both, K.KB_NOSE, [false]).length, 4);
});

test("a slanted line is carried on along its own heading", () => {
  const isl = () => (x, z) => (Math.hypot(x - 20, z - 20) < 2 ? "island" : "road");
  const out = K.kbLineToNoses([[0, 0], [12, 12]], isl);
  assert.equal(out.length, 3);
  const [x, z] = out[2];
  assert.ok(Math.abs(x - z) < 1e-9 && Math.hypot(x - 20, z - 20) >= 2 && Math.hypot(x - 20, z - 20) < 2.4);
});

// The City's lanes (docs/city/people.mjs): a lane keeps clear of every island built along it, not
// only the leftmost lane of the ones on its left.
const route = (oneway = false) => ({ pts: [[0, 0], [60, 0], [120, 0]], s: [0, 60, 120], length: 120, halves: [6, 6], classes: ["secondary", "secondary"],
  parks: [false, false], lanes: [2, 2], oneways: [oneway, oneway], twins: [null, null], ids: [1, 2, 3] });
// x east, z south; travelling east, right is +z (people.mjs: right of (dx, dz) is (-dz, dx)).
test("the City's kerb lane goes round an island built across its line", () => {
  // An island 2 m wide from 3 m to 5 m right of the line, 20 m long, on the first segment: the kerb
  // lane (4.2 m right of it on a 12 m street) runs through it.
  setLaneIslands([[[20, 3], [40, 3], [40, 5], [20, 5]]]);
  try {
    const r = route(true), base = LANE(6, "secondary", false);
    assert.ok(base > 3 && base < 5, `the kerb lane ${base} is in the island`);
    assert.equal(islandSpans(r, 0, 6).length, 1);
    // No room past it on the right (5 + 1.3 > 6 - 0.9): to its left, 1.3 m off its kerb.
    const off = laneClearOfIslands(r, 0, 6, base);
    assert.ok(Math.abs(off - (3 - ISLAND_LANE_CLEAR_M)) < 1e-6, `moved to ${off}`);
    assert.equal(laneOffset(6, "secondary", false, 0, r, 0), off);
    // The second segment has no island: as it was.
    assert.equal(laneClearOfIslands(r, 1, 6, base), base);
    // An island nearer the line: past it on the right, where there is room.
    setLaneIslands([[[20, 1], [40, 1], [40, 2.5], [20, 2.5]]]);
    const r2 = route(false), o2 = laneClearOfIslands(r2, 0, 6, 2.2);
    assert.ok(Math.abs(o2 - (2.5 + ISLAND_LANE_CLEAR_M)) < 1e-6, `moved to ${o2}`);
    // On a two-way street never over the middle line to pass one: a lane at 1.2 m by an island
    // from 0.2 to 4.5 m has no side to go to and stays.
    setLaneIslands([[[20, 0.2], [40, 0.2], [40, 4.5], [20, 4.5]]]);
    assert.equal(laneClearOfIslands(route(false), 0, 6, 1.2), 1.2);
  } finally { setLaneIslands(null); }
});

test("no room either side: the lane is left as it was", () => {
  // An island over the whole half.
  setLaneIslands([[[20, -0.5], [40, -0.5], [40, 5.8], [20, 5.8]]]);
  try {
    const r = route(false), base = LANE(6, "secondary", false);
    assert.equal(laneClearOfIslands(r, 0, 6, base), base);
  } finally { setLaneIslands(null); }
});

test("a piece of street with an island in its kerb lane costs a driver more; the rest does not", () => {
  const S = new Streets([{ kind: "street", pts: [[0, 0], [50, 0]], lanes: 2, oneway: 0, road_m: 10, name: "Test Street" }]);
  const from = S.nodes.findIndex((n) => n.x === 0), to = S.nodes.findIndex((n) => n.x === 50);
  const east = S.edges[from].find((e) => e.to === to), west = S.edges[to].find((e) => e.to === from);
  const off = LANE(east.half, east.cls, east.park ?? null);
  // Right of travel east is +z: an island over the eastbound kerb lane.
  setLaneIslands([[[10, off - 1], [30, off - 1], [30, off + 1], [10, off + 1]]]);
  try {
    assert.equal(S.islandCost(east, from), ISLAND_EDGE_COST_S);
    assert.equal(S.islandCost(west, to), 0);
  } finally { setLaneIslands(null); }
  // (Asked again with the islands gone: nothing.)
  assert.equal(S.islandCost(east, from), 0);
});

test("the page uses it for the lanes' paint, the fill's lines, the stop lines and the City's lanes", () => {
  // Every piece of the lanes' paint in the streets' loop goes through kbPaintToNoses.
  const loop = M15.slice(M15.indexOf("const markingRuns = markingRunsClearOfJunctions(markingPoints, way);"), M15.indexOf("addLaneTransitionMarkings(way, renderPoints, road, roadTop);"));
  // (Laid through kbPaintLine since docs/137c: queued and aligned with the rest.)
  assert.equal((loop.match(/kbPaintLine\(toNoses\(piece\)/g) || []).length, 4);
  assert.ok(loop.includes("const piece = toNoses(led);"));
  const M16 = readFileSync(new URL("../src/smc/renderer/page/module/16-the-rest-of-the-roadway.js", import.meta.url), "utf8");
  assert.ok(M16.includes("kbFillLinesToNoses(cut)"));
  // The fill's line between two halves is yellow by the way their traffic goes.
  assert.ok(M16.includes("lx[0] * rx[0] + lx[1] * rx[1] < -0.5"));
  const M20 = readFileSync(new URL("../src/smc/renderer/page/module/20-station-entrances-a-stair-down.js", import.meta.url), "utf8");
  assert.ok(M20.includes("kbStopBarClearOfIslands(at, b0, b1, o0, o1)"));
});

test("a line between two islands' noses across a median opening is in the opening; one leading to a single nose is not", () => {
  // Islands along x: one up to x = 0, the next from x = 15 (a 15 m opening), on the line z = 0.
  const twoIslands = (x, z) => (Math.abs(z) < 1 && (x <= 0 || x >= 15) ? "isle" : null);
  assert.equal(K.kbMedianOpening(7, 0, 1, 0, twoIslands), true);
  assert.equal(K.kbMedianOpening(7, 0, -1, 0, twoIslands), true, "either heading");
  // On an island: not in the opening.
  assert.equal(K.kbMedianOpening(-3, 0, 1, 0, twoIslands), false);
  // Beside the gap, off the islands' line (a lane line): nothing ahead or behind.
  assert.equal(K.kbMedianOpening(7, 3, 1, 0, twoIslands), false);
  // One island ahead and the junction behind: a lane leading up to a nose keeps its line.
  const oneIsland = (x, z) => (Math.abs(z) < 1 && x >= 15 ? "isle" : null);
  assert.equal(K.kbMedianOpening(7, 0, 1, 0, oneIsland), false);
  // Two islands too far apart (40 m): a stretch of street, not an opening.
  const farApart = (x, z) => (Math.abs(z) < 1 && (x <= 0 || x >= 40) ? "isle" : null);
  assert.equal(K.kbMedianOpening(20, 0, 1, 0, farApart), false);
  // A 33 m gap is an opening only where a street crosses the line in it.
  const wide = (x, z) => (Math.abs(z) < 1 && (x <= 0 || x >= 33) ? "isle" : null);
  assert.equal(K.kbMedianOpening(16, 0, 1, 0, wide), false, "no cross street");
  assert.equal(K.kbMedianOpening(16, 0, 1, 0, wide, K.KB_OPENING, (x) => x > 20 && x < 24), true, "a street across at x 20-24");
  const veryFar = (x, z) => (Math.abs(z) < 1 && (x <= 0 || x >= 50) ? "isle" : null);
  assert.equal(K.kbMedianOpening(25, 0, 1, 0, veryFar, K.KB_OPENING, () => true), false, "50 m apart: more than any opening, crossed or not");
});
