// How a basketball player's body moves (docs/180 section 3). The captured frames (models/hoops/motion)
// are searched for the one that goes on best from where the body is to where the player is going, inside
// a tag, so somebody without the ball never dribbles; joins are inertialised, so no pose or speed
// jumps; planted feet are held to the floor. One-off moves play whole, bent a little to end where they
// must. Pure: arrays of numbers, no three.js. A pose is each joint's world turn from the canonical
// T-pose (facing +z), with the joints' places. Yaw 0 faces +z, forward is (sin yaw, cos yaw).

export const TAG = { NONE: 0, FREE: 1, GUARD: 2, HOLD: 3, DRIB_R: 4, DRIB_L: 5, X_RL: 6, X_LR: 7 };
export const J = Object.fromEntries(["Hips", "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase", "Spine", "Spine1", "Spine2", "Neck", "Head",
  "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand"].map((n, i) => [n, i]));
export const NJ = 22, PARENT = [-1, 0, 1, 2, 3, 0, 5, 6, 7, 0, 9, 10, 11, 12, 11, 14, 15, 16, 11, 18, 19, 20];
const MIRROR = [0, 5, 6, 7, 8, 1, 2, 3, 4, 9, 10, 11, 12, 13, 18, 19, 20, 21, 14, 15, 16, 17];
const FPS = 30;
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---- quaternions in flat arrays (x, y, z, w) ------------------------------------------------------------
export function qmul(o, i, A, a, B, b) {
  const ax = A[a], ay = A[a + 1], az = A[a + 2], aw = A[a + 3], bx = B[b], by = B[b + 1], bz = B[b + 2], bw = B[b + 3];
  o[i] = aw * bx + ax * bw + ay * bz - az * by; o[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[i + 2] = aw * bz + ax * by - ay * bx + az * bw; o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
export function qrot(o, i, Q, q, x, y, z) {
  const qx = Q[q], qy = Q[q + 1], qz = Q[q + 2], qw = Q[q + 3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[i] = x + qw * tx + qy * tz - qz * ty; o[i + 1] = y + qw * ty + qz * tx - qx * tz; o[i + 2] = z + qw * tz + qx * ty - qy * tx;
}
function qnorm(Q, q) { const l = Math.hypot(Q[q], Q[q + 1], Q[q + 2], Q[q + 3]) || 1; Q[q] /= l; Q[q + 1] /= l; Q[q + 2] /= l; Q[q + 3] /= l; }
//: The turn vector (axis times angle) from quaternion B to A: log(A B^-1), the short way.
function qdiff(o, i, A, a, B, b) {
  const bx = -B[b], by = -B[b + 1], bz = -B[b + 2], bw = B[b + 3], ax = A[a], ay = A[a + 1], az = A[a + 2], aw = A[a + 3];
  let x = aw * bx + ax * bw + ay * bz - az * by, y = aw * by - ax * bz + ay * bw + az * bx, z = aw * bz + ax * by - ay * bx + az * bw, w = aw * bw - ax * bx - ay * by - az * bz;
  if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
  const s = Math.hypot(x, y, z), k = s < 1e-8 ? 2 : (2 * Math.atan2(s, w)) / s;
  o[i] = x * k; o[i + 1] = y * k; o[i + 2] = z * k;
}
function qexp(o, i, x, y, z) { const a = Math.hypot(x, y, z), k = a < 1e-8 ? 0.5 : Math.sin(a / 2) / a; o[i] = x * k; o[i + 1] = y * k; o[i + 2] = z * k; o[i + 3] = Math.cos(a / 2); }
const T1 = new Float64Array(8), T2 = new Float64Array(8), V1 = new Float64Array(3), V2 = new Float64Array(3);
//: The shortest turn that takes direction a to direction b, into o[i..].
function qbetween(o, i, ax, ay, az, bx, by, bz) {
  const la = Math.hypot(ax, ay, az) || 1, lb = Math.hypot(bx, by, bz) || 1; ax /= la; ay /= la; az /= la; bx /= lb; by /= lb; bz /= lb;
  const d = ax * bx + ay * by + az * bz;
  if (d < -0.99999) { let x = 0, y = -az, z = ay; if (Math.hypot(y, z) < 1e-4) { x = az; y = 0; z = -ax; } const l = Math.hypot(x, y, z); o[i] = x / l; o[i + 1] = y / l; o[i + 2] = z / l; o[i + 3] = 0; return; }
  o[i] = ay * bz - az * by; o[i + 1] = az * bx - ax * bz; o[i + 2] = ax * by - ay * bx; o[i + 3] = 1 + d; qnorm(o, i);
}
export { qbetween };

// ---- the captured frames --------------------------------------------------------------------------------
//: The file as read, and every frame again mirrored left for right (clips named ``~m``).
export function readMotion(meta, buffer) {
  const N = meta.frames, at = (k, T, n) => { const [o, b] = meta.layout[k]; return new T(buffer.slice(o, o + b), 0, n); };
  const src = { root: at("root", Float32Array, N * 3), body: at("body", Float32Array, N * 3), q: at("q", Int16Array, N * NJ * 4), ball: at("ball", Float32Array, N * 3), phase: at("phase", Float32Array, N), tag: at("tag", Uint8Array, N), held: at("held", Uint8Array, N), feet: at("feet", Uint8Array, N) };
  const M = { N: N * 2, root: new Float32Array(N * 6), body: new Float32Array(N * 6), q: new Int16Array(N * 2 * NJ * 4), ball: new Float32Array(N * 6), phase: new Float32Array(N * 2), tag: new Uint8Array(N * 2), held: new Uint8Array(N * 2), feet: new Uint8Array(N * 2), offsets: meta.offsets, clips: [], byName: new Map(), clipOf: new Uint16Array(N * 2) };
  for (const k of ["root", "body", "q", "ball", "phase", "tag", "held", "feet"]) M[k].set(src[k]);
  const swapTag = [0, 1, 2, 3, 5, 4, 7, 6], swap = [0, 2, 1, 3];
  for (let f = 0; f < N; f += 1) {
    const g = N + f, a = f * 3, b = g * 3;
    M.root[b] = -src.root[a]; M.root[b + 1] = src.root[a + 1]; M.root[b + 2] = -src.root[a + 2];
    M.body[b] = -src.body[a]; M.body[b + 1] = src.body[a + 1]; M.body[b + 2] = src.body[a + 2];
    M.ball[b] = src.ball[a] < -90 ? -99 : -src.ball[a]; M.ball[b + 1] = src.ball[a + 1]; M.ball[b + 2] = src.ball[a + 2];
    M.phase[g] = src.phase[f]; M.tag[g] = swapTag[src.tag[f]]; M.held[g] = swap[src.held[f]]; M.feet[g] = swap[src.feet[f]];
    for (let j = 0; j < NJ; j += 1) { const s = (f * NJ + MIRROR[j]) * 4, d = (g * NJ + j) * 4; M.q[d] = src.q[s]; M.q[d + 1] = -src.q[s + 1]; M.q[d + 2] = -src.q[s + 2]; M.q[d + 3] = src.q[s + 3]; }
  }
  for (const m of [false, true]) for (const c of meta.clips) {
    // (Seen in the mirror, a way to the right is one to the left: a left-hander's jump shot stood 45 degrees off the hoop, 2026-12-30.)
    const d = { ...c, ...(m && c.aim !== undefined ? { aim: -c.aim } : {}), ...(m && c.way !== undefined ? { way: -c.way } : {}), name: c.name + (m ? "~m" : ""), start: c.start + (m ? N : 0), end: c.start + (m ? N : 0) + c.n - 1, mirrored: m, hand: c.hand && c.hand < 3 && m ? 3 - c.hand : c.hand, events: c.events.map(([a, b, h, k]) => (m ? [a, b, 3 - h, 3 - k] : [a, b, h, k])) };
    M.clips.push(d); M.byName.set(d.name, d);
    for (let f = d.start; f <= d.end; f += 1) M.clipOf[f] = M.clips.length - 1;
  }
  // How many frames on the ball next leaves the hand (in it) or meets it (in the air), and which hand.
  M.next = new Float32Array(M.N).fill(999); M.nextHand = new Uint8Array(M.N);
  for (const c of M.clips) for (let f = c.start; f <= c.end; f += 1) {
    const at = f - c.start;
    for (const [tr, tc, h, k] of c.events) {
      if (at <= tr) { if (tr - at < M.next[f]) { M.next[f] = tr - at; M.nextHand[f] = h; } break; }
      if (at < tc) { M.next[f] = tc - at; M.nextHand[f] = k; break; }
    }
  }
  features(M);
  return M;
}

//: What a search compares: both feet (place, speed), the hips' speed, where the body goes and faces in
//: a third, two thirds and one second, and where the dribble is.
export const NF = 29, AHEAD = [10, 20, 30];
const WEIGHT = [...Array(6).fill(0.75), ...Array(6).fill(0.9), ...Array(3).fill(1.2), ...Array(6).fill(1.25), ...Array(6).fill(1.35), 1.6, 1.6];
const GROUPS = [[0, 6], [6, 12], [12, 15], [15, 21], [21, 27], [27, 29]];
export function poseAt(M, f, out, skel = null) {
  // (The canonical places of both toes, in the root's frame, at whole frame ``f``.)
  const O = skel || M.offsets, Q = M.q, b = f * NJ * 4;
  for (const [k, chain] of [[0, [0, 1, 2, 3, 4]], [3, [0, 5, 6, 7, 8]]]) {
    let x = M.body[f * 3], y = M.body[f * 3 + 1], z = M.body[f * 3 + 2];
    for (let i = 0; i < 4; i += 1) T1[i] = Q[b + i] / 32767;
    for (let i = 1; i < chain.length; i += 1) {
      const o = O[chain[i]]; qrot(V1, 0, T1, 0, o[0], o[1], o[2]); x += V1[0]; y += V1[1]; z += V1[2];
      for (let c = 0; c < 4; c += 1) T2[c] = Q[b + chain[i] * 4 + c] / 32767;
      qmul(T1, 4, T1, 0, T2, 0); for (let c = 0; c < 4; c += 1) T1[c] = T1[c + 4];
    }
    out[k] = x; out[k + 1] = y; out[k + 2] = z;
  }
}
function features(M) {
  const F = M.F = new Float32Array(M.N * NF), toes = new Float32Array(M.N * 6), tmp = new Float64Array(6), R = M.root;
  for (let f = 0; f < M.N; f += 1) { poseAt(M, f, tmp); toes.set(tmp, f * 6); }
  M.buckets = new Map(); M.speed = new Float32Array(M.N);
  for (const c of M.clips) for (let f = c.start; f <= c.end; f += 1) {
    const o = f * NF, y = R[f * 3 + 2], cs = Math.cos(y), sn = Math.sin(y), a = Math.max(c.start, f - 1), b = Math.min(c.end, f + 1), dt = Math.max(1, b - a) / FPS;
    const loc = (dx, dz) => [cs * dx - sn * dz, sn * dx + cs * dz];
    const world = (g, k) => { const yy = R[g * 3 + 2], cc = Math.cos(yy), ss = Math.sin(yy), x = toes[g * 6 + k], z = toes[g * 6 + k + 2]; return [R[g * 3] + cc * x + ss * z, toes[g * 6 + k + 1], R[g * 3 + 1] - ss * x + cc * z]; };
    for (let k = 0; k < 6; k += 1) F[o + k] = toes[f * 6 + k];
    for (const k of [0, 3]) { const p = world(a, k), q = world(b, k), [vx, vz] = loc((q[0] - p[0]) / dt, (q[2] - p[2]) / dt); F[o + 6 + k] = vx; F[o + 7 + k] = (q[1] - p[1]) / dt; F[o + 8 + k] = vz; }
    const [hx, hz] = loc((R[b * 3] - R[a * 3]) / dt, (R[b * 3 + 1] - R[a * 3 + 1]) / dt);
    F[o + 12] = hx; F[o + 13] = (M.body[b * 3 + 1] - M.body[a * 3 + 1]) / dt; F[o + 14] = hz; M.speed[f] = Math.hypot(hx, hz);
    for (let k = 0; k < 3; k += 1) {
      const g = Math.min(c.end, f + AHEAD[k]), over = (f + AHEAD[k] - g) / FPS, e = Math.max(c.start, c.end - 5), ev = (c.end - e) / FPS || 1;
      // (Past the clip's end: as it was going there.)
      const vx = over ? (R[c.end * 3] - R[e * 3]) / ev : 0, vz = over ? (R[c.end * 3 + 1] - R[e * 3 + 1]) / ev : 0, [px, pz] = loc(R[g * 3] + vx * over - R[f * 3], R[g * 3 + 1] + vz * over - R[f * 3 + 1]), d = R[g * 3 + 2] - y;
      F[o + 15 + k * 2] = px; F[o + 16 + k * 2] = pz; F[o + 21 + k * 2] = Math.sin(d); F[o + 22 + k * 2] = Math.cos(d);
    }
    const ph = M.phase[f] * Math.PI * 2; F[o + 27] = M.phase[f] < 0 ? 0 : Math.cos(ph); F[o + 28] = M.phase[f] < 0 ? 0 : Math.sin(ph);
    if (c.mm && f < c.end - 7) { const t = M.tag[f]; if (t) { let l = M.buckets.get(t); if (!l) M.buckets.set(t, l = []); l.push(f); } }
  }
  M.scale = new Float32Array(NF);
  const all = [...M.buckets.values()].flat();
  for (const [a, b] of GROUPS) {
    let s = 0;
    for (let k = a; k < b; k += 1) { let m = 0, v = 0; for (const f of all) m += F[f * NF + k]; m /= all.length; for (const f of all) v += (F[f * NF + k] - m) ** 2; s += Math.sqrt(v / all.length); }
    s /= b - a; for (let k = a; k < b; k += 1) M.scale[k] = WEIGHT[k] / Math.max(1e-3, s) / Math.sqrt(b - a);
  }
  for (const [t, l] of M.buckets) M.buckets.set(t, Int32Array.from(l));
  // Changing hands: the frames holding the ball just before it crosses, either way.
  for (const [name, from, to] of [["cross12", 1, 2], ["cross21", 2, 1]]) {
    const l = [];
    for (const c of M.clips) if (c.mm) for (const [tr, tc, h, k] of c.events) if (h === from && k === to && tr > 5 && tc < c.n - 9) for (let f = Math.ceil(tr) - 9; f <= tr - 2; f += 1) if (f > 0 && M.held[c.start + f] === from) l.push(c.start + f);
    M.buckets.set(name, Int32Array.from(l));
  }
}
//: The best frame of ``bucket`` for query ``q`` (features, unscaled); {f, cost}.
export function search(M, bucket, q, { least = Infinity, skip = -1, only = null } = {}) {
  const l = M.buckets.get(bucket), F = M.F, S = M.scale; let best = -1, c = least;
  if (!l) return { f: -1, cost: Infinity };
  for (let i = 0; i < l.length; i += 1) {
    const f = l[i]; if (skip >= 0 && Math.abs(f - skip) < 4) continue;
    if (only && !only(f)) continue;
    const o = f * NF; let s = 0;
    for (let k = 15; k < NF; k += 1) { const d = (F[o + k] - q[k]) * S[k]; s += d * d; }
    if (s >= c) continue;
    for (let k = 0; k < 15; k += 1) { const d = (F[o + k] - q[k]) * S[k]; s += d * d; }
    if (s < c) { c = s; best = f; }
  }
  return { f: best, cost: c };
}
//: (``v``: the speeds asked about taken this much smaller, for a capture that will be played and stretched to them.)
export function costOf(M, f, q, v = 1) { let s = 0; const o = f * NF; for (let k = 0; k < NF; k += 1) { const d = (M.F[o + k] - q[k] * (k > 5 && k < 21 ? v : 1)) * M.scale[k]; s += d * d; } return s; }

// ---- a body --------------------------------------------------------------------------------------------
const HL = 0.085;                     // (s: half of a join's difference gone)
const decay = (x, v, hl, dt) => { const y = (4 * 0.69314718) / hl / 2, j = v + x * y, e = Math.exp(-y * dt); return [e * (x + j * dt), e * (v - j * y * dt)]; };
//: The limits of a wrist, from straight (radians): bent toward the palm and back, side to side; and how
//: much of a hand's turn about the arm the forearm takes.
export const WRIST = { flex: 1.35, extend: 1.25, side: 0.5 };
export const REACH_MAX = 0.985;       // (an arm is never locked out)
//: The ball's middle from the wrist, in the hand's own frame: as it is dribbled and held in one, and in two.
export const GRIP1 = [0.105, -0.13, 0.045], GRIP2 = [0.085, -0.145, 0.03];

export class Body {
  constructor(M, { height = 1.8, offsets = null, ankle = null } = {}) {
    this.M = M; this.k = height / 1.8;
    this.O = (offsets || M.offsets).map((o) => (offsets ? [...o] : o.map((v) => v * this.k)));
    this.ankle = ankle ?? 0.09 * this.k; this.legs = Math.abs(this.O[1][1]) + Math.abs(this.O[2][1]) + Math.abs(this.O[3][1]) + this.ankle;
    this.s = this.legs / 1.0;           // (how much bigger than the captured body it steps)
    this.x = 0; this.z = 0; this.yaw = 0; this.f = 0; this.rate = 1; this.vx = 0; this.vz = 0;
    this.lq = new Float64Array(NJ * 4); this.wq = new Float64Array(NJ * 4); this.wp = new Float64Array(NJ * 3); this.was = new Float64Array(NJ * 3); this.dt = 0; this.h = new Float64Array(3);
    this.oq = new Float64Array(NJ * 3); this.oqv = new Float64Array(NJ * 3); this.oh = new Float64Array(3); this.ohv = new Float64Array(3);
    this.prevL = new Float64Array(NJ * 4); this.velL = new Float64Array(NJ * 3); this.prevH = new Float64Array(3); this.velH = new Float64Array(3); this.fresh = true;
    this.lock = [0, 1].map(() => ({ on: false, x: 0, z: 0, ox: 0, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0 }));
    this.srcL = new Float64Array(NJ * 4); this.srcH = new Float64Array(3); this.act = null; this.lift = 0;
    this.q = new Float64Array(NF); this.toes = new Float64Array(6); this.toev = new Float64Array(6);
  }
  get clip() { return this.M.clips[this.M.clipOf[Math.floor(this.f)]]; }
  //: Which frame of its clip it is at.
  get at() { return this.f - this.clip.start; }
  sample(f, L, H) {
    const M = this.M, c = M.clips[M.clipOf[Math.min(M.N - 1, Math.floor(f))]], a = Math.floor(f), b = Math.min(c.end, a + 1), w = f - a, Q = M.q;
    for (let j = 0; j < NJ; j += 1) {
      const p = (a * NJ + j) * 4, q = (b * NJ + j) * 4, o = j * 4, d = Q[p] * Q[q] + Q[p + 1] * Q[q + 1] + Q[p + 2] * Q[q + 2] + Q[p + 3] * Q[q + 3] < 0 ? -w : w;
      for (let i = 0; i < 4; i += 1) L[o + i] = Q[p + i] * (1 - w) + Q[q + i] * d;
      qnorm(L, o);
    }
    for (let i = 0; i < 3; i += 1) H[i] = (M.body[a * 3 + i] * (1 - w) + M.body[b * 3 + i] * w) * this.s;
  }
  //: Go to frame ``f`` (another place in the captures), the difference left to fade.
  jump(f, hl = HL) {
    const L = this.srcL, H = this.srcH;
    if (this.fresh) { this.f = f; this.hl = hl; return; }
    this.sample(f, L, H);
    const M = this.M, c = M.clips[M.clipOf[Math.floor(f)]], g = Math.min(c.end, f + 1), L2 = T3, H2 = V2;
    this.sample(g, L2, H2);
    const dt = Math.max(1e-3, (g - f) / FPS);
    for (let j = 0; j < NJ; j += 1) {
      qdiff(this.oq, j * 3, this.lq, j * 4, L, j * 4);
      qdiff(V1, 0, L2, j * 4, L, j * 4);
      for (let i = 0; i < 3; i += 1) this.oqv[j * 3 + i] = clamp(this.velL[j * 3 + i] - V1[i] / dt, -14, 14);
    }
    for (let i = 0; i < 3; i += 1) { this.oh[i] = this.h[i] - H[i]; this.ohv[i] = clamp(this.velH[i] - (H2[i] - H[i]) / dt, -3, 3); }
    this.f = f; this.hl = hl;
  }
  //: The root's step over the captures from ``f`` for ``dt``, in the root's own frame: [ahead x, z, turn].
  rootStep(f, df, out) {
    const M = this.M, R = M.root, c = M.clips[M.clipOf[Math.floor(f)]], at = (g) => { g = Math.min(c.end, g); const a = Math.floor(g), b = Math.min(c.end, a + 1), w = g - a; return [R[a * 3] * (1 - w) + R[b * 3] * w, R[a * 3 + 1] * (1 - w) + R[b * 3 + 1] * w, R[a * 3 + 2] * (1 - w) + R[b * 3 + 2] * w]; };
    const p = at(f), q = at(f + df), dx = q[0] - p[0], dz = q[1] - p[1], cs = Math.cos(p[2]), sn = Math.sin(p[2]);
    out[0] = (cs * dx - sn * dz) * this.s; out[1] = (sn * dx + cs * dz) * this.s; out[2] = q[2] - p[2];
    return out;
  }
  //: Where the clip will have the root ``df`` frames on, from where it is: {x, z, yaw} in the court.
  rootAhead(df) { const o = this.rootStep(this.f, df, [0, 0, 0]), c = Math.cos(this.yaw), s = Math.sin(this.yaw); return { x: this.x + c * o[0] + s * o[1], z: this.z - s * o[0] + c * o[1], yaw: this.yaw + o[2] }; }
  //: The search's question: how the body is now, and the way ``ahead`` ([{x, z, yaw}] x3, in the court).
  query(ahead, phase) {
    const q = this.q, c = Math.cos(this.yaw), s = Math.sin(this.yaw), k = 1 / this.s;
    for (let i = 0; i < 6; i += 1) q[i] = this.toes[i] * k;
    for (let i = 0; i < 6; i += 1) q[6 + i] = this.toev[i] * k;
    q[12] = (c * this.vx - s * this.vz) * k; q[13] = this.velH[1] * k; q[14] = (s * this.vx + c * this.vz) * k;
    for (let i = 0; i < 3; i += 1) { const dx = ahead[i].x - this.x, dz = ahead[i].z - this.z, d = ahead[i].yaw - this.yaw; q[15 + i * 2] = (c * dx - s * dz) * k; q[16 + i * 2] = (s * dx + c * dz) * k; q[21 + i * 2] = Math.sin(d); q[22 + i * 2] = Math.cos(d); }
    q[27] = phase < 0 ? 0 : Math.cos(phase * Math.PI * 2); q[28] = phase < 0 ? 0 : Math.sin(phase * Math.PI * 2);
    return q;
  }
  //: ``dt`` on: the clip played, the root moved by it (and ``ex``, ``ez``, ``ey`` besides), the pose made.
  advance(dt, ex = 0, ez = 0, ey = 0, slow = 1) {
    const c0 = this.clip, df = Math.min(dt * FPS * this.rate, Math.max(0, c0.end - this.f));
    const st = this.rootStep(this.f, df, V2), c = Math.cos(this.yaw), s = Math.sin(this.yaw), dx = (c * st[0] + s * st[1]) * slow + ex, dz = (-s * st[0] + c * st[1]) * slow + ez;
    this.x += dx; this.z += dz; this.yaw = wrap(this.yaw + st[2] + ey);
    if (dt > 0) { const k = 1 - Math.exp(-dt * 18); this.vx += (dx / dt - this.vx) * k; this.vz += (dz / dt - this.vz) * k; }
    this.f = Math.min(c0.end, this.f + df);
    this.sample(this.f, this.srcL, this.srcH);
    this.prevL.set(this.lq); this.prevH.set(this.h);
    for (let j = 0; j < NJ; j += 1) {
      const o = j * 3; for (let i = 0; i < 3; i += 1) { const r = decay(this.oq[o + i], this.oqv[o + i], this.hl || HL, dt); this.oq[o + i] = r[0]; this.oqv[o + i] = r[1]; }
      qexp(T1, 0, this.oq[o], this.oq[o + 1], this.oq[o + 2]); qmul(this.lq, j * 4, T1, 0, this.srcL, j * 4);
    }
    for (let i = 0; i < 3; i += 1) { const r = decay(this.oh[i], this.ohv[i], this.hl || HL, dt); this.oh[i] = r[0]; this.ohv[i] = r[1]; this.h[i] = this.srcH[i] + r[0]; }
    if (!this.fresh && dt > 1e-4) {
      for (let j = 0; j < NJ; j += 1) { qdiff(V1, 0, this.lq, j * 4, this.prevL, j * 4); for (let i = 0; i < 3; i += 1) this.velL[j * 3 + i] = V1[i] / dt; }
      for (let i = 0; i < 3; i += 1) this.velH[i] = (this.h[i] - this.prevH[i]) / dt;
    }
    this.was.set(this.wp); this.dt = this.fresh ? 0 : dt; this.place(); this.feet(dt); this.fresh = false;
  }
  //: Every joint's turn and place in the court from the local pose.
  place(from = 0) {
    const Q = this.wq, P = this.wp, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    if (!from) {
      T2[0] = 0; T2[1] = Math.sin(this.yaw / 2); T2[2] = 0; T2[3] = Math.cos(this.yaw / 2); qmul(Q, 0, T2, 0, this.lq, 0);
      P[0] = this.x + c * this.h[0] + s * this.h[2]; P[1] = this.h[1] + this.lift; P[2] = this.z - s * this.h[0] + c * this.h[2];
    }
    for (let j = Math.max(1, from); j < NJ; j += 1) {
      const p = PARENT[j], o = this.O[j]; qrot(V1, 0, Q, p * 4, o[0], o[1], o[2]);
      P[j * 3] = P[p * 3] + V1[0]; P[j * 3 + 1] = P[p * 3 + 1] + V1[1]; P[j * 3 + 2] = P[p * 3 + 2] + V1[2];
      qmul(Q, j * 4, Q, p * 4, this.lq, j * 4);
    }
  }
  //: Planted feet stay where they were put down; let go, they ease back to the clip.
  feet(dt) {
    const M = this.M, on = M.feet[Math.min(M.N - 1, Math.round(this.f))], P = this.wp, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    for (let k = 0; k < 2; k += 1) {
      const L = this.lock[k], toe = k ? 8 : 4, foot = toe - 1, tx = P[toe * 3], ty = P[toe * 3 + 1], tz = P[toe * 3 + 2], low = 0.026 * this.k, plant = Boolean(on & (k + 1)) && this.lift < 0.02;
      const far = L.on ? Math.hypot(tx - L.x, tz - L.z) : 0;
      // (Dragged too far from where it stood, it steps: up, and down where it should be.)
      L.up = Math.max(0, (L.up || 0) - dt);
      if (plant && !L.on && !L.up) { L.on = true; L.x = tx + L.ox; L.z = tz + L.oz; }
      else if (L.on && (!plant || far > 0.24 * this.k)) { L.on = false; L.ox = L.x - tx; L.oz = L.z - tz; L.vx = L.vz = 0; if (plant) L.up = 0.2; }
      if (L.on) { const e = Math.exp(-dt * 30); L.ox = L.x - tx; L.oz = L.z - tz; L.oy = (low - ty) + (L.oy - (low - ty)) * e; }
      else { [L.ox, L.vx] = decay(L.ox, L.vx, 0.09, dt); [L.oz, L.vz] = decay(L.oz, L.vz, 0.09, dt); L.oy += ((L.up ? 0.07 * Math.sin((L.up / 0.2) * Math.PI) : 0) - L.oy) * (1 - Math.exp(-dt * 22)); if (ty + L.oy < low) L.oy = low - ty; }
      const px = P[foot * 3], py = P[foot * 3 + 1], pz = P[foot * 3 + 2];
      if (Math.abs(L.ox) + Math.abs(L.oy) + Math.abs(L.oz) > 1e-4) limb(this, foot - 2, foot - 1, foot, px + L.ox, Math.max(this.ankle * 0.75, py + L.oy), pz + L.oz, null, 0.999);
      const i = k * 3, x = P[toe * 3] - this.x, z = P[toe * 3 + 2] - this.z, lx = c * x - s * z, lz = s * x + c * z, was = [this.toes[i], this.toes[i + 1], this.toes[i + 2]];
      this.toes[i] = lx; this.toes[i + 1] = P[toe * 3 + 1]; this.toes[i + 2] = lz;
      // (The toes' speed over the ground, in the body's own frame.)
      const wx = P[toe * 3], wz = P[toe * 3 + 2];
      if (dt > 1e-4) { const vx = (wx - (L.px ?? wx)) / dt, vz = (wz - (L.pz ?? wz)) / dt, e = 1 - Math.exp(-dt * 30); this.toev[i] += (c * vx - s * vz - this.toev[i]) * e; this.toev[i + 1] += ((P[toe * 3 + 1] - was[1]) / dt - this.toev[i + 1]) * e; this.toev[i + 2] += (s * vx + c * vz - this.toev[i + 2]) * e; }
      L.px = wx; L.pz = wz;
    }
  }
}
const T3 = new Float64Array(NJ * 4);

//: Turn joint ``j`` (and what hangs from it) by the world turn in T1[0..3].
function turnJoint(B, j, upto) {
  const Q = B.wq, P = B.wp;
  for (let i = 0; i < 4; i += 1) T2[i] = T1[i];
  for (let k = j; k <= upto; k += 1) { if (k !== j && !hangs(k, j)) continue; qmul(T2, 4, T2, 0, Q, k * 4); for (let i = 0; i < 4; i += 1) Q[k * 4 + i] = T2[4 + i]; if (k !== j) { const p = PARENT[k], o = B.O[k]; qrot(V1, 0, Q, p * 4, o[0], o[1], o[2]); for (let i = 0; i < 3; i += 1) P[k * 3 + i] = P[p * 3 + i] + V1[i]; } }
}
const HANGS = Array.from({ length: NJ }, (_, k) => { const s = new Set(); for (let p = k; p >= 0; p = PARENT[p]) s.add(p); return s; });
const hangs = (k, j) => HANGS[k].has(j);
//: How fast an elbow or a knee may swing round its limb (radians a second).
const BEND = 22;
//: Two bones to a point: upper ``a``, lower ``b``, end ``e`` to (x, y, z), the middle joint kept on its own
//: side; the end's own turn kept unless ``keep`` is false. As far as ``most`` of the limb.
export function limb(B, a, b, e, x, y, z, pole = null, most = REACH_MAX) {
  const P = B.wp, Q = B.wq, last = e < 9 ? e + 1 : e;
  const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2], ex = P[e * 3], ey = P[e * 3 + 1], ez = P[e * 3 + 2];
  const l1 = Math.hypot(bx - ax, by - ay, bz - az), l2 = Math.hypot(ex - bx, ey - by, ez - bz);
  let dx = x - ax, dy = y - ay, dz = z - az, d = Math.hypot(dx, dy, dz) || 1e-6;
  const D = clamp(d, Math.abs(l1 - l2) * 1.05 + 0.02, (l1 + l2) * most); dx /= d; dy /= d; dz /= d;
  // Which way the elbow or knee points: as it does now off the line to its own end, carried round with
  // that line as it swings to the target. (Squared straight to the new line it is lost where the two run
  // together, and the joint snapped from one side to the other.) Nearly straight, that is no guide: the
  // joint's own hinge says -- a knee ahead, an elbow behind.
  qrot(V1, 0, Q, a * 4, 0, 0, a < 9 ? 0.07 : -0.05);
  let px, py, pz, t;
  if (pole) { px = pole[0]; py = pole[1]; pz = pole[2]; }
  else {
    px = bx - (ax + ex) / 2 + V1[0]; py = by - (ay + ey) / 2 + V1[1]; pz = bz - (az + ez) / 2 + V1[2];
    const ux = ex - ax, uy = ey - ay, uz = ez - az, uu = ux * ux + uy * uy + uz * uz || 1; t = (px * ux + py * uy + pz * uz) / uu; px -= ux * t; py -= uy * t; pz -= uz * t;
    qbetween(T1, 0, ux, uy, uz, dx, dy, dz); qrot(V1, 0, T1, 0, px, py, pz); px = V1[0]; py = V1[1]; pz = V1[2];
  }
  t = px * dx + py * dy + pz * dz; px -= dx * t; py -= dy * t; pz -= dz * t; let pl = Math.hypot(px, py, pz);
  if (pl < 1e-4) { px = -dy * dx; py = 1 - dy * dy; pz = -dy * dz; pl = Math.hypot(px, py, pz) || 1; }
  px /= pl; py /= pl; pz /= pl;
  // And not round further in a frame than a joint goes: from where it was a frame ago (where it was bent).
  const w = B.was;
  if (B.dt > 0 && !pole) {
    let qx = w[b * 3] - (w[a * 3] + w[e * 3]) / 2, qy = w[b * 3 + 1] - (w[a * 3 + 1] + w[e * 3 + 1]) / 2, qz = w[b * 3 + 2] - (w[a * 3 + 2] + w[e * 3 + 2]) / 2; t = qx * dx + qy * dy + qz * dz; qx -= dx * t; qy -= dy * t; qz -= dz * t; const ql = Math.hypot(qx, qy, qz);
    if (ql > 0.04) {
      qx /= ql; qy /= ql; qz /= ql; const most_ = BEND * B.dt, an = Math.atan2(dx * (qy * pz - qz * py) + dy * (qz * px - qx * pz) + dz * (qx * py - qy * px), qx * px + qy * py + qz * pz);
      if (Math.abs(an) > most_) { const g = Math.sign(an) * most_, cg = Math.cos(g), sg = Math.sin(g); px = qx * cg + (dy * qz - dz * qy) * sg; py = qy * cg + (dz * qx - dx * qz) * sg; pz = qz * cg + (dx * qy - dy * qx) * sg; }
    }
  }
  const ca = clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), sa = Math.sqrt(1 - ca * ca), mx = ax + (dx * ca + px * sa) * l1, my = ay + (dy * ca + py * sa) * l1, mz = az + (dz * ca + pz * sa) * l1;
  const k0 = Q[e * 4], k1 = Q[e * 4 + 1], k2 = Q[e * 4 + 2], k3 = Q[e * 4 + 3];
  let t0, t1, t2, t3; if (last !== e) { t0 = Q[last * 4]; t1 = Q[last * 4 + 1]; t2 = Q[last * 4 + 2]; t3 = Q[last * 4 + 3]; }
  qbetween(T1, 0, bx - ax, by - ay, bz - az, mx - ax, my - ay, mz - az); turnJoint(B, a, last);
  const nx = P[b * 3], ny = P[b * 3 + 1], nz = P[b * 3 + 2];
  qbetween(T1, 0, P[e * 3] - nx, P[e * 3 + 1] - ny, P[e * 3 + 2] - nz, ax + dx * D - nx, ay + dy * D - ny, az + dz * D - nz); turnJoint(B, b, last);
  Q[e * 4] = k0; Q[e * 4 + 1] = k1; Q[e * 4 + 2] = k2; Q[e * 4 + 3] = k3;
  if (last !== e) { Q[last * 4] = t0; Q[last * 4 + 1] = t1; Q[last * 4 + 2] = t2; Q[last * 4 + 3] = t3; const o = B.O[last]; qrot(V1, 0, Q, e * 4, o[0], o[1], o[2]); for (let i = 0; i < 3; i += 1) P[last * 3 + i] = P[e * 3 + i] + V1[i]; }
  return Math.hypot(P[e * 3] - x, P[e * 3 + 1] - y, P[e * 3 + 2] - z);
}

// ---- hands -----------------------------------------------------------------------------------------------
//: Where, from the root, hand ``ev[3]`` has the ball as it meets it in one of clip ``c``'s dribbles (canonical size).
const LAND = new WeakMap(); let probe = null;
export function landOf(M, c, ev) {
  if (LAND.has(ev)) return LAND.get(ev); const h = ev[3], usual = [h === 1 ? -0.33 : 0.33, 0.95, 0.38]; let v = usual;
  if (ev[1] <= c.n - 1) {
    v = handAt(M, c, ev[1], h, true);
    if (Math.abs(v[0]) > 1 || Math.abs(v[2]) > 1.1 || v[1] < 0.35) v = usual;
    // (Outside their own legs.)
    else { const o = h === 1 ? -1 : 1; if (v[0] * o < 0.36) v[0] = 0.36 * o; }
  }
  LAND.set(ev, v); return v;
}
//: Where, from the root, a ball in hand ``h`` is at frame ``at`` of clip ``c`` (canonical size).
export function handAt(M, c, at, h, flat = false) { probe = probe?.M === M ? probe : new Body(M); const B = probe; B.x = B.z = B.yaw = 0; B.f = c.start + at; B.sample(B.f, B.lq, B.h); B.place(); easeWrist(B, h); if (flat) { const o = palmOf(B, h); facePalm(B, h, [o[0], o[1] - 1, o[2]], 1); } return gripOf(B, h).map((x) => x / B.s); }
//: The dribble a frame with the ball in the air is in.
export function dribbleOf(M, f) { const c = M.clips[M.clipOf[f]], at = f - c.start; for (const e of c.events) if (at < e[1] && at >= e[0] - 2) return e; return null; }
export const SIDE = { 1: { arm: 19, fore: 20, hand: 21, e: -1 }, 2: { arm: 15, fore: 16, hand: 17, e: 1 } };
//: From a hand as it is posed to point ``p``: the way there from the nearest part of it, wrist to finger ends (0.19 m of
//: hand on a body of 1.8 m), and how far. (Measured from the wrist alone nobody ever got a finger to a shot.)
const TIPS = 0.19, HV = [0, 0, 0];
export function handTo(B, h, p, out = [0, 0, 0]) {
  const S = SIDE[h], i = S.hand * 3, W = B.wp; qrot(HV, 0, B.wq, S.hand * 4, TIPS * S.e * B.k, 0, 0); const dx = p[0] - W[i], dy = p[1] - W[i + 1], dz = p[2] - W[i + 2], l = HV[0] ** 2 + HV[1] ** 2 + HV[2] ** 2, u = Math.max(0, Math.min(1, (dx * HV[0] + dy * HV[1] + dz * HV[2]) / l));
  out[0] = dx - HV[0] * u; out[1] = dy - HV[1] * u; out[2] = dz - HV[2] * u; return Math.hypot(out[0], out[1], out[2]);
}
//: Where a ball sits in hand ``h`` (1 right, 2 left) as posed now.
export function gripOf(B, h, G = GRIP1, out = [0, 0, 0]) { const S = SIDE[h]; qrot(V1, 0, B.wq, S.hand * 4, G[0] * S.e, G[1], G[2]); for (let i = 0; i < 3; i += 1) out[i] = B.wp[S.hand * 3 + i] + V1[i]; return out; }
//: How hand ``h`` lies on its forearm: {flex (+ toward the palm), side, twist}, radians.
export function wristOf(B, h) {
  const S = SIDE[h], F = S.fore * 4, H = S.hand * 4, Q = B.wq; T2[0] = -Q[F]; T2[1] = -Q[F + 1]; T2[2] = -Q[F + 2]; T2[3] = Q[F + 3]; qmul(T1, 4, T2, 0, Q, H);
  let [x, y, z, w] = [T1[4], T1[5], T1[6], T1[7]]; if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
  const n = Math.hypot(x, w) || 1, tx = x / n, tw = w / n;     // (the part about the arm)
  // swing = q * twist^-1
  const sx = x * tw - w * tx, sy = y * tw + z * tx, sz = z * tw - y * tx, sw = w * tw + x * tx, a = 2 * Math.atan2(Math.hypot(sx, sy, sz), sw), k = a < 1e-6 ? 2 : a / Math.sin(a / 2);
  return { flex: -sz * k * S.e, side: sy * k * S.e, twist: 2 * Math.atan2(tx, tw), sy: sy * k, sz: sz * k };
}
//: The wrist kept to what a wrist can do: the forearm takes the turn about its own length (as the two
//: bones in it do), the bend is kept to WRIST. Returns how far it was put right (radians).
export function easeWrist(B, h) {
  const S = SIDE[h], r = wristOf(B, h), Q = B.wq, F = S.fore * 4, H = S.hand * 4;
  // Forearm: all but a little of the twist, about the bone's own axis (its x).
  const tw = clamp(r.twist, -2.4, 2.4), give = Math.abs(tw) < 0.12 ? 0 : tw - Math.sign(tw) * 0.12;
  if (give) { T2[0] = Math.sin(give / 2); T2[1] = T2[2] = 0; T2[3] = Math.cos(give / 2); qmul(T1, 4, Q, F, T2, 0); for (let i = 0; i < 4; i += 1) Q[F + i] = T1[4 + i]; }
  const flex = clamp(r.flex, -WRIST.extend, WRIST.flex), side = clamp(r.side, -WRIST.side, WRIST.side), off = Math.hypot(flex - r.flex, side - r.side);
  if (off > 1e-3) {
    qexp(T1, 0, 0, side * S.e, -flex * S.e); const left = tw - give; T2[0] = Math.sin(left / 2); T2[1] = T2[2] = 0; T2[3] = Math.cos(left / 2);
    qmul(T1, 4, T1, 0, T2, 0); T2[0] = T1[4]; T2[1] = T1[5]; T2[2] = T1[6]; T2[3] = T1[7]; qmul(T1, 4, Q, F, T2, 0); for (let i = 0; i < 4; i += 1) Q[H + i] = T1[4 + i];
  }
  return off;
}
//: Hand ``h`` moved so a ball at ``b`` sits in it, by ``w`` (0 to 1) of the way, no further than the arm
//: goes. Returns how far the ball then is from where the hand has it.
export function handToBall(B, h, b, w = 1, G = GRIP1) {
  const S = SIDE[h], g = gripOf(B, h, G, G1), P = B.wp, i = S.hand * 3;
  limb(B, S.arm, S.fore, S.hand, P[i] + (b[0] - g[0]) * w, P[i + 1] + (b[1] - g[1]) * w, P[i + 2] + (b[2] - g[2]) * w);
  easeWrist(B, h);
  gripOf(B, h, G, G1); return Math.hypot(b[0] - G1[0], b[1] - G1[1], b[2] - G1[2]);
}
//: The middle of hand ``h``'s palm.
export function palmOf(B, h, out = [0, 0, 0]) { const S = SIDE[h]; qrot(V1, 0, B.wq, S.hand * 4, 0.095 * S.e, 0, 0.02); for (let i = 0; i < 3; i += 1) out[i] = B.wp[S.hand * 3 + i] + V1[i]; return out; }
//: The palm turned to face the ball (its middle), by ``w``, then kept to the wrist's range.
export function facePalm(B, h, b, w = 1) {
  const S = SIDE[h], P = B.wp, Q = B.wq, H = S.hand * 4, i = S.hand * 3; qrot(V1, 0, Q, H, 0.095 * S.e, 0, 0.02);
  const mx = P[i] + V1[0], my = P[i + 1] + V1[1], mz = P[i + 2] + V1[2]; qrot(V1, 0, Q, H, 0, -1, 0);
  const nx = V1[0], ny = V1[1], nz = V1[2]; qbetween(T1, 0, nx, ny, nz, b[0] - mx, b[1] - my, b[2] - mz);
  qdiff(V1, 0, T1, 0, ID, 0); qexp(T1, 0, V1[0] * w, V1[1] * w, V1[2] * w); qmul(T1, 4, T1, 0, Q, H); for (let k = 0; k < 4; k += 1) Q[H + k] = T1[4 + k];
  easeWrist(B, h);
}
const ID = [0, 0, 0, 1], G1 = [0, 0, 0];
