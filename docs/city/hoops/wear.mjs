// A figure's own skeleton (Mixamo's bone names) put into a basketball player's pose (motion.mjs): its
// bones stood in the same T-pose the captures are measured from, once, and from then on each turned
// as its joint is turned. The fingers, which the captures mostly lack, are curled here. Pure: a bone
// is {name, parent (index, -1), m (its matrix as bound, 16, column by column, facing +z)}.

import { J, NJ, PARENT, qbetween, qmul, qrot } from "./motion.mjs";

const NAMES = Object.fromEntries(Object.entries(J).map(([k, v]) => [k.toLowerCase(), v]));
const plain = (n) => n.toLowerCase().replace(/^mixamorig[:_]?/, "");
const AIM = { leftupleg: ["leftleg", 0, -1, 0], leftleg: ["leftfoot", 0, -1, 0], rightupleg: ["rightleg", 0, -1, 0], rightleg: ["rightfoot", 0, -1, 0],
  leftarm: ["leftforearm", 1, 0, 0], leftforearm: ["lefthand", 1, 0, 0], rightarm: ["rightforearm", -1, 0, 0], rightforearm: ["righthand", -1, 0, 0] };
function quatOf(m, o) {
  // (The turn in a matrix that may be scaled.)
  const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
  const a = m[0] / sx, b = m[1] / sx, c = m[2] / sx, d = m[4] / sy, e = m[5] / sy, f = m[6] / sy, g = m[8] / sz, h = m[9] / sz, i = m[10] / sz, t = a + e + i;
  let x, y, z, w;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); w = 0.25 / s; x = (f - h) * s; y = (g - c) * s; z = (b - d) * s; }
  else if (a > e && a > i) { const s = 2 * Math.sqrt(1 + a - e - i); w = (f - h) / s; x = 0.25 * s; y = (d + b) / s; z = (g + c) / s; }
  else if (e > i) { const s = 2 * Math.sqrt(1 + e - a - i); w = (g - c) / s; x = (d + b) / s; y = 0.25 * s; z = (h + f) / s; }
  else { const s = 2 * Math.sqrt(1 + i - a - e); w = (b - d) / s; x = (g + c) / s; y = (h + f) / s; z = 0.25 * s; }
  o[0] = x; o[1] = y; o[2] = z; o[3] = w; return [sx, sy, sz];
}
const inv = (q, o) => { o[0] = -q[0]; o[1] = -q[1]; o[2] = -q[2]; o[3] = q[3]; return o; };

export class Wear {
  constructor(bones, { ground = 0 } = {}) {
    const n = this.n = bones.length, at = new Map(bones.map((b, i) => [plain(b.name), i]));
    this.parent = bones.map((b) => b.parent); this.scale = [];
    const Q = bones.map((b) => { const q = [0, 0, 0, 1]; this.scale.push(quatOf(b.m, q)); return q; }), P = bones.map((b) => [b.m[12], b.m[13], b.m[14]]);
    const q0 = Q.map((q) => [...q]), p0 = P.map((p) => [...p]), t = [0, 0, 0, 0], u = [0, 0, 0, 0], v = [0, 0, 0];
    const order = this.order = []; { const seen = new Set(), go = (i) => { if (seen.has(i)) return; if (bones[i].parent >= 0) go(bones[i].parent); seen.add(i); order.push(i); }; bones.forEach((_, i) => go(i)); }
    // The T-pose: each bone carried by its parent's turn, then the limbs laid along their axes.
    const D = bones.map(() => [0, 0, 0, 1]);
    const carry = (i) => { const p = bones[i].parent; if (p < 0) return; D[i] = [...D[p]]; qrot(v, 0, D[p], 0, p0[i][0] - p0[p][0], p0[i][1] - p0[p][1], p0[i][2] - p0[p][2]); P[i] = [P[p][0] + v[0], P[p][1] + v[1], P[p][2] + v[2]]; };
    const by = (i, q) => { qmul(t, 0, q, 0, D[i], 0); D[i] = [...t]; };
    for (const i of order) {
      carry(i); const name = plain(bones[i].name);
      if (AIM[name]) { const c = at.get(AIM[name][0]); qrot(v, 0, D[i], 0, p0[c][0] - p0[i][0], p0[c][1] - p0[i][1], p0[c][2] - p0[i][2]); qbetween(u, 0, v[0], v[1], v[2], AIM[name][1], AIM[name][2], AIM[name][3]); by(i, u); }
      else if (name === "lefthand" || name === "righthand") {
        // The hand by its knuckles: the fingers out along the arm, the palm down.
        const s = name === "lefthand" ? 1 : -1, g = (k) => { const c = at.get(name + k); if (c === undefined) return null; qrot(v, 0, D[i], 0, p0[c][0] - p0[i][0], p0[c][1] - p0[i][1], p0[c][2] - p0[i][2]); return [...v]; };
        const m = g("middle1"), a = g("index1"), b = g("pinky1");
        if (m && a && b) {
          qbetween(u, 0, m[0], m[1], m[2], s, 0, 0); by(i, u);
          const a2 = g("index1"), b2 = g("pinky1"), ang = Math.atan2(a2[1] - b2[1], a2[2] - b2[2]); by(i, [Math.sin(ang / 2), 0, 0, Math.cos(ang / 2)]);
        }
      } else if (name === "leftfoot" || name === "rightfoot") {
        const c = at.get(name.replace("foot", "toebase")); qrot(v, 0, D[i], 0, p0[c][0] - p0[i][0], p0[c][1] - p0[i][1], p0[c][2] - p0[i][2]);
        // (Its sole as flat as it was bound, turned to point ahead.)
        inv(D[i], u); by(i, u); const dx = p0[c][0] - p0[i][0], dz = p0[c][2] - p0[i][2], ang = -Math.atan2(dx, dz); by(i, [0, Math.sin(ang / 2), 0, Math.cos(ang / 2)]);
      }
    }
    this.joint = bones.map((b) => NAMES[plain(b.name)] ?? -1);
    this.ref = Q.map((q, i) => { qmul(t, 0, D[i], 0, q0[i], 0); return [...t]; }); this.pos = P;
    // Each bone's nearest joint above it, for the fingers and the ends.
    this.under = bones.map((_, i) => { let k = i; while (k >= 0 && this.joint[k] < 0) k = bones[k].parent; return k < 0 ? -1 : this.joint[k]; });
    this.finger = bones.map((b) => { const m = /^(left|right)hand(thumb|index|middle|ring|pinky)([123])$/.exec(plain(b.name)); return m ? { side: m[1] === "left" ? 2 : 1, thumb: m[2] === "thumb", k: +m[3], f: ["index", "middle", "ring", "pinky"].indexOf(m[2]) } : null; });
    const J0 = Array(NJ).fill(null); bones.forEach((_, i) => { if (this.joint[i] >= 0) J0[this.joint[i]] = P[i]; });
    this.offsets = J0.map((p, j) => (PARENT[j] < 0 ? [0, 0, 0] : p.map((c, k) => c - J0[PARENT[j]][k])));
    const lfoot = p0[at.get("leftfoot")]; this.ankle = lfoot[1] - ground;
    this.bound = bones.map((b) => b.m);
    this.wq = new Float64Array(n * 4); this.wp = new Float64Array(n * 3); this.fq = Array.from({ length: n }, () => [0, 0, 0, 1]);
  }
  //: Every bone's turn (``wq``) and place (``wp``) for body ``B``, from (x, z) and turned back by ``yaw``, at
  //: 1/k its size (the figure is then drawn k times as big). ``curl``: how closed each hand is, 0 to 1.
  pose(B, { x = 0, z = 0, yaw = 0, k = 1, curl = [0.3, 0.3] } = {}) {
    const Y = [0, Math.sin(-yaw / 2), 0, Math.cos(-yaw / 2)], v = [0, 0, 0], t = [0, 0, 0, 0], u = [0, 0, 0, 0], Q = this.wq, P = this.wp;
    for (const i of this.order) {
      const j = this.under[i], jt = this.joint[i], p = this.parent[i];
      if (j < 0) { Q.set(this.ref[i], i * 4); P.set(this.pos[i], i * 3); continue; }
      qmul(t, 0, Y, 0, B.wq, j * 4);
      const F = this.finger[i], fq = this.fq[i];
      if (F) {
        // (A knuckle more than the ones beyond it; the little finger a touch more than the first.)
        const c = curl[F.side - 1], a = F.thumb ? (F.k === 1 ? 0.15 : 0.3) * c : c * ([0.95, 1.15, 0.8][F.k - 1] + F.f * 0.06), s = F.side === 1 ? 1 : -1;
        const r = F.thumb ? [0, Math.sin((a * -s) / 2), 0, Math.cos(a / 2)] : [0, 0, Math.sin((a * s) / 2), Math.cos(a / 2)];
        if (F.k > 1 && this.finger[p]) { qmul(u, 0, this.fq[p], 0, r, 0); fq[0] = u[0]; fq[1] = u[1]; fq[2] = u[2]; fq[3] = u[3]; } else { fq[0] = r[0]; fq[1] = r[1]; fq[2] = r[2]; fq[3] = r[3]; }
        qmul(u, 0, t, 0, fq, 0); qmul(Q, i * 4, u, 0, this.ref[i], 0);
      } else qmul(Q, i * 4, t, 0, this.ref[i], 0);
      if (jt >= 0) { qrot(v, 0, Y, 0, B.wp[jt * 3] - x, B.wp[jt * 3 + 1], B.wp[jt * 3 + 2] - z); P[i * 3] = v[0] / k; P[i * 3 + 1] = v[1] / k; P[i * 3 + 2] = v[2] / k; }
      else {
        const a = this.pos[i], b = this.pos[p]; if (this.finger[p]) qmul(u, 0, t, 0, this.fq[p], 0); else { u[0] = t[0]; u[1] = t[1]; u[2] = t[2]; u[3] = t[3]; }
        qrot(v, 0, u, 0, a[0] - b[0], a[1] - b[1], a[2] - b[2]); P[i * 3] = P[p * 3] + v[0]; P[i * 3 + 1] = P[p * 3 + 1] + v[1]; P[i * 3 + 2] = P[p * 3 + 2] + v[2];
      }
    }
  }
  //: The posed bones as skinning rows (three texels a bone: the rows of posed times ``inverses``), into ``out``.
  rows(inverses, out, o = 0) {
    const Q = this.wq, P = this.wp;
    for (let i = 0; i < this.n; i += 1) {
      const x = Q[i * 4], y = Q[i * 4 + 1], z = Q[i * 4 + 2], w = Q[i * 4 + 3], [sx, sy, sz] = this.scale[i], I = inverses[i];
      const R = [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y - z * w) * sy, 2 * (x * z + y * w) * sz, P[i * 3], 2 * (x * y + z * w) * sx, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z - x * w) * sz, P[i * 3 + 1], 2 * (x * z - y * w) * sx, 2 * (y * z + x * w) * sy, (1 - 2 * (x * x + y * y)) * sz, P[i * 3 + 2]];
      for (let r = 0; r < 3; r += 1) for (let c = 0; c < 4; c += 1) out[o + i * 12 + r * 4 + c] = R[r * 4] * I[c * 4] + R[r * 4 + 1] * I[c * 4 + 1] + R[r * 4 + 2] * I[c * 4 + 2] + (c === 3 ? R[r * 4 + 3] : 0);
    }
  }
}
