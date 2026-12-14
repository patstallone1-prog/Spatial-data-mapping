// Standing on things as the page drives it (stand-play.mjs with climb-play.mjs, the bodies' law
// and the real ring), on a stand-in page of real three.js furniture: a jump made walking beside a
// bench lands on it by the legs' own jump; its top is walked about on and walked off; a box with
// high sides is fallen into, not stood on across its rim; a thing too high is caught and climbed;
// a cushion gives; a stool goes from under a running landing; a loaded bookcase holds a climber
// and an empty one comes over.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { createClimbPlay } from "../docs/city/climb-play.mjs";
import { createStandPlay } from "../docs/city/stand-play.mjs";
import { createMechanics } from "../docs/city/mechanics.mjs";
import { createCollisions } from "../docs/city/mechanics-collide.mjs";
import { createWork } from "../docs/city/mechanics-work.mjs";
import { createBodies } from "../docs/city/bodies.mjs";
import { createPhysicsRing, loadRapier } from "../docs/city/physics-ring.mjs";
import { jumpOf } from "../docs/city/handling.mjs";
import { STAND } from "../docs/city/stand-on.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const catalogue = read("../docs/object-catalogue.json"), CAT = JSON.parse(catalogue), RULES = JSON.parse(read("../docs/city/rules.json"));
globalThis.fetch = async () => ({ json: async () => JSON.parse(catalogue) });
const M = createMechanics(CAT), LAW = createBodies(M, createCollisions(M, CAT), CAT, RULES, createWork(M));
const RAPIER = await loadRapier(new URL("../docs/vendor/rapier3d-compat-0.14.0.mjs", import.meta.url).href);
const LEGS = jumpOf(RULES, RULES.vitals.start.strength, 0);

const slab = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial()); m.position.set(x, y + h / 2, z); return m; };
//: A piece of furniture: a holder named for its role with its drawn parts under it.
function furnishing(role, size, x, z, build, extra = {}) {
  const o = new THREE.Group(); o.userData = { surface: `furnishing:${role}`, size_m: size, ...extra };
  for (const m of build(size)) o.add(m);
  o.position.set(x, 0, z);
  return o;
}
const solid = ([w, h, d]) => [slab(w, h, d, 0, 0, 0)];
const table = ([w, h, d]) => [slab(w, 0.04, d, 0, h - 0.04, 0), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => slab(0.05, h - 0.04, 0.05, a * (w / 2 - 0.05), 0, b * (d / 2 - 0.05)))];
const openBox = ([w, h, d]) => [slab(w, 0.05, d, 0, 0, 0), slab(0.04, h, d, -w / 2 + 0.02, 0, 0), slab(0.04, h, d, w / 2 - 0.02, 0, 0), slab(w, h, 0.04, 0, 0, -d / 2 + 0.02), slab(w, h, 0.04, 0, 0, d / 2 - 0.02)];

//: A page with ``holders`` in it and the walker at (0, 0, 0) facing +z.
function page(holders) {
  const standY = 0.1, avatar = new THREE.Group(), scene = new THREE.Group();
  avatar.position.set(0, standY, 0); avatar.rotation.y = 0;
  for (const o of holders) scene.add(o);
  scene.updateMatrixWorld(true);
  const gathered = () => holders.filter((o) => o.parent).map((o) => { const s = o.userData.size_m, b = [-s[0] / 2, 0, -s[2] / 2, s[0] / 2, s[1], s[2] / 2]; o.userData.box = b; return { c: { o, a: { id: "interior.furniture", collision: {} }, surface: o.userData.surface, holder: b, solid: true }, i: -1, d: 0, low: o.position.y, high: o.position.y + s[1], ax: o.position.x, az: o.position.z }; });
  const notes = [];
  const ctx = {
    avatar, standY, catalogueUrl: "catalogue",
    objects: () => ({ blocked: () => null, gathered }),
    groundAt: () => 0,
    placeAvatar(x, y, z, yaw = null) { avatar.position.set(x, y + standY, z); if (yaw !== null) avatar.rotation.y = yaw; },
    moveAvatarTo(x, z) { avatar.position.set(x, standY, z); },
    moveWalker(dx, dz) { avatar.position.x += dx; avatar.position.z += dz; },
    animateWalk() {},
  };
  let ring = null;
  const stand = createStandPlay({ THREE, ctx, notify: (t) => notes.push(t), law: () => LAW, climber: () => ({ kg: 75 }),
    ring: () => (ring ||= createPhysicsRing(RAPIER, THREE, { ground: () => 0, solids: () => holders.filter((o) => o.userData.surface !== "furnishing:fixed").map((o) => ({ key: o.uuid, x: o.position.x, z: o.position.z, movable: { object: o, box: o.userData.box, kg: LAW.body(o.userData.surface, { size_m: o.userData.size_m }).kg, parts: stand.partsFor(o) } })) })) });
  const play = createClimbPlay({ THREE, ctx, notify: (t) => notes.push(t), legs: () => LEGS, climber: () => ({ strength: 20 }), stand });
  const feet = () => avatar.position.y - standY;
  //: Frames on: the page's own order (the climb or the flight has the body; the ring steps after).
  const frames = (seconds, keys = [], until = () => false) => {
    const held = new Set(keys); let top = -Infinity;
    for (let i = 0; i < seconds * 60; i += 1) {
      if (play.climbing) play.stepClimb(1 / 60, held); else if (play.airborne) play.stepAir(1 / 60, held);
      ring?.step(1 / 60); stand.tick(1 / 60);
      top = Math.max(top, feet());
      if (until()) break;
    }
    return top;
  };
  //: Walking the way faced at ``speed`` (the page tells the climb its pace), then Space.
  const jumpWalking = (speed = 1.5) => { play.noteSpeed(speed / 60, 1 / 60); play.noteSpeed(speed / 60, 1 / 60); for (let i = 0; i < 20; i += 1) play.noteSpeed(speed / 60, 1 / 60); return play.jumpKey(); };
  return { play, stand, ctx, avatar, notes, feet, frames, jumpWalking, ring: () => ring };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const tilt = (o) => (new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion).angleTo(new THREE.Vector3(0, 1, 0)) * 180) / Math.PI;

test("jumping while walking beside a bench: onto it by the legs' own jump, about on it, and off it to the ground", async () => {
  const bench = furnishing("bench", [1.4, 0.45, 0.4], 0, 0.75, solid, { fixed: true });   // (bolted down, as a street's is)
  const p = page([bench]); await settle();
  assert.ok(p.jumpWalking(1.5));
  assert.ok(p.play.airborne, "in the air");
  const apex = p.frames(2, [], () => !p.play.airborne);
  assert.equal(p.play.mode, "stand", p.notes.at(-1));
  assert.ok(apex <= LEGS.height + STAND.lock_add_m + 0.45 + 1e-6, "never above the top it lands on");
  // The body's own rise in the air (before the knees straighten on the top) stays the legs' jump.
  assert.ok(p.stand.state.crouch > 0.02, "landed with the knees up");
  p.frames(1.5);
  assert.ok(Math.abs(p.feet() - 0.45) < 0.01, `stood up on it at ${p.feet().toFixed(3)}`);
  assert.equal(p.stand.state.mode, "still", "a bench held down needs no solving");
  assert.equal(p.ring(), null, "the ring was never asked for");
  // Walked along it (turned to face along it first), then off its end: a fall to the ground.
  p.frames(0.66, ["ArrowLeft"]);
  const z0 = p.avatar.position.z;
  p.frames(0.3, ["ArrowUp"]);
  assert.ok(Math.abs(p.feet() - 0.45) < 0.01 && p.play.mode === "stand" && Math.abs(p.avatar.position.z - z0) < 0.2, "walked about on its top");
  let fell = false;
  p.frames(3, ["ArrowUp"], () => { fell = fell || p.play.airborne; return fell && !p.play.busy; });
  assert.ok(fell, "off its end it is a fall");
  assert.equal(p.play.mode, null);
  assert.ok(Math.abs(p.feet()) < 1e-6 && Math.abs(p.avatar.position.x) > 0.7, `on the ground beyond its end (x ${p.avatar.position.x.toFixed(2)})`);
});

test("the lock keeps the jump the legs' own: the body never rises more than their apex and 8 cm", async () => {
  const bench = furnishing("bench", [1.4, 0.7, 0.6], 0, 0.9, solid);
  const p = page([bench]); await settle();
  p.jumpWalking(1.8);
  let rise = 0, landedAt = null;
  p.frames(2, [], () => { if (p.play.airborne) rise = Math.max(rise, p.feet()); else landedAt ??= p.feet(); return !p.play.airborne; });
  assert.equal(p.play.mode, "stand");
  assert.ok(rise <= LEGS.height + STAND.lock_add_m + 0.01, `rose ${rise.toFixed(3)} of ${LEGS.height.toFixed(3)} + ${STAND.lock_add_m}`);
  assert.ok(0.7 - landedAt > 0.2 && 0.7 - landedAt <= STAND.tuck_m + 0.03, "the rest is the knees");
});

test("a box with high sides and a low inside: you land on its floor, held in by its sides, never on a lid", async () => {
  const box = furnishing("fixed", [1.2, 0.5, 1.2], 0, 1.0, openBox, { fixed: true });
  const p = page([box]); await settle();
  p.jumpWalking(2);
  p.frames(2, [], () => !p.play.airborne);
  assert.equal(p.play.mode, "stand", p.notes.at(-1));
  p.frames(1);
  assert.ok(Math.abs(p.feet() - 0.05) < 0.01, `on its floor at ${p.feet().toFixed(3)}, not its rim at 0.5`);
  // Walked at its far side: held in.
  p.frames(3, ["ArrowUp"]);
  assert.equal(p.play.mode, "stand");
  assert.ok(p.avatar.position.z < 1.6 && Math.abs(p.feet() - 0.05) < 0.01, `still inside (z ${p.avatar.position.z.toFixed(2)})`);
  // Dropped in from above the middle: the same floor.
  const q = page([furnishing("fixed", [1.2, 0.9, 1.2], 0, 0, openBox, { fixed: true })]); await settle();
  q.ctx.placeAvatar(0, 1.5, 0, 0);
  q.play.jumpKey();   // (a plain jump from mid-air stands in for a drop)
  q.frames(3, [], () => !q.play.airborne);
  assert.equal(q.play.mode, "stand");
  assert.ok(Math.abs(q.feet() - 0.05) < 0.01, `fell in to ${q.feet().toFixed(3)}`);
});

test("too high for a jump: the edge is caught, climbed with the climbing's moves, and stood up on", async () => {
  const cabinet = furnishing("fixed", [1.2, 1.4, 0.8], 0, 1.05, solid, { fixed: true });
  const p = page([cabinet]); await settle();
  assert.ok(p.jumpWalking(1.5));
  assert.equal(p.play.mode, "climb", p.notes.at(-1));
  assert.ok(p.notes.some((t) => t.startsWith("Caught")));
  p.frames(20, ["ArrowUp"], () => p.play.mode === "stand");
  assert.equal(p.play.mode, "stand", p.notes.slice(-2).join(" / "));
  p.frames(0.5);
  assert.ok(Math.abs(p.feet() - 1.4) < 0.02 && p.avatar.position.z > 0.65, `on its top (${p.feet().toFixed(2)})`);
  // Higher than the jump and the arms reach: nothing (a plain jump).
  const tall = page([furnishing("fixed", [1.2, 2.8, 0.8], 0, 1.05, solid, { fixed: true })]); await settle();
  tall.jumpWalking(1.5);
  assert.equal(tall.play.mode, "air");
  tall.frames(2, [], () => !tall.play.busy);
  assert.equal(tall.play.mode, null); assert.ok(Math.abs(tall.feet()) < 1e-6);
});

test("a mattress gives under you by its foam; a loose cushion shoots from under a jump; a table does neither", async () => {
  const bed = furnishing("bed", [1.5, 0.55, 2], 0, 1.4, solid), p = page([bed]); await settle();
  p.jumpWalking(1.2);
  p.frames(2, [], () => !p.play.airborne);
  assert.equal(p.play.mode, "stand", p.notes.at(-1));
  p.frames(2);
  const s = p.stand.state;
  assert.ok(s, p.notes.join(" / "));
  assert.ok(s.sink_m > 0.04 && s.sink_m <= 0.7 * 0.2 + 1e-6, `sunk ${s.sink_m.toFixed(3)} into it`);
  assert.ok(bed.scale.y < 0.95 && Math.abs(p.feet() - (0.55 - s.sink_m)) < 0.03, "and it is drawn pressed down under the feet");
  // Jumped straight up you come down on it again; once off it, it comes back up.
  p.play.jumpKey(); assert.equal(p.play.mode, "air"); p.frames(3, [], () => !p.play.airborne);
  assert.equal(p.play.mode, "stand", "a jump on it is pushed off it and lands on it");
  p.play.reset(); p.frames(2);
  assert.ok(bed.scale.y > 0.99, `back up (${bed.scale.y.toFixed(3)})`);
  // A cushion loose on the floor (0.9 kg): the landing's push is more than its grip on the floor.
  const cushion = furnishing("cushion", [0.6, 0.15, 0.6], 0, 0.7, solid), c = page([cushion]); await settle();
  c.jumpWalking(0.8); c.frames(2, [], () => !c.play.airborne);
  assert.ok(c.ring(), "borne on by the ring");
  c.frames(3);
  assert.ok(Math.hypot(cushion.position.x, cushion.position.z - 0.7) > 0.1, `it slid ${Math.hypot(cushion.position.x, cushion.position.z - 0.7).toFixed(2)} m`);
  const t = page([furnishing("table", [0.9, 0.7, 0.9], 0, 0.95, table)]); await settle();
  t.jumpWalking(1.5); t.frames(2, [], () => !t.play.airborne); t.frames(1);
  assert.equal(t.play.mode, "stand"); assert.ok(t.stand.state.sink_m === 0 && Math.abs(t.feet() - 0.7) < 0.02, `a table holds you at ${t.feet().toFixed(3)}`);
});

test("a stool landed on at a run is borne on by the ring and goes from under you", async () => {
  const stool = furnishing("stool", [0.36, 0.46, 0.36], 0, 0.6, solid), p = page([stool]); await settle();
  p.jumpWalking(3.2);
  p.frames(2, [], () => !p.play.airborne);
  assert.ok(p.ring(), "the rules sent it to the ring");
  p.frames(4, [], () => !p.play.busy);
  p.frames(2);
  assert.equal(p.play.mode, null, p.notes.slice(-2).join(" / "));
  assert.ok(Math.abs(p.feet()) < 0.02, "down on the floor");
  const went = Math.hypot(stool.position.x, stool.position.z - 0.6);
  assert.ok(tilt(stool) > 30 || went > 0.04, `and the stool knocked away (${went.toFixed(2)} m, ${tilt(stool).toFixed(0)} deg)`);
  assert.ok(p.notes.some((t) => t.includes("from under you")), p.notes.join(" / "));
});

test("a deep loaded case holds a climber; an empty narrow one comes over as it is pulled on", async () => {
  const empty = furnishing("stool", [0.7, 1.7, 0.3], 0, 0.75, solid);   // (a stool's 4 kg in a tall case's shape: a thing with no weight to it)
  const p = page([empty]); await settle();
  p.jumpWalking(1.5);
  assert.ok(p.notes.some((t) => t.includes("comes over")), p.notes.join(" / "));
  assert.notEqual(p.play.mode, "climb");
  p.frames(3);
  assert.ok(tilt(empty) > 45, `it went over (${tilt(empty).toFixed(0)} deg)`);
  assert.ok(empty.position.z < 0.75, "toward the one who pulled it");
  // (35 kg and 70 kg of books, 0.6 m deep: the climber's weight a hand's breadth inside its foot.)
  const full = furnishing("bookshelf", [1, 1.9, 0.6], 0, 0.9, solid), q = page([full]); await settle();
  q.jumpWalking(1.5);
  assert.equal(q.play.mode, "climb", q.notes.join(" / "));
});

test("cost: looking at what is near allocates nothing once its shapes are made, and a look is cheap", async () => {
  const holders = []; for (let i = 0; i < 20; i += 1) holders.push(furnishing("table", [0.9, 0.7, 0.9], (i % 5) * 1.2 - 2.4, 1 + Math.floor(i / 5) * 1.2, table));
  const p = page(holders); await settle();
  for (let i = 0; i < 40; i += 1) p.stand.look(true);
  assert.equal(p.stand.stats.shapes, 1, "twenty tables: one shape");
  const t0 = performance.now(); for (let i = 0; i < 200; i += 1) p.stand.look(true); const per = (performance.now() - t0) / 200;
  assert.ok(per < 1, `a look took ${per.toFixed(3)} ms`);
  assert.ok(p.stand.near().length <= 24);
});

test("a stack someone has built: the crate put too far over the edge falls by itself; cushions on a seat are left alone", async () => {
  const crate = (x, y, z) => { const o = furnishing("stool", [0.6, 0.6, 0.6], x, z, solid, { body: { kg: 12 } }); o.position.y = y; return o; };
  const a = crate(0, 0, 2), b = crate(0.1, 0.6, 2), c = crate(0.2, 1.2, 2), d = crate(0.56, 1.8, 2);
  const p = page([a, b, c, d]); await settle();
  assert.equal(p.ring(), null);
  p.stand.settle();
  assert.ok(p.ring()?.active, "the rules saw it and woke the ring");
  assert.equal(p.stand.stats.stacks, 1);
  p.frames(4);
  assert.ok(d.position.y < 1.2 && Math.hypot(d.position.x - 0.56, d.position.z - 2) > 0.3, `the fourth fell (y ${d.position.y.toFixed(2)})`);
  for (const o of [a, b, c]) assert.ok(tilt(o) < 5, "the rest stand");
  // A sofa with a cushion on its seat (below the sofa's own top): nothing is woken.
  const sofa = furnishing("sofa", [2, 0.85, 0.9], 0, 2, solid), cushion = furnishing("cushion", [0.45, 0.15, 0.42], 0.5, 2, solid); cushion.position.y = 0.45;
  const q = page([sofa, cushion]); await settle();
  q.stand.settle();
  assert.equal(q.ring(), null, "held by what it sits on");
});
