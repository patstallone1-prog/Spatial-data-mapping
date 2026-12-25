// A bus and a car nose to nose for good (server/live/knots.mjs, docs/172).
import assert from "node:assert/strict";
import { test } from "node:test";
import { KNOT, Knots, behindOf } from "../server/live/knots.mjs";

//: A bus going south at z -12; a queue facing it from z 0 on, ``gap`` metres apart; ``wall``: something behind the last that will not move.
function street({ queue = 2, gap = 1.5, wall = null, speed = 0 } = {}) {
  const cars = Array.from({ length: queue }, (_, i) => ({ id: `c${i}`, x: 0, z: i * (4.5 + gap), yaw: 0, speed, length: 4.5, back: 0 })), bus = { id: "bus", x: 0, z: -12, yaw: Math.PI, speed: 0 }; if (wall !== null) cars.push({ id: "wall", x: 0, z: cars.at(-1).z + 4.5 + wall, yaw: Math.PI / 2, speed: 0, length: 4.5, back: 0 });
  const D = { giveWay(id, m, until) { const c = cars.find((q) => q.id === id); if (id === "wall") return false; c.till = until; if (m > 0 && !(c.back > 0)) c.back = m; return true; }, letGo(id) { const c = cars.find((q) => q.id === id); c.till = 0; c.back = 0; } }, K = new Knots(D); let t = 0;
  const run = (s, each = () => {}) => { for (let k = 0; k < s * 10; k += 1) { t += 0.1; for (const c of cars) if (c.back > 0) { const b = behindOf(c, cars); if (b.gap > 0.4) { c.z += 0.1; c.back -= 0.1; } else c.back = 0; } K.step(0.1, t, bus, cars[0], cars); each(t); } };
  return { cars, bus, K, run };
}
test("fifteen seconds, and the queue backs up from its end, six metres, and waits; then it is let go", () => {
  const s = street(); s.run(14); assert.equal(s.cars[0].z, 0); assert.equal(s.K.count.knots, 0); s.run(22);
  assert.ok(s.cars[0].z > 5.5 && s.cars[0].z < 6.6, `${s.cars[0].z}`); assert.ok(s.cars[1].z - s.cars[0].z > 4.5, "none into the one behind"); assert.deepEqual(s.K.count, { knots: 1, backed: 1, through: 0 }); assert.ok(s.cars[0].till > 30);
  s.bus.speed = 3; s.bus.z = 4; s.run(0.2); assert.equal(s.K.on.size, 0); assert.equal(s.cars[0].till, 0);
});
test("no room behind: at forty seconds that one car is let through, only that one, and only till they are apart", () => {
  const s = street({ queue: 1, wall: 0.8 }); s.run(39); assert.equal(s.K.lets("bus", "c0"), false); s.run(2); assert.equal(s.K.lets("bus", "c0"), true); assert.equal(s.K.lets("bus", "wall"), false); assert.equal(s.K.count.through, 1);
  s.bus.z = 4; s.run(0.2); assert.equal(s.K.lets("bus", "c0"), false);
});
test("a light's wait, a car going the same way or one that moves is no knot", () => {
  const a = street(); a.run(12); a.cars[0].speed = 2; a.run(0.2); a.cars[0].speed = 0; a.run(12); assert.equal(a.K.count.knots, 0);
  const b = street(); b.cars[0].yaw = Math.PI; b.run(60); assert.equal(b.K.count.knots, 0); const m = street({ speed: 1 }); m.run(60); assert.equal(m.K.count.knots, 0);
});
