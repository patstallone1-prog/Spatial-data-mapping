// What happens to the player in Unreal, run by the city's own rules (docs/167-unreal-systems.md).
//
// Unreal draws the city the sidecar steps (sim.mjs), but nothing in it could happen to you: no one
// answered, nobody called the police, no ambulance came, no court sat, and it was silent. All of that
// is the page's own code, and it is run here as it is there: the police (docs/city/police.mjs), the
// ambulance and tow trucks (crash-scene.mjs), a hearing (court-session.mjs), talking by picked hints
// (talk-bar.mjs) and the sounds (soundscape.mjs), each given what it asks of a page. What they would
// draw goes out in the snapshot under ``play``; Unreal's AKerbsidePlay shows it (KerbsidePlay.h):
//
//   you      {hold, pose, hidden, inside, place: {n, x, y|null, z, yaw, jump}} -- where you are put and
//            what you are doing while someone else has hold of you; ``n`` counts the placings
//   phone    what is on its screen (phone.mjs phoneOf), or null while it is put away
//   tired, able, gained   the breath and the energy left, what you are able to do, and "Swimming +1" (able.mjs)
//   health   0-100;  notes [{n, text}];  line {name, text, me};  hints [{id, word}];  caption (court)
//   choice   {n, id, title, lines, options: [{id, word, sub, off}], leave} -- the one pop-up (choices.mjs), or null
//   map      the corner map: its marks, and the numbers of its streets and its way (corner-map.mjs), or null where there is none
//   asks     {uses, sit, basket} -- what a click does something with, where you sit, what is not paid for (asks.mjs)
//   moment   {n, kind: "fatal"|"arrested"|"card", title, lines, choices} -- a card over everything
//   boxes    doors, the stretcher, light bars (boxes.mjs);  court {x, y, z} -- the building, when in it
//   sounds   {steady: [...], once: [...]} with the gain each is played at (sound-levels.mjs)
//   say      [{n, key, voice, line, x, z, gain}] -- recorded lines (GET /voice?n=)
//
// And what the player does comes in by ``act``: pick (a hint or a card's choice), punch, a car taken
// or left, a door used, a bus or taxi ridden, the phone taken out and pressed (phone.mjs), someone clicked on.
import { LiveAble } from "./able.mjs";
import { LiveRace } from "./play-race.mjs";
import { LiveAsks } from "./asks.mjs";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { VEHICLE_DIMS } from "../../docs/city/vehicles.mjs";
import { createCourtSession } from "../../docs/city/court-session.mjs";
import { courtChairs } from "../../docs/city/courthouse.mjs";
import { courtAct, courtPeople, courtTold } from "./play-court.mjs";
import { drivenBy } from "../../docs/city/cars.mjs";
import { crashScenes } from "../../docs/city/crash-scene.mjs";
import { witnessOf, seesIt } from "../../docs/city/enforcement.mjs";
import { DRIVE_LANE, SPEED_MS, alongRoute, hash32 } from "../../docs/city/people.mjs";
import { createChase } from "../../docs/city/chase.mjs";
import { createPolice } from "../../docs/city/police.mjs";
import { FULL_DB, choose, gainOf, levelAt, notchesOf } from "../../docs/city/sound-levels.mjs";
import { COMMAND_SOUND, Soundscape } from "../../docs/city/soundscape.mjs";
import { clipFor } from "../../docs/city/clips.mjs";
import { createTalkBar } from "../../docs/city/talk-bar.mjs";
import { UNASKED } from "../../docs/city/street-manners.mjs";
import { playerSex } from "./voices.mjs";
import { LiveCounter } from "./play-counter.mjs";
import { LiveTalk, tieOf, whoIsNear } from "./play-talk.mjs";
import { actionOf } from "../../docs/city/talk-run.mjs";
import { onTheirWay } from "../../docs/city/npc-favours.mjs";
import { temperamentOf } from "../../docs/city/temperament.mjs";
import { THREE, boxesOf } from "./boxes.mjs";
import { LiveBikes } from "./bikes.mjs";
import { OwnCars } from "./own-cars.mjs";
import { CarCrashes } from "./car-crashes.mjs";
import { phoneOf, press, routesTo, typed } from "./phone.mjs";
import { Guide } from "./phone-maps.mjs";
import { CornerMap } from "./corner-map.mjs";
import { ShopRoom, modelled } from "./shop-room.mjs";
import { LiveKitchen } from "./play-kitchen.mjs";
import { LiveVault } from "./vault.mjs";
import { ShopMenu } from "./shop-menu.mjs";
import { bus } from "../../docs/city/crime.mjs";
import { MISS, swing } from "./play-blows.mjs";
import { LiveFight } from "./play-fight.mjs";
import { LiveCrime } from "./play-crime.mjs";
import { Choices } from "./choices.mjs";
import { LiveLegal, lawPress } from "./legal.mjs";
import { bookedFor } from "../../docs/city/joined-case.mjs";

const HERE = fileURLToPath(new URL("../../docs/city/", import.meta.url));
const MPH = 2.23694, round = (v, k = 100) => Math.round(v * k) / k + 0;
//: Kept in the list this long after they were made (ms), so a snapshot missed loses nothing; how
//: many people and cars a step of the law looks at; how near someone must be to be punched (m).
//: (Picked in a talk, the one you are talking with is hit from as far off as people stand to talk: a step in with the blow.)
//: A page of the phone is told whole for so long after it has changed (ms).
const PHONE_WHOLE_MS = 1000;
//: A card with only "Continue": how long it stays; how soon a step of yours takes it away; and how soon if you were walking already.
const CARD_MS = 12_000, CARD_LEAST_MS = 1200, CARD_WALKED_MS = 5000;
export const KEEP_MS = 1500, NOTE_MS = 9000, PUNCH_M = 1.35, TALK_PUNCH_M = 2.2;
//: Words are played this much over what they come to beside the street's sounds, so that they are made out; how far off they
//: are heard is as it was (docs/163).
const SPEECH_OVER = 2;
//: The volume, of ten notches (sound-levels.mjs).
const VOLUME = 8, VOLUME_MOST = 10;
//: Off this far below the street the courthouse stands, out of sight of it (m).
export const COURT_DOWN_M = 70;
//: Someone knocked down lies this long before they get up when nobody has come for them (ms).
//: How long someone who ran or stood still has to walk back to where their day has them.
const BACK_MS = 40_000;
//: How long a hearing that has opened is said on the screen.
const FALL_MS = 2600, DOWN_MS = 14_000, GONE_MS = 30 * 60_000;
//: Two of the city's own hurting each other: taken to the books at most this often, and only hard ones.
const CITY_CRASH = { every_ms: 60_000, speed_ms: 9 };

//: (Pinned: the captured fall, which ends lying and stays there; from it to LieHurt went by way of standing up.)
//: The clip a body plays for what the page has them doing (build_crowd_outfits.mjs ACTS), or null.
const GESTURE = { sit: "Sit", phone: "Call", point: "Point", halt: "Halt", radio: "Radio", cuffing: "Cuffing", hands_up: "HandsUp", cuffed: "Cuffed", hands_wall: "WallSpread", talk: "Talk", wave: "Talk", fold: "FoldArms", lean: "LeanWall", aim: "Aim", pinned: "Fall", look: "LookAround", look_left: "LookLeft", look_right: "LookRight" };
const WORK = { carry: "StretcherCarry", lift: "StretcherLift", treat: "Kneel", door: "Interact", escort: "Push" };
export function actOf(q, moving = false) {
  if (q.act) return q.act;
  if (q.move) return q.move.replace(/~.*/, "");
  if (q.work && WORK[q.work]) return moving && q.work !== "carry" ? null : WORK[q.work];
  const g = q.gesture?.kind;
  if (g && GESTURE[g]) return GESTURE[g];
  if (moving) return null;
  if (/talking|chatting/.test(q.activity || "")) return "Talk";
  if (/phone|calling/.test(q.activity || "")) return "Call";
  return null;
}

//: The city's street lamps in the built part, [x, z] in the page's metres: read once, the first night they matter.
const LAMPS_FROM = resolve(HERE, "../../docs/sf-corridor-furniture.json");
export function lampsRound(live) {
  const F = live.F, G = existsSync(LAMPS_FROM) ? JSON.parse(readFileSync(LAMPS_FROM, "utf8")).geometry_based?.street_lights : null, list = Array.isArray(G) ? G : G?.items || G?.points || [];
  return list.map((q) => (Array.isArray(q) ? q : q.p || q.position || [q.lon, q.lat])).filter((q) => Number.isFinite(q?.[0])).map(([lon, lat]) => F.fromLonLat(lon, lat));
}

export class LivePlay {
  //: ``live``: the city (sim.mjs LiveCity); ``send(command, args)`` → what the world answered, flat
  //: ({ok, error, ...}); ``self()``: the player's own record (null: no economy); ``home()``: where you
  //: are let out (your cases are read from ``world()`` and ``self()``: legal.mjs).
  constructor({ R, live, send, self = () => null, home = () => null, world = () => null, shops = () => [], voices = null, listings = () => [], random = Math.random, now = () => Date.now(), read = (f) => readFileSync(resolve(HERE, f), "utf8"), log = () => {} }) {
    Object.assign(this, { R, live, voices, self, home, world, shops, listings, screen: null, phone: null, volume: VOLUME, random, now, log, read });
    this.group = new THREE.Group(); this.t0 = performance.now();
    this.car = { active: false, x: 0, z: 0, yaw: 0, speed: 0, plate: null, model: "sedan", vehicle: null };
    this.at = { x: live.player.x, z: live.player.z, y: live.player.y ?? 0, yaw: live.player.yaw };
    this.hold = null; this.pose = null; this.hidden = false; this.place = null; this.placed = 0; this.trust = 0;
    this.n = 0; this.swung = 0; this.notes = []; this.moment = null; this.talk = { line: null, hints: [], ringing: null }; this.court = null; this.caption = null;
    this.once = []; this.says = []; this.playing = new Set(); this.follow = new Map(); this.exhibit = null;
    this.downs = new Map(); this.gone = new Map(); this.wrecks = new Map(); this.reacting = new Map(); this.lastHit = 0; this.lastCityCrash = -Infinity; this.lastCam = new Map(); this.diedSeen = null;
    this.people = []; this.entries = new Map(); this.room = null; this.unread = 0; this.met = 0;
    this.noises = []; this.sounds = new Soundscape({ random });
    { const hear = this.sounds.hear.bind(this.sounds), N = R.law.senses.noise.sounds; this.sounds.hear = (kind, at = null, more = {}) => { if (N[kind]) this.noise(kind, at || this.focus()); this.toldOf(kind, at); return hear(kind, at, more); }; } this.heard = { steady: [], once: [] };
    try { this.clips = JSON.parse(read("sounds.json")).sounds; } catch { this.clips = {}; }
    // Who listens to robberies and broken glass: play.on("robbery" | "glass", fn) (docs/174).
    this.events = bus(log); this.on = this.events.on;
    this.send = async (command, args = {}) => {
      const r = await send(command, args);
      for (const e of r.emitted || []) this.events.tell(e);
      const kind = r.ok && COMMAND_SOUND[command]; if (kind) this.sounds.hear(kind);
      // (More than there are places for: eight.mjs settlePlaces.)
      if (r.ok && r.vaulted) this.notify(`All eight places are taken. Sent to your vault: ${Object.keys(r.vaulted).map((i) => this.R.items[i]?.name.toLowerCase() || i).join(", ")}.`);
      if (r.ok && command === "drop") this.bar?.did("drop", this.focus());
      return r;
    };
    //: Your own cars at the kerb, and the way you have asked the phone to show.
    this.cars = new OwnCars(this); this.crashes = new CarCrashes(this); this.bikes = new LiveBikes(this); this.guide = new Guide(this); this.corner = new CornerMap(this);
    this.able = new LiveAble({ R, send: (...a) => this.send(...a), self: () => this.self(), now: () => this.now(), notify: (t) => this.notify(t), hear: (kind, db) => this.sounds.hear(kind, null, { db }) });
    this.choices = new Choices(this); this.menus = new ShopMenu(this); this.kitchen = new LiveKitchen(this); this.legal = new LiveLegal(this);
    this.makePolice(); this.makeScenes(); this.makeCourt(); this.makeTalk(); this.crime = new LiveCrime(this); this.fight = new LiveFight(this); this.talks = new LiveTalk(this); this.counter = new LiveCounter(this);
    //: The shop you are in, the bag on your arm and what you have on (shop-room.mjs).
    const pieces = modelled();
    this.shopping = new ShopRoom({ R, play: this, place: (id) => live.roster.places.get(id) || null, near: () => [...live.roster.places.values()].filter((q) => Math.hypot(q.x - this.at.x, q.z - this.at.z) < 60), wears: (id) => pieces.has(id), log });
    this.asks = new LiveAsks(this); this.race = new LiveRace(this);
    //: Your eight places and, at home, the vault (vault.mjs; serve.mjs gives it your home).
    this.vault = new LiveVault(this);
  }

  // ---- what every part asks of a page --------------------------------------------------------------
  me() { return this.at; }
  focus() { return this.car.active ? this.car : this.at; }
  //: Something is on the screen that a small word would be in the way of (able.mjs notes).
  important() { return Boolean(this.moment || this.hold || this.courtroom.active || this.police.chase?.on || this.crime.bar || this.choices.open || this.kitchen.open || this.menus.open || this.vault?.open || this.talk.ringing || this.talk.hints.length); }
  //: Said on screen. One that is still there is not put under itself: it stays as long again, and moves to the end.
  notify(text) {
    // (The rules' own errors are in small letters: "you are not carrying that".)
    if (!text) return; text = String(text); text = text[0].toUpperCase() + text.slice(1); const now = this.now(), i = this.notes.findIndex((q) => q.text === text && now - q.t < NOTE_MS); if (i >= 0) { const [q] = this.notes.splice(i, 1); q.t = now; q.again = (q.again || 0) + 1; this.notes.push(q); return; }
    this.n += 1; this.notes.push({ n: this.n, text: String(text), t: now }); if (this.notes.length > 6) this.notes.shift();
  }
  //: You, put somewhere: walked there a step at a time while you are held, or set down (``jump``).
  put(x, y, z, yaw = null) {
    // (Up out of the courtroom, or down into it, is a jump too, wherever in it you stand.)
    const far = this.court && Math.abs((y ?? 0) - (this.at.y ?? 0)) > 20 ? 99 : Math.hypot(x - this.at.x, z - this.at.z);
    Object.assign(this.at, { x, z, y }); if (yaw !== null && yaw !== undefined) this.at.yaw = yaw;
    if (far > 4) this.placed += 1;
    // (Unreal's own word of where you are is not taken again until it has caught up with this.)
    this.place = { n: this.placed, x, z, y: this.court ? y : null, yaw: this.at.yaw, jump: far > 4 || Boolean(this.place?.jump && this.now() - this.trust < 1200) };
    if (far > 4) this.trust = this.now();
    this.held = this.now();
  }
  //: Where Unreal says you are, kept unless you are in someone's hands or have just been set down.
  hear(P) {
    this.landing(P);
    // (Put at the line of a race: till Unreal has you there, what it says of where you were is not taken.)
    if (this.race?.away(P)) return;
    const settled = !this.place || Math.hypot(P.x - this.at.x, P.z - this.at.z) < 3 || this.now() - this.trust > 6000;
    if (!this.hold && settled) {
      Object.assign(this.at, { x: P.x, z: P.z, yaw: P.yaw, y: (P.y ?? 0.9) - 0.9 });
      this.place = null;
    }
    Object.assign(this.car, { active: Boolean(P.driving && this.car.vehicle) || Boolean(P.driving), x: P.x, z: P.z, yaw: P.yaw, speed: P.driving ? P.speed : 0 });
  }
  speedLimitAt(x, z) {
    const S = this.live.streets, i = S.nearest(x, z, "drive", 40);
    return SPEED_MS[(i === null || i === undefined ? null : S.edges[i]?.[0]?.cls) || "residential"] || SPEED_MS.residential;
  }
  sight(ax, az, bx, bz) {
    const n = Math.min(40, Math.ceil(Math.hypot(bx - ax, bz - az) / 2.5));
    for (let i = 1; i < n; i += 1) if (this.live.city.footprintAt(ax + (bx - ax) * i / n, az + (bz - az) * i / n)) return true;
    return false;
  }
  wallNear(x, z, r) {
    for (let d = 0.6; d <= r; d += 0.5) for (let k = 0; k < 16; k += 1) {
      const a = k * Math.PI / 8, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (this.live.city.footprintAt(px, pz)) return { x: px, z: pz, nx: -Math.cos(a), nz: -Math.sin(a) };
    }
    return null;
  }
  kerbNear(x, z, r) {
    const K = this.live.city.kerbside?.onRoad;
    if (!K) return null;
    const on = K(x, z);
    for (let d = 0.6; d <= r; d += 0.6) for (let k = 0; k < 16; k += 1) {
      const a = k * Math.PI / 8, cx = Math.cos(a), cz = Math.sin(a);
      if (Boolean(K(x + cx * d, z + cz * d)) !== Boolean(on)) { const s = on ? -1 : 1; return { x: x + cx * d, z: z + cz * d, nx: cx * s, nz: cz * s, ux: -cz, uz: cx }; }
    }
    return null;
  }

  // ---- the police ----------------------------------------------------------------------------------
  makePolice() {
    const P = this, { R, live } = this;
    this.police = createPolice({ THREE, R, group: this.group, sheltered: () => Boolean(this.moment), arguing: () => Boolean(this.bar?.midTalk("stopped")), notify: (t) => this.notify(t), send: (...a) => this.send(...a), me: () => this.me(), car: this.car, fmt: (v) => R.fmt(v),
      speedLimitAt: (x, z) => this.speedLimitAt(x, z), streets: () => live.streets, alongRoute, lane: (...a) => DRIVE_LANE(...a),
      // What there is to be heard and seen of you, and what stands between (police-senses.mjs).
      you: () => this.looks(), noises: () => this.noises.splice(0), tall: (at) => this.street().filter((v) => v.id !== "!you" && v.model && VEHICLE_DIMS[v.model]?.[1] > 1.9 && v.model !== "patrol" && Math.hypot(v.x - at.x, v.z - at.z) < 90).map((v) => ({ x: v.x, z: v.z, yaw: v.yaw || 0, width: VEHICLE_DIMS[v.model][0], length: VEHICLE_DIMS[v.model][2] })),
      light: (x, z) => this.lightAt(x, z), open: (x, z) => !live.city.footprintAt(x, z), doors: (x, z) => this.doorsBy(x, z),
      release: (id, at) => this.reacting.set(id, { kind: "back", pace: 1.7, act: null, x: at.x, z: at.z, t: this.now(), until: this.now() + BACK_MS }),
      beat: () => this.people.filter((q) => q.person?.role === "police" && !q.down && !q.extra && this.talking?.id !== q.id && Math.hypot(q.x - this.at.x, q.z - this.at.z) < 250).map((q) => ({ id: q.id, x: q.x, z: q.z, yaw: q.yaw || 0, name: q.person.name || "on the beat", foot: true })),
      patrolCars: () => live.vehicles.filter((v) => v.model === "patrol" && !v.parked).map((v) => ({ id: v.id, x: v.x, z: v.z, yaw: v.yaw || 0 })),
      stationAt: () => { const st = R.law.dispatch.station, [sx, sz] = live.F.fromLonLat(st.lon, st.lat), at = this.me(), d = Math.hypot(sx - at.x, sz - at.z); return d < 450 ? { x: sx, z: sz } : { x: at.x + (sx - at.x) / d * 450, z: at.z + (sz - at.z) / d * 450 }; },
      standing: () => { const P = this.live.player; return P.said && !P.driving ? { x: P.x, z: P.z, yaw: P.yaw } : null; },
      arrestCut: (booked, home, finish) => this.arrested(booked, finish), exitCar: () => { this.car.out = this.now(); }, entering: () => false,
      placeAvatar: (x, y, z, yaw) => this.put(x, y, z, yaw), avatarVisible: (on) => { this.hidden = !on; }, faceYaw: (yaw) => { this.at.yaw = yaw; if (this.place) this.place.yaw = yaw; },
      // (Unreal plays the pose by its name; every one of them is among the people's clips.)
      hasMove: () => false, playMove: () => null, stopMove: () => {},
      // (Several cars, the parts they take and how it ends: chase.mjs; whether you are armed: play-robbery.mjs.)
      door: (named) => this.crime.robbery.traced(named), chase: createChase(R), armed: () => this.crime.robbery.armed(), takingDown: (u, t) => this.fight.waits(t), pace: () => Math.abs(live.player.speed || 0), fired: (u) => this.crime.robbery.officerFired(u), inTheWay: (u) => this.inTheWay(u), dims: VEHICLE_DIMS, street: () => [...this.street(), ...this.scenes.vehicles()], onRoad: live.city.kerbside?.onRoad ? (x, z) => live.city.kerbside.onRoad(x, z) !== false : null, stepAway: (at, x, z, m) => this.stepRound(at, x, z, m),
      sightBlocked: (...a) => this.sight(...a), incident: () => {}, wallNear: (...a) => this.wallNear(...a), kerbNear: (...a) => this.kerbNear(...a), groundAt: () => 0,
      homeAt: () => { const h = P.home(); return h ? { ...h, label: "home" } : { x: P.at.x, z: P.at.z, yaw: 0, label: "where you were" }; } });
  }
  //: What a caller could say of you, and how many stand about you.
  looks() {
    const o = this.self()?.outfit, m = this.R.law.senses.sight.crowd_m; let crowd = 0; for (const q of this.people) if (!q.down && Math.hypot(q.x - this.at.x, q.z - this.at.z) < m) crowd += 1;
    return { clothes: o ? JSON.stringify(o) : "as you came", build: this.sex || "male", crouched: false, crowd };
  }
  //: "day", or at night whether a street lamp is near (the city's own lamps, docs/sf-corridor-furniture.json).
  lightAt(x, z) {
    if (!this.live.clockAt(this.live.lastMs ?? this.now(), this.tt).night) return "day";
    this.lamps ??= lampsRound(this.live); const L = this.R.law.senses.sight.lamp_m; return this.lamps.some((q) => Math.abs(q[0] - x) < L && Math.abs(q[1] - z) < L && Math.hypot(q[0] - x, q[1] - z) < L) ? "lamp" : "dark";
  }
  doorsBy(x, z) { const m = this.R.law.senses.hunt.hides_m, out = []; for (const p of this.live.roster.places.values()) { const d = p.door || p.front; if (d && Math.abs(d.x - x) < m && Math.abs(d.z - z) < m) out.push({ x: d.x + (d.nx || 0) * 0.8, z: d.z + (d.nz || 0) * 0.8 }); } return out; }
  //: Come down from a jump: heard as far as it was hard.
  landing(P) {
    const y = P.y ?? 0.9, t = this.now(), was = this.fell; this.fell = { y, t, v: 0 }; if (!was || P.driving || t === was.t) { if (was) this.fell = { ...was, y }; return; }
    this.fell.v = (y - was.y) / Math.max(0.03, (t - was.t) / 1000); if (was.v < -7 && this.fell.v > -0.8) this.bar?.did("fall", this.at); if (was.v < -2.2 && this.fell.v > -0.8) this.noise("land", this.at, this.R.law.senses.noise.land * Math.min(2, -was.v / 4));
  }
  //: Heard already, in the tick it happened: the city is told of it, and it is not played again.
  overheard(kind, at) { if (this.R.law.senses.noise.sounds[kind]) this.noise(kind, at); this.toldOf(kind, at); }
  //: The gain of something loud and near, at the volume you have chosen.
  loud() { return Math.round(gainOf(notchesOf(FULL_DB, this.volume)) * 1000) / 1000; }
  noise(kind, at, reach = null) { this.noises.push({ kind, x: at.x, z: at.z, n: `n${(this.noised = (this.noised || 0) + 1)}`, ...(reach ? { reach } : {}) }); if (this.noises.length > 20) this.noises.shift(); }
  //: Everything in the street with wheels but the police and the crews, and who is on foot in the road: what they
  //: drive through (way-through.mjs). Made once a step.
  street() {
    if (this.streetOf?.n === this.live.frames) return this.streetOf.list;
    const list = [], K = this.live.city.kerbside?.onRoad, me = this.car.active ? this.car : this.at;
    for (const v of this.live.vehicles) if (!v.hidden && !this.elsewhere(v.id)) list.push(v);
    for (const b of this.live.buses) list.push({ id: b.id, model: "bus", x: b.x, z: b.z, yaw: b.yaw, speed: b.dwelling ? 0 : b.speed || 0 });
    for (const q of this.people || []) if (!K || K(q.x, q.z)) list.push({ id: q.id, size: q.down ? [1.9, 0.4, 1.9] : [0.8, 1.7, 0.8], x: q.x, z: q.z, yaw: q.yaw || 0, speed: q.moving ? q.speed || 1.3 : 0 });
    list.push(this.car.active ? { id: "!you", model: this.car.model, x: me.x, z: me.z, yaw: me.yaw, speed: Math.abs(this.car.speed) } : { id: "!you", size: [0.9, 1.7, 0.9], x: me.x, z: me.z, yaw: me.yaw, speed: 0 });
    this.streetOf = { n: this.live.frames, list }; return list;
  }
  //: One of the city's vehicles that is not on its round: a patrol answering a call, one you have taken.
  elsewhere(id) { return Boolean(this.police?.hidden(id) || this.taken?.has(id)); }
  get units() { return [...(this.police?.vehicles() || []), ...(this.scenes?.vehicles() || [])]; }
  //: The same for the traffic's rules, which brake for them and go round (sim.mjs).
  inStreet() {
    const box = (v, kind) => { const [w, , l] = VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan; return { x: v.x, z: v.z, yaw: v.yaw || 0, v: v.speed || 0, length: l, width: w, kind, siren: Boolean(v.siren) }; };
    const out = this.police.vehicles().map((v) => box(v, "a police car")); for (const v of this.scenes.vehicles()) out.push({ ...box(v, "a crew's"), siren: v.model === "ambulance" && v.phase === "coming" });
    for (const v of this.live.vehicles) if (v.wrecked && !v.hidden) out.push(box({ ...v, speed: 0 }, "a wreck"));
    for (const h of this.live.drivers.holds || []) if (h.kind === "hurt" && this.live.city.kerbside?.onRoad?.(h.x, h.z) !== false) out.push({ x: h.x, z: h.z, yaw: 0, v: 0, length: 1.8, width: 1.8, kind: "someone hurt" });
    return out;
  }
  //: What a police car has in front of it: {side (m to go round by), pace (m/s, where it cannot)}, or null.
  inTheWay(u) {
    const fx = -Math.sin(u.yaw || 0), fz = -Math.cos(u.yaw || 0), look = 8 + (u.v || 0) * 1.5; let best = null, bd = look;
    const see = (q, half, pace) => { const dx = q.x - u.x, dz = q.z - u.z, a = dx * fx + dz * fz, b = dx * -fz + dz * fx; if (a > 1 && a < bd && Math.abs(b) < half + 1.1) { bd = a; best = { b, half, pace, a }; } };
    for (const q of this.people) if (!q.down) see(q, 0.4, 0);
    for (const v of this.live.vehicles) if (v.id !== u.id && !v.hidden && !(v.parked && Math.abs(v.x - u.x) + Math.abs(v.z - u.z) > 40)) see(v, 1, v.parked ? 0 : Math.max(0, v.speed || 0));
    for (const o of this.police.vehicles()) if (o.id !== u.id) see(o, 1, o.speed || 0);
    if (!best) return null;
    // Round it on the side with more room: out by its half, ours and a little; stopped for only when right on it.
    const by = best.half + 1.35, side = (best.b >= 0 ? -1 : 1) * Math.max(0, by - Math.abs(best.b));
    return { side, pace: best.a < 5 ? Math.max(best.pace, Math.abs((u.aside || 0) - side) < 0.5 ? 4 : 0) : undefined };
  }
  async arrested(booked, finish) {
    // (Till the next card is up: Unreal goes dark under this one, and you, the officer and the street are changed in the dark.)
    this.card("arrested", "ARRESTED", [], [], 9000);
    await new Promise((r) => setTimeout(r, 2600));
    finish();
    const c = booked.custody, F = this.R.fmt, lines = [];
    const crimes = bookedFor(booked.fines);
    lines.push(crimes ? `Booked for ${crimes}` : "Booked and held until arraignment");
    for (const e of (c?.events || []).slice(0, 4)) lines.push(`Day ${e.day}: ${String(e.text || "").replace(/^Day \d+:\s*/, "")}`);
    if (c) lines.push(`Health ${Math.round(c.after.health)}, energy ${Math.round(c.after.stamina)}, strength ${Math.round(c.after.strength)}`);
    lines.push(`Fines owed: ${F(booked.total || 0)}`);
    this.card("arrested", c ? `Released after ${c.days} day${c.days === 1 ? "" : "s"} in custody` : "Released from Northern Station", lines, [{ id: "ok", word: "Continue", run: () => this.send("acknowledge_custody", {}) }]);
    this.overYou("officer:desk", "police", "letting_go", 44);
  }

  // ---- the ambulance and the tow truck -------------------------------------------------------------
  makeScenes() {
    const { live } = this;
    this.scenes = crashScenes({ THREE, group: this.group, groundAt: () => 0, streets: () => live.streets, traffic: () => live.vehicles, focus: () => this.focus(), notify: (t) => this.notify(t), dims: VEHICLE_DIMS,
      street: () => [...this.street(), ...this.units], onRoad: live.city.kerbside?.onRoad ? (x, z) => live.city.kerbside.onRoad(x, z) !== false : null,
      unseenAt: (x, z) => { const f = this.focus(), d = Math.hypot(x - f.x, z - f.z); return d > 120 || this.sight(f.x, f.z, x, z); },
      clear: ({ vehicles = [], people = [], shop = null }) => {
        for (const id of vehicles) { this.wrecks.delete(id); this.crashes.units.delete(id); this.crashes.shoves.delete(id); live.drivers.cars?.delete?.(id); }
        for (const id of people) { this.downs.delete(id); this.gone.set(id, performance.now()); }
        const known = people.filter((id) => !String(id).startsWith("drill:"));
        return this.self() ? this.send("crash_cleared", { vehicles, people: known, shop }) : null;
      },
      mechanicNear: () => null, shut: () => {} });
  }
  //: ``yaw``: facing what struck them, so that they lie with the head away from it (Unreal has them fall that way: KerbsideMoves Knock).
  down(id, x, z, yaw, more = {}) { this.downs.set(id, { id, x, z, yaw, axis: yaw + Math.PI, t: performance.now(), carried: true, ...more }); }

  // ---- a hearing -----------------------------------------------------------------------------------
  makeCourt() {
    const P = this;   // (for the getter below)
    const ctx = { standY: 0, root: { children: [] }, avatar: { rotation: { get y() { return P.at.yaw; } } }, placeAvatar: (x, y, z, yaw) => this.put(x, y, z, yaw), groundAt: () => this.at.y, getYaw: () => this.at.yaw };
    const build = () => {
      const g = new THREE.Group(); g.userData.courtSeats = courtChairs();
      return { group: g, gavel: new THREE.Group(), showExhibit: (title, side) => { this.exhibit = title ? { title, side } : null; } };
    };
    this.courtroom = createCourtSession({ THREE, R: this.R, ctx, group: this.group, send: (...a) => this.send(...a), notify: (t) => this.notify(t), me: () => this.me(), glass: null, build,
      hear: (kind) => this.sounds.hear(kind), caption: (c) => { this.caption = c; }, onEnd: () => { this.asks.stand(); this.court = null; this.caption = null; this.exhibit = null; },
      ...courtPeople(this),
      originFor: (here) => (this.court = { x: round(here.x - 6), y: round(this.at.y - COURT_DOWN_M), z: round(here.z - 25) }) });
  }
  async goToCourt(id) { if (this.car.active || this.police.locked) return this.notify("Not now: get out of the car first."); await this.asks.stand(); const ok = await this.courtroom.enter(id); if (!ok) this.court = null; return ok; }

  // ---- talking -------------------------------------------------------------------------------------
  //: Who is on the telephone: the same ones as on the page (clips.mjs), who used to be none here.
  onPhone(q) { return Boolean(q?.person) && !q.extra && !q.down && !this.reacting.has(q.id) && (q.person.age ?? 30) >= 18 && /^(walk_|sit_)?phone$/.test(clipFor(q, hash32(q.id)) || ""); }
  //: The kind of place someone is outside or in: where they work on a break, else the shop they are at.
  placeKind(q) {
    const id = /break|counter/.test(q.activity || "") ? q.person?.work?.id ?? q.person?.work : q.indoors, pl = id !== undefined && id !== null ? this.live.roster.places.get(id) || this.live.roster.places.get(Number(id)) : null, k = pl?.shops?.[0];
    return !k ? null : /^bar$|pub|tavern/.test(k) ? "bar" : k === "gym" ? "gym" : /restaurant|cafe|bakery|diner|pizza|deli|ice_cream|american|mexican|japanese|chinese|thai|vietnamese|indian|korean|italian|mediterranean|seafood/.test(k) ? "food" : "shop";
  }
  //: What there is about you just now that someone could remark on (street-manners.mjs).
  manner() {
    const c = this.car, car = c.active, at = car ? c : this.at, K = this.live.city.kerbside?.onRoad, near = (q, m) => Math.hypot(q.x - at.x, q.z - at.z) < m, V = this.police.vehicles(), hand = car ? null : this.crime?.robbery.hand();
    return { rain: Boolean(this.weather?.rain), dog: null, doors: car ? [] : this.doorsNear(at), vehicles: this.live.vehicles.filter((v) => !v.parked && !v.hidden && v.id !== c.vehicle && near(v, 14)),
      police: { near: V.filter((v) => near(v, 40)).length + this.police.people().filter((q) => near(q, 25)).length, chase: Boolean(this.police.chase?.on) && V.some((v) => near(v, 45)), held: Boolean(this.police.locked) },
      you: { x: at.x, z: at.z, yaw: at.yaw, speed: car ? c.speed : this.live.player.speed || 0, on: car ? "car" : "foot", onWalk: K ? K(at.x, at.z) === false : false, armed: !hand ? null : hand === "pistol" ? "gun" : this.crime.robbery.armed() ? "weapon" : null,
        carrying: Boolean(this.crime?.work.load), blood: (this.self()?.injuries || []).some((j) => !j.treated && !j.healed && j.severity >= 3), jumping: (this.fell?.v || 0) > 1.6, indoors: Boolean(this.room), busy: Boolean(this.hold || this.moment || this.courtroom.active || this.riding || this.crime?.robbery.busy) } };
  }
  doorsNear(at) { const out = []; for (const p of this.live.roster.places.values()) { const d = p.door || p.front; if (d && Math.abs(d.x - at.x) < 2.5 && Math.abs(d.z - at.z) < 2.5) out.push({ x: d.x, z: d.z }); } return out; }
  //: Something heard that people have words for. (A city car's horn, now and then: you have none of your own yet.)
  toldOf(kind, at) {
    const T = this.now(), bar = this.bar; if (!bar) return;
    if (kind === "shot" || kind === "glass" || kind === "crash") bar.did(kind, at || this.focus());
    else if (kind === "horn" && at && T - (this.honked ?? -Infinity) > 90_000) { this.honked = T; bar.did("honk", at); }
  }
  makeTalk() {
    const { live, R, voices } = this; this.ahead = new Map(); this.walkingOn = new Map();
    const file = (name) => { try { return JSON.parse(this.read(name)); } catch { return null; } };
    const load = async (name) => (name === "npc-voices.json" && voices ? voices.over(file(name), file) : file(name));
    const wet = () => (this.weather?.rain ? "rain" : (this.weather?.fog || 0) > 0.25 ? "fog" : "clear");
    const who = (e) => { const q = e?.person; if (!q) return null; const t = temperamentOf(q); return { id: q.id ?? e.id, name: q.name || "Someone", sex: q.sex || null, age: q.age, role: "resident", job: q.role || null, tone: ["reserved", "warm", "direct", "expressive"][hash32(String(q.id), "tone-family") % 4], mood: t.temper > 0.72 ? "cross" : t.temper < 0.3 ? "chatty" : "calm", standing: "stranger", tie: tieOf(this, e) }; };
    this.whoOf = (e) => { const w = who(e); return w && { ...w, ...this.talks.who(e), ...this.race?.who(e) }; };
    this.bar = createTalkBar({ h: null, base: "http://localhost/city/", load, meta: (pack) => voices?.meta(pack), show: (s) => { const gain = (n) => [...this.ahead.values()].find((q) => q.n === n)?.gain ?? 0.2; this.talk = { ...s, hints: s.hints.map((h) => ({ ...h, word: actionOf(h.word), ...(h.n ? { gain: gain(h.n) } : {}) })) }; }, me: () => this.focus(), yaw: () => this.at.yaw, speed: () => (this.car.active ? 9 : live.player.speed || 0), people: () => [...this.people, ...this.talks.entries(), ...this.counter.entries()], converse: (w, e, c) => this.race?.converse(w, c) || this.talks.converse(w, c) || this.counter.converse(w, c, e),
      can: (deed, w, e) => this.can(deed, w, e), deed: (deed, w, e) => this.deed(deed, w, e), fallout: (f, w, e) => this.fallout(f, w, e), setting: () => this.setting(),
      unasked: UNASKED.unreal, mayStart: () => this.mayStart(), facing: () => whoIsNear(this)?.e || null,
      sound: () => ({ on: true, say: (o) => this.sayClip(o), ahead: (o) => this.fetchAhead(o) }), weather: wet, hour: () => this.hour ?? 12, personOf: (e) => this.whoOf(e), self: () => this.you(),
      talkTo: (w) => this.holdFor(w.id), letGo: (id) => this.letGo(id),
      askFavour: async (w, kind, { offer = 0, thing = null } = {}) => {
        if (w.face) return this.talks.deal(kind, thing);
        const e = this.entries.get(w.id), person = e?.person; let on = { kind: "idle", spare: 60 };
        try { const plan = person && live.city.planOf?.(person, this.tt); if (plan) on = onTheirWay(plan, this.tt.minute); } catch { /* free */ }
        const r = await this.send("ask_favour", { npc: { id: w.id, name: w.name, age: person?.age, role: person?.role, wage: person?.wage }, kind, on, offer });
        if (r.ok && r.verdict === "help") { this.reacting.set(w.id, { kind: kind === "make_way" ? "aside" : "wait", until: this.now() + 25_000 }); }
        return r;
      },
      fmt: (x) => R.fmt(x), onPhone: (e) => this.onPhone(e), street: () => this.manner(), driver: (v) => { const id = v.vehicle?.owner, p = id && live.roster.people.get(id); return p ? { id, person: p, x: v.x, z: v.z, yaw: v.yaw } : null; }, kindAt: (e) => this.placeKind(e), ring: (on) => { if (on) this.sounds.hear("phone_buzz"); }, onCall: () => {},
      free: () => !(!this.bar?.talkingTo && this.crime?.work.taken()) && !this.moment && (!this.car.active || this.talks.atWindow()) && !this.riding && !this.courtroom.active && !this.police.locked && !this.crime?.busyWith() && (Boolean(this.bar?.talkingTo) || !(live.player.speed > 1.5)),
      callers: () => { const p = this.self(); return (p && this.world()?.callersFor?.(p.id)) || []; },
      caller: (kind) => { const name = { boss: "Work", lawyer: "Your lawyer" }[kind] || "Unknown number"; return { id: `call:${kind}`, name, sex: hash32(kind) % 2 ? "female" : "male", age: 42, tone: ["warm", "direct", "expressive"][hash32(kind) % 3], role: "resident" }; } });
  }
  //: You, as somebody who speaks: the one voice of the body you wear (voices.mjs PLAYERS), the same every time.
  you() { return { id: "!you", sex: this.sex || "male", age: 30 }; }
  wear({ sex, character }) {
    const is = playerSex({ sex, character }); if (!is) { this.log(`kerbside voices: whose voice has ${character || "nobody"}? (voices.mjs PLAYERS)`); return { ok: false, error: "nobody known by that name" }; }
    if (is !== this.sex) this.ahead.clear();          // (what was fetched for the one before you is not theirs)
    this.sex = is; return { ok: true, sex: is };
  }
  //: Whether anybody may start on you unasked (street-manners.mjs UNASKED says how often): not over a pop-up, a shop, a
  //: call or the phone, nor while you are at something.
  mayStart() {
    const C = this.crime, v = this.counter?.visit;
    return !(this.race?.racing || this.screen || this.choices?.open || this.menus?.open || this.kitchen?.open || this.moment || this.hold || this.room || this.riding || this.car.active || this.courtroom.active || this.summons || C?.bar || C?.work.taken() || C?.busyWith() || (v && this.now() - v.last < 4000));
  }
  //: Somebody you are talking with stands still for it, where they were when it began (not where their day has got to: they
  //: were set down there at each answer, out of reach, and the talk was over with nothing more said, 29 December 2026).
  holdFor(id) {
    const until = this.now() + 60_000, r = this.reacting.get(id); if (this.talking?.id === id) { this.talking.until = until; return; }
    if (this.talking) this.letGo(this.talking.id);
    this.talking = { id, until, ...(r?.kind === "back" ? { x: r.x, z: r.z } : {}) }; if (r?.kind === "back") this.reacting.delete(id);
    const w = this.walkingOn.get(id); if (w) { Object.assign(this.talking, { x: w.x, z: w.z, q: w.q, day: w.to }); this.walkingOn.delete(id); }
  }
  //: Then on with their day, on foot from where they stood.
  letGo(id) {
    const t = this.talking; if (t?.id !== id) return; this.talking = null; if (!Number.isFinite(t.x)) return;
    if (t.gone) this.walkingOn.set(id, { q: t.q, x: t.x, z: t.z, to: t.day, until: this.now() + 20_000 });
    else if (!this.reacting.has(id)) this.reacting.set(id, { kind: "back", pace: 1.6, act: null, x: t.x, z: t.z, t: this.now(), until: this.now() + BACK_MS });
  }
  //: Someone their day has taken indoors meanwhile is still here while you talk, and walks to that door after.
  stillHere(list, dt) {
    const t = this.talking, there = (id) => list.some((q) => q.id === id);
    // (Not one who lies hurt, who is an officer after you, or who stands at a counter: they are drawn by those.)
    const drawn = (id) => this.downs.has(id) || this.gone.has(id) || this.police.hidden(id) || [...this.talks.entries(), ...this.counter.entries()].some((q) => q.id === id);
    if (t?.q && (t.gone = !there(t.id) && !drawn(t.id))) list.push({ ...t.q, act: null, moving: false });
    const comes = this.race?.kept((id) => there(id) || drawn(id)); if (comes) list.push(comes);
    for (const [id, w] of this.walkingOn) {
      const dx = w.to.x - w.x, dz = w.to.z - w.z, L = Math.hypot(dx, dz);
      if (there(id) || drawn(id) || L < 0.4 || this.now() > w.until) { this.walkingOn.delete(id); continue; }
      const s = this.stepRound(w, dx / L, dz / L, Math.min(L, 1.4 * dt)); list.push({ ...w.q, x: w.x, z: w.z, yaw: Math.atan2(-s.x, -s.z), moving: true, speed: 1.4, act: null, activity: "walking" });
    }
  }
  //: A recorded line to be played: Unreal asks for it by its number (serve.mjs /voice). It is told of it once the recording
  //: is open, so that the words and the voice come together; ``fetchAhead`` gives the number, and opens it, before it is said.
  clipKey({ url, offset, rate = 1 }) { const pack = String(url).split("/").pop().replace(/\.[a-z0-9]+$/, ""); return { pack, key: `${pack}|${round(offset, 1000)}|${round(rate, 1000)}` }; }
  fetchAhead({ url, offset, length, rate = 1, db = 67, at }) {
    const { pack, key } = this.clipKey({ url, offset, rate }), had = this.ahead.get(key); if (had) { had.t = this.now(); return had.n; }
    this.n += 1; this.ahead.set(key, { n: this.n, pack, offset: round(offset, 1000), length: round(length, 1000), rate, t: this.now(), gain: this.gainAt(db, at || this.at) });
    if (this.ahead.size > 32) this.ahead.delete(this.ahead.keys().next().value);
    this.voices?.loading?.(pack); return this.n;
  }
  gainAt(db, at) { return round(Math.min(1, SPEECH_OVER * gainOf(notchesOf(levelAt(db, Math.hypot(at.x - this.at.x, at.z - this.at.z)), this.volume))), 1000); }
  sayClip({ key, url, offset, length, at, db = 67, rate = 1, onstart, onfail, wanted }) {
    const { pack, key: clip } = this.clipKey({ url, offset, rate }), had = this.ahead.get(clip); this.ahead.delete(clip); const mine = key === "!you" ? this.saidAlready : null; if (mine) this.saidAlready = null; if (!had) this.n += 1;
    // (``mine``: Unreal said it as you pressed, by the number it was offered with.)
    const one = { n: mine || (had?.n ?? this.n), key: String(key), pack, offset: round(offset, 1000), length: round(length, 1000), x: at?.x ?? this.at.x, z: at?.z ?? this.at.z, db, rate, t: this.now(), fail: onfail }; let t0 = null;
    const go = () => { if (one.stop || (wanted && !wanted())) return; one.t = this.now(); t0 = performance.now(); this.says.push(one); if (this.says.length > 24) this.says.shift(); onstart?.(); };
    const wait = this.voices?.loading?.(pack);
    if (wait) wait.then((ok) => (ok ? go() : onfail?.())); else go();
    return { time: () => (t0 === null ? 0 : (performance.now() - t0) / 1000), move: (x, z) => { one.x = x; one.z = z; }, stop: () => { one.stop = true; } };
  }

  // ---- cards over everything -----------------------------------------------------------------------
  card(kind, title, lines = [], choices = [], ms = 0) { this.n += 1; this.moment = { n: this.n, kind, title, lines, choices, until: ms ? this.now() + ms : 0, t: this.now() }; }
  //: A card with only "Continue" on it goes by itself: when you walk on, or after a while. (Walking already as it came up: not at once.)
  cardStep() {
    const m = this.moment, P = this.live.player; if (m?.choices.length !== 1) return;
    const age = this.now() - m.t, speed = Math.abs(P.speed || 0); if (speed < 0.2) m.stood = true;
    if (age > CARD_MS || (speed > 0.4 && !P.driving && age > (m.stood ? CARD_LEAST_MS : CARD_WALKED_MS))) this.pick(m.choices[0].id).catch(() => {});
  }

  // ---- what the player does ------------------------------------------------------------------------
  async act(body) {
    this.saidAlready = body.act === "pick" && Number(body.said) || null;          // (your line, said by Unreal at the press: sayClip)
    switch (body.act) {
      case "pick": return this.pick(String(body.id));
      case "choose": return this.choices.choose(String(body.id), body.n);
      case "punch": return this.moment ? { ok: true, missed: true } : swing(this, body);
      // (Struck and seen in Unreal: play-fight.mjs.)
      case "blow": return this.fight.blow(body);
      case "scene": return this.fight.scene(body);
      case "car": return this.takeCar(body);
      // (What each car of the table does, once: Unreal drives by it. docs/220-cars.md.)
      case "cars": this.crashes.speaks = Boolean(body.crash); return { ok: true, cars: drivenBy(this.R).map((c) => ({ ...c, shell: this.crashes.shell(c) })) };
      case "crash": case "car_damage": case "shoved": return this.crashes.act(body);
      case "out": { const was = this.car.vehicle; this.car.vehicle = null; this.car.plate = null; if (was) await this.cars.leave(was); return { ok: true }; }
      case "ride": return this.ride(body);
      case "hear": { const at = Number.isFinite(body.x) ? { x: body.x, z: body.z } : null; return { ok: this.sounds.hear(String(body.kind), at) }; }
      case "self": return this.wear(body);
      // The phone, taken out to its home screen or put away; what is pressed on it, and what is typed. Each is answered with
      // the page as it then is, and with ``n``, the number Unreal gave the press: an older page told after it is not taken.
      case "phone": if (body.again) { this.phoneSince = -Infinity; return this.phoneSaid({ ok: true }); } this.screen = (body.open ?? !this.screen) ? { app: "home", zoom: this.screen?.zoom, n: body.n } : null; this.phoneAt = -Infinity; this.readPhone(); return this.phoneSaid({ ok: true, page: this.screen?.app || null });
      // (Unreal keeps three left cars: one of your own is drawn with the street again, where you left it.)
      case "towed": if (this.cars.has(String(body.id))) this.taken?.delete(String(body.id)); return { ok: true };
      case "press": { const r = await this.press(String(body.id), Number(body.n) || 0); return this.phoneSaid(r); }
      case "type": if (!this.screen) return { ok: false, error: "the phone is away" }; this.screen = { ...typed(this.screen, body.text, body.on !== false), n: Number(body.n) || 0 }; this.phoneAt = -Infinity; this.readPhone(); return this.phoneSaid({ ok: true });
      // (The map in the corner: a place on it chosen or let go of, and what it asks for: corner-map.mjs.)
      case "map": return this.corner.act(body);
      // (For a picture tour, never in the game: the card you are let out under.)
      case "show_card": if (!process.env.KERBSIDE_SENSES_SHOW) return { ok: false, error: "no such act" }; this.card("arrested", "Released after 1 day in custody", [`Booked for ${bookedFor([{ memo: "Battery on Sarah Murphy (Sarah Murphy)" }])}`, "Day 1: no sleep, the cell block was loud all night.", "Fines owed: nothing. (A picture of the card only.)"], [{ id: "ok", word: "Continue", run: () => {} }]); return { ok: true };
      case "talk": return this.speakTo(String(body.id));
      case "room": this.room = typeof body.room === "string" && body.room ? body.room : null; return { ok: true };
      case "bike": case "bike_off": return this.bikes.act(body);
      case "home_edit": return this.homeEdit ? this.homeEdit.act(body) : { ok: false, error: "not now" };
      case "tutorial": return this.tutorial ? this.tutorial.act(body) : { ok: false, error: "not now" };
      case "race_ready": case "race_line": case "race_spot": case "race_back": case "race_quit": return this.race.act(body);
      default: if (/^(things_|vault_|bag_open$)/.test(body.act)) return this.vault.act(body); if (/^(shop_|wear$)/.test(body.act)) return this.shopping.act(body); if (/^menu_/.test(body.act)) return this.menus.act(body); if (/^kitchen_/.test(body.act)) return this.kitchen.act(body); return (await this.asks.act(body)) || (this.moment ? { ok: false, error: "not now" } : await this.crime.act(body)) || { ok: false, error: "no such act" };
    }
  }
  //: Clicked on, in the street: they speak now, if they are near enough to hear you.
  whoCalled(id) { return this.people.find((q) => q.id === id) || [...this.talks.entries(), ...this.counter.entries()].find((q) => q.id === id) || null; }
  speakTo(id, first = null) {
    const e = this.whoCalled(id);
    if (!e || e.down || e.extra || !e.person) return { ok: false, error: "nobody there to talk to" };
    if (this.crime.work.busyHands()) return { ok: false, error: "your hands are busy" };
    if (Math.hypot(e.x - this.at.x, e.z - this.at.z) > 4.4) { this.notify("Go a little nearer to talk."); return { ok: false, error: "too far" }; }
    return { ok: Boolean(this.bar.start(e, null, first)) };
  }
  //: Pressed on the phone: what it does, and in ``said`` or ``error`` what the phone tells you of it.
  async press(id, n = 0) {
    if (!this.screen) return { ok: false, error: "The phone is away." };
    if (n) this.screen.n = n;
    if (/^(text|choice)[|]/.test(id)) { const r = await this.pick(id); if (this.fresh) await this.fresh(); this.phoneKeep = {}; this.phoneAt = -Infinity; this.readPhone(); return { ...r, ...(r.ok ? { said: "Sent." } : {}) }; }
    const was = this.screen, did = press(was, id, this.phoneWorld());
    if (!did) return { ok: false, error: "That does nothing just now." };
    let out = did.error ? { ok: false, error: did.error } : { ok: true, said: did.said };
    if (did.volume) { this.volume = Math.min(VOLUME_MOST, Math.max(0, this.volume + did.volume)); out.said = `Volume ${this.volume} of ${VOLUME_MOST}`; }
    if (did.guide !== undefined) { if (did.guide) this.guide.start(did.guide); else this.guide.stop(); }
    if (did.send || did.run) {
      try { const r = did.run ? await did.run(this) : await this.send(...did.send); out = r?.ok ? { ok: true, said: r.said || (typeof did.said === "function" ? did.said(r) : did.said) || "Done.", away: Boolean(r.going), quiet: Boolean(r.quiet) } : { ok: false, error: r?.error || "That did not work." }; } catch (error) { this.log(`kerbside phone: ${id}: ${error.message}`); out = { ok: false, error: "That did not work. Try again." }; }
      if (this.fresh) await this.fresh();
      this.phoneKeep = {};
    }
    // (Not done: the page you were on, with the reason over it.)
    if (this.screen) { const next = out.ok ? did.s : did.s && !did.send && !did.run ? did.s : { ...was, sure: undefined }; this.screen = next && !out.away ? { ...next, n: Math.max(n, was.n || 0) } : null; }
    if (!this.screen && !out.quiet && (out.error || out.said)) this.notify(out.error || out.said);
    this.phoneAt = -Infinity; this.readPhone();
    return out;
  }
  async pick(id) {
    if (id === "tutorial_skip") return this.tutorial?.skip() || { ok: false, error: "not now" };
    const m = this.moment;
    if (m) { const c = m.choices.find((q) => q.id === id); if (!c) return { ok: false, error: "not on the card" }; this.moment = null; await c.run?.(); return { ok: true }; }
    if (id.startsWith("law|")) return lawPress(this, id);
    // A message, answered with one of the words under it (phone.mjs).
    const [kind, ...rest] = id.split("|");
    if (kind === "text" || kind === "choice") {
      const r = kind === "text" ? await this.send("reply_text", { thread: rest[0], hint: rest[1] }) : await this.send("answer", { thread: rest[0], message: Number(rest[1]), choice: rest[2] });
      if (!r.ok) this.notify(r.error); else this.sounds.hear("phone_buzz");
      this.phoneAt = -Infinity; return r;
    }
    if (id === "court_leave" && this.courtroom.active) { this.courtroom.leaving(); return { ok: true }; }
    if (id === "next" && this.courtroom.active) { this.courtroom.skip(); return { ok: true }; }
    this.bar.pick(id);
    return { ok: true };
  }
  // ---- what a choice in a talk really does (docs/179 section 10) -------------------------------------
  //: Whether it can be done here and now: talk-run.mjs offers no other.
  can(deed, w, e) {
    const p = this.self(), d = e ? Math.hypot(e.x - this.at.x, e.z - this.at.z) : Infinity, robbery = this.crime.robbery, free = !this.hold && !this.car.active && !this.riding && !this.courtroom.active;
    if (!p) return false;
    if (deed === "attack") return free && d <= TALK_PUNCH_M && !robbery.armed() && this.people.some((q) => q.id === e?.id && !q.down);
    if (deed === "threaten") return d < 6;
    if (deed === "rob") return robbery.free() && robbery.armed() && (this.counter.is(w?.id) ? Boolean(robbery.till()) : d <= this.R.crime.robbery.reach_m && this.people.some((q) => q.id === e?.id && !q.down && !q.clerk));
    if (deed === "checkout") return Boolean(this.shopping.now) && this.shopping.bill().lines.length > 0;
    if (deed === "menu" || deed === "browse") { const H = this.counter.is(w?.id) && !robbery.armed() ? this.asks.here() : null; return Boolean(H?.c) && this.asks.kitchen(H.place) === (deed === "menu") && this.asks.sold(H.place).length > 0; }
    if (deed === "giveup") return Boolean(this.police.chase?.on) && !this.car.active && this.police.units().some((u) => Math.hypot((u.officer || u).x - this.at.x, (u.officer || u).z - this.at.z) < 45);
    if (deed.startsWith("give_")) { const W = this.world(); return d < (e?.car ? 9 : 4) && Boolean(W?.purse) && W.purse(p).cash >= this.R.money(Number(deed.slice(5))); }
    return false;
  }
  //: Done, as you say it. (``swung``: Unreal throws the arm; the blow is this one, so it does not ask for another.)
  async deed(deed, w, e) {
    if (deed === "attack") { if (!this.fight.shows) this.swung += 1; return this.fight.ask(e?.id); }
    if (deed === "giveup") return { ok: this.police.surrender() };
    if (["checkout", "menu", "browse"].includes(deed)) { this.bar.end(true); return this.asks.counter(); }   // (the one menu: shop-menu.mjs)
    if (deed === "rob") { const R = this.crime.robbery, t = this.counter.is(w?.id) ? R.till() : null; return R.doIt(t ? { id: "till", till: t } : { id: "rob", who: this.people.find((q) => q.id === e.id) }); }
    if (deed.startsWith("give_")) { const r = await this.send("give_cash", { npc: { id: w.id, name: w.name, x: e.x, z: e.z }, amount: Number(deed.slice(5)) }); if (r.ok) this.sounds.hear("coins"); this.notify(r.ok ? `You give ${String(w.name).split(" ")[0]} ${this.R.fmt(r.given)}.` : r.error); return r; }
    return { ok: false, error: "no such deed" };
  }
  //: What comes of an insult or a threat: they swing at you, run, turn away, or call the police about it.
  async fallout({ does, kind }, w, e) {
    if (!e || does === "stand" || does === "leave") return;
    const at = { x: e.x, z: e.z }, till = this.counter.is(w.id) ? this.crime.robbery.clerks.get(String(this.counter.visit?.id)) : null;
    if (till) { till.act = "Call"; till.until = this.now() + 30_000; }
    else this.reacting.set(e.id, { kind: { swing: "fight", run: "flee", call: "call" }[does], until: this.now() + { swing: 3000, run: 9000, call: 12_000 }[does], t: this.now(), ...at });
    const r = await this.send("confront", { npc: { id: w.id, name: w.name, ...at }, kind, does });
    if (!r.ok) return;
    if (does === "swing" && this.fight.shows) { const q = this.people.find((o) => o.id === e.id); if (q) this.fight.start(q, { blows: 2, does: "fight" }); }
    else if (does === "swing") { await new Promise((ok) => setTimeout(ok, 500)); if (Math.hypot(at.x - this.at.x, at.z - this.at.z) < 3) { const h = await this.send("hit_back", { npc: w.id }); this.sounds.hear("punch"); if (h.ok && h.hurt) this.notify(`${w.name} hits you: -${h.hurt} health`); } else await this.send("hit_back", { npc: w.id, missed: true }); }
    if (r.offence && does === "call") this.police.crime(r.offence, at, { victim: { id: w.id, name: w.name, phone: true }, unseenVictim: Boolean(till) });
  }
  //: Whoever has hold of you just now, and how: what you can say to them (talk-bar.mjs ``setting``).
  setting() {
    const at = this.at;
    if (this.moment || this.courtroom.active) return null;
    if (this.riding) { const id = `${this.riding.kind === "taxi" ? "cab" : "bus"}:${this.riding.id}`; return { set: "driver", who: { id, name: "Driver", age: 47, job: this.riding.kind === "taxi" ? "taxi_driver" : "bus_driver" }, at: { id, x: at.x, z: at.z } }; }
    const near = this.police.units().map((u) => ({ u, o: u.officer || u, d: Math.hypot((u.officer || u).x - at.x, (u.officer || u).z - at.z) })).sort((a, b) => a.d - b.d)[0]; if (!near || (near.d > 16 && !this.police.locked)) return this.helpSetting();
    const { u, o, d } = near, id = u.officer ? `officer:${u.id}` : u.id, how = (set) => ({ set, who: { id, name: "Officer", age: 38, role: "police" }, at: { id, x: o.x, z: o.z } });
    if (this.police.locked) return d < 5 ? how("arrested") : null;
    if (u.stop) return u.stop.outcome === "cite" && u.stop.step === "talk" ? how("stopped") : null;
    return this.police.chase?.on ? (!this.car.active && d < 16 ? how("chased") : null) : this.helpSetting();
  }
  //: The driver whose car you have just run into, the doctor who has just let you go, a crew at work on somebody at your feet.
  helpSetting() {
    const at = this.at, now = this.now(), B = this.bumped, S = this.seenBy;
    if (B) {
      const v = this.live.vehicles.find((q) => q.id === B.id) || B, p = this.live.roster.people.get(B.owner), on = this.bar?.midTalk("crash");
      if (!p || now - B.t > (on ? 45_000 : 15_000) || Math.hypot(v.x - at.x, v.z - at.z) > 9) this.bumped = null;
      else { if (on && !this.wrecks.has(B.id)) this.live.drivers.stop(B.id, { who: "me", speed: B.speed, x: B.x, z: B.z, yaw: B.yaw, until: Date.now() / 1000 + 4 }); return { set: "crash", who: { ...p, id: B.owner }, at: { id: B.owner, x: v.x, z: v.z, car: true, person: p } }; }
    }
    if (S && now - S.t < 14_000) return { set: "doctor", who: S.who, at: { id: S.who.id, x: at.x, z: at.z } };
    const m = this.car.active ? null : this.scenes.people().find((q) => q.work === "treat" && Math.hypot(q.x - at.x, q.z - at.z) < 4);
    return m ? { set: "medic", who: { ...m.person, id: m.person?.id || m.id }, at: m } : null;
  }
  witnesses(x, z, but = null) { return Math.min(5, this.people.filter((q) => q.id !== but && !q.down && seesIt(this.R, q, { x, z }, { range_m: this.R.damage.witness_reach_m, blocked: (...a) => this.sight(...a) })).length); }
  //: X (play-blows.mjs swing): whoever is in front of you, within reach. The blow lands as the fist gets there.
  async punch(them = null) {
    if (this.hold || this.car.active || this.courtroom.active) return { ok: false, error: "not now" };
    const at = this.at, fx = -Math.sin(at.yaw), fz = -Math.cos(at.yaw);
    let best = them ? this.people.find((q) => q.id === them && !q.down) || null : null, bd = best ? Math.hypot(best.x - this.at.x, best.z - this.at.z) : PUNCH_M;
    if (!best) for (const q of this.people) {
      const dx = q.x - at.x, dz = q.z - at.z, d = Math.hypot(dx, dz);
      if (d < bd && !q.down && (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.5) { best = q; bd = d; }
    }
    if (!best) { this.sounds.hear(MISS, at, { db: -4 }); this.bar.did("swing", at); return { ok: true, missed: true }; }
    const q = best, L = Math.max(bd, 0.05), dx = (q.x - at.x) / L, dz = (q.z - at.z) / L;
    await new Promise((r) => setTimeout(r, 260));
    this.sounds.hear("punch", q);
    // (They cry out as it lands, not once the world has answered.)
    this.bar.did("punch", { id: q.id, x: q.x, z: q.z, by: "you" });
    const seed = this.random(), zone = seed < 0.6 ? "head" : "chest", hard = this.random() < 0.18;
    const police = this.people.some((e) => e.id !== q.id && ["police", "patrol"].includes(e.person?.role) && Math.hypot(e.x - q.x, e.z - q.z) < 45);
    const r = await this.send("strike_person", { npc: { id: q.id, name: q.person?.name, role: q.person?.role, phone: true, age: q.person?.age, x: q.x, z: q.z, yaw: q.yaw }, witnesses: this.witnesses(q.x, q.z, q.id), reaction: { kind: hard ? "fall" : "flinch", zone, steps: 1, fracture: false }, near: { police } });
    if (!r.ok) { this.notify(r.error); return r; }
    const name = q.person?.name || "them";
    if (r.down) this.down(q.id, q.x + dx * 0.5, q.z + dz * 0.5, Math.atan2(dx, dz), { carried: (r.injury?.severity || 1) >= 3 });
    else this.reacting.set(q.id, { kind: { flee: "flee", "call police": "call", "call for help": "call", freeze: "freeze", "hit back": "fight" }[r.response] || "freeze", act: zone === "head" ? "HitHead" : "HitChest", until: this.now() + 7000, t: this.now(), x: q.x, z: q.z, yaw: Math.atan2(dx, dz) });
    if (r.down) this.bar.did("down", { id: q.id, x: q.x, z: q.z, by: "you" });
    if (r.offence) { if (r.arrest) this.police.arrestNow(r.offence, { x: q.x, z: q.z }); else this.police.crime(r.offence, { x: q.x, z: q.z }, { victim: { id: q.id, name: q.person?.name, phone: true } }); }
    if (r.response === "hit back" && !r.down) { await this.send("hit_back", { npc: q.id }); this.sounds.hear("punch"); this.notify(`${name} hits you back: -${r.hurt} health`); }
    else this.notify(r.down ? `${name} goes down: ${r.injury.type}` : `${name}: ${r.injury.type}`);
    this.look = 0;
    return { ok: true };
  }
  //: Into one of the city's parked cars: not yours, so a window goes and its alarm with it.
  async takeCar({ id, again = false }) {
    // (One you have had already, where you left it: its window is broken and its owner told.)
    const had = again && this.had?.get(id);
    if (had) { if (this.cars.has(id)) await this.cars.drive(id); Object.assign(this.car, { ...had, vehicle: id, active: true }); return { ok: true, model: had.model, plate: had.plate }; }
    if (this.talks.sold.has(id)) { this.notify("That one is sold."); return { ok: false, error: "that one is sold" }; }
    // (Your own, at the kerb: the books' word that you have taken it, and nothing broken.)
    const mine = this.cars.has(id) ? this.cars.read().find((q) => q.id === id) : null;
    if (mine) { const r = await this.cars.drive(id); Object.assign(this.car, { vehicle: id, plate: mine.plate, model: mine.model, active: true, x: mine.x, z: mine.z, yaw: mine.yaw }); (this.taken ||= new Set()).add(id); (this.had ||= new Map()).set(id, { model: mine.model, plate: mine.plate, shade: mine.shade ?? 0 }); if (!r.ok) this.notify(r.error); return { ok: true, model: mine.model, plate: mine.plate }; }
    const v = this.live.vehicles.find((q) => q.id === id);
    if (!v || !v.parked) return { ok: false, error: "that car is on its way somewhere" };
    const owner = v.vehicle?.owner || null, who = owner && this.live.roster.people.get(owner);
    Object.assign(this.car, { vehicle: id, plate: v.plate, model: v.model, active: true, x: v.x, z: v.z, yaw: v.yaw });
    this.taken = this.taken || new Set(); this.taken.add(id);
    this.had = this.had || new Map(); this.had.set(id, { model: v.model, plate: v.plate, shade: v.shade ?? 0 });
    // (Let in by the bar: booked already, and nothing broken.)
    if (this.crime.unlocked.has(id)) return { ok: true, model: v.model, plate: v.plate };
    this.sounds.hear("glass", v);
    const r = await this.send("strike_vehicle", { vehicle: { id, plate: v.plate, owner, ownerName: who?.name || null, parked: true, x: v.x, z: v.z }, part: { zone: "left", part: "glass", pane: "left" }, broke: true });
    if (r.ok && r.offence) { this.police.crime(r.offence, { x: v.x, z: v.z }, { plate: v.plate, alarm: r.alarm, victim: owner ? { id: owner, name: who?.name } : null, unseenVictim: Boolean(owner) }); this.notify("It is not yours: the window goes, and the alarm with it."); }
    return { ok: true, model: v.model, plate: v.plate };
  }
  async ride({ kind, id, off = false, km = 0 }) {
    if (off) { const cab = this.riding?.kind === "taxi" ? this.riding.id : null; this.riding = null; const r = await this.send("alight", { km }); if (cab) this.talks.tell({ id: `cab:${cab}`, person: { id: `cab:${cab}`, name: "Driver", age: 47, role: "taxi_driver" }, x: this.at.x, z: this.at.z }, "driver", "drop", { quiet: true }); if (r.ok && r.fare) this.notify(`${r.kind === "taxi" ? "Taxi" : "Bus"} fare: ${this.R.fmt(r.fare)}`); return r; }
    const r = await this.send("board", { kind, vehicle: id });
    if (r.ok) { this.riding = { kind, id }; if (kind === "bus") this.notify(`On the bus: ${this.R.fmt(r.ride.fare)}. Enter to get off at a stop.`); else this.notify(`In a taxi: ${this.R.fmt(this.R.transit.taxi_flag)} and ${this.R.fmt(this.R.transit.taxi_per_km)} a km. Enter when it stops, to get out and pay.`); if (kind === "taxi") this.talks.tell({ id: `cab:${id}`, person: { id: `cab:${id}`, name: "Driver", age: 47, role: "taxi_driver" }, x: this.at.x, z: this.at.z }, "driver", "greet", { quiet: true }); } else this.notify(r.error);
    return r;
  }

  // ---- a step --------------------------------------------------------------------------------------
  //: ``people``/``vehicles``: the street as sim.mjs has just stepped it; both are given back with what
  //: the law, the crews and your own doings make of them.
  step(dt, ms, tt, people, vehicles) {
    this.tt = tt; this.hour = tt.gameMinute / 60; this.hear(this.live.player);
    { const P = this.live.player, yours = !this.hold && !this.riding && !this.place; this.able.step(dt, { x: P.x, z: P.z, speed: P.speed, how: P.how, did: P.did, free: !P.driving && yours && !this.bikes.on, ride: !yours ? null : this.bikes.on ? "bike" : P.driving && this.car.active ? "car" : null, ball: this.able.balling, busy: this.important(), world: this.world()?.now ?? null, resting: Boolean(this.self()?.resting) }); }
    this.live.drivers.holds = this.scenes.holds();
    this.entries.clear();
    const list = [], T = performance.now();
    for (const { e, pos } of people) {
      if (this.downs.has(e.p.id) || this.crime.robbery.clerks.get(String(e.p.work?.id ?? e.p.work ?? ""))?.person === e.p || this.crime.robbery.keeper?.person === e.p) continue;
      if (this.police.hidden(e.p.id)) continue;   // (an officer off their beat and after you: police.mjs has them)
      const gone = this.gone.get(e.p.id);
      if (gone !== undefined) { if (T - gone < GONE_MS) continue; this.gone.delete(e.p.id); }
      list.push({ ...pos, id: e.p.id, person: e.p, e });
    }
    // (Out of your car, and it stands on the sidewalk.)
    if (this.drove && !this.car.active && !this.riding) this.bar.did("left_car", { ...this.drove, onWalk: this.live.city.kerbside?.onRoad?.(this.drove.x, this.drove.z) === false });
    this.drove = this.car.active ? { x: this.car.x, z: this.car.z } : null;
    this.contacts(list, vehicles);
    this.stillHere(list, dt);
    for (const q of list) { this.behave(q, dt); if (!q.act && !q.moving && q.gesture?.kind !== "sit" && this.onPhone(q)) q.act = "Call"; }
    for (const [id, d] of this.downs) this.lie(id, d, T, list);
    this.people = list;
    for (const q of list) this.entries.set(q.id, q);
    this.crashes.step();
    for (const v of vehicles) {
      const w = this.wrecks.get(v.id);
      if (!w) continue;
      Object.assign(v, { x: w.x, z: w.z, yaw: w.yaw, moving: false, speed: 0, wrecked: true, held: "wreck" });
      this.scenes.wreck({ id: v.id, x: w.x, z: w.z, yaw: w.yaw, model: v.model }, T);
      const p = this.scenes.wreckPose(v.id);
      if (p) Object.assign(v, p.hidden ? { hidden: true } : { x: p.x, z: p.z, yaw: p.yaw });
    }
    this.scenes.step(Math.min(dt, 0.1), T, ms / 1000);
    // (All of the time that has gone, in tenths: a step held up by a busy machine -- Unreal beside it -- was cut
    // to one tenth, and the chase and everyone in it ran at two thirds of the clock's time, 2026-12-25.)
    const gone = this.policedAt === undefined ? dt : (ms - this.policedAt) / 1000; this.policedAt = ms;
    for (let left = Math.max(0, Math.min(gone, 1)); left > 1e-3; left -= 0.1) { this.police.frame(Math.min(left, 0.1)); if (this.police.locked) break; }
    if (this.courtroom.active) this.courtroom.frame(dt);
    // In someone's hands: their pose, and moved by them alone.
    const pose = this.police.pose;
    this.hold = this.police.locked ? "arrest" : null; this.pose = pose ? GESTURE[pose.kind] || null : null;
    if (this.police.locked && !this.place) this.put(this.at.x, this.at.y, this.at.z, this.at.yaw);
    this.law(ms); this.fate(); this.cardStep(); this.bikes.step(); this.choices.step(); this.menus.step(); this.vault.step(); this.kitchen.step(); this.fight.step(dt); this.crime.step(); this.talks.step(Math.min(dt, 0.2)); this.counter.step(); this.tutorial?.step(); this.asks.step(); this.race.step(dt); this.crime.sound();
    if (this.talking && this.now() > this.talking.until) this.talking = null;
    this.bar.frame(T / 1000, dt);
    if (this.courtroom.active) { this.people = this.courtroom.people(); }
    const extra = [...this.crime.robbery.people(), ...this.police.people(), ...this.scenes.people()].map((q) => ({ ...q, extra: true }));
    this.shownPeople = this.courtroom.active ? this.people.map((q) => ({ ...q, extra: true, y: q.at_y, act: courtAct(q) })) : [...list, ...extra];
    const units = [...this.police.vehicles(), ...this.scenes.vehicles().map((v) => ({ ...v, siren: v.model === "ambulance" && v.phase === "coming" }))];
    this.shownVehicles = [...vehicles.filter((v) => !v.hidden && !this.police.hidden(v.id) && !(this.taken?.has(v.id)) && !this.race.hides(v)), ...this.cars.street(), ...this.race.cars(), ...this.bikes.street(), ...units, ...(this.crime.work.van ? [this.crime.work.van] : [])].map((v) => this.crashes.drawn(v));
    this.listen();
    this.boxes = boxesOf(this.group);
  }
  //: The street as it is, when the step above could not be finished: nobody stands still for it (parts.mjs).
  plainly(people, vehicles) { this.shownPeople = people.map(({ e, pos }) => ({ ...pos, id: e.p.id, person: e.p, e })); this.shownVehicles = vehicles.filter((v) => !v.hidden); }
  //: Someone as they are just now: a caller, one hit, one talking with you, one waiting for you.
  behave(q, dt) {
    // (Where they are now, not where their day has them: one who ran is away from you, and calls from there.)
    const r = this.reacting.get(q.id), at = this.at, day = { x: q.x, z: q.z };
    if (r && Number.isFinite(r.x)) { q.x = r.x; q.z = r.z; }
    if (this.police.personFrame(q.id, q, () => temperamentOf(q.person), dt, false, true)) return;
    if (this.race.person(q, dt)) return;
    if (r) {
      if (this.now() > r.until) {
        // Then back to their day on foot, not in one jump.
        if (r.kind === "back" || !Number.isFinite(r.x)) { this.reacting.delete(q.id); Object.assign(q, day); return; }
        Object.assign(r, { kind: "back", act: null, until: this.now() + BACK_MS });
      }
      if (r.kind === "back") {
        const dx = day.x - r.x, dz = day.z - r.z, L = Math.hypot(dx, dz);
        if (L < 0.5) { this.reacting.delete(q.id); Object.assign(q, day); return; }
        const s = this.stepRound(r, dx / L, dz / L, Math.min(L, (r.pace || 2.6) * dt)); Object.assign(q, { x: r.x, z: r.z, yaw: Math.atan2(-s.x, -s.z), moving: true, speed: r.pace || 2.6 }); return;   // (an officer who found nothing walks)
      }
      const age = this.now() - (r.t || 0);
      if (r.act && age < 700) { Object.assign(q, { x: r.x, z: r.z, yaw: r.yaw, moving: false, act: r.act }); return; }
      if (r.wait > this.now()) { Object.assign(q, { x: r.x, z: r.z, yaw: r.yaw, moving: false, speed: 0, act: null }); return; }
      if (r.kind === "fight" && this.fight.foes.has(q.id)) {
        // At you: up to arm's length, the fists up. (The blows are Unreal's.)
        const dx = at.x - r.x, dz = at.z - r.z, L = Math.hypot(dx, dz) || 1, yaw = Math.atan2(-dx, -dz), go = L > 1.35;
        if (go) this.stepRound(r, dx / L, dz / L, Math.min(L - 1.25, (L > 3 ? 3.6 : 2) * dt));
        Object.assign(q, { x: r.x, z: r.z, yaw, moving: go, speed: go ? (L > 3 ? 3.6 : 2) : 0, act: go ? null : "Guard", activity: "fighting you" }); return;
      }
      if (r.kind === "give") { Object.assign(q, { x: r.x, z: r.z, yaw: Math.atan2(q.x - at.x, q.z - at.z), moving: false, speed: 0, act: r.stance }); return; }
      if (r.kind === "flee") { const dx = (r.x ?? q.x) - at.x, dz = (r.z ?? q.z) - at.z, L = Math.hypot(dx, dz) || 1, k = 4.2 * dt; r.x ??= q.x; r.z ??= q.z; const s = this.stepRound(r, dx / L, dz / L, k); Object.assign(q, { x: r.x, z: r.z, yaw: Math.atan2(-s.x, -s.z), moving: true, speed: 4.2, activity: "running from you" }); }
      else { r.x ??= q.x; r.z ??= q.z; Object.assign(q, { x: r.x, z: r.z, yaw: Math.atan2(q.x - at.x, q.z - at.z), moving: false, speed: 0, act: r.kind === "call" ? "Call" : r.kind === "fight" ? "PunchGuard" : r.kind === "freeze" ? r.stance || null : null }); }
      return;
    }
    if (this.talking?.id === q.id) {
      const t = this.talking; t.x ??= q.x; t.z ??= q.z; if (!t.gone) t.day = day; t.q = q;
      Object.assign(q, { x: t.x, z: t.z, yaw: Math.atan2(t.x - at.x, t.z - at.z), moving: false, speed: 0, act: this.bar.says(q.id) ? "Talk" : null, activity: "talking with you" });
    }
  }
  //: ``r`` moved ``k`` metres the way (x, z) points, or round what stands there: nobody runs through a building.
  stepRound(r, x, z, k) {
    const city = this.live.city;
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1]) {
      const c = Math.cos(turn), s = Math.sin(turn), w = { x: x * c - z * s, z: x * s + z * c };
      if (city?.footprintAt?.(r.x + w.x * 0.7, r.z + w.z * 0.7)) continue;
      r.x += w.x * k; r.z += w.z * k; return w;
    }
    return { x, z };
  }
  //: One down in the road: till the crew has them, or they get up by themselves.
  lie(id, d, T, list) {
    if (d.carried) this.scenes.casualty({ id, x: d.x, z: d.z, yaw: d.yaw, axis: d.axis }, T);
    const p = d.carried ? this.scenes.casualtyPose(id) : null, person = this.live.roster.people.get(id) || { id, name: "Someone" };
    if (p?.hidden) return;
    if (!d.carried && T - d.t > DOWN_MS) { this.downs.delete(id); return; }
    list.push({ id, person, e: { p: person }, x: p?.x ?? d.x, z: p?.z ?? d.z, yaw: p?.yaw ?? d.yaw, lift: p?.lift || 0, moving: false, speed: 0, down: true, act: T - d.t < FALL_MS && !d.shown ? "Fall" : "LieHurt", activity: "hurt" });
  }
  //: What your car runs into, and what the city's cars run into (you among it).
  contacts(list, vehicles) {
    const c = this.car, T = performance.now();
    for (const h of this.live.hits?.splice(0) || []) this.carHit(h, list);
    if (!c.active || T - this.lastHit < 900) return;
    const [w, , l] = VEHICLE_DIMS[c.model] || VEHICLE_DIMS.sedan, fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), speed = Math.abs(c.speed);
    if (speed < 1.2) return;
    for (const q of list) {
      const dx = q.x - c.x, dz = q.z - c.z, a = dx * fx + dz * fz, b = dx * fz - dz * fx;
      if (q.down || Math.abs(a) > l / 2 + 0.6 || Math.abs(b) > w / 2 + 0.35) continue;
      this.lastHit = T; this.sounds.hear(speed > 8 ? "crash" : "crash_small", q);
      const to = { x: q.x + fx * Math.min(9, 1 + speed * 0.5), z: q.z + fz * Math.min(9, 1 + speed * 0.5) };
      this.down(q.id, to.x, to.z, c.yaw + Math.PI); this.bar.did("ran_over", { ...to, id: q.id });
      this.send("collision", { kind: "hit_person", speed, npc: { id: q.id, name: q.person?.name, x: to.x, z: to.z, yaw: c.yaw } }).then((r) => {
        if (r.ok && r.offence) this.police.crime(r.offence, to, { victim: { id: q.id, name: q.person?.name }, plate: c.plate });
        this.notify(r.ok ? `You hit ${q.person?.name || "someone"} at ${Math.round(speed * MPH)} mph: ${r.injury.type}.${r.offence?.advice ? ` ${r.offence.advice}` : ""}${r.bill ? ` Their care is billed to you: ${this.R.fmt(r.bill)}.` : ""}` : r.error); });
      return;
    }
    // (Unreal feels what the car runs into, and tells of it: car-crashes.mjs.)
    if (this.crashes.speaks) return;
    for (const v of vehicles) {
      if (v.id === c.vehicle || this.taken?.has(v.id) || this.wrecks.has(v.id)) continue;
      const [vw, , vl] = VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan;
      if (Math.hypot(v.x - c.x, v.z - c.z) > (l + vl) / 2 + 0.6 || !touching(c, l + 0.5, w + 0.2, v, vl, vw)) continue;
      this.lastHit = T;
      const other = v.speed || 0, rel = Math.abs(speed - other * Math.cos((v.yaw || 0) - c.yaw)), owner = v.vehicle?.owner || null, who = owner && this.live.roster.people.get(owner);
      if (rel < 1.2) return;
      if (owner && !v.parked) this.bumped = { id: v.id, owner, t: this.now(), speed: rel, x: v.x, z: v.z, yaw: v.yaw || 0 };
      this.sounds.hear(rel > 6 ? "crash" : "crash_small", v);
      if (rel >= 7) this.wrecks.set(v.id, { x: v.x, z: v.z, yaw: v.yaw || 0 });
      else this.live.drivers.stop(v.id, { who: "me", speed: rel, x: v.x, z: v.z, yaw: v.yaw, until: Date.now() / 1000 + 8 });
      this.send("collision", { kind: "hit_vehicle", speed: rel, own: speed, other, car: c.vehicle, vehicle: { id: v.id, plate: v.plate, model: v.model || null, x: v.x, z: v.z, yaw: v.yaw, parked: Boolean(v.parked), driver: v.parked ? null : owner, driverName: who?.name } }).then((r) => {
        if (!r.ok) { this.notify(r.error); return; }
        if (r.offence && !this.race.passes(r.offence)) this.police.crime(r.offence, { x: v.x, z: v.z }, { victim: owner ? { id: owner, name: who?.name } : null, unseenVictim: Boolean(owner), plate: c.plate });
        this.look = 0; if (!r.died) this.notify(`Crash at ${Math.round(rel * MPH)} mph into ${v.plate || "a car"}: it is ${r.vehicle.state}.${r.hurt ? ` -${r.hurt} health.` : ""}`); });
      return;
    }
  }
  //: A car of the city's that could not stop: you, someone on foot, or another car.
  carHit(h, list) {
    if (h.player) {
      if (this.moment) return;
      this.sounds.hear("crash_small", h); this.fight.knock(h);
      if (!this.self()) return;
      this.send("collision", { kind: "hit_by_car", speed: h.speed, vehicle: { id: h.car, x: h.x, z: h.z, yaw: h.yaw } }).then((r) => { this.look = 0; if (r.ok && !r.died) this.notify(`Hit by a car at ${Math.round(h.speed * MPH)} mph: ${String(r.injury.type).replace(/_/g, " ")}, -${r.injury.health} health`); });
      return;
    }
    if (h.speed < CITY_CRASH.speed_ms || performance.now() - this.lastCityCrash < CITY_CRASH.every_ms) return;
    this.lastCityCrash = performance.now(); this.sounds.hear("crash", h);
    if (h.kind === "vehicle" && h.target) { this.crashes.between(h, this.live.vehicles); this.wrecks.set(h.who, { ...h.target }); this.wrecks.set(h.car, { x: h.x, z: h.z, yaw: h.yaw }); }
    else { const q = list.find((x) => x.id === h.who); if (q) this.down(q.id, q.x - Math.sin(h.yaw) * 2, q.z - Math.cos(h.yaw) * 2, h.yaw + Math.PI); }
  }
  //: Speeding where it is seen, and the hearings that are open to you.
  law(ms) {
    const c = this.car;
    // (A race is driven where nobody of the police looks: no camera and no stop for its speed. Whoever is hurt by it is another matter.)
    if (c.active && this.self() && !this.race.racing) {
      const mph = Math.abs(c.speed) * MPH, limit = this.speedLimitAt(c.x, c.z) * MPH;
      if (mph - limit >= 11) {
        const seen = witnessOf(this.R, c, { cameras: [], vehicles: this.live.vehicles });
        if (seen && ms - (this.lastCam.get(seen.id) || 0) > 120_000) {
          this.lastCam.set(seen.id, ms);
          this.send("speed_camera", { over_mph: mph - limit, mph, witness: { kind: seen.kind, id: seen.id } }).then((r) => { if (r.ok && r.pursuit && r.offence) this.police.speeding(r.offence, seen); });
        }
      }
    }
    // (A day in court: asked about in the pop-up, never over something you are doing, then at the next quiet moment: legal.mjs.)
    const quiet = !this.moment && !this.courtroom.active && !this.police.afterYou && !c.active && !this.hold && !this.crime.busyWith() && !this.crime.bar && !this.screen && !this.talk.hints.length && !this.talk.ringing && !this.race.busy;
    this.legal.step(ms, quiet);
  }
  //: Said over you while a card is up, by somebody who is not drawn: the desk that lets you out, the doctor who does.
  overYou(id, role, moment, age) { this.talks.tell({ id, person: { id, name: role === "doctor" ? "Doctor" : "Officer", age, role }, x: this.at.x, z: this.at.z }, role, moment, { quiet: true }); }
  //: Health at nothing (the books say so, injury.mjs W.die): the moment, then the hospital's own account.
  fate() {
    const d = this.self()?.died;
    if (!d || d.at === this.diedSeen) return;
    this.diedSeen = d.at; this.card("fatal", "FATAL", [], [], 2800);
    setTimeout(() => {
      const h = this.home(); if (h) this.put(h.x, this.at.y, h.z, h.yaw);
      this.car.out = this.now(); this.car.vehicle = null;
      this.card("fatal", "You were rushed to the hospital and revived", [`${String(d.cause || "your injuries").replace(/_/g, " ")}`, `Back on your feet at ${Math.round(d.after?.health ?? 50)} health`, `Owed to the hospital: ${this.R.fmt(d.fee || 0)}`], [{ id: "ok", word: "Continue", run: () => this.send("acknowledge_death", {}) }]);
      this.wards = (this.wards || 0) + 1; this.overYou("doctor:ward", "doctor", this.wards > 1 && this.wards % 2 === 0 ? "again" : "discharge", 51); this.seenBy = { t: this.now(), who: { id: "doctor:ward", name: "Doctor", age: 51, role: "doctor" } };
    }, 2800);
  }

  // ---- what is heard -------------------------------------------------------------------------------
  listen() {
    const t = performance.now() / 1000, P = this.live.player, at = this.at, W = this.weather || {};
    if (!this.about || Math.hypot(at.x - this.about.x, at.z - this.about.z) > 18) this.about = { x: at.x, z: at.z, shore: this.shoreAt(at), green: this.greenAt(at) };
    const inside = this.courtroom.active ? "court" : this.room;
    const state = { t, hour: this.hour, unread: this.unread, cooking: this.kitchen.sizzling, shore_m: this.about.shore, green: this.about.green, weather: { rain: W.rain ? 0.65 : 0, wind: 0.28 + 0.2 * Math.sin(t / 17) + 0.1 * Math.sin(t / 6.1), fog: W.fog || 0 },
      you: { x: at.x, z: at.z, yaw: at.yaw, speed: P.speed || 0, running: (P.speed || 0) > this.R.law.senses.noise.run_ms, on: inside ? "wood" : this.live.city.kerbside?.onRoad?.(at.x, at.z) === false && this.about.green > 0.7 ? "grass" : "concrete", air: false, swim: false, car: this.car.active ? { id: this.car.vehicle || "!car", model: this.car.model, speed: this.car.speed } : null, ride: this.riding || null, room: inside },
      vehicles: inside === "court" ? [] : this.shownVehicles.map((v) => ({ id: v.id, x: v.x, z: v.z, speed: Math.abs(v.speed || 0), model: v.model, siren: Boolean(v.siren), chase: Boolean(v.siren && v.speed > 14), parked: Boolean(v.parked), blocked: 0 })),
      dogs: [], people: this.people.filter((q) => !q.down).map((q) => ({ id: q.id, x: q.x, z: q.z, moving: q.moving, speed: q.speed })) };
    if (this.car.active && !state.vehicles.some((v) => v.id === state.you.car.id)) state.vehicles.push({ id: state.you.car.id, x: at.x, z: at.z, speed: Math.abs(this.car.speed), model: this.car.model, siren: false, parked: false, blocked: 0 });
    for (const b of this.live.buses) state.vehicles.push({ id: b.id, x: b.x, z: b.z, speed: b.dwelling ? 0 : b.speed || 0, model: "bus", siren: false, parked: false, blocked: 0 });
    const { steady, once } = this.sounds.step(state), all = [...steady, ...once];
    // (No volume of its own: each at the gain ten notches give it, and Unreal turns it down.)
    const loud = choose(all, { you: at, volume: this.volume, playing: this.playing });
    const say = (s) => { const L = loud.get(s.key), file = L && this.fileOf(s); return file ? { key: s.key, file, loop: Boolean(this.clips[s.sound]?.loop), gain: round(L.gain, 1000), rate: round(s.rate || 1, 1000), hz: L.hz, ...(Number.isFinite(s.x) ? { x: round(s.x), z: round(s.z) } : {}) } : null; };
    this.playing = new Set(steady.filter((s) => loud.has(s.key)).map((s) => s.key));
    const now = this.now();
    for (const s of once) { const q = say(s); if (q) this.once.push({ ...q, n: (this.n += 1), t: now }); }
    this.once = this.once.filter((q) => now - q.t < KEEP_MS).slice(-24);
    this.heard = { steady: steady.map(say).filter(Boolean), once: this.once };
  }
  fileOf(s) { const c = this.clips[s.sound]?.clips; if (!c?.length) return null; const k = s.pick !== undefined ? Math.floor(s.pick * c.length) : hash32(s.key) % c.length; return c[Math.min(k, c.length - 1)].file.replace(/\.[a-z0-9]+$/, ""); }
  //: The bay is north of the Marina: how far its edge is from here, by the lots and streets south of it.
  shoreAt(at) { let far = -Infinity; for (const n of this.live.streets.nodes) if (Math.abs(n.x - at.x) < 180 && -n.z > far) far = -n.z; return Math.max(8, far - -at.z + 60); }
  greenAt(at) { const C = this.live.city; let open = 0, n = 0; for (const r of [12, 30, 55]) for (let k = 0; k < 8; k += 1) { const x = at.x + Math.cos(k * Math.PI / 4) * r, z = at.z + Math.sin(k * Math.PI / 4) * r; n += 1; if (!C.footprintAt(x, z) && C.kerbside?.onRoad && !C.kerbside.onRoad(x, z)) open += 1; } return Math.min(1, Math.max(0.12, (open / n - 0.35) * 1.6)); }

  // ---- what Unreal is sent -------------------------------------------------------------------------
  //: The phone's page as it stands, read twice a second while it is out (a thread shown is a thread read).
  phoneWorld() {
    const world = this.world(), player = this.self(), at = this.focus(), now = world?.now ?? this.now(), minute = Math.floor((this.hour ?? 12) * 60) % 1440;
    const o = { toXZ: (lon, lat) => { const F = this.live.F, q = F?.fromLonLat ? F.fromLonLat(lon, lat) : null; return q ? { x: q[0], z: q[1] } : {}; }, R: this.R, play: this, keep: (this.phoneKeep ||= {}), world, player, streets: this.live.streets, lines: this.live.lines, places: this.live.roster.places, at, home: this.home(), address: this.home()?.address || null, resting: Boolean(player && world?.atHome?.(player)), now, volume: this.volume, goal: this.guide.goal, goalBy: this.guide.by, ahead: () => this.guide.ahead(),
      listings: () => this.listings(), clock: { time: `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`, date: new Date(now).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Los_Angeles" }) } };
    o.status = () => { try { return world.cmd_status.call(world, player.id); } catch { return {}; } };
    // (The way there, worked out again only once you have gone a little.)
    o.routes = (to) => { const W = this.ways; if (!W || W.id !== to.id || W.x0 !== to.x || Math.hypot(W.x - at.x, W.z - at.z) > 25) this.ways = { id: to.id, x0: to.x, x: at.x, z: at.z, list: routesTo(o, to) }; return this.ways.list; };
    return o;
  }
  readPhone() {
    if (!this.screen) { this.phone = null; return; }
    if (this.now() - (this.phoneAt ?? -Infinity) < 500) return;
    this.phoneAt = this.now();
    this.phone = phoneOf(this.screen, this.phoneWorld());
    // (Numbered as it changes: told whole for a second, and after that only that it is still the same.)
    const { time, ...rest } = this.phone, text = JSON.stringify(rest); if (text !== this.phoneText) { this.phoneText = text; this.phoneV = (this.phoneV || 0) + 1; this.phoneSince = this.now(); }
    if (this.phone.thread && this.phone.thread !== this.readThread) { this.readThread = this.phone.thread; this.send("read_thread", { thread: this.phone.thread }); }
  }
  //: The page as Unreal is told of it: whole, or (told already) its number alone.
  phoneTold(whole = false) { const p = this.phone; return !p ? null : { ...(whole || this.now() - this.phoneSince < PHONE_WHOLE_MS ? p : { page: p.page, time: p.time, same: true }), v: this.phoneV, n: this.screen?.n || 0 }; }
  phoneSaid(out) { return { ...out, phone: this.phoneTold(true) }; }
  snapshot() {
    this.readPhone();
    const now = this.now(), m = this.moment, court = this.courtroom.active;
    if (m?.until && now > m.until && m.kind !== "card" && !m.choices.length) this.moment = null;
    const hints = m ? m.choices.map(({ id, word }) => ({ id, word })) : this.choices.open || this.menus.open || this.vault.open || this.kitchen.open ? [] : court ? (this.courtroom.started ? [{ id: "next", word: "Next" }, { id: "court_leave", word: "Walk out" }] : [{ id: "court_leave", word: "Leave" }]) : this.phone?.chat && this.phone.buttons.length ? this.phone.buttons : this.talk.hints.length ? (this.crime.work.busyHands() ? [] : this.talk.hints) : this.tutorial?.hints() || [];
    const line = this.talk.line ? { name: this.talk.line.name || "", text: this.talk.line.text, me: Boolean(this.talk.line.me) } : this.talk.ringing ? { name: "Phone", text: this.talk.ringing, me: false } : null;
    return { you: { hold: this.hold, pose: this.pose, swing: this.swung, hidden: this.hidden, inside: court ? "court" : null, out: this.car.out && now - this.car.out < 1500 ? this.car.out : 0, place: this.place && (this.hold || now - this.trust < 6000) ? { ...this.place, x: round(this.place.x), z: round(this.place.z), yaw: round(this.place.yaw, 1000), ...(this.hold && this.police.pose?.kind === "pinned" ? { still: true } : {}) } : null },
      phone: this.phone && !m ? this.phoneTold() : null, way: m || court ? null : this.guide.told(), map: this.corner.snapshot(), bike: this.bikes.snapshot(), drive: this.crashes.drive(), stood: this.crashes.stood(), mail: m ? null : this.talks.snapshot(), sold: [...this.talks.sold], shopping: this.shopping.snapshot(),
      health: this.self()?.vitals ? Math.round(this.self().vitals.health) : null, tired: this.able.tired(), able: this.able.told(), gained: this.able.gained(), notes: this.notes.filter((q) => now - q.t < NOTE_MS).map(({ n, text, again }) => ({ n, text, ...(again ? { again } : {}) })), line, hints,
      caption: this.caption ? { ...this.caption, ...(this.exhibit ? { exhibit: this.exhibit.title } : {}) } : null, moment: m ? { n: m.n, kind: m.kind, title: m.title, lines: m.lines } : null, choice: m ? null : this.choices.snapshot(), menu: m ? null : this.menus.snapshot(), things: m ? null : this.vault.snapshot(), vault: this.vault.told(), kitchen: this.kitchen.snapshot(), asks: this.asks.snapshot(), race: this.race.told(), ...(this.tutorial ? { tutorial: this.tutorial.told() } : {}), ...(this.homeEdit ? { rooms: this.homeEdit.told() } : {}),
      // (What each officer makes of you, for the script that leads a picture tour. Never on the screen.)
      ...(process.env.KERBSIDE_SENSES_SHOW ? { senses: this.police.minds() } : {}), fight: this.fight.snapshot(), crime: this.crime.snapshot(), work: this.crime.work.snapshot(), boxes: this.boxes || [], court: courtTold(this), sounds: this.heard, // (A line is told of till it has been said: one that began while the game stood still is taken up where it has got to, ``late`` s on.)
      ahead: [...this.ahead.values()].filter((s) => now - s.t < 30_000).slice(-16).map((s) => s.n), say: this.says.filter((s) => now - s.t < Math.max(KEEP_MS, s.length / (s.rate || 1) * 1000)).map((s) => ({ late: round((now - s.t) / 1000), n: s.n, key: s.key, pack: s.pack, offset: s.offset, length: round(s.length / (s.rate || 1), 1000), x: round(s.x), z: round(s.z), gain: this.gainAt(s.db, s), stop: Boolean(s.stop) })) };
  }
}
//: Whether two cars' bodies meet (each a box {x, z, yaw}, its length and width): by the axes of both.
export function touching(a, al, aw, b, bl, bw) {
  const ax = [[-Math.sin(a.yaw || 0), -Math.cos(a.yaw || 0)], [Math.cos(a.yaw || 0), -Math.sin(a.yaw || 0)]], bx = [[-Math.sin(b.yaw || 0), -Math.cos(b.yaw || 0)], [Math.cos(b.yaw || 0), -Math.sin(b.yaw || 0)]];
  const dx = b.x - a.x, dz = b.z - a.z, half = [[al / 2, aw / 2], [bl / 2, bw / 2]];
  for (const n of [...ax, ...bx]) {
    const r = (axes, h) => Math.abs(axes[0][0] * n[0] + axes[0][1] * n[1]) * h[0] + Math.abs(axes[1][0] * n[0] + axes[1][1] * n[1]) * h[1];
    if (Math.abs(dx * n[0] + dz * n[1]) > r(ax, half[0]) + r(bx, half[1])) return false;
  }
  return true;
}
