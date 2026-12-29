// The vehicles the owner saw broken in Unreal on 2026-12-28 (docs/191): bicycles with both wheels in
// one place, a van whose back doors stood off it, a pickup turning shards of its wheels.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { BIKE, tyreRadii } from "../docs/city/vehicles.mjs";
import { shutBackDoors } from "../scripts/car_lod.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), skip = !existsSync(join(ROOT, "tools/unreal/node_modules/three")) || !existsSync(join(ROOT, "tools/unreal/node_modules/@gltf-transform"));
const header = (file) => { const b = readFileSync(file); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")); };
const span = (g, name) => {
  const node = g.nodes.find((n) => n.name === name), at = node.translation || [0, 0, 0], by = node.scale || [1, 1, 1];
  const a = g.meshes[node.mesh].primitives.map((p) => g.accessors[p.attributes.POSITION]);
  return [0, 1, 2].map((i) => [at[i] + by[i] * Math.min(...a.map((q) => q.min[i])), at[i] + by[i] * Math.max(...a.map((q) => q.max[i]))]);
};
function unpacked(files, look) {
  const out = mkdtempSync(join(tmpdir(), "kb-parts-"));
  try {
    execFileSync(process.execPath, [join(ROOT, "tools/unreal/unpack_models.mjs"), out, ...files.map((f) => join(ROOT, "docs/city/models", f))], { cwd: join(ROOT, "tools/unreal") });
    look((name) => header(join(out, `${name}.glb`)), (name) => JSON.parse(readFileSync(join(out, `${name}.json`), "utf8")), (name) => readFileSync(join(out, `${name}.glb`)));
  } finally { rmSync(out, { recursive: true, force: true }); }
}

test("a bicycle comes to Unreal with a wheel at each end, both on the ground", { skip }, () => unpacked(["fleet/bike-npc.glb"], (glb, note) => {
  const g = glb("bike-npc"), told = note("bike-npc").wheels;
  for (const [name, z] of [["wheel_front", BIKE.pivots.front_axle[2]], ["wheel_rear", BIKE.pivots.rear_axle[2]]]) {
    const [, y, along] = span(g, name);
    assert.ok(Math.abs(y[0]) < 0.01 && Math.abs(y[1] - 2 * BIKE.wheel_radius) < 0.01, `${name} stands on the ground: ${y}`);
    assert.ok(Math.abs((along[0] + along[1]) / 2 - z) < 0.01, `${name} is at its own end`);
    assert.deepEqual(told[name], [BIKE.pivots[name === "wheel_front" ? "front_axle" : "rear_axle"], BIKE.wheel_radius].flat());
  }
  // The pedals go round with the crank, which turns slower than the wheels by the gear.
  assert.ok(!g.nodes.some((n) => /^pedal/.test(n.name)));
  assert.ok(Math.abs(told.crank[3] / BIKE.wheel_radius - BIKE.gear) < 1e-9);
}));

test("every body beside lamps has colours of its own, so none is left to the importer", { skip }, () => unpacked(["fleet/jeep-full.glb"], (glb) => {
  for (const mesh of glb("jeep-full").meshes) {
    const has = mesh.primitives.map((p) => "COLOR_0" in p.attributes);
    assert.ok(has.every((h) => h === has[0]), mesh.name);
  }
}));

test("the van's back doors are in their opening: nothing of it hangs behind its bumper", { skip }, () => unpacked(["cars/promaster-full.glb"], (glb) => {
  const g = glb("promaster-full"), bumper = span(g, "trim")[2][1];
  for (const n of g.nodes) if (n.mesh !== undefined) assert.ok(span(g, n.name)[2][1] <= bumper + 1e-3, `${n.name} ends at ${span(g, n.name)[2][1]}, the bumper at ${bumper}`);
}));

test("doors standing off a van are brought in, with what is on them; shut doors are left", () => {
  const box = (x0, x1, y0, y1, z0, z1) => { const pos = []; for (const x of [x0, x1]) for (let y = y0; y <= y1 + 1e-9; y += 0.1) for (const z of [z0, z1]) pos.push(x, y, z); const idx = []; for (let i = 0; i + 2 < pos.length / 3; i += 1) idx.push(i, i + 1, i + 2); return { pos, idx }; };
  const part = (name, boxes) => { const pos = [], idx = []; for (const b of boxes) { const base = pos.length / 3; pos.push(...b.pos); idx.push(...b.idx.map((i) => i + base)); } return { name, pos: Float32Array.from(pos), idx: Uint32Array.from(idx) }; };
  const body = part("body", [box(-1, 1, 0.4, 2.5, 2.3, 2.9), box(-0.98, -0.05, 0.5, 2.4, 3.05, 3.15), box(0.05, 0.98, 0.5, 2.4, 3.05, 3.15)]);
  const trim = part("trim", [box(0.2, 0.3, 1.1, 1.3, 3.15, 3.18), box(-1, 1, 0.3, 0.5, 2.5, 2.99)]);
  const lamp = trim.pos.slice(-3);
  const done = shutBackDoors([body, trim]);
  assert.ok(Math.abs(done.ahead - 0.25) < 0.01, JSON.stringify(done));
  let back = -Infinity;
  for (let i = 2; i < body.pos.length; i += 3) back = Math.max(back, body.pos[i]);
  assert.ok(Math.abs(back - 2.9) < 0.01, "flush with the shell");
  assert.ok(Math.abs(trim.pos[2] - 2.9) < 0.01, "the handle goes with its door");
  assert.deepEqual([...trim.pos.slice(-3)], [...lamp], "the bumper stays");
  assert.equal(shutBackDoors([body, trim]), null, "and once shut, nothing moves again");
});

test("a car's tyres are read from all its wheels: a rim inside one is not taken for it", () => {
  const pos = [];
  const discs = [[-0.9, -1.7], [0.9, -1.7], [-0.9, 1.3], [0.9, 1.3]].map(([x, z], k) => {
    for (const r of [0.26, 0.41]) for (let a = 0; a < 48; a += 1) {
      // (Its rim torn: a quarter of the way round there is nothing.)
      const t = (a / 48) * 2 * Math.PI, up = r === 0.26 ? 0.26 : 0.41;
      if (r === 0.26 && a % 8 < 2) continue;
      pos.push(x, up + r * Math.cos(t), z + r * Math.sin(t));
    }
    const radius = k ? 0.26 : 0.34;
    return { cy: radius, cz: z, radius, x0: x - 0.15, x1: x + 0.15 };
  });
  for (const r of tyreRadii(Float32Array.from(pos), discs)) assert.ok(Math.abs(r - 0.41) < 0.02, String(r));
});

test("the GLK's own covers at the back are as red as the lamps put over them", { skip }, () => unpacked(["cars/glk-full.glb"], (glb, note, bytes) => {
  const b = bytes("glk-full"), g = glb("glk-full"), start = 28 + b.readUInt32LE(12);
  let clear = 0, red = 0;
  for (const mesh of g.meshes) for (const p of mesh.primitives) {
    if (g.materials[p.material].name !== "lamp") continue;
    const node = g.nodes.find((n) => g.meshes[n.mesh] === mesh), read = (a, i) => { const v = g.bufferViews[a.bufferView], n = a.type === "VEC4" ? 4 : 3, o = start + (v.byteOffset || 0) + (a.byteOffset || 0) + i * (v.byteStride || n * 4); return [0, 1, 2].map((k) => b.readFloatLE(o + k * 4)); };
    const at = g.accessors[p.attributes.POSITION], colour = g.accessors[p.attributes.COLOR_0];
    if (at.componentType !== 5126 || colour.componentType !== 5126) continue;
    // (The corners drawn: parts cut out of one another share their corners' list.)
    const ix = g.accessors[p.indices], view = g.bufferViews[ix.bufferView], from = start + (view.byteOffset || 0) + (ix.byteOffset || 0);
    const drawn = new Set(Array.from({ length: ix.count }, (_, k) => (ix.componentType === 5125 ? b.readUInt32LE(from + k * 4) : b.readUInt16LE(from + k * 2))));
    for (const i of drawn) {
      const q = read(at, i).map((v, k) => v * (node.scale?.[k] ?? 1) + (node.translation?.[k] ?? 0)), c = read(colour, i);
      if (q[2] < 1.7 || Math.abs(Math.abs(q[0]) - 0.713) > 0.14 || Math.abs(q[1] - 0.93) > 0.13) continue;
      if (c[0] > 3 * Math.max(c[1], c[2])) red += 1; else clear += 1;
    }
  }
  assert.ok(red > 200 && clear === 0, `${red} red, ${clear} clear`);
}));
