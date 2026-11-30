// Tyres are black rubber (docs/city/vehicles.mjs rubberTyres): a tyre part baked white is painted
// by where each vertex is on its wheel; a model already dark is left; a far copy's white tyres
// inside its trim are found by their colour and height.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rubberTyres, wheelDiscs, TYRE_RUBBER } from "../docs/city/vehicles.mjs";

//: Four wheels of radius 0.33 at z = -1.3 and 1.4, x = +-0.8: rings of vertices at several radii.
function wheels(colour = 1) {
  const pos = [], col = [];
  for (const z0 of [-1.3, 1.4]) for (const x of [-0.8, 0.8]) for (const r of [0.2, 0.25, 0.29, 0.33]) for (let k = 0; k < 24; k += 1) {
    const a = (k / 24) * Math.PI * 2;
    pos.push(x, 0.33 + Math.sin(a) * r, z0 + Math.cos(a) * r); col.push(colour, colour, colour);
  }
  return [Float32Array.from(pos), Float32Array.from(col)];
}
const lum = (c, i) => 0.2126 * c[i * 3] + 0.7152 * c[i * 3 + 1] + 0.0722 * c[i * 3 + 2];

test("white tyres come out rubber: every vertex dark, the tread darkest, a lighter band on the wall", () => {
  const [pos, col] = wheels(1), out = rubberTyres(pos, col, 3);
  assert.ok(out);
  let most = 0; const byR = new Map();
  for (let i = 0; i < pos.length / 3; i += 1) {
    most = Math.max(most, lum(out, i));
    const z0 = pos[i * 3 + 2] < 0 ? -1.3 : 1.4, r = Math.round(Math.hypot(pos[i * 3 + 1] - 0.33, pos[i * 3 + 2] - z0) * 100);
    byR.set(r, lum(out, i));
  }
  assert.ok(most < 0.05, `black rubber, not grey: ${most}`);
  assert.ok(byR.get(33) < byR.get(29) && byR.get(25) > byR.get(33), "tread darkest");
  assert.ok(Math.abs(byR.get(25) - TYRE_RUBBER.band * 1.0) < 0.004, "the lettering band");
  assert.ok(byR.get(20) < byR.get(25), "the wall inside the band darker again");
  assert.equal(new Set([...byR.values()].map((v) => v.toFixed(4))).size >= 3, true, "more than one flat colour");
});

test("tyres already dark are left as they were made", () => {
  const [pos, col] = wheels(0.04);
  assert.equal(rubberTyres(pos, col, 3), null);
});

test("in a far copy's trim only the white vertices at wheel height are tyres", () => {
  const [pos, col] = wheels(1);
  // A white roof rail at 1.4 m and a dark bumper at 0.4 m, in the same part.
  const P = Float32Array.from([...pos, 0, 1.4, 0, 0, 0.4, 2.2]), C = Float32Array.from([...col, 1, 1, 1, 0.05, 0.05, 0.05]);
  const out = rubberTyres(P, C, 3, { whole: false }), n = pos.length / 3;
  assert.ok(lum(out, 3 * 24) < 0.05, "the tread");
  assert.equal(out[n * 3], 1, "the rail stays white");
  assert.ok(Math.abs(out[(n + 1) * 3] - 0.05) < 1e-6, "the bumper stays as it was");
  assert.equal(rubberTyres(Float32Array.from([0, 1.4, 0]), Float32Array.from([1, 1, 1]), 3, { whole: false }), null);
});

test("tyres in the wrong colours inside a car's trim are found by its wheels and painted; its rims are left", () => {
  // Wheels of radius 0.33 standing on the ground, in blue; alloys inside them in silver; a sill.
  const pos = [], col = [];
  for (const z0 of [-1.3, 1.4]) for (const x of [-0.82, -0.7, 0.7, 0.82]) for (const r of [0.12, 0.17, 0.2, 0.23, 0.25, 0.27, 0.29, 0.31, 0.33]) for (let k = 0; k < 36; k += 1) {
    const a = (k / 36) * Math.PI * 2;
    pos.push(x, 0.33 + Math.sin(a) * r, z0 + Math.cos(a) * r);
    if (r <= 0.2) col.push(0.7, 0.7, 0.72); else col.push(0.1, 0.3, 0.9);   // alloys to 0.2, then the tyre
  }
  const sill = pos.length / 3; pos.push(0.8, 0.3, 0); col.push(0.5, 0.5, 0.5);
  const P = Float32Array.from(pos), C = Float32Array.from(col);
  const discs = wheelDiscs(P);
  assert.equal(discs.length, 4);
  for (const d of discs) assert.ok(Math.abs(d.radius - 0.33) < 0.03 && Math.abs(d.cy - 0.33) < 0.03, JSON.stringify(d));
  const out = rubberTyres(P, C, 3, { whole: false });
  let blue = 0, rims = 0;
  for (let i = 0; i < sill; i += 1) { if (out[i * 3 + 2] > 0.5 && out[i * 3] < 0.3) blue += 1; if (Math.abs(out[i * 3] - 0.7) < 1e-6) rims += 1; }
  assert.equal(blue, 0, "no blue rubber left");
  assert.equal(rims, 3 * 4 * 2 * 36, "the alloys as they were");
  assert.ok(Math.abs(out[sill * 3] - 0.5) < 1e-6, "the sill as it was");
});

test("a wheel with no tyre round it is told from one with, and a tyre is made to its size", async () => {
  const { tyreCover, fittedTyres } = await import("../docs/city/vehicles.mjs");
  const disc = { cy: 0.33, cz: 0, radius: 0.33, x0: 0.6, x1: 0.95 };
  const ring = (r, from = 0, to = 36) => { const p = []; for (let k = from; k < to; k += 1) { const a = (k / 36) * Math.PI * 2; p.push(0.8, 0.33 + Math.sin(a) * r, Math.cos(a) * r); } return p; };
  assert.equal(tyreCover(Float32Array.from(ring(0.33)), disc), 1);
  assert.ok(tyreCover(Float32Array.from([...ring(0.2), ...ring(0.33, 0, 9)]), disc) < 0.4, "alloys and a scrap of tread");
  const made = [];
  class Attr { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } getX(i) { return this.array[i * this.itemSize]; } getY(i) { return this.array[i * this.itemSize + 1]; } getZ(i) { return this.array[i * this.itemSize + 2]; } }
  const THREE = { BufferAttribute: Attr, BufferGeometry: class { constructor() { this.attributes = {}; this.userData = {}; made.push(this); } setAttribute(k, a) { this.attributes[k] = a; } setIndex(a) { this.index = a; } getIndex() { return this.index; } computeBoundingSphere() {} computeBoundingBox() {} },
    Vector3: class { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } fromBufferAttribute(a, i) { this.x = a.getX(i); this.y = a.getY(i); this.z = a.getZ(i); return this; } sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; } crossVectors(a, b) { const x = a.y * b.z - a.z * b.y, y = a.z * b.x - a.x * b.z, z = a.x * b.y - a.y * b.x; this.x = x; this.y = y; this.z = z; return this; } normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; this.x /= l; this.y /= l; this.z /= l; return this; } dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; } } };
  let g = null;
  try { g = fittedTyres(THREE, [disc]); } catch (error) { assert.fail(`fittedTyres: ${error.message}`); }
  const P = g.attributes.position.array; let lo = Infinity, hi = -Infinity, far = 0;
  for (let i = 0; i < P.length; i += 3) { lo = Math.min(lo, P[i + 1]); hi = Math.max(hi, P[i + 1]); far = Math.max(far, Math.hypot(P[i + 1] - 0.33, P[i + 2])); }
  assert.ok(Math.abs(lo) < 0.01 && Math.abs(hi - 0.66) < 0.01, "on the ground, as tall as the wheel");
  assert.ok(Math.abs(far - 0.33) < 1e-6);
  assert.equal(tyreCover(P, disc), 1, "all the way round");
});
