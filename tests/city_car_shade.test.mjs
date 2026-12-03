// The cars' shade on themselves: baked as regions that fade (scripts/car_shade_bake.mjs), scaled
// on the street by the day's light and eased between workings-out so it never steps
// (docs/city/vehicles.mjs CAR_SHADE); and the clean-up that turned the bought-in cars' panels
// to face out (scripts/car_lod.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { SHADE_BAKE, bakeShade, buildTree, hemisphere, nearestHit } from "../scripts/car_shade_bake.mjs";
import { dropStrays, liftDropped, orientFaces, smoothNormals } from "../scripts/car_lod.mjs";
import { CAR_SHADE } from "../docs/city/vehicles.mjs";

//: A box as a part: ``lo``..``hi``, its 12 triangles wound outward, the vertices shared, each
//: corner's normal out along its diagonal.
function box(lo, hi, name = "body") {
  const pos = [], nor = [];
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
    pos.push(x, y, z);
    const d = [x - (lo[0] + hi[0]) / 2, y - (lo[1] + hi[1]) / 2, z - (lo[2] + hi[2]) / 2], l = Math.hypot(...d);
    nor.push(...d.map((c) => c / l));
  }
  // Corners: index = 4 * (x hi) + 2 * (y hi) + (z hi).
  const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  const idx = [];
  for (const [a, b, c, d] of quads) idx.push(a, b, c, a, c, d);
  return { name, pos: Float32Array.from(pos), nor: Float32Array.from(nor), col: new Float32Array(pos.length).fill(0.8), idx: Uint32Array.from(idx), occluder: true };
}

test("the sheet the cars were checked with from every side is in the repository", () => {
  // (Also what tells CI's test selection that a change to it is this file's to check.)
  const root = new URL("../", import.meta.url);
  const tool = readFileSync(new URL("tools/dev/car_angles.mjs", root), "utf8"), page = readFileSync(new URL("docs/city/car-angles.html", root), "utf8");
  assert.match(tool, /city\/car-angles\.html/);
  assert.match(page, /window\.shoot = shoot/);
  assert.match(page, /fleetMaterial\(THREE, part/, "drawn through the page's own materials");
});

test("the bake's rays: a tree finds the nearest triangle, the hemisphere leans up", () => {
  const b = box([-1, 0, -1], [1, 1, 1]);
  const tris = new Float32Array(b.idx.length * 3);
  b.idx.forEach((v, i) => tris.set(b.pos.subarray(v * 3, v * 3 + 3), i * 3));
  const tree = buildTree(tris);
  assert.ok(Math.abs(nearestHit(tree, 0, 5, 0, 0, -1, 0, 10) - 4) < 1e-5, "down onto the top");
  assert.equal(nearestHit(tree, 0, 5, 0, 0, 1, 0, 10), 10, "nothing above");
  const dirs = hemisphere(SHADE_BAKE.rays);
  assert.equal(dirs.length / 3, SHADE_BAKE.rays);
  let z = 0;
  for (let i = 0; i < dirs.length; i += 3) { assert.ok(dirs[i + 2] >= 0); z += dirs[i + 2]; }
  assert.ok(z / SHADE_BAKE.rays > 0.6, "cosine-weighted: most of the rays near the normal");
});

test("shade is a region: dark where a panel is shut in, none in the open, never full", () => {
  // A slab (a car's floor) over the road, a post under it: under the slab is shut in, its top open.
  const slab = box([-1, 0.3, -1], [1, 0.4, 1]);
  const post = box([-0.1, 0, -0.1], [0.1, 0.3, 0.1], "trim");
  const [s, p] = bakeShade([slab, post], { lod: "full" });
  const at = (part, shade, y) => { let sum = 0, n = 0; for (let i = 0; i < part.pos.length / 3; i += 1) if (Math.abs(part.pos[i * 3 + 1] - y) < 1e-6) { sum += shade[i]; n += 1; } return sum / n; };
  assert.ok(at(slab, s, 0.4) < 0.25, `the slab's top is open (${at(slab, s, 0.4)})`);
  assert.ok(at(post, p, 0) > at(slab, s, 0.4), "the post's foot, under the slab on the road, is darker");
  for (const v of [...s, ...p]) assert.ok(v >= 0 && v <= SHADE_BAKE.most + 1e-6, "never black");
});

test("the shade follows the day without a step", () => {
  CAR_SHADE.state = null;
  const day = CAR_SHADE.target(2, 1.15), night = CAR_SHADE.target(0, 0.2);
  assert.ok(day.x > night.x && day.y > night.y, "deeper and with the sun's share by day");
  // A day going to night over half an hour of game time, a frame every few game seconds.
  let last = null, biggest = 0;
  for (let m = 0; m <= 60; m += 0.05) {
    const light = Math.max(0, 1 - m / 30);
    const k = [...CAR_SHADE.follow(600 + m, 2 * light, 0.2 + 0.95 * light)];
    if (last) biggest = Math.max(biggest, Math.abs(k[0] - last[0]), Math.abs(k[1] - last[1]));
    last = k;
  }
  // Each frame moves a sliver of the way (a step of the whole difference would be ~0.05 here).
  assert.ok(biggest < 0.004, `largest change in one frame ${biggest}`);
  assert.ok(Math.abs(last[0] - night.x) < 1e-6, "and arrives");
  // Worked out every few minutes, not every frame: within one interval it only eases.
  CAR_SHADE.state = null;
  CAR_SHADE.follow(0, 2, 1.15);
  const mid = CAR_SHADE.follow(CAR_SHADE.every_min / 2, 0, 0.2)[0];
  assert.equal(mid, day.x, "a change of light waits for the next working-out");
  CAR_SHADE.state = null;
});

test("a panel wound inside-out is turned to face out, and its normals made again", () => {
  const b = box([-1, 0.3, -2], [1, 1.3, 2]);
  // Wind the top inside-out (a door panel as the bought-in models had them).
  const top = [3 * 3, 3 * 3 + 1];
  for (const t of top) { const a = b.idx[t * 3 + 1]; b.idx[t * 3 + 1] = b.idx[t * 3 + 2]; b.idx[t * 3 + 2] = a; }
  const turned = orientFaces([b]);
  assert.ok(turned.body >= 2, JSON.stringify(turned));
  const n = smoothNormals(b, 40);
  // Every vertex on the top now has its normal up.
  for (let i = 0; i < n.pos.length / 3; i += 1) if (Math.abs(n.pos[i * 3 + 1] - 1.3) < 1e-6 && n.nor[i * 3 + 1] > 0.5) return;
  assert.fail("no vertex on top with its normal up");
});

test("a lone shard is taken out, a whole piece kept; a corner dragged under the sill put back", () => {
  const panel = box([-0.9, 0.3, -1], [-0.8, 1, 1], "trim");
  const shard = { name: "trim", pos: Float32Array.of(-0.95, 1, -0.8, -0.95, 0.9, -0.8, -1.1, 0.7, -0.75), col: new Float32Array(9), idx: Uint32Array.of(0, 1, 2) };
  const parts = [{ ...panel }, shard];
  const gone = dropStrays(parts);
  assert.deepEqual(gone, { trim: 1 });
  assert.equal(parts[0].idx.length, 36, "the panel is whole");
  assert.equal(parts[1].idx.length, 0, "the shard is gone");
  // A fan whose middle was pulled down: back to the middle of its ring.
  const ring = [[0.8, 0.9, -0.9], [0.8, 0.9, 0], [0.8, 0.9, 0.9], [0.8, 0.5, 0.9], [0.8, 0.5, 0], [0.8, 0.5, -0.9]];
  const pos = Float32Array.from([0.8, 0.1, 0, ...ring.flat()]), idx = [];
  for (let i = 0; i < ring.length; i += 1) idx.push(0, 1 + i, 1 + ((i + 1) % ring.length));
  const fan = { name: "trim", pos, idx: Uint32Array.from(idx) };
  assert.equal(liftDropped([fan], []), 1);
  assert.ok(Math.abs(fan.pos[1] - 0.7) < 1e-6, `raised to ${fan.pos[1]}`);
});
