// How the arm carries what the hand holds (docs/149-carrying-in-the-hand.md).
//
// grip.mjs says which hand goes where on a thing and grip-solve.mjs closes the fingers on it; this
// says where the arm then puts hand and thing: one steady place a person would carry it in, found
// once as it is taken up (solveCarry) by weighing every joint against how far it goes and how far it
// goes in comfort (arm-limits.mjs), what must stay level, and the body the thing must stay clear of.
//
// Each frame (createCarrier.pose) the arm is laid from the shoulder as the walking clip has it: so
// the thing goes up and down with the body, swings with the arm by a share of the clip's own swing,
// and lags and jolts on a damped spring -- a footfall, setting off, stopping, landing; heavier is
// slower. The thing is placed from the hand after all of that, so nothing moves it in the fingers.
// Whatever is asked (a bite at the lips, a tool held out), the wrist and the forearm stop at their
// limits. Nothing is allocated per frame.
import { LIMITS, armRest, handBones } from "./arm-limits.mjs";
import { quat, vec as V } from "./grip.mjs";
import { THUMB_ROUND, distanceTo, solveWrap, wrapHolds } from "./grip-solve.mjs";

const RAD = Math.PI / 180, clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
//: The least and most an arm is bent by a carry (rad): never locked straight, never folded shut.
export const BEND = Object.freeze({ least: 10 * RAD, most: 142 * RAD });
//: Where a carrying wrist stops, short of its limits, so a jolt never takes it past them (deg).
const HOLD = Object.freeze({ flex: LIMITS.flex - 12, ext: LIMITS.ext - 12, radial: LIMITS.radial - 1, ulnar: LIMITS.ulnar - 2, twist: LIMITS.twist - 2 });

// ---- an arm by its joints, in plain numbers ------------------------------------------------------
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const about = (x, y, z, r) => { const s = Math.sin(r / 2); return [x * s, y * s, z * s, Math.cos(r / 2)]; };
const turned = (yaw, pitch, roll) => qmul(about(0, 1, 0, yaw), qmul(about(1, 0, 0, pitch), about(0, 0, 1, roll)));
const spin = (v, ax, r) => { const c = Math.cos(r), s = Math.sin(r), d = V.dot(v, ax) * (1 - c), k = V.cross(ax, v); return [v[0] * c + k[0] * s + ax[0] * d, v[1] * c + k[1] * s + ax[1] * d, v[2] * c + k[2] * s + ax[2] * d]; };

//: Which way the elbow lies from the line shoulder to wrist (the body's frame: +z ahead, -x its
//: right): down and a little back, swung out from the body by ``swivel`` (rad).
function elbowWay(s, side, swivel) {
  const c = Math.cos(swivel), k = Math.sin(swivel) * (side === "R" ? -1 : 1), p = [k, -c, -0.5 * c], d = V.dot(p, s);
  return V.norm([p[0] - s[0] * d, p[1] - s[1] * d, p[2] - s[2] * d]);
}
//: The joints of an arm of lengths ``l1``, ``l2`` with its shoulder at ``S``, its wrist at ``W``, the
//: hand's fingers along ``f`` and thumb side ``a``: degrees, as arm-limits.mjs measures them, and the
//: elbow's place; ``short``: how far the wrist is out of reach (m).
export function jointsOf(l1, l2, S, W, f, a, side, swivel) {
  const D = V.sub(W, S), want = V.len(D), s = V.mul(D, 1 / (want || 1));
  const most = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(BEND.least)), least = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(BEND.most));
  const d = clamp(want, least, most), x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), r = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const b = elbowWay(s, side, swivel), E = [S[0] + s[0] * x + b[0] * r, S[1] + s[1] * x + b[1] * r, S[2] + s[2] * x + b[2] * r];
  const W1 = [S[0] + s[0] * d, S[1] + s[1] * d, S[2] + s[2] * d], w = V.norm(V.sub(W1, E)), h = V.norm(V.cross(b, s)), aN = V.cross(h, w);
  const n = side === "R" ? V.cross(a, f) : V.cross(f, a);
  // The thumb's side with the wrist's bend taken off: the turn taking f onto w, applied to a.
  const c = V.dot(f, w), k = V.cross(f, w), m = V.dot(k, a) / Math.max(1e-6, 1 + c), t = V.add(V.add(V.mul(a, c), V.cross(k, a)), V.mul(k, m));
  const fold = (x) => (c < 0 ? Math.sign(x || 1) * (180 - Math.abs(x)) : x);
  return { E, W: W1, w, elbow: Math.acos(clamp((d * d - l1 * l1 - l2 * l2) / (2 * l1 * l2), -1, 1)) / RAD, twist: Math.atan2(V.dot(h, t), V.dot(aN, t)) / RAD * (side === "R" ? 1 : -1),
    flex: fold(Math.asin(clamp(-V.dot(w, n), -1, 1)) / RAD), dev: Math.asin(clamp(-V.dot(w, a), -1, 1)) / RAD, short: Math.abs(want - d) };
}

// ---- where a thing is carried --------------------------------------------------------------------

//: How a thing is carried, by how it is held: ``zone`` "side" (the arm down at your side), "front"
//: (the forearm raised, the thing before the hip), "both" (before the belly, a hand each side);
//: ``free``: how far it may lean from its rest and turn ([pitch down, pitch up, roll, yaw], deg).
export function carryKind(facts, plan) {
  const P = plan.passive, h = P.hands[0];
  if (P.hands.length === 2) return { zone: "both", free: facts.openTop ? [2, 2, 2, 0] : facts.eaten ? [30, 60, 3, 0] : [18, 22, 3, 0], strict: facts.openTop };
  if (h.kind === "hook") return { zone: "side", hangs: true, free: [0, 0, 0, 25] };
  if (h.kind === "clip") return facts.eaten ? { zone: "front", lean: 0.35, free: [40, 40, 55, 180] } : { zone: "side", free: [40, 40, 25, 30] };
  if (P.attitude === "down") return { zone: "side", free: [20, 42, 14, 25] };
  if (P.attitude === "level") return { zone: "side", free: [12, 12, 10, 8] };
  // (What spills stays level; what lies on the open hand -- books, a paper -- nearly so, or it would
  // slide off; a bottle or a box in a closed hand only roughly.)
  const strict = facts.openTop || facts.level;
  return { zone: "front", strict, free: strict ? [3, 3, 3, 180] : h.kind === "platform" ? [11, 11, 11, 180] : [25, 30, 28, 180] };
}

const ZONES = {
  // The wrist from the shoulder (m, for an arm of 0.53): out to its own side, up, ahead; the bend.
  front: { w: [-0.02, -0.29, 0.25], sd: [0.06, 0.05, 0.05], elbow: [85, 16], swivel: [12, 22] },
  side: { w: [0.08, -0.505, 0.05], sd: [0.05, 0.04, 0.05], elbow: [18, 9], swivel: [10, 30] },
};
//: How far inside the body a point is (m, 0 clear of it): the trunk, the hips and thighs.
function inBody(p, k = 1) {
  const y = p[1] / k;
  if (y > 1.5 || y < 0.1) return 0;
  const x = p[0] / k, z = p[2] / k, rx = y > 0.95 ? 0.175 : 0.19, rz = y > 0.95 ? 0.125 : 0.12, r = Math.hypot(x / rx, (z - 0.01) / rz);
  return r >= 1 ? 0 : (1 - r) * 0.14;
}
const sq = (x) => x * x, over = (x, lim, sd) => (x > lim ? sq((x - lim) / sd) : 0);
//: What an arm's joints cost: how far each is from easy, steeply so near its limit.
function jointCost(J, elbow = null, swivel = 0, sw = null) {
  let c = sq((J.flex + 5) / 26) + sq(J.dev / 13) + sq((J.twist - 20) / 48);
  c += over(J.flex, 45, 8) + over(-J.flex, 45, 8) + over(J.dev, 14, 3) + over(-J.dev, 25, 4) + over(Math.abs(J.twist), 72, 5);
  if (elbow) c += sq((J.elbow - elbow[0]) / elbow[1]);
  if (sw) c += sq((swivel / RAD - sw[0]) / sw[1]);
  return c + sq(J.short / 0.01);
}

//: The least of ``f`` over ``x``, tried from ``seeds`` by steps that halve when none helps: a rough
//: look from each, then the best one followed down.
function least(f, seeds, steps, lo, hi, halvings = 6) {
  const walk = (seed, st, n) => {
    const x = seed.map((v, i) => clamp(v, lo[i], hi[i]));
    let c = f(x);
    for (let h = 0; h < n;) {
      let moved = false;
      for (let i = 0; i < x.length; i += 1) for (const s of [1, -1]) {
        const was = x[i]; x[i] = clamp(was + s * st[i], lo[i], hi[i]);
        if (x[i] === was) continue;
        const c1 = f(x);
        if (c1 < c - 1e-6) { c = c1; moved = true; break; }
        x[i] = was;
      }
      if (!moved) { h += 1; for (let i = 0; i < st.length; i += 1) st[i] /= 2; }
    }
    return { c, x };
  };
  let best = null;
  for (const seed of seeds) { const r = walk(seed, steps.slice(), seeds.length > 1 ? 1 : halvings); if (!best || r.c < best.c) best = r; }
  return seeds.length > 1 ? walk(best.x, steps.map((s) => s / 2), halvings - 1) : best;
}

//: Points of the thing's own shape (its middle line and its sides), for keeping it off the body.
function shapePoints(shape) {
  const out = [], [u, v] = shape.cross, S = shape.slices.filter((s) => s.hu > 0 && s.hv > 0), step = Math.max(1, Math.floor(S.length / 5));
  for (let i = 0; i < S.length; i += step) { const s = S[i], t = (s.t0 + s.t1) / 2; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) { const p = [0, 0, 0]; p[shape.long] = t; p[u] = s.cu + a * s.hu * 0.95; p[v] = s.cv + b * s.hv * 0.95; out.push(p); } }
  return out;
}

//: Where a thing is carried. ``arm``: { R: { S, l1, l2 }, L } -- the shoulders in the walker's frame
//: (metres from its feet); ``kind``: carryKind's; ``turn``: the thing's rest in that frame (a
//: quaternion); ``wraps``: the hands on it, in its own frame; ``shape``: its slices; ``at``: where the
//: plan would have it (a long thing under the arm, in two hands), kept near.
//: Returns { hands, anchor, at (the thing from the anchor), turn, swivel, bar, joints, cost }.
export function solveCarry({ arm, kind, turn, wraps, shape, bar = null, at = null }) {
  const k = (arm.R.l1 + arm.R.l2) / 0.53, pts = shapePoints(shape), F = kind.free.map((x) => x * RAD), ground = 0.06;
  const clear = (q, p) => { let c = 0; for (const s of pts) { const w = V.add(quat.rotate(q, s), p), d = inBody(w, k); if (d > 0) c += sq(d / 0.02); if (w[1] < ground) c += sq((ground - w[1]) / 0.02); } return c; };
  // The forearm clear of the thing: points down it, in the thing's frame.
  const forearm = (q, p, J) => { const inv = quat.inverse(q); let c = 0; for (const t of [0.35, 0.6, 0.82]) { const x = V.add(J.E, V.mul(V.sub(J.W, J.E), t)), d = distanceTo(shape, quat.rotate(inv, V.sub(x, p)), "body") - 0.036; if (d < 0) c += sq(d / 0.012); } return c; };

  if (kind.zone === "both") {
    const M = V.mul(V.add(arm.R.S, arm.L.S), 0.5), deep = Math.abs(quat.rotate(turn, [shape.size[0], 0, 0])[2]) + Math.abs(quat.rotate(turn, [0, shape.size[1], 0])[2]) + Math.abs(quat.rotate(turn, [0, 0, shape.size[2]])[2]);
    const want = at || [0, 1.06 * k, 0.17 * k + deep / 2], long = at ? 1 : 0;
    const look = (x) => {
      const q = qmul(turned(0, x[2], long * x[6]), turn), p = [want[0] + long * x[5], x[0], x[1]], hands = {};
      let c = sq((x[0] - want[1]) / 0.09) + sq((x[1] - want[2]) / (long ? 0.12 : 0.05)) + sq(x[2] / (long ? 5 * RAD : 15 * RAD)) + sq(x[5] / 0.1) + sq(x[6] / (20 * RAD)) + clear(q, p);
      wraps.forEach((w, i) => { const A = arm[w.side], J = jointsOf(A.l1, A.l2, A.S, V.add(quat.rotate(q, w.wrist), p), quat.rotate(q, w.f), quat.rotate(q, w.a), w.side, x[3 + i]); hands[w.side] = J; c += jointCost(J, [85, 30], x[3 + i], [20, 25]) + forearm(q, p, J); });
      return { c, q, p, hands };
    };
    const lo = [0.7 * k, long ? want[2] - 0.3 : 0.12 * k, long ? -0.1 : -F[0], -20 * RAD, -20 * RAD, -0.25 * long, -0.5 * long], hi = [1.3 * k, long ? want[2] + 0.3 : 0.75 * k, long ? 0.1 : F[1], 75 * RAD, 75 * RAD, 0.25 * long, 0.5 * long];
    const r = least((x) => look(x).c, [[want[1], want[2], 0, 0.3, 0.3, 0, 0], [want[1] - 0.1, want[2], 0.2, 0.7, 0.7, 0, 0]], [0.06, 0.05, 10 * RAD, 15 * RAD, 15 * RAD, 0.05, 0.1], lo, hi), g = look(r.x);
    return { hands: wraps.map((w) => w.side), anchor: "both", at: V.sub(g.p, M), turn: g.q, swivel: Object.fromEntries(wraps.map((w, i) => [w.side, r.x[3 + i]])), bar: null, joints: g.hands, cost: r.c, zone: "both" };
  }

  const w = wraps[0], A = arm[w.side], Z = ZONES[kind.zone], out = w.side === "R" ? -1 : 1;
  const ex = [Z.w[0] * out * k, Z.w[1] * k, Z.w[2] * k];
  const look = (x) => {
    const q = qmul(turned(x[3], x[4], x[5]), turn), W = V.add(A.S, [x[0], x[1], x[2]]);
    // (Hung by a bar: the hand turns about the bar, the thing stays hanging from it.)
    const f = kind.hangs ? spin(w.f, bar.axis, x[7]) : w.f, wrist = kind.hangs ? V.add(bar.at, spin(V.sub(w.wrist, bar.at), bar.axis, x[7])) : w.wrist;
    const p = V.sub(W, quat.rotate(q, wrist)), J = jointsOf(A.l1, A.l2, A.S, W, quat.rotate(q, f), quat.rotate(q, w.a), w.side, x[6]);
    let c = sq((x[0] - ex[0]) / Z.sd[0]) + sq((x[1] - ex[1]) / Z.sd[1]) + sq((x[2] - ex[2]) / Z.sd[2]) + jointCost(J, Z.elbow, x[6], Z.swivel);
    c += (kind.lean ?? 0.6) * (sq(x[4] / (30 * RAD)) + sq(x[5] / (30 * RAD))) + (F[3] < 2 ? sq(x[3] / (15 * RAD)) : 0);
    return { c: c + clear(q, p) + forearm(q, p, J) + sq(inBody(W, k) / 0.02), q, p, J, W };
  };
  const seeds = [], all = F[3] > 2;
  for (let i = 0; i < (all ? 8 : 1); i += 1) for (const pitch of F[1] > 0.9 ? [0, 0.8] : [0]) seeds.push([ex[0], ex[1], ex[2], (i * Math.PI) / 4 - (i > 4 ? 2 * Math.PI : 0), -pitch, 0, 0.2, 0]);
  if (kind.hangs) seeds.push([ex[0] + 0.12 * out, ex[1] + 0.02, ex[2], 0, 0, 0, 0.4, 0.3], [ex[0] + 0.2 * out, ex[1] + 0.05, ex[2], 0, 0, 0, 0.6, -0.3]);
  const full = all ? 2 * Math.PI : F[3];
  // (A turn about the walker's right-to-left: + tips the front of a thing down.)
  const r = least((x) => look(x).c, seeds, [0.05, 0.05, 0.05, 20 * RAD, 12 * RAD, 12 * RAD, 15 * RAD, 15 * RAD],
    [-0.4, -0.6, -0.15, -full, -F[1], -F[2], -30 * RAD, kind.hangs ? -60 * RAD : 0], [0.4, 0.1, 0.55, full, F[0], F[2], 80 * RAD, kind.hangs ? 60 * RAD : 0]);
  const g = look(r.x);
  return { hands: [w.side], anchor: w.side, at: V.sub(g.p, A.S), turn: g.q, swivel: { [w.side]: r.x[6] }, bar: kind.hangs ? { ...bar, spin: r.x[7] } : null, joints: { [w.side]: g.J }, cost: r.c, zone: kind.zone };
}

//: Where a thing is held at the mouth: ``bite`` the point of it that goes between the teeth (in its
//: own frame, its front +z), or for a drink ``rim`` (the lip, tipped to it about the walker's right).
//: ``mouth``: in the walker's frame; ``carried``: the joints it is carried with, not left further than
//: need be. Returns { turn, swivel: {R, L}, more: {R, L} (the swivel's
//: change with the tip, rad a rad), joints, cost }.
export function solveMouth({ arm, wraps, shape, mouth, bite = null, rim = null, carried = null }) {
  const face = [0, 1, 0, 0], k = (arm.R.l1 + arm.R.l2) / 0.53;   // (front, +z, toward the walker)
  const hands = (q, p, sw) => wraps.map((w, i) => { const A = arm[w.side]; return jointsOf(A.l1, A.l2, A.S, V.add(quat.rotate(q, w.wrist), p), quat.rotate(q, w.f), quat.rotate(q, w.a), w.side, sw[i]); });
  if (rim) {
    // (Which side of it the hand is on: a glass is held from +x, a mug, its handle there, from -x.)
    const tips = [[0.1, 1], [0.8, 1], [1.4, 0.8]], side0 = wraps[0].wrist[0] < 0 ? Math.PI : 0;
    const look = (x) => {
      let c = 0; const J = [];   // (round: turned about itself in the hand's favour)
      for (const [t, wt] of tips) { const q = qmul(about(1, 0, 0, -t), qmul(about(0, 1, 0, x[0]), face)), lip = quat.rotate(qmul(about(1, 0, 0, -t), face), rim), p = V.sub(mouth, lip); const j = hands(q, p, [x[1] + x[2] * t]); J.push(j[0]); c += wt * jointCost(j[0], [115, 30], x[1] + x[2] * t, [35, 45]); }
      return { c, J };
    };
    const r = least((x) => look(x).c, [[0.6, 0.6, 0], [1.4, 0.9, 0.3], [2, 1.2, 0]].map(([y, s, m]) => [y + side0, s, m]), [0.3, 0.3, 0.3], [side0 - 0.5, -0.3, -1], [side0 + 2.6, 1.75, 1]);
    const side = wraps[0].side;
    return { turn: qmul(about(0, 1, 0, r.x[0]), face), swivel: { [side]: r.x[1] }, more: { [side]: r.x[2] }, joints: { [side]: look(r.x).J }, cost: r.c };
  }
  const pts = shapePoints(shape), one = wraps.length === 1;
  const look = (x) => {
    // (Rolled about the way it is bitten first: on its flat, on its edge or over, as the hand likes.)
    const q = qmul(turned(x[0], x[1], 0), qmul(face, about(0, 0, 1, x[2]))), p = V.sub(mouth, quat.rotate(q, bite)), J = hands(q, p, [x[3], x[4]]);
    let c = sq(x[0] / (25 * RAD)) + sq((x[1] - 20 * RAD) / (32 * RAD)) + (one ? 0.7 * sq(x[2] / (90 * RAD)) : sq(x[2] / (15 * RAD)));
    J.forEach((j, i) => { c += jointCost(j, [122, 22], x[3 + i], [25, 30]) + (carried ? sq((j.twist - carried[i].twist) / 50) : 0); });
    for (const s of pts) { const d = inBody(V.add(quat.rotate(q, s), p), k); if (d > 0) c += sq(d / 0.03); }
    return { c, q, J };
  };
  const seeds = one ? [-2.6, -1.7, -0.8, 0, 0.8, 1.7, 2.6].map((z) => [0, 0.4, z, 0.5, 0]) : [[0, 0.3, 0, 0.4, 0.4], [0, 0.8, 0, 0.6, 0.6]];
  const r = least((x) => look(x).c, seeds, [0.25, 0.3, 0.4, 0.3, 0.3], [-0.9, -0.5, one ? -3.2 : -0.3, -0.3, -0.3], [0.9, 1.25, one ? 3.2 : 0.3, 1.6, 1.6]), g = look(r.x);
  return { turn: g.q, swivel: Object.fromEntries(wraps.map((w, i) => [w.side, r.x[3 + i]])), more: {}, joints: Object.fromEntries(wraps.map((w, i) => [w.side, g.J[i]])), cost: r.c };
}

// ---- the jolt ------------------------------------------------------------------------------------

//: How a thing of ``kg`` in the hand lags the arm: its rate (rad/s) and damping, and the most it moves
//: (m). A bagel: 4 Hz, a centimetre; a full toolbox: under 2 Hz.
export function joltOf(kg) {
  return { w: 27 / Math.sqrt(1 + kg * 0.55), z: 0.42 + Math.min(0.18, kg * 0.03), most: 0.03 + Math.min(0.02, kg * 0.006) };
}
//: A weight on a damped spring, carried by a point that moves (the shoulder): ``step(dt, x, y, z)``
//: with the point's place now; ``d``: how far behind it the weight is (m). Steady going leaves none.
export function createJolt() {
  const X = [0, 0, 0], VX = [0, 0, 0], T = [0, 0, 0], VT = [0, 0, 0], d = [0, 0, 0];
  let on = false, S = joltOf(0.3);
  const reset = (x, y, z) => { T[0] = X[0] = x; T[1] = X[1] = y; T[2] = X[2] = z; for (let i = 0; i < 3; i += 1) { VX[i] = NaN; VT[i] = 0; d[i] = 0; } on = true; };
  function step(dt, x, y, z) {
    if (!on || !(dt > 0) || Math.abs(x - T[0]) + Math.abs(y - T[1]) + Math.abs(z - T[2]) > Math.max(0.6, 14 * dt)) { reset(x, y, z); return d; }   // (put somewhere else: nothing to feel)
    const h = Math.min(dt, 0.1), n = Math.ceil(h / 0.009), s = h / n;
    for (let i = 0; i < 3; i += 1) {
      const to = i === 0 ? x : i === 1 ? y : z, v = (to - T[i]) / dt;
      if (Number.isNaN(VX[i])) { VX[i] = v; VT[i] = v; }
      let p = X[i] - T[i], w = VX[i];
      for (let j = 0; j < n; j += 1) { const vt = VT[i] + ((v - VT[i]) * (j + 1)) / n; w += (-S.w * S.w * p - 2 * S.z * S.w * (w - vt)) * s; p += (w - vt) * s; }
      // (Held, not hung: it stops at the end of its play.)
      const most = i === 1 ? S.most : S.most * 0.8;
      if (p > most) { p = most; w = Math.min(w, v); } else if (p < -most) { p = -most; w = Math.max(w, v); }
      T[i] = to; X[i] = to + p; VX[i] = w; VT[i] = v; d[i] = p;
    }
    return d;
  }
  return { d, step, reset: () => { on = false; d[0] = d[1] = d[2] = 0; }, weigh(kg) { S = joltOf(kg); on = false; }, get spring() { return S; } };
}

// ---- the figure's own hand -----------------------------------------------------------------------

const DIGITS = ["Index", "Middle", "Ring", "Pinky", "Thumb"];
//: How deep a drawn hand is through the palm, as a share of its length.
const PALM_DEEP = 0.44;
//: The hand of rules.json (``H``) with this figure's own proportions: where its knuckles are and how
//: long its fingers are -- so the fingers are closed on the thing with the bones that are drawn.
export function handOf(THREE, fig, side, rest, H) {
  const B = handBones(fig, side), S = side === "R" ? "Right" : "Left", find = (d, j) => fig.getObjectByName(`mixamorig${S}Hand${d}${j}`) || fig.getObjectByName(`${S}Hand${d}${j}`) || null;
  if (!rest || !B.hand) return null;
  B.hand.updateWorldMatrix(true, true);
  const at = (o) => o.getWorldPosition(new THREE.Vector3()), W = at(B.hand), q = B.hand.getWorldQuaternion(new THREE.Quaternion());
  const f = rest.f.clone().applyQuaternion(q), a = rest.a.clone().applyQuaternion(q), n = side === "R" ? a.clone().cross(f) : f.clone().cross(a);
  const bases = {}, fingers = {};
  for (const d of DIGITS) {
    const j = [1, 2, 3, 4].map((k) => find(d, k)), key = d.toLowerCase();
    if (!j[0] || !j[1] || !j[2]) return null;
    const p = j.map((o) => (o ? at(o) : null)), v = p[0].clone().sub(W), l = [p[0].distanceTo(p[1]), p[1].distanceTo(p[2])];
    bases[key] = [v.dot(f), v.dot(a), v.dot(n)];
    // (A rig with no tip bone: the last joint a little shorter than the one before.)
    fingers[key] = [l[0], l[1], p[3] ? Math.min(l[1], p[2].distanceTo(p[3])) : l[1] * 0.85];
  }
  // (The flesh of the palm stands 20 to 25 mm out from the bones on both figures, a fifth of its
  // length: with the plain hand's 14 a slice of pizza lay inside it, its toppings showing through.)
  return { ...H, palm_l_m: bases.middle[0], palm_t_m: PALM_DEEP * bases.middle[0], bases, fingers };
}

// ---- the arm on the figure -----------------------------------------------------------------------

//: The arms of a figure posed by where the wrist and hand go, each bone turned about its own joint:
//: the elbow bends on its hinge, the forearm takes half the hand's turn (so the wrist is not wrung),
//: the wrist and the forearm stop at their limits.
export function createArms(THREE, avatarOf) {
  const V3 = () => new THREE.Vector3(), Q4 = () => new THREE.Quaternion(), M4 = () => new THREE.Matrix4();
  const S = V3(), E = V3(), W = V3(), s = V3(), b = V3(), w = V3(), h = V3(), u = V3(), aN = V3(), f = V3(), a = V3(), n = V3(), t = V3(), c0 = V3(), h2 = V3(), tm = V3(), qA = Q4(), q = Q4(), qP = Q4(), qW = Q4(), m = M4();
  const rests = new WeakMap(), joints = { elbow: 0, twist: 0, flex: 0, dev: 0, short: 0, held: 0 };
  //: How arm ``side`` of the figure is built (found once), with its bones' own bases turned back.
  function restOf(fig, side) {
    let r = rests.get(fig);
    if (!r) rests.set(fig, r = {});
    if (r[side] !== undefined) return r[side];
    const B = handBones(fig, side), rest = armRest(THREE, B, side);
    if (!rest) return (r[side] = null);
    const inv = (x, y) => new THREE.Quaternion().setFromRotationMatrix(M4().makeBasis(x, y, V3().crossVectors(x, y))).invert();
    B.upper.updateWorldMatrix(true, true);
    rest.B = B; rest.qU = inv(rest.u, rest.hU); rest.qF = inv(rest.w, rest.hF); rest.qH = inv(rest.f, rest.a);
    rest.l1 = B.upper.getWorldPosition(V3()).distanceTo(B.fore.getWorldPosition(V3())); rest.l2 = B.fore.getWorldPosition(V3()).distanceTo(B.hand.getWorldPosition(V3()));
    rest.clip = [Q4(), Q4(), Q4()];
    return (r[side] = rest);
  }
  //: Bone ``o`` turned in the world so that its own axes (``inv``) lie along ``x`` and ``y``.
  function lay(o, inv, x, y) {
    qW.setFromRotationMatrix(m.makeBasis(x, y, c0.crossVectors(x, y))).multiply(inv);
    o.parent.getWorldQuaternion(qP); o.quaternion.copy(qP.invert().multiply(qW));
    o.updateWorldMatrix(false, false);
  }
  //: Where the bones of arm ``rest`` lie with its wrist at ``to`` (world) and its elbow swung out by
  //: ``swivel``: u, w (the upper arm and forearm), h (the elbow's hinge), aN (the thumb's side unturned).
  let short = 0, bend = 0;
  function reach(rest, to, swivel) {
    const { B } = rest, R = rest.side === "R", l1 = rest.l1, l2 = rest.l2, k1 = l1 * l1 + l2 * l2, k2 = 2 * l1 * l2;
    B.upper.updateWorldMatrix(true, false); S.setFromMatrixPosition(B.upper.matrixWorld);
    s.copy(to).sub(S);
    const want = s.length(), d = clamp(want, Math.sqrt(k1 + k2 * Math.cos(BEND.most)), Math.sqrt(k1 + k2 * Math.cos(BEND.least)));
    s.multiplyScalar(1 / (want || 1));
    const c = Math.cos(swivel), k = Math.sin(swivel) * (R ? -1 : 1), x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    b.set(k, -c, -0.5 * c).applyQuaternion(avatarOf().getWorldQuaternion(qA)); b.addScaledVector(s, -b.dot(s)).normalize();
    E.copy(S).addScaledVector(s, x).addScaledVector(b, Math.sqrt(Math.max(0, l1 * l1 - x * x)));
    W.copy(S).addScaledVector(s, d);
    u.copy(E).sub(S).normalize(); w.copy(W).sub(E).normalize(); h.crossVectors(b, s).normalize(); aN.crossVectors(h, w);
    short = Math.abs(want - d); bend = Math.acos(clamp((d * d - k1) / k2, -1, 1)) / RAD;
  }
  //: The hand's joints (rad) for its fingers along ``fw`` and its thumb's side toward ``aw``, the arm
  //: as reach() has it: [the forearm's turn, the bend to the palm, the bend to the thumb] into ``out``.
  function turnsOf(rest, fw, aw, out) {
    const R = rest.side === "R";
    f.copy(fw).normalize(); a.copy(aw).addScaledVector(f, -aw.dot(f)).normalize();
    if (R) n.crossVectors(a, f); else n.crossVectors(f, a);
    q.setFromUnitVectors(f, w); t.copy(a).applyQuaternion(q);
    let fx = Math.asin(clamp(-w.dot(n), -1, 1));
    if (w.dot(f) < 0) fx = (fx < 0 ? -1 : 1) * (Math.PI - Math.abs(fx));
    out[0] = Math.atan2(h.dot(t), aN.dot(t)) * (R ? 1 : -1); out[1] = fx; out[2] = Math.asin(clamp(-w.dot(a), -1, 1));
    return out;
  }
  const J3 = [0, 0, 0];
  //: Arm ``rest`` to the wrist at ``to`` (world), the fingers along ``fw``, the thumb's side toward
  //: ``aw``, the elbow swung out by ``swivel``. ``ease`` (0..1): how far from the clip's own arm.
  function set(rest, to, fw, aw, swivel, ease = 1) {
    reach(rest, to, swivel);
    return laid(rest, turnsOf(rest, fw, aw, J3), ease);
  }
  //: The arm laid as reach() has it, its hand by ``J`` (rad), each joint stopped at its limit.
  function laid(rest, J, ease = 1) {
    const { B, side } = rest, R = side === "R";
    if (ease < 1) { rest.clip[0].copy(B.upper.quaternion); rest.clip[1].copy(B.fore.quaternion); rest.clip[2].copy(B.hand.quaternion); }
    const tw = clamp(J[0], -HOLD.twist * RAD, HOLD.twist * RAD), fx = clamp(J[1], -HOLD.ext * RAD, HOLD.flex * RAD), dv = clamp(J[2], -HOLD.ulnar * RAD, HOLD.radial * RAD);
    joints.twist = tw / RAD; joints.flex = fx / RAD; joints.dev = dv / RAD; joints.short = short; joints.elbow = bend;
    joints.held = Math.max(Math.abs(tw - J[0]), Math.abs(fx - J[1]), Math.abs(dv - J[2])) / RAD;
    // The forearm turned by half of it; the hand by all of it, then bent.
    const sg = R ? 1 : -1;
    h2.copy(h).multiplyScalar(Math.cos(tw * 0.5)).addScaledVector(aN, -Math.sin(tw * 0.5) * sg);
    lay(B.upper, rest.qU, u, h); lay(B.fore, rest.qF, w, h2);
    a.copy(aN).multiplyScalar(Math.cos(tw)).addScaledVector(h, Math.sin(tw) * sg);   // the thumb's side, the wrist straight
    if (R) n.crossVectors(a, w); else n.crossVectors(w, a);
    bent(fx, dv);
    lay(B.hand, rest.qH, f, a);
    if (ease < 1) { B.upper.quaternion.slerpQuaternions(rest.clip[0], B.upper.quaternion, ease); B.fore.quaternion.slerpQuaternions(rest.clip[1], B.fore.quaternion, ease); B.hand.quaternion.slerpQuaternions(rest.clip[2], B.hand.quaternion, ease); }
    B.upper.updateWorldMatrix(false, true);
    return joints;
  }
  //: Arm ``rest`` to a thin handle (a fork, chopsticks) at ``p`` (world) running along ``d``, held as a
  //: pen is: its end out past the finger ends on the palm's side, its tail over the web of the thumb. Which way round it the hand comes is the hand's own
  //: choice, the one easiest for the arm: told it (palm down, whatever way the fork pointed), a fork at
  //: the mouth asked for a hand folded back on its own arm. ``was``: the turn it had (rad; it is kept to
  //: unless another is a good deal easier), given back.
  const ROD = Object.freeze({ way: Object.freeze([0.7, 0.62, -0.35]), f: 0.1, n: 0.045, a: 0.018, ways: 24 });   // (along f, n, a)
  const [rodF, rodN, rodA] = (() => {
    // The hand's f, n and a in a frame whose first axis is the handle.
    const d = V.norm(ROD.way), x = V.norm(V.sub([0, 0, 1], V.mul(d, d[2]))), y = V.cross(d, x);
    return [0, 1, 2].map((k) => [d[k], x[k], y[k]]);
  })();
  const rD = V3(), rX = V3(), rY = V3(), rF = V3(), rA = V3(), rN = V3(), rW = V3();
  function rodHand(rest, p, phi) {
    const c = Math.cos(phi), k = Math.sin(phi), hand = rest.side === "R" ? 1 : -1;   // (a left hand: its mirror image)
    const put = (o, r) => o.copy(rD).multiplyScalar(r[0]).addScaledVector(rX, r[1] * c - hand * r[2] * k).addScaledVector(rY, r[1] * k + hand * r[2] * c);
    put(rF, rodF); put(rA, rodA); put(rN, rodN);
    rW.copy(p).addScaledVector(rF, -ROD.f).addScaledVector(rN, -ROD.n).addScaledVector(rA, -ROD.a);
  }
  function onRod(rest, p, d, swivel, was = null, dt = 0) {
    rD.copy(d).normalize(); rX.set(0, 1, 0).addScaledVector(rD, -rD.y);
    if (rX.lengthSq() < 1e-4) rX.set(1, 0, 0).addScaledVector(rD, -rD.x);
    rX.normalize(); rY.crossVectors(rD, rX);
    let best = 0, least = Infinity;
    for (let i = 0; i < ROD.ways; i += 1) {
      const phi = (i / ROD.ways) * 2 * Math.PI;
      rodHand(rest, p, phi); reach(rest, rW, swivel); turnsOf(rest, rF, rA, J3);
      const over = (v, lo, hi) => Math.max(0, v - hi * RAD, -lo * RAD - v), o = over(J3[0], HOLD.twist, HOLD.twist) + over(J3[1], HOLD.ext, HOLD.flex) + over(J3[2], HOLD.ulnar, HOLD.radial);
      const far = was === null ? 0 : Math.abs(Math.atan2(Math.sin(phi - was), Math.cos(phi - was)));
      const cost = (J3[0] / 1.2) ** 2 + (J3[1] / 0.8) ** 2 + (J3[2] / 0.4) ** 2 + 40 * o + 200 * short + 0.35 * far * far;
      if (cost < least) { least = cost; best = phi; }
    }
    // (Turned to it, not jumped.)
    if (was !== null) best = was + Math.atan2(Math.sin(best - was), Math.cos(best - was)) * (1 - Math.exp(-dt / 0.08));
    rodHand(rest, p, best); reach(rest, rW, swivel); laid(rest, turnsOf(rest, rF, rA, J3));
    return best;
  }
  //: Where the hand of ``rest`` as it now stands has a handle held so (world), into ``out``.
  function rodAt(rest, out) {
    handFrame(rest, W, f, a);
    if (rest.side === "R") n.crossVectors(a, f); else n.crossVectors(f, a);
    return out.copy(W).addScaledVector(f, ROD.f).addScaledVector(n, ROD.n).addScaledVector(a, ROD.a);
  }
  const JA = [0, 0, 0], JB = [0, 0, 0];
  //: The arm ``k`` of the way from one hold to another, by its joints (so what lies between is as
  //: easy for it as the two ends): each { to, f, a, swivel }.
  function between(rest, A, Z, k, ease = 1) {
    reach(rest, A.to, A.swivel); turnsOf(rest, A.f, A.a, JA);
    reach(rest, Z.to, Z.swivel); turnsOf(rest, Z.f, Z.a, JB);
    for (let i = 0; i < 3; i += 1) JA[i] += (JB[i] - JA[i]) * k;
    tm.lerpVectors(A.to, Z.to, k); reach(rest, tm, A.swivel + (Z.swivel - A.swivel) * k);
    return laid(rest, JA, ease);
  }
  //: The wrist of an arm a clip has posed, brought back to its limits where the clip bends it past
  //: them (the forearm left as it is). Returns how far it was past them (deg).
  function easeWrist(rest) {
    const { B, side } = rest, R = side === "R";
    E.setFromMatrixPosition(B.fore.matrixWorld); w.setFromMatrixPosition(B.hand.matrixWorld).sub(E).normalize();
    handFrame(rest, W, f, a);
    if (R) n.crossVectors(a, f); else n.crossVectors(f, a);
    let fx = Math.asin(clamp(-w.dot(n), -1, 1)), dv = Math.asin(clamp(-w.dot(a), -1, 1));
    if (w.dot(f) < 0) fx = (fx < 0 ? -1 : 1) * (Math.PI - Math.abs(fx));
    const fx1 = clamp(fx, -HOLD.ext * RAD, HOLD.flex * RAD), dv1 = clamp(dv, -HOLD.ulnar * RAD, HOLD.radial * RAD), by = Math.max(Math.abs(fx - fx1), Math.abs(dv - dv1)) / RAD;
    if (by < 0.5) return 0;
    q.setFromUnitVectors(f, w); a.applyQuaternion(q);
    if (R) n.crossVectors(a, w); else n.crossVectors(w, a);
    bent(fx1, dv1); lay(B.hand, rest.qH, f, a); B.hand.updateWorldMatrix(false, true);
    return by;
  }
  //: The hand's ``f`` and ``a`` from a wrist held straight (``w``, ``a``, ``n``) bent by ``fx``, ``dv``.
  function bent(fx, dv) {
    const sf = Math.sin(fx), sd = Math.sin(dv), st = Math.min(0.999, Math.hypot(sf, sd));
    f.copy(w).multiplyScalar(Math.sqrt(1 - st * st)).addScaledVector(n, sf).addScaledVector(a, sd).normalize();
    q.setFromUnitVectors(w, f); a.applyQuaternion(q);
  }
  //: The hand's own frame as it stands: the wrist, the fingers' way, the thumb's side (world).
  function handFrame(rest, at, fw, aw) { rest.B.hand.getWorldQuaternion(q); at.setFromMatrixPosition(rest.B.hand.matrixWorld); fw.copy(rest.f).applyQuaternion(q); aw.copy(rest.a).applyQuaternion(q); }
  return { restOf, set, onRod, rodAt, between, handFrame, easeWrist, joints };
}

//: The directions of a wrap's fifteen finger bones, as shares of the hand's own (f, n, a): what
//: grip-solve.mjs handParts lays out, without the hand's place.
export function wrapDirections(H, w) {
  const out = new Float32Array(45), g = w.g;
  for (let k = 0; k < 4; k += 1) { let th = 0; for (let j = 0; j < 3; j += 1) { th += g[k][j]; out[(k * 3 + j) * 3] = Math.cos(th); out[(k * 3 + j) * 3 + 1] = Math.sin(th); } }
  const d0 = V.norm([0.75, 0.12, 0.62]), dOpp = V.norm([0.35 - (g.lean || 0), 0.85, 0.1]);   // (f, n, a)
  const k0 = clamp(g[4][0] / H.thumb_max[0], -0.3, 1);
  const d1 = V.norm(V.add(V.mul(d0, 1 - k0), V.mul(dOpp, k0)));
  const ev = [1, -0.6 + THUMB_ROUND * (g.lean || 0), 0], e1 = V.norm(V.sub(ev, V.mul(d1, V.dot(ev, d1))));
  let th = 0;
  for (let j = 0; j < 3; j += 1) {
    if (j) th += g[4][j];
    const c = Math.cos(th), s = Math.sin(th);
    for (let i = 0; i < 3; i += 1) out[(12 + j) * 3 + i] = d1[i] * c + e1[i] * s;
  }
  return out;
}

// ---- carrying ------------------------------------------------------------------------------------

//: How much of the walking clip's own arm swing a carrying arm keeps, by where it carries.
const SWING = Object.freeze({ side: 0.45, front: 0.1, both: 0 });
//: How long the arm takes to come from the clip to the carry, and back from an action (s).
const EASE_S = 0.28;

//: What carries things on the walker's figure. ``ctx``: the page's (avatar, standY); ``H``: the hand
//: of rules.json; ``figure()``: the figure drawn; ``ownHand``: fingers solved again for the figure's
//: own hand (null: when it has a skin). One thing at a time a carrier.
export function createCarrier({ THREE, ctx, H, figure, ownHand = null }) {
  const V3 = () => new THREE.Vector3(), Q4 = () => new THREE.Quaternion();
  const arms = createArms(THREE, () => ctx.avatar), jolt = createJolt(), feel = { swing: 0, mean: null };
  const S = V3(), S2 = V3(), P = V3(), W = V3(), f = V3(), a = V3(), n = V3(), t = V3(), tA = V3(), tB = V3(), X = V3(), qB = Q4(), qO = Q4(), qI = Q4(), q1 = Q4(), q2 = Q4(), q3 = Q4(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
  const hands = new WeakMap(), digits = new WeakMap();
  const joints = { R: null, L: null };

  function handFor(fig, side) {
    let r = hands.get(fig); if (!r) hands.set(fig, r = {});
    if (r[side] === undefined) { const rest = arms.restOf(fig, side); r[side] = rest && (ownHand ?? rest.skinned) ? handOf(THREE, fig, side, rest, H) : null; }
    return r[side];
  }
  //: The arms as solveCarry wants them: the shoulders as they stand, within a person's proportions
  //: (taken up crouched or in a stride, a thing is still carried where a standing arm would have it).
  function armsNow(fig) {
    const out = {}, r = arms.restOf(fig, "R"), l = arms.restOf(fig, "L");
    if (!r || !l) return null;
    const L = (r.l1 + r.l2 + l.l1 + l.l2) / 2, av = ctx.avatar;
    r.B.upper.getWorldPosition(S); l.B.upper.getWorldPosition(S2);
    const wide = clamp(S.distanceTo(S2) / 2, 0.28 * L, 0.42 * L), tall = clamp((S.y + S2.y) / 2 - (av.position.y - (ctx.standY || 0)), 2.55 * L, 2.85 * L);
    for (const [side, q, sx] of [["R", r, -1], ["L", l, 1]]) out[side] = { S: [sx * wide, tall, 0], l1: q.l1, l2: q.l2 };
    return out;
  }

  //: Take ``thing`` up: { facts, plan, wraps (the passive hands'), shape }. Returns the state to pose
  //: it by: the wraps (closed by this figure's own hand where it can be), the fingers, the carry.
  function take({ facts, plan, wraps, shape, was = null }) {
    const fig = figure(), arm = armsNow(fig);
    if (!arm) return null;
    const own = fit(facts, shape, plan.passive.hands, wraps), kind = carryKind(facts, plan), h0 = plan.passive.hands[0];
    let c;
    if (plan.passive.at && plan.movement === "push") {
      // (Pushed along: where the plan has it.)
      const M = V.mul(V.add(arm.R.S, arm.L.S), 0.5);
      c = { hands: own.map((w) => w.side), anchor: "both", at: V.sub(plan.passive.at, M), turn: plan.passive.turn, swivel: { R: 0.35, L: 0.35 }, bar: null, zone: "both" };
    } else {
      const handle = kind.hangs ? facts.handles.find((x) => x.at && x.kind === h0.handle) || { at: h0.at, along: 0 } : null;
      c = solveCarry({ arm, kind, turn: plan.passive.turn, wraps: own, shape, bar: handle ? { at: handle.at, axis: [0, 1, 2].map((k) => (k === handle.along ? 1 : 0)) } : null,
        at: wraps.length > 1 && plan.passive.attitude === "level" ? plan.passive.at : null });
    }
    if (c.bar) { const w = own[0], r = c.bar.spin; own[0] = { ...w, f: spin(w.f, c.bar.axis, r), wrist: V.add(c.bar.at, spin(V.sub(w.wrist, c.bar.at), c.bar.axis, r)) }; own[0].n = w.side === "R" ? V.cross(own[0].a, own[0].f) : V.cross(own[0].f, own[0].a); }
    jolt.weigh(facts.kg);
    // (A ladder, a sheet pallet: no way to hold it so that a wrist can. It stays as it lies, and the
    // hands go to it as far as they turn.)
    const loose = Object.values(c.joints || {}).some((J) => J.flex > LIMITS.flex + 5 || J.flex < -LIMITS.ext - 5 || J.dev > LIMITS.radial + 5 || J.dev < -LIMITS.ulnar - 5 || Math.abs(J.twist) > LIMITS.twist + 5 || J.short > 0.03);
    return { loose, fig, facts, shape, carry: c, wraps: own, dirs: own.map((w) => wrapDirections(H, w)), at: new THREE.Vector3(...c.at), turn: new THREE.Quaternion(...c.turn), bar: c.bar ? new THREE.Vector3(...c.bar.at) : null, k: was?.k ?? 0 };
  }
  //: The hands ``hands`` (grip.mjs placements) closed on ``shape`` by this figure's own fingers;
  //: ``wraps`` where that finds no better hold.
  function fit(facts, shape, places, wraps) {
    const fig = figure();
    return places.map((p, i) => {
      const own = handFor(fig, p.side);
      if (!own) return wraps[i];
      const w = solveWrap(shape, p, own);
      return wrapHolds(w) || !wraps[i] ? w : wraps[i];
    });
  }

  // ---- the fingers --------------------------------------------------------------------------------
  function digitsOf(hand, side, fig) {
    let d = digits.get(hand);
    if (d) return d;
    const N = side === "R" ? "Right" : "Left", find = (x) => fig.getObjectByName(`mixamorig${N}Hand${x}`) || fig.getObjectByName(`${N}Hand${x}`) || null;
    // Each bone and the way it runs in its own frame: to the next joint, or (a rig with no tip) on
    // the way the one before it runs.
    d = DIGITS.map((name) => { const b = [1, 2, 3, 4].map((j) => find(`${name}${j}`)); return [0, 1, 2].map((j) => (b[j] ? { bone: b[j], way: (b[j + 1] || b[j]).position.clone().normalize() } : null)); });
    digits.set(hand, d);
    return d;
  }
  //: Lay the finger bones of ``rest``'s hand along a wrap's directions.
  function fingers(rest, fig, dirs) {
    arms.handFrame(rest, W, f, a);
    if (rest.side === "R") n.crossVectors(a, f); else n.crossVectors(f, a);
    const D = digitsOf(rest.B.hand, rest.side, fig);
    for (let k = 0; k < 5; k += 1) for (let j = 0; j < 3; j += 1) {
      const b = D[k][j]; if (!b) continue;
      const i = (k * 3 + j) * 3;
      tA.set(0, 0, 0).addScaledVector(f, dirs[i]).addScaledVector(n, dirs[i + 1]).addScaledVector(a, dirs[i + 2]).normalize();
      b.bone.updateWorldMatrix(false, false);
      b.bone.getWorldQuaternion(q3); tB.copy(b.way).applyQuaternion(q3);
      q1.setFromUnitVectors(tB, tA).multiply(q3);
      b.bone.parent.getWorldQuaternion(q2); b.bone.quaternion.copy(q2.invert().multiply(q1));
      b.bone.updateWorldMatrix(false, false);
    }
    rest.B.hand.updateWorldMatrix(false, true);
  }

  // ---- where things are ---------------------------------------------------------------------------
  //: ``obj`` at ``p``, turned ``q``, in the world, whatever it hangs from.
  function setWorld(obj, p, q) {
    const par = obj.parent;
    if (!par || par.isScene) { obj.position.copy(p); obj.quaternion.copy(q); obj.updateMatrixWorld(true); return; }
    par.updateWorldMatrix(true, false);
    obj.position.copy(p); par.worldToLocal(obj.position);
    par.getWorldQuaternion(q1); obj.quaternion.copy(q1.invert().multiply(q));
    par.getWorldScale(X); obj.scale.setScalar(1 / (X.x || 1));
    obj.updateMatrixWorld(true);
  }
  //: ``obj`` where the hand of ``rest`` has it by wrap ``w``; hung by ``bar`` (its own frame) it turns
  //: about it to ``level``, its turn in the world as it hangs.
  function fromHand(obj, rest, w, bar = null, level = null) {
    arms.handFrame(rest, W, f, a);
    m1.makeBasis(f, a, n.crossVectors(f, a));
    tA.fromArray(w.f); tB.fromArray(w.a); m2.makeBasis(tA, tB, X.crossVectors(tA, tB));
    qO.setFromRotationMatrix(m1.multiply(m2.transpose()));
    if (bar) { t.copy(bar).sub(tA.fromArray(w.wrist)).applyQuaternion(qO).add(W); qO.copy(level); P.copy(t).sub(tA.copy(bar).applyQuaternion(qO)); }
    else P.copy(W).sub(tA.fromArray(w.wrist).applyQuaternion(qO));
    setWorld(obj, P, qO);
  }
  //: Arm ``rest`` brought to ``obj`` (where it now is) by wrap ``w``.
  function toThing(obj, rest, fig, w, dirs, swivel, ease = 1) {
    obj.getWorldQuaternion(q3); obj.getWorldPosition(P);
    W.fromArray(w.wrist).applyQuaternion(q3).add(P); tA.fromArray(w.f).applyQuaternion(q3); tB.fromArray(w.a).applyQuaternion(q3);
    const J = arms.set(rest, W, tA, tB, swivel, ease);
    if (dirs) fingers(rest, fig, dirs);
    return J;
  }

  //: Each frame, after the clip: what ``st`` (take's) has hold of carried. ``goal``: { k (0..1), p, q
  //: (the thing's place in the world), swivel: {R, L} } -- as far as k from the carry to there (a bite
  //: at the lips, a drill held out), by ``wraps`` / ``dirs`` when it is another grip than the carry's.
  function pose(obj, st, dt, { goal = null, wraps = null, dirs = null } = {}) {
    const fig = st.fig, C = st.carry, main = wraps || st.wraps, md = dirs || st.dirs, first = main[0].side;
    const r0 = arms.restOf(fig, first), rR = arms.restOf(fig, "R"), rL = arms.restOf(fig, "L");
    if (!r0) return false;
    ctx.avatar.updateMatrixWorld(true);
    ctx.avatar.getWorldQuaternion(qB); qI.copy(qB).invert();
    // The clip's own arm swing: how far its hand is before or behind where it has been of late.
    const side = C.anchor === "both" ? null : C.anchor, rA = side ? arms.restOf(fig, side) : null;
    if (side) {
      rA.B.upper.getWorldPosition(S); rA.B.hand.getWorldPosition(t); t.sub(S).applyQuaternion(qI);
      const z = clamp(t.z / (rA.l1 + rA.l2), -0.9, 0.9);
      if (feel.mean === null) feel.mean = z;
      feel.mean += (z - feel.mean) * (1 - Math.exp(-dt / 0.7));
      const want = (z - feel.mean) * SWING[C.zone];
      feel.swing += (want - feel.swing) * (1 - Math.exp(-dt / 0.05));
    } else { rR.B.upper.getWorldPosition(S); rL.B.upper.getWorldPosition(S2); S.add(S2).multiplyScalar(0.5); feel.swing = 0; }
    const d = jolt.step(dt, S.x, S.y, S.z), sw = -feel.swing;
    // The thing as carried: from the shoulder, swung about it, and behind it by its lag.
    q2.set(Math.sin(sw / 2), 0, 0, Math.cos(sw / 2));
    P.copy(st.at).applyQuaternion(q2).applyQuaternion(qB).add(S);
    P.x += d[0]; P.y += d[1]; P.z += d[2];
    qO.copy(qB).multiply(q2).multiply(st.turn);
    const k = goal ? goal.k : 0;
    const w0 = main[0], one = main.length === 1 && k > 0 && k < 1;
    if (one) {
      // (One hand: by its joints. Two, or all the way there: by the thing's own place.)
      H0.to.fromArray(w0.wrist).applyQuaternion(qO).add(P); H0.f.fromArray(w0.f).applyQuaternion(qO); H0.a.fromArray(w0.a).applyQuaternion(qO); H0.swivel = C.swivel[first] ?? 0.3;
      H1.to.fromArray(w0.wrist).applyQuaternion(goal.q).add(goal.p); H1.f.fromArray(w0.f).applyQuaternion(goal.q); H1.a.fromArray(w0.a).applyQuaternion(goal.q); H1.swivel = goal.swivel?.[first] ?? H0.swivel;
    } else if (k > 0) { P.lerp(goal.p, k); qO.slerp(goal.q, k); }
    st.k = Math.min(1, st.k + dt / EASE_S);
    const ease = st.k * st.k * (3 - 2 * st.k), sv = (s) => (C.swivel[s] ?? 0.3) + ((goal?.swivel?.[s] ?? C.swivel[s] ?? 0.3) - (C.swivel[s] ?? 0.3)) * k;
    setWorld(obj, P, qO);
    joints.R = joints.L = null;
    const J = one ? arms.between(r0, H0, H1, k, ease) : toThing(obj, r0, fig, w0, md[0], sv(first), ease);
    if (one) fingers(r0, fig, md[0]);
    joints[first] = J;
    // Then the thing from the hand, so that it is where the hand is whatever the arm could do.
    if (st.bar && k <= 0) {
      // (Hung: it swings a little on its own handle, and stays hanging.)
      t.set(d[0], 0, d[2]).applyQuaternion(qI);
      const lag = clamp(t.z * 3 - feel.swing * 0.35, -0.3, 0.3);
      q2.set(Math.sin(lag / 2), 0, 0, Math.cos(lag / 2)); q3.copy(qB).multiply(q2).multiply(st.turn);
      qO.copy(q3); level.copy(qO);
      fromHand(obj, r0, main[0], st.bar, level);
    } else if (!st.loose || wraps || one) fromHand(obj, r0, main[0]);
    for (let i = 1; i < main.length; i += 1) toThing(obj, arms.restOf(fig, main[i].side), fig, main[i], md[i], sv(main[i].side), ease);
    return true;
  }
  const level = Q4(), H0 = { to: V3(), f: V3(), a: V3(), swivel: 0 }, H1 = { to: V3(), f: V3(), a: V3(), swivel: 0 };
  //: The hand where something else has it (a swing's clip): the thing goes with it, by ``wraps``.
  function led(obj, st, wraps, dirs) {
    const fig = st.fig, r0 = arms.restOf(fig, wraps[0].side);
    if (!r0) return false;
    r0.B.hand.updateWorldMatrix(true, true);
    fromHand(obj, r0, wraps[0]); fingers(r0, fig, dirs[0]);
    if (wraps[1]) toThing(obj, arms.restOf(fig, wraps[1].side), fig, wraps[1], dirs[1], 0.35);
    st.k = 0; feel.mean = null; feel.swing = 0; jolt.reset();
    return true;
  }
  return { take, fit, pose, led, fingers, toThing, setWorld, arms, armsNow, jolt, joints, reset() { jolt.reset(); feel.mean = null; feel.swing = 0; } };
}
