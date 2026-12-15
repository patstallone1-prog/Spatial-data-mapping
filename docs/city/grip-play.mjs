// The grip in the page (docs/130-grip-engine.md): what you carry sits in your hands as grip.mjs
// planned it and grip-solve.mjs closed the fingers on it -- the thing at its rest attitude, each
// wrist brought to its place on it (two-bone reach), each hand turned to it, every finger bone
// laid along the solved wrap -- and its length is known to what it runs into.
//
// One held thing at a time (the player's). Solved wraps come from grips.json (fetched once, on
// the first thing held) or are solved here one a frame at most, kept in a capped cache
// (rules.json handling.grip.caps). Until a wrap is in, and for any thing with no plan, the
// viewer's old fixed pose stands (pose() returns false). Nothing is allocated per frame.
import { attitudeTurn, factsOf, gripPlan, holdsThrough } from "./grip.mjs";
import { createWrapCache, solvedGrip } from "./grip-solve.mjs";
import { activeFigure } from "./climb-pose.mjs";

const DIGITS = ["Index", "Middle", "Ring", "Pinky", "Thumb"];

//: The directions of a wrap's fifteen finger bones, as shares of the hand's own (f, n, a): what
//: grip-solve.mjs handParts lays out, without the hand's place.
export function wrapDirections(H, w) {
  const out = new Float32Array(45), g = w.g;
  for (let k = 0; k < 4; k += 1) { let th = 0; for (let j = 0; j < 3; j += 1) { th += g[k][j]; out[(k * 3 + j) * 3] = Math.cos(th); out[(k * 3 + j) * 3 + 1] = Math.sin(th); } }
  const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const d0 = nrm([0.75, 0.12, 0.62]), dOpp = nrm([0.35 - (g.lean || 0), 0.85, 0.1]);   // (f, n, a)
  const k0 = Math.max(-0.3, Math.min(1, g[4][0] / H.thumb_max[0]));
  const d1 = nrm([d0[0] * (1 - k0) + dOpp[0] * k0, d0[1] * (1 - k0) + dOpp[1] * k0, d0[2] * (1 - k0) + dOpp[2] * k0]);
  const ev = [1, -0.6, 0], dot = ev[0] * d1[0] + ev[1] * d1[1] + ev[2] * d1[2], e1 = nrm([ev[0] - d1[0] * dot, ev[1] - d1[1] * dot, ev[2] - d1[2] * dot]);
  let th = 0;
  for (let j = 0; j < 3; j += 1) {
    if (j) th += g[4][j];
    const c = Math.cos(th), s = Math.sin(th);
    out[(12 + j) * 3] = d1[0] * c + e1[0] * s; out[(12 + j) * 3 + 1] = d1[1] * c + e1[1] * s; out[(12 + j) * 3 + 2] = d1[2] * c + e1[2] * s;
  }
  return out;
}

//: ``ctx``: the page's (avatar, standY, solidAt). ``R`` rules, ``O`` objects.json, ``kit`` the
//: object kit (objects.mjs) or null. ``strength()`` the player's. ``fetchData()`` resolves grips.json.
export function createGripPlay({ THREE, ctx, R, O, kit = null, strength = () => 20, fetchData = null, notify = () => {}, movement = () => "walk" }) {
  const Gp = R.handling.grip, H = Gp.hand, C = Gp.caps;
  let data = null, asked = false, cache = createWrapCache(H, {}, { cap: C.cache, perFrame: C.solves_per_frame });
  const factsBy = new Map();
  const stats = { posed: 0, waited: 0, blocked: 0, released: 0, ms: 0, worst_ms: 0, frames: 0 };
  let cur = null;   // { sku, facts, got, key, holder, dirs: {passive: [..], active: [..]}, k, action, until, raised }
  const V3 = () => new THREE.Vector3(), Q4 = () => new THREE.Quaternion();
  const v1 = V3(), v2 = V3(), v3 = V3(), v4 = V3(), v5 = V3(), f0 = V3(), a0 = V3(), n0 = V3(), f1 = V3(), a1 = V3(), tA = V3(), tB = V3(), tE = V3(), bend = V3(), wristT = V3(), pole = V3();
  const q1 = Q4(), q2 = Q4(), q3 = Q4(), qA = Q4(), qO = Q4(), qT = Q4();
  const m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
  const rigs = new WeakMap();

  function setData(json) {
    data = json || { assets: {}, wraps: {} };
    cache = createWrapCache(H, data.wraps || {}, { cap: C.cache, perFrame: C.solves_per_frame });
    factsBy.clear();
    if (cur) { cur.facts = factsFor(cur.sku); cur.got = null; cur.planFor = null; }
  }
  function ask() {
    if (asked || !fetchData) return;
    asked = true;
    Promise.resolve().then(fetchData).then(setData).catch((error) => { console.warn("kerbside: grips.json did not load; hands are solved here", error); setData(null); });
  }
  const factsFor = (sku) => {
    if (!factsBy.has(sku)) { if (factsBy.size > C.cache) factsBy.delete(factsBy.keys().next().value); factsBy.set(sku, factsOf(R, O, data, sku)); }
    return factsBy.get(sku);
  };

  // ---- the figure's hands --------------------------------------------------------------------------
  //: A hand's finger bones, found once per figure: [digit][joint 0..3] (the fourth its tip).
  function rigOf(hand, side) {
    let r = rigs.get(hand);
    if (r) return r;
    const fig = activeFigure(ctx.avatar), S = side === "R" ? "Right" : "Left", find = (n) => fig.getObjectByName?.(`mixamorig${S}Hand${n}`) || fig.getObjectByName?.(`${S}Hand${n}`) || null;
    const digits = DIGITS.map((d) => [1, 2, 3, 4].map((j) => find(`${d}${j}`)));
    r = { digits, ok: Boolean(digits[0][0] && digits[1][0] && digits[3][0]) };
    rigs.set(hand, r);
    return r;
  }
  //: The hand's own frame as the figure has it now: fingers f0, thumb side a0, palm n0.
  function frameOf(hand, side, rig) {
    hand.getWorldPosition(v1);
    if (rig.ok) {
      rig.digits[1][0].getWorldPosition(f0).sub(v1).normalize();
      rig.digits[0][0].getWorldPosition(a0).sub(rig.digits[3][0].getWorldPosition(v2));
    } else {
      // (A figure with no fingers: along the forearm, the thumb's side up.)
      hand.parent.getWorldPosition(v2); f0.copy(v1).sub(v2).normalize(); a0.set(0, 1, 0);
    }
    a0.addScaledVector(f0, -a0.dot(f0)).normalize();
    if (side === "R") n0.crossVectors(a0, f0); else n0.crossVectors(f0, a0);
  }
  //: Turn ``hand`` so its fingers lie along ``fw`` and its thumb's side toward ``aw`` (world).
  function aimHand(hand, side, rig, fw, aw) {
    hand.updateWorldMatrix(true, true);
    frameOf(hand, side, rig);
    f1.copy(fw).normalize(); a1.copy(aw).addScaledVector(f1, -aw.dot(f1)).normalize();
    m1.makeBasis(f0, a0, v2.crossVectors(f0, a0)); m2.makeBasis(f1, a1, v3.crossVectors(f1, a1));
    q1.setFromRotationMatrix(m2.multiply(m1.transpose()));
    hand.parent.getWorldQuaternion(q2); hand.getWorldQuaternion(q3);
    hand.quaternion.copy(q2.invert().multiply(q1.multiply(q3)));
    hand.updateWorldMatrix(false, true);
  }
  //: Turn ``bone`` (in the world) by the turn taking direction ``from`` to ``to``.
  function swing(bone, from, to) {
    if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
    q1.setFromUnitVectors(v4.copy(from).normalize(), v5.copy(to).normalize());
    bone.parent.getWorldQuaternion(q2); bone.getWorldQuaternion(q3);
    bone.quaternion.copy(q2.invert().multiply(q1.multiply(q3)));
    bone.updateWorldMatrix(false, true);
  }
  //: Lay the hand's finger bones along the wrap's directions.
  function fingers(hand, side, rig, dirs) {
    if (!rig.ok) return;
    hand.updateWorldMatrix(true, true);
    frameOf(hand, side, rig);
    for (let k = 0; k < 5; k += 1) for (let j = 0; j < 3; j += 1) {
      const bone = rig.digits[k][j], next = rig.digits[k][j + 1];
      if (!bone || !next) continue;
      const i = (k * 3 + j) * 3;
      tE.set(0, 0, 0).addScaledVector(f0, dirs[i]).addScaledVector(n0, dirs[i + 1]).addScaledVector(a0, dirs[i + 2]);
      bone.getWorldPosition(tA); next.getWorldPosition(tB);
      swing(bone, tB.sub(tA), tE);
    }
  }
  //: Two-bone reach of the wrist to ``target`` (world), the elbow toward ``poleAt``.
  function reach(upper, lower, hand, target, poleAt) {
    upper.updateWorldMatrix(true, true);
    upper.getWorldPosition(tA); lower.getWorldPosition(tB); hand.getWorldPosition(tE);
    const l1 = tA.distanceTo(tB), l2 = tB.distanceTo(tE);
    v1.copy(target).sub(tA);
    const want = v1.length(), dist = Math.min(Math.max(want, Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4);
    v1.normalize();
    const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    bend.copy(poleAt).sub(tA); bend.addScaledVector(v1, -bend.dot(v1));
    if (bend.lengthSq() < 1e-10) bend.set(0, -1, 0).addScaledVector(v1, v1.y);
    bend.normalize();
    v2.copy(tA).addScaledVector(v1, x).addScaledVector(bend, h);   // the elbow
    v3.copy(tB).sub(tA); v2.sub(tA);
    swing(upper, v3, v2);
    lower.getWorldPosition(tB); hand.getWorldPosition(tE);
    v2.copy(tA).addScaledVector(v1, dist).sub(tB); v3.copy(tE).sub(tB);
    swing(lower, v3, v2);
    return Math.max(0, want - dist);
  }

  // ---- what is held ----------------------------------------------------------------------------------
  //: A holder for item ``sku`` in the thing's own frame (its box's middle at the holder's
  //: origin), or null when there is no plan for it (the viewer's own pose then). ``fallback()``
  //: the viewer's drawn shape, for a thing with no model.
  function holderFor(sku, fallback = null) {
    ask();
    const facts = factsFor(sku);
    if (!facts) return null;
    const got = solvedGrip(R, facts, cache, { strength: strength(), movement: movement() });
    if (!got.plan.ok) return null;
    const holder = new THREE.Group();
    holder.name = "city-held";
    const seat = (inner, measured = true) => {
      // The model's box onto the facts' box: its bottom at -height/2, its middle over the origin.
      inner.position.set(0, 0, 0); inner.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(inner);
      if (box.isEmpty()) return;
      inner.position.set(-(box.min.x + box.max.x) / 2, measured ? -facts.size[1] / 2 - box.min.y : -(box.min.y + box.max.y) / 2, -(box.min.z + box.max.z) / 2);
    };
    const drawn = fallback ? fallback() : new THREE.Mesh(new THREE.BoxGeometry(...facts.size), new THREE.MeshLambertMaterial({ color: 0x8b949c }));
    seat(drawn, false); holder.add(drawn);
    const look = holder.userData.look || sku;
    if (kit && facts.asset) kit.build(look).then((g) => { if (!g) return; holder.remove(drawn); seat(g); holder.add(g); holder.userData.dressedAs = sku; }).catch(() => {});
    cur = { sku, facts, got: null, holder, dirs: null, k: 0, action: null, until: 0, raised: 0, planFor: null, said: -1e9, probe: -1e9, doing: null };
    holder.userData.grip = true;
    resolve();
    return holder;
  }
  function release() { cur = null; }
  //: The plan and wraps for what is held, for how you are moving and what you are doing with it.
  function resolve() {
    if (!cur) return null;
    // (Settling back from an action, its plan stands until the hands are back in the carry.)
    cur.doing = cur.action || (cur.k > 0 ? cur.doing : null);
    const mv = movement(), doing = cur.doing || "carry", key = `${Math.round(strength() / 5)}|${mv}|${doing}`;
    if (cur.got && cur.planFor === key && !cur.got.pending) return cur.got;
    let got = solvedGrip(R, cur.facts, cache, { strength: strength(), movement: mv, action: doing });
    // (An action it cannot do this way, or a way of moving it cannot be held in: as carried.)
    if (!got.plan.ok && got.plan.carry) got = solvedGrip(R, cur.facts, cache, { strength: strength(), movement: mv });
    if (!got.plan.ok && mv !== "walk") got = solvedGrip(R, cur.facts, cache, { strength: strength() });
    if (got.pending || !got.wraps) { stats.waited += 1; if (!cur.got?.wraps) cur.got = got; return cur.got?.wraps ? cur.got : null; }
    cur.got = got; cur.planFor = key;
    cur.dirs = { passive: got.wraps.passive.map((w) => wrapDirections(H, w)), active: got.wraps.active ? got.wraps.active.map((w) => wrapDirections(H, w)) : null };
    cur.turn = Q4().fromArray(got.plan.passive.turn);
    cur.turnActive = got.plan.active?.turn ? Q4().fromArray(got.plan.active.turn) : null;
    cur.turnRaised = Q4().fromArray(attitudeTurn(cur.facts, "raised"));
    return got;
  }
  //: Start (or with null, end) an action with what is held: "swing", "aim", "pour", "open", or the
  //: tool's own work. ``seconds``: how long it is held before settling back (0: until ended).
  function act(action, seconds = 0) {
    if (!cur) return false;
    if (action && !cur.facts.actions.includes(action)) return false;
    if (cur.action !== action) { cur.action = action; if (action) cur.k = 0; }
    cur.until = action && seconds ? performance.now() + seconds * 1000 : 0;
    return true;
  }

  const side = (i, hands) => hands[i].side;
  const armOf = (B, s) => (s === "R" ? [B.rUpper, B.rFore, B.rHand] : [B.lUpper, B.lFore, B.lHand]);
  //: The holder's place in the walker's frame from a pose in the body's (metres, from the feet).
  function setHolder(at, turn) {
    const s = ctx.avatar.scale.x || 1, h = cur.holder;
    h.scale.setScalar(1 / s);
    h.position.set(at[0] / s, (at[1] - (ctx.standY || 0)) / s, at[2] / s);
    h.quaternion.copy(turn);
    h.updateMatrixWorld(true);
  }
  //: The holder put where hand ``hand`` (as the figure has it now) holds it by wrap ``w``.
  function holderFromHand(hand, s, rig, w) {
    hand.updateWorldMatrix(true, true);
    frameOf(hand, s, rig);
    m1.makeBasis(f0, a0, v2.crossVectors(f0, a0));
    v3.fromArray(w.f); v4.fromArray(w.a);
    m2.makeBasis(v3, v4, v5.crossVectors(v3, v4));
    qO.setFromRotationMatrix(m1.multiply(m2.transpose()));   // the thing's turn in the world
    hand.getWorldPosition(v1);
    v2.fromArray(w.wrist).applyQuaternion(qO); v1.sub(v2);
    const h = cur.holder, sc = ctx.avatar.scale.x || 1;
    h.scale.setScalar(1 / sc);
    ctx.avatar.getWorldQuaternion(qA);
    h.quaternion.copy(qA.invert().multiply(qO));
    ctx.avatar.worldToLocal(v1); h.position.copy(v1);
    h.updateMatrixWorld(true);
  }
  //: Bring arm ``s`` to its wrap on the holder where it now is.
  function armTo(B, s, w, dirs) {
    const [upper, lower, hand] = armOf(B, s);
    if (!upper || !lower || !hand) return;
    const h = cur.holder, rig = rigOf(hand, s);
    h.getWorldQuaternion(qT);
    wristT.fromArray(w.wrist); h.localToWorld(wristT);
    ctx.avatar.getWorldQuaternion(qA);
    upper.getWorldPosition(pole);
    v1.set(s === "R" ? -0.35 : 0.35, -0.45, -0.2).applyQuaternion(qA); pole.add(v1);
    reach(upper, lower, hand, wristT, pole);
    v1.fromArray(w.f).applyQuaternion(qT); v2.fromArray(w.a).applyQuaternion(qT);
    tA.copy(v1); tB.copy(v2);
    aimHand(hand, s, rig, tA, tB);
    fingers(hand, s, rig, dirs);
  }

  //: Each frame, after the viewer's own arm pose (the clip, and its turn of the arm for the hold):
  //: the thing and the hands as planned. ``handLed``: the right hand is being moved by a swing
  //: (a clip, or the viewer's own): the thing goes with it. Returns true when it has posed them.
  function pose(B, { handLed = false, dt = 1 / 60 } = {}) {
    if (!cur || !cur.holder.parent || !B?.rHand) return false;
    const t0 = performance.now(), got = resolve();
    if (!got?.wraps) return false;
    const plan = got.plan, P = plan.passive, A = plan.active;
    // The way between the carry and the action.
    if (cur.until && t0 > cur.until) { cur.action = null; cur.until = 0; }
    const T = plan.transition, goal = A && cur.action ? 1 : 0;
    if (!A) cur.k = 0;
    cur.k += Math.sign(goal - cur.k) * Math.min(Math.abs(goal - cur.k), dt / Math.max(0.05, goal ? T?.dur_s || 0.3 : T?.settle_s || Gp.transition.settle_s));
    const active = Boolean(A && cur.k > 0.5), hands = active ? A.hands : P.hands, wraps = active ? got.wraps.active : got.wraps.passive, dirs = active ? cur.dirs.active : cur.dirs.passive;
    ctx.avatar.updateMatrixWorld(true);
    const first = side(0, hands), [, , hand0] = armOf(B, first);
    if (handLed || (A && A.lead === "hand" && cur.k > 0)) {
      // In the hand that swings it; a second hand comes to it.
      holderFromHand(hand0, first, rigOf(hand0, first), wraps[0]);
      fingers(hand0, first, rigOf(hand0, first), dirs[0]);
      if (hands[1]) armTo(B, hands[1].side, wraps[1], dirs[1]);
    } else {
      const lead = cur.raised > t0 ? "object" : active ? A.lead : P.lead;
      if (lead === "wrist" && cur.k <= 0) {
        // One hand at your side, where the walk has it: the hand turned so the thing rests as it should.
        ctx.avatar.getWorldQuaternion(qA);
        qT.copy(qA).multiply(cur.turn);
        tA.fromArray(wraps[0].f).applyQuaternion(qT); tB.fromArray(wraps[0].a).applyQuaternion(qT);
        const rig0 = rigOf(hand0, first);
        aimHand(hand0, first, rig0, tA, tB);
        holderFromHand(hand0, first, rig0, wraps[0]);
        fingers(hand0, first, rig0, dirs[0]);
      } else {
        // Held where the plan has it (the chest, the side, out ahead), each hand brought to it.
        const at = cur.raised > t0 ? RAISED : active || cur.k > 0 ? (A.at || P.at || SIDE) : P.at || SIDE;
        const turn = cur.raised > t0 ? cur.turnRaised : (active || cur.k > 0) && cur.turnActive ? q3.copy(cur.turn).slerp(cur.turnActive, cur.k) : cur.turn;
        qO.copy(turn);
        if (!active && cur.k > 0 && P.lead === "wrist") {
          // (From the side to the action's place: the way between, by the transition's share.)
          const from = SIDE; AT[0] = from[0] + (at[0] - from[0]) * cur.k; AT[1] = from[1] + (at[1] - from[1]) * cur.k; AT[2] = from[2] + (at[2] - from[2]) * cur.k;
          setHolder(AT, qO);
        } else setHolder(at, qO);
        for (let i = 0; i < hands.length; i += 1) armTo(B, hands[i].side, wraps[i], dirs[i]);
      }
    }
    const ms = performance.now() - t0;
    stats.posed += 1; stats.frames += 1; stats.ms += ms; if (ms > stats.worst_ms) stats.worst_ms = ms;
    return true;
  }
  const SIDE = [-0.26, 0.86, 0.12], RAISED = [-0.24, 1.05, 0.14], AT = [0, 0, 0];

  // ---- in the collision flow -------------------------------------------------------------------------
  //: The held thing's rod in the world: its two ends into ``a`` and ``b``; returns its radius (m),
  //: or 0 when nothing long is held.
  function heldShape(a, b) {
    const plan = cur?.got?.plan;
    if (!plan?.ok || !cur.holder.parent) return 0;
    a.fromArray(plan.shape.a); b.fromArray(plan.shape.b);
    cur.holder.localToWorld(a); cur.holder.localToWorld(b);
    return plan.shape.r;
  }
  const endA = V3(), endB = V3();
  //: Each frame: the cache's budget anew, and (ten times a second) what the held thing's ends
  //: have run into. A long thing level with the road that meets a wall is stood up against the
  //: shoulder while it is in the way; ``blocked`` says so to whoever moves the walker.
  function step(dt, now = performance.now()) {
    cache.frame();
    if (!cur || !ctx.solidAt || now - cur.probe < 1000 / C.collide_hz) return;
    cur.probe = now;
    const plan = cur.got?.plan;
    if (!plan?.ok || plan.shape.reach < 0.45) { state.blocked = false; return; }
    const r = heldShape(endA, endB);
    if (!r) return;
    ctx.avatar.getWorldPosition(v1);
    const free = !ctx.solidAt(v1.x, v1.z, 0.2), hitA = ctx.solidAt(endA.x, endA.z, Math.min(r, 0.15)), hitB = ctx.solidAt(endB.x, endB.z, Math.min(r, 0.15));
    state.blocked = Boolean(free && (hitA || hitB));
    // Which way it caught, from where you stood (for stops()).
    caught.ax = hitA ? endA.x - v1.x : 0; caught.az = hitA ? endA.z - v1.z : 0;
    caught.bx = hitB ? endB.x - v1.x : 0; caught.bz = hitB ? endB.z - v1.z : 0;
    if (state.blocked) {
      stats.blocked += 1;
      const upright = cur.raised > now;
      if (!upright && plan.passive.attitude === "level") {
        cur.raised = now + 2500;
        if (now - cur.said > 8000) { cur.said = now; notify(`The ${cur.facts.name.toLowerCase()} catches on what is in its way: you stand it up against your shoulder to get by.`); }
      }
    } else if (cur.raised > now && cur.raised - now < 2000) {
      // (Still beside what it caught on? Stay up while the way it would lie is not clear.)
      const s = cur.facts.L / 2;
      ctx.avatar.getWorldQuaternion(qA); v2.set(0, 0, 1).applyQuaternion(qA);
      if (ctx.solidAt(v1.x + v2.x * s, v1.z + v2.z * s, 0.15) || ctx.solidAt(v1.x - v2.x * s, v1.z - v2.z * s, 0.15)) cur.raised = now + 2500;
    }
  }
  const state = { blocked: false };
  const caught = { ax: 0, az: 0, bx: 0, bz: 0 };
  //: For the walker's step (view.mjs walkerBlocked): whether a step from (x0, z0) to (x1, z1)
  //: drives what is held further into what it has caught on -- a step with any part toward a
  //: caught end. Stepping back, or square to it, is free.
  function stops(x0, z0, x1, z1) {
    if (!state.blocked || !cur) return false;
    const dx = x1 - x0, dz = z1 - z0;
    return dx * caught.ax + dz * caught.az > 1e-6 || dx * caught.bx + dz * caught.bz > 1e-6;
  }
  //: A jolt of ``accel`` m/s^2 (a blow taken, a fall): true if the grip keeps the thing; false
  //: when it is let go -- the caller then drops it by the game's own drop.
  function jolt(accel) {
    const plan = cur?.got?.plan;
    if (!plan?.ok) return true;
    if (holdsThrough(plan, accel)) return true;
    stats.released += 1;
    return false;
  }

  //: How many hands a swing of ``sku`` takes at your strength (0: it does not swing): rules only.
  const swings = new Map();
  function swingHands(sku) {
    const key = `${sku}|${Math.round(strength() / 5)}`;
    if (!swings.has(key)) { if (swings.size > C.cache) swings.clear(); const f = factsFor(sku), p = f && f.actions.includes("swing") ? gripPlan(R, f, { strength: strength(), action: "swing" }) : null; swings.set(key, p?.ok ? p.active.needs : 0); }
    return swings.get(key);
  }

  return {
    holderFor, release, pose, step, act, jolt, heldShape, setData, stats, swingHands, stops,
    get held() { return cur?.sku || null; },
    get plan() { return cur?.got?.plan || null; },
    get blocked() { return state.blocked; },
    get action() { return cur?.action || null; },
    //: The old hold kind the arms start from ("hand", "tool", "two_hands"), or null with no plan.
    holdKind() { return cur?.got?.plan?.ok ? cur.got.plan.cheap.hold : null; },
    //: For kerbsideCity().grip: what is held and how, the cache's counts and what posing costs.
    report() {
      const p = cur?.got?.plan;
      return { held: cur?.sku || null, rung: p?.rung || null, hands: p?.hands?.length || 0, attitude: p?.passive?.attitude || null, action: cur?.action || null, k: cur?.k || 0, margin: p?.margin || null,
        wraps: cur?.got?.wraps ? cur.got.wraps.passive.map((w) => ({ side: w.side, kind: w.kind, touching: w.touching, palm: w.palm, stored: Boolean(w.stored) })) : null,
        cache: { size: cache.size, ...cache.stats }, pose_ms: stats.frames ? stats.ms / stats.frames : 0, worst_ms: stats.worst_ms, ...stats, blocked_now: state.blocked, data: Boolean(data) };
    },
  };
}
