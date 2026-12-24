// The player's phone in Unreal (docs/167-unreal-systems.md): the map round you, your messages and what
// there is to do, each read from the same streets and the same world as the page's phone.
//
//   phoneOf(page, {R, world, player, streets, at, home, now, address}) ->
//     {page, title, rows: [{text, sub, strong}], hints: [{id, word}], map: {reach, lines, pins} | null}
//
// ``lines``: [[ax, az, bx, bz, main], ...] in metres from the city's own frame, those within
// ``reach`` of you; ``pins``: [{x, z, name, kind}]. A message is answered with one of the words under
// it (``text|<thread>|<word>`` or ``choice|<thread>|<message>|<choice>``), as when you are spoken to.

export const PAGES = ["map", "messages", "todo"];
export const MAP_REACH_M = 260;
const MINOR = new Set(["residential", "service", "shared", "alley"]);
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

//: The next page: shut, the map, messages, to do, and shut again.
export function nextPage(page) { return page === null || page === undefined ? PAGES[0] : PAGES[PAGES.indexOf(page) + 1] ?? null; }

//: The streets driven on near (x, z), each piece once.
export function streetLines(streets, x, z, reach = MAP_REACH_M) {
  const out = [], N = streets?.nodes || [], E = streets?.edges || [];
  for (let a = 0; a < N.length; a += 1) {
    const p = N[a];
    if (Math.abs(p.x - x) > reach + 120 || Math.abs(p.z - z) > reach + 120) continue;
    for (const e of E[a] || []) {
      const b = e.to, q = N[b];
      if (!e.drive || !q || (b < a && (E[b] || []).some((r) => r.to === a && r.drive))) continue;
      if (Math.max(p.x, q.x) < x - reach || Math.min(p.x, q.x) > x + reach || Math.max(p.z, q.z) < z - reach || Math.min(p.z, q.z) > z + reach) continue;
      out.push([Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, MINOR.has(e.cls) ? 0 : 1]);
    }
  }
  return out;
}

//: What there is to do, most pressing first: [{text, sub, x, z}].
export function todoOf({ R, world, player: p, now }) {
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
  if (p.task) out.push({ text: p.task.title, sub: p.task.steps?.[p.task.stage ?? 0] || "", x: p.task.x, z: p.task.z });
  if (p.delivery) out.push({ text: p.delivery.stage === "pickup" ? `Pick up at ${p.delivery.from?.name || "the shop"}` : `Deliver to ${p.delivery.to?.name || "the address"}`, sub: R.fmt(p.delivery.pay || 0), x: (p.delivery.stage === "pickup" ? p.delivery.from : p.delivery.to)?.x, z: (p.delivery.stage === "pickup" ? p.delivery.from : p.delivery.to)?.z });
  if (p.errand) out.push({ text: `Errand for ${p.errand.to?.who || "a neighbour"}`, sub: p.errand.to?.name || "", x: p.errand.to?.x, z: p.errand.to?.z });
  if (p.job) out.push({ text: p.clocked ? `At work: ${p.job.title}` : `Work: ${p.job.title}`, sub: `${p.job.place?.name || "your workplace"}, ${R.fmt(p.job.pay || 0)} an hour`, x: p.job.place?.x, z: p.job.place?.z });
  else out.push({ text: "Find a job", sub: "Ask at a counter, or look on the web app" });
  if ((p.vitals?.health ?? 100) < 40) out.push({ text: "You are hurt", sub: "Rest, or see a doctor" });
  if ((p.vitals?.stamina ?? 100) < (R.vitals?.stamina?.low ?? 25)) out.push({ text: "You are tired", sub: "Eat, drink or rest" });
  return out;
}

//: Your conversations: the one with something to answer first, then the newest.
export function messagesOf({ world, player: p }) {
  if (!p || !world?.inbox) return { rows: [], hints: [], thread: null, unread: 0 };
  const box = world.inbox(p.id), all = [...box.tabs.npc, ...box.tabs.players, ...box.tabs.system].sort((a, b) => b.last - a.last);
  const wordsOf = (t) => {
    if (t.data?.hints?.length) return t.data.hints.slice(0, 6).map((h) => ({ id: `text|${t.id}|${h.id}`, word: h.word }));
    const m = [...t.msgs].reverse().find((x) => x.choices && !(p.id in (x.answered || {})) && !x.expired);
    return m ? m.choices.filter((c) => !c.only || c.only === p.id).slice(0, 6).map((c) => ({ id: `choice|${t.id}|${m.id}|${c.id}`, word: c.label })) : [];
  };
  const open = all.find((t) => wordsOf(t).length) || all[0] || null, rows = [];
  if (open) {
    rows.push({ text: open.name || "Message", sub: open.tag || "", strong: true });
    for (const m of open.msgs.slice(-4)) rows.push({ text: `${m.from === p.id ? "You: " : ""}${clip(m.text, 220)}`, sub: "", me: m.from === p.id });
  }
  for (const t of all) if (t !== open && rows.length < 11) rows.push({ text: t.name || "Message", sub: clip(t.preview, 60), strong: t.unread > 0, other: true });
  return { rows, hints: open ? wordsOf(open) : [], thread: open?.id || null, unread: box.unread.players + box.unread.npc + box.unread.system };
}

export function phoneOf(page, o) {
  if (page === "messages") {
    const m = messagesOf(o);
    return { page, title: "Messages", rows: m.rows.length ? m.rows : [{ text: "No messages yet", sub: "" }], hints: m.hints, thread: m.thread, map: null };
  }
  const todo = todoOf(o);
  if (page === "todo") return { page, title: "To do", rows: todo.slice(0, 9).map(({ text, sub }) => ({ text, sub })), hints: [], map: null };
  const pins = [];
  if (o.home) pins.push({ x: o.home.x, z: o.home.z, name: "Home", kind: "home" });
  for (const t of todo) if (Number.isFinite(t.x) && Number.isFinite(t.z)) pins.push({ x: t.x, z: t.z, name: clip(t.text, 28), kind: "todo" });
  for (const s of (o.shops || []).slice(0, 8)) if (Number.isFinite(s.x)) pins.push({ x: s.x, z: s.z, name: clip(s.name, 24), kind: "shop" });
  return { page: "map", title: o.address || "Map", rows: [], hints: [], map: { reach: MAP_REACH_M, lines: o.lines ?? streetLines(o.streets, o.at.x, o.at.z), pins } };
}
