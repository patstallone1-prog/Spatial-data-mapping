// Routes from the drawn city (docs/119): the cars' streets are as wide as the page draws them,
// point by point, and no car is brought to its place across what is not road.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRAWN_HALF_MIN_M, Streets, alongRoute, DRIVE_LANE } from "../docs/city/people.mjs";

const street = (extra) => ({ kind: "street", id: "a", name: "A", pts: [[0, 0], [50, 0], [100, 0]], road_m: 14, lanes: 2, highway: "residential", ...extra });

test("a street the page draws narrower than it is mapped is driven at its drawn width", () => {
  const mapped = new Streets([street()]), drawn = new Streets([street({ halves: [4, 3.5, 3] })]);
  const n = (S, x) => S.nearest(x, 0, "drive");
  const e0 = mapped.edges[n(mapped, 0)].find((e) => e.to === n(mapped, 50)), e1 = drawn.edges[n(drawn, 0)].find((e) => e.to === n(drawn, 50));
  assert.equal(e0.half, 7);
  assert.equal(e1.half, 3.75); assert.ok(e1.drawn);
  // A car on it keeps inside the drawn kerb.
  const route = drawn.route(n(drawn, 0), n(drawn, 100), "drive"), at = alongRoute(route, 75, DRIVE_LANE);
  assert.ok(Math.abs(at.z) + 1.9 / 2 <= 3.5, `inside (${at.z.toFixed(2)})`);
  // Never narrower than a lane.
  const thin = new Streets([street({ halves: [1, 1, 1] })]);
  assert.equal(thin.edges[n(thin, 0)].find((e) => e.to === n(thin, 50)).half, DRAWN_HALF_MIN_M);
});

test("a drawn street's width is not measured again from the kerbs", () => {
  const S = new Streets([street({ halves: [4, 4, 4] })]);
  const changed = S.calibrate(() => ({ x: 25, z: 9, nx: 0, nz: 1 }));
  assert.equal(changed, 0);
  assert.equal(S.edges[S.nearest(0, 0, "drive")][0].half, 4);
});

test("the page hands the city the widths it draws, from the same loop that draws them", () => {
  const m08 = readFileSync(new URL("../src/smc/renderer/page/module/08-keeping-things-where-they-belong.js", import.meta.url), "utf8");
  const fn = m08.slice(m08.indexOf("function drawnHalvesOf(way)"), m08.indexOf("}", m08.indexOf("return way.points.map")) + 1);
  assert.match(fn, /renderedRoadWidth\(way\) \/ 2/);
  assert.match(fn, /way\._spans \? alongDistances\(way\.points\) : null/);
  assert.match(fn, /halfWidthAt\(way, along\[i\]\)/);
  // ... the same as the carriageway is laid with.
  assert.match(m08, /const half = renderedRoadWidth\(way\) \/ 2;[\s\S]{0,1200}halfWidthAt\(way, along\[i - 1\]\) : half/);
  const m29 = readFileSync(new URL("../src/smc/renderer/page/module/29-one-world-a-region-built.js", import.meta.url), "utf8");
  assert.match(m29, /cityDrawnHalves: \(way\) => drawnHalvesOf\(way\)/);
  const m30 = readFileSync(new URL("../src/smc/renderer/page/module/30-the-living-city.js", import.meta.url), "utf8");
  assert.match(m30, /halves: guest\.api\.cityDrawnHalves \|\| null/);
  assert.match(m30, /halves: typeof drawnHalvesOf === "function" \? drawnHalvesOf : null/);
  const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /halves: globalThis\.__kerbsideFixes1212 === false \? null : drawnHalves\(data, way\)/);
});

test("no car near you is brought to its place across what is not road", () => {
  const view = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  const lock = view.slice(view.indexOf('const carsLock = closeLock("cars", {'), view.indexOf("//: Who you are talking with"));
  assert.match(lock, /Math\.hypot\(x - v\.x, z - v\.z\) < LOCK_SPOT_M \|\| ctx\.onRoad\?\.\(x, z\) !== false/);
  const glide = view.slice(view.indexOf("  function glideCar(v, now, dt) {"), view.indexOf("//: The first and last few metres of a leg"));
  assert.match(glide, /ctx\.onRoad\?\.\(to\[0\], to\[1\]\) === false && ctx\.onRoad\?\.\(g\.x, g\.z\) !== false/);
});
