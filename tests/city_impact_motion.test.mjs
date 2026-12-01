// Two cars meeting (impact-motion.mjs; the owner, 2026-12-01: "I really want these collisions to
// feel real and reactive to how the car strikes"): pushed the way the blow goes, spun by where it
// lands, a glancing blow less than a square one, and each slid to a stop on its tyres.
import test from "node:test";
import assert from "node:assert/strict";
import { MEET, blowOf, carsMeet, contactOf, footprintsMeet, slideOf } from "../docs/city/impact-motion.mjs";

const P = Math.PI, car = (x, z, yaw, v, m = 1500) => ({ x, z, yaw, v, m, dims: [1.84, 1.45, 4.6] });
//: B at the origin facing -z (yaw 0); A coming at it from its right (+x), going -x.
const tbone = (along, v = 13) => carsMeet(car(2.3 + 0.92, along, P / 2, v), car(0, 0, 0, 0));

test("where they meet: the face struck, how far along it, and where across the striker's front", () => {
  const mid = contactOf(car(3.2, 0, P / 2, 13), car(0, 0, 0, 0));
  assert.equal(mid.face, "right"); assert.ok(Math.abs(mid.along) < 0.05 && Math.abs(mid.bias) < 0.05);
  assert.ok(mid.nx < -0.99, "the blow goes in -x, into its right side");
  const rear = contactOf(car(0, 4.6, 0, 10), car(0, 0, 0, 0));
  assert.equal(rear.face, "rear");
  const offset = contactOf(car(1.2, 4.6, 0, 10), car(0, 0, 0, 0));
  assert.equal(offset.face, "rear", "an offset shunt is still into its back");
  assert.ok(offset.bias < -0.3 && offset.across > 0.3, "on the striker's left of its front, the struck car's right of its back");
});

test("a blow square to the middle of a side shoves the car sideways; nearer an end, it spins it", () => {
  const mid = tbone(0), back = tbone(1.6), front = tbone(-1.6);
  assert.ok(mid.b.end.x < -2 && Math.abs(mid.b.end.z) < 0.3, "pushed the way the blow went");
  assert.ok(Math.abs(mid.b.turned) < 0.1, "and hardly turned");
  assert.ok(Math.abs(back.b.turned) > 1, `spun by a blow behind its middle (${(back.b.turned * 180 / P).toFixed(0)} deg)`);
  assert.ok(Math.sign(back.b.turned) === -Math.sign(front.b.turned), "one way for a blow behind the middle, the other for one ahead of it");
  // Its back pushed away from the blow: the front swings toward where the striker came from.
  assert.ok(back.b.turned < 0);
});

test("harder blows push further; a glancing one less than a square one; a heavier car is moved less", () => {
  assert.ok(tbone(0, 18).b.moved > tbone(0, 9).b.moved * 1.5);
  const square = carsMeet(car(0, 4.6, 0, 12), car(0, 0, 0, 0)), glance = carsMeet(car(1.46, 4.5, 0.3, 12), car(0, 0, 0, 0));
  assert.ok(glance.blow.glancing > square.blow.glancing && glance.blow.closing < square.blow.closing);
  assert.ok(glance.a.moved > square.a.moved, "a glancing blow lets the striker on by");
  const heavy = carsMeet(car(3.2, 0, P / 2, 13), car(0, 0, 0, 0, 9000));
  assert.ok(heavy.b.moved < tbone(0).b.moved * 0.4, "a truck is hardly shoved by a car");
});

test("momentum is kept through the blow, and the bodies part (they do not pass through each other)", () => {
  const a = car(2.3 + 0.92, 1.1, P / 2, 13), b = car(0, 0, 0, 4), c = contactOf(a, b), blow = blowOf(a, b, c);
  const px = a.m * -13 + 0, pz = b.m * -4;
  assert.ok(Math.abs(a.m * blow.a.vx + b.m * blow.b.vx - px) < 1e-6 && Math.abs(a.m * blow.a.vz + b.m * blow.b.vz - pz) < 1e-6);
  // (At the point of contact, each body's turn counted: a point at r moves at w (r.z, -r.x) more.)
  const at = (q, v) => [v.vx + v.w * (c.z - q.z), v.vz - v.w * (c.x - q.x)];
  const pa = at(a, blow.a), pb = at(b, blow.b), vn = (pa[0] - pb[0]) * c.nx + (pa[1] - pb[1]) * c.nz;
  assert.ok(vn <= 1e-6, `no longer closing at the contact (${vn.toFixed(3)})`);
});

test("a slide comes to rest: sideways it is scrubbed off harder than along the wheels; it stops short of a wall", () => {
  const side = slideOf({ x: 0, z: 0, yaw: 0 }, { vx: 8, vz: 0, w: 0 }), along = slideOf({ x: 0, z: 0, yaw: 0 }, { vx: 0, vz: -8, w: 0 });
  assert.ok(side.moved < along.moved, "sideways it stops sooner");
  assert.ok(Math.abs(side.moved - 64 / (2 * MEET.mu_side * MEET.g)) < 0.3);
  assert.ok(side.t > 0.5 && side.t < MEET.most_s);
  const p = side.at(side.t / 2);
  assert.ok(p.x > 0 && p.x < side.end.x);
  const walled = slideOf({ x: 0, z: 0, yaw: 0 }, { vx: 8, vz: 0, w: 0 }, undefined, {}, (x) => x > 1.5);
  assert.ok(walled.end.x <= 1.5);
  // Spinning in place winds down too.
  const spin = slideOf({ x: 0, z: 0, yaw: 0 }, { vx: 0, vz: 0, w: 4 });
  assert.ok(spin.t < MEET.most_s && Math.abs(spin.turned) > 0.3);
});

test("sliding on after the blow they never pass through each other: one running on into the other pushes it", () => {
  // Staged as the page's crash check stages them (view.mjs physics.crashCars): a's front touching
  // b's side, back or front at ``along`` of it.
  const D = [1.84, 1.45, 4.6];
  const stage = (angle, along, speed) => {
    const yaw = angle, fx = -Math.sin(yaw), fz = -Math.cos(yaw), side = Math.abs(Math.sin(angle)) > 0.5, sg = Math.sign(Math.sin(angle) || 1);
    const p = side ? { x: sg * D[0] / 2, z: -along * D[2] / 2 } : { x: along * D[0] / 2, z: Math.sign(Math.cos(angle)) * D[2] / 2 };
    return [{ x: p.x - fx * D[2] / 2, z: p.z - fz * D[2] / 2, yaw, v: speed, m: 1500, dims: D }, { x: 0, z: 0, yaw: 0, v: 0, m: 1500, dims: D }];
  };
  for (const [angle, along, speed] of [[P / 2, 0, 13], [P / 2, -0.75, 13], [0, 0, 10], [0, 0.65, 10], [0.3, 0.85, 12], [0.25, 1, 14], [P, 0.35, 9], [-P / 2, 0.6, 8]]) {
    const [a, b] = stage(angle, along, speed), r = carsMeet(a, b);
    // (A corner may swing a hand's breadth into the other for a frame or two as they part; never
    // more, and never for longer.)
    let deep = 0;
    for (let s = 0.25; s < Math.max(r.a.t, r.b.t); s += MEET.dt) {
      assert.ok(!footprintsMeet(r.a.at(s), D, r.b.at(s), D, 0.3), `angle ${angle.toFixed(2)}, along ${along}: through each other at ${s.toFixed(2)} s`);
      if (footprintsMeet(r.a.at(s), D, r.b.at(s), D, 0.15)) deep += 1;
    }
    assert.ok(deep <= 3, `angle ${angle.toFixed(2)}, along ${along}: into each other for ${deep} frames`);
    assert.ok(r.a.t <= MEET.most_s * 2 && r.b.t <= MEET.most_s * 2);
  }
  // A glancing striker carries on, and takes the car it caught at the corner round with it.
  const [ga, gb] = stage(0.3, 0.85, 12), g = carsMeet(ga, gb);
  assert.ok(g.a.moved > 2 && g.b.moved > 2 && Math.abs(g.b.turned) > 0.3);
});
