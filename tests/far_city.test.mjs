import test from "node:test";
import assert from "node:assert/strict";
import { Piece, awayFrom, glb, offWater, outsideBuilt, readMesh, sea, shore, split, within } from "../tools/unreal/far_city.mjs";

const v = (x, z, y = 1) => [x, y, z, 0.5, 0.5, 0.5, 0, 0];
const area = (ts) => ts.reduce((s, [a, b, c]) => s + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2, 0);

test("a triangle clear of the built city is left as it was", () => {
  const t = [v(600, 600), v(700, 600), v(600, 700)];
  assert.deepEqual(outsideBuilt(t, new Set(["0:0"])), [t]);
});

test("what lies on a built tile is cut away, exactly", () => {
  const t = [v(-250, -250), v(750, -250), v(-250, 750)], whole = area([t]);
  const inside = 250 * 250;                         // tile 0:0 lies wholly under it
  const kept = outsideBuilt(t, new Set(["0:0"]));
  assert.ok(Math.abs(area(kept) - (whole - inside)) < 1e-6);
  for (const tri of kept) { const x = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, z = (tri[0][2] + tri[1][2] + tri[2][2]) / 3; assert.ok(!(x > 0 && x < 250 && z > 0 && z < 250)); }
  assert.deepEqual(outsideBuilt([v(10, 10), v(20, 10), v(10, 20)], new Set(["0:0"])), []);
});

test("a cut carries height and colour across", () => {
  const [low, high] = split([[0, 0, 0, 0], [10, 10, 0, 1], [0, 0, 10, 0]], 0, 5);
  assert.ok(low.some((p) => p[0] === 5 && Math.abs(p[1] - 5) < 1e-9 && Math.abs(p[3] - 0.5) < 1e-9)); assert.equal(high.length, 3);
});

test("the distance to the built city", () => { assert.equal(awayFrom(100, 100, [[0, 0]]), 0); assert.equal(awayFrom(550, 100, [[0, 0]]), 300); });

test("a piece keeps a shared corner once, and is a readable glb", () => {
  const p = new Piece(); p.add([v(0, 0), v(1, 0), v(0, 1)]); p.add([v(1, 0), v(1, 1), v(0, 1)]);
  assert.equal(p.P.length / 3, 4);
  const b = glb(p, [0, 0, 0], "a", "far_plain"), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n));
  assert.equal(b.readUInt32LE(8), b.length); assert.equal(j.accessors[3].count, 6); assert.equal(j.buffers[0].byteLength, b.length - 28 - n);
});

test("a mesh from the page is read back", () => {
  const head = Buffer.from(JSON.stringify({ kind: "road", id: "x", vertices: 3, indices: 3, uv: false })), pad = (4 - (head.length % 4)) % 4;
  const f = Float32Array.from({ length: 18 }, (_, i) => i), I = Uint32Array.from([0, 1, 2]);
  const m = readMesh(Buffer.concat([Buffer.from(new Uint32Array([head.length, pad]).buffer), head, Buffer.alloc(pad), Buffer.from(f.buffer), Buffer.from(I.buffer)]));
  assert.equal(m.P[4], 4); assert.equal(m.C[0], 9); assert.deepEqual([...m.I], [0, 1, 2]);
});

test("open water is left to the sea's sheet, and a shore runs under it", () => {
  const wet = (x, z) => [x, 0, z, 0.05, 0.1, 0.2, 0, 0], dry = (x, z) => [x, 2, z, 0.3, 0.4, 0.2, 0, 0];
  assert.equal(shore([wet(0, 0), wet(1, 0), wet(0, 1)]), null);
  const t = shore([wet(0, 0), dry(1, 0), dry(0, 1)]);
  assert.equal(t[0][1], -3); assert.deepEqual(t[0].slice(3, 6), [0.3, 0.4, 0.2]); assert.equal(t[1][1], 2);
  assert.equal(sea()[0][0][1], -0.6);
});

test("the sea faces up", () => { for (const [a, b, c] of sea().slice(0, 2)) assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0); });

test("the rough shore gives way where the built city knows the water", () => {
  const ring = [[0, 0], [100, 0], [100, 100], [0, 100]], w = [{ ring, box: [0, 100, 0, 100] }];
  assert.ok(within(50, 50, ring) && !within(150, 50, ring));
  const t = [v(-100, 0), v(100, 0), v(-100, 200)], kept = offWater(t, w), wet = area([t]) - area(kept);
  assert.ok(Math.abs(wet - 5000) < 300, String(wet));                         // half the square lies under it
  assert.deepEqual(offWater([v(300, 300), v(310, 300), v(300, 310)], w).length, 1);
});
