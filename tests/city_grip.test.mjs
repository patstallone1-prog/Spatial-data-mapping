// The grip plan (docs/city/grip.mjs, docs/130-grip-engine.md): what a thing is to a hand, the
// ladder of grips in its order, what climbing and pushing change, and the action's own state.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { RUNGS, G, bodyOf, canGrip, declaredOf, factsOf, gripPlan, holdsThrough, quat, tierOf, vec as V } from "../docs/city/grip.mjs";
import { canLift, liftKg } from "../docs/city/handling.mjs";

const load = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const R = load("../docs/city/rules.json"), O = load("../docs/city/objects.json"), D = load("../docs/city/grips.json");
const HELD = Object.keys(R.items).filter((k) => R.items[k].kg !== undefined);
const F = Object.fromEntries(HELD.map((k) => [k, factsOf(R, O, D, k)]));
const plan = (sku, opt = {}) => gripPlan(R, F[sku], { strength: 20, ...opt });
const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
const STRENGTHS = [5, 20, 60, 100];

test("every item that can be held gets a grip, or canLift's own refusal", () => {
  assert.ok(HELD.length > 350);
  for (const sku of HELD) for (const s of STRENGTHS) {
    const p = gripPlan(R, F[sku], { strength: s }), lift = canLift(R, sku, s);
    assert.equal(p.ok, lift.ok, `${sku} at strength ${s}`);
    if (!p.ok) { assert.equal(p.reason, lift.reason); assert.equal(p.tooHeavy, true); assert.deepEqual(canGrip(R, O, D, sku, s), { ok: false, reason: lift.reason, tooHeavy: true }); }
    else assert.ok(p.hands.length === 1 || p.hands.length === 2);
  }
});

test("the ladder is tried in its order, and the rung taken is the first that holds", () => {
  for (const sku of HELD) for (const s of STRENGTHS) {
    const p = gripPlan(R, F[sku], { strength: s });
    if (!p.ok) continue;
    const order = p.tried.map((t) => t.rung);
    assert.deepEqual(order, RUNGS.slice(0, order.length), sku);
    const first = p.tried.find((t) => t.ok);
    assert.equal(first.rung, p.rung, sku);
    for (const t of p.tried.slice(0, p.tried.indexOf(first))) assert.ok(t.why, `${sku} ${t.rung} says why not`);
    // (Never tried past the next that holds: that one is the wrap solve's only fallback.)
    assert.ok(p.tried.filter((t) => t.ok).length <= 2);
    assert.equal(p.hands.length, /_2$/.test(p.rung) ? 2 : 1);
  }
});

test("no hand lies on a part that cuts, in the carry or in any action", () => {
  let checked = 0;
  for (const sku of HELD) for (const s of [20, 80]) for (const action of F[sku].actions) for (const movement of ["walk", "climb_up"]) {
    const p = gripPlan(R, F[sku], { strength: s, action, movement });
    if (!p.ok) continue;
    for (const h of [...p.passive.hands, ...(p.active?.hands || [])]) {
      if (h.t === null || h.role === "lid") continue;
      for (const k of F[sku].keepOff) {
        if (k.edges) { assert.notEqual(h.kind, "power", `${sku}: no fist round a sharp thing`); continue; }
        assert.ok(!(h.t > k.t0 + 0.005 && h.t < k.t1 - 0.005), `${sku} ${action}: a hand at ${h.t.toFixed(3)} on its ${k.why} (${k.t0.toFixed(3)}..${k.t1.toFixed(3)})`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 30);
  assert.equal(plan("glass_shards").rung, "under_1");   // on the flat of the hand, not in a fist
});

test("a hand's frame is square, and its thumb is on the right side of it", () => {
  for (const sku of HELD) {
    const p = plan(sku, { strength: 60 });
    if (!p.ok) continue;
    for (const h of p.hands) {
      for (const v of [h.n, h.a, h.f]) assert.ok(near(V.len(v), 1, 2e-3), sku);
      assert.ok(Math.abs(V.dot(h.n, h.a)) < 5e-3 && Math.abs(V.dot(h.n, h.f)) < 5e-3, sku);
      const a = h.side === "R" ? V.cross(h.f, h.n) : V.cross(h.n, h.f);
      assert.ok(V.len(V.sub(a, h.a)) < 0.01, `${sku}: thumb side`);
    }
  }
});

test("a hammer: its handle found in its shape, its weight near its head, carried head down", () => {
  const f = F.hammer;
  assert.equal(f.from.shape, "model"); assert.equal(f.from.handle, "model");
  assert.equal(f.action.kind, "head");
  const h = f.handles[0], headT = f.action.end * f.L / 2;
  assert.ok(h.t1 - h.t0 > 0.2, "most of its length is handle");
  assert.ok(Math.abs(headT - f.cog[f.long]) < f.L * 0.25, "the weight sits in the quarter by the head");
  assert.equal(f.rest, "down");
  const p = plan("hammer");
  assert.equal(p.rung, "handle_1");
  assert.ok(p.hands[0].t >= h.t0 && p.hands[0].t <= h.t1);
  // Carried, the working end points ahead and down.
  const tip = quat.rotate(p.passive.turn, V.mul([0, 1, 0], f.action.end));
  assert.ok(tip[1] < -0.7 && tip[2] > 0.4, `points ${tip}`);
  // Swung from the far end of the handle; the grip is firmer; settled back after.
  const sw = plan("hammer", { action: "swing" });
  assert.equal(sw.active.needs, 1);
  assert.ok(Math.abs(sw.active.hands[0].t - headT) > Math.abs(p.hands[0].t - headT) + 0.05, "the hand goes down the handle for the swing");
  assert.equal(sw.active.shifted, true);
  assert.ok(sw.active.firm > sw.passive.firm);
  assert.deepEqual(sw.transition.keys.map((k) => k.grip), ["passive", "shift", "active"]);
  assert.ok(sw.transition.settle_s > 0);
});

test("a swing can ask more than carrying: a sledgehammer goes in one hand and swings with two", () => {
  const c = plan("sledgehammer", { strength: 60 }), s = plan("sledgehammer", { strength: 60, action: "swing" });
  assert.equal(c.hands.length, 1);
  assert.equal(s.active.needs, 2);
  assert.deepEqual(s.active.hands.map((h) => h.side), ["R", "L"]);
  assert.ok(Math.abs(s.active.hands[0].t - s.active.hands[1].t) >= R.handling.grip.hand.palm_w_m * 0.9, "the fists do not overlap");
  assert.ok(s.active.pull_n > F.sledgehammer.kg * G);
});

test("fine handling asks more than carrying: aiming a drill, opening a jar", () => {
  const d = F.drill;
  assert.equal(d.triggers[0].kind, "trigger"); assert.equal(d.triggers[0].finger, "index");
  assert.equal(plan("drill").hands.length, 1);
  const weak = plan("drill", { action: "aim" }), strong = plan("drill", { action: "aim", strength: 90 });
  assert.equal(weak.active.needs, 2, "1.8 kg held out and steady takes both hands at strength 20");
  assert.equal(strong.active.needs, 1);
  assert.equal(weak.active.trigger.finger, "index");
  const fwd = quat.rotate(weak.active.turn, V.mul([0, 0, 0].map((_, k) => (k === d.long ? 1 : 0)), d.action.end));
  assert.ok(fwd[2] > 0.95, "the bit points ahead");
  // A jar: one hand carries it, two open it (one holds, one turns the lid at its top).
  const j = F.jar_salt;
  assert.equal(j.lids[0].kind, "lid"); assert.ok(j.actions.includes("open"));
  assert.equal(plan("jar_salt").hands.length, 1);
  const open = plan("jar_salt", { action: "open" });
  assert.equal(open.active.needs, 2);
  const lid = open.active.hands[1];
  assert.equal(lid.role, "lid"); assert.equal(lid.side, "L");
  assert.ok(near(Math.abs(lid.at[j.long]), j.L / 2, 2e-3), "at its end");
  // A bottle pours tipped; a thing with no lid does not open.
  assert.equal(plan("wine_bottle", { action: "pour" }).active.attitude, "tipped");
  assert.equal(plan("hammer", { action: "open" }).ok, false);
});

test("how it points at rest: up, down, or level with the road", () => {
  for (const sku of ["coffee", "soup", "meal", "house_plant", "wine_bottle", "jar_salt"]) assert.equal(F[sku].rest, "up", sku);
  for (const sku of ["hammer", "axe", "saw", "crowbar", "wrench", "flashlight"]) assert.equal(F[sku].rest, "down", sku);
  for (const sku of ["ladder", "lumber", "bumper"]) assert.equal(F[sku].rest, "level", sku);
  // Level: its length along the way you walk (+z), not across it.
  const p = plan("ladder", { strength: 60 }), along = quat.rotate(p.passive.turn, [0, 0, 0].map((_, k) => (k === F.ladder.long ? 1 : 0)));
  assert.ok(Math.abs(along[2]) > 0.99);
  // An open dish is never gripped round: it rides on the hand.
  for (const sku of ["meal", "pizza", "plate", "soup"]) assert.equal(plan(sku).rung, "under_1", sku);
});

test("strength: the weaker you are, the further down the ladder; past the last rung, refused", () => {
  for (const sku of ["ladder", "toolbox", "sledgehammer", "cinder_block", "car_battery", "paint", "suitcase", "car_tire"]) {
    let last = -1;
    for (const s of [100, 80, 60, 40, 20, 5, 0]) {
      const p = gripPlan(R, F[sku], { strength: s });
      const i = p.ok ? RUNGS.indexOf(p.rung) : RUNGS.length;
      assert.ok(i >= last, `${sku}: ${p.rung || "refused"} at ${s} after rung ${last}`);
      last = i;
    }
  }
  // The last rung carries exactly what canLift allows: both arms under it, against the chest.
  const kg = F.cinder_block.kg, s = Math.ceil((kg - R.handling.lift.base_kg) / R.handling.lift.per_strength_kg);
  assert.ok(liftKg(R, s) >= kg && liftKg(R, s - 1) < kg);
  const at = gripPlan(R, F.cinder_block, { strength: s });
  assert.equal(at.rung, "under_2"); assert.equal(at.passive.chest, true);
  assert.equal(gripPlan(R, F.cinder_block, { strength: s - 1 }).ok, false);
  // A step ladder (1.29 m across): never by one hand at your side, however strong -- it would
  // drag on the ground (the page showed it through the pavement, 12-14) -- so a second hand on it.
  for (const s of [100, 60, 5]) {
    const p = gripPlan(R, F.ladder, { strength: s });
    assert.equal(p.rung, "handle_2", `ladder at ${s}`);
    if (s >= 20) assert.match(p.tried.find((t) => t.rung === "handle_1").why, /drag on the ground/);
    // Held level at your side, its near face clear of the hip, its foot clear of the ground.
    const [x, y] = p.passive.at;
    assert.ok(-x - F.ladder.size[2] / 2 >= 0.15, `near face ${(-x - F.ladder.size[2] / 2).toFixed(2)} m out`);
    assert.ok(y - F.ladder.size[0] / 2 > R.handling.grip.ground_clear_m, "its foot off the ground");
  }
  // What hangs short of the ground from a hand at your side still goes in one hand.
  for (const sku of ["hammer", "sledgehammer", "paint", "toolbox"]) assert.match(gripPlan(R, F[sku], { strength: 60 }).rung, /_1$/, sku);
  assert.equal(F.ladder.handles[0].kind, "rail"); assert.equal(F.ladder.handles[0].from, "declared");
});

test("a wrist is not asked for more than it has: the hand goes where the weight is", () => {
  for (const sku of HELD) {
    const p = plan(sku);
    if (!p.ok || p.hands.length !== 1 || p.hands[0].t === null || p.rung === "under_1") continue;
    const f = F[sku], lever = Math.abs(f.cog[f.long] - p.hands[0].t);
    assert.ok(f.kg * G * lever * (f.rest === "down" ? Math.cos(Math.PI * 55 / 180) : f.rest === "level" ? 1 : f.long === 1 ? 0.08 : 1) <= bodyOf(R, 20).wrist_nm + 1e-6, sku);
  }
});

test("climbing: one hand round its top, and nothing that takes two", () => {
  for (const movement of ["climb_up", "climb_down"]) {
    const h = plan("hammer", { movement });
    assert.equal(h.ok, true); assert.equal(h.hands.length, 1);
    assert.equal(h.rung, "top_1");
    // Its top as it hangs: the end away from the head, which hangs below the hand.
    const f = F.hammer;
    assert.ok(h.hands[0].t * f.action.end < 0, "the hand is on the half away from the head");
    assert.ok(quat.rotate(h.passive.turn, V.mul([0, 1, 0], f.action.end))[1] < -0.99, "the head hangs straight down");
    const bag = plan("grocery_tote", { movement });
    assert.equal(bag.rung, "top_1"); assert.equal(bag.hands[0].handle, "loop_top");
    const block = plan("cinder_block", { movement, strength: 60 });
    assert.equal(block.ok, false); assert.match(block.reason, /cannot climb with it/);
    for (const sku of HELD) { const p = plan(sku, { movement }); if (p.ok) { assert.equal(p.hands.length, 1, sku); assert.notEqual(p.hands[0].kind, "platform", `${sku}: nothing balanced on a hand`); } }
    // What must stay up still stays up.
    assert.equal(plan("coffee", { movement }).passive.attitude, "up");
  }
});

test("pushing: both hands level on its back, the ground taking the weight", () => {
  const p = plan("concrete_mix", { movement: "push" });
  assert.equal(plan("concrete_mix").ok, false, "too heavy to lift at strength 20");
  assert.equal(p.ok, true); assert.equal(p.rung, "push_2"); assert.equal(p.hands.length, 2);
  for (const h of p.hands) {
    assert.equal(h.kind, "press");
    const n = quat.rotate(p.passive.turn, h.n);
    assert.ok(n[2] > 0.99 && Math.abs(n[1]) < 0.01, "the palms face the way you push, level");
  }
  assert.ok(near(p.hands[0].at[1], p.hands[1].at[1]), "at one height");
  // What will not slide for you is refused in words.
  const heavy = { ...F.concrete_mix, kg: 400 };
  Object.defineProperty(heavy, "off", { value: F.concrete_mix.off });
  const no = gripPlan(R, heavy, { strength: 20, movement: "push" });
  assert.equal(no.ok, false); assert.match(no.reason, /will not slide/);
});

test("a blow: a grip near its limit lets go, a light thing stays in the hand", () => {
  const light = plan("hammer"), heavy = gripPlan(R, F.cinder_block, { strength: 10 });
  assert.equal(heavy.ok, true);
  assert.equal(holdsThrough(light, 30), true);
  assert.equal(holdsThrough(heavy, 30), false);
  assert.equal(holdsThrough(heavy, 0), true);
  assert.equal(holdsThrough({ ok: false }, 0), false);
});

test("who gets solved fingers: the player, and a capped few very near", () => {
  const C = R.handling.grip.caps;
  assert.equal(tierOf(R, { player: true, dist: 0 }), "solved");
  assert.equal(tierOf(R, { dist: C.near_m - 0.1 }), "solved");
  assert.equal(tierOf(R, { dist: C.near_m + 0.1 }), "cheap");
  assert.equal(tierOf(R, { dist: 30, sameRoom: true }), "solved");
  assert.equal(tierOf(R, { dist: 1, solved: C.near_figures }), "cheap", "past the cap, even beside you");
  // The cheap pose is in every plan: the old hold kind and one curl.
  for (const sku of ["hammer", "meal", "cinder_block"]) { const p = plan(sku, { strength: 60 }); assert.ok(["hand", "hang", "two_hands"].includes(p.cheap.hold)); assert.ok(p.cheap.curl > 0 && p.cheap.curl <= 1); }
});

test("what is declared is only what a shape cannot tell", () => {
  assert.deepEqual(declaredOf(R, "hammer"), { action: "head" });
  assert.equal(declaredOf(R, "jar_cumin").lid, "lid");
  assert.equal(declaredOf(R, "water").lid, "cap");
  assert.deepEqual(declaredOf(R, "brick"), {});
  // Every declared item exists.
  for (const k of Object.keys(R.handling.grip.declared)) assert.ok(R.items[k], k);
  // The carried shape, for what it runs into: a rod along its length.
  const p = plan("ladder", { strength: 60 });
  assert.ok(near(V.len(V.sub(p.shape.a, p.shape.b)), F.ladder.L));
});
