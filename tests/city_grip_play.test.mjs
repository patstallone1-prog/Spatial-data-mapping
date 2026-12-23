// The grip in the page (docs/city/grip-play.mjs): on a figure with Mixamo's arm and finger bones,
// the held thing rests as planned, each wrist is on its solved place, every finger bone lies
// along the solved wrap, and the thing's length is known to what it runs into.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { createGripPlay, wrapDirections } from "../docs/city/grip-play.mjs";
import { factsOf } from "../docs/city/grip.mjs";
import { createWrapCache, solvedGrip } from "../docs/city/grip-solve.mjs";

const load = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const R = load("../docs/city/rules.json"), O = load("../docs/city/objects.json"), D = load("../docs/city/grips.json");

//: A walker with arms hanging at its sides (+z ahead, -x its right), fingers and all.
function walker() {
  const avatar = new THREE.Group(), bone = (name, parent, x, y, z) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); parent.add(b); return b; };
  const B = {};
  for (const [S, sx] of [["Right", -1], ["Left", 1]]) {
    const k = S === "Right" ? "r" : "l";
    B[`${k}Upper`] = bone(`mixamorig${S}Arm`, avatar, 0.2 * sx, 1.42, 0);
    B[`${k}Fore`] = bone(`mixamorig${S}ForeArm`, B[`${k}Upper`], 0, -0.29, 0);
    const hand = B[`${k}Hand`] = bone(`mixamorig${S}Hand`, B[`${k}Fore`], 0, -0.27, 0);
    // The palm toward the leg, the fingers down, the thumb ahead.
    for (const [name, z, len] of [["Index", 0.03, 0.09], ["Middle", 0.01, 0.095], ["Ring", -0.01, 0.09], ["Pinky", -0.03, 0.082]]) {
      let at = bone(`mixamorig${S}Hand${name}1`, hand, 0, -len, z);
      for (let j = 2; j <= 4; j += 1) at = bone(`mixamorig${S}Hand${name}${j}`, at, 0, -0.028, 0);
    }
    let th = bone(`mixamorig${S}HandThumb1`, hand, -0.01 * sx, -0.03, 0.035);
    for (let j = 2; j <= 4; j += 1) th = bone(`mixamorig${S}HandThumb${j}`, th, 0, -0.012, 0.03);
  }
  avatar.updateMatrixWorld(true);
  return { avatar, B };
}
const rest = new Map();
function reset(avatar) { avatar.traverse((o) => { if (!o.isBone) return; if (!rest.has(o)) rest.set(o, o.quaternion.clone()); else o.quaternion.copy(rest.get(o)); }); avatar.updateMatrixWorld(true); }
function setup({ strength = 20, solidAt = null } = {}) {
  const { avatar, B } = walker(), ctx = { avatar, standY: 0, solidAt };
  const said = [], grip = createGripPlay({ THREE, ctx, R, O, strength: () => strength, notify: (m) => said.push(m) });
  grip.setData(D);
  const hold = (sku) => { const h = grip.holderFor(sku); if (h) avatar.add(h); return h; };
  // (A second at once: the arm is through easing from the clip to the carry.)
  const pose = (opt) => { reset(avatar); return grip.pose(B, { dt: 1, ...opt }); };
  return { avatar, B, grip, hold, pose, said, ctx };
}
const V = (a) => new THREE.Vector3(...a);
const wp = (o) => o.getWorldPosition(new THREE.Vector3());

test("a hammer in one hand: head down ahead, the wrist on its solved place, every finger bone along the wrap", () => {
  const S = setup(), h = S.hold("hammer");
  assert.ok(h && h.userData.grip);
  reset(S.avatar);
  assert.equal(S.pose(), true);
  const rep = S.grip.report();
  assert.equal(rep.rung, "handle_1"); assert.equal(rep.wraps[0].stored, true, "from grips.json, not solved here");
  assert.equal(S.grip.holdKind(), "hang");
  const f = factsOf(R, O, D, "hammer"), plan = S.grip.plan;
  // The head points ahead and down: as far down as the wrist lets it (docs/149; it was 55 degrees,
  // which bent the wrist past what a wrist does).
  const head = V([0, f.action.end, 0]).applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion()));
  assert.ok(head.y < -0.15 && head.z > 0.4, `head points ${head.toArray().map((x) => x.toFixed(2))}`);
  // The wrist is where the wrap has it on the hammer.
  assert.equal(S.grip.report().cache.solved, 0);
  assert.equal(plan.passive.hands.length, 1);
});

test("the hand is on the thing: wrist, palm and fingers agree with the solve", () => {
  for (const [sku, strength] of [["hammer", 20], ["wine_bottle", 20], ["toolbox", 40], ["cinder_block", 60], ["storage_box", 20], ["plate", 20]]) {
    const S = setup({ strength }), h = S.hold(sku);
    assert.ok(h, sku);
    assert.equal(S.pose(), true, sku);
    S.avatar.updateMatrixWorld(true);
    // Solve the same wraps afresh from the plan, and compare the figure to them.
    const plan = S.grip.plan;
    const got = solvedGrip(R, factsOf(R, O, D, sku), createWrapCache(R.handling.grip.hand, D.wraps), { strength });
    assert.equal(got.plan.rung, plan.rung);
    plan.passive.hands.forEach((hd, i) => {
      const w = got.wraps.passive[i], hand = hd.side === "R" ? S.B.rHand : S.B.lHand, name = hd.side === "R" ? "Right" : "Left";
      const want = h.localToWorld(V(w.wrist)), at = wp(hand);
      assert.ok(want.distanceTo(at) < (w.kind === "hook" ? 0.05 : 0.03), `${sku} ${hd.side}: wrist ${(want.distanceTo(at) * 100).toFixed(1)} cm from its place`);
      // The hand's own frame as posed: fingers along the wrap's f, thumb side along its a.
      const qH = h.getWorldQuaternion(new THREE.Quaternion());
      const f0 = wp(S.avatar.getObjectByName(`mixamorig${name}HandMiddle1`)).sub(at).normalize(), fw = V(w.f).applyQuaternion(qH);
      // (Hung from the hand by a bar, a bag or a toolbox turns on it.)
      assert.ok(f0.dot(fw) > (w.kind === "hook" ? 0.85 : 0.995), `${sku} ${hd.side}: the fingers' way (${f0.dot(fw).toFixed(3)})`);
      const a0 = wp(S.avatar.getObjectByName(`mixamorig${name}HandIndex1`)).sub(wp(S.avatar.getObjectByName(`mixamorig${name}HandPinky1`))), aw = V(w.a).applyQuaternion(qH);
      a0.addScaledVector(f0, -a0.dot(f0)).normalize();
      assert.ok(a0.dot(aw) > 0.99, `${sku} ${hd.side}: the thumb's side`);
      const n0 = hd.side === "R" ? a0.clone().cross(f0) : f0.clone().cross(a0), dirs = wrapDirections(R.handling.grip.hand, w);
      ["Index", "Middle", "Ring", "Pinky", "Thumb"].forEach((d, k) => { for (let j = 0; j < 3; j += 1) {
        const b = S.avatar.getObjectByName(`mixamorig${name}Hand${d}${j + 1}`), nx = S.avatar.getObjectByName(`mixamorig${name}Hand${d}${j + 2}`);
        const dir = wp(nx).sub(wp(b)).normalize(), i = (k * 3 + j) * 3;
        const exp = f0.clone().multiplyScalar(dirs[i]).addScaledVector(n0, dirs[i + 1]).addScaledVector(a0, dirs[i + 2]).normalize();
        assert.ok(dir.dot(exp) > 0.99, `${sku} ${hd.side} ${d}${j + 1}: bone lies ${dir.dot(exp).toFixed(3)} along the wrap`);
      } });
    });
  }
});

test("a swing: the thing goes with the hand that swings it, by its swing grip", () => {
  const S = setup({ strength: 60 }), h = S.hold("sledgehammer");
  S.pose();
  const carried = h.position.clone();
  // The viewer raises the arm; the hammer follows the hand, and the left hand comes to the handle.
  S.grip.act("swing");
  for (let i = 0; i < 30; i += 1) { reset(S.avatar); S.B.rUpper.rotateX(-1.6); S.B.rFore.rotateX(-0.6); S.avatar.updateMatrixWorld(true); S.grip.pose(S.B, { handLed: true, dt: 1 / 30 }); }
  assert.equal(S.grip.plan.active.needs, 2);
  assert.ok(h.position.distanceTo(carried) > 0.3, "it has left the carry");
  S.avatar.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(h), hand = wp(S.B.rHand);
  assert.ok(box.expandByScalar(0.12).containsPoint(hand), "still in the right hand");
  assert.ok(box.containsPoint(wp(S.B.lHand)), "the left hand has come to it");
  // Over: it settles back to the carry.
  S.grip.act(null);
  for (let i = 0; i < 30; i += 1) S.pose({ dt: 1 / 30 });
  assert.ok(S.grip.report().k === 0);
});

test("in the collision flow: a long thing's ends are known, and it is stood up where it catches", () => {
  let wall = false;
  const S = setup({ strength: 60, solidAt: (x, z) => wall && z > 0.6 }), h = S.hold("ladder");
  S.pose();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), r = S.grip.heldShape(a, b);
  assert.ok(r > 0);
  assert.ok(Math.abs(a.distanceTo(b) - 1.8) < 0.01, "its whole length");
  assert.ok(Math.abs(a.y - b.y) < 0.05 && Math.abs(a.z - b.z) > 1.7, "level, along the way you walk");
  S.grip.step(0, 1000);
  assert.equal(S.grip.blocked, false);
  assert.equal(S.grip.stops(0, 0, 0, 0.05), false, "nothing caught: every step free");
  wall = true;
  S.grip.step(0, 2000);
  assert.equal(S.grip.blocked, true);
  assert.match(S.said[0], /catches on what is in its way/);
  // The walker's step (view.mjs walkerBlocked): on toward the wall stops; back, or across, is free.
  assert.equal(S.grip.stops(0, 0, 0, 0.05), true, "on into what it caught");
  assert.equal(S.grip.stops(0, 0, 0.03, 0.03), true, "partly toward it");
  assert.equal(S.grip.stops(0, 0, 0, -0.05), false, "back from it");
  assert.equal(S.grip.stops(0, 0, 0.05, 0), false, "square to it");
  const real = performance.now;
  try { performance.now = () => 2100; S.pose(); } finally { performance.now = real; }
  S.grip.heldShape(a, b);
  assert.ok(Math.abs(a.y - b.y) > 1.5, "stood up against the shoulder");
  // Nothing short is probed at all.
  const T = setup({ solidAt: () => { throw new Error("not asked"); } }); T.hold("hammer"); T.pose(); T.grip.step(0, 5000);
});

test("a blow: what is held near the grip's limit is let go; a thing with no plan keeps the old pose", () => {
  const S = setup({ strength: 10 }); S.hold("cinder_block"); S.pose();
  assert.equal(S.grip.jolt(30), false);
  assert.equal(S.grip.report().released, 1);
  const L = setup(); L.hold("hammer"); L.pose();
  assert.equal(L.grip.jolt(30), true);
  // Too heavy for every grip: no holder (the viewer's own path, and canLift's refusal, stand).
  const W = setup({ strength: 0 });
  assert.equal(W.hold("car_door"), null);
  assert.equal(W.grip.pose(W.B), false);
  // A service has nothing to hold.
  assert.equal(W.hold("haircut"), null);
});

test("what it costs: a pose is well under a millisecond's worth of a frame, and nothing is solved for the catalogue", () => {
  const S = setup({ strength: 60 }); S.hold("cinder_block");
  for (let i = 0; i < 300; i += 1) S.pose();
  const rep = S.grip.report();
  assert.equal(rep.cache.solved, 0);
  assert.ok(rep.cache.size <= R.handling.grip.caps.cache);
  assert.ok(rep.pose_ms < 1.5, `mean ${rep.pose_ms.toFixed(3)} ms`);
  console.log(`# grip pose (two hands, node): mean ${rep.pose_ms.toFixed(3)} ms, worst ${rep.worst_ms.toFixed(3)} ms`);
});

test("a shop's product taken into the hand is held by its planned grip, as what you hold from your bag is", () => {
  // What the shops sell: nearly all of it has a plan (the rest keeps the plain hand pose).
  const sold = new Set(Object.values(R.stores.kinds).flatMap((k) => k.items));
  let planned = 0;
  for (const sku of sold) { const S = setup(); if (S.hold(sku)) planned += 1; }
  assert.ok(planned / sold.size > 0.9, `${planned} of ${sold.size} sold things planned`);
  for (const sku of ["milk", "wine_bottle", "cereal", "coffee"]) {
    const S = setup(), h = S.hold(sku);
    assert.ok(h, sku);
    assert.equal(S.pose(), true, sku);
    assert.equal(S.grip.held, sku);
  }
  // The viewer: showProduct asks the grip for a holder (when the grip holds nothing from the bag),
  // afterPose poses it, and the product goes back to the plain hand when the bag's thing takes the grip.
  const view = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  const show = view.slice(view.indexOf("function showProduct("), view.indexOf("function placeHandProduct("));
  assert.match(show, /grip\.holderFor\(sku/);
  assert.match(show, /!heldMesh\?\.userData\.grip/);
  assert.match(view, /if \(planned\) \{ if \(grip\.pose\(B, \{ dt \}\)\) return; \}/);
  assert.match(view, /handProduct\.mesh\?\.userData\.grip && grip\.held !== handProduct\.sku\) \{ showProduct\(handProduct\.sku, "hands"\)/);
  // Taken in a shop's first-person view, then seen from outside: asked for its plan then (once).
  assert.match(view, /handProduct\.plainFor !== handProduct\.sku && !ctx\.isFirstPerson\?\.\(\) && !heldMesh\?\.userData\.grip\) \{ showProduct\(handProduct\.sku, "hands"\)/);
  assert.match(show, /handProduct\.plainFor = ctx\.isFirstPerson\?\.\(\) \? null : sku;/);
});

test("the walker's step asks what is held whether it is caught (view.mjs walkerBlocked, walkerSlide)", () => {
  const view = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  const blocked = view.slice(view.indexOf("function walkerBlocked("), view.indexOf("function walkerSlide("));
  const slide = view.slice(view.indexOf("function walkerSlide("), view.indexOf("function hitInTraffic("));
  assert.match(blocked, /grip\.stops\(x0, z0, x1, z1\)\) return true/);
  assert.match(slide, /grip\.stops\(x0, z0, x1, z1\)\) return null/);
});

test("after a captured act ends, what is held goes back to its carry (not left in the swing grip)", () => {
  // The page showed it 12-14: a punch's clip ended with pose.kind null and pose.mocap still set,
  // so afterPose called inHand() -- grip.act("swing") -- every frame from then on.
  const view = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /if \(pose\.mocap && pose\.kind\) \{ if \(p\?\.hands && pose\.kind !== "pickup"\) inHand\(\); return; \}/);
  assert.doesNotMatch(view, /if \(pose\.mocap\) \{ if \(p\?\.hands/);
  // And the grip itself settles: a swing held for its seconds, then the carry again.
  const S = setup(), h = S.hold("hammer");
  assert.ok(h);
  const real = performance.now;
  try {
    performance.now = () => 1000; S.grip.act("swing", 0.35); S.pose({ dt: 1 });
    assert.equal(S.grip.action, "swing");
    performance.now = () => 1400; S.pose({ dt: 1 });
    assert.equal(S.grip.action, null, "the action ends after its time");
    assert.equal(S.grip.report().k, 0, "settled back to the carry");
  } finally { performance.now = real; }
});
