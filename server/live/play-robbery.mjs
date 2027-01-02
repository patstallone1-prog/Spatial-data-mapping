// Robbery, stolen goods, the pistol and giving yourself up, as the player in Unreal does them
// (docs/174; the rules are docs/city/robbery.mjs, arms.mjs, chase.mjs). LiveCrime (play-crime.mjs)
// makes one. What `R` does just now is one thing, said on the screen:
//
//   prompt  {id, word}                 "Put your hands up", "Rob them", "Hold up the till", "Sell the watch"...
//   armed   true while a weapon is in your hand; gun {rounds} | null
//   chase   {t_s, left_s (till they give up looking; -1: they see you), most_s, cars, seen, helicopter} | null
//   drawer  {x, z} | null: a till's drawer stood open with the money in it (R takes it)
//   shots   [{n, by: "you"|"officer", from, to, hit}]    metres
//
// Acts: {act: "r"} (does the prompt), {act: "hands_up"}, {act: "shoot", pitch, yaw}, {act: "reload"},
// {act: "wield", item} (into the hand, or null: away).
import { hitChance, isWeapon } from "../../docs/city/arms.mjs";
import { eightOn } from "../../docs/city/eight.mjs";
import { carried } from "../../docs/city/inventory.mjs";
import { hash32 } from "../../docs/city/people.mjs";
import { answerOf, fenceAt } from "../../docs/city/robbery.mjs";
import { temperamentOf } from "../../docs/city/temperament.mjs";

const KEEP_MS = 2500, TILL_M = 3, NOTICE_M = 14;
//: So far in past the door's line is inside (m).
const INSIDE_M = 0.6;
//: How long an emptied-out drawer stands open, and how far off you are when it is shut behind you.
const DRAWER_MS = 45_000, SHUT_M = 9;

//: A traced weapon: how long till they are at your door, and how long they keep trying before it goes by post.
//: Near enough to your home to put something away in it.
const HOME_M = 14;
const KEEPS = new Set(["unemployed", "remote_worker"]);
const KNOCK_MS = 60_000, POST_MS = 6 * 60_000;
export class LiveRobbery {
  constructor(crime) { Object.assign(this, { crime, play: crime.play, R: crime.R, shots: [], clerks: new Map(), keeper: null, pending: new Map(), n: 0, busy: false, lastShot: -Infinity, out: -Infinity }); }
  hand() { return this.crime.glass.hand(); }
  armed() { return isWeapon(this.R, this.hand()); }
  free() { const P = this.play; return !P.hold && !P.car.active && !P.riding && !P.moment && !P.courtroom.active && !this.busy; }

  // ---- who and where ------------------------------------------------------------------------------
  inFront(reach) {
    const P = this.play, at = P.at, fx = -Math.sin(at.yaw), fz = -Math.cos(at.yaw); let best = null, bd = reach;
    for (const q of P.people) { const dx = q.x - at.x, dz = q.z - at.z, d = Math.hypot(dx, dz); if (d < bd && !q.down && q.person && !q.extra && !q.clerk && (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.6) { best = q; bd = d; } }
    return best;
  }
  //: The till you are at: inside the shop, within three metres of it and nothing between. In the street, or in the
  //: doorway, it is the door's own prompt (it was offered through the door, 2026-12-25).
  till() {
    const P = this.play, at = P.at; let best = null, bd = TILL_M;
    // In a shop with its goods out: the till that is there, or the one already serving by the door.
    const S = P.shopping?.now, pl0 = S && P.live.roster.places.get(S.id); if (pl0) { const c = this.clerks.get(String(S.id)); if (!c) { const b = P.shopping.atTill() && P.shopping.behindTill(); return b ? { place: pl0, ...b } : null; } if (Math.hypot(c.x - at.x, c.z - at.z) < bd) return { place: pl0, x: c.x, z: c.z, yaw: c.yaw }; }
    for (const pl of P.live.roster.places.values()) {
      if (!pl.shops?.length || Math.abs(pl.x - at.x) > 60 || Math.abs(pl.z - at.z) > 60) continue;
      const d = this.crime.work.doorOf(pl); if (!d || !Number.isFinite(d.nx)) continue;
      // (In a dining room whose counter is known, behind that; else a step inside the door. From inside only.)
      const c = P.shopping?.counters.get(String(pl.id)), t = c || { x: d.x + d.nx * 2.2, z: d.z + d.nz * 2.2, yaw: Math.atan2(d.nx, d.nz) }, k = Math.hypot(d.nx, d.nz) || 1, inside = ((at.x - d.x) * d.nx + (at.z - d.z) * d.nz) / k > INSIDE_M;
      const was = c && this.clerks.get(String(pl.id)); if (was && !was.act) Object.assign(was, c);
      const m = inside ? Math.hypot(t.x - at.x, t.z - at.z) : Infinity; if (m < bd && this.sees(at, t)) { bd = m; best = { place: pl, x: t.x, z: t.z, yaw: t.yaw }; }
    }
    return best;
  }
  //: Nothing between you and it: both in the one building, none of another's walls.
  sees(at, t) { const C = this.play.live.city, a = C.footprintAt(at.x, at.z), b = C.footprintAt(t.x, t.z); return !a || !b || a === b || (a.pl?.id ?? a.id) === (b.pl?.id ?? b.id); }
  //: Whoever works there, stood at it: one of the city's own, moved, never a new one.
  clerkOf(t) {
    const P = this.play, id = String(t.place.id); if (this.clerks.has(id)) return this.clerks.get(id);
    if (P.shopping?.shutWord(t.place)) return null;   // (shut: nobody is at it)
    const down = (p) => P.downs.has(p.id) || P.gone.has(p.id), all = this.staff(id).filter((p) => !down(p));
    const p = all.find((q) => !P.entries.has(q.id)) || null, c = p ? { person: p, x: t.x, z: t.z, yaw: t.yaw, t: P.now() } : null; this.clerks.set(id, c); if (c) P.bar.warm(P.whoOf(c), "till"); return c;
  }
  //: Who works at a shop (made once a minute: the roster is some thousands).
  staff(id) { const now = this.play.now(); if (!this.staffs || now - this.staffAt > 60_000) { this.staffs = new Map(); this.staffAt = now; for (const p of this.play.live.roster.people.values()) { const w = String(p.work?.id ?? p.work ?? ""); if (w) this.staffs.has(w) ? this.staffs.get(w).push(p) : this.staffs.set(w, [p]); } } return this.staffs.get(id) || []; }
  //: Whoever buys at a fence: one of the city's own with no shift to be at, stood
  //: outside its door while you are near. Never a new person, and gone in with the police about.
  keep() {
    const P = this.play, F = P.live.F, at = P.at, near = F?.fromLonLat && !P.police.chase?.on ? this.R.crime.fences.places.find((f) => { const [x, z] = F.fromLonLat(f.lon, f.lat); return Math.hypot(x - at.x, z - at.z) < 90; }) : null;
    // (Going in with the police about, they are seen to go: play-talk.mjs.)
    if (!near) { if (!this.keeper?.leaving && !(this.keeper?.face && P.police.chase?.on)) this.keeper = null; return; }
    const k = P.talks.faceFor(near.id); if (this.keeper?.fence === near.id && (this.keeper.face || null) === (k?.face || null)) return;
    if (k === null) { this.keeper = null; return; }
    const post = P.talks.postOf(near); if (!post) return;
    if (k) { this.keeper = { fence: near.id, face: k.face, person: k.person, ...post, home: post, act: null, until: 0 }; P.bar.warm(P.whoOf(this.keeper), k.face); return; }
    const free = [...P.live.roster.people.values()].filter((p) => KEEPS.has(p.role) && (p.age ?? 30) >= 24 && (p.age ?? 30) < 65 && !P.downs.has(p.id) && !P.gone.has(p.id)); if (!free.length) return;
    const person = free.reduce((a, b) => (hash32(near.id, String(a.id)) < hash32(near.id, String(b.id)) ? a : b));
    // (The door's own way is in: a step out of it, looking down the way you come.)
    this.keeper = { fence: near.id, face: null, person, ...post, home: post, act: null, until: 0 };
  }
  hot() { const p = this.play.self(), w = this.play.world(); return p && w?.thingBook ? [...w.thingBook().all.values()].filter((t) => t.hot && t.at.kind === "held" && t.at.holder === p.account) : []; }
  here() { const at = this.play.focus(), F = this.play.live.F; const [lon, lat] = F?.toLonLat ? F.toLonLat(at.x, at.z) : [NaN, NaN]; return { lon, lat }; }

  //: What `R` would do now, or null.
  prompt() {
    const P = this.play, R = this.R;
    if (P.hold || P.moment || P.courtroom.active || P.riding || this.busy) return null;
    const d = this.drawer; if (d && !P.car.active && Math.hypot(d.x - P.at.x, d.z - P.at.z) < TILL_M) return { id: "take", word: "Take the money", drawer: d };
    const S = P.police.chase, at = this.here();
    if (S?.on && !P.car.active && P.police.units().some((u) => Math.hypot((u.officer || u).x - P.at.x, (u.officer || u).z - P.at.z) < 45)) return { id: "hands_up", word: "Put your hands up" };
    const car = P.car.active && P.car.vehicle, f = Number.isFinite(at.lon) ? fenceAt(R, at, car ? R.crime.fences.car_reach_m : null) : null;
    if (f && !S?.on && !P.talks.talking() && !(this.keeper?.fence !== f.id && P.talks.faceFor(f.id) === null)) {
      const p = P.self(), c = (p?.hotcars || []).find((q) => (car ? q.id === P.car.vehicle : false)); if (c) return { id: "sell_car", word: "Sell the car", fence: f, car: c.id };
      const t = !car && this.hot()[0]; if (t) return { id: "sell", word: `Sell the ${R.items[t.sku].name.toLowerCase()}`, fence: f, thing: t.id };
    }
    // Home with it, the police shaken off: yours from now on (robbery.mjs), the car too.
    const h = P.home?.(), mine = P.self(); if (h && mine && !S?.on && (Math.hypot(h.x - P.at.x, h.z - P.at.z) < HOME_M || (h.building !== undefined && String(P.room ?? "") === String(h.building)))) {
      const c = car && (mine.hotcars || []).find((q) => q.id === car && !q.home); if (c) return { id: "keep_car", word: "Keep the car", car: c.id };
      const t = !car && !P.vault?.has() && this.hot()[0]; if (t) return { id: "keep", word: `Put the ${R.items[t.sku].name.toLowerCase()} away`, sku: t.sku };
    }
    if (P.car.active) return null;
    if (this.armed()) {
      const q = this.inFront(R.crime.robbery.reach_m); if (q) return { id: "rob", word: "Rob them", who: q };
      // (Whoever has their hands up already, or is on the telephone about it, is not held up again.)
      const t = this.till(), c = t && this.clerkOf(t); if (c && !["HandsUp", "HandOver", "Call"].includes(c.act)) return { id: "till", word: "Hold up the till", till: t };
    }
    const C = R.crime.arms.counter; if (Number.isFinite(at.lon) && P.self() && !P.self().inventory?.pistol && Math.hypot((at.lon - C.lon) * 87_900, (at.lat - C.lat) * 110_574) < C.reach_m) return { id: "pistol", word: `Buy a pistol, registered to you (${R.fmt(R.items.pistol.price)})` };
    // (Food that is ready goes before a shift at its counter; work in front of you before what is in your bag.)
    const work = this.crime.work.prompt(), eat = P.asks?.eats?.prompt();
    // (With your mouth full the same key does not ask for a job.)
    if (work && P.asks?.eats?.chewing() && /^work:(shift|off|needs)$/.test(work.id)) return null;
    return eat && (!work || (eat.served && /^work:(shift|off|needs)$/.test(work.id))) ? eat : work;
  }

  async act(body) {
    switch (body.act) {
      case "r": return this.doIt(this.prompt());
      case "hands_up": return { ok: this.play.police.surrender() };
      case "shoot": return this.shoot(body);
      case "reload": { const r = await this.play.send("reload", {}); if (!r.ok) this.play.notify(r.error); await this.play.fresh?.(); return r; }
      //: The next weapon you have on you into your hand; after the last, none.
      case "draw": {
        if (eightOn(this.R)) return this.play.vault.draw();
        const p = this.play.self(), have = this.R.crime.arms.weapons.filter((i) => p?.inventory?.[i] > 0); if (!have.length) { this.play.notify("You have no weapon on you."); return { ok: false, error: "no weapon" }; }
        // (What is carried in the hands is put down first: a brick, a bag. One that cannot be drawn all the same is passed over; empty hands always can be.)
        const more = have.slice(have.indexOf(this.hand()) + 1); if (more.length) for (const l of carried(this.R, p.inventory)) if (!more.includes(l.item)) await this.play.send("drop", { item: l.item, qty: l.qty });
        let next = null; for (const i of have.slice(have.indexOf(this.hand()) + 1)) if ((await this.play.send("hold", { item: i })).ok) { next = i; break; }
        if (!next) await this.play.send("stow", {}); this.crime.glass.holding = next; this.play.notify(next ? `In your hand: ${this.R.items[next].name.toLowerCase()}.` : "Hands empty."); await this.play.fresh?.(); this.crime.glass.holding = undefined; return { ok: true, hands: next };
      }
      case "wield": { const r = await (body.item ? this.play.send("hold", { item: body.item }) : this.play.send("stow", {})); if (r.ok) this.crime.glass.holding = body.item || null; else this.play.notify(r.error); await this.play.fresh?.(); this.crime.glass.holding = undefined; return r; }
      default: return null;
    }
  }
  async doIt(w) {
    const P = this.play; w ||= P.crime.work.busyHands() ? null : P.asks?.eats?.prompt({ asked: true }); if (!w) { this.crime.work.whyNot(); return { ok: false, error: "nothing to do here" }; }
    if (w.id === "hands_up") return { ok: P.police.surrender() };
    if (w.id.startsWith("eat:")) return P.asks.eats.take(w);
    if (w.id.startsWith("work:")) return this.crime.work.doIt(w);
    this.busy = true;
    try {
      if (w.id === "rob") return await this.rob(w.who);
      if (w.id === "till") return await this.holdUp(w.till);
      if (w.id === "take") return await this.takeTill(w.drawer);
      if ((w.id === "sell" || w.id === "sell_car") && this.keeper?.face) return P.talks.open();
      if (w.id === "keep" || w.id === "keep_car") {
        const r = w.id === "keep" ? await P.send("home_store", { item: w.sku }) : await P.send("keep_car", { car: w.car });
        P.notify(r.ok ? "Yours now. No shop will buy it, but a fence will." : r.error); if (r.ok) P.sounds.hear("bag"); await P.fresh?.(); return r;
      }
      const r = w.id === "pistol" ? await P.send("buy_pistol", {}) : await P.send("fence_sell", { fence: w.fence.id, ...(w.car ? { car: w.car } : { thing: w.thing }) });
      if (!r.ok) { P.notify(r.error); return r; }
      if (w.id === "pistol") P.notify(`Pistol bought. Number ${r.serial}, registered to ${r.registered.name}.`); else { const k = this.keeper; if (k) { k.act = "HandOver"; k.until = P.now() + 1800; } P.sounds.hear("coins"); P.notify(`${r.sold} sold for ${this.R.fmt(r.cash)}.`); }
      if (w.car) P.talks.handOverCar();
      await P.fresh?.(); return r;
    } finally { this.busy = false; }
  }

  // ---- the robbery ---------------------------------------------------------------------------------
  react(q, kind, secs, act = null) { const P = this.play; P.reacting.set(q.id, { kind, until: P.now() + secs * 1000, t: P.now(), x: q.x, z: q.z, ...(act ? { stance: act } : {}) }); }
  //: Everyone near who can see: some run, some call, some stand frozen. Nobody carries on.
  noticed(but, reach = NOTICE_M) {
    const P = this.play, saw = [];
    for (const q of P.people) {
      if (q.id === but || q.down || q.extra || !q.person || P.reacting.has(q.id) || Math.hypot(q.x - P.at.x, q.z - P.at.z) > reach || P.sight(q.x, q.z, P.at.x, P.at.z)) continue;
      const t = temperamentOf(q.person), kind = t.nerve < 0.4 ? "flee" : t.civic > 0.5 ? "call" : "freeze"; this.react(q, kind, 9, "HandsUp"); saw.push({ e: q, kind });
    }
    P.talks.witnessed(saw);
  }
  //: What is said is what is done: hands go up as you say it, and what they give is held out on the word.
  async rob(q) {
    const P = this.play, T = P.talks, name = q.person.name || "Someone", t = temperamentOf(q.person), gun = this.hand() === "pistol", answer = answerOf(this.R, t, { gun, seed: `${q.id}:${Math.floor(P.now() / 86_400_000)}` });
    P.bar.warm(P.whoOf(q), "robbed"); const said = T.tell("you", "you", gun ? "rob_gun" : "rob"); await this.wait(Math.min(0.5, said.took * 0.4)); this.react(q, "freeze", said.took + 1.2, "HandsUp"); this.noticed(q.id);
    await this.wait(Math.max(this.R.crime.robbery.answer_s, said.took + 0.15) - Math.min(0.5, said.took * 0.4));
    const r = await P.send("rob", { who: { id: q.id, name, role: q.person.role || null, age: q.person.age, x: q.x, z: q.z, temperament: t }, answer });
    if (!r.ok) { P.notify(r.error); return r; }
    const line = T.tell(q, "robbed", ["comply", "freeze"].includes(r.does) && !r.cash && !r.thing ? "nothing" : r.does); P.bar.wronged?.("punched", q.id);
    if (r.does === "flee") this.react(q, "flee", 12);
    else if (r.does === "fight" && P.fight?.shows) P.fight.start(q, { blows: 2, does: "fight" });
    else if (r.does === "fight") { this.react(q, "fight", 3); await this.wait(0.7); const h = await P.send("hit_back", { npc: q.id }); P.sounds.hear("punch"); if (h.ok && h.hurt) P.notify(`${name} hits you: -${h.hurt} health`); this.react(q, "flee", 10); }
    else {
      const over = this.R.crime.robbery.hand_over_s; await this.wait(line.beat);
      this.react(q, "give", Math.max(over, line.took - line.beat), r.does === "freeze" ? "HandsUp" : "HandOver"); await this.wait(over * 0.7);
      if (r.cash) P.sounds.hear("coins"); P.notify(r.cash || r.thing ? `You take ${[r.cash ? this.R.fmt(r.cash) : null, r.thing ? `their ${r.thing.name.toLowerCase()}` : null].filter(Boolean).join(" and ")}.` : "They have nothing left on them.");
      if (r.thing) { P.notify("It is yours once you have it home."); this.owed(q.person, r.thing); }
      await this.wait(Math.max(0, line.took - line.beat - over * 0.7)); this.react(q, "flee", 10);
    }
    P.police.crime(r.offence, { x: q.x, z: q.z }, { victim: { id: q.id, name, phone: true } }); await P.fresh?.(); return r;
  }
  //: The clerk's word opens the drawer; what is in it lies there until you take it (R), or it is shut.
  async holdUp(t) {
    const P = this.play, T = P.talks, c = this.clerkOf(t); if (!c) { P.notify("Nobody is at the till."); return { ok: false, error: "nobody at the till" }; }
    const q = c.person, e = { person: q, x: c.x, z: c.z }, name = q.name || "The clerk", temper = temperamentOf(q), gun = this.hand() === "pistol", answer = answerOf(this.R, temper, { gun, seed: `${q.id}:${Math.floor(P.now() / 86_400_000)}` });
    const said = T.tell("you", "you", gun ? "till_gun" : "till"); await this.wait(Math.min(0.5, said.took * 0.4)); c.act = "HandsUp"; c.until = P.now() + 60_000; this.noticed(q.id);
    await this.wait(Math.max(this.R.crime.robbery.answer_s, said.took + 0.15) - Math.min(0.5, said.took * 0.4));
    const r = await P.send("hold_up", { place: { id: t.place.id, x: t.x, z: t.z }, till: { x: t.x, z: t.z }, clerk: { id: q.id, name, temperament: temper }, answer, leave: true });
    if (!r.ok) { P.notify(r.error); c.act = null; return r; }
    const line = T.tell(e, "till", r.does !== "fight" && r.empty ? "empty" : r.does);
    if (r.does === "fight") c.act = "PunchGuard";
    else {
      // The word and the drawer are one event.
      await this.wait(line.beat); P.sounds.hear("till", t); c.act = "HandOver"; c.drawer = true;
      if (r.there) this.drawer = { place: t.place.id, x: t.x, z: t.z, there: r.there, clerk: c, until: P.now() + DRAWER_MS }; else P.notify("The drawer is empty.");
      const back = Math.max(this.R.crime.robbery.hand_over_s, line.took - line.beat); T.later = [...(T.later || []), { t: P.now() + back * 1000, run: () => { if (c.act === "HandOver") c.act = "HandsUp"; } }];
    }
    P.police.crime(r.offence, { x: t.x, z: t.z }, { alarm: true, victim: { id: q.id, name, phone: true }, unseenVictim: true }); await P.fresh?.(); return r;
  }
  async takeTill(d) {
    const P = this.play, r = await P.send("take_till", { place: { id: d.place, x: d.x, z: d.z }, till: { x: d.x, z: d.z } }); this.drawer = null;
    if (!r.ok) { P.notify(r.error); return r; }
    P.sounds.hear("coins", d); P.notify(`You take ${this.R.fmt(r.cash)} from the till.`); if (d.clerk.act !== "Call") P.talks.tell({ person: d.clerk.person, x: d.clerk.x, z: d.clerk.z }, "till", "taken"); await P.fresh?.(); return r;
  }
  //: You away from it, or long enough gone by: the drawer shut, and whoever is there on the telephone.
  shut() {
    const P = this.play, now = P.now(), d = this.drawer; if (d && (now > d.until || Math.hypot(d.x - P.at.x, d.z - P.at.z) > SHUT_M)) this.drawer = null;
    for (const c of this.clerks.values()) if (c && c.act && c.act !== "Call" && !this.busy && this.drawer?.clerk !== c && (Math.hypot(c.x - P.at.x, c.z - P.at.z) > 5 || now > (c.until || 0))) { c.act = "Call"; c.until = now + 30_000; P.talks.tell({ person: c.person, x: c.x, z: c.z }, "till", "call", { quiet: true }); } else if (c && c.act === "Call" && now > c.until) c.act = null;
  }
  wait(s) { return this.play.random === Math.random ? new Promise((r) => setTimeout(r, s * 1000)) : Promise.resolve(); }

  // ---- the one robbed ------------------------------------------------------------------------------
  //: They miss it, and go to a shop that sells it to buy another: a stop put into the day they are having.
  owed(person, thing) {
    const P = this.play, tt = P.tt, R = this.R; if (!tt) return;
    const sold = new Set(Object.entries(R.stores.kinds).filter(([, k]) => k.items.includes(thing.sku)).flatMap(([, k]) => k.at)); let best = null, bd = 1500;
    const from = P.entries.get(person.id) || P.at; for (const pl of P.live.roster.places.values()) if ((pl.shops || []).some((s) => sold.has(`shop:${s}`))) { const d = Math.hypot(pl.x - from.x, pl.z - from.z); if (d < bd) { bd = d; best = pl; } }
    if (!best) return;
    const now = tt.gameMinute ?? 720, before = Math.min(45, 4 + Math.ceil(bd / 70)), w = P.world(), due = (w?.owes || []).find((o) => o.id === thing.id), gap = due ? (due.from - w.now) / 60_000 : 30, start = Math.ceil(now + Math.max(20, gap) + before);
    if (start > 1300) return;
    person.again = { day: tt.day, start, end: start + 14, before, place: best.id, label: `Buying another ${thing.name.toLowerCase()}` };
    P.live.city.forget(person.id); this.pending.set(thing.id, { person, place: best, at: start + 8, day: tt.day });
  }
  owing() {
    const P = this.play, tt = P.tt; if (!tt) return;
    for (const [id, q] of this.pending) if (tt.day !== q.day || tt.gameMinute >= q.at) { this.pending.delete(id); delete q.person.again; if (tt.day === q.day) P.send("rebuy", { id, place: { id: q.place.id, x: q.place.x, z: q.place.z } }).catch(() => {}); }
  }

  // ---- the pistol ----------------------------------------------------------------------------------
  async shoot({ pitch = 0, yaw = null }) {
    const P = this.play, A = this.R.crime.arms.pistol, now = P.now(); if (this.hand() !== "pistol") return { ok: false, error: "no pistol in your hand" };
    if (!this.free() || now - this.lastShot < A.shot_ms) return { ok: false, error: "not now" };
    this.lastShot = now; const at = P.at, way = Number.isFinite(yaw) ? yaw : at.yaw, up = Math.max(-1.2, Math.min(1.2, Number(pitch) || 0)), d = { x: -Math.sin(way) * Math.cos(up), y: Math.sin(up), z: -Math.cos(way) * Math.cos(up) }, from = { x: at.x, y: at.y + 1.5, z: at.z };
    let hit = null, m = A.range_m; const officers = P.police.people().map((o) => ({ ...o, officer: true }));
    for (const q of [...P.people, ...officers]) { if (q.down) continue; const dx = q.x - from.x, dz = q.z - from.z, a = (dx * d.x + dz * d.z) / Math.max(0.2, Math.cos(up)), side = Math.abs(dx * d.z - dz * d.x) / Math.max(0.2, Math.cos(up)); if (a < 0.4 || a > m || side > 0.38) continue; const y = from.y + Math.tan(up) * a - at.y; if (y < 0.1 || y > 1.85 || P.sight(from.x, from.z, q.x, q.z)) continue; hit = q; m = a; }
    if (hit && P.random() > hitChance(this.R, m)) hit = null;
    // (A window in the way of it goes too.)
    const end = { x: from.x + d.x * m, y: from.y + d.y * m, z: from.z + d.z * m }, g = this.crime.glass, pane = g.panes.hit(from, end); if (pane) await g.struck(pane.pane, { item: "brick", joules: 480, u: pane.u, v: pane.v });
    // (A car in the way of it takes it, and whoever is behind that is not hit.)
    const car = P.crashes?.inLine(from, d, m); if (car) { hit = null; m = car.m; Object.assign(end, { x: from.x + d.x * m, y: from.y + d.y * m, z: from.z + d.z * m }); await P.crashes.shot(car); }
    const r = await P.send("shoot", { hit: hit ? { id: hit.id, name: hit.person?.name, role: hit.person?.role || null, x: hit.x, z: hit.z } : null, seen: P.witnesses(at.x, at.z) > 0 });
    if (!r.ok) { P.notify(r.error); this.lastShot = now + 200; return r; }
    this.shot("you", from, end, Boolean(hit)); this.scatter(at);
    if (hit && !hit.officer) P.down(hit.id, hit.x, hit.z, Math.atan2(d.x, d.z), { carried: true });
    if (hit?.officer && P.police.chase) P.police.chase.attacked = true;
    P.police.crime(r.offence, { x: (hit || at).x, z: (hit || at).z }, { alarm: true, victim: hit && !hit.officer ? { id: hit.id, name: hit.person?.name } : null }); await P.fresh?.();
    return { ok: true, hit: hit?.id || null, rounds: r.rounds };
  }
  shot(by, from, to, hit) { const P = this.play; this.n += 1; this.shots.push({ n: this.n, by, from, to, hit, t: P.now() }); if (this.shots.length > 8) this.shots.shift(); P.sounds.hear("shot", from); }
  scatter(at) { const P = this.play; for (const q of P.people) if (!q.down && !q.extra && q.person && Math.hypot(q.x - at.x, q.z - at.z) < 60) this.react(q, "flee", 14); }
  //: An officer's shot at you: down you go, and the wasted screen (injury.mjs W.die).
  async officerFired(u) {
    const P = this.play, o = u.officer || u; this.shot("officer", { x: o.x, y: P.at.y + 1.45, z: o.z }, { x: P.at.x, y: P.at.y + 1.2, z: P.at.z }, true); this.scatter(P.at);
    const r = await P.send("shot_by_police", { officer: u.name || null }); if (!r.ok) P.notify(r.error); await P.fresh?.();
  }

  //: A weapon of yours traced (law.mjs cmd_police_lost): they come once you are home, or it comes by post.
  traced(named) { this.play.notify(`The ${this.R.items[named[0].item].name.toLowerCase()} was traced to you. The police will come to your door.`); this.knock = { named, from: this.play.now() + KNOCK_MS }; }
  knocking() {
    const P = this.play, k = this.knock, h = P.home?.(), now = P.now(); if (!k || now < k.from || P.police.chase?.on || P.moment || P.hold) return;
    if (h && Math.hypot(h.x - P.at.x, h.z - P.at.z) < 30) { this.knock = null; P.notify("The police are coming to your door."); for (const o of k.named) P.police.wanted(o, h); }
    else if (now > k.from + POST_MS) { this.knock = null; P.send("police_lost", { offences: k.named.map((o) => o.offence), post: true }).then((r) => { if (r.ok && r.named?.length) P.notify("Nobody was at your door: a summons is in the post."); }); }
  }

  step() {
    this.owing(); this.knocking(); this.keep(); this.shut(); const P = this.play, now = P.now();
    for (const [id, c] of this.clerks) if (c && Math.hypot(c.x - P.at.x, c.z - P.at.z) > 60 && now > (c.until || 0)) this.clerks.delete(id); else if (!c) this.clerks.delete(id);
    // (A weapon in the hand is seen, whatever you do with it.)
    if (this.armed() && this.hand() === "pistol" && !P.car.active && now - this.out > 1500) { this.out = now; this.noticed(null, 9); }
    this.shots = this.shots.filter((s) => now - s.t < KEEP_MS);
  }
  //: (Held up, a clerk turns to you: the page's way of facing, as play.mjs turns whoever you talk to.)
  people() { const out = [], at = this.play.at, held = (c) => ["HandsUp", "HandOver", "PunchGuard"].includes(c.act) && Math.hypot(c.x - at.x, c.z - at.z) > 0.3; for (const c of this.clerks.values()) if (c && !this.play.downs.has(c.person.id)) out.push({ id: c.person.id, person: c.person, x: c.x, z: c.z, yaw: held(c) ? Math.atan2(c.x - at.x, c.z - at.z) : c.yaw, moving: false, speed: 0, act: c.act || (this.play.bar.says(c.person.id) ? "Talk" : null), activity: "at the till", clerk: true, e: { p: c.person } });
    const k = this.keeper; if (k && !this.play.downs.has(k.person.id)) out.push({ id: k.person.id, person: k.person, x: k.x, z: k.z, yaw: k.yaw, moving: Boolean(k.moving), speed: k.moving ? 1.5 : 0, act: this.play.now() < k.until ? k.act : !k.moving && this.play.bar.says(k.person.id) ? "Talk" : null, activity: "waiting", clerk: true, e: { p: k.person } });
    return out; }
  //: At a shop with a weapon out: whoever is on shift is at the till before you ask.
  greet() { if (this.armed() && !this.play.car.active && !this.play.hold) { const t = this.till(); if (t) this.clerkOf(t); } }
  snapshot() {
    const P = this.play, S = P.police.chase, left = P.police.chaseLeft?.() ?? null, w = this.prompt(), p = P.self();
    return { prompt: w ? { id: w.id, word: w.word, ...(w.needs ? { needs: w.needs } : {}), ...(w.model ? { model: w.model, drink: w.drink } : {}), ...(this.crime.work.how(w) ? { how: this.crime.work.how(w) } : {}) } : null, drawer: this.drawer ? { x: this.drawer.x, z: this.drawer.z } : null, armed: this.armed(), gun: this.hand() === "pistol" ? { rounds: p?.rounds ?? this.R.crime.arms.pistol.rounds } : null, shots: this.shots.map(({ t, ...q }) => q),
      chase: S?.on ? { t_s: Math.round(S.t), left_s: left === null ? -1 : Math.round(left), most_s: S.most_s, cars: Math.min(S.cars, S.called ?? S.cars), seen: S.found && S.unseen_s < 3, helicopter: S.helicopter } : null };
  }
}
