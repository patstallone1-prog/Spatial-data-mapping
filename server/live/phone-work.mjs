// The phone's To do, Jobs and Legal in Unreal: what there is to do, each line a way to the thing itself; the
// places that take people on (server/live/jobs.mjs) and your own job; your cases (server/live/legal.mjs).
import { itemsText } from "./phone-shop.mjs";
import { cap, clip, far, link, money, pic, plural } from "./phone-parts.mjs";
import { nameAt } from "./phone-maps.mjs";

//: What there is to do, most pressing first: [{key, text, sub, go (what a press does), word, x, z, own, icon}].
//: Every one leads somewhere: to its bill, its case, its place on the map, or to what helps.
export function todoOf(o) {
  const { R, world, player: p, now, toXZ = () => ({}), resting = false } = o, out = [];
  if (!p) return out;
  const when = (at) => { const d = Math.ceil((at - now) / 86_400_000); return d <= 0 ? "today" : d === 1 ? "by tomorrow" : `within ${d} days`; };
  const seen = new Set();
  for (const c of o.cases || []) {
    seen.add(String(c.id));
    if (c.court) out.push({ key: `case-${c.id}`, text: `Go to court: ${c.what}`, sub: c.lawyer ? `With ${c.lawyer.name}` : "No lawyer yet", go: link("legal", { case: c.id }), icon: "legal", x: c.court.x, z: c.court.z });
    else if (c.owed) out.push({ key: `case-${c.id}`, text: `Fined: ${c.what}`, sub: `${money(R, c.owed)}. Pay it, or fight it in court`, go: link("legal", { case: c.id }), icon: "legal" });
    else out.push({ key: `case-${c.id}`, text: `Your case: ${c.what}`, sub: "See what you can do", go: link("legal", { case: c.id }), icon: "legal" });
  }
  for (const c of world?.cases?.values?.() || []) {
    if (c.pid !== p.id || c.closed || seen.has(String(c.id))) continue;
    const what = String(c.charge || "a case").replace(/_/g, " "), go = link("legal", { case: c.id });
    out.push(c.court ? { key: `case-${c.id}`, text: `${now >= c.court ? "Court today" : "Court"}: ${what}`, sub: c.lawyer ? `With ${c.lawyer.name}` : "No lawyer", go, icon: "legal" } : { key: `case-${c.id}`, text: `Fined: ${what}`, sub: "Pay it, or take it to court", go, icon: "legal" });
  }
  const l = p.lease, bill = l?.bill && world?.billing?.bills?.get(l.bill);
  if (bill?.status === "open") out.push({ key: "rent", text: `Pay the rent: ${money(R, bill.owed)}`, sub: l.warned ? `Notice to leave, ${when(l.evict_at)}` : `Due ${when(l.deadline)}`, go: link("money", { bill: bill.id ?? l.bill }), icon: "bill" });
  const owed = world?.billing?.owed?.(p.account) || 0;
  if (owed > (bill?.status === "open" ? bill.owed : 0)) out.push({ key: "bills", text: `Pay what you owe: ${money(R, owed)}`, sub: "Your bills and fines", go: link("money", { part: "bills" }), icon: "bill" });
  if (o.waiting) out.push({ key: "message", text: `Answer ${clip(o.waiting.name, 24)}`, sub: clip(o.waiting.text, 60), go: `thread|${o.waiting.id}`, icon: "messages" });
  const put = (key, text, sub, at, icon = "task") => out.push({ key, text, sub, ...(Number.isFinite(at?.x) ? { x: at.x, z: at.z, own: true, go: `to|todo:${key}` } : { go: link("maps") }), icon });
  for (const [i, d] of (world?.tradeTodo?.(p.id) || []).entries()) put(`trade${d.id ?? i}`, d.text, d.sub, toXZ(d.lon, d.lat), "bag");
  if (p.task) put("task", p.task.title, p.task.steps?.[p.task.stage ?? 0] || "", p.task);
  if (p.delivery) { const to = p.delivery.stage === "pickup" ? p.delivery.from : p.delivery.to; put("delivery", p.delivery.stage === "pickup" ? `Pick up at ${to?.name || "the shop"}` : `Deliver to ${to?.name || "the address"}`, money(R, p.delivery.pay || 0), to); }
  if (p.errand) put("errand", `Errand for ${p.errand.to?.who || "a neighbour"}`, [p.errand.items?.length ? `Bring ${itemsText(R, p.errand.items)}` : "", p.errand.to?.name || ""].filter(Boolean).join(" to "), p.errand.to, "bag");
  for (const b of p.bookings || []) put(`booking-${b.id}`, `Have your ${(R.items[b.item]?.name || "booking").toLowerCase()}`, `Paid for, at ${nameAt(o, b.place)}`, b.place, "services");
  if (p.job) out.push({ key: "job", text: p.clocked ? `At work: ${p.job.title}` : `Work: ${p.job.title}`, sub: o.job?.task && p.clocked ? taskText(o.job.task) : `${nameAt(o, p.job.place)}, ${money(R, p.job.pay || 0)} an hour`, go: link("jobs"), icon: "jobs", x: p.job.place?.x, z: p.job.place?.z });
  else out.push({ key: "find-job", text: "Find a job", sub: "See who takes people on near you", go: link("jobs"), icon: "jobs" });
  if ((p.vitals?.health ?? 100) < 40) out.push({ key: "hurt", text: "You are hurt", sub: "What makes you better", go: link("shop", { cat: "health" }), icon: "hurt" });
  if ((p.vitals?.stamina ?? 100) < (R.vitals?.stamina?.low ?? 25)) out.push({ key: "tired", text: "You are tired", sub: resting ? "Lie down here, or eat and drink" : "Eat, drink, or rest at home", go: link("tired"), icon: "rest" });
  return out;
}
const taskText = (t) => cap(String(typeof t === "string" ? t : t?.label || t?.text || t?.what || ""));

export function todoPage(s, o) {
  const list = o.todo || [];
  return { title: "To do", rows: list.length ? [{ note: true, text: "Press a line to go to it." }, ...list.map((t, i) => ({ id: t.go, ...pic(t.icon), text: t.text, sub: t.sub, ...(i ? {} : { strong: true }) }))] : [{ text: "Nothing to do just now", sub: "Your work, bills, court dates and errands show here." }] };
}

//: What to do when you are tired: food you have, food to buy, your bed.
export function tiredPage(s, o) {
  const p = o.player, v = Math.round(p?.vitals?.stamina ?? 100), rows = [];
  if (o.resting) rows.push({ id: "rest", ...pic("rest"), text: "Lie down", sub: "You are at home. Walk on to get up." });
  else if (o.home) rows.push({ id: "to|home", ...pic("home"), text: "Go home and rest", sub: "Lying down at home brings it back" });
  const food = Object.entries(p?.inventory || {}).filter(([id, n]) => n > 0 && (o.R.items[id]?.use?.stamina || 0) > 0).sort((a, b) => o.R.items[b[0]].use.stamina - o.R.items[a[0]].use.stamina).slice(0, 5);
  if (food.length) rows.push({ head: true, text: "In your bag" }, ...food.map(([id, n]) => ({ id: `use|${id}`, ...pic("food"), text: `Have ${n > 1 ? "one of your " : "your "}${o.R.items[id].name.toLowerCase()}`, sub: `+${o.R.items[id].use.stamina} stamina` })));
  rows.push({ head: true, text: "Get something" }, { id: link("shop", { cat: "food" }), ...pic("food"), text: "Food and drink", sub: "Brought to you from the Shop" }, { id: link("maps", { q: "café" }), ...pic("place"), text: "A café near you", sub: "Cheaper at the counter" });
  return { title: "You are tired", card: { small: "Stamina", big: `${v} of 100`, sub: "Low stamina slows you down and stops you sprinting.", tint: pic("rest").tint }, rows };
}

// ---- jobs ------------------------------------------------------------------------------------------

export function jobsPage(s, o) {
  const jobs = o.jobs || [], mine = o.job, p = o.player, fmt = (v) => money(o.R, v);
  if (s.job) { const j = jobs.find((q) => String(q.id) === String(s.job)); if (j) return jobPage(j, o); }
  const rows = [], here = s.place ? jobs.filter((j) => String(j.placeId) === String(s.place)) : jobs;
  const row = (j) => ({ id: link("jobs", { job: j.id }), ...pic("hiring"), text: j.title, sub: `${clip(j.place, 26)}, ${far(j.metres)}${j.can ? "" : `. ${j.why || "Not now"}`}`, value: `${fmt(j.pay)}/h`, ...(j.can ? { tone: "good" } : {}) });
  const card = mine && !s.place ? { small: mine.clocked ? "At work now" : "Your job", big: mine.title, sub: `${mine.place}, ${fmt(mine.pay)} an hour` } : null;
  if (card) {
    if (mine.task) rows.push({ ...pic("tick"), text: `Now: ${taskText(mine.task)}`, sub: "Press R at the thing to do it" });
    if (mine.next) rows.push({ ...pic("clock"), text: "Next shift", value: typeof mine.next === "string" ? mine.next : taskText(mine.next) });
    rows.push({ id: "to|work", ...pic("maps"), text: "Show me the way to work" }, { id: "sure|quit", ...pic("hiring"), text: "Leave this job" });
  }
  const yes = here.filter((j) => j.can && !(mine && j.x === mine.x && j.title === mine.title)), no = here.filter((j) => !j.can);
  if (yes.length) rows.push({ head: true, text: s.place ? `Jobs at ${clip(yes[0].place, 26)}` : mine ? "Other jobs near you" : "They would take you now" }, ...yes.slice(0, 20).map(row));
  if (no.length) rows.push({ head: true, text: "Not yet" }, ...no.slice(0, 8).map(row));
  if (!yes.length && !no.length) rows.push({ text: s.place ? "Nobody is needed here just now" : "Nobody near you needs people just now", sub: "The list changes from day to day. Walk on a few streets and look again." });
  return { title: "Jobs", card, rows: [...(yes.length && !mine && !s.place ? [{ note: true, text: "No interviews. Pick one, go there, and start." }] : []), ...rows], ...(p ? {} : { rows: [{ text: "Setting up your place in the city" }] }) };
}
function jobPage(j, o) {
  const near = j.metres <= 25, rows = [{ ...pic("money"), text: "Pay", value: `${money(o.R, j.pay)} an hour` }, { ...pic("place"), text: j.place, value: far(j.metres) }, { ...pic("clock"), text: j.open === false ? "Shut just now" : "Open now" }];
  if (!j.can) rows.push({ ...pic("hiring"), text: "Not yet", sub: j.why || "They cannot take you on now." });
  if (j.can) rows.push({ note: true, text: near ? "You are here. Ask, and you start as soon as they say yes." : "Go there first: they take you on at the counter." });
  const map = { id: `to|shop:${j.placeId}`, word: "Show me the way", primary: !near };
  return { title: j.title, card: { small: j.place, big: `${money(o.R, j.pay)} an hour`, sub: j.kind ? cap(String(j.kind).replace(/_/g, " ")) : "" }, rows, buttons: [...(j.can && near ? [{ id: `ask|${j.id}`, word: "Ask for the job", primary: true }] : []), map, ...(j.can && !near ? [{ id: `ask|${j.id}`, word: "Ask for the job" }] : [])] };
}

// ---- the law ----------------------------------------------------------------------------------------

const STATE = { fined: "Fine to pay", court: "Court date", open: "Open" };
export function legalPage(s, o) {
  const cases = o.cases || [], fmt = (v) => money(o.R, v);
  const c = s.case && cases.find((q) => String(q.id) === String(s.case));
  if (!c) {
    if (!cases.length) return { title: "Legal", rows: [{ ...pic("tick"), text: "You are not in any trouble", sub: "Fines, court dates and your lawyer show here." }] };
    return { title: "Legal", rows: [{ note: true, text: plural(cases.length, "open case") }, ...cases.map((q) => ({ id: link("legal", { case: q.id }), ...pic("legal"), text: cap(q.what), sub: `${STATE[q.state] || "Open"}${q.lawyer ? `, with ${q.lawyer.name}` : ""}`, value: q.owed ? fmt(q.owed) : "", tone: "bad" }))] };
  }
  if (s.lawyers) {
    const rows = (c.lawyers || []).map((w) => ({ id: `hire|${c.id}|${w.id}`, ...pic("person"), text: w.name, sub: w.what || "", value: fmt(w.fee) }));
    return { title: "Lawyers", rows: rows.length ? [{ note: true, text: `For: ${c.what}. The fee is paid when you hire them.` }, ...rows] : [{ text: "No lawyer is free just now", sub: "Look again in a while." }] };
  }
  const can = c.can || {}, rows = [], buttons = [];
  if (c.owed) rows.push({ ...pic("bill"), text: "To pay", value: fmt(c.owed), tone: "bad", sub: c.due ? dueText(c.due, o.now) : "" });
  if (c.court) rows.push({ id: `to|court:${c.id}`, ...pic("court"), text: c.court.name || "The court", sub: `${c.court.enterable ? "Your hearing is open now" : courtText(c.court.at, o.now)}. Show me the way` });
  rows.push(c.lawyer ? { ...pic("person"), text: `Your lawyer: ${c.lawyer.name}`, value: c.lawyer.fee ? fmt(c.lawyer.fee) : "" } : { ...pic("person"), text: "No lawyer", sub: can.hire ? "A lawyer makes it likelier that you win." : "" });
  if (can.go) buttons.push({ id: `law|go|${c.id}`, word: "Go to court now", primary: true });
  if (can.hire && !c.lawyer) buttons.push({ id: link("legal", { case: c.id, lawyers: 1 }), word: "Hire a lawyer", primary: !can.go });
  if (can.pay && c.owed) buttons.push({ id: `law|pay|${c.id}`, word: `Pay ${fmt(c.owed)}` });
  if (can.contest) buttons.push({ id: `law|contest|${c.id}`, word: "Fight it in court" });
  return { title: "Your case", card: { small: STATE[c.state] || "Open", big: cap(c.what), sub: c.owed ? `${fmt(c.owed)} to pay` : "" }, rows, buttons };
}
const day = (at) => new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Los_Angeles" });
const dueText = (due, now) => (typeof due === "string" ? due : due < now ? "Overdue" : `By ${day(due)}`);
const courtText = (at, now) => (typeof at === "string" ? at : !at ? "The date is not set" : at <= now ? "Today" : day(at));
