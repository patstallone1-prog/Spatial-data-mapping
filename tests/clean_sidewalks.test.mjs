// Clean sidewalks (docs/137b): every post, pole, meter, bench or box beside the street on a piece
// of walk or an island (module 19 furnitureWalkSpot, used by furnitureAnchor and the meters' own
// kerb spot), and the switch that puts it back (module 08 walks1218Off).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");
const M08 = read("08-keeping-things-where-they-belong.js"), M19 = read("19-the-dropped-kerb-at-every.js");
const M21 = read("21-the-electrical-network-poles-towers.js"), M16 = read("16-the-rest-of-the-roadway.js");
//: The source of ``function name(...) {...}`` at the top level of a module.
function fn(source, name) {
  let start = source.indexOf(`\nfunction ${name}(`) + 1;
  if (!start) start = source.indexOf(`\nasync function ${name}(`) + 1;
  assert.ok(start > 0, `${name} is in the page`);
  let depth = 0, i = source.indexOf("{", start);
  for (; i < source.length; i += 1) { if (source[i] === "{") depth += 1; else if (source[i] === "}") { depth -= 1; if (!depth) break; } }
  return source.slice(start, i + 1);
}
//: A const declaration's line.
const line = (source, name) => source.split("\n").find((l) => l.startsWith(`const ${name} =`));

// A street's carriageway from z = -5 to z = 5 (any x); a walk laid from its kerb at z = 5 out to
// z = 8, raised; a junction's box round x = 40; a building from z = 12.
const world = `
  const ROAD_TOP_M = 0.06, FURNITURE_KERB_CLEAR_M = 0.3;
  const insideCarriageway = (x, z, slack = 0.4) => Math.abs(z) < 5 - slack;
  const insideJunctionBox = (x, z) => Math.abs(x - 40) < 6 && Math.abs(z) < 9;
  const buildingAt = (x, z) => z > 12;
  const pavementSurfaceAt = (x, z) => (z >= 5 && z <= 8 && Math.abs(x - 40) >= 6 ? 0.18 : null);
  const surveyedIslandAt = () => false;
  const kbBuiltIslandAt = () => false;
  const kbStaleGround = () => false;
  ${line(M19, "FURNITURE_WALK_REACH_M")}
  ${line(M19, "furnitureWalkStats")}
  ${fn(M19, "furnitureOnWalkAt")}
  ${fn(M19, "furnitureWalkSpot")}`;
const spot = new Function(`${world}; return (x, z) => ({ at: furnitureWalkSpot(x, z), stats: { ...furnitureWalkStats } });`)();

test("a post on the walk stays where it is", () => {
  const { at, stats } = spot(0, 6.5);
  assert.deepEqual(at, [0, 6.5]);
  assert.equal(stats.kept, 1);
});

test("a post in the road or at the kerb's foot is carried onto the walk, behind the kerb", () => {
  for (const z of [4.2, 4.9, 5.1]) {
    const [x, z2] = spot(0, z).at;
    assert.ok(z2 >= 5.3 && z2 <= 8, `from z ${z} to ${z2}: on the walk, 0.3 m or more behind the kerb`);
    assert.ok(Math.hypot(x, z2 - z) <= 4.0001, "within reach");
  }
});

test("a post on the roadway with no walk within reach is left out; one in a yard stays", () => {
  assert.equal(spot(0, -2).at, null, "the middle of the street, the walk 7 m off: none in reach");
  assert.equal(spot(40, 3).at, null, "a junction's box with no walk in reach");
  assert.deepEqual(spot(0, 10.5).at, [0, 10.5], "a yard, 5.5 m from the carriageway: nothing asked");
});

test("the anchor and the meters ask it, and the switch puts them back", () => {
  const anchor = fn(M19, "furnitureAnchor");
  assert.ok(anchor.includes("furnitureWalkSpot(x, z)") && anchor.includes('walks1218Off("furniture")'));
  assert.ok(anchor.includes('typeof furnitureWalkSpot === "function"'));
  const meter = fn(M21, "meterSpot");
  assert.ok(meter.includes("furnitureWalkSpot(mx, mz)") && meter.includes('walks1218Off("furniture")'));
  const off = (v, part) => new Function("v", "part", `globalThis.__kerbsideWalks1218 = v; ${fn(M08, "walks1218Off")}; const r = walks1218Off(part); delete globalThis.__kerbsideWalks1218; return r;`)(v, part);
  assert.equal(off(undefined, "furniture"), false);
  assert.equal(off(false, "furniture"), true);
  assert.equal(off("furniture", "furniture"), true);
  assert.equal(off("other", "furniture"), false);
});

test("the sidewalk hooks give the kerb audit the drops and the ground's lift", () => {
  const body = M16.slice(M16.indexOf("window.kerbsideSidewalkHooks"));
  assert.ok(body.includes("kerbDrops:") && body.includes("KERB_RULES.drops") && body.includes("groundLiftAt:"));
});

// A mapped footway 3 m wide whose centre line runs 1 m from a carriageway's kerb at z = 0 (road for
// z < 0): its left edge 0.5 m over the road.
const intrusions = new Function(`${line(M08, "WALK_KERB_FIT")}; ${fn(M08, "walkKerbIntrusions")}; return walkKerbIntrusions;`)();
test("a mapped footway's edge over the road is measured on its own side", () => {
  const pts = [[0, 1], [2, 1], [4, 1], [6, 1]];   // travelling east: left normal (dz, -dx) points to -z
  const d = intrusions(pts, 3, (x, z) => z < 0);
  for (const v of d) assert.ok(Math.abs(v - 0.5) < 0.03, `left intrusion ${v}`);
  const r = intrusions(pts.slice().reverse(), 3, (x, z) => z < 0);
  for (const v of r) assert.ok(Math.abs(v + 0.5) < 0.03, `right intrusion ${v}`);
  assert.deepEqual(intrusions(pts, 3, () => false), [0, 0, 0, 0], "clear of any road");
  assert.deepEqual(intrusions(pts, 3, (x, z) => z < 0 || z > 2), [0, 0, 0, 0], "a road either side: left to the guard");
});

test("mapped sidewalks are fitted to the kerb as drawn, behind the switch", () => {
  const M15 = read("15-interchanges-every-deck-s-height.js");
  assert.ok(M15.includes("fitWalkOffRoadway(piece, fitted)") && M15.includes('walks1218Off("kerbs")'));
  const body = fn(M08, "fitWalkOffRoadwayAt");
  assert.ok(body.includes("insideStreetCarriageway(x, z, -F.slack_m)") && body.includes("offsetWay(dense, shift)"));
});

test("the fitted footway's road-side edge lies on the kerb and its outer edge does not move out", () => {
  // Plan x east, y north (z = -y); road where y > 0 (z < 0); the footway along y = -1, 3 m wide,
  // travelling east: its left (north) edge at y = 0.5, 0.5 m over the road.
  const fit = new Function(`
    const xy = (lon, lat) => [lon, lat];
    const densifyWay = (p) => p;
    const offsetWay = (pts, m) => pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = Array.isArray(m) ? m[i] : m; return [p[0] - (b[1] - a[1]) / L * k, p[1] + (b[0] - a[0]) / L * k]; });
    const insideStreetCarriageway = (x, z, slack) => -z > -slack;
    ${line(M08, "WALK_KERB_FIT")}; ${fn(M08, "walkKerbIntrusions")}; ${fn(M08, "fitWalkOffRoadway")}; ${fn(M08, "fitWalkOffRoadwayAt")}; const walkKerbFitStats = { ms: 0 }; const performance = { now: () => 0 };
    return fitWalkOffRoadway;`)();
  const out = fit([[0, -1], [2, -1], [4, -1], [6, -1]], 3);
  assert.ok(Math.abs(out.most - 0.5) < 0.05, `narrowed by ${out.most}`);
  for (const [, y] of out.points) {
    assert.ok(Math.abs(y + out.width / 2 - 0.0) < 0.05, `north edge ${y + out.width / 2} on the kerb (y 0)`);
    assert.ok(y - out.width / 2 >= -2.5 - 1e-6, "the south edge not moved out");
  }
});

const M16b = read("16b-the-ground-under-the-road.js");
const stripRuns = new Function(`${line(M16b, "KERB_STRIP")}; ${fn(M16b, "kerbStripRuns")}; return kerbStripRuns;`)();
test("the walk is carried to its kerb only along runs of stations with a gap", () => {
  assert.deepEqual(stripRuns([null, 0.6, 0.7, 0.1, 0.9, null, 1.2, 1.1, 1.0]), [[1, 2], [6, 8]], "a lone station and a walk at the kerb are left");
  assert.deepEqual(stripRuns([0.05, 0.1, null]), []);
  const body = fn(M16b, "layKerbToWalkStrips");
  assert.ok(body.includes('walks1218Off("strips")') && body.includes("squarePavementMesh(ring, [[0, 1]]") && body.includes("stampPavedRing"));
  assert.ok(body.includes("insideCarriageway(x, z, 0) || insideJunctionBox(x, z)"), "a driveway or a box between refuses it");
});

// Round 3: a corner square's kerb edges are moved off the carriageway of the street each runs beside.
const M09 = read("09-where-openstreetmap-says-there-is.js");
const cornerFit = new Function(`${line(M09, "CORNER_FIT_M")}; ${line(M09, "cornerFitStats")}; ${fn(M09, "cornerSquareKerbFit")}; ${fn(M09, "cornerSquareKerbFitAt")}; return cornerSquareKerbFit;`)();
test("a corner square's kerb edge over the street it runs beside is moved to that street's kerb", () => {
  // A along x (its carriageway |z| < 5), B along z (|x| < 5); at(u, v) = [v, u]: u across A, v across B.
  const road = (x, z, b) => (Math.abs(Math.sin(b)) < 0.5 ? Math.abs(z) < 5 : Math.abs(x) < 5);
  const at = (u, v) => [v, u];
  const [hA, hB] = cornerFit(at, 1, 1, 4.5, 5, 2, 2, 0, Math.PI / 2, road);
  assert.ok(Math.abs(hA - 5) < 0.03, `A's kerb edge moved to 5 (${hA})`);
  assert.equal(hB, 5, "B's edge already on its kerb");
  assert.deepEqual(cornerFit(at, 1, 1, 5, 5, 2, 2, 0, Math.PI / 2, road), [5, 5], "nothing to move");
  const deep = cornerFit(at, 1, 1, 3, 5, 2, 2, 0, Math.PI / 2, road);
  assert.equal(deep[0], 3, "deep in the road: left to the roadway check");
  assert.ok(M09.includes('walks1218Off("squares")'), "behind the switch");
});

test("no post stands on a crossing's warning pad: it steps to the walk beside it, and stays where there is none", () => {
  // A pad 1.2 m by 0.9 m on the walk at (10, 6), turned a little; one more that fills the walk from kerb to building line.
  const make = (pads) => new Function(`${world}; const tactilePadFrames = ${JSON.stringify(pads)}; ${line(M19, "WARNING_PAD_CLEAR_M")} ${fn(M19, "onWarningPad")} ${fn(M19, "offWarningPad")}; return { on: onWarningPad, off: offWarningPad };`)();
  const c = Math.cos(0.3), s = Math.sin(0.3), at = (u, v) => [10 + c * u - s * v, 6 + s * u + c * v], pad = { corners: [at(-0.6, -0.45), at(0.6, -0.45), at(0.6, 0.45), at(-0.6, 0.45)] };
  const { on, off } = make([pad]);
  assert.ok(on(10, 6) && on(...at(0.7, 0)) && !on(...at(0.9, 0)) && !on(20, 6), "on it and a hand beside it");
  const to = off(10, 6);
  assert.ok(!on(...to) && to[1] >= 5.3 && to[1] <= 8 && Math.hypot(to[0] - 10, to[1] - 6) < 1.0, `beside the pad, on the walk: ${to}`);
  assert.deepEqual(off(12, 6), [12, 6]);
  const full = make([{ corners: [[8, 4], [12, 4], [12, 9], [8, 9]] }]);
  assert.deepEqual(full.off(10, 6.5), [10, 6.5], "nowhere to go within a metre and a half");
});

test("a walk that stops short is carried on to the pavement past its end, never over a road (docs/190)", () => {
  const strips = new Function(`${line(M16b, "WALK_JOIN")}; ${fn(M16b, "walkJoinStrips")}; return walkJoinStrips;`)();
  // A walk 3 m wide that ends at x = 0, and pavement again from x = 0.48.
  const paved = (from, top = 0.15) => (x, z) => (z < 0 || z > 3 ? null : x <= 0 ? 0.15 : x >= from ? top : null), clear = () => false;
  const got = strips([0, 0], [0, 3], [1, 0], paved(0.48), clear);
  assert.equal(got.length, 4); assert.ok(got[0].first && got[3].last);
  assert.ok(Math.abs(got.reduce((m, s) => m + s.m2, 0) - 3 * 0.48) < 0.12);
  for (const { ring, top } of got) { assert.ok(Math.min(...ring.map((q) => q[0])) < 0 && Math.max(...ring.map((q) => q[0])) > 0.48, "laps both"); assert.ok(top < 0.15 && top > 0.14); }
  assert.equal(strips([0, 0], [0, 3], [1, 0], paved(0.02), clear).length, 0, "they meet");
  assert.equal(strips([0, 0], [0, 3], [1, 0], paved(9), clear).length, 0, "nothing near");
  assert.equal(strips([0, 0], [0, 3], [1, 0], paved(0.48, 0.4), clear).length, 0, "a step up is not a gap");
  assert.equal(strips([0, 0], [0, 3], [1, 0], paved(3), (x) => x > 1 && x < 2).length, 0, "a road between");
  // A narrower piece between two walks: behind it the ground is laid from the one walk to the other.
  const narrow = strips([0, 0], [0, 3], [1, 0], (x, z) => (z < 0 || z > 3 ? null : x <= 0 || x >= 4 || (x >= 0.5 && x <= 3.5 && z < 2.4) ? 0.15 : null), clear), back = narrow.at(-1).ring.map((q) => q[0]);
  assert.equal(narrow.length, 4); assert.ok(back.filter((x) => x > 4).length === 2, `${back}`);
  assert.match(fn(M16b, "layWalkJoins"), /insideCarriageway\(x, z, 0\) \|\| insideJunctionBox/);
});
