// The phone's Maps in Unreal (docs/city/phone/app-maps.mjs), and the way there once "Show me the way" is
// pressed (docs/city/phone-guide.mjs): what is near you to go to, what is yours, any other address by
// typing it, the ways to a place, and the next turn as Unreal shows it over the street.
//
// A place is named by a short word ("spot"), the same from every app: ``home``, ``car:<id>``, ``work``,
// ``court:<case>``, ``shop:<place>``, ``sight:<id>`` (landmarks.mjs), ``at:<x>:<z>:<name>``, ``todo:<key>``.
import { carName } from "../../docs/city/cars.mjs";
import { guidePlan, guideStep, guideWords, namesFor } from "../../docs/city/phone/guide-plan.mjs";
import { shortName } from "../../docs/city/phone/map-layers.mjs";
import { minutesText, routeOptions, streetRoute } from "../../docs/city/phone/routes.mjs";
import { sightOf } from "./landmarks.mjs";
import { address, addressOf, away, clip, doorOf, far, kindOf, link, money, pic, opens, placeLabel, searchPlaces, shopsNear } from "./phone-parts.mjs";
import { cornersOf, nextOf, roundWords } from "./way-words.mjs";

//: How far the map reaches from you (m): nearer, as it opens, further.
export const REACHES = [130, 260, 520, 1000];
export const MAP_REACH_M = REACHES[1];
//: (Too small to be seen on the widest map.)
const LANE = new Set(["service", "alley", "shared"]);
const MINOR = new Set(["residential", "service", "shared", "alley"]);

//: The streets driven on near (x, z), each piece once: runs that go straight on are one piece (the
//: streets' points are a few metres apart: a wide map was five thousand of them).
//: ``reachZ``: how far north and south, where that is not as far as east and west.
export function streetLines(streets, x, z, reach = MAP_REACH_M, reachZ = reach) {
  const segs = [], at = new Map(), N = streets?.nodes || [], E = streets?.edges || [];
  for (let a = 0; a < N.length; a += 1) {
    const p = N[a];
    if (Math.abs(p.x - x) > reach + 120 || Math.abs(p.z - z) > reachZ + 120) continue;
    for (const e of E[a] || []) {
      const b = e.to, q = N[b];
      if (!e.drive || !q || (reach > 900 && LANE.has(e.cls)) || (b < a && (E[b] || []).some((r) => r.to === a && r.drive))) continue;
      if (Math.max(p.x, q.x) < x - reach || Math.min(p.x, q.x) > x + reach || Math.max(p.z, q.z) < z - reachZ || Math.min(p.z, q.z) > z + reachZ) continue;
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
  const out = [], fine = reach > 400 ? 1 : 10, r = (v) => Math.round(v * fine) / fine;
  for (const s of segs) {
    if (s.done) continue;
    s.done = true;
    const b = on(s, s.a, s.b), a = on(s, b, s.a);
    out.push([r(N[a].x), r(N[a].z), r(N[b].x), r(N[b].z), s.main]);
  }
  return out;
}

// ---- spots -----------------------------------------------------------------------------------------

export const spotAt = (x, z, name) => `at:${Math.round(x * 10) / 10}:${Math.round(z * 10) / 10}:${clip(String(name || "The place"), 40)}`;
//: Your cars that stand somewhere: [{id, x, z, name, plate, a}].
export function carsOf(o) {
  if (!o.player || !o.world?.registry?.held) return [];
  return o.world.registry.held(o.player.account).filter((a) => a.kind === "vehicle").map((a) => ({ id: a.id, a, name: a.attrs?.model ? carName(o.R, a.attrs.model, a.attrs.shade ?? 0.35) : "Your car", plate: a.attrs?.plate || "", x: a.attrs?.x, z: a.attrs?.z }));
}
//: The place a spot names, or null when there is no such place now: {id, x, z, name, sub, kind, place}.
export function spotOf(o, id) {
  const [what, ...rest] = String(id || "").split(":"), arg = rest.join(":");
  if (what === "home") return o.home ? { id, x: o.home.x, z: o.home.z, name: "Home", sub: address(o.address) || "Where you live", kind: "home" } : null;
  if (what === "car") { const c = carsOf(o).find((q) => q.id === arg); return c && Number.isFinite(c.x) ? { id, x: c.x, z: c.z, name: `Your ${c.name.replace(/^Your /, "")}`, sub: c.plate, kind: "car" } : null; }
  if (what === "work") { const j = o.job, p = j ? null : o.player?.job?.place; return j ? { id, x: j.x, z: j.z, name: j.place || "Work", sub: j.title || "", kind: "work" } : p ? { id, ...door(o, p), name: nameAt(o, p), sub: o.player.job.title, kind: "work" } : null; }
  if (what === "court") { const c = (o.cases || []).find((q) => String(q.id) === arg && Number.isFinite(q.court?.x)); return c ? { id, x: c.court.x, z: c.court.z, name: c.court.name || "The court", sub: c.what, kind: "court" } : null; }
  if (what === "shop") { const p = o.places?.get(arg) || o.places?.get(Number(arg)); return p ? { id, ...doorOf(p), name: placeLabel(o.R, p), sub: [kindOf(o.R, p), addressOf(p)].filter(Boolean).join(", "), kind: "place", place: p } : null; }
  if (what === "sight") { const q = sightOf(o, id); return q ? { id, x: q.x, z: q.z, name: q.name, sub: "", kind: "sight", near: q.near } : null; }
  if (what === "at") { const [x, z, ...name] = rest; return Number.isFinite(+x) && Number.isFinite(+z) && x ? { id, x: +x, z: +z, name: name.join(":") || "The place", sub: "", kind: "place" } : null; }
  if (what === "todo") { const t = (o.todo || []).find((q) => q.key === arg); return t && Number.isFinite(t.x) ? { id, x: t.x, z: t.z, name: clip(t.text, 34), sub: t.sub || "", kind: "task" } : null; }
  return null;
}
const door = (o, p) => { const q = o.places?.get(p.id) || o.places?.get(String(p.id)); return q ? doorOf(q) : { x: p.x, z: p.z }; };
export const nameAt = (o, p) => { const q = o.places?.get(p?.id) || o.places?.get(String(p?.id)); return q ? placeLabel(o.R, q) : address(p?.name) || "your workplace"; };

//: What is yours to go to: home first, then your car, your work, the court, and what you have in hand.
export function yourSpots(o) {
  const ids = ["home", ...carsOf(o).map((c) => `car:${c.id}`), "work", ...(o.cases || []).filter((c) => Number.isFinite(c.court?.x)).map((c) => `court:${c.id}`), ...(o.todo || []).filter((t) => t.own && Number.isFinite(t.x)).map((t) => `todo:${t.key}`)];
  return ids.map((id) => spotOf(o, id)).filter((q) => q && Number.isFinite(q.x));
}
//: The shops near you, those that would take you on first: [{id, x, z, name, sub, kind, job}].
export function nearSpots(o, most = 14) {
  const jobs = new Map();
  for (const j of o.jobs || []) if (j.can && !jobs.has(String(j.placeId))) jobs.set(String(j.placeId), j);
  // (Those you can go into; the rest are found by their name, and fill up where few are open.)
  const every = shopsNear(o, 900), open = every.filter(({ p }) => opens(p) || jobs.has(String(p.id)));
  const all = (open.length < 4 ? [...open, ...every.filter((q) => !open.includes(q)).slice(0, 6 - open.length)] : open).map(({ p, d }) => { const j = jobs.get(String(p.id)); return { ...spotOf(o, `shop:${p.id}`), d, ...(j ? { kind: "hiring", job: j } : {}) }; });
  return [...all.filter((q) => q.job).slice(0, Math.ceil(most * 0.6)), ...all.filter((q) => !q.job)].slice(0, most);
}

//: The ways to a place from where you are, as the page's Maps has them.
export function routesTo(o, to) {
  try { return routeOptions(o.R, o.streets, o.lines || [], { x: o.at.x, z: o.at.z }, to, Math.floor(o.now / 1000), { car: carsOf(o).length > 0 }); } catch { return []; }
}

// ---- the pages -------------------------------------------------------------------------------------

const WAY = { walk: "Walk", bike: "Bicycle", bus: "Bus", drive: "Drive", taxi: "Taxi" };
//: How wide the map opens: as near as shows the one place you asked for, else a street or two round you.
const widest = (o, pins) => (pins.length === 1 ? Math.max(0, [...REACHES.keys()].find((k) => Math.abs(pins[0].x - o.at.x) < REACHES[k] * 0.85 && Math.abs(pins[0].z - o.at.z) < REACHES[k] * 0.5) ?? REACHES.length - 1) : 0);
const pinOf = (q) => ({ id: q.id, x: q.x, z: q.z, name: clip(q.name, 22), ...pic(q.kind === "work" ? "jobs" : q.kind) });
const drawn = (s, o, pins, route = []) => { const reach = REACHES[s.zoom ?? widest(o, pins)]; return { reach, lines: streetLines(o.streets, o.at.x, o.at.z, reach), pins: pins.map(pinOf), route: route.map((q) => (Array.isArray(q) ? q : [q.x, q.z])) }; };
//: The way you are being shown, as it is followed over the street and drawn on the corner map: the one there is (Guide.ahead).
const goingTo = (o, pins) => { const g = o.goal, route = g ? o.ahead?.() || [] : []; return route.length ? { route, pins: pins.some((q) => q.id === g.id) ? [] : [g] } : { route: [], pins: [] }; };
export const HINT = "Search a shop or an address";

export function mapsPage(s, o) {
  if (s.to) { const to = spotOf(o, s.to); if (to) return wayPage(s, o, to); }
  if (s.typing || s.q) return searchPage(s, o);
  const near = nearSpots(o), yours = yourSpots(o), rows = [], going = goingTo(o, [...near, ...yours]), hiring = near.filter((q) => q.job), shops = near.filter((q) => !q.job);
  const row = (q, sub) => ({ id: `to|${q.id}`, ...pic(q.kind === "work" ? "jobs" : q.kind), text: q.name, sub, value: far(away(o, q)) });
  if (hiring.length) rows.push({ head: true, text: "You can work here" }, ...hiring.map((q) => row(q, `${q.job.title}, ${money(o.R, q.job.pay)} an hour`)));
  rows.push({ head: true, text: "Shops near you" }, ...(shops.length ? shops.map((q) => row(q, q.sub)) : [{ text: "No shops close by", sub: "Search for one by its name." }]));
  if (yours.length) rows.push({ head: true, text: "Your places" }, ...yours.map((q) => row(q, q.sub)));
  return { title: "Maps", search: { hint: HINT, text: "" }, chips: yours.slice(0, 4).map((q) => ({ id: `to|${q.id}`, word: q.kind === "car" ? "My car" : q.kind === "work" ? "Work" : q.kind === "court" ? "Court" : q.kind === "home" ? "Home" : clip(q.name, 14), ...pic(q.kind === "work" ? "jobs" : q.kind) })), rows, map: drawn(s, o, [...near, ...yours, ...going.pins], going.route) };
}
function searchPage(s, o) {
  const q = String(s.q || "").trim(), found = searchPlaces(o, q);
  const rows = found.map((e) => ({ id: `to|shop:${e.p.id}`, ...pic(e.p.shops?.length ? "place" : "homes"), text: e.name, sub: [e.kind, e.at !== e.name ? e.at : ""].filter(Boolean).join(", "), value: far(e.d) }));
  if (!q) rows.push({ text: "Type a name or an address", sub: "Like “coffee”, “Safeway” or “2100 Chestnut”." });
  else if (!rows.length) rows.push({ text: "Nothing by that name", sub: "Try the street, or the kind of shop." });
  return { title: "Maps", search: { hint: HINT, text: s.q || "", on: Boolean(s.typing) }, rows };
}
function wayPage(s, o, to) {
  const ways = o.routes ? o.routes(to) : [], best = ways.find((w) => w.best) || ways[0], on = o.goal?.id === to.id, shown = on ? o.goalBy : null, mode = ways.some((w) => w.mode === s.way) ? s.way : ways.some((w) => w.mode === (shown || "walk")) ? shown || "walk" : best?.mode;
  // (On the way there: its own line, not one worked out beside it. Another way of going is drawn when it is picked.)
  const route = (on && (!s.way || mode === shown) && o.ahead?.()) || ways.find((w) => w.mode === mode)?.pts || [];
  const jobs = to.place ? (o.jobs || []).filter((j) => String(j.placeId) === String(to.place.id)) : [], rows = [];
  rows.push({ text: to.sub || "On the map", value: `${far(away(o, to))} away`, ...pic(to.kind === "work" ? "jobs" : to.kind) });
  if (to.place?.shops?.length && !opens(to.place)) rows.push({ note: true, text: "You cannot go inside this one yet." });
  for (const j of jobs.slice(0, 2)) rows.push({ id: link("jobs", { job: j.id }), ...pic("hiring"), text: j.can ? `Taking people on: ${j.title}` : j.title, sub: j.can ? `${money(o.R, j.pay)} an hour` : j.why || "" });
  if (to.id === "home") rows.push({ id: link("things", { home: 1 }), ...pic("home"), text: "Your home", sub: "Rent, moving out, what is in it" });
  if (to.kind === "court") rows.push({ id: link("legal", { case: to.id.slice(6) }), ...pic("legal"), text: "Your case", sub: "Pay, contest, or hire a lawyer" });
  if (ways.length) rows.push({ head: true, text: "How to get there" });
  for (const w of ways) rows.push({ id: `way|${w.mode}`, ...pic(w.mode), text: WAY[w.mode] || w.mode, sub: w.mode === "bus" ? `Muni ${w.route}, from ${w.board}` : w.mode === "taxi" ? `About ${money(o.R, w.fare)}. Get in one that has stopped.` : w.metres ? far(w.metres) : "", value: minutesText(w.seconds), pick: true, ...(w.mode === mode ? { strong: true } : {}) });
  if (!ways.length) rows.push({ text: "No way there by the streets", sub: "Walk toward the pin on the map." });
  // (Booked and paid for: had here, once you are there.)
  const booked = /^todo:booking-/.test(to.id) && away(o, to) <= (o.R.stores?.reach_m ?? 25) ? [{ id: `have|${to.id.slice(13)}`, word: "Have it now", primary: true }] : [];
  return { title: to.name, chips: [], rows, map: drawn(s, o, [to], route), buttons: [...booked, on ? { id: "guide|off", word: "Stop showing the way" } : { id: "guide|on", word: "Show me the way", primary: !booked.length }] };
}

// ---- the way there, over the street ------------------------------------------------------------------

//: A way that begins on past you to the next corner and comes back by where you stand, begins where you stand (and ends so too):
//: the streets' route goes from corner to corner, and on the map that was a blue piece behind you. From you it goes straight
//: over to the way, ``beside`` metres at most: from a walk to the middle of its street.
export function trimmed(pts, names = [], beside = 18) {
  const foot = (q, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz, t = L2 > 0 ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / L2 : -1, p = [a[0] + dx * t, a[1] + dz * t]; return t > 0 && t < 1 && Math.hypot(q[0] - p[0], q[1] - p[1]) < beside ? p : null; };
  //: ``L`` from its first point straight onto the last of its first pieces that goes by it.
  const cut = (L, N) => {
    let n = 0, p = null; for (let k = 1; k + 1 < L.length && k <= 6; k += 1) { const f = foot(L[0], L[k], L[k + 1]); if (f) { n = k; p = f; } }
    if (!n) return [L, N];
    const by = Math.hypot(p[0] - L[0][0], p[1] - L[0][1]) > 3 ? [p] : [];
    return [[L[0], ...by, ...L.slice(n + 1)], N.length ? [...(by.length ? [null] : []), ...N.slice(n)] : N];
  };
  let [P, N] = cut([...pts], [...names]);
  [P, N] = cut(P.reverse(), N.reverse());
  return { pts: P.reverse(), names: N.reverse() };
}
//: The guide to a spot: planned once, followed at every step, planned again when you have left it.
export class Guide {
  constructor(play) { this.play = play; this.goal = null; this.plan = null; }
  start(to, x) { this.goal = { id: to.id, name: to.name, x: to.x, z: to.z, kind: to.kind, near: to.near || 0, icon: to.pic || pic(to.kind === "work" ? "jobs" : to.kind) }; this.replan(x); }
  stop() { this.goal = this.plan = null; this.leftM = 0; }
  //: What is left of the way, from where you are: [[x, z], ...].
  ahead() { const at = this.play.focus(); return this.plan ? [[at.x, at.z], ...this.plan.pts.slice((this.piece || 0) + 1)] : []; }
  get by() { return this.drove ? "drive" : "walk"; }
  replan() {
    const P = this.play, at = P.focus(), S = P.live?.streets, drive = P.car.active; this.drove = drive; this.at = P.now();
    let r = null; try { r = streetRoute(S, { x: at.x, z: at.z }, this.goal, drive ? "drive" : "walk"); } catch { /* straight there */ }
    const pts = r?.pts || [[at.x, at.z], [this.goal.x, this.goal.z]], way = trimmed(pts, r ? namesFor(S, r.route, pts) : []);
    this.plan = guidePlan(way.pts, way.names); this.corners = cornersOf(this.plan); this.piece = 0; this.faced = false; this.most = 0;
  }
  //: {name, words, left, turn, x, z (where to head for now), tx, tz (the place itself), icon, tint}, or null.
  told() {
    const g = this.goal; if (!g) return null;
    const P = this.play, at = P.focus(), now = P.now();
    if (Math.hypot(at.x - g.x, at.z - g.z) < Math.max(P.car.active ? 16 : 7, g.near || 0)) { P.notify(`You are there: ${g.name}.`); this.stop(); return null; }
    if (this.drove !== P.car.active) this.replan();
    let q = guideStep(this.plan, at.x, at.z, this.piece);
    if (q.lost && now - this.at > 4000) { this.replan(); q = guideStep(this.plan, at.x, at.z, 0); }
    this.piece = q.i; this.leftM = Math.max(q.left, Math.hypot(at.x - g.x, at.z - g.z));
    // Gone back along it, it is as at the start: said again which way it goes.
    this.most = Math.max(this.most, q.along); if (q.along < this.most - 15) { this.most = q.along; this.faced = false; }
    // (The words out of the line that is drawn, and at a corner from the way you face: way-words.mjs.)
    const w = q.lost ? { next: null, turn: null } : nextOf(this.plan, this.corners, { along: q.along, piece: q.i, yaw: at.yaw || 0, car: P.car.active, faced: this.faced }); if (!q.lost) this.faced = w.faced;
    const say = { ...q, arrived: false, next: w.next, toNext: w.toNext }, next = w.next?.k && w.toNext < 400 ? this.plan.pts[w.next.k] : null, last = this.plan.pts[this.plan.pts.length - 1];
    return { name: clip(g.name, 40), words: w.next?.dir === "round" && w.toNext < 400 ? roundWords(w.toNext) : guideWords(say, { short: shortName }), left: far(this.leftM), turn: q.lost ? "back" : w.next && w.toNext < 60 ? (w.next.dir === "round" ? "back" : w.next.dir) : "on",
      x: (next || last)[0], z: (next || last)[1], tx: g.x, tz: g.z, ...g.icon };
  }
}
