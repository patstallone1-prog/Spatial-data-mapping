// Racing for the Hush Hush Racing Club (docs/222-racing.md): the courses, who drives against you and how, and a race from the
// grid to the finish. The courses are laid out by tools/race/courses.mjs (race-courses.json).
//
// A rival drives by the same law as your own car (cars.mjs: its pull, its brakes, its grip), along a line of its own, and keeps off
// you, the others and the traffic. How fast it is depends on you, in two ways:
//   1. Each has a pace. On every course there is a time it would take at it, and whoever takes longer than that is beaten:
//      the better the driver, the higher the average speed you need.
//   2. Until the end it stays by you: somewhere about you, as its temper has it, faster when it has fallen behind and easier when it is
//      ahead. Never faster than its car and its own hand can go, so that it is never seen to cheat.
// Who wins is so decided by your own average speed, and it is close all the same.
//
// A race holds ``entrants``, each a player or not: today one is a player. Where they are is given to ``step``, and everything
// shown of a race is in ``told``: others' cars can be put in the same way (several players) without anything here changing.
//
// Pure (tests/city_racing.test.mjs).
import { pullAt } from "./cars.mjs";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), hyp = Math.hypot, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const RACE = {
  //: The price of a race after the first, and for the winner (₡).
  fee: 5, prize: 20,
  //: Three, two, one (s each), and how long the grid stands before them.
  grid_s: 2.2, count_s: 3,
  //: Off the course: further than this beside the room there is (m); so long before one is offered the way back (s).
  off_m: 7, off_s: 2.5, back_cost_s: 2,
  //: How long after the winner the others are waited for, and the longest a race can be (times its par).
  wait_s: 45, longest: 4,
  //: Nobody is asked to drive faster than this, whatever their car can do (m/s).
  cap: 38,
};

// ---- a course ----------------------------------------------------------------------------------------------

//: A course as it is raced: ``s`` is metres from the grid's line, over all laps. ``start`` (along the line) is where that is.
export class Course {
  constructor(doc) {
    Object.assign(this, doc); this.n = this.pts.length; this.of = this.ring ? this.n : this.n - 1;
    this.start = doc.start ?? 16; this.length = this.ring ? doc.lap_m * doc.laps : doc.finish - this.start;
    this.curve = this.pts.map((_, i) => { const a = this.point(i - 2), b = this.point(i), c = this.point(i + 2), A = hyp(b[0] - a[0], b[1] - a[1]), B = hyp(c[0] - b[0], c[1] - b[1]), C = hyp(c[0] - a[0], c[1] - a[1]), x = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); return A * B * C > 1e-6 ? 2 * x / (A * B * C) : 0; });
  }
  point(i) { return this.pts[this.ring ? ((i % this.n) + this.n) % this.n : clamp(i, 0, this.n - 1)]; }
  //: Where the line is at ``s``: {x, z, hx, hz (the way it goes), yaw, k (its curve: + to the right), left, right (room, m)}.
  at(s) {
    const u = (s + this.start) / this.step, i0 = Math.floor(u), i = this.ring ? i0 : clamp(i0, 0, this.n - 2), f = this.ring ? u - i0 : clamp(u - i, 0, 1), a = this.point(i), b = this.point(i + 1), L = hyp(b[0] - a[0], b[1] - a[1]) || 1, hx = (b[0] - a[0]) / L, hz = (b[1] - a[1]) / L, j = ((i % this.n) + this.n) % this.n, j1 = this.ring ? (j + 1) % this.n : Math.min(this.n - 1, j + 1), mix = (l) => l[j] * (1 - f) + l[j1] * f;
    return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, hx, hz, yaw: Math.atan2(-hx, -hz), k: mix(this.curve), left: mix(this.left), right: mix(this.right) };
  }
  //: A place ``off`` metres to the right of the line at ``s``.
  beside(s, off) { const q = this.at(s); return { x: q.x - q.hz * off, z: q.z + q.hx * off, yaw: q.yaw }; }
  //: Where (x, z) is on it, looked for about ``s``: {s, off (m, + to the right), d}. So that nobody gains by cutting over the blocks,
  //: it is never further on than ``ahead`` from where it was.
  near(x, z, s, back = 30, ahead = 40) {
    let best = null, bd = Infinity;
    for (let t = s - back; t <= s + ahead; t += this.step) { const q = this.at(t), d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; best = t; } }
    const q = this.at(best), along = (x - q.x) * q.hx + (z - q.z) * q.hz;
    return { s: best + clamp(along, -this.step, this.step), off: (x - q.x) * -q.hz + (z - q.z) * q.hx, d: Math.sqrt(bd) };
  }
  streetAt(s) { const p = ((s + this.start) % (this.ring ? this.lap_m : Infinity) + (this.ring ? this.lap_m : 0)) % (this.ring ? this.lap_m : Infinity); let w = null; for (const q of this.streets || []) if (q.s <= p + 1) w = q.name; return w; }
  lapOf(s) { return this.ring ? clamp(Math.floor(s / this.lap_m) + 1, 1, this.laps) : 1; }
}

//: How fast ``car`` can go at each step of a course (m/s): by its grip in the bends and its brakes before them, and by its pull out
//: of them, from a stand. And when it is there: {v, t, top (without the pull)}, by ``s`` in steps of the course's own.
export function profile(course, car, hand = 0.9) {
  const st = course.step, n = Math.ceil(course.length / st) + 1, top = Math.min(RACE.cap, car.top_kmh / 3.6), v = new Float64Array(n), t = new Float64Array(n), lim = new Float64Array(n + 12);
  for (let i = 0; i < n + 12; i += 1) lim[i] = Math.min(top, Math.sqrt(car.grip * hand / Math.max(1e-4, Math.abs(course.at(i * st).k))));
  for (let i = n + 10; i >= 0; i -= 1) lim[i] = Math.min(lim[i], Math.sqrt(lim[i + 1] ** 2 + 2 * car.brake * 0.62 * st));
  let s = 0.5, time = 0.4; for (let i = 0; i < n; i += 1) { v[i] = s; t[i] = time; const w = Math.min(lim[i + 1], Math.sqrt(s * s + 2 * Math.max(0, pullAt(car, s)) * st)); time += (2 * st) / (s + Math.max(0.5, w)); s = Math.max(0.5, w); }
  return { v, t, lim, step: st, time: t[n - 1] };
}
const look = (arr, i) => { const a = clamp(Math.floor(i), 0, arr.length - 1), b = Math.min(arr.length - 1, a + 1), f = clamp(i - a, 0, 1); return arr[a] * (1 - f) + arr[b] * f; };
//: How far one would be after ``t`` seconds of a profile.
function farAt(P, t) { let lo = 0, hi = P.t.length - 1; if (t <= P.t[0]) return 0; if (t >= P.t[hi]) return hi * P.step + (t - P.t[hi]) * P.v[hi]; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.t[m] <= t) lo = m; else hi = m; } return (lo + (t - P.t[lo]) / Math.max(1e-6, P.t[hi] - P.t[lo])) * P.step; }

// ---- who you race ------------------------------------------------------------------------------------------

//: The club's drivers. ``level``: the share of what a good driver would get out of the course that you have to do better than.
//: ``side``: where beside the line they like to be (m, + right), ``weave``: how much they wander, ``push``: how near they stay,
//: ``late``: how late they brake. ``car``: what they drive, ``paint``. The founder drives against you the first time.
export const DRIVERS = [
  { id: "founder", name: "the founder", level: 0.56, side: -1.3, weave: 0.5, push: 1, late: 0.9, car: "sedan.civic", paint: ["candy", "blue"], says: "Keeps it clean and likes company." },
  { id: "nico", name: "Nico", level: 0.5, side: 1.1, weave: 0.9, push: 0.8, late: 0.82, car: "economy.civic", paint: ["skyblue", "silver"], says: "Brakes early, smiles a lot." },
  { id: "marisol", name: "Marisol", level: 0.58, side: -0.8, weave: 0.35, push: 1.1, late: 0.94, car: "sedan.sonata", paint: ["darkgreen", "maroon"], says: "Smooth. Never touches anybody." },
  { id: "theo", name: "Theo", level: 0.63, side: 1.5, weave: 1.1, push: 1.3, late: 1, car: "suv.jeep", paint: ["gold", "red"], says: "Big car, small gaps." },
  { id: "june", name: "June", level: 0.68, side: -1.6, weave: 0.5, push: 0.9, late: 0.97, car: "compact_ev.civic", paint: ["yellow", "white"], says: "You won't hear her coming." },
  { id: "dez", name: "Dez", level: 0.73, side: 0.7, weave: 0.8, push: 1.5, late: 1.05, car: "sedan.civic", paint: ["black", "red"], says: "Sits on your bumper till you slip." },
  { id: "imani", name: "Imani", level: 0.78, side: -0.5, weave: 0.25, push: 1, late: 1.02, car: "sports.porsche", paint: ["orange", "silver"], says: "Knows every curb in the city." },
  { id: "vic", name: "Vic", level: 0.83, side: 0.3, weave: 0.3, push: 1.2, late: 1.06, car: "sports.porsche", paint: ["graphite", "candy"], says: "Has not lost since spring." },
];
const byId = new Map(DRIVERS.map((d) => [d.id, d]));
//: Who comes to your next race: one at first, two or three later; about as good as what you have won, never the one of last time alone.
export function field({ races = 0, wins = 0, last = [], u = Math.random } = {}) {
  if (!races) return [byId.get("founder")];
  const at = clamp(Math.floor(wins * 0.9 + Math.max(0, races - wins) * 0.15), 0, DRIVERS.length - 2), pool = DRIVERS.slice(1).map((d, i) => ({ d, w: Math.exp(-(((i - at) / 1.6) ** 2)) * (last.includes(d.id) ? 0.35 : 1) })), out = [], many = races < 2 ? 1 : races < 5 ? 2 : 3;
  while (out.length < many && pool.length) { let r = u() * pool.reduce((a, q) => a + q.w, 0), i = 0; while (i < pool.length - 1 && (r -= pool[i].w) > 0) i += 1; out.push(pool.splice(i, 1)[0].d); }
  // (Not the same lot twice running: one of them has gone home.)
  if (pool.length && out.length === last.length && out.every((d) => last.includes(d.id))) out[Math.floor(u() * out.length)] = pool.sort((a, b) => b.w - a.w)[0].d;
  return out.sort((a, b) => a.level - b.level);
}
//: A car of theirs that goes with yours: nobody brings a sports car to a race with a van, nor the other way about.
export function carFor(driver, mine, cars) {
  const own = cars[driver.car], speed = (c) => c.grip * 2 + c.power * 0.12 + c.top_kmh * 0.08, want = speed(mine);
  if (!own || (speed(own) > want * 0.8 && speed(own) < want * 1.45)) return own;
  return Object.values(cars).filter((c) => ["town", "family", "sport", "country"].includes(c.class || c.kind || "") || /^(economy|sedan|compact_ev|suv|sports)\./.test(c.id)).sort((a, b) => Math.abs(speed(a) - want * 1.08) - Math.abs(speed(b) - want * 1.08))[0] || own;
}

// ---- a race ------------------------------------------------------------------------------------------------

//: What a good driver would take in a car like yours, and a little in any car (a slow car is not beaten for being slow, and a fast one helps).
export const parOf = (course, car, common) => 0.7 * profile(course, car).time + 0.3 * profile(course, common || car).time;

export class Race {
  //: ``me``: {id, name, car}; ``rivals``: [{...driver, car (its row), id}]; ``common``: the car everybody knows (the par's other part).
  //: ``courses``: one, or the legs of a tour: between two of them the clock stands and the field closes up, in the order it came in.
  constructor({ course, courses = [course], me, rivals, common, u = Math.random, fee = 0, first = false }) {
    this.courses = courses; this.leg = 0; this.common = common; this.fee = fee; this.first = first; this.sum = 0;
    this.pars = courses.map((c) => parOf(c, me.car, common)); this.par = this.pars.reduce((a, b) => a + b, 0);
    this.entrants = [{ id: me.id, kind: "player", name: me.name, car: me.car, top: 0 }, ...rivals.map((r) => ({ id: r.id, kind: "npc", name: r.name, driver: r, car: r.car, top: 0, phase: u() * 6.28, period: 15 + u() * 14, react: 0.15 + u() * 0.45, beats: this.par / r.level }))];
    this.line();
  }
  //: On the grid of the leg that is next: two abreast, the first in front (you before anybody at the start).
  line() {
    const C = this.course = this.courses[this.leg], order = [...this.entrants].sort((a, b) => (a.place || 0) - (b.place || 0)); this.state = "grid"; this.t = 0; this.clock = 0; this.mine = profile(C, this.me.car);
    order.forEach((e, i) => {
      const s = -3 - Math.floor(i / 2) * 9 - (C.at(-3).left + C.at(-3).right < 2.4 && i % 2 ? 9 : 0), q = C.at(s), off = clamp(i % 2 ? -1.7 : 1.7, -Math.max(0.6, q.left), Math.max(0.6, q.right)), at = C.beside(s, off);
      Object.assign(e, { s, off, v: 0, time: null, x: at.x, z: at.z, yaw: at.yaw, place: i + 1, sx: 0, sz: 0, k: 0, slip: 0, free: off, spin: 0, stuck: 0, offFor: 0, wrongFor: 0, lost: false, good: s });
      // (Its own pace: what the whole is at its level, over its own way through the course; on the last leg, what is left of it.)
      if (e.kind === "npc") { e.P = profile(C, e.car, 0.86 + 0.1 * e.driver.level); const own = this.leg === this.courses.length - 1 ? e.beats - this.sum : this.pars[this.leg] / e.driver.level; e.stretch = Math.max(0.9, own / e.P.time); }
    });
  }
  get more() { return this.leg < this.courses.length - 1; }
  //: The next leg, when everybody is over there.
  next() { if (this.state !== "between") return false; this.sum += this.over; this.leg += 1; this.line(); return true; }
  get me() { return this.entrants[0]; }
  get rivals() { return this.entrants.filter((e) => e.kind === "npc"); }
  get racing() { return this.state === "race"; }
  get count() { return this.state === "count" ? Math.max(1, Math.ceil(RACE.count_s - this.t)) : null; }
  go() { if (this.state === "grid") { this.state = "count"; this.t = 0; } }
  //: The average speed somebody needs to beat ``id`` (m/s).
  needs(id) { const e = this.entrants.find((q) => q.id === id); return this.courses.reduce((a, c) => a + c.length, 0) / e.beats; }

  //: ``dt`` s on. ``poses``: {id: {x, z, yaw, v}} of the players; ``others``: whatever else is on the street [{x, z, yaw, v, length, width}].
  step(dt, poses, others = []) {
    this.t += dt; const out = [];
    for (const e of this.entrants) if (e.kind === "player" && poses[e.id]) Object.assign(e, { x: poses[e.id].x, z: poses[e.id].z, yaw: poses[e.id].yaw, v: Math.abs(poses[e.id].v || 0) });
    if (this.state === "count" && this.t >= RACE.count_s) { this.state = "race"; this.t = 0; out.push({ kind: "go" }); }
    if (!["race", "done", "between"].includes(this.state)) return out;
    this.clock += dt;
    for (const e of this.entrants) if (e.kind === "player") this.follow(e, dt, out);
    for (const e of this.entrants) if (e.kind === "npc") this.drive(e, dt, others);
    this.apart(dt);
    for (const e of this.entrants) { e.top = Math.max(e.top, e.time === null ? e.v : 0); if (e.time === null && e.s >= this.course.length) { e.time = this.clock - (e.s - this.course.length) / Math.max(3, e.v); out.push({ kind: "finish", id: e.id, place: this.entrants.filter((q) => q.time !== null).length, time: e.time }); } }
    const order = [...this.entrants].sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9) || b.s - a.s); order.forEach((e, i) => { e.place = i + 1; });
    if (this.state === "race" && this.entrants.every((e) => e.kind !== "player" || e.time !== null || e.gone)) { this.over = this.me.time ?? this.clock; this.state = this.more && !this.me.gone ? "between" : "done"; out.push({ kind: this.state }); }
    return out;
  }
  //: Where a player is on the course. Over the blocks nothing is gained: it goes on from where they left it.
  follow(e, dt, out) {
    const q = this.course.near(e.x, e.z, e.s), c = this.course.at(q.s), room = q.off > 0 ? c.right : c.left; e.off = q.off; e.d = q.d;
    const off = q.d > room + RACE.off_m, along = -Math.sin(e.yaw) * c.hx - Math.cos(e.yaw) * c.hz; if (!off) e.s = q.s;
    e.offFor = off ? e.offFor + dt : 0; e.wrongFor = !off && e.v > 2 && along < -0.3 ? e.wrongFor + dt : 0; const lost = e.offFor > RACE.off_s || e.wrongFor > RACE.off_s;
    if (lost && !e.lost) out.push({ kind: "off", id: e.id, wrong: e.wrongFor > 0 }); e.lost = lost;
    if (!off && e.wrongFor === 0) e.good = e.s;
  }
  //: The place somebody off the course is put back to: on the line, a little before where they left it.
  backTo(id) { const e = this.entrants.find((q) => q.id === id), s = clamp((e.good ?? e.s) - 4, -3, this.course.length); return { ...this.course.beside(s, 0), s }; }
  back(id) { const e = this.entrants.find((q) => q.id === id), q = this.backTo(id); Object.assign(e, { s: q.s, x: q.x, z: q.z, yaw: q.yaw, v: 0, offFor: 0, wrongFor: 0, lost: false }); return q; }
  //: Given up: they are out of it, and the others drive on and away.
  giveUp(id) { const e = this.entrants.find((q) => q.id === id); if (e && e.time === null) { e.gone = true; this.state = "done"; this.over = this.clock; } }

  //: Where a rival would like to be now (m along). By its own pace; and else by you, a little before or behind as its temper has it,
  //: towards the end behind: who goes faster than its pace sees it in the mirror.
  wish(e) {
    const P = this.me, pace = farAt(e.P, this.clock / e.stretch), p = clamp(P.s / this.course.length, 0, 1), end = clamp((p - 0.62) / 0.3, 0, 1), rank = this.rivals.indexOf(e);
    const play = (Math.sin(this.clock / e.period * 6.28 + e.phase) * 13 - 1 + rank * 3) * (2 - Math.min(1.6, e.driver.push)), gap = play * (1 - end) - (13 + (this.rivals.length - 1 - rank) * 9) * end;
    if (P.gone) return pace; if (P.time !== null) return Math.max(e.s, Math.min(Math.max(pace, e.s + 12), this.course.length + 40));
    // (You are slower than it asks of you: it is before you, and by a little more towards the end, but never out of sight.)
    const before = Math.min(pace - P.s, 24 + 26 * p + rank * 7); return P.s + Math.max(gap * clamp(1 - (pace - P.s) / 30, 0, 1), before);
  }
  drive(e, dt, others) {
    const C = this.course, car = e.car, D = e.driver, st = C.step;
    if (this.clock < e.react && e.v < 0.1) return;
    const here = C.near(e.x, e.z, e.s, 12, 12 + e.v * dt * 2), q = C.at(here.s); e.s = here.s; e.off = here.off;
    // How fast: by the bends and its own hand, and by where it would like to be.
    const i = Math.max(0, e.s / st), over = e.time !== null;
    const hand = 0.97 + 0.07 * D.late; let want = look(e.P.lim, i + e.v * 0.12 / st) * hand;
    // (Over the line: it rolls on and stands, one behind the other.)
    if (over) want = Math.min(want, Math.max(0, Math.sqrt(Math.max(0, 2 * 3.2 * (C.length + 58 - 7.5 * ((e.place || 1) - 1) - e.s))) - 0.4)); else { const lead = this.wish(e) - e.s, feel = this.me.gone || this.me.time !== null ? e.v : this.me.v, near = clamp(1 - Math.abs(lead) / 120, 0, 1); const bend = look(e.P.v, i), close = e.s - this.me.s; /* (You are right behind it, and a bend is here or near: it does not creep round before you, and lets you by on the straight.) */ want = Math.min(want, Math.max(bend * (close > 0 && close < 20 && this.me.v > 1 ? (Math.min(bend, look(e.P.v, i + 25 / st), look(e.P.v, i + 12 / st)) < 12 ? 0.7 : 0.4) : 0.28), lead > 0 ? 99 : feel * near + look(e.P.v, i) * (1 - near) + lead * 0.24 + (lead > 0 ? 1 : 0))); }
    // (Where the street is one car wide nobody passes: one behind the other, and slower.)
    const room = Math.min(q.left + q.right, C.at(e.s + 8).left + C.at(e.s + 8).right, C.at(e.s + 16).left + C.at(e.s + 16).right), tight = room < 2.6; if (tight) want *= 0.9;
    // (Where another racer is along the course is known: in the crooked block the one behind you is nearer to the next bend than to its own,
    // and two stood there each waiting for the other.)
    // Which side: its own, wandering a little, and wherever nobody is.
    const pref = tight ? clamp(0, -q.left, q.right) : clamp((D.side + Math.sin(this.clock * 0.35 + e.phase) * D.weave) * (Math.abs(q.k) > 0.03 ? 0.35 : 1), -q.left, q.right); let free = pref, least = Infinity, slow = Infinity; const block = [];
    for (const o of [...this.entrants.filter((a) => a !== e && a.x !== undefined), ...others]) { const dx = o.x - e.x, dz = o.z - e.z; if (dx * dx + dz * dz > 2500) continue; const known = o.kind && o.s !== undefined && o.off !== undefined, n = known ? { s: o.s, off: o.off, d: 0 } : C.near(o.x, o.z, e.s, 14, 50), far = n.s - e.s, ds = known && C.ring ? far - Math.round(far / C.lap_m) * C.lap_m : far, len = ((o.length || 4.6) + 4.6) / 2, fast = (o.v || 0) * (-Math.sin(o.yaw || 0) * q.hx - Math.cos(o.yaw || 0) * q.hz), rel = e.v - fast; if (n.d > 8 || ds < -len - 1 || (ds > len && ds - len > Math.max(6, rel * 2.4))) continue; block.push({ still: !o.kind && Math.abs(o.v || 0) < 0.2, ds, len, off: n.off, w: (o.width || 1.9) / 2 + 0.95 + (Math.abs(o.v || 0) < 0.2 ? 0.12 : 0.35), fast, rel }); }
    if (block.length) {
      for (let o = -q.left; o <= q.right + 0.01; o += 0.5) { let c = Math.abs(o - pref) * 0.5 + Math.abs(o - e.off) * 0.35; for (const b of block) { const lap = b.w - Math.abs(o - b.off); if (lap > 0) c += 3 + lap * 6 * clamp(1.6 - Math.max(0, b.ds - b.len) / 30, 0.3, 1.6); } if (c < least) { least = c; free = o; } }
      for (const b of block) if (b.ds > 0 && (tight ? Math.abs(b.off) < (b.still ? b.w : Math.max(q.left, q.right) + b.w + 0.5) : Math.abs(e.off - b.off) < b.w - 0.1)) { const gap = b.ds - b.len - 1.2, v = Math.max(0, b.fast) + Math.sqrt(Math.max(0, 2 * car.brake * 0.5 * gap)); slow = Math.min(slow, gap < 0.3 ? Math.max(0, b.fast - 1) : v); }
      // (Stood behind one that does not go on, and there is a way round it: out and round, slowly, as one works oneself out of a row.)
      if (e.stuck > 0.8 && !tight && block.every((b) => b.ds < 0 || Math.abs(free - b.off) >= b.w - 0.25)) { slow = Math.max(slow, 1.8); const t = clamp(free - e.off, -1.3 * dt, 1.3 * dt); e.x -= q.hz * t; e.z += q.hx * t; }
    }
    want = Math.min(want, slow); e.blocked = slow < 2;
    // The pedals, as the car has them.
    const gas = pullAt(car, e.v); e.v = want > e.v ? Math.min(want, e.v + Math.max(0, gas) * dt) : Math.max(want, e.v - car.brake * 0.85 * dt); e.v = Math.max(0, e.v);
    e.braking = want < e.v - 0.3 || (slow < e.v);
    // The wheel: towards a place ahead on its side, no tighter than its tyres hold.
    e.free = (e.free ?? e.off) + clamp(free - (e.free ?? e.off), -2.6 * dt, 2.6 * dt); const ahead = tight ? 2.4 + e.v * 0.32 : 3.5 + e.v * 0.42, to = C.beside(e.s + ahead, clamp(e.free, -C.at(e.s + ahead).left, C.at(e.s + ahead).right)), dx = to.x - e.x, dz = to.z - e.z, turn = wrap(Math.atan2(-dx, -dz) - e.yaw), most = e.v < 0.5 ? 0.25 : Math.min(Math.tan(car.lock) / 2.76, car.grip * 1.12 / (e.v * e.v)), k = clamp(2 * Math.sin(turn) / Math.max(2, hyp(dx, dz)), -most, most);
    e.k = (e.k || 0) + clamp(k - (e.k || 0), -1.5 * dt * (tight ? 2 : 1), 1.5 * dt * (tight ? 2 : 1)); e.yaw = wrap(e.yaw + e.k * e.v * dt + e.spin * dt);
    // (How far its tail hangs out in a bend, by how hard it is on its tires: to be drawn with.)
    const hard = e.k * e.v * e.v / car.grip; e.slip = (e.slip || 0) + ((Math.abs(hard) > 0.72 ? Math.sign(hard) * (Math.abs(hard) - 0.72) * (car.back > 0.5 ? 0.8 : 0.35) * D.late : 0) - (e.slip || 0)) * Math.min(1, dt * 5);
    // (Knocked: it slides aside and swings, and catches itself.)
    const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw); e.x += fx * e.v * dt + (e.sx || 0) * dt; e.z += fz * e.v * dt + (e.sz || 0) * dt; const calm = Math.exp(-dt * 2.6); e.sx = (e.sx || 0) * calm; e.sz = (e.sz || 0) * calm; e.spin *= Math.exp(-dt * 3.2);
    // (Held up by nothing it can see round, or beside the street: set right again, out of a stand and onto its line, a step a tick.)
    e.stuck = e.v < 2 && !over && this.clock > 2 ? e.stuck + dt : 0; if (e.stuck > 7 && !over) { const C2 = this.course, you = this.me; for (let j = 8; j < 40; j += 4) { const to2 = C2.beside(e.s + j, 0); if (hyp(to2.x - (you.x ?? 1e9), to2.z - (you.z ?? 1e9)) < 25 || others.some((o) => hyp(o.x - to2.x, o.z - to2.z) < 6)) continue; Object.assign(e, { x: to2.x, z: to2.z, yaw: to2.yaw, v: 5, stuck: 0, free: 0, k: 0, jumps: (e.jumps || 0) + 1 }); return; } } const lim = e.off > 0 ? q.right + 0.4 : q.left + 0.4; if (Math.abs(e.off) > lim) { const t = Math.min(Math.abs(e.off) - lim, (tight ? 4.5 : 2.2) * dt) * Math.sign(e.off); e.x += q.hz * t; e.z -= q.hx * t; }
  }
  //: Two of them side by side and too near: each gives way a little. (Into you they do not: you are pushed by nobody here; the crash is the world's.)
  apart(dt) {
    const E = this.entrants.filter((e) => e.x !== undefined && !e.gone);
    for (const e of E) { if (e.kind !== "npc") continue; for (const o of E) { if (o === e) continue; const dx = e.x - o.x, dz = e.z - o.z; if (dx * dx + dz * dz > 36) continue; const fx = -Math.sin(o.yaw), fz = -Math.cos(o.yaw), along = dx * fx + dz * fz, lat = dx * -fz + dz * fx, L = 4.9, W = 2.15; if (Math.abs(along) >= L || Math.abs(lat) >= W) continue;
      const q = this.course.at(e.s), sg = lat === 0 ? 1 : Math.sign(lat), lack = W - Math.abs(lat), push = Math.min(lack, 2.4 * dt) * sg; if (L - Math.abs(along) < lack && along < 0) { e.v = Math.min(e.v, Math.max(0, o.v - 1)); continue; } const nx = e.x - fz * push, nz = e.z + fx * push, n = (nx - q.x) * -q.hz + (nz - q.z) * q.hx; if (n > q.right + 0.5 || n < -q.left - 0.5) { e.v = Math.max(0, e.v - 6 * dt); continue; } e.x = nx; e.z = nz; } }
  }
  //: Somebody ran into ``id``: pushed by (vx, vz) m/s and turned by ``spin`` rad/s.
  knock(id, vx, vz, spin = 0) { const e = this.rivals.find((q) => q.id === id); if (!e) return false; const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw), along = vx * fx + vz * fz; e.v = Math.max(0, e.v + along * 0.8); e.sx = (e.sx || 0) + vx - along * fx; e.sz = (e.sz || 0) + vz - along * fz; e.spin += clamp(spin, -1.6, 1.6); return true; }

  //: All there is to show of it, for the player ``id``.
  told(id = this.me.id) {
    const e = this.entrants.find((q) => q.id === id), C = this.course, s = clamp(e.s, 0, C.length), t = this.sum + (e.time ?? this.clock), whole = this.courses.reduce((a, c) => a + c.length, 0), past = this.courses.slice(0, this.leg).reduce((a, c) => a + c.length, 0);
    return { state: this.state, leg: this.leg + 1, legs: this.courses.length, count: this.count, place: e.place || 1, of: this.entrants.length, done: Math.round((past + s) / whole * 1000) / 1000, left_m: Math.round(C.length - s), lap: C.lapOf(s), laps: C.laps, time: Math.round(t * 100) / 100, v: e.v, top: e.top, average: t > 0.5 ? (past + s) / t : 0, lost: Boolean(e.lost), wrong: e.wrongFor > 0, off: Math.round(e.offFor * 10) / 10, course: C.id, street: C.streetAt(s),
      board: [...this.entrants].sort((a, b) => a.place - b.place).map((q) => ({ id: q.id, name: q.name, car: q.car.name, place: q.place, time: q.time === null ? null : this.sum + q.time, me: q.id === id, gap: Math.round((q.s - e.s) * 10) / 10, done: clamp((past + q.s) / whole, 0, 1) })) };
  }
}

//: How a player of a given skill (0..1) would drive, for the tests and the tuning: the line, no help, so much of what the car can do.
export class Practice {
  constructor(race, skill, seed = 1) { this.race = race; this.skill = skill; this.e = { ...race.me, driver: { side: 0, weave: 0.6 * (1 - skill), push: 1, late: 1 }, P: profile(race.course, race.me.car, 0.9), phase: seed, period: 20, spin: 0, react: 0.3, stuck: 0, stretch: 1, time: null }; }
  step(dt, others = []) {
    const R = this.race, e = this.e, P = e.P; if (!R.racing && R.state !== "done") return e; const keep = { ...P, lim: P.lim.map((v) => v * this.skill) }; e.P = keep;
    // (Driven by the rivals' own hand, but for what ties those to somebody.)
    const fake = { course: R.course, clock: R.clock, me: { ...e, gone: true, time: null }, entrants: [e, ...R.rivals.map((q) => q)], rivals: [], wish: () => e.s + 200 }; Race.prototype.drive.call(fake, e, dt, others); e.P = P; return e;
  }
}
