// A game on one court (docs/180): the ball, who has it, who is on which side, the score, and what the
// player at the keys asks for. Any number from nobody to ten. Pure: step(dt, input) and read it.

import { BALL_R, bumpBall, makeBall, runBall } from "./ball.mjs";
import { clearOf, keepHands, offBall } from "./bodies.mjs";
import { think } from "./brain.mjs";
import { envOf, inBounds, isThree, rimDist } from "./court.mjs";
import { chooseShot, pressureOn, stealOdds, stealRisk } from "./decide.mjs";
import { SIDE, TAG, clamp, handTo, wrap } from "./motion.mjs";
import { Player, Track } from "./player.mjs";
import { arcLine, barAt, barColour, throwPass, zoneOf } from "./shot.mjs";

const hyp = Math.hypot;
export const FULL_FROM = 6;                 // (3 on 3 and more use both baskets, where there are two; fewer, one)
export const TO = 11;                       // (ones and twos, to eleven, win by any)
export function seeded(n) { let s = (Math.imul(n ^ 0x9e3779b9, 2654435761) >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

export class Game {
  constructor(M, court, { seed = 1, on = null } = {}) {
    this.M = M; this.court = court; this.env = envOf(court); this.rng = seeded(seed); this.t = 0; this.on = on; this.players = []; this.me = null;
    this.ball = { b: makeBall(), by: null, how: "loose", tl: 0, to: null, land: null, turned: false }; this.track = new Track(); this.stale = true;
    this.score = [0, 0]; this.poss = -1; this.clear = false; this.last = null; this.shooter = null; this.note = null; this.meter = null; this.line = null; this.over = 0; this.touch = null; this.lie();
  }
  // ---- who is here -------------------------------------------------------------------------------------
  get full() { return this.court.full && this.players.length >= FULL_FROM; }
  //: Half a court: everybody at one basket. By yourself it is the one you are nearer to; a game that is being played keeps its own.
  //: (It was always the first: from under the other one a shot flew the whole court.)
  halfAt() {
    const H = this.court.hoops, full = this.full, was = this.wasFull; this.wasFull = full; if (H.length < 2 || full) return; const p = this.players.length === 1 ? this.me : null, b = this.ball;
    if (was) { this.side = nearer(H, b.b.p[0], b.b.p[2]); return; }
    if (!p || p.shot || p.intent || b.how === "shot") return; const k = nearer(H, p.x, p.z), s = this.side ?? 0; if (k !== s && rimDist(H[k], p.x, p.z) < rimDist(H[s], p.x, p.z) - 1) this.side = k;
  }
  //: Does ``p`` have to take the ball back behind the line before anybody of theirs may shoot? After every change of sides at one basket.
  mustClear(p) { return this.clear && !this.full && this.ball.by === p; }
  behind(p) { return isThree(this.court, this.hoopOf(p), p.x, p.z); }
  //: Cleared: somebody of theirs has it behind the line, carried there or passed there.
  clearing() { const p = this.ball.by; if (!this.clear) return; if (this.full || this.alone || (p && p.team === this.poss && this.behind(p))) this.clear = false; }
  hoopOf(p) { const H = this.court.hoops; return this.full ? H[p.team === 0 ? 1 : 0] : H[this.side ?? 0]; }
  against(p) { return this.players.filter((o) => o.team !== p.team); }
  mates(p) { return this.players.filter((o) => o !== p && o.team === p.team); }
  get alone() { return this.players.every((p) => p.team === this.players[0].team); }
  add(o) {
    const n = [0, 1].map((t) => this.players.filter((p) => p.team === t).length), p = new Player(this.M, { ...o, team: o.team ?? (n[0] <= n[1] ? 0 : 1), id: o.id ?? this.players.length });
    this.players.push(p); if (o.human) this.me = p; this.halfAt(); if (!this.ball.by && this.players.length === 1) this.poss = p.team; return p;
  }
  remove(p) {
    if (this.ball.by === p) this.drop(p);
    this.players = this.players.filter((q) => q !== p); if (this.me === p) this.me = null; if (this.shooter === p) this.shooter = null; if (this.ball.to === p) this.ball.to = null;
    this.even();
  }
  //: Sides as even as they can be, moving as few as possible (never the one with the ball or the player).
  even() {
    const n = [0, 1].map((t) => this.players.filter((p) => p.team === t)); const big = n[0].length > n[1].length ? 0 : 1;
    if (n[big].length - n[1 - big].length < 2) return; const p = n[big].find((q) => q !== this.me && this.ball.by !== q && !q.busy); if (p) p.team = 1 - big;
  }
  // ---- the ball ----------------------------------------------------------------------------------------
  //: Not in use: lying at the side of the court.
  lie() { const C = this.court, h = C.hoops[0]; this.ball.b = makeBall(h.x - h.dir * 3.2, BALL_R, C.w / 2 + 0.55); Object.assign(this.ball, { by: null, how: "loose", to: null }); this.stale = true; }
  //: Put down by somebody going: rolling back a little toward the middle.
  drop(p) {
    const b = this.ball, a = Math.atan2(-b.b.p[0], -b.b.p[2]), v = 1.7; if (b.b.p[1] < BALL_R) b.b.p[1] = BALL_R;
    this.release("loose", p, [Math.sin(a) * v, Math.min(0, b.b.v[1] || 0), Math.cos(a) * v], [Math.cos(a) * v / BALL_R, 0, -Math.sin(a) * v / BALL_R]); p.mode = 0;
  }
  release(how, p, v, w) {
    const b = this.ball; b.how = how; b.by = null; b.to = null; b.tl = 0; b.b.v = [...v]; b.b.w = [...w]; b.b.acc = 0; b.b.rest = false; b.b.inNet = null; b.b.give = 0; b.from = p; b.t = this.t; this.stale = true; this.hear(how === "loose" ? "drop" : how, p);
  }
  loose(p, why) { const b = this.ball; b.by = null; b.how = "loose"; b.to = null; b.from = p; b.t = this.t; p.mode = 0; p.cross = 0; p.clock = 0; this.stale = true; this.hear(why, p); }
  hear(kind, p = null, speed = 1, at = null) { this.on?.({ kind, by: p, speed, at: at || [...this.ball.b.p] }); }
  got(p) {
    const old = this.poss; this.touch = p; this.poss = p.team; this.shooter = null; this.hear("catch", p); p.swiped = -9;
    if (old !== p.team || this.scored) { this.clear = !this.full && !this.alone; this.scored = null; }
    if (this.ball.pass) this.ball.pass = null;
  }
  //: A swipe that got there: does the ball come away?
  swipe(p) {
    const o = this.ball.by; if (!o || o.team === p.team) return false;
    const S = SIDE[p.act?.hand < 3 ? p.act.hand : p.hand], q = this.ball.b.p, d = handTo(p.B, S === SIDE[2] ? 2 : 1, q), front = Math.abs(wrap(Math.atan2(q[0] - p.x, q[2] - p.z) - p.yaw));
    if (d > 0.5) return false; const odds = stealOdds(p, o.seen(this), 0.5 + d, front); if (this.rng() > odds) return false;
    // Knocked loose, the way the hand was going, and away from who had it.
    const a = Math.atan2(p.x - o.x, p.z - o.z) + (this.rng() - 0.5) * 1.6, v = 1.8 + this.rng() * 1.4; o.mode = 0; o.pend = null; o.shot = null; o.intent = null; o.cross = 0; o.clock = 0;
    this.release("loose", p, [Math.sin(a) * v, 0.8, Math.cos(a) * v], [0, 0, 0]); this.hear("steal", p); return true;
  }
  //: How well a shot is contested as it goes: the nearest defender, and a jump lined up with it (0 to 1).
  contest(p) {
    let gap = 9, jump = 0; const h = this.hoopOf(p), b = Math.atan2(h.x - p.x, h.z - p.z);
    for (const o of this.against(p)) {
      const d = hyp(o.x - p.x, o.z - p.z), f = Math.abs(wrap(Math.atan2(o.x - p.x, o.z - p.z) - b)); if (d < gap) gap = f > 1.8 ? d + 0.7 : d;
      if (o.act?.kind === "contest" && d < 2.2) { const dt = Math.abs(o.B.at - o.act.key) / 30 / o.act.rate; jump = Math.max(jump, Math.exp(-((dt / 0.2) ** 2)) * clamp(1 - (d - 0.7) / 1.4, 0, 1) * (f > 1.5 ? 0.5 : 1) * (0.75 + 0.4 * o.skill.jump)); }
      // (A hand up from the ground is something, not a block: under half of what a jump well timed is.)
      if (o.act?.kind === "face" && d < 1.9) { const dt = Math.max(0, o.act.key - o.B.at) / 30 / o.act.rate; jump = Math.max(jump, 0.42 * Math.exp(-((dt / 0.2) ** 2)) * clamp(1 - (d - 0.8) / 1.1, 0, 1) * (f > 1.5 ? 0.4 : 1) * (0.7 + 0.5 * o.skill.defend)); }
    }
    return { gap, jump: Math.min(1, jump) };
  }
  atLine(p) { const h = this.hoopOf(p); return this.alone && Math.abs(p.x - h.ft) < 0.45 && Math.abs(p.z - h.z) < 0.6; }
  shotUp(p, S) {
    this.shooter = null; const h = S.h; this.last = { by: p, t: this.t, two: isThree(this.court, h, S.from[0], S.from[1]) && S.act !== "layup", h: this.court.hoops.indexOf(h), act: S.act, odds: S.odds, zone: zoneOf(S.bar, S.let), will: S.will, contest: S.contest, d: S.d };
    if (p === this.me) this.note = { t: this.t, zone: this.last.zone, early: S.let < S.bar.mid, odds: S.odds, contest: S.contest };
  }
  //: Nobody through anybody, a post, or the edge of the pad.
  solid(p, ex, ez, dt) {
    for (const o of this.players) { if (o === p) continue; const dx = p.x - o.x, dz = p.z - o.z, d = hyp(dx, dz), r = 0.52; if (d < r && d > 1e-4) { const k = Math.min(r - d, 2.6 * dt); ex += (dx / d) * k; ez += (dz / d) * k; } }
    for (const h of this.court.hoops) { const dx = p.x - h.pole.x, dz = p.z - h.pole.z, d = hyp(dx, dz), r = 0.4; if (d < r && d > 1e-4) { ex += (dx / d) * (r - d); ez += (dz / d) * (r - d); } }
    const X = this.env.box, m = (p.room = clamp((p.room ?? 0.3) + ((p.has(this) ? 0.95 : 0.3) - (p.room ?? 0.3) > 0 ? 1.4 : -1.4) * (dt || 1 / 60), 0.3, 0.95)); if (p.x + ex < X.x0 + m) ex = X.x0 + m - p.x; if (p.x + ex > X.x1 - m) ex = X.x1 - m - p.x; if (p.z + ez < X.z0 + m) ez = X.z0 + m - p.z; if (p.z + ez > X.z1 - m) ez = X.z1 - m - p.z;
    return [ex, ez];
  }
  //: As posed: whoever is into somebody else is moved out of them, the one who can best give way (in the air,
  //: or with the shot going up, they do not) the most, and stops coming at them.
  apart(dt) {
    const L = this.players, o = this.sep ||= [0, 0]; for (const p of L) p.walls.length = 0;
    for (let i = 0; i < L.length; i += 1) for (let j = i + 1; j < L.length; j += 1) {
      const p = L[i], q = L[j]; if (Math.abs(p.B.x - q.B.x) + Math.abs(p.B.z - q.B.z) > 2.1 || !clearOf(p, q, o)) continue;
      const l = hyp(o[0], o[1]) || 1, nx = o[0] / l, nz = o[1] / l, give = (a) => (a.air ? 0.15 : a.act ? 0.45 : this.ball.by === a ? 0.6 : 1), a = give(p), b = give(q), deep = Math.max(0, l - 0.05), k = Math.min(l * (1 - Math.exp(-dt * 9)) + deep * 0.3, 3.6 * dt) / (a + b);
      p.nudge(nx * k * a, nz * k * a, nx, nz); q.nudge(-nx * k * b, -nz * k * b, -nx, -nz);
    }
    // The ball somebody has is part of them: nobody stands in it.
    const h = this.ball.by; if (h) for (const q of L) {
      if (q === h || Math.abs(q.B.x - h.B.x) + Math.abs(q.B.z - h.B.z) > 2.4) continue; const l = offBall(this.ball.b.p, q, o); if (!l) continue;
      const nx = o[0] / l, nz = o[1] / l, a = q.act || q.team === h.team ? 0.6 : 0.85, k = Math.min(l * 0.3, 3 * dt); q.nudge(nx * k * a, nz * k * a, nx, nz); if (this.ball.how === "hand") h.nudge(-nx * k * (1 - a), -nz * k * (1 - a), -nx, -nz);
    }
  }
  // ---- the player at the keys ---------------------------------------------------------------------------
  //: ``input``: {x, z (the way the keys ask, court frame, up to 1), aim (the way the view looks, court yaw),
  //: sprint, shoot (held: Q), jump (held: Space), pass, fake, change (true on the frame each is pressed)}. With the ball in
  //: hand the jump is a shot too, so either key shoots; without it Q does nothing until they have it.
  play(p, I) {
    const own = p.has(this), s = hyp(I.x, I.z), top = I.sprint ? 6.6 : own ? 3.1 : 3.6, h = this.hoopOf(p), w = p.want;
    w.x = I.x * top; w.z = I.z * top; w.sprint = Boolean(I.sprint); const go = Math.atan2(I.x, I.z), foe = this.ball.by && this.ball.by.team !== p.team ? this.ball.by : null;
    w.guard = !own && Boolean(foe) && !I.sprint && hyp(foe.x - p.x, foe.z - p.z) < 5;
    const off = Math.abs(wrap(go - I.aim)); if (!p.pend?.stop && !(p.pend?.kind === "pass")) w.face = w.guard ? Math.atan2(foe.x - p.x, foe.z - p.z) : s > 0.3 && (off < 1.25 || !own) ? go : I.aim;
    const b = Math.atan2(h.x - p.x, h.z - p.z), a = wrap(I.aim - b), far = rimDist(h, p.x, p.z), side = assist(a, far);
    // (Standing, a ball coming loose near them is what they turn to.)
    const q = this.ball.b.p; if (!own && !this.ball.by && s < 0.3 && !p.pend && hyp(q[0] - p.x, q[2] - p.z) < 3.2) w.face = Math.atan2(q[0] - p.x, q[2] - p.z);
    const was = this.was, shoot = own && Boolean(I.shoot || I.jump);
    if (own) {
      // (Kept while it is held: pressed before the ball came, in the middle of a catch, or from behind the board, the shot goes
      // as soon as it can. The jump that won a rebound is not a shot: Space has to be pressed again.)
      if ((I.shoot && !(was.shoot && was.own)) || (I.jump && !was.jump)) this.wants = true; if (!shoot || p.shot?.gone) this.wants = false;
      if (this.wants && !p.busy) { const D = p.shoot(this, { side: Math.abs(a) < 1 && far < 5.2 && s > 0.3 ? 0 : side }); this.why = D.act ? null : D.why; }
      if (I.pass && p.pend?.kind !== "shot") { const m = this.target(p, I.aim); if (m) p.pass(this, m); }
      if (I.fake) p.fake(this);
      if (I.change) p.change(this);
    } else {
      this.wants = false; if (I.jump && !was.jump) { if (p.act?.get && !p.act.done) { p.act = null; p.snatch = 0; } p.jump(this); }   // (waiting under it no longer: up for it)
      if (I.change) p.swipe(this);
      if (this.shooter && !p.busy) p.face(this);
      if (I.pass) this.call(p);
      this.fetch(p, false);
    }
    if (!shoot && (was.go || p.intent)) p.letGo(this);
    this.was = { shoot: Boolean(I.shoot), jump: Boolean(I.jump), own, go: shoot };
  }
  //: Asked for by ``p``: whoever of their side has the ball gives it to them (brain.mjs asked), as soon as it can be thrown.
  //: (It was only a little more likely before: asked or not, one time in four within three seconds.)
  call(p) {
    p.calls = this.t; const by = this.ball.by; if (!by || by === p || by.team !== p.team) return false;
    by.asked = { p, t: this.t }; p.gesture("call_a"); return true;
  }
  //: What the player at the keys could do with one key just now (TIPS), for the line over the keys: said by the page and by Unreal alike.
  tip() {
    const p = this.me, by = this.ball.by, q = this.ball.b.p; if (!p) return 0; if (by === p) return this.mustClear(p) ? 6 : p.shot?.gone ? 0 : 1;
    if (by && by.team === p.team) return 2; const d = by ? hyp(by.x - p.x, by.z - p.z) : hyp(q[0] - p.x, q[2] - p.z);
    if (by) return by.shot && !by.shot.gone ? (d < 2.8 ? 4 : 0) : d < 2 ? 3 : 0;
    return this.ball.how !== "pass" && d < 4.5 && q[1] > 1.3 ? 5 : 0;
  }
  //: Who a pass would go to: the team mate nearest the way they look.
  target(p, aim) { let best = null, c = 1.25; for (const m of this.mates(p)) { const d = hyp(m.x - p.x, m.z - p.z), a = Math.abs(wrap(Math.atan2(m.x - p.x, m.z - p.z) - aim)); if (d > 1 && a + d * 0.01 < c) { c = a + d * 0.01; best = m; } } return best; }
  //: What the ball would do now, as a line from the player: a pass to who they look at, or the arc of a shot.
  guess(p, aim) {
    if (!p.has(this) || p.shot?.gone) return null; const h = this.hoopOf(p), a = wrap(aim - Math.atan2(h.x - p.x, h.z - p.z)), m = this.target(p, aim), am = m ? Math.abs(wrap(Math.atan2(m.x - p.x, m.z - p.z) - aim)) : 9;
    const shooting = p.shot || p.pend?.kind === "shot", hand = [p.B.wp[60] ?? p.x, 0, 0]; void hand;
    if (!shooting && m && am < 0.35 && (am < Math.abs(a) || Math.abs(a) > 0.6)) { const D = { kind: "pass" }, from = [...this.ball.b.p]; from[1] = 1.25 * p.k; return { kind: "pass", to: m, pts: throwPass(from, [m.x, 1.3 * m.k, m.z], D.kind).line, good: true }; }
    if (this.mustClear(p)) return null;   // (no shot from here yet: no line to the rim)
    const L = shooting && p.intent ? p.intent.D : chooseShot(p.seen(this), h, this.against(p).map((o) => o.seen(this))), side = p.intent ? p.intent.side : assist(a, rimDist(h, p.x, p.z)), y = (L.act === "layup" ? 2.45 : 2.25) * p.k, f = Math.atan2(h.x - p.x, h.z - p.z) + side;
    return { kind: "shot", act: L.act, pts: arcLine([p.x + Math.sin(f) * 0.3, y, p.z + Math.cos(f) * 0.3], h, side, L.act || "jumper"), good: Math.abs(side) < 0.03 };
  }
  // ---- getting to a ball nobody has ----------------------------------------------------------------------
  //: Take it if a captured move, or a hand, gets there from here; else (``go``) run to where it can be met.
  fetch(p, go = true, sure = true) {
    const b = this.ball; if (b.how === "pass" && b.to === p && p.act?.kind === "gesture") p.end(this);   // (an arm up for it comes down to take it)
    if (b.by || p.busy || p.snatch || (b.from === p && this.t - b.t < 0.45)) return false;
    if (b.how === "shot" && b.b.p[1] > 2.9 && b.b.v[1] > 0) { if (go) this.under(p); return false; }
    if ((p.tried ?? -1) < this.t && sure) {
      p.tried = this.t + 0.07; const q = b.b.p, near = hyp(q[0] - p.x, q[2] - p.z) < 5 + hyp(b.b.v[0], b.b.v[2]) * 0.6;
      if (near) {
        const P = p.intercept(this, b.how === "pass" ? ["catch"] : ["catch", "rebound", "pick"]); if (P) { p.take(P); return true; }
        if (p.within(this)) { p.snatch = 0.17; return true; }
      }
    }
    if (go) this.under(p); return false;
  }
  //: Run to the soonest place the ball can be met.
  under(p) {
    const T = this.track, top = 4.4 + p.skill.speed * 1.4; let P = null, t = 0;
    for (t = 0; t <= 1.7; t += 0.1) { const q = T.at(t); if (!q) break; P = q; if (q[1] < 2.15 * p.k && hyp(q[0] - p.x, q[2] - p.z) - 0.6 < top * Math.max(0, t - 0.15)) break; }
    if (!P) P = this.ball.b.p; const dx = P[0] - p.x, dz = P[2] - p.z, d = hyp(dx, dz), l = d - 0.62, s = clamp(l * 3.2, -1.5, top); p.want.x = (dx / (d || 1)) * s; p.want.z = (dz / (d || 1)) * s; p.want.sprint = l > 1.2; p.want.guard = false;
    p.want.face = Math.atan2(this.ball.b.p[0] - p.x, this.ball.b.p[2] - p.z);
  }
  // ---- a moment -----------------------------------------------------------------------------------------
  step(dt, input = null) {
    this.was ||= { shoot: false, jump: false, own: false, go: false }; let left = Math.min(0.1, dt); let I = input;
    while (left > 1e-5) { const d = Math.min(1 / 45, left); this.tick(d, I); left -= d; if (I) I = { ...I, pass: false, fake: false, change: false }; }
    const p = this.me; if (p && input) { this.line = this.guess(p, input.aim); const S = p.shot; this.meter = S && p.intent !== undefined ? { at: S.gone ? S.let : S.at || 0, bar: S.bar, gone: S.gone, col: barColour(S.bar, S.gone ? S.let : S.at || 0), hard: S.hard } : p.pend?.kind === "shot" ? { at: 0, bar: null, wait: true } : null; }
    else { this.line = this.meter = null; }
  }
  tick(dt, input) {
    this.t += dt; const b = this.ball, T = this.track, env = this.env;
    if (!b.by) { T.age += dt; if (this.stale || T.age > 0.9) { T.make(b.b, env); this.stale = false; } }
    this.shooter = b.by && b.by.shot && !b.by.shot.gone ? b.by : null;
    if (this.players.length > 1 && this.t > (this.look ?? 0)) { this.look = this.t + 0.5; this.even(); }
    for (const p of this.players) {
      if (p === this.me && input) this.play(p, input); else think(p, this, dt);
      this.dribble(p, dt); p.step(dt, this);
      const [ex, ez] = this.solid(p, 0, 0, dt); if (ex || ez) { p.x += ex; p.z += ez; p.B.x += ex; p.B.z += ez; }
    }
    if (b.how !== "hand") {
      const hit = b.b.v[1]; void hit; runBall(b.b, env, dt, (k, s, q, h) => this.met(k, s, q, h)); if (b.by) { b.tl -= dt; b.by.steer(this); } else this.touching(dt);
    }
    this.halfAt(); this.clearing();
    if (this.players.length > 1) this.apart(dt);
    for (const p of this.players) p.hands(dt, this);
    if (this.players.length > 1) for (const p of this.players) keepHands(p, this.players, dt, p.grasp(this));
    if (!b.by && !this.players.length && hyp(...b.b.v) < 0.02) b.b.rest = true;
    if (this.over && this.t > this.over) { this.over = 0; this.score = [0, 0]; }
  }
  //: Whether to start a dribble, or be made to pick it up.
  dribble(p, dt) {
    if (!p.has(this)) { p.risk = 0; return; }
    const s = hyp(p.want.x, p.want.z), b = this.ball;
    if (p.mode === 3 && !p.act && !p.pend && s > 0.4) {
      // (With the ball to be taken back and nobody to give it to, they may start again: it could neither be shot nor moved.)
      if (p.used && this.t - (p.caught || 0) > (this.alone ? 0.6 : this.mustClear(p) ? (this.mates(p).length ? 2.5 : 1) : 1e9)) p.used = false;
      if (!p.used) { const o = pressureOn(p.seen(this), this.against(p).map((q) => q.seen(this)), this.hoopOf(p)); let m = p.hand; if (o.near && o.gap < 1.8 && p.skill.handle > 0.35) m = p.localOf(o.near.x, o.near.z)[0] > 0 ? 1 : 2; p.grip(m, b); p.clock = 0; const f = p.find(this, true); if (f >= 0) p.B.jump(f, 0.12); p.began = this.t; }
    }
    if (p.dribbling && !p.act) {
      const r = stealRisk(p.seen(this), this.against(p).map((o) => o.seen(this)), b.b.p); p.odds = r; p.risk = r > 0.6 ? p.risk + dt : Math.max(0, p.risk - dt * 2);
      if (p.risk > 0.25 && !p.busy) this.pickUp(p);
    }
  }
  //: Stop the dribble: both hands on it.
  pickUp(p) { if (!p.dribbling || p.busy) return; p.wait({ kind: "pickup", ball: true, stop: true, late: 0.9, ready: () => this.ball.how === "hand", go: () => { p.used = true; p.grip(3, this.ball); p.clock = 0; p.want.x = p.want.z = 0; p.risk = 0; const f = p.find(this, true); if (f >= 0) p.B.jump(f, 0.12); this.hear("pickup", p); } }); }
  met(kind, speed, q, h) {
    if (kind === "score") { this.count(h); return; }
    this.hear(kind, null, speed, [...q]); if (kind !== "ground" && this.ball.how === "shot") this.ball.touched = true;
    if (kind === "ground" && !this.ball.by && this.ball.how !== "loose") { if (this.ball.how === "pass" && !this.ball.bounced) this.ball.bounced = true; else { this.ball.how = "loose"; this.stale = true; } }
  }
  count(h) {
    const L = this.last; if (!L || this.t - L.t > 6 || L.done || L.h !== h) return; L.done = true; const n = L.two ? 2 : 1, team = L.by.team; this.score[team] += n; this.scored = { t: this.t, team, n, by: L.by }; this.hear("score", L.by, n);
    if (L.by !== this.me && this.rng() < 0.3 && L.two) L.by.cheer = this.t + 0.5;
    if (!this.alone) this.poss = 1 - team; if (this.score[team] >= TO && !this.over) { this.over = this.t + 6; this.hear("win", L.by, team); }
  }
  //: A ball in the air against the people in its way: a block, a knock, or nothing.
  touching() {
    const b = this.ball, q = b.b.p;
    for (const p of this.players) {
      if (p === b.from && this.t - b.t < 0.6) continue;
      if (b.how === "shot" && p.act?.kind === "contest" && this.t - b.t < 0.5 && p.team !== b.from?.team) {
        for (const h of [1, 2]) { const V = this.hv ||= [0, 0, 0], d = Math.max(1e-3, handTo(p.B, h, q, V)), [dx, dy, dz] = V; if (d < BALL_R + 0.045) { const v = b.b.v; let n = (v[0] * dx + v[1] * dy + v[2] * dz) / d;
          // (A hand on it from in front as it goes is a block as much as one it flies up into: it is slapped down and back.)
          if (n >= 0 && this.t - b.t < 0.12) { const f = Math.atan2(b.from.x - p.x, b.from.z - p.z) + (this.rng() - 0.5) * 1.8; v[0] = Math.sin(f) * 2.4; v[1] = 0.8; v[2] = Math.cos(f) * 2.4; n = 0; b.how = "loose"; b.blocked = p; if (this.last) this.last.done = true; this.stale = true; this.hear("block", p); return; }
          if (n < 0) { v[0] -= 1.5 * n * dx / d; v[1] -= 1.5 * n * dy / d; v[2] -= 1.5 * n * dz / d; v[0] *= 0.6; v[2] *= 0.6; b.how = "loose"; b.blocked = p; this.last && (this.last.done = true); this.stale = true; this.hear("block", p); return; } } }
      }
      if (p.act?.get || p.act?.grab || p.snatch || p === b.to || (p.human && p.w[1] + p.w[2] > 0.5)) continue;
      if (bumpBall(b.b, p.B.x, p.B.z, 0.17, 1.55 * p.k, p.vx, p.vz)) { this.stale = true; if (b.how === "pass") b.how = "loose"; this.hear("body", p); }
    }
  }
}
//: The help the aim gets ``d`` metres from the rim. A view that means the hoop is put on it: any way at all right under
//: it, where a step changes the bearing by half a turn, 55 degrees each side at 5 m, 20 from 9 m; a little past that,
//: part of the way; past that it is theirs.
export function assist(a, d = 9) {
  const m = Math.abs(a), cone = d < 2.6 ? Math.PI : d < 5 ? 1.7 - (d - 2.6) / 2.4 * 0.74 : 0.96 - Math.min(1, (d - 5) / 4) * 0.61;
  return m <= cone ? 0 : m < cone + 0.36 ? Math.sign(a) * (m - cone) * 0.55 : a;
}
//: What tip() says: [the key, what it does].
export const TIPS = [null, ["Q", "hold to shoot, let go in the green"], ["E", "ask for the ball"], ["X", "steal"], ["Space", "jump and block"], ["Space", "jump for the rebound"], ["", "take it back behind the three-point line, then shoot"]];
const nearer = (H, x, z) => (rimDist(H[0], x, z) <= rimDist(H[1], x, z) ? 0 : 1);
export { TAG, barAt, inBounds };
