// The lanes keep clear of the kerb islands the page draws (docs/98): the island is where the city's
// kerbs put it, and the cars' lanes move off it, not the other way round.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ISLAND_LANE_CLEAR_M, islandReach, laneOffset, leftOf, setLaneIslands } from "../docs/city/people.mjs";

// A two-way street running east along z = 0, 9 m from its line to each kerb, two lanes each way.
const route = () => ({ pts: [[0, 0], [100, 0], [200, 0]], s: [0, 100, 200], halves: [9, 9], lanes: [4, 4], oneways: [false, false], classes: ["primary", "primary"], parks: [false, false] });

test("with no islands the lanes are as they were", () => {
  setLaneIslands(null);
  const r = route();
  assert.equal(islandReach(r, 0, 9), null);
  assert.equal(leftOf(9, "primary", false, 0, r), 1.7);
});

test("a median down the middle pushes the inner lane off it, both ways", () => {
  // A median 2.4 m wide on the line (z -1.2..1.2) from x 20 to x 80.
  setLaneIslands([[[20, -1.2], [80, -1.2], [80, 1.2], [20, 1.2]]]);
  const east = route();
  assert.ok(Math.abs(islandReach(east, 0, 9) - 1.2) < 1e-6, "the island reaches 1.2 m right of the line");
  assert.ok(Math.abs(leftOf(9, "primary", false, 0, east) - (1.2 + ISLAND_LANE_CLEAR_M)) < 1e-6);
  // The leftmost lane's middle is that far right of the line; the kerb lane is unchanged.
  const inner = laneOffset(9, "primary", false, 0, east, 1), outer = laneOffset(9, "primary", false, 0, east, 0);
  assert.ok(inner >= 1.2 + ISLAND_LANE_CLEAR_M - 1e-6, `inner lane at ${inner}`);
  assert.ok(outer > inner);
  // Going west the same median is on its left too.
  const west = { ...route(), pts: [[200, 0], [100, 0], [0, 0]] };
  assert.ok(islandReach(west, 1, 9) !== null);
  // The second segment (x 100..200) has no island: unchanged.
  assert.equal(islandReach(east, 1, 9), null);
  setLaneIslands(null);
});

test("an island wholly on the right -- a slip lane's pork chop -- is passed on its left as before", () => {
  setLaneIslands([[[40, 5], [50, 5], [45, 8]]]);
  const r = route();
  assert.equal(islandReach(r, 0, 9), null);
  assert.equal(leftOf(9, "primary", false, 0, r), 1.7);
  setLaneIslands(null);
});
