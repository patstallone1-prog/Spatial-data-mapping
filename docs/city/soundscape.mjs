// What there is to hear in the city, from the city's own state (docs/164-sound.md): one list, made
// here, that the page plays (sound-player.mjs) and the live sidecar sends to Unreal. Pure: the
// clock and the chances are given (tests/city_sound.test.mjs).
//
// ``step(state)`` ten times a second or so:
//   t        seconds; hour 0..24
//   you      {x, z, yaw, speed, on: "concrete" | "grass" | "gravel" | "wood" | "tile" | "metal" | "wet",
//             air, swim, car: {id, model, speed} | null, ride, room: null | "cafe" | "restaurant" |
//             "bar" | "home" | "shop" | "court" | "hospital"}
//   weather  {rain: 0..1, wind: 0..1, fog: 0..1}
//   shore_m  how far the water's edge is (Infinity: not near); green 0..1 (trees and grass here)
//   vehicles [{id, x, z, yaw, speed, model, siren, chase, parked, moving, blocked, stop}]
//   people   [{id, x, z, speed, moving, laugh}] near you; dogs [{id, x, z}]
// returns {steady: [source], once: [source]}:
//   steady   {key, sound, group, mix, db, x, z, rate, walls} -- goes on while it is in the list
//   once     {key, sound, group, mix, db, x, z, rate, pick, follow} -- played through, one time
// ``hear(kind, at)``: something happened (a door, a crash, a till): put in the next list.
// The loudness of each is what it is one metre away; sound-levels.mjs works out the rest.

const BUSES = new Set(["bus", "trolleybus", "coach"]), BIKES = new Set(["bike", "bicycle"]);
const TRUCKS = new Set(["truck", "van", "boxtruck", "garbage", "sweeper", "delivery"]);
const MOTOS = new Set(["motorcycle", "scooter", "moped"]);

//: What happens, and what is heard of it: [sound, dB at 1 m, group, mix].
export const HAPPENINGS = Object.freeze({
  crash: [["crash", 104, "hit", "street"]], crash_small: [["metal", 92, "hit", "street"]], glass: [["glass", 92, "hit", "street"]], shot: [["shot", 118, "hit", "street"]],
  punch: [["punch", 78, "hit", "you"]], fall: [["fall", 74, "hit", "you"]], land: [["fall", 62, "you", "you"]],
  door: [["door", 68, "you", "you"]], door_sliding: [["door_sliding", 66, "you", "you"]], door_garage: [["door_garage", 76, "you", "you"]], shop_door: [["door", 66, "you", "you"], ["door_bell", 62, "you", "you"]], door_bell: [["door_bell", 66, "you", "you"]],
  car_door: [["car_door", 74, "you", "you"]], car_start: [["car_start", 76, "you", "you"]], horn: [["car_horn", 94, "horn", "street"]], skid: [["car_skid", 90, "hit", "street"]],
  bell: [["bicycle_bell", 80, "horn", "street"]], keys: [["keys", 60, "you", "you"]], coins: [["coins", 60, "you", "you"]], till: [["till", 66, "you", "you"]],
  pick_up: [["bag", 58, "you", "you"]], put_down: [["drawer", 54, "you", "you"]], bite: [["bite", 58, "you", "you"]], zip: [["zip", 56, "you", "you"]],
  phone: [["phone_note", 62, "you", "you"]], phone_buzz: [["phone_buzz", 60, "you", "you"]], splash: [["splash", 74, "you", "you"]],
  gavel: [["gavel", 82, "hit", "people"]], chop: [["chop", 66, "you", "you"]], hammer: [["hammer", 84, "hit", "you"]], saw: [["saw", 78, "hit", "you"]], drill: [["drill", 82, "hit", "you"]], ratchet: [["ratchet", 68, "you", "you"]],
  dishes: [["dishes", 66, "room", "people"]], espresso: [["espresso", 64, "room", "people"]], toilet: [["toilet", 66, "you", "you"]], laugh: [["laugh", 70, "voice", "people"]], cough: [["cough", 66, "voice", "people"]],
});
//: The world's commands that are heard, once done (view.mjs send, the sidecar's economy).
export const COMMAND_SOUND = Object.freeze({
  buy: "till", buy_menu: "till", checkout: "till", pay_bill: "coins", tip: "coins", pick_up: "pick_up", take: "pick_up", take_ground: "pick_up", put_down: "put_down", drop: "put_down",
  eat: "bite", eat_thing: "bite", bite: "bite", wear: "zip", lock: "keys", unlock: "keys",
});
//: What the room is by the shop's trade or the building's kind (the page's keys): ROOMS below.
export function roomOf(keys = []) {
  const k = new Set(keys), any = (...a) => a.some((x) => k.has(x) || k.has(`shop:${x}`));
  if (any("bar", "nightclub")) return "bar";
  if (any("cafe", "bakery", "ice_cream")) return "cafe";
  if (any("restaurant", "american", "diner", "mexican", "japanese", "chinese", "thai", "vietnamese", "indian", "korean", "italian", "mediterranean", "seafood", "pizza", "deli")) return "restaurant";
  if (any("hospital", "clinic", "dentist", "doctor")) return "hospital";
  if (any("courthouse", "court")) return "court";
  return [...k].some((x) => String(x).startsWith("shop:")) ? "shop" : "home";
}
//: A room's own steady sounds, and what is heard in it now and then: [sound, dB], [sound, dB, seconds between].
const ROOMS = {
  cafe: { steady: [["cafe", 58]], often: [["dishes", 60, 7], ["espresso", 64, 16]] },
  restaurant: { steady: [["cafe", 59]], often: [["dishes", 62, 4], ["laugh", 58, 26]] },
  bar: { steady: [["cafe", 64]], often: [["dishes", 60, 8], ["laugh", 63, 13]] },
  home: { steady: [["fridge", 46]], often: [] },
  shop: { steady: [["fridge", 49]], often: [["till", 56, 24], ["bag", 52, 17]] },
  court: { steady: [["fridge", 46]], often: [["cough", 56, 21]] },
  hospital: { steady: [["fridge", 50], ["crowd", 50]], often: [["cough", 58, 15]] },
};
const day = (h) => Math.max(0, Math.min(1, Math.min(h - 5.5, 20.5 - h) / 1.5));
//: How busy the streets are by the hour, 0..1 (the distant traffic).
export const bustle = (h) => { const p = [[0, 0.25], [4, 0.12], [6, 0.4], [8.5, 1], [11, 0.8], [15, 0.85], [17.5, 1], [20, 0.7], [24, 0.25]]; for (let i = 1; i < p.length; i += 1) if (h <= p[i][0]) { const k = (h - p[i - 1][0]) / (p[i][0] - p[i - 1][0]); return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k; } return 0.25; };

//: Your own steps, in dB at a metre: a walk is quiet, more so the slower and on grass; a run is as loud as it ever was
//: (the owner, 2026-12-28). ``brisk_ms``: the walk's own pace, under it each m/s less is a dB less. Never under a notch at
//: the volume the city starts at.
export const STEP_DB = Object.freeze({ walk: 56, brisk_ms: 3.2, run: 66, grass: { walk: -3.4, run: -2 }, least: 51.5 });
export function stepDb(speed, on, running) {
  const S = STEP_DB, how = running ? "run" : "walk", soft = S[on]?.[how] || 0;
  return Math.max(S.least, S[how] + (running ? 0 : Math.min(0, speed - S.brisk_ms)) + soft);
}
export class Soundscape {
  constructor({ random = Math.random } = {}) {
    Object.assign(this, { random, cars: new Map(), feet: new Map(), next: new Map(), queue: [], n: 0, me: null, t: null });
  }
  //: Something happened. ``at``: {x, z} (none: at you).
  hear(kind, at = null, { db = 0, follow = null } = {}) {
    const what = HAPPENINGS[kind];
    if (!what || this.queue.length > 24) return false;
    for (const [sound, loud, group, mix] of what) this.queue.push({ sound, group, mix, db: loud + db, x: at?.x, z: at?.z, follow });
    return true;
  }
  //: Due now? Something heard about every ``every`` seconds, never twice at one go.
  due(key, every, t) {
    const at = this.next.get(key);
    if (at === undefined) { this.next.set(key, t + every * (0.2 + this.random())); return false; }
    if (t < at) return false;
    this.next.set(key, t + every * (0.55 + 0.9 * this.random()));
    return true;
  }
  step(s) {
    const dt = this.t === null ? 0 : Math.max(0, Math.min(0.5, s.t - this.t));
    this.t = s.t;
    const steady = [], once = [], you = s.you, room = you.room || null, out = room ? 1 : 0, W = s.weather || {}, hour = s.hour ?? 12;
    const put = (list, sound, group, mix, db, extra) => list.push({ key: sound, sound, group, mix, db, ...extra });
    const play = (sound, group, mix, db, extra = {}) => { this.n += 1; put(once, sound, group, mix, db, { ...extra, key: `${sound}#${this.n}`, pick: this.random(), rate: (extra.rate || 1) * (0.95 + 0.1 * this.random()) }); };
    //: Somewhere about: between ``a`` and ``b`` metres off, any way.
    const about = (a, b) => { const w = this.random() * Math.PI * 2, d = a + (b - a) * this.random(); return { x: you.x + Math.cos(w) * d, z: you.z + Math.sin(w) * d }; };

    // ---- what has changed about you: through a door, in or out of a car, down from a jump ------------
    const was = this.me;
    if (was) {
      if (room !== was.room) this.hear((room || was.room) === "home" ? "door" : "shop_door");
      if ((you.car?.id || null) !== was.car) { this.hear("car_door"); if (you.car) this.hear("car_start"); }
      if (was.air && !you.air && was.fall_ms > 3) this.hear("land", null, { db: Math.min(14, 2 * (was.fall_ms - 3)) });
      if (you.swim && !was.swim) this.hear("splash");
      if ((s.unread || 0) > was.unread) this.hear("phone");
    }
    this.me = { room, car: you.car?.id || null, air: Boolean(you.air), swim: Boolean(you.swim), unread: s.unread || 0, fall_ms: you.air ? Math.max(you.fall_ms || 0, was?.air ? was.fall_ms : 0) : 0 };

    // ---- all round you: the far traffic, the weather, the water, what lives here ---------------------
    put(steady, "traffic_far", "bed", "street", 44 + 12 * bustle(hour), { walls: out });
    const rain = W.rain || 0, wind = W.wind || 0, fog = W.fog || 0, light = day(hour), green = s.green || 0;
    if (rain > 0) put(steady, rain > 0.55 ? "rain_heavy" : "rain_light", "bed", "street", 54 + 14 * rain, { walls: out });
    if (rain > 0.75 && this.due("thunder", 70, s.t)) play("thunder", "life", "street", 118, { ...about(300, 900), walls: out });
    if (wind > 0.15) put(steady, "wind", "bed", "street", 42 + 18 * wind + 5 * green, { walls: out });
    if (Number.isFinite(s.shore_m)) put(steady, "waves", "bed", "street", 66 + 5 * wind - 20 * Math.log10(Math.max(4, s.shore_m) / 4), { walls: out });
    const dry = rain < 0.3;
    if (light > 0.2 && dry && green > 0.1) put(steady, "birds", "bed", "street", 42 + 12 * green * light, { walls: out });
    if (light < 0.2 && green > 0.35 && dry) put(steady, "cricket", "bed", "street", 40 + 10 * green, { walls: out });
    if (light > 0.3 && dry) {
      if (s.shore_m < 700 && this.due("gull", 14, s.t)) play("gull", "life", "street", 90, { ...about(15, 70), walls: out });
      if (this.due("crow", 55, s.t)) play("crow", "life", "street", 86, { ...about(20, 60), walls: out });
      if (green > 0.15 && this.due("wings", 40, s.t)) play("wings", "life", "street", 70, { ...about(4, 14), walls: out });
    }
    if (hour > 8.5 && hour < 17.5 && dry) {
      if (this.due("building", 48, s.t)) play(this.random() < 0.6 ? "hammer" : "drill", "life", "street", 92, { ...about(50, 120), walls: out });
      if (this.due("reversing", 95, s.t)) play("truck_beep", "life", "street", 90, { ...about(40, 110), walls: out });
    }
    if (this.due("plane", 210, s.t)) play("plane", "life", "street", 112, { ...about(350, 900), walls: out });
    if (Number.isFinite(s.shore_m) && s.shore_m < 1800) {
      if (fog > 0.25 && this.due("foghorn", 38, s.t)) play("foghorn", "life", "street", 116, { ...about(500, 1100), walls: out });
      else if (light > 0.2 && this.due("ship", 260, s.t)) play("ship", "life", "street", 112, { ...about(600, 1200), walls: out });
    }
    // The church's bell, on the hour.
    const h = Math.floor(hour);
    if (this.hourWas !== undefined && h !== this.hourWas && h >= 8 && h <= 20) play("church", "life", "street", 104, { ...about(180, 320), walls: out });
    this.hourWas = h;
    for (const d of s.dogs || []) if (this.due(`dog:${d.id}`, 45, s.t)) { play("dog", "life", "street", 88, { x: d.x, z: d.z, walls: out }); }

    // ---- the vehicles --------------------------------------------------------------------------------
    const seen = new Set();
    for (const v of s.vehicles || []) {
      if (v.parked && !v.siren) continue;
      const own = you.car && v.id === you.car.id;
      const speed = Math.abs(own ? you.car.speed || 0 : v.speed || 0), d = Math.hypot(v.x - you.x, v.z - you.z);
      if (d > (v.siren ? 700 : 130)) continue;
      seen.add(v.id);
      let c = this.cars.get(v.id);
      if (!c) this.cars.set(v.id, c = { speed, d, stood: 0, passed: -99, horn: -99, air: false });
      const at = { x: v.x, z: v.z, walls: out || (own ? 0 : you.car ? 0.4 : 0) }, id = v.id;
      if (v.siren) steady.push({ key: `siren:${id}`, sound: v.chase ? "siren_yelp" : "siren_wail", group: "siren", mix: "street", db: 106, ...at });
      if (BIKES.has(v.model)) {
        if (speed > 0.5) steady.push({ key: `bike:${id}`, sound: "bicycle", group: "engine", mix: "street", db: 56 + speed, rate: 0.8 + speed / 14, ...at });
        if (d < 9 && !own && speed > 2 && d < c.d && this.random() < 0.02) this.hear("bell", at, { follow: id });
      } else {
        const bus = BUSES.has(v.model), truck = TRUCKS.has(v.model), moto = MOTOS.has(v.model);
        const louder = bus ? 7 : truck ? 4 : moto ? 5 : 0;
        if (speed > 0.8) steady.push({ key: `run:${id}`, sound: bus || truck ? "bus_drive" : "car_drive", group: "engine", mix: "street", db: 66 + louder + Math.min(14, speed), rate: 0.75 + Math.min(1.1, speed / 16) + (moto ? 0.4 : 0), ...at });
        else steady.push({ key: `idle:${id}`, sound: truck ? "truck_idle" : bus ? "bus_drive" : "car_idle", group: "engine", mix: "street", db: 62 + louder, rate: bus ? 0.7 : 1, ...at });
        if (rain > 0.1 && speed > 3) steady.push({ key: `wet:${id}`, sound: "car_wet", group: "pass", mix: "street", db: 68 + Math.min(12, speed), ...at });
        // One going by: the real thing, begun as it comes near and carried along with it.
        else if (!own && !you.car && speed > 4.5 && d < c.d && d < 9 + speed * 1.6 && d > 3 && s.t - c.passed > 14) {
          c.passed = s.t;
          play(moto ? "motorcycle" : "car_pass", "pass", "street", 84 + louder, { ...at, follow: id });
        }
        if (bus) {
          if (speed < 0.3 && c.speed >= 0.3) play("bus_air", "pass", "street", 80, at);
          if (speed < 0.3) { c.stood += dt; if (c.stood > 0.8 && !c.air) { c.air = true; play("bus_door", "pass", "street", 76, at); } }
          else { if (c.air) { c.air = false; play("bus_door", "pass", "street", 76, at); } c.stood = 0; }
        } else if (truck && speed < 0.4 && c.speed > 2.5) play("truck_brakes", "pass", "street", 80, at);
        // Stopped hard, and one kept waiting that says so.
        if (!own && c.speed - speed > 7 * Math.max(dt, 0.05) + 1.2 && c.speed > 7) this.hear("skid", at, { db: -4 });
        if ((v.blocked || 0) > 4 && s.t - c.horn > 12 && this.random() < dt * 0.35) { c.horn = s.t; this.hear("horn", at); }
      }
      c.speed = speed; c.d = d;
    }
    if (this.cars.size > seen.size + 40) for (const id of this.cars.keys()) if (!seen.has(id)) this.cars.delete(id);

    // ---- feet: yours, and those who pass --------------------------------------------------------------
    const footfall = (key, x, z, speed, on, db, mix, extra) => {
      let f = this.feet.get(key);
      if (!f) this.feet.set(key, f = { along: 0.4, x, z });
      f.along += Math.min(1.5, Math.hypot(x - f.x, z - f.z)); f.x = x; f.z = z; f.t = s.t;
      const stride = Math.max(0.5, Math.min(1.35, 0.45 + 0.2 * speed));
      if (f.along < stride) return;
      f.along %= stride;
      play(`step_${on}`, "steps", mix, db ?? stepDb(speed, on, extra.running), { x, z });
    };
    const wet = (on) => (rain > 0.2 && on === "concrete" ? "wet" : on);
    if (!you.car && !you.ride && !you.air && !you.swim && you.speed > 0.25) footfall("!you", you.x, you.z, you.speed, wet(you.on || "concrete"), null, "you", { running: you.running });
    const near = (s.people || []).filter((p) => p.moving && !p.ride && Math.hypot(p.x - you.x, p.z - you.z) < 14);
    near.sort((a, b) => Math.hypot(a.x - you.x, a.z - you.z) - Math.hypot(b.x - you.x, b.z - you.z));
    for (const p of near.slice(0, 5)) footfall(p.id, p.x, p.z, p.speed || 1.3, wet(p.on || (room ? "tile" : "concrete")), 55 + Math.min(8, 3.2 * ((p.speed || 1.3) - 1.3)), "people", {});
    if (this.feet.size > 40) for (const [k, f] of this.feet) if (s.t - (f.t || 0) > 5) this.feet.delete(k);

    // ---- people: a knot of them talking, a cough, a laugh ---------------------------------------------
    let n = 0, cx = 0, cz = 0;
    for (const p of s.people || []) if (Math.hypot(p.x - you.x, p.z - you.z) < 22) { n += 1; cx += p.x; cz += p.z; }
    if (!room && n >= 5) steady.push({ key: "crowd", sound: "crowd", group: "voice", mix: "people", db: 54 + 9 * Math.log10(n / 5) + 8, x: cx / n, z: cz / n });
    if (n && !room && this.due("cough", 60, s.t)) { const p = s.people[Math.floor(this.random() * s.people.length)]; play(this.random() < 0.5 ? "laugh" : "cough", "voice", "people", 68, { x: p.x, z: p.z }); }
    // ---- the room you are in ---------------------------------------------------------------------------
    const R = room && ROOMS[room];
    if (R) {
      for (const [sound, db] of R.steady) steady.push({ key: `room:${sound}`, sound, group: "room", mix: sound === "fridge" ? "street" : "people", db });
      for (const [sound, db, every] of R.often) if (this.due(`room:${sound}`, every, s.t)) play(sound, "room", "people", db + 8, about(2.5, 6));
    }
    // (``cooking``: how many things are on the heat before you, Unreal's kitchen: server/live/play-kitchen.mjs.)
    if (s.cooking > 0) steady.push({ key: "room:fry", sound: "fry", group: "room", mix: "you", db: 58 + 2 * Math.min(3, s.cooking - 1) });
    if (you.swim && this.due("swim", 1.6, s.t)) play("splash", "you", "you", 62);
    for (const q of this.queue.splice(0)) play(q.sound, q.group, q.mix, q.db, { x: q.x, z: q.z, follow: q.follow });
    return { steady, once };
  }
}
