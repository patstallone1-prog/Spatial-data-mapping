// The last word on where the street's vehicles are, as the page has it (docs/city/solid.mjs, settled in
// view.mjs settleSolid and syncDrawn): it was never run beside Unreal, and there two cars could stand in one
// place (docs/172). Only those by the timetable are set right by it: a driven one has its rules, a parked one stays put.
import { alongRoute } from "../../docs/city/people.mjs";
import { createSolid } from "../../docs/city/solid.mjs";
import { VEHICLE_DIMS } from "../../docs/city/vehicles.mjs";

export class SolidStreet {
  constructor(live) { this.live = live; this.solid = createSolid(); }
  //: ``cars``: the city's own, moved here; ``fixed``: those moved by their own rules (police, crews, buses, yours).
  settle(cars, fixed, focus, dt) {
    const { live, solid } = this, wall = (x, z) => Boolean(live.city.footprintAt(x, z));
    // (Only those by the timetable are held back here. A parked car is never slid along its kerb in sight, and a driven one has its rules.)
    const own = cars.filter((v) => !v.sim && !v.wrecked && !v.parked), driven = cars.filter((v) => v.sim || v.wrecked || v.parked);
    const all = [...own, ...[...driven, ...fixed].map((v) => ({ id: v.id, model: v.model, x: v.x, z: v.z, yaw: v.yaw || 0, parked: false, moving: Math.abs(v.speed || 0) > 0.2, speed: Math.abs(v.speed || 0), fixed: true }))];
    solid.settle({ people: [], vehicles: all, dims: VEHICLE_DIMS, wallAt: wall, dt: Math.min(dt, 0.1), focus, reach: 1000,   // (all of those told of: with few near you, the nearest 140 go out that far)
     
      behind: (v, m) => { if (!v.routeRef) return null; const d = Math.max(0, v.routeD - m); return live.easeToSpots(v.routeRef, d, alongRoute(v.routeRef, d, v.routeSide)); } });
  }
}
