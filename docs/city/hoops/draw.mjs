// What a game adds to the picture (docs/180): the ball, the nets, the line the player aims by. three.js,
// drawn in a group whose own frame is the court's (its middle at nought, x along it). The people are
// npc-figures.mjs's, posed live. The bar is the page's own (hud.mjs).

import { BALL_R, NET_LEN, RIM_R, RIM_Y } from "./ball.mjs";

//: A basketball's own picture: orange, pebbled, eight black seams.
function skin(THREE) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 256; const x = c.getContext("2d");
  x.fillStyle = "#c2642c"; x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 9000; i += 1) { const a = (i * 73.13) % 512, b = (i * 41.77 + (i % 7) * 3) % 256; x.fillStyle = i % 2 ? "rgba(70,26,8,.17)" : "rgba(255,190,130,.10)"; x.fillRect(a, b, 1.6, 1.6); }
  x.strokeStyle = "#17120f"; x.lineWidth = 4.2;
  // Round the middle, over the poles, and a curve either side.
  x.beginPath(); x.moveTo(0, 128); x.lineTo(512, 128); x.stroke();
  for (const u of [0, 256]) { x.beginPath(); x.moveTo(u + 1, 0); x.lineTo(u + 1, 256); x.stroke(); }
  for (const s of [1, -1]) for (const o of [128, 384]) { x.beginPath(); for (let k = 0; k <= 60; k += 1) { const t = (k / 60) * 2 - 1, px = o + s * (24 + 62 * t * t), py = 128 + t * 128; k ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
let BALL = null;
export function ballMesh(THREE) { BALL ||= { g: new THREE.SphereGeometry(BALL_R, 28, 20), m: new THREE.MeshStandardMaterial({ map: skin(THREE), roughness: 0.78, metalness: 0 }) }; const m = new THREE.Mesh(BALL.g, BALL.m); m.castShadow = true; return m; }

//: A net: twelve cords down from the ring, crossing, that swing as the ball goes by.
export class Net {
  constructor(THREE, hoop) {
    this.h = hoop; this.N = 12; this.R = 7; const n = this.N * this.R; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.home = new Float32Array(n * 3);
    for (let r = 0; r < this.R; r += 1) for (let k = 0; k < this.N; k += 1) { const f = r / (this.R - 1), a = ((k + (r % 2) / 2) / this.N) * Math.PI * 2, R = RIM_R * (1 - f * 0.44 + (r === this.R - 1 ? 0.03 : 0)), o = (r * this.N + k) * 3; this.home[o] = hoop.x + Math.cos(a) * R; this.home[o + 1] = RIM_Y - 0.01 - f * NET_LEN; this.home[o + 2] = hoop.z + Math.sin(a) * R; }
    this.p.set(this.home); const idx = [];
    for (let r = 0; r < this.R - 1; r += 1) for (let k = 0; k < this.N; k += 1) { const a = r * this.N + k, m = r % 2 ? 1 : -1; idx.push(a, a + this.N, a, (r + 1) * this.N + ((k + m + this.N) % this.N)); }
    this.g = new THREE.BufferGeometry(); this.g.setAttribute("position", new THREE.BufferAttribute(this.p, 3)); this.g.setIndex(idx); this.still = 9;
    // (Cords as thin boxes: a line is a pixel at any distance.)
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0042, 0.0042, 1, 4, 1, true), new THREE.MeshStandardMaterial({ color: 0xe9e6dd, roughness: 0.9 }), idx.length / 2); this.mesh.frustumCulled = false; this.idx = idx; this.T = THREE; this.lay();
  }
  lay() {
    const { Matrix4, Vector3, Quaternion } = this.T, M = this.M ||= new Matrix4(), a = this.a ||= new Vector3(), b = this.b ||= new Vector3(), q = this.q ||= new Quaternion(), up = this.up ||= new Vector3(0, 1, 0), s = this.s ||= new Vector3();
    for (let i = 0; i < this.idx.length; i += 2) { a.fromArray(this.p, this.idx[i] * 3); b.fromArray(this.p, this.idx[i + 1] * 3); b.sub(a); const l = b.length(); a.addScaledVector(b, 0.5); q.setFromUnitVectors(up, b.normalize()); M.compose(a, q, s.set(1, l, 1)); this.mesh.setMatrixAt(i / 2, M); } this.mesh.instanceMatrix.needsUpdate = true;
  }
  step(dt, ball) {
    const near = Math.hypot(ball[0] - this.h.x, ball[2] - this.h.z) < 0.7 && ball[1] < RIM_Y + 0.3 && ball[1] > RIM_Y - NET_LEN - 0.4; this.still = near ? 0 : this.still + dt; if (this.still > 2) return;
    const n = Math.min(4, Math.max(1, Math.round(dt * 120))), d = dt / n;
    for (let s = 0; s < n; s += 1) for (let i = this.N * 3; i < this.p.length; i += 3) {
      const r = Math.floor(i / 3 / this.N) / (this.R - 1); for (let k = 0; k < 3; k += 1) { this.v[i + k] += ((this.home[i + k] - this.p[i + k]) * (150 - 95 * r) - this.v[i + k] * 5.5) * d; }
      if (near) { const dx = this.p[i] - ball[0], dy = this.p[i + 1] - ball[1], dz = this.p[i + 2] - ball[2], l = Math.hypot(dx, dy, dz), m = BALL_R + 0.012; if (l < m && l > 1e-5) { const u = m - l; this.p[i] += (dx / l) * u; this.p[i + 1] += (dy / l) * u * 0.5; this.p[i + 2] += (dz / l) * u; this.v[i] += (dx / l) * u * 26; this.v[i + 2] += (dz / l) * u * 26; this.v[i + 1] += u * -14; } }
      for (let k = 0; k < 3; k += 1) this.p[i + k] += this.v[i + k] * d;
    }
    this.lay();
  }
}
//: The aim: dots along the way the ball would go, and a ring where it ends.
export class AimLine {
  constructor(THREE) {
    this.T = THREE; this.n = 26; this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: true, depthWrite: false }); this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 10, 8), this.mat, this.n); this.dots.frustumCulled = false; this.dots.renderOrder = 5;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(RIM_R, 0.012, 6, 28), this.mat); this.ring.rotation.x = Math.PI / 2; this.group = new THREE.Group(); this.group.add(this.dots, this.ring); this.group.visible = false; this.k = 0; this.M = new THREE.Matrix4();
  }
  show(L, dt) {
    this.k += ((L ? 1 : 0) - this.k) * (1 - Math.exp(-dt * 14)); this.group.visible = this.k > 0.03; if (L) this.L = L; const P = this.L?.pts; if (!P || !this.group.visible) return;
    this.mat.opacity = 0.8 * this.k; this.mat.color.set(this.L.kind === "pass" ? 0x7fd4ff : this.L.good ? 0xffffff : 0xffb870);
    const at = (u) => { const x = u * (P.length - 1), a = Math.min(P.length - 2, Math.floor(x)), w = x - a; return [0, 1, 2].map((i) => P[a][i] * (1 - w) + P[a + 1][i] * w); };
    for (let i = 0; i < this.n; i += 1) { const u = (i + 0.6) / this.n, p = at(u), s = 0.55 + 0.75 * (1 - Math.abs(u - 0.5)); this.M.makeScale(s, s, s).setPosition(p[0], p[1], p[2]); this.dots.setMatrixAt(i, this.M); } this.dots.instanceMatrix.needsUpdate = true;
    const e = P[P.length - 1]; this.ring.position.set(e[0], e[1], e[2]); this.ring.scale.setScalar(this.L.kind === "pass" ? 0.8 : 1);
  }
}
//: All of it for one game: {group, ball, update(game, dt)}.
export function gameDraw(THREE, court) {
  // (Whose side: a ring on the ground under each team mate, brighter under the one a pass would go to.)
  const rings = Array.from({ length: 9 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.42, 36), new THREE.MeshBasicMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 4; return m; });
  const sides = (g) => { const L = g.me ? g.mates(g.me) : []; rings.forEach((r, i) => { const p = L[i]; r.visible = Boolean(p); if (!p) return; r.position.set(p.B.x, 0.02, p.B.z); r.material.opacity = g.line?.to === p ? 0.95 : 0.4; }); };
  const group = new THREE.Group(), ball = ballMesh(THREE), nets = court.hoops.map((h) => new Net(THREE, h)), aim = new AimLine(THREE); group.add(ball, aim.group, ...rings, ...nets.map((n) => n.mesh));
  group.position.set(court.x, court.y, court.z); group.rotation.y = court.a || 0;
  return { group, ball, nets, aim, update(g, dt) { const b = g.ball.b; ball.position.set(b.p[0], b.p[1], b.p[2]); ball.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]); for (const n of nets) n.step(dt, b.p); aim.show(g.line, dt); sides(g); }, dispose() { group.removeFromParent(); for (const r of rings) { r.geometry.dispose(); r.material.dispose(); } for (const n of nets) { n.g.dispose(); n.mesh.geometry.dispose(); n.mesh.material.dispose(); } aim.dots.geometry.dispose(); aim.ring.geometry.dispose(); aim.mat.dispose(); } };
}
