// What you do with your body in Unreal, told to the city's books, and what you are able to do told back (docs/221-abilities.md).
// The rules are the city's own (docs/city/abilities.mjs, rules.json ``abilities``); this watches, and keeps the short breath.
//
//   new LiveAble({R, send, self, now, notify, hear})
//   .step(dt, doing)     ``doing``: {x, z, speed, free (walked by yourself), how ("swim" | "dive" | "climb" | "air" | null), did (Unreal's
//                        counts), ride ("bike" | "car" | null), ball (in a game of basketball), busy (something more important is up)}
//   .tired()             {stamina (the breath), energy, spent (no sprint), slow (a share of the pace)}: the two bars beside health
//   .told()              the numbers Unreal goes by: how fast, how high, how soon (KerbsideAble.h)
//   .gained()            [{n, text, sub, icon, big}]: "Swimming +1", at most two, for two seconds; an unlock longer
//   .ball()              how well you play basketball (hoops-host.mjs);  .played(b)  what you did there
import { ableOf, breathMost, breathStep, newBreath } from "../../docs/city/abilities.mjs";

//: How often it is written in the city's books (s), and further than this in one step is being set down, not running (m).
const EVERY_S = 4, JUMP_M = 3, CAR_JUMP_M = 12;
//: How long a word of it is up, and how long one of an unlock (ms); how many at once.
export const UP_MS = 2000, UNLOCK_MS = 4500, AT_ONCE = 2;
export const ICON = { running: "walk", sprinting: "sprint", jumping: "jump", climbing: "climb", swimming: "swim", cycling: "bike", basketball: "ball", driving: "drive", cooking: "food", handiwork: "tools", service: "person", negotiation: "money", lockpicking: "key", strength: "strength", endurance: "health", coordination: "sight", balance: "balance", agility: "energy" };
const r1 = (v) => Math.round(v * 10) / 10, r3 = (v) => Math.round(v * 1000) / 1000;
const none = () => ({ walked_m: 0, run_m: 0, sprint_s: 0, hard_s: 0, swim_s: 0, swim_sprint_s: 0, dive_s: 0, bike_m: 0, drive_m: 0, energy: 0, jumps: [], climbs: [], ball: null });

export class LiveAble {
  constructor({ R, send, self, now = () => Date.now(), notify = () => {}, hear = () => {} }) { Object.assign(this, { R, send, self, now, notify, hear, b: newBreath(), sum: none(), since: 0, last: null, busy: false, did: null, seen: null, queue: [], up: [], n: 0, balling: false }); }
  //: How you are able just now ({levels, form, fx, can}), worked out once a step; before the city has you, as everybody begins.
  able() { const p = this.self(); return (this.is ??= ableOf(this.R, p || { vitals: this.R.vitals.start, injuries: [] }, this.at ?? this.now())); }
  //: ``world``: the city's own clock (the injuries mend by it).
  step(dt, { x, z, speed = 0, free = true, how = null, did = null, ride = null, ball = false, busy = false, world = null, resting = false } = {}) {
    this.is = undefined; if (world !== null) this.at = world;
    const p = this.self(), was = this.last, d = was ? Math.hypot(x - was.x, z - was.z) : 0, S = this.sum, energy = p?.vitals?.stamina ?? 100, { fx, can } = this.able(); this.last = { x, z }; this.since += dt;
    const v = Math.abs(speed), wet = how === "swim" || how === "dive", runs = this.R.law.senses.noise.run_ms * Math.max(1, fx.run_pace), went = d > 0 && d < (ride === "car" ? CAR_JUMP_M : JUMP_M) ? d : 0; let doing = resting ? "rest" : v > 0.3 ? "walk" : "still";
    if (ride === "car") { S.drive_m += went; doing = "still"; }
    else if (ride === "bike") { S.bike_m += went; if (v > 2) doing = "bike"; }
    else if (ball) doing = "play";
    else if (wet) { const fast = v > 1.85 * fx.swim_pace; if (how === "dive") { S.dive_s += dt; S.swim_s += dt; doing = "dive"; } else if (v > 0.3) { S[fast ? "swim_sprint_s" : "swim_s"] += dt; doing = fast ? "swim_fast" : "swim"; } }
    else if (free && went && how !== "climb") { S.walked_m += went; S.run_m += went; if (v > runs) { doing = "sprint"; S.sprint_s += dt; if (this.b.breath < 40) S.hard_s += dt; } }
    // (Unreal's counts only go up: what is new since the last one heard.)
    let climbed = 0, jumps = 0;
    if (did) {
      if (this.did && did.jumps > this.did.jumps) { jumps = Math.min(3, did.jumps - this.did.jumps); for (let i = 0; i < jumps; i += 1) S.jumps.push({ lead: did.leaps > this.did.leaps }); }
      if (this.did && did.climbs > this.did.climbs) { climbed = Math.min(4.5, Math.max(0, did.rise || 0)); if (climbed > 0.3) S.climbs.push({ rise: r1(climbed), key: `${Math.round(x / 3)},${Math.round(z / 3)}` }); }
      this.did = did;
    }
    const b = breathStep(this.R, this.b, dt, { doing, climbed, jumps, energy, fx, can }); this.b = b; S.energy += b.energy; if (this.sum.ball && !this.sum.ball.s && !this.sum.ball.made && !this.sum.ball.won) this.sum.ball = null;
    this.notes(busy); this.write();
  }
  write() {
    if (this.since < EVERY_S || this.busy) return;
    const S = this.sum, seconds = Math.min(60, this.since); this.since = 0;
    if (S.walked_m < 0.5 && !S.sprint_s && !S.swim_s && !S.swim_sprint_s && S.bike_m < 0.5 && S.drive_m < 0.5 && !S.jumps.length && !S.climbs.length && !S.ball && S.energy < 0.05) return;
    this.sum = none(); if (!this.self()?.vitals) return;
    const args = { seconds: r1(seconds), energy: r3(S.energy) }; for (const k of ["walked_m", "run_m", "sprint_s", "hard_s", "swim_s", "swim_sprint_s", "dive_s", "bike_m", "drive_m"]) if (S[k] > 0) args[k] = r1(S[k]);
    if (S.jumps.length) args.jumps = S.jumps.slice(0, 12); if (S.climbs.length) args.climbs = S.climbs.slice(0, 6); if (S.ball) args.ball = S.ball;
    this.busy = true; Promise.resolve(this.send("exert", args)).catch(() => {}).finally(() => { this.busy = false; });
  }
  //: What you did in a game of basketball (hoops-worker.mjs): {s, made, threes, won, strong}.
  played(b) {
    this.balling = Boolean(b.on); if (b.began && b.strong) this.notify("Strong players today: what you do here counts double.");
    const B = (this.sum.ball ||= { s: 0, made: 0, threes: 0, won: 0, strong: false }); for (const k of ["s", "made", "threes", "won"]) B[k] = r1(B[k] + (Number(b[k]) || 0)); B.strong = B.strong || Boolean(b.strong);
  }

  // ---- told ------------------------------------------------------------------------------------------------
  //: Under ``low`` energy you go at a share of your walk and cannot sprint till you have eaten, drunk or slept (rules.json vitals.stamina).
  tired() {
    const v = this.self()?.vitals, S = this.R.vitals.stamina; if (!Number.isFinite(v?.stamina)) return null; const energy = Math.max(0, v.stamina - this.sum.energy), low = energy < S.low;
    return { stamina: Math.round(Math.min(this.b.breath, breathMost(this.R, energy))), energy: Math.round(energy), spent: this.b.spent || low, slow: low ? S.slow_factor : 1, low };
  }
  told() {
    const { fx, can } = this.able(), B = this.R.abilities.breath, out = this.b.spent;
    return { run: fx.run_pace, sprint: fx.sprint_pace, start: fx.start_pace, turn: fx.turn, jump: fx.jump, keeps: fx.jump_keeps, reach: fx.reach_cm, climb: fx.climb_pace, swim: r3(fx.swim_pace * (out ? B.swim_spent : 1)), dive: r3(fx.dive_pace * (out ? B.swim_spent : 1)),
      sink: !out && this.b.breath > B.rise_at, bike: r3(fx.bike_pace * (out ? B.bike_spent : 1)), bike_turn: fx.bike_turn, bike_brake: fx.bike_brake, rough: can.rough_ground ? 1.4 : 1, brake: fx.drive_brake, steer: fx.drive_turn };
  }
  ball() { const { fx, can, form } = this.able(), f = (form.form - 1) * 0.5; return { shoot: r3(fx.ball_shoot), handle: r3(fx.ball_handle), pass: r3(fx.ball_handle * 0.8), defend: r3(fx.ball_handle), speed: r3(fx.ball_pace + f), jump: r3(fx.ball_jump + f), strong: Boolean(can.strong_games) }; }

  // ---- what it came to, said -------------------------------------------------------------------------------------
  notes(busy) {
    const a = this.self()?.abilities, t = this.now(), A = this.R.abilities; if (a) {
      // (What was learned before this began is known already.)
      if (this.seen === null || a.n < this.seen) this.seen = a.n;
      for (const q of a.news) if (q.n > this.seen) {
        const name = (A.skills[q.id] || A.attributes[q.id])?.name; if (!name) continue; const same = !q.unlock && this.queue.find((o) => o.id === q.id && !o.big);
        if (same) { same.up += q.up; same.text = `${name} +${same.up}`; continue; }
        const u = q.unlock && A.unlocks[q.id]?.find((o) => o.id === q.unlock);
        this.queue.push({ id: q.id, up: q.up || 0, icon: ICON[q.id], ...(u ? { big: true, text: u.name, sub: u.does } : { text: `${name} +${q.up}` }) });
      }
      this.seen = a.n;
    }
    this.up = this.up.filter((q) => t < q.until);
    // (While something more important is on the screen they wait; one that has waited with others is one of six at most.)
    if (this.queue.length > 6) this.queue = this.queue.filter((q, i, l) => q.big || i >= l.length - 5);
    while (!busy && this.queue.length && this.up.length < AT_ONCE) {
      const q = this.queue.shift(); this.up.push({ ...q, n: (this.n += 1), until: t + (q.big ? UNLOCK_MS : UP_MS) }); if (q.big) this.hear("phone", -14);
    }
  }
  gained() { return this.up.map(({ n, text, sub, icon, big }) => ({ n, text, icon, ...(big ? { big, sub } : {}) })); }
}
