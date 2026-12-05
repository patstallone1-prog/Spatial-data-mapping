import { test } from "node:test";
import assert from "node:assert/strict";
import { RAMP, rampOf, joinRamps, rampHeight, clipByShape, inConvex, convexMeet } from "../docs/crossing-ramps.mjs";

// A pad at a kerb along x = 0, the walk on +x (out of the road), centred on z = zc.
const padAt = (zc, { width = 1.52, depth = 0.91, setback = 0.18, out = [1, 0], across = [0, 1], at = [0, 0] } = {}) => {
  const [ux, uz] = out, [vx, vz] = across, w = width / 2;
  const cx = at[0] + ux * (setback + depth / 2) + vx * zc, cz = at[1] + uz * (setback + depth / 2) + vz * zc;
  const c = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
  return { corners: [c(-depth / 2, -w), c(-depth / 2, w), c(depth / 2, w), c(depth / 2, -w)], width, depth, outX: ux, outZ: uz, acrossX: vx, acrossZ: vz };
};
const walk = (deep) => (x) => x >= -0.01 && x <= deep;

test("a pad's ramp: level from the kerb to behind the pad, then up to the footway at its inner line", () => {
  const r = rampOf(padAt(0), (x) => walk(4)(x));
  assert.ok(r);
  const gutter = 0.0, top = 0.15;
  // The pad itself lies level with the street.
  for (const [x, z] of padAt(0).corners) assert.equal(rampHeight(r, x, z, top, gutter), gutter);
  // The slope rises from the level ground to the footway.
  const h = [1.3, 1.8, 2.4].map((x) => rampHeight(r, x, 0, top, gutter));
  assert.ok(h[0] < h[1] && h[1] < h[2] && h[2] < top, h.join());
  // At and past its inner line, the footway as it was.
  assert.ok(Math.abs(rampHeight(r, r.inner, 0, top, gutter) - top) < 1e-9);
  assert.equal(rampHeight(r, r.inner + 0.05, 0, top, gutter), null);
  // Its inner line on a joint of the squares (counted from the kerb's lip).
  const n = (r.inner - RAMP.lip_m) / RAMP.square_m;
  assert.ok(Math.abs(n - Math.round(n)) < 1e-9, `inner ${r.inner}`);
  // The flares: down to the kerb beside the pad, up to the walk at their edge.
  const half = 1.52 / 2 + RAMP.side_m;
  assert.ok(rampHeight(r, 0.1, half + 0.3, top, gutter) > gutter);
  assert.equal(rampHeight(r, 0.1, half + RAMP.flare_m + 0.05, top, gutter), null);
});

test("a shallow walk keeps a strip of level footway behind its ramp; no room, no ramp", () => {
  const r = rampOf(padAt(0), (x) => walk(2.6)(x));
  assert.ok(r && r.inner <= 2.6 + 1e-9);
  assert.equal(rampOf(padAt(0), (x) => walk(1.2)(x)), null);
});

test("two pads at one corner share one shape, sloping both ways; a third is never taken in", () => {
  // One pad on the kerb along x = 0, one round the corner on the kerb along z = 0 (walk at x, z > 0).
  const a = padAt(2.2), b = padAt(2.2, { out: [0, 1], across: [1, 0] });
  const room = (x, z) => x >= -0.01 && z >= -0.01 && x < 6 && z < 6;
  const ra = rampOf(a, room), rb = rampOf(b, room);
  const joined = joinRamps([ra, rb]);
  assert.equal(joined.length, 1);
  assert.equal(joined[0].pads.length, 2);
  // Let down between them at the corner, so it slopes up both ways.
  assert.equal(rampHeight(joined[0], 1.0, 1.0, 0.15, 0), 0);
  // A third pad close by stays its own: no shape holds more than two, and none overlap.
  const c = padAt(4.6);
  const rc = rampOf(c, room);
  const three = joinRamps([ra, rb, rc]);
  assert.ok(three.every((r) => r.pads.length <= 2));
  for (let i = 0; i < three.length; i += 1) for (let j = i + 1; j < three.length; j += 1) assert.ok(!convexMeet(three[i].shape, three[j].shape, 0));
  // Each pad in exactly one shape, or (where it could not have one) in none.
  const counted = three.flatMap((r) => r.pads);
  assert.equal(new Set(counted).size, counted.length);
});

test("pads far apart keep shapes of their own", () => {
  const room = (x) => walk(4)(x);
  const joined = joinRamps([rampOf(padAt(0), room), rampOf(padAt(8), room)]);
  assert.equal(joined.length, 2);
});

test("a triangle is cut exactly along the shape: the pieces cover it, inside and out", () => {
  const shape = [[0, 0], [2, 0], [2, 2], [0, 2]];
  const lerp = (a, b, t) => ({ p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t] });
  const tri = [{ p: [-1, 1] }, { p: [3, 0.5] }, { p: [1, 3] }];
  const { inside, outside } = clipByShape(tri, shape, lerp);
  const area = (P) => Math.abs(P.reduce((s, q, i) => { const r = P[(i + 1) % P.length]; return s + q.p[0] * r.p[1] - r.p[0] * q.p[1]; }, 0)) / 2;
  const total = area(tri), parts = area(inside) + outside.reduce((s, P) => s + area(P), 0);
  assert.ok(Math.abs(total - parts) < 1e-9);
  assert.ok(inside.every((q) => inConvex(q.p[0], q.p[1], shape, 1e-9)));
  for (const P of outside) {
    const cx = P.reduce((s, q) => s + q.p[0], 0) / P.length, cz = P.reduce((s, q) => s + q.p[1], 0) / P.length;
    assert.ok(!inConvex(cx, cz, shape, -1e-9));
  }
});

test("a pad stepped in from its kerb: the ramp starts at the kerb the walk really has", () => {
  // The pad 1.2 m in from the kerb at x = 0 (stepped in along its crossing), the walk on x >= 0.
  const pad = padAt(0, { setback: 1.2 });
  const onWalk = (x) => x >= 0;
  const r = rampOf(pad, (x) => walk(6)(x), RAMP, 0.18, onWalk);
  assert.ok(r);
  assert.ok(Math.abs(r.kerb[0] - 0) < 0.06, `kerb at ${r.kerb[0]}`);
  // Level all the way from the kerb to the pad: no raised strip between the road and the pad.
  for (const x of [0.05, 0.4, 0.8, 1.15]) assert.equal(rampHeight(r, x, 0, 0.15, 0), 0);
  // Without the walk to go by, the default setback (the old reading) puts the kerb a metre in.
  const old = rampOf(pad, (x) => walk(6)(x), RAMP, 0.18);
  assert.ok(old.kerb[0] > 0.9);
});
