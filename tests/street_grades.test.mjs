// The streets' own shape and the squares laid along it (docs/199-street-grades.md).
import assert from "node:assert/strict";
import test from "node:test";
import { drawLine, facing, GRADES, joinStreets, layGrades, offRings, tiledGrades } from "../docs/street-grades.mjs";
import { inFrame, layWalks, OWN_TURN, quarter, TURN } from "../docs/walk-turns.mjs";

const line = (x0, z0, x1, z1, half = 6, walk = 4, name = "A") => ({ points: [[x0, z0], [x1, z1]], half, walk, name });
//: A hill falling to the east with the survey's own ripple on it, a few centimetres.
const ripple = (x, z) => 0.03 * Math.sin(x * 1.9 + z * 0.7) + 0.02 * Math.sin(z * 2.3 - x);
const hill = (x, z) => 20 - 0.12 * x + ripple(x, z);

test("a line is drawn through its readings: straight ones exactly, one bad one passed by, a pin held", () => {
  const straight = Array.from({ length: 40 }, (_, i) => 3 + i * 0.2);
  drawLine(straight, GRADES.stiff).forEach((y, i) => assert.ok(Math.abs(y - straight[i]) < 1e-5));
  const bad = straight.slice(); bad[17] += 1.5; bad[30] = NaN;
  drawLine(bad, GRADES.stiff).forEach((y, i) => assert.ok(Math.abs(y - straight[i]) < 0.02, `${i}: ${y - straight[i]}`));
  assert.ok(Math.abs(drawLine(straight, GRADES.stiff, { pins: [{ s: 20.5, y: 7.4, w: 60 }] })[20] - 7.25) < 0.12);
  assert.equal(drawLine([NaN, NaN, 1], 4), null);
});
test("a street mapped in pieces is one street, and goes straight on at a crossing", () => {
  const { chains } = joinStreets([line(0, 0, 50, 0), line(100, 0, 50, 0), line(50, -40, 50, 0, 6, 4, "B"), line(50, 0, 50, 40, 6, 4, "B")]);
  assert.equal(chains.length, 2);
  assert.ok(chains.every((c) => c.points.length === 3));
});
test("mid-block: a crown, the survey's ripple gone, a kerb step that is the kerb's", () => {
  const g = layGrades([line(-80, 0, 80, 0)], hill), T = tiledGrades(g), at = (x, z) => T.at(x, z, hill(x, z));
  for (let x = -40; x <= 40; x += 3.7) {
    const crown = at(x, 0) - (at(x, 5.9) + at(x, -5.9)) / 2;
    assert.ok(crown > 0.06 && crown < 0.22, `crown ${crown}`);
    assert.ok(Math.abs(at(x, 0) - (20 - 0.12 * x)) < 0.05);
    // From the middle it only ever falls, and past the kerb it rises to the houses.
    for (let o = 0.5; o < 5.5; o += 0.5) assert.ok(at(x, o) < at(x, o - 0.5) + 0.002 || Math.abs(at(x, 5.9) - at(x, -5.9)) > 0.05);
    assert.ok(at(x, 9.5) > at(x, 6.5));
    // Road and walk are drawn at one height either side of the kerb's line, so what stands between them is the kerb.
    assert.ok(Math.abs(at(x, 6.02) - at(x, 5.98)) < 0.005);
  }
  assert.equal(at(0, 40), hill(0, 40));   // (far from any street the ground is the survey's)
});
test("a crossing is highest in the middle and has no step anywhere in it", () => {
  const flat = (x, z) => 10 + ripple(x, z) / 2, g = layGrades([line(-80, 0, 0, 0), line(0, 0, 80, 0), line(0, -80, 0, 0, 5, 3, "B"), line(0, 0, 0, 80, 5, 3, "B")], flat);
  const T = tiledGrades(g), at = (x, z) => T.at(x, z, flat(x, z));
  assert.equal(g.report.nodes, 1); assert.equal(g.report.corners, 4);
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) assert.ok(at(0, 0) > at(a * 5, b * 6) + 0.02);
  for (let z = -14; z <= 14; z += 0.5) for (let x = -14; x <= 14; x += 0.25) if (g.at(x, z)?.q > 0.999) assert.ok(Math.abs(at(x, z) - 2 * at(x + 0.25, z) + at(x + 0.5, z)) < 0.03, `${x},${z}`);
});
test("a hill's bench at a corner stays: the line follows a break in the grade", () => {
  // (An 18 % break from one reading to the next is rounded, as a street's is, over a few metres.)
  const bench = (x) => (x < -8 ? 0.18 * (x + 8) : x > 8 ? 0.18 * (x - 8) : 0), g = layGrades([line(-80, 0, 80, 0), line(0, -80, 0, 80, 6, 4, "B")], (x) => bench(x));
  for (let x = -40; x <= 40; x += 2) assert.ok(Math.abs(g.at(x, 0).g - bench(x)) < (Math.abs(Math.abs(x) - 8) < 6 ? 0.17 : 0.04), `${x}: ${g.at(x, 0).g - bench(x)}`);
});
test("ground a storey off its street's line is left as surveyed, and named", () => {
  const deck = (x) => (x > 10 && x < 40 ? 6 : 0), g = layGrades([line(-80, 0, 80, 0)], deck);
  assert.ok(g.report.off.length > 0);
  assert.ok((g.at(20, 0)?.q ?? 0) < 0.05 || Math.abs(g.at(20, 0).g - 6) < 0.1);
});
test("the way the ground faces is its slope's", () => {
  const [x, y, z] = facing((a) => 0.1 * a, 3, 4);
  assert.ok(Math.abs(x / y + 0.1) < 1e-9 && Math.abs(z) < 1e-12);
});

//: One block's four walks, each side a little off square, the kerb outside.
function block(P) {
  const mid = [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length], w = 4.572;
  return P.map((a, i) => {
    const b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    let n = [-u[1], u[0]]; if ((mid[0] - a[0]) * n[0] + (mid[1] - a[1]) * n[1] < 0) n = [-n[0], -n[1]];
    const c = [], outer = [], inner = [];
    for (let s = 5; s <= l - 5 + 1e-9; s += (l - 10) / 6) { const p = [a[0] + u[0] * s, a[1] + u[1] * s]; outer.push(p); inner.push([p[0] + n[0] * w, p[1] + n[1] * w]); c.push([p[0] + n[0] * w / 2, p[1] + n[1] * w / 2]); }
    const left = u[0] * n[1] - u[1] * n[0] < 0;   // (which edge is which only has to be the kerb's)
    return { c, left: left ? inner : outer, right: left ? outer : inner, street: left ? -1 : 1 };
  });
}
test("every square lies along its own kerb and is counted from it, whole ones from corner to corner", () => {
  for (const P of [[[0, 0], [90, 0], [90, 60], [0, 60]], [[0, 0], [90, 2.1], [88, 61], [-1, 59]], [[0, 0], [90, 0], [60, 55], [0, 60]]]) {
    const lines = block(P), { runs, turns } = layWalks(lines, [0], OWN_TURN);
    assert.equal(runs.length, 4);
    for (const r of runs) {
      const L = lines[r.line], E = L.street < 0 ? L.right : L.left, a = E[0], b = E[E.length - 1];
      assert.ok(Math.abs(quarter(r.F.way - Math.atan2(b[1] - a[1], b[0] - a[0]))) < 1e-6);
      for (const p of E) { const y = inFrame(r.F, ...p)[1]; assert.ok(Math.abs(y) < 0.01, `row ${y}`); }
      const B = L.street < 0 ? L.left : L.right;   // (and the far edge is five whole rows in)
      for (const p of B) assert.ok(Math.abs(Math.abs(inFrame(r.F, ...p)[1]) - 5) < 0.01);
      assert.ok(Math.abs(r.F.a) < 0.02, `drawn out ${r.F.a}`);
    }
    const square = P.every((p, i) => { const q = P[(i + 1) % 4], o = P[(i + 3) % 4], c = (q[0] - p[0]) * (o[0] - p[0]) + (q[1] - p[1]) * (o[1] - p[1]); return Math.abs(c) / Math.hypot(q[0] - p[0], q[1] - p[1]) / Math.hypot(o[0] - p[0], o[1] - p[1]) < Math.sin(OWN_TURN.turn_deg * Math.PI / 180); });
    if (square) assert.equal(turns.length, 0); else assert.ok(turns.length >= 1);
    // At a square corner both streets' joints run through the kerbs' corner.
    if (square) for (const r of runs) for (const p of P) { const [x, y] = inFrame(r.F, ...p); if (Math.abs(y) < 0.01) assert.ok(Math.abs(x - Math.round(x)) < 0.02, `corner ${x}`); }
  }
});
test("what is filled in under the walks has the squares of the walk it lies beside, piece by piece", () => {
  // Two walks round a corner that is not square, and the strip under both, bent with them.
  const a = [[-40, 0], [0, 0]], dir = [Math.cos(1.2), Math.sin(1.2)], b = [[2, 2], [2 + 40 * dir[0], 2 + 40 * dir[1]]];
  const beside = (c, o) => c.map(([x, z]) => { const [p, q] = c, L = Math.hypot(q[0] - p[0], q[1] - p[1]); return [x - (q[1] - p[1]) / L * o, z + (q[0] - p[0]) / L * o]; });
  const lines = [a, b].map((c) => ({ c, left: beside(c, 1.5), right: beside(c, -1.5), street: 1, under: false }));
  lines.push({ c: [[-38, 2], [-20, 2], [-2, 2], [0, 4], [0 + 15 * dir[0], 4 + 15 * dir[1]], [30 * dir[0], 4 + 30 * dir[1]]], left: null, right: null, street: 0, under: true });
  const { runs } = layWalks(lines, [], OWN_TURN), of = (k) => runs.filter((r) => r.line === k), strip = of(2);
  assert.deepEqual([strip[0].i0, strip.at(-1).i1], [0, 5]);
  assert.equal(strip[0].F, of(0)[0].F); assert.equal(strip.at(-1).F, of(1)[0].F);
});
test("two walks along one kerb have one row of squares, and a stub aslant at the corner none of its own", () => {
  // Chestnut and Fillmore: a street's walk 200 m long that ends in three metres across the corner, a second one over its last 60, and the other street's, a degree off square.
  const row = (c, w, street) => { const u = c.slice(1).map((q, i) => { const d = [q[0] - c[i][0], q[1] - c[i][1]], l = Math.hypot(...d); return [d[0] / l, d[1] / l]; }), n = c.map((_, i) => u[Math.min(i, u.length - 1)]), off = (o) => c.map((q, i) => [q[0] - n[i][1] * o, q[1] + n[i][0] * o]); return { c, left: off(w / 2), right: off(-w / 2), street, under: false }; };
  const long = row([...Array.from({ length: 101 }, (_, i) => [-200 + i * 2, 1.85]), [2.8, 3.0]], 3.7, -1), again = row([[-0.3, 1.3], [-60.3, 1.3]], 2.6, 1), other = row([[4, 3 + 40], [4 + 40 * Math.tan(Math.PI / 180), 3]].reverse(), 6, 1);
  const { runs } = layWalks([long, again, other], [], OWN_TURN), of = (k) => runs.filter((r) => r.line === k), way = (r) => Math.abs(quarter(r.F.way)) * 180 / Math.PI;
  assert.equal(of(1)[0].F, of(0)[0].F, "one kerb, one count");
  for (const r of of(0)) assert.ok(way(r) < 0.2, `the stub lies ${way(r)} degrees off`);
});
test("up a hill a square is three feet along the hill", () => {
  const c = Array.from({ length: 9 }, (_, i) => [i * 10, 2]), e = (z) => c.map(([x]) => [x, z]), { runs } = layWalks([{ c, left: e(4), right: e(0), street: -1 }], [], { ...OWN_TURN, height: (x) => x * 0.25 });
  assert.ok(Math.abs((1 + runs[0].F.a) * Math.hypot(1, 0.25) - 1) < 1e-6);
});
test("with no options the squares are laid as they were", () => {
  assert.equal(TURN.own, undefined);
  const lines = block([[0, 0], [90, 2.1], [88, 61], [-1, 59]]), { runs } = layWalks(lines, [0]);
  assert.ok(runs.every((r) => r.F.grid));
});

test("a house on a hill stands on level courses, open at its door, none over its floor", async () => {
  const { planFoundation, FOUNDATION: F } = await import("../docs/house-foundation.mjs");
  const ground = (u) => 10 - 0.18 * u, got = planFoundation({ length: 9, floor: 10.05, groundAt: ground, gaps: [[3, 4.4]] });
  assert.ok(got.length >= 3);
  for (const c of got) {
    assert.ok(c.top <= 10.05 + 1e-9 && c.u1 - c.u0 >= F.least_m);
    assert.ok(Math.abs((10.05 - c.top) / F.course_m - Math.round((10.05 - c.top) / F.course_m)) < 1e-6, "a whole course down");
    assert.ok(c.bottom <= ground(c.u1) - F.under_m + 1e-9);
    assert.ok(c.u1 <= 3 + F.look_m || c.u0 >= 4.4 - F.look_m, "the door is open");
    assert.ok(c.top - ground(c.u1) < F.course_m * 3);
  }
  for (let i = 1; i < got.length; i += 1) assert.ok(got[i].top <= got[i - 1].top);
  assert.deepEqual(planFoundation({ length: 9, floor: 10.05, groundAt: () => 10.04 }), []);
  assert.deepEqual(planFoundation({ length: 9, floor: 10, groundAt: () => NaN }), []);
});

test("a house's own height does not ramp the setback before it: the walk's grade goes on to a near wall, and only there", async () => {
  const { layGrades, wallCells } = await import("../docs/street-grades.mjs");
  // A level street along x; the ground steps up a metre 9.5 m off its middle. Houses stand on the step along x < 60 only.
  const step = (x, z) => 10 + (z > 9.5 ? 1 : z > 8 ? (z - 8) / 1.5 : 0);
  const street = [{ points: [[0, 0], [120, 0]], half: 5, walk: 2.5, name: "Level" }];
  const plain = layGrades(street, step), built = layGrades(street, step, GRADES, wallCells([[[10, 9.6], [60, 9.6], [60, 20], [10, 20]]]));
  const say = (g, x, z) => { const r = g.at(x, z), q = r?.q ?? 0; return q * (r?.g ?? 0) + (1 - q) * step(x, z); };
  assert.ok(say(plain, 35, 9.4) - say(plain, 35, 7.5) > 0.2, "without the walls it is a ramp");
  assert.ok(say(built, 35, 9.4) - say(built, 35, 7.5) < 0.08, "to the wall it is the walk's own grade");
  assert.ok(Math.abs(say(built, 100, 9.4) - say(plain, 100, 9.4)) < 1e-9, "where no wall stands nothing is changed");
});

// Four faults found in the finished ground of the whole city (docs/199, "Reviewed"): steps of up to seven metres where the survey is smooth.
const steepest = (at, points) => { let most = 0, before = null; for (const [x, z] of points) { const y = at(x, z); if (before !== null) most = Math.max(most, Math.abs(y - before)); before = y; } return most; };
const walkOver = (a, b, step) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / step); return Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); };
test("a tile over a cliff keeps its heights: more than 33 m between its lowest and highest", () => {
  // Two streets 20 m apart, one 45 m over the other.
  const y = (x, z) => (z < 12 ? 50 : 5), g = layGrades([{ points: [[-60, 2], [60, 2]], half: 4, walk: 3, name: "up" }, { points: [[-60, 26], [60, 26]], half: 4, walk: 3, name: "down" }], y), T = tiledGrades(g);
  assert.ok(Math.abs(T.at(5, 2, 50) - 50) < 0.3, `${T.at(5, 2, 50)}`); assert.ok(Math.abs(T.at(5, 26, 5) - 5) < 0.3, `${T.at(5, 26, 5)}`);
});
test("a kerb no reading comes from for 80 m keeps to its street's middle, whatever the last readings were climbing at", () => {
  // A street whose south kerb is read on 30 m only, where the ground beside it climbs away from it; along the rest another street lies on it.
  const y = (x, z) => 20 + (z > 2 && x < 30 ? x * 0.05 : z > 2 ? NaN : 0), g = layGrades([{ points: [[0, 0], [110, 0]], half: 6, walk: 3, name: "a" }], y), c = g.chains[0];
  for (let i = 0; i < c.n; i += 1) assert.ok(Math.abs(c.G[0][i] - c.C[i]) < 1 && Math.abs(c.G[1][i] - c.C[i]) < 1, `at ${i * c.step} m: ${c.G[0][i] - c.C[i]}`);
});
test("inside a hairpin no bend takes over from the other at a stroke", () => {
  const P = [[0, 0], [60, 0]]; for (let k = 1; k < 12; k += 1) { const a = -Math.PI / 2 + Math.PI * k / 12; P.push([60 + 12 * Math.cos(a), 12 + 12 * Math.sin(a)]); } P.push([60, 24], [0, 24]);
  // The way back lies 2 m higher; the hill between them is even.
  const y = (x, z) => 10 + Math.max(0, Math.min(24, z)) / 12, g = layGrades([{ points: P, half: 6, walk: 4, name: "h" }], y), at = (x, z) => { const p = g.at(x, z), h = y(x, z); return p ? h + (p.g - h) * p.q : h; };
  for (const x of [20, 40, 55, 60, 62, 66]) assert.ok(steepest(at, walkOver([x, 1], [x, 23], 0.05)) < 0.08, `at ${x}: ${steepest(at, walkOver([x, 1], [x, 23], 0.05))}`);
});
test("of two streets side by side on two levels each keeps its own, and neither reaches down onto the other", () => {
  const y = (x, z) => (z < 9 ? 12 : 6), g = layGrades([{ points: [[-50, 0], [50, 0]], half: 5, walk: 3, name: "over" }, { points: [[-50, 17], [50, 17]], half: 5, walk: 3, name: "under" }], y), T = tiledGrades(g);
  for (const z of [-4, 0, 4, 7]) assert.ok(Math.abs(T.at(3, z, y(3, z)) - 12) < 0.35, `over, ${z}: ${T.at(3, z, 12)}`);
  for (const z of [11, 13, 17, 21]) assert.ok(Math.abs(T.at(3, z, y(3, z)) - 6) < 0.35, `under, ${z}: ${T.at(3, z, 6)}`);
});
test("a hard court behind a walk keeps its level, and the walk beside it the street's", () => {
  // A street that climbs 1 in 8 past a court 1 m behind its walk.
  const y = (x, z) => 30 + (z > 9 ? 0 : x / 8), court = [[-20, 10], [20, 10], [20, 30], [-20, 30]], street = [{ points: [[-60, 0], [60, 0]], half: 5, walk: 3, name: "s" }], off = offRings([court]);
  assert.equal(off(0, 20), 0); assert.ok(Math.abs(off(0, 9) - 1) < 1e-9); assert.equal(off(0, 3), Infinity);
  const T = tiledGrades(layGrades(street, y, GRADES, null, off)), bare = tiledGrades(layGrades(street, y));
  for (const x of [-15, -5, 5, 15]) for (const z of [10.5, 11.5, 13]) assert.ok(Math.abs(T.at(x, z, 30) - 30) < 0.02, `${x}, ${z}: ${T.at(x, z, 30)}`);
  assert.ok(Math.abs(bare.at(6, 10.5, 30) - 30) > 0.15, "without it the court is bent");
  for (const x of [-15, 0, 15]) assert.ok(Math.abs(T.at(x, 7, y(x, 7)) - bare.at(x, 7, y(x, 7))) < 1e-6);
});
