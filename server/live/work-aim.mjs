// The work done by pointing (docs/177-work-button.md): a shop's window, its pavement, a parked car, a young street
// tree. Where each is, what film lies on it (work-films.mjs), and what the hand holds. play-work.mjs runs them.
import { readFileSync } from "node:fs";
import { bodyDims, bodyOf } from "../../docs/city/vehicles.mjs";
import { makeFilm, paneFilm } from "./work-films.mjs";

const SURVEY = (a, b) => new URL(`../../docs/sf-tree-survey/${a}_${b}.json`, import.meta.url);
//: How high a sponge reaches (m); how far off trees and cars are looked for (m); a young tree's trunk, across, at most (inches).
const HIGH_M = 2.05, LOOK_M = 30, YOUNG_IN = 4;
//: What each is done with: how wide and how fast it works, the captured move, what is in the hand, what flows.
export const TOOLS = {
  windows: { r: 0.17, rate: 2, clip: "WashWindow", hand: "imp_sponges" }, wash_car: { r: 0.18, rate: 2, clip: "WashWindow", hand: "imp_sponges" },
  hose: { r: 0.34, rate: 3, clip: "HoldRod", hand: null, jet: "hose" }, water: { r: 0.26, rate: 1.6, clip: "HoldRod", hand: "watering_can", jet: "can" },
};
const bucket = (id, q) => ({ id: `${id}:bucket`, model: "k_survival_bucket", s: 1, x: q.x, z: q.z, y: null, yaw: 0.4, n: 0 });

//: The window beside ``f`` (a front) that wants cleaning, as far up as an arm goes: {spot, film, things, to}, or null.
export function windowSite(id, panes, f) {
  const list = panes.near(f.x, f.z, 8).filter((q) => q.nx * f.ox + q.nz * f.oz > 0.85 && q.w >= 0.8 && q.w <= 4 && q.sill !== null && q.sill > -0.2 && q.sill < 1.2);
  const cut = (q) => { const high = Math.min(q.h, HIGH_M - q.sill); return { ...q, h: high, y: q.y - q.h / 2 + high / 2 }; };
  const q = list.map(cut).filter((k) => k.h >= 0.8).sort((a, b) => Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(b.x - f.x, b.z - f.z))[0]; if (!q) return null;
  const at = (out, side) => ({ x: q.x + q.nx * out - q.nz * side, z: q.z + q.nz * out + q.nx * side });
  return { spot: at(0.8, 0), to: { x: q.x, z: q.z }, films: [paneFilm(id, q)], things: [bucket(id, at(0.55, Math.min(q.w / 2 + 0.2, 1)))] };
}
//: The pavement before a door, dirty and then wet, and the hose by the wall.
export function pavementSite(id, f) {
  if (f.kerb === null || f.kerb - f.wall < 1.4) return null;
  const deep = Math.min(2.2, f.kerb - f.wall - 0.5), wide = 3, o = f.wall + 0.25, at = (out, side) => ({ x: f.x + f.ox * out + f.ax * side, z: f.z + f.oz * out + f.az * side });
  // (u x v must point up in Unreal: along the front, then in to the wall or out from it, whichever does.)
  const up = f.ax * f.oz - f.az * f.ox > 0, c = at(up ? o : o + deep, -wide / 2), v = up ? [f.ox * deep, 0, f.oz * deep] : [-f.ox * deep, 0, -f.oz * deep], base = { on: "ground", corner: { x: c.x, y: null, z: c.z }, u: [f.ax * wide, 0, f.az * wide], v, cell: 0.16 };
  const coil = at(f.wall + 0.22, wide / 2 + 0.5);
  return { spot: at(Math.min(o + deep + 0.1, f.kerb - 0.35), wide / 2 + 0.3), to: at(o + deep / 2, 0), rope: `${id}:coil`, films: [makeFilm({ ...base, id, kind: "dirt", start: "dirt" }), makeFilm({ ...base, id: `${id}:wet`, kind: "wet", start: "bare" })], things: [{ id: `${id}:coil`, model: "hose_coil", s: 1, ...coil, y: null, yaw: Math.atan2(f.ox, f.oz), n: 0 }] };
}
//: Whose a parked car is, if it is one to wash: somebody's own who lives in the city, with nobody in it; not a
//: patrol car, a cab or any other that is at work, nor one you have taken. {id, name}, or null.
export function washable(v, people, taken) {
  const id = v.vehicle?.owner; if (!v.parked || v.moving || !id || v.vehicle.cab || v.vehicle.visitor || taken?.(v.id) || /bike|bus|taxi|patrol|police|ambulance|fire|truck|tow|van/.test(String(v.model))) return null;
  const q = people.get(id); return q?.name && !/police|patrol|officer/.test(String(q.role)) ? { id, name: q.name } : null;
}
//: The side of a parked car that is away from the traffic (``clear(x, z)``: you can stand there), or null.
export function carSite(id, v, clear) {
  const [w, , len] = bodyDims(bodyOf(v.model, v.shade)), fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
  for (const s of [1, -1]) {
    const nx = -fz * s, nz = fx * s, at = (out, along) => ({ x: v.x + nx * out + fx * along, z: v.z + nz * out + fz * along }), spot = at(w / 2 + 0.75, 0); if (!clear(spot.x, spot.z)) continue;
    const L = Math.min(len * 0.62, 3), a = at(w / 2 - 0.02, 0), ux = -nz, uz = nx, corner = { x: a.x - ux * L / 2, y: null, z: a.z - uz * L / 2 };
    return { spot, to: a, films: [makeFilm({ id, kind: "dirt", on: "car", start: "dirt", corner, u: [ux * L, 0, uz * L], v: [0, 0.62, 0], cell: 0.14 })], things: [bucket(id, at(w / 2 + 0.5, L / 2 + 0.2))] };
  }
  return null;
}
//: The young street trees about ``at`` in the city's own survey, each with its square: {id, x, z, w, d}.
export class YoungTrees {
  constructor(F, read = (a, b) => { try { return JSON.parse(readFileSync(SURVEY(a, b), "utf8")); } catch { return []; } }) { Object.assign(this, { F, read, tiles: new Map() }); }
  near(at, r = LOOK_M) {
    if (!this.F?.fromLonLat || !this.F.toLonLat) return []; const [lon, lat] = this.F.toLonLat(at.x, at.z), out = [], a = Math.floor(lon * 100), b = Math.floor(lat * 100);
    for (const i of [a - 1, a, a + 1]) for (const k of [b - 1, b, b + 1]) {
      const key = `${i}_${k}`; if (!this.tiles.has(key)) this.tiles.set(key, this.read(i, k).filter((t) => t.v === "street" && t.d > 0 && t.d <= YOUNG_IN && t.plot).map((t) => { const [x, z] = this.F.fromLonLat(...t.p); return { id: `tree:${t.id}`, x, z, w: Math.min(1.2, t.plot[0]), d: Math.min(1.2, t.plot[1]) }; }));
      for (const t of this.tiles.get(key)) if (Math.hypot(t.x - at.x, t.z - at.z) < r) out.push(t);
    }
    return out;
  }
}
//: A tree's square of earth to be wetted, and a place to stand by it, or null.
export function treeSite(id, t, clear) {
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2, spot = { x: t.x + Math.cos(a) * 1.15, z: t.z + Math.sin(a) * 1.15 }; if (!clear(spot.x, spot.z)) continue;
    return { spot, to: { x: t.x, z: t.z }, things: [], films: [makeFilm({ id, kind: "wet", on: "ground", start: "bare", corner: { x: t.x - t.w / 2, y: null, z: t.z - t.d / 2 }, u: [t.w, 0, 0], v: [0, 0, t.d], cell: 0.13 })] };
  }
  return null;
}
