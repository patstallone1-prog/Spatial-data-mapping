// Which action a player's intent becomes (docs/180 section 4). This is the only door to a one-off move:
// what somebody is about to do is asked here, from where they are, how they are moving and who is near,
// and the answer names the captured moves that may play. A refusal says why. There is no dunk. Pure.

import { rimDist } from "./court.mjs";

const hyp = Math.hypot, turn = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
export const LAYUP = { near: 1.3, far: 5.2, speed: 2, cone: (50 * Math.PI) / 180 }, FLOAT = { near: 2.2, far: 4.6 };
//: The captured moves an action may play, best looking first. Nothing else ever plays for it.
export const POOL = {
  layup: ["layup_a", "layup_b"], turnlayup: ["layup_c", "layup_d"], floater: ["layup_b"],
  jumper: ["jumper_a", "jumper_b", "jumper_c"], pullup: ["jumper_a", "jumper_b", "jumper_c", "pullup_a", "pullup_b", "pullup_c"], stepback: ["jumper_a", "jumper_c"], fade: ["jumper_a", "jumper_b", "jumper_c"],
  close: ["jumper_b", "hook_a"], setshot: ["setshot_a", "jumper_b"], freethrow: ["freethrow_a"], fake: ["fake_a", "fake_b"],
  pass: ["pass_a", "pass_b", "pass_c"], overhead: ["overhead_a", "overhead_b"],
};
//: The kinds of capture the arms go out in for something: up off the ground, a hand in a face, a hand at the ball.
export const ARMS_OUT = { block: ["leap"], leap: ["leap"], face: ["face"], steal: ["steal"], grab: ["steal", "grab", "face"] };

//: What is seen of a player going at hoop ``h``: {d, speed, toward (m/s at it), off (radians off it)}.
export function lookAt(p, h) {
  const dx = h.x - p.x, dz = h.z - p.z, d = rimDist(h, p.x, p.z), speed = hyp(p.vx, p.vz);
  return { d, speed, toward: d > 0.01 ? (p.vx * dx + p.vz * dz) / d : 0, off: speed > 0.3 ? turn(Math.atan2(p.vx, p.vz) - Math.atan2(dx, dz)) : Math.PI, bearing: Math.atan2(dx, dz) };
}
//: Who guards ``p``: the nearest of ``others``, how far, whether between them and the hoop, and how
//: crowded it is (0 to 1).
export function pressureOn(p, others, h) {
  let near = null, gap = 9, crowd = 0, between = false;
  const b = Math.atan2(h.x - p.x, h.z - p.z), D = rimDist(h, p.x, p.z);
  for (const o of others) {
    const dx = o.x - p.x, dz = o.z - p.z, d = hyp(dx, dz), front = turn(Math.atan2(dx, dz) - b);
    if (d < gap) { gap = d; near = o; }
    crowd += Math.max(0, 1 - d / 1.9) * (front < 1.2 ? 1 : 0.55);
    if (front < 0.6 && d < D && d < 3.2) between = true;
  }
  return { near, gap, crowd: Math.min(1, crowd), between };
}
//: Is the way to the rim open? Nobody within ``w`` metres of the line.
export function laneOpen(p, others, h, w = 0.9) {
  const dx = h.x - p.x, dz = h.z - p.z, L = hyp(dx, dz) || 1, ux = dx / L, uz = dz / L;
  for (const o of others) { const a = (o.x - p.x) * ux + (o.z - p.z) * uz, c = Math.abs((o.x - p.x) * uz - (o.z - p.z) * ux); if (a > 0.1 && a < L + 0.5 && c < w) return false; }
  return true;
}

//: The shot for a player: ``p`` {x, z, vx, vz, has, dribbling, air, ft (standing at the line, nobody else in
//: it), layups (from the captures: name to {run: metres from the gather to letting go})}, hoop ``h``.
//: {act, pool, why} or {act: null, why}.
export function chooseShot(p, h, others = []) {
  if (!p.has) return { act: null, why: "no ball" };
  if (p.air) return { act: null, why: "already in the air" };
  const L = lookAt(p, h), G = pressureOn(p, others, h), as = (act, why) => ({ act, pool: POOL[act], why, look: L, press: G });
  // Behind the board there is nothing to shoot at: it has to be a lay-up round it, or it waits.
  const behind = (p.x - h.board.x0) * h.dir > 0;
  const driving = L.speed > LAYUP.speed && L.toward > LAYUP.speed * 0.8 && L.off < LAYUP.cone && (p.dribbling || p.ran);
  if (driving && !behind && L.d > LAYUP.near && L.d <= LAYUP.far) {
    // Going at it. Close: a lay-up whoever is there; somebody planted in the way further out: a floater over them.
    if (G.between && L.d > FLOAT.near && L.d < FLOAT.far && G.gap < 2) return as("floater", "somebody in the way");
    if (L.d < 3.9 || L.toward > 3 || laneOpen(p, others, h)) return as("layup", "going at the rim, close");
  }
  if (L.d <= LAYUP.near + 0.1 && !behind) return as(L.speed > 1.2 && p.dribbling ? "turnlayup" : "close", "under the rim");
  if (behind) return L.d < 2.4 ? as("turnlayup", "round the back of the board") : { act: null, why: "behind the board" };
  if (p.ft && L.speed < 0.6 && !p.dribbling && G.gap > 2) return as("freethrow", "at the line, alone");
  if (L.d < 3 && L.speed < 1.2) return as("close", "close, not going at it");
  if (L.toward < -1 && L.d > 3.4) return as("stepback", "going away from the rim");
  if (G.gap < 1.25 && L.d > 2 && L.d < 6.2 && G.near && turn(Math.atan2(G.near.x - p.x, G.near.z - p.z) - L.bearing) < 0.9) return as("fade", "a hand in the face");
  if (L.speed > 1.2) return as("pullup", "stopping off the dribble");
  return as(L.d > 7.4 && G.gap > 2.4 ? "setshot" : "jumper", "set and open");
}

//: May a pass be thrown, and which? ``to`` {d, gapLine (how near the nearest other is to its line), at (how
//: far along)}; {act: "pass" | "bounce" | "overhead" | null, why}.
export function choosePass(p, to, others) {
  if (!p.has) return { act: null, why: "no ball" };
  if (p.air) return { act: null, why: "in the air" };
  if (!to) return { act: null, why: "nobody to pass to" };
  const dx = to.x - p.x, dz = to.z - p.z, d = hyp(dx, dz) || 1;
  if (d < 1.1) return { act: null, why: "too close" };
  let side = 9, at = 0;
  for (const o of others) { const a = ((o.x - p.x) * dx + (o.z - p.z) * dz) / d, c = Math.abs((o.x - p.x) * dz - (o.z - p.z) * dx) / d; if (a > 0.15 && a < d - 0.2 && c < side) { side = c; at = a; } }
  if (side < 0.75 && at < 2.2 && d < 6) return { act: "bounce", why: "under their hands", side, d };
  if ((side < 0.95 && d > 3) || d > 8.5) return { act: "overhead", why: "over them", side, d };
  return { act: "pass", why: "straight", side, d };
}
//: May ``p`` swipe at the ball ``holder`` has? How likely it is to come away too.
export function chooseSteal(p, holder, ball) {
  if (!holder || p.has) return { act: null, why: "nothing to swipe at" };
  if (p.air) return { act: null, why: "in the air" };
  const d = hyp(ball[0] - p.x, ball[2] - p.z), front = turn(Math.atan2(ball[0] - p.x, ball[2] - p.z) - p.yaw);
  if (d > 1.9) return { act: null, why: "too far" };
  if (ball[1] > 2.1) return { act: null, why: "too high" };
  return { act: "steal", d, odds: stealOdds(p, holder, d, front) };
}
//: How likely a swipe from ``d`` metres off the ball is to win it.
export function stealOdds(p, holder, d, front = 0) {
  const reach = Math.max(0, 1 - Math.max(0, d - 0.55) / 0.85), loose = holder.dribbling ? 1 : 0.35;
  return Math.max(0, Math.min(0.85, reach * loose * Math.max(0.15, 1 - front * 0.6) * (0.34 + 0.5 * p.skill.defend - 0.42 * holder.skill.handle + (holder.sprint ? 0.1 : 0))));
}
//: How likely the ball is to be taken off somebody dribbling just now, by who is round them: over 0.6 for
//: a quarter of a second and they pick it up (docs/180 section 6).
export function stealRisk(p, others, ball) {
  let keep = 1;
  for (const o of others) {
    const d = hyp(ball[0] - o.x, ball[2] - o.z); if (d > 1.35) continue;
    const front = turn(Math.atan2(ball[0] - o.x, ball[2] - o.z) - o.yaw), near = Math.max(0, 1 - Math.max(0, d - 0.45) / 0.8), closing = Math.max(0, ((o.vx - p.vx) * (p.x - o.x) + (o.vz - p.vz) * (p.z - o.z)) / Math.max(0.3, hyp(p.x - o.x, p.z - o.z)));
    keep *= 1 - Math.min(0.92, near * Math.max(0.2, 1 - front * 0.5) * (0.42 + 0.45 * o.skill.defend - 0.4 * p.skill.handle + closing * 0.1 + (o.swiping ? 0.5 : 0)));
  }
  return 1 - keep;
}
//: A hand in the face of somebody shooting: from the ground, near, turned to them. Everybody does it, the player at the keys
//: too, by themself (the owner, 2026-12-30): there is no key for it.
export function chooseFace(p, s) {
  if (!s || p.has || p.air) return { act: null, why: "nobody shooting" };
  const d = hyp(s.x - p.x, s.z - p.z), front = turn(Math.atan2(s.x - p.x, s.z - p.z) - p.yaw);
  if (d > 2.3) return { act: null, why: "too far" };
  if (front > 1.3) return { act: null, why: "turned away" };
  if (p.sprint && hyp(p.vx, p.vz) > 3 && (p.vx * (s.x - p.x) + p.vz * (s.z - p.z)) < 0) return { act: null, why: "going away" };
  return { act: "face", d };
}
//: Off the ball: Space goes up for it. Whether as a contest (somebody shooting near), a rebound (the ball
//: high and coming), or a plain jump.
export function chooseJump(p, ball, shooter, live) {
  if (p.has || p.air) return { act: null, why: p.has ? "has the ball" : "in the air" };
  if (shooter && hyp(shooter.x - p.x, shooter.z - p.z) < 2.6) return { act: "contest", at: shooter };
  if (live && ball[1] > 1.5 && hyp(ball[0] - p.x, ball[2] - p.z) < 2.6) return { act: "rebound" };
  return { act: "contest", at: null };
}
