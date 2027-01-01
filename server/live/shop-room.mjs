// The shop you are in, for Unreal (docs/173-shopping-in-unreal.md).
//
// The room behind a shop's door was laid out by the page's own plan when the tiles were exported
// (tools/unreal/shop_rooms.mjs), its shelves bare. The same plan is made again here from the same
// building and the same door, stocked by the page's own shelves (docs/city/shelf-stock.mjs), and told to
// Unreal once (GET /shop); what is taken, tried on and paid for goes through the world's commands
// (docs/city/shopping.mjs, bags.mjs, clothes.mjs), and only what changed is in each snapshot:
//
//   shop    {id, n, name, gone: [good], checkout: {lines, total, pay, confirm} | null, card | null} or null
//   bag     {kind, on, fill (0-1), n, unpaid} or null      worn   {top: {id, paid}, ...}
//   warn    the line while something you wear is not paid for, or after you left without paying, or null
//   closet  [{id, name}] -- what of yours you could put on now
//
// What Unreal does comes in as: shop_in {id, door: {x, y, z, nx, nz}}, shop_out, shop_take {good},
// shop_back {id}, shop_try, shop_never, shop_pay, shop_confirm, wear {id}.
import { readFileSync } from "node:fs";

import { aisleMap } from "../../docs/city/aisles.mjs";
import { BAGS, needsBag, payText } from "../../docs/city/bags.mjs";
import { UNPAID_LINE, cameIn, placeOf, unpaidWorn } from "../../docs/city/clothes.mjs";
import { storesAt } from "../../docs/city/core.mjs";
import { bindingOf, itemScale } from "../../docs/city/objects.mjs";
import { hasKitchen } from "../../docs/city/kitchen.mjs";
import { hash32 } from "../../docs/city/people.mjs";
import { facedCounts, itemSize, sectionsFor, stockShelves, stockTriangles } from "../../docs/city/shelf-stock.mjs";
import { HOURS } from "../../docs/city/opening-hours.mjs";
import { fixtureFrame } from "../../docs/city/store-room.mjs";
import { planShop } from "../../docs/city/store-kit.mjs";
import { frameBehind } from "../../tools/unreal/shop_rooms.mjs";
import { planRestaurant, restaurantService } from "../../docs/city/restaurant-room.mjs";

const r3 = (v) => Math.round(v * 1000) / 1000 + 0;
const OBJECTS = new URL("../../docs/city/objects.json", import.meta.url);
//: How near a till you are asked to pay (m, as the page's shop-floor.mjs ASK_M), and how much is a full bag.
const BEHIND_M = 0.42;
//: ... and how far beside a restaurant's till: its screen, a word on its back, stood before the clerk's face (docs/172).
const BESIDE_M = 0.48;
export const TILL_M = 2.3, FULL = 24;
//: A garment hangs every so far along its rail (m), its top this high, so many of a kind together.
const RAIL = { every: 0.17, y: 1.56, run: 4 }, TABLE = { every: 0.36, y: 0.806 };

//: The room behind ``door`` ({x, y, z, nx, nz}: the middle of its sill, into the building, y the floor)
//: of ``place`` ({ring, shops, name, use}), as it was exported: {F, plan, floor}, or null. A place with a
//: kitchen has a dining room behind its door and no shelves (shop_rooms.mjs tradeOf). ``door.lamps``
//: ([{x, z}]), those that hang about the door: if this room's first is not among them, the room was laid
//: out from another door, or is not this one, and nothing is put in it. ``door.me``: where you stand,
//: which is in it.
export function roomBehind(R, place, door) {
  if (!place?.ring?.length || !place.shops?.length) return null;
  if (storesAt(R, [`use:${place.use || "residential"}`, ...place.shops.map((s) => `shop:${s}`)]).some((st) => hasKitchen(R, st.kind))) return null;
  const F = frameOfRoom(place, door);
  if (!F) return null;
  const plan = planShop({ width: Math.max(0.5, F.width - 0.06), depth: Math.max(0.5, F.depth - 0.03), doorX: F.doorX, name: place.name || "" }, place.shops[0], place.id);
  return { F, plan, floor: door.y };
}
function frameOfRoom(place, door) {
  const F = frameBehind(place.ring, { cx: door.x, cz: door.z, nx: door.nx, nz: door.nz });
  if (!F || F.width < 2.4 || F.depth < 2.4) return null;
  const first = lampsOf(F)[0], me = door.me && into(F, door.me.x, door.me.z);
  if (door.lamps && !door.lamps.some((q) => Math.hypot(q.x - first.x, q.z - first.z) < LAMP_M)) return null;
  if (me && (Math.abs(me.x) > F.width / 2 + 0.3 || me.z < -0.5 - (F.entry || 0) || me.z > F.depth + 0.3)) return null;
  return F;
}
//: Behind the till of a place with a kitchen, as its dining room was exported (shop_rooms.mjs): {x, z, yaw}
//: facing who comes in, or null where this is not that room (a fitted one has its counter elsewhere).
export function counterBehind(R, place, door) {
  const room = diningBehind(R, place, door), F = room?.F, f = room?.plan.fixtures.find((q) => q.role === "counter");
  // (Its till stands a quarter along it: restaurant-scene.mjs "Checkout".)
  return f ? { ...outOf(F, f.x + f.w * 0.26 - Math.min(BESIDE_M, f.w * 0.26), f.z + f.d / 2 + BEHIND_M), yaw: Math.atan2(F.nx, F.nz) } : null;
}
//: That dining room itself: {F, plan, kitchen, floor}, or null.
export function diningBehind(R, place, door) {
  if (!place?.ring?.length || !place.shops?.length || !door?.lamps) return null;
  const own = new Set(place.shops.map((s) => `shop:${s}`)), cooks = storesAt(R, [`use:${place.use || "residential"}`, ...own]).map((st) => st.kind).filter((k) => hasKitchen(R, k));
  const kitchen = cooks.find((k) => (R.stores.kinds[k].at || []).some((a) => own.has(a))) || cooks[0], F = kitchen && frameOfRoom(place, door);
  return F ? { F, kitchen, floor: door.y, plan: planRestaurant({ width: Math.max(0.5, F.width - 0.06), depth: Math.max(0.5, F.depth - 0.03), doorX: F.doorX }, restaurantService(R, kitchen)) } : null;
}
//: Where the exported room is lit from (shop_rooms.mjs shopRoom ``lights``).
const LAMP_M = 0.5;
//: How long the receipt stays up, if you do not leave or take something else first; and what is said when you left without paying.
const RECEIPT_MS = 60_000, LEFT_MS = 40_000;
export function lampsOf(F) {
  const D = Math.max(0.5, F.depth - 0.03), n = Math.max(1, Math.round(D / 7));
  return Array.from({ length: n }, (_, i) => outOf(F, 0, D * (i + 0.5) / n));
}
//: A place in the room (x across, z in) in the page's own frame, and back.
export const outOf = (F, x, z) => ({ x: F.x + x * F.nz + z * F.nx, z: F.z - x * F.nx + z * F.nz });
export const into = (F, x, z) => ({ x: (x - F.x) * F.nz - (z - F.z) * F.nx, z: (x - F.x) * F.nx + (z - F.z) * F.nz });

//: Where the clothes a shop sells stand: hung side on along the rails, the bar through their tops, some of
//: a kind together; shoes, hats and glasses on the tables. [{sku, x, y, z, yaw, how}] in the room's frame, the same every visit.
export function garmentsIn(plan, sells, seed = 0) {
  const worn = sells.filter((id) => placeOf(id)), small = worn.filter((id) => ["feet", "head", "eyes"].includes(placeOf(id))), hung = worn.filter((id) => !small.includes(id));
  const out = [], roomOn = (along) => Math.max(1, Math.floor((along - 0.12) / RAIL.every));
  const places = (plan.fixtures || []).reduce((n, f) => n + (f.role === "rail" ? roomOn(fixtureFrame(f).along) : 0), 0);
  // (Every kind has its turn, however few the rails.)
  const run = Math.max(1, Math.min(RAIL.run, Math.floor(places / Math.max(1, hung.length))));
  let h = 0, t = seed >>> 0;
  for (const f of plan.fixtures || []) {
    const { yaw, along, deep } = fixtureFrame(f), c = Math.cos(yaw), s = Math.sin(yaw);
    const put = (sku, u, v, y, how) => out.push({ sku, x: f.x + u * c + v * s, z: f.z - u * s + v * c, y, yaw: yaw + (how === "hung" ? Math.PI / 2 : Math.PI), how });
    if (f.role === "rail" && hung.length) {
      const n = roomOn(along);
      for (let k = 0; k < n; k += 1, h += 1) put(hung[((seed >>> 0) + Math.floor(h / run)) % hung.length], (k + 0.5) * (along - 0.12) / n - along / 2 + 0.06, 0, f.bar ? f.bar + 0.01 : RAIL.y, "hung");
    } else if (f.boards && small.length) {
      // A wall of open boards for shoes and hats: two or three of a kind side by side.
      const n = Math.max(1, Math.floor((along - 0.14) / TABLE.every));
      for (const y of f.boards) for (let k = 0; k < n; k += 1, t += 1) put(small[(t >>> 1) % small.length], (k - (n - 1) / 2) * TABLE.every, -0.02, y, "stood");
    } else if (f.kept && small.length) {
      put(small[(t++) % small.length], f.kept[0], 0, f.top, "stood");
    } else if (f.role === "display_table" && f.on !== "folded" && small.length) {
      const n = Math.max(1, Math.floor((along - 0.1) / TABLE.every));
      for (let k = 0; k < n; k += 1) put(small[(t++) % small.length], (k + 0.5) * along / n - along / 2, -deep / 4, f.top ?? TABLE.y, "stood");
    }
  }
  return out;
}

//: What a thing does for you, in words: "+8 energy", or nothing.
export function effectText(item) {
  return Object.entries(item?.use || {}).filter(([, v]) => v).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${k === "stamina" ? "energy" : k}`).join(", ");
}

//: The clothes there is a real piece of, to hang up and to put on (tools/people/garment_bake.py).
export const modelled = () => new Set(Object.keys(JSON.parse(readFileSync(new URL("../../tools/people/garments.json", import.meta.url), "utf8")).pieces));

export class ShopRoom {
  //: ``play``: the LivePlay it is part of; ``place(id)``: the sidecar's own record of a building.
  //: ``near()``: the buildings about you, for which of them are shut.
  constructor({ R, play, place, near = () => [], wears = () => true, objects = null, log = () => {} }) {
    Object.assign(this, { R, play, place, near, wears, log, receipt: null, left: null, shutAt: { t: -Infinity, list: [] } });
    this.O = objects || JSON.parse(readFileSync(OBJECTS, "utf8"));
    this.aisles = aisleMap(R); this.n = 0; this.counters = new Map(); this.now = null;
  }
  get here() { return this.now ? { id: this.now.id } : null; }

  //: Everything the shop has out, in the page's frame. ``onShelf(placed)`` is told what stands on which board.
  lay(place, room, keys, onShelf) {
    const { R, O } = this, { F, plan, floor } = room, turn = Math.atan2(F.nx, F.nz);
    // A clothes or a shoe shop has out what is its own, whoever else is in the building, and its tables are
    // for what is worn. Nothing made to order stands on a shelf.
    const own = storesAt(R, [`shop:${place.shops[0]}`]), dresses = own.some((st) => st.items.filter((id) => placeOf(id)).length > 3);
    const sells = [...new Set((dresses ? own : storesAt(R, keys)).flatMap((st) => st.items))].filter((id) => R.items[id] && !R.items[id].service && !R.items[id].parcel && R.items[id].kind !== "prepared_food");
    const sizeOf = (id) => (placeOf(id) ? null : itemSize(O, R, id)), seed = hash32(String(place.id), "range"), { aisleOf, displayOf } = this.aisles;
    // (No hook to hang a card from there is a model of: in a shop of models it stands on its board.)
    const placed = stockShelves(plan, sectionsFor(plan, sells, aisleOf, (id) => Boolean(sizeOf(id)), { objects: O, sizeOf, seed }), sizeOf, (id) => (plan.kit && displayOf[id] === "peg" ? "row" : displayOf[id]), { trisOf: (id) => stockTriangles(O, id), seed });
    if (dresses) for (const [sku, list] of placed) placed.set(sku, list.filter((q) => plan.shelves?.[q.s]?.section !== "table"));
    onShelf?.(placed);
    const goods = [], faced = facedCounts(placed);
    const add = (sku, q, how) => { const at = outOf(F, q.x, q.z); goods.push({ sku, x: r3(at.x), y: r3(floor + q.y), z: r3(at.z), yaw: r3(q.yaw + turn), how }); };
    for (const [sku, list] of placed) {
      // (A composed product -- several models as one -- has no single model for Unreal to draw.)
      if (!bindingOf(O, sku)?.asset) { faced[sku] = 0; continue; }
      for (const q of list) add(sku, q, "shelf");
    }
    if (dresses) for (const q of garmentsIn(plan, sells.filter((id) => this.wears(id)), seed)) { add(q.sku, q, q.how); faced[q.sku] = (faced[q.sku] || 0) + 1; }
    return { goods, faced };
  }

  async enter({ id, door }) {
    if (this.now) await this.leave();
    const place = this.place(String(id)), P = this.play;
    const room = place && roomBehind(this.R, place, door), counter = place && !room && counterBehind(this.R, place, door);
    if (place) P.asks?.roomIn(place, room, door);
    if (counter) this.counters.set(String(place.id), counter);
    if (place && door && Number.isFinite(door.nx)) P.crime?.work.door(place.id, door);
    if (!room) return { ok: false, error: "nothing is sold here" };
    const shut = this.shutWord(place);
    // (Shut, there are two ways in: its door's bar won, or its glass. Nobody is at the till then.)
    if (shut && !this.brokenInto(String(place.id))) return { ok: false, error: `Shut: ${shut}` };
    const keys = [...new Set([...(place.keys || []), ...place.shops.map((s) => `shop:${s}`)])];
    if (!needsBag(this.R, storesAt(this.R, keys))) return { ok: false, error: "nothing to carry here" };
    const { goods, faced } = this.lay(place, room, keys);
    if (!goods.length) return { ok: false, error: "nothing on the shelves" };
    const at = { id: String(place.id) };
    const told = await P.send("shelf_faced", { place: at, faced });
    if (!told.ok) return told;
    await P.send("bag_on", { place: at });
    this.n += 1;
    this.now = { id: at.id, n: this.n, name: place.name || "", room, goods, gone: new Map(), card: null, asked: false, busy: false };
    if (P.fresh) await P.fresh();
    // (What others have taken since the shelves were last filled is gone from them.)
    const taken = P.world()?.shelfState?.(at)?.taken || {};
    for (const [sku, n] of Object.entries(taken)) this.off(sku, n);
    await P.crime?.work.came(place.id);
    return { ok: true, n: this.n, goods: goods.length };
  }
  //: Out of the door, with whatever is on you and in the bag.
  async leave() {
    const S = this.now;
    if (!S) return { ok: true, stolen: [] };
    this.now = null; this.receipt = null;
    // (Led out in cuffs, or carried: that is no theft. What was not paid for goes back.)
    const led = this.play.hold === "arrest" || Boolean(this.play.moment) || Boolean(this.play.courtroom?.active);
    const r = await this.play.send(led ? "trolley_leave" : "bag_leave", { place: { id: S.id } });
    if (this.play.fresh) await this.play.fresh();
    // The shop sees it go: its people phone it in, as anyone robbed does (police.mjs), and come it may.
    if (r.ok && r.stolen?.length) {
      // (Kept up, not told in passing: a notice of nine seconds went by unseen while the street outside was coming in.)
      this.left = { until: Date.now() + LEFT_MS, text: `You left without paying for: ${r.names.join(", ")}. The shop saw you.` };
      if (r.offence) this.play.police?.crime(r.offence, { x: this.play.at.x, z: this.play.at.z }, { victim: { id: `shop:${S.id}`, name: "The shop" }, unseenVictim: true });
    }
    return r;
  }
  //: When a shop that is shut opens ("opens 10:00"), or null: open, as all are while HOURS.roundTheClock is on.
  brokenInto(id) { const C = this.play.crime; return Boolean(C && ([...C.unlocked].some((d) => String(d).startsWith(`door:${id}:`)) || C.glass.openedAt(id))); }
  shutWord(place) { return HOURS.roundTheClock ? null : this.play.world()?.workShut?.(place) || null; }
  //: The shops about you that are shut: [{id, text}], looked at again every two seconds.
  shut() {
    const now = Date.now();
    if (HOURS.roundTheClock) return [];
    if (now - this.shutAt.t > 2000) this.shutAt = { t: now, list: this.near().filter((q) => q.shops?.length).map((q) => ({ id: String(q.id), text: this.shutWord(q) })).filter((q) => q.text) };
    return this.shutAt.list;
  }
  //: ``n`` of a product off the shelf: the good that was pointed at, or the last ones standing.
  off(sku, n = 1, good = null) {
    const S = this.now;
    if (good !== null) { S.gone.set(good, sku); n -= 1; }
    for (let k = S.goods.length - 1; k >= 0 && n > 0; k -= 1) if (S.goods[k].sku === sku && !S.gone.has(k)) { S.gone.set(k, sku); n -= 1; }
  }
  back(sku) { for (const [k, s] of [...this.now.gone].reverse()) if (s === sku) { this.now.gone.delete(k); return; } }

  async act(body) {
    const P = this.play, S = this.now;
    if (body.act === "shop_in") return this.enter(body);
    if (body.act === "shop_out") return this.leave();
    if (body.act === "wear") return this.done(await P.send("wear_own", { item: String(body.id || "own") }));
    if (!S) return { ok: false, error: "you are not in a shop" };
    const at = { id: S.id };
    switch (body.act) {
      case "shop_take": {
        const k = Number(body.good ?? body.id), g = S.goods[k];
        if (!g || S.gone.has(k)) return { ok: false, error: "it is gone" };
        S.asked = false; this.receipt = null;
        if (placeOf(g.sku)) { S.card = { good: k, sku: g.sku }; return { ok: true, card: g.sku }; }
        const r = await P.send("shelf_take", { place: at, item: g.sku });
        if (r.ok) this.off(g.sku, 1, k);
        return this.done(r);
      }
      case "shop_never": S.card = null; return { ok: true };
      case "shop_try": {
        const c = S.card;
        if (!c) return { ok: false, error: "nothing to try on" };
        S.card = null;
        const had = P.self()?.trolley?.lines?.[c.sku] || 0, r = await P.send("try_on", { place: at, item: c.sku });
        if (r.ok && !had) this.off(c.sku, 1, S.gone.has(c.good) ? null : c.good);
        return this.done(r);
      }
      case "shop_back": {
        const r = await P.send("shelf_return", { place: at, item: String(body.id) });
        if (r.ok) this.back(String(body.id));
        S.asked = false;
        return this.done(r);
      }
      // One button, then Confirm.
      case "shop_pay": { const lines = this.bill().lines; S.asked = lines.length > 0; P.counter?.paying(lines); return { ok: S.asked }; }
      case "shop_confirm": {
        if (!S.asked) return { ok: false, error: "nothing to pay for" };
        S.asked = false;
        const bill = this.inWords(this.bill()), r = await P.send("bag_pay", { place: at });
        if (r.ok) this.receipt = { until: Date.now() + RECEIPT_MS, shop: S.name, ...bill, by: r.paid?.from === "cash" ? "Cash" : "Kerbcard", left: this.R.fmt(r.balance) };
        if (r.ok) P.counter?.paid();
        return this.done(r);
      }
      default: return { ok: false, error: "no such act" };
    }
  }
  async done(r) { if (!r.ok) this.play.notify(r.error); if (this.play.fresh) await this.play.fresh(); return r; }

  bill() { const p = this.play.self(), w = this.play.world(); return p && this.now && w?.bagBill ? w.bagBill(p, w.bizAt?.(this.now.id) || { id: this.now.id }) : { lines: [], price: 0, tax: 0, total: 0 }; }
  //: Whether you are at a till of the shop you are in.
  atTill() {
    const S = this.now, me = into(S.room.F, this.play.at.x, this.play.at.z);
    return S.room.plan.fixtures.some((f) => {
      if (f.role !== "till" && f.role !== "counter") return false;
      const { yaw, along, deep } = fixtureFrame(f), c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)), hx = (along * c + deep * s) / 2, hz = (along * s + deep * c) / 2;
      return Math.hypot(Math.max(0, Math.abs(me.x - f.x) - hx), Math.max(0, Math.abs(me.z - f.z) - hz)) <= TILL_M;
    });
  }

  //: Behind the till or counter nearest you, looking over it ({x, z, yaw} in the page's frame), or null.
  behindTill() {
    const S = this.now; if (!S) return null;
    const me = into(S.room.F, this.play.at.x, this.play.at.z), f = S.room.plan.fixtures.filter((q) => q.role === "till" || q.role === "counter").sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
    if (!f) return null;
    const { yaw, deep } = fixtureFrame(f), s = Math.sin(yaw), c = Math.cos(yaw), F = S.room.F, off = deep / 2 + BEHIND_M;
    return { ...outOf(F, f.x + s * off, f.z + c * off), yaw: yaw + Math.atan2(F.nx, F.nz) };
  }

  //: A bill in words: {lines: [{id, text, price}], tax, total}.
  inWords(bill) {
    return { lines: [...bill.lines.map((l) => ({ id: l.id, text: l.n > 1 ? `${l.name} x${l.n}` : l.name, price: this.R.fmt(l.price) })), ...(bill.fee ? [{ id: "fee", text: "Card fee", price: this.R.fmt(bill.fee) }] : [])],
      tax: this.R.fmt(bill.tax), total: this.R.fmt(bill.total) };
  }
  //: Told once: every good where it stands, and what each product is.
  told() {
    const S = this.now, { R, O } = this;
    if (!S) return null;
    const items = {};
    for (const { sku } of S.goods) {
      if (items[sku]) continue;
      const it = R.items[sku], b = placeOf(sku) ? null : bindingOf(O, sku), w = this.play.world();
      items[sku] = { name: it.name, price: this.R.fmt(w?.priceAt?.({ id: S.id }, sku) ?? it.price), effect: effectText(it), wear: placeOf(sku),
        ...(b && !placeOf(sku) ? { model: b.asset, scale: r3(itemScale(O, R, sku, b)), ...(b.tint ? { tint: b.tint } : {}) } : { model: sku, scale: 1 }) };
    }
    return { id: S.id, n: S.n, name: S.name, items, goods: S.goods };
  }
  //: What is different now.
  snapshot() {
    const S = this.now, p = this.play.self(), bag = p?.bag || null, worn = p?.outfit || cameIn(), n = bag?.items ? bag.items.reduce((k, l) => k + l.n, 0) : 0;
    const out = { shop: null, bag: bag && typeof bag === "object" ? { kind: bag.kind, on: BAGS[bag.kind].on, n, unpaid: bag.unpaid, fill: r3(Math.min(1, n / FULL)) } : null,
      worn, warn: null, closet: p && this.play.world()?.wardrobeOf ? this.play.world().wardrobeOf(p).slice(0, 12).map(({ id, name }) => ({ id, name })) : [] };
    const shut = this.shut(); if (shut.length) out.shut = shut;
    if (this.receipt) { if (Date.now() < this.receipt.until) { const { until, ...slip } = this.receipt; out.receipt = slip; } else this.receipt = null; }
    // (Once the police are told, that is what is said: one report, one notice.)
    if (this.left && (S || Date.now() >= this.left.until || this.play.police?.chase?.on)) this.left = null;
    if (!S) { if (this.left) out.warn = this.left.text; return out; }
    if (unpaidWorn(worn).length) out.warn = UNPAID_LINE;
    // (Nobody asks someone with a weapon out to pay: play-robbery.mjs has the till then.)
    const armed = Boolean(this.play.crime?.robbery.armed()); if (armed) S.asked = false;
    const bill = this.bill(), till = !armed && !this.shutWord(this.place(S.id)) && bill.lines.length > 0 && !this.play.menus?.open && (S.asked || this.atTill());
    if (S.asked && !bill.lines.length) S.asked = false;
    const c = S.card && this.R.items[S.card.sku];
    out.shop = { id: S.id, n: S.n, name: S.name, gone: [...S.gone.keys()],
      card: c ? { good: S.card.good, sku: S.card.sku, name: c.name, price: this.R.fmt(this.play.world()?.priceAt?.({ id: S.id }, S.card.sku) ?? c.price) } : null,
      checkout: till ? { ...this.inWords(bill), pay: payText(bill.total, this.R.fmt), confirm: S.asked } : null };
    return out;
  }
}
