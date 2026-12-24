// The low concrete that shows between a walk and a house is paved at the walk's height (docs/170).
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { outlines, pavePits, straighten } from "../tools/unreal/pavement_pits.mjs";

const kit = new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url), THREE = existsSync(kit) ? await import(kit) : null;
const skip = THREE ? false : "the exporter's three is not installed";
const quad = (x0, z0, x1, z1, y) => [x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0];
const triangulate = (outer, holes) => THREE.ShapeUtils.triangulateShape(outer.map((p) => new THREE.Vector2(...p)), holes.map((l) => l.map((p) => new THREE.Vector2(...p))));
const flat = (p) => { const out = []; for (let o = 0; o < p.length; o += 9) { const ny = (p[o + 5] - p[o + 2]) * (p[o + 6] - p[o]) - (p[o + 3] - p[o]) * (p[o + 8] - p[o + 2]); if (Math.abs(ny) > 1e-6) out.push([ny / 2, p[o + 1], p[o + 4], p[o + 7]]); } return out; };
const box = [0, 0, 20, 20];
// A street's edge at z = 6; two squares of walk with a five-metre gap between them; houses from z = 10.
const scene = { walks: [quad(0, 6, 7, 10, 0.18), quad(12, 6, 20, 10, 0.18)], low: [quad(0, 6, 20, 9, 0.005), quad(0, 7.5, 20, 12, -0.045)], other: [quad(0, 0, 20, 6, 0.06)], houses: [quad(0, 10, 20, 20, 8)], box, triangulate };

test("the gap between two pieces of walk is paved level with them, its two low layers no step", { skip }, () => {
  const got = pavePits(scene), tops = flat(got.position);
  assert.equal(got.pits, 1);
  assert.ok(Math.abs(got.m2 - 20) < 1, `${got.m2}`);
  for (const [area, ...ys] of tops) { assert.ok(area > 0, "faces up"); for (const y of ys) assert.ok(y > 0.1 && y < 0.2, `${y}`); }
  const m2 = tops.reduce((s, t) => s + t[0], 0);
  assert.ok(m2 > 19.5 && m2 < 23, `${m2}`);
});

test("low concrete under a house, or away from any walk, is left", () => {
  assert.equal(pavePits({ ...scene, walks: [quad(0, 6, 20, 10, 0.18)] }).pits, 0);
  assert.equal(pavePits({ ...scene, walks: [] }).pits, 0);
});

test("the open side toward the road has a kerb's face, and nothing is laid over the road", { skip }, () => {
  const p = pavePits(scene).position;
  let least = Infinity, face = 0;
  for (let i = 0; i < p.length; i += 3) least = Math.min(least, p[i + 2]);
  for (let o = 0; o < p.length; o += 9) if ([2, 5, 8].every((k) => Math.abs(p[o + k] - 6) < 0.02) && Math.max(p[o + 1], p[o + 4], p[o + 7]) - Math.min(p[o + 1], p[o + 4], p[o + 7]) > 0.15) face += 1;
  assert.ok(least > 5.98);
  assert.ok(face >= 4);
});

test("an outline keeps a hole apart and is drawn in few points", () => {
  const w = 8, on = new Uint8Array(64);
  for (let j = 1; j < 7; j += 1) for (let i = 1; i < 7; i += 1) on[j * w + i] = i === 3 && j === 3 ? 0 : 1;
  const loops = outlines(on, w, 8).map((l) => straighten(l, 0.5));
  assert.deepEqual(loops.map((l) => l.length).sort(), [4, 4]);
});
