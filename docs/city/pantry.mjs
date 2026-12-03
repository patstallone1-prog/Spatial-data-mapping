// What a household has in: milk, bread, toilet paper and the rest, used up day by day and bought
// again -- each thing at most so many days after it runs out, and the trips grouped: a main shop
// every few days at the household's own supermarket (or corner shop, or wherever is best for them
// of price against the walk), with a quick top-up in between when the milk and bread run out
// first, and the things that last (toilet paper, detergent) bought every few main shops.
//
// Closed form: everything is worked out from the day's number and the household (their size, their
// seeded rhythm), so any day's stock and trips are found without the days before it, the same in
// every browser and on the server. Pure (tests/city_pantry.test.mjs).

import { hash32, rng } from "./people.mjs";

//: The staples a household keeps (docs/city/catalogue.json items: their price, where they are sold,
//: their aisle). ``per_day``: units one grown-up uses a day; ``keeps``: days a bought one keeps
//: (bread goes stale, milk sours; a pack of rolls keeps for ever); ``without``: days a household
//: goes without it before it has to be bought; ``share``: of households that use it; ``freezer``:
//: kept in the freezer from the main shop to the next (meat), so never topped up.
export const STAPLES = {
  milk: { per_day: 0.2, keeps: 7, without: 1, share: 0.85 },
  bread: { per_day: 0.15, keeps: 4, without: 1, share: 0.85 },
  eggs: { per_day: 0.1, keeps: 21, without: 3, share: 0.8 },
  bananas: { per_day: 0.35, keeps: 5, without: 2, share: 0.75 },
  apple: { per_day: 0.3, keeps: 12, without: 3, share: 0.55 },
  vegetables: { per_day: 0.3, keeps: 5, without: 2, share: 0.8 },
  chicken_breast: { per_day: 0.12, keeps: 3, without: 3, share: 0.55, freezer: true },
  ground_beef: { per_day: 0.06, keeps: 3, without: 5, share: 0.35, freezer: true },
  cheese: { per_day: 0.07, keeps: 21, without: 4, share: 0.7 },
  butter: { per_day: 0.04, keeps: 30, without: 5, share: 0.6 },
  yogurt: { per_day: 0.3, keeps: 14, without: 3, share: 0.5 },
  orange_juice: { per_day: 0.12, keeps: 7, without: 3, share: 0.35 },
  coffee_beans: { per_day: 0.05, keeps: 60, without: 1, share: 0.65 },
  cereal: { per_day: 0.08, keeps: 60, without: 4, share: 0.5 },
  dry_pasta: { per_day: 0.06, keeps: 365, without: 7, share: 0.7 },
  rice: { per_day: 0.03, keeps: 365, without: 10, share: 0.5 },
  canned_soup: { per_day: 0.08, keeps: 365, without: 14, share: 0.4 },
  chips: { per_day: 0.12, keeps: 60, without: 10, share: 0.55 },
  sparkling_water: { per_day: 0.4, keeps: 365, without: 7, share: 0.45 },
  toilet_paper: { per_day: 0.35, keeps: Infinity, without: 0, share: 1 },
  paper_towels: { per_day: 0.1, keeps: Infinity, without: 7, share: 0.8 },
  dish_soap: { per_day: 0.025, keeps: Infinity, without: 5, share: 0.9 },
  laundry_detergent: { per_day: 0.02, keeps: Infinity, without: 7, share: 0.8 },
  toothpaste: { per_day: 0.03, keeps: Infinity, without: 2, share: 1 },
  shampoo: { per_day: 0.025, keeps: Infinity, without: 5, share: 0.9 },
  trash_bag: { per_day: 0.1, keeps: Infinity, without: 2, share: 0.95 },
  vitamins: { per_day: 0.033, keeps: Infinity, without: 30, share: 0.35 },
  // (Only where there is a baby: pantry's ``babies``.)
  diapers: { per_day: 0.25, keeps: Infinity, without: 0, share: 0, babies: true },
};
//: How often a household does its main shop (days), and how many households do it so (an urban
//: household shops two or three times a week far more often than a suburban one: most of the
//: Marina's flats have no room for a week's shop, and a supermarket a few blocks away).
export const RHYTHM = [[2, 0.12], [3, 0.22], [4, 0.2], [5, 0.14], [7, 0.24], [10, 0.05], [14, 0.03]];
//: What a minute of the walk there and back is worth against the price, in the catalogue's cents
//: (about $18 an hour: a household buys where the shop's dearer prices are made up for by the
//: walk saved -- the bread at the corner shop, the week's shop at the supermarket); the rules'
//: business.time_value when they set one.
export const TIME_VALUE = 30;
//: A store's prices against the catalogue's, by kind: a corner shop's and a pharmacy's mark-up on
//: groceries (rules.json business.store_price_factor, where set).
export const PRICE_FACTOR = { grocery: 1, convenience: 1.28, liquor: 1.3, pharmacy: 1.18, deli: 1.2, general: 1.1, bakery: 1.05, wine_shop: 1.25, fuel: 1.4 };

const u01 = (...k) => hash32(...k) / 4294967296;

//: The price of ``id`` at a store ``kind`` (the place's own few per cent either way: no two corner
//: shops alike), in credits; null where that kind does not sell it.
export function storePrice(R, place, kind, id) {
  const it = R.items[id];
  if (!it) return null;
  const F = R.business?.store_price_factor || PRICE_FACTOR;
  const f = (F[kind] ?? 1.15) * (1 + (u01(place?.id ?? "", "price") - 0.5) * 0.08);
  return Math.round(it.price * f * 100) / 100;
}

//: The household's own way of shopping (seeded, the same every day): who lives there and eats,
//: what they use, the rhythm and phase of the main shop, and the shoppers (the grown-ups followed).
export function householdOf(R, hh) {
  if (!hh) return null;
  const c = PROFILE.get(hh);
  if (c) return c;
  const r = rng(hh.id, "pantry"), eat = hh.eat ?? hh.members.reduce((s, m) => s + ((m.age ?? 30) < 13 ? 0.6 : 1), 0) ?? 1;
  const used = Object.entries(STAPLES).filter(([id, s]) => R.items[id] && (s.babies ? (hh.babies ?? hh.members.filter((m) => (m.age ?? 30) < 3).length) > 0 : u01(hh.id, id, "uses") < s.share)).map(([id]) => id);
  // Bigger households shop for more at once, a little less often than they would alone.
  let x = r(), period = RHYTHM[RHYTHM.length - 1][0];
  for (const [p, w] of RHYTHM) { x -= w; if (x <= 0) { period = p; break; } }
  if (eat >= 3 && period < 4) period += 1;
  const shoppers = hh.members.filter((m) => (m.age ?? 30) >= 16).map((m) => m.k);
  const out = { id: hh.id, eat: Math.max(0.6, eat), used, period, phase: Math.floor(r() * period), shoppers: shoppers.length ? shoppers : hh.members.map((m) => m.k) };
  PROFILE.set(hh, out);
  return out;
}
const PROFILE = new WeakMap();

//: The day of main shop ``c`` (cycles counted from day 0): every ``period`` days, now and then a
//: day early or late.
function mainDay(H, c) {
  const j = H.period >= 3 ? [-1, 0, 0, 1][hash32(H.id, c, "late") % 4] : 0;
  return c * H.period - H.phase + j;
}
//: The main shop on or before ``day`` and the next one after it: [cycle, day] each.
function mainAround(H, day) {
  let c = Math.floor((day + H.phase) / H.period) + 1;
  while (mainDay(H, c) > day) c -= 1;
  return { last: [c, mainDay(H, c)], next: [c + 1, mainDay(H, c + 1)] };
}
//: Whether a lasting thing is bought on main shop ``c``: every ``m`` main shops (as many as one
//: buy's worth lasts), in the household's own turn for it.
function lastingDue(H, id, c) {
  const s = STAPLES[id], m = Math.max(1, Math.round(lastingDays(H, id) / H.period));
  return (c + (hash32(H.id, id, "turn") % m)) % m === 0;
}
//: How many days a buy of a lasting thing is meant to last (a pack of rolls, a box of detergent).
function lastingDays(H, id) {
  const s = STAPLES[id];
  return Math.min(s.keeps, Math.max(H.period, Math.round(21 + (hash32(H.id, id, "pack") % 22))));
}
//: Perishables the main shop does not see through to the next: the ones that keep less long than
//: the rhythm, run out first and are topped up between.
const shortOf = (H) => H.used.filter((id) => !STAPLES[id].freezer && STAPLES[id].keeps < H.period);
//: How many days a buy of a perishable lasts when it is to last ``days``: as long as it keeps (in
//: the freezer, as long as it is wanted).
const lastsFor = (id, days) => (STAPLES[id].freezer ? days : Math.min(STAPLES[id].keeps, days));

//: The household's top-ups between main shops ``a`` and ``b`` (days): when the first short-lived
//: thing has run out its days without, and again as often until the next main shop.
function topUps(H, a, b) {
  const short = shortOf(H);
  if (!short.length) return [];
  const T = Math.max(1, Math.min(...short.map((id) => STAPLES[id].keeps + STAPLES[id].without)));
  const out = [];
  for (let d = a + T; d < b - 1; d += T) out.push(d);
  return out;
}

//: The trips the household makes on ``day``: [{kind: "main"|"top_up", day, shopper (member k),
//: list: [{item, qty}]}] (the store is chosen with the places: chooseStore). Usually none.
const TRIPS = new WeakMap();
export function tripsOn(R, hh, day) {
  const H = householdOf(R, hh);
  if (!H || !H.used.length) return [];
  const had = TRIPS.get(hh);
  if (had && had.day === day) return had.trips;
  const trips = tripsOf(H, day);
  TRIPS.set(hh, { day, trips });
  return trips;
}
function tripsOf(H, day) {
  const { last, next } = mainAround(H, day), out = [];
  const shopper = (c, kind) => H.shoppers[hash32(H.id, c, kind) % H.shoppers.length];
  const qty = (id, days) => Math.max(1, Math.ceil(STAPLES[id].per_day * H.eat * days));
  if (last[1] === day) {
    const [c] = last, until = next[1] - day;
    const list = [];
    for (const id of H.used) {
      const s = STAPLES[id];
      if (s.keeps === Infinity || s.keeps >= 30) { if (lastingDue(H, id, c)) list.push({ item: id, qty: qty(id, Math.min(s.keeps, Math.max(1, Math.round(lastingDays(H, id) / H.period)) * H.period + 1)) }); }
      else list.push({ item: id, qty: qty(id, lastsFor(id, until + 1)) });
    }
    if (list.length) out.push({ kind: "main", day, cycle: c, shopper: shopper(c, "main"), list });
  }
  const ups = topUps(H, last[1], next[1]);
  const k = ups.indexOf(day);
  if (k >= 0) {
    const until = (ups[k + 1] ?? next[1]) - day, since = ups[k - 1] ?? last[1];
    // ``need``: bought last on ``since``, it would be gone longer than the household goes without
    // it before the main shop -- else picked up only if the shop chosen sells it (chooseStore).
    const list = shortOf(H).map((id) => ({ item: id, qty: qty(id, Math.min(STAPLES[id].keeps, until + 1)),
      need: STAPLES[id].keeps + STAPLES[id].without < next[1] - since }));
    out.push({ kind: "top_up", day, cycle: last[0], shopper: shopper(`${last[0]}:${k}`, "top"), list });
  }
  return out;
}

//: What is in on ``day`` (before that day's shopping): {item: days it will last, 0 = run out}.
export function stockOn(R, hh, day) {
  const H = householdOf(R, hh);
  if (!H) return {};
  const { last, next } = mainAround(H, day - 1), out = {};
  for (const id of H.used) {
    const s = STAPLES[id];
    if (s.keeps === Infinity || s.keeps >= 30) {
      // Back to the last main shop it was bought on.
      let c = last[0];
      for (let k = 0; k < 60 && !lastingDue(H, id, c); k += 1) c -= 1;
      const bought = mainDay(H, c), lasts = Math.max(1, Math.round(lastingDays(H, id) / H.period)) * H.period + 1;
      out[id] = Math.max(0, bought + lasts - day);
    } else {
      const ups = topUps(H, last[1], next[1]).filter((d) => d < day);
      const from = Math.max(last[1], ...ups), till = (topUps(H, last[1], next[1]).find((d) => d >= day) ?? next[1]);
      const lasts = s.freezer ? next[1] - last[1] + 1 : Math.min(s.keeps, till - from + 1);
      out[id] = Math.max(0, from + lasts - day);
    }
  }
  return out;
}

//: Where a trip goes (``stores``: [{place, kind, dist (m from where they set out)}] for the
//: stores of the district that sell groceries): the one with the least of what the list costs
//: there and the walk there and back is worth (TIME_VALUE a minute), among those that sell
//: everything on it -- a main shop at the supermarket, most often; a top-up of milk and bread at
//: the corner shop round the corner. Null where none sells the list.
export function chooseStore(R, trip, stores, { pace = 1.3, timeValue = R.business?.time_value ?? TIME_VALUE } = {}) {
  let best = null;
  // (What a top-up leaves for the main shop counts at the supermarket's price, so a shop is not
  // made to look cheaper by not selling things.)
  const later = (l) => (storePrice(R, null, "grocery", l.item) || 0) * l.qty;
  for (const s of stores) {
    const st = R.stores?.kinds?.[s.kind];
    const sells = (id) => (st ? st.items.includes(id) : (R.items[id]?.sold_at || []).includes(s.kind));
    if (!trip.list.every((l) => l.need === false || sells(l.item))) continue;
    const list = trip.list.filter((l) => sells(l.item));
    if (!list.length) continue;
    const price = list.reduce((sum, l) => sum + (storePrice(R, s.place, s.kind, l.item) || 0) * l.qty, 0);
    const minutes = (2 * s.dist) / (pace * 60);
    const cost = price + minutes * timeValue + trip.list.filter((l) => !sells(l.item)).reduce((n, l) => n + later(l), 0);
    if (!best || cost < best.cost) best = { place: s.place, kind: s.kind, price, minutes, cost, list };
  }
  return best;
}

//: The list in words: "milk, bread, 12 toilet paper and 3 more".
export function listText(R, list, most = 4) {
  const words = list.slice(0, most).map((l) => `${l.qty > 1 ? `${l.qty} ` : ""}${(R.items[l.item]?.name || l.item).toLowerCase()}`);
  return list.length > most ? `${words.join(", ")} and ${list.length - most} more` : words.join(", ");
}
