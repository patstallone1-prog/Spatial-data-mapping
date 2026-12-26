// The last word on where the street's vehicles are, as the page has it (docs/city/solid.mjs, settled in
// view.mjs settleSolid and syncDrawn): it was never run beside Unreal, and there two cars could stand in one
// place (docs/172). Only those by the timetable are set right by it: a driven one has its rules, a parked one stays put.
import { alongRoute } from "../../docs/city/people.mjs";
import { createSolid } from "../../docs/city/solid.mjs";
import { VEHICLE_DIMS } from "../../docs/city/vehicles.mjs";

const TOLD = 140;

export class SolidStreet {
  constructor(live) { this.live = live; this.solid = createSolid(); }
  //: ``cars``: the city's own, moved here; ``fixed``: those moved by their own rules (police, crews, buses, yours).
  settle(cars, fixed, focus, dt) {
    const { live, solid } = this, wall = (x, z) => Boolean(live.city.footprintAt(x, z));
    // (Only those by the timetable are held back here. A parked car is never slid along its kerb in sight, and a driven one has its rules.)
    // (Nor one in its stall or backing out of it: held back along its way it was put at the way's start, out in the lane, and the queue stood behind it.)
    const mine = (v) => !v.sim && !v.wrecked && !v.parked && !v.inStall, own = cars.filter(mine), driven = cars.filter((v) => !mine(v));
    const all = [...own, ...[...driven, ...fixed].map((v) => ({ id: v.id, model: v.model, x: v.x, z: v.z, yaw: v.yaw || 0, parked: false, moving: Math.abs(v.speed || 0) > 0.2, speed: Math.abs(v.speed || 0), fixed: true }))];
    // (As far as the nearest cars go that Unreal is told of: a short way where there are many, further where there are few.)
    const far = own.map((v) => Math.hypot(v.x - focus.x, v.z - focus.z)).sort((p, q) => p - q), reach = Math.min(1000, Math.max(120, (far[TOLD - 1] ?? 1000) + 20));
    solid.settle({ people: [], vehicles: all, dims: VEHICLE_DIMS, wallAt: wall, dt: Math.min(dt, 0.1), focus, reach,
      behind: (v, m) => { if (!v.routeRef) return null; const d = Math.max(0, v.routeD - m); return live.easeToSpots(v.routeRef, d, alongRoute(v.routeRef, d, v.routeSide)); } });
  }
}
