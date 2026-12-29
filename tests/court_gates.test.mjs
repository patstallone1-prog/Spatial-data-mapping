// A way in through a court's fence (module 17 courtGates, docs/180): where the same rule as a yard's puts it.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { cutGates, placeGates } from "../docs/property-fences.mjs";

const dir = new URL("../src/smc/renderer/page/module/", import.meta.url);
const page = readFileSync(new URL(readdirSync(dir).find((f) => f.startsWith("17-")), dir), "utf8");
//: The page's own function, with the world round the court stood in for.
function gatesOf({ hoops = [], path = () => false, road = () => false, wall = () => false }) {
  const from = page.indexOf("const COURT_GATE = {"), to = page.indexOf("function buildCourts(ground)");
  assert.ok(from > 0 && to > from);
  const make = new Function("window", "COURT_GATE_LIB", "buildingAt", "insideCarriageway", "nearestFenceLine", "pathTreadAt", "parkPavementAt", "pavementSurfaceAt", `${page.slice(from, to)}; return courtGates;`);
  const f = make({}, { cutGates, placeGates }, wall, road, () => null, path, () => false, () => null);
  return (ring) => f(ring, hoops);
}
const ring = [[-15, -9], [15, -9], [15, 9], [-15, 9], [-15, -9]];
const hoops = [{ at: [-12.6, 0], support: [-14.4, 0] }, { at: [12.6, 0], support: [14.4, 0] }];
const middle = (o) => [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];

test("a court fenced all round has a gate a person can walk through, toward the path beside it", () => {
  const got = gatesOf({ hoops, path: (x, z) => z > 11 && z < 13 })(ring);
  assert.ok(got.length >= 1 && got.length <= 2, String(got.length));
  assert.ok(got.some((o) => Math.abs(middle(o)[1] - 9) < 0.01), JSON.stringify(got));
  for (const o of got) assert.ok(o.w >= 1.4 && o.w <= 1.6);
});

test("never behind a basket, on a corner, into the road or against a wall", () => {
  for (const where of [{}, { path: (x) => x > 16 }, { road: (x, z) => z > 9.5 }, { wall: (x, z) => z < -9.5 }]) for (const o of gatesOf({ hoops, ...where })(ring)) {
    const [x, z] = middle(o);
    for (const h of hoops) assert.ok(Math.hypot(x - h.support[0], z - h.support[1]) >= 2.5, `${x},${z}`);
    for (const [cx, cz] of ring) assert.ok(Math.hypot(x - cx, z - cz) >= 1.9, `${x},${z}`);
    if (where.road) assert.ok(z < 8.9);
    if (where.wall) assert.ok(z > -8.9);
  }
});
