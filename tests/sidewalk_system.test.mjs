// The concrete family as one system (docs/110): the weather every surface of it takes, kerb paint
// with a hard edge, a survey island cut out of a junction's box, the pads' domes as relief.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const mod = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");
const M02 = mod("02-reconstructed-world-objects.js"), M09 = mod("09-where-openstreetmap-says-there-is.js");
const M15 = mod("15-interchanges-every-deck-s-height.js"), M19 = mod("19-the-dropped-kerb-at-every.js");
const M21 = mod("21-the-electrical-network-poles-towers.js");
const lift = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };

// ---- kerb paint ----
class Attr { constructor(array, itemSize, normalized = false) { this.array = array; this.itemSize = itemSize; this.normalized = normalized; this.count = array.length / itemSize; } }
class Geo {
  constructor() { this.attributes = {}; this.index = null; this.userData = {}; }
  setAttribute(n, a) { this.attributes[n] = a; return this; } getAttribute(n) { return this.attributes[n]; }
  setIndex(i) { this.index = Array.isArray(i) ? { array: i, count: i.length } : i; } getIndex() { return this.index; }
}
const THREE = { BufferGeometry: Geo, BufferAttribute: Attr };
const distanceToSegmentSquared = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz; const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0; return (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2; };
const kerbPaintHard = new Function("THREE", "distanceToSegmentSquared", `${lift(M21, "function kerbPaintHard(", "function addOfficialCurbZoneBands(")}\nreturn kerbPaintHard;`)(THREE, distanceToSegmentSquared);
// A kerb 12 m long along x, 0.15 m of top (z 0..0.15, y 0.2) and a face down to the road (z 0, y 0.2..0), in 2 m pieces.
function kerb() {
  const pos = [], col = [], idx = [];
  const quad = (p) => { const v = pos.length / 3; for (const q of p) { pos.push(...q); col.push(1, 1, 1); } idx.push(v, v + 1, v + 2, v, v + 2, v + 3); };
  for (let x = 0; x < 12; x += 2) { quad([[x, 0.2, 0], [x + 2, 0.2, 0], [x + 2, 0.2, 0.15], [x, 0.2, 0.15]]); quad([[x, 0, 0], [x + 2, 0, 0], [x + 2, 0.2, 0], [x, 0.2, 0]]); }
  const g = new Geo(); g.setAttribute("position", new Attr(Float32Array.from(pos), 3)); g.setAttribute("color", new Attr(Float32Array.from(col), 3)); g.setIndex(idx);
  return g;
}

test("kerb paint ends in a hard line: every triangle wholly paint or wholly bare, cut at the paint's end", () => {
  // Red from x = 3.3 to x = 8.6, along the kerb's line.
  const seg = [3.3, 0.05, 8.6, 0.05, 0.85, 0.18, 0.18, 1, 1];
  const made = kerbPaintHard(kerb(), () => [seg], 0.45);
  assert.ok(made && made.painted > 0);
  const P = made.geometry.getAttribute("position").array, C = made.geometry.getAttribute("color").array, I = made.geometry.getIndex().array;
  let redArea = 0, topRed = 0, faceRed = 0;
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]], reds = v.map((i) => C[i * 3] < 0.9 || C[i * 3 + 1] < 0.9);
    assert.ok(reds.every(Boolean) || !reds.some(Boolean), "no triangle shares paint and bare concrete: nothing fades");
    const xs = v.map((i) => P[i * 3]);
    if (reds[0]) {
      assert.ok(Math.min(...xs) >= 3.3 - 1e-4 && Math.max(...xs) <= 8.6 + 1e-4, `paint only between its ends: ${xs}`);
      const [a, b, c] = v.map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      const area = 0.5 * Math.hypot((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      redArea += area;
      if (a[1] > 0.19 && b[1] > 0.19 && c[1] > 0.19) topRed += area; else faceRed += area;
    }
  }
  // All of the kerb between the ends: its whole top (to the squares' line) and its whole face (to the road).
  assert.ok(Math.abs(topRed - 5.3 * 0.15) < 1e-3, `top ${topRed}`);
  assert.ok(Math.abs(faceRed - 5.3 * 0.2) < 1e-3, `face ${faceRed}`);
  assert.ok(Math.abs(redArea - 5.3 * 0.35) < 2e-3);
  // Where no line passes, the kerb is left as it was.
  assert.equal(kerbPaintHard(kerb(), () => [], 0.45), null);
});

test("paint stays on the kerb: a wide piece that only touches the line is not painted", () => {
  const g = new Geo();
  g.setAttribute("position", new Attr(Float32Array.from([0, 0.2, 0, 2, 0.2, 0, 1, 0.2, 5]), 3));
  g.setAttribute("color", new Attr(Float32Array.from([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3));
  g.setIndex([0, 1, 2]);
  const made = kerbPaintHard(g, () => [[-1, 0, 3, 0, 0.85, 0.18, 0.18, 1, 1]], 0.45);
  assert.equal(made.painted, 0);
  assert.match(M21, /const made = kerbPaintHard\(kerb\.geometry, near, KERB_PAINT_REACH_M\);/);
});

// ---- islands and junctions ----
test("a survey island drawn across a cross street is cut at the junction's box, a median either side", () => {
  const kbRingOutOfJunctions = new Function(`${lift(M15, "const JUNCTION_CUT", "async function kbBuildIslands(")}\nreturn kbRingOutOfJunctions;`)();
  // A median 2 m wide from x = 0 to 60; a cross street's box from x = 24 to 38.
  const ring = [[0, -1], [60, -1], [60, 1], [0, 1]], inBox = (x) => x > 24 && x < 38;
  const pieces = kbRingOutOfJunctions(ring, inBox);
  assert.equal(pieces.length, 2);
  const spans = pieces.map((p) => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0]))]).sort((a, b) => a[0] - b[0]);
  assert.ok(Math.abs(spans[0][0]) < 1e-9 && Math.abs(spans[0][1] - 24) <= 0.5 && Math.abs(spans[1][0] - 38) <= 0.5 && Math.abs(spans[1][1] - 60) < 1e-9, JSON.stringify(spans));
  // Nothing of it is left in the box; each piece is the outline's own width, its end square.
  for (const p of pieces) { assert.ok(p.every(([x]) => !(x > 24.5 && x < 37.5))); assert.ok(Math.abs(Math.max(...p.map((q) => q[1])) - 1) < 1e-9 && Math.abs(Math.min(...p.map((q) => q[1])) + 1) < 1e-9); }
  // No junction, a short box, or a squat shape: the outline as it was.
  assert.equal(kbRingOutOfJunctions(ring, () => false)[0], ring);
  assert.equal(kbRingOutOfJunctions(ring, (x) => x > 24 && x < 26)[0], ring);
  const squat = [[0, 0], [8, 0], [8, 7], [0, 7]];
  assert.equal(kbRingOutOfJunctions(squat, (x) => x > 2 && x < 6)[0], squat);
  assert.match(M15, /const pieces = kbRingOutOfJunctions\(c\.ring, insideJunctionBox\);/);
});

// ---- the concrete family ----
test("every scored concrete takes the one weather, laid from the world, its layers their own measures", () => {
  const src = lift(M02, "NEAR_SURFACE.concreteWeather ||=", "NEAR_SURFACE.scoredNormal ||=");
  const X = Function(`return ${src.slice(src.indexOf("{"), src.indexOf("};") + 1)}`)();
  for (const k of ["pour", "tone", "blotch", "spill", "spot", "speck", "gutter", "joint_dirt", "crack", "aggregate", "lip_tone", "face_streak"]) assert.ok(k in X, k);
  // New lighter than old; spots in two sizes, more on old concrete; no layer darkens by half on its own.
  assert.ok(X.tone[0] > 1 && X.tone[1] < 0.95 && X.spot.share[1] > X.spot.share[0] && X.spot.r_m[1] > X.speck.r_m[1]);
  // (Heavier since 2026-12-20, the owner's ask: more contrast square to square.)
  assert.ok(X.blotch + X.spill + X.gutter + X.joint_dirt < 0.75);
  // Square to square: each its own shade, some grimier; moss along the joints in patches; the
  // stones and sand of the mix close to; concrete a touch warm.
  assert.ok(X.square > 0.03 && X.square < 0.12 && X.grime[1] > 0 && X.grime[1] < 0.25);
  assert.ok(X.moss_joint.colour[1] > X.moss_joint.colour[0] && X.moss_joint.width_m < 0.06);
  assert.ok(X.pebble.r_m[1] < 0.01 && X.pebble.share[1] > X.pebble.share[0] && X.sand > 0);
  assert.ok(X.warm[0] > X.warm[2] && X.warm[0] < 1.05);
  assert.match(src, /float kbWxMoss = 0\.0;/);
  assert.match(src, /float kbWxGrime = /);
  // In the world's metres from fixed seeds (the same in every tile and from every camera), never a picture.
  assert.match(src, /vec2 kbWxP = mod\(kbNsW\.xz, 256\.0\);/);
  const weather = src.slice(src.indexOf("NEAR_SURFACE.weatherColor"), src.indexOf("NEAR_SURFACE.scoredColor ||="));
  assert.doesNotMatch(weather, /cameraPosition|Math\.random/);
  // (The only maps it reads are the stand-in light's, for where a tree's crown and a wall are: docs/112.)
  assert.deepEqual([...weather.matchAll(/texture2D\((\w+)/g)].map((m) => m[1]).sort(), ["kbPLBounce", "kbPLMap"]);
  assert.match(weather, /float kbWxFeet = /);
  for (const k of ["tree", "wall", "feet"]) assert.ok(X[k] > 0 && X[k] < 0.5, k);
  // Walk, curb, apron and island all go through it.
  assert.match(M02, /kbSwRough = mix\(kbSwRough - 0\.12 \* kbSwDamp, \$\{f\(Q\.joint_rough\)\}, kbSwGroove\);\n  \$\{NEAR_SURFACE\.weatherColor\(mode, slabM\)\}/);
  assert.match(M02, /\$\{scored \? NEAR_SURFACE\.weatherPars : ""\}/);
  for (const kind of ["sidewalk", "narrow-walk", "curb", "apron", "median"]) assert.match(M02, new RegExp(`"?${kind}"?: \\{[^}]*scored: "`), kind);
});

test("a crossing's ramp is the walk's own concrete and squares, not a sheet of another colour", () => {
  assert.match(M19, /const CROSSING_RAMP_TONE = 0\.9\d*;/);
  assert.match(M19, /r\.color\.multiplyScalar\(CROSSING_RAMP_TONE\); r\.userData = \{ \.\.\.m\.userData, crossingRamp: true \}; delete r\.userData\.nearSurface;/);
  assert.doesNotMatch(M19, /multiplyScalar\(0\.64\)/);
});

test("the pads' domes are relief worked out a pixel at a time, lit and shadowed by the sun; no dome is a mesh", () => {
  const src = lift(M09, "const TACTILE_DOMES", "const TACTILE_WARNING = tactileWarningTexture();");
  assert.match(src, /patchMaterial\(material, "kbTactileDomes"/);
  assert.match(src, /normal = normalize\(normal \+ \(kbTdT \* kbTdG\.x \+ kbTdB \* kbTdG\.y\)/, "the flank's facing bends the light");
  assert.match(src, /directionalLights\[0\]\.direction/, "its shadow falls away from the sun");
  assert.match(src, /float kbTdNear = 1\.0 - smoothstep\(/, "only where a pixel can show a dome");
  assert.match(M09, /new THREE\.Mesh\(geometry, tactileDomes\(new THREE\.MeshStandardMaterial\(\{\n    map: TACTILE_WARNING/);
  // The canvas no longer paints a highlight on one side of every dome.
  assert.doesNotMatch(lift(M09, "function tactileWarningTexture()", "const TACTILE_DOMES"), /createRadialGradient/);
});

// ---- corners ----
test("a corner with no square piece is closed by its two kerb lines meeting, or one straight kerb", () => {
  const { cornerClosingRings } = new Function(`${lift(M09, "const CORNER_CLOSING", "function addPavementCornerClosings()")}\nreturn { cornerClosingRings };`)();
  // Two streets at right angles through the origin: A runs east, B runs north; the corner is the
  // north-east one. Kerbs 5 m from each centreline, walks 3 m wide, each pulled back 9 m.
  const frame = {
    alongA: (t, off) => [t, off], alongB: (u, off) => [off, u],
    meet: (offA, offB) => [offB, offA],
  };
  const A = { cut: 9, width: 3 }, B = { cut: 9, width: 3 };
  const rings = cornerClosingRings(frame, 5, 5, A, B);
  assert.equal(rings.length, 2, "an L of two pieces round the kerb corner");
  const area = (r) => Math.abs(r.reduce((s, q, i) => s + q[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * q[1], 0)) / 2;
  // The L between the ends: 8 x 8 less 1 x 1... the square from the kerb corner (5,5) to the ends (9,9), less the block behind the walks' backs (8..9).
  const total = rings.reduce((s, r) => s + area(r.ring), 0);
  assert.ok(Math.abs(total - (4 * 4 - 1 * 1)) < 1e-9, `area ${total}`);
  for (const { ring, kerb } of rings) {
    assert.deepEqual(ring[0], [5, 5], "each piece fans from the kerb corner");
    assert.ok(ring.reduce((s, q, i) => s + q[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * q[1], 0) > 0, "facing up");
    // Its kerb side runs along a kerb line (x = 5 or y = 5): a straight line to the corner.
    for (const [a, b] of kerb) assert.ok((ring[a][0] === 5 && ring[b][0] === 5) || (ring[a][1] === 5 && ring[b][1] === 5), JSON.stringify([ring[a], ring[b]]));
  }
  // Kerb lines that do not meet in front of both ends (an obtuse corner): one straight kerb, end to end.
  const wide = { ...frame, meet: () => [-3, -3] };
  const one = cornerClosingRings(wide, 5, 5, A, B);
  assert.equal(one.length, 1);
  assert.equal(one[0].ring.length, 4);
  assert.match(M15, /const cornersClosed = addPavementCornerClosings\(\);/);
  assert.match(M09, /mesh\.userData\.basis = "inferred";\n        mesh\.userData\.from = "corner_closing";/, "tagged, and laid as the walk is");
});

test("a pavement that begins later than its corner's cut is carried back to the corner piece", () => {
  const laid = [], run = (cut, real, { road = false } = {}) => {
    laid.length = 0;
    return new Function("squarePavementMesh", "addMerged", "stampPavedRing", "onAnotherCarriageway", "cornerOnSurveyedIsland", `
      const pavementCornerCuts = new Map([["0:1", { valid: true, cut: ${cut} }]]), pavementCornerPieces = new Set(["0:1"]), pavementRealEnds = new Map([["0:1", { cut: ${real}, width: 3, y: 4, thickness: 0.2 }]]);
      const cornerLegs = [{ id: 0, x: 0, y: 0, dx: 1, dy: 0, way: {} }], legInner = () => 5, ROAD_TOP_M = 3.9, WALK_UV_M = 1.8;
      ${lift(M09, "const CORNER_CLOSING", "function addPavementCornerClosings()")}
      return addWalkEndBridges();`)((ring, kerb) => (laid.push({ ring, kerb }), { userData: {} }), () => {}, () => {}, () => road, () => false);
  };
  assert.equal(run(9, 11), 1);
  assert.deepEqual(laid[0].ring.map((q) => q.map((v) => +v.toFixed(2))), [[8.97, 5], [11.03, 5], [11.03, 8], [8.97, 8]], "from the piece to the walk, lapping both, out from the kerb line");
  assert.deepEqual(laid[0].kerb, [[0, 1]]);
  assert.equal(run(9, 9.02), 0, "they meet"); assert.equal(run(9, 30), 0, "no walk near"); assert.equal(run(9, 11, { road: true }), 0, "not across a road");
  // And a closing is laid to where the concrete stops, not to where a walk was only meant to.
  assert.match(M09, /real && real\.cut > 0 [^\n]*cut: real\.cut \+ C\.lap_m/);
  assert.match(M15, /addPavementCornerClosings\(\);\naddWalkEndBridges\(\);/);
});

test("inferred pavement and the coarse tile's pavement are the walk's own concrete", () => {
  const M18 = mod("18-inside-the-parks-playgrounds-dog.js");
  assert.match(M18, /\["paving", \{ map: SIDEWALK, color: 0xffffff, roughness: 0\.94 \}\]/);
  assert.match(M09, /TILE_WALK_MATERIAL\.map = SIDEWALK; TILE_WALK_MATERIAL\.color\.set\(0xffffff\)/);
  assert.match(M09, /TILE_WALK_MATERIAL\.userData\.nearSurface = "sidewalk"/);
});

test("the underlay does not ride up through a roadway, and a junction's bare ground is concrete", () => {
  const src = lift(M09, "function underlayOffRoad(mesh)", "function addPavementCornerClosings()");
  assert.match(src, /pos\.setY\(i, pos\.getY\(i\) - UNDERLAY_SUNK_M\);/);
  assert.match(M09, /\(typeof underlayOffRoad === "function" \? underlayOffRoad : \(m\) => m\)\(ribbon\(side < 0 \? run\.slice\(\)\.reverse\(\) : run, width, color, opacity, PROPERTY_LINE_PAVEMENT_Y,/);
  const floor = lift(M09, "const JUNCTION_FLOOR", "window.kerbsidePavementCorners");
  assert.match(floor, /if \(pavementTopAt\(x, z\) !== undefined \|\| buildingAt\(x, z\)\) continue;/, "only where nothing is laid");
  assert.match(floor, /position\.push\(x \+ dx, PROPERTY_LINE_PAVEMENT_Y, z \+ dz\)/, "low: under every yard and plaza laid later");
  assert.match(floor, /mesh\.userData\.from = "junction_floor";/);
  assert.match(M15, /const junctionFloorCells = addJunctionFloors\(\);/);
});

test("the street probes are the page-side helpers the record's checks were made with", () => {
  const probe = readFileSync(new URL("../tools/dev/street_probe/probe.js", import.meta.url), "utf8");
  for (const name of ["__top", "__obl", "__sum", "__dump", "__paint", "__hour"]) assert.ok(probe.includes(`window.${name} = `), name);
  // (Evaluated by kb_page as the body of an async function: it must parse as one.)
  assert.doesNotThrow(() => new (Object.getPrototypeOf(async () => {}).constructor)(probe));
  for (const tool of ["plot.py", "sheet.py"]) assert.ok(readFileSync(new URL(`../tools/dev/street_probe/${tool}`, import.meta.url), "utf8").startsWith('"""'));
});

test("concrete takes the sun warmer and brighter and the shade cooler and darker; the city's light is not changed", () => {
  const src = lift(M02, "PROXY_LIGHT.concreteLight ||=", "const NEAR_SURFACE = globalThis.__kerbsideNearSurface");
  const L = Function(`return ${src.slice(src.indexOf("{"), src.indexOf("};") + 1)}`)();
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  assert.ok(lum(L.sun) > 1 && L.sun[0] > L.sun[2], "the sun: brighter, warm");
  assert.ok(lum(L.shade) < lum(L.open) && lum(L.open) <= 1 && L.shade[2] > L.shade[0], "shade: darker, cool");
  assert.match(M02, /#ifdef KB_CONCRETE\\n directLight\.color \*= \$\{PROXY_LIGHT\.concrete\("sun"\)\};/);
  assert.match(M02, /irradiance \*= mix\(\$\{PROXY_LIGHT\.concrete\("shade"\)\}, \$\{PROXY_LIGHT\.concrete\("open"\)\}, kbLit\);/);
  assert.match(M02, /if \(scored\) shader\.fragmentShader = "#define KB_CONCRETE\\n" \+ shader\.fragmentShader;/);
});

// ---- docs/115: fill edges that follow what they lie between, squares that do not curl ----
test("a strip of fill follows a slanted front in one piece and steps only at a real jump", () => {
  const M16 = mod("16-the-rest-of-the-roadway.js");
  const frontageStrips = new Function("FRONTAGE_MIN_M", `${lift(M16, "function frontageStrips(", "//: Where ``blocked(d)``")}\nreturn frontageStrips;`)(0.15);
  // A front at a slant: the far edge runs 2.0 -> 3.0 m out over one metre along.
  const slant = [];
  frontageStrips((s) => [0.5, 2.5 + s], -0.5, 0.5, (s0, e0, s1, e1) => slant.push([s0, e0, s1, e1]));
  assert.equal(slant.length, 1, "one four-sided piece");
  assert.deepEqual(slant[0], [-0.5, [0.5, 2.0], 0.5, [0.5, 3.0]]);
  // One house set back from the next at s = 0.1: square-ended pieces either side, no slant across.
  const step = [];
  frontageStrips((s) => [0.5, s < 0.1 ? 2.0 : 4.0], -0.5, 0.5, (s0, e0, s1, e1) => step.push([s0, e0[1], s1, e1[1]]));
  assert.ok(step.length >= 2);
  for (const [, f0, , f1] of step) assert.equal(f0, f1, "every piece square-ended");
  const jump = step.find(([, f]) => f === 4.0)[0];
  assert.ok(Math.abs(jump - 0.1) <= 0.07, `cut within a hand of the jump (${jump})`);
  // Nothing to lay (pavement right up to the front): nothing laid.
  const none = [];
  frontageStrips(() => [1.0, 1.05], -0.5, 0.5, (...a) => none.push(a));
  frontageStrips(() => null, -0.5, 0.5, (...a) => none.push(a));
  assert.equal(none.length, 0);
  // A strip is marked as paved only once its whole side is laid.
  assert.match(M16, /stamps\.push\(\[ring, fill\.top \+ FRONTAGE_BELOW_M\]\)/);
  assert.match(M16, /for \(const \[ring, top\] of stamps\) stampPavedRing\(ring, top\);/);
});

test("a walk's squares run square to its own road, one frame a straight run, a triangle at the turn (docs/190)", () => {
  assert.match(M02, /\{ runs, turns \} = g\.lib\.layWalks\(lines, grids\), F = g\.segments\(runs, lines\);/);
  assert.match(M02, /frame\.set\(g\.lib\.packTurns\(turns\), n \* n \* 4\);/);
  assert.match(M02, /#define KB_SW_REACH 7\.0/);
  // A driveway's drop begins at the edge the walk is drawn to.
  assert.match(M19, /while \(out < 1\.5 && pavementTopAt\(drop\.x - drop\.ox \* \(out \+ 0\.1\), drop\.z - drop\.oz \* \(out \+ 0\.1\)\) !== undefined\) out \+= 0\.1;/);
});
