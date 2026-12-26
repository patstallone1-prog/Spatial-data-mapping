// The ball: a rigid size 7, with spin, against the ground, the ring, the board, the pole and the
// fence, 240 steps a second (docs/180). Everything it does after it leaves a hand is worked out here
// and nowhere else: whether a shot went in is read off its path. Pure; metres and seconds, in the
// court's own frame (x along it, y up, z across; court.mjs).

export const BALL_R = 0.12, G = 9.81, STEP = 1 / 240;
export const RIM_Y = 3.05, RIM_R = 0.2286, RIM_TUBE = 0.012, NET_LEN = 0.42;
//: How lively each thing it meets is (a 1.8 m drop comes back 1.2 m from acrylic on asphalt) and how
//: much it grips. ``e`` falls away below a slow knock, so it settles instead of buzzing.
export const SURFACES = {
  ground: { e: 0.805, mu: 0.75 }, board: { e: 0.68, mu: 0.45 }, rim: { e: 0.58, mu: 0.45 },
  pole: { e: 0.5, mu: 0.4 }, fence: { e: 0.28, mu: 0.5 }, body: { e: 0.32, mu: 0.6 },
};
const SHELL = 2 / 3;               // (a hollow ball's inertia, in m r^2)
const ROLL = 0.28;                 // (m/s^2 lost rolling)

export function makeBall(x = 0, y = BALL_R, z = 0) {
  return { p: [x, y, z], v: [0, 0, 0], w: [0, 0, 0], q: [0, 0, 0, 1], acc: 0, rest: false, through: 0, inNet: null };
}
export const copyBall = (b) => ({ p: [...b.p], v: [...b.v], w: [...b.w], q: [...b.q], acc: 0, rest: false, through: 0, inNet: null });

//: The knock of the ball against a still surface with normal ``n`` (into the ball), ``deep`` in it.
function knock(b, nx, ny, nz, deep, S, on, kind) {
  const p = b.p, v = b.v, w = b.w;
  p[0] += nx * deep; p[1] += ny * deep; p[2] += nz * deep;
  // The touching point's speed: the middle's, and the spin's about it (r = -n R).
  const rx = -nx * BALL_R, ry = -ny * BALL_R, rz = -nz * BALL_R;
  const cx = v[0] + w[1] * rz - w[2] * ry, cy = v[1] + w[2] * rx - w[0] * rz, cz = v[2] + w[0] * ry - w[1] * rx;
  const vn = cx * nx + cy * ny + cz * nz;
  if (vn >= 0) return 0;
  const hit = -vn, e = hit < 0.35 ? 0 : S.e * Math.min(1, (hit - 0.35) / 0.9 + 0.35);
  const jn = (1 + e) * hit;
  let tx = cx - vn * nx, ty = cy - vn * ny, tz = cz - vn * nz;
  const slip = Math.hypot(tx, ty, tz);
  if (slip > 1e-6) {
    tx /= slip; ty /= slip; tz /= slip;
    const jt = Math.min(S.mu * jn, slip / (1 + 1 / SHELL));
    v[0] -= tx * jt; v[1] -= ty * jt; v[2] -= tz * jt;
    const k = jt / (SHELL * BALL_R * BALL_R);
    w[0] -= (ry * tz - rz * ty) * k; w[1] -= (rz * tx - rx * tz) * k; w[2] -= (rx * ty - ry * tx) * k;
  }
  v[0] += nx * jn; v[1] += ny * jn; v[2] += nz * jn;
  if (on && hit > 0.35) on(kind, hit, p);
  return hit;
}

//: One step. ``env``: court.mjs envOf ({hoops, box}). ``on(kind, speed, p, hoop)`` hears what it met.
export function stepBall(b, env, on = null, dt = STEP) {
  const p = b.p, v = b.v, w = b.w;
  v[1] -= G * dt;
  const y0 = p[1], x0 = p[0], z0 = p[2];
  p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
  for (let i = 0; i < env.hoops.length; i += 1) {
    const h = env.hoops[i], dx = p[0] - h.x, dz = p[2] - h.z;
    if (dx * dx + dz * dz > 9) continue;
    // Down through the ring: over its plane last step, under it now, inside it.
    const flat = Math.hypot(dx, dz);
    if (y0 >= RIM_Y && p[1] < RIM_Y && v[1] < 0) {
      const t = (y0 - RIM_Y) / Math.max(1e-9, y0 - p[1]), cx = x0 + (p[0] - x0) * t - h.x, cz = z0 + (p[2] - z0) * t - h.z;
      if (Math.hypot(cx, cz) < RIM_R) b.inNet = { hoop: i, scored: false };
    }
    if (b.inNet && b.inNet.hoop === i) {
      if (p[1] > RIM_Y + 0.02 || flat > RIM_R + 0.05) b.inNet = null;                        // (in and out)
      else {
        // The net: it slows the ball and keeps it in, narrowing to a ball's width at the foot.
        const f = Math.min(1, Math.max(0, (RIM_Y - p[1]) / NET_LEN)), room = RIM_R - BALL_R - f * (RIM_R - BALL_R - 0.03);
        const drag = Math.exp(-dt * 7 * f);
        v[0] *= drag; v[2] *= drag; if (v[1] < -2.2) v[1] *= Math.exp(-dt * 3.2 * f);
        if (flat > room && flat > 1e-6) { const k = Math.min(1, dt * 40), nx = dx / flat, nz = dz / flat, out = v[0] * nx + v[2] * nz; if (out > 0) { v[0] -= nx * out * k * 2; v[2] -= nz * out * k * 2; } p[0] -= nx * (flat - room) * k; p[2] -= nz * (flat - room) * k; }
        if (!b.inNet.scored && p[1] < RIM_Y - BALL_R) { b.inNet.scored = true; b.through += 1; if (on) { on("net", Math.abs(v[1]), p, i); on("score", Math.abs(v[1]), p, i); } }
        if (p[1] < RIM_Y - NET_LEN - BALL_R) b.inNet = null;
      }
    }
    // The ring: the nearest point of its circle.
    if (Math.abs(p[1] - RIM_Y) < BALL_R + RIM_TUBE && flat > 1e-6) {
      const ax = h.x + (dx / flat) * RIM_R, az = h.z + (dz / flat) * RIM_R, ex = p[0] - ax, ey = p[1] - RIM_Y, ez = p[2] - az, d = Math.hypot(ex, ey, ez);
      if (d < BALL_R + RIM_TUBE && d > 1e-6) knock(b, ex / d, ey / d, ez / d, BALL_R + RIM_TUBE - d, SURFACES.rim, on, "rim");
    }
    // The board (a box) and the arm and pole behind it.
    const B = h.board, qx = Math.max(B.x0, Math.min(B.x1, p[0])), qy = Math.max(B.y0, Math.min(B.y1, p[1])), qz = Math.max(B.z0, Math.min(B.z1, p[2]));
    let ex = p[0] - qx, ey = p[1] - qy, ez = p[2] - qz, d = Math.hypot(ex, ey, ez);
    if (d < BALL_R) {
      if (d > 1e-6) knock(b, ex / d, ey / d, ez / d, BALL_R - d, SURFACES.board, on, "board");
      else { const s = v[0] * h.dir > 0 ? -h.dir : h.dir; knock(b, s, 0, 0, BALL_R + (s < 0 ? p[0] - B.x0 : B.x1 - p[0]), SURFACES.board, on, "board"); }
    }
    const P = h.pole; ex = p[0] - P.x; ez = p[2] - P.z; d = Math.hypot(ex, ez);
    if (p[1] < P.y1 && d < BALL_R + P.r && d > 1e-6) knock(b, ex / d, 0, ez / d, BALL_R + P.r - d, SURFACES.pole, on, "pole");
  }
  const X = env.box;
  if (X && p[1] < X.h) {
    if (p[0] < X.x0 + BALL_R) knock(b, 1, 0, 0, X.x0 + BALL_R - p[0], SURFACES.fence, on, "fence");
    else if (p[0] > X.x1 - BALL_R) knock(b, -1, 0, 0, p[0] - X.x1 + BALL_R, SURFACES.fence, on, "fence");
    if (p[2] < X.z0 + BALL_R) knock(b, 0, 0, 1, X.z0 + BALL_R - p[2], SURFACES.fence, on, "fence");
    else if (p[2] > X.z1 - BALL_R) knock(b, 0, 0, -1, p[2] - X.z1 + BALL_R, SURFACES.fence, on, "fence");
  }
  if (p[1] < BALL_R) {
    const give = b.give; b.give = 0;                                        // (a dribble's own bounce: bouncePush)
    const hit = knock(b, 0, 1, 0, BALL_R - p[1], give ? { e: give, mu: SURFACES.ground.mu } : SURFACES.ground, on, "ground");
    if (hit < 0.4) {
      v[1] = 0;
      const s = Math.hypot(v[0], v[2]);
      if (s > 0) { const k = Math.max(0, s - ROLL * dt) / s; v[0] *= k; v[2] *= k; w[0] = v[2] / BALL_R; w[2] = -v[0] / BALL_R; w[1] *= 0.995; }
    }
  }
}
//: The ball against somebody standing at (x, z) (a post ``r`` round and ``h`` high, moving at (vx, vz)):
//: true if it met them.
export function bumpBall(b, x, z, r, h, vx = 0, vz = 0) {
  const p = b.p, dx = p[0] - x, dz = p[2] - z, d = Math.hypot(dx, dz);
  if (p[1] > h || d > r + BALL_R || d < 1e-6) return false;
  const nx = dx / d, nz = dz / d; if ((b.v[0] - vx) * nx + (b.v[2] - vz) * nz >= 0) return false;
  b.v[0] -= vx; b.v[2] -= vz; knock(b, nx, 0, nz, 0, SURFACES.body, null, "body"); b.v[0] += vx; b.v[2] += vz;
  return true;
}
function turn(b, dt) {
  const [wx, wy, wz] = b.w, s = Math.hypot(wx, wy, wz);
  if (s < 1e-4) return;
  const a = (s * dt) / 2, k = Math.sin(a) / s, x = wx * k, y = wy * k, z = wz * k, c = Math.cos(a), [qx, qy, qz, qw] = b.q;
  const n = [c * qx + x * qw + y * qz - z * qy, c * qy + y * qw + z * qx - x * qz, c * qz + z * qw + x * qy - y * qx, c * qw - x * qx - y * qy - z * qz], l = Math.hypot(...n);
  for (let i = 0; i < 4; i += 1) b.q[i] = n[i] / l;
}
//: The ball ``dt`` seconds on, in whole steps (the rest kept), so a throw goes the way it was tried.
export function runBall(b, env, dt, on = null) {
  b.acc += dt;
  while (b.acc >= STEP) { stepBall(b, env, on); b.acc -= STEP; }
  turn(b, dt);
}

// ---- throws -----------------------------------------------------------------------------------------

//: The speed to throw from ``a`` at ``angle`` (up, radians) to pass through ``t``; null if it cannot.
export function speedFor(a, t, angle) {
  const d = Math.hypot(t[0] - a[0], t[2] - a[2]), h = t[1] - a[1], c = Math.cos(angle), den = 2 * c * c * (d * Math.tan(angle) - h);
  return den > 1e-6 ? Math.sqrt((G * d * d) / den) : null;
}
export function throwAt(a, t, angle, spin = 0) {
  const s = speedFor(a, t, angle);
  if (!s) return null;
  const d = Math.hypot(t[0] - a[0], t[2] - a[2]) || 1e-6, ux = (t[0] - a[0]) / d, uz = (t[2] - a[2]) / d, c = Math.cos(angle) * s;
  // (Backspin: the top of the ball coming back at the shooter.)
  return { v: [ux * c, Math.sin(angle) * s, uz * c], w: [-uz * spin, 0, ux * spin], speed: s, time: d / c };
}
//: How high a shot from ``d`` metres out, let go at ``y``, is thrown: the least work, and some arc.
export function shotAngle(d, y, arc = 0) {
  const least = Math.PI / 4 + Math.atan2(RIM_Y - y, d) / 2;
  return Math.min(1.36, least + 0.09 + arc + Math.max(0, 0.16 - d * 0.03));
}
//: A throw tried out: {scored, t, path (every 12th step), hits, last}.
export function tryThrow(p, th, env, { secs = 3.2, path = false, hoop = 0 } = {}) {
  const b = makeBall(...p), hits = []; b.v = [...th.v]; b.w = [...th.w];
  let scored = false, at = null; const pts = path ? [[...p]] : null;
  const n = Math.round(secs / STEP);
  for (let i = 0; i < n; i += 1) {
    stepBall(b, env, (k, s, q, h) => { if (k === "score") { if (h === hoop) { scored = true; at = i * STEP; } } else if (hits.length < 6) hits.push(k); });
    if (path && i % 12 === 11) pts.push([...b.p]);
    if (scored && !path) break;
    if (!path && b.p[1] < 1.2 && b.v[1] < 0) break;
  }
  return { scored, at, hits, pts, last: [...b.p] };
}
//: Where a ball in the air comes down to height ``y`` next, and when: {x, z, t}, or null.
export function landing(b, env, y = 2.1, secs = 3) {
  const c = copyBall(b); let up = c.p[1] > y;
  for (let i = 0; i < secs / STEP; i += 2) { stepBall(c, env); stepBall(c, env); if (c.p[1] > y) up = true; else if (up && c.v[1] < 0) return { x: c.p[0], z: c.p[2], t: i * STEP }; }
  return null;
}
//: The push down that brings a ball from ``y0`` to ``y1`` in ``T`` seconds with one bounce between:
//: {v (down, m/s), e} -- the bounce as the ground gives it where it can be, else a little off it.
export function bouncePush(T, y0, y1, e = SURFACES.ground.e) {
  const at = (v, k) => { const vi = Math.sqrt(v * v + 2 * G * Math.max(0, y0 - BALL_R)), s = T - (vi - v) / G; return s > 0 ? BALL_R + k * vi * s - (G * s * s) / 2 : -9; };
  for (const k of [e, e - 0.06, e + 0.05, e - 0.14]) {
    if (at(12, k) < y1 || at(0.05, k) > y1) continue;
    let lo = 0.05, hi = 12;
    for (let i = 0; i < 36; i += 1) { const m = (lo + hi) / 2; if (at(m, k) < y1) lo = m; else hi = m; }
    const vi = Math.sqrt(hi * hi + 2 * G * Math.max(0, y0 - BALL_R));
    return { v: hi, e: k, floor: (vi - hi) / G };
  }
  return null;
}
