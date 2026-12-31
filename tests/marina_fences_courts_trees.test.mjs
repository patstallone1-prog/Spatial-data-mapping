// Fences, courts and trees in the Marina (2026-11-24): a fence's end is never joined onto another
// owner's fence, no fence stands on a public path, paving stops at a fence, a park's hard court
// is a slab to its fence, and a tree touching a lawn stands wholly on it.
// src/smc/renderer/page/module/17 and 18, run on their own with the page's world stubbed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

const read = (name) => readFileSync(new URL(`../src/smc/renderer/page/module/${name}`, import.meta.url), "utf8");
const trees = read("17-trees-a-trunk-limbs-and.js"), parks = read("18-inside-the-parks-playgrounds-dog.js");
function fn(source, name) {
  const at = source.indexOf(`\nfunction ${name}(`), gen = source.indexOf(`\nfunction* ${name}(`);
  const start = (at >= 0 ? at : gen) + 1;
  assert.ok(start > 0, `${name} is in the page`);
  let depth = 0, i = source.indexOf("{", start);
  for (; i < source.length; i += 1) { if (source[i] === "{") depth += 1; else if (source[i] === "}") { depth -= 1; if (!depth) break; } }
  return source.slice(start, i + 1);
}
const line = (source, start) => { const i = source.indexOf(start); assert.ok(i >= 0, start); return source.slice(i, source.indexOf("\n", i)); };

//: The fence-laying part of module 17, in a world of the caller's: buildings, roads, footways, paths.
function fenceWorld({ buildings = [], paths = [] } = {}) {
  const names = ["fenceOwnedBy", "noteFenceLine", "noteFenceGate", "fenceLinesNear", "fenceAlreadyThere", "inFenceGate", "fencePaths",
    "pathThroughFence", "pathTreadAt", "onPublicPath", "fencePieces", "layFence", "groundedFencePanel", "emitCarriedPanels", "closeFenceEnds", "fenceLinesAcross", "cutCoverBy",
    "treeOntoGrass", "clipBarycentric", "cutPavingAtFences"];
  const consts = ["const FENCE_WALK_SURFACES", "const FENCE_WALK_OFF", "const FENCE_WALK =", "const FENCE_LINE_CELL_M", "const FENCE_DOUBLE_M", "const FENCE_PIECE_STEP_M", "const FENCE_GATE_REACH_M", "const FENCE_CLOSE",
    "const fenceCloseStats", "const fenceLayStats", "const FENCE_BITE", "const TREE_ON_GRASS", "const FENCE_GROUND_STEP_M",
    "const FENCE_PAVED_SURFACES", "const fenceBiteStats"];
  const body = `
    const fenceGateGrid = new Map();
    var fenceOwnerNow = null, fencePanelsLaid = [], fencePathGrid = null;
    ${consts.map((c) => line(trees, c)).join("\n")}
    ${names.map((n) => fn(trees, n)).join("\n")}
    return { fenceOwnedBy, layFence, closeFenceEnds, fencePieces, onPublicPath, fenceLinesAcross, cutCoverBy, treeOntoGrass, cutPavingAtFences, groups,
      fenceLineGrid, stats: fenceCloseStats, get panels() { return fencePanelsLaid; } };`;
  const inBox = (x, z, [x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  const world = {
    THREE, groups: { ground: new THREE.Group() },
    buildingAt: (x, z) => buildings.find((b) => inBox(x, z, b)) || null,
    insideCarriageway: () => false, pavementTopAt: () => undefined, inDriveway: () => false, parkPavementAt: () => false,
    groundLiftAt: () => 0,
    // Paths: [x0, z0, x1, z1] in page metres, 2.4 m wide, as DATA's ways would make them.
    DATA: { ways: paths.map(([ax, az, bx, bz]) => ({ kind: "path", points: [[ax, -az], [bx, -bz]] })) },
    xy: (lon, lat) => [lon, lat],
  };
  return new Function(...Object.keys(world), body)(...Object.values(world));
}
const sink = () => ({ positions: [], uvs: [], indices: [] });

test("a fence's free end is not joined onto another owner's fence in line with it", () => {
  // A court's fence running east to x = 0, and 8 m on, a school's fence across its line.
  const W = fenceWorld();
  W.fenceOwnedBy("court:1"); W.layFence(sink(), -20, 0, 0, 0, 0, 3, 1);
  W.fenceOwnedBy("property:2"); W.layFence(sink(), 8, -10, 8, 10, 0, 1.8, 1);
  W.fenceOwnedBy(null);
  W.closeFenceEnds();
  assert.equal(W.stats.closed, 0, "nothing laid between the two fences");
  assert.ok(W.stats.other >= 1, "the other fence was what it would have run to");
});

test("a fence's free end is still carried on to its own fence and to a wall", () => {
  // One owner's fence in two runs with a gap, and another fence ending a step from a house.
  const W = fenceWorld({ buildings: [[30, -5, 40, 5]] });
  W.fenceOwnedBy("property:7");
  W.layFence(sink(), -20, 0, 0, 0, 0, 1.8, 1);
  W.layFence(sink(), 6, -10, 6, 10, 0, 1.8, 1);
  W.fenceOwnedBy("property:8"); W.layFence(sink(), 10, 0, 26, 0, 0, 1.8, 1);
  W.fenceOwnedBy(null);
  W.closeFenceEnds();
  assert.ok(W.stats.closed >= 2, `closed ${W.stats.closed}: onto its own fence, and onto the wall`);
});

test("no fence is closed across a park path, nor laid along one", () => {
  // A school fence ending 10 m short of its own fence, a path across the gap between them.
  const W = fenceWorld({ paths: [[4, -20, 4, 20]] });
  W.fenceOwnedBy("property:3");
  W.layFence(sink(), -20, 0, 0, 0, 0, 1.8, 1);
  W.layFence(sink(), 10, -10, 10, 10, 0, 1.8, 1);
  W.fenceOwnedBy(null);
  W.closeFenceEnds();
  assert.equal(W.stats.closed, 0, "the path stays open");
  // A fence drawn down the middle of a path is not laid on it; one beside the path is.
  const V = fenceWorld({ paths: [[0, 0, 40, 0]] });
  assert.deepEqual(V.fencePieces(0, 0, 40, 0), [], "nothing on the path's tread");
  assert.equal(V.fencePieces(0, 2.5, 40, 2.5).length, 1, "beside it, the whole fence");
});

test("paving that pokes under a fence into the next lawn is cut off along the fence line", () => {
  const W = fenceWorld();
  W.layFence(sink(), 0, -10, 0, 10, 0, 1.8, 1);
  // A paving square from x = -6 to x = +0.8 beside the fence (0.8 m of it past the fence, x = 0),
  // and a long plaza triangle whose middle is 20 m from the fence and whose tip is 0.5 m past it.
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute([-6, 0, -3, 0.8, 0, -3, 0.8, 0, 3, -6, 0, 3,
    -60, 0, -6, -60, 0, 6, 0.5, 0, 0], 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 0.5], 2));
  geom.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6]);
  const mesh = new THREE.Mesh(geom);
  mesh.userData.surface = "plaza";
  W.groups.ground.add(mesh);
  const stats = W.cutPavingAtFences();
  assert.ok(stats.triangles >= 3, `cut ${stats.triangles}`);
  const tri = (t) => [0, 1, 2].map((k) => { const i = geom.index.getX(t + k); return [geom.attributes.position.getX(i), geom.attributes.position.getZ(i)]; });
  let most = -Infinity, area = 0;
  for (let t = 0; t < geom.index.count; t += 3) {
    const [a, b, c] = tri(t);
    for (const p of [a, b, c]) most = Math.max(most, p[0]);
    area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  }
  assert.ok(most < 0.01, `cut on the fence's line: the furthest corner is at x = ${most.toFixed(3)}`);
  const kept = 6 * 6 + 0.5 * 12 * 60.5 * (1 - (0.5 / 60.5) ** 2);
  assert.ok(Math.abs(area - kept) < 0.5, `the paving this side kept whole (${area.toFixed(2)} of ${kept.toFixed(2)} m²)`);
  // A cover that runs well on through a gap (3 m past) is not a bit, and is left alone.
  assert.equal(W.fenceLinesAcross([[-6, -3], [3, -3], [3, 3]]).length, 0);
  // The pass runs once every fence is laid, closings too.
  assert.ok(parks.indexOf("cutPavingAtFences(") > parks.indexOf("closeFenceEnds();"));
  assert.equal(stats.left, 0, "and the page's own count of what is left is nothing");
});

test("paving past a fence's end is kept; only the bit beside the fence is cut", () => {
  const W = fenceWorld();
  W.layFence(sink(), 0, -10, 0, 0, 0, 1.8, 1);          // the fence ends at z = 0 (a gate beyond)
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute([-6, 0, -2, 1, 0, -2, 1, 0, 2, -6, 0, 2], 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geom.setIndex([0, 1, 2, 0, 2, 3]);
  const mesh = new THREE.Mesh(geom);
  mesh.userData.surface = "walk";
  W.groups.ground.add(mesh);
  const stats = W.cutPavingAtFences();
  let area = 0, besideFence = 0;
  for (let t = 0; t < geom.index.count; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => { const i = geom.index.getX(t + k); return [geom.attributes.position.getX(i), geom.attributes.position.getZ(i)]; });
    const A = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    area += A;
    const mx = (a[0] + b[0] + c[0]) / 3, mz = (a[1] + b[1] + c[1]) / 3;
    if (mx > 0.01 && mz < -0.01 && A > 1e-9) besideFence += A;
  }
  assert.ok(besideFence < 1e-6, "nothing left beyond the fence beside it");
  assert.ok(Math.abs(area - (7 * 4 - 1 * 2)) < 1e-3, `the part past its end kept (${area.toFixed(3)} m²)`);
  assert.equal(stats.left, 0);
});

test("paving that carries on beyond a fence (paved both sides) is not cut", () => {
  const W = fenceWorld();
  W.layFence(sink(), 0, -10, 0, 10, 0, 1.8, 1);
  assert.equal(W.fenceLinesAcross([[-6, -3], [0.8, -3], [0.8, 3]], () => false).length, 0, "beyond is not lawn");
  assert.equal(W.fenceLinesAcross([[-6, -3], [0.8, -3], [0.8, 3]], (x) => x > 0).length, 1, "beyond is lawn");
});

test("a tree whose base touches a lawn is moved wholly onto it; one in paving stays", () => {
  const W = fenceWorld();
  const lawn = (x) => x > 0;      // grass east of x = 0, paving west
  const moved = W.treeOntoGrass(0.2, 0, (x) => lawn(x));
  assert.ok(Array.isArray(moved), "moved");
  assert.ok(moved[0] - 0.6 >= -1e-9, `the whole base on grass (x = ${moved[0].toFixed(2)})`);
  assert.ok(Math.hypot(moved[0] - 0.2, moved[1]) <= 0.75, "the least way");
  assert.equal(W.treeOntoGrass(-3, 0, (x) => lawn(x)), null, "a tree in paving keeps its place");
  assert.equal(W.treeOntoGrass(3, 0, (x) => lawn(x)), null, "a tree on the lawn keeps its place");
  assert.equal(W.treeOntoGrass(0.2, 0, (x) => lawn(x), () => false), false, "nowhere allowed: left, and counted");
});

test("a hard court in a park stands on a concrete slab toned to the court, out to its fence", () => {
  const courtSlabColour = new Function(`${line(trees, "const COURT_SLAB_GREY")}\n${fn(trees, "courtSlabColour")}\nreturn courtSlabColour;`)();
  const tennis = courtSlabColour({ play: 0x28503b }), grey = 0xb3b0a8;
  const rgb = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  const [r, g, b] = rgb(tennis);
  assert.ok(g > r && g > b, "greener than the plain grey");
  assert.ok(rgb(grey).every((v, i) => Math.abs(v - rgb(tennis)[i]) < 70), "still concrete, not paint");
  assert.ok(trees.includes(": inPark !== null ? `slab:${courtSlabColour(style)}` : `hard:${style.surround}`;"));
});

test("a basketball court's filler is one pour in the court's own colour, in a park or out", () => {
  assert.ok(trees.includes("const COURT_POURED = /^basketball/;"));
  assert.ok(trees.includes("COURT_POURED.test(pitch.s) ? `pour:${style.play}`"));
  // Drawn with the court's own surface material: no joints (not SIDEWALK), the play colour.
  const pour = trees.slice(trees.indexOf('variant.startsWith("pour:")'), trees.indexOf('variant.startsWith("slab:")'));
  assert.match(pour, /map: courtSurface\(Number\(variant\.slice\(5\)\)\)/);
  assert.doesNotMatch(pour, /SIDEWALK/);
});

// ---- squares of fence that should not exist (2026-12-12) -----------------------------------------
// Bay and Webster: a garden fence squared off onto itself into a free-standing box, and a cage
// round the painted courts in Marina Middle School's yard. Courts and playgrounds keep four sides.

//: Three sides of a 7 m yard, open on the x = 0 side, laid by ``owner``.
function threeSides(W, owner) {
  W.fenceOwnedBy(owner);
  W.layFence(sink(), 0, 0, 7, 0, 0, 1.5, 1);
  W.layFence(sink(), 7, 0, 7, 7, 0, 1.5, 1);
  W.layFence(sink(), 7, 7, 0, 7, 0, 1.5, 1);
  W.fenceOwnedBy(null);
}
//: The panels closeFenceEnds added, as [ax, az, bx, bz].
function closings(W) {
  const before = new Set([...W.fenceLineGrid.values()].flat());
  W.closeFenceEnds();
  return [...new Set([...W.fenceLineGrid.values()].flat())].filter((l) => !before.has(l));
}

test("a garden fence's open side is not squared off onto its own other end: no free-standing box", () => {
  // No house within reach: the three sides stay three.
  const W = fenceWorld();
  threeSides(W, "ground:chainlink:0");
  const added = closings(W);
  assert.deepEqual(added.map((l) => [...l]), [], "no fourth side across the open end");
  assert.ok(W.stats.boxes >= 1, "the box that was not made is counted");
  // The house a metre and a half off its open side: each end is carried on to the wall, and the
  // house is the fourth side.
  const H = fenceWorld({ buildings: [[-12, -3, -1.5, 10]] });
  threeSides(H, "ground:board:0");
  const toWall = closings(H);
  assert.equal(toWall.length, 2, `each end to the wall: ${JSON.stringify(toWall.map((l) => [...l]))}`);
  for (const [ax, az, bx, bz] of toWall) assert.ok(Math.abs(az - bz) < 1e-6 && Math.min(ax, bx) < -1 && Math.max(ax, bx) < 0.01, "straight on along its own line, to the wall");
});

test("a court's or a playground's fence still closes on itself: four sides", () => {
  for (const owner of ["court:3", "area:playground-1", "property:9"]) {
    const W = fenceWorld();
    threeSides(W, owner);
    const added = closings(W);
    assert.ok(added.length >= 1, `${owner}: the open side is closed`);
    assert.ok(added.some(([ax, az, bx, bz]) => Math.abs(ax - bx) < 1e-6 && Math.abs(Math.abs(az - bz) - 7) < 0.6), `${owner}: a side across the open end: ${JSON.stringify(added.map((l) => [...l]))}`);
  }
});

test("a court inside a school's fenced yard has no fence of its own; a park's court keeps its fence", () => {
  const pointInRing = (x, y, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const ringCentroid = (ring) => { const n = ring.length - 1; return [ring.slice(0, n).reduce((s, p) => s + p[0], 0) / n, ring.slice(0, n).reduce((s, p) => s + p[1], 0) / n]; };
  // The page's own rule, on the published data, in a flat frame about the Marina.
  const KX = 111320 * Math.cos(37.8 * Math.PI / 180), KY = 111320;
  const xy = (lon, lat) => [(lon + 122.44) * KX, (lat - 37.8) * KY];
  const make = new Function("xy", "ringCentroid", "pointInRing", `${line(trees, "const FENCED_YARDS")}\n${fn(trees, "courtInFencedYard")}\nreturn { FENCED_YARDS, courtInFencedYard };`);
  const page = make(xy, ringCentroid, pointInRing);
  const json = (name) => JSON.parse(readFileSync(new URL(`../docs/${name}`, import.meta.url), "utf8"));
  const layout = json("sf-corridor-parks.json").court_layout, fences = json("property-fences.json");
  const marinaMiddle = layout.court_complexes.find((c) => c.id === "c11");
  const mosconePads = layout.pads.filter((p) => /^rpd:facility:132:/.test(p.id));
  assert.ok(marinaMiddle && mosconePads.length >= 4, "Marina Middle School's half courts and Moscone's four court slabs are in the record");
  assert.equal(page.courtInFencedYard(marinaMiddle.p), false, "with no yard noted, every court is fenced as before");
  // Module 18 notes the schools and nurseries that are fenced on their line, as it plans them.
  for (const prop of fences.properties) if (prop.verdict === "fenced" && (prop.kind === "school" || prop.kind === "nursery"))
    page.FENCED_YARDS.push(prop.ring.map((p) => { const [x, y] = xy(p[0], p[1]); return [x, -y]; }));
  assert.ok(page.FENCED_YARDS.length > 50);
  assert.equal(page.courtInFencedYard(marinaMiddle.p), true, "the half courts in Marina Middle School's yard: fenced by the yard");
  for (const pad of mosconePads) assert.equal(page.courtInFencedYard(pad.p), false, `Moscone's ${pad.s} courts keep their own fence (${pad.id})`);
  // A park's tennis block elsewhere, and every court slab the parks department records.
  for (const pad of layout.pads) assert.equal(page.courtInFencedYard(pad.p), false, `a park's court slab keeps its fence: ${pad.id}`);
  // The page asks before it lays a court's fence, and the property fences note the yards.
  const courts = fn(trees, "buildCourts");
  assert.ok(courts.indexOf("if (courtInFencedYard(pitch.p))") > 0 && courts.indexOf("if (courtInFencedYard(pitch.p))") < courts.indexOf("layFence(courtFenceSink"));
  // (The yards are noted before the courts' gates are planned: the plan asks which courts stand in one.)
  const yards = parks.search(/prop\.verdict === "fenced" && \(prop\.kind === "school" \|\| prop\.kind === "nursery"\)\) \{[\s\S]{0,240}FENCED_YARDS\.push\(ring\)/);
  assert.ok(yards > 0 && yards < parks.indexOf("planCourtGates(ground).lines"));
});
