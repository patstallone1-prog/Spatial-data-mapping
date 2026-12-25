// The last word on where the street's vehicles are, as the page has it (docs/city/solid.mjs, settled in
// view.mjs settleSolid and syncDrawn): it was never run beside Unreal, and there two cars could stand in one
// place (docs/172). The traffic's rules are told what it set right, so that they drive on from what is seen.
import { alongRoute } from "../../docs/city/people.mjs";
import { SOLID, createSolid } from "../../docs/city/solid.mjs";
import { BIKE_DIMS } from "../../docs/city/fleet.mjs";
import { VEHICLE_DIMS } from "../../docs/city/vehicles.mjs";

//: How long what stood in a driven car's way is kept for its driver to see (ms).
const IN_WAY_MS = 4000;

export class SolidStreet {
  constructor(live) { this.live = live; this.solid = createSolid(); this.inWay = new Map(); this.said = false; }
  //: ``cars``: the city's own, moved here; ``fixed``: those moved by their own rules (police, crews, buses, yours).
  settle(cars, fixed, focus, dt, ms) {
    const { live, solid } = this, D = live.drivers, wall = (x, z) => Boolean(live.city.footprintAt(x, z));
    // (Only those by the timetable are held back here. A parked car is never slid along its kerb in sight, and a driven one has its rules.)
    const own = cars.filter((v) => !v.sim && !v.wrecked && !v.parked), driven = cars.filter((v) => v.sim || v.wrecked || v.parked);
    const all = [...own, ...[...driven, ...fixed].map((v) => ({ id: v.id, model: v.model, x: v.x, z: v.z, yaw: v.yaw || 0, parked: false, moving: Math.abs(v.speed || 0) > 0.2, speed: Math.abs(v.speed || 0), fixed: true }))];
    solid.settle({ people: [], vehicles: all, dims: VEHICLE_DIMS, wallAt: wall, dt: Math.min(dt, 0.1), focus, reach: 420,
      behind: (v, m) => { if (!v.routeRef) return null; const d = Math.max(0, v.routeD - m); return live.easeToSpots(v.routeRef, d, alongRoute(v.routeRef, d, v.routeSide)); } });
    for (const o of solid.log.inWay) if (!o.fixed && !D.stateOf(o.id) && Number.isFinite(o.x)) { const d = o.model === "bike" ? BIKE_DIMS : VEHICLE_DIMS[o.model] || VEHICLE_DIMS.sedan; this.inWay.set(o.id, { x: o.x, z: o.z, yaw: o.yaw || 0, v: 0, length: d[2], width: d[0], told: true, until: ms + IN_WAY_MS }); }
    if (this.inWay.size > 300) this.inWay.clear();
  }
  //: What stood in a driver's way lately, for the rules to go round.
  told(ms) { const out = []; for (const [id, w] of this.inWay) { if (ms > w.until) this.inWay.delete(id); else if (!this.live.drivers.stateOf(id)) out.push(w); } return out; }
}
