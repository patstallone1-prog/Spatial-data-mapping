// Two cars meeting, and what each does next (the owner, 2026-12-01: "I really want these collisions
// to feel real and reactive to how the car strikes"): pushed the way the blow goes and turned about
// its middle by where it lands -- a blow square to the middle of a side shoves a car sideways, one
// near its end spins it, a glancing one along its flank drags it round and lets the other by -- and
// then each slides to a stop on its tyres, sideways much harder than along its wheels.
//
// Pure, and the look only: what the books keep is where each comes to rest (world.mjs
// npcCollision's ``at``, standWrecked); the page draws the slide there (view.mjs ``slides``).
// Momentum and the turn about the middle from one impulse at the point of contact, with a little
// restitution and the friction between the two bodies (Coulomb: they slide on each other or
// stick); the slide after from the tyres' grip, shared between going and turning. Not a rigid-body
// world (that is physics-ring.mjs's, near you): two bodies, one blow, closed form.
// tests/city_impact_motion.test.mjs.

//: ``e``: restitution of two car bodies (crumpling takes nearly all of it); ``mu_contact``: the
//: friction between them; tyres: ``mu_side`` sliding sideways (scrubbing), ``mu_roll`` along the
//: wheels with the brakes on or the driver gone (a crashed car's wheels are seldom free);
//: ``wheelbase`` as a share of the length; the most a slide may carry a car (m) and last (s).
export const MEET = Object.freeze({ e: 0.12, mu_contact: 0.35, mu_side: 0.8, mu_roll: 0.55, g: 9.81, wheelbase: 0.6, most_m: 9, most_s: 4, dt: 1 / 60 });

const fwdOf = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];
//: A body for the meeting: {x, z, yaw, v (m/s along its heading; < 0 backing), w (rad/s, + turning
//: to the left as yaw grows), m (kg), dims [width, height, length]}.
const bodyOf = (b) => ({ x: b.x, z: b.z, yaw: b.yaw || 0, v: b.v || 0, w: b.w || 0, m: b.m || 1500, dims: b.dims || [1.84, 1.45, 4.6] });

//: Where two car bodies touch: the striker's leading point taken to the nearest point of the
//: other's box. {x, z} the point, {nx, nz} the way the blow goes into ``b`` (the inward normal of
//: the face struck), ``face`` (front, rear, left, right of b), and where it lands across A's front
//: (``bias``, -1 its left .. 1 its right).
export function contactOf(a, b) {
  const A = bodyOf(a), B = bodyOf(b);
  const [fa, faz] = fwdOf(A.yaw), ra = [-faz, fa];
  // Into B's own frame: ``ahead`` along its front, ``side`` to its right.
  const [fb, fbz] = fwdOf(B.yaw), toB = (x, z) => { const dx = x - B.x, dz = z - B.z; return { a: dx * fb + dz * fbz, s: -dx * fbz + dz * fb }; };
  const hl = B.dims[2] / 2, hw = B.dims[0] / 2;
  // A's leading edge, the way it moves (its back when it is backing), as points across it: the
  // one nearest B (furthest into it) is where they meet.
  const dir = A.v < 0 ? -1 : 1;
  // (Of those as near as the nearest -- all of an edge pressed square into a side -- the middle of them.)
  const pts = [];
  for (let k = -6; k <= 6; k += 1) {
    const u = (k / 6) * (A.dims[0] / 2) * 0.92;
    const q = toB(A.x + fa * dir * A.dims[2] / 2 + ra[0] * u, A.z + faz * dir * A.dims[2] / 2 + ra[1] * u);
    const out = Math.hypot(Math.max(0, Math.abs(q.a) - hl), Math.max(0, Math.abs(q.s) - hw));
    pts.push({ q, score: out > 0 ? out : 0 });
  }
  const best = Math.min(...pts.map((x) => x.score)), near = pts.filter((x) => x.score <= best + 0.04);
  const p = { a: near.reduce((t, x) => t + x.q.a, 0) / near.length, s: near.reduce((t, x) => t + x.q.s, 0) / near.length };
  // The face it came in through: looking back along the way A moves relative to B, the side of
  // B's box it last crossed. (Neither moving: the face it is least far in through.)
  const vA = [fa * A.v, faz * A.v], vB = [fb * B.v, fbz * B.v], rel = [vA[0] - vB[0], vA[1] - vB[1]];
  const va = rel[0] * fb + rel[1] * fbz, vs = -rel[0] * fbz + rel[1] * fb;
  const ta = va > 1e-6 ? (p.a + hl) / va : va < -1e-6 ? (hl - p.a) / -va : Infinity;
  const ts = vs > 1e-6 ? (p.s + hw) / vs : vs < -1e-6 ? (hw - p.s) / -vs : Infinity;
  let face;
  if (ta === Infinity && ts === Infinity) { const dF = hl - p.a, dR = p.a + hl, dRt = hw - p.s, dL = p.s + hw, m = Math.min(dF, dR, dRt, dL); face = m === dF ? "front" : m === dR ? "rear" : m === dRt ? "right" : "left"; }
  else if (ta <= ts) face = va > 0 ? "rear" : "front";
  else face = vs > 0 ? "left" : "right";
  let a0 = Math.max(-hl, Math.min(hl, p.a)), s0 = Math.max(-hw, Math.min(hw, p.s));
  if (face === "front") a0 = hl; else if (face === "rear") a0 = -hl; else if (face === "right") s0 = hw; else s0 = -hw;
  const at = { x: B.x + fb * a0 - fbz * s0, z: B.z + fbz * a0 + fb * s0 };
  // The inward normal of that face, in the world.
  const inA = face === "front" ? -1 : face === "rear" ? 1 : 0, inS = face === "right" ? -1 : face === "left" ? 1 : 0;
  const nx = fb * inA - fbz * inS, nz = fbz * inA + fb * inS;
  const bias = Math.max(-1, Math.min(1, ((at.x - A.x) * ra[0] + (at.z - A.z) * ra[1]) / (A.dims[0] / 2)));
  return { x: at.x, z: at.z, nx, nz, face, bias, along: a0 / hl, across: s0 / hw };
}

//: The blow itself: each body's velocity and turn the moment after, from one impulse at the
//: contact (``c`` from contactOf). Returns { a: {vx, vz, w}, b: {vx, vz, w}, j (N s), closing (m/s:
//: the speed into the face), glancing (0 square on .. 1 along it) }.
export function blowOf(a, b, c, opt = {}) {
  const K = { ...MEET, ...opt }, A = bodyOf(a), B = bodyOf(b);
  const inertia = (q) => (q.m * (q.dims[0] ** 2 + q.dims[2] ** 2)) / 12;
  const vel = (q) => { const [fx, fz] = fwdOf(q.yaw); return [fx * q.v, fz * q.v]; };
  const [vax, vaz] = vel(A), [vbx, vbz] = vel(B);
  const rA = [c.x - A.x, c.z - A.z], rB = [c.x - B.x, c.z - B.z];
  // (A turn ``w`` about y: a point at r moves at w x r = (w r.z, -w r.x) with yaw growing to the left.)
  const pv = (vx, vz, w, r) => [vx + w * r[1], vz - w * r[0]];
  const [pax, paz] = pv(vax, vaz, A.w, rA), [pbx, pbz] = pv(vbx, vbz, B.w, rB);
  const rel = [pax - pbx, paz - pbz], n = [c.nx, c.nz], t = [-n[1], n[0]];
  const vn = rel[0] * n[0] + rel[1] * n[1], vt = rel[0] * t[0] + rel[1] * t[1];
  const IA = inertia(A), IB = inertia(B);
  // (The turn an impulse along u at r gives: (r x u) / I, r x u = r.z u.x - r.x u.z for this sense.)
  const cr = (r, u) => r[1] * u[0] - r[0] * u[1];
  const kn = 1 / A.m + 1 / B.m + cr(rA, n) ** 2 / IA + cr(rB, n) ** 2 / IB;
  const kt = 1 / A.m + 1 / B.m + cr(rA, t) ** 2 / IA + cr(rB, t) ** 2 / IB;
  const jn = vn > 0 ? ((1 + K.e) * vn) / kn : 0;
  // Along the face: what it takes to stop them sliding on each other, if friction can.
  let jt = vt / kt;
  if (Math.abs(jt) > K.mu_contact * jn) jt = Math.sign(jt) * K.mu_contact * jn;
  const J = [n[0] * jn + t[0] * jt, n[1] * jn + t[1] * jt];
  const after = (q, r, vx, vz, s) => ({ vx: vx - (s * J[0]) / q.m, vz: vz - (s * J[1]) / q.m, w: q.w - (s * cr(r, J)) / inertia(q) });
  const speed = Math.hypot(rel[0], rel[1]);
  return { a: after(A, rA, vax, vaz, 1), b: after(B, rB, vbx, vbz, -1), j: Math.hypot(J[0], J[1]), closing: Math.max(0, vn), glancing: speed > 0.01 ? Math.min(1, Math.abs(vt) / speed) : 0 };
}

//: A car sliding to a stop from (x, z, yaw) with velocity (vx, vz) and turn ``w``: its tyres scrub
//: it down -- sideways at ``mu_side``, along its wheels at ``mu_roll`` -- and the grip is shared
//: between the going and the turning by how much of each there is. Returns a sampled path:
//: { t: seconds to rest, at(s) -> {x, z, yaw}, end: {x, z, yaw}, moved (m), turned (rad) }.
//: ``stop(x, z)``: whether a place is solid (a wall, a building): the slide ends short of it.
export function slideOf(start, vel, dims = [1.84, 1.45, 4.6], opt = {}, stop = null) {
  const K = { ...MEET, ...opt };
  let x = start.x, z = start.z, yaw = start.yaw || 0, vx = vel.vx || 0, vz = vel.vz || 0, w = vel.w || 0;
  const k2 = (dims[0] ** 2 + dims[2] ** 2) / 12, arm = (K.wheelbase * dims[2]) / 2, k = Math.sqrt(k2);
  const pts = [[x, z, yaw]];
  let moved = 0, turned = 0, t = 0;
  for (let i = 0; i < K.most_s / K.dt; i += 1) {
    const sp = Math.hypot(vx, vz), spin = Math.abs(w) * k;
    if (sp < 0.05 && Math.abs(w) < 0.03) break;
    // The tyres' grip, by the way it is sliding: the share of it along the wheels at ``mu_roll``,
    // across them at ``mu_side``.
    const [fx, fz] = fwdOf(yaw), along = sp > 1e-6 ? Math.abs((vx * fx + vz * fz) / sp) : 0;
    const mu = K.mu_roll * along + K.mu_side * (1 - along);
    const share = sp + spin > 1e-6 ? sp / (sp + spin) : 1;
    const dv = mu * K.g * share * K.dt, dw = ((K.mu_side * K.g * arm) / k2) * (1 - share) * K.dt;
    const ns = Math.max(0, sp - dv);
    if (sp > 1e-6) { vx *= ns / sp; vz *= ns / sp; }
    w = Math.sign(w) * Math.max(0, Math.abs(w) - dw);
    // (Even turning alone, a little grip goes to the slide: it never spins on forever in place.)
    if (sp < 0.05) w = Math.sign(w) * Math.max(0, Math.abs(w) - 0.5 * K.dt);
    const nx = x + vx * K.dt, nz = z + vz * K.dt;
    if (stop && stop(nx, nz)) break;
    moved += Math.hypot(nx - x, nz - z); turned += w * K.dt;
    x = nx; z = nz; yaw += w * K.dt; t += K.dt;
    pts.push([x, z, yaw]);
    if (moved > K.most_m) break;
  }
  const end = { x, z, yaw };
  const at = (s) => {
    const f = Math.max(0, Math.min(pts.length - 1, s / K.dt)), i = Math.min(pts.length - 2, Math.floor(f)), u = f - i;
    if (pts.length < 2) return { x: pts[0][0], z: pts[0][1], yaw: pts[0][2] };
    const p = pts[i], q = pts[i + 1];
    return { x: p[0] + (q[0] - p[0]) * u, z: p[1] + (q[1] - p[1]) * u, yaw: p[2] + (q[2] - p[2]) * u };
  };
  // (Cut short at ``s`` seconds: stopped where it was then -- met by something it cannot go through.)
  const cut = (s) => {
    if (s >= t) return out;
    const n = Math.max(0, Math.min(pts.length - 1, Math.floor(s / K.dt + 1e-9)));
    let m = 0;
    for (let i = 1; i <= n; i += 1) m += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const e = { x: pts[n][0], z: pts[n][1], yaw: pts[n][2] }, tc = n * K.dt;
    return { t: tc, at: (u) => at(Math.min(u, tc)), end: e, moved: m, turned: e.yaw - pts[0][2], cut, stopped: true };
  };
  const out = { t, at, end, moved, turned, cut };
  return out;
}

//: Whether two cars' footprints (x, z, yaw, dims [w, h, l]) overlap, each shrunk by ``give`` m.
export function footprintsMeet(p, dp, q, dq, give = 0.05) {
  const box = (o, d) => { const [fx, fz] = fwdOf(o.yaw || 0); return { x: o.x, z: o.z, ax: [[fx, fz], [-fz, fx]], h: [d[2] / 2 - give, d[0] / 2 - give] }; };
  const A = box(p, dp), B = box(q, dq), dx = B.x - A.x, dz = B.z - A.z;
  for (const [ux, uz] of [...A.ax, ...B.ax]) {
    const r = (o) => Math.abs(o.ax[0][0] * ux + o.ax[0][1] * uz) * o.h[0] + Math.abs(o.ax[1][0] * ux + o.ax[1][1] * uz) * o.h[1];
    if (Math.abs(dx * ux + dz * uz) > r(A) + r(B)) return false;
  }
  return true;
}

//: A slide that goes on as ``next`` from ``t0`` seconds into ``first``.
function joined(first, t0, next) {
  const head = first.cut(t0);
  const out = { t: t0 + next.t, at: (u) => (u <= t0 ? first.at(u) : next.at(u - t0)), end: next.end, moved: head.moved + next.moved, turned: head.turned + next.turned,
    cut: (u) => (u <= t0 ? first.cut(u) : joined(first, t0, next.cut(u - t0))), met: true };
  return out;
}

//: Two cars meeting, start to rest: ``a`` struck ``b`` (each as for blowOf, with ``m`` and ``dims``).
//: { contact, blow, a: slide, b: slide } -- each slide's ``end`` is where that car stands after.
export function carsMeet(a, b, opt = {}, stop = null) {
  const c = contactOf(a, b), blow = blowOf(a, b, c, opt);
  let sa = slideOf(a, blow.a, a.dims, opt, stop), sb = slideOf(b, blow.b, b.dims, opt, stop);
  // Parted by the blow, they may meet again as they slide (a striker running on into the car it
  // shoved, a glancing one swinging round into it, a spun car's tail): where they do, the one
  // catching the other gives it what it has over it along the line between them (a second, dead
  // blow: they go on together, never through each other), and each slides on from there -- as
  // often as the one keeps running into the other. If they are not closing as they meet (only
  // turning into each other), they part as they are, or stop if they are going through.
  const K = { ...MEET, ...opt }, ma = a.m || 1500, mb = b.m || 1500;
  // (A hand's breadth of give: the bodies' corners are rounded, and a touch is not a meeting.)
  const meet = (t) => footprintsMeet(sa.at(t), a.dims, sb.at(t), b.dims, 0.12);
  const stateAt = (sl, t) => { const t0 = Math.max(0, t - K.dt), p = sl.at(t), q = sl.at(t0), h = t - t0 || K.dt; return { x: p.x, z: p.z, yaw: p.yaw, vx: (p.x - q.x) / h, vz: (p.z - q.z) / h, w: (p.yaw - q.yaw) / h }; };
  let from = 0, apart = !meet(0);
  for (let hit = 0; hit < 12; hit += 1) {
    let at = null;
    for (let t = from + K.dt, last = Math.max(sa.t, sb.t); t <= last; t += K.dt) {
      if (!meet(t)) { apart = true; continue; }
      // (Set down into each other, a moment's give: still in each other a quarter of a second on,
      // they are going through.)
      if (apart || t - from >= 0.25) { at = t; break; }
    }
    if (at === null) break;
    const back = Math.max(from, at - K.dt), A1 = stateAt(sa, back), B1 = stateAt(sb, back);
    const d = Math.hypot(B1.x - A1.x, B1.z - A1.z) || 1, nx = (B1.x - A1.x) / d, nz = (B1.z - A1.z) / d;
    const closing = (A1.vx - B1.vx) * nx + (A1.vz - B1.vz) * nz;
    // (Not closing -- only turned into each other -- they part as they are; if a quarter of a
    // second on they are deeper in, a tail swinging through the other, both stop where they met.)
    if (closing <= 0.05) {
      if (footprintsMeet(sa.at(at + 0.25), a.dims, sb.at(at + 0.25), b.dims, 0.05)) { sa = sa.cut(back); sb = sb.cut(back); from = 0; break; }
      from = at; apart = false; continue;
    }
    const jn = closing / (1 / ma + 1 / mb);
    sa = joined(sa, back, slideOf(A1, { vx: A1.vx - (jn / ma) * nx, vz: A1.vz - (jn / ma) * nz, w: A1.w }, a.dims, opt, stop));
    sb = joined(sb, back, slideOf(B1, { vx: B1.vx + (jn / mb) * nx, vz: B1.vz + (jn / mb) * nz, w: B1.w }, b.dims, opt, stop));
    from = back; apart = true;
  }
  // (Still into each other at rest, after all that: both stopped where they last met.)
  if (from > 0 && meet(Math.max(sa.t, sb.t))) { sa = sa.cut(from); sb = sb.cut(from); }
  return { contact: c, blow, a: sa, b: sb };
}
