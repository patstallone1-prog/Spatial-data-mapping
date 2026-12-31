// Which cars are followed closely, and how often the rest are looked at (the owner, 2026-12-26: "distance direction
// and speed based car tracking ... cars out of high LOD zone but with a route going through and getting close are
// tracked more frequently then far ones not going to intercept for a long time").
//
// The rules (fleet.mjs Drivers) are for the cars about you; the rest go by the timetable of their day, and a timetable
// meets nobody. It was a circle: 240 m and in, driven; out of it till 432 m, whichever way a car was going. A car came
// over the line at 28 mph a few metres behind a queue and drove into it (both crashes of a three minute run), and one
// held back in sight, its timetable already away down the street, was driven by nobody.
//
//   Watch.wants   whether a car is to be driven by the rules now: by how far off it is, whether its own way brings it to
//                 you (and yours to it), and how soon. One that comes is kept, and
//                 looked at often; one that goes is let go of soon. The next look at a far one waits as long as it could not
//                 possibly be here (dueMs).
//   lightCar      whether a driven car may be thought about less often: you cannot see it, and it is not fast. (It still
//                 moves every step, and still never into anyone: Drivers.step ``coast``.)
import { alongRoute } from "./people.mjs";

export const WATCH = {
  near_m: 240,            // driven by the rules, always
  // One on its way to you may be taken on this much further out. Nought: at 100 m eight runs had as few crashes (one in eight), but
  // the cars about you were slower (2.4 m/s for 2.65) and twice as many stood a minute. What stops the crashes is how they come in
  // (fleet.mjs ``setBack``, ``cameIn``); that one is coming decides how soon it is looked at again, and that it is not let go of.
  early_m: 0,
  ahead_s: [3, 6, 9, 12], // where it will be, and where you will
  gone_m: 60,             // one going away: let go of this far past near_m
  most_m: 432,            // and past this, whatever it does
  look_ms: [250, 5000],   // between two looks at a far one: the least and the most
  // Thought about every step: those you may see, and the fast.
  seen_m: 45, front_m: 170, fast_ms: 8.5,
};

export class Watch {
  constructor(W = WATCH) { this.W = W; this.far = new Map(); this.you = null; this.count = { looks: 0, waits: 0, early: 0, let_go: 0 }; }
  //: Where you are and how fast you go, once a step. (A jump is no speed.)
  setYou(x, z, ms, yaw = null) {
    const q = this.you, dt = q ? (ms - q.ms) / 1000 : 0;
    if (!q || dt > 2 || dt < 0 || Math.hypot(x - q.x, z - q.z) > Math.max(6, 60 * dt)) { this.you = { x, z, ms, vx: 0, vz: 0, yaw }; this.far.clear(); return this.you; }
    if (dt > 0) { const k = Math.min(1, dt / 0.5); q.vx += ((x - q.x) / dt - q.vx) * k; q.vz += ((z - q.z) / dt - q.vz) * k; q.x = x; q.z = z; q.ms = ms; }
    q.yaw = yaw;
    return q;
  }
  //: Whether the car at ``d`` along ``route``, ``v`` m/s, ``off`` m from you, is to be driven by the rules. ``driven``: it is now.
  wants(id, route, d, v, off, driven = false) {
    const W = this.W, you = this.you;
    if (off < W.near_m) { this.far.delete(id); return true; }
    if (!you || off > (driven ? W.most_m : W.near_m + W.early_m)) { if (driven) this.count.let_go += 1; return false; }
    if (driven && off < W.near_m + W.gone_m) return true;
    this.count.looks += 1;
    const coming = this.soon(route, d, v, off) !== null;
    if (coming && !driven) this.count.early += 1;
    if (!coming && driven) this.count.let_go += 1;
    return coming;
  }
  //: In how many seconds it is within near_m of you, by its way and yours; null: not in the time looked ahead.
  soon(route, d, v, off) {
    const W = this.W, you = this.you, vYou = Math.hypot(you.vx, you.vz), most = W.ahead_s.at(-1);
    if (off - W.near_m > (Math.max(v, 1) + vYou) * most) return null;
    for (const s of W.ahead_s) {
      const to = d + v * s; if (to >= route.length) break;
      const p = alongRoute(route, to);
      if (Math.hypot(p.x - you.x - you.vx * s, p.z - you.z - you.vz * s) < W.near_m) return s;
    }
    return null;
  }
  //: Whether a far car need not be placed anew at ``ms`` (it is kept as it was), and when it must be: half the time the two of you would
  //: need to meet, straight at each other. ``keep_m``: past this nobody is told of it.
  rest(id, key, ms) { const f = this.far.get(id); if (f && f.key === key && ms < f.due && ms >= f.at) { this.count.waits += 1; return f.base; } return null; }
  //: What is past its time is good for nothing (rest gives null for it) and goes, every so often: each holds the car as it was drawn, its
  //: route and all, and five thousand of them, left behind on a drive across the city, were 140 MB.
  tidy(ms) { if (ms - (this.tidied ?? -Infinity) < 2 * this.W.look_ms[1] && ms >= (this.tidied ?? ms)) return; this.tidied = ms; for (const [id, f] of this.far) if (ms >= f.due || ms < f.at) this.far.delete(id); }
  setRest(id, key, base, v, off, ms, keep_m) {
    const W = this.W, you = this.you; if (!you || off <= keep_m) { this.far.delete(id); return; }
    const wait = 500 * (off - keep_m) / (Math.max(v, 4) + Math.hypot(you.vx, you.vz) + 4);
    this.tidy(ms);
    if (this.far.size > 6000) this.far.clear();
    this.far.set(id, { key, base, at: ms, due: ms + Math.max(W.look_ms[0], Math.min(W.look_ms[1], wait)) });
  }
  //: How long till a car that is only kept track of is looked at again (ms): soon, where its way brings it to you; as long as it could not
  //: be here, where it does not. ``share`` (0 to 1): its own part of the wait, so that they are not all looked at in one frame.
  nextMs(route, d, v, off, share = 0.5) {
    const W = this.W, you = this.you, most = W.look_ms[1]; if (!you) return 1000;
    if (route && this.soon(route, d, v, off) !== null) return W.look_ms[0] * (1 + share);
    const wait = 500 * Math.max(0, off - W.near_m) / (Math.max(v || 0, 4) + Math.hypot(you.vx, you.vz) + 4);
    return Math.max(700, Math.min(most, wait)) * (0.7 + 0.6 * share);
  }
  //: Whether a driven car may be thought about less often. ``hidden``: known to be out of your sight (behind a building).
  light(x, z, v, hidden = false) {
    const W = this.W, you = this.you; if (!you || v > W.fast_ms) return false;
    const dx = x - you.x, dz = z - you.z, off = Math.hypot(dx, dz);
    if (off < W.seen_m) return false;
    if (hidden || off > W.front_m) return true;
    // (Behind you: the half you do not look at, and a little over.)
    return you.yaw !== null && (-Math.sin(you.yaw) * dx - Math.cos(you.yaw) * dz) < -0.25 * off;
  }
}
