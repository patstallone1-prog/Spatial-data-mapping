// How tired you are, in Unreal as on the page: the web game's own rules (rules.json ``vitals.stamina``; core.mjs
// walkFactor, applyExertion; world.mjs cmd_exert), nothing of its own. A sprint costs stamina; under ``low`` you go at
// ``slow_factor`` of your walk and cannot sprint, till you have eaten, drunk or rested. Only what you walk and run
// yourself: not at a wheel, not in anybody's hands, not at work with something, not set down somewhere.
//
//   new Tiring(R, {send, self})   .step(dt, {x, z, speed, free})   .shown() {stamina, slow (a share of the pace), spent}
import { walkFactor } from "../../docs/city/core.mjs";

//: How often it is written in the city's books (s: the page's own, view.mjs reportExertion), and further than this in one step is being set down, not running (m).
const EVERY_S = 4, JUMP_M = 3;
const r1 = (v) => Math.round(v * 10) / 10;
export class Tiring {
  constructor(R, { send, self }) { Object.assign(this, { R, send, self, sprint: 0, walked: 0, since: 0, last: null, busy: false }); }
  step(dt, { x, z, speed = 0, free = true }) {
    const was = this.last, d = was ? Math.hypot(x - was.x, z - was.z) : 0; this.last = { x, z }; this.since += dt;
    if (free && d > 0 && d < JUMP_M) { this.walked += d; if (Math.abs(speed) > this.R.law.senses.noise.run_ms) this.sprint += dt; }
    if (this.since < EVERY_S || this.busy) return;
    const args = { walked_m: r1(this.walked), sprint_s: r1(this.sprint), seconds: Math.min(60, this.since) }; this.since = 0;
    if (args.walked_m < 0.5 && args.sprint_s <= 0) return;
    this.walked = 0; this.sprint = 0; if (!this.self()?.vitals) return;
    this.busy = true; Promise.resolve(this.send("exert", args)).catch(() => {}).finally(() => { this.busy = false; });
  }
  shown() {
    const v = this.self()?.vitals; if (!Number.isFinite(v?.stamina)) return null;
    // (What you have run since it was last written counts already.)
    const now = { ...v, stamina: Math.max(0, v.stamina - this.sprint * this.R.vitals.stamina.sprint_per_second) }, f = walkFactor(this.R, now, true);
    return { stamina: Math.round(now.stamina), spent: !f.sprint, slow: f.sprint ? 1 : f.factor };
  }
}
