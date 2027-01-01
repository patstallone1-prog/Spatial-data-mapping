// The plants of shops and homes are real ones (the owner, 1 January 2027: no "single shape green blobs").
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { FILE, SIZES, housePlant, plantGroup } from "../docs/inferred-interiors/house-plants.mjs";
import { buildInferredHouse } from "../docs/inferred-interiors/renderer.mjs";
import { storeFixtures } from "../docs/city/store-room.mjs";
import { bare, sprigs, stood } from "../tools/plants/house_plants.mjs";
import { roomBudget } from "../tools/unreal/room_budget.mjs";

const GLB = new URL(`../docs/interior-assets/${FILE}`, import.meta.url);
const ring = { type: "Polygon", coordinates: [[[0, 0], [6, 0], [6, 5], [0, 5], [0, 0]]] };
const plant = (id, role, [x, z], size) => ({ id, role, position_m: [x, 0, z], size_m: size, rotation_deg: 0, room_id: "r", support: { kind: "floor" }, asset: { procedural: true }, materials: {} });
const house = (objects) => ({ id: "h", style: { walls: ["#d8d0c2"], wood: "#8a6d4f", floor: "#a88", metal: "#333", fabric: "#556", accent: "#a55", stone: "#ccc" }, storeys: [{ level: 0, elevation_m: 0, height_m: 3, footprint: ring, inside: ring, rooms: [{ id: "r", kind: "living", polygon: ring, materials: { floor: "#a88", walls: "#eee", ceiling: "#fff" } }], walls: [], openings: [], objects }], stairs: [], envelope: { windows: [] } });
//: The file's nodes as stand-ins: a box a name, as tall and wide as the real one.
const scene = () => { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial(); for (const [name, [high, wide]] of Object.entries(SIZES)) { const o = new THREE.Mesh(new THREE.BoxGeometry(wide, high, wide).translate(0, high / 2, 0), m); o.name = name; g.add(o); } return g; };
const names = (g) => { const out = []; g.traverse((o) => { if (o.isMesh) out.push(o.name || o.geometry.type); }); return out; };

test("a plant in a room is a real one in its pot, and never a ball, loaded or not", async () => {
  const objects = [plant("p1", "plant", [2, 2], [0.5, 1.4, 0.5]), plant("p2", "plant_small", [4, 2], [0.17, 0.17, 0.17])], asked = [];
  for (const loadAsset of [null, async (url) => { asked.push(url); return scene(); }]) {
    const built = buildInferredHouse(THREE, house(objects), { loadAsset, assetBase: "http://x/interior-assets/", exterior: false }); await built.ready; await new Promise((r) => setTimeout(r, 0));
    const made = []; built.group.traverse((o) => { if (/^furnishing:plant/.test(o.userData.surface || "")) made.push(o); });
    assert.equal(made.length, 2);
    for (const o of made) {
      assert.ok(!names(o).some((n) => /Sphere|Icosa|Dodeca/.test(n)), `a made-up ball: ${names(o)}`);
      if (loadAsset) { const got = names(o); assert.ok(got.includes("pot") && got.includes("soil") && got.some((n) => n in SIZES && !["pot", "soil"].includes(n)), got.join()); }
    }
  }
  assert.ok(asked.length && asked.every((u) => u === `http://x/interior-assets/${FILE}`));
});
test("it fits the place it is given, keeps its own shape, and there are several kinds", () => {
  const kinds = new Set();
  for (let i = 0; i < 300; i += 1) for (const [size, reach] of [[[0.5, 1.4, 0.5], 0.39], [[0.45, 1.1, 0.45], 0.21], [[0.17, 0.17, 0.17], 0.12]]) {
    const p = housePlant(`x${i}`, size, reach), [high, wide] = SIZES[p.node]; kinds.add(p.node);
    assert.ok(wide * p.scale[0] <= reach + 1e-9, `${p.node} leans out`); assert.ok(p.y + high * p.scale[1] <= size[1] * 1.001, `${p.node} is too tall`);
    assert.ok(p.scale[1] / p.scale[0] <= 1.3001 && p.scale[1] >= p.scale[0] * 0.999); assert.deepEqual(housePlant(`x${i}`, size, reach), p);
  }
  assert.ok(kinds.size >= 12, [...kinds].join()); assert.ok(![...kinds].some((k) => k.startsWith("boxwood")));
});
test("the file has every plant at its size, each about 3,000 faces at most", () => {
  const raw = readFileSync(GLB), json = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)));
  assert.deepEqual(json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name).sort(), Object.keys(SIZES).sort());
  assert.equal(json.materials.length, 1); assert.equal(json.materials[0].alphaMode, "MASK"); assert.equal(json.materials[0].doubleSided, true);
  for (const m of json.meshes) assert.ok(json.accessors[m.primitives[0].indices].count / 3 <= 3100, m.name);
});
test("a pot wears its colour, and the file's own material stays as it was", () => {
  const s = scene(), own = s.getObjectByName("pot").material, g = plantGroup(THREE, s, { ...housePlant("a", [0.5, 1.4, 0.5]), pot: { scale: [1, 1, 1], colour: [0.1, 0.2, 0.3] } });
  const pot = g.getObjectByName("pot"); assert.ok(Math.abs(pot.material.color.r - 0.1) < 1e-6); assert.equal(own.color.r, 1); assert.equal(g.getObjectByName("soil").material, own);
});
test("a flower shop's stand-in shelves have pots and no balls", () => {
  const plan = { width: 6, depth: 8, door: 0, program: "florist", fixtures: [{ role: "plant_tiers", x: 0, z: 3, w: 1.2, d: 0.6 }, { role: "flower_table", x: 0, z: 5, w: 1.2, d: 0.7 }] };
  const g = storeFixtures(THREE, plan, { seed: 3 }); g.traverse((o) => assert.ok(!/Sphere/.test(o.geometry?.type || ""), "a ball"));
});
test("a home's limit leaves a plant out whole or not at all", () => {
  for (const [budget, out] of [[1100, 3], [5000, 0]]) {
    const g = new THREE.Group(), h = new THREE.Group(), floor = new THREE.Mesh(new THREE.BoxGeometry(8, 0.1, 8)); h.userData.surface = "furnishing:plant";
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.3, 20)), soil = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.01, 0.1)), leaves = new THREE.Mesh(new THREE.SphereGeometry(0.5, 40, 16)); h.add(pot, soil, leaves); g.add(floor, h);
    assert.equal(roomBudget(THREE, g, { budget, holds: (o) => o === floor }), out); assert.ok([pot, soil, leaves].every((o) => Boolean(o.userData.exportSkip) === out > 0));
  }
});
//: Faces as the builder keeps them: a list of triangles of places.
const faces = (...tris) => ({ p: tris.flat(), n: tris.flat().map(() => [0, 1, 0]), uv: tris.flat().map(() => [0, 0]), c: tris.flat().map(() => [1, 1, 1]), i: tris.flat().map((_, k) => k) });
test("the builder stands a plant on its stem, leaves a model's own earth behind and takes a scan's sprigs apart", () => {
  const stem = [[2, 1, 3], [2.02, 1, 3], [2.01, 2, 3]], leaf = [[2.01, 2, 3], [3, 2.5, 3], [2.5, 2.2, 3]], earth = [[1.8, 1, 3], [2.2, 1, 3], [2, 1.03, 3.2]];
  const g = stood(bare(faces(stem, leaf, earth))); assert.equal(g.i.length, 6); assert.equal(Math.min(...g.p.map((p) => p[1])), 0); assert.ok(Math.abs(g.p[0][0] + 0.01) < 1e-9);
  const sprig = (x) => [[[x, 0, 0], [x + 0.01, 0, 0], [x, 0.2, 0]], [[x - 0.05, 0.15, 0], [x + 0.05, 0.15, 0], [x, 0.18, 0]]], parts = sprigs(faces(...sprig(0), ...sprig(0.2), ...sprig(0.5)), 3);
  assert.deepEqual(parts.map((q) => q.i.length), [6, 6, 6]); assert.ok(Math.abs(Math.min(...parts[2].p.map((p) => p[0])) - 0.45) < 1e-9); assert.throws(() => sprigs(faces(...sprig(0)), 2));
});
