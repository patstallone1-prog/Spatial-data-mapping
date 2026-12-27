// The street's one outline: the kerb, the walk and the road from one line (docs/street-outline.mjs, docs/183).
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../tools/unreal/node_modules/three/build/three.module.js";
import clip from "../docs/vendor/polygon-clipping-0.15.7/index.mjs";
import { OUTLINE, bulbRings, finishPlan, inShapes, lotStrips, mouthStrips, outlineLines, planLine, roadwayRings } from "../docs/street-outline.mjs";
import { cornerKerb, cornerWalk } from "../docs/street-corners.mjs";
import { inConvex } from "../docs/crossing-ramps.mjs";

const flat = (ring) => ring.map((p) => new THREE.Vector2(p[0], p[1]));
const triangulate = (ring, holes) => { const all = [ring, ...holes].flat(); return THREE.ShapeUtils.triangulateShape(flat(ring), holes.map(flat)).map((t) => t.map((i) => all[i])); };
const arm = (deg, half = 5, far = 60) => [[0, 0, half], [Math.cos(deg * Math.PI / 180) * far, Math.sin(deg * Math.PI / 180) * far, half]];
//: A junction of ``arms``: a walk ``deep`` m wide beside every road, the streets' own kerb from 9 m past each corner.
function junction(arms, { deep = 3, pads = [], paved = null, kerb = true, lane = null, nodes = [[0, 0, 5]] } = {}) {
  const edges = roadwayRings(clip, arms, nodes, [0, 0]), road = edges.road, segs = edges.flatMap(({ ring, edge }) => ring.map((p, i) => [p, ring[(i + 1) % ring.length], edge[i]])).filter((s) => !s[2]);
  const far = (x, z) => Math.min(...segs.map(([a, b]) => { const u = [b[0] - a[0], b[1] - a[1]], L = u[0] ** 2 + u[1] ** 2 || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * u[0] + (z - a[1]) * u[1]) / L)); return Math.hypot(x - a[0] - u[0] * t, z - a[1] - u[1] * t); }));
  const laid = paved || ((x, z) => !inShapes(x, z, road) && far(x, z) < deep && far(x, z) > (Math.hypot(x, z) > 14 ? 0.15 : 0));
  const world = { pads, ramps: [], road, clip, strips: [], thorns: [], paved: laid, island: () => false, opening: lane || (() => false), lane, onKerb: (x, z) => kerb && Math.hypot(x, z) > 14 && far(x, z) < 0.1,
    walkDepth: (x, z, nx, nz) => { let last = 0; for (let d = 0.3; d < 7 && d - last < 1.5; d += 0.1) if (laid(x + nx * d, z + nz * d)) last = d; return last; } };
  const said = {}, plans = outlineLines(edges).flatMap(({ line, closed }) => planLine(line, closed, world, OUTLINE, said)).map((p) => finishPlan(p, triangulate, { road }));
  return { plans, road, world, said };
}
//: Whether a piece or a strip to be cleared lies across the street's north side at x.
const over = (plans, world, x) => [...plans.map((p) => p.path.map((q) => q.p)), ...world.strips].some((l) => l.some((p, i) => i && p[1] > 0 && Math.min(p[0], l[i - 1][0]) <= x && Math.max(p[0], l[i - 1][0]) >= x));
const area = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - p[1] * q[0]; }, 0)) / 2;
const profile = { nose: 0.025, noseSteps: 4, batter: 0.25, face: 0.15 };

// (The outside of a bend is round already: three small turns of it.)
const places = { "a crossing": [[0, 90, 180, 270], 4], "a slanting crossing": [[0, 60, 180, 240], 4], "a T": [[0, 180, 90], 2], "a fork": [[0, 160, 200], 3], "a bend": [[0, 120], 4], "five ways": [[0, 70, 140, 210, 290], 5] };
for (const [name, [arms, corners]] of Object.entries(places)) test(`${name}: every corner is one kerb, one walk, and none of it in the road`, () => {
  const { plans, road } = junction(arms.map((d) => arm(d)));
  assert.equal(plans.reduce((n, p) => n + p.turns.length, 0), corners);
  for (const plan of plans) {
    for (let i = 1; i < plan.path.length; i += 1) {
      const [a, b] = [plan.path[i - 1], plan.path[i]], d = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
      assert.ok(d > 1e-3 && d < 0.9, `a step of ${d}`);
      assert.ok(a.n[0] * b.n[0] + a.n[1] * b.n[1] > Math.cos(14 * Math.PI / 180), "the kerb turns no more than a side of the round at once");
    }
    const { walk } = cornerWalk(plan, { top: () => 0.186 });
    let sum = 0;
    for (let i = 0; i < walk.length; i += 9) {
      const [ax, , az, bx, , bz, cx, , cz] = walk.slice(i, i + 9), up = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      assert.ok(up > 0, "faces up"); sum += up / 2;
      if (up > 0.01) assert.ok(!inShapes((ax + bx + cx) / 3, (az + bz + cz) / 3, road) || plan.turns.some((t) => Math.hypot(t.x - ax, t.z - az) < 6), "walk in the road");
    }
    assert.ok(Math.abs(sum - plan.walk.reduce((s, [r, ...h]) => s + area(r) - h.reduce((q, w) => q + area(w), 0), 0)) < 0.05, "the walk is its ground, once");
    // The walk begins at the kerb's inner edge all along: no gap between the two.
    for (const { p, n } of plan.path.slice(1, -1)) assert.ok(plan.pieces.some((r) => inConvex(p[0] + n[0] * (OUTLINE.lip_m + 0.03), p[1] + n[1] * (OUTLINE.lip_m + 0.03), r, 0.01)), `a gap behind the kerb at ${p}`);
    const kerb = cornerKerb(plan, { top: () => 0.186, road: 0.06, profile });
    assert.equal(kerb.position.length / 3 % plan.path.length, 0);
  }
});

test("a piece ends where the street's own kerb takes over on the same line", () => {
  for (const plan of junction([0, 90, 180, 270].map((d) => arm(d))).plans) for (const q of [plan.path[0], plan.path.at(-1)]) assert.ok(Math.hypot(...q.p) > 13.5 && Math.hypot(...q.p) < 16.5, `ends ${Math.hypot(...q.p)} m out`);
});

test("a pad gets its ramp square to the kerb, and the round makes way for it", () => {
  const pad = [[5.3, 6], [5.9, 6], [5.9, 7.2], [5.3, 7.2]], { plans } = junction([0, 90, 180, 270].map((d) => arm(d)), { pads: [pad] });
  const plan = plans.find((p) => p.ramps.length);
  assert.ok(plan && plan.ramps.length === 1 && plan.radius < 3);
  assert.ok(Math.abs(plan.ramps[0].out[0]) > 0.99 || plan.radius > 1, "square to the kerb it lies on");
});

test("no walk is made where none was, nor on a thorn between two roads", () => {
  assert.equal(junction([0, 120].map((d) => arm(d)), { paved: () => false }).plans.length, 0);
  // Two roads side by side part company 0.6 m: the sliver between them is road.
  const roads = [[[-60, 0, 5], [0, 0, 5]], [[0, 1.5, 3], [60, 1.5, 3]]];
  assert.ok(junction(roads, { nodes: [] }).plans.every((p) => p.path.every(({ p: q }) => Math.abs(q[1]) > 1.4)));
});

test("a stretch with no kerb gets one, and a chunk missing from a walk is closed", () => {
  const street = [[[-60, 0, 5], [60, 0, 5]]], hole = (x) => x > -3 && x < 3, walk = (x, z) => Math.abs(z) > 5.15 && Math.abs(z) < 8 && !(z > 0 && hole(x));
  const { plans } = junction(street, { nodes: [], paved: walk });
  assert.equal(plans.filter((p) => p.K[1] > 0 && p.path.some((q) => hole(q.p[0]))).length, 1);
  assert.ok(plans.every((p) => p.turns.length === 0));
});

test("a lane's mouth stays open: no piece goes across it, nor out over a junction's middle", () => {
  // A lane 5 m wide joins the street 12 m from its corner; the walks stop either side of it.
  const lane = (x, z) => x > 12 && x < 17 && z > 4, walk = (x, z) => ((z > 5 && x > 5 && z < 8) || (x > 5 && x < 8 && z > 5)) && !lane(x, z), roads = [[[-60, 0, 5], [60, 0, 5]], [[0, 0, 5], [0, 60, 5]]];
  const { plans } = junction(roads, { paved: walk, kerb: false, lane });
  assert.ok(plans.some((p) => p.turns.length), "the corner beside it is laid");
  for (const p of plans) for (const [x, z] of [...p.pieces.flat(), ...p.path.map((q) => q.p)]) if (z > 4) assert.ok(x <= 12.6 || x >= 16.4, `walk in the lane's mouth at ${x}, ${z}`);
  const across = junction(roads, { paved: walk, kerb: false });
  assert.ok(across.plans.some((p) => p.path.some(({ p: [x, z] }) => z > 4 && x > 13 && x < 16)), "(which it did, not knowing the lane)");
  // Ground between two roads that was roadway all over: nothing is laid on it.
  const nose = junction([[[-60, -6, 5], [0, -6, 5]], [[-60, 6, 5], [0, 6, 5]], [[0, -60, 5], [0, 60, 5]]], { nodes: [], paved: (x, z) => Math.abs(z) < 1 && x < -20, kerb: false, lane: (x) => x > -20 });
  assert.ok(nose.plans.every((p) => p.path.every(({ p: q }) => Math.abs(q[1]) > 1.5 || q[0] < -15)));
});

test("walk that a mapped footway runs on stays, though the road's width says road", () => {
  // A piece of walk 4 m long stands 2 m out in the street as its width has it, and people walk there.
  const street = [[[-60, 0, 5], [60, 0, 5]]], paved = (x, z) => z > (Math.abs(x) < 2 ? 3 : 5) && z < 8, at = (footway) => {
    const edges = roadwayRings(clip, street, [], [0, 0]), world = { pads: [], ramps: [], road: edges.road, clip, strips: [], thorns: [], paved, footway, walkDepth: () => 3, onKerb: (x, z) => Math.abs(z - 5) < 0.1, opening: () => false, island: () => false };
    return over(outlineLines(edges).flatMap(({ line, closed }) => planLine(line, closed, world, OUTLINE, {})), world, 0);
  };
  assert.ok(at(() => false));
  assert.ok(!at((x, z) => Math.abs(z - 4) < 0.6));
});

test("two turns under one ramp: whichever piece lays it lays all of it", () => {
  // A cut corner, a pad on each side of it, joined to one ramp; each turn asked for by another junction.
  const line = [[30, 0], [1.6, 0], [0, 1.6], [0, 30]], block = [[1.6, 0], [30, 0], [30, 30], [0, 30], [0, 1.6]], road = clip.difference([[[-30, -30], [30, -30], [30, 30], [-30, 30]]], [block]);
  const pads = [[[2.2, 0.5], [3.6, 0.5], [3.6, 1.2], [2.2, 1.2]], [[0.5, 2.2], [1.2, 2.2], [1.2, 3.6], [0.5, 3.6]]], paved = (x, z) => x > 0 && z > 0 && x + z > 1.6 && (x < 4 || z < 4);
  for (const first of [true, false]) {
    const world = { pads, ramps: [], road, clip, paved, walkDepth: () => 3, onKerb: () => false, opening: () => false, island: () => false, mine: (x, z) => (x > z) === first };
    const plans = planLine(line, false, { ...world, strips: [], thorns: [] }, OUTLINE, {}).filter((p) => p.ramps.length);
    assert.ok(plans.some((p) => p.ramps.some((r) => r.corner)), "the two pads are one ramp");
    for (const p of plans) for (const r of p.ramps) for (const [x, z] of r.shape) if (Math.min(x, z) < 0.3 && Math.max(x, z) > 1) assert.ok(p.path.some(({ p: q }) => Math.hypot(q[0] - x, q[1] - z) < 0.8), `the ramp's end at ${x}, ${z} is past the piece's`);
  }
});

test("old walk further out than may be taken stays whole, and no cut end sticks out into a junction", () => {
  // A slab of walk 6 m deep in the road: taking three of it would leave a strip on its own.
  const slab = (x, z) => z > -1 && z < 8 && x > -10 && x < 10, { plans, world } = junction([[[-60, 0, 5], [60, 0, 5]]], { nodes: [], kerb: false, paved: slab });
  assert.equal(plans.filter((p) => p.K[1] > 0).length, 0); assert.equal(world.strips.length, 0);
  // A corner whose one side was a junction's middle: the piece ends where the walk did.
  const walk = (x, z) => x > 5 && x < 8 && z > 7, cut = junction([[[-60, 0, 5], [60, 0, 5]], [[0, 0, 5], [0, 60, 5]]], { kerb: false, paved: walk, lane: (x, z) => z < 7 });
  for (const p of cut.plans) for (const { p: q } of p.path) assert.ok(q[0] < 0 || q[1] > 5.9, `out on the junction at ${q}`);
});

test("a piece whose neighbour is not laid does not stand open in the road", () => {
  // As at (-1457, -967): the kerb steps 3 m out into what was roadway, and the turn beyond is the next junction's.
  const edge = [[30, 0], [3, 0], [3, -3], [-2, -3], [-2, 0], [-30, 0]], block = [...edge, [-30, 20], [30, 20]], road = clip.difference([[[-60, -40], [60, -40], [60, 40], [-60, 40]]], [block]);
  const paved = (x, z) => z > (x < -1 ? -3 : 0) && z < 9;
  const world = { pads: [], ramps: [], road, clip, strips: [], thorns: [], paved, lane: (x, z) => z < 0 && !paved(x, z), walkDepth: () => 3, onKerb: (x, z) => Math.abs(z) < 0.1 && x > 6, opening: (x, z) => z < 0 && !paved(x, z), island: () => false, mine: (x) => x > 0 };
  const plans = planLine(edge, false, world, OUTLINE, {});
  assert.equal(plans.length, 1);
  for (const p of plans) for (const q of [p.path[0], p.path.at(-1)]) assert.ok(q.p[1] > -1, `an end out on the road at ${q.p}`);
});

test("a long strip of old walk is a wider walk and stays whole; a scrap goes", () => {
  const taken = (paved, x) => { const { world, plans } = junction([[[-60, 0, 5], [60, 0, 5]]], { nodes: [[0, 0]], paved: (px, z) => z < 9 && paved(px, z) }); return over(plans, world, x); };
  // 12 m of it, 1.6 m out; the same for 3 m; and one that is 4 m out at one end, too deep to be taken, and then narrow.
  assert.ok(!taken((x, z) => z > (x > -6 && x < 6 ? 3.4 : 5), 1));
  assert.ok(taken((x, z) => z > (x > 0 && x < 3 ? 3.4 : 5), 1));
  assert.ok(!taken((x, z) => z > (x > -4 && x < 0 ? 1 : x >= 0 && x < 2 ? 3.4 : 5), 1));
});

test("two rounds close together do not cut into each other's walk", () => {
  // The corner of a kerb extension as it is at (-206, -856): a right angle, and a slight one two metres on.
  const line = [[-4.5, 28.5], [-5.39, 4.46], [-5.67, 0.76], [-5.94, 0.01], [-8.3, 0.85], [-11.59, 2.44], [-36, 6.3]], block = [...line, [-36, 28.5]], road = clip.difference([[[-60, -30], [30, -30], [30, 40], [-60, 40]]], [block]);
  const world = { pads: [], ramps: [], road, clip, strips: [], thorns: [], paved: (x, z) => z > 0.9 && z < 12 && x > -14 && x < -5.8, walkDepth: (x) => (x > -6 ? 3.3 : 7), onKerb: () => false, opening: () => false, island: () => false };
  const plans = planLine(line, false, world, OUTLINE, {}).map((p) => finishPlan(p, triangulate, { road }));
  assert.ok(plans.some((p) => p.turns.length > 1), "one piece goes round both");
  for (const p of plans) for (const { p: q, n } of p.path.slice(1, -1)) assert.ok(p.pieces.some((r) => inConvex(q[0] + n[0] * 0.4, q[1] + n[1] * 0.4, r, 0.02)), `no walk behind the kerb at ${q}`);
});

test("where a step in the width is drawn out to a taper the walk goes out to the new kerb", () => {
  // The kerb stands 1.4 m further out from x = 0 on.
  const roads = [[[-60, 0, 6.4], [0, 0, 6.4]], [[0, 0, 5], [60, 0, 5]]], { plans } = junction(roads, { nodes: [], kerb: false, paved: (x, z) => z > (x < 0 ? 6.4 : 5) && z < 10 });
  assert.ok(plans.some((p) => p.path.some(({ p: q }) => q[1] > 4 && Math.abs(q[0]) < 1)), 'a piece goes over the step');
  for (const p of plans.filter((q) => q.K[1] > 0)) for (const { p: q, n } of p.path.slice(1, -1)) if (Math.abs(q[0]) < 5) assert.ok(p.pieces.some((r) => inConvex(q[0] + n[0] * 0.3, q[1] + n[1] * 0.3, r, 0.01)), `no walk behind the kerb at ${q}`);
});

test("a small island people cross to is paved whole, its kerb closed", () => {
  const ring = [[-20, -10, 4], [20, -10, 4], [0, 18, 4], [-20, -10, 4]], pad = [[-1, -5.8], [1, -5.8], [1, -5.2], [-1, -5.2]];
  const { plans } = junction([ring], { nodes: [], paved: (x, z) => Math.abs(x) < 2 && z > -6 && z < -4, pads: [pad], kerb: false });
  const whole = plans.find((p) => p.closed);
  assert.ok(whole, "laid whole");
  const [a, b] = [whole.path[0].p, whole.path.at(-1).p];
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02, "the kerb closes");
});

test("the walk is carried back to the lot behind it, over a strip and not over a yard's width", () => {
  const road = [[[-20, 0, 5], [20, 0, 5]]], z0 = (d) => (x, z) => z > 5.15 && z < 5 + d;
  const strips = (lotFrom) => lotStrips(road, { paved: z0(3), lot: (x, z) => z > lotFrom && x > -15, refused: () => false });
  const got = strips(9), sum = got.reduce((s, q) => s + area(q), 0);
  assert.ok(got.every((q) => q.every(([, z]) => z > 7.8 && z < 9.2)));
  assert.ok(Math.abs(sum - 36 * 1.1) < 5, `${sum}`);
  assert.equal(strips(10.2).length, 0);
  assert.equal(strips(8.05).length, 0);
});

test("a kerb extension stays: the walk stands out into the road by its bulb, the kerb round it", () => {
  const K = [3, 5], sides = [{ dir: [0, 1], into: [1, 0], bulb: 2, run: 5 }, { dir: [1, 0], into: [0, 1], bulb: 0, run: 5 }];
  assert.equal(bulbRings(K, sides).length, 1);
  const rings = roadwayRings(clip, [0, 90, 180, 270].map((d) => arm(d)), [], [0, 0], OUTLINE, [], [{ K, sides }]);
  assert.ok(!inShapes(3.5, 7, rings.road) && inShapes(2.5, 7, rings.road) && inShapes(3.5, 14, rings.road) && !inShapes(5.5, 14, rings.road));
  // The road drawn wider than the extension was measured: no slot of it is left between the two.
  const wide = roadwayRings(clip, [0, 90, 180, 270].map((d) => arm(d, d === 90 ? 6.5 : 5)), [], [0, 0], OUTLINE, [], [{ K, sides }]);
  assert.ok(![3.5, 4.5, 5.2, 5.8, 6.3].some((x) => inShapes(x, 7, wide.road)) && inShapes(6, 14, wide.road));
});

test("no round takes more off a corner than the corner's radius, however sharp the nose", () => {
  for (const deg of [20, 30, 45, 60, 90, 120]) {
    const { plans } = junction([arm(-deg / 2), arm(deg / 2), arm(180)]);
    const tip = 5 / Math.sin(deg * Math.PI / 360), nose = plans.flatMap((p) => p.path).filter((q) => Math.abs(q.p[1]) < 2 && q.p[0] > 0);
    if (!nose.length) continue;                                          // (a tip with no walk to it is roadway)
    const cut = Math.min(...nose.map((q) => q.p[0])) - tip;
    assert.ok(cut <= OUTLINE.radius_m + 0.05, `${deg} degrees: ${cut.toFixed(2)} m off the nose`);
  }
});

test("a street is looked at in short parts, and only where it is the page's own ground", async () => {
  const { stretches } = await import("../docs/street-corners.mjs"), road = Array.from({ length: 31 }, (_, i) => [i * 10, 0, 5]);
  const parts = stretches(road);
  assert.equal(parts.reduce((s, p) => s + p.length - 1, 0), 30, "every segment once");
  assert.ok(parts.every((p) => p.length <= 6));
  for (let i = 1; i < parts.length; i += 1) assert.deepEqual(parts[i][0], parts[i - 1].at(-1));
  assert.deepEqual(stretches(road, (x) => x < 95).flat().filter((p) => p[0] > 101), []);
  assert.deepEqual(stretches([[-100, 0, 5], [100, 0, 5]], (x) => Math.abs(x) < 10).length, 1, "a long segment that crosses it");
});

test("where two roads of one street join the kerb runs straight across: no wedge of walk, no pocket of road", () => {
  // As at (-1541, -928): the square end of a wide road beside a narrower one that bends in to it.
  const wide = [[-14, 0, 12], [-16, -40, 12]], bent = [[-7, 45, 6.9], [-7.4, 9, 6.9], [-8, 7.5, 6.9], [-14, 0, 6.9]];
  const depth = (roads, bulbs = []) => {
    const edges = roadwayRings(clip, roads, [], [-6, 4], OUTLINE, [], bulbs), world = { pads: [], ramps: [], road: edges.road, roads, bulbs: edges.bulbs, clip, strips: [], thorns: [], paved: (x, z) => !inShapes(x, z, edges.road) && x > -4 && x < 5, walkDepth: () => 3, onKerb: () => false, opening: () => false, lane: () => false, island: () => false };
    const plans = outlineLines(edges).filter(({ line }) => line.some((p) => p[0] > -4 && Math.abs(p[1]) < 12)).flatMap(({ line, closed }) => planLine(line, closed, world, OUTLINE, {}));
    return { world, xs: plans.flatMap((p) => p.path.map((q) => q.p)).filter((p) => p[1] > -8 && p[1] < 14).sort((a, b) => a[1] - b[1]).map((p) => p[0]) };
  };
  const { xs } = depth([wide, bent]);
  assert.ok(xs.length > 10 && Math.max(...xs) - Math.min(...xs) < 3.2, `from ${Math.min(...xs)} to ${Math.max(...xs)}`);
  // (One curve: it never turns back by more than a hand.)
  let far = xs[0]; for (const x of xs) { far = Math.max(far, x); assert.ok(far - x < 0.15, `back by ${far - x}`); }
  // As at (-344, 179): an extension begins two metres past the end of a road that is as narrow, and the full width shows between.
  const south = [[0, 0, 6], [0, 40, 6]], north = [[3, 0.5, 6.2], [3, -40, 6.2]], bulb = [{ K: [-6, 2], sides: [{ dir: [0, 1], into: [-1, 0], bulb: 0, run: 10 }, { dir: [0, 1], into: [1, 0], bulb: 3, run: 22 }] }];
  const edges = roadwayRings(clip, [south, north], [], [0, 0], OUTLINE, [], bulb), world = { pads: [], ramps: [], road: edges.road, roads: [south, north], bulbs: edges.bulbs, clip, strips: [], thorns: [], paved: (x) => x < -6, walkDepth: () => 3, onKerb: () => false, opening: () => false, lane: (x, z) => Math.abs(x) < 6, island: () => false };
  const plans = outlineLines(edges).flatMap(({ line, closed }) => planLine(line, closed, world, OUTLINE, {}));
  // (The extension has a kerb of its own all along, though no walk was laid on it, and a walk as deep as it stands out.)
  const kerb = plans.flatMap((p) => p.path.map((q) => q.p)).filter((p) => p[0] < 0 && p[1] > 3 && p[1] < 24);
  assert.ok(edges.bulbs.length && kerb.length > 30 && kerb.every((p) => Math.abs(p[0] + 2.7) < 0.2), `${kerb.length} steps of kerb along the extension`);
  assert.ok(plans.some((p) => p.walk.some((rings) => inShapes(-5.8, 12, [rings]))));
  assert.ok(plans.every((p) => p.path.every((q) => q.p[0] > 0 || q.p[0] > -4 || q.p[1] > 20)), "the kerb goes round the pocket");
});

test("a corner that was never laid between two walks that end at it is laid; a lane's mouth stays open", () => {
  // As at (-425, 560): both streets' walks stop some metres short, with low ground between, and the junction's box over it.
  const far = (x, z) => (x > 5 && z > 5 && (x > 13 || z > 11) && Math.min(x - 5, z - 5) < 3);
  const world = (opening) => { const edges = roadwayRings(clip, [[[-60, 0, 5], [60, 0, 5]], [[0, -60, 5], [0, 60, 5]]], [[0, 0, 5]], [0, 0]);
    const w = { pads: [], ramps: [], road: edges.road, clip, strips: [], thorns: [], paved: far, lane: (x, z) => (Math.abs(x) < 9 && Math.abs(z) < 9) || opening(x, z), opening, island: () => false, onKerb: () => false, walkDepth: (x, z, nx, nz) => (far(x + nx * 0.5, z + nz * 0.5) ? 3 : 0) };
    return outlineLines(edges).flatMap(({ line, closed }) => planLine(line, closed, w, OUTLINE, {})).filter((p) => p.K[0] > 0 && p.K[1] > 0); };
  assert.ok(world(() => false).some((p) => p.turns.length === 1 && p.walk.some((rings) => inShapes(7, 7, [rings]) && inShapes(5.6, 9, [rings]))));
  assert.ok(!world((x, z) => x > 5 && z > 7 && z < 10).some((p) => p.walk.some((rings) => inShapes(6, 8.5, [rings]))));
});

test("old walk straight across a street's mouth goes whole, once both corners are laid; a scrap at one side does not count", () => {
  // As at (-1941, -669): the side street is 12 m wide, the old walk 4 m deep along the main street.
  const road = [[[[-60, -40], [60, -40], [60, 0], [-60, 0]]], [[[-6, -1], [6, -1], [6, 40], [-6, 40]]]], corner = (x) => ({ turns: [{ x, z: 1, r: 3 }] });
  const world = (paved) => ({ road, paved, island: () => false }), across = (x, z) => z > 0.2 && z < 4.2;
  const [strip, ...more] = mouthStrips([corner(-6.8)], [corner(6.8)], world(across));
  assert.ok(strip && !more.length);
  for (const [x, z] of [[-5.5, 0.4], [5.5, 0.4], [0, 2], [-5.5, 4], [5.5, 4]]) assert.ok(inShapes(x, z, [[strip]]), `left at ${x}, ${z}`);
  assert.ok(strip.every((p) => Math.abs(p[0]) < 7.1 && p[1] > -0.6 && p[1] < 5));
  assert.equal(mouthStrips([corner(-6.8), corner(6.8)], [], world((x, z) => across(x, z) && x < -2)).length, 0);
});

test("the round past a street's end is no lane, and low ground between the new walk and the old behind it is closed", () => {
  // As at (-345, 175): two streets of one line, the southern a metre further out and its end rounded over the northern's walk;
  // a hole 9 m long in the walk there.
  const south = [[1.4, 0, 5.8], [1.4, 40, 5.8]], north = [[0, 0, 5.8], [0, -40, 5.8]], edges = roadwayRings(clip, [south, north], [], [0, 0]), round = (x, z) => Math.hypot(x - 1.4, z) < 5.8;
  const make = (shut) => { const world = { pads: [], ramps: [], road: edges.road, roads: [south, north], bulbs: [], clip, strips: [], thorns: [], island: () => false, shut, walkDepth: () => 3, onKerb: (x, z) => z > 2 || z < -7, opening: round, lane: round,
      paved: (x, z) => (z > 1.5 && x > 7.4 && x < 10.4) || (z < -7 && x > 6 && x < 9) || (x > 10.4 && x < 12) };
    return outlineLines(edges).flatMap(({ line, closed }) => planLine(line, closed, world, OUTLINE, {})).filter((p) => p.K[0] > 0); };
  const at = (plans, x, z) => plans.some((p) => p.walk.some((rings) => inShapes(x, z, [rings])));
  assert.ok(round(6.4, -1) && at(make(() => false), 7.5, -2), "the hole is closed");
  assert.ok(at(make(() => false), 9.8, -4) && !at(make((x) => x > 9), 9.8, -4), "on to the walk behind, but not over a lawn");
});

test("a corner between two walks is laid only where one is missing: a wide old walk in front of the kerb stays whole", () => {
  // As at (-312, 199): the walk stands 4.5 m out into what the street's width calls road, and is walked on.
  const roads = [[[-60, 0, 5], [60, 0, 5]], [[0, -60, 5], [0, 60, 5]]], edges = roadwayRings(clip, roads, [[0, 0, 5]], [0, 0]);
  const paved = (x, z) => x > 0.5 && z > 5.1 && z < 40 && x < 10, world = { pads: [], ramps: [], road: edges.road, roads, bulbs: [], clip, strips: [], thorns: [], paved, island: () => false, onKerb: () => false, opening: () => false, lane: () => false, walkDepth: () => 3 };
  const plans = outlineLines(edges).flatMap(({ line, closed }) => planLine(line, closed, world, OUTLINE, {})).map((p) => finishPlan(p, triangulate, { road: edges.road }));
  for (const ring of [...world.strips, ...plans.flatMap((p) => p.clear)]) for (const z of [12, 20, 30]) assert.ok(!inConvex(2, z, ring), `the old walk is cut at ${z}`);
});

test("a refuge between a street's two roadways stays, though the wedge of ground it stands in is road", () => {
  // As at (-350, 21), Van Ness: 3.4 m between the roadways, 30 m long; only the first 4 m, between the crossing's halves, are paved.
  const roads = [[[-5.7, 0, 4], [-5.7, 60, 4]], [[5.7, 0, 4], [5.7, 60, 4]], [[-40, -3, 5], [40, -3, 5]]], edges = roadwayRings(clip, roads, [], [0, 0]);
  const run = (paved, island = () => false) => { const world = { pads: [], ramps: [], road: edges.road, roads, bulbs: [], clip, strips: [], thorns: [], paved, island, onKerb: () => false, opening: () => false, lane: () => false, walkDepth: () => 3 };
    for (const { line, closed } of outlineLines(edges)) planLine(line, closed, world, OUTLINE, {}); return world.thorns.some((ring) => inShapes(0, 4, [[ring]])); };
  assert.ok(run(() => false), "bare ground there is road");
  assert.ok(!run((x, z) => Math.abs(x) < 1.7 && z > 2 && z < 6.5), "the refuge is not");
  assert.ok(run((x, z) => Math.abs(x) < 1.7 && z > 2 && z < 6.5, (x) => Math.abs(x) < 1.7), "a path over an island is no refuge");
});
