// The page's side of the soundscape: what the city looks like just now, as soundscape.mjs asks for
// it, from the view's own state (docs/164-sound.md). Kept out of view.mjs so the two stay readable.
import { COMMAND_SOUND, roomOf } from "./soundscape.mjs";
import { createSound } from "./sound-player.mjs";

//: The ground under a foot, by the page's own word for it (module 30 groundKind).
const UNDERFOOT = { asphalt: "concrete", concrete: "concrete", turf: "grass", soil: "gravel", soil_loam: "grass", sand: "gravel" };
const WATER_RINGS = [0, 25, 60, 120, 220, 400, 700];

//: ``v``: functions of the view -- me() {x, z}, yaw(), hour(), car, ride(), air, speed(), swimming(),
//: place() (the shop you are in), indoors() (in a building's own rooms), vehicles(), people(),
//: dogs(), waterAt(x, z), groundKind(x, z), perches(x, z, r), unread(), court().
export function cityEars(v) {
  const sound = createSound();
  const near = { x: Infinity, z: Infinity, shore: Infinity, green: 0, room: null }, foot = { x: NaN, z: NaN, on: "concrete" };
  const stood = new Map(), was = { x: 0, z: 0, t: 0, v: 0 };
  let failed = false, wind = 0.3;

  //: What the place itself is like, asked again when you have moved a way (each ask is a few dozen looks).
  function about(at) {
    if (Math.hypot(at.x - near.x, at.z - near.z) < 18) return near;
    near.x = at.x; near.z = at.z; near.shore = Infinity;
    search: for (const r of WATER_RINGS) for (let k = 0; k < (r ? 12 : 1); k += 1) if (v.waterAt(at.x + Math.cos(k * Math.PI / 6) * r, at.z + Math.sin(k * Math.PI / 6) * r)) { near.shore = Math.max(4, r * 0.8); break search; }
    let soft = 0, n = 0;
    for (const r of [6, 16, 32]) for (let k = 0; k < 8; k += 1) { const g = v.groundKind(at.x + Math.cos(k * Math.PI / 4) * r, at.z + Math.sin(k * Math.PI / 4) * r); n += 1; if (g === "turf" || g === "soil" || g === "soil_loam") soft += 1; }
    near.green = Math.min(1, (soft / n) * 1.5 + 0.12);        // (street trees everywhere: a little)
    return near;
  }
  function state() {
    const at = v.me(), t = performance.now() / 1000, dt = Math.max(0.02, t - was.t), P = about(at), W = globalThis.kerbsideWeather || {};
    const moved = Math.hypot(at.x - was.x, at.z - was.z), v0 = dt < 1 && moved < 6 ? moved / dt : 0;
    was.v += (v0 - was.v) * Math.min(1, dt * 6); was.x = at.x; was.z = at.z; was.t = t;
    const place = v.place(), room = v.court() ? "court" : place ? roomOf(place.keys) : v.indoors() ? "home" : null;
    if (!(Math.hypot(at.x - foot.x, at.z - foot.z) < 0.6)) { foot.x = at.x; foot.z = at.z; foot.on = room ? (room === "home" ? "wood" : "tile") : UNDERFOOT[v.groundKind(at.x, at.z)] || "concrete"; }
    // (Gusts: slow, and never quite still by the bay.)
    wind += ((0.28 + 0.22 * Math.sin(t / 17) + 0.14 * Math.sin(t / 6.1) + (W.cloud || 0) * 0.15) - wind) * Math.min(1, dt);
    const cars = v.vehicles();
    const vehicles = [];
    for (const c of cars) {
      if (!Number.isFinite(c.x) || Math.abs(c.x - at.x) > 700 || Math.abs(c.z - at.z) > 700) continue;
      const speed = Math.abs(c.speed || c.v || 0);
      let s = stood.get(c.id) || 0;
      s = !c.parked && c.moving && speed < 0.2 && c.held && c.held !== "light" ? s + dt : 0;
      if (s) stood.set(c.id, s); else stood.delete(c.id);
      vehicles.push({ id: c.id, x: c.x, z: c.z, speed, model: c.model, siren: Boolean(c.siren), chase: Boolean(c.chase), parked: Boolean(c.parked), blocked: s });
    }
    const car = v.car.active ? { id: v.car.vehicle || "!car", model: v.car.model, speed: v.car.speed || 0 } : null;
    if (car && !vehicles.some((q) => q.id === car.id)) vehicles.push({ ...car, x: at.x, z: at.z, siren: false, parked: false, blocked: 0 });
    return { hour: v.hour(), unread: v.unread(), shore_m: P.shore, green: P.green, weather: { rain: W.rain ? 0.65 : 0, wind: Math.max(0, wind), fog: W.fog || 0 },
      you: { x: at.x, z: at.z, yaw: v.yaw(), speed: was.v, running: Boolean(v.running?.()), on: foot.on, air: Boolean(v.air.up), fall_ms: Math.max(0, -(v.air.v || 0)), swim: v.swimming(), car, ride: v.ride(), room },
      vehicles, dogs: v.dogs(), people: v.people() };
  }
  return Object.assign(sound, {
    //: A command the world has just done: what is heard of it.
    done: (command, ok) => { const kind = ok && COMMAND_SOUND[command]; if (kind) sound.hear(kind); },
    tick() { try { sound.frame(state); } catch (error) { if (!failed) { failed = true; console.warn("kerbside: the sound stopped", error); } } },
  });
}
