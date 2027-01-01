// The plants laid into a finished map's rooms (tools/unreal/room_plants.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { SIZES } from "../docs/inferred-interiors/house-plants.mjs";
import { SURFACE, glbOf, laid } from "../tools/unreal/room_plants.mjs";

const box = ([high, wide]) => { const p = [[-wide, 0, 0], [wide, 0, 0], [0, high, 0]]; return { position: p, normal: p.map(() => [0, 0, 1]), uv: p.map(() => [0.5, 0.5]), color: p.map(() => [1, 1, 1]), index: [0, 1, 2] }; };
const models = Object.fromEntries(Object.entries(SIZES).map(([k, v]) => [k, box(v)]));
const plant = (id, x, more = {}) => ({ id, at: [x, 4, 10], wide: 0.5, high: 1.4, potted: true, keep: true, reach: 0.38, ...more });

test("a plant keeps the pot it has, one without gets one, and one of a row too many is not laid", () => {
  const faces = (list) => laid(list, models).cells.reduce((n, c) => n + c.index.length / 3, 0);
  assert.equal(faces([plant("a", 1)]), 2); assert.equal(faces([plant("a", 1, { potted: false })]), 3); assert.equal(faces([plant("a", 1, { keep: false })]), 0);
});
test("it stands on its floor within its reach, a block's plants in one model", () => {
  const { cells } = laid([plant("a", 1), plant("b", 5), plant("c", 70)], models); assert.equal(cells.length, 2);
  const [one] = laid([plant("a", 1, { potted: false })], models).cells, y = one.position.filter((_, i) => i % 3 === 1), far = []; for (let i = 0; i < one.position.length; i += 3) far.push(Math.hypot(one.position[i] - 1, one.position[i + 2] - 10));
  assert.ok(Math.abs(Math.min(...y) - 4) < 1e-9 && Math.max(...y) <= 5.41); assert.ok(Math.max(...far) <= 0.381);
});
test("one material, cut out and seen from both sides, under its picture's own name", () => {
  const glb = glbOf(laid([plant("a", 1), plant("c", 70)], models).cells, Buffer.from("picture"), "kx_0123456789abcdef"), json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
  assert.equal(glb.length, glb.readUInt32LE(8)); assert.equal(json.meshes.length, 2); assert.deepEqual(json.materials.map((m) => [m.name, m.alphaMode, m.doubleSided]), [[SURFACE, "MASK", true]]); assert.equal(json.images[0].name, "kx_0123456789abcdef");
});
