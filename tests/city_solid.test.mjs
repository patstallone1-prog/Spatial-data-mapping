// The last pass over what is drawn: nothing passes through anything (docs/city/solid.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { SOLID, boxOf, boxesMeet, createSolid, nearestOpen } from "../docs/city/solid.mjs";

const DIMS = { sedan: [1.85, 1.5, 4.6], bus: [2.55, 3.2, 12] };
// A street along x at z in [-4, 4] (the roadway), pavements either side, a building beyond z > 8.
const roadAt = (x, z) => Math.abs(z) < 4;
const wallAt = (x, z) => z > 8;
const far = (list) => { let worst = Infinity; for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) worst = Math.min(worst, Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z)); return worst; };

test("two cars in one space: the one behind is held back, and let go at a car's pace", () => {
  const S = createSolid();
  const cars = () => [{ id: "a", model: "sedan", x: 0, z: 0, yaw: Math.PI / 2, moving: true }, { id: "b", model: "sedan", x: 3, z: 0, yaw: Math.PI / 2, moving: true }];
  // (yaw pi/2 faces -x: "a" is ahead of "b".)
  let v = cars();
  S.settle({ people: [], vehicles: v, dims: DIMS, roadAt, wallAt });
  assert.ok(!boxesMeet(boxOf(v[0], DIMS), boxOf(v[1], DIMS)));
  assert.equal(v[0].x, 0, "the one ahead is not moved");
  assert.ok(v[1].x > 3, "the one behind is held back");
  // The front car drives off: the held one closes up no faster than release_ms.
  const held = v[1].x - 3;
  v = [{ id: "a", model: "sedan", x: -40, z: 0, yaw: Math.PI / 2, moving: true }, { id: "b", model: "sedan", x: 3, z: 0, yaw: Math.PI / 2, moving: true }];
  S.settle({ people: [], vehicles: v, dims: DIMS, roadAt, wallAt, dt: 0.1 });
  assert.ok(Math.abs((v[1].x - 3) - (held - SOLID.release_ms * 0.1)) < 1e-6, `${v[1].x} from ${3 + held}`);
});

test("two cars parked in one spot: the later is set along the kerb, not on top", () => {
  const S = createSolid();
  const v = [{ id: "veh:1", model: "sedan", x: 10, z: 5, yaw: Math.PI / 2, parked: true }, { id: "veh:2", model: "sedan", x: 10, z: 5, yaw: Math.PI / 2, parked: true }, { id: "veh:3", model: "sedan", x: 10.1, z: 5, yaw: Math.PI / 2, parked: true }];
  S.settle({ people: [], vehicles: v, dims: DIMS, roadAt, wallAt });
  assert.ok(v.every((c) => !c.hidden), "never hidden");
  for (let i = 0; i < 3; i += 1) for (let j = i + 1; j < 3; j += 1) assert.ok(!boxesMeet(boxOf(v[i], DIMS), boxOf(v[j], DIMS)), `${i}~${j}`);
  assert.ok(v.every((c) => Math.abs(c.z - 5) < 1e-9), "along the kerb only");
});

test("nobody inside a car's body, a building, or another person", () => {
  const S = createSolid();
  const v = [{ id: "c", model: "sedan", x: 0, z: 6, yaw: Math.PI / 2, parked: true }];
  const people = [
    { id: "in-car", x: 0.3, z: 6.2, yaw: 0, moving: true },
    { id: "in-wall", x: 3, z: 9.5, yaw: 0, moving: true },
    ...Array.from({ length: 8 }, (_, i) => ({ id: `crowd${i}`, x: 20 + (i % 3) * 0.1, z: 6 + Math.floor(i / 3) * 0.1, yaw: 0, moving: false })),
  ];
  S.settle({ people, vehicles: v, dims: DIMS, roadAt, wallAt });
  const B = boxOf(v[0], DIMS, 0);
  for (const p of people) {
    const dx = p.x - B.x, dz = p.z - B.z, u = dx * B.fx + dz * B.fz, w = dx * B.fz - dz * B.fx;
    assert.ok(!(Math.abs(u) < B.hl && Math.abs(w) < B.hw), `${p.id} in the car`);
    assert.ok(!wallAt(p.x, p.z), `${p.id} in the wall`);
  }
  assert.ok(far(people.filter((p) => p.id.startsWith("crowd"))) >= SOLID.gap_m - 0.02, `crowd ${far(people)}`);
});

test("someone stood in the road walks to the pavement at a walk, and back onto their way when they go on", () => {
  const S = createSolid();
  const p = { id: "s", x: 5, z: 1, yaw: 0, moving: false };
  let steps = 0, most = 0, prev = { x: 5, z: 1 };
  for (let i = 0; i < 200; i += 1) {
    const e = { ...p };
    S.settle({ people: [e], vehicles: [], dims: DIMS, roadAt, wallAt, dt: 0.05 });
    most = Math.max(most, Math.hypot(e.x - prev.x, e.z - prev.z)); prev = { x: e.x, z: e.z };
    if (!roadAt(e.x, e.z)) { steps = i; break; }
  }
  assert.ok(steps > 0, "off the road");
  assert.ok(most <= SOLID.walk_off_ms * 0.05 + 1e-6, `no jump (${most})`);
});

test("a kept entry (the far tier, placed now and then) is not pushed twice", () => {
  const S = createSolid();
  const a = { id: "a", x: 0, z: 6, yaw: 0, moving: false }, b = { id: "b", x: 0.1, z: 6, yaw: 0, moving: false };
  S.settle({ people: [a, b], vehicles: [], dims: DIMS, roadAt, wallAt });
  const once = { a: a.x, b: b.x };
  S.settle({ people: [a, b], vehicles: [], dims: DIMS, roadAt, wallAt });
  assert.ok(Math.abs(a.x - once.a) < 1e-9 && Math.abs(b.x - once.b) < 1e-9);
});

test("the look-ahead has the later of two walkers about to meet wait, never in the road", () => {
  const S = createSolid(), waited = [];
  const a = { id: "a", x: 0, z: 6, yaw: Math.PI / 2, moving: true, speed: 1.3, walk: { key: "a" } };    // going -x
  const b = { id: "b", x: -2.2, z: 6, yaw: -Math.PI / 2, moving: true, speed: 1.3, walk: { key: "b" } }; // coming +x
  S.settle({ people: [a, b], vehicles: [], dims: DIMS, roadAt, wallAt, hold: (p) => waited.push(p.id) });
  assert.equal(waited.length, 1);
  const c = { id: "c", x: 0, z: 1, yaw: Math.PI / 2, moving: true, speed: 1.3, walk: { key: "c" } }, d = { id: "d", x: -2.2, z: 1, yaw: -Math.PI / 2, moving: true, speed: 1.3, walk: { key: "d" } };
  waited.length = 0;
  S.settle({ people: [c, d], vehicles: [], dims: DIMS, roadAt, wallAt, hold: (p) => waited.push(p.id) });
  assert.equal(waited.length, 0, "nobody waits in the road");
});

test("open ground is found nearest first", () => {
  const s = nearestOpen(0, 9, (x, z) => z <= 8);
  assert.ok(s && s.z <= 8 && Math.hypot(s.x, s.z - 9) <= 1.21);
});

test("your own car and you are never the ones moved", () => {
  const S = createSolid();
  const mine = { id: "zz-mine", model: "sedan", x: 0, z: 0, yaw: Math.PI / 2, moving: true, fixed: true };
  const theirs = { id: "aa", model: "sedan", x: 1, z: 0, yaw: Math.PI / 2, moving: false };
  const me = { id: "me", x: 30, z: 6, yaw: 0, moving: false, fixed: true }, them = { id: "p", x: 30.1, z: 6, yaw: 0, moving: false };
  S.settle({ people: [me, them], vehicles: [mine, theirs], dims: DIMS, roadAt, wallAt });
  assert.deepEqual([mine.x, mine.z, me.x, me.z], [0, 0, 30, 6]);
  assert.ok(!boxesMeet(boxOf(mine, DIMS), boxOf(theirs, DIMS)));
  assert.ok(Math.hypot(them.x - 30, them.z - 6) >= SOLID.gap_m - 1e-9);
});

test("a queue of cars stopped on one spot is laid out one behind another, none touching", () => {
  const S = createSolid();
  const v = Array.from({ length: 5 }, (_, i) => ({ id: `veh:visitor:${[12901, 13683, 3515, 77, 9][i]}`, model: "sedan", x: -1521.48, z: -265.59, yaw: 1.73, moving: false }));
  S.settle({ people: [], vehicles: v, dims: DIMS });
  for (let i = 0; i < v.length; i += 1) for (let j = i + 1; j < v.length; j += 1) assert.ok(!boxesMeet(boxOf(v[i], DIMS, 0.08), boxOf(v[j], DIMS, 0.08)), `${i}~${j}`);
});

test("a car held back on a bend is held back round the bend, not straight off it", () => {
  const S = createSolid(), R = 20;
  // A quarter circle of radius R about (0, 0): d metres along it from (R, 0).
  const at = (d) => { const a = d / R; return { x: R * Math.cos(a), z: -R * Math.sin(a), yaw: Math.atan2(Math.sin(a), Math.cos(a)) + Math.PI }; };
  const behind = (v, m) => at(Math.max(0, v.routeD - m));
  const front = { id: "a", model: "sedan", ...at(20), moving: false, routeD: 20 };
  const back = { id: "b", model: "sedan", ...at(18), moving: true, routeD: 18 };
  S.settle({ people: [], vehicles: [front, back], dims: DIMS, behind });
  assert.ok(!boxesMeet(boxOf(front, DIMS, 0.08), boxOf(back, DIMS, 0.08)));
  assert.ok(Math.abs(Math.hypot(back.x, back.z) - R) < 1e-6, `on the bend (${Math.hypot(back.x, back.z).toFixed(2)} from its middle)`);
});

test("the traffic record (docs/117): no overlaps after, bicycles counted, as the audit compares it", async () => {
  const { readFileSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const dir = new URL("../docs/traffic-audits/", import.meta.url);
  const result = (f) => JSON.parse(readFileSync(new URL(f, dir))).steps.filter((s) => s.value && typeof s.value === "object").at(-1).value;
  const before = result("2026-12-10-before.json"), after = result("2026-12-10-after.json");
  assert.equal(before.fixes1210, false); assert.equal(after.fixes1210, true);
  assert.ok(after.peopleAsDrawn && after.maxIn.bikes > 0, "bicycles were in the test");
  for (const k of ["car_car", "car_ped", "bike_bike", "bike_ped", "ped_ped"]) assert.ok(!after.episodes[k], `${k} after`);
  const table = execFileSync("python3", [new URL("../tools/dev/traffic/compare.py", import.meta.url).pathname,
    new URL("2026-12-10-before.json", dir).pathname, new URL("2026-12-10-after.json", dir).pathname], { encoding: "utf8" });
  assert.match(table, /ped_ped\s+79 \/ 92 \/ 460\s+0 \/ 0 \/ 0/);
});

test("a car under way over the kerb is set back on the road sideways, the least it takes, and let go after", () => {
  const S = createSolid();
  // A road 8 m wide along z (|x| < 4); a car facing -z with its middle at x = 3.5 is 0.5 m over.
  const roadAt = (x) => Math.abs(x) < 4;
  const car = { id: "c", model: "sedan", x: 3.5, z: 0, yaw: 0, moving: true };
  S.settle({ people: [], vehicles: [car], dims: DIMS, roadAt });
  const hw = boxOf(car, DIMS).hw - SOLID.road_inset_m;
  assert.ok(car.x + hw < 4 && car.x + hw > 3.5, `on the road by the least (${car.x.toFixed(2)})`);
  assert.ok(Math.abs(car.z) < 1e-9, "never moved along its way");
  // Next frame its day has it back in the middle: the shift goes.
  const back = { id: "c", model: "sedan", x: 0, z: 0, yaw: 0, moving: true };
  S.settle({ people: [], vehicles: [back], dims: DIMS, roadAt, dt: 5 });
  assert.equal(back.x, 0);
});

test("a car pulling out of its own spot is left to it, and none is set sideways into another", () => {
  const S = createSolid(), roadAt = (x) => Math.abs(x) < 4;
  const leaving = { id: "g", model: "sedan", x: 5, z: 0, yaw: 0, moving: true, ends: 3 };
  S.settle({ people: [], vehicles: [leaving], dims: DIMS, roadAt });
  assert.equal(leaving.x, 5);
  const over = { id: "o", model: "sedan", x: 3.5, z: 0, yaw: 0, moving: true }, beside = { id: "b", model: "sedan", x: 1.2, z: 0, yaw: 0, moving: true };
  S.settle({ people: [], vehicles: [over, beside], dims: DIMS, roadAt });
  assert.ok(!boxesMeet(boxOf(over, DIMS), boxOf(beside, DIMS)), "not into the car beside it");
});

test("a car's sideways shift onto the road is not kept into a car that has come up beside it", () => {
  const S = createSolid(), roadAt = (x) => Math.abs(x) < 4;
  const over = () => ({ id: "o", model: "sedan", x: 3.5, z: 0, yaw: 0, moving: true });
  const a = over();
  S.settle({ people: [], vehicles: [a], dims: DIMS, roadAt });
  assert.ok(a.x < 3.5);
  // Next frame a car stands where the shift would put it again.
  const b = over(), beside = { id: "b", model: "sedan", x: 1.1, z: 0, yaw: 0, moving: false };
  S.settle({ people: [], vehicles: [b, beside], dims: DIMS, roadAt });
  assert.ok(!boxesMeet(boxOf(b, DIMS), boxOf(beside, DIMS)), `apart (${b.x.toFixed(2)} and ${beside.x.toFixed(2)})`);
});

test("one at the very start of its way has no room behind it: it is not made later and later for that", () => {
  // (Held back twelve metres a round, eight rounds a frame: it stood there for minutes after the way was clear, 2026-12-25.)
  const solid = createSolid(), way = (d) => ({ x: 0, z: -Math.max(0, d), yaw: 0 }); let calls = 0;
  const run = (d, there) => { const v = { id: "b", model: "sedan", ...way(d), d, moving: true, speed: 8 }, o = { id: "a", model: "sedan", x: 0, z: -1, yaw: 0, moving: false, speed: 0, fixed: true };
    solid.settle({ people: [], vehicles: there ? [v, o] : [v], dims: DIMS, dt: 0.1, behind: (q, m) => { calls += 1; return way(q.d - m); } }); return v; };
  for (let k = 0; k < 100; k += 1) run(0.5, true);
  assert.ok(calls < 3000, `${calls} looks along its way in a hundred frames`);
  let v = null; for (let k = 1; k <= 20; k += 1) v = run(0.5 + k * 0.8, false);
  assert.ok(Math.abs(v.z + 16.5) < 1, `two seconds after the other has gone it is where its day has it: ${v.z.toFixed(1)}`);
});
