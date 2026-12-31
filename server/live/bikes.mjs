// Bicycles in Unreal's streets (docs/200-play.md): the city's racks, where its riders lock up, and the one you ride off on.
//
// The racks stand where the page draws them (module 21 placeCityBikeRacks; docs/bike-racks.json, DataSF), worked out here from
// the same kerbs (ground.mjs), so a bicycle is beside the rack that is drawn. Until 30 December 2026 the live city was never
// given them, and every bicycle leant on a wall by a door, locked to nothing. The city's own riders are few (one bicycle to be
// seen in all the Marina at half past one), so two places in five at the racks have one locked up already, the same ones all day: nobody
// new, only what stands at a rack there. The riders have the places that are left.
//
//   placeRacks(sites, {fromLonLat, ground, inside, doors})   [{id, x, z, slots: [{x, z, yaw, lock}]}] for City.setRacks
//   LiveBikes   on      {id} | null: the one under you          has(id)   one you have had and left standing
//               locked(id)   to a rack, by whoever came on it   street()  those you left, for the snapshot
//
// Acts: {act: "bike", id} once it is yours to take (play-crime.mjs "cycle"), {act: "bike_off", ue: {x, y}, yaw}: left there,
// ``yaw`` as Unreal turns (degrees). Snapshot: ``play.bike`` {id} | null; gone from under you in somebody's hands.

import { hash32 } from "../../docs/city/people.mjs";

//: The page's own rack (module 21 BIKE_RACK): from one to the next along the kerb and in a corral (m), half its width, and how
//: far from its middle a bicycle's line is; how far from the kerb it stands; how far along it is moved to where it fits.
const ROW_M = 2.4, CORRAL_M = 0.9, HALF_M = 0.275, SLOT_M = 0.16, OFF_M = [0.95, 0.75, 1.25], OFF_CORRAL_M = [-1.3, -1.0], SHIFT_M = [0, 1.2, -1.2, 2.4, -2.4, 3.6, -3.6];

export function placeRacks(sites, { fromLonLat, ground, inside = () => false, doors = () => [] }) {
  const out = [], junction = ground?.drawn?.junctionAt || (() => false); if (!ground?.kerbNear) return out;
  for (const site of sites || []) {
    if (!Array.isArray(site.p)) continue;
    const [px, pz] = fromLonLat(site.p[0], site.p[1]), k = ground.kerbNear(px, pz, 30); if (!k) continue;
    const corral = site.placement === "roadway" || site.placement === "parklet", n = Math.max(1, Math.min(20, site.racks | 0 || 1)), step = corral ? CORRAL_M : ROW_M;
    const along = (px - k.x) * k.ax + (pz - k.z) * k.az, kx = k.x + k.ax * along, kz = k.z + k.az * along;
    const fits = (x, z) => {
      if (out.some((r) => (r.x - x) ** 2 + (r.z - z) ** 2 < 0.64) || junction(x, z)) return false;
      if (corral) return ground.onRoad(x, z) === true;
      if (ground.onRoad(x, z) !== false || inside(x, z) || inside(x + k.nx * 1.5, z + k.nz * 1.5)) return false;
      return !doors(x + k.nx * 1.2, z + k.nz * 1.2).some((d) => Math.hypot(d.x - x - k.nx * 1.2, d.z - z - k.nz * 1.2) < 1.6);
    };
    for (let i = 0; i < n; i += 1) {
      const a = (i - (n - 1) / 2) * step; let at = null;
      for (const off of corral ? OFF_CORRAL_M : OFF_M) { for (const s of SHIFT_M) { const x = kx + k.ax * (a + s) + k.nx * off, z = kz + k.az * (a + s) + k.nz * off; if (fits(x, z)) { at = [x, z]; break; } } if (at) break; }
      if (!at) continue;
      // Along the kerb on the pavement, square to it in a corral; one bicycle each side, facing opposite ways along the kerb.
      const [x, z] = at, ux = corral ? k.nx : k.ax, uz = corral ? k.nz : k.az, sx = -uz, sz = ux;
      out.push({ id: `${site.id}:${i}`, x, z, slots: [1, -1].map((side) => {
        const fx = corral ? k.nx : ux * side, fz = corral ? k.nz : uz * side;
        return { x: x + sx * side * SLOT_M, z: z + sz * side * SLOT_M, yaw: Math.atan2(-fx, -fz),
          lock: { x: x - fx * (HALF_M + 0.02) + sx * side * SLOT_M / 2, y: 0.48, z: z - fz * (HALF_M + 0.02) + sz * side * SLOT_M / 2, yaw: Math.atan2(sx * side, sz * side) } };
      }) });
    }
  }
  return out;
}

//: The racks of the live city's own streets: its kerbs, its buildings and its doors.
export function racksOf(live, ground, sites) {
  const doors = new Map(), key = (x, z) => `${Math.floor(x / 4)}:${Math.floor(z / 4)}`;
  for (const p of live.roster.places.values()) { const d = p.door || p.front; if (!d || !Number.isFinite(d.x)) continue; const k = key(d.x, d.z); if (!doors.has(k)) doors.set(k, []); doors.get(k).push(d); }
  const near = (x, z) => [-4, 0, 4].flatMap((a) => [-4, 0, 4].flatMap((b) => doors.get(key(x + a, z + b)) || []));
  return placeRacks(sites, { fromLonLat: live.F.fromLonLat, ground, inside: (x, z) => Boolean(live.city.footprintAt(x, z)), doors: near });
}
//: Unreal's yaw (degrees) as the page's (serve.mjs yawFromUe).
const fromUe = (deg) => { const r = (deg * Math.PI) / 180; return Math.atan2(-Math.cos(r), -Math.sin(r)); };

//: How many of the places at the racks have a bicycle at them, and how near you they are told of (m).
const STANDING = 0.4, NEAR_M = 90;
//: Those places taken out of ``racks``: {racks: with what is left for the city's riders, standing: [bicycle]}.
export function stood(racks, share = STANDING) {
  const standing = [], left = racks.map((r) => ({ ...r, slots: r.slots.filter((s, i) => {
    const id = `bike:${r.id}:${i}`; if ((hash32(id, "stands") % 1000) / 1000 >= share) return true;
    standing.push({ id, model: "bike", plate: null, x: s.x, z: s.z, yaw: s.yaw, shade: (hash32(id, "paint") % 1000) / 1000, parked: true, moving: false, speed: 0, locked: true }); return false;
  }) }));
  return { racks: left, standing };
}

export class LiveBikes {
  constructor(play) { Object.assign(this, { play, on: null, left: new Map() }); }
  //: One that stands somewhere and that you have not had: at a rack, or by a rider of the city's.
  find(id) { const L = this.play.live; return (this.play.taken?.has(id) ? null : L.standing?.find((v) => v.id === id)) || L.vehicles.find((v) => v.id === id && v.model === "bike") || null; }
  has(id) { return this.left.has(id); }
  locked(id) { const v = this.find(id); return Boolean(v?.locked || v?.vehicle?._parkedAt?.spot?.locked) && !this.left.has(id); }
  act(body) {
    if (body.act === "bike") return this.take(String(body.id));
    if (body.act === "bike_off") { this.leave({ x: body.x, z: body.z, yaw: Number.isFinite(body.yaw) ? fromUe(body.yaw) : null }); return { ok: true }; }
    return null;
  }
  //: Sat on: one you left here, or one the lock (or nobody's lock) has let you have (play-crime.mjs settle).
  take(id) {
    const P = this.play, was = this.left.get(id), v = was ? null : this.find(id);
    if (P.car.active || P.riding || P.hold || P.moment || P.courtroom?.active) return { ok: false, error: "not now" };
    if (this.on) return this.on.id === id ? { ok: true } : { ok: false, error: "you are on one" };
    if (!was && (!v || !v.parked)) return { ok: false, error: "that is on its way somewhere" };
    if (!was && !P.crime.free(id, v.vehicle?.owner || null)) return { ok: false, error: "it is not yours" };
    this.left.delete(id); this.on = { id, shade: was?.shade ?? v.shade };
    (P.taken ||= new Set()).add(id); (P.had ||= new Map()).set(id, { model: "bike", plate: null });
    P.choices.close();
    return { ok: true, id };
  }
  leave({ x, z, yaw } = {}) {
    const b = this.on, at = this.play.at; if (!b) return; this.on = null;
    const here = Number.isFinite(x) && Number.isFinite(z) && Math.hypot(x - at.x, z - at.z) < 12;
    this.left.set(b.id, { x: here ? x : at.x, z: here ? z : at.z, yaw: yaw ?? at.yaw ?? 0, shade: b.shade });
  }
  //: In somebody's hands, in a car or in court you are on no bicycle: it stands where that happened.
  step() { const P = this.play; if (this.on && (P.hold || P.car.active || P.riding || P.moment || P.courtroom?.active)) this.leave(); }
  street() {
    const P = this.play, at = P.at, near = (P.live.standing || []).filter((v) => Math.abs(v.x - at.x) < NEAR_M && Math.abs(v.z - at.z) < NEAR_M && !P.taken?.has(v.id));
    return [...near, ...this.mine()];
  }
  mine() { return [...this.left].map(([id, q]) => ({ id, model: "bike", plate: null, x: q.x, z: q.z, yaw: q.yaw, shade: q.shade, parked: true, moving: false, speed: 0 })); }
  snapshot() { return this.on ? { id: this.on.id } : null; }
}
