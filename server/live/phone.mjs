// The player's phone in Unreal (docs/167-unreal-systems.md): the page's phone (docs/city/phone.mjs), its
// home screen of six apps, each read from the same streets and the same world, sent as what is on the
// screen for Unreal to draw and what can be pressed on it.
//
//   phoneOf(screen, {R, world, player, streets, lines, at, home, shops, now, clock, status, volume, chain}) ->
//     {page, title, time, date, back, card, chips, rows, buttons, apps, map}
//
//   rows     [{text, sub, value, tone, strong, me, head, id, icon}]   a row with an ``id`` can be pressed; ``icon``: whose
//            message it is (car, bag, work, law, cab, home, or two letters)
//   chips    [{id, word, on}];  buttons [{id, word, primary, off}];  apps [{id, name, badge}]
//   card     {small, big, sub}: the figure an app opens with
//   map      {reach, lines: [[ax, az, bx, bz, main], ...], pins: [{x, z, name, kind, id}], route: [[x, z], ...]}
//
// What is pressed comes back as its id (press): ``app|shop``, ``home``, ``back``, ``shut``, ``open|<item>``,
// ``buy|<item>``, ``pay|<bill>``, ``thread|<id>``, ``to|<pin>`` ... and a message's own answers
// (``text|<thread>|<word>``, ``choice|<thread>|<message>|<choice>``: play.mjs pick).
import { itemTax } from "../../docs/city/core.mjs";
import { assetBook } from "../../docs/city/phone/assets-book.mjs";
import { billsSummary, dayOf, debtSummary, monthSummary, netWorth } from "../../docs/city/phone/figures.mjs";
import { minutesText, routeOptions } from "../../docs/city/phone/routes.mjs";
import { entryOf, payPlan, purseOf } from "../../docs/city/wallet.mjs";
import { iconOf } from "./play-talk.mjs";

export const APPS = [["messages", "Messages"], ["maps", "Maps"], ["shop", "Shop"], ["finances", "Finances"], ["settings", "Settings"]];
//: How far the map reaches from you (m): nearer, as it opens, further.
export const REACHES = [130, 260, 520, 1000];
export const MAP_REACH_M = REACHES[1];
const MINOR = new Set(["residential", "service", "shared", "alley"]);
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

//: The streets driven on near (x, z), each piece once: runs that go straight on are one piece (the
//: streets' points are a few metres apart: a wide map was five thousand of them).
export function streetLines(streets, x, z, reach = MAP_REACH_M) {
  const segs = [], at = new Map(), N = streets?.nodes || [], E = streets?.edges || [];
  for (let a = 0; a < N.length; a += 1) {
    const p = N[a];
    if (Math.abs(p.x - x) > reach + 120 || Math.abs(p.z - z) > reach + 120) continue;
    for (const e of E[a] || []) {
      const b = e.to, q = N[b];
      if (!e.drive || !q || (b < a && (E[b] || []).some((r) => r.to === a && r.drive))) continue;
      if (Math.max(p.x, q.x) < x - reach || Math.min(p.x, q.x) > x + reach || Math.max(p.z, q.z) < z - reach || Math.min(p.z, q.z) > z + reach) continue;
      const s = { a, b, main: MINOR.has(e.cls) ? 0 : 1, done: false };
      segs.push(s);
      for (const k of [a, b]) { if (!at.has(k)) at.set(k, []); at.get(k).push(s); }
    }
  }
  //: On from ``end`` of a run that began at ``from``: as far as one street goes on within 3 degrees.
  const on = (s, from, end) => {
    const dx = N[end].x - N[from].x, dz = N[end].z - N[from].z, L = Math.hypot(dx, dz) || 1;
    for (;;) {
      const next = at.get(end).length === 2 ? at.get(end).find((q) => !q.done) : null;
      if (!next || next.main !== s.main) return end;
      const far = next.a === end ? next.b : next.a, ex = N[far].x - N[end].x, ez = N[far].z - N[end].z;
      if ((dx * ex + dz * ez) / (L * (Math.hypot(ex, ez) || 1)) < 0.9986) return end;
      next.done = true; end = far;
    }
  };
  const out = [], r = (v) => Math.round(v * 10) / 10;
  for (const s of segs) {
    if (s.done) continue;
    s.done = true;
    const b = on(s, s.a, s.b), a = on(s, b, s.a);
    out.push([r(N[a].x), r(N[a].z), r(N[b].x), r(N[b].z), s.main]);
  }
  return out;
}

//: What there is to do, most pressing first: [{text, sub, x, z}].
export function todoOf({ R, world, player: p, now, toXZ = () => ({}), resting = false }) {
  const out = [];
  if (!p) return out;
  const when = (at) => { const d = Math.ceil((at - now) / 86_400_000); return d <= 0 ? "today" : d === 1 ? "by tomorrow" : `within ${d} days`; };
  for (const c of world?.cases?.values?.() || []) {
    if (c.pid !== p.id || c.closed) continue;
    const what = String(c.charge || "a case").replace(/_/g, " ");
    out.push(c.court ? { text: `${now >= c.court ? "Court today" : "Court"}: ${what}`, sub: c.lawyer ? `With ${c.lawyer.name}` : "No lawyer" } : { text: `Fined: ${what}`, sub: "Pay it, or take it to court" });
  }
  const l = p.lease, bill = l?.bill && world?.billing?.bills?.get(l.bill);
  if (bill?.status === "open") out.push({ text: `Pay the rent: ${R.fmt(bill.owed)}`, sub: l.warned ? `Notice to leave, ${when(l.evict_at)}` : `Due ${when(l.deadline)}` });
  const owed = world?.billing?.owed?.(p.account) || 0;
  if (owed > (bill?.status === "open" ? bill.owed : 0)) out.push({ text: `Pay what you owe: ${R.fmt(owed)}`, sub: "At a bank or a cash machine" });
  for (const d of world?.tradeTodo?.(p.id) || []) out.push({ text: d.text, sub: d.sub, ...toXZ(d.lon, d.lat) });
  if (p.task) out.push({ text: p.task.title, sub: p.task.steps?.[p.task.stage ?? 0] || "", x: p.task.x, z: p.task.z });
  if (p.delivery) out.push({ text: p.delivery.stage === "pickup" ? `Pick up at ${p.delivery.from?.name || "the shop"}` : `Deliver to ${p.delivery.to?.name || "the address"}`, sub: R.fmt(p.delivery.pay || 0), x: (p.delivery.stage === "pickup" ? p.delivery.from : p.delivery.to)?.x, z: (p.delivery.stage === "pickup" ? p.delivery.from : p.delivery.to)?.z });
  if (p.errand) out.push({ text: `Errand for ${p.errand.to?.who || "a neighbour"}`, sub: p.errand.to?.name || "", x: p.errand.to?.x, z: p.errand.to?.z });
  if (p.job) out.push({ text: p.clocked ? `At work: ${p.job.title}` : `Work: ${p.job.title}`, sub: `${p.job.place?.name || "your workplace"}, ${R.fmt(p.job.pay || 0)} an hour`, x: p.job.place?.x, z: p.job.place?.z });
  else out.push({ text: "Find a job", sub: "Ask at a counter, or look on the web app" });
  if ((p.vitals?.health ?? 100) < 40) out.push({ text: "You are hurt", sub: "Rest, or see a doctor" });
  if ((p.vitals?.stamina ?? 100) < (R.vitals?.stamina?.low ?? 25)) out.push({ text: "You are tired", sub: resting ? "Lie down here, or eat and drink" : "Eat, drink, or rest at home", ...(resting ? { press: "rest", value: "Lie down" } : {}) });
  return out;
}

//: Your conversations: the one with something to answer first, then the newest. ``open``: the one being
//: read (by its id), or null for the list of them.
export function messagesOf({ world, player: p }, open = null) {
  if (!p || !world?.inbox) return { rows: [], buttons: [], thread: null, unread: 0, name: null };
  const box = world.inbox(p.id), all = [...box.tabs.npc, ...box.tabs.players, ...box.tabs.system].sort((a, b) => b.last - a.last), unread = box.unread.players + box.unread.npc + box.unread.system;
  const wordsOf = (t) => {
    if (t.data?.hints?.length) return t.data.hints.slice(0, 6).map((h) => ({ id: `text|${t.id}|${h.id}`, word: h.word }));
    const m = [...t.msgs].reverse().find((x) => x.choices && !(p.id in (x.answered || {})) && !x.expired);
    return m ? m.choices.filter((c) => !c.only || c.only === p.id).slice(0, 6).map((c) => ({ id: `choice|${t.id}|${m.id}|${c.id}`, word: c.label })) : [];
  };
  const t = open && all.find((q) => q.id === open);
  if (t) return { rows: t.msgs.slice(-14).map((m) => ({ text: clip(m.text, 400), me: m.from === p.id })), buttons: wordsOf(t), thread: t.id, unread, name: t.name || "Message" };
  const waits = (q) => (wordsOf(q).length ? 1 : 0);
  return { rows: all.sort((a, b) => waits(b) - waits(a) || b.last - a.last).slice(0, 40).map((q) => ({ id: `thread|${q.id}`, icon: iconOf(q), text: q.name || "Message", sub: clip(q.preview, 90), strong: q.unread > 0, value: waits(q) ? "Answer" : q.unread ? String(q.unread) : "" })), buttons: [], thread: null, unread, name: null };
}

// ---- the shop ------------------------------------------------------------------------------------
const CATEGORIES = [["all", "All"], ["food", "Food"], ["health", "Health"], ["tools", "Tools"], ["materials", "Building"], ["clothes", "Clothes"], ["everyday", "Everyday"]];
const categoryOf = (it) => (it.wear ? "clothes" : it.tool || it.strike ? "tools" : it.material ? "materials" : it.use && (it.use.health || 0) > (it.use.stamina || 0) ? "health" : it.kind === "prepared_food" || it.kind === "groceries" || it.use?.stamina ? "food" : "everyday");
//: What the city's shops sell, as it is sent to you: [{id, it, price, cat, from}] (view.mjs onlineWares).
export function waresOf(R) {
  const S = R.online_store, seen = new Map();
  for (const [kind, st] of Object.entries(R.stores?.kinds || {})) {
    if (kind === "basis" || !st.items) continue;
    for (const id of st.items) {
      const it = R.items[id];
      if (!it || it.service || it.parcel || (S.exclude_needs || []).includes(it.needs)) continue;
      if (!seen.has(id)) seen.set(id, { id, it, cat: categoryOf(it), price: Math.round(it.price * S.markup * 100) / 100, from: [] });
      seen.get(id).from.push(st.name);
    }
  }
  return [...seen.values()].sort((a, b) => a.it.name.localeCompare(b.it.name));
}
const useLine = (it) => Object.entries(it.use || {}).filter(([k]) => ["health", "stamina", "strength"].includes(k)).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${k}`).join(", ");
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const when = (at, now) => { const d = Math.ceil((at - now) / 86_400_000); return d < 0 ? "overdue" : d === 0 ? "due today" : d === 1 ? "due tomorrow" : `due in ${d} days`; };

//: What you own that is worth something, and the rest of your bag.
function bookOf(o) {
  const st = o.status?.();
  if (!st || !o.player) return [];
  try { return assetBook(o.R, st, { chain: o.chain, year: new Date(o.now).getUTCFullYear(), laws: o.world?.laws || {}, now: o.now }); } catch { return []; /* (nothing of value yet) */ }
}
const bagOf = (o, book) => Object.entries(o.player?.inventory || {}).filter(([id, n]) => n > 0 && o.R.items[id] && !book.some((a) => a.sku === id)).map(([id, n]) => ({ text: `${n > 1 ? `${n} x ` : ""}${o.R.items[id].name}`, sub: useLine(o.R.items[id]), worth: o.R.items[id].price * n }));

const SCREENS = {
  home(s, o) {
    const m = messagesOf(o), todo = todoOf(o), w = o.world, p = o.player, purse = p && w ? purseOf(w.ledger, p.account) : null;
    return { title: "", big: true, rows: [...(purse ? [{ id: "app|finances", text: o.R.fmt(purse.card), sub: "Kerbcard", value: `${o.R.fmt(purse.cash)} cash` }] : []), ...(todo.length ? [{ id: "todo", text: todo[0].text, sub: todo[0].sub, value: todo.length > 1 ? `${todo.length - 1} more` : "" }] : [])],
      apps: APPS.map(([id, name]) => ({ id: `app|${id}`, name, badge: id === "messages" ? m.unread : 0 })) };
  },
  todo(s, o) { return { title: "To do", back: true, rows: todoOf(o).map(({ text, sub, x, z, press: does, value }, i) => ({ text, sub, ...(does ? { id: does, value } : {}), ...(Number.isFinite(x) && Number.isFinite(z) ? { id: `todo|${i}`, value: "Map" } : {}) })) }; },
  messages(s, o) {
    const m = messagesOf(o, s.thread);
    return { title: m.name || "Messages", back: true, thread: m.thread, chat: Boolean(m.thread), rows: m.rows.length ? m.rows : [{ text: "No messages yet" }], buttons: m.buttons };
  },
  maps(s, o) {
    const reach = REACHES[s.zoom ?? 1], pins = pinsOf(o), to = s.to && pins.find((p) => p.id === s.to.id) ? s.to : s.to || null, rows = [], away = (p) => Math.hypot(p.x - o.at.x, p.z - o.at.z), far = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
    let route = [];
    if (to) {
      const ways = o.routes ? o.routes(to) : [];
      route = (ways.find((w) => w.mode === "walk") || ways[0])?.pts || [];
      rows.push({ text: to.name, sub: `${far(away(to))} away`, strong: true });
      const word = { walk: "Walk", bike: "Bicycle", bus: "Bus", drive: "Drive", taxi: "Taxi" };
      for (const w of ways) rows.push({ text: word[w.mode] || w.mode, sub: w.metres ? far(w.metres) : "", value: minutesText(w.seconds) });
    } else for (const p of pins.sort((a, b) => away(a) - away(b)).slice(0, 14)) rows.push({ id: `to|${p.id}`, text: p.name, sub: p.kind === "home" ? "Where you live" : p.kind === "todo" ? "To do" : "Shop", value: far(away(p)) });
    return { title: to ? "The way there" : "Maps", back: true, chips: [{ id: "zoom|-1", word: "Nearer" }, { id: "zoom|1", word: "Further" }, ...(to ? [{ id: "to|", word: "Clear" }] : [])], rows,
      map: { reach, lines: streetLines(o.streets, o.at.x, o.at.z, reach), pins: to && !pins.some((p) => p.id === to.id) ? [...pins, to] : pins, route: route.map((q) => (Array.isArray(q) ? q : [q.x, q.z])) } };
  },
  shop(s, o) {
    const { R, world: w, player: p } = o, all = o.wares ?? waresOf(R);
    const x = s.item && all.find((q) => q.id === s.item);
    if (x) {
      const tax = itemTax(R, o.chain || ["city:san-francisco"], x.it, x.price, w?.laws) || 0, pay = p && w ? payPlan(R, purseOf(w.ledger, p.account), x.price + tax) : { enough: false, total: x.price + tax };
      return { title: "Shop", back: true, card: { small: x.it.name, big: R.fmt(x.price), sub: tax ? `+ ${R.fmt(tax)} sales tax` : "" },
        rows: [...(useLine(x.it) ? [{ text: "Gives you", value: useLine(x.it) }] : []), ...(x.it.kg ? [{ text: "Weight", value: `${x.it.kg} kg` }] : []), { text: "In the shops", sub: x.from.slice(0, 3).join(", "), value: R.fmt(x.it.price) }, { text: "You have", value: String(p?.inventory?.[x.id] || 0) }],
        buttons: [{ id: `buy|${x.id}`, word: pay.enough ? `Buy for ${R.fmt(pay.total)}` : `Not enough for ${R.fmt(x.price + tax)}`, primary: true, off: !pay.enough }] };
    }
    const cat = s.cat || "all";
    return { title: "Shop", back: true, chips: CATEGORIES.map(([id, word]) => ({ id: `cat|${id}`, word, on: id === cat })), rows: all.filter((q) => cat === "all" || q.cat === cat).map((q) => ({ id: `open|${q.id}`, text: q.it.name, sub: useLine(q.it) || q.from[0] || "", value: R.fmt(q.price) })) };
  },
  finances(s, o) {
    const { R, world: w, player: p, now } = o;
    if (!p || !w) return { title: "Finances", back: true, rows: [{ text: "Setting up your place in the city" }] };
    const purse = purseOf(w.ledger, p.account), rep = w.creditReport ? w.creditReport(p.id) : null, st = o.status?.() || {}, worth = netWorth(R, { balance: purse.card, cash: purse.cash, ...st }, p.loans), debt = debtSummary(rep, st.businesses || []), bills = billsSummary(w.billing.open(p.account), now), rows = [];
    rows.push({ text: "Cash on you", value: R.fmt(purse.cash) }, { text: "Net worth", value: R.fmt(worth.net), tone: worth.net < 0 ? "bad" : "good" });
    if (rep) rows.push({ text: "Credit score", sub: rep.band || "", value: String(rep.score), tone: rep.score >= 700 ? "good" : rep.score < 580 ? "bad" : "" });
    const book = bookOf(o), bag = bagOf(o, book);
    rows.push({ head: true, text: "Home and work" }, { text: "Home", sub: o.address || "", value: p.lease ? "Rented" : p.home ? "Yours" : "None" }, { text: p.job ? p.job.title : "No job yet", sub: p.job ? p.job.place?.name || "" : "Ask at a counter in any shop", value: p.job ? `${R.fmt(p.job.pay || 0)} an hour` : "" });
    rows.push({ head: true, text: "What you own" }, ...book.slice(0, 4).map((a) => ({ text: a.name, sub: a.under || "", value: R.fmt(a.value) })));
    if (bag.length || book.length > 4) rows.push({ id: "own", text: book.length ? "All of it" : "In your bag", sub: `${book.length + bag.length} thing${book.length + bag.length === 1 ? "" : "s"}`, value: R.fmt(book.reduce((t, a) => t + a.value, 0) + bag.reduce((t, b) => t + b.worth, 0)) });
    else if (!book.length) rows.push({ text: "Nothing of your own yet", sub: "The Shop app brings things to you" });
    rows.push({ head: true, text: "Bills and fines" });
    for (const g of bills.groups) for (const b of g.items) rows.push({ id: `pay|${b.id}`, text: cap(b.what), sub: `${b.due !== null ? cap(when(b.due, now)) : "Due now"}. Press to pay`, value: R.fmt(b.owed), tone: b.overdue ? "bad" : "" });
    if (!bills.groups.length) rows.push({ text: "Nothing to pay" });
    if (debt.loans.length) rows.push({ head: true, text: "Loans" });
    for (const l of debt.loans) rows.push({ ...(l.kind === "loan" ? { id: `repay|${l.id}` } : {}), text: l.name, sub: `${l.monthly ? `${R.fmt(l.monthly)} a month` : ""}${l.kind === "loan" ? ". Press to pay it off" : ""}`, value: R.fmt(l.owed) });
    const m = monthSummary(p.money_days || [], dayOf(now), 30);
    rows.push({ head: true, text: "The past month" }, { text: "Money in", value: R.fmt(m.totalIn), tone: m.totalIn ? "good" : "" }, { text: "Money out", value: R.fmt(m.totalOut), tone: m.totalOut ? "bad" : "" });
    const J = w.ledger.journal || [], late = [];
    for (let i = J.length - 1; i >= 0 && late.length < 12; i -= 1) { const e = entryOf(J[i], p.account); if (e) late.push({ text: cap(String(J[i].memo || J[i].kind).replace(/^(mint|burn|bill):/, "").replace(/_/g, " ")).slice(0, 60), value: `${e.amount >= 0 ? "+" : "-"}${R.fmt(Math.abs(e.amount))}`, tone: e.amount > 0 ? "good" : "" }); }
    if (late.length) rows.push({ head: true, text: "Lately" }, ...late);
    return { title: "Finances", back: true, card: { small: "Kerbcard balance", big: R.fmt(purse.card), sub: p.name || "" }, rows };
  },
  //: All you own, what it is worth, and what is in your bag: out of Finances.
  own(s, o) {
    const book = bookOf(o), bag = bagOf(o, book), rows = [];
    for (const a of book) rows.push({ text: a.name, sub: a.under || "", value: o.R.fmt(a.value) });
    if (bag.length) rows.push({ head: true, text: "In your bag" }, ...bag.map(({ text, sub, worth }) => ({ text, sub, value: o.R.fmt(worth) })));
    return { title: "What you own", back: true, rows: rows.length ? rows : [{ text: "Nothing of your own yet", sub: "The Shop app brings things to you" }] };
  },
  settings(s, o) {
    return { title: "Settings", back: true, rows: [{ head: true, text: "Sound" }, { text: "Volume", value: `${o.volume ?? 8} of 10` }, { id: "volume|1", text: "Louder" }, { id: "volume|-1", text: "Quieter" },
      { head: true, text: "Controls" }, ...[["W A S D", "Walk the way you look"], ["Arrow keys", "Walk and steer"], ["Shift", "Run"], ["Space", "Jump"], ["Esc", "The mouse pointer, and back"], ["T", "This phone"], ["F", "Through your eyes, or from behind"], ["Enter", "Doors, cars and buses"], ["1 to 6", "Say what is offered"], ["X", "Hit"], ["/", "All the controls"]].map(([value, text]) => ({ text, value })),
      { head: true, text: "You" }, { text: "Name", value: o.player?.name || "" }, ...(o.player?.vitals ? ["health", "stamina", "strength"].filter((k) => Number.isFinite(o.player.vitals[k])).map((k) => ({ text: cap(k), value: `${Math.round(o.player.vitals[k])}` })) : []), { text: "The city's time", value: o.clock?.time || "" }] };
  },
};

//: The places worth a pin: home, what there is to do, the shops near.
//: A building known only by its address: the map's "2106;2108;2110 Chestnut Street" is 2106–2110.
export const numbers = (name) => String(name).replace(/\b(\d+[a-z]?)(?:\s*;\s*\d+[a-z]?)*\s*;\s*(\d+[a-z]?)\b/gi, "$1–$2");
function pinsOf(o) {
  const pins = [];
  if (o.home) pins.push({ id: "home", x: o.home.x, z: o.home.z, name: "Home", kind: "home" });
  todoOf(o).forEach((t, i) => { if (Number.isFinite(t.x) && Number.isFinite(t.z)) pins.push({ id: `todo${i}`, x: t.x, z: t.z, name: clip(t.text, 28), kind: "todo" }); });
  for (const s of (o.shops || []).slice(0, 12)) if (Number.isFinite(s.x) && s.name) pins.push({ id: `shop${s.id}`, x: s.x, z: s.z, name: clip(numbers(s.name), 24), kind: "shop" });
  return pins;
}

//: The ways to a place from where you are, as the page's Maps has them.
export function routesTo(o, to) {
  try { return routeOptions(o.R, o.streets, o.lines || [], { x: o.at.x, z: o.at.z }, to, Math.floor(o.now / 1000), {}); } catch { return []; }
}

//: What is on the phone's screen: ``s`` {app, thread, item, cat, zoom, to}.
export function phoneOf(s, o) {
  const made = (SCREENS[s.app] || SCREENS.home)(s, o);
  return { page: s.app, time: o.clock?.time || "", date: o.clock?.date || "", back: false, card: null, chips: [], rows: [], buttons: [], apps: [], map: null, ...made };
}

//: What a press does to the screen: the next ``s``, or null when it puts the phone away. A press that
//: is a command to the city is {send: [command, args], said}: play.mjs sends it.
export function press(s, id, o) {
  const [what, ...rest] = id.split("|"), arg = rest.join("|"), to = (more) => ({ s: { ...s, ...more } });
  switch (what) {
    case "shut": return { s: null };
    case "home": return s.app === "home" ? { s: null } : { s: { app: "home", zoom: s.zoom, to: s.to } };
    case "back": return s.thread ? to({ thread: null }) : s.item ? to({ item: null }) : s.app === "maps" && s.to ? to({ to: null }) : s.app === "own" ? to({ app: "finances" }) : { s: { app: "home", zoom: s.zoom, to: s.to } };
    case "app": return APPS.some(([k]) => k === arg) ? { s: { app: arg, zoom: s.zoom, to: s.to } } : null;
    case "todo": { if (!arg) return { s: { app: "todo", zoom: s.zoom, to: s.to } }; const t = todoOf(o)[Number(arg)]; return t && Number.isFinite(t.x) ? { s: { app: "maps", zoom: 2, to: { id: `todo${arg}`, x: t.x, z: t.z, name: clip(t.text, 28), kind: "todo" } } } : null; }
    case "own": return to({ app: "own" });
    case "thread": return to({ thread: arg });
    case "zoom": return to({ zoom: Math.min(REACHES.length - 1, Math.max(0, (s.zoom ?? 1) + Math.sign(Number(arg)))) });
    case "to": return to({ to: arg ? pinsOf(o).find((p) => p.id === arg) || null : null });
    case "cat": return to({ cat: arg, item: null });
    case "open": return to({ item: arg });
    case "buy": return { s, send: ["buy_online", { item: arg }], said: `Bought: ${o.R.items[arg]?.name || arg}. It is in your bag.` };
    case "pay": return { s, send: ["pay_bill", { bill: arg }], said: "Paid from your Kerbcard." };
    case "repay": return { s, send: ["repay_loan", { loan: arg }], said: "Paid off." };
    // (At home only, where your bed is; walking on gets you up: world.mjs cmd_rest, cmd_exert.)
    case "rest": return o.resting ? { s, send: ["rest", { on: true, bed: { home: true } }], said: "Lying down: stamina comes back. Walk on to get up." } : null;
    case "volume": return { s, volume: Math.sign(Number(arg)) };
    default: return null;
  }
}

//: The phone taken out at a page, for what is said and offered elsewhere: ``openPhone(play, {app, ...where})``.
//:   {app: "maps", to: {x, z, name}}   the way to a place;   {app: "jobs", place}   who takes people on (there);
//:   {app: "legal", case}   a case;   {app: "shop", cat | item};   {app: "messages", thread};   {app: "money"}
export function openPhone(play, { app = "home", ...where } = {}) {
  const known = SCREENS[app] ? app : "home";
  const to = where.to && Number.isFinite(where.to.x) ? { id: `at${Math.round(where.to.x)}_${Math.round(where.to.z)}`, kind: "place", name: "The place", ...where.to } : play.screen?.to ?? play.goal ?? null;
  play.screen = { zoom: play.screen?.zoom, ...where, app: known, to };
  play.phoneAt = -Infinity; play.readPhone();
  return { ok: true, page: known };
}
