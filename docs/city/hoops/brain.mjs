// What somebody on the court means to do next (docs/180 section 7): with the ball, without it, guarding,
// and going for a ball nobody has. They only mean it: whether and how it is done is decide.mjs's. Pure.

import { rimDist } from "./court.mjs";
import { chooseShot, laneOpen, pressureOn } from "./decide.mjs";
import { clamp, wrap } from "./motion.mjs";
import { hardness } from "./shot.mjs";

const hyp = Math.hypot;
//: Where people stand round the arc, as angles off the hoop's own axis, and how far out.
const SPOTS = [[0, 1.02], [0.72, 1.02], [-0.72, 1.02], [1.32, 0.95], [-1.32, 0.95], [0.42, 0.62], [-0.42, 0.62]];
export function spotAt(g, h, k) { const [a, r] = SPOTS[k % SPOTS.length], R = g.court.arc * r + 0.1, X = g.court; return [h.x - h.dir * Math.cos(a) * R, clamp(h.z + Math.sin(a) * R, -X.w / 2 + 0.5, X.w / 2 - 0.5)]; }

function run(p, x, z, top, face = null, near = 0.25) {
  const dx = x - p.x, dz = z - p.z, d = hyp(dx, dz), s = d < near ? 0 : Math.min(top, (d - near * 0.5) * 2.6), w = p.want; w.x = d ? (dx / d) * s : 0; w.z = d ? (dz / d) * s : 0; w.sprint = s > 3.8;
  const go = Math.atan2(dx, dz); w.face = face !== null && (s < 2.6 || Math.abs(wrap(go - face)) > 2.2) ? face : s > 0.4 ? go : (face ?? w.face); return d;
}
const to = (p, x, z) => Math.atan2(x - p.x, z - p.z);

export function think(p, g, dt) {
  const b = g.ball, h = g.hoopOf(p), w = p.want; p.mind = (p.mind ?? 0) - dt; w.guard = false;
  if (p.leaving) { if (b.by === p) { if (!p.busy) g.drop(p); } else run(p, p.leaving[0], p.leaving[1], 1.7, null, 0.4); return; }
  if (p.cheer && g.t > p.cheer) { p.cheer = 0; if (!p.busy && b.by !== p) p.gesture(g.rng() < 0.5 ? "cheer_a" : "cheer_b"); }
  if (b.by === p) return withBall(p, g, h);
  p.plan2 = null; p.asked = null;
  if (!b.by) return forIt(p, g, h);
  if (b.by.team === p.team) return without(p, g, h);
  return guarding(p, g, h, dt);
}

// ---- the ball in their hands -----------------------------------------------------------------------------
function worth(p, g, h, others, x = p.x, z = p.z) {
  // (About what a shot from here is worth: how likely, by one or two.)
  const s = p.seen(g), d = rimDist(h, x, z), P = pressureOn({ ...s, x, z }, others, h), H = hardness({ act: d < 2 ? "layup" : "jumper", d, gap: P.gap });
  return (0.86 - 0.62 * H) * (0.6 + 0.75 * p.skill.shoot) * (d > g.court.arc ? 1.75 : 1);
}
//: Somebody on their side has asked for it: it goes to them as soon as it can be thrown, whatever else was in mind (a shot
//: already going up goes on). With a hand right in its way it waits, a second at most, and then goes over or under.
const ASKED = { keeps: 3, waits: 1 };
function given(p, g) {
  const A = p.asked; if (!A) return false; const m = A.p, d = hyp(m.x - p.x, m.z - p.z);
  if (g.t - A.t > ASKED.keeps || m.team !== p.team || !g.players.includes(m) || p.shot || p.act?.kind === "shot") { p.asked = null; return false; }
  if (p.pend?.kind === "pass") { if (p.pend.to === m) p.asked = null; return true; }
  if (p.act || d < 1.2) return true;
  if (p.pend) { p.pend = null; p.intent = null; }
  let line = 9; for (const o of g.against(p)) { const a = ((o.x - p.x) * (m.x - p.x) + (o.z - p.z) * (m.z - p.z)) / d, q = Math.abs((o.x - p.x) * (m.z - p.z) - (o.z - p.z) * (m.x - p.x)) / d; if (a > 0.3 && a < d - 0.3) line = Math.min(line, q); }
  p.want.x = p.want.z = 0; p.want.sprint = false; p.want.face = to(p, m.x, m.z);
  if ((line > 0.55 || g.t - A.t > ASKED.waits) && p.pass(g, m).act) p.asked = null;
  return true;
}
function withBall(p, g, h) {
  if (given(p, g)) return;
  const w = p.want, others = g.against(p).map((o) => o.seen(g)), s = p.seen(g), P = pressureOn(s, others, h), d = rimDist(h, p.x, p.z), held = g.t - (p.caught || 0), M = p.plan2 ||= { t: g.t, what: null };
  if (p.shot || p.act?.kind === "shot") return; if (p.pend) { if (p.pend.kind === "shot" && !p.pend.stop) drive(p, h, others); return; }
  // Won off the other side: out behind the line with it first (game.mjs clearing says when it is), or to somebody who stands there.
  if (g.mustClear(p)) {
    M.out = true; if (p.mode === 3 && p.used) { w.x = w.z = 0; const m = held > 0.4 && outlet(p, g, true); if (m) { p.pass(g, m); return; } }
    else if (p.mind <= 0) { p.mind = 0.4; const m = held > 0.5 && outlet(p, g, false); if (m && g.behind(m) && g.rng() < 0.3 + 0.4 * p.skill.pass) { p.pass(g, m); return; } }
    // (Round the court side of the hoop, never along the fence behind it.)
    const off = clamp(Math.atan2(p.z - h.z, -h.dir * (p.x - h.x)), -1.1, 1.1), r = g.court.arc + 0.6; run(p, h.x - h.dir * Math.cos(off) * r, clamp(h.z + Math.sin(off) * r, -g.court.w / 2 + 0.7, g.court.w / 2 - 0.7), 4); return;
  }
  if (M.out) { M.out = false; p.mind = 0.5 + g.rng() * 0.8; M.what = "wait"; }
  if (g.alone) return shootAround(p, g, h, d);
  if (p.mind <= 0) {
    p.mind = 0.22 + g.rng() * 0.2; const late = clamp((held - 5) / 7, 0, 1), here = worth(p, g, h, others);
    // Somebody better placed?
    const m = outlet(p, g, false), there = m ? worth(m, g, h, others, m.x, m.z) : 0;
    const D = chooseShot(s, h, others), lane = laneOpen(s, others, h, 0.75);
    if (D.act === "layup" || (D.act === "floater" && g.rng() < 0.5) || (D.act === "turnlayup" && d < 1.8)) { p.shoot(g, { slip: p.slip(g) }); return; }
    if (d < 2.4 && D.act && held > 0.25 && g.rng() < 0.6) { p.shoot(g, { slip: p.slip(g) }); return; }
    if (m && (there > here + 0.16 - late * 0.1 || P.crowd > 0.75 || p.used) && g.rng() < 0.5 + 0.4 * p.skill.pass) { p.pass(g, m); return; }
    if (D.act && D.act !== "stepback" && here > 0.9 - late * 0.55 - 0.25 * (p.used ? 1 : 0) - (P.gap > 2 ? 0.3 : 0) - 0.24 * (p.skill.shoot - p.skill.speed) && d < g.court.arc + 1.4 && g.rng() < 0.55) { if (P.gap < 1.6 && !p.used && g.rng() < 0.22) p.fake(g); else p.shoot(g, { slip: p.slip(g) }); return; }
    if (p.used && held > 2.5 && d > 9) { const q = outlet(p, g, true); if (q) { p.pass(g, q); return; } }
    // (Picked up too far out to shoot, and nobody to give it to: a street game lets them start again.)
    if (p.used && d > FAR) { if (held > 4) p.used = false; return; }
    if (p.used && held > 2 && D.act) { p.shoot(g, { slip: p.slip(g) }); return; }
    if (!p.used) {
      M.what = g.rng() < (lane ? 0.72 : 0.22) + 0.3 * (p.skill.handle - 0.3) ? "drive" : g.rng() < 0.6 ? "probe" : "wait"; M.side = g.rng() < 0.5 ? 1 : -1;
      if (P.gap < 1.5 && p.dribbling && g.rng() < 0.18 + 0.4 * p.skill.handle) p.change(g);
      if (held > 7) M.what = "drive"; p.mind += M.what === "drive" ? 0.35 : 0.3;
    }
  }
  if (p.mode === 3 && p.used) { w.x = w.z = 0; w.face = to(p, h.x, h.z); return; }
  if (M.what === "drive") return drive(p, h, others);
  if (M.what === "probe") { const a = to(h, p.x, p.z) + M.side * 0.5, r = clamp(d, 4.5, g.court.arc + 0.5); run(p, h.x + Math.sin(a) * r, h.z + Math.cos(a) * r, 2.6, to(p, h.x, h.z)); return; }
  if (d > g.court.arc + 1.6) { run(p, h.x - h.dir * (g.court.arc + 0.4), h.z + clamp(p.z, -3, 3), 3.4); return; }
  w.x = w.z = 0; w.face = to(p, h.x, h.z); w.sprint = false;
}
//: Nobody at the courts throws one up from further than this (m).
const FAR = 9.4;
//: At the rim, round whoever is in the way.
function drive(p, h, others) {
  const dx = h.x - p.x, dz = h.z - p.z, d = hyp(dx, dz) || 1; let a = Math.atan2(dx, dz);
  for (const o of others) { const ox = o.x - p.x, oz = o.z - p.z, od = hyp(ox, oz), ang = wrap(Math.atan2(ox, oz) - a); if (od < 2.4 && od < d && Math.abs(ang) < 0.7) a -= (Math.sign(ang) || 1) * (0.7 - Math.abs(ang)) * clamp(1.7 - od * 0.5, 0.3, 1.2); }
  const s = d > 1.2 ? 5 : 2, w = p.want; w.x = Math.sin(a) * s; w.z = Math.cos(a) * s; w.sprint = true; w.face = a;
}
function outlet(p, g, any) {
  let best = null, c = any ? -9 : 0.15; const foes = g.against(p);
  for (const m of g.mates(p)) {
    if (m.act && m.act.kind !== "gesture") continue; const dx = m.x - p.x, dz = m.z - p.z, d = hyp(dx, dz); if (d < 1.8 || d > (any ? 17 : 12)) continue; let line = 9, gap = 9;
    for (const o of foes) { const a = ((o.x - p.x) * dx + (o.z - p.z) * dz) / d, q = Math.abs((o.x - p.x) * dz - (o.z - p.z) * dx) / d; if (a > 0.3 && a < d) line = Math.min(line, q + (a < 1 ? 0.5 : 0)); gap = Math.min(gap, hyp(o.x - m.x, o.z - m.z)); }
    const v = Math.min(1, line / 1.2) * 0.6 + Math.min(1, gap / 2.5) * 0.6 - d * 0.03 + (m.calls > g.t - 1.5 ? 0.6 : 0) - (line < 0.5 ? 1 : 0) - 0.35; if (v > c) { c = v; best = m; }
  }
  return best;
}
//: By themself: a spot, a shot, after the ball, another spot; now and then in for a lay-up.
function shootAround(p, g, h, d) {
  const M = p.plan2; if (!M.spot) { const lay = g.rng() < 0.3; M.lay = lay; const k = Math.floor(g.rng() * 7), a = SPOTS[k][0], r = lay ? 6 : clamp((2.6 + g.rng() * (g.court.arc - 1.8)) * (0.75 + 0.35 * p.skill.shoot), 2.4, g.court.arc + 0.5); M.spot = [h.x - h.dir * Math.cos(a) * r, clamp(h.z + Math.sin(a) * r, -g.court.w / 2 + 0.6, g.court.w / 2 - 0.6)]; M.rest = 0.3 + g.rng() * 1.6; }
  if (M.go) { drive(p, h, []); if (chooseShot(p.seen(g), h, []).act === "layup") p.shoot(g, { slip: p.slip(g) }); else if (d < 1.4) p.shoot(g, { slip: p.slip(g) }); return; }
  if (run(p, M.spot[0], M.spot[1], 3, d < 4 ? null : to(p, h.x, h.z), 0.45) > 0.7) return;
  if (M.at === undefined) M.at = g.t; if (g.t - M.at < M.rest) { if (g.rng() < 0.004 && p.dribbling) p.change(g); return; }
  if (M.lay) M.go = true; else if (Math.abs(wrap(to(p, h.x, h.z) - p.yaw)) < 0.9) p.shoot(g, { slip: p.slip(g) }); else p.want.face = to(p, h.x, h.z);
}

// ---- nobody's ball -----------------------------------------------------------------------------------------
function forIt(p, g, h) {
  const b = g.ball, q = b.b.p; if (p.busy) return;
  if (b.how === "pass") {
    if (b.to === p) { g.fetch(p, true); p.want.face = to(p, q[0], q[2]); return; }
    // In its way by luck or judgement: some of them get a hand to it.
    if (b.from && b.from.team !== p.team) { if (p.eye !== b.t) { p.eye = b.t; p.sees = g.rng() < 0.12 + 0.4 * p.skill.defend; } if (p.sees && g.fetch(p, false)) return; return guarding(p, g, h, 0); }
    return without(p, g, h);
  }
  // A shot up or a ball loose: the nearest of each side goes for it, the next goes to the rim, the rest hold their places.
  const L = g.track.at(b.how === "shot" ? Math.min(1.7, 0.9) : 0.4) || q, dist = (o) => hyp(o.x - L[0], o.z - L[2]) - (o === b.from && b.how === "shot" ? -0.8 : 0), mine = g.players.filter((o) => o.team === p.team && o !== g.me && !o.leaving).sort((a, c) => dist(a) - dist(c)), k = mine.indexOf(p);
  if (g.scored && !g.alone && p.team === g.scored.team) { const s = spotAt(g, h, k); run(p, s[0], s[1], 2.4, to(p, q[0], q[2]), 0.5); return; }
  if (k === 0 || g.alone) { if (b.how === "shot" && b.b.v[1] > 0) { run(p, h.x - h.dir * 1.6, h.z + Math.sign(p.z - h.z || 1) * 0.7, 4, to(p, q[0], q[2]), 0.4); return; } g.fetch(p, true); return; }
  if (k === 1 && b.how === "shot") { run(p, h.x - h.dir * 1.9, h.z - Math.sign(p.z - h.z || 1) * 0.6, 4, to(p, q[0], q[2]), 0.4); g.fetch(p, false); return; }
  if (g.fetch(p, false)) return;
  const s = spotAt(g, h, k + 1); run(p, s[0], s[1], 2.6, to(p, q[0], q[2]), 0.6);
}

// ---- off the ball ------------------------------------------------------------------------------------------
function without(p, g, h) {
  // (While it is being taken back they wait for it behind the line too, and nobody cuts.)
  const out = g.clear && !g.full; if (p.busy) return; const o = g.ball.by || g.ball.from; if (p.mind <= 0 || p.spot === undefined || (out && (p.cut || p.spot > 4))) {
    p.mind = 1.4 + g.rng() * 2.4; const mates = g.mates(p), free = SPOTS.map((_, k) => { const s = spotAt(g, h, k); let c = hyp(s[0] - p.x, s[1] - p.z) * 0.12 + g.rng() * 0.6 + (k > 4 ? (out ? 9 : 0.5) : 0); for (const m of mates) { const d = hyp(m.x - s[0], m.z - s[1]); if (d < 3) c += (3 - d) * 0.6; if (m.spot === k) c += 1; } return [c, k]; }).sort((a, b) => a[0] - b[0]);
    p.spot = free[0][1]; p.cut = !out && g.rng() < 0.16 && p.x !== o?.x; if (p.cut) p.mind = 1.3;
  }
  const s = p.cut ? [h.x - h.dir * 0.9, h.z + (p.z > h.z ? 0.7 : -0.7)] : spotAt(g, h, p.spot); run(p, s[0], s[1], p.cut ? 5 : 3, o ? to(p, o.x, o.z) : null, 0.35);
}

// ---- guarding ------------------------------------------------------------------------------------------------
export function marks(g, team) {
  // Who has whom: the nearest pairs first; one with nobody helps by the rim.
  const D = g.players.filter((p) => p.team === team), O = g.players.filter((p) => p.team !== team), out = new Map(), all = [];
  for (const d of D) for (const o of O) all.push([hyp(d.x - o.x, d.z - o.z) - (d.mark === o ? 1.6 : 0) - (g.ball.by === o ? 0.7 : 0), d, o]); all.sort((a, b) => a[0] - b[0]);
  const had = new Set(); for (const [, d, o] of all) if (!out.has(d) && !had.has(o)) { out.set(d, o); had.add(o); } for (const d of D) d.mark = out.get(d) || null; return out;
}
function guarding(p, g, h, dt) {
  const b = g.ball, by = b.by || b.from; if (!g.marked || g.t > g.marked[p.team]) { (g.marked ||= [0, 0])[p.team] = g.t + 0.4; marks(g, p.team); }
  if (p.busy) return; const m = p.mark, w = p.want, H = by ? g.hoopOf(by) : h;
  if (!m) { run(p, H.x - H.dir * 1.8, H.z, 3.4, by ? to(p, by.x, by.z) : null, 0.4); w.guard = hyp(w.x, w.z) < 3; return; }
  const on = m === b.by, bx = H.x - m.x, bz = H.z - m.z, d = hyp(bx, bz) || 1, far = d > g.court.arc + 1.2, tight = on ? (m.mode === 3 && m.used ? 0.75 : far ? 1.7 : 1.15 - 0.3 * p.skill.defend) : clamp(d * 0.32, 1, 2.6);
  // Between them and the hoop, a step the way they are going.
  let x = m.x + (bx / d) * tight + m.vx * 0.16, z = m.z + (bz / d) * tight + m.vz * 0.16;
  if (!on && by) { x += (by.x - m.x) * 0.12; z += (by.z - m.z) * 0.12; }
  const gap = run(p, x, z, 5.4, to(p, on ? m.x : (by || m).x, on ? m.z : (by || m).z), on ? 0.12 : 0.3); w.guard = gap < 2.2 && hyp(w.x, w.z) < 4.3;
  if (!on) return; const near = hyp(m.x - p.x, m.z - p.z);
  // Up with the shot, as near to its letting go as they can judge.
  if (m.shot && !m.shot.gone && near < 2.1) {
    if (p.eye !== m.shot.t0) { p.eye = m.shot.t0; p.sees = g.rng() < 0.35 + 0.5 * p.skill.defend; p.late = (g.rng() + g.rng() - 1) * 0.34 * (1.15 - p.skill.defend); }
    const left = (m.act.key - m.B.at) / 30 / m.act.rate; if (p.sees) { if (left < 0.45 + p.late) p.jump(g); } else if (left < 0.6) p.face(g); return;
  }
  if (m.act?.kind === "fake" && near < 1.8 && p.eye !== m.act) { p.eye = m.act; if (g.rng() < 0.3 - 0.22 * p.skill.defend) { p.jump(g); return; } }
  if (near < 1.35 && (m.dribbling || m.used) && g.rng() < dt * (0.1 + 0.3 * p.skill.defend)) p.swipe(g);
}
