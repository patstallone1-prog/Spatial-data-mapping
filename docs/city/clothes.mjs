// What you have on, place by place, and trying on what a shop sells. docs/173-shopping-in-unreal.md.
//
//   p.outfit = {top, bottom, dress, coat, feet, head, eyes}, each {id, paid} or null
//
// (The shape docs/171 section 11 calls ``p.worn``. The world's own ``p.worn`` is {slot: item id} and is
// compared with an item's id in about ten places, so it stays as it is and follows this one: what is
// worn here and is yours is worn there.)
//
// Trying a piece on takes it off the shelf into your bag and puts it on: what is in its way comes off
// -- your own into your inventory, the shop's into the bag -- and what that leaves bare is covered by a
// plain shirt or plain shorts. While anything on you is unpaid, UNPAID_LINE is shown. Paid for, it is
// yours; put back on the shelf, your own clothes are on you again; walked out in, it is stolen with
// the rest of the bag (bags.mjs).
// Pure (tests/city_clothes.test.mjs): installed on CityWorld's prototype, before bags.mjs.

export const CLOTHES_COMMANDS = ["try_on", "wear_own", "take_off"];

export const PLACES = Object.freeze(["top", "bottom", "dress", "coat", "feet", "head", "eyes"]);
export const PLACE_NAMES = Object.freeze({ top: "top", bottom: "bottoms", dress: "dress", coat: "coat", feet: "shoes", head: "hat", eyes: "glasses" });
//: The place each worn thing of the rules takes, by its item id.
export const GARMENTS = Object.freeze({
  t_shirt: "top", polo_shirt: "top", sweater: "top", camisole: "top", tank_top: "top",
  jeans: "bottom", trousers: "bottom", shorts: "bottom", skirt: "bottom", long_skirt: "bottom",
  dress: "dress", summer_dress: "dress",
  jacket: "coat", raincoat: "coat",
  shoes: "feet", sneakers: "feet", boots: "feet", flats: "feet",
  wear_shoes_1: "feet", wear_shoes_2: "feet", wear_shoes_3: "feet", wear_shoes_4: "feet", wear_shoes_5: "feet", wear_shoes_6: "feet",
  cap: "head", wear_fedora: "head",
  reading_glasses: "eyes", glasses: "eyes",
});
export const placeOf = (id) => GARMENTS[id] || null;
//: What comes off for a piece in each place.
export const IN_THE_WAY = Object.freeze({ top: ["top", "dress"], bottom: ["bottom", "dress"], dress: ["dress", "top", "bottom"], coat: ["coat"], feet: ["feet"], head: ["head"], eyes: ["eyes"] });
//: The clothes you came in, and what covers a half left bare. Neither is sold or carried.
export const OWN = Object.freeze({ top: "own_top", bottom: "own_bottom", feet: "own_shoes" });
export const FILLER = Object.freeze({ top: "plain_shirt", bottom: "plain_shorts" });
export const UNPAID_LINE = "You are wearing things you have not paid for. Buy them at the checkout, or put your own clothes back on from your inventory.";

const OWN_IDS = new Set(Object.values(OWN)), FILLER_IDS = new Set(Object.values(FILLER));
export const isOwn = (id) => OWN_IDS.has(id);
export const isFiller = (id) => FILLER_IDS.has(id);
const on = (id, paid = true) => ({ id, paid });
//: Dressed as you came.
export const cameIn = () => ({ top: on(OWN.top), bottom: on(OWN.bottom), dress: null, coat: null, feet: on(OWN.feet), head: null, eyes: null });
//: The halves of a body with nothing over them.
export const bare = (o) => (o.dress ? [] : ["top", "bottom"].filter((k) => !o[k]));

//: ``outfit`` with ``piece`` ({id, paid}) put on at ``place``: {outfit, off: [{place, id, paid}]}.
export function putOn(outfit, place, piece) {
  const next = { ...outfit }, off = [];
  for (const k of IN_THE_WAY[place]) { if (next[k] && !isFiller(next[k].id)) off.push({ place: k, ...next[k] }); next[k] = null; }
  next[place] = { ...piece };
  for (const k of bare(next)) next[k] = on(FILLER[k]);
  return { outfit: next, off };
}
//: ``outfit`` with your own clothes back where ``places`` are empty or only covered, as far as nothing
//: else is in their way.
export function ownBack(outfit, places = Object.keys(OWN)) {
  const next = { ...outfit };
  for (const k of places) if (OWN[k] && (!next[k] || isFiller(next[k].id)) && !(next.dress && k !== "feet")) next[k] = on(OWN[k]);
  return next;
}
export const unpaidWorn = (outfit) => PLACES.filter((k) => outfit?.[k] && !outfit[k].paid).map((k) => outfit[k].id);

export function installClothes(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const nameOf = (w, id) => (w.R.items[id]?.name || "that").toLowerCase();

  //: What of yours can be put on from your inventory now: [{id, place, name}], your own clothes first.
  W.wardrobeOf = function (p) {
    const o = p.outfit || cameIn(), out = [];
    if (Object.entries(OWN).some(([k, id]) => o[k]?.id !== id)) out.push({ id: "own", place: null, name: "Your own clothes" });
    for (const [id, n] of Object.entries(p.inventory || {})) {
      const place = placeOf(id);
      if (n > 0 && place && o[place]?.id !== id) out.push({ id, place, name: this.R.items[id].name });
    }
    return out;
  };
  //: Something of the shop's put on.
  W.cmd_try_on = function (pid, { place, item } = {}) {
    const p = this.player(pid), where = placeOf(item);
    if (!where) fail("that is not something to wear");
    const t = p.trolley, has = t && String(t.place) === String(place?.id) && t.lines[item] > 0;
    if (!has) this.cmd_shelf_take(pid, { place, item, qty: 1 });
    const r = putOn(p.outfit || cameIn(), where, on(item, false));
    p.outfit = r.outfit;
    return { outfit: p.outfit, off: r.off };
  };
  //: Something of yours put on: ``item`` an item you have, or "own" -- the clothes you came in, which
  //: takes off whatever is the shop's (it stays in your bag).
  W.cmd_wear_own = function (pid, { item = "own" } = {}) {
    const p = this.player(pid), o = p.outfit || cameIn();
    if (item === "own") {
      const off = PLACES.filter((k) => o[k] && !isOwn(o[k].id) && !isFiller(o[k].id)).map((k) => ({ place: k, ...o[k] }));
      p.outfit = cameIn();
      return { outfit: p.outfit, off };
    }
    const where = placeOf(item);
    if (!where) fail("that is not something to wear");
    if (!(p.inventory[item] > 0)) fail("you are not carrying that");
    const r = putOn(o, where, on(item, true));
    p.outfit = r.outfit;
    return { outfit: p.outfit, off: r.off };
  };
  //: One place's piece taken off, your own back on under it.
  W.cmd_take_off = function (pid, { place: where } = {}) {
    const p = this.player(pid), o = { ...(p.outfit || cameIn()) }, had = o[where];
    if (!had || isOwn(had.id) || isFiller(had.id)) fail("there is nothing there to take off");
    o[where] = null;
    p.outfit = ownBack(o);
    return { outfit: p.outfit, off: [{ place: where, ...had }], text: `You take off the ${nameOf(this, had.id)}.` };
  };

  //: After a command: what is on you is what you still have. Paid for, it is yours; no longer in the
  //: bag or your inventory, it is off you.
  W.settleOutfit = function (p) {
    if (!p.outfit) return;
    let o = p.outfit, changed = false;
    for (const k of PLACES) {
      const w = o[k];
      if (!w || isOwn(w.id) || isFiller(w.id)) continue;
      const inBag = (p.trolley?.lines?.[w.id] || 0) > 0, mine = (p.inventory?.[w.id] || 0) > 0;
      if (!w.paid && !inBag && mine && !hotOf(this, p, w.id)) { o = { ...o, [k]: on(w.id, true) }; changed = true; }
      else if (!inBag && !mine) { o = { ...o, [k]: null }; changed = true; }
    }
    if (bare(o).length || !o.feet) { o = ownBack(o); changed = true; }
    if (changed) p.outfit = o;
    // The world's own record of what is worn follows it.
    p.worn ||= {};
    for (const id of Object.keys(GARMENTS)) {
      const slot = this.R.items[id]?.wear;
      if (slot && p.worn[slot] === id && p.outfit[GARMENTS[id]]?.id !== id) p.worn[slot] = null;
    }
    for (const k of PLACES) { const w = p.outfit[k], slot = w && this.R.items[w.id]?.wear; if (slot && p.inventory?.[w.id] > 0) p.worn[slot] = w.id; }
  };
  const hotOf = (w, p, sku) => Boolean(w._things?.heldBy(p.account, sku).some((t) => t.hot));

  //: Worn or taken off by the world's own ``use``: the same thing done here.
  const use = W.cmd_use;
  W.cmd_use = function (pid, args = {}) {
    const p = this.player(pid), k = placeOf(args.item), r = use.call(this, pid, args);
    if (p.outfit && k && "wearing" in r) p.outfit = r.wearing ? putOn(p.outfit, k, on(args.item)).outfit : ownBack({ ...p.outfit, [k]: null });
    return r;
  };
  const submit = W.submit;
  W.submit = function (pid, command, args = {}) {
    const out = submit.call(this, pid, command, args), p = out.ok ? this.players.get(pid) : null;
    if (p) this.settleOutfit(p);
    return out;
  };
}
