// The living city for Unreal, on this machine (docs/146-unreal-live-city.md):
//
//     node server/live/serve.mjs [port] [--area built|marina] [--parent <pid>]
//                                                (default 8791, on 127.0.0.1 only; --parent: stops with it)
//
// The page's own people, traffic and buses (sim.mjs) stepped ten times a second on the game's
// clock round wherever the Unreal player is, and the city server's economy (economy.mjs) for the
// player's commands. Unreal's AKerbsideLiveCity polls it:
//
//   GET  /live            the snapshot: {t, clock, people, vehicles, economy, ...} in the page's
//                         metres; /live?frame=ue in Unreal's (cm; x east, y south, z up; yaw in
//                         degrees), which is what the plugin asks for.
//   GET  /hoops, POST /hoops   the basketball courts and the port their games are played on (hoops.mjs, docs/181);
//   GET  /health          {ok, ready, ...}: answered at once, while the district is still loading.
//   POST /command         {op: "player", x, z, yaw, speed, driving} (or {op: "player", ue: {x, y,
//                         z, yaw}} in Unreal's frame) -- where the player is, each step;
//                         (``ue.speed``, ``ue.vx``, ``ue.vy`` in cm/s); {command, args} -- a player's command to the city (CityWorld: "status",
//                         "buy", "take_job", ...), answered as the city server answers;
//                         {op: "wallet"} / {op: "shops"} -- read only.
//
// Environment: KERBSIDE_LIVE_PORT, KERBSIDE_LIVE_HOST (127.0.0.1), KERBSIDE_LIVE_STATE (the economy's
// directory; default server/live/state), KERBSIDE_LIVE_CACHE (the district's cache file; default
// server/live/cache/district.json), KERBSIDE_VOICES (recorded lines on this machine, read before the
// store's; default server/live/cache/voices: voices.mjs), KERBSIDE_LIVE_ECONOMY=off (no economy), KERBSIDE_LIVE_AREA=marina
// (the Marina's box only, not City mode's four neighbourhoods). Run it with
// ``node --max-old-space-size=1024`` beside Unreal (the plugin does): the heap settles near 450 MB.
import { filmInUnreal } from "./work-films.mjs";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCity } from "../city/load.mjs";
import { DEFAULT_CACHE, frameOf, loadDistrict } from "./district.mjs";
import { DEFAULT_STATE, LiveEconomy } from "./economy.mjs";
import { LocalVoices, atRate } from "./voices.mjs";
import { GROUND_DIR, readGround } from "./ground.mjs";
import { inSquares } from "./squares.mjs";
import { outsideDoor } from "./home.mjs";
import { HomeEditor } from "./home-editor.mjs";
import { streetDoor } from "./home-plan.mjs";
import { HomeSave } from "./home-save.mjs";
import { HomePlans } from "./seats.mjs";
import { LiveVault } from "./vault.mjs";
import { Tutorial } from "./tutorial.mjs";
import { LiveHoops } from "./hoops.mjs";
import { Faults, plain } from "./parts.mjs";
import { LivePlay } from "./play.mjs";
import { LiveCity } from "./sim.mjs";

export const DEFAULT_PORT = 8791;
//: How often the street is stepped (ms) and the wallet read again for the snapshot (ms).
export const STEP_MS = 100, WALLET_MS = 2000;
//: What you do to somebody is in the very next snapshot, not in the one of the next tenth of a second: the city steps at once after it, but
//: for what only asks for something (a list, a page), and never twice within so long (ms).
export const STEP_LEAST_MS = 25, ASKS_ONLY = /^(cars|crash|map|phone|look|scene|sounds?|shop_look)$/;
//: A step's allowance for working out new routes (ms; the page's is 4 a 16 ms frame).
export const PLAN_MS = 15;
//: Recorded lines' samples a second (KerbsidePlay.cpp VoiceHz).
const VOICE_HZ = 24_000;
const HEADERS = Object.freeze({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });

// ---- Unreal's frame ------------------------------------------------------------------------------
//
// The page: metres, x east, y up, z south; a heading ``yaw`` faces (-sin yaw, -cos yaw) in (x, z).
// Unreal: centimetres, x east, y south, z up (tools/unreal/apply_world_changes.py to_ue); a yaw of
// psi degrees faces (cos psi, sin psi) in (x, y).

let drawnDoors = null;
const homeDoors = () => { try { drawnDoors ||= JSON.parse(readFileSync(new URL("./home-doors.json", import.meta.url), "utf8")).homes; } catch { drawnDoors = {}; } return drawnDoors; };

//: A page yaw (radians) as Unreal's (degrees), and back.
export const yawToUe = (yaw) => (Math.atan2(-Math.cos(yaw), -Math.sin(yaw)) * 180) / Math.PI;
export const yawFromUe = (deg) => { const r = (deg * Math.PI) / 180; return Math.atan2(-Math.cos(r), -Math.sin(r)); };
const r1 = (v) => Math.round(v * 10) / 10 + 0;   // (+ 0: never -0 in the JSON)
//: A snapshot's people and vehicles in Unreal's frame (``y`` the page's height, when it has one).
export function inUnreal(snap) {
  const one = (q) => ({ ...q, x: r1(q.x * 100), y: r1(q.z * 100), z: q.y === null || q.y === undefined ? null : r1(q.y * 100), yaw: r1(yawToUe(q.yaw)), speed: r1((q.speed || 0) * 100), ...(q.turn ? { turn: r1((-q.turn * 180) / Math.PI) } : {}) });
  return { ...snap, frame: { ...snap.frame, units: "cm", x: "east", y: "south", z: "up", yaw: "degrees" }, player: { said: snap.player.said, x: r1(snap.player.x * 100), y: r1(snap.player.z * 100) },
    lights: (snap.lights || []).map((q) => ({ x: r1(q.x * 100), y: r1(q.z * 100), ways: q.ways })), home: snap.home ? { ...snap.home, x: r1(snap.home.x * 100), y: r1(snap.home.z * 100), yaw: r1(yawToUe(snap.home.yaw)) } : null,
    people: snap.people.map((q) => ({ ...one(q), ...(q.lift ? { lift: r1(q.lift * 100) } : {}), ...(q.seat_h ? { seat_h: r1(q.seat_h * 100) } : {}) })), vehicles: snap.vehicles.map(one), ...(snap.play ? { play: playInUnreal(snap.play) } : {}) };
}
//: What becomes of the player (play.mjs), in Unreal's frame. A box's sizes: along x (its width), y
//: (its depth) and z (its height), turned about the upright.
export function playInUnreal(p) {
  const at = (q) => (Number.isFinite(q.x) ? { ...q, x: r1(q.x * 100), y: r1(q.z * 100), z: Number.isFinite(q.y) ? r1(q.y * 100) : null } : q);
  const placed = (q) => ({ ...at(q), yaw: r1(yawToUe(q.yaw)) });
  return { ...p, you: { ...p.you, place: p.you.place ? placed(p.you.place) : null }, court: p.court ? courtInUnreal(p.court) : null,
    boxes: p.boxes.map((b) => ({ ...at(b), yaw: r1((-b.yaw * 180) / Math.PI), sx: r1(b.sx * 100), sy: r1(b.sz * 100), sz: r1(b.sy * 100) })),
    ...(p.phone?.map ? { phone: phoneInUnreal(p.phone) } : {}), ...(p.way ? { way: wayInUnreal(p.way) } : {}), ...(p.map ? { map: mapInUnreal(p.map) } : {}),
    ...(p.crime ? { crime: crimeInUnreal(p.crime) } : {}), ...(p.work ? { work: workInUnreal(p.work) } : {}),
    ...(p.asks ? { asks: asksInUnreal(p.asks) } : {}), ...(p.race ? { race: { ...p.race, ...(p.race.put ? { put: placed(p.race.put) } : {}), ...(p.race.by ? { by: placed(p.race.by) } : {}) } } : {}), sounds: { steady: p.sounds.steady.map(at), once: p.sounds.once.map(at) }, say: p.say.map(at) };
}
//: The courthouse: where it stands, your chair in it, and its doors and lamps from its own corner (cm; play-court.mjs).
export function courtInUnreal(c) {
  const cm = (v) => r1(v * 100), k = c.chair;
  return { x: cm(c.x), y: cm(c.z), z: cm(c.y), chair: k ? { x: cm(k.x), y: cm(k.z), z: cm(k.y), yaw: r1(yawToUe(k.yaw)) } : null,
    doors: (c.doors || []).map((d) => ({ id: d.id, x: cm(d.x), y: cm(d.z), across: d.across, wide: cm(d.wide), high: cm(d.high), leaves: d.leaves, gate: d.gate })), lamps: (c.lamps || []).flatMap((q) => [cm(q.x), cm(q.z), cm(q.y), cm(q.r)]),
    fills: (c.fills || []).flatMap((q) => [cm(q.x), cm(q.z), cm(q.y), cm(q.r), q.lux]) };
}
//: The phone's page with its map in cm, and the way it shows over the street (phone-maps.mjs Guide).
export function phoneInUnreal(phone) {
  const M = phone?.map; if (!M) return phone;
  return { ...phone, map: { route: (M.route || []).flatMap(([x, z]) => [Math.round(x * 100), Math.round(z * 100)]), reach: M.reach * 100, lines: M.lines.flatMap(([a, b, c, d, main]) => [a * 100, b * 100, c * 100, d * 100, main].map(Math.round)), pins: M.pins.map((q) => ({ ...q, x: r1(q.x * 100), y: r1(q.z * 100), z: null })) } };
}
export const wayInUnreal = (w) => ({ ...w, x: r1(w.x * 100), y: r1(w.z * 100), z: null, tx: r1(w.tx * 100), ty: r1(w.tz * 100), tz: null });
//: The corner map (corner-map.mjs): where its marks and its middle are in cm, how far it reaches in cm. (Its streets and its way
//: stay in tenths of a metre: whole numbers, and fewer of them.)
export const mapInUnreal = (m) => ({ ...m, half: m.half * 100, ...(m.cops ? { cops: m.cops.map(({ z, ...q }) => ({ ...q, x: r1(q.x * 100), y: r1(z * 100) })) } : {}), ...(m.search ? { search: { x: r1(m.search.x * 100), y: r1(m.search.z * 100), r: r1(m.search.r * 100) } } : {}), ...(m.marks ? { marks: m.marks.map(({ z, ...q }) => ({ ...q, x: r1(q.x * 100), y: r1(z * 100) })) } : { x: r1(m.x * 100), y: r1(m.z * 100), z: null }) });
//: The work button in cm (play-work.mjs): a thing with no height of its own lies on the ground (``z`` null), ``up`` over it.
export function workInUnreal(w) {
  const cm = (v) => r1(v * 100), at = (q) => (Number.isFinite(q.x) ? { x: cm(q.x), y: cm(q.z), z: Number.isFinite(q.y) ? cm(q.y) : null } : {});
  return { ...w, load: w.load ? { ...w.load, face: Number.isFinite(w.load.face) ? r1(yawToUe(w.load.face)) : null } : null, on: w.on ? { ...w.on, face: Number.isFinite(w.on.face) ? r1(yawToUe(w.on.face)) : null } : null, shift: w.shift ? { ...w.shift, ...at(w.shift), face: Number.isFinite(w.shift.face) ? r1(yawToUe(w.shift.face)) : null } : null,
    films: (w.films || []).map(filmInUnreal),
    things: w.things.map((q) => ({ ...q, ...at(q), up: cm(q.up || 0), yaw: r1((-q.yaw * 180) / Math.PI) })) };
}
//: Broken panes, loose things and throws in cm: a pane's ``yaw`` is the way out of it.
export function crimeInUnreal(c) {
  const cm = (v) => r1(v * 100), at = (q) => ({ x: cm(q.x), y: cm(q.z), z: Number.isFinite(q.y) ? cm(q.y) : null });
  return { ...c, glass: (c.glass || []).map(({ nx, nz, hole, ...q }) => ({ ...q, ...at(q), w: cm(q.w), h: cm(q.h), u: cm(q.u), v: cm(q.v), sill: Number.isFinite(q.sill) ? cm(q.sill) : null, floor: Number.isFinite(q.floor) ? cm(q.floor) : null, yaw: r1((Math.atan2(nz, nx) * 180) / Math.PI), hole: hole ? [hole.u0, hole.u1, hole.v0, hole.v1].map(cm) : null })),
    low: (c.low || []).map(({ nx, nz, ...q }) => ({ ...q, ...at(q), w: cm(q.w), h: cm(q.h), yaw: r1((Math.atan2(nz, nx) * 180) / Math.PI) })),
    loose: (c.loose || []).map((q) => ({ ...q, ...at(q) })), throws: (c.throws || []).map((q) => ({ ...q, from: at(q.from), v: at(q.v), end: at(q.end) })),
    ...(c.drawer ? { drawer: at(c.drawer) } : {}), shots: (c.shots || []).map((q) => ({ ...q, from: at(q.from), to: at(q.to) })) };
}
//: What the player did, its place in Unreal's cm (``ue``) as the page's metres.
export const actFrom = (body) => (body.ue && Number.isFinite(body.ue.x) ? { ...body, x: body.ue.x / 100, z: body.ue.y / 100 }
  : body.doorUe ? { ...body, door: { x: body.doorUe.x / 100, y: body.doorUe.z / 100, z: body.doorUe.y / 100, nx: body.doorUe.nx, nz: body.doorUe.ny, ...(body.lampsUe ? { lamps: body.lampsUe.map(([x, y]) => ({ x: x / 100, z: y / 100 })) } : {}), ...(body.meUe ? { me: { x: body.meUe[0] / 100, z: body.meUe[1] / 100 } } : {}) } } : body);
//: What a click does something with and where you sit (asks.mjs), in cm; ``z`` the floor there.
export function asksInUnreal(a) {
  const cm = (v) => r1(v * 100), one = (q) => ({ ...q, x: cm(q.x), y: cm(q.z), z: Number.isFinite(q.y) ? cm(q.y) : null, ...(Number.isFinite(q.up) ? { up: cm(q.up), r: cm(q.r) } : {}), ...(Number.isFinite(q.yaw) ? { yaw: r1(yawToUe(q.yaw)), h: cm(q.h) } : {}), ...(Number.isFinite(q.front) ? { front: cm(q.front) } : {}) });
  return { ...a, uses: a.uses.map(one), sit: a.sit ? one(a.sit) : null };
}
//: The shop you are in and its goods (shop-room.mjs told), each [product, x, y, z, yaw] in Unreal's frame.
export function shopInUnreal(t) {
  const skus = Object.keys(t.items), at = new Map(skus.map((s, i) => [s, i]));
  return { id: t.id, n: t.n, name: t.name, items: skus.map((sku) => ({ sku, ...t.items[sku] })), goods: t.goods.flatMap((g) => [at.get(g.sku), r1(g.x * 100), r1(g.z * 100), r1(g.y * 100), r1((-g.yaw * 180) / Math.PI)]) };
}
//: Where the player is from a command: the page's metres, or Unreal's cm under ``ue``.
export function playerFrom(body) {
  if (body?.ue && Number.isFinite(body.ue.x) && Number.isFinite(body.ue.y)) {
    const u = body.ue;
    return { x: u.x / 100, z: u.y / 100, y: Number.isFinite(u.z) ? u.z / 100 : null, yaw: Number.isFinite(u.yaw) ? yawFromUe(u.yaw) : 0, look: Number.isFinite(u.look) ? yawFromUe(u.look) : null,
      speed: Number.isFinite(u.speed) ? u.speed / 100 : 0, vx: Number.isFinite(u.vx) ? u.vx / 100 : 0, vz: Number.isFinite(u.vy) ? u.vy / 100 : 0, driving: Boolean(body.driving), how: u.how, did: u.did ? { ...u.did, rise: (Number(u.did.rise) || 0) / 100 } : null };
  }
  return { x: body?.x, z: body?.z, y: body?.y ?? null, yaw: body?.yaw ?? 0, look: body?.look ?? null, speed: body?.speed ?? 0, vx: body?.vx ?? 0, vz: body?.vz ?? 0, driving: Boolean(body?.driving), how: body?.how, did: body?.did };
}

// ---- the sidecar ---------------------------------------------------------------------------------

export class LiveSidecar {
  //: ``area``: null (City mode's whole area, as the page plays it) "built" (the squares in Unreal's map: squares.mjs) or "marina" (the Marina's box only:
  //: about half the memory). ``planMs``: a step's allowance for new routes (sim.mjs).
  constructor({ cachePath = DEFAULT_CACHE, state = DEFAULT_STATE, economy = true, area = null, planMs = PLAN_MS, now = () => Date.now(), log = console.log, log_file = null } = {}) {
    Object.assign(this, { cachePath, state, wantEconomy: economy, area, planMs, now, log });
    //: What went wrong, and what was put out for it (parts.mjs); ``log_file``: the helper's own words, for its output goes nowhere when Unreal started it.
    this.faults = new Faults({ file: log_file, log, play: () => this.city?.play });
    this.ready = false; this.error = null; this.city = null; this.economy = null; this.snap = null; this.text = null; this.ueText = null;
    //: The player's own record as the books have it.
    this.record = null;
    this.wallet = null; this.walletAt = -Infinity; this.shops = []; this.started = now(); this.stepMs = 0; this.worstStepMs = 0;
  }
  //: The district (from the cache when it can), the city on it, the economy beside it.
  load() {
    const { R, canon } = loadCity();
    // (The packed game's own first morning: packed.mjs beganAt.)
    if (process.env.KERBSIDE_LIVE_EPOCH) R.clock = { ...R.clock, epoch: process.env.KERBSIDE_LIVE_EPOCH, shift_s: (Date.parse(process.env.KERBSIDE_LIVE_EPOCH) - Date.parse(R.clock.epoch)) / 1000 };
    const ground = readGround(GROUND_DIR, frameOf(canon.projection));
    const district = loadDistrict({ R, canon, cachePath: this.cachePath, area: this.area, ground, log: this.log });
    // (The places that buy stolen goods, and the gun counter, have nobody living or trading in them: rules.json crime.)
    const empty = new Set([...R.crime.fences.places, R.crime.arms.counter].map((f) => f.building)); for (const p of district.places) if (empty.has(String(p.id))) Object.assign(p, { use: "storage", shops: [], keys: new Set() });
    this.log(ground ? `kerbside: ${ground.kerbs} kerb points and ${ground.stalls.length} stalls as drawn` : "kerbside: no drawn ground for the live city (server/live/ground.mjs); cars park by the streets' widths");
    // (The server's record of places ends with the Marina: past it nobody could buy, work or rent. The helper's own copy is
    // given the rest from the same map; the online server's stays as it is.)
    const more = canon.extend(district.places); if (more) this.log(`the city's record: ${more} places more than the Marina's`);
    this.district = { from: district.from, ms: district.ms, places: district.places.length, ways: district.ways.length, area: this.area || "city" };
    this.city = new LiveCity({ R, district, now: this.now, sliced: true, planMs: this.planMs, ground, log: this.log });
    // (Basketball on the courts, in a thread of its own. KERBSIDE_HOOPS_CROWD: so many on each, for pictures; "3,5": three on the first, five on the next, and so on round.
    // KERBSIDE_HOOPS_TAKEN=1: whoever Kerbside.HoopsScene gives the ball has just taken it from the others: on half a court it is to be carried out first.)
    this.hoops = new LiveHoops({ places: district.places, frame: frameOf(canon.projection), log: this.log });
    if (this.wantEconomy) this.economy = new LiveEconomy({ R, canon, state: this.state, now: this.now });
    this.voices = new LocalVoices(undefined, this.log);
    this.city.play = new LivePlay({ R, live: this.city, voices: this.voices, log: this.log, self: () => this.record, home: () => this.homeSpot(), world: () => this.world, shops: (at) => this.economy?.shopsNear(at.x, at.z, 240, 8) || [], listings: () => this.homesListed(),
      send: async (command, args) => {
        if (!this.economy) return { ok: false, error: "the economy is off" };
        const out = await this.economy.command(command, args), r = out?.result || {};
        this.walletAt = -Infinity;
        return { ...r, ok: Boolean(out?.ok) && r.ok !== false, error: r.error || out?.error };
      } });
    this.city.play.fresh = () => this.refreshWallet(); this.hoops.onBall = (b) => this.city.play.able.played(b);
    //: What stands in your home and how a new player is shown to it (home-editor.mjs, tutorial.mjs), kept beside the save.
    { const play = this.city.play, save = (this.homeSave = new HomeSave(this.state, this.log)), home = () => this.homeSpot(), city = this.city.city, road = city.kerbside?.onRoad;
      play.homeEdit = new HomeEditor(play, { save, home, door: (b) => this.homeDoor(b), log: this.log, plans: new HomePlans({ log: this.log, whole: true }), found: (b, door) => { const s = this.homeSave, was = s.all.doors?.[b]; if (was && Math.hypot(was.x - door.x, was.z - door.z) < 0.2) return; (s.all.doors ||= {})[b] = door; s.keep(); this.homeOf = null; } });
      play.vault = new LiveVault(play, { save, home, plan: (b) => play.homeEdit.plan(b) });
      play.tutorial = new Tutorial(play, { save, home, edit: play.homeEdit, door: (b) => this.homeDoor(b), plan: (b) => play.homeEdit.plan(b), free: (x, z) => !city.footprintAt(x, z) && !(road && road.call(city.kerbside, x, z) === true) }); }
    //: The world's own record of a place, which its rules go by (a job's trade: play-work.mjs).
    this.city.play.record = (id) => canon.place(id);
    this.ready = true; this.readyAt = this.faults.now(); this.city.faults = this.faults;
    this.faults.write(`live city ready in ${((this.now() - this.started) / 1000).toFixed(1)} s`);
    return this;
  }
  //: What keeps a process alive is let go: its timer and the basketball's worker. A test that made one ends with this.
  stop() { clearInterval(this.timer); this.timer = null; this.hoops?.stop(); this.hoops = null; }
  step() {
    if (!this.ready) return null;
    const t0 = performance.now(); this.steppedAt = this.now();
    const snap = this.city.step(this.steppedAt);
    // (While its plan is being read nobody is told where to stand: they would be put at the wrong side of the house.)
    this.faults.stage("home", () => { snap.home = this.homeSpot(); if (snap.home) snap.home = this.doors?.get(String(snap.home.building))?.wait > this.now() ? null : this.city.play.tutorial?.spot(snap.home) ?? snap.home; this.hoops?.keepOff(snap.people); this.city.play.tutorial?.keepOff(snap.people); });
    this.faults.stage("basketball", () => { if (this.hoops && this.now() - (this.hoopsAt ?? -Infinity) > 1000) { this.hoopsAt = this.now(); this.hoops.tell(this.hoopsClock(), this.city.play.weather?.rain ? 0.65 : 0, this.city.play.able.ball()); } });
    snap.economy = { sign: this.city.play.R.currency.symbol, wallet: this.wallet, shops: this.shops };
    snap.sidecar = { step_ms: Math.round(this.stepMs * 10) / 10, rss_mb: Math.round(process.memoryUsage().rss / 1e6), district: this.district };
    this.snap = snap; this.text = null; this.ueText = null; this.faults.over();
    const ms = performance.now() - t0;
    this.stepMs = this.stepMs ? this.stepMs * 0.9 + ms * 0.1 : ms; this.worstStepMs = Math.max(this.worstStepMs, ms);
    if (this.economy && this.now() - this.walletAt > WALLET_MS) { this.walletAt = this.now(); this.refreshWallet(); }
    return snap;
  }
  stepNow(act) { if (!ASKS_ONLY.test(act) && this.now() - (this.steppedAt ?? -Infinity) >= STEP_LEAST_MS) try { this.step(); } catch (error) { this.skipped(error); } }
  //: A step that could not be finished at all (the city's own fault): the next is tried all the same.
  skipped(error) { this.faults.note(error, "the step", true); this.faults.failed = true; this.faults.over(); }
  //: The game's hour and day as the courts keep them (view.mjs createHoops clock).
  hoopsClock() {
    const t = this.city.fleetAt(this.now()), day = new Date(t.gameMs).getUTCDay(), crowd = process.env.KERBSIDE_HOOPS_CROWD;
    return { hour: (t.gameMinute / 60) % 24, day: t.day ?? day, weekend: [0, 6].includes(t.weekday ?? day), date: t.gameMs, ...(crowd ? { crowd: crowd.split(",").map((n) => Math.max(0, Math.min(10, Number(n) || 0))) } : {}), ...(process.env.KERBSIDE_HOOPS_TAKEN ? { taken: true } : {}) };
  }
  //: Right outside the player's home, facing the street ({x, z, yaw, building}: homes.mjs outsideDoor),
  //: where they start and are put back; null until they have one (or with the economy off).
  homeSpot() {
    const id = this.wallet?.home;
    if (!id || !this.city) return null;
    if (this.homeOf?.building === id) return this.homeOf;
    const place = this.city.roster.places.get(id), door = place && this.homeDoor(id), at = door && outsideDoor(door);
    return (this.homeOf = at ? { x: at.x, z: at.z, yaw: at.yaw, building: id, address: place.name || null } : null);
  }
  //: A home's own front door ({x, z, nx, nz}, n the way in): the one Unreal found there (the game's act home_door), else the
  //: one its map was made with (home-doors.json, tools/unreal/shop_doors.mjs --homes), else its plan's entrance, else where the city's record has it. (The record's is a guess at the wall nearest the street: of 27 homes of the
  //: Marina none was within 2.5 m of the door that is drawn, 1 January 2027; its plan's was for 10 and along the same wall for most.)
  homeDoor(id) {
    const key = String(id), edit = this.city.play.homeEdit, kept = this.homeSave?.all.doors?.[key]; if (kept) return kept;
    const drawn = homeDoors()[key]?.[0]; if (drawn) return ((this.drawn ||= new Map()).get(key) || this.drawn.set(key, { x: drawn[0], z: drawn[1], nx: drawn[2], nz: drawn[3] }).get(key));
    let d = (this.doors ||= new Map()).get(key); if (!d && edit) { this.doors.set(key, (d = { wait: this.now() + 8000 })); edit.plan(id).then((p) => { d.at = p && streetDoor(p.base, p.origin); d.wait = 0; this.homeOf = null; }); }
    if (d?.at) return d.at;
    const place = this.city.roster.places.get(id); return place ? (place.door ? this.city.city.doorOf(place) : place.front) : null;
  }
  //: The homes on the market this week that nobody has taken, as the server's own record has them (canon.mjs), in the part of the city that is here (and, beside Unreal, behind no wall: squares.mjs).
  homesListed() {
    const W = this.world; if (!W || !this.economy) return [];
    const week = Math.floor(W.time.day / 7), here = this.city.roster.places;
    if (this.listed?.week !== week) this.listed = { week, list: [...this.economy.canon.listings(week).values()].filter((l) => (here.has(l.building) || here.has(String(l.building))) && (!this.area || inSquares(l.x, l.z))) };
    return this.listed.list.filter((l) => !W.market?.taken?.has(l.home));
  }
  async refreshWallet() {
    try {
      // (A home from the first moment, near where the city opens: they start outside its door.)
      if (!this.joined) { if (!this.economy.at) this.economy.setPosition(this.city.player.x, this.city.player.z); const j = await this.economy.ensureJoined(); this.joined = j.ok; if (j.ok && j.joined) this.city.play.tutorial?.begin(); }
      this.wallet = await this.economy.wallet();
      const { world, player } = await this.economy.read();
      this.record = player; this.world = world;
      const P = this.city.player;
      this.shops = this.economy.shopsNear(P.x, P.z);
    } catch (error) { this.wallet = { joined: false, error: error.message }; }
  }
  //: The snapshot as JSON, written once a step whoever asks.
  liveText(frame = "page") {
    if (!this.snap) return null;
    if (frame === "ue") return (this.ueText ??= JSON.stringify(this.inUnrealOr()));
    return (this.text ??= JSON.stringify(this.snap));
  }
  //: In Unreal's measure; a part of what you are told that cannot be put into it is left out, not the whole city with it.
  inUnrealOr() {
    try { return inUnreal(this.snap); } catch (error) {
      this.faults.note(error, "told to Unreal", true);
      for (const k of ["race", "asks", "work", "crime", "map", "way", "court", "phone"]) if (this.snap.play?.[k]) try { return inUnreal({ ...this.snap, play: { ...this.snap.play, [k]: null } }); } catch { /* not that one alone */ }
      return inUnreal({ ...this.snap, play: null });
    }
  }
  async command(body) {
    if (!body || typeof body !== "object") return { status: 400, body: { ok: false, error: "send JSON" } };
    if (!this.ready) return { status: 503, body: { ok: false, ready: false, error: this.error || "the city is still loading" } };
    if (body.op === "player") {
      const p = playerFrom(body);
      if (!this.city.setPlayer(p)) return { status: 400, body: { ok: false, error: "no position" } };
      this.economy?.setPosition(p.x, p.z);
      return { status: 200, body: { ok: true } };
    }
    if (body.act === "race_try" && process.env.KERBSIDE_TRY === "1") return { status: 200, body: await (await import("./race-try.mjs")).raceTry(this, { skip: body.skip === true, late: Number(body.late) || 0 }) };   // (a tour's save only)
    if (typeof body.act === "string") {
      try { const out = await this.city.play.act(actFrom(body)); this.stepNow(body.act); return { status: 200, body: out?.phone ? { ...out, phone: phoneInUnreal(out.phone) } : out?.map ? { ...out, map: mapInUnreal(out.map) } : out }; } catch (error) { this.faults.note(error, `the act ${body.act.slice(0, 40)}`); return { status: 500, body: { ok: false, error: error.message } }; }
    }
    if (!this.economy) return { status: 404, body: { ok: false, error: "the economy is off (KERBSIDE_LIVE_ECONOMY=off)" } };
    if (body.op === "who") { const out = await this.economy.setName(body.name); this.walletAt = -Infinity; return { status: out.ok ? 200 : 400, body: out }; }
    if (body.op === "wallet") { await this.refreshWallet(); return { status: 200, body: { ok: true, wallet: this.wallet } }; }
    if (body.op === "shops") return { status: 200, body: { ok: true, shops: this.economy.shopsNear(this.city.player.x, this.city.player.z, Number(body.reach) || 40) } };
    if (typeof body.command !== "string") return { status: 400, body: { ok: false, error: "no command" } };
    try {
      const out = await this.economy.command(body.command, body.args || {});
      this.walletAt = -Infinity;
      return { status: 200, body: out };
    } catch (error) { this.faults.note(error, `the act ${String(body.act || body.op || body.command).slice(0, 40)}`); return { status: 500, body: { ok: false, error: error.message } }; }
  }
  //: A recorded line the city is saying (its number in the snapshot's ``say``): eight-bit mu-law,
  //: 24,000 a second, cut from its voice's pack on this machine (voices.mjs), else in the store. Kept a while.
  async voice(n) {
    // (Said now, or offered to be said and fetched beforehand: play.mjs ``ahead``.)
    const play = this.city?.play, s = play?.says.find((q) => q.n === n) || [...(play?.ahead?.values() || [])].find((q) => q.n === n), base = this.city?.play?.bar.state.store;
    const here = s && this.voices?.has(s.pack);
    if (!s || !(base || here) || this.notThere?.has(s.pack)) { s?.fail?.(); return null; }
    const from = Math.round(s.offset * VOICE_HZ), to = from + Math.round(s.length * VOICE_HZ) - 1, key = `${s.pack}:${from}:${s.rate || 1}`;
    this.lines ||= new Map();
    if (!this.lines.has(key)) {
      this.lines.set(key, (async () => {
        if (here) return atRate(await this.voices.bytes(s.pack, from, to + 1 - from), s.rate);
        const r = await fetch(new URL(`${s.pack}.ul`, base), { headers: { range: `bytes=${from}-${to}` } });
        if (r.status === 403 || r.status === 404) {          // (not in the store, and it will not be: said once, and not asked for again)
          if (!this.notThere) this.log(`kerbside voices: ${s.pack} is not in the store; what is not there is left silent`);
          (this.notThere ||= new Set()).add(s.pack); this.lines.delete(key); return null;
        }
        if (!r.ok) throw new Error(`voices ${r.status}`);
        const all = Buffer.from(await r.arrayBuffer());
        return atRate(r.status === 206 ? all : all.subarray(from, to + 1), s.rate);
      })().catch((error) => { this.lines.delete(key); this.log(`kerbside voices: ${error.message}`); return null; }));
      if (this.lines.size > 60) this.lines.delete(this.lines.keys().next().value);
    }
    const sound = await this.lines.get(key); if (!sound) s.fail?.();          // (its words are shown, then: nobody says nothing at all)
    return sound;
  }
  health() {
    // (``ok`` was true while the city stood still: whoever asks wants to know whether it goes, 2 January 2027.)
    const F = this.faults, still = this.ready && F.stands(this.readyAt), good = F.good ?? this.readyAt;
    return { ok: !this.error && !still, ready: this.ready, error: this.error, ...(this.ready ? { step_ago_s: Math.round((F.now() - good) / 100) / 10 } : {}), ...F.told(), district: this.district || null, step_ms: Math.round(this.stepMs * 10) / 10, worst_step_ms: Math.round(this.worstStepMs),
      rss_mb: Math.round(process.memoryUsage().rss / 1e6), heap_mb: Math.round(process.memoryUsage().heapUsed / 1e6), up_s: Math.round((this.now() - this.started) / 1000) };
  }
}

//: The HTTP server over a sidecar (not yet listening). ``start`` loads and steps it.
export function serve(sidecar, { host = "127.0.0.1" } = {}) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (status, body) => res.writeHead(status, HEADERS).end(typeof body === "string" ? body : JSON.stringify(body));
    if (req.method === "GET" && url.pathname === "/health") return send(200, sidecar.health());
    if (req.method === "GET" && url.pathname === "/live") {
      const text = sidecar.liveText(url.searchParams.get("frame") === "ue" ? "ue" : "page");
      return text ? send(200, text) : send(503, { ok: false, ready: sidecar.ready, error: sidecar.error || "the city is still loading" });
    }
    if (url.pathname === "/hoops" && req.method === "GET") {
      const H = sidecar.hoops; if (!H) return send(503, { ok: false, ready: sidecar.ready });
      await H.up; return send(200, url.searchParams.has("state") ? await H.ask({ state: true }) : H.told());
    }
    if (req.method === "GET" && url.pathname === "/shop") {
      const told = sidecar.city?.play?.shopping.told();
      return told ? send(200, url.searchParams.get("frame") === "ue" ? shopInUnreal(told) : told) : send(404, { ok: false, error: "you are not in a shop" });
    }
    if (req.method === "GET" && url.pathname === "/voice") {
      const line = await sidecar.voice(Number(url.searchParams.get("n")));
      return line ? res.writeHead(200, { ...HEADERS, "Content-Type": "application/octet-stream", "Content-Length": line.length }).end(line) : send(404, { ok: false, error: "nobody is saying that" });
    }
    if (req.method === "POST" && ["/command", "/hoops"].includes(url.pathname)) {
      const chunks = []; let bytes = 0;
      for await (const chunk of req) { chunks.push(chunk); bytes += chunk.length; if (bytes > 64_000) return send(413, { ok: false, error: "too large" }); }
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"); } catch { return send(400, { ok: false, error: "not JSON" }); }
      if (url.pathname === "/hoops") { const r = sidecar.hoops ? await sidecar.hoops.body(body) : { ok: false, error: "the city is still loading" }; return send(r.ok ? 200 : 400, r); }
      const out = await sidecar.command(body);
      return send(out.status, out.body);
    }
    return send(404, { ok: false, error: "not here: GET /live, GET /health, GET /hoops, GET /shop, GET /voice?n=, POST /command" });
  });
  server.host = host;
  return server;
}

//: Listen, then load (so /health answers while the district loads), then step every STEP_MS.
export function start({ port = DEFAULT_PORT, host = "127.0.0.1", ...opts } = {}) {
  const sidecar = new LiveSidecar(opts), server = serve(sidecar, { host });
  return new Promise((done) => {
    server.listen(port, host, () => {
      sidecar.log(`kerbside live city on http://${host}:${server.address().port}/live (loading)`);
      setImmediate(() => {
        try { sidecar.load(); } catch (error) { sidecar.error = error.message; sidecar.faults.note(error, "loading"); }
        let busy = false;
        sidecar.timer = setInterval(() => {
          if (busy || !sidecar.ready) return;
          busy = true;
          try { sidecar.step(); } catch (error) { sidecar.skipped(error); } finally { busy = false; }
        }, STEP_MS);
      });
      done({ server, sidecar, port: server.address().port, close: () => { sidecar.stop(); server.close(); } });
    });
  });
}

//: ``--parent <pid>``: stop when that process has gone (Unreal closed, crashed or was force-quit:
//: a sidecar left behind stepped an empty city for the rest of the day, half a core and a gigabyte
//: of it, 2026-12-21). Returns the timer, or null without a parent to watch.
export function followParent(pid, { every = 3000, alive = processAlive, stop = () => process.exit(0), log = console.log } = {}) {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  const timer = setInterval(() => {
    if (alive(pid)) return;
    clearInterval(timer); log(`kerbside live city: ${pid} has gone, stopping`); stop();
  }, every);
  timer.unref?.();
  return timer;
}
//: Whether a process is still there (signal 0: asked, not sent; one of another user's is there too).
export function processAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
}

//: As the command line and the environment say (packed.mjs, the copy inside the packed game, comes here too).
export async function main() {
  const env = process.env, asked = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
  const wanted = asked("--area") || env.KERBSIDE_LIVE_AREA, area = ["marina", "built"].includes(wanted) ? wanted : null;
  if (process.argv.includes("--home")) {
    // Where the player starts, said once and done (tools/unreal/setup_world.py: the map's own start).
    const side = new LiveSidecar({ cachePath: env.KERBSIDE_LIVE_CACHE || DEFAULT_CACHE, state: env.KERBSIDE_LIVE_STATE || DEFAULT_STATE, area, log: () => {} }).load();
    await side.refreshWallet();
    console.log(JSON.stringify(side.homeSpot()));
    process.exit(0);
  }
  followParent(Number(asked("--parent")));
  // (A promise nobody waited for ended the helper, and with it the city, with no word said. Noted now, and the city goes on.)
  let side = null; process.on("unhandledRejection", (error) => side?.faults.note(error, "later", true)); process.on("uncaughtExceptionMonitor", (error) => side?.faults.write(`ENDED by ${plain(error).text}`));
  // (For pictures: the city so many minutes on, its people, lamps and lights with it. Never for playing: the
  // day is everybody's.)
  const ahead = Number(env.KERBSIDE_LIVE_AHEAD_MIN) || 0;
  const begun = await start({ log_file: join(env.KERBSIDE_LIVE_STATE || DEFAULT_STATE, "helper.log"), ...(ahead ? { now: () => Date.now() + ahead * 60000 } : {}), port: Number(process.argv[2] || env.KERBSIDE_LIVE_PORT || DEFAULT_PORT), host: env.KERBSIDE_LIVE_HOST || "127.0.0.1",
    state: env.KERBSIDE_LIVE_STATE || DEFAULT_STATE, cachePath: env.KERBSIDE_LIVE_CACHE || DEFAULT_CACHE, economy: env.KERBSIDE_LIVE_ECONOMY !== "off",
    area });
  side = begun.sidecar; return begun;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
