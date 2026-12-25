// The bag you shop with: one on your arm from the door in place of a basket or a cart, what you
// pick goes in it, and one button pays for all of it. docs/173-shopping-in-unreal.md.
//
//   p.bag = {kind, items: [{id, n, price, from}], unpaid}   (docs/171 section 11)
//     kind: tote | paper | leather; price: each, minor units; from: the shop's id, or null for
//     what is yours already; unpaid: how many things in it are not paid for
//
// It is made again after every command from what the world already keeps: the trolley (shopping.mjs,
// what is off the shelf and unpaid), what was last paid for (``p.bagged``) and what a till bagged
// (inventory.mjs). Those uses ask only whether there is a bag, and there is one when it is not null.
//
// Out of the door with something unpaid is theft: the goods are yours to carry, still the shop's, and
// each has its record marked ``hot`` (crime.mjs has what follows from that).
// Pure (tests/city_bags.test.mjs): installed on CityWorld's prototype, as shopping.mjs is.

import { itemTax } from "./core.mjs";
import { carried } from "./inventory.mjs";
import { Things } from "./things.mjs";

export const BAG_COMMANDS = ["bag_on", "bag_pay", "bag_leave", "bag_away"];

//: The three bags, and where each hangs.
export const BAGS = Object.freeze({
  tote: { name: "Canvas tote", on: "forearm" },
  paper: { name: "Paper carrier", on: "forearm" },
  leather: { name: "Leather shoulder bag", on: "shoulder" },
});
export const BAG_KINDS = Object.keys(BAGS);
const PAPER = new Set(["clothing", "gifts", "books", "bakery", "florist", "toys", "home_goods", "department"]);
const LEATHER = new Set(["shoes", "optician", "jewelry", "phone_store"]);

const goods = (R, id) => { const it = R.items[id]; return Boolean(it) && !it.service && !it.parcel && it.kind !== "prepared_food"; };
//: Whether a shop with these store kinds ([{kind, items}]) is one you would want a bag in.
export const needsBag = (R, stores) => (stores || []).some((st) => st.items.some((id) => goods(R, id)));
//: The bag a shop hands you.
export function bagKindFor(stores) {
  const kinds = (stores || []).map((st) => st.kind);
  if (kinds.some((k) => PAPER.has(k))) return "paper";
  return kinds.some((k) => LEATHER.has(k)) ? "leather" : "tote";
}
//: Minor units as the shop shows them, and the words on the one button.
export const dollars = (minor) => "$" + (Number(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const payText = (total, fmt = dollars) => "Purchase bag, " + fmt(total);

//: ``n`` fewer of ``id`` in ``counts``, and no entry left at nought.
function fewer(counts, id, n) {
  counts[id] = Math.max(0, (counts[id] || 0) - n);
  if (!counts[id]) Reflect.deleteProperty(counts, id);
}

export function installBags(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const unpaidLines = (p) => (p.trolley ? Object.entries(p.trolley.lines).filter(([, n]) => n > 0) : []);

  //: What is in the bag, as agreed, or null when there is none.
  W.bagOf = function (p) {
    const open = p.trolley?.carrier === "bag", items = [];
    if (open) for (const [id, n] of unpaidLines(p)) items.push({ id, n, price: this.priceAt({ id: p.trolley.place }, id), from: p.trolley.place });
    const unpaid = items.reduce((n, l) => n + l.n, 0), mine = new Map();
    // (No more of a thing than you still have: some may have been eaten, dropped or given away.)
    for (const [id, n] of Object.entries(p.bagged?.lines || {})) { const have = Math.min(n, p.inventory?.[id] || 0); if (have > 0) mine.set(id, have); }
    if (p.bag || mine.size) for (const l of carried(this.R, p.inventory)) mine.set(l.item, l.qty);
    for (const [id, n] of mine) items.push({ id, n, price: this.R.items[id].price, from: null });
    if (!open && !mine.size) return null;
    return { kind: p.bagged?.kind || p.trolley?.bag || "tote", items, unpaid };
  };
  //: What the till will ask, to the cent: {lines: [{id, name, n, price}], price, tax, fee, total}; ``fee``, what
  //: paying it as you would (wallet.mjs planPay: a credit card) adds. Short of money, it is without one.
  W.bagBill = function (p, place) {
    const here = this.where(p), lines = [];
    let price = 0, tax = 0;
    if (p.trolley && String(p.trolley.place) === String(place?.id)) for (const [id, n] of unpaidLines(p)) {
      const spec = this.R.items[id], each = this.priceAt(place, id);
      lines.push({ id, name: spec.name, n, price: each * n });
      price += each * n; tax += itemTax(this.R, here.chain, spec, each * n, this.laws);
    }
    let fee = 0;
    if (price) try { fee = this.planPay(p, price + tax).fee || 0; } catch { fee = 0; }
    return { lines, price, tax, fee, total: price + tax + fee };
  };

  //: The shop's bag on your arm, as you come in.
  W.cmd_bag_on = function (pid, { place } = {}) {
    const p = this.player(pid), stores = place?.id ? this.storesHere(place) : [];
    if (!stores.length) fail("this is not a shop");
    if (!needsBag(this.R, stores)) return { carries: false };
    this.cmd_shop_carrier(pid, { place, carrier: "bag" });
    p.trolley.bag = bagKindFor(stores);
    return { carries: true };
  };
  //: All of it paid for, at one press.
  W.cmd_bag_pay = function (pid, { place } = {}) {
    const p = this.player(pid), t = p.trolley, lines = { ...(t?.lines || {}) };
    const r = this.cmd_pay_lane(pid, { place, lane: "staffed" });
    const into = p.bagged?.lines || {};
    // (What would not go in, the till left at the door.)
    for (const b of r.bags || []) lines[b.item] -= b.qty;
    for (const [id, n] of Object.entries(lines)) if (n > 0 && !this.R.items[id].service) into[id] = (into[id] || 0) + n;
    p.bagged = { kind: p.bagged?.kind || t.bag || "tote", lines: into };
    return r;
  };
  //: Out of the door. What is unpaid goes with you, and is stolen: {stolen: [{thing, item, n, value}]}.
  W.cmd_bag_leave = function (pid, { place = null } = {}) {
    const p = this.player(pid), t = p.trolley;
    if (!t || t.carrier !== "bag" || (place && String(t.place) !== String(place.id))) return { stolen: [] };
    const shop = String(t.place), s = this.shelfRecord({ id: shop }), b = this.bizAt?.(shop), stolen = [];
    const into = p.bagged?.lines || {}, kind = p.bagged?.kind || t.bag || "tote";
    for (const [item, n] of unpaidLines(p)) {
      const each = this.priceAt({ id: shop }, item);
      fewer(s.held, item, n);
      if (b) b.stock[item] = Math.max(0, (b.stock[item] || 0) - n);
      p.inventory[item] = (p.inventory[item] || 0) + n;
      into[item] = (into[item] || 0) + n;
      for (let k = 0; k < n; k += 1) {
        const thing = (this._things ||= new Things(this.R, { seed: this.seed })).make(item, { owner: `business:${shop}`, at: { kind: "held", holder: p.account }, t: this.now,
          extra: { hot: { from: shop, owner: `business:${shop}`, at: this.now, value: Math.round(each), home: false } } });
        stolen.push({ thing: thing.id, item, n: 1, value: thing.hot.value });
      }
    }
    p.trolley = null;
    if (Object.keys(into).length) p.bagged = { kind, lines: into };
    if (!stolen.length) return { stolen };
    this.log("shop_theft", { player: pid, place: shop, units: stolen.length });
    // An offence like any other (law.mjs): charged if it is caught, and the shop itself is who it was done to.
    const names = [...new Set(stolen.map((l) => this.R.items[l.item].name))], off = this.offence ? this.offence(p, "theft", { memo: `leaving a shop with ${names.join(", ").toLowerCase()} not paid for` }) : null;
    return { stolen, names, ...(off ? { offence: { id: off.id, crime: off.crime, severity: off.severity, alarm: off.alarm } } : {}) };
  };
  //: The bag folded away: what was in it stays yours.
  W.cmd_bag_away = function (pid) {
    const p = this.player(pid);
    if (unpaidLines(p).length) fail("pay for what is in it first, or put it back");
    if (carried(this.R, p.inventory).reduce((n, l) => n + l.qty, 0) > 1) fail("put down what is in it first");
    p.bagged = null; p.bag = null;
    if (p.trolley?.carrier === "bag") p.trolley = null;
    return {};
  };

  const submit = W.submit;
  W.submit = function (pid, command, args = {}) {
    const out = submit.call(this, pid, command, args), p = out.ok ? this.players.get(pid) : null;
    if (p) p.bag = this.bagOf(p);
    return out;
  };
}
