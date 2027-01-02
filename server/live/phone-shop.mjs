// The phone's Shop in Unreal (docs/city/phone/app-shop.mjs): one row for each topic, each its own list; an
// item's page says what it does, what it costs, where it goes when you have paid; homes and cars with where
// they are. All of it is what the city's rules sell: docs/city/world.mjs buy_online, book_service, buy_home,
// rent_home, buy_vehicle.
import { figures, forSale, topMph } from "../../docs/city/cars.mjs";
import { itemTax, salesTax, storesAt, vehicleFees } from "../../docs/city/core.mjs";
import { freeOf, isReal } from "../../docs/city/eight.mjs";
import { mortgageTerms } from "../../docs/city/market.mjs";
import { payPlan, purseOf } from "../../docs/city/wallet.mjs";
import { address, addressOf, clip, far, link, money, opens, pic, placeLabel, plural, shopsNear, tenantLabel } from "./phone-parts.mjs";
import { spotAt } from "./phone-maps.mjs";

//: The topics, in the order of the list: [id, name, what is in it, picture].
export const TOPICS = [["food", "Ready to eat", "Meals and snacks", "food"], ["drinks", "Drinks", "Coffee, water, juice, beer", "drinks"], ["groceries", "Groceries", "To cook at home", "groceries"], ["health", "Health", "Bandages and medicine", "health"], ["tools", "Tools", "Hammers, saws, a crowbar", "tools"], ["materials", "Building", "Lumber, nails, paint", "building"], ["clothes", "Clothes", "Shirts, shoes, a backpack", "clothes"], ["everyday", "Everyday things", "Soap, batteries, a bicycle", "everyday"]];
const DRINK = /\b(water|coffee|tea|beer|wine|juice|soda|drink|shake|latte|cappuccino|espresso|cocktail|spirits|smoothie|boba|matcha|mocha)\b/i;
export const topicOf = (it) => (it.wear ? "clothes" : it.tool || it.strike ? "tools" : it.material ? "materials" : it.use && (it.use.health || 0) > (it.use.stamina || 0) ? "health"
  : it.kind === "groceries" ? (/^bottle of water/i.test(it.name) ? "drinks" : "groceries") : it.kind === "prepared_food" || it.use?.stamina ? (DRINK.test(it.name) ? "drinks" : "food") : "everyday");
//: So many to a page: the rest at a press ("Show more").
export const PAGE = 24, PAGES_MOST = 6;
//: Not sold to you though the rules would: a cab is a business's.
export const USED_YEARS = 5;

//: What the city's shops sell, as it is sent to you: [{id, it, price, cat, from, kinds}] (view.mjs onlineWares).
const WARES = new WeakMap();
export function waresOf(R) {
  if (WARES.has(R)) return WARES.get(R);
  const S = R.online_store, seen = new Map();
  for (const [kind, st] of Object.entries(R.stores?.kinds || {})) {
    if (kind === "basis" || !st.items) continue;
    for (const id of st.items) {
      const it = R.items[id];
      if (!it || it.service || it.parcel || (S.exclude_needs || []).includes(it.needs)) continue;
      if (!seen.has(id)) seen.set(id, { id, it, cat: topicOf(it), price: Math.round(it.price * S.markup * 100) / 100, from: [], kinds: [] });
      seen.get(id).from.push(st.name); seen.get(id).kinds.push(kind);
    }
  }
  const list = [...seen.values()].sort((a, b) => a.it.name.localeCompare(b.it.name));
  WARES.set(R, list);
  return list;
}
export const useLine = (it) => Object.entries(it?.use || {}).filter(([k]) => ["health", "stamina", "strength"].includes(k)).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${k === "stamina" ? "energy" : k}`).join(", ");
export const itemsText = (R, list) => clip((list || []).map((i) => (R.items[i.item || i.id || i]?.name || "").toLowerCase()).filter(Boolean).join(", "), 60);
const purse = (o) => (o.player && o.world?.ledger ? purseOf(o.world.ledger, o.player.account) : null);
const planOf = (o, total) => { const u = purse(o); return u ? payPlan(o.R, u, total) : { enough: false, total, from: null, fee: 0 }; };
//: What a till says: the price, and whether you have it.
const buyWord = (o, plan, verb = "Buy") => (plan.enough ? `${verb} for ${money(o.R, plan.total)}` : `You need ${money(o.R, plan.total)}`);
const payRow = (o, plan) => { const u = purse(o); return { ...pic("money"), text: plan.enough ? `Paid from your ${plan.from === "cash" ? "cash" : "Kerbcard"}` : "Not enough money", sub: u ? `You have ${money(o.R, u.card)} on the card, ${money(o.R, u.cash)} in cash` : "", ...(plan.enough ? {} : { tone: "bad" }) }; };

//: The nearest place that sells ``id`` over the counter: {p, d}, or null.
function nearestWith(o, kinds) {
  const want = new Set(kinds.flatMap((k) => o.R.stores.kinds[k]?.at || [])), hit = shopsNear(o, 1500).find(({ p }) => opens(p) && p.shops.some((s) => want.has(`shop:${s}`)));
  return hit ? { ...hit, name: tenantLabel(o.R, hit.p, want) } : null;
}

//: Every service given round you: the nearest place that gives each (view.mjs onlineServices).
export function servicesOf(o) {
  const out = [], near = shopsNear(o, 1500).map((q) => ({ ...q, items: null }));
  for (const [id, it] of Object.entries(o.R.items)) {
    if (!it?.service || it.parcel) continue;
    const hit = near.find((q) => (q.items ??= new Set(storesAt(o.R, q.p.shops.map((s) => `shop:${s}`)).flatMap((st) => st.items))).has(id));
    if (hit) out.push({ id, it, p: hit.p, d: hit.d });
  }
  return out.sort((a, b) => a.d - b.d);
}

export function shopPage(s, o) {
  if (s.item) return itemPage(s, o) || missing("Shop");
  if (s.service) return servicePage(s, o) || missing("Services");
  if (s.home) return homePage(s, o) || missing("Homes", "That home is off the market.");
  if (s.car) return carPage(s, o) || missing("Cars");
  if (s.cat === "services") return servicesPage(s, o);
  if (s.cat === "homes") return homesPage(s, o);
  if (s.cat === "cars") return carsPage(s, o);
  const all = o.wares ?? waresOf(o.R), topic = TOPICS.find(([id]) => id === s.cat);
  if (topic) {
    const list = all.filter((q) => q.cat === topic[0]).sort((a, b) => a.price - b.price), most = PAGE * (Number(s.more) || 1), extra = extraOf(o);
    return { title: topic[1], rows: [{ note: true, text: `Brought to you at once, for ${extra} the shop price. What you buy is with you at once.` },
      ...list.slice(0, most).map((q) => ({ id: link("shop", { item: q.id }), ...pic(topic[3]), text: q.it.name, sub: useLine(q.it) || q.from[0] || "", value: money(o.R, q.price) })), ...(list.length > most ? [{ id: `more|${(Number(s.more) || 1) + 1}`, text: `Show ${Math.min(PAGE, list.length - most)} more`, more: true }] : [])] };
  }
  const count = (id) => all.filter((q) => q.cat === id).length, homes = o.listings?.() || [];
  return { title: "Shop", rows: [{ head: true, text: "Brought to you" }, ...TOPICS.map(([id, name, sub, icon]) => ({ id: link("shop", { cat: id }), ...pic(icon), text: name, sub, value: String(count(id)) })),
    { head: true, text: "Book or buy" }, { id: link("shop", { cat: "services" }), ...pic("services"), text: "Services", sub: "A haircut, a doctor, a massage" },
    { id: link("shop", { cat: "homes" }), ...pic("homes"), text: "Homes", sub: "To buy or to rent", value: homes.length ? String(homes.length) : "" }, { id: link("shop", { cat: "cars" }), ...pic("cars"), text: "Cars", sub: `New, or ${USED_YEARS} years old`, value: "" }] };
}
const extraOf = (o) => (o.R.online_store.markup === 2 ? "twice" : `${o.R.online_store.markup} times`);
const missing = (title, text = "That is not sold any more.") => ({ title, rows: [{ text, sub: "Go back and pick another." }] });

function itemPage(s, o) {
  const { R, world: w, player: p } = o, x = (o.wares ?? waresOf(R)).find((q) => q.id === s.item);
  if (!x) return null;
  const tax = itemTax(R, o.chain || ["city:san-francisco"], x.it, x.price, w?.laws) || 0, plan = planOf(o, x.price + tax), near = nearestWith(o, x.kinds), have = p?.inventory?.[x.id] || 0, rows = [], topic = TOPICS.find(([id]) => id === x.cat);
  if (useLine(x.it)) rows.push({ ...pic("health"), text: "Gives you", value: useLine(x.it) });
  if (x.it.wear) rows.push({ ...pic("clothes"), text: "To wear", sub: "Put it on in Home & things, once you have it" });
  if (x.it.kg) rows.push({ ...pic("bag"), text: "Weight", value: `${x.it.kg} kg` });
  rows.push({ ...pic("bag"), text: !isReal(R, x.id) ? "Goes into your pockets at once" : p && freeOf(R, p) < 1 && p.home ? "Goes into your vault: your inventory is full" : "Goes into your inventory at once", sub: have ? `You have ${have} already` : "Then find it in Home & things" }, payRow(o, plan));
  if (near) rows.push({ head: true, text: "Cheaper if you walk there" }, { id: `to|shop:${near.p.id}`, ...pic("place"), text: near.name, sub: `${far(near.d)} away. Show me the way`, value: money(R, x.it.price) });
  return { title: topic?.[1] || "Shop", card: { small: x.it.name, big: money(R, x.price), sub: tax ? `and ${money(R, tax)} sales tax` : "No tax on it", tint: pic(topic?.[3] || "shop").tint, icon: topic?.[3] }, rows, buttons: [{ id: `buy|${x.id}`, word: buyWord(o, plan), primary: true, off: !plan.enough }] };
}

function servicesPage(s, o) {
  const list = servicesOf(o), mine = o.player?.bookings || [], rows = [];
  if (mine.length) rows.push({ head: true, text: "Booked and paid for" }, ...mine.map((b) => ({ id: `to|todo:booking-${b.id}`, ...pic("services"), text: o.R.items[b.item]?.name || b.item, sub: "Show me the way" })), { head: true, text: "Near you" });
  rows.push(...(list.length ? list.map((q) => ({ id: link("shop", { service: q.id, at: q.p.id }), ...pic("services"), text: q.it.name, sub: `${placeLabel(o.R, q.p)}, ${far(q.d)}`, value: money(o.R, q.it.price) })) : [{ text: "No place near you gives a service", sub: "Try again further on." }]));
  return { title: "Services", rows: [{ note: true, text: "Pay here, then go there to have it." }, ...rows] };
}
function servicePage(s, o) {
  const it = o.R.items[s.service], p = o.places?.get(s.at) || o.places?.get(Number(s.at)); if (!it?.service || !p) return null;
  const tax = itemTax(o.R, o.chain || ["city:san-francisco"], it, it.price, o.world?.laws) || 0, plan = planOf(o, it.price + tax);
  return { title: "Services", card: { small: it.name, big: money(o.R, it.price), sub: tax ? `and ${money(o.R, tax)} sales tax` : placeLabel(o.R, p), tint: pic("services").tint, icon: "services" },
    rows: [...(useLine(it) ? [{ ...pic("health"), text: "Gives you", value: useLine(it) }] : []), { id: `to|shop:${p.id}`, ...pic("place"), text: placeLabel(o.R, p), sub: [addressOf(p), "Show me the way"].filter(Boolean).join(". ") }, payRow(o, plan), { note: true, text: "Once it is paid, go there and press “Have it now” on the phone." }],
    buttons: [{ id: `book|${s.service}|${p.id}`, word: buyWord(o, plan, "Book"), primary: true, off: !plan.enough }] };
}

// ---- homes ------------------------------------------------------------------------------------------

const homeName = (l) => `${l.beds ? `${l.beds} bed` : "Studio"} ${l.type === "single_family" ? "house" : "flat"}`;
const homeSpot = (o, l) => { const p = o.places?.get(l.building) || o.places?.get(Number(l.building)); return p ? `shop:${p.id}` : spotAt(l.x, l.z, address(l.address) || homeName(l)); };
function homesPage(s, o) {
  const kind = s.kind === "rent" ? "rent" : "sale", list = (o.listings?.() || []).filter((l) => l.kind === kind).map((l) => ({ l, d: Math.hypot(l.x - o.at.x, l.z - o.at.z) })).sort((a, b) => a.d - b.d), most = 16 * (Number(s.more) || 1);
  return { title: "Homes", chips: [{ id: "kind|sale", word: "To buy", on: kind === "sale" }, { id: "kind|rent", word: "To rent", on: kind === "rent" }],
    rows: [{ note: true, text: kind === "rent" ? "The first month and a deposit now, then rent every month." : "Pay it all, or a fifth now and the rest by the month." },
      ...(list.length ? list.slice(0, most).map(({ l, d }) => ({ id: link("shop", { home: l.home, kind }), ...pic("homes"), text: `${homeName(l)}, ${l.neighbourhood}`, sub: [address(l.address) ? `${address(l.address)} ${l.label || ""}`.trim() : "", far(d)].filter(Boolean).join(", "), value: `${money(o.R, l.price)}${kind === "rent" ? "/mo" : ""}` })) : [{ text: "Nothing on the market this week" }]),
      ...(list.length > most ? [(Number(s.more) || 1) < PAGES_MOST ? { id: `more|${(Number(s.more) || 1) + 1}`, text: `Show ${Math.min(16, list.length - most)} more`, more: true } : { note: true, text: "These are the nearest. Go to another part of the city to see the homes there." }] : [])] };
}
export const listingOf = (o, home) => (o.listings?.() || []).find((q) => String(q.home) === String(home)) || null;
function homePage(s, o) {
  const l = listingOf(o, s.home), { R } = o; if (!l) return null;
  const rent = l.kind === "rent", T = rent ? null : mortgageTerms(R, l.price), have = purse(o)?.card ?? 0, first = rent ? l.price * (1 + (R.housing?.lease?.deposit_months || 0)) : T.upfront;
  const rows = [{ id: `to|${homeSpot(o, l)}`, ...pic("place"), text: address(l.address) ? `${address(l.address)} ${l.label || ""}`.trim() : "Where it is", sub: `${l.neighbourhood}, ${far(Math.hypot(l.x - o.at.x, l.z - o.at.z))} away. Show on the map` }, { ...pic("homes"), text: `${l.sqft.toLocaleString("en-US")} square feet`, sub: (l.traits || []).join(", ") }];
  if (rent) rows.push({ ...pic("money"), text: "Now: first month and deposit", value: money(R, first), tone: have < first ? "bad" : "" });
  else rows.push({ ...pic("money"), text: "With a loan: now", value: money(R, T.upfront), tone: have < T.upfront ? "bad" : "" }, { ...pic("clock"), text: "and then", value: `${money(R, T.monthly)} a month` });
  rows.push({ ...pic("money"), text: "On your Kerbcard", value: money(R, have) }, { note: true, text: "You live there from the moment you sign. Your things come with you." });
  const key = encodeURIComponent(l.home);
  return { title: "Homes", card: { small: homeName(l), big: `${money(R, l.price)}${rent ? " a month" : ""}`, sub: rent ? "To rent" : "To buy", tint: pic("homes").tint, icon: "homes" }, rows,
    buttons: rent ? [{ id: `sure|rent|${key}`, word: have >= first ? "Rent this home" : `You need ${money(R, first)}`, primary: true, off: have < first }]
      : [{ id: `sure|loan|${key}`, word: have >= T.upfront ? `Buy with a loan: ${money(R, T.upfront)} now` : `You need ${money(R, T.upfront)} for a loan`, primary: true, off: have < T.upfront }, { id: `sure|outright|${key}`, word: `Pay it all: ${money(R, l.price + T.closing)}`, off: have < l.price + T.closing }] };
}

// ---- cars -------------------------------------------------------------------------------------------

//: What a car costs (``model``: one of the table, "sedan.civic"): {price, tax, fees, total} (world.mjs cmd_buy_vehicle).
export function carCost(o, model, years = 0) {
  const spec = o.R.vehicles.cars[model]; if (!spec || spec.sold === false) return null;
  let share = 1; for (const [age, k] of o.R.vehicles.used_share_by_age) if (years >= age) share = k;
  const price = Math.round(spec.price * share), tax = salesTax(o.R, o.chain || ["city:san-francisco"], price, "taxable", o.world?.laws || {}), fees = vehicleFees(o.R, price).total;
  return { spec, price, tax, fees, total: price + tax + fees };
}
function carsPage(s, o) {
  const used = s.kind === "used", years = used ? USED_YEARS : 0, list = forSale(o.R).map((c) => ({ m: c.id, c: carCost(o, c.id, years) }));
  return { title: "Cars", chips: [{ id: "kind|new", word: "New", on: !used }, { id: "kind|used", word: "Used", on: used }],
    rows: [{ note: true, text: used ? `${USED_YEARS} years old, and cheaper. It is brought to the kerb near you.` : "It is brought to the kerb near you." }, ...list.map(({ m, c }) => ({ id: link("shop", { car: m, kind: used ? "used" : "new" }), ...pic("cars"), text: c.spec.name, sub: `${topMph(c.spec)} mph, ${c.spec.look}`, value: money(o.R, c.price) }))] };
}
function carPage(s, o) {
  const years = s.kind === "used" ? USED_YEARS : 0, c = carCost(o, s.car, years); if (!c) return null;
  const plan = planOf(o, c.total);
  return { title: "Cars", card: { small: `${c.spec.name}${years ? `, ${years} years old` : ", new"}`, big: money(o.R, c.price), sub: `${money(o.R, c.total)} with tax and plates`, tint: pic("cars").tint, icon: "cars" },
    rows: [{ ...pic("person"), text: plural(c.spec.seats, "seat") }, { ...pic("cars"), text: c.spec.fuel === "electric" ? "Electric" : `Runs on ${c.spec.fuel}` }, ...figures(c.spec).map(([text, value]) => ({ text, value })), { ...pic("place"), text: "Stands at the kerb near you", sub: "Go to it and press Enter to drive. It shows on Maps as your car." }, payRow(o, plan)],
    buttons: [{ id: `sure|car|${s.car}|${years}`, word: buyWord(o, plan), primary: true, off: !plan.enough }] };
}
