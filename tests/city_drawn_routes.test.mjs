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

test("a street that already meets another at a corner is not joined again across the corner", () => {
  // Steiner meets Chestnut at a skewed corner: its first piece ends 1.2 m from Chestnut's corner
  // node, and is joined there; its second piece starts 7 m up, where the old joins also put a
  // diagonal straight to the corner (and the cars took it, over the kerb).
  const ways = [
    { kind: "street", id: "steiner-a", pts: [[1.2, 0.1], [2.4, 7.2]], lanes: 2, name: "Steiner Street" },
    { kind: "street", id: "steiner-b", pts: [[2.4, 7.2], [4, 40]], lanes: 2, name: "Steiner Street" },
    { kind: "street", id: "chestnut", pts: [[-40, 0], [-7, 0.5], [0, 0], [40, 0]], lanes: 2, name: "Chestnut Street" },
  ];
  const S = new Streets(ways);
  const up = S.nearest(2.4, 7.2, "drive"), corner = S.nearest(0, 0, "drive"), foot = S.nearest(1.2, 0.1, "drive"), west = S.nearest(-7, 0.5, "drive");
  assert.ok(S.edges[foot].some((e) => e.to === corner), "Steiner's foot joined to the corner");
  for (const n of [corner, west]) assert.ok(!S.edges[up].some((e) => e.to === n), "no diagonal across the corner");
  assert.ok(S.joins.met >= 1);
  // The streets still hang together: Chestnut west to Steiner north.
  assert.ok(S.route(west, S.nearest(4, 40, "drive"), "drive"));
  // A street drawn to the kerb of the one it meets, 3 m short of it, is still joined.
  const T = new Streets([{ kind: "street", id: "a", pts: [[0, 3], [0, 60]], lanes: 2 }, { kind: "street", id: "b", pts: [[-40, 0], [0, 0], [40, 0]], lanes: 2 }]);
  const end = T.nearest(0, 3, "drive"), mid = T.nearest(0, 0, "drive");
  assert.ok(T.edges[end].some((e) => e.to === mid), "the short end joined to the street it meets");
});

test("a join is made only along the road as drawn, where the road is known", () => {
  const ways = [{ kind: "street", id: "a", pts: [[0, 6], [0, 60]], lanes: 2 }, { kind: "street", id: "b", pts: [[-40, 0], [0, 0], [40, 0]], lanes: 2 }];
  // The road drawn along both streets but not between them (a kerb in the way).
  const road = (x, z) => (Math.abs(z) < 4 || (Math.abs(x) < 4 && z > 5.5));
  // (Needed -- no other way between the two streets -- it is made all the same.)
  const S = new Streets(ways, { onRoad: road });
  assert.equal(S.joins.made, 1);
  // With another way round within reach (a link 20 m on), the join off the road is left out.
  const ring = [{ kind: "street", id: "a", pts: [[0, 6], [0, 20], [0, 60]], lanes: 2 }, { kind: "street", id: "b", pts: [[-40, 0], [0, 0], [10, 0], [40, 0]], lanes: 2 }];
  const R2 = new Streets([...ring, { kind: "street", id: "c", pts: [[0, 20], [10, 20], [10, 0]], lanes: 2 }], { onRoad: (x, z) => road(x, z) || Math.abs(z - 20) < 3 || Math.abs(x - 10) < 3 });
  assert.equal(R2.joins.offRoad, 1);
  // Not drawn yet (nowhere on the road): the road is not trusted, the join is made.
  const U = new Streets(ways, { onRoad: () => false });
  assert.ok(U.joins.roadUnknown); assert.equal(U.joins.made, 1);
});

test("no car is routed through a building: a street's straight line across a drawn block is not driven", () => {
  // A square of streets 100 m a side, and a way mapped with two points straight across its middle,
  // through a house at (50, 50).
  const ways = [
    { kind: "street", id: "s", pts: [[0, 0], [100, 0]], lanes: 2 }, { kind: "street", id: "e", pts: [[100, 0], [100, 100]], lanes: 2 },
    { kind: "street", id: "n", pts: [[100, 100], [0, 100]], lanes: 2 }, { kind: "street", id: "w", pts: [[0, 100], [0, 0]], lanes: 2 },
    { kind: "street", id: "chord", pts: [[0, 0], [100, 100]], lanes: 2 },
  ];
  const S = new Streets(ways), a = S.nearest(0, 0, "drive"), b = S.nearest(100, 100, "drive");
  assert.ok(S.route(a, b, "drive").length < 150, "straight across before");
  const house = (x, z) => x > 40 && x < 60 && z > 40 && z < 60;
  assert.equal(S.closeThroughBuildings(house), 1);
  const r = S.route(a, b, "drive");
  assert.ok(r && r.length >= 199, `round the block now (${r && r.length.toFixed(0)} m)`);
  // Walked still (a path may cross where a car may not).
  assert.ok(S.edges[a].some((e) => e.to === b && e.walk && !e.drive));
  // Off: driven as before.
  globalThis.__kerbsideFixes1212 = false;
  const T = new Streets(ways);
  assert.equal(T.closeThroughBuildings(house), 0);
  delete globalThis.__kerbsideFixes1212;
});

test("a street's line mostly off the drawn road, among the houses, is not driven; out where nothing is drawn it is", () => {
  const ways = [
    { kind: "street", id: "s", pts: [[0, 0], [100, 0]], lanes: 2 }, { kind: "street", id: "e", pts: [[100, 0], [100, 100]], lanes: 2 },
    { kind: "street", id: "n", pts: [[100, 100], [0, 100]], lanes: 2 }, { kind: "street", id: "w", pts: [[0, 100], [0, 0]], lanes: 2 },
    { kind: "street", id: "chord", pts: [[0, 0], [100, 100]], lanes: 2 },
  ];
  // The road drawn round the block only; houses either side of the chord's line, not on it.
  const road = (x, z) => Math.min(Math.abs(x), Math.abs(z), Math.abs(x - 100), Math.abs(z - 100)) < 5;
  const houses = (x, z) => { const d = Math.abs(x - z) / Math.SQRT2; return d > 2.5 && d < 8 && x > 20 && x < 80; };
  const S = new Streets(ways, { onRoad: road });
  assert.equal(S.closeThroughBuildings(houses), 1);
  assert.equal(S.joins.closedOffDrawn, 1);
  // No houses near it (nothing drawn there): left as it is.
  const T = new Streets(ways, { onRoad: road });
  assert.equal(T.closeThroughBuildings(() => false), 0);
});

test("a curve drawn every few metres is driven along its points, not cut by one straight chord", () => {
  // A quarter circle of radius 60 m drawn every 3.5 m (as the page's fillets and Toledo Way are),
  // between two straight streets.
  const arc = [];
  for (let a = 0; a <= Math.PI / 2 + 1e-9; a += 3.5 / 60) arc.push([60 - 60 * Math.cos(a), 60 * Math.sin(a)]);
  const ways = [{ kind: "street", id: "in", pts: [[0, -80], [0, 0]], lanes: 2 }, { kind: "street", id: "curve", pts: arc, lanes: 2 }, { kind: "street", id: "out", pts: [arc.at(-1), [arc.at(-1)[0] + 80, arc.at(-1)[1]]], lanes: 2 }];
  const S = new Streets(ways), r = S.route(S.nearest(0, -80, "drive"), S.nearest(arc.at(-1)[0] + 80, arc.at(-1)[1], "drive"), "drive");
  let longest = 0;
  for (let i = 1; i < r.pts.length; i += 1) if (r.pts[i][0] < 59.5 && r.pts[i - 1][1] > -1) longest = Math.max(longest, Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]));
  assert.ok(longest < 10, `the curve kept (longest piece on it ${longest.toFixed(1)} m)`);
  // Every point of the way on the curve's line (within a metre of radius 60 about (60, 0)).
  for (const [x, z] of r.pts) if (z > 1 && x < 59) assert.ok(Math.abs(Math.hypot(x - 60, z) - 60) < 1, `(${x.toFixed(1)}, ${z.toFixed(1)}) off the curve`);
});
