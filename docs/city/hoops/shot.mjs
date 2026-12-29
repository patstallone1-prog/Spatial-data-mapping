// A shot: how hard it is, the bar, the odds, and the throw itself (docs/180 section 5). Pure.

import { BALL_R, RIM_R, RIM_Y, STEP, shotAngle, speedFor, throwAt, tryThrow } from "./ball.mjs";
import { rimDist } from "./court.mjs";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const EASE = { layup: 0.02, turnlayup: 0.1, close: 0.06, floater: 0.24, jumper: 0.1, setshot: 0.1, freethrow: 0.04, pullup: 0.2, stepback: 0.28, fade: 0.32 };

//: How hard, 0 (alone under the rim) to 1: {act, d (to the rim), speed, gap (the nearest defender),
//: contest (0..1, a jump timed to the release), tired (0..1), three}.
export function hardness({ act, d, speed = 0, gap = 9, contest = 0, tired = 0 }) {
  const far = act === "layup" || act === "turnlayup" ? 0.05 : clamp((d - 1.5) / 8.5, 0, 1) ** 1.15 * 0.72;
  return clamp((EASE[act] ?? 0.1) + far + clamp(1 - (gap - 0.5) / 1.5, 0, 1) * 0.2 + contest * 0.28 + (act === "layup" ? 0 : clamp(speed / 6, 0, 1) * 0.08) + tired * 0.12, 0, 1);
}
//: How much of a shot is simply being at the rim: 1 up to 1.3 m from its middle and in any lay-up, 0 from 3.2 m.
export function atRim(act, d) { return act === "layup" || act === "turnlayup" ? 1 : clamp((3.2 - d) / 1.9, 0, 1); }
//: The bar for a shot that hard by somebody that good (skill 0..1): the seconds it takes to fill to the
//: middle of the green, half the green and half the yellow (in bar lengths; the bar is 0..1, the green
//: about ``mid``). At the rim (``rim``, atRim) both are far wider.
export function barFor(hard, skill = 0.5, rim = 0) {
  return { secs: 0.92 - 0.44 * hard, mid: 0.78, green: 0.052 - 0.032 * hard + 0.018 * (skill - 0.5) + 0.07 * rim, yellow: 0.14 - 0.035 * hard + 0.06 * rim };
}
//: Where the bar is ``t`` seconds after it began.
export const barAt = (B, t) => (t / B.secs) * B.mid;
//: Its colour there: 0 red, 1 yellow, 2 green, fading between (for drawing).
export function barColour(B, at) { const e = Math.abs(at - B.mid); if (e <= B.green) return 2; const y = (e - B.green) / B.yellow; return y >= 1 ? 0 : y < 0.35 ? 1 + (0.35 - y) / 0.35 * 0.6 : 1 - (y - 0.35) / 0.65; }
export function zoneOf(B, at) { const e = Math.abs(at - B.mid); return e <= B.green ? "green" : e <= B.green + B.yellow ? "yellow" : "red"; }
//: The odds of it going in, let go ``at`` on the bar: the best there is for that shot in the middle of the
//: green, falling away through the yellow to next to nothing in the red. At the rim (``rim``) the timing hardly
//: counts: what keeps it out there is a hand in the way (``hand``: 0 nobody, 1 right on them and up with it).
export function oddsOf(B, at, hard, skill = 0.5, rim = 0, hand = 0) {
  const e = Math.abs(at - B.mid), top = clamp(1.02 - 0.3 * hard ** 1.6 + 0.06 * (skill - 0.5), 0.55, 0.99), y = (e - B.green) / B.yellow, edge = 0.66 - 0.36 * hard + 0.2 * (skill - 0.5);
  const timed = e <= B.green ? top * (1 - 0.1 * (e / B.green) ** 2) : y < 1 ? Math.max(0.03, edge * (1 - y) ** 1.1 + 0.03) : 0.03 * Math.max(0, 1 - (y - 1));
  return Math.max(timed, rim * (0.97 - 0.4 * hand) * (1 - 0.06 * clamp(y, 0, 1)));
}
//: How far off the middle a person that good lets go of a shot that hard (bar lengths; a bell).
export function slipOf(B, hard, skill, rng) {
  const g = Math.sqrt(-2 * Math.log(1 - rng() * 0.999)) * Math.cos(rng() * Math.PI * 2);
  return g * (0.135 - 0.085 * skill) * (0.7 + 0.75 * hard);
}

//: The throw that is really made: from ``a``, at hoop ``h`` (index ``i`` of ``env``), to go in or not. ``early``: how
//: far off the middle it was let go (- early: short; + late: long). ``side``: how far to a side the aim is
//: (radians). Every one is run first: a make is one that goes in, a miss one that does not.
export function throwFor(a, h, i, env, { make, early = 0, side = 0, act = "jumper", rng = Math.random, spin = 13 }) {
  const d = rimDist(h, a[0], a[2]), ux = (h.x - a[0]) / Math.max(0.01, d), uz = (h.z - a[2]) / Math.max(0.01, d);
  const near = d < 1.9, lay = act === "layup" || act === "turnlayup" || (near && act === "close");
  const base = lay ? null : shotAngle(d, a[1], act === "floater" ? 0.2 : act === "fade" ? 0.07 : 0);
  let last = null;
  for (let k = 0; k < 44; k += 1) {
    let t = [h.x, RIM_Y + 0.02, h.z], th = null;
    if (lay && Math.abs(side) < 0.2) {
      // Off the glass where there is an angle for it, else laid over the front of the ring.
      const glass = Math.abs(a[2] - h.z) > 0.32 && k % 3 !== 2, z = a[2] - h.z;
      if (glass) {
        const bx = h.dir > 0 ? h.board.x0 - BALL_R : h.board.x1 + BALL_R, f = 0.36 + rng() * 0.2 + (make ? 0 : (rng() < 0.5 ? -0.3 : 0.32));
        t = [bx, RIM_Y + 0.28 + rng() * 0.2 + (make ? 0 : rng() * 0.25), h.z + z * f];
        const dd = Math.hypot(t[0] - a[0], t[2] - a[2]), up = Math.max(0.1, t[1] - a[1]); th = throwAt(a, t, clamp(Math.atan2(up * 2, dd) + 0.02 + rng() * 0.12, 0.5, 1.45), 2);
      } else { const o = make ? (rng() - 0.5) * 0.1 : RIM_R + (rng() - 0.35) * 0.16; t[0] += ux * o; t[2] += uz * o; th = throwAt(a, t, clamp(1.15 + rng() * 0.22, 0.6, 1.45), 3); }
    } else {
      // Along the shot, the way the timing was off; across it, a little either way, and as the aim lies.
      const wide = make ? 0.05 + Math.min(k, 12) * 0.004 : 0.11 + Math.min(k, 20) * 0.01, long = make ? (rng() - 0.45) * 0.17 : Math.sign(early || rng() - 0.5) * (0.19 + Math.min(0.42, Math.abs(early) * 1.7) * (0.5 + rng() * 0.7) + k * 0.006), across = (rng() - 0.5) * 2 * wide + Math.tan(clamp(side, -1.2, 1.2)) * d;
      t[0] += ux * long - uz * across; t[2] += uz * long + ux * across; th = throwAt(a, t, base + (rng() - 0.5) * 0.05, spin);
    }
    if (!th || th.speed > 16) continue;
    last = th;
    if (Math.abs(side) > 0.2) return { ...th, will: tryThrow(a, th, env, { hoop: i }).scored };
    if (tryThrow(a, th, env, { hoop: i }).scored === make) return { ...th, will: make };
  }
  // (None found: from right under, say. What was thrown last is thrown.)
  last ||= throwAt(a, [h.x, RIM_Y, h.z], 1.3, 0) || { v: [0, 5, 0], w: [0, 0, 0] };
  return { ...last, will: tryThrow(a, last, env, { hoop: i }).scored };
}

//: The line shown before a shot: the arc it would go on, thrown right, from ``a`` toward the hoop turned by
//: ``side``: [[x, y, z], ...].
export function arcLine(a, h, side = 0, act = "jumper", n = 22) {
  const d = Math.max(0.3, rimDist(h, a[0], a[2])), b = Math.atan2(h.x - a[0], h.z - a[2]) + side, t = [a[0] + Math.sin(b) * d, RIM_Y, a[2] + Math.cos(b) * d];
  const angle = act === "layup" || act === "turnlayup" ? 1.2 : shotAngle(d, a[1], act === "floater" ? 0.2 : 0), v = speedFor(a, t, angle); if (!v) return [a, t];
  const T = d / (Math.cos(angle) * v), out = [];
  for (let k = 0; k <= n; k += 1) { const s = (k / n) * T; out.push([a[0] + Math.sin(b) * Math.cos(angle) * v * s, a[1] + Math.sin(angle) * v * s - 4.905 * s * s, a[2] + Math.cos(b) * Math.cos(angle) * v * s]); }
  return out;
}
//: A pass from ``a`` to ``b`` ([x, y, z]) of a kind: {v, w, time, line}.
export function throwPass(a, b, kind, power = 1) {
  const dx = b[0] - a[0], dz = b[2] - a[2], d = Math.hypot(dx, dz) || 0.01, ux = dx / d, uz = dz / d;
  if (kind === "bounce") {
    // Down two thirds of the way there, up into the hands.
    const s = 7.2 * power, T1 = (d * 0.64) / s, vy = (BALL_R - a[1]) / T1 + 4.905 * T1, line = [];
    // (Spun so the floor neither slows it nor speeds it up.)
    for (let k = 0; k <= 6; k += 1) { const t = (k / 6) * T1; line.push([a[0] + ux * s * t, a[1] + vy * t - 4.905 * t * t, a[2] + uz * s * t]); }
    const up = Math.abs(vy - 9.81 * T1) * 0.8; for (let k = 1; k <= 6; k += 1) { const t = (k / 6) * ((d * 0.36) / s); line.push([a[0] + ux * (s * (T1 + t)), BALL_R + up * t - 4.905 * t * t, a[2] + uz * s * (T1 + t)]); }
    return { v: [ux * s, vy, uz * s], w: [(uz * s) / BALL_R, 0, (-ux * s) / BALL_R], time: d / s, line };
  }
  const s = (kind === "overhead" ? 9.4 : 8.6) * power * clamp(0.72 + d * 0.05, 0.75, 1.15), T = d / s, vy = (b[1] - a[1]) / T + 4.905 * T, line = [];
  for (let k = 0; k <= 12; k += 1) { const t = (k / 12) * T; line.push([a[0] + ux * s * t, a[1] + vy * t - 4.905 * t * t, a[2] + uz * s * t]); }
  return { v: [ux * s, vy, uz * s], w: [-uz * 6, 0, ux * 6], time: T, line };
}
export { STEP };
