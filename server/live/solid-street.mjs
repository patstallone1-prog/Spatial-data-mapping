// The last word on where the street's vehicles are, as the page has it (docs/city/solid.mjs, settled in
// view.mjs settleSolid and syncDrawn): it was never run beside Unreal, and there two cars could stand in one
// place (docs/172). The traffic's rules are told what it set right, so that they drive on from what is seen.
import { alongRoute } from "../../docs/city/people.mjs";
import { createSolid } from "../../docs/city/solid.mjs";
import { VEHICLE_DIMS } from "../../docs/city/vehicles.mjs";
import { intoBoxes, outline } from "../../docs/city/way-through.mjs";

//: How long what stood in a driven car's way is kept for its driver to see (ms).
const IN_WAY_MS = 4000;
//: How far ahead along its own way a driver sees a parked car that stands in it, how far into the lane that is, and how near its trip's end it is no matter.
const LOOK = { every_ms: 400, most_m: 30, deep_m: 0.15, ends_m: 12 };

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
    if (ms - (this.lookedAt || -Infinity) > LOOK.every_ms || ms < this.lookedAt) { this.lookedAt = ms; this.lookAhead(cars, focus, ms); }
  }
  //: The parked cars that stand out in the lane ahead of a driven one: its driver sees each in good time, and goes round.
  lookAhead(cars, focus, ms) {
    const cell = new Map(), key = (x, z) => `${Math.floor(x / 12)},${Math.floor(z / 12)}`, D = this.live.drivers;
    for (const v of cars) if (v.parked && !v.hidden && Math.abs(v.x - focus.x) < 300 && Math.abs(v.z - focus.z) < 300) { const k = key(v.x, v.z), b = outline(v, VEHICLE_DIMS); b.v = v; (cell.get(k) || cell.set(k, []).get(k)).push(b); }
    for (const v of cars) {
      const st = v.sim && v.model !== "bike" && D.stateOf(v.id); if (!st || !v.routeRef) continue;
      for (let m = 3; m <= LOOK.most_m; m += 3) {
        const d = v.routeD + m; if (v.routeRef.length - d < LOOK.ends_m) break;
        const p = alongRoute(v.routeRef, d, v.routeSide), A = outline({ ...p, model: v.model }, VEHICLE_DIMS), i = Math.floor(p.x / 12), j = Math.floor(p.z / 12);
        for (let a = i - 1; a <= i + 1; a += 1) for (let b = j - 1; b <= j + 1; b += 1) for (const B of cell.get(`${a},${b}`) || []) if (B.v.id !== v.id && intoBoxes(A, B) > LOOK.deep_m) this.inWay.set(B.v.id, { x: B.x, z: B.z, yaw: B.v.yaw || 0, v: 0, length: B.h * 2, width: B.w * 2, kind: "a car parked out in the lane", told: true, until: ms + IN_WAY_MS });
      }
    }
    if (this.inWay.size > 300) this.inWay.clear();
  }
  //: What stood in a driver's way lately, for the rules to go round.
  told(ms) { const out = []; for (const [id, w] of this.inWay) { if (ms > w.until) this.inWay.delete(id); else if (!this.live.drivers.stateOf(id)) out.push(w); } return out; }
}
