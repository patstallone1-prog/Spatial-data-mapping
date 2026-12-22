// Eating and drinking: what is in your hand held as it is held (a pint round its body, a wine glass
// by its stem, a mug round its body, a burger in both hands, a plate on the flat of the hand), and
// the command held to eat or drink: bite after bite, sip after sip, while it is.
//
// A sip: the glass up to the lips and tipped until the drink reaches its rim -- further each time,
// as it empties (liquid.mjs: the surface stays level in the world) -- then on, so it runs over the
// lip into the mouth in a stream as thick as the flow; tipped back, lowered, swallowed.
//
// A bite: the food up to the mouth with the edge nearest it foremost, the head forward a little,
// the teeth closing on it (the bite's scalloped edge taken out of every layer: bites.mjs), lowered,
// chewed and swallowed. A plate at a table: the knife saws a forkful off the steak while the fork
// holds it, the fork takes it up to the mouth; a spoon dips into the soup (its level going down) and
// comes up level so as not to spill; a hand picks up the fries two at a time.
//
// What is eaten is built from its recipe (dish-models.mjs); nothing is eaten for the books until the
// last bite (``finish``: the page tells the city it was used).
//
// What is held in the hand itself (a glass, a bagel, a burger) is carried as anything else is
// (carry.mjs, docs/149): in one steady place, moving with the arm; it leaves it only for a mouthful,
// only while the command is held, and goes back if that is let go of before the bite. A fork, a spoon
// and a plate are placed each frame and the hands reached to them. Seated in first person the walker
// is not drawn, but what is eaten still comes up under the view and tips.

import { activeFigure, createLimbIK, limbBones } from "./climb-pose.mjs";
import { makeDish } from "./dish-models.mjs";
import { makeUtensil, VESSELS } from "./tableware.mjs";
import { createStream, tiltToReach } from "./liquid.mjs";
import { createCarrier, solveMouth } from "./carry.mjs";
import { drinkHold, foodHold } from "./eat-grip.mjs";
import { trianglesOfObject } from "./grip-shape.mjs";

//: How long each part of a mouthful takes (s).
export const EAT_TIMES = { raise: 0.6, tip: 0.45, sip: 1.1, untip: 0.35, lower: 0.55, bite: 0.28, pull: 0.25, chew: 1.7, swallow: 0.45, reach: 0.5, scoop: 0.35, saw: 1.0, mouth: 0.25 };
//: A sip (m³): 25 ml, a gulp of water is about that.
export const SIP_M3 = 25e-6;
//: The parts of a mouthful before anything is in the mouth: let go of in one of these, it is not
//: taken, and what is held is lowered again.
const BEFORE = new Set(["raise", "tip"]);

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

//: The plan of a mouthful, by what it is (pure: tests/city_eat_play.test.mjs): the phases in
//: order, [name, seconds], and what happens at the end of which.
export function mouthfulPlan(action) {
  const T = EAT_TIMES;
  switch (action) {
    case "sip": return [["raise", T.raise], ["tip", T.tip], ["sip", T.sip], ["untip", T.untip], ["lower", T.lower], ["swallow", T.swallow]];
    case "straw": return [["raise", T.raise], ["sip", T.sip], ["lower", T.lower], ["swallow", T.swallow]];
    case "bite": return [["raise", T.raise], ["bite", T.bite], ["pull", T.pull], ["lower", T.lower], ["chew", T.chew], ["swallow", T.swallow]];
    case "cut": return [["reach", T.reach], ["saw", T.saw], ["raise", T.raise], ["mouth", T.mouth], ["pull", T.pull], ["lower", T.lower], ["chew", T.chew], ["swallow", T.swallow]];
    case "scoop": return [["reach", T.reach], ["scoop", T.scoop], ["raise", T.raise], ["mouth", T.mouth], ["pull", T.pull], ["lower", T.lower], ["chew", T.chew], ["swallow", T.swallow]];
    case "spoon": return [["reach", T.reach], ["scoop", T.scoop], ["raise", T.raise], ["mouth", T.mouth], ["pull", T.pull], ["lower", T.lower], ["swallow", T.swallow]];
    case "pick": return [["reach", T.reach], ["raise", T.raise], ["bite", T.bite], ["pull", T.pull], ["lower", T.lower], ["chew", T.chew], ["swallow", T.swallow]];
    default: return [];
  }
}
//: What a part of a dish is eaten by (pure): sip, straw, bite (held to the mouth), cut (knife and
//: fork), scoop (a fork or chopsticks), spoon, or pick (a hand).
export function actionFor(part, tool) {
  if (part.kind === "drink") return tool === "straw" ? "straw" : "sip";
  if (part.kind === "bite") return tool === "hand" ? "bite" : part.cutPiece ? "cut" : "scoop";
  if (part.kind === "pieces") return tool === "hand" || tool === "chopsticks" ? (tool === "hand" ? "pick" : "scoop") : "scoop";
  if (part.kind === "pool" || part.kind === "spoonfuls") return "spoon";
  return tool === "spoon" ? "spoon" : "scoop";
}
//: The next part of a dish to eat: the one with the most left of it (so a plate is eaten round,
//: the steak and its frites together), drinks alone; null when it is all eaten.
export function nextPart(food) {
  // (Any not done, even one whose share left reads 0: it is finished by eating it.)
  let best = null, bl = -Infinity;
  for (const p of food) { if (p.done()) continue; const l = p.left(); if (l > bl + 1e-9) { bl = l; best = p; } }
  return best;
}
//: What is held in which hand for a dish (pure): {R, L} of a utensil kind, "food" or "vessel".
export function handsFor(form, tool, { seated = false } = {}) {
  if (form === "drink") return { R: "vessel", L: null };
  if (tool === "hand") return { R: "food", L: seated ? null : "plate" };
  if (tool === "fork_knife") return seated ? { R: "knife", L: "fork" } : { R: "fork", L: "plate" };
  const u = tool === "chopsticks" ? "chopsticks" : tool === "spoon" ? "spoon" : "fork";
  return seated ? { R: u, L: form === "noodle_soup" ? "spoon" : null } : { R: u, L: "plate" };
}

//: ``madeOf(item)``: the plate as a cook made it (plated.mjs madeFrom, with a ``sig``), or null for
//: the dish as the recipe has it.
export function createEatPlay({ THREE, ctx, R, notify = () => {}, finish = async () => true, tableAhead = () => null, seated = () => false, firstPerson = () => false, madeOf = () => null, ownHand = null }) {
  const ik = createLimbIK(THREE);
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const Q = () => new THREE.Quaternion();
  const root = new THREE.Group(); root.name = "eating";
  const kept = new Map();   // item -> its dish part-eaten (put away and taken out again)
  let cur = null, bones = null, bonesKey = null;
  let holding = false, queued = 0;
  const streamMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.85 });
  const stream = createStream(THREE, streamMat);
  root.add(stream.mesh);

  const carrier = createCarrier({ THREE, ctx, H: R.handling.grip.hand, figure: () => activeFigure(ctx.avatar), ownHand });

  // ---- the body's frame ------------------------------------------------------------------------------
  const av = () => ctx.avatar;
  const fwd = () => V(0, 0, 1).applyQuaternion(av().quaternion).setY(0).normalize();
  const left = () => V(1, 0, 0).applyQuaternion(av().quaternion).setY(0).normalize();
  const UP = V(0, 1, 0);
  //: A point ``right`` m to the walker's right, ``up`` m over its feet, ``ahead`` m in front.
  const at = (right, up, ahead) => av().position.clone().addScaledVector(left(), -right).addScaledVector(fwd(), ahead).setY(av().position.y - ctx.standY + up);
  function rig() {
    const a = av(), key = a.getObjectByName?.("imported-realistic-demo-character")?.uuid || a.children.length;
    if (bones && bonesKey === key) return bones;
    bones = limbBones(a); bonesKey = key;
    const fig = a.getObjectByName?.("imported-realistic-demo-character") || a;
    const jaw = fig.getObjectByName?.("mixamorigJaw") || fig.getObjectByName?.("Jaw") || fig.getObjectByName?.("jaw") || null;
    bones.jaw = jaw;
    return bones;
  }
  //: Where the mouth is: before the head (or, in first person, just under the eyes and out from
  //: them, past the camera's near plane).
  function mouth() {
    // (Past the eyes' near plane while the arms are drawn from them: fp-arms.mjs EYE_NEAR_M.)
    if (firstPerson() && ctx.camera) { const c = ctx.camera(); const p = c.getWorldPosition(V()); return p.addScaledVector(UP, -0.1).addScaledVector(fwd(), 0.3); }
    return mouthOf();
  }
  //: Where the lips of the figure drawn are, in its head bone's frame, off its own skin (found once a
  //: figure; null for one whose skin says nothing). The nose is what stands furthest out in the middle
  //: of a face, the mouth a little under it: taken as so far from the head bone, whose place in the
  //: head is each skeleton's own, a bagel went to the bridge of the nose.
  const lipsAt = new WeakMap(), LIPS_UNDER_NOSE_M = 0.033;
  function lipsOf(head) {
    if (lipsAt.has(head)) return lipsAt.get(head);
    let skin = null, out = null;
    av().traverse((o) => { if (o.isSkinnedMesh && o.userData.slot === "body" && o.skeleton.bones.includes(head)) skin = o; });
    const G = skin?.geometry, P = G?.getAttribute("position"), I = G?.getAttribute("skinIndex"), W = G?.getAttribute("skinWeight");
    if (P && I && W) {
      const hi = skin.skeleton.bones.indexOf(head), v = V(), mid = [];
      for (let i = 0; i < P.count; i += 1) {
        let on = false;
        for (let k = 0; k < 4 && !on; k += 1) on = I.getComponent(i, k) === hi && W.getComponent(i, k) > 0.5;
        if (on && Math.abs(v.fromBufferAttribute(P, i).applyMatrix4(skin.bindMatrix).x) < 0.01) mid.push([v.x, v.y, v.z]);
      }
      const nose = mid.reduce((b, p) => (!b || p[2] > b[2] ? p : b), null);
      if (nose) {
        const y = nose[1] - LIPS_UNDER_NOSE_M, z = mid.reduce((m, p) => (Math.abs(p[1] - y) < 0.006 ? Math.max(m, p[2]) : m), -Infinity);
        if (z > nose[2] - 0.05) out = V(0, y, z).applyMatrix4(skin.skeleton.boneInverses[hi]);
      }
    }
    lipsAt.set(head, out);
    return out;
  }
  function mouthOf() {
    const B = rig();
    if (B.head) {
      const lips = lipsOf(B.head);
      if (lips) return B.head.localToWorld(V().copy(lips));
      const h = B.head.getWorldPosition(V()); return h.addScaledVector(UP, 0.06).addScaledVector(fwd(), 0.095);
    }
    return at(0, 1.58, 0.1);
  }

  // ---- holding things --------------------------------------------------------------------------------

  //: A thing's pose in the world from a frame: ``z`` its +z (unit), ``y`` its +y, at ``p``.
  function poseOf(obj, p, z, y = UP) {
    const Z = z.clone().normalize(), X = V().crossVectors(y, Z).normalize(), Y = V().crossVectors(Z, X);
    obj.position.copy(p);
    obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    obj.updateMatrixWorld(true);
  }
  //: Where a hand holds a thing, in the thing's frame: the palm's contact point ``c``, the way the
  //: fingers point ``f`` and the way the palm faces ``n``; and how far the fingers close.
  function gripOf(obj, hand) {
    // A plate (or a bowl, a basket) on the flat of the left hand, the fingers ahead under it and a
    // little inward, as a waiter's are (straight across you, the wrist was bent to both its limits).
    return { c: V(-0.02, -0.002, 0.02), f: V(0.36, 0, -0.93), n: V(0, 1, 0), curl: 0.15 };
  }
  //: The world targets for a hand gripping ``obj``: its wrist, the way its fingers point and its
  //: thumb side.
  function handOn(obj, hand) {
    // (A piece picked up: between the finger ends, the hand as the reach has turned it.)
    if (obj.userData.pinch) { const { f, a } = obj.userData.pinch; return { wrist: obj.getWorldPosition(V()).addScaledVector(f, -0.165), f, a, curl: 0.4 }; }
    const g = gripOf(obj, hand), q = obj.getWorldQuaternion(Q()), p = obj.getWorldPosition(V());
    const c = g.c.clone().applyQuaternion(q).add(p), f = g.f.clone().applyQuaternion(q), n = g.n.clone().applyQuaternion(q);
    // The thumb's side: f x n for a right hand, n x f for a left.
    const a = hand === "R" ? V().crossVectors(f, n) : V().crossVectors(n, f);
    return { wrist: c.addScaledVector(f, -0.075).addScaledVector(n, -0.022), f, a, curl: g.curl };
  }

  // ---- what is in hand -------------------------------------------------------------------------------

  //: The thing now in the hand (an item id that is food or drink), or null: what is held follows.
  function sync(item) {
    if (cur?.item === item) return;
    if (cur) putAway();
    if (!item) return;
    const it = R.items[item];
    if (!it || it.kind !== "prepared_food") return;
    let made = null;
    try { made = madeOf(item); } catch { made = null; }
    const key = made ? `${item}|${made.sig || ""}` : item;
    const dish = kept.get(key) || makeDish(THREE, R, item, made ? { made } : {});
    kept.set(key, dish);
    begin(item, dish);
  }
  function putAway() {
    if (!cur) return;
    root.remove(cur.dish.group);
    for (const u of Object.values(cur.tools)) if (u) root.remove(u);
    for (const o of [cur.held, cur.carry, cur.pinch, ...cur.loose]) if (o) root.remove(o);   // (the food itself too: put away, it was left hanging in the air)
    stream.mesh.visible = false;
    cur = null;
  }
  function begin(item, dish) {
    const scene = av().parent;
    if (root.parent !== scene) scene?.add(root);
    const sit = seated() && tableAhead();
    const hands = handsFor(dish.form, dish.tool, { seated: Boolean(sit) });
    cur = { item, key: dish.made ? `${item}|${dish.made.sig || ""}` : item, dish, sit, hands, hold: null, st: null, tools: {}, loose: [], action: null, phase: 0, t: 0, next: null, part: null, carry: null, held: null, gulp: 0, chew: 0, bitten: 0 };
    root.add(dish.group);
    for (const side of ["R", "L"]) {
      const k = hands[side];
      if (k && !["food", "vessel", "plate"].includes(k)) { const u = makeUtensil(THREE, k); root.add(u); cur.tools[side] = u; }
    }
    // A food held in the hand: the first part taken off its plate (a burger, a slice), its plate
    // left on the table or put away. (Fries, wings: picked from the basket one by one.)
    const first = nextPart(dish.food);
    if (hands.R === "food" && first?.kind === "bite") { hands.L = null; takeUp(first); }
    if (dish.form === "drink") hold(dish.group, drinkHold(item, R.items[item].kg ?? 0.4, dish.vessel.userData.vessel));
    carrier.reset();
  }
  //: ``obj`` in the hand by ``how`` (eat-grip.mjs): carried from when the body is next posed.
  function hold(obj, how) { cur.hold = { obj, ...how, lift: 0 }; cur.st = null; obj.visible = false; }
  //: Into the hand: ``part`` (a food's group) out of the dish, held by it as a food is held.
  function takeUp(part) {
    if (!part?.group) return;
    cur.part = part;
    const g = part.group;
    const wrap = new THREE.Group(); wrap.name = "held-food";
    // Turned so the edge it is bitten from (its ``front``) is toward the mouth (the wrap's +z),
    // and held by its middle.
    const [fx, fz] = part.front || [0, 1];
    wrap.add(g); g.position.set(0, 0, 0); g.quaternion.setFromAxisAngle(UP, -Math.atan2(fx, fz));
    wrap.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g), size = box.getSize(V()), mid = box.getCenter(V());
    g.position.set(-mid.x, -box.min.y, -mid.z);
    root.add(wrap);
    cur.held = wrap;
    const it = R.items[cur.item], two = part.hands === 2;
    hold(wrap, foodHold(cur.item, Math.max(0.05, (it.kg ?? 0.3) * (two ? 0.8 : 0.6)), trianglesOfObject(THREE, wrap), two));
  }

  // ---- U ---------------------------------------------------------------------------------------------

  //: Whether the command to eat is being held now: a mouthful after another while it is.
  function press(down) { if (!cur) { holding = false; return false; } holding = Boolean(down); return true; }
  //: One mouthful, asked for outright (a button of the panel, a chip): taken to its end.
  function once() { if (!cur) return false; queued = 1; return true; }

  function startMouthful() {
    const part = cur.held ? cur.part : nextPart(cur.dish.food);
    if (!part || part.done()) return false;
    const action = cur.held ? "bite" : actionFor(part, cur.dish.tool);
    cur.action = action; cur.part = part; cur.phase = 0; cur.t = 0; cur.plan = mouthfulPlan(action);
    cur.sipFrom = null; cur.from = cur.hold?.lift ?? 0;
    if (cur.hold) cur.hold.bite = null;
    return true;
  }

  // ---- each frame -----------------------------------------------------------------------------------

  function step(dt) {
    if (!cur) return;
    const c = cur;
    if (!c.action && (queued > 0 || holding)) {
      c.asked = queued > 0; queued = 0;
      if (!startMouthful()) { done(); return; }
    }
    // Let go of: what has not reached the mouth goes back down; a sip ends where it is.
    if (c.action && c.hold && !holding && !c.asked) {
      const ph = c.plan[c.phase][0];
      if (BEFORE.has(ph)) { c.action = null; c.sipFrom = null; c.extra = 0; }
      else if (ph === "sip") { c.t = 0; c.phase += 1; }
    }
    if (c.action) {
      c.t += dt;
      while (c.action && c.t >= c.plan[c.phase][1]) { c.t -= c.plan[c.phase][1]; endPhase(c.plan[c.phase][0]); c.phase += 1; if (c.phase >= c.plan.length) { c.action = null; if (finished()) { done(); return; } } }
    }
    place(dt);
  }
  const finished = () => cur.dish.food.every((p) => p.done());
  async function done() {
    const item = cur.item;
    kept.delete(cur.key || item);
    putAway();
    holding = false; queued = 0;
    await finish(item);
  }
  //: At the end of a phase, what it did: the bite taken, the forkful cut off, the sip swallowed.
  function endPhase(name) {
    const c = cur, p = c.part;
    if (name === "bite") {
      if (c.carry) { root.remove(c.carry); c.carry = null; }
      else if (p.bite) p.bite();
      c.bitten += 1;
    }
    if (name === "saw") { const r = p.cutPiece?.(0.028); if (r) { c.carry = r.piece; root.add(c.carry); } }
    if (name === "scoop") {
      const big = p.list?.[0], size = big ? new THREE.Box3().setFromObject(big).getSize(V()) : null;
      if (big && Math.max(size.x, size.z) > 0.045 && c.dish.tool !== "chopsticks") {
        // Too big for a forkful (an egg, a rasher): a forkful of it off it, it smaller.
        const piece = big.clone(); piece.scale.multiplyScalar(0.04 / Math.max(size.x, size.z)); c.carry = piece; root.add(piece);
        big.scale.multiplyScalar(0.7); if (Math.max(size.x, size.z) * 0.7 < 0.03) p.take();
      } else { const got = p.take?.(); if (got) { c.carry = got.isObject3D ? got : null; if (c.carry) root.add(c.carry); } }
    }
    if (name === "reach" && c.action === "pick") { const got = p.take?.(); if (got) { c.carry = got; root.attach(got); } }
    if (name === "mouth") { if (c.carry) { root.remove(c.carry); c.carry = null; } }
    if (name === "chew" || name === "swallow") c.chew = 0;
  }

  //: Where everything is this frame.
  function place(dt) {
    const c = cur, dish = c.dish;
    const M = mouth(), F = fwd(), Lf = left(), Rt = Lf.clone().negate();
    const ph = c.action ? c.plan[c.phase][0] : null, u = c.action ? ease(c.t / c.plan[c.phase][1]) : 0;
    const name = c.action;
    const away = F.clone().negate();   // a thing's front toward the walker
    // Where the dish is: on the table in front, or held (a plate on the left hand at the chest).
    dish.group.visible = true;
    if (c.sit) {
      const T = c.sit;
      poseOf(dish.group, T.point, T.toward ? T.toward.clone() : away);
    } else if (c.held) {
      // (The food is in the hand: its plate is not carried about.)
      dish.group.visible = false;
    } else if (c.hands.L === "plate") {
      // (At the height of the elbow bent square: lower, the arm hung straight and the wrist was wrung.)
      poseOf(dish.group, at(-0.12, 1.12, 0.34), away);
    } else if (dish.form === "drink") {
      // (Placed below with the glass.)
    } else {
      poseOf(dish.group, at(0, 1.0, 0.34), away);
    }
    // Rest places (between mouthfuls): a glass at the chest, a food at the chest, utensils over the plate.
    const restR = c.sit ? c.sit.point.clone().addScaledVector(Rt, 0.17).addScaledVector(F, -0.12).setY(c.sit.point.y + 0.12) : c.hands.L === "plate" ? at(0.03, 1.21, 0.32) : at(0.15, 1.04, 0.3);
    const restL = c.sit ? c.sit.point.clone().addScaledVector(Lf, 0.17).addScaledVector(F, -0.12).setY(c.sit.point.y + 0.12) : at(-0.12, 1.06, 0.3);
    let streamOn = false;

    // ---- in the hand itself: a drink, a food ----
    // How far it is from where it is carried to the mouth (``lift``), how far a glass is tipped, and
    // where a bite is in its going in and coming away; put there with the arm in poseHeld().
    if (c.hold) {
      const K = c.hold, up = (k) => c.from + (1 - c.from) * k;
      let tilt = 0; K.ahead = 0; K.down = 0;
      if (!name) K.lift = Math.max(0, K.lift - dt / EAT_TIMES.lower);   // (let go of on the way up)
      if (dish.form === "drink") {
        const spec = dish.vessel.userData.vessel, D = dish.drink;
        const need = name === "sip" ? tiltToReach(spec.inner, D.v) : 0;
        if (name) c.sipFrom ??= D.v;
        if (ph === "raise") { K.lift = up(u); tilt = need * 0.25 * u; }
        else if (ph === "tip") { K.lift = 1; tilt = need * (0.25 + 0.75 * u); }
        else if (ph === "sip") {
          K.lift = 1;
          // On past where it reaches the rim, a little at a time: tipped further while it runs slower
          // than a sip's pace (30 ml/s), back while faster, and back to the rim once a sip is in.
          const sipped = c.sipFrom - D.v >= SIP_M3;
          c.extra = Math.max(0, (c.extra || 0) + dt * (sipped ? -0.5 : D.flow < 3e-5 ? 0.12 : -0.2));
          tilt = Math.min(Math.PI * 0.62, need + c.extra);
          if (name === "straw") { D.v = Math.max(0, D.v - SIP_M3 * dt / EAT_TIMES.sip); tilt = 0; }
        } else if (ph === "untip") { K.lift = 1; tilt = (c.lastTilt ?? need) * (1 - u); c.extra = 0; }
        else if (ph === "lower") K.lift = 1 - u;
        else if (ph) K.lift = 0;
        if (ph === "swallow") { c.gulp = Math.sin(Math.PI * u); c.sipFrom = null; }
        if (!name && c.lastTilt) { tilt = Math.max(0, c.lastTilt - dt * 4); c.lastTilt = tilt; } else if (name && ph !== "untip") c.lastTilt = tilt;
        K.tilt = tilt;
        K.flow = D.step(dt, tilt);
        dish.drinkMesh.update(D);
        if (dish.vessel.userData.ice) dish.vessel.userData.ice.position.y = Math.min(0, D.level() - spec.rim * 0.8);
        if (K.flow > 0) streamOn = true;
      } else {
        if (ph === "raise") K.lift = up(u);
        else if (ph === "bite") { K.lift = 1; K.ahead = -0.012 * Math.sin(Math.PI * u); }
        else if (ph === "pull") { K.lift = 1; K.ahead = 0.05 * u; K.down = 0.03 * u; }
        else if (ph === "lower") { K.lift = 1 - u; K.ahead = 0.05; K.down = 0.03; }
        else if (ph) K.lift = 0;
        if (ph === "chew") c.chew += dt;
        if (ph === "swallow") c.gulp = Math.sin(Math.PI * u);
      }
      // (Nobody to pose it on -- the walker not drawn, from its own eyes at a table: put by itself.)
      if (K.waits) putHeld(K);
      K.waits = true;
      if (c.held && c.part.done() && !c.action && K.lift <= 0) {
        // On to the next (the other half of the sandwich, the next taco): or all eaten.
        root.remove(c.held); c.held = null; c.hold = null; c.st = null;
        const nx = nextPart(dish.food);
        if (nx) takeUp(nx);
      }
    }

    // ---- utensils: a fork, a knife, a spoon, chopsticks ----
    const tool = c.tools.R, other = c.tools.L;
    if (tool) {
      const part = c.part, tgt = part && name && ["cut", "scoop", "spoon"].includes(name) ? targetOf(part) : null;
      const restTip = restR.clone();
      // (Inward from its own side, and down: straight ahead of you the wrist was bent back to its limit.)
      const down = V().copy(F).multiplyScalar(0.35).addScaledVector(Lf, 0.5).addScaledVector(UP, -0.8).normalize(), downL = V().copy(F).multiplyScalar(0.35).addScaledVector(Rt, 0.5).addScaledVector(UP, -0.8).normalize();
      // (To the mouth from the hand's own side: from straight ahead, the hand had to point back at you.)
      const toFace = V().copy(away).multiplyScalar(0.5).addScaledVector(Lf, 0.85).addScaledVector(UP, 0.12).normalize();
      let tip = restTip, dir = V().copy(F).multiplyScalar(0.35).addScaledVector(Lf, 0.65).addScaledVector(UP, -0.65).normalize();
      // In the cut, the fork (left hand) holds and the knife (right) saws; then the fork carries.
      const carrier = name === "cut" && other ? other : tool;
      if (name && tgt) {
        const over = tgt.clone().addScaledVector(UP, 0.05);
        if (ph === "reach") { tip = restTip.clone().lerp(over, u); }
        else if (ph === "saw" || ph === "scoop") { tip = ph === "saw" ? tgt.clone().addScaledVector(Rt, 0.03).addScaledVector(F, 0.012 * Math.sin(c.t * 18)) : tgt.clone().addScaledVector(away, 0.02 * u).addScaledVector(UP, -0.006 * Math.sin(Math.PI * u)); dir = down.clone(); }
        else if (ph === "raise" || ph === "mouth" || ph === "pull" || ph === "lower") { if (carrier === tool) { const atMouth = M.clone().addScaledVector(F, ph === "mouth" ? -0.03 * u : 0); tip = ph === "raise" ? tgt.clone().lerp(atMouth, u) : ph === "mouth" ? atMouth : ph === "pull" ? M.clone().addScaledVector(F, 0.04 * u) : M.clone().addScaledVector(F, 0.04).lerp(restTip, u); dir = ph === "lower" ? down.clone().lerp(toFace, 1 - u).normalize() : toFace.clone(); } else { tip = restTip.clone(); } }
        if (ph === "chew") c.chew += dt;
        if (ph === "swallow") c.gulp = Math.sin(Math.PI * u);
      }
      placeUtensil(tool, tip, name === "spoon" && ["raise", "mouth"].includes(ph) ? V().copy(toFace).setY(0).normalize() : dir, dt);
      // The fork in the left hand: holding the food while the knife cuts, then to the mouth.
      if (other) {
        let ltip = restL.clone(), ldir = downL.clone();
        if (name === "cut" && tgt) {
          const pin = tgt.clone().addScaledVector(Lf, 0.015);
          if (ph === "reach") ltip = restL.clone().lerp(pin, u);
          else if (ph === "saw") ltip = pin.clone();
          else if (["raise", "mouth", "pull", "lower"].includes(ph)) {
            const atMouth = M.clone().addScaledVector(F, ph === "mouth" ? -0.03 * u : 0);
            ltip = ph === "raise" ? pin.clone().lerp(atMouth, u) : ph === "mouth" ? atMouth : ph === "pull" ? M.clone().addScaledVector(F, 0.04 * u) : M.clone().addScaledVector(F, 0.04).lerp(restL, u);
            ldir = ph === "lower" ? downL : V().copy(away).multiplyScalar(0.5).addScaledVector(Rt, 0.85).addScaledVector(UP, 0.12).normalize();
          }
        }
        placeUtensil(other, ltip, ldir, dt);
      }
      // What is on the fork goes with its tip.
      if (c.carry) { const holder = carrier; const t = holder.localToWorld(V(...holder.userData.utensil.tip)); c.carry.position.copy(t).addScaledVector(UP, 0.006); c.carry.quaternion.copy(holder.getWorldQuaternion(Q())); }
      c.objR = tool; c.objL = other || null; c.carrier = carrier;
    }

    // ---- a piece picked up by hand (fries, a wing, a nigiri) ----
    if (!tool && !c.held && name === "pick") {
      const part = c.part, tgt = targetOf(part) || restR;
      let p = restR.clone();
      if (ph === "reach") p = restR.clone().lerp(tgt, u);
      else if (ph === "raise") p = tgt.clone().lerp(M.clone().addScaledVector(F, 0.02), u);
      else if (ph === "bite") p = M.clone().addScaledVector(F, 0.02 - 0.015 * Math.sin(Math.PI * u));
      else if (ph === "pull") p = M.clone().addScaledVector(F, 0.02 + 0.04 * u);
      else if (ph === "lower") p = M.clone().addScaledVector(F, 0.06).lerp(restR, u);
      if (ph === "chew") c.chew += dt;
      if (ph === "swallow") c.gulp = Math.sin(Math.PI * u);
      if (!c.pinch) { c.pinch = new THREE.Object3D(); c.pinch.userData.pinch = { f: V(), a: V() }; root.add(c.pinch); }
      // Down over the plate with the thumb on the inside; up at the mouth the fingers toward it.
      const near = ph === "raise" ? u : ph === "bite" || ph === "pull" ? 1 : ph === "lower" ? 1 - u : 0, P = c.pinch.userData.pinch;
      P.f.set(0, 0, 0).addScaledVector(Lf, 0.25 + 0.45 * near).addScaledVector(UP, -0.7 + 1.1 * near).addScaledVector(F, 0.65 - 1.15 * near).normalize();
      P.a.set(0, 0, 0).addScaledVector(Lf, 0.8 - 0.8 * near).addScaledVector(UP, 0.25 + 0.3 * near).addScaledVector(F, -0.8 * near);
      poseOf(c.pinch, p, away);
      if (c.carry) { c.carry.position.copy(p); c.carry.quaternion.copy(c.pinch.quaternion); }
      c.objR = c.pinch;
    } else if (!tool) c.objR = null;

    // The plate on the left hand, standing.
    c.objL = c.hands.L === "plate" && !c.sit ? (dish.vessel || dish.group) : c.objL || null;
    if (!streamOn) stream.set(V(), V(), 0, V());
    if (!c.action) { c.chew = 0; c.gulp = 0; }
  }
  const goal = { k: 0, p: V(), q: Q(), swivel: { R: 0.3, L: 0.3 } }, qB = Q(), qT = Q(), RIGHT = V(1, 0, 0), lipAt = V(), biteAt = V();
  //: Where what is held is to be: at a table over its own side of the plate; its ``lift`` of the way
  //: to the mouth, the lip on the lower lip or the next bite between the teeth.
  function aimHeld(K, st) {
    const c = cur;
    av().getWorldQuaternion(qB);
    goal.k = 0; goal.swivel.R = st?.carry.swivel.R ?? 0.3; goal.swivel.L = st?.carry.swivel.L ?? 0.3;
    if (c.sit) {
      const T = c.sit.point, two = K.plan.passive.hands.length === 2;
      goal.k = 1; goal.p.copy(T).addScaledVector(left(), two ? 0 : -0.17).addScaledVector(fwd(), -0.12); goal.p.y = T.y + 0.12;
      goal.q.copy(qB).multiply(st ? st.turn : qT.set(0, 1, 0, 0));
    }
    const k = K.lift, L = K.mouth;
    if (k <= 0 || !L) return goal;
    // (The mouth's own turn: a glass tipped about the walker's right, toward it.)
    qT.fromArray(L.turn); if (K.tilt) qT.premultiply(q1.setFromAxisAngle(RIGHT, -K.tilt)); qT.premultiply(qB);
    const M = mouth();
    if (K.rim) lipAt.fromArray(K.rim).applyQuaternion(q1.set(0, 1, 0, 0)).applyQuaternion(q2.setFromAxisAngle(RIGHT, -(K.tilt || 0))).applyQuaternion(qB), M.addScaledVector(UP, -0.012).addScaledVector(fwd(), 0.006).sub(lipAt);
    else {
      // (Found once a mouthful: the next one's place, once this is bitten, is the next raise's.)
      if (!K.bite) {
        const part = c.part, n = part?.nextAt?.(), frame = n && (part.holder || part.frame?.() || part.group);
        K.bite = V();
        if (frame) { frame.updateWorldMatrix(true, false); K.obj.worldToLocal(frame.localToWorld(K.bite.set(n.x, n.y, n.z))); }
      }
      M.addScaledVector(fwd(), 0.012 + K.ahead).addScaledVector(UP, -K.down).sub(biteAt.copy(K.bite).applyQuaternion(qT));
    }
    if (goal.k > 0) { goal.p.lerp(M, k); goal.q.slerp(qT, k); } else { goal.k = k; goal.p.copy(M); goal.q.copy(qT); }
    for (const s of ["R", "L"]) if (L.swivel[s] !== undefined) goal.swivel[s] += (L.swivel[s] + (L.more[s] || 0) * (K.tilt || 0) - goal.swivel[s]) * k;
    return goal;
  }
  //: What is held put where it is to be with no arm to it.
  function putHeld(K) {
    const G = aimHeld(K, null);
    if (G.k < 1) { G.p.lerp(at(0.15, 1.04, 0.3), 1 - G.k); G.q.slerp(qT.set(0, 1, 0, 0).premultiply(qB), 1 - G.k); }
    K.obj.position.copy(G.p); K.obj.quaternion.copy(G.q); K.obj.visible = true; K.obj.updateMatrixWorld(true);
    pour(K);
  }
  //: The drink's own surface and stream, where the glass is: it runs over whichever side of the rim
  //: is toward you, however the hand has turned the glass about.
  function pour(K) {
    const dish = cur.dish;
    if (!K.rim) return;
    lipAt.copy(fwd()).negate().applyQuaternion(q1.copy(K.obj.quaternion).invert());
    const phi = Math.atan2(lipAt.x, lipAt.z);
    dish.drinkMesh.group.rotation.y = phi;
    if (!(K.flow > 0)) return;
    lipAt.set(Math.sin(phi) * K.rim[2], K.rim[1], Math.cos(phi) * K.rim[2]); dish.vessel.localToWorld(lipAt);
    stream.set(lipAt, mouth().addScaledVector(fwd(), -0.01).addScaledVector(UP, -0.004), K.flow, fwd().negate());
    streamMat.color.copy(dish.drinkMesh.parts[0].mesh.material.color);
  }
  //: What is held, and the arms that hold it, after the walking clip.
  function poseHeld(K, dt) {
    const c = cur, fig = activeFigure(av());
    if (!c.st || c.st.fig !== fig) {
      c.st = carrier.take({ facts: K.facts, plan: K.plan, wraps: [], shape: K.shape });
      const arm = c.st && carrier.armsNow(fig), S = K.shape;
      if (arm) { const t = arm.R.S[1], m = av().worldToLocal(mouthOf()); K.mouth = solveMouth({ arm, wraps: c.st.wraps, shape: S, mouth: [0, Math.max(t * 0.98, Math.min(t * 1.2, m.y * (av().scale.y || 1) + ctx.standY)), Math.max(0.08, Math.min(0.24, m.z))], carried: c.st.wraps.map((w) => c.st.carry.joints[w.side]), ...(K.rim ? { rim: K.rim } : { bite: [S.min[0] + S.size[0] / 2, S.min[1] + S.size[1] / 2, S.min[2] + S.size[2]] }) }); }
    }
    if (!c.st) { putHeld(K); return; }
    K.waits = false; K.obj.visible = true;
    const G = aimHeld(K, c.st);
    carrier.pose(K.obj, c.st, dt, { goal: G.k > 0 ? G : null });
    pour(K);
  }

  //: The world point a part is eaten from next.
  function targetOf(part) {
    const n = part.nextAt?.();
    if (!n) return null;
    const frame = part.frame?.() || part.group;
    return frame ? frame.localToWorld(V(n.x, n.y, n.z)) : null;
  }
  //: A utensil with its working tip at ``tip``, pointing along ``dir``, its top face up.
  //: (It turns there in ``TURN_S`` or so, in the walker's own frame: pointed the new way at once, from
  //: the plate to the mouth, the arm was thrown out straight for a moment to follow it.)
  const TURN_S = 0.1;
  function placeUtensil(u, tip, dir, dt = 0) {
    const kit = u.userData.utensil, d = dir.clone().normalize(), body = av().getWorldQuaternion(Q());
    if (kit.way) { d.copy(kit.way.lerp(d.applyQuaternion(body.clone().invert()), 1 - Math.exp(-dt / TURN_S)).normalize()).applyQuaternion(body); }
    else kit.way = d.clone().applyQuaternion(body.clone().invert());
    const side = V().crossVectors(UP, d);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const y = V().crossVectors(d, side).normalize();
    u.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, y, d));
    const off = V(...u.userData.utensil.tip).applyQuaternion(u.quaternion);
    u.position.copy(tip).sub(off);
    u.updateMatrixWorld(true);
  }

  // ---- the body ----------------------------------------------------------------------------------------

  const q1 = Q(), q2 = Q();
  //: Bend the walker to what it holds (after the walking clip). True when the arms are its.
  function pose(dt = 1 / 60) {
    if (!cur || !av().visible) return Boolean(cur);
    const B = rig(), c = cur;
    if (c.hold) poseHeld(c.hold, dt);
    const reachTo = (side, obj) => {
      const rest = obj && carrier.arms.restOf(activeFigure(av()), side);
      if (!rest) return;
      const kit = obj.userData.utensil;
      if (kit) {
        // The hand goes to the handle its own easiest way, then the fork is where the hand has it.
        const p = obj.localToWorld(V(...kit.grip)), d = V(0, 0, 1).applyQuaternion(obj.getWorldQuaternion(Q()));
        kit.round = carrier.arms.onRod(rest, p, d, 0.35, kit.round ?? null, dt);
        ik.grip(rest.B.hand, 0.7);
        const by = carrier.arms.rodAt(rest, V()).sub(p);
        obj.position.add(by); obj.updateMatrixWorld(true);
        if (c.carry && obj === c.carrier) c.carry.position.add(by);
        return;
      }
      const h = handOn(obj, side);
      carrier.arms.set(rest, h.wrist, h.f, h.a, 0.35);
      ik.grip(rest.B.hand, h.curl);
    };
    av().updateMatrixWorld(true);
    reachTo("R", c.objR);
    reachTo("L", c.objL);
    // The head: forward into a bite, back with a tipped glass; the jaw chewing, a swallow.
    const side = left().negate();
    const ph = c.action ? c.plan[c.phase][0] : null, u = c.action ? Math.min(1, c.t / c.plan[c.phase][1]) : 0;
    let nod = 0, jaw = 0;
    if (ph === "bite" || ph === "mouth") { nod = 0.14 * Math.sin(Math.PI * u); jaw = Math.sin(Math.PI * Math.min(1, u * 1.3)); }
    if (c.action === "sip" && ["tip", "sip", "untip"].includes(ph)) nod = -0.4 * Math.min(1, (c.lastTilt || 0) / 1.4);
    if (c.chew > 0) { jaw = 0.35 + 0.35 * Math.sin(c.chew * 2 * Math.PI * 1.8); nod += 0.03 * Math.sin(c.chew * 2 * Math.PI * 1.8); }
    if (c.gulp) nod += 0.06 * c.gulp;
    // (About the walker's right a positive turn lifts the face: a nod forward is negative.)
    if (B.head) ik.turnAbout(B.head, side, -nod);
    if (B.neck && c.gulp) ik.turnAbout(B.neck, side, 0.04 * c.gulp);
    if (B.jaw && jaw) ik.turnAbout(B.jaw, side, -0.22 * jaw);
    return true;
  }

  return {
    sync, press, once, step, pose, root,
    //: Whether ``ray`` meets what is in your hands (only what is drawn: a plate put by is not).
    hit(ray) { return Boolean(cur) && ray.intersectObject(root, true).some((h) => { for (let o = h.object; o; o = o.parent) if (!o.visible) return false; return true; }); },
    //: What the arms are doing for it (carry.mjs), and the thing in the hand itself.
    get joints() { return carrier.joints; },
    get inHand() { return cur?.hold?.obj || null; },
    get hold() { return cur?.hold || null; },
    get active() { return Boolean(cur); },
    get busy() { return Boolean(cur?.action); },
    get what() { return cur ? { item: cur.item, form: cur.dish.form, tool: cur.dish.tool, action: cur.action, phase: cur.action ? cur.plan[cur.phase][0] : null, left: cur.dish.food.reduce((s, p) => s + p.left(), 0) / Math.max(1, cur.dish.food.length) } : null; },
    //: The hint for U here.
    hint() {
      if (!cur) return null;
      const f = cur.dish.form, t = cur.dish.tool;
      return { key: "Hold right click", label: f === "drink" ? "Drink" : t === "spoon" ? "Eat it by the spoonful" : "Eat" };
    },
    putAway, VESSELS,
  };
}
