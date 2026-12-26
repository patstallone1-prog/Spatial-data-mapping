// A bus and a car nose to nose, each in the other's way, for good (docs/172: Fillmore and Chestnut). For a knot only: once both have
// stood so for ``ask_s`` the car backs up, those behind it first, one after another, and waits till the bus is through. No
// room by ``let_s``: the bus is let through that one car, as they all were before, until the two are apart; counted.
//
//   new Knots(drivers)   .step(dt, tsec, bus, blocker, cars)   .lets(busId, id)   .count {knots, backed, through}
// ``blocker``: the car the bus stands for, or null; ``cars``: what is driven, [{id, x, z, yaw, speed, length}].

export const KNOT = { ask_s: 15, let_s: 40, back_m: 6, room_m: 1.5, chain: 5, near_m: 14, done_m: 14, most_s: 60 };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
//: Who stands behind ``c``, facing as it does, and how much road is between them; {id: null, gap: Infinity} for nobody.
export function behindOf(c, cars, K = KNOT) {
  const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw); let best = { car: null, gap: Infinity };
  for (const o of cars) { if (o.id === c.id) continue; const dx = o.x - c.x, dz = o.z - c.z, back = -(dx * fx + dz * fz), side = Math.abs(dx * fz - dz * fx); if (back <= 0 || back > 18 || side > 1.8) continue; const gap = back - (o.length + c.length) / 2; if (gap < best.gap) best = { car: Math.cos(o.yaw - c.yaw) > 0.7 ? o : null, gap }; }
  return best;
}
export class Knots {
  constructor(drivers) { this.drivers = drivers; this.on = new Map(); this.count = { knots: 0, backed: 0, through: 0 }; }
  lets(bus, id) { const k = this.on.get(bus); return Boolean(k?.through && k.id === id); }
  step(dt, tsec, bus, blocker, cars) {
    const k = this.on.get(bus.id);
    // (Through, or the car gone, or a minute of it: over.)
    if (k?.asked) { const c = cars.find((q) => q.id === k.id); k.t += dt; if (!c || dist(bus, k.at) > KNOT.done_m || k.t > KNOT.let_s + KNOT.most_s) { for (const id of k.moved) this.drivers.letGo(id); this.on.delete(bus.id); return; } if (k.through) return; if ((bus.speed || 0) > 0.3) return; this.ask(k, tsec, c, cars, bus); return; }
    const nose = blocker && (blocker.speed || 0) < 0.1 && (bus.speed || 0) < 0.1 && Math.cos(blocker.yaw - bus.yaw) < 0.5;
    if (!nose) { if (k) this.on.delete(bus.id); return; }
    if (!k || k.id !== blocker.id) { this.on.set(bus.id, { id: blocker.id, t: 0, at: { x: bus.x, z: bus.z }, moved: new Set(), asked: false, through: false }); return; }
    k.t += dt; if (k.t >= KNOT.ask_s) { k.asked = true; k.from = { x: blocker.x, z: blocker.z }; this.count.knots += 1; this.ask(k, tsec, blocker, cars, bus); }
  }
  ask(k, tsec, c, cars) {
    const gone = Math.min(KNOT.back_m, dist(c, k.from)); if (gone > 1 && !k.backed) { k.backed = true; this.count.backed += 1; }
    if (k.t >= KNOT.let_s && !k.through) { k.through = true; this.count.through += 1; for (const id of k.moved) this.drivers.letGo(id); return; }
    // (The one behind goes first, where it stands too near; each keeps its place till the bus is through.)
    let q = c, need = KNOT.back_m - gone; for (let n = 0; n < KNOT.chain && q && need > 0.3; n += 1) {
      const b = behindOf(q, cars), room = Math.max(0, Math.min(need, b.gap - KNOT.room_m)); if (this.drivers.giveWay(q.id, room > 0.3 ? room : 0, tsec + 1.5)) k.moved.add(q.id); if (b.gap === Infinity || !b.car) break; need = Math.max(0, need + KNOT.room_m - b.gap); q = b.car;
    }
    for (const id of k.moved) this.drivers.giveWay(id, 0, tsec + 1.5);
  }
}
