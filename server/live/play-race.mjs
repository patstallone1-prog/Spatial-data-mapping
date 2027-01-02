// The Hush Hush Racing Club in the street (docs/222-racing.md): its founder comes up to you, both cars stand at the line, you race, and
// later you text for the next one. The rules of a race and its rivals are in docs/city/racing.mjs, the books in racing-world.mjs.
//
// LivePlay makes one (``race``). What it goes through (``phase``):
//   idle    nothing; whether somebody may come up to you, or you have come to a meeting place, is looked at
//   come    the founder walks up to you;   talk   he asks (RaceTalk, in the bar every talk is in)
//   cut     the screen is dark and the cars are put where they belong (``cut``, ``put``): Unreal says ``race_ready`` when it is done
//   ready   at the line: do you want to race?;   race   count, race, finish;   after   what now?
//
//   told()  for Unreal (snapshot().race), or null: {phase, course, line, cut {n, title, sub, dark}, put {n, car, model, shade, plate, x, z, yaw},
//           run (racing.mjs told), result}. ``race_line`` gives the line to be drawn, once for each ``line``.
//   act     race_ready {n}, race_line, race_back, race_quit
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { carId, carOf, shadeFor } from "../../docs/city/cars.mjs";
import { paintNameOf } from "../../docs/city/vehicles.mjs";
import { Course, DRIVERS, RACE, Race, carFor, field } from "../../docs/city/racing.mjs";
import { meetingFor, partOf, raceById } from "../../docs/city/racing-world.mjs";
import { RACE_PLACES } from "../../docs/city/race-places.mjs";
import { VEHICLE_DIMS, bodyOf } from "../../docs/city/vehicles.mjs";
import { paintHex } from "./sim.mjs";

const file = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../docs/city/${name}`, import.meta.url)), "utf8"));
//: At the soonest this long after you have your car (ms, real time); after a no or a talk walked away from, and how often at most.
export const AFTER_CAR_MS = 180_000, AGAIN_MS = 900_000, ASKS_MOST = 3;
//: How near somebody is who comes up to you (m), how fast he walks (m/s), how long he tries (ms), how near he stops.
const COMES = { near: [7, 34], pace: 2.1, gives_up_ms: 40_000, lost_m: 48, stops_m: 1.5 };
//: Quiet about you for so long first (ms); how long the screen stays dark at the least, and at the most if Unreal says nothing.
const QUIET_MS = 6000, DARK_MS = 1400, READY_MS = 30_000, MEET_M = 26, RESULT_MS = 12_000;
//: Traffic about a race: seen no nearer than this it is kept off the course (m), so many in ten of it; cars by the course give way from
//: so far before a racer to so far behind it, at this speed (m/s), and move over so far (m).
export const EASE = { unseen_m: 100, off_in_10: 9, before_m: 110, behind_m: 14, pace: 4.5, over_m: 1.1, side_m: 42, wait: 0.5, stood_m: 2.5, stands_m: 60, walk_m: 190 };

const isOutside = (play, at) => !play.room && !play.live.city?.footprintAt?.(at.x, at.z);

//: His talk: the same shape as fence-talk.mjs. ``done(yes)`` is called on the word it belongs to.
export class RaceTalk {
  constructor({ who, words, ctx, again = false, done, pick = (list, k) => list[k % list.length] }) { Object.assign(this, { who, words, again, done, over: false, turn: 0, used: new Set(), seed: Math.abs([...String(ctx?.seed || "")].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)), pickOne: pick }); }
  line(side, group) { const q = this.pickOne(this.words[side][group], this.seed + this.turn); return { id: q.id, text: q.t, moment: q.m }; }
  begin() {
    if (this.again) return this.line("founder", "again");
    const a = this.line("founder", "hey"), b = this.line("founder", "pitch"); return { ...a, text: `${a.text} ${b.text}`, then: { ...b, text: "" } };   // (both are on the screen from the start: read once)
  }
  all() { return this.over ? [] : [{ id: "yes", word: "Join", tone: 1 }, ...(this.used.has("what") ? [] : [{ id: "what", word: "Ask more", tone: 2 }]), { id: "leave", word: "No thanks", tone: 3 }]; }
  options() { return this.all().map((o) => ({ ...o, say: this.saidFor(o.id)?.text })); }
  saidFor(id) { const g = { yes: "yes", what: "what", leave: "no" }[id]; return g ? this.line("you", g) : null; }
  pick(id) {
    const said = this.saidFor(id); if (!said || this.over) return null; this.used.add(id);
    if (id === "what") { const line = this.line("founder", "what"); return { said, line, ends: false }; }
    this.over = true; const yes = id === "yes", line = { ...this.line("founder", yes ? "meet" : "no"), deed: () => this.done(yes) };
    return { said, line, ends: true };
  }
  decided() { return null; }
}

//: The number of a car ``id`` in the first of these paints that is not yours: two white cars side by side were hard to tell apart.
export function inPaint(id, paints, yours) {
  const [model] = id.split("."), want = paints.find((p) => p !== yours);
  for (let i = 0; i < 6000; i += 1) { const s = (0.137 + i * 0.000731) % 1; if (paintNameOf(model, s) === want && carId(model, s) === id) return s; }
  return shadeFor(id, 0.3);
}

export class LiveRace {
  constructor(play) {
    Object.assign(this, { play, R: play.R, phase: "idle", n: 0, race: null, course: null, cut: null, put: null, result: null, words: file("race-words.json"), quietSince: null, carSince: null, asked: 0, lastAsk: -Infinity, founder: null, lineN: 0, near: null });
    this.docs = new Map(file("race-courses.json").courses.map((c) => [c.id, c])); this.rides = new Map();
  }
  get rec() { return this.play.self()?.racing || null; }
  get on() { return ["ready", "race"].includes(this.phase) || this.phase === "cut"; }
  get racing() { return Boolean(this.race && ["count", "race"].includes(this.race.state)); }
  //: A car you hit while you race brings no police after you: a chase from behind would be the end of most races. Somebody you run over does.
  passes(offence) { return offence.crime === "hit_vehicle" && (this.phase === "race" || (this.phase === "after" && !(this.play.now() - (this.result?.t ?? Infinity) > 12_000))); }   // (and while you roll to a stop)
  //: Taken up with it: nobody else starts on you, and no day in court is asked about.
  get busy() { return this.phase !== "idle"; }
  courseOf(id) { const d = this.docs.get(id); if (d && !(d instanceof Course)) this.docs.set(id, new Course(d)); return this.docs.get(id); }
  say(group, at = null) {
    const P = this.play, q = this.words.founder[group][Math.floor(P.random() * this.words.founder[group].length)], f = this.founder || this.rec?.founder; if (!q || !f) return { took: 1.2 };
    const e = at || (this.race && { x: this.race.rivals[0].x, z: this.race.rivals[0].z }) || P.focus(); return P.bar.tell(f.id, { id: f.id, name: f.name, sex: "male", age: 31, voice: this.words.voice }, { id: q.id, text: q.t, moment: q.m }, { id: f.id, ...e }, { db: 72 }) || { took: 1.2 };
  }
  youSay(group) { const P = this.play, q = this.words.you[group][Math.floor(P.random() * this.words.you[group].length)]; P.bar.tell("!you", P.you(), { id: q.id, text: q.t, moment: q.m }, P.focus()); }

  // ---- he comes up to you --------------------------------------------------------------------------------
  //: Whether anybody may come now: you have had a car for three minutes, and are walking in the street with nothing going on.
  mayCome() {
    const P = this.play, now = P.now(), own = P.cars.read().length > 0, r = this.rec; if (this.soon && own && !r?.joined) return P.mayStart() && !P.bar.talkingTo;   // (race-try.mjs)
    if (!own) { this.carSince = null; return false; } this.carSince ??= now;
    if (r?.joined || now - this.carSince < AFTER_CAR_MS || this.asked >= ASKS_MOST || now - this.lastAsk < AGAIN_MS) return false;
    const speed = P.live.player.speed || 0, free = P.live.player.said !== false && !P.car.active && !P.riding && !P.bikes?.on && speed > 0.3 && speed < 3.4 && isOutside(P, P.at) && P.mayStart() && !P.bar.talkingTo && !P.police.afterYou && !P.police.chase?.on && !P.fight?.foes?.size && (P.tutorial?.stage ?? "done") === "done";
    if (!free) { this.quietSince = null; return false; } this.quietSince ??= now; return now - this.quietSince >= QUIET_MS;
  }
  //: Who he is: one of those who are there anyway. The same man for good; first looked for among those whose own voice is his.
  whoComes() {
    const P = this.play, at = P.at, known = this.rec?.founder?.id, seen = (q) => { const n = Math.ceil(Math.hypot(q.x - at.x, q.z - at.z) / 0.5); for (let i = 1; i < n; i += 1) if (P.live.city?.footprintAt?.(q.x + (at.x - q.x) * i / n, q.z + (at.z - q.z) * i / n)) return false; return true; };
    const can = P.people.filter((q) => { const d = Math.hypot(q.x - at.x, q.z - at.z), a = q.person?.age ?? 0; return q.person && !q.extra && !q.down && !q.ride && !q.indoors && !q.chat && d > COMES.near[0] && d < (this.soon ? 75 : COMES.near[1]) && a >= 21 && a < 50 && String(q.person.sex || "").startsWith("m") && !["police", "patrol"].includes(q.person.role) && !P.reacting.has(q.id) && !P.onPhone(q) && (this.soon || seen(q)); });
    // (From along your own sidewalk, if there is anybody: not across the street between the parked cars.)
    const far = (q) => { const d = Math.hypot(q.x - at.x, q.z - at.z), n = Math.ceil(d), K = P.live.city?.kerbside?.onRoad; let over = 0; for (let i = 1; i < n; i += 1) { const x = q.x + (at.x - q.x) * i / n, z = q.z + (at.z - q.z) * i / n; if (K?.(x, z) || P.live.walkers?.carAt?.(x, z)) over = 40; } return d + over; };
    const list = can.map((q) => ({ q, d: q.id === known ? -1 : far(q) })).sort((a, b) => a.d - b.d).slice(0, 12);
    return list.find(({ q }) => this.gets(q, at))?.q || null;
  }
  //: Whether he gets to you from there, walked through beforehand: one was picked from behind a block, and stood in a corner of it.
  gets(q, at) {
    const f = { x: q.x, z: q.z }, most = COMES.pace * COMES.gives_up_ms / 1000 - 8; let way = 0;
    while (way < most) { const dx = at.x - f.x, dz = at.z - f.z, L = Math.hypot(dx, dz); if (L < COMES.stops_m + 0.3) return true; this.stepTo(f, dx / L, dz / L, 0.25, L, way / COMES.pace * 1000); way += 0.25; }
    return false;
  }
  //: He is there: at his place, or near enough and no nearer for a while.
  arrived() {
    const f = this.founder, P = this.play, now = P.now(), s = this.spotNow(), near = Math.hypot(P.at.x - f.x, P.at.z - f.z) < COMES.stops_m + 0.8; if (!near) { f.nearAt = null; return false; } f.nearAt ??= now;
    return s ? Math.hypot(s.x - f.x, s.z - f.z) < 0.3 || now - f.nearAt > 3000 : true;
  }
  come(q) { this.phase = "come"; this.asked += 1; this.lastAsk = this.play.now(); this.founder = { id: q.id, name: q.person.name || "Someone", x: q.x, z: q.z, yaw: q.yaw || 0, since: this.play.now() }; this.answer = null; }
  //: (play.mjs behave) Him, while he walks up and talks. True: nothing else moves him.
  person(q, dt) {
    const f = this.founder; if (!f || f.id !== q.id || !["come", "talk"].includes(this.phase)) return false;
    const P = this.play, at = P.at, spot = this.spotNow(), to = spot || at, dx = to.x - f.x, dz = to.z - f.z, L = Math.hypot(dx, dz) || 1, stops = spot ? 0.1 : COMES.stops_m, go = this.phase === "come" && L > stops;
    if (!q.kept) { f.day = { x: q.x, z: q.z }; f.q = { ...q }; } if (go) { const w = this.stepTo(f, dx / L, dz / L, Math.min(L - stops + 0.05, COMES.pace * dt), L); f.yaw = Math.atan2(-w.x, -w.z); } else f.yaw = Math.atan2(-(at.x - f.x), -(at.z - f.z));
    Object.assign(q, { x: f.x, z: f.z, yaw: f.yaw, moving: go, speed: go ? COMES.pace : 0, act: !go && P.bar.says(q.id) ? "Talk" : null, activity: go ? "walking up to you" : "talking with you" }); return true;
  }
  //: (play.mjs stillHere) Him, when his own day has taken him off the street meanwhile, into his shop or onto his bus: he comes all the same.
  kept(there) { const f = this.founder; return f?.q && ["come", "talk"].includes(this.phase) && !there(f.id) ? { ...f.q, x: f.x, z: f.z, yaw: f.yaw, act: null, moving: false, kept: true } : null; }
  //: Where he is to stand, as long as you are still where you were when it was found.
  spotNow() { const s = this.founder?.spot, at = this.play.at; return s && Math.hypot(at.x - s.me.x, at.z - s.me.z) < 1.3 ? s : null; }
  //: (Unreal, which sees the trees, the posts and the parked cars) Free places before you where his face is in the picture, the best first
  //: [[x, z], ...]: the first on the sidewalk, in no car and in nobody.
  spot(list) {
    const P = this.play, f = this.founder, city = P.live.city; if (!f || this.phase !== "come" || !Array.isArray(list)) return { ok: false };
    const at = { x: P.at.x, z: P.at.z }, road = (q) => Boolean(city?.kerbside?.onRoad?.(q.x, q.z));
    const free = list.slice(0, 16).map(([x, z]) => ({ x: Number(x), z: Number(z) })).filter((q) => Number.isFinite(q.x) && Number.isFinite(q.z) && Math.hypot(q.x - at.x, q.z - at.z) < 3 && !city?.footprintAt?.(q.x, q.z) && !P.live.walkers?.carAt?.(q.x, q.z)
      && !P.people.some((p) => p.id !== f.id && Math.hypot(p.x - q.x, p.z - q.z) < 0.7));
    const q = free.find((o) => !road(o)) || (road(at) ? free[0] : null); f.spot = q ? { ...q, me: at } : null; return { ok: Boolean(q) };
  }
  //: A step of his: round buildings, parked cars and you, on the side he began to go round on.
  stepTo(f, x, z, k, left, now = this.play.now()) {
    const P = this.play, city = P.live.city, shut = (ax, az, m) => city?.footprintAt?.(ax, az) || P.live.walkers?.carAt?.(ax, az) || (this.spotNow() && m < left && Math.hypot(ax - P.at.x, az - P.at.z) < 0.6 && Math.hypot(ax - P.at.x, az - P.at.z) < Math.hypot(f.x - P.at.x, f.z - P.at.z)), s = f.side || 1;
    for (const turn of [0, 0.5 * s, 1 * s, 1.5 * s, 2.1 * s, -0.5 * s, -1 * s, -1.5 * s, -2.1 * s]) {
      const c = Math.cos(turn), n = Math.sin(turn), w = { x: x * c - z * n, z: x * n + z * c }, m = Math.min(0.7, Math.max(left, 0.15)); if (shut(f.x + w.x * m, f.z + w.z * m, m)) continue;
      if (turn) { f.side = Math.sign(turn); f.sideT = now; } else if (now - (f.sideT || 0) > 2500) f.side = 0; f.x += w.x * k; f.z += w.z * k; return w;
    }
    f.x += x * k; f.z += z * k; return { x, z };          // (shut in: out of it)
  }
  //: Then on with his day, on foot from where he stands.
  lets() { const f = this.founder, P = this.play; if (f?.q && Number.isFinite(f.x) && P.people.some((q) => q.id === f.id && q.kept)) P.walkingOn.set(f.id, { q: f.q, x: f.x, z: f.z, to: f.day, until: P.now() + 20_000 });
    else if (f && Number.isFinite(f.x)) P.reacting.set(f.id, { kind: "back", pace: 1.5, act: null, x: f.x, z: f.z, t: P.now(), until: P.now() + 60_000 }); }
  //: (talk-bar.mjs) His own talk, when it is him.
  converse(who, ctx) { return this.phase === "talk" && who.id === this.founder?.id ? (this.talk = new RaceTalk({ who, words: this.words, ctx, again: this.asked > 1 && Boolean(this.rec?.no), done: (yes) => this.answered(yes) })) : null; }
  who(e) { return e?.person && (e.person.id ?? e.id) === (this.founder?.id ?? this.rec?.founder?.id) ? { voice: this.words.voice } : null; }
  async answered(yes) {
    const P = this.play, f = this.founder, npc = { id: f.id, name: f.name }; this.answer = yes;
    const r = await P.send("race_join", { npc, yes }); if (P.fresh) await P.fresh(); if (!r.ok) { P.notify(r.error); this.stop(); return; }
    if (yes) this.leaveAt = P.now() + 4600;
  }

  // ---- over there ------------------------------------------------------------------------------------------
  //: Dark, and both cars at the line: ``then`` when Unreal has you there.
  async goTo({ x, z, yaw, title, sub = "", then, car = null }) {
    const P = this.play; this.phase = "cut"; this.n += 1; const n = this.n; this.cut = { n, title, sub, t: P.now(), dark: true }; this.after = then; P.choices.close?.();
    await new Promise((r) => setTimeout(r, this.quick ? 0 : 700)); if (this.n !== n) return;
    await P.send("race_move", { x, z, back: Boolean(this.back && !this.race) });
    const id = car || this.ride; this.put = { n, car: id, x, z, yaw, ...this.drawnAs(id) };
    Object.assign(P.at, { x, z, yaw }); Object.assign(P.car, { vehicle: id, active: true, x, z, yaw, speed: 0, model: this.put.model, plate: this.put.plate }); (P.taken ||= new Set()).add(id); (P.had ||= new Map()).set(id, { model: this.put.model, plate: this.put.plate, shade: this.put.shade });
    if (P.cars.has(id)) { const r = await P.cars.drive(id); if (r && !r.ok) P.notify(r.error); }
  }
  drawnAs(id) { const P = this.play, own = P.cars.list.find((v) => v.id === id), had = P.had?.get(id), q = own || had || P.live.vehicles.find((v) => v.id === id) || {}; return { model: q.model || "sedan", shade: q.shade ?? 0, plate: q.plate || null }; }
  //: Where your own car stands while the dark is up, whatever Unreal last said of you (play.mjs hear).
  away(P) {
    const q = this.put; if (!q || (this.phase !== "cut" && !(this.play.now() < (this.trust || 0)))) return false; if (Math.hypot(P.x - q.x, P.z - q.z) < 12 && P.driving) return false;
    Object.assign(this.play.at, { x: q.x, z: q.z, yaw: q.yaw }); Object.assign(this.play.car, { active: true, x: q.x, z: q.z, yaw: q.yaw, speed: 0 }); return true;
  }
  ready(n) { if (this.cut && Number(n) === this.cut.n) this.cut.ready = true; return { ok: true }; }

  //: The cars on the grid of a course, and who drives them.
  make(id, { first = false } = {}) {
    const P = this.play, place = raceById(id), legs = place.legs.map((q) => this.courseOf(q)), mine = this.drawnAs(this.ride), car = carOf(this.R, mine.model, mine.shade), cars = this.R.vehicles.cars, r = this.rec || {};
    let who = first ? [DRIVERS[0]] : field({ races: Math.max(1, r.races || 0), wins: r.wins || 0, last: this.last || [], u: P.random }); if (place.duel) who = who.slice(-1);
    this.last = who.map((d) => d.id); const f = this.rec?.founder || this.founder;
    const rivals = who.map((d) => { const row = carFor(d, car, cars), [model] = row.id.split("."); const q = { ...d, id: `race:${d.id}`, name: d.id === "founder" ? (f?.name || "Hush").split(" ")[0] : d.name, car: row }; this.rides.set(q.id, { model, shade: inPaint(row.id, d.paint, paintNameOf(mine.model, mine.shade)), plate: `HUSH${DRIVERS.indexOf(d) + 1}` }); return q; });
    this.race = new Race({ courses: legs, me: { id: "me", name: "You", car }, rivals, common: cars["sedan.sonata"], u: P.random, first }); this.place = place; this.first = first; this.result = null; this.fee = 0; this.paid = false; this.setLine();
  }
  setLine() { this.course = this.race.course; this.lineN += 1; }
  lineUp(id, { first = false, title = null, sub = "", then }) { this.make(id, { first }); const e = this.race.me; return this.goTo({ x: e.x, z: e.z, yaw: e.yaw, title: title || this.place.street, sub: sub || this.place.name, then }); }

  // ---- at the line ------------------------------------------------------------------------------------------
  //: The first time: he asks you, from the car beside yours.
  meet() { this.phase = "ready"; this.say("ready"); this.askAt = this.play.now() + 2400; }
  ask() {
    const P = this.play, m = this.R.fmt, fee = this.rec?.races ? RACE.fee : 0, miles = Math.round(this.place.length / 160.934) / 10;
    return P.choices.ask({ id: "race", title: "Do you want to race?", lines: [`${this.place.name}, ${miles} miles`, fee ? `${m(this.R.money(fee))} from your Kerbcard, ${m(this.R.money(RACE.prize))} if you win` : `This one is free. ${m(this.R.money(RACE.prize))} if you win`],
      options: [{ id: "race", word: "Race", run: () => { if (this.first) this.youSay("race"); return this.begin(); } }, { id: "wait", word: "Give me a minute", run: () => { if (this.first) { this.youSay("wait"); this.say("wait"); } this.askAt = P.now() + 20_000; } }], leave: "Not now", onLeave: () => this.leave() });
  }
  async begin() {
    const P = this.play, r = await P.send("race_start", { course: this.place.id, vehicle: this.ride }); if (P.fresh) await P.fresh(); if (!r.ok) { this.leave(); return r; }
    this.fee = r.fee; this.phase = "race"; if (this.first) this.say("go"); this.goAt = P.now() + RACE.grid_s * 1000; P.guide.stop?.(); return { ok: true };
  }
  async leave() {
    const P = this.play; if (!this.race) return; if (this.first) this.say("quit");
    if (this.rec?.on) await P.send("race_quit", { before: !this.racing && this.race.state !== "done" });
    this.stop();
  }
  //: All of it away again; the cars go, the street is as it was.
  stop() { const f = this.founder; if (["come", "talk"].includes(this.phase) && f) this.lets(); Object.assign(this, { phase: "idle", race: null, course: null, cut: null, put: null, askAt: null, goAt: null, leaveAt: null, talk: null, place: null }); this.letDrive(); }

  // ---- driven ------------------------------------------------------------------------------------------------
  me() { const c = this.play.car; return { x: c.x, z: c.z, yaw: c.yaw, v: c.speed || 0 }; }
  others() {
    const P = this.play, out = [], near = (x, z) => this.race.entrants.some((e) => Math.abs(e.x - x) < 60 && Math.abs(e.z - z) < 60);
    for (const v of [...P.live.vehicles, ...P.live.buses || [], ...P.units]) { if (v.hidden || v.id === this.ride || this.hides(v) || this.rides.has(v.id) || P.taken?.has(v.id) || !near(v.x, v.z)) continue; const [w, , l] = VEHICLE_DIMS[v.model || "bus"] || VEHICLE_DIMS.sedan; out.push({ x: v.x, z: v.z, yaw: v.yaw || 0, v: v.parked || v.wrecked ? 0 : v.speed || 0, length: l, width: w }); }
    for (const q of P.people) if (near(q.x, q.z) && !q.indoors && P.live.city.kerbside?.onRoad?.(q.x, q.z)) out.push({ x: q.x, z: q.z, yaw: q.yaw || 0, v: 0, length: 0.8, width: 1.2 });
    return out;
  }
  frame(dt) {
    const P = this.play, R = this.race; if (!R) return;
    if (this.goAt && P.now() > this.goAt && R.state === "grid") { this.goAt = null; R.go(); P.sounds.hear("phone_note"); }
    const was = R.count; if (!["count", "race", "done", "between"].includes(R.state)) return;
    for (const e of R.step(Math.min(dt, 0.3), { me: this.me() }, R.state === "count" ? [] : this.others())) this.told1(e);
    if (R.count !== was && R.count) P.sounds.hear("phone_note");
    const e = R.me; if (R.state === "race" && e.time === null) this.stray(e, dt);
  }
  told1(e) {
    const P = this.play, R = this.race;
    if (e.kind === "done") { this.finish().catch((error) => P.log(`kerbside race: ${error.message}`)); }
    if (e.kind === "between") { const next = R.courses[R.leg + 1]; this.legAt = P.now() + 2600; this.legTo = next; }
  }
  //: Off the course, or stood still on it: the way back is offered, and the way out.
  stray(e, dt) {
    const P = this.play; this.stood = e.v < 0.8 ? (this.stood || 0) + dt : 0;
    const want = (e.lost && e.v < 14) || this.stood > 3.5; if (want && !P.choices.open && !(P.now() < (this.askedBack || 0))) {
      this.askedBack = P.now() + 9000;
      P.choices.ask({ id: "race_back", title: e.wrongFor > 0 ? "Wrong way" : e.lost ? "Off the course" : "Still racing?", options: [{ id: "back", word: "Back to the course", run: () => this.toCourse() }, { id: "quit", word: "Give up", run: () => this.giveUp() }], leave: "Drive on", ms: 8000 });
    } else if (!want && P.choices.is("race_back") && !e.lost && e.v > 3) P.choices.close();
  }
  async toCourse() {
    const P = this.play, R = this.race; if (!R || R.state !== "race") return { ok: false, error: "nobody is racing" };
    const q = R.back("me"); this.n += 1; await P.send("race_move", { x: q.x, z: q.z }); this.put = { n: this.n, car: this.ride, x: q.x, z: q.z, yaw: q.yaw, ...this.drawnAs(this.ride), quick: true }; this.trust = P.now() + 1500; Object.assign(P.car, { x: q.x, z: q.z, yaw: q.yaw, speed: 0 }); return { ok: true };
  }
  async giveUp() { const P = this.play, R = this.race; if (!R) return { ok: false, error: "nobody is racing" }; R.giveUp("me"); await P.send("race_quit", {}); if (P.fresh) await P.fresh(); if (this.first) this.say("quit"); this.result = { gaveUp: true, title: "You gave up", lines: [], t: P.now() }; this.phase = "after"; this.askAt = P.now() + 2500; return { ok: true }; }
  async finish() {
    const P = this.play, R = this.race; if (R.me.gone || this.phase !== "race") return; const t = R.told(), time = t.time; this.phase = "after";
    const r = await P.send("race_finish", { place: t.place, of: t.of, time, average: t.average, top: t.top }); if (P.fresh) await P.fresh();
    const rank = ["First", "Second", "Third", "Fourth"][t.place - 1] || `Number ${t.place}`, won = t.place === 1;
    this.result = { place: t.place, of: t.of, title: won ? "You won" : `${rank} place`, time, top: t.top, average: t.average, prize: r.prize || 0, fee: this.fee, money: r.prize ? `+${this.R.fmt(r.prize)}` : this.fee ? `-${this.R.fmt(this.fee)}` : "", record: Boolean(r.record && !r.first), t: P.now() };
    if (!r.ok) P.notify(r.error); if (won) P.sounds.hear("coins");
    if (this.first) { const bent = (P.crashes.drive()?.dmg || 0) > 0, a = this.say(won ? "won" : "lost"); this.later = [{ t: P.now() + (a.took + 0.6) * 1000, run: () => this.say(bent ? "bent" : "after") }, ...(bent ? [{ t: P.now() + (a.took + 4.5) * 1000, run: () => this.say("after") }] : [])]; }
    this.askAt = P.now() + (this.first ? 9000 : 5000);
  }
  //: Done: again here, somewhere else, or that was it.
  what() {
    const P = this.play, m = this.R.fmt, fee = m(this.R.money(RACE.fee));
    return P.choices.ask({ id: "race_after", title: "Race again?", lines: [`${fee} a race, ${m(this.R.money(RACE.prize))} if you win`], options: [
      { id: "again", word: "Race again here", sub: "Other drivers", run: () => this.again() }, { id: "else", word: "Somewhere else", sub: "The club sends you a place", run: () => this.elsewhere() }], leave: "Not now", ms: 25_000, onLeave: () => this.goHome() });
  }
  async again() { const id = this.place.id, back = this.back; if (!this.play.car.active) { this.goHome(); return { ok: false, error: "Get in your car first." }; } this.ride = this.play.car.vehicle; this.race = null; await this.lineUp(id, { then: () => this.begin() }); this.back = back; return { ok: true }; }
  async elsewhere() { const r = await this.play.send("race_next", { skip: true }); await this.goHome(); return r.ok ? { ok: true, said: "The club sent you a place. It is on your map." } : r; }
  //: Where the club drove you over, it drives you back.
  async goHome() {
    const b = this.back; this.back = null; if (!b || !this.play.car.active) { this.stop(); return; }
    this.race = null; this.course = null; this.ride = this.play.car.vehicle; this.back = b; await this.goTo({ ...b, title: b.street, sub: "Back with the club", then: () => { this.back = null; this.stop(); } });
  }

  // ---- the place you were sent ------------------------------------------------------------------------------
  //: The way there on your map as soon as the club has named one; and when you have come, the line.
  meeting() {
    const P = this.play, next = this.rec?.next; if (!next) { if (this.guided) { this.guided = null; } return; }
    const at = meetingFor(next.course, this.met?.n === next.n ? this.met : (this.met = { n: next.n, x: P.at.x, z: P.at.z })), c = raceById(next.course);
    if (this.guided !== next.n && !(this.answer && this.leaveAt)) { this.guided = next.n; P.guide.start({ id: `race:${next.n}`, name: `Hush Hush: ${c.name}`, x: at.x, z: at.z, kind: "place", near: 12 }); }
    const you = P.focus(), d = Math.hypot(you.x - at.x, you.z - at.z); if (d > MEET_M) { if (d > MEET_M + 20) this.near = null; return; }
    if (this.near === next.n || P.choices.open || P.moment) return;
    if (!P.car.active) { if (this.toldCar !== next.n) { this.toldCar = next.n; P.notify("This is the meeting place. Come in your car."); } return; }
    if (Math.abs(P.car.speed) > 2.5 || P.police.chase?.on) return; this.near = next.n;
    const r = this.rec, fee = r.races ? this.R.fmt(this.R.money(RACE.fee)) : null, prize = this.R.fmt(this.R.money(RACE.prize)), miles = Math.round(c.length / 160.934) / 10;
    P.choices.ask({ id: "race", title: c.name, lines: [`${miles} miles. ${fee ? `${fee} from your Kerbcard` : "The first one is free"}, ${prize} if you win`, at.over ? "You drive over there together." : c.about], options: [{ id: "race", word: "Race", run: () => this.join(next.course, at) }, { id: "other", word: "Somewhere else", run: () => P.send("race_next", { skip: true }).then((q) => { P.fresh?.(); return q; }) }], leave: "Not now" });
  }
  join(id, at) {
    const P = this.play, first = !this.rec?.races; if (!P.car.active) return { ok: false, error: "Come in your car." };
    this.ride = P.car.vehicle; if (this.R.money(RACE.fee) > (P.world()?.ledger?.balance(P.self()?.account) ?? Infinity) && !first) return { ok: false, error: "There is not enough on your Kerbcard." };
    this.back = at.over ? { x: P.car.x, z: P.car.z, yaw: P.car.yaw, street: at.street } : null; this.lineUp(id, { first, then: () => (first ? this.meet() : this.begin()) }); return { ok: true };
  }

  // ---- the traffic about a race -------------------------------------------------------------------------------
  //: Where a place lies to what is raced now: {s (along the lap), d (m from the line)} or null (far from it all).
  by(x, z) {
    const C = this.course; if (!C) return null; if (this.gridOf !== C) { this.gridOf = C; this.grid = new Map(); C.pts.forEach(([px, pz], i) => { const k = `${Math.floor(px / 50)}:${Math.floor(pz / 50)}`; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(i); }); }
    let best = null, bd = Infinity; const gi = Math.floor(x / 50), gj = Math.floor(z / 50); for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const k of this.grid.get(`${gi + i}:${gj + j}`) || []) { const q = C.pts[k], d = (q[0] - x) ** 2 + (q[1] - z) ** 2; if (d < bd) { bd = d; best = k; } }
    return best === null ? null : { s: best * C.step - C.start, d: Math.sqrt(bd), k: best };
  }
  //: How far before a racer a place on the lap is (m: 0 at the racer, below 0 behind it), for whichever is nearest.
  ahead(s) { const C = this.course, lap = C.ring ? C.lap_m : 0; let best = Infinity; for (const e of this.race.entrants) { if (e.time !== null && e.v < 1) continue; let a = s - (lap ? ((e.s % lap) + lap) % lap : e.s); if (lap) { a = ((a % lap) + lap) % lap; if (a > lap - EASE.behind_m - 5) a -= lap; } if (a > -EASE.behind_m && a < best) best = a; } return best; }
  //: (sim.mjs) Whether a car that nobody sees is left off the course for now: most of them, so that the way is not full.
  keepsOff(id, x, z, off) {
    if (!this.course || !["cut", "ready", "race"].includes(this.phase) || (off < EASE.unseen_m && !this.cut)) return false;
    const q = this.by(x, z); if (!q || q.d > 11) return false; if (this.cut && this.ahead(q.s) < 90) return true;
    // (One car wide: nobody gets round anybody there.)
    { const t = this.course.at(q.s); if (t.left + t.right < 2.6) return true; }
    let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 10 < EASE.off_in_10;
  }
  //: Just before a block one car wide (and not in it): whoever goes in there now would have the race behind them all the way down.
  narrowsAt(s) { const C = this.course, tight = (k) => { const t = C.at(s + k); return t.left + t.right < 2.6; }; return !tight(0) && (tight(14) || tight(28)); }
  //: (walkers.mjs) Whether racers come by here in the next moments: nobody steps into the street before them. (Who is in it already has the time to get over.)
  //: By where each of them will be, not by the nearest place of the course: one that goes down a street twice was asked about the wrong time.
  comesBy(x, z, side = 12) {
    if (!this.race || !this.course || !["ready", "race"].includes(this.phase) || this.race.state === "done") return false;
    if (this.soonOn?.C !== this.course) {
      const C = this.course, pts = []; for (const e of this.race.entrants) if (e.time === null) for (let d = 0; d <= EASE.walk_m; d += 8) { if (!C.ring && e.s + d > C.length + 30) break; const q = C.at(e.s + d); pts.push(q.x, q.z); }
      this.soonOn = { C, pts };          // (once a step)
    }
    const pts = this.soonOn.pts, far = side * side + 16; for (let i = 0; i < pts.length; i += 2) { const dx = pts[i] - x, dz = pts[i + 1] - z; if (dx * dx + dz * dz < far) return true; }
    return false;
  }
  //: (sim.mjs) How fast one may go just now: those on the course move over and go slowly, those about to come onto it wait.
  limit(id) { return this.slow?.get(id) ?? null; }
  ease(dt) {
    const P = this.play, slow = new Map(), D = P.live.drivers; if (!this.race || !["ready", "race"].includes(this.phase) || this.race.state === "done") { this.letDrive(); return; }
    const C = this.course; this.eased ||= new Set();
    for (const v of P.live.vehicles) {
      if (v.parked || v.hidden || v.wrecked) continue; const q = this.by(v.x, v.z), st = D.stateOf(v.id); if (!q || q.d > EASE.side_m || !st) { if (st && this.eased.has(v.id)) { st.over = Math.max(0, (st.over || 0) - dt); if (!st.over) this.eased.delete(v.id); } continue; }
      const a = this.ahead(q.s), t = C.at(q.s), along = -Math.sin(v.yaw || 0) * t.hx - Math.cos(v.yaw || 0) * t.hz, coming = a < EASE.before_m; let over = 0;
      if (coming && q.d < 9 && Math.abs(along) > 0.6) { const side = (v.x - t.x) * -t.hz + (v.z - t.z) * t.hx, room = along > 0 ? t.right - side : t.left + side; over = Math.min(EASE.over_m, Math.max(0, room)); slow.set(v.id, along > 0 && this.narrowsAt(q.s) ? EASE.wait : EASE.pace); }
      else if (coming && q.d >= 7 && a < 75) { const to = (t.x - v.x) * -Math.sin(v.yaw || 0) + (t.z - v.z) * -Math.cos(v.yaw || 0); if (to > 0) slow.set(v.id, EASE.wait); }
      const was = st.over || 0; st.over = was + Math.max(-1.1 * dt, Math.min(1.1 * dt, over - was)); if (st.over > 0.01) this.eased.add(v.id); else { st.over = 0; this.eased.delete(v.id); }
    }
    this.slow = slow;
  }
  letDrive() { this.slow = null; if (this.eased?.size) for (const id of this.eased) { const st = this.play.live.drivers.stateOf(id); if (st) { st.over = Math.max(0, (st.over || 0) - 0.11); if (st.over > 0) continue; } this.eased.delete(id); } }
  //: Another player's car is not drawn while you race: many races on one course would be a crowd. Only then. And a car stood where the
  //: line itself goes (a drive in the crooked block, one lane wide) is away from when the screen is dark till you are well away again.
  hides(v) {
    if (v.peer && this.racing) return true; if (!v.parked || v.id === this.ride) return false; this.cleared ||= new Set();
    if (this.cleared.has(v.id)) { if (this.race || Math.hypot(v.x - this.play.focus().x, v.z - this.play.focus().z) < 90) return true; this.cleared.delete(v.id); return false; }
    if (!this.race || !(this.phase === "cut" || Math.hypot(v.x - this.play.focus().x, v.z - this.play.focus().z) > EASE.stands_m)) return false;
    const q = this.by(v.x, v.z); if (!q || q.d > EASE.stood_m) return false; this.cleared.add(v.id); return true;
  }

  // ---- the rivals' cars ------------------------------------------------------------------------------------
  cars() {
    if (!this.race || (this.phase === "after" && this.result && this.play.now() - this.result.t > 60_000)) return [];
    return this.race.rivals.map((e) => ({ id: e.id, ...this.rides.get(e.id), x: e.x, z: e.z, yaw: e.yaw + (e.slip || 0), speed: e.v, moving: e.v > 0.2, racer: true, braking: Boolean(e.braking) }));
  }
  has(id) { return Boolean(this.race?.rivals.some((e) => e.id === id)); }
  //: (car-crashes.mjs) You ran into one: knocked as a car is, and it catches itself. True: it is ours.
  struck(id, hit) { const e = this.race?.rivals.find((q) => q.id === id); if (!e) return false; const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw); this.race.knock(id, hit.vx - fx * e.v, hit.vz - fz * e.v, hit.w || 0); return true; }
  //: Unreal says where a car you pushed has come to lie. One you race does not lie anywhere: it was knocked (above), and drives on.
  pushed(id) { return Boolean(this.race?.rivals.some((q) => q.id === id)); }

  // ---- each step --------------------------------------------------------------------------------------------
  //: A fault in here ends the race, never the city: it is said once and everything is put back.
  step(dt) {
    this.soonOn = null; try { this.goOn(dt); } catch (error) {
      this.play.log?.(`kerbside race: ${this.phase}: ${String(error?.stack || error).split("\n").slice(0, 3).join(" ")}`);
      try { this.stop(); } catch { this.phase = "idle"; this.race = null; } this.slow?.clear?.();
    }
  }
  goOn(dt) {
    const P = this.play, now = P.now(); for (const l of (this.later || []).filter((q) => now > q.t)) { this.later = this.later.filter((q) => q !== l); l.run(); }
    if (!P.self()) return;
    if (this.phase === "idle") { if (this.mayCome()) { const q = now - (this.lookedAt ?? -Infinity) > 1000 ? (this.lookedAt = now, this.whoComes()) : null; if (q) { this.come(q); this.founder.far = Boolean(this.soon); this.soon = false; } } else this.meeting(); if (this.eased?.size) this.letDrive(); }
    else if (this.phase === "come") {
      const f = this.founder, L = Math.hypot(P.at.x - f.x, P.at.z - f.z), lost = L > (f.far ? 95 : COMES.lost_m) || now - f.since > COMES.gives_up_ms || !P.people.some((q) => q.id === f.id) || P.car.active || P.police.chase?.on || P.hold;
      if (lost) { this.lastAsk = now - AGAIN_MS + 120_000; this.asked -= 1; this.stop(); }
      else if (this.arrived() && P.mayStart() && (!P.bar.talkingTo || P.bar.talkingTo === f.id)) { this.phase = "talk"; const e = P.people.find((q) => q.id === f.id); if (!P.bar.start(e, "race")) {   // (a topic: what the bar had ready for whoever you look at is not said instead)
        this.phase = "come"; } else P.send("race_asked", { npc: { id: f.id, name: f.name } }); }
    } else if (this.phase === "talk") {
      // (Said yes, and he has told you where: a moment later you are there.)
      if (this.leaveAt && now > this.leaveAt) { this.leaveAt = null; const car = P.cars.read().at(-1); if (!car) { this.stop(); return; } this.ride = car.id; const f = this.founder; P.bar.end?.(true); this.lets(); this.founder = { id: f.id, name: f.name }; this.back = null; this.lineUp("marina-green", { first: true, then: () => this.meet() }); }
      else if (!this.leaveAt && !P.bar.talkingTo && this.answer !== true && now - this.founder.since > 3000) this.stop();
    } else if (this.phase === "cut") {
      const c = this.cut, age = now - c.t; if (this.put && ((c.ready && age > DARK_MS) || age > READY_MS)) { const then = this.after; this.cut = null; this.after = null; this.phase = this.race ? "ready" : "idle"; then?.(); }
    } else if (this.phase === "ready") {
      const e = this.race.me, far = Math.hypot(P.car.x - e.x, P.car.z - e.z); if (!P.car.active || far > 45) { this.leave(); return; }
      if (this.askAt && now > this.askAt && !P.choices.open) { if (this.ask().ok) this.askAt = null; }
    } else if (this.phase === "race") {
      if (!P.car.active || P.hold || P.moment) { if (this.race.state !== "done") this.giveUp(); return; }
      if (this.legAt && now > this.legAt) { this.legAt = null; const R = this.race; R.next(); this.setLine(); const e = R.me; this.goTo({ x: e.x, z: e.z, yaw: e.yaw, title: R.course.name, sub: `${this.place.name}, part ${R.leg + 1} of ${R.courses.length}`, then: () => { this.phase = "race"; this.goAt = P.now() + RACE.grid_s * 1000; } }); }
    } else if (this.phase === "after") {
      if (!P.car.active && !P.choices.open) { this.goHome(); return; }
      if (this.askAt && now > this.askAt && !P.choices.open) { if (this.what().ok) this.askAt = null; } else if (this.result && !this.askAt && !P.choices.open && now - this.result.t > 40_000) this.stop();
    }
    this.frame(dt); this.ease(dt);
  }
  act(body) {
    switch (body.act) {
      case "race_ready": return this.ready(body.n);
      case "race_line": { const C = this.course; return C ? { ok: true, line: this.lineN, ring: C.ring, pts: C.pts.flatMap(([x, z]) => [Math.round(x * 100), Math.round(z * 100)]), start: Math.round(C.start / C.step), finish: Math.round((C.ring ? C.start : C.finish) / C.step) } : { ok: false, error: "nobody is racing" }; }
      case "race_spot": return this.spot(body.spots);
      case "race_back": return this.toCourse();
      case "race_quit": return this.giveUp();
      default: return { ok: false, error: "no such act" };
    }
  }
  told() {
    const now = this.play.now(); if (this.result && now - this.result.t > RESULT_MS && this.phase !== "after") this.result = null;
    if (this.phase === "idle" && !this.result) return null; const R = this.race, run = R && ["ready", "race", "after"].includes(this.phase) ? R.told() : null;
    const by = ["come", "talk"].includes(this.phase) && this.founder;
    return { phase: this.phase, by: by ? { id: by.id, x: by.x, z: by.z, yaw: by.yaw } : null, course: this.place ? { id: this.place.id, name: this.place.name } : null, line: R ? this.lineN : 0, cut: this.cut ? { n: this.cut.n, title: this.cut.title, sub: this.cut.sub } : null, put: this.put ? { ...this.put, body: bodyOf(this.put.model, this.put.shade).id, row: carId(this.put.model, this.put.shade), paint: paintHex(this.put.model, this.put.shade) } : null, run,
      result: this.result && now - this.result.t < RESULT_MS ? { ...this.result, t: undefined, time: this.result.time === undefined ? undefined : this.result.time } : null };
  }
}
export { RACE_PLACES, partOf };
