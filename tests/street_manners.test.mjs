// What you do to people that they say something about (docs/179): each thing is noticed once, by the one it was
// done to, and nobody speaks up when you have done nothing.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { createManners } from "../docs/city/street-manners.mjs";

const you = (more = {}) => ({ x: 0, z: 0, yaw: 0, speed: 0, on: "foot", onWalk: true, ...more });   // (facing -z)
const someone = (more = {}) => ({ id: "a", x: 0, z: -2, yaw: Math.PI, moving: false, speed: 0, ...more });   // (facing you)
//: ``s(t)`` run for so many seconds, ten steps a second: what was said, and when.
function run(seconds, s, M = createManners(), from = 0) {
  const out = [];
  for (let t = from; t < from + seconds; t += 0.1) for (const e of M.step({ people: [], vehicles: [], ...s(t), t })) out.push([e.kind, e.who.id, Math.round(t * 10) / 10]);
  return out;
}
const kinds = (list) => list.map(([k]) => k);

test("nobody speaks to you for walking past or standing about", () => {
  assert.deepEqual(run(60, (t) => ({ you: you({ x: 1.6, z: 30 - 1.3 * t, speed: 1.3 }), people: [someone(), someone({ id: "b", x: -3, z: -9 })] })), []);
  assert.deepEqual(run(60, () => ({ you: you(), people: [someone({ x: 5, z: 4 })] })), []);
});

test("walked into, and again", () => {
  const M = createManners(), at = (t) => ({ you: you({ z: 1.5 - 1.5 * (t % 40), speed: 1.5 }), people: [someone({ z: 0, x: 0.2 })] });
  assert.deepEqual(kinds(run(3, at, M)), ["bump"]);
  assert.deepEqual(kinds(run(3, at, M, 40)), ["bump_again"]);
});

test("stood in the way, stared at, crowded, followed, run past", () => {
  const walking = (t) => someone({ z: -1.2, moving: true, speed: 1.2 });
  assert.deepEqual(kinds(run(3, (t) => ({ you: you(), people: [walking(t)] }))), ["block"]);
  assert.deepEqual(kinds(run(8, () => ({ you: you(), people: [someone({ z: -4 })] }))), ["stare"]);
  assert.deepEqual(kinds(run(5, () => ({ you: you(), people: [someone({ z: -0.75 })] }))), ["too_close"]);
  assert.deepEqual(kinds(run(20, (t) => ({ you: you({ z: -1.3 * t, speed: 1.3 }), people: [someone({ z: -1.3 * t - 4, yaw: 0, moving: true, speed: 1.3 })] }))), ["follow"]);
  assert.deepEqual(kinds(run(3, (t) => ({ you: you({ x: 1, z: 6 - 5 * t, speed: 5 }), people: [someone({ z: 0 })] }))), ["run_past"]);
});

test("at the wheel: a near miss, a soaking, on the sidewalk, stopped in the lane; and stood before a car", () => {
  const past = (x, more = {}) => run(4, (t) => ({ you: you({ on: "car", onWalk: false, x, z: 20 - 9 * t, speed: 9 }), people: [someone({ z: 0 })], ...more }));
  assert.deepEqual(kinds(past(1.7)), ["near_miss"]);
  assert.deepEqual(past(3.2), []);
  assert.deepEqual(kinds(past(3.2, { rain: true })), ["splash"]);
  assert.deepEqual(kinds(run(1, (t) => ({ you: you({ on: "car", z: 8 - 5 * t, speed: 5 }), people: [someone({ x: 3, z: -1 })] }))), ["sidewalk_car"]);
  const car = { id: "v", x: 0, z: 7, yaw: 0, speed: 0 };
  assert.deepEqual(kinds(run(9, () => ({ you: you({ on: "car", onWalk: false }), vehicles: [car] }))), ["car_block"]);
  assert.deepEqual(kinds(run(4, () => ({ you: you({ onWalk: false }), vehicles: [{ ...car, z: 5 }] }))), ["block_car"]);
  assert.deepEqual(run(9, () => ({ you: you({ on: "car", onWalk: false }), vehicles: [{ ...car, parked: true }] })), []);
});

test("a gun, a shot and after it; a thing done at once is said by the nearest", () => {
  assert.deepEqual(kinds(run(2, () => ({ you: you({ armed: "gun" }), people: [someone({ z: -5 })] }))), ["gun_out"]);
  assert.deepEqual(kinds(run(2, () => ({ you: you({ armed: "weapon" }), people: [someone({ z: -5 })] }))), ["weapon_out"]);
  const M = createManners(); M.did("shot", { x: 0, z: 0 });
  assert.deepEqual(run(14, () => ({ you: you({ x: 1.4 }), people: [someone({ z: -7, x: 3 }), someone({ id: "b", z: -8, x: 5, yaw: 0 })] }), M).map(([k]) => k), ["shot", "after_shot"]);
  for (const [did, said] of [["glass", "window"], ["crash", "crash"], ["fight", "fight"], ["drop", "litter"], ["fall", "fall"], ["honk", "honk"], ["swing", "fist"]]) {
    const N = createManners(); N.did(did, { x: 0, z: 0 });
    assert.deepEqual(kinds(run(1, () => ({ you: you(), people: [someone({ z: -2 })] }), N)), [said], did);
  }
  const P = createManners(); P.did("punch", { id: "b", x: 0, z: 0 });
  assert.deepEqual(run(1, () => ({ you: you({ x: 5 }), people: [someone(), someone({ id: "b", z: -3 })] }), P).map((q) => q.slice(0, 2)), [["punched", "b"]]);
});

test("not over a talk you are having, and not twice by the same one", () => {
  assert.deepEqual(run(20, () => ({ you: you({ busy: true, armed: "gun" }), people: [someone({ z: -4 })] })), []);
  const said = run(39, () => ({ you: you(), people: [someone({ z: -4 })] }));
  assert.equal(said.length, 1);
});

test("everything that can be noticed has words to be said in passing", () => {
  const src = fs.readFileSync(new URL("../docs/city/street-manners.mjs", import.meta.url), "utf8");
  const script = JSON.parse(fs.readFileSync(new URL("../docs/city/npc-script.json", import.meta.url)));
  for (const [, kind] of src.matchAll(/say\((?:[^"()]*\? )?"([a-z_]+)"/g)) assert.ok(script.short[kind]?.length >= 4, kind);
});

test("nobody stands mute at a crash or a shot, however lately somebody spoke", () => {
  const people = ["a", "b", "c", "d"].map((id, i) => someone({ id, x: 2 + i, z: -2 }));
  for (const danger of ["crash", "shot"]) {
    const M = createManners(), out = [];
    for (let t = 0; t < 6; t += 0.1) {
      if (Math.abs(t - 1) < 0.05) M.did("drop", { x: 0, z: 0 });
      if (Math.abs(t - 3) < 0.05) M.did(danger, { x: 0, z: 0 });
      out.push(...M.step({ you: you(), people, vehicles: [], t }).map((e) => e.kind));
    }
    assert.deepEqual(out.slice(0, 2), ["litter", danger]);
  }
});

test("run past them and then swing, shove or hit: they cry out, though they spoke a moment ago", () => {
  for (const [done, want] of [["swing", "fist"], ["shove", "shove"], ["punch", "punched"], ["crash", "crash"]]) {
    const M = createManners(), out = [];
    for (let t = 0; t < 6; t += 0.05) {
      const by = t > 1 && t < 1.2;
      if (Math.abs(t - 1.6) < 0.026) M.did(done, { id: done === "crash" ? null : "a", x: 0, z: 0 });
      out.push(...M.step({ t, you: you({ x: t < 1 ? 60 : 0.9, speed: by ? 6 : 0 }), people: [someone({ x: 0, z: 0, yaw: 0 })], vehicles: [] }).map((e) => e.kind));
    }
    assert.deepEqual(out.slice(0, 2), ["run_past", want]);
  }
});
