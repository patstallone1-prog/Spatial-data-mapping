// The ways in through the fences (docs/206-ways-in.md): a court's gate, a house's door and a garden's gate stay open, whoever lays a fence.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { cutAtWay, doorWay, gateWay, standsInWay } from "../docs/fence-net.mjs";
import { walkIn } from "../tools/unreal/check_doors.mjs";
import { mendTile } from "../tools/unreal/ground_mend.mjs";
import { kindOf, only, openTile, patternOf } from "../tools/unreal/open_ways.mjs";

const dir = new URL("../src/smc/renderer/page/module/", import.meta.url), module_ = (n) => readFileSync(new URL(readdirSync(dir).find((f) => f.startsWith(`${n}-`)), dir), "utf8");
const trees = module_(17), parks = module_(18);
const part = (from, to) => { const i = trees.indexOf(from), j = trees.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return trees.slice(i, j); };
const gates = () => new Function(`const FENCE_LINE_CELL_M = 6, FENCE_GATE_REACH_M = 1, fenceGateGrid = new Map(); ${part("function noteFenceGate(", "\n}\n")}\n}\n${part("function* fenceLinesNear(", "\n}\n")}\n}\n${part("function pastFenceGates(", "//: The footpaths, for the fences")} return { noteFenceGate, pastFenceGates };`)();
const near = (got, want) => { assert.equal(got.length, want.length, JSON.stringify(got)); got.forEach((r, i) => r.forEach((v, k) => assert.ok(Math.abs(v - want[i][k]) < 1e-6, JSON.stringify(got)))); };

test("a fence laid whole is cut exactly at a gate it runs along or across, and nowhere else", () => {
  const { noteFenceGate, pastFenceGates } = gates(); noteFenceGate(10, 0, 11.5, 0);
  near(pastFenceGates(0, 0.4, 40, 0.4), [[0, 0.4, 10, 0.4], [11.5, 0.4, 40, 0.4]]);
  near(pastFenceGates(40, 0, 0, 0), [[40, 0, 11.5, 0], [10, 0, 0, 0]]);
  near(pastFenceGates(0, 1.5, 40, 1.5), [[0, 1.5, 40, 1.5]]);
  near(pastFenceGates(9.9, -5, 9.9, 5), [[9.9, -5, 9.9, 5]]);
  near(pastFenceGates(10.5, -5, 10.5, 5), [[10.5, -5, 10.5, -1], [10.5, 1, 10.5, 5]]);
  near(pastFenceGates(10.2, 0, 11.2, 0), []);
});
test("the page notes the courts' gates before it lays the property's or the mapped fences, and asks for them", () => {
  const property = parks.indexOf("async function buildPropertyFences("), plan = parks.indexOf("planCourtGates(ground).lines", property), laid = parks.indexOf("groundedFencePanel(sink, ax, az, bx, bz, YARD_Y", property);
  assert.ok(plan > property && laid > plan); assert.ok(parks.slice(plan, laid).includes("of pastFenceGates("));
  const mapped = parks.indexOf("runStepsSliced(buildFencesSteps(ground))"); assert.ok(parks.lastIndexOf("planCourtGates(ground);", mapped) > parks.indexOf("await buildPropertyFences(ground)"));
});
test("the courts' gates are planned once, and no court in a fenced yard has any", () => {
  const src = part("//: The blocks of courts, and the pitches", "function buildCourts(ground)");
  const noted = [], run = new Function("COURT_STYLE", "HEADSET", "courtInFencedYard", "courtPainter", "courtGates", "noteFenceGate", "xy", `${src}; return planCourtGates;`)(
    { tennis: { fence: 3 } }, false, (p) => p[0][0] > 100, () => ({ at: () => [0, 0] }), (ring) => [{ a: ring[0], b: [ring[0][0] + 1.5, ring[0][1]] }], (...g) => noted.push(g), (lon, lat) => [lon, lat]);
  const court = (x) => ({ s: "tennis", p: [[x, 0], [x + 20, 0], [x + 20, 10], [x, 0]] }), ground = { pitches: [court(0), court(200)] };
  const plan = run(ground); assert.equal(run(ground), plan); assert.equal(noted.length, 1); assert.equal(plan.lines.length, 1); assert.equal(plan.gates.get(0).length, 1); assert.equal(plan.gates.has(1), false);
});
test("a face is cut at a way's sides; what lies beside it stays whole", () => {
  const w = gateWay([4, 0], [6, 0]), area = (l) => l.reduce((m, [a, b, c]) => m + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, 0);
  const left = [[[0, 0, 0], [10, 0, 0], [10, 2, 0]], [[0, 0, 0], [10, 2, 0], [0, 2, 0]]].flatMap((f) => cutAtWay(f, w)); assert.ok(Math.abs(area(left) - 16) < 1e-9);
  for (const f of left) assert.ok(f.every((v) => v[0] <= 4 + 1e-9) || f.every((v) => v[0] >= 6 - 1e-9)); assert.equal(cutAtWay([[0, 0, 3], [10, 0, 3], [10, 2, 3]], w), null);
  const d = doorWay({ at: [0, 1, 0], into: [0, 1], width: 1 }); assert.ok(standsInWay([-3, -2], [3, -2], d)); assert.ok(!standsInWay([-3, 2], [3, 2], d), "inside the house"); assert.ok(!standsInWay([1, -2], [3, -2], d));
});

// ---- finished squares ---------------------------------------------------------------------------
const file = (meshes) => {
  const doc = { scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], materials: [] }, data = [], put = (type, a, K = Float32Array) => { const w = type === "SCALAR" ? 1 : 3; doc.accessors.push({ type, componentType: K === Float32Array ? 5126 : 5125, count: a.length / w }); return data.push(K.from(a)) - 1; };
  for (const [surface, s] of meshes) { const primitives = [{ attributes: { POSITION: put("VEC3", s.V.flatMap((v) => v.slice(0, 3))), NORMAL: put("VEC3", s.V.flatMap((v) => v.slice(3, 6))) }, indices: put("SCALAR", s.T.flat(), Uint32Array), material: doc.materials.push({ name: surface, pbrMetallicRoughness: {} }) - 1 }];
    doc.scenes[0].nodes.push(doc.nodes.push({ mesh: doc.meshes.push({ primitives }) - 1, extras: { surface, material_key: surface } }) - 1); }
  return { doc, data };
};
const fence = (x0, x1, h) => { const s = { V: [], T: [] }; for (let i = 0; i <= 4; i += 1) { const x = x0 + (x1 - x0) * i / 4; s.V.push([x, 0, 0, 0, 0, 1], [x, h, 0, 0, 0, 1]); if (i) s.T.push([i * 2 - 2, i * 2, i * 2 + 1], [i * 2 - 2, i * 2 + 1, i * 2 - 1]); } return s; };
const floor = { V: [[-5, 0, -5, 0, 1, 0], [40, 0, -5, 0, 1, 0], [40, 0, 5, 0, 1, 0], [-5, 0, 5, 0, 1, 0]], T: [[0, 2, 1], [0, 3, 2]] };
const spans = (f, surface) => { const n = f.doc.nodes.find((q) => q.extras.surface === surface && q.mesh !== undefined); if (!n) return []; const p = f.doc.meshes[n.mesh].primitives[0], P = f.data[p.attributes.POSITION], I = f.data[p.indices]; return Array.from({ length: I.length / 3 }, (_, t) => { const x = [0, 1, 2].map((k) => P[I[t * 3 + k] * 3]); return [Math.min(...x), Math.max(...x)]; }); };

test("a hole in front of a house's door is not closed; one beside it is", () => {
  const holes = [{ a: [4, 0], b: [6.5, 0], y: 0, h: 1.8, net: false, to: "wall" }, { a: [24, 0], b: [26, 0], y: 0, h: 1.8, net: false, to: "wall" }], make = () => file([["terrain", floor], ["fence:board", fence(0, 4, 1.8)], ["fence:board", fence(20, 24, 1.8)]]);
  assert.equal(mendTile(make(), { holes }).stats.closed, 2);
  const { stats } = mendTile(make(), { holes, ways: [doorWay({ at: [5.2, 0, 2], into: [0, 1], width: 0.9 })] }); assert.equal(stats.closed, 1); assert.equal(stats.ways_kept, 1);
});
test("a finished square's fence is opened at the gate, a closed hole is taken out, and only the fences touched are handed on", () => {
  const f = file([["terrain", floor], ["fence:chainlink|property", fence(0, 20, 2)], ["fence:board", fence(22, 30, 2)], ["fence:court", fence(0, 20, 3)]]);
  const cut = openTile(f, { gates: [{ a: [9, 0], b: [10.5, 0] }], holes: [{ a: [2, 0], b: [4, 0] }] });
  for (const [a, b] of spans(f, "fence:chainlink|property")) { assert.ok(b <= 9 + 1e-5 || a >= 10.5 - 1e-5, `${a} ${b}`); assert.ok(b <= 2.05 || a >= 3.95, `${a} ${b}`); }
  assert.ok(spans(f, "fence:court").some(([a, b]) => a < 10 && b > 9.5), "a court's own fence has its gate already");
  const kinds = new Set(Object.keys(cut).map(kindOf)); assert.deepEqual([...kinds].sort(), ["fence:chainlink", "fence:court"]);
  const r = only(f, new Set(["fence:chainlink"])); assert.deepEqual(r.file.doc.nodes.map((n) => n.extras.surface), ["fence:chainlink|property"]);
  const p = new RegExp(patternOf(new Set(["fence:chainlink"]))); assert.ok(p.test("fence_chainlink_post") && p.test("fence:chainlink|property") && !p.test("fence:board"));
});
test("a garden's gate is walked from the pavement, not from its house's floor a storey up", () => {
  const quad = (surface, [x0, y, z0], [x1, , z1]) => [{ surface, a: [x0, y, z0], b: [x1, y, z1], c: [x1, y, z0] }, { surface, a: [x0, y, z0], b: [x0, y, z1], c: [x1, y, z1] }];
  const gate = { at: [0, 0, 0], into: [0, 1], kind: "gate", width: 1.1, floor: 2.2 }; assert.equal(walkIn(gate, quad("walk", [-3, 0, -3], [3, 0, 3])).ok, true);
});
