// The car called to an arrest pulls up at the kerb beside you (police.mjs carFromKerb): its right
// side, where the one arrested is put in, to the kerb, and its back door level with you. Before
// (run1, 2026-11-28) it stood 4 m off on a diagonal: on the pavement, nose into a shop front.
import test from "node:test";
import assert from "node:assert/strict";
import { KERB, carFromKerb } from "../docs/city/police.mjs";

const frame = (yaw) => ({ ahead: { x: -Math.sin(yaw), z: -Math.cos(yaw) }, right: { x: Math.cos(yaw), z: -Math.sin(yaw) } });
const dot = (a, b) => a.x * b.x + a.z * b.z;

for (const [name, k] of [
  ["kerb to the east", { x: 10, z: 0, nx: 1, nz: 0 }],
  ["kerb to the north", { x: 0, z: -10, nx: 0, nz: -1 }],
  ["slanted kerb, unnormalised", { x: 3, z: 4, nx: 2, nz: 2 }],
]) {
  test(`arrest car at the kerb: ${name}`, () => {
    const n = Math.hypot(k.nx, k.nz), nx = k.nx / n, nz = k.nz / n;
    // You on the pavement, 2 m behind the kerb and 3 m along it.
    const f0 = { x: -nz, z: nx };
    const you = { x: k.x + nx * 2 + f0.x * 3, z: k.z + nz * 2 + f0.z * 3 };
    const c = carFromKerb(k, you), F = frame(c.yaw);
    // Its right side faces out of the road (the kerb), its nose along the kerb.
    assert.ok(Math.abs(dot(F.right, { x: nx, z: nz }) - 1) < 1e-9);
    assert.ok(Math.abs(dot(F.ahead, { x: nx, z: nz })) < 1e-9);
    // Its centre in the road, off_m from the kerb line.
    const off = dot({ x: c.x - k.x, z: c.z - k.z }, { x: nx, z: nz });
    assert.ok(Math.abs(off + KERB.off_m) < 1e-9, `off ${off}`);
    // Its back door (ahead door_ahead_m) level with you.
    const door = { x: c.x + F.ahead.x * KERB.door_ahead_m, z: c.z + F.ahead.z * KERB.door_ahead_m };
    assert.ok(Math.abs(dot({ x: door.x - you.x, z: door.z - you.z }, F.ahead)) < 1e-9);
  });
}
