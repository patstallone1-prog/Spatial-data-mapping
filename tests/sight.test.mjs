// What the buildings hide (docs/sight.mjs), held against rays cast at what it says is hidden.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { SIGHT, makeBlockers, createSight, watchCamera } from "../docs/sight.mjs";

const house = (x0, z0, x1, z1, top = 10, base = 0) => ({ pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], base, top });
function see(list, x, y, z) { const s = createSight(); s.setBlockers(makeBlockers(list)); s.step(x, y, z); return s; }
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// A town: blocks of row houses, streets 20 m wide.
function town() {
  const out = [];
  for (let bx = -4; bx < 4; bx += 1) for (let bz = -4; bz < 4; bz += 1) {
    const ox = bx * 100 + 10, oz = bz * 60 + 10;
    for (let i = 0; i < 10; i += 1) for (const side of [0, 1]) {
      if (rnd() < 0.12) continue;                                      // a gap in the row
      const g = rnd() < 0.3 ? 0.6 : 0;
      out.push(house(ox + i * 8, oz + (side ? 24 : 0), ox + i * 8 + 8 - g, oz + (side ? 40 : 16), 7 + rnd() * 6));
    }
  }
  return out;
}
// Whether the ray from the eye to the point is stopped by a house (its real height).
function stopped(list, e, p) {
  for (const b of list) {
    const [x0, z0] = b.pts[0], [x1, z1] = b.pts[2];
    let t0 = 0, t1 = 1;
    for (const [a, d, lo, hi] of [[e[0], p[0] - e[0], x0, x1], [e[1], p[1] - e[1], -99, b.top], [e[2], p[2] - e[2], z0, z1]]) {
      if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) { t0 = 2; break; } continue; }
      const q = (lo - a) / d, r = (hi - a) / d; t0 = Math.max(t0, Math.min(q, r)); t1 = Math.min(t1, Math.max(q, r));
    }
    if (t0 < t1 && t1 > 0) return true;
  }
  return false;
}

test("a car behind a row of houses is hidden; one in the street, or taller than the row, is not", () => {
  const row = Array.from({ length: 12 }, (_, i) => house(-48 + i * 8, 10, -40 + i * 8, 24));
  const s = see(row, 0, 1.7, 0);
  assert.ok(s.hides(-2, 0, 60, 2, 1.5, 64));
  assert.ok(!s.hides(-2, 0, 60, 2, 60, 64));
  assert.ok(!s.hides(30, 0, -3, 34, 1.5, 0));
});

test("a building's own rooms and front are not hidden by it", () => {
  const s = see([house(-20, 10, 20, 40)], 0, 1.7, 0);
  assert.ok(!s.hides(-3, 0, 12, 3, 3, 16));
  assert.ok(!s.hides(-3, 0, 30, 3, 3, 39));
  assert.ok(s.hides(-3, 0, 90, 3, 3, 95));
});

test("nothing is hidden that a ray could reach, from anywhere the skyline still holds", () => {
  const list = town(), s = createSight(); s.setBlockers(makeBlockers(list));
  let hid = 0, asked = 0, seen = 0, wrong = 0;
  for (let n = 0; n < 40; n += 1) {
    const at = rnd() < 0.5 ? [rnd() * 600 - 300, 1.7 + rnd() * 2, Math.round(rnd() * 6 - 3) * 60 + (rnd() - 0.5) * 14] : [Math.round(rnd() * 6 - 3) * 100 + (rnd() - 0.5) * 14, 1.7 + rnd() * 2, rnd() * 400 - 200];
    s.setBlockers(makeBlockers(list)); s.step(...at);
    for (let i = 0; i < 160; i += 1) {
      const x = at[0] + (rnd() - 0.5) * 400, z = at[2] + (rnd() - 0.5) * 300, w = 1 + rnd() * 9, h = 0.2 + rnd() * 5, l = 1 + rnd() * 9;
      asked += 1;
      if (!s.hides(x, 0, z, x + w, h, z + l)) continue;
      hid += 1;
      for (let r = 0; r < 12; r += 1) {
        const a = rnd() * 6.283, d = rnd() * SIGHT.slack_m * 0.98, eye = [at[0] + Math.cos(a) * d, at[1], at[2] + Math.sin(a) * d];
        seen += 1;
        if (!stopped(list, eye, [x + rnd() * w, rnd() * h, z + rnd() * l])) wrong += 1;
      }
    }
  }
  assert.ok(hid / asked > 0.45, `only ${(100 * hid / asked).toFixed(0)}% hidden`);
  assert.ok(wrong / seen < 0.0005, `${wrong} of ${seen} rays reach something hidden`);
});

test("from over the roofs the streets are seen", () => {
  const s = see(town(), 0, 120, 0);
  assert.ok(!s.hides(100, 0, 0, 104, 1.5, 4));
});

test("the next skyline is made a part a frame while the last still holds, and a jump makes one at once", () => {
  const list = []; for (let i = 0; i < 9; i += 1) list.push(...town());
  const s = createSight({ ...SIGHT, edges_a_frame: 400 }); s.setBlockers(makeBlockers(list));
  s.step(0, 1.7, 0); assert.ok(s.ready); const first = s.stamp;
  s.step(0.7, 1.7, 0); assert.equal(s.stamp, first); assert.ok(s.stats.edges <= 404);
  for (let i = 0; i < 160; i += 1) s.step(0.7, 1.7, 0);
  assert.equal(s.stats.made, 2);
  s.step(80, 1.7, 0); assert.ok(s.ready); assert.equal(s.stats.made, 3);
});

test("standing still, or turning, asks nothing of it", () => {
  const s = see(town(), 0, 1.7, 0), at = s.stamp;
  for (let i = 0; i < 100; i += 1) s.step(0.1, 1.72, 0.1);
  assert.equal(s.stamp, at);
});

test("only the main camera's view is thinned, and only for meshes", () => {
  const sight = see(Array.from({ length: 12 }, (_, i) => house(-48 + i * 8, 10, -40 + i * 8, 24)), 0, 1.7, 0);
  const watch = watchCamera(THREE, sight);
  try {
    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 500); cam.position.set(0, 1.7, 0); cam.lookAt(0, 1.7, 100); cam.updateMatrixWorld();
    const P = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const car = new THREE.Mesh(new THREE.BoxGeometry(4, 1.5, 2)); car.position.set(0, 0.75, 60); car.updateMatrixWorld(); car.geometry.computeBoundingBox(); car.geometry.computeBoundingSphere();
    const main = new THREE.Frustum(), shadow = new THREE.Frustum();
    assert.ok(main.setFromProjectionMatrix(P).intersectsObject(car));
    watch.begin();
    assert.ok(!main.setFromProjectionMatrix(P).intersectsObject(car));
    assert.ok(shadow.setFromProjectionMatrix(P).intersectsObject(car));
    car.position.z = 5; car.updateMatrixWorld();
    assert.ok(main.intersectsObject(car), "it has driven round to this side");
    watch.end();
    car.position.z = 60; car.updateMatrixWorld();
    assert.ok(main.intersectsObject(car));
    assert.equal(sight.stats.hidden, 1);
  } finally { watch.undo(); }
});
