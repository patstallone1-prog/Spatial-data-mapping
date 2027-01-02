// Crime as the player in Unreal does it (docs/174): the break-in bar now; glass, robbery and arms
// beside it. LivePlay (play.mjs) makes one, asks it to ``act`` and ``step``, and sends what
// ``snapshot`` gives under ``play.crime``:
//
//   bar   {n, name, stripes [[from, to]], cross_s, grace_s, need [white, black], lead_s, count, left, state, marks, end} -- ``count``: so many seconds
//         counted down before this one starts (the first try), ``end``: what the last miss comes to; state "run" while the
//         line crosses (Unreal runs it from when it first sees ``n``, and sends the holds), "done" with
//         its marks {pieces, words, ok} while they are read, then the next bar, or "in" / "alarm"
//   open  {n, kind, id} -- what the last bar let you into: Unreal opens it (once an ``n``)
//   shut  {building: "player" | "break_in"} -- the homes that do not just open (home.mjs shutHomes)
//
// Acts: {act: "break_in", kind: "car"|"cycle"|"door", id, name, lock, x, z}, {act: "bar", n, holds},
// {act: "bar_off"}.
import { barOf, carValue, graceS, judge, lockOf } from "../../docs/city/break-in.mjs";
import { LiveGlass } from "./play-glass.mjs";
import { HOMES_WITH_VALUABLES, shutHomes } from "./home.mjs";
import { LiveRobbery } from "./play-robbery.mjs";
import { LiveWork } from "./play-work.mjs";

//: How long a try's marks stay up to be read (ms); a bar nobody answers is put away this long after
//: its line has crossed; a sound of trying the lock this much quieter than what it is made of (dB).
const READ_MS = 1700, SILENT_MS = 6000, QUIET_DB = -14;
//: Before the first try at a lock you are counted in, 3, 2, 1 (s); the tries after it come as they did (lead_s).
export const COUNT_S = 3;
//: A bicycle's lock, as a door's (rules.json crime.break_in.locks: the price of a car as hard to get into): a U-lock on
//: a rack is a little less than a house's latch. What the bicycle itself costs has nothing to do with it.
const CYCLE_LOCK = 9000;

//: What ends a conversation, and for how long none starts after it.
const DEEDS = new Set(["break_in", "bar", "throw", "shoot", "r", "draw"]), DEED_MS = 8000;
export class LiveCrime {
  constructor(play) { Object.assign(this, { play, R: play.R, bar: null, open: null, unlocked: new Set(), n: 0, valuables: HOMES_WITH_VALUABLES }); this.glass = new LiveGlass(this); this.robbery = new LiveRobbery(this); this.work = new LiveWork(this); }

  //: At something nobody chats through: a crime this moment, a weapon in the hand, the police after you.
  busyWith() { return this.play.now() - (this.deedAt ?? -Infinity) < DEED_MS || Boolean(this.play.police?.chase?.on) || Boolean(this.robbery?.armed()); }
  async act(body) {
    // (Selling to one of the known faces is a talk: play-talk.mjs.)
    // (`R` with nothing to do is no deed: pressed while they greet you, it ended the talk.)
    if (DEEDS.has(body.act) && !(body.act === "r" && /^(sell.*|work:.*|eat:.*)?$/.test(this.robbery.prompt()?.id || ""))) this.deedAt = this.play.now();
    switch (body.act) {
      case "break_in": return this.start(body);
      case "bar": return this.tried(Number(body.n), body.holds);
      case "bar_off": this.bar = null; return { ok: true };
      default: return (await this.work.act(body)) || (await this.robbery.act(body)) || this.glass.act(body);
    }
  }
  //: Yours, or let into already: no bar.
  free(id, owner = null) { const me = this.play.self(); return this.unlocked.has(id) || Boolean(this.play.had?.has(id)) || Boolean(owner && me && (owner === me.id || owner === me.account)); }

  //: The homes that do not just open to you, looked at again every second.
  shut() {
    const P = this.play, now = P.now(); if (this.shutAt !== undefined && now - this.shutAt < 1000 && now >= this.shutAt) return this.shutNow;
    this.shutAt = now; return (this.shutNow = shutHomes({ world: P.world(), me: P.self(), mine: P.home()?.building ?? null, special: this.valuables }));
  }

  // ---- the bar ------------------------------------------------------------------------------------
  start({ kind = "car", id, name = "", lock = "home", building = null, x, z }) {
    const P = this.play, B = this.R.crime.break_in;
    if (this.bar && this.bar.state !== "in" && this.bar.state !== "alarm") return { ok: false, error: "one thing at a time" };
    if (P.hold || P.car.active || P.riding || P.moment || P.courtroom.active) return { ok: false, error: "not now" };
    const what = { kind, id: String(id), name: String(name || "").slice(0, 80), x, z }; let value;
    if (kind === "door") {
      // (A home's door is broken in only where there is something to break in for; a real player's never is.)
      const of = lock === "shop" ? null : String(building ?? what.id.split(":")[1] ?? ""), rule = of === null ? "break_in" : this.shut()[of];
      if (rule === "player") return { ok: false, error: "Another player lives here. You can only go in while the door is open." };
      if (!rule) return this.let(what);
      value = lockOf(this.R, of === null ? lock : this.valuables.get(of) || lock);
    } else {
      if (P.cars?.has(what.id)) return this.let(what);   // (your own)
      const v = kind === "cycle" ? P.bikes.find(what.id) : P.live.vehicles.find((q) => q.id === what.id);
      if (!v || !v.parked) return { ok: false, error: "that is on its way somewhere" };
      if ((v.model === "bike") !== (kind === "cycle")) return { ok: false, error: "that is something else" };
      const owner = v.vehicle?.owner || null, model = kind === "cycle" ? "bicycle" : this.R.vehicles.models[v.model]?.name || "car";
      if (this.free(v.id, owner)) return this.let(what);
      Object.assign(what, { x: v.x, z: v.z, plate: v.plate || null, model: v.model, owner, ownerName: owner ? P.live.roster.people.get(owner)?.name || null : null, name: `a ${model.toLowerCase()}` });
      if (kind === "cycle") value = CYCLE_LOCK; else what.value = value = carValue(this.R, v.model, v.plate || v.id, v.shade ?? null);
    }
    if (this.free(what.id)) return this.let(what);
    if (Number.isFinite(what.x) && Math.hypot(P.at.x - what.x, P.at.z - what.z) > B.reach_m + 3) return { ok: false, error: "too far" };
    // (One that nobody locked: taken as it stands, and as much a theft.)
    if (kind === "cycle" && !this.play.bikes.locked(what.id)) return this.settle("in", what);
    const A = P.able?.able();   // (how good you are with a lock: abilities.mjs)
    this.bar = { what, value, ease: A?.fx.pick_ease ?? 1, slow: A?.fx.pick_time ?? 1, had: B.tries + (A?.can.one_more ? 1 : 0), tries: B.tries + (A?.can.one_more ? 1 : 0), state: "run", end: kind === "cycle" ? "The lock holds" : "The alarm goes off" };
    this.next();
    return { ok: true, bar: this.bar.n };
  }
  let(what) { this.open = { n: (this.n += 1), kind: what.kind, id: what.id }; return { ok: true, open: true }; }
  next() {
    const b = this.bar, B = this.R.crime.break_in;
    Object.assign(b, barOf(this.R, `${b.what.id}:${P_SEED(this.play)}:${b.tries}`, b.value), { n: (this.n += 1), state: "run", marks: null, at: this.play.now() });
    b.cross_s = Math.round(b.cross_s * b.slow * 100) / 100; b.count = b.tries === b.had ? COUNT_S : 0; b.lead_s = b.count || B.lead_s;
  }
  async tried(n, holds) {
    const b = this.bar, P = this.play;
    if (!b || b.n !== n || b.state !== "run") return { ok: false, error: "that bar has gone" };
    // (Sooner than the line can have crossed is no try at all.)
    if (P.now() - b.at < (b.count + b.cross_s) * 1000 * 0.8) return { ok: false, error: "the line is still crossing" };
    const m = judge(this.R, b.stripes, holds, b.cross_s, graceS(this.R, b.value, b.ease));
    b.marks = { ok: m.ok, words: m.words, pieces: m.pieces.map((p) => [Math.round(p.from * 1e4) / 1e4, Math.round(p.to * 1e4) / 1e4, p.white ? 1 : 0, p.held ? 1 : 0]) };
    b.state = "done"; b.until = P.now() + READ_MS;
    if (m.ok) { b.won = true; P.sounds.hear(b.what.kind === "door" ? "door" : "keys", b.what); }
    else { b.tries -= 1; P.sounds.hear("crash_small", b.what, { db: QUIET_DB }); this.heardBy(b.what); }
    return { ok: true, white: m.white, black: m.black, won: m.ok, left: b.tries };
  }
  //: A miss is heard: those near look round at it.
  heardBy({ x, z }) {
    const P = this.play;
    for (const q of P.people) if (!q.down && !P.reacting.has(q.id) && Math.hypot(q.x - x, q.z - z) < 12) P.reacting.set(q.id, { kind: "look", until: P.now() + 2600, t: P.now() });
  }
  //: Told to the world and the law: in, or its alarm going.
  async settle(got, w = this.bar.what) {
    const P = this.play, alarm = got === "alarm" && w.kind !== "cycle";
    const r = await P.send("break_in", { got, what: { kind: w.kind, id: w.id, plate: w.plate || null, owner: w.owner || null, ownerName: w.ownerName || null, name: w.name, value: w.value || null, x: w.x, z: w.z } });
    if (!r.ok) { P.notify(r.error); return r; }
    if (got === "in") { this.unlocked.add(w.id); this.let(w); }
    if (r.offence) P.police.crime(r.offence, { x: w.x, z: w.z }, { plate: w.plate || null, alarm: alarm && r.offence.alarm, victim: w.owner ? { id: w.owner, name: w.ownerName } : null, unseenVictim: alarm && Boolean(w.owner) });
    return r;
  }
  step() {
    this.robbery.greet(); this.robbery.step(); this.stepWork();
    const b = this.bar, now = this.play.now();
    if (!b) return;
    if (this.play.hold || this.play.moment) { this.bar = null; return; }
    if (b.state === "run" && now - b.at > (b.lead_s + b.cross_s) * 1000 + SILENT_MS) { this.bar = null; return; }
    if (b.state === "done" && now > b.until) {
      if (b.won) { b.state = "in"; b.until = now + 300; this.settle("in"); }
      else if (b.tries > 0) this.next();
      else if (b.what.kind === "cycle") { b.state = "alarm"; b.until = now + 1500; this.settle("alarm"); this.play.notify("The lock holds. Somebody may have seen you try."); }
      else { b.state = "alarm"; b.until = now + 1500; this.play.sounds.hear("horn", b.what); this.alarm = { x: b.what.x, z: b.what.z, until: now + 24_000, next: now + 900 }; this.settle("alarm"); this.play.notify("The alarm goes off."); }
    } else if ((b.state === "in" || b.state === "alarm") && now > b.until) this.bar = null;
  }
  stepWork() { const t = this.play.now(), dt = Math.min(0.5, Math.max(0, (t - (this.workedAt ?? t)) / 1000)); this.workedAt = t; this.work.step(dt); }
  sound() { const a = this.alarm, now = this.play.now(); if (!a) return; if (now > a.until) { this.alarm = null; return; } if (now >= a.next) { a.next = now + 900; this.play.sounds.hear("horn", a); } }

  snapshot() {
    const b = this.bar;
    return { bar: b ? { n: b.n, name: b.what.name, stripes: b.stripes, cross_s: b.cross_s, grace_s: graceS(this.R, b.value, b.ease), need: [this.R.crime.break_in.white, this.R.crime.break_in.black], lead_s: b.lead_s, count: b.count, left: b.tries, state: b.state, marks: b.marks, end: b.end } : null, open: this.open, shut: this.shut(), home: String(this.play.home()?.building ?? ""), ...this.glass.snapshot(), ...this.robbery.snapshot() };
  }
}
const P_SEED = (play) => Math.floor(play.now() / 1000);
