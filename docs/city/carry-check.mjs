// The carrying test (docs/149-carrying-in-the-hand.md): a figure holds a thing through standing,
// setting off, walking, running, stopping and turning, and every frame the arm that holds it is
// measured against what a person's arm can do (arm-limits.mjs), the thing against the hand it is
// in, and the hand against the thing. Used by tests/city_carry_limits.test.mjs (in node, on the
// walker's own skeletons and clips) and carry-sheet.html (the same run, drawn).
import { armRest, createArmMeter, handBones, overLimits } from "./arm-limits.mjs";
import { distanceTo } from "./grip-solve.mjs";
import { createGripPlay } from "./grip-play.mjs";
import { createEatPlay } from "./eat-play.mjs";
import { factsOf, shapeFromProfile } from "./grip.mjs";
import { limbBones } from "./climb-pose.mjs";

//: What the test holds: ten and more things, no two held for the same reason.
export const CARRY_THINGS = Object.freeze(["bagel", "coffee", "pizza_slice", "sandwich", "burger_fries", "beer", "apple", "hammer", "shovel", "grocery_tote", "book", "water", "smartphone", "storage_box", "newspaper", "toolbox"]);

//: The run: [what, clip, seconds, metres a second, degrees turned a second].
export const CARRY_RUN = Object.freeze([
  ["stand", "Idle~1", 2.4, 0, 0], ["walk", "Walk~1", 2.4, 1.4, 0], ["run", "Run~1", 2, 3.6, 0], ["stop", "Idle~1", 1.4, 0, 0], ["turn", "TurnLeft~1", 1.5, 0, 120],
]);

const DIGITS = ["Index", "Middle", "Ring", "Pinky", "Thumb"];

//: Run ``driver`` (what holds the thing: { frame(dt), held() } -- held() gives { object, shape, hands:
//: ["R", "L"], upright, pivot, only }, shape in the object's own frame, metres; ``pivot`` the handle it
//: hangs by; ``only`` "bars" for a hand on that handle alone) through the run on ``avatar`` (its
//: figure ``fig``, ``clips`` by name). Returns the measures, the worst over the run and by part.
export function runCarry({ THREE, avatar, fig, mixer, clips, driver, run = CARRY_RUN, dt = 1 / 60, onFrame = null, rests = null, fingerR = 0.008 }) {
  const V = () => new THREE.Vector3(), meter = createArmMeter(THREE), arms = {};
  for (const side of ["R", "L"]) {
    const B = handBones(fig, side); B.rest = rests?.[side] || armRest(THREE, B, side);
    B.digits = DIGITS.map((d) => [1, 2, 3, 4].map((j) => fig.getObjectByName(`mixamorig${side === "R" ? "Right" : "Left"}Hand${d}${j}`) || null));
    arms[side] = B;
  }
  const head = fig.getObjectByName("mixamorigHead"), chest = fig.getObjectByName("mixamorigSpine2") || fig.getObjectByName("mixamorigSpine1");
  const mouth = V(), mid = V(), p = V(), q = V(), inv = new THREE.Matrix4(), rel = new THREE.Quaternion(), rel0 = {}, at0 = {}, up = V(), qa = new THREE.Quaternion();
  const out = { frames: 0, joints: {}, bad: {}, off_hinge: 0, slip_mm: 0, slip_deg: 0, mouth_cm: Infinity, rise_cm: 0, tilt_deg: 0, inside_mm: 0, touching: Infinity, palm_mm: 0, sway_cm: 0, parts: {} };
  const low = V().set(Infinity, Infinity, Infinity), high = V().set(-Infinity, -Infinity, -Infinity), A = {};
  let action = null, t = 0, yStand = null;
  const worst = (into, A) => { for (const k of ["elbow", "twist", "flex", "dev"]) { const r = into[k] ||= [Infinity, -Infinity]; r[0] = Math.min(r[0], A[k]); r[1] = Math.max(r[1], A[k]); } };
  for (const [name, clip, seconds, speed, turn] of run) {
    const next = mixer.clipAction(clips[clip]);
    if (next !== action) { next.reset().play(); if (action) next.crossFadeFrom(action, 0.2, false); action = next; }
    const part = out.parts[name] = { joints: {}, bad: 0 };
    for (let i = 0, n = Math.round(seconds / dt); i < n; i += 1, t += dt) {
      avatar.rotation.y += turn * dt / 57.29578;
      avatar.position.x += Math.sin(avatar.rotation.y) * speed * dt; avatar.position.z += Math.cos(avatar.rotation.y) * speed * dt;
      mixer.update(dt); avatar.updateMatrixWorld(true);
      driver.frame(dt, name);
      avatar.updateMatrixWorld(true);
      const H = driver.held();
      if (!H?.object) { onFrame?.({ name, t, H }); continue; }
      H.object.updateWorldMatrix(true, true);
      out.frames += 1;
      const first = t < 0.5;   // (settling into the hold)
      H.object.getWorldPosition(mid);
      const grip = H.pivot ? H.object.localToWorld(V().fromArray(H.pivot)) : mid;   // (hung from its handle: it turns about that)
      for (const side of H.hands) {
        const B = arms[side]; meter.read(B, B.rest, A);
        if (!first) {
          worst(out.joints, A); worst(part.joints, A); out.off_hinge = Math.max(out.off_hinge, A.off_hinge);
          for (const b of overLimits(A)) { const k = `${b.joint}`; out.bad[k] = Math.max(out.bad[k] || 0, b.deg); part.bad += 1; }
        }
        // The thing in the hand: does it stay where it was in it?
        inv.copy(B.hand.matrixWorld).invert(); p.copy(grip).applyMatrix4(inv);
        rel.copy(B.hand.getWorldQuaternion(qa)).invert().multiply(H.object.getWorldQuaternion(new THREE.Quaternion()));
        const s = V().setFromMatrixScale(B.hand.matrixWorld).x;
        if (first || !at0[side]) { at0[side] = p.clone(); rel0[side] = rel.clone(); }
        else if (side === H.hands[0]) { out.slip_mm = Math.max(out.slip_mm, p.distanceTo(at0[side]) * s * 1000); out.slip_deg = Math.max(out.slip_deg, rel.angleTo(rel0[side]) * 57.29578); }
        // The hand on the thing: the finger bones, drawn as the figure has them, against its surface.
        if (H.shape && !first && i % 6 === 0) {
          inv.copy(H.object.matrixWorld).invert();
          const os = V().setFromMatrixScale(H.object.matrixWorld).x;
          let on = 0;
          for (const d of B.digits) {
            if (!d[0]) continue;
            let least = Infinity;
            const pts = d.filter(Boolean).map((b) => b.getWorldPosition(V()));
            // (A rig with no tip joint: the last bone runs on in its own frame as the one before does.)
            if (pts.length === 3) pts.push(d[2].position.clone().normalize().applyQuaternion(d[2].getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(pts[1].distanceTo(pts[2]) * 0.85).add(pts[2]));
            for (let j = 0; j + 1 < pts.length; j += 1) for (let k = j ? 1 : 2; k <= 4; k += 1) { q.lerpVectors(pts[j], pts[j + 1], k / 4).applyMatrix4(inv); least = Math.min(least, distanceTo(H.shape, [q.x, q.y, q.z], H.only || null) * os - fingerR); }
            if (least < 0.004) on += 1;
            out.inside_mm = Math.max(out.inside_mm, -least * 1000);
          }
          out.touching = Math.min(out.touching, on);
        }
      }
      // Where it is: from the mouth, and in the chest's own frame (it should move with the arm).
      head.getWorldPosition(mouth); mouth.y += 0.06; mouth.x += Math.sin(avatar.rotation.y) * 0.095; mouth.z += Math.cos(avatar.rotation.y) * 0.095;
      if (!first) {
        out.mouth_cm = Math.min(out.mouth_cm, mouth.distanceTo(mid) * 100);
        p.copy(mid); avatar.worldToLocal(p); low.min(p); high.max(p);
        yStand ??= p.y; out.rise_cm = Math.max(out.rise_cm, (p.y - yStand) * 100);
        up.set(0, 1, 0).applyQuaternion(H.object.getWorldQuaternion(qa));
        if (H.upright) out.tilt_deg = Math.max(out.tilt_deg, Math.acos(Math.max(-1, Math.min(1, up.y))) * 57.29578);
      }
      onFrame?.({ name, t, H, A });
    }
  }
  out.sway_cm = high.x < low.x ? 0 : high.sub(low).length() * 100;
  return out;
}

//: The run's result on one line, for a table.
export function carryLine(r) {
  const j = r.joints, f = (k) => (j[k] ? `${Math.round(j[k][0])}..${Math.round(j[k][1])}` : "-");
  return { "wrist bend": f("flex"), "side bend": f("dev"), "forearm turn": f("twist"), elbow: f("elbow"), "sideways elbow": Math.round(r.off_hinge), "slip mm": Math.round(r.slip_mm * 10) / 10, "in mm": Math.round(r.inside_mm), touching: r.touching === Infinity ? "-" : r.touching, "mouth cm": Math.round(r.mouth_cm), "sway cm": Math.round(r.sway_cm), tilt: Math.round(r.tilt_deg), over: Object.entries(r.bad).map(([k, v]) => `${k} ${Math.round(v)}`).join("; ") || "none" };
}

//: What holds ``sku`` on ``avatar`` as the game does (grip-play.mjs, or eat-play.mjs for food and
//: drink): runCarry's ``driver``. ``eat``: the command to eat held through the first part.
export function holdFor({ THREE, avatar, R, O, G, sku, kit = null, eat = false, strength = 40 }) {
  const ctx = { avatar, standY: 0 };
  if (R.items[sku].kind === "prepared_food") {
    const play = createEatPlay({ THREE, ctx, R }); play.sync(sku);
    return { play, done: () => play.sync(null), frame(dt, part) { play.press(eat && part === "stand"); play.step(dt); play.pose(dt); },
      held() { const K = play.hold; return K ? { object: K.obj, shape: K.shape, hands: K.plan.passive.hands.map((h) => h.side), upright: Boolean(K.rim) } : null; } };
  }
  const play = createGripPlay({ THREE, ctx, R, O, kit, strength: () => strength }); play.setData(G);
  const holder = play.holderFor(sku), facts = factsOf(R, O, G, sku), shape = shapeFromProfile(facts), B = limbBones(avatar);
  if (!holder) throw new Error(`nothing holds a ${sku}`);
  avatar.add(holder);
  return { play, done: () => { holder.removeFromParent(); play.release(); }, dressed: () => !kit || !O.items[sku] || holder.userData.dressedAs === sku,
    frame(dt) { play.step(dt); play.pose(B, { dt }); },
    held() { const h = play.plan?.passive.hands || [], hook = h[0]?.kind === "hook"; return { object: holder, shape, hands: h.map((x) => x.side), upright: Boolean(facts.openTop || facts.level) && !hook, pivot: hook ? h[0].at : null, only: hook ? "bars" : null, rung: play.plan?.rung }; } };
}
