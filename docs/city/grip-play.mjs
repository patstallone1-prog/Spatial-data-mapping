// The grip in the page (docs/130-grip-engine.md): what you carry sits in your hands as grip.mjs
// planned it and grip-solve.mjs closed the fingers on it, carried where carry.mjs found an arm carries
// it in comfort (docs/149): from the shoulder, so it moves with the body and swings with the arm, the
// wrist and the forearm never past what a person's do -- and its length is known to what it runs into.
//
// One held thing at a time (the player's). Solved wraps come from grips.json (fetched once, on
// the first thing held) or are solved here one a frame at most, kept in a capped cache
// (rules.json handling.grip.caps). Until a wrap is in, and for any thing with no plan, the
// viewer's old fixed pose stands (pose() returns false). Nothing is allocated per frame.
import { attitudeTurn, factsOf, gripPlan, holdsThrough } from "./grip.mjs";
import { createWrapCache, solvedGrip } from "./grip-solve.mjs";
import { activeFigure } from "./climb-pose.mjs";
import { createCarrier, wrapDirections } from "./carry.mjs";
export { wrapDirections };

//: ``ctx``: the page's (avatar, standY, solidAt). ``R`` rules, ``O`` objects.json, ``kit`` the
//: object kit (objects.mjs) or null. ``strength()`` the player's. ``fetchData()`` resolves grips.json.
//: ``ownHand``: the fingers closed again by the figure's own hand (null: when it has a skin).
export function createGripPlay({ THREE, ctx, R, O, kit = null, strength = () => 20, fetchData = null, notify = () => {}, movement = () => "walk", ownHand = null }) {
  const Gp = R.handling.grip, H = Gp.hand, C = Gp.caps;
  let data = null, asked = false, cache = createWrapCache(H, {}, { cap: C.cache, perFrame: C.solves_per_frame });
  const factsBy = new Map();
  const stats = { posed: 0, waited: 0, blocked: 0, released: 0, ms: 0, worst_ms: 0, frames: 0 };
  let cur = null;   // { sku, facts, got, holder, st (carry.mjs take's), active: {wraps, dirs}, k, action, until, raised }
  const V3 = () => new THREE.Vector3(), Q4 = () => new THREE.Quaternion();
  const v1 = V3(), v2 = V3(), qA = Q4(), goal = { k: 0, p: V3(), q: Q4(), swivel: { R: 0.35, L: 0.35 } };
  const carrier = createCarrier({ THREE, ctx, H, figure: () => activeFigure(ctx.avatar), ownHand });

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
    // (Its model, or what it is made up of: apples were a grey slab in the hand, only their list being known.)
    if (kit && (facts.asset || O.items?.[look])) kit.build(look).then((g) => { if (!g) return; holder.remove(drawn); seat(g); holder.add(g); holder.userData.dressedAs = sku; }).catch(() => {});
    cur = { sku, facts, got: null, holder, st: null, stKey: null, active: null, k: 0, action: null, until: 0, raised: 0, planFor: null, said: -1e9, probe: -1e9, doing: null };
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
    takeUp(got);
    cur.turnActive = got.plan.active?.turn ? Q4().fromArray(got.plan.active.turn) : null;
    cur.turnRaised = Q4().fromArray(attitudeTurn(cur.facts, "raised"));
    return got;
  }
  //: How this figure's arm carries it (carry.mjs), found once for a grip and again only when the grip
  //: or the figure is another; the action's hands closed by its own fingers too.
  function takeUp(got) {
    const shape = cur.facts._shape, P = got.plan.passive, key = `${got.plan.rung}|${P.attitude}|${P.hands.map((h) => `${h.side}${h.kind}${h.at}`)}`, fig = activeFigure(ctx.avatar);
    if (!cur.st || cur.stKey !== key || cur.st.fig !== fig) { cur.st = carrier.take({ facts: cur.facts, plan: got.plan, wraps: got.wraps.passive, shape, was: cur.st }); cur.stKey = key; }
    cur.active = null;
    if (got.wraps.active && cur.st) { const wraps = carrier.fit(cur.facts, shape, got.plan.active.hands, got.wraps.active); cur.active = { wraps, dirs: wraps.map((w) => wrapDirections(H, w)) }; }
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

  //: ``goal`` set to a place in the walker's frame (metres from its feet) and a turn in it.
  function toward(at, turn, k) {
    ctx.avatar.getWorldQuaternion(qA);
    goal.k = k; goal.p.set(at[0], at[1] - (ctx.standY || 0), at[2]).applyQuaternion(qA).add(ctx.avatar.position); goal.q.copy(qA).multiply(turn);
    return goal;
  }
  //: Each frame, after the clip: the thing and the hands as planned. ``handLed``: the right hand is
  //: being moved by a swing (a clip, or the viewer's own): the thing goes with it. Returns true when
  //: it has posed them.
  function pose(B, { handLed = false, dt = 1 / 60 } = {}) {
    if (!cur || !cur.holder.parent || !B?.rHand) return false;
    const t0 = performance.now(), got = resolve();
    if (!got?.wraps) return false;
    if (cur.st?.fig !== activeFigure(ctx.avatar)) takeUp(got);   // (another figure put on: its own arms)
    if (!cur.st) return false;
    const plan = got.plan, A = plan.active;
    // The way between the carry and the action.
    if (cur.until && t0 > cur.until) { cur.action = null; cur.until = 0; }
    const T = plan.transition, end = A && cur.action ? 1 : 0;
    if (!A) cur.k = 0;
    cur.k += Math.sign(end - cur.k) * Math.min(Math.abs(end - cur.k), dt / Math.max(0.05, end ? T?.dur_s || 0.3 : T?.settle_s || Gp.transition.settle_s));
    const active = Boolean(A && cur.active && cur.k > 0.5), raised = cur.raised > t0;
    if (handLed || (A && A.lead === "hand" && cur.k > 0)) carrier.led(cur.holder, cur.st, active ? cur.active.wraps : cur.st.wraps, active ? cur.active.dirs : cur.st.dirs);   // (in the hand that swings it; a second hand comes to it)
    else if (raised) carrier.pose(cur.holder, cur.st, dt, { goal: toward(RAISED, cur.turnRaised, 1) });
    else carrier.pose(cur.holder, cur.st, dt, { goal: A && cur.k > 0 ? toward(A.at || SIDE, cur.turnActive || cur.st.turn, cur.k * cur.k * (3 - 2 * cur.k)) : null, wraps: active ? cur.active.wraps : null, dirs: active ? cur.active.dirs : null });
    const ms = performance.now() - t0;
    stats.posed += 1; stats.frames += 1; stats.ms += ms; if (ms > stats.worst_ms) stats.worst_ms = ms;
    return true;
  }
  const SIDES = ["R", "L"], SIDE = [-0.26, 0.86, 0.12], RAISED = [-0.24, 1.05, 0.14];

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
    //: The walker's wrists brought back inside what a wrist does, after a clip that is not (view.mjs).
    easeWrists() { const fig = activeFigure(ctx.avatar); ctx.avatar.updateMatrixWorld(true); for (const side of SIDES) { const r = carrier.arms.restOf(fig, side); if (r) carrier.arms.easeWrist(r); } },
    holderFor, release, pose, step, act, jolt, heldShape, setData, stats, swingHands, stops,
    get held() { return cur?.sku || null; },
    //: What the arm is doing for it now (carry.mjs: degrees; null: no arm of that side).
    get joints() { return carrier.joints; },
    get plan() { return cur?.got?.plan || null; },
    get blocked() { return state.blocked; },
    get action() { return cur?.action || null; },
    //: The old hold kind the arms start from ("hand", "tool", "two_hands"), or null with no plan.
    //: Which hands it is carried in: "R", "L", "both", or null with nothing held by a plan.
    holdSides() { const h = cur?.got?.plan?.ok ? cur.got.plan.passive.hands : null; return !h?.length ? null : h.length > 1 ? "both" : h[0].side; },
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
