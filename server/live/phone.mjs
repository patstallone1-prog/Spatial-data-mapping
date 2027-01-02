// The player's phone in Unreal (docs/167-unreal-systems.md): the page's phone (docs/city/phone.mjs), its
// home screen of ten apps, each read from the same streets and the same world, sent as what is on the
// screen for Unreal to draw (KerbsidePhone.cpp) and what can be pressed on it.
//
//   phoneOf(screen, world) -> {page, key, depth, colour, title, time, date, back, chat, thread, card, search, chips, rows, buttons, apps, map}
//
//   key, depth   which page this is and how far in: another ``key`` slides in, from the right when it is deeper
//   rows     [{id, text, sub, value, tone, strong, me, head, note, more, pick, half, icon, tint}]   a row with an ``id`` can be
//            pressed, and is drawn so; one without is only read. ``head``: a heading; ``note``: a word of help; ``more``: a
//            link by itself; ``pick``: one of a few to choose; ``half``: two side by side
//   chips    [{id, word, on, icon, tint}];  buttons [{id, word, primary, off}];  apps [{id, name, badge, icon, tint}]
//   card     {small, big, sub, icon, tint}: what an app opens with
//            ``figure``: {axes: [{id, name, value, on}], most} a figure of so many axes; ``bar``: 0 to 1 under its words (phone-health.mjs)
//   search   {hint, text, on}: a line to type in; ``on`` while it is typed in
//   map      {reach, lines: [[ax, az, bx, bz, main], ...], pins: [{id, x, z, name, icon, tint}], route: [[x, z], ...]}
//
// What is pressed comes back as its id (press): ``app|shop``, ``home``, ``back``, ``go|<app>|<key>|<value>...``
// (phone-parts.mjs link), ``to|<spot>`` (phone-maps.mjs), ``buy|<item>``, ``pay|<bill>``, ``thread|<id>`` ... and a
// message's own answers (``text|<thread>|<word>``, ``choice|<thread>|<message>|<choice>``: play.mjs pick).
import { isReal, placesOf } from "../../docs/city/eight.mjs";
import { MOST } from "../../docs/city/three.mjs";
import { iconOf } from "./play-talk.mjs";
import { askForJob, casesOf, endWords, jobsNear, lawAct, lawWords, myJob } from "./phone-others.mjs";
import { TINT, clip, link, money, linked, pic } from "./phone-parts.mjs";
import { REACHES, mapsPage, spotAt, spotOf } from "./phone-maps.mjs";
import { PAGES_MOST, listingOf, shopPage } from "./phone-shop.mjs";
import { helpPage, homesOf, moneyPage, thingsPage } from "./phone-things.mjs";
import { healthPage } from "./phone-health.mjs";
import { jobsPage, legalPage, tiredPage, todoOf, todoPage } from "./phone-work.mjs";

export { MAP_REACH_M, REACHES, routesTo, streetLines } from "./phone-maps.mjs";
export { numbers } from "./phone-parts.mjs";
export { waresOf } from "./phone-shop.mjs";
export { todoOf } from "./phone-work.mjs";

export const APPS = [["messages", "Messages"], ["maps", "Maps"], ["jobs", "Jobs"], ["shop", "Shop"], ["things", "Home & things"], ["money", "Money"], ["legal", "Legal"], ["todo", "To do"], ["health", "Health"], ["help", "Help & sound"]];
//: What the others' pop-ups may call a page by.
const ALSO = { finances: "money", settings: "help", assets: "things", own: "things", store: "shop", map: "maps", job: "jobs", law: "legal", tasks: "todo", condition: "health", abilities: "health", skills: "health" };

//: Your conversations: the one with something to answer first, then the newest. ``open``: the one being
//: read (by its id), or null for the list of them.
export function messagesOf({ world, player: p }, open = null) {
  if (!p || !world?.inbox) return { rows: [], buttons: [], thread: null, unread: 0, name: null, waiting: null };
  const box = world.inbox(p.id), all = [...box.tabs.npc, ...box.tabs.players, ...box.tabs.system].sort((a, b) => b.last - a.last), unread = box.unread.players + box.unread.npc + box.unread.system;
  const wordsOf = (t) => {
    if (t.data?.hints?.length) return t.data.hints.slice(0, MOST).map((h) => ({ id: `text|${t.id}|${h.id}`, word: h.word }));
    const m = [...t.msgs].reverse().find((x) => (x.choices && !(p.id in (x.answered || {})) && !x.expired) || lawWords(world, p, x)?.length), law = m && lawWords(world, p, m);
    if (law?.length) return law;
    return m ? m.choices.filter((c) => !c.only || c.only === p.id).slice(0, MOST).map((c) => ({ id: `choice|${t.id}|${m.id}|${c.id}`, word: c.label })) : [];
  };
  const t = open && all.find((q) => q.id === open), waits = (q) => (wordsOf(q).length ? 1 : 0), first = all.find((q) => waits(q)), waiting = first ? { id: first.id, name: first.name || "a message", text: first.preview } : null;
  if (t) return { rows: t.msgs.slice(-14).map((m) => { const end = endWords(world, m); return { text: clip(m.text, 400) + (end ? `\n${end}. There is nothing left to do.` : ""), me: m.from === p.id }; }), buttons: wordsOf(t), thread: t.id, unread, name: t.name || "Message", waiting, kind: t.kind };
  const face = (q) => { const icon = iconOf(q); return { icon, tint: TINT[icon] || "#5b6472" }; };
  return { rows: all.sort((a, b) => waits(b) - waits(a) || b.last - a.last).slice(0, 40).map((q) => ({ id: `thread|${q.id}`, ...face(q), text: q.name || "Message", sub: clip([endWords(world, q.msgs?.at(-1)), q.preview].filter(Boolean).join(". "), 90), strong: q.unread > 0, value: waits(q) ? "Answer" : q.unread ? String(q.unread) : "" })), buttons: [], thread: null, unread, name: null, waiting };
}

//: Asked once a reading, and only by the pages that need them.
function ready(o) {
  const lazy = (key, make) => { if (o[key] === undefined) { let v; Object.defineProperty(o, key, { configurable: true, enumerable: true, get: () => (v ??= make()) }); } };
  //: (The jobs and the cases are worked out over the whole city: kept for two seconds.)
  const kept = (key, make) => () => { const K = (o.keep ||= {}), was = K[key]; if (was && o.now - was.at < 2000 && o.now >= was.at && !o.anew) return was.v; const v = make(); K[key] = { at: o.now, v }; return v; };
  lazy("jobs", o.play ? kept("jobs", () => jobsNear(o.play, 40)) : () => []);
  lazy("job", () => (o.play ? myJob(o.play) : null));
  lazy("cases", kept("cases", () => casesOf(o)));
  lazy("waiting", () => messagesOf(o).waiting);
  lazy("todo", () => todoOf(o));
  return o;
}

// ---- the pages -------------------------------------------------------------------------------------------

const SCREENS = {
  home(s, o) {
    const m = messagesOf(o), todo = o.todo || [], w = o.world, p = o.player, bal = p && w ? { card: w.ledger.balance(p.account), cash: w.purse?.(p)?.cash } : null, job = p?.job, rows = [], next = todo.find((t) => t.key !== "job") || todo[0];
    if (o.goal) rows.push({ id: `to|${o.goal.id}`, ...pic("maps"), text: `Going to ${clip(o.goal.name, 24)}`, sub: "Press to see the way" });
    else if (next) rows.push({ id: next.go, ...pic(next.icon), text: next.text, sub: next.sub });
    if (bal) rows.push({ id: "app|money", ...pic("money"), text: money(o.R, bal.card), sub: "Kerbcard", half: true }, { id: "app|jobs", ...pic("jobs"), text: job ? (p.clocked ? "At work" : "Off work") : "No job", sub: job ? job.title : "Find one", half: true });
    return { title: "", rows, apps: APPS.map(([id, name]) => ({ id: `app|${id}`, name, badge: id === "messages" ? m.unread : id === "todo" ? todo.filter((t) => !["job", "find-job"].includes(t.key)).length : id === "legal" ? (o.cases || []).length : 0, ...pic(id) })) };
  },
  messages(s, o) {
    const m = messagesOf(o, s.thread), also = m.thread ? { landlord: [link("things", { home: 1 }), "home", "Your home"], lawyer: [link("legal"), "legal", "Your cases"], trial: [link("legal"), "legal", "Your cases"], notices: [link("money", { part: "bills" }), "bill", "Your bills"], boss: [link("jobs"), "jobs", "Your job"] }[m.kind] : null;
    return { title: m.name || "Messages", thread: m.thread, chat: Boolean(m.thread), chips: also ? [{ id: also[0], word: also[2], ...pic(also[1]) }] : [], rows: m.rows.length ? m.rows : [{ text: "No messages yet", sub: "Whoever writes to you shows here." }], buttons: m.buttons };
  },
  maps: mapsPage, jobs: jobsPage, shop: shopPage, things: thingsPage, money: moneyPage, legal: legalPage, todo: todoPage, tired: tiredPage, health: healthPage, help: helpPage,
  sure(s, o) {
    const q = sureOf(s.sure, o);
    return q ? { title: "Are you sure?", card: { small: q.small, big: q.big, sub: q.sub || "" }, rows: (q.lines || []).map((text) => ({ text })), buttons: [{ id: q.id, word: q.word, primary: true }, { id: "back", word: "No, go back" }] } : { title: "Are you sure?", rows: [{ text: "That is not on offer any more" }] };
  },
};
const PARENT = { tired: "todo" };

//: What is asked before something large is done, and what the yes is: {small, big, sub, lines, word, id}.
function sureOf(key, o) {
  const [what, a, b] = String(key || "").split("|"), id = a === undefined ? "" : decodeURIComponent(a), F = (v) => money(o.R, v);
  if (what === "quit") return o.player?.job ? { small: "Leave your job", big: o.player.job.title, sub: "Your pay so far is yours. You can ask again another day.", word: "Yes, leave it", id: "do|quit" } : null;
  if (what === "loan" || what === "outright" || what === "rent") { const l = listingOf(o, id); return l ? { small: what === "rent" ? "Rent this home" : what === "loan" ? "Buy with a loan" : "Buy, all paid now", big: `${F(l.price)}${what === "rent" ? " a month" : ""}`, sub: l.neighbourhood, lines: ["You live there from now on, and your things come with you.", ...(o.player?.lease ? ["The home you rent now is given up."] : [])], word: "Yes, sign", id: `do|${what}|${a}` } : null; }
  if (what === "car") { const m = o.R.vehicles.cars[id]; return m ? { small: Number(b) ? `Used, ${b} years old` : "New", big: m.name, sub: "It will stand at the kerb near you.", word: "Yes, buy it", id: `do|car|${a}|${b}` } : null; }
  if (what === "repay") return { small: "Loan", big: "Pay it all off", sub: "From your Kerbcard", word: "Yes, pay it off", id: `repay|${id}` };
  if (what === "act") { const h = homesOf(o).find((q) => q.id === id), x = h?.acts.find((q) => q.cmd === b); return x ? { small: x.label, big: h.title, sub: "", lines: [x.confirm].filter(Boolean), word: `Yes, ${x.label.toLowerCase()}`, id: `act|${a}|${b}` } : null; }
  return null;
}

//: What is on the phone's screen: ``s`` {app, ...where on it, from (the page before)}.
export function phoneOf(s, o) {
  ready(o);
  const app = SCREENS[s.app] ? s.app : "home", made = SCREENS[s.sure ? "sure" : app](s, o);
  const colour = app === "home" ? "#1b2640" : TINT[app === "tired" ? "todo" : app];
  if (made.card && !made.card.tint) made.card = { ...made.card, tint: colour };
  let depth = s.app === "home" ? 0 : 1; for (let q = s.from; q; q = q.from) if (q.app !== "home") depth += 1;
  const where = Object.entries(s).filter(([k, v]) => !["app", "from", "zoom", "way", "more", "n", "q", "typing"].includes(k) && v !== undefined && v !== null).map(([k, v]) => `${k}=${v}`).join("&");
  return { page: app, key: `${app}?${where}${s.typing || s.q ? "&search" : ""}`, depth: depth + (s.sure ? 1 : 0) + (s.typing || s.q ? 1 : 0), colour, time: o.clock?.time || "", date: o.clock?.date || "", back: app !== "home", card: null, chips: [], rows: [], buttons: [], apps: [], map: null, search: null, ...made };
}

// ---- what a press does --------------------------------------------------------------------------------------

const DEEP = 12;
//: To another page, and back from it to this one.
function to(s, app, where = {}) {
  const trim = (q, n) => (q && n > 0 ? { ...q, from: trim(q.from, n - 1) } : undefined), { typing, q, ...here } = s;
  return { s: { ...where, app, zoom: s.zoom, from: s.app === "home" ? undefined : trim(s.typing || s.q ? { ...here, ...(q ? { q } : {}) } : s, DEEP) } };
}
const no = (s, error) => ({ s, error });

//: What a press does to the screen: {s: the next one (null: the phone is put away), said | error (told on the phone)}, or null
//: when there is no such thing to press. A press that is a command to the city is {send: [command, args], said}, one that is
//: more than that {run: async (play) -> {ok, said | error, s}}: play.mjs does them.
export function press(s, id, o) {
  const [what, ...rest] = String(id).split("|"), arg = rest.join("|"), stay = (more) => ({ s: { ...s, ...more } });
  ready(o);
  switch (what) {
    case "shut": return { s: null };
    case "home": return s.app === "home" ? { s: null } : { s: { app: "home", zoom: s.zoom } };
    case "back": {
      if (s.sure) return stay({ sure: undefined });
      if (s.typing || s.q) return stay({ typing: undefined, q: undefined });
      if (s.from) return { s: { zoom: s.zoom, ...s.from } };
      const up = Object.keys(s).some((k) => !["app", "zoom", "from", "way", "more", "kind", "n"].includes(k) && s[k] !== undefined && s[k] !== null) ? s.app : PARENT[s.app];
      return { s: { app: up || "home", zoom: s.zoom } };
    }
    case "app": return APPS.some(([k]) => k === arg) ? to(s, arg) : null;
    case "go": { const { app, where } = linked(rest); return SCREENS[app] && app !== "sure" ? to(s, app, where) : null; }
    case "turn": return stay({ axis: arg, n: undefined });   // (the axis beside it: phone-health.mjs)
    case "to": return spotOf(o, arg) ? to(s, "maps", { to: arg }) : no(s, arg === "home" ? "You have no home yet: see Homes in the Shop." : "That is not on the map any more.");
    case "way": return stay({ way: arg });
    case "guide": { const t = arg === "on" ? spotOf(o, s.to) : null; return arg === "off" ? { s, guide: null, said: "No longer showing the way." } : t ? { s: null, guide: t, said: `Follow the pin to ${t.name}.` } : no(s, "That is not on the map any more."); }
    case "search": return { s: { ...s, app: "maps", to: undefined, typing: true, q: s.q || "" } };
    case "thread": return to(s, "messages", { thread: arg });
    case "zoom": return stay({ zoom: Math.min(REACHES.length - 1, Math.max(0, (s.zoom ?? REACHES.indexOf(phoneOf(s, o).map?.reach)) + Math.sign(Number(arg)))) });
    case "kind": return stay({ kind: arg, more: undefined });
    case "more": return stay({ more: Math.max(1, Math.min(PAGES_MOST, Number(arg) || 1)) });
    case "sure": return sureOf(arg, o) ? stay({ sure: arg }) : no(s, "That is not on offer any more.");
    case "buy": return { s, send: ["buy_online", { item: arg }], said: (r) => `${o.R.items[arg]?.name || arg}: bought. It is in your ${r.home || r.vaulted ? "vault" : isReal(o.R, arg) ? "inventory" : "pockets"}.` };
    case "use": return { s: s.item && (o.player?.inventory?.[arg] || 0) <= 1 ? press(s, "back", o).s : s, send: ["use", { item: arg }], said: `You had the ${(o.R.items[arg]?.name || arg).toLowerCase()}.` };
    case "wear": return { s, send: ["wear_own", { item: arg }], said: "You have it on." };
    case "off": return { s, send: ["take_off", { place: arg }], said: "You have taken it off." };
    //: Your eight places, over the street; at home with no door for the vault, the vault by its name (vault.mjs).
    case "inventory": return o.play?.vault ? { s: null, run: async (play) => ({ ...play.vault.openBag(), quiet: true, going: true }) } : no(s, "Not now.");
    case "vault": return o.play?.vault ? { s: null, run: async (play) => ({ ...(await play.vault.openVault()), quiet: true, going: true }) } : no(s, "Not now.");
    case "hold": return { s: null, run: async (play) => { const p = play.self(), at = placesOf(o.R, p).places.indexOf(arg), had = p.hands === arg, r = await play.vault.hold(at); return { ...r, said: had ? "Hands empty." : `In your hand: ${(o.R.items[arg]?.name || arg).toLowerCase()}.` }; } };
    case "book": return { s: to(s, "shop", { cat: "services" }).s, send: ["book_service", { item: rest[0], place: { id: rest[1] } }], said: `${o.R.items[rest[0]]?.name || "It"}: booked and paid. Go there to have it.` };
    case "have": return { s: { app: "home", zoom: s.zoom }, send: ["use_booking", { booking: arg }], said: "There you go." };
    case "pay": return { s, send: ["pay_bill", { bill: arg }], said: "Paid from your Kerbcard." };
    case "repay": return { s: { ...s, sure: undefined }, send: ["repay_loan", { loan: arg }], said: "Paid off." };
    // (At home only, where your bed is; walking on gets you up: world.mjs cmd_rest, cmd_exert.)
    case "furnish": return o.play?.homeEdit && arg === "any" ? { s: null, run: async (play) => ({ ...(await play.homeEdit.editAny()), said: "This home from above.", going: true }) } : o.play?.homeEdit ? { s: null, run: async (play) => ({ ...(await play.homeEdit.open()), said: "Your home from above.", going: true }) } : no(s, "Not now.");
    case "rest": return o.resting ? { s, send: ["rest", { on: true, bed: { home: true } }], said: "Lying down. Walk on to get up." } : no(s, "Go home first: your bed is there.");
    case "volume": return { s, volume: Math.sign(Number(arg)) };
    case "ask": return { s, run: (play) => askForJob(play, arg) };
    // (Asked about, or a lawyer wanted: its page, where each answer has what it costs beside it.)
    case "law": { const [act, key] = [rest[0], rest.slice(1).join("|")]; return act === "ask" || act === "hire" ? to(s, "legal", { case: key, ...(act === "hire" ? { lawyers: 1 } : {}) }) : { s: act === "go" ? null : s, run: (play) => lawAct(play, act, key) }; }
    case "hire": return { s: to({ app: "legal", zoom: s.zoom }, "legal", { case: rest[0] }).s, run: (play) => lawAct(play, "hire", rest[0], rest[1]) };
    case "act": { const x = homesOf(o).find((h) => h.id === decodeURIComponent(rest[0]))?.acts.find((q) => q.cmd === rest[1]); return x ? { s: { app: "things", zoom: s.zoom }, send: [x.cmd, x.args], said: x.done } : no(s, "That is not on offer any more."); }
    case "do": return deed(s, rest, o);
    default: return null;
  }
}
//: The large ones, once you are sure.
function deed(s, [what, a, b], o) {
  const id = a === undefined ? "" : decodeURIComponent(a);
  if (what === "quit") return { s: { app: "jobs", zoom: s.zoom }, send: ["quit_job", {}], said: "You have left your job." };
  if (what === "loan" || what === "outright" || what === "rent") {
    const l = listingOf(o, id); if (!l) return no({ ...s, sure: undefined }, "That home is off the market.");
    return { s: { app: "things", zoom: s.zoom }, send: what === "rent" ? ["rent_home", { listing: l }] : ["buy_home", { listing: l, mortgage: what === "loan" }], said: "It is yours. You live there now." };
  }
  if (what === "car") return { s: { app: "things", zoom: s.zoom }, run: (play) => play.cars.buy(id, Number(b) || 0) };
  return null;
}

//: Typed on the phone: the whole line as it now is. ``on`` false: typing has ended.
export function typed(s, text, on = true) { return { ...s, app: "maps", to: undefined, q: String(text || "").slice(0, 60), typing: on || undefined }; }

//: The phone taken out at a page, for what is said and offered elsewhere: ``openPhone(play, {app, ...where})``.
//:   {app: "maps", to: {x, z, name} | "home" | "work" | "shop:<place>" | "court:<case>"}   the way to a place
//:   {app: "jobs", place | job}   who takes people on (there), or one job;   {app: "legal", case, lawyers: 1}   a case, or its lawyers
//:   {app: "shop", cat: "food" | "homes" | "cars"..., item};   {app: "messages", thread};   {app: "money", bill | part: "bills"};   {app: "things", home: 1}
export function openPhone(play, { app = "home", to: spot, ...where } = {}) {
  const known = SCREENS[app] && app !== "sure" ? app : ALSO[app] || "home", at = spot && typeof spot === "object" ? (Number.isFinite(spot.x) ? spotAt(spot.x, spot.z, spot.name) : undefined) : spot;
  play.screen = { zoom: play.screen?.zoom, ...where, ...(at ? { to: at } : {}), app: known, n: play.screen?.n };
  play.phoneAt = -Infinity; play.readPhone();
  return { ok: true, page: known };
}
