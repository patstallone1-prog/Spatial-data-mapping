// What is carried in the hand (docs/149-carrying-in-the-hand.md): sixteen things held through standing,
// walking, running, stopping and turning on the walker's own skeletons and clips. The arm stays inside
// what an arm does, the thing stays in the hand, the hand on the thing, and food goes to the mouth
// only while the command to eat is held.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { LIMITS, armRest, createArmMeter, handBones, overLimits } from "../docs/city/arm-limits.mjs";
import { CARRY_RUN, CARRY_THINGS, carryLine, holdFor, runCarry } from "../docs/city/carry-check.mjs";
import { createArms, createJolt, joltOf } from "../docs/city/carry.mjs";
import { createEatPlay } from "../docs/city/eat-play.mjs";
import { createUseHold, USE_HOLD } from "../docs/city/use-hold.mjs";
import { carryRig } from "./carry_rig.mjs";

const load = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const R = load("../docs/city/rules.json"), O = load("../docs/city/objects.json"), G = load("../docs/city/grips.json");
const WANT = [...new Set(CARRY_RUN.map((r) => r[1]))];
const run = (body, sku, opt = {}) => { const rig = carryRig(THREE, body, WANT), driver = holdFor({ THREE, avatar: rig.avatar, R, O, G, sku, ...opt }); return { ...runCarry({ THREE, ...rig, driver, dt: opt.dt || 1 / 30, onFrame: opt.onFrame }), driver }; };

for (const body of ["male", "female", "soldier"]) {
  test(`${CARRY_THINGS.length} things carried by the ${body} figure: no joint past what a person's does`, () => {
    const table = {};
    for (const sku of CARRY_THINGS) {
      const r = run(body, sku); table[sku] = carryLine(r);
      assert.ok(r.frames > 200, `${sku} was held all the while`);
      assert.deepEqual(r.bad, {}, `${body} ${sku}: ${JSON.stringify(r.joints)}`);
      // Short of the limits, too: a carrying wrist is an easy one.
      assert.ok(r.joints.flex[0] > -45 && r.joints.flex[1] < 45, `${body} ${sku}: the wrist bent ${r.joints.flex.map(Math.round)}`);
      assert.ok(r.joints.elbow[0] > 0 && r.off_hinge < 3, `${body} ${sku}: the elbow on its hinge`);
      // In the hand: it does not move in the fingers, and they are on it, not in it.
      assert.ok(r.slip_mm < 1.5, `${body} ${sku} slips ${r.slip_mm.toFixed(1)} mm`);
      assert.ok(r.inside_mm < 15, `${body} ${sku}: a finger ${r.inside_mm.toFixed(0)} mm into it`);
      assert.ok(r.touching >= 1, `${body} ${sku}: fingers on it`);
      // Carried, not eaten: nowhere near the mouth.
      assert.ok(r.mouth_cm > 20, `${body} ${sku} comes within ${r.mouth_cm.toFixed(0)} cm of the mouth`);
      assert.ok(r.tilt_deg < 14, `${body} ${sku} tips ${r.tilt_deg.toFixed(0)} degrees`);
    }
    if (process.env.CARRY_TABLE) console.table(table);
  });
}

test("carried, a thing moves with the arm: by the step, and more when you set off and stop", () => {
  for (const [sku, least] of [["bagel", 0.4], ["coffee", 0.4], ["hammer", 1.5]]) {
    const y = { stand: [], walk: [], run: [] };
    run("male", sku, { onFrame: ({ name, t, H }) => { if (t > 1 && y[name] && H?.object) y[name].push(H.object.getWorldPosition(new THREE.Vector3()).y); } });
    const span = (a) => (Math.max(...a.slice(15)) - Math.min(...a.slice(15))) * 100;
    assert.ok(span(y.walk) > Math.max(least, span(y.stand)), `${sku} rises and falls ${span(y.walk).toFixed(1)} cm walking, ${span(y.stand).toFixed(1)} standing`);
    assert.ok(span(y.run) > span(y.walk), `${sku}: more running`);
  }
});

test("the jolt: behind at a start, nothing at a steady pace, past at a stop, slower for a heavier thing", () => {
  const lag = (kg) => { const J = createJolt(); J.weigh(kg); let x = 0, worst = 0, late = 0, after = 0; const dt = 1 / 60; for (let i = 0; i < 30; i += 1) J.step(dt, x, 0, 0); for (let i = 0; i < 120; i += 1) { x += 1.4 * dt; worst = Math.min(worst, J.step(dt, x, 0, 0)[0]); } late = J.d[0]; for (let i = 0; i < 120; i += 1) after = Math.max(after, J.step(dt, x, 0, 0)[0]); return { worst, late, after, end: J.d[0] }; };
  const light = lag(0.2), heavy = lag(6);
  for (const L of [light, heavy]) { assert.ok(L.worst < -0.005, "left behind as you set off"); assert.ok(Math.abs(L.late) < 0.002, `level again: ${L.late}`); assert.ok(L.after > 0.005, "carries on as you stop"); assert.ok(Math.abs(L.end) < 0.002); }
  assert.ok(heavy.worst < light.worst, "a heavy thing lags more");
  assert.ok(joltOf(6).w < joltOf(0.2).w);
  // The same whatever the frame rate, never far, and a jump across the map is not felt.
  const J = createJolt(); J.weigh(0.2); J.step(1 / 60, 0, 0, 0);
  for (let i = 0; i < 50; i += 1) { J.step(1 / 10, Math.sin(i) * 0.2, i % 2 ? 0.3 : 0, 0); assert.ok(Math.hypot(...J.d) < 0.08); }
  J.step(1 / 60, 500, 0, 500); assert.deepEqual([...J.d], [0, 0, 0]);
});

test("whatever a hand is asked, the arm stops at its limits", () => {
  const { avatar, fig } = carryRig(THREE, "male", []), arms = createArms(THREE, () => avatar), meter = createArmMeter(THREE), V = () => new THREE.Vector3().randomDirection();
  let seed = 7; const real = Math.random; Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  try {
    for (const side of ["R", "L"]) {
      const rest = arms.restOf(fig, side), B = handBones(fig, side), mine = armRest(THREE, B, side), S = B.upper.getWorldPosition(new THREE.Vector3());
      for (let i = 0; i < 400; i += 1) {
        const f = V(), a = V(); if (Math.abs(f.dot(a)) > 0.95) continue;
        arms.set(rest, S.clone().addScaledVector(V(), Math.random() * 0.7), f, a, Math.random() * 1.5);
        avatar.updateMatrixWorld(true);
        assert.deepEqual(overLimits(meter.read(B, mine), 1), [], `${side} ${i}`);
      }
    }
  } finally { Math.random = real; }
  assert.ok(LIMITS.flex === 80 && LIMITS.ext === 70 && LIMITS.radial === 20 && LIMITS.ulnar === 35 && LIMITS.twist === 85);
});

test("food goes to the mouth only while the command is held, and comes back when it is let go of", () => {
  const rig = carryRig(THREE, "male", ["Idle~1"]), { avatar } = rig, eat = createEatPlay({ THREE, ctx: { avatar, standY: 0 }, R }), meter = createArmMeter(THREE), B = handBones(rig.fig, "R"), rest = armRest(THREE, B, "R");
  rig.mixer.clipAction(rig.clips["Idle~1"]).play();
  // (The first third of a second the arm is on its way from the clip, whose own idle wrist is bent 35 degrees.)
  let since = 0;
  const go = (s, held) => { let low = Infinity; for (let i = 0; i < s * 60; i += 1) { rig.mixer.update(1 / 60); avatar.updateMatrixWorld(true); eat.press(held); eat.step(1 / 60); eat.pose(1 / 60); avatar.updateMatrixWorld(true); const m = avatar.getObjectByName("mixamorigHead").getWorldPosition(new THREE.Vector3()); m.y += 0.06; m.z += 0.095; low = Math.min(low, eat.inHand ? m.distanceTo(eat.inHand.getWorldPosition(new THREE.Vector3())) : Infinity); since += 1 / 60; if (since > 0.32) assert.deepEqual(overLimits(meter.read(B, rest), 1), [], `${eat.what?.sku} ${eat.what?.action}`); } return low; };
  for (const sku of ["bagel", "coffee", "pizza_slice"]) {
    eat.sync(sku); since = 0;
    assert.ok(go(4, false) > 0.35, `${sku}: carried, it stays down`);
    assert.equal(eat.busy, false);
    const left = eat.what.left;
    // Let go of on the way up: lowered again, nothing eaten.
    go(0.3, true); assert.equal(eat.busy, true); go(1, false);
    assert.equal(eat.busy, false); assert.equal(eat.what.left, left, `${sku}: nothing eaten`); assert.ok(go(1, false) > 0.35);
    // Held: up to the mouth, and a mouthful gone.
    assert.ok(go(2.5, true) < 0.24, `${sku}: held, it comes to the mouth`);
    go(4, false); assert.ok(eat.what.left < left, `${sku}: a mouthful taken`); assert.ok(go(1, false) > 0.35, "and down again");
    // Asked for once (a button): one mouthful, to its end.
    const now = eat.what.left; eat.once(); go(6, false); assert.ok(eat.what.left < now && !eat.busy);
  }
  eat.sync(null);
  assert.deepEqual(eat.root.children.filter((o) => o.visible && o.name === "held-food"), [], "put away, nothing is left in the air");
});

test("a fork, a spoon and chopsticks stay in the hand all the way to the mouth, the wrist one a person has", () => {
  const rig = carryRig(THREE, "male", ["Idle~1"]), { avatar } = rig, eat = createEatPlay({ THREE, ctx: { avatar, standY: 0 }, R }), meter = createArmMeter(THREE), rests = {}, B = {};
  for (const side of ["R", "L"]) { B[side] = handBones(rig.fig, side); rests[side] = armRest(THREE, B[side], side); }
  rig.mixer.clipAction(rig.clips["Idle~1"]).play();
  const p = new THREE.Vector3(), h = new THREE.Vector3(), head = new THREE.Vector3();
  for (const [sku, kind, side] of [["salad", "fork", "R"], ["ramen", "chopsticks", "R"], ["soup", "spoon", "R"], ["sushi_set", "chopsticks", "R"]]) {
    eat.sync(sku);
    const tool = eat.root.children.find((o) => o.userData.utensil?.kind === kind); assert.ok(tool, `${sku} is eaten with ${kind}`);
    let near = Infinity, off = 0;
    for (let i = 0; i < 6 * 60; i += 1) {
      rig.mixer.update(1 / 60); avatar.updateMatrixWorld(true); eat.press(i < 200); eat.step(1 / 60); eat.pose(1 / 60); avatar.updateMatrixWorld(true);
      const A = meter.read(B[side], rests[side], {}); assert.deepEqual(overLimits(A), [], `${sku} at ${i}: ${JSON.stringify(A)}`);
      if (i > 30) { const L = meter.read(B.L, rests.L, {}); assert.deepEqual(overLimits(L), []); assert.ok(L.elbow > 45 && Math.abs(L.dev) < 20 && L.flex < 45, `${sku}: the plate on an easy left hand: ${JSON.stringify(L)}`); }
      tool.localToWorld(p.fromArray(tool.userData.utensil.grip)); off = Math.max(off, Math.abs(p.distanceTo(B[side].hand.getWorldPosition(h)) - Math.hypot(0.1, 0.045, 0.018)));
      tool.localToWorld(p.fromArray(tool.userData.utensil.tip)); B[side].hand.getWorldPosition(h); avatar.getObjectByName("mixamorigHead").getWorldPosition(head); near = Math.min(near, p.distanceTo(head));
    }
    assert.ok(off < 0.002, `${sku}: the ${kind} ${(off * 1000).toFixed(0)} mm out of the hand`); assert.ok(near < 0.2, `${sku}: it comes to the mouth (${near.toFixed(2)} m)`);
  }
});

test("the right button: held still it is a use, dragged it is a look round, tapped it is a tap", () => {
  const U = createUseHold(), hold = USE_HOLD.hold_s * 1000;
  // (Asked every frame, 60 a second, as the page does.)
  let at = 0; const run = (to) => { let r = false; for (; at <= to; at += 1000 / 60) r = U.held(at); return r; };
  const H = { ...U, down: (t, x, y) => { at = t; U.down(t, x, y); }, held: (t) => { run(t); return U.held(t); }, up: (t) => { run(t); return U.up(t); } };
  H.down(0, 100, 100); assert.equal(H.held(hold - 10), false); assert.equal(H.held(hold + 10), true); assert.equal(H.up(900), "held"); assert.equal(H.held(1000), false);
  // A drag, slow or quick, never eats, however long it goes on.
  H.down(2000, 100, 100); H.move(2050, 112, 100); assert.equal(H.held(2300), false); H.move(6000, 100, 100); assert.equal(H.held(6000), false); assert.equal(H.up(6100), "drag");
  // Once eating, the view can be turned.
  H.down(7000, 0, 0); H.move(7600, 300, 40); assert.equal(H.held(7700), true); H.up(7800);
  H.down(8000, 0, 0); assert.equal(H.up(8080), "tap"); assert.equal(H.busy(8100), true); assert.equal(H.busy(8400), false);
  // One long frame (a slow machine): the drag or the release is read before it counts as held.
  U.down(20000, 0, 0); assert.equal(U.held(20250), false); U.move(20260, 30, 0); assert.equal(U.held(20500), false); assert.equal(U.held(20750), false); assert.equal(U.up(20800), "drag");
  U.down(21000, 0, 0); assert.equal(U.held(21250), false); assert.equal(U.up(21260), "tap");
  U.down(22000, 0, 0); U.held(22250); U.held(22500); assert.equal(U.held(22750), true); assert.equal(U.up(22800), "held");
  // Its release lost (let go outside the window): the next move ends it.
  H.down(9000, 0, 0); assert.equal(H.held(9500), true); H.move(9600, 5, 5, false); assert.equal(H.held(9700), false);
  H.down(9900, 0, 0); H.cancel(9950); assert.equal(H.up(9960), null);
  // The page: a context menu (it comes as the button goes down on a Mac) uses nothing by itself.
  const view = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /useSelected: useByMouse,/);
  assert.match(view, /eatPlay\.press\(useHold\.held\(now\) \|\| pressHold\.held\(now\)\)/);
  assert.doesNotMatch(view, /eatPlay\.press\(true\)/);
  assert.match(view, /!handsFull\(\) && !hurt\.locked/);   // (no head scratched with a full hand)
});
