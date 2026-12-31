// One basketball player (docs/180 section 3): where they are, the captured motion they are in, and the
// ball in their hands. The ball is in a hand (it sits where the hand has it), or in the air (physics:
// ball.mjs); a hand reaches for it only as far as an arm and a wrist go, and one that cannot get there does
// not catch it. One-off moves start only from decide.mjs's answers. Pure.

import { BALL_R, bouncePush, copyBall, runBall } from "./ball.mjs";
import { rimDist } from "./court.mjs";
import { ARMS_OUT, POOL, chooseFace, chooseJump, choosePass, chooseShot, chooseSteal, pressureOn, stealRisk } from "./decide.mjs";
import { Body, GRIP1, GRIP2, J, SIDE, TAG, clamp, costOf, dribbleOf, easeWrist, facePalm, gripOf, handAt, handTo, handToBall, landOf, palmOf, search, wrap } from "./motion.mjs";
import { atRim, barAt, barFor, hardness, oddsOf, slipOf, throwFor, throwPass } from "./shot.mjs";

const hyp = Math.hypot, FPS = 30, smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
const PACE = { free: [3.3, 5.9], drib: [2.9, 4.9], guard: [2.9, 4.6] };
const CATCHES = ["catch", "rebound"], T_HAND = 0.17;      // (s before the ball arrives a hand starts for it)
//: How far a hand is moved from where the captures have it to meet the ball, at most.
export const STRETCH = 0.42, FACE_UP = 2;   // (FACE_UP: m, a shooter's eyes as they let go in the air)
//: The player at the keys goes nowhere by themself: no more than one full step (m) to a ball, and past that only the
//: arms go out for it, as far as arms go (docs/180 section 5b).
export const FULL_STEP = 0.75, REACH = { arm: 0.8, out: 1.35, stretch: 1.15 };

export class Player {
  constructor(M, o = {}) {
    this.M = M; this.id = o.id ?? 0; this.n = [...String(this.id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7); this.team = o.team ?? 0; this.human = Boolean(o.human); this.look = o.look || null;
    this.skill = { shoot: 0.5, handle: 0.5, pass: 0.5, defend: 0.5, speed: 0.5, jump: 0.5, ...(o.skill || {}) }; this.hand = o.hand || 1;
    this.B = new Body(M, { height: o.height || 1.8, offsets: o.offsets || null, ankle: o.ankle ?? null }); this.k = this.B.k;
    this.x = o.x || 0; this.z = o.z || 0; this.yaw = o.yaw || 0; this.vx = 0; this.vz = 0;
    this.want = { x: 0, z: 0, face: this.yaw, sprint: false, guard: false }; this.turnv = 0;
    this.walls = []; this.act = null; this.pend = null; this.shot = null; this.mode = 0; this.used = false; this.off = [0, 0, 0]; this.w = [0, 0, 0]; this.shift = [null, [0, 0, 0], [0, 0, 0]]; this.curl = [0.35, 0.35];
    this.clock = (this.n % 10) * 0.01; this.tired = 0; this.risk = 0; this.cross = 0; this.swiped = -9; this.say = null; this.base = [0, 0, 0];
    this.B.x = this.x; this.B.z = this.z; this.B.yaw = this.yaw; this.B.f = M.buckets.get(TAG.FREE)[(this.n * 97) % 400]; this.settle();
    this.B.jump(this.find(null, true)); this.B.fresh = true; this.B.advance(0);
  }
  settle() { this.B.advance(0); this.B.toev.fill(0); }
  get air() { const a = this.act, r = a && a.c.air; return Boolean(r && this.B.at >= r[0] - 1 && this.B.at <= r[1]); }
  get dribbling() { return this.mode === 1 || this.mode === 2; }
  get swiping() { return this.act?.kind === "steal" && this.B.at < this.act.key + 3; }
  get busy() { return Boolean(this.act || this.pend); }
  has(g) { return g.ball.by === this; }
  seen(g) { return { x: this.x, z: this.z, vx: this.vx, vz: this.vz, yaw: this.yaw, has: this.has(g), dribbling: this.dribbling && !this.act, air: this.air, skill: this.skill, sprint: this.want.sprint, swiping: this.swiping, ran: this.ran > 0, ft: g.atLine?.(this) }; }

  // ---- moving ------------------------------------------------------------------------------------------
  //: Which captured frames may go on from here: a bucket, and a test for each frame.
  allowed(g) {
    const M = this.M, own = g && this.has(g);
    if (own && this.mode === 3) return [TAG.HOLD, null];
    if (own && g.ball.how === "bounce") {
      const tl = g.ball.tl, h = this.to; if (this.cross) return [null, null];
      const y = g.ball.land[1] / this.B.s;
      return [h === 2 ? TAG.DRIB_L : TAG.DRIB_R, (f) => { if (M.held[f] !== 0 || M.nextHand[f] !== h || Math.abs(M.next[f] / FPS - tl) > 0.05) return false; const e = dribbleOf(M, f); return Boolean(e) && Math.abs(landOf(M, M.clips[M.clipOf[f]], e)[1] - y) < 0.13; }];
    }
    if (own) { const h = this.mode; return [h === 2 ? TAG.DRIB_L : TAG.DRIB_R, (f) => M.held[f] === h && M.next[f] > 2 && M.next[f] < 15]; }
    return [this.want.guard ? TAG.GUARD : TAG.FREE, null];
  }
  //: Where they mean to be, and face, in 1/3, 2/3 and 1 s.
  ahead() {
    const w = this.want, a = 5.5, out = [];
    for (const t of [1 / 3, 2 / 3, 1]) { const e = (1 - Math.exp(-a * t)) / a; out.push({ x: this.B.x + w.x * t + (this.vx - w.x) * e, z: this.B.z + w.z * t + (this.vz - w.z) * e, yaw: this.yaw + wrap(w.face - this.yaw) * (1 - Math.exp(-6 * t)) }); }
    return out;
  }
  find(g, any = false) {
    const M = this.M, B = this.B, [bucket, only] = this.allowed(g); if (bucket === null) return -1;
    const f = Math.floor(B.f), q = B.query(this.ahead(), M.phase[f]), ok = !any && !this.act && M.tag[f] === bucket && B.at < B.clip.n - 8 && (!only || only(f));
    const r = search(M, bucket, q, { least: ok ? costOf(M, f, q) * 0.88 : Infinity, only });
    if (r.f >= 0) return r.f;
    return ok ? f : (only ? search(M, bucket, q, { only: g.ball.how === "bounce" ? (n) => M.held[n] === 0 && M.nextHand[n] === this.to : null }).f : -1);
  }
  step(dt, g) {
    const B = this.B, w = this.want, b = g.ball, own = this.has(g); this.clock -= dt; this.bouncing = own && b.how === "bounce" ? g : null; this.ran = own && this.mode === 3 && this.caught > g.t - 0.5 ? 1 : 0;
    this.tired = clamp(this.tired + dt * (w.sprint && hyp(this.vx, this.vz) > 4 ? 0.05 : -0.035), 0, 1);
    if (this.act) this.stepAct(dt, g);
    else {
      // The wanted speed, kept to what a person can do carrying, guarding or running.
      const kind = own ? "drib" : w.guard ? "guard" : "free", [walk, run] = PACE[kind], top = (w.sprint ? run : walk) * (0.88 + 0.24 * this.skill.speed) * (1 - 0.15 * this.tired) * (own && this.mode === 3 ? 0 : 1);
      this.top = top; let vx = w.x, vz = w.z; const s = hyp(vx, vz); if (s > top) { vx *= top / s; vz *= top / s; }
      if (this.pend?.stop) { vx *= 0; vz *= 0; } else if (this.pend?.out) [vx, vz] = this.pend.out;
      const go = own ? 3.8 : hyp(vx, vz) > hyp(this.vx, this.vz) ? 4.6 : 6.4, k = 1 - Math.exp(-dt * go), down = own && b.how === "bounce", m = (down ? 4.2 : own ? 9 : 9.5) * dt; let ax = (vx - this.vx) * k, az = (vz - this.vz) * k; const al = hyp(ax, az); if (al > m) { ax *= m / al; az *= m / al; }
      this.vx += ax; this.vz += az; this.x += this.vx * dt; this.z += this.vz * dt; const turn = down ? 2.6 : own ? 5.5 : 7;      // (a dribbler changes direction off the hand, not with the ball down)
      this.yaw = wrap(this.yaw + clamp(wrap(w.face - this.yaw) * (1 - Math.exp(-dt * (own ? 5 : 6.5))), -turn * dt, turn * dt));
      w.x = vx; w.z = vz;
      if (this.clock <= 0 || B.at >= B.clip.n - 3) {
        const f = this.find(g); if (f >= 0 && Math.abs(f - B.f) > 4) { B.jump(f); if (own && g.ball.how === "bounce") this.reland(g); } this.clock = 0.1;
      }
      // In time with the ball: the hand is there when it is.
      let rate = 1; if (own && g.ball.how === "bounce") rate = this.sync(g);
      B.rate = rate;
      // (And their feet take them to it, a little, where it is coming up wide.)
      let ex = 0, ez = 0; if (own && b.how === "bounce" && b.turned && b.tl > 0.02) { const t = this.meetAt(b.tl, b.land), u = Math.min(1, dt / b.tl) * 0.45; ex = (b.b.p[0] + b.b.v[0] * b.tl - t[0]) * u; ez = (b.b.p[2] + b.b.v[2] * b.tl - t[1]) * u; const l = hyp(ex, ez), m = 1.3 * dt; if (l > m) { ex *= m / l; ez *= m / l; } this.x += ex; this.z += ez; }
      const kk = (1 - Math.exp(-dt * 6)) * 0.55, x0 = B.x, z0 = B.z; B.advance(dt, ex + (this.x - B.x) * kk, ez + (this.z - B.z) * kk, wrap(this.yaw - B.yaw) * (1 - Math.exp(-dt * 5.5))); this.held(x0, z0);
      // (Never far from their body.)
      const gx = this.x - B.x, gz = this.z - B.z, gd = hyp(gx, gz); if (gd > 0.3) { this.x = B.x + gx * 0.3 / gd; this.z = B.z + gz * 0.3 / gd; }
    }
    if (this.pend) this.stepPend(dt, g);
  }

  //: Moved by somebody they are up against ((nx, nz): the way out), and no longer going into them.
  nudge(x, z, nx, nz) {
    this.walls.push(nx, nz); this.x += x; this.z += z; this.B.x += x; this.B.z += z; const v = this.vx * nx + this.vz * nz; if (v < 0 && !this.act) { this.vx -= nx * v; this.vz -= nz * v; }
    if (this.act?.F) { const l = clamp((this.act.key - this.B.at) / FPS / this.act.rate, 0, 0.4) / 0.4; this.act.F.x += x * (1 - l * 0.3); this.act.F.z += z * (1 - l * 0.3); }
  }
  //: The dribbling hand's palm: over the top of the ball standing still, behind it for the way it is being sent on
  //: the move, to its outside to change hands. (The captures' wrists come round the front of the ball as it goes.)
  palms(dt, g) {
    const own = this.has(g) && this.mode !== 3 && !(this.act && g.ball.how === "hand"), at = own ? (g.ball.how === "bounce" ? this.to : this.mode) : 0, W = this.pw ||= [0, 0, 0], T = this.tip ||= [0, 0], w = this.want, B = this.B;
    let tx = this.vx * 0.016 + (w.x - this.vx) * 0.014, tz = this.vz * 0.016 + (w.z - this.vz) * 0.014; if (this.cross) { const s = 3 - this.cross === 1 ? 0.07 : -0.07; tx += Math.cos(B.yaw) * s; tz -= Math.sin(B.yaw) * s; }
    const l = hyp(tx, tz); if (l > 0.09) { tx *= 0.09 / l; tz *= 0.09 / l; } const k = 1 - Math.exp(-dt * 12); T[0] += (tx - T[0]) * k; T[1] += (tz - T[1]) * k;
    for (const h of [1, 2]) { const t = h !== at ? 0 : g.ball.how === "bounce" && g.ball.tl > 0.2 ? 0.45 : 1; W[h] += (t - W[h]) * (1 - Math.exp(-dt * (t === 1 ? 13 : 8))); if (W[h] > 0.01) { const o = palmOf(B, h); facePalm(B, h, [o[0] + T[0], o[1] - 0.12, o[2] + T[1]], W[h]); } }
  }
  //: Whatever the capture's own steps do, not on into who they are up against.
  held(x, z) { if (this.air) return; const B = this.B, W = this.walls; for (let i = 0; i < W.length; i += 2) { const d = (B.x - x) * W[i] + (B.z - z) * W[i + 1]; if (d < 0) { B.x -= W[i] * d; B.z -= W[i + 1] * d; } } }
  //: Which hands are on the ball, or going for it (bits: 1 right, 2 left).
  grasp(g) { return (this.has(g) && g.ball.how === "hand" ? this.mode : 0) | (this.w[1] > 0.05 ? 1 : 0) | (this.w[2] > 0.05 ? 2 : 0); }

  // ---- one-off moves ------------------------------------------------------------------------------------
  //: Play clip ``c`` from its frame ``e``; at its frame ``key`` the body is to be at ``F`` {x, z, yaw} (or where it falls).
  start(kind, c, e, key, { F = null, until = null, rate = 1, hl = 0.11, ...more } = {}) {
    this.act = { kind, c, key, F, until: Math.min(c.n - 2, until ?? c.n - 2), rate, t: 0, drift: [this.vx, this.vz], ...more }; this.pend = null;
    this.B.jump(c.start + e, hl); this.B.rate = rate; this.cross = 0; if (this.bouncing) this.reland(this.bouncing);
    return this.act;
  }
  stepAct(dt, g) {
    const A = this.act, B = this.B, M = this.M; A.t += dt; let ex = 0, ez = 0, ey = 0;
    const left = (A.key - B.at) / FPS / A.rate;
    B.rate = A.rate;
    // (The hand stays up in their face until the ball has gone.)
    if (A.kind === "face" && B.at >= A.key - 1 && B.at < A.key + 3 && A.of?.shot && !A.of.shot.gone && A.t < 1.4) B.rate = 0.12;
    if (this.has(g) && g.ball.how === "bounce") B.rate = this.sync(g);
    // (The eyes stay on the ball: where the arm is going moves with where it will be, half a metre at the most, until the last tenth.)
    if (A.aimed && !A.gone && left > 0.1 && g.ball.by && !this.has(g)) { const q = g.ball.by.ballIn(g, left); let sx = q[0] - A.aimed[0], sz = q[2] - A.aimed[2]; const l = hyp(sx + A.led[0], sz + A.led[1]), k = l > 0.5 ? 0.5 / l : 1; sx = (sx + A.led[0]) * k - A.led[0]; sz = (sz + A.led[1]) * k - A.led[1]; A.F.x += sx; A.F.z += sz; A.aimed[0] += sx; A.aimed[2] += sz; A.led[0] += sx; A.led[1] += sz; }
    if (A.F && left > 1e-3) {
      const p = B.rootAhead(A.key - B.at), u = Math.min(1, dt / left), m = (A.pull || 2.4) * dt; ex = (A.F.x - p.x) * u; ez = (A.F.z - p.z) * u; ey = clamp(wrap(A.F.yaw - p.yaw) * u, -6.5 * dt, 6.5 * dt);
      const l = hyp(ex, ez); if (l > m) { ex *= m / l; ez *= m / l; }
    } else if (!A.F) { const k = Math.exp(-A.t / 0.13) * dt; ex = A.drift[0] * k; ez = A.drift[1] * k; }
    if (A.back && this.air) { ex += A.back[0] * dt; ez += A.back[1] * dt; }
    if (g.solid) [ex, ez] = g.solid(this, ex, ez, dt);
    const x = B.x, z = B.z; B.advance(dt, ex, ez, ey); this.held(x, z);
    const k = 1 - Math.exp(-dt * 14); this.vx += ((B.x - x) / Math.max(1e-4, dt) - this.vx) * k; this.vz += ((B.z - z) / Math.max(1e-4, dt) - this.vz) * k;
    this.x = B.x; this.z = B.z; this.yaw = B.yaw; this.want.face = this.want.face ?? this.yaw;
    if (this.shot && !this.shot.gone) this.stepShot(g);
    if (A.pass && !A.gone && B.at >= A.key) this.throwNow(g);
    // (The hand is at the ball when it is at the ball: any of the frames about the arm's furthest out, once.)
    if (A.kind === "steal" && !A.gone && B.at >= A.key - 5 && (B.at >= A.key + 4 || handTo(B, A.hand === 2 ? 2 : 1, g.ball.b.p) < BALL_R + 0.1)) { A.gone = true; g.swipe(this); }
    const moving = hyp(this.want.x, this.want.z) > 0.5;
    if (B.at >= A.until || (A.soon && B.at >= A.soon && (moving || this.pend) && !this.air)) this.end(g);
  }
  end(g) {
    // (A shot whose move ran out with the ball still in hand goes now; one with it on the floor was no shot.)
    if (this.shot && !this.shot.gone && this.has(g)) { if (g.ball.how === "hand" && this.intent) this.releaseShot(g, this.intent.let ?? barAt(this.shot.bar, g.t - this.shot.t0)); else this.intent = null; }
    this.act = null; this.shot = null; this.clock = 0; this.x = this.B.x; this.z = this.B.z; this.yaw = this.B.yaw;
    const f = this.find(g, true); if (f >= 0) this.B.jump(f, 0.13);
  }
  //: Something to do as soon as it can be done: {kind, ready(g) -> bool, go(g), stop, late (s)}.
  wait(p) { this.pend = { t: 0, late: 1.6, ...p }; }
  stepPend(dt, g) { const P = this.pend; P.t += dt; if (P.t > P.late || (P.ball && !this.has(g))) { this.pend = null; P.lost?.(); return; } if (!this.act && P.ready(g)) { this.pend = null; P.go(g); } }

  // ---- shooting -----------------------------------------------------------------------------------------
  //: Space down (or a player's mind made up). ``side``: how far off the hoop the aim is. ``at``: where on the
  //: bar it will be let go (null: when it is told, letGo). Returns decide's answer.
  shoot(g, { side = 0, slip = null } = {}) {
    if (this.busy) return { act: null, why: "busy" }; if (g.mustClear(this)) return { act: null, why: "clear" };
    const h = g.hoopOf(this), others = g.against(this).map((o) => o.seen(g)), D = chooseShot(this.seen(g), h, others);
    if (!D.act) return D;
    this.intent = { D, side, slip, let: null, h, t: g.t };
    const ball = () => g.ball.how === "hand", drive = D.act === "layup" || D.act === "turnlayup" || D.act === "floater";
    if (drive) {
      this.wait({ kind: "shot", ball: true, late: 1.5, lost: () => { this.intent = null; }, ready: () => { const P = this.planLayup(g, D, h); if (P) { this.plan = P; return true; } return false; }, go: () => this.startShot(g, this.plan) });
      // (Nothing captured gets there from here -- under the rim, say: off two feet, then.)
      this.pend.instead = () => rimDist(h, this.x, this.z) < 2.1;
      const ready = this.pend.ready; this.pend.ready = () => ready() || (ball() && this.pend.t > 0.12 && this.pend.instead() && this.turned(h) && (this.plan = this.planJumper(g, chooseClose(D), h), Boolean(this.plan)));
      return D;
    }
    const slow = D.act === "pullup" || D.act === "stepback" ? 2.1 : 1.7;
    this.wait({ kind: "shot", ball: true, stop: true, late: 2, lost: () => { this.intent = null; }, ready: () => { this.want.face = Math.atan2(h.x - this.x, h.z - this.z);
      // (Right under the ring there is only the net to hit: a step out from it first.)
      const under = this.under(h), P = this.pend; if (under && P && this.mode !== 3 && P.t < 0.8) { const a = Math.atan2(-h.dir * 1.1, this.z - h.z); P.stop = false; P.out = [Math.sin(a) * 2.2, Math.cos(a) * 2.2]; return false; } if (P) { P.stop = true; P.out = null; }
      // (With the ball already held there, the step out is in the shot: startShot.)
      if (!ball() || hyp(this.vx, this.vz) > slow || (!under && !this.turned(h))) return false; this.plan = this.planJumper(g, D, h); return Boolean(this.plan); }, go: () => this.startShot(g, this.plan) });
    return D;
  }
  under(h) { return rimDist(h, this.x, this.z) < 0.7 || ((this.x - h.x) * h.dir > 0.1 && Math.abs(this.z - h.z) < 1.2); }
  turned(h, most = 1.25) { return Math.abs(wrap(Math.atan2(h.x - this.x, h.z - this.z) - this.yaw)) < most; }
  letGo(g) { if (this.intent && this.intent.let === null) this.intent.let = this.shot ? barAt(this.shot.bar, g.t - this.shot.t0) : 0; }
  //: Which jump shot, from which of its frames: the pose nearest this one, in the shooting hand.
  planJumper(g, D, h) {
    const M = this.M, B = this.B; let best = null, c0 = Infinity; const q = B.query(this.ahead(), -1);
    for (const n of D.pool) for (const m of ["", "~m"]) {
      const c = M.byName.get(n + m); if (!c || c.hand !== this.hand) continue;
      if (c.name.startsWith("pullup") && hyp(this.vx, this.vz) < 0.9) continue;
      for (let e = Math.ceil(c.gather); e <= c.rel - 13; e += 2) {
        if (c.events.length && e < c.gather) continue;
        const f = c.start + e; if (M.held[f] !== 3 && M.held[f] !== this.mode) continue;
        const v = costOf(M, f, q) + Math.abs((c.rel - e) / FPS - 0.72) * 2.2 + (n === this.liked ? -0.6 : 0) + (this.n + n.charCodeAt(n.length - 1)) % 3 * 0.25;
        if (v < c0) { c0 = v; best = { c, e }; }
      }
    }
    if (!best) return null;
    const { c, e } = best, face = Math.atan2(h.x - this.x, h.z - this.z) + this.intent.side - c.aim, st = B.rootStep(c.start + e, c.rel - e, [0, 0, 0]), drift = 0.13;
    // It lands facing the shot; the last of the run is let out on the way up.
    const cs = Math.cos(face), sn = Math.sin(face); void st; void cs; void sn;
    return { D, c, e, F: null, yaw: face, drift };
  }
  //: A captured approach that ends with the ball by the rim from here: {c, e (the frame to come in at), F}. Its
  //: strides are never stretched or shortened by more than about a quarter.
  planLayup(g, D, h) {
    const M = this.M, B = this.B, own = g.ball.how === "hand", q = B.query(this.ahead(), M.phase[Math.floor(B.f)]); let best = null;
    const dx = h.x - this.x, dz = h.z - this.z, d = hyp(dx, dz), going = Math.atan2(dx, dz), float = D.act === "floater", o = [0, 0, 0]; let c0 = float ? 16 : 7 + 13 * clamp((4.3 - d) / 1.6, 0, 1);   // (choosier while there is still room)
    const sx = h.x - h.dir * 0.06, sz = h.z + clamp(this.z - h.z, -1, 1) * 0.1;           // (just this side of the ring's middle)
    const right = (this.z - h.z) * -h.dir * 1 >= 0 ? 1 : 2;                       // (which hand is on the outside, coming at the board from here)
    for (const n of D.pool) for (const m of ["", "~m"]) {
      const c = M.byName.get(n + m); if (!c) continue; const r = Math.floor(c.rel); let hold = null;
      for (let e = 0; e <= r - 11; e += 1) {
        const f = c.start + e, held = M.held[f];
        if (own ? !(held === this.mode || (held === 3 && this.mode === 3) || (held === 3 && e >= c.gather)) : !(held === 0 && M.nextHand[f] === this.to && Math.abs(M.next[f] / FPS - g.ball.tl) < 0.06 && Math.abs(landOf(M, c, dribbleOf(M, f) || c.events[0])[1] * B.s - g.ball.land[1]) < 0.14)) continue;
        if (this.mode === 3 && held !== 3) continue;
        B.rootStep(f, c.rel - e, o); const D0 = hyp(o[0], o[1]), T = (c.rel - e) / FPS; if (D0 < 0.25) continue;
        // Where the body should be as it lets go: with the ball in its hand by the ring, on the side it came from;
        // a floater, wherever its own steps get it.
        if (!hold) { const k = n + m; hold = REL.get(k) || REL.set(k, handAt(M, c, c.rel, c.hand)).get(k); }
        let hd = Math.atan2(sx - this.x, sz - this.z), Fx = 0, Fz = 0, yaw = 0, need = D0;
        if (float) { Fx = this.x + Math.sin(going) * D0; Fz = this.z + Math.cos(going) * D0; yaw = going - c.aim; if (d - D0 < 1.6) continue; }
        else {
          for (let i = 0; i < 3; i += 1) { yaw = hd - c.aim; const cs = Math.cos(yaw), sn = Math.sin(yaw), bx = hold[0] * B.s, bz = hold[2] * B.s, ux = this.x - sx, uz = this.z - sz, ul = hyp(ux, uz) || 1; Fx = sx + (ux / ul) * 0.4 - cs * bx - sn * bz; Fz = sz + (uz / ul) * 0.4 + sn * bx - cs * bz; hd = Math.atan2(Fx - this.x, Fz - this.z); }
          need = hyp(Fx - this.x, Fz - this.z); if (Math.abs(wrap(hd - going)) > 0.75) continue;
        }
        const k = need / D0;
        if (k < 0.74 || k > 1.28) continue;
        const mine = hyp(this.vx, this.vz), v = costOf(M, f, q, clamp(D0 / T / Math.max(0.5, mine), 0.45, 1.1)) + Math.abs(Math.log(k)) * 4 + (c.hand === right ? 0 : 0.7) + (c.hand === this.hand ? 0 : 0.35) + Math.max(0, mine - (need / T) * 1.22 - 0.6) * 1.2;
        if (v < c0) { c0 = v; best = { D, c, e, k, need, T, F: { x: Fx, z: Fz, yaw: wrap(yaw) } }; }
      }
    }
    if (!best) return null;
    best.v = c0; return best;
  }
  startShot(g, P) {
    const { D, c, e } = P, I = this.intent; if (!I) return;
    const seen = this.seen(g), press = pressureOn(seen, g.against(this).map((o) => o.seen(g)), I.h), d = rimDist(I.h, this.x, this.z);
    const hard = hardness({ act: D.act, d, speed: hyp(this.vx, this.vz), gap: press.gap, tired: this.tired }), bar = barFor(hard, this.skill.shoot, atRim(D.act, d)), T = (c.rel - e) / FPS;
    const lay = Boolean(P.F), rate = lay ? clamp(hyp(this.vx, this.vz) / Math.max(0.5, P.need / P.T), 0.9, 1.25) : clamp(T / bar.secs, 0.82, 1.4); bar.secs = T / rate;
    const F = P.F || null, away = D.act === "fade" ? 1 : 0, b = Math.atan2(I.h.x - this.x, I.h.z - this.z);
    this.start("shot", c, e, c.rel, { F, rate, until: c.air ? Math.max(c.air[1] + 5, c.rel + 7) : c.rel + 14, soon: c.air ? c.air[1] + 2 : c.rel + 9, back: away ? [-Math.sin(b) * 1.05, -Math.cos(b) * 1.05] : null });
    if (!F) { const v = P.drift, st = this.B.rootAhead(c.rel - e); this.act.F = { x: st.x + this.vx * v, z: st.z + this.vz * v, yaw: P.yaw }; this.act.pull = 1.6;
      if (this.under(I.h)) { const a = Math.atan2(-I.h.dir * 1.1, clamp(this.z - I.h.z, -0.9, 0.9)), x = I.h.x + Math.sin(a) * 0.95, z = I.h.z + Math.cos(a) * 0.95; this.act.F = { x, z, yaw: Math.atan2(I.h.x - x, I.h.z - z) + I.side - c.aim }; this.act.pull = 2.6; } }
    this.shot = { act: D.act, hard, bar, t0: g.t, h: I.h, side: I.side, gone: false, from: [this.x, this.z], d };
    if (I.slip !== null) I.let = bar.mid + (typeof I.slip === "function" ? I.slip(bar, hard) : I.slip);
    this.used = true; g.heard?.("gather", this);
  }
  stepShot(g) {
    const S = this.shot, I = this.intent, A = this.act, at = barAt(S.bar, g.t - S.t0); if (!I) return; S.at = at;
    const edge = (0.12 / S.bar.secs) * S.bar.mid, let_ = I.let, early = this.B.at < A.key - 0.12 * FPS * A.rate;
    if (g.ball.how !== "hand" || early) return;
    if (let_ !== null ? at >= Math.min(let_, S.bar.mid + edge) : at >= S.bar.mid + edge) this.releaseShot(g, let_ ?? S.bar.mid + edge * 1.6);
  }
  releaseShot(g, at) {
    const S = this.shot, I = this.intent, h = S.h, p = g.ball.b.p; S.gone = true; S.let = at;
    const c = g.contest(this); S.contest = c.jump; S.gap = c.gap;
    const d = S.act === "layup" || S.act === "turnlayup" ? S.d : rimDist(h, this.x, this.z), hard = hardness({ act: S.act, d, gap: c.gap, contest: c.jump, tired: this.tired }), hand = clamp(0.45 * clamp(1.6 - c.gap, 0, 1) + 0.6 * c.jump, 0, 1);
    const odds = oddsOf(S.bar, at, Math.max(hard, S.hard * 0.9), this.skill.shoot, atRim(S.act, d), hand) * (Math.abs(S.side) > 0.2 ? 0 : 1 - Math.abs(S.side)) * (1 - 0.25 * c.jump);
    S.odds = odds; const make = g.rng() < odds, th = throwFor([...p], h, g.court.hoops.indexOf(h), g.env, { make, early: at - S.bar.mid, side: S.side, act: S.act, rng: g.rng });
    g.release("shot", this, th.v, th.w); S.will = th.will; this.mode = 0; this.intent = null; this.used = false;
    g.shotUp?.(this, S);
  }
  //: How well the ball is let go, for somebody the game plays: a slip off the middle of the green.
  slip(g) { return (bar, hard) => slipOf(bar, hard, this.skill.shoot, g.rng); }

  // ---- everything else -----------------------------------------------------------------------------------
  pass(g, to) {
    if (this.busy) return { act: null, why: "busy" };
    const D = choosePass(this.seen(g), to && { x: to.x, z: to.z }, g.against(this).map((o) => o.seen(g))); if (!D.act) return D;
    this.wait({ kind: "pass", to, ball: true, late: 1.1, stop: D.d < 0, ready: () => { const b = Math.atan2(to.x - this.x, to.z - this.z); this.want.face = b; return g.ball.how === "hand" && Math.abs(wrap(b - this.yaw)) < 1.05; }, go: () => {
      const b = Math.atan2(to.x - this.x, to.z - this.z), { c, e } = this.throwing(D.act === "overhead" ? POOL.overhead : POOL.pass, D.act === "overhead" ? 17 : 12), key = c.rel, rate = c.name.startsWith("pass_a") ? 1 : 1.25;
      this.start("pass", c, e, key, { rate, until: key + 9, soon: key + 5, pass: { to, kind: D.act } }); const st = this.B.rootAhead(key - e); this.act.F = { x: st.x + this.vx * 0.12, z: st.z + this.vz * 0.12, yaw: b - c.aim };
    } });
    return D;
  }
  //: Which captured pass, from which of its frames: the pose nearest this one, no more than ``most`` frames before it goes.
  throwing(pool, most) {
    const M = this.M, q = this.B.query(this.ahead(), -1); let best = null, c0 = Infinity;
    for (const n of pool) for (const m of ["", "~m"]) {
      const c = M.byName.get(n + m); if (!c) continue;
      for (let e = Math.max(0, Math.floor(c.rel) - most); e <= c.rel - 8; e += 1) { const v = costOf(M, c.start + e, q) + (c.rel - e) * 0.05 + ((this.n + n.charCodeAt(n.length - 1)) % 3) * 0.4; if (v < c0) { c0 = v; best = { c, e }; } }
    }
    return best;
  }
  throwNow(g) {
    const A = this.act, { to, kind } = A.pass, p = [...g.ball.b.p]; A.gone = true; if (g.ball.how !== "hand" || !this.has(g)) return;
    let T = hyp(to.x - p[0], to.z - p[2]) / 8.5, tx = to.x, tz = to.z;
    for (let i = 0; i < 2; i += 1) { tx = to.x + to.vx * T * 0.85; tz = to.z + to.vz * T * 0.85; T = hyp(tx - p[0], tz - p[2]) / 8.5; }
    // (Into the hands, not the chest.)
    const d = hyp(tx - p[0], tz - p[2]) || 1, crowd = pressureOn(this.seen(g), g.against(this).map((o) => o.seen(g)), g.hoopOf(this)).crowd, err = (g.rng() + g.rng() - 1) * (0.02 + 0.13 * (1 - this.skill.pass) + 0.07 * crowd), l = Math.max(0.4, d - 0.42);
    const ux = (tx - p[0]) / d, uz = (tz - p[2]) / d, y = (kind === "bounce" ? 0.95 : kind === "overhead" ? 1.55 : 1.3) * to.k + (g.rng() - 0.5) * 0.3 * (1 - this.skill.pass);
    const th = throwPass(p, [p[0] + (ux * Math.cos(err) - uz * Math.sin(err)) * l, y, p[2] + (uz * Math.cos(err) + ux * Math.sin(err)) * l], kind, 0.92 + 0.16 * this.skill.pass);
    g.release("pass", this, th.v, th.w); g.ball.to = to; this.mode = 0; this.used = false;
  }
  fake(g) {
    if (this.busy || !this.has(g)) return { act: null, why: this.has(g) ? "busy" : "no ball" };
    const h = g.hoopOf(this);
    this.wait({ kind: "fake", ball: true, stop: true, late: 1, ready: () => { this.want.face = Math.atan2(h.x - this.x, h.z - this.z); return g.ball.how === "hand" && hyp(this.vx, this.vz) < 1.8 && this.turned(h); }, go: () => {
      const was = this.mode, c = this.M.byName.get(["fake_a", "fake_b"][g.rng() < 0.5 ? 0 : 1] + (this.hand === 2 ? "~m" : "")); if (was !== 3) this.used = true;
      this.start("fake", c, 4, 30, { rate: 1.25, until: c.n - 9, soon: 34 }); const st = this.B.rootAhead(26); this.act.F = { ...st, yaw: Math.atan2(h.x - this.x, h.z - this.z) + 0.2 * (this.hand === 1 ? 1 : -1) };
    } });
    return { act: "fake" };
  }
  //: Change hands: a crossover, between the legs or a spin, whichever captured one goes on best.
  change(g) {
    if (this.busy || !this.has(g) || !this.dribbling || this.cross) return { act: null, why: "no dribble" };
    this.wait({ kind: "change", ball: true, late: 0.8, ready: () => g.ball.how === "hand", go: () => {
      const f = search(this.M, this.mode === 1 ? "cross12" : "cross21", this.B.query(this.ahead(), this.M.phase[Math.floor(this.B.f)])).f; if (f < 0) return;
      this.B.jump(f, 0.1); this.cross = 3 - this.mode; this.clock = 1.2;
    } });
    return { act: "change" };
  }
  //: The capture whose arm is out where it is wanted, when it is wanted, from here: ``at`` [x, y, z], ``t`` seconds from now.
  //: Every one of ``kinds`` is tried, in either hand, from every frame that leaves the time; the best is the one that starts
  //: nearest this pose, whose own steps end nearest the right place, and that has the least turning to do. {c, e, rate, F, miss}.
  armOut(kinds, at, t, { arms = 0, short = 0, rates = [1, 1.35], high = true, need = Infinity, timed = 4 } = {}) {
    const M = this.M, B = this.B, q = B.query(this.ahead(), -1), o = [0, 0, 0], dx = at[0] - B.x, dz = at[2] - B.z, b = hyp(dx, dz) > 0.05 ? Math.atan2(dx, dz) : B.yaw; let best = null, c0 = Infinity;
    for (const c of M.clips) {
      if (!kinds.includes(c.kind) || c.reach === undefined) continue; const off = arms && c.hand !== arms && !(arms === 4 && c.hand < 3) ? 0.9 : 0, dy = high ? Math.abs(c.high * B.s - at[1]) : 0; if (dy > need) continue;
      const yaw = b - c.way, r = c.out * B.s + short, Fx = at[0] - Math.sin(b) * r, Fz = at[2] - Math.cos(b) * r, last = c.air ? Math.floor(c.air[0]) - 3 : Math.floor(c.reach) - 7;
      for (let e = 0; e <= last; e += 1) {
        const T = (c.reach - e) / FPS, rate = clamp(T / Math.max(0.12, t), rates[0], rates[1]), late = Math.abs(T / rate - t); if (late > 0.22) continue;
        B.rootStep(c.start + e, c.reach - e, o); const y0 = yaw - o[2], cs = Math.cos(y0), sn = Math.sin(y0), miss = hyp(Fx - (B.x + cs * o[0] + sn * o[1]), Fz - (B.z - sn * o[0] + cs * o[1])), th = Math.abs(wrap(y0 - B.yaw));
        const v = costOf(M, c.start + e, q) * 0.45 + miss * 2.4 + th * 1.1 + dy * 3 + late * timed + off + (c.air ? (2.4 - c.high) * 5 : 0) + ((this.n + c.start) % 5) * 0.06; if (v < c0) { c0 = v; best = { c, e, rate, F: { x: Fx, z: Fz, yaw }, miss, dy, t: T / rate, v }; }
      }
    }
    return best;
  }
  //: Play it: at its frame ``reach`` the body where the arm is right, or as near as a step (``most``, m) takes it.
  reachOut(kind, P, most, more = {}) {
    const { c, e, rate, F } = P, dx = F.x - this.B.x, dz = F.z - this.B.z, d = hyp(dx, dz), k = d > most ? most / d : 1, end = c.air ? c.air[1] : c.reach + 7;
    this.start(kind, c, e, c.reach, { rate, until: Math.min(c.n - 2, end + 6), soon: end + 2, hand: c.hand, F: { x: this.B.x + dx * k + this.vx * 0.1, z: this.B.z + dz * k + this.vz * 0.1, yaw: F.yaw }, ...more });
  }
  //: Where the ball this player has will be ``t`` seconds from now: in the hand, down and up again, in the hand.
  ballIn(g, t) {
    const b = g.ball, p = b.b.p, M = this.M, vx = this.vx, vz = this.vz; if (b.how !== "bounce" && !this.dribbling) return [p[0] + vx * t, p[1], p[2] + vz * t];
    if (b.how === "bounce") { if (t < b.tl) { const c = copyBall(b.b); runBall(c, g.env, t); return [...c.p]; } const [x, z] = this.meetAt(b.tl, b.land); return [x + vx * (t - b.tl), b.land[1], z + vz * (t - b.tl)]; }
    const f = Math.floor(this.B.f), hold = M.next[f] < 90 ? M.next[f] / FPS : 0.2, y = p[1], down = 0.5, u = (t - hold) / down; return [p[0] + vx * t, u <= 0 || u >= 1 ? y : Math.max(BALL_R, BALL_R + (y - BALL_R) * (2 * u - 1) ** 2), p[2] + vz * t];
  }
  swipe(g) {
    if (this.busy || this.has(g) || g.t - this.swiped < 0.7) return { act: null, why: "busy" };
    const o = g.ball.by; if (!o || o.team === this.team) return { act: null, why: "nothing to swipe at" };
    const p = g.ball.b.p, D = chooseSteal(this.seen(g), o.seen(g), p); if (!D.act) return D;
    // (When, too: with it on its way to the floor there is nothing to take. Every moment of the next half second is tried.)
    let P = null, v = Infinity; for (let t = 0.24; t <= 0.6; t += 0.04) { const at = o.ballIn(g, t), far = Math.max(0, hyp(at[0] - this.B.x, at[2] - this.B.z) - 0.8), Q = this.armOut(ARMS_OUT.steal, at, t, { rates: [1.2, 1.8], timed: 12 }); if (Q && Q.v + t * 5 + far * 2 < v) { v = Q.v + t * 5 + far * 2; P = Q; P.at = at; } } if (!P) return { act: null, why: "no way there" };
    this.swiped = g.t; this.reachOut("steal", P, 0.95, { pull: 3.2, aimed: [...P.at], led: [0, 0] }); return D;   // (a step at it from an arm and a half off)
  }
  //: The hand up in a shooter's face, by itself (decide.mjs chooseFace): as they let go, a hand's breadth short of it.
  face(g) {
    if (this.busy || this.has(g)) return { act: null, why: "busy" }; const s = g.shooter, D = chooseFace(this.seen(g), s && s !== this && s.team !== this.team ? s : null); if (!D.act) return D;
    const left = s.act?.kind === "shot" ? (s.act.key - s.B.at) / FPS / s.act.rate : 0.5, P = this.armOut(ARMS_OUT.face, [s.B.x, FACE_UP * this.k, s.B.z], clamp(left, 0.3, 0.6), { short: 0.24, rates: [1.1, 1.7] }); if (!P) return { act: null, why: "no way there" };
    this.reachOut("face", P, 0.7, { of: s }); return D;
  }
  //: Where the ball will be as this player lets a shot go, and when (s): read off the capture they are in, stood where it ends.
  letsGo() {
    const A = this.act, M = this.M, B = this.B; if (A?.kind !== "shot") return null; const n = Math.max(0, A.key - B.at), t = n / FPS / A.rate, r = A.F || B.rootAhead(n), i = (A.c.start + Math.floor(A.c.rel)) * 3, b = M.ball[i] > -90 ? [M.ball[i], M.ball[i + 1], M.ball[i + 2]] : handAt(M, A.c, A.c.rel, A.c.hand || 1), cs = Math.cos(r.yaw), sn = Math.sin(r.yaw), up = A.back && A.c.air ? Math.max(0, Math.min(n, A.key - A.c.air[0])) / FPS / A.rate : 0;
    return { t, at: [r.x + cs * b[0] * B.s + sn * b[2] * B.s + (A.back?.[0] || 0) * up, b[1] * B.s, r.z - sn * b[0] * B.s + cs * b[2] * B.s + (A.back?.[1] || 0) * up] };
  }
  jump(g) {
    if (this.act?.kind === "face") this.act = null;
    if (this.busy || this.has(g)) return { act: null, why: "busy" };
    const s = g.shooter && g.shooter !== this && g.shooter.team !== this.team ? g.shooter : null, D = chooseJump(this.seen(g), g.ball.b.p, s && { x: s.x, z: s.z }, !g.ball.by); if (!D.act) return D;
    if (D.act === "rebound") { const P = this.intercept(g, ["rebound"], 1, true); if (P) { this.take(P); return D; } }
    // (Nobody's ball: the jump is for it, both hands up, and they take it if they get there: highest as it comes down to them.)
    const b = g.ball.b.p, grab = !g.ball.by && !D.at; let at = null, t = 0.42, arms = 3;
    if (D.at) { const R = s.letsGo(), H = g.hoopOf(s), q = R?.at || g.ball.b.p, a = Math.atan2(H.x - q[0], H.z - q[2]); t = clamp((R ? R.t : 0.4) + 0.03, 0.3, 0.75); at = [q[0] + Math.sin(a) * 0.14, q[1] + 0.1, q[2] + Math.cos(a) * 0.14]; arms = 4; }   // (in the ball's way as it goes)
    else if (grab) { for (let u = 0.24; u <= 0.8; u += 0.04) { const q = g.track.at(u); if (q && q[1] < 2.75 * this.k) { at = [q[0], q[1], q[2]]; t = u; break; } } at ||= [b[0], b[1], b[2]]; }
    else at = [b[0], b[1], b[2]];
    const d = hyp(at[0] - this.x, at[2] - this.z); if (d > 2.6) { const k = 0.3 / d; at = [this.x + (at[0] - this.x) * k, at[1], this.z + (at[2] - this.z) * k]; }   // (nothing near: straight up, turned to it)
    const P = this.armOut(D.at ? ARMS_OUT.block : ARMS_OUT.leap, at, t, { arms, high: false, rates: [1, 1.3], timed: D.at ? 14 : 4 }) || this.armOut(ARMS_OUT.leap, at, 0.45, { high: false, rates: [1, 1.4] }); if (!P) return { act: null, why: "no way there" };
    this.reachOut("contest", P, 0.6, { grab }); return D;
  }
  gesture(name) { if (this.busy) return; const c = this.M.byName.get(name); if (c) this.start("gesture", c, 0, c.n - 4, { until: c.n - 4, soon: 14 }); }

  // ---- getting the ball ---------------------------------------------------------------------------------
  localOf(x, z) { const c = Math.cos(this.B.yaw), s = Math.sin(this.B.yaw), dx = x - this.B.x, dz = z - this.B.z; return [c * dx - s * dz, s * dx + c * dz]; }
  //: The captured catch, rebound or pick-up that has its hands on the ball where the ball will be: tried over
  //: every moment to come (``g.track``: the ball's path), from every place to come in. Null if none fits.
  //: (``up``: may it jump? The player at the keys only does on their own word.)
  intercept(g, kinds, most = 0.8, up = false) {
    const M = this.M, B = this.B, q = B.query(this.ahead(), -1), T = g.track, o = [0, 0, 0]; let best = null, c0 = kinds.includes("pick") ? 7 : 6;
    for (const c of M.clips) {
      if (!kinds.includes(c.kind) || (this.human && Boolean(c.air) !== up)) continue; const k = Math.ceil(c.gather), i = (c.start + k) * 3, by = M.ball[i + 1] * B.s; if (M.ball[i] < -90) continue;
      const low = c.kind === "pick" && by < 0.3;
      for (let e = Math.max(0, k - 26); e <= k - 6; e += 2) {
        const t = (k - e) / FPS, P = T.at(t); if (!P || Math.abs(P[1] - by) > (low ? 0.12 : 0.2)) continue; if (low && T.speed(t) > 2.4) continue;
        B.rootStep(c.start + e, k - e, o); const cs = Math.cos(o[2]), sn = Math.sin(o[2]), bx = M.ball[i] * B.s, bz = M.ball[i + 2] * B.s, lx = o[0] + cs * bx + sn * bz, lz = o[1] - sn * bx + cs * bz;
        const V = [P[0] - B.x, P[2] - B.z], dv = hyp(V[0], V[1]), dl = hyp(lx, lz), miss = Math.abs(dv - dl);
        if (miss > 0.1 + t * 1.5) continue; const th = wrap(Math.atan2(V[0], V[1]) - Math.atan2(lx, lz) - B.yaw); if (dv > 0.35 && Math.abs(th) > 0.35 + t * 1.9) continue;
        const th2 = dv > 0.35 ? th : clamp(th, -0.5, 0.5);
        if (this.human) { const y = B.yaw + th2 + o[2], c1 = Math.cos(y), s1 = Math.sin(y); if (hyp(V[0] - c1 * bx - s1 * bz, V[1] + s1 * bx - c1 * bz) > FULL_STEP + hyp(this.vx, this.vz) * t) continue; }
        const v = costOf(M, c.start + e, q) * 0.45 + miss * 2.4 + Math.abs(th2) * 1.1 + (t < most ? 0 : 1);
        if (v < c0) { c0 = v; const yaw = B.yaw + th2 + o[2], cy = Math.cos(yaw), sy = Math.sin(yaw); best = { c, e, k, t, mode: M.held[c.start + k] || 3, F: { x: P[0] - cy * bx - sy * bz, z: P[2] + sy * bx - cy * bz, yaw } }; }
      }
    }
    return best;
  }
  take(P) { this.start("get", P.c, P.e, P.k, { F: P.F, pull: 3, until: P.k + (P.c.kind === "pick" ? 24 : 16), soon: P.k + (P.c.kind === "pick" ? 13 : 5), get: P.mode }); }
  //: Reach for a ball that comes within reach by itself, in whatever they are doing: is it about to?
  within(g, t = T_HAND) {
    const P = g.track.at(t); if (!P) return false; const [x, z] = this.localOf(P[0] - this.vx * t, P[2] - this.vz * t), y = P[1] / this.k;
    return y > 0.62 && y < 2.05 && z > 0.12 && z < 0.72 && Math.abs(x) < 0.48;
  }

  //: Where a ball nobody has first comes within an arm's length of this player in the next third of a second (or
  //: nearest, if it does not quite), if that is near enough to put the arms out for: {at, m (which hands: 1 right, 2 left, 3 both), u (how far out, 0 to 1)}.
  reach(g) {
    const b = g.ball, B = this.B, P = B.wp, r = SIDE[1].arm * 3, l = SIDE[2].arm * 3; if (b.by || (b.from === this && g.t - b.t < 0.45)) return null;
    let at = null, d0 = REACH.out * this.k;
    for (let t = 0; t <= 0.35; t += 0.05) { const q = g.track.at(t); if (!q) break; const d = hyp(q[0] - this.vx * t - (P[r] + P[l]) / 2, q[1] - (P[r + 1] + P[l + 1]) / 2, q[2] - this.vz * t - (P[r + 2] + P[l + 2]) / 2); if (d < d0) { d0 = d; at = q; } if (d < REACH.arm * this.k) break; }
    if (!at) return null; const [x, z] = this.localOf(at[0], at[2]), a = Math.atan2(x, z);   // (x: to their left)
    if (Math.abs(a) > 2 && hyp(x, z) > 0.35) return null;
    return { at, m: a > 0.95 ? 2 : a < -0.95 ? 1 : 3, u: smooth((REACH.out * this.k - d0) / 0.45) };
  }

  // ---- the ball in the hands ----------------------------------------------------------------------------
  //: After the pose and the ball's own step: the ball put where the hand has it, or the hand to the ball.
  hands(dt, g) {
    const B = this.B, M = this.M, b = g.ball, f = Math.floor(B.f), own = this.has(g), w = this.w;
    easeWrist(B, 1); easeWrist(B, 2); if (dt > 0) this.palms(dt, g);
    let aimAt = null, G = GRIP1; const go = [0, 0, 0]; let speed = 7.5;
    if (own && b.how === "hand") {
      const was = this.mode, held = M.held[f];
      // Whose hands: as the captured frame has it (a frame with the ball in the air in it lets it go).
      if (held && held !== this.mode && (this.act || this.mode !== 3)) this.grip(held, b);
      else if (!held && M.next[f] < 90 && (this.act ? this.act.kind === "shot" && this.act.c.events.length : true) && !this.shot?.gone && this.mode !== 3) { this.push(g); }
      void was;
    }
    if (own && b.how === "hand") {
      const m = this.mode, base = this.baseOf(m), ol = hyp(...this.off), k = Math.max(Math.exp(-dt / 0.075), ol > 1e-4 ? 1 - (4.5 * dt) / ol : 0); for (let i = 0; i < 3; i += 1) { this.off[i] *= k; base[i] += this.off[i]; }
      aimAt = base; G = m === 3 ? GRIP2 : GRIP1; go[1] = m === 3 || m === 1 ? 1 : 0; go[2] = m === 3 || m === 2 ? 1 : 0;
      this.hold(dt, go, 9, aimAt, G);
      // The ball is where the hands got to.
      const n = this.baseOf(m), r = hyp(n[0] - base[0], n[1] - base[1], n[2] - base[2]); if (r > 0.004) for (let i = 0; i < 3; i += 1) base[i] += (n[i] - base[i]) * (w[m === 2 ? 2 : 1] > 0.98 ? 1 : 0.2);
      for (let i = 0; i < 3; i += 1) { b.b.v[i] = (base[i] - b.b.p[i]) / Math.max(1e-3, dt); b.b.p[i] = base[i]; } if (b.b.p[1] < BALL_R) b.b.p[1] = BALL_R; b.b.w = b.b.w.map((v) => v * Math.exp(-dt * 20)); b.b.acc = 0;
      this.curl[0] = this.curl[1] = 0.3; this.gap = r;
      return;
    }
    if (own && b.how === "bounce") {
      const h = this.to, u = smooth(1 - b.tl / T_HAND); go[h] = u; aimAt = b.b.p; speed = 0;
      if (b.tl <= 0) { this.meet(g, h); return this.hands(0, g); }
    } else if (this.act?.get && !this.act.done) {
      const left = (this.act.key - B.at) / FPS / this.act.rate, m = this.act.get, u = smooth(1 - left / 0.2); aimAt = b.b.p; G = m === 3 ? GRIP2 : GRIP1; if (m & 1) go[1] = u; if (m & 2) go[2] = u; speed = 0;
      if (left <= 0) { this.act.done = true; if (!b.by && this.reachable(b.b.p, m, 0.5)) { this.own(g, m); this.used = false; return this.hands(0, g); } this.act.until = Math.min(this.act.until, this.act.key + 5); this.act.soon = this.act.key + 1; }
    } else if (this.snatch) {
      this.snatch -= dt; const u = smooth(1 - this.snatch / T_HAND); aimAt = b.b.p; G = GRIP2; go[1] = go[2] = u; speed = 0;
      if (b.by) this.snatch = 0; else if (this.snatch <= 0) { this.snatch = 0; if (this.reachable(b.b.p, 3, STRETCH)) { this.own(g, 3); this.used = false; this.clock = 0; return this.hands(0, g); } }
    } else if (this.act && (this.act.kind === "steal" || this.act.kind === "contest" || this.act.kind === "grab") && b.b) {
      // A swiping or blocking hand goes for the ball, if it is there to be got.
      const R = this.act.grab && this.reach(g); if (R && (this.act.kind !== "contest" || R.at[1] > B.wp[J.Head * 3 + 1] + 0.12)) return this.reachFor(dt, g, R, 9, this.act.kind === "contest" ? STRETCH : REACH.stretch);   // (up in the air the arms stay up: one lower than the head is not pulled down for)
      const h = this.act.hand < 3 ? this.act.hand : this.localOf(b.b.p[0], b.b.p[2])[0] > 0 ? 2 : 1, l = Math.abs(this.act.key - B.at) / FPS, g0 = gripOf(B, h), d = hyp(b.b.p[0] - g0[0], b.b.p[1] - g0[1], b.b.p[2] - g0[2]); if (d < 0.6) { go[h] = smooth(1 - l / 0.16) * smooth((0.6 - d) / 0.25); aimAt = b.b.p; speed = 0; }
    } else if (this.human && !this.act && !this.pend) { const R = this.reach(g); if (R) return this.reachFor(dt, g, R, 6); }
    this.hold(dt, go, speed, aimAt, G);
    const k = 1 - Math.exp(-dt * 8), c = this.want.guard ? 0.12 : own ? 0.3 : 0.45; this.curl[0] += (c - this.curl[0]) * k; this.curl[1] += (c - this.curl[1]) * k;
  }
  //: The arms out for ``R`` (reach), and the ball taken if a hand gets to it.
  reachFor(dt, g, R, speed, most = REACH.stretch) {
    const b = g.ball, m = R.m, go = [0, m & 1 ? R.u : 0, m & 2 ? R.u : 0], G = m === 3 ? GRIP2 : GRIP1; this.hold(dt, go, speed, R.at, G, most); this.curl[0] = this.curl[1] = 0.2;
    const n = this.baseOf(m), q = b.b.p; if (dt > 0 && hyp(q[0] - n[0], q[1] - n[1], q[2] - n[2]) < 0.24) { this.own(g, 3); this.used = false; if (!this.act) this.clock = 0; }
  }
  //: Where the hands, as posed, have the ball.
  baseOf(m) {
    if (m !== 3) return gripOf(this.B, m, GRIP1, [0, 0, 0]);
    const a = gripOf(this.B, 1, GRIP2, [0, 0, 0]), c = gripOf(this.B, 2, GRIP2, [0, 0, 0]); return [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
  }
  //: Each hand's hold on ``at`` eased to ``go`` (at once if ``speed`` is 0), and the arm moved by it: never by more
  //: than STRETCH (``most``: reaching), nor faster than a hand goes; let go, it goes back the same way.
  hold(dt, go, speed, at, G, most = STRETCH) {
    for (const h of [1, 2]) {
      const w = this.w, S = this.shift[h]; w[h] = speed ? clamp(w[h] + clamp(go[h] - w[h], -dt * speed, dt * speed), 0, 1) : go[h] >= w[h] ? go[h] : Math.max(go[h], w[h] - dt * 8);
      const g0 = gripOf(this.B, h, G, [0, 0, 0]), want = [0, 0, 0]; if (w[h] > 1e-3 && at) { const d = hyp(at[0] - g0[0], at[1] - g0[1], at[2] - g0[2]), m = w[h] * (d > most ? most / d : 1); for (let i = 0; i < 3; i += 1) want[i] = (at[i] - g0[i]) * m; }
      let ax = want[0] - S[0], ay = want[1] - S[1], az = want[2] - S[2]; const l = hyp(ax, ay, az), m = 6.5 * (dt || 1 / 120); if (l > m) { ax *= m / l; ay *= m / l; az *= m / l; } S[0] += ax; S[1] += ay; S[2] += az;
      if (hyp(S[0], S[1], S[2]) > 1e-3) handToBall(this.B, h, [g0[0] + S[0], g0[1] + S[1], g0[2] + S[2]], 1, G);
      if (G === GRIP2 && at && w[h] > 0.01) facePalm(this.B, h, at, w[h] * 0.6);
    }
  }
  grip(m, b) { const p = [...b.b.p]; this.mode = m; const n = this.baseOf(m); for (let i = 0; i < 3; i += 1) this.off[i] = p[i] - n[i]; }
  //: How fast to play the capture so its hand and the ball get there together.
  sync(g) { const M = this.M, B = this.B, f = Math.floor(B.f); if (M.held[f] && M.next[f] > 1.5) return 0.35; return clamp((M.next[f] - (B.f - f)) / FPS / Math.max(0.03, g.ball.tl), 0.55, 1.5); }
  //: Another capture taken up with the ball down: its hand is where the ball should come back to.
  reland(g) { const M = this.M, f = Math.floor(this.B.f), e = dribbleOf(M, f); if (!e) return; const v = landOf(M, this.B.clip, e); g.ball.land = [v[0] * this.B.s, g.ball.land[1], v[2] * this.B.s, 0]; g.ball.turned = g.ball.turned && g.ball.tl < 0.08; }
  //: The ball let down to the floor so that it comes back up into the next hand when the hand is there.
  push(g) {
    const M = this.M, B = this.B, b = g.ball, f = Math.floor(B.f), c = B.clip, h = M.nextHand[f], n = M.next[f] - (B.f - f); if (n < 4) return;
    let T = Math.min(0.6, n / FPS / (this.act ? this.act.rate : 1)); const p = b.b.p, y0 = p[1], ev = dribbleOf(M, f), at = ev ? landOf(M, c, ev) : [h === 1 ? -0.33 : 0.33, 0.95, 0.38], y1 = clamp(at[1] * B.s, 0.45, 1.25);
    let q = null; for (const k of [1, 0.92, 1.08, 0.85, 1.18, 1.3]) { q = bouncePush(T * k, y0, y1); if (q) { T *= k; break; } }
    if (!q) return;
    this.to = h; b.how = "bounce"; b.tl = T; b.land = [at[0] * B.s, y1, at[2] * B.s, n]; const t = this.meetAt(T, b.land), vx = (t[0] - p[0]) / T, vz = (t[1] - p[2]) / T;
    b.b.v = [vx, -q.v, vz]; b.b.w = [vz / BALL_R, 0, -vx / BALL_R]; b.b.give = q.e; b.b.acc = 0; b.b.rest = false; b.turned = false;
  }
  //: Where the hand will be to meet a dribble ``T`` from now.
  meetAt(T, land) {
    const B = this.B, r = B.rootAhead(Math.max(0, this.M.next[Math.floor(B.f)])); const w = this.want, top = this.top || 5, wl = Math.max(1, hyp(w.x, w.z) / top), al = hyp(w.x / wl - this.vx, w.z / wl - this.vz), am = Math.min(1, (4.2 * T) / Math.max(1e-3, al)), wx = this.vx + (w.x / wl - this.vx) * am, wz = this.vz + (w.z / wl - this.vz) * am, e = T * 0.55;
    // (As step() will move them: the capture's own steps, drawn to where they mean to be.)
    const q = 3.3, E = Math.exp(-q * T), u = (1 - E) / (q * Math.max(1e-3, T)), sx = wx * T + (this.vx - wx) * e, sz = wz * T + (this.vz - wz) * e;
    let x = r.x, z = r.z; if (!this.act) { x = this.x + sx + (B.x - this.x) * E + (r.x - B.x - sx) * u; z = this.z + sz + (B.z - this.z) * E + (r.z - B.z - sz) * u; }
    if (this.act?.F) { const l = Math.max(0.05, (this.act.key - B.at) / FPS / this.act.rate), p = B.rootAhead(this.act.key - B.at), u = Math.min(1, T / l); x += (this.act.F.x - p.x) * u; z += (this.act.F.z - p.z) * u; }
    const ty = clamp(wrap(this.want.face - this.yaw) * (1 - Math.exp(-5 * T)), -2.6 * T, 2.6 * T), Y = 5.5, uy = (1 - Math.exp(-Y * T)) / (Y * Math.max(1e-3, T)),
      yaw = this.act ? r.yaw : this.yaw + ty + wrap(B.yaw - this.yaw) * Math.exp(-Y * T) + (wrap(r.yaw - B.yaw) - ty) * uy, c = Math.cos(yaw), s = Math.sin(yaw);
    return [x + c * land[0] + s * land[2], z - s * land[0] + c * land[2]];
  }
  //: While it is down: once it has bounced it is sent where the hand is now going to be (the wrist's own push,
  //: found out late), by no more than a hand could have done.
  steer(g) {
    const b = g.ball; if (b.turned || b.b.v[1] < 0.2 || b.tl < 0.05) return; b.turned = true;
    const t = this.meetAt(b.tl, b.land), v = b.b.v; let ax = (t[0] - b.b.p[0]) / b.tl - v[0], az = (t[1] - b.b.p[2]) / b.tl - v[2]; const l = hyp(ax, az), m = 2.6; if (l > m) { ax *= m / l; az *= m / l; } v[0] += ax; v[2] += az;
  }
  reachable(p, m, most) {
    // (From where the hand is, no more than ``most``, and inside the arm's length.)
    const g0 = this.baseOf(m), d = hyp(p[0] - g0[0], p[1] - g0[1], p[2] - g0[2]); if (d > most) return false;
    const S = SIDE[m === 2 ? 2 : 1], P = this.B.wp, a = S.arm * 3; return hyp(p[0] - P[a], p[1] - P[a + 1], p[2] - P[a + 2]) < 0.86 * this.k;
  }
  meet(g, h) {
    const b = g.ball; this.cross = 0; if (!this.reachable(b.b.p, h, STRETCH)) { g.loose(this, "fumble"); return; }
    b.how = "hand"; this.grip(h, b); this.w[h] = 1; this.clock = Math.min(this.clock, 0.02);
  }
  own(g, m) { const b = g.ball; b.by = this; b.how = "hand"; b.to = null; b.tl = 0; this.grip(m, b); this.caught = g.t; g.got?.(this); }
}
const REL = new Map();
function chooseClose(D) { return { ...D, act: "close", pool: ["jumper_b"] }; }

//: The ball's path to come, sampled at 30 a second for ``secs``: {at(t), speed(t)} from now (moved on by age()).
export class Track {
  constructor() { this.p = []; this.age = 0; }
  make(ball, env, secs = 1.8) { const c = copyBall(ball); this.p = [[...c.p, hyp(...c.v)]]; for (let i = 0; i < secs * FPS; i += 1) { runBall(c, env, 1 / FPS); this.p.push([...c.p, hyp(...c.v)]); } this.age = 0; return this; }
  at(t) { const i = (t + this.age) * FPS, a = Math.floor(i), u = i - a, p = this.p[a], q = this.p[a + 1]; return p && q ? [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u] : null; }
  speed(t) { const p = this.p[Math.floor((t + this.age) * FPS)]; return p ? p[3] : 0; }
}
export { J, stealRisk };
