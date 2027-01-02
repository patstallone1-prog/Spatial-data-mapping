// Where each of your things sits in the inventory window: the bar of eight along the bottom of the
// screen (1-8 choose; what is chosen is in your hand) and the grid of twenty-four above it, as in
// a block-building game: up to STACK of one thing to a slot. (What does not go in it is carried in
// your hands: below.) The world keeps how many of each
// thing you have (world.mjs inventory); this keeps only the order you put them in, on this device.

import { FULL, eightOn, freeOf, isReal } from "./eight.mjs";

export const BAR = 8;
export const GRID = 24;
export const SLOTS = BAR + GRID;   // 0-7 the bar, 8-31 the grid

//: How many of one thing a slot holds: more of it takes another slot, as in a block-building game.
export const STACK = 4;
//: The slots ``n`` of a thing fill.
export const stacksOf = (n) => (n > 0 ? Math.ceil(n / STACK) : 0);
//: Slots all of ``inventory`` ({item: count}) takes.
export const slotsUsed = (inventory) => Object.values(inventory || {}).reduce((sum, n) => sum + stacksOf(n), 0);

// ---- what goes in it, and what is carried ----------------------------------------------------------
// Only things of use go in the inventory (rules.json inventory: tools, clothes, medicine, repair
// materials, a few more). Everything else is carried in your hands: one thing, an armful of the same
// thing, or the bag a till packed for you -- and put down before you take up another. The world's
// ``inventory`` counts both; these say which is which.

//: Does item ``id`` go in the inventory?
export function pocketable(R, id) {
  const it = R.items[id], I = R.inventory;
  if (!it || !I || it.service || it.parcel) return false;
  if ((I._set ||= new Set(I.items)).has(id)) return true;
  return (it.kg || 0) <= I.max_kg && Boolean(it.tool || it.wear || it.weapon || it.kind === "prescriptions");
}
//: Too big for a bag: it takes both arms, or a shoulder. (A plate of food is boxed at the till.)
export const bulky = (R, id) => { const it = R.items[id] || {}; return Boolean(it.parcel) || (it.kind !== "prepared_food" && (it.hold === "two_hands" || it.hold === "shoulder")); };
//: What of ``inventory`` is in the inventory: { item: count }.
export const pocketed = (R, inventory) => Object.fromEntries(Object.entries(inventory || {}).filter(([id, n]) => n > 0 && pocketable(R, id)));
//: What of it is carried in the hands: [{ item, qty }].
export const carried = (R, inventory) => Object.entries(inventory || {}).filter(([id, n]) => n > 0 && R.items[id] && !pocketable(R, id)).map(([item, qty]) => ({ item, qty }));

//: What is carried, in words: "the apple", "the 3 bricks", "the bag (bread, milk x2)".
export function carriedText(R, load, bag = false) {
  const nm = (l) => `${(R.items[l.item]?.name || l.item).toLowerCase()}${l.qty > 1 ? ` x${l.qty}` : ""}`;
  if (!load.length) return "nothing";
  return bag || load.length > 1 ? `the bag (${load.map(nm).join(", ")})` : `the ${nm(load[0])}`;
}

//: Can ``p`` ({ inventory, bag }) take up ``qty`` of ``item``: { ok, reason, bag, pocket }. ``till``:
//: bought at a till, which bags what will go in a bag, with what you have in your hands already.
//: ``bag``: whether what you then carry is in a bag. (Its weight is the caller's: canLift.)
export function canTake(R, p, item, qty = 1, { till = false } = {}) {
  const inv = p.inventory || {}, have = inv[item] || 0, name = (R.items[item]?.name || item).toLowerCase();
  if (pocketable(R, item)) {
    if (eightOn(R) && isReal(R, item) && freeOf(R, p) < qty) return { ok: false, pocket: true, reason: FULL };
    if (slotsUsed({ ...pocketed(R, inv), [item]: have + qty }) > SLOTS) return { ok: false, pocket: true, reason: `no room in your inventory: all ${SLOTS} slots are full` };
    return { ok: true, pocket: true, bag: Boolean(p.bag) };
  }
  const load = carried(R, inv), others = load.filter((l) => l.item !== item);
  if (!others.length) {
    if (have > 0 && have + qty > STACK && !till && !p.bag) return { ok: false, pocket: false, reason: `you have your hands full of ${name} already: put some down first` };
    return { ok: true, pocket: false, bag: Boolean(p.bag) || (till && have + qty > 1 && !bulky(R, item)) };
  }
  if (till && !bulky(R, item) && !load.some((l) => bulky(R, l.item))) return { ok: true, pocket: false, bag: true };
  return { ok: false, pocket: false, reason: `your hands are full: put down ${carriedText(R, load, p.bag)} first (${name} is carried in your hands, it does not go in your inventory)` };
}

//: The slots for ``inventory`` ({item: count}), keeping where each thing was in ``slots``: each
//: slot holds up to STACK of one thing, so a thing has as many slots as it has stacks. What is
//: gone is taken out (its last slots first), and a new stack goes in the first free place on the
//: bar, then the grid. Stacks that will not fit (more than SLOTS) are left out of sight.
//: ``keep``: a bar slot left empty while anywhere else is free (the chosen slot, when the hand is
//: empty: what you pick up goes into the bag, not into your hand, until you choose it).
export function arrange(slots, inventory, keep = -1) {
  const need = new Map(Object.entries(inventory || {}).filter(([, n]) => n > 0).map(([id, n]) => [id, stacksOf(n)]));
  const used = new Map();
  const out = Array.from({ length: SLOTS }, (_, i) => {
    const id = slots?.[i];
    if (!id || !need.has(id) || (used.get(id) || 0) >= need.get(id)) return null;
    used.set(id, (used.get(id) || 0) + 1);
    return id;
  });
  for (const [id, n] of need) {
    for (let k = used.get(id) || 0; k < n; k += 1) {
      let free = out.findIndex((v, i) => v === null && i !== keep);
      if (free < 0) free = out.indexOf(null);
      if (free < 0) return out;
      out[free] = id;
    }
  }
  return out;
}

//: How many are in slot ``i``: its thing's stacks fill in slot order, STACK to each, the last
//: holding what is left over.
export function slotCount(slots, inventory, i) {
  const id = slots?.[i];
  if (!id) return 0;
  let before = 0;
  for (let k = 0; k < i; k += 1) if (slots[k] === id) before += 1;
  return Math.max(0, Math.min(STACK, (inventory?.[id] || 0) - before * STACK));
}

//: Swap what is in slot ``a`` with what is in slot ``b``.
export function swap(slots, a, b) {
  const out = slots.slice();
  if (a < 0 || b < 0 || a >= SLOTS || b >= SLOTS) return out;
  [out[a], out[b]] = [out[b], out[a]];
  return out;
}

//: The bar slot ``item`` is on, or -1.
export const barSlotOf = (slots, item) => (item ? slots.slice(0, BAR).indexOf(item) : -1);
