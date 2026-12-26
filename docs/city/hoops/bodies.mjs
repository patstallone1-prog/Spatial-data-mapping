// Nobody through anybody (docs/180 section 5): how far two players as posed are into one another, limb by
// limb, which way gets them out of it, and an arm kept out of somebody else's chest or face. Each limb is a
// round bar between two joints. Nothing made a frame. Pure.

import { SIDE, limb } from "./motion.mjs";

//: [joint, joint, how thick (m, half)]. LOOSE: how far in before it matters (under 0: a little before they touch).
export const TRUNK = [[0, 12, 0.15], [12, 13, 0.105], [1, 2, 0.08], [5, 6, 0.08], [2, 3, 0.055], [6, 7, 0.055]];
export const ARMS = [[15, 16, 0.05], [19, 20, 0.05], [16, 17, 0.042], [20, 21, 0.042]];
const LOOSE = -0.035, R = { d: 0, nx: 0, nz: 0, s: 0, t: 0 };
const c01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

//: The nearest two bars come: ``R.d`` apart, the flat way from Q's to P's in nx, nz.
export function barGap(P, a, b, Q, c, d, dx = 0, dz = 0) {
  a *= 3; b *= 3; c *= 3; d *= 3;
  const px = P[a] + dx, py = P[a + 1], pz = P[a + 2] + dz, ux = P[b] + dx - px, uy = P[b + 1] - py, uz = P[b + 2] + dz - pz, vx = Q[d] - Q[c], vy = Q[d + 1] - Q[c + 1], vz = Q[d + 2] - Q[c + 2], wx = px - Q[c], wy = py - Q[c + 1], wz = pz - Q[c + 2];
  const A = ux * ux + uy * uy + uz * uz, E = vx * vx + vy * vy + vz * vz, F = vx * wx + vy * wy + vz * wz, C = ux * wx + uy * wy + uz * wz, B = ux * vx + uy * vy + uz * vz, D = A * E - B * B;
  let s = D > 1e-9 ? c01((B * F - C * E) / D) : 0, t = (B * s + F) / E; if (t < 0) { t = 0; s = c01(-C / A); } else if (t > 1) { t = 1; s = c01((B - C) / A); }
  const ex = wx + ux * s - vx * t, ey = wy + uy * s - vy * t, ez = wz + uz * s - vz * t; R.d = Math.sqrt(ex * ex + ey * ey + ez * ez); R.nx = ex; R.nz = ez; R.y = ey; R.s = s; R.t = t; return R;
}
//: The step (flat, m) that takes ``p`` clear of ``q``, in out[0..1]; returns how deep the deepest is.
export function clearOf(p, q, out) {
  const P = p.B.wp, Q = q.B.wp; let cx = p.B.x - q.B.x, cz = p.B.z - q.B.z, l = Math.hypot(cx, cz); if (l < 1e-3) { cx = p.n > q.n ? 1 : -1; cz = 0; l = 1; } cx /= l; cz /= l;
  let ox = 0, oz = 0, deep = 0;
  for (let turn = 0; turn < 3; turn += 1) {
    let most = 0, mx = 0, mz = 0;
    const look = (S, T, slack) => { for (const a of S) for (const b of T) {
      const r = a[2] + b[2] - slack; barGap(P, a[0], a[1], Q, b[0], b[1], ox, oz); if (R.d >= r) continue;
      // Flat, out along the line between the two, or between the bodies where that has no way to go.
      const g = Math.hypot(R.nx, R.nz), flat = Math.sqrt(Math.max(0, r * r - R.y * R.y)); let nx = cx, nz = cz, need = flat; if (g > 0.03 && R.nx * cx + R.nz * cz > 0) { nx = R.nx / g; nz = R.nz / g; need = flat - g; } if (need > most) { most = need; mx = nx * need; mz = nz * need; } } };
    look(TRUNK, TRUNK, LOOSE); look(ARMS, TRUNK, 0.03); look(TRUNK, ARMS, 0.03);
    if (!turn) deep = most; if (most < 1e-3) break; ox += mx; oz += mz;
  }
  out[0] = ox; out[1] = oz; return deep;
}
const S0 = [0, 0, 0];
//: Hand ``h`` of ``p`` moved out of the chests, heads and legs of ``others``: how far it has to go, in out.
export function handOut(p, h, others, out) {
  const S = SIDE[h], P = p.B.wp, i = S.hand * 3; out[0] = out[1] = out[2] = 0;
  for (const q of others) {
    if (q === p || Math.abs(q.B.x - p.B.x) + Math.abs(q.B.z - p.B.z) > 2.2) continue;
    for (const b of TRUNK) {
      barGap(P, S.fore, S.hand, q.B.wp, b[0], b[1]); const r = b[2] + 0.05; if (R.d >= r) continue; const g = Math.max(0.02, R.d), k = (r - R.d) / g / Math.max(0.35, R.s);
      if (Math.hypot(R.nx * k, R.y * k, R.nz * k) > Math.hypot(...out)) { out[0] = R.nx * k; out[1] = R.y * k; out[2] = R.nz * k; }
    }
  }
  const l = Math.hypot(...out); if (l > 0.3) for (let k = 0; k < 3; k += 1) out[k] *= 0.3 / l; void i; return out;
}
//: Both free hands of ``p`` kept out of the others, eased so an arm slides off a body and is not flicked.
export function keepHands(p, others, dt, held = 0) {
  p.away ||= [null, [0, 0, 0], [0, 0, 0]];
  for (const h of [1, 2]) {
    const A = p.away[h]; if (held & h) S0[0] = S0[1] = S0[2] = 0; else handOut(p, h, others, S0);
    const near = Math.hypot(...S0) > Math.hypot(...A), k = 1 - Math.exp(-dt * (near ? 26 : 9)); for (let i = 0; i < 3; i += 1) A[i] += (S0[i] - A[i]) * k;
    if (Math.hypot(...A) < 2e-3) continue; const S = SIDE[h], P = p.B.wp, i = S.hand * 3; limb(p.B, S.arm, S.fore, S.hand, P[i] + A[0], P[i + 1] + A[1], P[i + 2] + A[2]);
  }
}
//: The step (flat, m) that takes ``q`` off the ball at ``b``, in out[0..1]; how far in it is.
export function offBall(b, q, out, r0 = 0.13) {
  const Q = q.B.wp; let most = 0; out[0] = out[1] = 0;
  for (const s of TRUNK) {
    const a = s[0] * 3, e = s[1] * 3, r = s[2] + r0, ux = Q[e] - Q[a], uy = Q[e + 1] - Q[a + 1], uz = Q[e + 2] - Q[a + 2], t = c01(((b[0] - Q[a]) * ux + (b[1] - Q[a + 1]) * uy + (b[2] - Q[a + 2]) * uz) / (ux * ux + uy * uy + uz * uz));
    const x = Q[a] + ux * t - b[0], y = Q[a + 1] + uy * t - b[1], z = Q[a + 2] + uz * t - b[2], d = Math.sqrt(x * x + y * y + z * z); if (d >= r) continue;
    const g = Math.max(0.02, Math.hypot(x, z)), need = Math.sqrt(Math.max(0, r * r - y * y)) - g; if (need > most) { most = need; out[0] = (x / g) * need; out[1] = (z / g) * need; }
  }
  return most;
}
