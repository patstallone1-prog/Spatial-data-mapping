// Robbing someone, or a till; what is stolen, until it is home; the four places that buy it; and the
// one it was stolen from, who goes and buys another (docs/171 section 6; numbers in rules.json
// ``crime.robbery`` and ``crime.fences``).
//
//   answerOf(R, temperament, {gun, seed})   {does: "comply"|"freeze"|"flee"|"fight", stage}
//   purseOf(R, id, day), tillOf(R, id, day)  what is there to be had, whole currency units
//   fencePay(R, seed, kind)                  the share of new a fence pays
//   againIn(plan, again, home)               the day of someone robbed, with their trip to buy again in it
//
// Commands: ``rob`` {who, answer?}; ``hold_up`` {place, till: {x, z}, clerk, leave?} (the server puts a place where its middle is; ``leave``: the
// drawer is opened and what is in it lies there till ``take_till`` {place, till}); ``fence_sell`` {fence, thing?|car?};
// ``rebuy`` {id} (the victim has got to the shop). State: p.hotcars, W.robbed, W.owes (what
// victims are still to buy again).
import { hotMark } from "./crime.mjs";
import { hash32, rng } from "./people.mjs";
import { isWeapon } from "./arms.mjs";

export const ROBBERY_COMMANDS = ["rob", "hold_up", "take_till", "fence_sell", "rebuy", "keep_car"];
const DAY = 86_400_000, HOUR = 3_600_000, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

//: By temper: the bold hit back, never at a gun; the timid give it up or run; the rest do as they are told.
export function answerOf(R, t = {}, { gun = false, seed = "" } = {}) {
  const nerve = t.nerve ?? 0.5, temper = t.temper ?? 0.5, u = rng("robbed", seed)();
  const fight = gun ? 0 : clamp((nerve - 0.45) * 0.7 + (temper - 0.5) * 0.5, 0, 0.5), flee = clamp((gun ? 0.08 : 0.18) + (1 - nerve) * 0.14, 0, 0.3), freeze = clamp((1 - nerve) * 0.3, 0, 0.28);
  if (u < fight) return { does: "fight", stage: "refuse" };
  if (u < fight + flee) return { does: "flee", stage: "flee" };
  return { does: u < fight + flee + freeze ? "freeze" : "comply", stage: "comply" };
}
const between = (r, [a, b]) => a + r() * (b - a);
export function purseOf(R, id, day) { return Math.round(between(rng("purse", id, day), R.crime.robbery.purse)); }
export function tillOf(R, id, day) { return Math.round(between(rng("till", id, day), R.crime.robbery.till)); }
export function fencePay(R, seed, kind = "goods") { return Math.round(between(rng("fence", seed), R.crime.fences[kind]) * 1000) / 1000; }
export function fenceAt(R, at, reach = null) {
  const m = (f) => Math.hypot((at.lon - f.lon) * 111_320 * Math.cos(f.lat * Math.PI / 180), (at.lat - f.lat) * 110_574), F = R.crime.fences;
  // (A shed is big: from anywhere along it.)
  return F.places.map((f) => ({ ...f, m: m(f) })).filter((f) => f.m <= (reach ?? F.reach_m) + (f.large ? 45 : 0)).sort((a, b) => a.m - b.m)[0] || null;
}

//: ``again`` ({start, end, before, place, label}, game minutes) put into a day already planned: what
//: is under it is cut short or begun later, and the way there and back is left free.
export function againIn(plan, again, home) {
  if (!again) return plan;
  const { start, end, before = 0, place, label } = again, from = start - before, to = end + before, out = [];
  for (const a of plan) {
    if (a.end <= from || a.start >= to) { out.push(a); continue; }
    if (a.start < from) out.push({ ...a, end: from });
    if (a.end > to) out.push({ ...a, start: to });
  }
  out.push({ kind: "errand", start, end, place, label, task: "buy_again" });
  if (!out.some((a) => a.start >= to)) out.push({ kind: "home", start: to, end: 1441, place: home, label: "At home" });
  return out.sort((x, y) => x.start - y.start);
}

export function installRobbery(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const toJSON = W.toJSON, fromJSON = CityWorld.fromJSON;
  W.toJSON = function () { const o = toJSON.call(this); if (this.robbed?.size) o.robbed = [...this.robbed]; if (this.owes?.length) o.owes = this.owes; if (this.drawers?.size) o.drawers = [...this.drawers]; return o; };
  CityWorld.fromJSON = function (R, o) { const w = fromJSON.call(this, R, o); w.robbed = new Map(o.robbed || []); w.owes = o.owes || []; w.drawers = new Map(o.drawers || []); return w; };
  const me = (p) => ({ id: p.id, name: p.name }), reach = (w, p, q) => { if (p.x !== undefined && Number.isFinite(q.x) && Math.hypot(p.x - q.x, p.z - q.z) > w.R.crime.robbery.reach_m + 4) fail("out of reach"); };
  const armed = (w, p) => { if (!isWeapon(w.R, p.hands)) fail("nothing in your hand to frighten anyone with"); };
  //: From someone or somewhere in the city, in cash: what they had on them is the city's own trade.
  const cash = (w, p, from, minor, memo) => { const n = Math.round(minor), acc = w.ledger.open(from, "business"), short = n - Math.min(n, w.ledger.balance(acc)); if (short > 0) w.ledger.mint(acc, short, "npc_income", { at: w.now, memo: "cash on hand" }); w.earnCash(acc, p, n, { kind: "stolen", memo }); return n; };
  //: Something of theirs in your hands, marked with whose it is.
  const take = (w, p, sku, from, owner) => { const th = w.thingBook().make(sku, { owner, at: { kind: "held", holder: p.account }, t: w.now }); th.hot = hotMark({ from, owner, at: w.now, value: w.R.items[sku].price }); p.inventory[sku] = (p.inventory[sku] || 0) + 1; return th; };

  W.cmd_rob = function (pid, { who, answer = null } = {}) {
    const p = this.player(pid), B = this.R.crime.robbery; if (!who?.id) fail("nobody there"); armed(this, p); reach(this, p, who);
    const all = (this.robbed ||= new Map()), last = all.get(who.id), gun = p.hands === "pistol";
    const a = ["comply", "freeze", "flee", "fight"].includes(answer?.does) ? answer : answerOf(this.R, who.temperament, { gun, seed: `${who.id}:${Math.floor(this.now / DAY)}` });
    const by = me(p), o = this.offence(p, "robbery", { memo: `robbing ${who.name || "someone"}`, npc: who, x: who.x, z: who.z }); if (gun) o.weapon = p.pistol || null;
    this.emit("robbery", { stage: "threat", who, by, cash: 0 });
    const out = { does: a.does, cash: 0, thing: null, offence: { id: o.id, crime: o.crime, severity: o.severity } };
    if (a.does === "fight" || a.does === "flee") { this.emit("robbery", { stage: a.stage || (a.does === "flee" ? "flee" : "refuse"), who, by, cash: 0 }); return out; }
    const fresh = last === undefined || this.now - last > B.purse_days * DAY;
    if (fresh) {
      const day = Math.floor(this.now / DAY); out.cash = cash(this, p, "business:residents", this.R.money(purseOf(this.R, who.id, day)), `Taken from ${who.name || "someone"}`); all.set(who.id, this.now); if (all.size > 400) all.delete(all.keys().next().value);
      if (hash32(who.id, "carries", String(day)) % 100 < B.carry_share * 100) { const sku = B.carries[hash32(who.id, "carry", String(day)) % B.carries.length], th = take(this, p, sku, `person:${who.id}`, `npc:${who.id}`); out.thing = { id: th.id, sku, name: this.R.items[sku].name }; const [lo, hi] = B.rebuy_min; (this.owes ||= []).push({ id: th.id, who: { id: who.id, name: who.name || null }, sku, from: this.now + (lo + (hash32(th.id, "when") % 100) / 100 * (hi - lo)) * 60_000 }); if (this.owes.length > 60) this.owes.shift(); }
    }
    this.emit("robbery", { stage: "comply", who, by, cash: out.cash, thing: out.thing });
    return out;
  };
  //: At a till: the clerk's word and the drawer are one event, and the cash is what is in it.
  W.cmd_hold_up = function (pid, { place, till = null, clerk = null, answer = null, leave = false } = {}) {
    const p = this.player(pid), B = this.R.crime.robbery; if (!place?.id) fail("no till here"); armed(this, p); reach(this, p, till || place);
    const key = `till:${place.id}`, all = (this.robbed ||= new Map()), last = all.get(key), gun = p.hands === "pistol", who = clerk?.id ? clerk : { id: `clerk:${place.id}`, name: "The clerk" }, by = me(p);
    const a = ["comply", "freeze", "flee", "fight"].includes(answer?.does) ? answer : answerOf(this.R, clerk?.temperament, { gun, seed: `${who.id}:${Math.floor(this.now / DAY)}` });
    const o = this.offence(p, "robbery", { memo: "holding up a till", npc: who, x: (till || place).x, z: (till || place).z, alarm: true }); if (gun) o.weapon = p.pistol || null;
    this.emit("robbery", { stage: "threat", who, by, cash: 0, place: place.id });
    const out = { does: a.does, cash: 0, empty: false, offence: { id: o.id, crime: o.crime, severity: o.severity, alarm: true } };
    if (a.does === "fight" || a.does === "flee") this.emit("robbery", { stage: a.does === "flee" ? "flee" : "refuse", who, by, cash: 0, place: place.id });
    else this.emit("robbery", { stage: "comply", who, by, cash: 0, place: place.id });
    // (Run off or not, the drawer is there: only one who fights keeps it shut.)
    if (a.does !== "fight") {
      out.empty = last !== undefined && this.now - last < B.till_hours * HOUR;
      if (!out.empty) { all.set(key, this.now); const there = this.R.money(tillOf(this.R, place.id, Math.floor(this.now / DAY))); if (leave) { out.there = there; (this.drawers ||= new Map()).set(String(place.id), { there, by: pid, at: this.now }); } else out.cash = cash(this, p, `business:${place.id}`, there, "Taken from a till"); }
      this.emit("robbery", { stage: "open_till", who, by, cash: out.cash, place: place.id });
    }
    return out;
  };

  //: What lies in the open drawer, taken: whoever had it opened, while it is open (some game minutes).
  W.cmd_take_till = function (pid, { place, till = null } = {}) {
    const p = this.player(pid), id = String(place?.id), d = this.drawers?.get(id); if (!d || d.by !== pid || this.now - d.at > this.R.crime.robbery.open_min * 60_000) fail("the till is shut"); reach(this, p, till || place);
    this.drawers.delete(id); const n = cash(this, p, `business:${id}`, d.there, "Taken from a till");
    this.emit("robbery", { stage: "open_till", who: { id: `clerk:${id}` }, by: me(p), cash: n, place: id }); return { cash: n };
  };

  // ---- stolen goods ------------------------------------------------------------------------------
  //: Home with it: it is yours, and still known for what it is (no shop and no listing takes it).
  const store = W.cmd_home_store;
  W.cmd_home_store = function (pid, args = {}) {
    const p = this.player(pid), out = store.call(this, pid, args);
    let home = 0; for (const th of this.thingBook().all.values()) if (th.hot && !th.hot.home && th.at.kind === "stored" && th.at.holder === p.account) { th.hot.home = true; th.owner = p.account; home += 1; }
    return home ? { ...out, yours: home } : out;
  };
  const loseAll = W.loseAll;
  W.loseAll = function (p, why) {
    for (const th of this.thingBook().all.values()) if (th.hot && th.at.kind === "held" && th.at.holder === p.account) this.thingBook().move(th.id, { kind: "gone" }, { t: this.now, why: why === "arrested" ? "taken by the police" : "lost" });
    if (why === "arrested") p.hotcars = (p.hotcars || []).filter((c) => c.home);
    // (What was in a shop's bag and not paid for goes back to the shop: it is not taken a second time as you leave.)
    if (p.trolley) this.cmd_trolley_leave(p.id);
    return loseAll.call(this, p, why);
  };
  //: The car, home: kept, though its plate still says whose it was.
  W.cmd_keep_car = function (pid, { car } = {}) {
    const p = this.player(pid), c = (p.hotcars || []).find((q) => q.id === car); if (!c) fail("no such car"); if (!this.atHome(p)) fail("at home only"); c.home = true; return { yours: c.name };
  };
  //: A car let into is one you could sell on.
  const breakIn = W.cmd_break_in;
  W.cmd_break_in = function (pid, args = {}) {
    const out = breakIn.call(this, pid, args), p = this.player(pid), w = args.what || {};
    if (args.got === "in" && w.kind !== "door") { p.hotcars = [...(p.hotcars || []).filter((c) => c.id !== w.id), { id: String(w.id), plate: w.plate || null, name: String(w.name || "a car").slice(0, 60), value: Math.round(clamp(Number(w.value) || 5000, 500, 250_000)), at: this.now }].slice(-8); }
    return out;
  };
  W.cmd_fence_sell = function (pid, { fence, thing = null, car = null, at = null } = {}) {
    const p = this.player(pid), F = this.R.crime.fences, f = F.places.find((q) => q.id === fence); if (!f) fail("nobody here buys that");
    if (Number.isFinite(p.lon) && !(fenceAt(this.R, p, car ? F.car_reach_m : null)?.id === fence)) fail("go to where they are first");
    if (car) {
      const c = (p.hotcars || []).find((q) => q.id === car); if (!c) fail("that is not one they would take");
      const n = cash(this, p, `business:${f.id}`, this.agreedFor?.(p, f.id, c.id) ? this.R.money(this.agreedFor(p, f.id, c.id)) : this.R.money(c.value) * fencePay(this.R, `${f.id}:${c.id}`, "cars"), `Sold: ${c.name}`); p.hotcars = p.hotcars.filter((q) => q !== c); return { sold: c.name, cash: n, car: c.id };
    }
    const th = this.thingBook().all.get(thing); if (!th || !th.hot || th.at.kind !== "held" || th.at.holder !== p.account) fail("you have nothing here they want");
    const n = cash(this, p, `business:${f.id}`, this.agreedFor?.(p, f.id, th.id) ? this.R.money(this.agreedFor(p, f.id, th.id)) : this.R.items[th.sku].price * fencePay(this.R, `${f.id}:${th.id}`), `Sold: ${this.R.items[th.sku].name}`);
    this.thingBook().move(th.id, { kind: "gone" }, { t: this.now, why: "sold on" }); p.inventory[th.sku] -= 1; if (!(p.inventory[th.sku] > 0)) { delete p.inventory[th.sku]; if (p.hands === th.sku) p.hands = null; }
    return { sold: this.R.items[th.sku].name, cash: n };
  };
  //: The one robbed, at a shop's shelf: one fewer there till it is filled again.
  W.cmd_rebuy = function (pid, { id, place } = {}) {
    this.player(pid); const q = (this.owes || []).find((o) => o.id === id); if (!q || !place?.id) fail("nothing to buy again");
    if (this.now < q.from) fail("not yet"); const s = this.shelfRecord(place); if (s) s.taken[q.sku] = (s.taken[q.sku] || 0) + 1;
    this.owes = this.owes.filter((o) => o !== q); return { who: q.who, sku: q.sku, name: this.R.items[q.sku].name, left: this.onShelf(place, q.sku) };
  };
}
