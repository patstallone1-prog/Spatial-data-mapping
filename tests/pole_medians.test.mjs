// A pole stands on a median, not in the lanes beside it (module 21 medianStandAt, poleOffRoad).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M21 = readFileSync(new URL("../src/smc/renderer/page/module/21-the-electrical-network-poles-towers.js", import.meta.url), "utf8");
const a = M21.indexOf("const POLE_MEDIAN"), b = M21.indexOf("window.kerbsidePoleMedians");
assert.ok(a > 0 && b > a);
// A divider along x from 0 to 40 at z = 0: 0.8 m each side in its middle, tapering to nothing at its ends.
const BED = { pts: [[0, 0], [4, 0], [36, 0], [40, 0]], half: [0, 0.8, 0.8, 0], top: 0.2 };
function world({ beds = [BED], roadHalf = 6, island = () => false } = {}) {
  const onBed = (x, z) => x > 2 && x < 38 && Math.abs(z) < 0.8;
  const env = {
    insideCarriageway: (x, z) => Math.abs(z) < roadHalf && !onBed(x, z) ? true : false,
    insideJunctionBox: () => false, pavementTopAt: (x, z) => (onBed(x, z) || Math.abs(z) >= roadHalf ? 0.2 : undefined), pavementSurfaceAt: (x, z) => (island(x, z) ? 0.2 : null),
    groundLiftAt: () => 10, DIVIDER_BEDS: beds, buildingAt: () => null, ROAD_TOP_M: 0.06, KERB_FALLBACK: 0.13,
    nearestGroundOffRoad: (x, z, reach) => (roadHalf - Math.abs(z) <= reach ? [x, Math.sign(z || 1) * (roadHalf + 0.6)] : null),
  };
  return new Function(...Object.keys(env), `${M21.slice(a, b)}\nreturn { medianStandAt, poleOffRoad, poleMedianStats, POLE_MEDIAN };`)(...Object.values(env));
}

test("a pole in the lane beside a divider is moved to the divider's middle, clear of both kerbs", () => {
  const { poleOffRoad, POLE_MEDIAN, poleMedianStats } = world();
  const at = poleOffRoad({ x: 20, y: 10.1, z: 1.9 });
  assert.ok(Math.abs(at.z) < 1e-9 && Math.abs(at.x - 20) < POLE_MEDIAN.step_m, JSON.stringify(at));
  assert.equal(at.y, 10.2, "on the divider's top");
  // Beside its tapered nose: along to where it is wide enough, not on the nose's point.
  const nose = poleOffRoad({ x: 0.5, y: 10.1, z: 0.5 });
  assert.ok(nose.x >= 2 && Math.abs(nose.z) < 1e-9, JSON.stringify(nose));
  assert.equal(poleMedianStats.toMedian, 2);
});

test("a pole off the road, or on a raised island, stays; with no divider near it goes to the kerb or is not drawn", () => {
  const w = world();
  const kerbside = { x: 20, y: 10.2, z: 7 };
  assert.equal(w.poleOffRoad(kerbside), kerbside);
  const refuge = world({ island: (x, z) => Math.abs(z) < 1 && Math.abs(x - 20) < 3, beds: [] });
  const onIsland = { x: 20, y: 10.2, z: 0.2 };
  assert.equal(refuge.poleOffRoad(onIsland), onIsland);
  // At the island's kerb is not on it: moved.
  assert.notEqual(refuge.poleOffRoad({ x: 20, y: 10.2, z: 0.9 }).z, 0.9);
  const none = world({ beds: [] });
  const moved = none.poleOffRoad({ x: 20, y: 10.1, z: 2 });
  assert.ok(Math.abs(moved.z) > 6, "to the ground off the road");
  const wide = world({ beds: [], roadHalf: 30 });
  assert.equal(wide.poleOffRoad({ x: 20, y: 10.1, z: 2 }), null, "nowhere to stand: not drawn in the road");
  assert.equal(wide.poleMedianStats.dropped, 1);
});

test("every street light is asked", () => {
  assert.match(M21, /const rows = records\.map\(\(item\) => \(\{ item, anchor: poleOffRoad\(anchorFor\(item\)\) \}\)\)\.filter\(\(row\) => row\.anchor\);/);
});
