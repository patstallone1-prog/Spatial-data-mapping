// The transfer onto the islands built (module 15, docs/135a): a thing on the roadway is put on
// the island a hand in from its kerb, a plate on an island faces the traffic coming at it, and a
// stop's shelter stands wholly on its island, square to the kerb the bus pulls up to.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M15 = readFileSync(new URL("../src/smc/renderer/page/module/15-interchanges-every-deck-s-height.js", import.meta.url), "utf8");
const a = M15.indexOf("//: ---- island transfer (pure) ----"), b = M15.indexOf("//: ---- island transfer end ----");
assert.ok(a > 0 && b > a, "the pure island-transfer block is marked");
const K = new Function(`${M15.slice(a, b)}\nreturn { KB_TRANSFER, kbtInRing, kbtEdgeDist, kbtNearestSide, kbtInset, kbtAxis, kbtTravel, kbtFaceYaw, kbtFitRect };`)();

// A median 20 m long and 3 m wide along x (x east, z south), and a triangle.
const median = [[0, 0], [20, 0], [20, 3], [0, 3]];
const triangle = [[0, 0], [12, 0], [0, 9]];
const face = (yaw) => [Math.sin(yaw), Math.cos(yaw)];
const near = (p, q, tol = 1e-6) => Math.abs(p - q) <= tol;

test("a point beside an island is put on it, a hand in from the kerb it was nearest", () => {
  const [x, z] = K.kbtInset(5, -1.2, median, 0.45);
  assert.ok(K.kbtInRing(x, z, median));
  assert.ok(near(x, 5) && near(z, 0.45), `${x}, ${z}`);
  assert.ok(K.kbtEdgeDist(x, z, median) >= 0.45 - 1e-9);
  // From inside, too near its kerb: in to the inset, no further.
  const [x2, z2] = K.kbtInset(10, 2.9, median, 0.45);
  assert.ok(near(x2, 10) && near(z2, 3 - 0.45), `${x2}, ${z2}`);
  // Well inside: as it is.
  assert.deepEqual(K.kbtInset(10, 1.5, median, 0.45), [10, 1.5]);
});

test("a narrow island takes a thing as far in as it is wide", () => {
  const strip = [[0, 0], [10, 0], [10, 0.6], [0, 0.6]];
  const [x, z] = K.kbtInset(4, -2, strip, 0.45);
  assert.ok(K.kbtInRing(x, z, strip), "on the strip");
  assert.ok(z > 0.15 && z < 0.45, `${z}`);
});

test("a triangle's inset point is inside it, clear of both sides at its corner", () => {
  const [x, z] = K.kbtInset(-1, -1, triangle, 0.45);
  assert.ok(K.kbtInRing(x, z, triangle));
  assert.ok(K.kbtEdgeDist(x, z, triangle) > 0.2);
});

test("traffic keeps right on a two-way piece and follows a one-way one", () => {
  const seg = [0, 0, 10, 0];          // east along z = 0
  // South of the line (z > 0) is the right-hand side going east: eastbound there.
  const is = (v, w) => assert.ok(near(v[0], w[0], 1e-9) && near(v[1], w[1], 1e-9), `${v} is not ${w}`);
  is(K.kbtTravel(seg, 0, 5, 2), [1, 0]);
  is(K.kbtTravel(seg, 0, 5, -2), [-1, 0]);
  is(K.kbtTravel(seg, -1, 5, 2), [-1, 0]);
  is(K.kbtTravel(seg, 1, 5, -2), [1, 0]);
});

test("a plate at a nose faces the traffic that meets that nose; in the middle, the nearest lane's", () => {
  // North of the median (z < 0) traffic goes west; south of it, east (keeping right).
  const lanes = [{ t: [-1, 0], d: 2 }, { t: [1, 0], d: 2.5 }];
  // The west nose is met first by the eastbound traffic: the plate faces west, (-1, 0).
  const west = face(K.kbtFaceYaw(1, 1.5, median, lanes));
  assert.ok(near(west[0], -1) && near(west[1], 0, 1e-9), `${west}`);
  // The east nose: by the westbound: faces east.
  const east = face(K.kbtFaceYaw(19, 1.5, median, lanes));
  assert.ok(near(east[0], 1) && near(east[1], 0, 1e-9), `${east}`);
  // In the middle: the nearest lane's oncoming traffic (westbound, 2 m off): faces east.
  const mid = face(K.kbtFaceYaw(10, 1.5, median, lanes));
  assert.ok(near(mid[0], 1), `${mid}`);
  // A plate already facing one lane's oncoming traffic keeps its yaw (a measured bearing).
  assert.equal(K.kbtFaceYaw(10, 1.5, median, lanes, -Math.PI / 2), -Math.PI / 2);
  // A plate facing across the street is turned.
  assert.notEqual(K.kbtFaceYaw(10, 1.5, median, lanes, 0), 0);
  // No traffic beside it: nothing to face.
  assert.equal(K.kbtFaceYaw(10, 1.5, median, []), null);
});

test("a shelter stands wholly on its island, along the kerb, its back in from it", () => {
  const island = [[0, 0], [16, 0], [16, 4], [0, 4]];
  const fit = K.kbtFitRect(8, -0.5, island, 4, 1.5);
  assert.ok(fit, "it fits");
  assert.ok(near(fit.z, K.KB_TRANSFER.fit_clear_m + 0.75), `${fit.z}`);
  assert.ok(near(fit.out[0], 0, 1e-9) && near(fit.out[1], 1, 1e-9), `${fit.out}`);
  for (const ax of [-2, 2]) for (const bz of [-0.75, 0.75]) assert.ok(K.kbtInRing(fit.x + ax, fit.z + bz, island));
  // Asked for at the island's end, it is slid along its kerb until it is on it.
  const end = K.kbtFitRect(15.5, -0.5, island, 4, 1.5);
  assert.ok(end && end.x <= 16 - 2, `${end && end.x}`);
  // An island too small to hold it: not there.
  assert.equal(K.kbtFitRect(1, -0.5, [[0, 0], [3, 0], [3, 3], [0, 3]], 4, 1.5), null);
});

test("the axis of a median is its length", () => {
  const ax = K.kbtAxis(median);
  assert.ok(near(Math.abs(ax.ux), 1, 1e-9) && near(ax.half, 10, 1e-9) && near(ax.cx, 10, 1e-9));
});

test("an island as the paint plan's strips covers it and little else", () => {
  const S = new Function(`${M15.slice(a, b)}\nreturn kbtIslandStrips;`)();
  const inStrip = (x, z, r) => { const dx = x - r.x, dz = z - r.z; return Math.abs(dx * r.ux + dz * r.uz) <= r.along + 1e-6 && Math.abs(-dx * r.uz + dz * r.ux) <= r.across + 1e-6; };
  for (const ring of [median, triangle]) {
    const strips = S(ring, 1.0);
    let inside = 0, covered = 0, outside = 0, wrong = 0;
    for (let x = -2; x <= 22; x += 0.37) for (let z = -2; z <= 11; z += 0.37) {
      const on = K.kbtInRing(x, z, ring), hit = strips.some((r) => inStrip(x, z, r));
      if (on) { inside += 1; if (hit) covered += 1; } else { outside += 1; if (hit && K.kbtEdgeDist(x, z, ring) > 1.0) wrong += 1; }
    }
    assert.equal(covered, inside, "every point of the island is under a strip");
    assert.equal(wrong, 0, "no strip reaches a metre past the island");
  }
});

// kbTransfer itself, with the page's tests stubbed: ground a parking strip down the middle was
// freed of (its old island's, now stall or lane) sends what stood there to the island laid, from
// as far as a ring no island was built on -- its pavement grid still reads raised (docs/135c).
const T0 = M15.indexOf("function kbTransfer("), T1 = M15.indexOf("\n}\n", T0) + 3;
const transferWith = (world) => new Function("w", `${M15.slice(a, b)}
  const kbBuiltIslandAt = w.built, kbRoadwayAt = w.roadway, kbStaleIslandAt = () => false, kbRingDist = K_ringDist;
  const kbNearestIsland = (x, z, reach) => { const d = K_ringDist(x, z, w.island); return d <= reach ? { s: { ring: w.island }, d } : null; };
  const centreParkingFreedAt = w.freed, kbTransferStats = { inset: 0, roadway: 0, toIsland: 0 };
  function K_ringDist(x, z, r) { return kbtInRing(x, z, r) ? 0 : kbtEdgeDist(x, z, r); }
  ${M15.slice(T0, T1)}
  return kbTransfer;`)(world);

test("on ground a centre parking strip was freed of, a thing goes to the island laid from up to the stale reach", () => {
  const island = [[0, 0], [40, 0], [40, 2], [0, 2]];
  const base = { island, built: () => null, roadway: () => false, freed: () => false };
  // 6 m off the island, not roadway by the old edges, not freed: left as it is.
  assert.equal(transferWith(base)(10, 8), null);
  // The same spot on freed ground: onto the island, a hand in.
  const out = transferWith({ ...base, freed: () => true })(10, 8);
  assert.ok(out?.island && out.moved, JSON.stringify(out));
  assert.ok(near(out.x, 10) && out.z > 0 && out.z < 2, `${out.x}, ${out.z}`);
  // Roadway but not freed: only the near reach (3 m), so 6 m off it is the roadway's.
  assert.deepEqual(transferWith({ ...base, roadway: () => true })(10, 8), { road: true });
});
