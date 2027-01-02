// A fight as the player in Unreal has it (docs/199-fight.md). Unreal picks and plays the captured blow and what it does
// to the other (KerbsideMoves): it cannot wait for an answer, or whoever is hit moves half a second late. What it is
// told beforehand, for everyone near: how often they block or slip one, how strong they are (``near``). What it tells,
// at the moment of contact: who struck whom, how it ended ("hit" "hard" "fall" "block" "dodge" "miss"), and where they
// stand. Everything else is the city's here: the hurt, the law, who comes back at you and for how long, who joins in.
import { swingOf } from "../../docs/city/handling.mjs";
import { comesBackWith, fighterOf, friendStepsIn } from "../../docs/city/fighters.mjs";
import { instinct, RESPONSE } from "../../docs/city/hit-reaction.mjs";
import { temperamentOf } from "../../docs/city/temperament.mjs";
import { MISS } from "./play-blows.mjs";

const NEAR_M = 9, KEEP_MS = 9000, LOST_M = 9, LOST_MS = 3500, FIGHT_MOST_MS = 45_000, SHOWN_MS = 2600, SCENE_MOST_S = 9;
const ENDS = new Set(["hit", "hard", "fall", "block", "dodge", "miss"]), ZONES = { head: "head", side: "head", chin: "head", chest: "chest", belly: "belly", ribs: "chest" };

export class LiveFight {
  constructor(play) { this.play = play; this.foes = new Map(); this.struckBy = new Map(); this.n = 0; this.asked = null; this.down = null; this.sceneOn = false; this.shows = false; this.knocked = null; }
  one(id) { return this.play.people.find((q) => q.id === id) || null; }

  // ---- what Unreal is told -------------------------------------------------------------------------
  snapshot() {
    const P = this.play, at = P.at, near = [];
    for (const q of P.people) if (q.person && !q.down && !q.extra && Math.hypot(q.x - at.x, q.z - at.z) < NEAR_M) { const f = fighterOf(q.person); near.push({ id: q.id, block: f.child ? 0 : f.block, dodge: f.child ? 0 : f.dodge, strength: f.strength, ...(f.child ? { child: true } : {}) }); }
    return { near, foes: [...this.foes.values()].map(({ id, does }) => ({ id, does })), strike: this.asked && P.now() - this.asked.t < SHOWN_MS ? { n: this.asked.n, id: this.asked.id } : null, takedown: this.down, knocked: this.knocked && P.now() - this.knocked.t < SHOWN_MS ? { n: this.knocked.n, way: this.knocked.way, speed: this.knocked.speed } : null };
  }

  //: A car of the city's has run into you: which way it was going (Unreal's degrees) and how fast (m/s). Unreal has you fall.
  knock({ yaw, speed }) { this.knocked = { n: (this.n += 1), way: Math.atan2(-Math.cos(yaw), -Math.sin(yaw)) * 180 / Math.PI, speed, t: this.play.now() }; }

  // ---- a blow of yours ------------------------------------------------------------------------------
  //: "Attack", picked in a talk: Unreal strikes it. One that never does (a body with no moves) has it struck here.
  async ask(id) {
    this.asked = { n: (this.n += 1), id, t: this.play.now() }; const n = this.n;
    if (!this.shows) return this.play.punch(id);
    await new Promise((r) => setTimeout(r, SHOWN_MS)); return this.answered === n ? { ok: true } : this.play.punch(id);
  }
  async blow({ who, end = "hit", zone = "head", x, z, by = "you", move = null }) {
    if (this.play.moment) return { ok: true, missed: true };   // (behind a card nobody hits anybody)
    this.shows = true; if (this.asked?.id === who) this.answered = this.asked.n;
    const P = this.play, law = P.police.people().find((o) => o.id === who), q = this.one(who) || (law ? { ...law, person: { id: who, role: "police", name: law.name ? `Officer ${law.name}` : "Officer" } } : null); if (!ENDS.has(end) || !q) { P.sounds.hear(MISS, P.at, { db: -4 }); P.bar.did("swing", P.at); return { ok: true, missed: true }; }
    const r = P.reacting.get(who); if (Number.isFinite(x)) { q.x = x; q.z = z; if (r) { r.x = x; r.z = z; } }
    if (by !== "you") return this.struck(q, end, zone);
    const f = fighterOf(q.person); if (f.child) return { ok: true, missed: true };
    const blows = (this.struckBy.get(who) || 0) + 1; this.struckBy.set(who, blows);
    if (end === "miss" || end === "dodge" || end === "block") {
      P.sounds.hear(end === "block" ? "punch" : MISS, q, end === "block" ? { db: -8 } : { db: -4 }); P.bar.did("swing", P.at);
      // (Not touched, but swung at: they do about it what they are.)
      const t = temperamentOf({ id: q.id, age: q.person.age, base: { role: q.person.role } }), act = instinct(t, { reaction: { kind: "flinch" }, strength: f.strength, forward: f.forward, attacker: P.self()?.vitals?.strength ?? 50, witnesses: P.witnesses(q.x, q.z, who), role: q.person.role, seed: `${who}:${P.now()}` }).act;
      if (act === "arrest") { P.police.arrestNow?.({ id: `swing:${this.n += 1}`, crime: "assault", severity: 2 }, { x: q.x, z: q.z }); return { ok: true, end }; }
      this.answers(q, RESPONSE[act] || "flee", f, blows); return { ok: true, end };
    }
    // (Something in the hand that cannot be swung: it is said, as in the air.)
    { const hand = P.crime?.glass?.hand?.(), sw = hand ? swingOf(P.R, hand, P.self()?.vitals?.strength ?? 50) : null; if (sw && !sw.ok) { P.notify(`${sw.reason.split(". ")[0].replace(/\.$/, "")}. Hold Q to throw it.`); P.sounds.hear(MISS, P.at, { db: -10 }); return { ok: true, missed: true }; } }
    P.sounds.hear("punch", q); P.bar.did("punch", { id: who, x: q.x, z: q.z, by: "you" });
    const police = P.people.some((e) => e.id !== who && ["police", "patrol"].includes(e.person?.role) && Math.hypot(e.x - q.x, e.z - q.z) < 45);
    const s = await P.send("strike_person", { npc: { id: who, name: q.person?.name, role: q.person?.role, phone: true, age: q.person?.age, strength: f.strength, forward: f.forward, x: q.x, z: q.z, yaw: q.yaw }, witnesses: P.witnesses(q.x, q.z, who), reaction: { kind: end === "fall" ? "fall" : end === "hard" ? "stumble" : "flinch", zone: ZONES[zone] || "head", steps: end === "hard" ? 1 : 0, fracture: false }, near: { police } });
    if (!s.ok) { P.notify(s.error); return s; }
    const name = q.person?.name || "They", L = Math.hypot(q.x - P.at.x, q.z - P.at.z) || 1, dx = (q.x - P.at.x) / L, dz = (q.z - P.at.z) / L;
    if (s.down) { this.stop(who); P.reacting.delete(who); P.down(who, q.x, q.z, Math.atan2(dx, dz), { carried: (s.injury?.severity || 1) >= 3, shown: end === "fall" }); P.bar.did("down", { id: who, x: q.x, z: q.z, by: "you" }); }
    if (s.offence) { if (s.arrest) P.police.arrestNow(s.offence, { x: q.x, z: q.z }); else P.police.crime(s.offence, { x: q.x, z: q.z }, { victim: { id: who, name: q.person?.name, phone: true } }); }
    P.notify(s.down ? `${name} goes down: ${s.injury.type}` : `${name}: ${s.injury.type}`);
    if (!s.down && !s.arrest) this.answers(q, s.response, f, blows);
    this.friends(q); P.look = 0; return { ok: true, end, down: s.down, response: s.response };
  }
  //: What they do next: at you, away from you, on the telephone, stood there. One who has had enough runs or calls.
  answers(q, response, f, blows) {
    const P = this.play, had = this.foes.get(q.id);
    // (Whoever is at it already goes on till they have had enough: not a new mind with every blow.)
    if (had && blows < f.stands) response = "hit back"; else if (response === "hit back" && blows >= f.stands + 1) response = temperamentOf(q.person).nerve > 0.6 ? "call police" : "flee";
    if (response === "hit back") { this.start(q, { blows }); return; }
    this.stop(q.id);
    P.reacting.set(q.id, { kind: { flee: "flee", "call police": "call", "call for help": "call", freeze: "freeze" }[response] || "freeze", stance: response === "freeze" ? "HandsUp" : null, act: null, until: P.now() + KEEP_MS, t: P.now(), x: q.x, z: q.z, wait: P.now() + 350, yaw: Math.atan2(q.x - P.at.x, q.z - P.at.z) });
  }

  // ---- they come at you -------------------------------------------------------------------------------
  start(q, { blows = 1, does = null, throws = null } = {}) {
    const P = this.play, f = fighterOf(q.person), had = this.foes.get(q.id); if (f.child) return false;
    const kind = does || (had?.does === "fight" ? "fight" : comesBackWith(f, blows, q.id));
    this.foes.set(q.id, { id: q.id, does: kind, left: Math.max(had?.left || 0, throws ?? (kind === "push" ? 1 : f.throws)), since: had?.since || P.now(), lost: 0, blows });
    P.reacting.set(q.id, { kind: "fight", act: null, until: P.now() + FIGHT_MOST_MS, t: P.now(), x: q.x, z: q.z }); return true;
  }
  stop(id) { this.foes.delete(id); }
  //: One of theirs has got to you, or been stopped. Two notes to the world: that it was thrown, and what it did.
  async struck(q, end, zone) {
    const P = this.play, foe = this.foes.get(q.id); if (!foe) return { ok: false, error: "they are not fighting you" };
    foe.left -= 1; const name = q.person?.name || "They", clean = end === "hit" || end === "hard" || end === "fall"; P.sounds.hear(end === "dodge" || end === "miss" ? MISS : "punch", P.at, clean ? {} : { db: -8 });
    if (clean) {
      await P.send("confront", { npc: { id: q.id, name: q.person?.name, x: q.x, z: q.z }, kind: "insult", does: "swing" }); const h = await P.send("hit_back", { npc: q.id });
      if (h.ok && h.hurt) P.notify(`${name} ${foe.does === "push" ? "shoves" : "hits"} you: -${h.hurt} health`);
    }
    if (foe.left <= 0) this.over(q, foe.does === "push" ? "push" : "done");
    return { ok: true, end, left: foe.left };
  }
  //: They have had their say: a look, and off. One who only shoved you stands there.
  over(q, how) {
    const P = this.play; this.stop(q.id); if (!q) return;
    P.reacting.set(q.id, how === "push" ? { kind: "freeze", stance: "Point", act: null, until: P.now() + 3500, t: P.now(), x: q.x, z: q.z } : { kind: "back", pace: 1.5, act: null, until: P.now() + 40_000, t: P.now(), x: q.x, z: q.z });
  }
  //: Whoever lives with them and is by: in with them, if they are the sort.
  friends(q) {
    const P = this.play, hh = q.person?.hh; if (!hh || this.foes.size >= 3) return;
    for (const o of P.people) if (o.id !== q.id && o.person?.hh === hh && !o.down && !o.extra && !P.reacting.has(o.id) && Math.hypot(o.x - q.x, o.z - q.z) < 12) {
      const f = fighterOf(o.person); if (friendStepsIn(f, `${o.id}:${q.id}`)) this.start(o, { blows: 2, does: "fight" }); else if (!f.child) P.reacting.set(o.id, { kind: "call", until: P.now() + KEEP_MS, t: P.now(), x: o.x, z: o.z });
    }
  }
  //: Each step: a fight ends when they have lost you, when it has gone on too long, or when the police have you.
  step(dt) {
    const P = this.play, held = Boolean(P.hold) || P.car.active || P.courtroom.active || P.hidden || Boolean(P.moment);
    for (const foe of [...this.foes.values()]) {
      const q = this.one(foe.id); if (!q || q.down) { this.stop(foe.id); continue; }
      const far = Math.hypot(q.x - P.at.x, q.z - P.at.z); foe.lost = far > LOST_M || held ? foe.lost + dt * 1000 : 0;
      if (foe.lost > LOST_MS || P.now() - foe.since > FIGHT_MOST_MS || held) this.over(q, "done");
    }
    if (P.police.pose?.kind === "pinned") { if (!this.down) { const o = P.police.units().filter((u) => u.officer).sort((a, b) => this.off(a.officer) - this.off(b.officer))[0]; this.down = o ? { n: (this.n += 1), id: this.officerId(o) } : null; } }
    else if (!P.police.locked) { this.down = null; this.sceneOn = false; }
  }
  off(o) { return Math.hypot(o.x - this.play.at.x, o.z - this.play.at.z); }
  officerId(u) { const o = this.play.police.people().slice().sort((a, b) => Math.hypot(a.x - u.officer.x, a.z - u.officer.z) - Math.hypot(b.x - u.officer.x, b.z - u.officer.z))[0]; return o?.id ?? null; }
  //: Unreal is showing the take-down (or has done, or it was skipped).
  scene({ on }) { this.shows = true; this.sceneOn = Boolean(on); return { ok: true }; }
  waits(t) { return this.sceneOn && t < SCENE_MOST_S; }
}
