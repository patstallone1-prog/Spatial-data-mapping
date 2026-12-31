// Which vehicles Unreal is told of when there are more than it draws (server/live/told.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";

import { PARKED_BY_YOU_M, tell } from "../server/live/told.mjs";

const AT = { x: 100, z: -50 };
//: ``n`` vehicles from ``m0`` to ``m1`` metres off, all round.
const ring = (id, n, m0, m1, parked) => Array.from({ length: n }, (_, i) => { const m = m0 + ((m1 - m0) * i) / Math.max(1, n - 1), a = i * 2.4; return { id: `${id}${i}`, x: AT.x + Math.cos(a) * m, z: AT.z + Math.sin(a) * m, parked }; });
const off = (v) => Math.hypot(v.x - AT.x, v.z - AT.z);

test("a busy night's traffic leaves the cars parked in your street where they are", () => {
  const stood = ring("p", 60, 5, 150, true), goes = ring("m", 200, 20, 1300, false), t = tell([...goes, ...stood], AT, 140);
  assert.equal(t.list.length, 140);
  assert.equal(t.list.filter((v) => v.parked).length, 60, "all sixty");
  assert.equal(t.list.filter((v) => !v.parked).length, 80, "and the traffic has what they leave");
  const told = new Set(t.list.map((v) => v.id)), nearest = Math.min(...goes.filter((v) => !told.has(v.id)).map(off));
  assert.ok(Math.abs(t.to - nearest) < 1e-6, "as far as the traffic is told of whole");
  for (let i = 1; i < t.list.length; i += 1) assert.ok(off(t.list[i]) >= off(t.list[i - 1]) - 1e-9, "the nearest first");
});

test("each kind has half, and what one does not need goes to the other", () => {
  const both = tell([...ring("p", 300, 45, 200, true), ...ring("m", 300, 10, 900, false)], AT, 140);
  assert.equal(both.list.filter((v) => v.parked).length, 70);
  assert.equal(tell([...ring("p", 300, 45, 200, true), ...ring("m", 10, 10, 900, false)], AT, 140).list.filter((v) => v.parked).length, 130);
  assert.equal(tell([...ring("p", 300, 45, 200, true), ...ring("m", 10, 10, 900, false)], AT, 140).to, Infinity, "the whole traffic is told of");
  const lot = tell([...ring("p", 90, 3, PARKED_BY_YOU_M, true), ...ring("m", 300, 10, 900, false)], AT, 140);
  assert.equal(lot.list.filter((v) => v.parked).length, 90, "a full car park round you stays full");
  const few = tell([...ring("p", 20, 3, 100, true), ...ring("m", 20, 10, 900, false)], AT, 140);
  assert.equal(few.list.length, 40); assert.equal(few.to, Infinity);
});

test("a car that pulls out or parks stays in sight, once; those at the edge do not come and go", () => {
  const cars = [...ring("p", 120, 5, 150, true), ...ring("m", 200, 20, 1300, false)];
  let t = tell(cars, AT, 140);
  const told = t.list.filter((v) => v.parked), last = told.at(-1), first = told[0];
  for (const v of [last, first]) for (const parked of [false, true]) {
    const now = cars.map((q) => (q.id === v.id ? { ...q, parked } : q)); t = tell(now, AT, 140, t.ids);
    assert.equal(t.list.filter((q) => q.id === v.id).length, 1, `${v.id}, parked ${parked}`);
    assert.equal(new Set(t.list.map((q) => q.id)).size, t.list.length, "nobody twice");
  }
  // You sway a metre to and fro: the same ones are told of.
  let changes = 0, before = t.ids;
  for (let i = 0; i < 20; i += 1) { const u = tell(cars, { x: AT.x + (i % 2), z: AT.z }, 140, before); for (const id of u.ids) changes += !before.has(id); before = u.ids; }
  assert.ok(changes <= 2, `${changes} came anew`);
});

test("what is yours is told of however far off it stands", () => {
  const mine = { id: "own", x: AT.x + 900, z: AT.z, parked: true };
  const t = tell([mine, ...ring("p", 200, 5, 200, true), ...ring("m", 200, 5, 800, false)], AT, 140, null, new Set(["own"]));
  assert.equal(t.list.length, 140); assert.ok(t.list.some((v) => v.id === "own"));
});
