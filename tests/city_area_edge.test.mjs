// The edge of City mode's area (docs/161): a cab pulls up short of it and goes back, your own car
// and bicycle stop there and you get off; the buses are tests/city_world_integrity.test.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { EDGE, atEdge, cutAtEdge, startFrom } from "../docs/city/area-edge.mjs";

const route = (pts) => {
  const s = [0]; for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, s, length: s.at(-1), ids: pts.map((_, i) => i), classes: pts.map(() => "residential"), mode: "drive" };
};
const inArea = (x) => x < 470;

test("a cab's way out of the area ends short of its edge, whatever the blocks' lengths", () => {
  const r = route([[0, 0], [100, 0], [900, 0], [900, 100]]), cut = cutAtEdge(r, inArea);
  assert.equal(cut.edge, true);
  assert.ok(cut.pts.at(-1)[0] < 470 - EDGE.short_m + 4 && cut.pts.at(-1)[0] > 470 - EDGE.short_m - 4, `${cut.pts.at(-1)}`);
  assert.equal(cut.length, cut.s.at(-1));
  for (const k of ["pts", "s", "ids", "classes"]) assert.equal(cut[k].length, 3, k);
  assert.equal(cut.mode, "drive");
  assert.deepEqual(r.pts[2], [900, 0], "the streets' own route is not touched");
  assert.equal(r.length, 1000);
});

test("a trip inside is left as it is; one begun outside is none", () => {
  const r = route([[0, 0], [400, 0]]);
  assert.equal(cutAtEdge(r, inArea), r);
  assert.equal(cutAtEdge(route([[500, 0], [100, 0]]), inArea), null);
  assert.equal(cutAtEdge(r, null), r, "Explore has no edge");
});

test("out of the area and back in is still out of it", () => {
  const cut = cutAtEdge(route([[400, 0], [600, 0], [400, 50]]), inArea);
  assert.ok(cut.edge && cut.length < 70);
});

test("at the edge: facing out of it, near; not along it nor away from it", () => {
  const E = -Math.PI / 2, W = Math.PI / 2;   // (facing east is -sin yaw = 1)
  assert.equal(atEdge({ x: 466, z: 0, yaw: E }, inArea), true);
  assert.equal(atEdge({ x: 466, z: 0, yaw: W }, inArea), false);
  assert.equal(atEdge({ x: 466, z: 0, yaw: 0 }, inArea), false);
  assert.equal(atEdge({ x: 480, z: 0, yaw: W }, inArea), true, "already out");
});

test("the cab's way back begins where it stands", () => {
  const r = route([[10, 0], [100, 0]]), back = startFrom(r, { x: 10, z: 8 });
  assert.deepEqual(back.pts, [[10, 8], [10, 0], [100, 0]]);
  assert.deepEqual(back.s, [0, 8, 98]); assert.equal(back.length, 98);
  assert.equal(back.ids.length, 3); assert.equal(r.pts.length, 2);
  assert.equal(startFrom(null, { x: 0, z: 0 }), null);
});

test("the page: you are out of the car, the bicycle, the cab and a friend's car at the edge", () => {
  const src = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  const part = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  assert.match(part("function pedal(", "function occupants("), /dismountBicycle\(\); notify\(BOUNDARY_MESSAGE\)/);
  assert.match(part("function drive(dt, held)", "carBodyBlocked(car.x"), /exitCar\(\)\.then\(\(\) => notify\(BOUNDARY_MESSAGE\)\)/);
  assert.match(part("function ride()", "function placePeerCar"), /atEdge\(/);
  assert.match(part("function taxiToDestination()", "function taxiGoesBack"), /cutAtEdge\(route, ctx\.inArea\)/);
  assert.match(part("async function alight(", "const lineOf"), /taxiGoesBack\(\)/);
});
