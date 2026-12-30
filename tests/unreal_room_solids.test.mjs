// Furniture as boxes a walker is stopped by (tools/unreal/room_solids.mjs), and nobody shut in by it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BODY, floorsOf, roomSolids } from "../tools/unreal/room_solids.mjs";

const box = (x0, y0, z0, x1, y1, z1) => {
  const p = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
  return [[0, 1, 2], [0, 2, 3], [4, 7, 6], [4, 6, 5], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0]].flatMap((t) => t.flatMap((k) => p[k]));
};
//: A house of two rooms, 8 by 5 m, a wall at x = 4 with a way through it, the front door at x = 1 in the wall z = 0.
const house = (y = 0) => [
  ...box(0, y - 0.1, 0, 8, y, 5),
  ...box(0, y, -0.1, 0.5, y + 2.5, 0), ...box(1.5, y, -0.1, 8, y + 2.5, 0), ...box(0, y, 5, 8, y + 2.5, 5.1), ...box(-0.1, y, 0, 0, y + 2.5, 5), ...box(8, y, 0, 8.1, y + 2.5, 5),
  ...box(3.95, y, 0, 4.05, y + 2.5, 2), ...box(3.95, y, 3, 4.05, y + 2.5, 5),
];
const door = { x: 1, z: 0, y: 0, nx: 0, nz: 1 };
//: Whether a body standing at (x, z) on ``floor`` is in one of the boxes.
const hit = (got, x, z, floor = 0) => got.boxes.some(([cx, cy, cz, w, h, d]) => {
  const c = Math.cos(got.yaw), s = Math.sin(got.yaw), dx = x - cx, dz = z - cz, u = dx * c + dz * s, v = dz * c - dx * s;
  return cy + h / 2 > floor + BODY.low && cy - h / 2 < floor + BODY.high && Math.hypot(Math.max(0, Math.abs(u) - w / 2), Math.max(0, Math.abs(v) - d / 2)) < BODY.radius - 0.03;
});
//: Whether one can walk from a to b (steps of 5 cm, walls by the house's own plan).
const walks = (got, a, b) => {
  const wall = (x, z) => x < 0.24 || x > 7.76 || z < (Math.abs(x - 1) < 0.26 ? -1 : 0.24) || z > 4.76 || (Math.abs(x - 4) < 0.29 && (z < 2.24 || z > 2.76));
  const seen = new Set(), list = [[Math.round(a[0] / 0.05), Math.round(a[1] / 0.05)]];
  while (list.length) {
    const [i, j] = list.pop(), x = i * 0.05, z = j * 0.05, k = `${i}:${j}`;
    if (seen.has(k) || wall(x, z) || hit(got, x, z)) continue;
    seen.add(k);
    if (Math.hypot(x - b[0], z - b[1]) < 0.12) return true;
    list.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  return false;
};

test("a table stops a walker, a rug and a lamp over it do not", () => {
  const table = [...box(5.5, 0.7, 2, 6.7, 0.75, 3), ...box(1, 0, 2, 3, 0.02, 4), ...box(6, 1.9, 2.4, 6.2, 2.2, 2.6)];
  const got = roomSolids({ structure: house(), furniture: table, doors: [door] });
  assert.ok(hit(got, 6.1, 2.5) && !hit(got, 2, 3) && !hit(got, 6.1, 4.2));
  assert.equal(got.boxes.length, 1);
  assert.equal(got.cleared, 0);
});

test("a wardrobe across the only way through is squeezed past, and still stands beside it", () => {
  const got = roomSolids({ structure: house(), furniture: box(4.1, 0, 0.8, 4.7, 2, 4.2), doors: [door] });
  assert.ok(got.cleared > 0);
  assert.ok(walks(got, [1, 0.5], [6.5, 2.5]), "into the second room");
  assert.ok(hit(got, 4.4, 1.1) && hit(got, 4.4, 3.9), "its ends stop you");
});

test("a tall cupboard against a wall is solid right through, and no room is filled in", () => {
  const got = roomSolids({ structure: house(), furniture: box(6, 0, 4.3, 7, 2.1, 4.99), doors: [door] });
  assert.ok(hit(got, 6.5, 4.65));
  assert.equal(got.cleared, 0);
  assert.ok(!hit(got, 6.5, 2.5) && !hit(got, 2, 2.5));
});

test("nothing stands just inside the front door", () => {
  const got = roomSolids({ structure: house(), furniture: box(0.3, 0, 0.1, 2, 1, 0.7), doors: [door] });
  assert.ok(!hit(got, 1, 0.3) && !hit(got, 1, 0.6));
  assert.ok(walks(got, [1, 0.3], [2, 4]));
});

test("each storey has its own, at its own height, and a turned house its own way round", () => {
  const up = roomSolids({ structure: [...house(0), ...house(3)], furniture: box(5, 3, 1, 6, 3.6, 2), doors: [door] });
  assert.deepEqual(up.floors, [0, 3]);
  assert.ok(hit(up, 5.5, 1.5, 3) && !hit(up, 5.5, 1.5, 0));
  const a = 0.5, turn = (list) => list.map((v, i) => (i % 3 === 0 ? v * Math.cos(a) - list[i + 2] * Math.sin(a) : i % 3 === 2 ? v * Math.cos(a) + list[i - 2] * Math.sin(a) : v));
  const got = roomSolids({ structure: turn(house()), furniture: turn(box(5, 0, 1, 6, 0.8, 2)), doors: [], yaw: a });
  assert.equal(got.boxes.length, 1);
  assert.ok(hit(got, 5.5 * Math.cos(a) - 1.5 * Math.sin(a), 1.5 * Math.cos(a) + 5.5 * Math.sin(a)));
});

test("a table top or a step is no floor", () => {
  assert.deepEqual(floorsOf([...box(0, -0.1, 0, 8, 0, 5), ...box(1, 0, 1, 3, 0.8, 3.5)]), [0]);
});

test("the boxes run as the walls do, whichever way the front door looks", () => {
  const turn = (tris, a) => { const out = []; for (let t = 0; t < tris.length; t += 3) out.push(tris[t] * Math.cos(a) - tris[t + 2] * Math.sin(a), tris[t + 1], tris[t] * Math.sin(a) + tris[t + 2] * Math.cos(a)); return out; };
  const got = roomSolids({ structure: turn(house(), 0.4), furniture: turn(box(5.5, 0, 2, 7, 0.9, 3), 0.4), doors: [] });
  assert.ok(Math.abs(got.yaw - 0.4) < 0.01, `${got.yaw}`);
  assert.ok(got.boxes.length <= 2, `${got.boxes.length} boxes`);
});

test("round the outside of the house is no way to its other room", () => {
  // The rooms' file has no outer walls: a chest across the inner doorway, and the way round it open but for the outline.
  const inner = [...box(0, -0.1, 0, 8, 0, 5), ...box(3.95, 0, 0, 4.05, 2.5, 2), ...box(3.95, 0, 3, 4.05, 2.5, 5)], chest = box(3.6, 0, 1.9, 4.4, 1, 3.1), ring = [[0, 0], [8, 0], [8, 5], [0, 5]];
  const got = roomSolids({ structure: inner, furniture: chest, doors: [door], ring });
  assert.ok(got.cleared > 0 && walks(got, [1, 1], [6, 2.5]));
});

test("a shell's narrow ledge between two floors is no storey, and takes none away", () => {
  const slab = (y, wide) => box(0, y - 0.1, 0, wide, y, 5), near = (got, want) => { assert.equal(got.length, want.length, `${got}`); got.forEach((y, i) => assert.ok(Math.abs(y - want[i]) < 0.06, `${got}`)); };
  // Floors at 0, 4.1 and 8.2 m; sills of 4 m2 in all at 6.8 and 8.75.
  near(floorsOf([...slab(0, 8), ...slab(4.1, 8), ...slab(8.2, 8), ...slab(6.8, 0.8), ...slab(8.75, 0.8)]), [0, 4.1, 8.2]);
});
