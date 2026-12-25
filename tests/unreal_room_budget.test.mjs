// What of a room goes into the tiles (tools/unreal/room_budget.mjs, docs/175).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { needed, roomBudget } from "../tools/unreal/room_budget.mjs";

const at = (p) => new URL(`../tools/unreal/node_modules/${p}`, import.meta.url), skip = !existsSync(at("three/build/three.module.js"));
const THREE = skip ? null : await import(at("three/build/three.module.js")), S = skip ? null : (await import(at("meshoptimizer/index.module.js"))).MeshoptSimplifier;
if (S) await S.ready;
const room = () => {
  const g = new THREE.Group(), put = (role, r, n = 24) => { const h = new THREE.Group(); h.userData.surface = `furnishing:${role}`; h.add(new THREE.Mesh(new THREE.SphereGeometry(r, n, n), new THREE.MeshBasicMaterial())); g.add(h); return h.children[0]; };
  const floor = new THREE.Mesh(new THREE.BoxGeometry(8, 0.1, 8), new THREE.MeshBasicMaterial()); floor.name = "floor"; g.add(floor);
  return { g, floor, plant: put("plant", 1), vase: put("vase", 0.1), chair: put("dining_chair", 0.4), bed: put("bed", 0.9, 80), lamp: put("table_lamp", 0.2) };
};
test("a home keeps its floor, its bed and its chairs, thinned where they are heavy, and gives up its vases", { skip }, () => {
  const { g, floor, plant, vase, chair, bed, lamp } = room();
  const out = roomBudget(THREE, g, { budget: 2600, simplify: S, holds: (o) => o === floor });
  assert.equal(out, 3);
  assert.deepEqual([floor, chair, bed].map((o) => Boolean(o.userData.exportSkip)), [false, false, false]);
  assert.deepEqual([plant, vase, lamp].map((o) => Boolean(o.userData.exportSkip)), [true, true, true]);
  const n = bed.geometry.index.count / 3; assert.ok(n > 300 && n < 2400, `${n} triangles left`);
  assert.equal(needed(lamp, g), false);
});
test("a store keeps everything", { skip }, () => {
  const { g } = room(); assert.equal(roomBudget(THREE, g, { budget: 10, everything: true }), 0);
  g.traverse((o) => assert.ok(!o.userData.exportSkip));
});
