// A car's wheels cut out for Unreal (tools/unreal/car_wheels.mjs): the taxi's own model, its wheels
// where they were, nothing of them left in the body, and its number plates on its ends.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), skip = !existsSync(join(ROOT, "tools/unreal/node_modules/three")) || !existsSync(join(ROOT, "tools/unreal/node_modules/@gltf-transform"));
const header = (file) => { const b = readFileSync(file); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")); };

test("a car's wheels are parts of their own, about their hubs", { skip }, () => {
  const out = mkdtempSync(join(tmpdir(), "kb-wheels-"));
  try {
    execFileSync(process.execPath, [join(ROOT, "tools/unreal/unpack_models.mjs"), out, join(ROOT, "docs/city/models/cars/sonata-full.glb")], { cwd: join(ROOT, "tools/unreal") });
    const car = header(join(out, "sonata-full.glb")), note = JSON.parse(readFileSync(join(out, "sonata-full.json"), "utf8"));
    const wheels = car.meshes.filter((m) => m.name.startsWith("wheel"));
    assert.deepEqual(wheels.map((m) => m.name).sort(), ["wheel_front_left", "wheel_front_right", "wheel_rear"]);
    assert.deepEqual(Object.keys(note.wheels).sort(), wheels.map((m) => m.name).sort());
    for (const m of wheels) {
      const [x, y, z, r] = note.wheels[m.name];
      assert.ok(r > 0.25 && r < 0.45 && Math.abs(y - r) < 0.08, `${m.name} stands on the ground`);
      assert.equal(m.name === "wheel_front_left", x < -0.5);
      assert.equal(m.name.includes("front"), z < 0);
      for (const p of m.primitives) {
        const a = car.accessors[p.attributes.POSITION];
        assert.ok(a.min[1] > y - r * 1.13 && a.max[1] < y + r * 1.13 && a.min[2] > z - r * 1.13 && a.max[2] < z + r * 1.13);
      }
    }
    assert.ok(!car.meshes.some((m) => m.name === "tyre"), "no rubber left standing in the body");
    assert.equal(note.plates.length, 2);
    assert.ok(note.plates[0][2] < -2 && note.plates[0][3] === 1 && note.plates[1][2] > 2 && note.plates[1][3] === 0);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
