// The work button as the player in Unreal has it (docs/177; the rules are docs/city/work-acts.mjs).
// LiveCrime (play-crime.mjs) makes one. It finds what there is to do where you stand, runs it while
// `R` is held or tapped, and tells the world each piece of it. ``play.work`` in the snapshot:
//
//   prompt  is with the others' (play.crime.prompt): {id: "work:...", word, needs}
//   on      {act, play, word, k (0-1), done, of, clip, each, hand, face (heading) | null, beat: {every_ms} | null} or null
//   load    {model, big} what you carry, or null          shift  {title, task, x, z, on} or null (``on`` false: the way
//   sign    what is said by a door that has work, or null         to a job you asked for, before the shift: jobs.mjs)
//   things  [{id, model, x, z, y | null (on the ground), yaw, s, n}]   real models lying or standing about;
//           a higher ``n`` than before: it was pushed to where it is now
//   boards  {id (the pane), n} as far as they are up      van    see ``vehicles``
//
// Acts: {act: "r"} begins (or goes on), {act: "work_hold", on: false} the button let go,
// {act: "work_beat", off (ms from the beat)}, {act: "work_off"}.
import { readFileSync } from "node:fs";

import { ACT, boardsFor, chance, howToGet, inWords, missing } from "../../docs/city/work-acts.mjs";
import { hash32 } from "../../docs/city/people.mjs";
import { fixtureFrame } from "../../docs/city/store-room.mjs";
import { into, outOf } from "./shop-room.mjs";

const CANS = new URL("../../docs/litter-cans.json", import.meta.url);
//: How near a thing you are to do it (m); how far about you things are told of; how long a beat is, and how far off it you may tap (ms).
const REACH = 1.9, TOLD_M = 70, BEAT = { board: 1000, ok: 170 };
//: A thing left behind (a bag at the kerb, a box in the shop) stays so long (real ms); stopped, a piece of work waits for you so long.
const LEFT_MS = 12 * 60_000, WAIT_MS = 45_000;
//: What lies about in a street, of the project's own models, and how big each is drawn.
const SCRAPS = [["litter_can", 0.55], ["litter_pack", 1], ["imp_newspaper", 0.8], ["litter_bottle", 0.65], ["imp_newspaper", 0.6], ["k_food_soda", 0.9]];
//: How long that a place takes people on is said each time you come up to it (ms).
const SIGN_MS = 8000;
const BAG = "imp_trash_bag", BOX = "ph_cardboard_box_01";
//: The trades a shop takes on over its counter, the plainest first.
const TRADES = ["clerk", "grocer", "pharmacy_tech", "stylist", "laundry_attendant", "teller", "attendant", "cook", "server", "barista", "baker", "bartender"];
//: What of a shop's goods can be put back on a shelf: four of a kind and more standing on one, so that some are left when a gap is made.
export function fillable(S) {
  const n = {}; S.goods.forEach((g, k) => { if (g.how === "shelf" && !S.gone.has(k)) n[g.sku] = (n[g.sku] || 0) + 1; });
  return Object.keys(n).filter((sku) => n[sku] >= 4);
}
const DONE = { sweep: "Swept into a heap.", stock: "The shelf is full.", unload: "The delivery is in.", rubbish: "The rubbish is out." };
//: How far along the front from the door the van may stand (m), the nearest first.
const VAN_ALONG = [0, 3.5, -3.5, 7, -7, 10.5, -10.5, 14, -14, 18, -18, 22, -22];
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), facing = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

import { askForJob, askedAt, jobAt, jobsNear, start, takenOn, placeIn, signNear, whatNext, workplaces } from "./jobs.mjs";
import { TOOLS, YoungTrees, carSite, pavementSite, treeSite, washable, windowSite } from "./work-aim.mjs";
import { piecesOf, stroke, toldFilm } from "./work-films.mjs";
//: How long what was wetted stays wet (ms), and how far you may shift about while pointing (m).
const WET_MS = 60_000, AIM_M = 2.6;

export class LiveWork {
  constructor(crime) { Object.assign(this, { crime, play: crime.play, R: crime.R, on: null, load: null, sites: new Map(), left: [], van: null, busy: false, held: false, cans: null, fronts: new Map(), doors: new Map() }); }
  //: The door Unreal has you go in by.
  door(id, d) { const had = this.doors.get(String(id)); if (had && far(had, d) < 0.5) return; this.doors.set(String(id), { x: d.x, z: d.z, nx: d.nx, nz: d.nz }); this.fronts.delete(String(id)); }
  //: A place's door as Unreal has it: the one you came in by, else the nearest of its own (shop-doors.json), else the building's own guess.
  doorOf(place) { const D = workplaces(this.play).find((q) => q.place === place)?.doors, at = this.play.at; return this.doors.get(String(place.id)) || D?.reduce((a, b) => (far(b, at) < far(a, at) ? b : a)) || place.door || place.front || null; }
  p() { return this.play.self(); }
  shift() { const p = this.p(); return p?.clocked?.floor ? p.clocked : null; }
  //: The shift's task, if it is this act: {task, place}.
  task(act) { const c = this.shift(), t = c?.task; return t?.act === act ? { task: t, place: this.play.live.roster.places.get(String(this.p().job.place.id)) || null } : null; }
  road(x, z) { return this.play.live.city.kerbside?.onRoad?.(x, z) ?? null; }
  indoors(x, z) { return Boolean(this.play.live.city.footprintAt(x, z)); }
  tell(act, body) { return this.play.send("work", { act, ...body }); }

  // ---- places --------------------------------------------------------------------------------------
  //: Outside ``place``'s door: {x, z, ax, az (along the front), ox, oz (out of it), kerb: m to the road or null}.
  front(place) {
    if (!place) return null; const key = String(place.id); if (this.fronts.has(key)) return this.fronts.get(key);
    // (The door you came in by, once Unreal has said which; till then the building's own guess of it.)
    const d = this.doorOf(place); if (!d) return null;
    const L = Math.hypot(d.nx, d.nz) || 1, ox = -d.nx / L, oz = -d.nz / L; let kerb = null, wall = 0;
    for (let m = 0; m < 14 && kerb === null; m += 0.2) { const x = d.x + ox * m, z = d.z + oz * m; if (this.indoors(x, z)) wall = m + 0.2; else if (this.road(x, z)) kerb = m; }
    // (``walk``: how far out you stand to work on the pavement, clear of the wall and the road.)
    if (wall > 5) { this.fronts.set(key, null); return null; }
    const f = { x: d.x, z: d.z, ox, oz, ax: -oz, az: ox, kerb, wall, walk: kerb === null ? wall + 1.5 : Math.max(wall + Math.min(1, Math.max(0.3, kerb - wall - 0.3)), Math.min(wall + 1.5, (wall + kerb) / 2)) }; this.fronts.set(key, f); return f;
  }
  at(f, out, side) { return { x: f.x + f.ox * out + f.ax * side, z: f.z + f.oz * out + f.az * side }; }
  //: On the pavement ``side`` along from the door, or as near as there is any.
  pave(f, side) { const ok = (q) => this.road(q.x, q.z) !== true && !this.indoors(q.x, q.z); for (const k of [1, 0.6, -1, 0.3, -0.6, 0]) for (const o of [0, 0.4, -0.4, 0.9]) { const q = this.at(f, f.walk + o, side * k); if (ok(q)) return q; } return this.at(f, f.walk, 0); }
  //: Where you stand to do something at ``to``: ``m`` off it on clear pavement, on the far side of it from ``from`` if that will do.
  back(to, m, from) {
    const a0 = Math.atan2(to.z - from.z, to.x - from.x);
    for (const k of [m, m * 0.7]) for (const t of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI]) { const q = { x: to.x + Math.cos(a0 + t) * k, z: to.z + Math.sin(a0 + t) * k }; if (this.road(q.x, q.z) !== true && !this.indoors(q.x, q.z)) return q; }
    return { x: to.x, z: to.z };
  }
  //: ``n`` scraps about a spot, the same ones every time.
  scraps(id, spot, n, wide = 1.1) {
    return Array.from({ length: n }, (_, k) => {
      const a = chance(id, k, "a") * 6.283, r = 0.35 + chance(id, k, "r") * wide, [model, s] = SCRAPS[hash32(id, `m${k}`) % SCRAPS.length]; let x = spot.x + Math.cos(a) * r, z = spot.z + Math.sin(a) * r;
      if (this.road(x, z) || this.indoors(x, z)) { x = spot.x + Math.cos(a) * 0.1; z = spot.z + Math.sin(a) * 0.1; }
      return { id: `${id}:${k}`, model, s, x, z, y: null, yaw: chance(id, k, "y") * 6.283, n: 0 };
    });
  }
  //: The mapped litter cans about you.
  cansNear(r) {
    if (!this.cans) { const F = this.play.live.F; this.cans = F?.fromLonLat ? JSON.parse(readFileSync(CANS, "utf8")).cans.filter((c) => c.kind === "litter").map((c) => { const [x, z] = F.fromLonLat(...c.p); return { id: c.id, x, z }; }) : []; }
    const at = this.play.at; return this.cans.filter((c) => far(c, at) < r);
  }
  //: A site of work, made once: its spot and its things.
  site(id, make) { let s = this.sites.get(id); if (!s) { s = make(); if (!s) return null; s.id = id; this.sites.set(id, s); } s.seen = this.play.now(); return s; }

  // ---- what there is to do ----------------------------------------------------------------------------
  //: The sites about you, each {act, id, spot, things, reach, place}: what is there whether you do it or not.
  look() {
    const P = this.play, w = P.world(), p = this.p(), out = []; if (!w?.workDue || !p) return out;
    const sweep = this.task("sweep"); if (sweep?.place) {
      const f = this.front(sweep.place); if (f) { const s = this.site(`sweep:${sweep.task.id}`, () => { const to = this.pave(f, 1.2), heap = this.pave(f, 2.4); return { act: "sweep", target: String(sweep.place.id), spot: this.back(to, 0.9, heap), to, heapAt: heap, place: sweep.place, things: this.scraps(`sweep:${sweep.task.id}`, to, ACT.sweep.units, 0.6) }; }); if (s) out.push(s); }
    }
    for (const c of this.cansNear(TOLD_M)) if (w.workDue(p, "litter", c.id)) { const s = this.site(`litter:${c.id}`, () => {
      for (let k = 0; k < 12; k += 1) { const a = (chance(c.id, "way") + k / 12) * 6.283, spot = { x: c.x + Math.cos(a) * 2.4, z: c.z + Math.sin(a) * 2.4 }; if (this.road(spot.x, spot.z) === false && !this.indoors(spot.x, spot.z)) return { act: "litter", target: c.id, spot: this.back(spot, 0.6, c), to: spot, things: this.scraps(`litter:${c.id}`, spot, ACT.litter.units, 0.5) }; }
      return { act: "litter", target: c.id, spot: null, things: [] };
    }); if (s.spot) out.push(s); }
    for (const s of this.sites.values()) if (s.heap && far(s.spot, P.at) < TOLD_M) out.push(s);
    const stock = this.task("stock"), S = P.shopping?.now; if (stock?.task.item && S && String(S.id) === String(stock.place?.id)) { const s = this.site(`stock:${stock.task.id}`, () => this.shelf(stock, S)); if (s) out.push(s); }
    const bags = this.task("rubbish"); if (bags?.place && !this.load) { const f = this.front(bags.place); const s = f && this.site(`rubbish:${bags.task.id}`, () => { const spot = this.inside(bags.place, 1) || this.at(f, f.wall + 0.5, -1.4); return { act: "rubbish", target: String(bags.place.id), place: bags.place, spot, things: [{ id: `rubbish:${bags.task.id}`, model: BAG, s: 1, ...spot, y: spot.y ?? null, yaw: 0.4, n: 0 }] }; }); if (s) out.push(s); }
    // What is done by pointing (work-aim.mjs): the shift's window and pavement, a young tree, a dirty car.
    const G = this.crime.glass.panes, clear = (x, z) => this.road(x, z) !== true && !this.indoors(x, z), add = (act, target, place, make) => { const s = this.site(`${act}:${target}`, () => { const q = make(`${act}:${target}`); return q ? { act, target, place, ...q } : { act, target, spot: null, things: [] }; }); if (s?.spot) out.push(s); };
    for (const act of ["windows", "hose"]) { const t = this.task(act), f = t?.place && this.front(t.place); if (f) add(act, String(t.place.id), t.place, (id) => (act === "hose" ? pavementSite(id, f) : windowSite(id, G, f))); }
    if (!P.shopping?.now && !P.car.active) {
      if (ACT.water.built) for (const t of (this.young ||= new YoungTrees(P.live.F)).near(P.at)) if (w.workDue(p, "water", t.id)) add("water", t.id, null, (id) => treeSite(id, t, clear));
      if (ACT.wash_car.built) for (const v of P.live.vehicles || []) if (far(v, P.at) < 30 && washable(v, P.live.roster.people, (id) => P.taken?.has(id) || P.had?.has(id) || P.talks.sold.has(id) || P.police?.hidden?.(id)) && w.workDue(p, "wash_car", `car:${v.id}`)) { add("wash_car", `car:${v.id}`, null, (id) => { const s = carSite(id, v, clear); return s && { ...s, who: washable(v, P.live.roster.people) }; }); }
    }
    const van = this.task("unload"); if (van?.place) { const s = this.delivery(van); if (s) out.push(s); }
    return out;
  }
  //: The gap in the shelf and where you stand to fill it.
  shelf({ task, place }, S) {
    const holes = [...S.gone].filter(([, sku]) => sku === task.item).map(([k]) => k); if (!holes.length) return null;
    const g = S.goods[holes[0]], near = [...holes].sort((a, b) => far(S.goods[a], g) - far(S.goods[b], g) || a - b).slice(0, task.n).sort((a, b) => S.goods[a].y - S.goods[b].y || a - b), mid = { x: near.reduce((a, k) => a + S.goods[k].x, 0) / near.length, z: near.reduce((a, k) => a + S.goods[k].z, 0) / near.length };
    const spot = this.clear(S, mid, g.yaw, 0.85); if (!spot) return null;
    const side = this.clear(S, { x: mid.x + Math.cos(g.yaw) * 0.6, z: mid.z - Math.sin(g.yaw) * 0.6 }, g.yaw, 0.6) || spot, model = P_MODEL(S, this.play, task.item);
    return { act: "stock", target: String(place.id), place, spot, to: mid, holes: near, hand: model, things: [{ id: `stock:${task.id}`, model: BOX, s: 1.1, ...side, y: S.room.floor, yaw: g.yaw + 0.3, n: 0 }] };
  }
  //: Beside ``at`` in the shop, ``m`` off it to the side of its shelf that is open floor, or null.
  clear(S, at, yaw, m) {
    const F = S.room.F, free = (q) => { const r = into(F, q.x, q.z); return Math.abs(r.x) < F.width / 2 - 0.25 && r.z > 0.25 && r.z < F.depth - 0.25 && !S.room.plan.fixtures.some((f) => { const { yaw: t, along, deep } = fixtureFrame(f), c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t)); return Math.abs(r.x - f.x) < (along * c + deep * s) / 2 + 0.1 && Math.abs(r.z - f.z) < (along * s + deep * c) / 2 + 0.1; }); };
    for (const k of [m, m + 0.25]) for (const t of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) { const q = { x: at.x + Math.sin(yaw + t) * k, z: at.z + Math.cos(yaw + t) * k }; if (free(q)) return q; }
    return null;
  }
  //: A clear spot in the shop you are in, by its door ({x, z, y}), or null.
  inside(place, side) {
    const S = this.play.shopping?.now; if (!S || String(S.id) !== String(place.id)) return null; const F = S.room.F;
    for (const z of [0.9, 1.3, 1.8, 2.4]) for (const x of [1.1 * side, -1.1 * side, 1.6 * side, -1.6 * side]) { const at = outOf(F, (S.room.plan.doorX || F.doorX || 0) + x, z), q = this.clear(S, at, 0, 0); if (q) return { ...q, y: S.room.floor }; }
    return null;
  }
  //: Nothing stands by the kerb where the van would: what goes by in the lane beside is not in its way.
  vacant(k, f) {
    return !this.play.shownVehicles?.some((v) => {
      if (v.id === this.van?.id) return false;
      const x = v.x - k.x, z = v.z - k.z, along = Math.abs(x * f.ax + z * f.az), out = Math.abs(x * f.ox + z * f.oz);
      return out < 1.9 && along < (/bus|truck|tram/.test(String(v.model)) ? 9.5 : 6);
    });
  }
  //: The van at the kerb and its boxes by it. (It comes while you cannot see the street: from indoors, or from a way off.)
  delivery({ task, place }) {
    const id = `unload:${task.id}`, had = this.sites.get(id); if (had) { had.seen = this.play.now(); return had; }
    const f = this.front(place), P = this.play; if (!f || f.kerb === null || !(P.shopping?.now || far(f, P.at) > 45)) return null;
    for (const side of VAN_ALONG) {
      const k = this.at(f, f.kerb + 1.15, side), pave = this.at(f, f.kerb - 0.7, side - 3.6);
      if (!this.road(k.x, k.z) || this.road(pave.x, pave.z) || this.indoors(pave.x, pave.z) || !this.vacant(k, f)) continue;
      this.van = { id: `van:${task.id}`, model: "delivery_van", x: k.x, z: k.z, yaw: Math.atan2(-f.ax, -f.az), parked: true, speed: 0, place: String(place.id) };
      const things = [0, 1, 2].map((i) => ({ id: `${id}:${i}`, model: BOX, s: 1.15, x: pave.x + f.ax * (i % 2) * 0.62, z: pave.z + f.az * (i % 2) * 0.62, y: null, up: i === 2 ? 0.32 : 0, yaw: Math.atan2(f.ox, f.oz) + (i - 1) * 0.12, n: 0 }));
      const s = { id, act: "unload", target: String(place.id), place, spot: this.back({ x: pave.x + f.ax * 0.3, z: pave.z + f.az * 0.3 }, 0.8, k), to: pave, reach: 2, things, seen: P.now() }; this.sites.set(id, s); return s;
    }
    return null;
  }
  //: The broken window in front of you, low enough to board.
  window() {
    const at = this.play.at; let best = null, bd = 2.3;
    for (const q of this.crime.glass.all()) { const n = q.pane, d = far(n, at); if (q.state === "broken" && d < bd && n.y - n.h / 2 - (n.floor ?? at.y) < 1.7) { bd = d; best = q; } }
    // (With a tool out and glass left in the frame, `R` knocks that out first: play-glass.mjs.)
    return best && best.ragged > 0 && this.crime.glass.hand() ? null : best;
  }
  //: Your hands have the work's own tool in them, not what you carry.
  busyHands() { return Boolean(this.on || this.load); }

  //: What `R` would do here: {id, word, needs?}, or null.
  prompt() {
    const P = this.play, p = this.p(), at = P.at; if (!p || this.busy) return null;
    if (this.on) return this.held || this.on.row.play === "beat" ? null : { id: "work:on", word: this.on.row.label };
    if (this.load) { const d = this.drop(); return d ? { id: "work:drop", word: d.word } : null; }
    if (P.car.active) return null;
    return this.within(at) || this.counter();
  }
  //: The work within reach of you: the nearest you have the tools for, else the nearest; or null.
  within(at = this.play.at) {
    const near = (this.found || []).filter((s) => far(s.spot, at) < (s.reach || REACH)), q = this.window();
    if (q) near.push({ id: `board:${q.id}`, act: "board", target: q.id, spot: { x: q.pane.x, z: q.pane.z }, pane: q });
    const list = near.map((s) => ({ d: far(s.spot, at), o: this.offer(s) })).sort((a, b) => (a.o.id === "work:needs") - (b.o.id === "work:needs") || a.d - b.d); return list[0]?.o || null;
  }
  //: Whether `R` is held for it or tapped, or null for one press.
  how(w) { const row = w.id === "work:on" ? this.on?.row : w.id === "work:do" ? ACT[w.site.act] : null; return ["hold", "aim"].includes(row?.play) ? "hold" : row?.play === "beat" ? "tap" : null; }
  //: Your hands are at work, or could be at once: nobody passing begins to talk to you then (you may still begin).
  taken() { return this.busyHands() || (!this.play.car.active && Boolean(this.p()) && this.within()?.id === "work:do"); }
  offer(site) {
    const row = ACT[site.act], lent = this.task(site.act) || (site.heap && String(this.p().job?.place?.id) === site.heap && this.shift()), lack = lent ? null : missing(this.R, this.p(), row);
    return { id: lack ? "work:needs" : "work:do", word: row.label, ...(lack ? { needs: `needs ${lack}${howToGet(this.p(), row)}` } : {}), site };
  }
  //: At a counter with nothing to pay for: a shift there, or the end of yours.
  counter() {
    const P = this.play, p = this.p(), t = this.crime.robbery.till(); if (!t || P.shopping?.bill?.().lines.length) return null;
    const here = String(p.job?.place?.id) === String(t.place.id);
    // (With a task still to do as well, or there would be no way out of it; not in the first moments, when a second tap of `R` would undo the first.)
    if (p.clocked) return here && p.clocked.floor && (!p.clocked.task || P.now() - (this.began ?? -Infinity) > 15_000) ? { id: "work:off", word: "End your shift" } : null;
    if (P.kitchen?.owns(t.place)) return { id: "work:kitchen", word: "Work in your kitchen", place: t.place };
    if (P.shopping?.shutWord(t.place) || P.world()?.bizAt?.(t.place.id)) return null;
    const own = takenOn(P, t.place.id), role = own?.role || this.trade(t.place); if (!role || askedAt(P, t.place.id)) return null; const J = P.world()?.rungReached?.(p, role) || this.R.jobs.roles[role], held = own;
    return { id: "work:shift", word: `${held ? "Start your shift" : "Ask for work"}: ${held?.title || J.title}, ${this.R.fmt(held?.pay || J.pay)} an hour`, role, place: t.place, held: Boolean(held) };
  }
  //: (Only a trade the rules let a player have: a pharmacy's and a bank's were offered here and then refused.
  //: And only one the world's own record of the place has: it goes by that, and some shops are another kind there.)
  //: (A cook only where there is a kitchen to work: a bar that serves food besides has none of its own.)
  trade(place) { const own = new Set((place.shops || []).map((s) => `shop:${s}`)), first = `shop:${place.shops?.[0]}`, J = this.R.jobs.roles, keys = this.play.record?.(String(place.id))?.keys, there = keys && new Set(keys), T = TRADES.filter((r) => this.R.jobs.player_jobs.includes(r) && (r !== "cook" || this.play.kitchen?.has(place)) && (!there || J[r].at.some((k) => there.has(k)))); return (T.includes("cook") && J.cook.at.includes(first) ? "cook" : null) || T.find((r) => J[r].at.includes(first)) || T.find((r) => J[r].at.some((k) => own.has(k))) || null; }
  //: Where what you carry goes, if you are there.
  drop() {
    const L = this.load, at = this.play.at; if (!L) return null;
    if (L.act === "unload") { const f = this.front(L.place), S = this.play.shopping?.now, to = this.inside(L.place, 1); if (to) return { word: "Set the box down", to: { ...to, x: to.x, z: to.z } }; const d = this.at(f, f.wall + 0.6, 1.3); return !S && far(d, at) < 2.4 ? { word: "Set the box down", to: { ...d, y: null } } : null; }
    const c = L.act !== "rubbish" && this.cansNear(2.6)[0]; if (c) return { word: "Put the bag in the litter can", to: null, at: c };
    if (this.play.shopping?.now || !L.place) return null; const k = this.play.kerbNear(at.x, at.z, 1.5), f = this.front(L.place);
    return k && f && far(f, at) < 25 ? { word: "Leave the bag at the kerb", to: { x: k.x + k.nx * 0.5, z: k.z + k.nz * 0.5, y: null } } : null;
  }

  // ---- doing it ---------------------------------------------------------------------------------------
  async act(body) {
    switch (body.act) {
      case "work_hold": this.held = Boolean(body.on); if (!this.held && this.on) this.on.letGo = this.play.now(); return { ok: true };
      case "work_beat": return this.beat(Number(body.off));
      case "work_aim": return this.aim(Number(body.u), Number(body.v));
      case "work_off": return this.stop();
      default: return null;
    }
  }
  async doIt(w) {
    if (this.busy) return { ok: false, error: "one thing at a time" };
    if (w.id === "work:needs") return { ok: false, error: w.needs };
    this.busy = true;
    try {
      if (w.id === "work:on") { this.held = true; return { ok: true }; }
      if (w.id === "work:shift") { if (w.held) return await this.clockIn(w); const r = await start(this.play, { id: String(w.place.id), role: w.role, place: jobAt(this.play, w.place.id)?.place || w.place.name }, w.place); this.play.notify(r.said || r.error); return r; }
      if (w.id === "work:kitchen") return await this.play.kitchen.start({ place: w.place });
      if (w.id === "work:off") return await this.clockOut();
      if (w.id === "work:drop") return await this.putDown();
      return await this.begin(w.site);
    } finally { this.busy = false; }
  }
  //: Talk is taken leave of as the work begins (LivePlay's bar opens no other till the hands are free).
  hush() { const P = this.play, B = P.bar; if (!B?.talkingTo) return; this.hushed = P.now(); const way = P.talk.hints.find((h) => h.word === "Leave"); if (way) B.pick(way.id); else B.end(); }
  async begin(site) {
    const P = this.play, row = ACT[site.act], lift = row.play === "carry";
    if (!lift || !site.begun) {
      const r = await this.tell(row.id, { do: "begin", target: site.target, place: site.place ? { id: String(site.place.id) } : null, x: P.at.x, z: P.at.z, who: site.who || null });
      if (!r.ok) { P.notify(r.error); return r; }
      site.begun = true; site.units = r.units; await P.fresh?.();
    }
    this.hush();
    if (lift) { const t = site.things.pop(); this.lifted = P.now(); this.load = { act: row.id, model: t?.model || BOX, s: t?.s || 1, big: row.id === "unload", place: site.place, site, face: t && row.id === "unload" ? facing(P.at, t) : null }; return { ok: true, lifted: true }; }
    this.held = true;
    this.on = { row, site, units: site.units, done: 0, k: 0, at: { x: P.at.x, z: P.at.z }, face: facing(P.at, site.to || site.things?.[0] || site.spot), letGo: null, sending: false, hits: 0, clip: null };
    if (row.id === "sweep") this.on.heap = site.heapAt;
    return { ok: true, units: site.units };
  }
  //: A piece of it done: told to the world, and shown.
  async piece() {
    const o = this.on, P = this.play; if (!o || o.sending) return { ok: false }; o.sending = true;
    const r = await this.tell(o.row.id, { do: "unit", target: o.site.target, place: o.site.place ? { id: String(o.site.place.id) } : null }); o.sending = false;
    if (this.on !== o) return r;
    if (!r.ok) { if (/not finished/.test(r.error || "")) return r; P.notify(r.error); this.on = null; return r; }
    const k = o.done; o.done = r.done; o.k = 0; this.shown(o, k); if (r.finished) await this.finished(o, r);
    return r;
  }
  shown(o, k) {
    const P = this.play, s = o.site, t = s.things?.[k];
    if (o.row.id === "sweep" && t) { const a = chance(t.id, "heap") * 6.283; Object.assign(t, { x: o.heap.x + Math.cos(a) * 0.16, z: o.heap.z + Math.sin(a) * 0.16, n: t.n + 1 }); }
    if (o.row.id === "litter") s.things.shift();
    if (o.row.id === "stock") { const S = P.shopping.now; if (S && s.holes[k] !== undefined) S.gone.delete(s.holes[k]); P.sounds.hear("till_beep", null, { db: -30 }); }
    if (o.row.id === "board") { o.boards = Math.floor(o.done / o.row.units); }
  }
  async finished(o, r) {
    const P = this.play, s = o.site; this.on = null; this.sites.delete(s.id);
    for (const f of s.films || []) if (f.kind === "wet") (this.wet ||= []).push({ film: f, until: P.now() + WET_MS });
    if (o.row.id === "wash_car" && r.paid) P.notify(`${r.from} pays you ${this.R.fmt(r.paid)} for washing their car.`);
    if (o.row.id === "sweep") { const id = `heap:${s.target}`; this.sites.set(id, { id, act: "litter", target: id, spot: this.back(o.heap, 0.6, s.to), to: o.heap, things: s.things, heap: s.target, place: s.place, seen: P.now() }); }
    if (o.row.id === "litter") this.load = { act: "litter", model: BAG, s: 1, big: false, place: s.place || null };
    if (o.row.id === "board") { const q = this.crime.glass.of(s.target); if (q) this.crime.glass.had.set(s.target, { ...q, state: "boarded", hole: null, ragged: 0 }); if (r.paid) P.notify(`Boarded up. The owner pays you ${this.R.fmt(r.paid)}.`); }
    if (DONE[o.row.id]) P.notify(`${DONE[o.row.id]}${this.tipped(r)}`);
    await P.fresh?.();
  }
  tipped(r) { return r.tip > 0 ? ` Tip: ${this.R.fmt(r.tip)}.` : ""; }
  async putDown() {
    const L = this.load, d = this.drop(), P = this.play; if (!L || !d) return { ok: false, error: "not here" };
    if (L.act !== "litter") {
      const r = await this.tell(L.act, { do: "unit", target: L.site.target, place: { id: String(L.place.id) } }); if (!r.ok) { P.notify(r.error); return r; }
      if (r.finished) { this.sites.delete(L.site.id); P.notify(`${DONE[L.act]}${this.tipped(r)}`); if (this.van) this.van.leaves = true; await P.fresh?.(); }
    }
    if (d.to) { const n = this.left.filter((q) => far(q, d.to) < 0.4).length; this.left.push({ id: `left:${P.now()}`, model: L.model, s: L.s, ...d.to, up: L.big ? n * 0.32 : 0, x: d.to.x + (L.big ? 0 : n * 0.5), yaw: P.at.yaw, n: 0, until: P.now() + LEFT_MS }); }
    this.load = null; this.set = P.now(); return { ok: true, down: true };
  }
  //: Pointed there, ``u`` and ``v`` of the film (0 to 1), with the key down.
  aim(u, v) {
    const o = this.on, T = o && TOOLS[o.row.id]; if (!T || !this.held) return { ok: false, error: "nothing to point at" };
    const now = this.play.now(); for (const f of o.site.films) stroke(f, u, v, now, T); this.pointed(); return { ok: true };
  }
  //: As many pieces done as the film shows, when the world will have them (it keeps the pace).
  pointed() { const o = this.on; if (o?.site.films && !o.sending && piecesOf(o.site.films[0], o.units) > o.done) this.piece(); }
  async beat(off) {
    const o = this.on; if (!o || o.row.play !== "beat") return { ok: false, error: "nothing to tap for" };
    const now = this.play.now(); if (now - (o.tapped || -Infinity) < 300) return { ok: false, error: "too fast" }; o.tapped = now;
    if (!(Math.abs(off) <= BEAT.ok * (this.play.able?.able().can.sure_hands ? 1.5 : 1))) { o.miss = (o.miss || 0) + 1; return { ok: true, hit: false }; }
    this.play.sounds.hear("crash_small", o.site.spot, { db: -16 }); const r = await this.piece(); return { ok: r.ok, hit: r.ok, finished: r.finished };
  }
  async stop() { const had = this.on; this.on = null; this.held = false; if (had) await this.tell(had.row.id, { do: "drop" }); return { ok: true }; }

  // ---- a shift ------------------------------------------------------------------------------------------
  //: Where each act can be done at a place: {act: {x, z}}.
  spots(place) {
    const f = this.front(place), S = this.play.shopping?.now, out = {}; if (!f) return out;
    out.sweep = this.pave(f, 1.2); if (windowSite("w", this.crime.glass.panes, f)) out.windows = out.sweep; if (pavementSite("h", f)) out.hose = out.sweep; if (f.kerb !== null) { out.rubbish = { x: f.x, z: f.z }; out.unload = this.at(f, f.kerb - 0.7, -3.6); }
    // (A clothes shop's goods hang: there is no shelf there to fill, and the task was given all the same, with nothing found for it. 31 December 2026.)
    if (S && String(S.id) === String(place.id) && fillable(S).length) out.stock = { x: this.play.at.x, z: this.play.at.z };
    out.counter = { x: this.play.at.x, z: this.play.at.z }; return out;
  }
  //: (A place with a kitchen: the work is its own game, play-kitchen.mjs.)
  async clockIn({ role, place, quiet = false }) {
    const P = this.play; if (P.kitchen?.cooks(role, place)) return P.kitchen.start({ role, place, quiet });
    const spots = this.spots(place), r = await P.send("start_work", { place: { id: String(place.id), x: place.x, z: place.z }, role, floor: true, spots, can: Object.keys(spots).filter((k) => k !== "counter") });
    if (!r.ok) { if (!quiet) P.notify(r.error); return r; }
    this.began = P.now(); P.jobGoal = null; const said = `You are at work: ${r.job?.title || this.R.jobs.roles[role].title}, ${this.R.fmt(r.job?.pay ?? this.R.jobs.roles[role].pay)} an hour. Your first task is on its way: follow the gold arrow and hold R there.`;
    if (!quiet) P.notify(said); await P.fresh?.(); return { ...r, said };
  }
  //: Inside where you are on a shift that began at its door: what there is to do in there is handed out as well.
  async came(id) {
    const P = this.play, p = this.p(), pl = P.live.roster.places.get(String(id)); if (!pl || !p?.clocked?.floor || String(p.job?.place?.id) !== String(id)) return;
    const spots = this.spots(pl), can = Object.keys(spots).filter((k) => k !== "counter"); if (can.every((k) => p.clocked.can?.includes(k))) return;
    await P.send("start_work", { place: { id: String(id), x: pl.x, z: pl.z }, role: p.job.role, floor: true, spots, can }); await P.fresh?.();
  }
  async clockOut() { const P = this.play; if (P.kitchen?.open) return P.kitchen.end(); const r = await P.send("clock_out", {}); if (!r.ok) { P.notify(r.error); return r; } P.notify(r.net > 0 ? `Your shift is over. Paid ${this.R.fmt(r.net)}.` : "Your shift is over."); this.van = this.van && { ...this.van, leaves: true }; await P.fresh?.(); return r; }
  //: What to do next on a shift, in words: what, how far, and which key.
  nextWord() {
    const c = this.shift(); if (!c) return this.p()?.clocked ? "You are at work" : null;
    if (this.on) return this.on.row.play === "beat" ? "Tap R in time" : this.on.row.play === "aim" ? "Hold R and point with the mouse" : "Hold R till it is done";
    const g = this.goal(c.task), word = inWords(g.task || c.task?.label), at = this.play.at; if (!word) return "Your next task is on its way. To stop, press R at the counter";
    if (!Number.isFinite(g.x)) return word; const m = far(g, at); return m > REACH ? `${word}: ${Math.round(m)} m away, follow the gold arrow` : `${word}: ${this.load ? "press R" : "hold R"}`;
  }
  //: Why `R` does nothing here, said when it is pressed all the same (never twice in a few seconds).
  whyNot() {
    const P = this.play, p = this.p(), now = P.now(); if (!p || this.busyHands() || P.car.active || now - (this.toldWhy ?? -Infinity) < 5000) return; this.toldWhy = now;
    if (this.shift()) return P.notify(this.nextWord());
    const here = jobAt(P, placeIn(P)); if (here?.can) return P.notify(here.mine ? "Your shift has not started: press R at the counter." : "You need a job here first: ask at the counter.");
    const bin = (this.found || []).filter((s) => s.act === "litter").sort((a, b) => far(a.spot, P.at) - far(b.spot, P.at))[0], lack = bin && missing(this.R, p, ACT.litter);
    if (bin && !lack) { P.jobGoal = { spot: bin.spot, word: ACT.litter.label, t: now }; return P.notify(`Nothing to do right here. There is litter to pick up ${Math.round(far(bin.spot, P.at))} m away: follow the gold arrow.`); }
    const j = p.job ? null : jobsNear(P, 12).find((q) => q.can); if (j) return P.notify(`Nothing to do right here. ${j.place}, ${j.metres} m away, is hiring: ${j.title}.${lack ? " With a trash bag (your phone's shop has them) you can also pick up litter." : ""}`);
    P.notify(p.job ? `Nothing to do right here. Your job is at ${jobAt(P, p.job.place?.id)?.place || p.job.place?.name || "your workplace"}.` : "Nothing to do right here.");
  }
  //: What is said by a door that has work, or in the shop away from its counter: for some seconds each time you come up.
  sign() {
    const word = this.signNow(), t = this.play.now(); if (!word) { if (this.told && t - this.told.seen > 4000) this.told = null; return null; }
    if (this.told?.word !== word) this.told = { word, from: t }; this.told.seen = t; return t - this.told.from < SIGN_MS || word.startsWith("You work here") ? word : null;
  }
  signNow() {
    const P = this.play, p = this.p(); if (!p || p.clocked || this.busyHands() || P.hold || P.moment) return null;
    const S = placeIn(P), j = S && jobAt(P, S); if (S) return j?.can && !P.shopping.bill?.().lines.length ? (j.mine ? "You work here. Press R at the counter to start" : `Hiring: ${j.title}, ${this.R.fmt(j.pay)} an hour. Ask at the counter`) : null;
    return signNear(P)?.word || null;
  }
  //: The shelf to be filled is chosen once you are in the shop with it.
  async ready() {
    const t = this.task("stock"), S = this.play.shopping?.now; if (!t || t.task.item || this.readying === `${t.task.id}:${t.task.since}` || !S || String(S.id) !== String(t.place?.id)) return;
    this.readying = `${t.task.id}:${t.task.since}`;
    const list = fillable(S).sort((a, b) => hash32(t.task.id, a) - hash32(t.task.id, b));
    for (const item of list.slice(0, 6)) { const r = await this.tell("stock", { do: "ready", place: { id: S.id }, item, n: ACT.stock.units }); if (r.ok) { this.play.shopping.off(r.item, r.more); await this.play.fresh?.(); if (this.look().some((s) => s.act === "stock")) return; } }
  }

  step(dt = 0.1) {
    const P = this.play, now = P.now(); if (!this.p()) return;
    if (P.hold || P.moment || P.courtroom.active) { if (this.on) this.stop(); this.load = null; return; }
    if (now - (this.lookedAt ?? -Infinity) > 400) { this.lookedAt = now; this.found = this.look(); this.ready(); this.left = this.left.filter((q) => now < q.until); for (const [k, s] of this.sites) if (now - s.seen > 30_000 && !s.heap && s !== this.on?.site && s !== this.load?.site) this.sites.delete(k); }
    if (this.van?.leaves && (far(this.van, P.at) > 60 || P.shopping?.now)) this.van = null;
    if (this.busyHands() && P.bar?.talkingTo && now - (this.hushed ?? now) > 6000) P.bar.end();
    const o = this.on; if (!o) return;
    if (far(o.at, P.at) > (o.row.play === "aim" ? AIM_M : 1.6) || (o.row.play !== "beat" && !this.held && now - (o.letGo ?? now) > WAIT_MS)) { this.stop(); return; }
    if (o.row.play === "hold" && this.held && !o.sending) { o.k = Math.min(1, o.k + dt / (o.row.unit_s * (this.play.able?.able().fx.work_time ?? 1))); if (o.k >= 1) this.piece(); }
    if (o.row.play === "aim") this.pointed();
    if (o.row.play === "beat" && now - (o.tapped ?? (o.tapped = now - 300)) > 12_000) this.stop();
  }

  snapshot() {
    const P = this.play, now = P.now(), at = P.focus(), o = this.on, c = this.shift(), p = this.p(), things = [];
    for (const s of this.found || []) if (s !== this.load?.site || s.things.length) things.push(...s.things); things.push(...this.left.filter((q) => far(q, at) < TOLD_M));
    const holding = o && (o.row.play === "beat" || this.held), T = TOOLS[o?.row.id] || {}, films = [...new Set([...(this.found || []), ...(o ? [o.site] : [])])].flatMap((s) => (s.films || []).filter((f) => f.kind !== "wet" || s === o?.site)); this.wet = (this.wet || []).filter((q) => now < q.until); films.push(...this.wet.map((q) => ({ ...q.film, strength: Math.min(1, (q.until - now) / 20_000) })));
    const clip = { sweep: "Sweep", board: "Hammer" }[o?.row.id] || T.clip || null, each = { litter: "PickUpFloor", stock: o && this.high(o) ? "ReachUp" : "PutOnShelf" }[o?.row.id] || null;
    const next = c ? { on: true, title: p.job.title, task: c.task?.label || null, ...this.goal(c.task) } : p ? { ...whatNext(P), on: false } : null, way = next?.title ? next : null;
    return {
      on: o ? { act: o.row.id, play: o.row.play, word: o.row.label, k: Math.round((o.done + (o.row.play === "hold" ? o.k : 0)) / o.units * 1000) / 1000, done: o.done, of: o.units, held: Boolean(holding), clip: holding ? clip : null, each: holding ? each : null,
        hand: { sweep: "push_broom", board: "ph_cross_pein_hammer", litter: BAG, stock: o.site.hand }[o.row.id] || T.hand || null, aim: o.site.films?.[0].id || null, jet: T.jet || null, rope: o.site.rope || null, face: o.face, beat: o.row.play === "beat" ? { every_ms: BEAT[o.row.id], ok_ms: BEAT.ok } : null } : null,
      load: this.load ? { model: this.load.model, big: this.load.big, s: this.load.s, face: this.load.face ?? null } : null, did: now - (this.lifted ?? -1e9) < 900 ? "lift" : now - (this.set ?? -1e9) < 900 ? "set" : null,
      shift: way && { ...way, title: inWords(way.title), task: inWords(way.task) }, sign: now - (this.signAt ?? -Infinity) > 400 ? (this.signAt = now, this.signed = this.sign()) : this.signed ?? null,
      films: films.slice(0, 12).map(toldFilm), at: p && !p.clocked ? [...(p.job && !p.job.business ? [String(p.job.place?.id)] : []), ...Object.keys(p.welcome || {})] : [], things: things.slice(0, 60).map(({ until, ...t }) => t), boards: o?.row.id === "board" ? { id: o.site.target, n: o.boards || 0 } : null };
  }
  //: What to go to next on a shift, and where: what you carry to its place, the heap you swept, then the task.
  goal(task) {
    const L = this.load, S = this.play.shopping?.now, heap = (this.found || []).find((q) => q.heap);
    if (L?.place) {
      const f = this.front(L.place); if (!f) return {}; const inn = L.act === "unload" && this.inside(L.place, 1), q = inn || this.at(f, L.act === "unload" ? f.wall + 1.2 : (f.kerb ?? f.wall + 2) - 0.6, L.act === "unload" ? 0 : 2.6);
      return { task: L.act === "unload" ? "Take the box in" : "Take the bag to the kerb", x: q.x, z: q.z, face: L.act === "unload" ? Math.atan2(f.ox, f.oz) : Math.atan2(-f.ox, -f.oz) };
    }
    const s = heap || (task && (this.found || []).find((q) => q.act === task.act));
    // (The van comes while you cannot see the street, and only where there is room for it: till then, be in the shop.)
    if (!s && task?.act === "unload") return { task: this.play.shopping?.now ? "A delivery is on its way" : "A delivery is on its way: be in the shop" };
    if (!s?.spot) return Number.isFinite(task?.x) ? { x: task.x, z: task.z } : {};
    const to = s.to || s.things?.[0]; return { ...(heap ? { task: ACT.litter.label } : {}), x: s.spot.x, z: s.spot.z, ...(to && far(to, s.spot) > 0.05 ? { face: facing(s.spot, to) } : {}) };
  }
  high(o) { const S = this.play.shopping?.now, g = S?.goods[o.site.holes?.[o.done]]; return Boolean(g && g.y - S.room.floor > 1.3); }
}
const P_MODEL = (S, play, sku) => { const m = play.shopping.told()?.items[sku]?.model; return m ? m.replace(/-/g, "_") : null; };
export { askForJob, boardsFor };
