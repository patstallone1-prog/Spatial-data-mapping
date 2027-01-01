// What you can do where you stand, asked instead of tried (play test, 29 December 2026): a door or a car that
// is not yours, whoever is at the till, the menu, paying, a seat, a meal in front of you. Each is one pop-up
// (choices.mjs); what an answer does is the city's own: the break-in bar (play-crime.mjs), a talk at the
// counter (play-counter.mjs), a hold-up (play-robbery.mjs), the shelves and the till (shop-room.mjs), an order
// (world.mjs cmd_checkout), a bite (cmd_use), a rest on a bed (cmd_rest).
//
// At most three answers and a way out (choices.mjs, docs/197), but for the two that are lists to choose out of: the menu, and
// what goes back out of your bag.
//
//   uses  [{id, kind, name, does, x, y, z, up, r, yaw?}]   what within reach a click does something with: the dot in the
//         middle of Unreal's screen is on one of these (or on a shop's goods, a door, somebody: Unreal knows those).
//         ``y`` the floor there, ``up`` how high over it the thing is, ``r`` how big; metres
//   sit   {n, id, x, y, z, yaw, h} | null   where you sit: Unreal puts you there once an ``n``
//   basket {n, total} | null                 what you carry in a shop and have not paid for
//
// Acts: {act: "ask_door", id, building, kind: "home"|"shop", state, x, z}, {act: "ask_car", id}, {act: "ask_bike", id}, {act: "ask_clerk"}, {act: "ask_person", id | none: whom you face},
// {act: "use", id}, {act: "sit_at", name, x, z} (a seat Unreal found by itself: a bench), {act: "stand", why?} (up again, or not sat down at all: why),
// {act: "home_in", id, door}.
import { addressOf } from "./phone-parts.mjs";
import { splitOrder } from "../../docs/city/food.mjs";
import { hasKitchen } from "../../docs/city/kitchen.mjs";
import { storesAt } from "../../docs/city/core.mjs";
import { HomePlans, diningSeats, forward, freeSeat, homeSeats, shopSeats } from "./seats.mjs";
import { asksOf, talkTo, whoIsNear } from "./play-talk.mjs";
import { diningBehind, effectText, outOf } from "./shop-room.mjs";

//: The other parts of the game a pop-up leads to, where they are in this build (jobs.mjs, phone.mjs openPhone).
const part = async (file) => { try { return await import(file); } catch (error) { if (!/Cannot find module/.test(error.message)) throw error; return {}; } };
const JOBS = await part("./jobs.mjs");

//: How near a seat is taken (m), how many are told of; how near whoever serves you are asked what you want, how
//: long after they have said hello, and how slow you go then (m/s): walked past, nobody asks.
const SEAT_M = 2.4, SEATS_MOST = 14, COUNTER_M = 2.7, HELLO_MS = 1100, STILL_MS = 0.6;
//: How long the food takes to come (ms), how long somebody takes to come to their door, and it is remembered who was in.
const COOK_MS = 4500, ANSWER_MS = 2200, KNOWN_MS = 5 * 60_000;
const MENU_PAGE = 4, WATCHED_M = 16;
//: Why you did not sit down after all, as Unreal finds it (KerbsideSeat.cpp).
const WHY = { taken: "Somebody sits there.", person: "Somebody is in the way.", thing: "Something is in the way.", reach: "You cannot get to that seat." };
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s), first = (name) => String(name || "Somebody").split(" ")[0];

export class LiveAsks {
  constructor(play, { homes = null } = {}) { Object.assign(this, { play, R: play.R, rooms: new Map(), seat: null, n: 0, meals: [], known: new Map(), met: null, list: [], homes: homes || new HomePlans({ log: play.log }) }); }
  ask(what) { return this.play.choices.ask(what); }
  later(ms, run) { (this.due ||= []).push({ t: this.play.now() + ms, run }); }
  place(id) { const P = this.play.live.roster.places; return P.get(id) || P.get(String(id)) || P.get(Number(id)) || null; }

  async act(body) {
    switch (body.act) {
      case "ask_door": return this.door(body);
      case "ask_car": return this.car(String(body.id));
      case "ask_bike": return this.bike(String(body.id));
      case "ask_clerk": return this.counter();
      case "ask_person": return this.person(body.id === undefined ? null : String(body.id));
      case "use": return this.use(String(body.id));
      case "sit_at": return this.sit({ id: "bench", name: String(body.name || "Bench").slice(0, 20), x: body.x, z: body.z, floor: this.play.at.y, yaw: this.play.at.yaw, h: Math.min(0.8, Math.max(0.2, Number(body.h) || 0.45)), kind: "bench", found: true });
      case "court_sit": { const c = this.play.courtroom.chair; return c ? this.sit({ id: "court", name: "Your chair", x: c.x, z: c.z, floor: c.y, yaw: c.yaw, h: c.h, kind: "chair", table: true, court: true }) : { ok: false, error: "not now" }; }
      case "stand": if (this.seat && WHY[body.why]) this.play.notify(WHY[body.why]); return this.stand();
      case "home_in": return this.homeIn(body);
      default: return null;
    }
  }

  // ---- a door that is not yours --------------------------------------------------------------------
  //: A home just opens (home.mjs shutHomes says which do not): only one with valuables is broken into, another player's is
  //: not gone into at all, and one that has no rooms behind it still has a bell.
  door({ id, building, kind = "home", state = "opens", x, z }) {
    const P = this.play, C = P.crime, pl = this.place(building), at = Number.isFinite(x) ? { x, z } : { x: P.at.x, z: P.at.z }, B = this.R.crime.break_in, shop = kind === "shop", shut = shop && pl ? P.shopping.shutWord(pl) : null;
    if (P.car.active || P.riding || P.hold) return { ok: false, error: "not now" };
    if (C.free(String(id)) || (!shop && String(P.home()?.building ?? "") === String(building))) return C.let({ kind: "door", id: String(id) });
    const rule = shop ? "break_in" : C.shut()[String(building)] || null;
    if (rule === "player") { P.notify("Another player lives here. You can only go in while the door is open."); return { ok: false, error: "another player's home" }; }
    if (!shop && !rule && state === "opens") return C.let({ kind: "door", id: String(id) });
    const known = this.known.get(String(building)), who = known && P.now() - known.t < KNOWN_MS ? known : null, watched = P.people.filter((q) => !q.down && Math.hypot(q.x - at.x, q.z - at.z) < WATCHED_M && !P.sight(q.x, q.z, P.at.x, P.at.z)).length;
    const lines = [shop ? (shut ? `Shut: it ${shut}.` : "It is shut just now.") : pl ? addressOf(pl) || pl.name || null : null, who ? (who.name ? `${first(who.name)} is at home.` : "Nobody came to the door.") : null, watched ? `${watched === 1 ? "Somebody" : `${watched} people`} in the street can see you.` : null];
    const noWay = state === "opens" ? null : state === "shell" ? "Guests and staff only" : "This door does not open";
    return this.ask({ id: "door", title: shop ? `${pl?.name || "This shop"} is shut` : "This is not your home", lines, at, leave: "Leave it",
      options: [shop ? null : { id: "bell", word: "Ring the bell", sub: "See if somebody is at home", run: () => this.bell(pl, { id, building, kind, state, ...at }) },
        !rule ? null : { id: "break", word: "Break in", sub: `A crime. ${B.tries} tries at the lock, then the alarm calls the police`, off: noWay, run: () => C.act({ act: "break_in", kind: "door", id: String(id), building: String(building), name: shop ? "a shop" : "a home", lock: shop ? "shop" : "home", ...at }) }] });
  }
  //: Who lives there and is in just now, by their own day.
  atHome(building) {
    const P = this.play, tt = P.tt; if (!tt) return null;
    for (const p of P.live.roster.people.values()) {
      if (String(p.home) !== String(building) || (p.age ?? 30) < 18 || P.entries.has(p.id) || P.downs.has(p.id) || P.gone.has(p.id)) continue;
      let seg = null; try { seg = (P.live.city.planOf(p, tt)?.segs || []).find((s) => tt.minute >= s.t0 && tt.minute < s.t1); } catch { continue; }
      if (seg?.kind === "stay" && String(seg.place) === String(building)) return { person: p, asleep: seg.act?.kind === "sleep" };
    }
    return null;
  }
  bell(pl, door) {
    const P = this.play; P.sounds.hear("door_bell", door);
    this.later(ANSWER_MS, () => {
      if (Math.hypot(P.at.x - door.x, P.at.z - door.z) > 4 || P.choices.open) return;
      const in_ = this.atHome(door.building); this.known.set(String(door.building), { t: P.now(), name: in_ ? in_.person.name : null });
      if (!in_) { P.notify("Nobody comes to the door."); this.door(door); return; }
      P.sounds.hear("door", door); const name = first(in_.person.name);
      this.ask({ id: "answered", title: `${name} opens the door a little`, lines: [in_.asleep ? "\"I was asleep. What do you want?\"" : "\"Yes? Do I know you?\""], at: door, leave: "Say nothing and go",
        options: [{ id: "sorry", word: "Sorry, wrong door", sub: "They go back in", run: () => { P.sounds.hear("door", door); return { ok: true, said: `${name} shuts the door.` }; } },
          { id: "in", word: "Can I come in?", sub: "They do not know you", run: () => { P.sounds.hear("door", door); return { ok: true, said: `${name}: "No. Goodbye."` }; } }] });
    });
    return { ok: true, said: "You ring the bell." };
  }

  // ---- a car that is not yours ---------------------------------------------------------------------
  car(id) {
    const P = this.play, C = P.crime, v = P.live.vehicles.find((q) => q.id === id), B = this.R.crime.break_in; if (!v || !v.parked) return { ok: false, error: "that is on its way somewhere" };
    const open = () => C.act({ act: "break_in", kind: "car", id });
    if (C.free(v.id, v.vehicle?.owner || null)) return open();
    const model = this.R.vehicles.models[v.model]?.name || "Car";
    return this.ask({ id: "car", title: "This car is not yours", lines: [`${model}${v.plate ? `, ${v.plate}` : ""}. It is locked.`], at: { x: v.x, z: v.z }, leave: "Leave it",
      options: [{ id: "break", word: "Break in", sub: `A crime. ${B.tries} tries at the lock, then its alarm goes off`, run: open }] });
  }

  // ---- a bicycle that is not yours ---------------------------------------------------------------
  bike(id) {
    const P = this.play, C = P.crime, v = P.bikes.find(id), B = this.R.crime.break_in;
    if (P.car.active || P.riding || P.hold || P.bikes.on) return { ok: false, error: "not now" };
    if (P.bikes.has(id)) return C.let({ kind: "cycle", id });   // (the one you came on)
    if (!v || !v.parked) return { ok: false, error: "that is on its way somewhere" };
    const take = () => C.act({ act: "break_in", kind: "cycle", id });
    if (C.free(v.id, v.vehicle?.owner || null)) return take();
    const locked = P.bikes.locked(id);
    return this.ask({ id: "bike", title: "This bicycle is not yours", lines: [locked ? "It is locked to the rack." : "Nobody has locked it."], at: { x: v.x, z: v.z }, leave: "Leave it",
      options: [{ id: "steal", word: locked ? "Break the lock" : "Take it", sub: locked ? `A crime. ${B.tries} tries at the lock` : "A crime, if anybody sees it", run: take }] });
  }

  // ---- whoever is at the till ----------------------------------------------------------------------
  kitchen(place) { return storesAt(this.R, place.keys ? [...place.keys] : (place.shops || []).map((s) => `shop:${s}`)).some((s) => hasKitchen(this.R, s.kind)); }
  placeArg(place) { return { id: String(place.id) }; }
  price(place, id) { return this.play.world()?.priceAt?.({ id: String(place.id) }, id) ?? this.R.items[id].price; }
  //: What is sold here over the counter: a kitchen's menu; in a shop you walk round, what stands on no shelf.
  sold(place) {
    const w = this.play.world(), R = this.R, S = this.play.shopping.now, out = new Set(String(S?.id) === String(place.id) ? S.goods.map((g) => g.sku) : []), cooks = this.kitchen(place);
    const stores = w?.storesHere?.({ ...place, keys: place.keys ? [...place.keys] : [] }) || storesAt(R, place.keys ? [...place.keys] : []);
    return [...new Set(stores.flatMap((s) => s.items))].filter((id) => R.items[id] && !R.items[id].parcel && !out.has(id) && !(cooks && R.items[id].service)).sort((a, b) => this.price(place, a) - this.price(place, b));
  }
  bill() { return this.play.shopping.bill(); }
  basket() { const S = this.play.shopping.now, b = S ? this.bill() : null; return b?.lines.length ? { n: b.lines.reduce((k, l) => k + l.n, 0), total: this.R.fmt(b.total) } : S ? { n: 0, total: null } : null; }
  //: The till you are at, and who is at it: {place, c} or null.
  here() { const t = this.play.crime.robbery.till(); if (!t) return null; const c = this.play.crime.robbery.clerkOf(t); return { t, place: t.place, c: this.play.counter.calm(c) ? c : null }; }

  //: "What would you like?" ``more``: past the paying, to everything else.
  //: (Paying, the menu and a seat first; a job, a talk and the rest behind "Something else".)
  counter({ more = false, said = null } = {}) {
    const P = this.play, R = this.R, H = this.here(); if (!H) return { ok: false, error: "nobody serves here" };
    const { place, c } = H, basket = this.basket(), at = { x: P.at.x, z: P.at.z }; this.met = { id: String(place.id), t: P.now(), asked: true };
    if (basket?.n && !more) return this.pay(place, c);
    if (!c) return { ok: false, error: "nobody is at the till", ...(P.notify("Nobody is at the till."), {}) };
    const name = first(c.person.name), id = String(place.id), sold = this.sold(place), cooks = this.kitchen(place), seat = this.seatIn(place), job = this.job(place), rob = this.rob(H);
    const armed = P.crime.robbery.armed(), work = job.word === "Start work" && !job.off;
    return this.ask({ id: "clerk", title: `${name}, ${cooks ? "who serves here" : "at the till"}`, at, leave: "Never mind",
      lines: [said || this.spoken(c), !cooks && String(P.shopping.now?.id) === id ? "Take what you want off the shelves and pay here." : null],
      options: [armed ? rob : null, work ? job : null, sold.length ? { id: "buy", word: cooks ? "See the menu" : sold.every((s) => R.items[s].service) ? "See what they do" : "Buy over the counter", sub: this.some(sold), run: () => this.menu(place) } : null,
        seat ? { id: "seat", word: "Have a seat", sub: cooks ? "Sit down, then order from there" : "Sit down and wait", run: () => this.sit(seat) }
          // (They offered one and there is none to be found: there is still something to say to it.)
          : /\b(seat|sit|table|chair)\b/i.test(said || this.spoken(c) || "") ? { id: "stand", word: "I will stand, thanks", sub: "And ask for what you want", run: () => (sold.length ? this.menu(place) : { ok: true, said: `${name} nods.` }) } : null,
        work ? null : job, { id: "talk", word: "Just talk", sub: `Say something to ${name}`, run: () => talkTo(P, c.person.id) }, armed ? null : rob] });
  }
  //: Their last words, while they are still fresh: what the answers are to.
  spoken(c) { const l = this.play.talk?.line, s = l?.text && !l.me && (l.name === c.person.name || l.name === first(c.person.name)) ? l.text : this.play.counter.lastSaid?.text; return s ? `"${s}"` : null; }
  some(ids) { const names = ids.slice(0, 3).map((i) => this.R.items[i].name.toLowerCase()); return capital(`${names.join(", ")}${ids.length > 3 ? " and more" : ""}`); }
  job(place) {
    const P = this.play, w = { id: "job", word: "Ask for a job" }, none = { ...w, off: "They are not looking for anybody" }; if (!JOBS.jobsNear) return none;
    let j = null; try { j = (JOBS.jobAt ? JOBS.jobAt(P, place.id) : JOBS.jobsNear(P, 60).find((q) => String(q.placeId) === String(place.id))) || null; } catch (error) { P.log(`kerbside jobs: ${error.message}`); }
    if (!j) return none;
    if (j.mine && P.self()?.clocked) return { ...w, off: "You are at work here already" };
    return { ...w, ...(j.mine ? { word: "Start work" } : {}), sub: [j.title, typeof j.pay === "number" ? `${this.R.fmt(j.pay)} an hour` : j.pay].filter(Boolean).join(", "), off: j.can === false ? j.why || "Not now" : null, run: async () => {
      // (At the counter of a deep room you are far from its door, and would be sent there: you are here already.)
      const r = await JOBS.askForJob(P, j.id); if (!r.going) return r; P.jobGoal = null;
      const c = await P.crime.work.clockIn({ role: j.role, place, quiet: true }); return c.ok ? { ok: true, said: c.said } : { ok: false, error: c.error };
    } };
  }
  rob({ c }) {
    const P = this.play, B = P.crime.robbery, inv = P.self()?.inventory || {}, w = { id: "rob", word: "Rob the till" };
    const have = B.armed() ? B.hand() : this.R.crime.arms.weapons.find((i) => inv[i] > 0); if (!have) return { ...w, off: "You need a weapon first" };
    return { ...w, sub: `A crime, with your ${this.R.items[have].name.toLowerCase()}. They will call the police`, run: async () => {
      if (!B.armed()) { const r = await B.act({ act: "wield", item: have }); if (!r?.ok) return { ok: false }; }
      if (!P.can("rob", P.whoOf(c), { x: c.x, z: c.z })) return { ok: false, error: "Not now." };
      return P.deed("rob", P.whoOf(c), { id: c.person.id, x: c.x, z: c.z });
    } };
  }

  // ---- somebody in the street ----------------------------------------------------------------------
  //: What you want to say to them: how you could begin (play-talk.mjs asksOf), politest first. ``id`` null: whom you face.
  person(id = null) {
    const P = this.play, near = whoIsNear(P); if (id === null && !near) return { ok: false, error: "nobody is near" };
    const e = id === null ? near.e : P.whoCalled(id); id ??= near.id;
    if (P.counter.is(id) && !P.bar.talkingTo) { const r = this.counter(); if (r.ok) return r; }
    // (Already talking: the answers are up. Too far, busy or gone: speakTo says which.)
    if (P.bar.talkingTo === id) return { ok: true };
    const begin = e && !e.down && Math.hypot(e.x - P.at.x, e.z - P.at.z) <= 4.4 && !P.crime.work.busyHands() ? asksOf(P, id) : []; if (!begin.length) return talkTo(P, id);
    const who = P.whoOf(e), what = near?.id === id ? near.what : null;
    // (They stand still from the click on, not first when something is said: one who was walking was out of hearing before you had chosen.)
    const say = (first_) => { const r = talkTo(P, id, first_); if (!r.ok && P.bar.talkingTo !== id) P.letGo(id); return r; };
    const r = this.ask({ id: "person", title: `What do you want to say to ${first(who?.name)}?`, lines: [what ? capital(what) : null], at: { x: e.x, z: e.z }, leave: "Never mind", options: begin.map((o) => ({ id: o.id, word: o.word, run: () => say(o.id) })), onLeave: () => P.letGo(id) });
    if (r.ok && !P.bar.talkingTo) P.holdFor(id);
    return r;
  }

  // ---- paying for what is in the bag ---------------------------------------------------------------
  pay(place, c = null) {
    const P = this.play, b = this.bill(), F = this.R.fmt; if (!b.lines.length) return { ok: false, error: "nothing to pay for" };
    const words = b.lines.slice(0, 5).map((l) => `${l.n > 1 ? `${l.n} x ` : ""}${l.name}   ${F(l.price)}`); if (b.lines.length > 5) words.push(`and ${b.lines.length - 5} more`);
    return this.ask({ id: "pay", title: `Pay ${F(b.total)}?`, lines: [...words, b.tax ? `${F(b.tax)} of it is tax` : null], at: { x: P.at.x, z: P.at.z }, leave: "Not yet",
      options: [{ id: "pay", word: `Pay ${F(b.total)}`, sub: "Then it is all yours", run: async () => { const S = P.shopping; await S.act({ act: "shop_pay" }); const r = await S.act({ act: "shop_confirm" }); return r.ok ? { ok: true, said: `Paid ${F(b.total)}.` } : { ok: false }; } },
        { id: "back", word: "Put something back", sub: "Choose what", run: () => this.putBack(place, c) },
        c ? { id: "else", word: "Something else", sub: `Ask ${first(c.person.name)}: a job, a talk`, run: () => this.counter({ more: true }) } : null] });
  }
  putBack(place, c, page = 0) {
    const P = this.play, all = this.bill().lines, list = all.slice(page * MENU_PAGE, (page + 1) * MENU_PAGE); if (!list.length) return this.counter();
    return this.ask({ id: "back", menu: true, title: "Put back what?", at: { x: P.at.x, z: P.at.z }, leave: "Keep it all",
      options: [...list.map((l) => ({ id: l.id, word: l.name, sub: `${l.n > 1 ? `One of ${l.n}. ` : ""}${this.R.fmt(l.price / l.n)}`, run: async () => { const r = await P.shopping.act({ act: "shop_back", id: l.id }); if (!r.ok) return { ok: false }; return this.bill().lines.length ? this.pay(place, c) : { ok: true, said: "All of it is back on the shelf." }; } })),
        all.length > MENU_PAGE ? { id: "more", word: "More", run: () => this.putBack(place, c, (page + 1) * MENU_PAGE < all.length ? page + 1 : 0) } : null] });
  }

  // ---- the menu, and what was ordered --------------------------------------------------------------
  menu(place, cart = {}, page = 0) {
    const P = this.play, R = this.R, all = this.sold(place), per = all.length <= MENU_PAGE + 1 ? MENU_PAGE + 1 : MENU_PAGE, list = all.slice(page * per, (page + 1) * per), chosen = Object.entries(cart), sum = chosen.reduce((s, [i, n]) => s + this.price(place, i) * n, 0), cooks = this.kitchen(place);
    if (!all.length) return { ok: false, error: "nothing is sold here" };
    return this.ask({ id: "menu", menu: true, title: cooks ? "What would you like?" : "What do you want?", at: { x: P.at.x, z: P.at.z }, leave: chosen.length ? "Nothing after all" : "Never mind",
      lines: [chosen.length ? `So far: ${chosen.map(([i, n]) => `${n > 1 ? `${n} x ` : ""}${R.items[i].name.toLowerCase()}`).join(", ")}` : "Pick a thing, then order.", all.length > per ? `Page ${page + 1} of ${Math.ceil(all.length / per)}` : null],
      options: [...list.map((i) => { const w = R.items[i].needs && P.world()?.needsText && !(P.world().permits(P.self(), R.items[i].needs) > (cart[i] || 0)) ? capital(P.world().needsText(R.items[i])) : null; return { id: i, word: R.items[i].name, sub: [R.fmt(this.price(place, i)), effectText(R.items[i])].filter(Boolean).join("   "), off: w, run: () => this.menu(place, { ...cart, [i]: (cart[i] || 0) + 1 }, page) }; }),
        chosen.length ? { id: "order", word: `${cooks ? "Order" : "Buy"} for ${R.fmt(sum)}`, sub: "and tax", run: () => this.order(place, cart) } : null,
        all.length > per ? { id: "more", word: chosen.length ? "Next page" : "More", run: () => this.menu(place, cart, (page + 1) * per < all.length ? page + 1 : 0) } : null].filter(Boolean) });
  }
  async order(place, cart) {
    const P = this.play, R = this.R, lines = Object.entries(cart).map(([item, qty]) => ({ item, qty }));
    P.counter.paying(lines.map((l) => ({ id: l.item })));
    const r = await P.send("checkout", { place: this.placeArg(place), cart: lines }); if (P.fresh) await P.fresh();
    if (!r.ok) return r;
    P.notify(`${this.kitchen(place) ? "Ordered" : "Paid"}: ${R.fmt(r.total ?? r.price ?? 0)}.`);
    const got = lines.flatMap((l) => Array(l.qty).fill(l.item)).filter((i) => !R.items[i].service && R.items[i].use), split = splitOrder(R, got.map((item) => ({ item }))), here = [...split.table, ...split.hand].map((l) => l.item);
    if (!here.length) return { ok: true };
    for (const item of here) this.meals.push({ item, place: String(place.id), ready: P.now() + COOK_MS });
    if (this.seat) return { ok: true, said: "They will bring it to you." };
    return this.eatWhere(place);
  }
  eatWhere(place) {
    const P = this.play, mine = this.meals.filter((m) => m.place === String(place.id)), seat = this.seatIn(place), names = mine.map((m) => this.R.items[m.item].name.toLowerCase()).join(", ");
    return this.ask({ id: "where", title: "Where will you have it?", lines: [capital(names)], at: { x: P.at.x, z: P.at.z }, leave: "Take it with you",
      options: [seat ? { id: "seat", word: "Have a seat", sub: "They bring it to your table", run: () => this.sit(seat) } : null, { id: "now", word: "Eat it standing", sub: effectText(this.R.items[mine[0].item]), run: () => this.eat(mine[0]) }], onLeave: () => { this.meals = this.meals.filter((m) => !mine.includes(m)); P.notify("It is in your bag."); } });
  }
  async eat(meal) {
    const P = this.play, it = this.R.items[meal.item]; this.meals = this.meals.filter((m) => m !== meal);
    const r = await P.send("use", { item: meal.item }); if (P.fresh) await P.fresh(); if (!r.ok) return r;
    P.sounds.hear("bite", P.at); const did = Object.entries(r.effect || {}).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${k}`).join(", ");
    P.notify(`${it.name}: ${did || "good"}.`); return { ok: true, effect: r.effect };
  }
  meal() { const now = this.play.now(), S = this.seat; return S ? this.meals.find((m) => m.ready <= now && (!S.room || m.place === S.room)) || null : null; }
  served(m) {
    const it = this.R.items[m.item]; m.told = true;
    return this.ask({ id: "meal", title: `Your ${it.name.toLowerCase()} is here`, lines: [effectText(it)], leave: "In a minute", options: [{ id: "eat", word: `${this.R.items[m.item].vessel === "cup" || it.kind === "drink" ? "Drink" : "Eat"} it`, sub: "Then you can get up, or order more", run: () => this.eat(m) }] });
  }

  // ---- sitting down --------------------------------------------------------------------------------
  //: You came in at this place's door: where its seats are (shop-room.mjs enter).
  roomIn(place, room, door) {
    const id = String(place.id); if (this.rooms.has(id) && this.rooms.get(id).length) return;
    try { const d = room ? null : diningBehind(this.R, place, door), S = this.play.shopping; this.keep(id, room ? shopSeats(room, id, outOf) : d ? diningSeats(this.R, S.O, d, id, outOf) : []); } catch (error) { this.play.log(`kerbside seats: ${error.message}`); }
    if (!this.rooms.get(id)?.length) return this.homeIn({ id, door });   // (a shop fitted by the interior engine: its own file)
  }
  keep(id, seats) { this.rooms.delete(id); this.rooms.set(id, seats.map((s) => ({ ...s, room: id }))); if (this.rooms.size > 8) this.rooms.delete(this.rooms.keys().next().value); }
  //: In at a home's door ({x, y, z}: y its floor): the house's own file says where its chairs are.
  async homeIn({ id, door }) {
    const key = String(id), P = this.play, F = P.live.F; if (!door || !Number.isFinite(door.y) || !F?.toLonLat) return { ok: false, error: "which door?" };
    if (this.rooms.get(key)?.length) return { ok: true, seats: this.rooms.get(key).length };
    const [lon, lat] = F.toLonLat(door.x, door.z), got = await this.homes.of(key, lon, lat); if (!got) return { ok: true, seats: 0 };
    const [x, z] = F.fromLonLat(...got.origin); this.keep(key, homeSeats(got.house, key, { x, z }, door.y)); return { ok: true, seats: this.rooms.get(key).length };
  }
  near(m) { const at = this.play.at, out = []; for (const list of this.rooms.values()) for (const s of list) if (Math.abs(s.x - at.x) < m && Math.abs(s.z - at.z) < m && Math.hypot(s.x - at.x, s.z - at.z) < m && Math.abs(s.floor - at.y) < 1.2) out.push(s); return out; }
  sitters() { return [...this.play.people, ...this.play.crime.robbery.people()].filter((q) => !q.down); }
  seatIn(place) { return freeSeat((this.rooms.get(String(place.id)) || []).filter((s) => !/stool/i.test(s.name)), this.play.at, this.sitters()); }
  async sit(seat) {
    const P = this.play; if (P.hold || P.car.active || P.riding || (P.courtroom.active && !seat.court) || P.moment) return { ok: false, error: "not now" };
    if (!Number.isFinite(seat.x)) return { ok: false, error: "no seat there" };
    if (P.crime.work.busyHands()) return { ok: false, error: "Your hands are full." };
    this.seat = { ...seat, n: (this.n += 1), t: P.now() }; P.choices.close();
    if (seat.bed) { const r = await P.send("rest", { on: true, bed: { building: seat.room, home: String(P.home()?.building ?? "") === seat.room } }); this.resting = Boolean(r.ok); }
    const place = seat.room && this.place(seat.room);
    // (At a table with nothing ordered: the menu, once you are down. They come to you.)
    if (place && this.kitchen(place) && !this.meals.some((m) => m.place === seat.room)) this.later(1300, () => { if (this.seat?.n === this.n && !P.choices.open && !P.crime.robbery.armed() && !P.shopping.shutWord(place)) this.menu(place); });
    return { ok: true, seat: this.seat.id };
  }
  async stand() {
    const was = this.seat; this.seat = null; if (!was) return { ok: true };
    if (["menu", "meal"].some((k) => this.play.choices.is(k))) this.play.choices.close();
    if (this.resting) { this.resting = false; await this.play.send("rest", { on: false }); }
    const left = this.meals.filter((m) => m.place === was.room); if (left.length) { this.meals = this.meals.filter((m) => !left.includes(m)); this.play.notify("You take your food with you."); }
    return { ok: true };
  }

  // ---- what a click does ---------------------------------------------------------------------------
  use(id) {
    if (id === "clerk" || id === "till") return this.counter();
    if (id === "drawer") return this.play.crime.act({ act: "r" });
    if (id === "meal") { const m = this.meal(); return m ? this.eat(m) : { ok: false, error: "it is gone" }; }
    const s = [...this.rooms.values()].flat().find((q) => q.id === id); if (!s) return { ok: false, error: "nothing there" };
    if (this.sitters().some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 0.5)) return { ok: false, ...(this.play.notify("Somebody sits there."), {}), error: "taken" };
    return this.sit(s);
  }
  uses() {
    const P = this.play, out = [], floor = P.at.y; if (P.car.active || P.riding || P.hold || P.moment || P.courtroom.active) return out;
    const d = P.crime.robbery.drawer; if (d && P.crime.robbery.prompt()?.id === "take") out.push({ id: "drawer", kind: "drawer", name: "Open till", does: "Take the money", x: d.x, z: d.z, y: floor, up: 1, r: 0.45 });
    const H = d || P.crime.robbery.armed() ? null : this.here(), b = H && this.basket();
    if (H && (H.c || b?.n)) out.push({ id: H.c ? "clerk" : "till", kind: "clerk", name: H.c ? first(H.c.person.name) : "Till", does: b?.n ? `Pay ${b.total}` : "Order or ask", x: H.t.x, z: H.t.z, y: floor, up: 1.25, r: 0.5, ...(H.c ? { who: H.c.person.id } : {}) });
    if (this.seat) { const m = this.meal(); if (m) { const f = forward(this.seat.yaw); out.push({ id: "meal", kind: "meal", name: this.R.items[m.item].name, does: "Eat it", x: this.seat.x + f.x * 0.5, z: this.seat.z + f.z * 0.5, y: this.seat.floor, up: 0.8, r: 0.3 }); } return out; }
    const sitters = this.sitters();
    for (const s of this.near(SEAT_M).filter((q) => !sitters.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < 0.5)).sort((a, b2) => Math.hypot(a.x - P.at.x, a.z - P.at.z) - Math.hypot(b2.x - P.at.x, b2.z - P.at.z)).slice(0, SEATS_MOST)) out.push({ id: s.id, kind: "seat", name: s.name, does: s.bed ? "Sit down and rest" : "Sit down", x: s.x, z: s.z, y: s.floor, up: s.h, r: 0.34, yaw: s.yaw, h: s.h });
    return out;
  }

  step() {
    const P = this.play, now = P.now(), due = (this.due || []).filter((q) => q.t <= now); if (due.length) { this.due = this.due.filter((q) => q.t > now); for (const q of due) q.run(); }
    if (this.seat && (P.hold || P.car.active || P.moment || (now - this.seat.t > 3000 && Math.hypot(P.at.x - this.seat.x, P.at.z - this.seat.z) > 2.5))) this.stand();
    this.list = this.uses();
    const busy = P.choices.open || P.screen || P.shopping.now?.card || P.bar.talkingTo || P.crime.bar || P.crime.busyWith() || P.crime.robbery.busy || P.crime.robbery.armed() || P.police.chase?.on || P.crime.work.busyHands() || P.car.active || P.hold || P.moment; if (busy) return;
    const m = this.meal(); if (m && !m.told) { this.served(m); return; }
    if (this.seat) return;
    // Come up to whoever serves, and stood there: asked once a visit, and again each time you come back with something to pay for.
    const H = this.here(), id = H && String(H.place.id);
    if (!H || Math.hypot(H.t.x - P.at.x, H.t.z - P.at.z) > COUNTER_M) { if (this.met && (this.met.away ??= now) && now - this.met.away > 1500) this.met = { ...this.met, asked: this.met.asked && !this.basket()?.n && now - this.met.t < 60_000 }; return; }
    if (this.met?.id !== id) this.met = { id, t: now, asked: false }; this.met.away = undefined;
    const V = P.counter.visit;
    if (this.met.asked || Math.abs(P.live.player.speed || 0) > STILL_MS || (H.c && P.counter.quiet() && !V?.greeted) || now - Math.max(this.met.t, V?.helloAt || 0) < HELLO_MS) return;
    this.counter();
  }
  snapshot() { const s = this.seat; return { uses: this.list, sit: s ? { n: s.n, id: s.id, name: s.name, x: s.x, y: s.floor, z: s.z, yaw: s.yaw, h: s.h, kind: s.kind || "chair", front: s.front ?? 0.2, ...(s.table ? { table: true } : {}) } : null, basket: this.basket() }; }
}
