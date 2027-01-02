// Words and deeds, as the player in Unreal has them (docs/176): what is said in a robbery, the known
// faces who buy what was stolen (docs/city/contacts.mjs, fence-talk.mjs), and the message that comes in.
// LivePlay makes one (``talks``); play-robbery.mjs asks it for the words and for who stands at a fence.
//
//   tell(e, role, moment, {deed, quiet}) -> {took, beat} s    said aloud by whoever ``e`` is; ``deed`` is done
//       on the word it goes with. Without a recording it is still written, and takes as long as it reads.
//   mail  {n, name, icon, text, answer}    a message just in, for a few seconds (snapshot().mail)
import { DEALS, FaceTalk } from "../../docs/city/fence-talk.mjs";
import { inWords } from "../../docs/city/contacts.mjs";
import { serviceSay } from "../../docs/city/npc-script.mjs";
import { actionOf } from "../../docs/city/talk-run.mjs";
import { at as spokenAt, createCrewWords, createPoliceWords } from "../../docs/city/police-words.mjs";

const MAIL_MS = 8000, LOOK_MS = 1000, TALK_M = 4.4, FACE_M = 7, WALK_MS = 1.5, WINDOW_M = 0.75, ARMED_M = 7, LEAVE_MS = 9000;
//: How far a car may stand from his door for him to walk out to it.
const COMES_M = 24;
const ICONS = { car_buyer: "car", goods_buyer: "bag", boss: "work", lawyer: "law", driver: "cab", landlord: "home", club: "car" };
//: The picture beside a conversation: one of a few, or the first letters of the name.
export const iconOf = (t) => ICONS[t.kind] || String(t.name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

//: Whom you can talk to just now: the one you are facing within reach, as {id, name, what, metres, talking, e}, or null.
//: For the pop-up that asks what you want of them (choices.mjs): ``name`` theirs, ``what`` who they are to look at.
export const REACH_M = 2.6;
const FACING = 0.55, JOBS = { patrol: "police officer", police: "police officer", clerk: "clerk", resident: "neighbour" };
export function whoIsNear(play, reach = REACH_M) {
  const at = play.at, fx = -Math.sin(at.yaw), fz = -Math.cos(at.yaw), tills = play.counter?.entries() || [], faces = play.talks?.entries() || []; let best = null, bd = reach;
  if (play.car.active || play.riding || play.hold || play.moment || play.courtroom?.active) return null;
  // (Somebody behind a counter is reached over it.)
  for (const e of [...play.people, ...faces, ...tills]) {
    const dx = e.x - at.x, dz = e.z - at.z, d = Math.hypot(dx, dz), far = e.asked ? reach + 0.8 : reach;
    if (!e.person || e.down || e.extra || e.ride || (e.indoors && !play.room) || d > far || d >= bd + (e.asked ? 0.8 : 0) || (d > 0.6 && (dx * fx + dz * fz) / d < FACING)) continue;
    best = e; bd = d;
  }
  const who = best && play.whoOf(best); if (!who) return null;
  const job = best.asked ? "clerk" : String(who.job?.role || who.job || "resident");
  return { id: best.id, name: who.name, what: JOBS[job] || job.replace(/_/g, " "), metres: Math.round(bd * 10) / 10, talking: play.bar.talkingTo === best.id, e: best };
}
//: Talk to them: ``e`` is what whoIsNear gave, an entry, or an id. {ok} or {ok: false, error}. They speak first; with
//: ``first`` (one of ``asksOf``) it is you who begin, with that. The answers after that are the talk's own (snapshot().hints).
export const talkTo = (play, e, first = null) => play.speakTo(String(e?.id ?? e), first);
//: What you could begin with, for the pop-up: [{id, word}], politest first (no deeds: those have pop-ups of their own).
export function asksOf(play, e) { const q = play.whoCalled(String(e?.id ?? e)); return q ? play.bar.asks(q).map((o) => ({ ...o, word: actionOf(o.word) })) : []; }
//: What is really between you and somebody of the city, by the world's books (talk-run.mjs setOf): they work where you do, they work
//: for you, or they are an officer who has business with you now. Else null: a stranger.
export function tieOf(play, e) {
  const q = e?.person, p = q && play.self?.(); if (!p) return null; const id = q.id ?? e.id, at = q.work && String(q.work);
  if (["police", "patrol"].includes(q.role)) return play.police?.units?.().some((u) => u.id === id || u.officer?.id === id) ? "officer" : null;
  return at && p.job?.place && String(p.job.place.id) === at ? "coworker" : null;
}

export class LiveTalk {
  constructor(play) { Object.assign(this, { play, R: play.R, n: 0, turn: 0, people: new Map(), sold: new Set(), called: new Set(), mail: null, seen: null, lookAt: -Infinity, heat: false, cops: createPoliceWords(), medics: createCrewWords() }); }
  get keeper() { return this.play.crime.robbery.keeper; }
  get bar() { return this.play.bar; }

  // ---- words ------------------------------------------------------------------------------------------
  tell(e, role, moment, { deed = null, quiet = false } = {}) {
    const P = this.play, me = e === "you", who = me ? P.you() : P.whoOf(e); if (!who || !this.bar.ready) { deed?.(); return { took: 1.5, beat: 0 }; }
    const line = serviceSay(role, moment, { person: who, seed: `${who.id}|${Math.floor(P.now() / 60_000)}`, turn: (this.turn += 1), recent: this.bar.state.recent, hour: P.hour ?? 12 });
    if (!line) { deed?.(); return { took: 1.5, beat: 0 }; }
    return this.bar.tell(who.id, who, deed ? { ...line, deed } : line, me ? P.focus() : e, { quiet }) || { took: 1.5, beat: 0 };
  }
  //: Those who saw it say so: two at the most, one after the other, and then whoever is on the telephone.
  witnessed(list) { list.slice(0, 2).forEach((q, i) => { this.later = [...(this.later || []), { t: this.play.now() + 900 + i * 1500, run: () => this.tell(q.e, "witness", q.kind === "flee" ? "run" : q.kind, { quiet: true }) }]; }); }
  calls() {
    const P = this.play;
    for (const c of P.police.crimes?.() || []) for (const k of c.callers) {
      const key = `${c.id}|${k.id}`; if (k.state !== "talking" || this.called.has(key)) continue;
      this.called.add(key); if (this.called.size > 60) this.called.delete(this.called.values().next().value);
      const e = P.people.find((q) => q.id === k.id), robbed = /robbery|assault|brandish/.test(String(c.kind)); if (e && robbed && Math.hypot(e.x - P.at.x, e.z - P.at.z) < 18) this.tell(e, k.role === "victim" ? "robbed" : "witness", "call", { quiet: true });
    }
  }

  //: Whether you have something on you that was somebody else's (contacts.mjs tradeables).
  hot() { const w = this.play.world(), p = this.play.self(); return Boolean(p && w?.tradeables?.(p).some((q) => q.kind === "goods")); }
  //: The police say what they are doing (police-words.mjs).
  policeSay() {
    const P = this.play, you = P.focus(), units = P.police.units(), round = (m) => P.people.filter((q) => !q.down && Math.hypot(q.x - you.x, q.z - you.z) < m).length;
    const m = this.medics.step({ t: P.now() / 1000, crew: P.scenes.people(), you, crowd: round(9) }); if (m) this.tell(m.entry, "ambulance", m.moment, { quiet: true });
    if (!units.length && !P.police.chase?.on && !this.copsOn) return; this.copsOn = units.length > 0;
    const crowd = round(9);
    for (const { unit, moment } of this.cops.step({ t: P.now() / 1000, units, chase: P.police.chase, locked: P.police.locked, car: P.car.active, armed: P.crime.robbery.hand() === "pistol", hot: this.hot(), you, crowd })) {
      const where = spokenAt(unit), id = unit.officer ? `officer:${unit.id}` : unit.id;
      this.tell({ id, person: { id, name: "Officer", age: 38, role: "police" }, x: where.x, z: where.z }, "police", moment, { quiet: true });
    }
  }

  // ---- the known faces --------------------------------------------------------------------------------
  //: Whose place a fence is just now, as {face, person}; null: nobody is in; undefined: no known face for it.
  faceFor(fence) {
    const w = this.play.world(), me = this.play.self(), P = this.R.contacts?.people; if (!P || !w?.faceAt || !me) return undefined;
    const face = w.faceAt(me.id, fence); if (!face) return null;
    const person = this.resident(P[face].resident); return person ? { face, person } : undefined;
  }
  //: One of the city's own by their id, whether or not their home is near enough to be lived in just now
  //: (a home's people are always the same: fleet.mjs Roster.house).
  resident(id) {
    const S = this.play.live.roster; let p = S.people.get(id) || this.people.get(id); if (p) { this.people.set(id, p); return p; }
    const key = String(id).split(":")[1], home = S.places.get(key) || S.places.get(Number(key)); if (!home || !S.house) return null;
    S.house(home); p = S.people.get(id) || null; S.unhouse(home); if (p) this.people.set(id, p); return p;
  }
  //: Where they stand: a step out of the door; with no door known, the place's own spot, clear of walls.
  postOf(f) {
    const L = this.play.live, pl = L.roster.places.get(f.building) || L.roster.places.get(Number(f.building)), d = pl?.door || pl?.front, [x, z] = L.F.fromLonLat(f.lon, f.lat);
    // (``beside_m``: so far along the wall, where a tree stands before the door.)
    const b = f.beside_m || 0; if (d && Number.isFinite(d.nx)) return { x: d.x - d.nx * 1.1 + d.nz * b, z: d.z - d.nz * 1.1 - d.nx * b, yaw: Math.atan2(d.nx, d.nz), door: { x: d.x, z: d.z } };
    for (let r = 0; r < 26; r += 1.5) for (let a = 0; a < 12; a += 1) { const s = { x: x + Math.cos(a * Math.PI / 6) * r, z: z + Math.sin(a * Math.PI / 6) * r }; if (!L.city.footprintAt?.(s.x, s.z)) return { ...s, yaw: Math.atan2(x - s.x, z - s.z) + Math.PI, door: { ...s } }; }
    return null;
  }
  //: The keeper as someone who can be talked to.
  entries() { const k = this.keeper; return k?.face && !k.leaving && this.sees(k) ? [{ id: k.person.id, person: k.person, x: k.x, z: k.z, yaw: k.yaw, waits: true }] : []; }
  //: Nobody deals through a wall.
  sees(k) { const you = this.play.focus(), n = Math.min(60, Math.ceil(Math.hypot(k.x - you.x, k.z - you.z) / 0.35)), C = this.play.live.city; for (let i = 1; i <= n; i += 1) if (C.footprintAt?.(k.x + (you.x - k.x) * i / n, k.z + (you.z - k.z) * i / n)) return false; return true; }
  who(e) {
    const k = this.keeper; if (!k?.face || e?.person !== k.person) return null;
    const F = this.R.contacts.people[k.face], T = this.play.self()?.trade; return { name: F.name, tone: F.tone, voice: F.voice, face: k.face, met: Boolean(T?.known?.[k.face]?.met) };
  }
  converse(who, ctx) {
    if (!who.face) return null;
    const P = this.play, k = this.keeper, cars = Boolean(P.car.active);
    return new FaceTalk({ who, ctx, show: (n) => inWords(this.R, n), paid: (r) => this.paid(k, r),
      goods: () => { const w = P.world(), p = P.self(), all = w?.tradeables && p ? w.tradeables(p) : []; return cars ? all.filter((q) => q.kind === "cars" && q.id === P.car.vehicle) : all.filter((q) => q.kind === "goods"); } });
  }
  async deal(kind, thing) {
    const P = this.play, k = this.keeper; if (!DEALS.has(kind) || !k || !thing) return { ok: false, error: "nobody here buys that" };
    return this.paying(k, kind, thing, { fence: k.fence, ...(thing.kind === "cars" ? { car: thing.id } : { thing: thing.id }) });
  }
  //: (Sold, the car is his from the asking: he stays at its window till he has said so and paid.)
  async paying(k, kind, thing, args) { if (kind === "fence_sell" && thing.kind === "cars") k.stays = this.play.now() + 12_000; const r = await this.play.send(kind, args); if (!r.ok) k.stays = 0; return r; }
  //: The money is in your hand on the word; a car goes with him, and you are out of it.
  paid(k, r) {
    const P = this.play; if (k) { k.act = "HandOver"; k.until = P.now() + 1800; }
    P.sounds.hear("coins"); P.notify(`${r.sold[0].toUpperCase()}${r.sold.slice(1)} sold for ${this.R.fmt(r.cash)}.`);
    if (r.kind === "cars") this.handOverCar();
    P.fresh?.();
  }
  handOverCar() { const P = this.play, id = P.car.vehicle; if (!id) return; this.sold.add(id); P.had?.delete(id); this.later = [...(this.later || []), { t: P.now() + 2200, run: () => { if (P.car.vehicle === id) { P.car.out = P.now(); P.car.vehicle = null; P.car.plate = null; } } }]; }
  //: ``R`` by one of them: the talk, opened at the selling. False: they are not near enough yet.
  open() {
    const P = this.play, k = this.keeper; if (!k?.face || k.leaving) return null;
    if (Math.hypot(k.x - P.focus().x, k.z - P.focus().z) > TALK_M || !this.sees(k)) { P.notify(P.car.active ? "Stop, and he will come to you." : `Go up to ${this.R.contacts.people[k.face].name.split(" ")[0]} first.`); return { ok: false, error: "too far" }; }
    if (P.crime.robbery.armed()) { k.warned = P.now(); this.tell(k, k.face, "weapon"); return { ok: false, error: "put it away first" }; }
    if (this.bar.talkingTo === k.person.id) { this.bar.pick("sell"); return { ok: true }; }
    return { ok: Boolean(this.bar.start(this.entries()[0], "sell")) };
  }
  talking() { return Boolean(this.keeper && this.bar.talkingTo === this.keeper.person.id); }
  //: He is at your window: the one talk there is from inside a car.
  atWindow() { return Boolean(this.keeper?.window); }

  walk(k, to, dt) {
    const dx = to.x - k.x, dz = to.z - k.z, L = Math.hypot(dx, dz); if (L < 0.12) { k.moving = false; return true; }
    const s = this.play.stepRound(k, dx / L, dz / L, Math.min(L, WALK_MS * dt)); k.moving = true; k.yaw = Math.atan2(-s.x, -s.z); return false;
  }
  step(dt) {
    const P = this.play, now = P.now(), k = this.keeper, you = P.focus(), chase = Boolean(P.police.chase?.on), mine = P.self();
    const due = (this.later || []).filter((q) => q.t <= now); if (due.length) { this.later = this.later.filter((q) => q.t > now); for (const q of due) q.run(); }
    if (chase !== this.heat) { this.heat = chase; if (mine?.trade || mine?.hotcars?.length) P.send("heat", { on: chase }).catch(() => {}); }
    this.calls(); this.post(); this.policeSay();
    if (!k?.face) return;
    const away = Math.hypot(k.x - you.x, k.z - you.z);
    if (chase && !k.leaving) { k.leaving = now + LEAVE_MS; k.window = false; if (away < 20) this.tell(k, k.face, "police"); }
    if (k.leaving) { if (this.walk(k, k.home.door, dt * 1.6) || now > k.leaving) P.crime.robbery.keeper = null; return; }
    if (P.crime.robbery.armed() && away < ARMED_M && !(now - (k.warned ?? -Infinity) < 25_000)) { k.warned = now; this.tell(k, k.face, "weapon"); }
    // A car he would want, stopped by his door: he comes to its window, and goes back when it has gone.
    const c = P.car, hot = c.active && Math.abs(c.speed || 0) < 0.6 && this.R.contacts.people[k.face].buys === "cars" && ((k.stays || 0) > now || ((mine?.hotcars || []).some((q) => q.id === c.vehicle) && !this.sold.has(c.vehicle))) && Math.hypot(c.x - k.home.x, c.z - k.home.z) < COMES_M;
    if (hot) {
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), half = 0.95 + WINDOW_M, to = { x: c.x + fz * half + fx * 0.25, z: c.z - fx * half + fz * 0.25 };
      // (Round the car, not through it: by its nose when he is on the other side of it.)
      const side = (k.x - c.x) * fz - (k.z - c.z) * fx, via = side < half - 0.3 && !k.window ? { x: c.x + fx * 3.3 + fz * (half * 0.9), z: c.z + fz * 3.3 - fx * (half * 0.9) } : to;
      // (Something in his way for ten seconds, and he is near enough to talk: he talks from there.)
      k.hot ??= now; const near = now - k.hot > 10_000 && Math.hypot(k.x - c.x, k.z - c.z) < 4;
      if ((near && !k.window) || (this.walk(k, via, dt) && via === to)) { k.moving = false; k.yaw = Math.atan2(k.x - c.x, k.z - c.z); if (!k.window) { k.window = true; this.bar.start(this.entries()[0]); } }
      return;
    }
    k.window = false; k.hot = null;
    if (Math.hypot(k.x - k.home.x, k.z - k.home.z) > 0.15 && !this.talking()) { this.walk(k, k.home, dt); return; }
    k.moving = false; k.yaw = away < FACE_M ? Math.atan2(k.x - you.x, k.z - you.z) : k.home.yaw;
  }

  // ---- a message just in ------------------------------------------------------------------------------
  post() {
    const P = this.play, now = P.now(); if (this.mail && now > this.mail.until) this.mail = null;
    if (now - this.lookAt < LOOK_MS) return; this.lookAt = now;
    const w = P.world(), p = P.self(); if (!p || !w?.inbox) return;
    let box; try { box = w.inbox(p.id); } catch { return; }
    const rows = [...box.tabs.npc, ...box.tabs.players, ...box.tabs.system], last = Math.max(0, ...rows.map((t) => t.last || 0));
    P.unread = box.unread.players + box.unread.npc + box.unread.system;
    if (this.seen === null) { this.seen = last; return; }
    const t = rows.filter((q) => q.last > this.seen && q.unread > 0 && q.msgs.at(-1)?.from !== p.id).sort((a, b) => b.last - a.last)[0]; this.seen = Math.max(this.seen, last);
    if (!t || P.screen) return;
    this.n += 1; this.mail = { n: this.n, name: t.name || "Message", icon: iconOf(t), text: t.preview, answer: Boolean(t.waiting), until: now + MAIL_MS };
  }
  snapshot() { const m = this.mail; return m && !this.play.screen ? { n: m.n, name: m.name, icon: m.icon, text: m.text, answer: m.answer } : null; }
}
