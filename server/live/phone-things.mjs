// The phone's Home & things, Money and Help in Unreal: your home and its rent, your cars and where they stand, all you
// own and your bag (docs/city/phone/app-assets.mjs); your money, bills and loans (app-finances.mjs); how to
// do the common things, the sound and the keys.
import { placeOf } from "../../docs/city/clothes.mjs";
import { PLACES, isReal, placesOf, pocketsOf } from "../../docs/city/eight.mjs";
import { yourHomes } from "../../docs/city/homes.mjs";
import { assetBook } from "../../docs/city/phone/assets-book.mjs";
import { billsSummary, dayOf, debtSummary, monthSummary, netWorth } from "../../docs/city/phone/figures.mjs";
import { entryOf, purseOf } from "../../docs/city/wallet.mjs";
import { keyGroups } from "./keys.mjs";
import { carsOf } from "./phone-maps.mjs";
import { away, cap, clip, far, link, money, pic, plural, when } from "./phone-parts.mjs";
import { useLine } from "./phone-shop.mjs";
import { iconFor, inHand } from "./vault.mjs";

const SETTING = { title: "", rows: [{ text: "Setting up your place in the city", sub: "A moment more." }] };
//: What you own that is worth something, and the rest of your bag.
export function bookOf(o) {
  const st = o.status?.();
  if (!st || !o.player) return [];
  try { return assetBook(o.R, st, { chain: o.chain, year: new Date(o.now).getUTCFullYear(), laws: o.world?.laws || {}, now: o.now }); } catch { return []; /* (nothing of value yet) */ }
}
//: What is on you and has no place in your inventory: food, clothes, medicine, materials.
const bagOf = (o) => Object.entries(pocketsOf(o.R, o.player || {})).map(([id, n]) => ({ id, n, it: o.R.items[id] })).sort((a, b) => a.it.name.localeCompare(b.it.name));
//: Your inventory, and your home changed whenever you like: the two at the head of the app (the owner, 2 January 2027).
function inventoryRow(o) { const q = placesOf(o.R, o.player).places.filter(Boolean); return { id: "inventory", ...pic("bag"), text: "Open your inventory", sub: q.length ? "Rearrange it, or take something in your hand" : "Empty. Tools and other real things go here", value: `${q.length} of ${PLACES}` }; }
function editRow(o) {
  const E = o.play?.homeEdit; if (!o.home || !E) return null; E.plan?.(o.home.building);
  if (E.without === String(o.home.building)) return { ...pic("home"), text: "Edit your home", sub: "This home cannot be changed" };
  return E.near() ? { id: "furnish", ...pic("home"), text: "Edit your home", sub: "Move the furniture, take it out, choose other pieces" } : { id: "to|home", ...pic("home"), text: "Edit your home", sub: "Go home first. Press for the way", value: far(away(o, o.home)) };
}
//: The code for any home (the owner, 2 January 2027): there only while you are in one that is not yours, or at its door.
function anyRow(o) { const E = o.play?.homeEdit, h = E?.other?.(); return h ? { id: "furnish|any", ...pic("home"), text: "Edit this home", sub: "Cheat: it is not yours, but you can change it" } : null; }
export const homesOf = (o) => { try { return o.player && o.world?.registry ? yourHomes(o.R, o.world, o.player, o.now) : []; } catch { return []; } };

export function thingsPage(s, o) {
  if (!o.player || !o.world) return { ...SETTING, title: "Home & things" };
  if (s.home) return homePage(s, o);
  if (s.car) return carPage(s, o);
  if (s.item) return itemPage(s, o);
  const { R } = o, homes = homesOf(o), cars = carsOf(o), book = bookOf(o), bag = bagOf(o), edit = editRow(o), any = anyRow(o), rows = [inventoryRow(o), ...(edit ? [edit] : []), ...(any ? [any] : [])];
  rows.push({ head: true, text: "Your home" });
  for (const h of homes) rows.push({ id: link("things", { home: h.id }), ...pic("home"), text: h.title, sub: h.sub.split(" · ").slice(0, 2).join(". "), ...(h.warn ? { tone: "bad" } : {}), value: h.here && o.home ? far(away(o, o.home)) : "" });
  if (!homes.length) rows.push({ id: link("shop", { cat: "homes" }), ...pic("home"), text: "You have no home", sub: "Find one to rent or buy" });
  rows.push({ head: true, text: "Your cars" });
  for (const c of cars) rows.push({ id: link("things", { car: c.id }), ...pic("car"), text: c.name, sub: c.plate, value: Number.isFinite(c.x) ? far(away(o, c)) : "" });
  if (!cars.length) rows.push({ id: link("shop", { cat: "cars" }), ...pic("car"), text: "No car yet", sub: "See what the cars cost" });
  const other = book.filter((a) => a.kind === "building" || a.kind === "business");
  if (other.length) rows.push({ head: true, text: "Also yours" }, ...other.map((a) => ({ ...(a.at ? { id: `to|at:${Math.round(a.at.x)}:${Math.round(a.at.z)}:${clip(a.name, 30)}` } : {}), ...pic("work"), text: a.name, sub: a.under || "", value: money(R, a.value) })));
  rows.push({ head: true, text: `In your pockets${bag.length ? `: ${plural(bag.reduce((t, b) => t + b.n, 0), "thing")}` : ""}` }, ...(bag.length ? bag.slice(0, 40).map(({ id, n, it }) => ({ id: link("things", { item: id }), ...pic(iconFor(it)), text: `${n > 1 ? `${n} x ` : ""}${it.name}`, sub: useLine(it), value: o.player.outfit?.[placeOf(id)]?.id === id ? "On" : "" })) : [{ id: link("shop"), ...pic("bag"), text: "Your pockets are empty", sub: "Food, medicine and clothes you buy are kept here" }]));
  return { title: "Home & things", rows };
}
function homePage(s, o) {
  const homes = homesOf(o), h = homes.find((q) => q.id === s.home) || homes.find((q) => q.here) || homes[0]; if (!h) return thingsPage({}, o);
  const stored = Object.entries(o.player.stored || {}).filter(([id, n]) => n > 0 && o.R.items[id]), rows = [{ id: "to|home", ...pic("maps"), text: "Show me the way home", value: o.home ? far(away(o, o.home)) : "" }];
  if (!h.here || !o.home) rows.shift();
  for (const line of h.sub.split(" · ")) rows.push({ ...pic(/rent|month|mortgage/i.test(line) ? "money" : "home"), text: line, ...(h.warn && /late|due/i.test(line) ? { tone: "bad" } : {}) });
  if (o.resting && h.here) rows.push({ id: "rest", ...pic("rest"), text: "Lie down and rest", sub: "Walk on to get up" });
  const edit = h.here && editRow(o); if (edit) rows.push(edit);
  // (A home the vault has found no wall in: it is opened from here.)
  if (h.here && o.play?.vault?.stood() === null && o.play.vault.atHome()) rows.push({ id: "vault", ...pic("key"), text: "Open your vault", sub: "All that you keep at home" });
  if (h.here) rows.push({ head: true, text: "In your vault" }, ...(stored.length ? stored.slice(0, 20).map(([id, n]) => ({ ...pic(iconFor(o.R.items[id])), text: `${n > 1 ? `${n} x ` : ""}${o.R.items[id].name}` })) : [{ text: "Nothing yet", sub: "Find its door in your home. What is in it is safe." }]));
  return { title: h.title, rows, buttons: h.acts.map((a) => ({ id: `${a.confirm ? "sure|" : ""}act|${encodeURIComponent(h.id)}|${a.cmd}`, word: a.label, primary: Boolean(a.primary) })) };
}
function carPage(s, o) {
  const c = carsOf(o).find((q) => q.id === s.car), a = c && bookOf(o).find((q) => q.id === c.id); if (!c) return { title: "Your car", rows: [{ text: "That car is not yours any more" }] };
  const rows = (a?.details || []).filter(([k]) => k !== "Where").map(([k, v]) => ({ ...pic(k === "Plate" ? "key" : k === "Fuel" ? "drive" : "car"), text: k, value: String(v ?? "") }));
  return { title: c.name, card: { small: "Worth now", big: money(o.R, a?.value ?? c.a.attrs?.value ?? 0), sub: c.a.custody === "impounded" ? "Taken by the city: pay its tickets to get it back" : Number.isFinite(c.x) ? `${far(away(o, c))} away` : "", tint: pic("car").tint, icon: "car" }, rows, buttons: Number.isFinite(c.x) ? [{ id: `to|car:${c.id}`, word: "Show me the way to it", primary: true }] : [] };
}
function itemPage(s, o) {
  const it = o.R.items[s.item], n = o.player.inventory?.[s.item] || 0, where = placeOf(s.item), on = Boolean(where) && o.player.outfit?.[where]?.id === s.item, real = isReal(o.R, s.item), title = real ? "Your inventory" : "Your pockets"; if (!it) return { title, rows: [{ text: "That is gone" }] };
  const buttons = [], sold = Object.values(o.R.stores.kinds).some((k) => k.items?.includes(s.item)) && !it.service && !it.parcel;
  if (n && real && placesOf(o.R, o.player).places.includes(s.item) && inHand(o.R, s.item)) buttons.push({ id: `hold|${s.item}`, word: o.player.hands === s.item ? "Put it back" : "Take it in your hand", primary: true });
  else if (n && where) buttons.push({ id: on ? `off|${where}` : `wear|${s.item}`, word: on ? "Take it off" : "Put it on", primary: true });
  else if (n && it.use) buttons.push({ id: `use|${s.item}`, word: it.use.stamina && !it.use.health ? "Eat or drink it" : "Use it", primary: true });
  if (sold) buttons.push({ id: link("shop", { item: s.item }), word: n ? "Buy another" : "Buy one" });
  return { title, card: { small: n ? `You have ${n}` : "You have none left", big: it.name, sub: useLine(it) || (it.tool ? "A tool" : ""), tint: pic(iconFor(it)).tint, icon: iconFor(it) }, rows: [...(it.kg ? [{ ...pic("bag"), text: "Weight", value: `${it.kg} kg` }] : []), { ...pic("money"), text: "New in the shops", value: money(o.R, it.price) }, ...(real ? [{ note: true, text: "It is in your inventory. Q takes out the next thing in it." }] : [])], buttons };
}

// ---- money ------------------------------------------------------------------------------------------

const billIcon = (o, b) => { const c = o.world?.billing?.bills?.get?.(b.id)?.case; return c ? "legal" : "bill"; };
export function moneyPage(s, o) {
  const { R, world: w, player: p, now } = o;
  if (!p || !w) return { ...SETTING, title: "Money" };
  const purse = purseOf(w.ledger, p.account), bills = billsSummary(w.billing.open(p.account), now), all = bills.groups.flatMap((g) => g.items);
  if (s.bill) {
    const b = all.find((q) => String(q.id) === String(s.bill)); if (!b) return { title: "Bill", rows: [{ ...pic("tick"), text: "That is paid", sub: "Nothing more to do." }] };
    const full = w.billing.bills?.get?.(b.id), c = full?.case, short = purse.card < b.owed;
    return { title: "Bill", card: { small: cap(b.what), big: money(R, b.owed), sub: b.due !== null ? cap(when(b.due, now)) : "Due now", tint: pic("bill").tint, icon: "bill" }, rows: [...(c ? [{ id: link("legal", { case: c }), ...pic("legal"), text: "Fight it, or hire a lawyer", sub: "It is a case: see Legal" }] : []), { ...pic("money"), text: "On your Kerbcard", value: money(R, purse.card), ...(short ? { tone: "bad" } : {}) }],
      buttons: [{ id: `pay|${b.id}`, word: short ? `You need ${money(R, b.owed)}` : `Pay ${money(R, b.owed)}`, primary: true, off: short }] };
  }
  const billRows = all.map((b) => ({ id: link("money", { bill: b.id }), ...pic(billIcon(o, b)), text: clip(cap(b.what), 60), sub: b.due !== null ? cap(when(b.due, now)) : "Due now", value: money(R, b.owed), tone: b.overdue ? "bad" : "" }));
  if (s.part === "bills") return { title: "Bills and fines", rows: billRows.length ? billRows : [{ ...pic("tick"), text: "Nothing to pay" }] };
  if (s.part === "lately") {
    const J = w.ledger.journal || [], late = [];
    for (let i = J.length - 1; i >= 0 && late.length < 30; i -= 1) { const e = entryOf(J[i], p.account); if (e) late.push({ text: cap(String(J[i].memo || J[i].kind).replace(/^(mint|burn|bill):/, "").replace(/_/g, " ")).slice(0, 60), value: `${e.amount >= 0 ? "+" : "-"}${money(R, Math.abs(e.amount))}`, tone: e.amount > 0 ? "good" : "" }); }
    return { title: "In and out", rows: late.length ? late : [{ text: "Nothing yet" }] };
  }
  const rep = w.creditReport ? w.creditReport(p.id) : null, st = o.status?.() || {}, worth = netWorth(R, { balance: purse.card, cash: purse.cash, ...st }, p.loans), debt = debtSummary(rep, st.businesses || []), m = monthSummary(p.money_days || [], dayOf(now), 30), rows = [];
  rows.push({ ...pic("money"), text: "Cash on you", value: money(R, purse.cash) }, { head: true, text: "Bills and fines" }, ...(billRows.length ? billRows.slice(0, 5) : [{ ...pic("tick"), text: "Nothing to pay" }]));
  if (billRows.length > 5) rows.push({ id: link("money", { part: "bills" }), text: `All ${billRows.length} bills`, more: true });
  if (debt.loans.length) rows.push({ head: true, text: "Loans" });
  for (const l of debt.loans) rows.push({ ...(l.kind === "loan" ? { id: `sure|repay|${encodeURIComponent(l.id)}` } : {}), ...pic("loan"), text: l.name, sub: `${l.monthly ? `${money(R, l.monthly)} a month` : ""}${l.kind === "loan" ? ". Press to pay it off" : ""}`, value: money(R, l.owed) });
  rows.push({ head: true, text: "How you make money" }, { id: link("jobs"), ...pic("jobs"), text: p.job ? p.job.title : "Find a job", sub: p.job ? `${money(R, p.job.pay || 0)} an hour` : "See who takes people on near you" });
  rows.push({ head: true, text: "The past month" }, { text: "Money in", value: money(R, m.totalIn), tone: m.totalIn ? "good" : "" }, { text: "Money out", value: money(R, m.totalOut), tone: m.totalOut ? "bad" : "" }, { text: "All you are worth", value: money(R, worth.net), tone: worth.net < 0 ? "bad" : "good" });
  if (rep) rows.push({ text: "Credit score", sub: rep.band || "", value: String(rep.score), tone: rep.score >= 700 ? "good" : rep.score < 580 ? "bad" : "" });
  rows.push({ id: link("money", { part: "lately" }), ...pic("clock"), text: "What came in and went out", sub: "The last thirty" });
  return { title: "Money", card: { small: "On your Kerbcard", big: money(R, purse.card), sub: p.name || "", icon: "money" }, rows };
}

// ---- help, sound, keys -------------------------------------------------------------------------------

export function helpPage(s, o) {
  // (The plugin's own list: keys.mjs.)
  if (s.keys) return { title: "Keys", rows: keyGroups().flatMap((g) => [{ head: true, text: g.when }, ...g.rows.map(({ key, does }) => ({ text: does, value: key }))]) };
  const p = o.player, vol = o.volume ?? 8;
  return { title: "Help & sound", chips: [{ id: "volume|-1", word: "Quieter", ...pic("sound") }, { id: "volume|1", word: "Louder", ...pic("sound") }],
    rows: [{ ...pic("sound"), text: "Volume", value: `${vol} of 10` }, { head: true, text: "How do I..." },
      { id: link("jobs"), ...pic("jobs"), text: "find work?" }, { id: link("shop", { cat: "food" }), ...pic("food"), text: "get food?" }, { id: "to|home", ...pic("home"), text: "find my home?" }, { id: link("things"), ...pic("bag"), text: "take out what I own?" }, { id: link("shop", { cat: "cars" }), ...pic("car"), text: "get a car?" }, { id: link("legal"), ...pic("legal"), text: "deal with a fine?" }, { id: link("tired"), ...pic("rest"), text: "get my strength back?" },
      { id: link("help", { keys: 1 }), ...pic("key"), text: "know the keys?" },
      { head: true, text: "You" }, { text: "Name", value: p?.name || "" }, { id: link("health"), ...pic("health"), text: "How you are", sub: "Health, stamina, energy and what you can do" }] };
}
