// The sidewalk at the corners (docs/136b): the kerbside fill split at the kerb rather than half way
// between a walk and its kerb (module 16b kerbsideFillKind), corner pieces kept off their own legs'
// roadway (module 09 cornerPieceOnRoadway), frontage setbacks stopped at the road fill (module 16),
// and the corners the sidewalk audit measures (module 16 sidewalkHookCorners).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");
const M08 = read("08-keeping-things-where-they-belong.js"), M09 = read("09-where-openstreetmap-says-there-is.js");
const M16 = read("16-the-rest-of-the-roadway.js"), M16b = read("16b-the-ground-under-the-road.js");
//: The source of ``function name(...) {...}`` at the top level of a module.
function fn(source, name) {
  let start = source.indexOf(`\nfunction ${name}(`) + 1;
  if (!start) start = source.indexOf(`\nasync function ${name}(`) + 1;
  assert.ok(start > 0, `${name} is in the page`);
  let depth = 0, i = source.indexOf("{", start);
  for (; i < source.length; i += 1) { if (source[i] === "{") depth += 1; else if (source[i] === "}") { depth -= 1; if (!depth) break; } }
  return source.slice(start, i + 1);
}

const fillKind = new Function(`${fn(M16b, "kerbsideFillKind")}; return kerbsideFillKind;`)();

test("beyond the kerb the fill is the pavement's wherever a walk is within reach", () => {
  // A walk laid 2.5 m back from its kerb, the cell 0.5 m out: the carriageway is nearer, and the
  // nearer-wins rule made it asphalt -- the line between ran half way across the gap, stepped.
  assert.equal(fillKind(2.5, 0.5, false, 3, true), 1);
  assert.equal(fillKind(2.5, 0.5, false, 3, false), 2, "the old rule: the nearer");
  // A walk just beside the cell: the walk's either way.
  assert.equal(fillKind(0.5, 2.0, false, 3, true), 1);
  assert.equal(fillKind(0.5, 2.0, false, 3, false), 1);
  assert.equal(fillKind(1.0, 1.0, false, 3, false), 1, "a tie went to the walk");
  // On the roadway -- a junction's box, the fill's asphalt, a stale island -- or no walk in reach:
  // the road's.
  assert.equal(fillKind(0.5, Infinity, true, 3, true), 2);
  assert.equal(fillKind(Infinity, Infinity, false, 3, true), 2);
  assert.equal(fillKind(Infinity, 1.0, false, 3, false), 2);
});

test("the kerbside fill asks the kind of each cell, and the roadway beyond the kerb is the road's", () => {
  const body = fn(M16b, "layKerbsideFill");
  assert.ok(body.includes("kerbsideFillKind(walkAt, roadAt, roadway, U.side_m, split)"));
  assert.ok(body.includes('corners1217Off("fill")'));
  assert.ok(/fillRoadway = \(x, z\) => insideJunctionBox\(x, z\)/.test(body));
  assert.ok(body.includes("roadFillAreaAt(x, z)") && body.includes("kbStaleIslandAt(x, z)"));
});

test("the corners' switch puts back all of it, or the parts named", () => {
  const off = (v, part) => new Function("v", "part", `globalThis.__kerbsideCorners1217 = v; ${fn(M08, "corners1217Off")}; const r = corners1217Off(part); delete globalThis.__kerbsideCorners1217; return r;`)(v, part);
  assert.equal(off(undefined, "fill"), false);
  assert.equal(off(false, "fill"), true);
  assert.equal(off(false, "pieces"), true);
  assert.equal(off("fill", "fill"), true);
  assert.equal(off("fill", "pieces"), false);
  assert.equal(off("fill,pieces", "pieces"), true);
});

// cornerPieceOnRoadway with a street carriageway from x = -5 to 5 (any z) and a junction's box
// round (20, 0); ``off`` the switch.
const onRoadway = (samples, off = false) => new Function("samples", "off", `
  function corners1217Off() { return off; }
  function insideStreetCarriageway(x, z, slack) { return Math.abs(x) < 5 - slack; }
  function insideCarriageway() { throw new Error("a driveway's carriageway is not the roadway"); }
  function insideJunctionBox(x, z) { return Math.hypot(x - 20, z) < 3; }
  const CORNER_ROADWAY_SLACK_M = 0.3;
  ${fn(M09, "cornerPieceOnRoadway")}
  return cornerPieceOnRoadway(samples);`)(samples, off);

test("a corner piece on its own legs' roadway is not laid; one in the junction's box is (a skewed box spans the corners)", () => {
  assert.equal(onRoadway([[6, 1], [7, 2]]), false, "off the road: beside the kerb");
  assert.equal(onRoadway([[4.8, 1]]), false, "at its kerb (within the slack)");
  assert.equal(onRoadway([[6, 1], [3, 2]]), true, "a sample out in the lanes");
  assert.equal(onRoadway([[20.5, 0.5]]), false, "in the junction's box only: laid (Fillmore & Bay's north corner)");
  assert.equal(onRoadway([[3, 2]], true), false, "the switch: as before");
});

test("each corner builder asks it: the square pieces, the closings and the junction squares", () => {
  assert.ok(fn(M09, "addPavementCorners").includes("cornerPieceOnRoadway(samples.map(([sx, sy]) => [sx, -sy]))"));
  assert.ok(fn(M09, "addPavementCornerClosings").includes("cornerPieceOnRoadway([[sx, -sy]])"));
  assert.ok(fn(M09, "addJunctionSquares").includes("cornerPieceOnRoadway([mid, K, A1, C, B1]"));
});

test("a frontage setback stops at the road fill's asphalt", () => {
  const body = fn(M16, "addFrontageSetbacks");
  assert.ok(body.includes('corners1217Off("setbacks")'));
  assert.ok(body.includes("insideCarriageway(px, pz, 0) || insideJunctionBox(px, pz) || roadFill(px, pz)) break;"));
  assert.ok(body.includes("insideJunctionBox(px, pz) || roadFill(px, pz)\n"));
});

// sidewalkHookCorners on a crossroads of two 10 m streets (legs east, north, west, south of the
// origin, x/y frame) and one leg at a 175 degree bend of the same street (no corner).
test("the audit's corners: each wedge between neighbouring legs, at the kerb lines' meeting", () => {
  const legs = [0, 90, 180, 270].map((deg, id) => {
    const a = deg * Math.PI / 180;
    return { id, x: 0, y: 0, nx: 0, ny: 0, dx: Math.cos(a), dy: Math.sin(a), bearing: a, inner: 5, way: { name: deg % 180 ? "North" : "East" } };
  });
  const out = new Function("legs", `
    const cornerLegs = legs;
    function cornerLegsAt(leg) { return cornerLegs.filter((o) => o !== leg); }
    function legInner(leg) { return leg.inner; }
    const pavementCornerCuts = new Map(), pavementCornerPieces = new Set(["0:1"]);
    ${fn(M09, "cornerFrame")}
    ${fn(M16, "sidewalkHookCorners")}
    return sidewalkHookCorners();`)(legs);
  assert.equal(out.kerbs.length, 4, "four corners, each once");
  const at = out.kerbs.map((q) => [Math.round(q.x), Math.round(q.z)]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  assert.deepEqual(at, [[-5, -5], [-5, 5], [5, -5], [5, 5]]);
  assert.equal(out.kerbs.filter((q) => q.laid).length, 1, "the one with a piece laid");
  assert.ok(out.kerbs.every((q) => q.deg === 90));
});

