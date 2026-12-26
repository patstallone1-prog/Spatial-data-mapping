// A junction's box is not stood in (docs/172, 2026-12-25): nobody goes in without room for its whole length beyond it,
// behind those already in for the same way out.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Drivers } from "../docs/city/fleet.mjs";
import { Streets, alongRoute } from "../docs/city/people.mjs";

const dt = 0.1, S = () => new Streets([0, 1, 2, 3].flatMap((k) => [
  { kind: "street", pts: [0, 100, 200, 300].map((v) => [v, k * 100]), lanes: 2, oneway: 0, id: `h${k}`, highway: "residential", road_m: 12 },
  { kind: "street", pts: [0, 100, 200, 300].map((v) => [k * 100, v]), lanes: 2, oneway: 0, id: `v${k}`, highway: "residential", road_m: 12 }]));
const way = (s, a, b) => s.route(s.nearest(...a, "drive", 30), s.nearest(...b, "drive", 30), "drive");
const at = (route, x, z) => { let best = 0, bd = Infinity; for (let d = 0; d < route.length; d += 0.25) { const q = alongRoute(route, d), m = Math.hypot(q.x - x, q.z - z); if (m < bd) { bd = m; best = d; } } return best; };
const car = (id, route, d, more = {}) => ({ id, key: `${id}:1`, route, sched: () => d, unsched: () => 1e9, limit: 11, cruise: 11, length: 4.6, width: 1.85, ...more });

test("two come to a crossing for the same way out, where one has room: the second waits at its line, not in the box", () => {
  const s = S(), east = way(s, [0, 100], [300, 100]), J = 100, worst = [];
  // (One stands for good past the crossing's far side: room there for one car and no more. Both have had their stop.)
  for (const room of [9, 11, 13, 15]) for (const gap of [7, 9, 12]) {
    const D = new Drivers(s), stood = car("x", east, at(east, J + 6 + room, 100), { limit: 0.001, cruise: 0.001 }), a = car("a", east, at(east, J - 30, 100)), b = car("b", east, at(east, J - 30 - gap, 100));
    let inBox = 0; for (let t = 0; t < 40; t += dt) { D.step(dt, t, [stood, a, b], []); for (const id of ["a", "b"]) D.stateOf(id).stopped = { has: () => true, add() {}, delete() {}, clear() {} }; const q = D.stateOf("b"), p = alongRoute(east, q.d); if (q.v < 0.3 && Math.abs(p.x - J) < 6) inBox += dt; }
    worst.push([room, gap, Math.round(inBox)]);
  }
  assert.ok(worst.every((w) => w[2] < 1), `stood in the box (room, gap, seconds): ${JSON.stringify(worst.filter((w) => w[2] >= 1))}`);
});
