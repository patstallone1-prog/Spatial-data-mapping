// Standing on things (docs/city/stand-on.mjs): a body's real top (a box with sides has a floor,
// not a lid), the jump's lock and its height cap, jump against catch-and-climb against nothing,
// a pad giving, and stability object by object.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { STAND, fieldOfParts, jumpReach, lockOn, lowAt, makeField, needsRing, partsOf, patches, pushOff, rasterTop, shapeOf, sinkStep, softSink, stackState, stepBlocked, surfaceAt, topAt, underfoot } from "../docs/city/stand-on.mjs";
import { jumpOf } from "../docs/city/handling.mjs";

const RULES = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8"));
const CAT = JSON.parse(readFileSync(new URL("../docs/object-catalogue.json", import.meta.url), "utf8"));
const LEGS = jumpOf(RULES, RULES.vitals.start.strength, 0);   // the baseline jump

//: A box with sides ``wall`` thick and ``H`` high round a floor ``floor`` thick.
const hollow = (w, d, H, wall = 0.08, floor = 0.06) => {
  const box = [-w / 2, 0, -d / 2, w / 2, H, d / 2];
  return shapeOf(box, fieldOfParts(box, [[-w / 2, 0, -d / 2, w / 2, floor, d / 2], [-w / 2, 0, -d / 2, -w / 2 + wall, H, d / 2], [w / 2 - wall, 0, -d / 2, w / 2, H, d / 2], [-w / 2, 0, -d / 2, w / 2, H, -d / 2 + wall], [-w / 2, 0, d / 2 - wall, w / 2, H, d / 2]]));
};
const block = (w, h, d) => shapeOf([-w / 2, 0, -d / 2, w / 2, h, d / 2]);
const at0 = (shape, x = 0, z = 0, y = 0, yaw = 0, key = "t") => ({ key, pose: { x, y, z, yaw }, shape });

test("the baseline jump, and what a lock may add", () => {
  assert.ok(Math.abs(LEGS.height - 0.343) < 0.005, `apex ${LEGS.height}`);
  const r = jumpReach(LEGS.height);
  assert.equal(STAND.lock_add_m, 0.08);
  assert.ok(Math.abs(r.locked_apex_m - (LEGS.height + 0.08)) < 1e-9);
  assert.ok(r.land_m > 0.74 && r.land_m < 0.78, `lands on tops to ${r.land_m}`);
  assert.ok(r.catch_m > 2.4 && r.catch_m < 2.6, `catches edges to ${r.catch_m}`);
});

test("a solid block's top is its lid; a box with sides has a floor inside and no lid", () => {
  const crate = block(0.6, 0.6, 0.6);
  assert.equal(topAt(crate, 0, 0), 0.6);
  assert.ok(Number.isNaN(topAt(crate, 0.4, 0)));
  const box = hollow(1.2, 1.0, 0.9);
  assert.ok(Math.abs(topAt(box, 0, 0) - 0.06) < 1e-6, "its inside is its floor");
  assert.ok(Math.abs(topAt(box, -0.58, 0) - 0.9) < 1e-6, "its side is its side");
  const P = patches(box), floor = P.find((p) => p.standable);
  assert.ok(floor && Math.abs(floor.y - 0.06) < 1e-6, "the only place to stand is the floor");
  assert.ok(floor.wall_m > 0.8, "with its sides standing over it");
  assert.ok(!P.some((p) => p.standable && p.y > 0.5), "the rim is too thin to stand on");
  // For the ring: a floor and sides, never one block.
  const parts = partsOf(box);
  assert.ok(parts.length >= 3 && parts.length <= STAND.parts_max, `${parts.length} parts`);
  assert.ok(parts.some((p) => p[4] < 0.1) && parts.some((p) => p[4] > 0.85));
  assert.ok(!parts.some((p) => p[4] > 0.5 && p[0] < -0.2 && p[3] > 0.2 && p[2] < -0.2 && p[5] > 0.2), "no part lids the middle");
  assert.equal(partsOf(crate).length, 1);
});

test("a drawn body's field comes from its triangles: an open box drawn as five slabs", () => {
  const box = [-0.5, 0, -0.5, 0.5, 0.8, 0.5], f = makeField(box);
  const quad = (a, b, c, d) => { rasterTop(f, ...a, ...b, ...c); rasterTop(f, ...a, ...c, ...d); };
  quad([-0.5, 0.05, -0.5], [-0.5, 0.05, 0.5], [0.5, 0.05, 0.5], [0.5, 0.05, -0.5]);   // the floor's top
  for (const [x0, z0, x1, z1] of [[-0.5, -0.5, 0.5, -0.5], [0.5, -0.5, 0.5, 0.5], [0.5, 0.5, -0.5, 0.5], [-0.5, 0.5, -0.5, -0.5]]) quad([x0, 0, z0], [x1, 0, z1], [x1, 0.8, z1], [x0, 0.8, z0]);   // four upright sheets
  const s = shapeOf(box, f);
  assert.ok(Math.abs(topAt(s, 0, 0) - 0.05) < 1e-6);
  assert.ok(Math.abs(topAt(s, 0.49, 0) - 0.8) < 1e-6, "a sheet thinner than a cell still stands");
  assert.ok(patches(s).find((p) => p.standable).y < 0.1);
});

test("underfoot: the top the feet are on, the floor inside a box, nothing beside it", () => {
  const things = [at0(hollow(1.2, 1.0, 0.9), 3, 0)];
  assert.ok(Math.abs(underfoot(things, 3, 0, 1.2).y - 0.06) < 1e-6, "falling into it you reach its floor");
  assert.equal(underfoot(things, 5, 0, 0.5), null);
  assert.equal(underfoot(things, 3 - 0.58, 0, 0.06), null, "from inside, its side is not underfoot");
  assert.ok(stepBlocked(things, 3 - 0.58, 0, 0.06), "it is in the way");
  assert.equal(stepBlocked(things, 3, 0.2, 0.06), null);
  // Turned: the same point in its own frame.
  const t = at0(block(2, 0.5, 0.4), 0, 0, 0, Math.PI / 2);
  assert.ok(Math.abs(surfaceAt(t, 0, 0.9) - 0.5) < 1e-9 && Number.isNaN(surfaceAt(t, 0.9, 0)));
});

test("the lock: moving, right next to a top a pure jump reaches, the jump lands on it", () => {
  const bench = at0(block(1.6, 0.45, 0.5), 0, 0.75);
  const go = { at: { x: 0, z: 0 }, feet: 0, dir: [0, 1], speed: 1.5, jump: LEGS, things: [bench] };
  const r = lockOn(go);
  assert.equal(r.action, "land");
  assert.ok(Math.abs(r.to.y - 0.45) < 1e-9 && r.to.z > 0.5 && r.to.z < 1.0);
  assert.ok(r.add_m <= STAND.lock_add_m + 1e-9 && r.apex_m <= LEGS.height + STAND.lock_add_m + 1e-9, `apex ${r.apex_m}`);
  assert.ok(r.crouch_m > 0 && r.crouch_m <= STAND.tuck_m, "the feet tucked up onto it");
  assert.ok(r.along <= go.speed + STAND.lock_push_mps);
  // Standing still there is no lock; facing away there is none; far off there is none.
  assert.equal(lockOn({ ...go, speed: 0 }).action, "none");
  assert.equal(lockOn({ ...go, dir: [0, -1] }).action, "none");
  assert.equal(lockOn({ ...go, at: { x: 0, z: -2 } }).action, "none");
  // A low step of a thing is landed on standing, with nothing added.
  const low = lockOn({ ...go, things: [at0(block(1, 0.25, 1), 0, 1.0)] });
  assert.equal(low.action, "land"); assert.equal(low.crouch_m, 0); assert.ok(low.add_m < 1e-9);
});

test("by height: a jump lands, a higher edge is caught, higher still is nothing", () => {
  const go = (h) => lockOn({ at: { x: 0, z: 0 }, feet: 0, dir: [0, 1], speed: 2, jump: LEGS, things: [at0(block(1.2, h, 1.2), 0, 0.95)] });
  const reach = jumpReach(LEGS.height);
  assert.equal(go(0.7).action, "land");
  assert.equal(go(reach.land_m + 0.05).action, "catch");
  const c = go(1.6);
  assert.equal(c.action, "catch"); assert.equal(c.top, "stand");
  assert.ok(Math.abs(c.rise_m - 1.6) < 1e-6 && Math.abs(c.edge.z - 0.35) < 1e-6 && c.edge.nz === -1);
  assert.equal(go(reach.catch_m - 0.05).action, "catch");
  const n = go(reach.catch_m + 0.05);
  assert.equal(n.action, "none"); assert.equal(n.reason, "too high");
  // Stronger legs land higher, by their own jump: the lock still adds no more.
  const strong = jumpOf(RULES, 100, 0);
  const s = lockOn({ at: { x: 0, z: 0 }, feet: 0, dir: [0, 1], speed: 2, jump: strong, things: [at0(block(1.2, 1.0, 1.2), 0, 0.95)] });
  assert.equal(s.action, "land"); assert.ok(s.add_m <= STAND.lock_add_m + 1e-9);
});

test("a box with high sides and a low inside: caught at its rim (thin), or jumped into when low", () => {
  const high = lockOn({ at: { x: 0, z: 0 }, feet: 0, dir: [0, 1], speed: 2, jump: LEGS, things: [at0(hollow(1.2, 1.2, 1.1), 0, 0.95)] });
  assert.equal(high.action, "catch"); assert.equal(high.top, "thin", "its rim is no place to stand");
  assert.ok(Math.abs(high.far_y - 0.06) < 1e-6, "beyond the rim is its floor");
  const low = lockOn({ at: { x: 0, z: 0 }, feet: 0, dir: [0, 1], speed: 2, jump: LEGS, things: [at0(hollow(1.2, 1.2, 0.5), 0, 0.95)] });
  assert.equal(low.action, "land");
  assert.ok(Math.abs(low.to.y - 0.06) < 1e-6, "landed on its floor, inside");
  assert.ok(low.wall_m > 0.45 && low.apex_m + STAND.tuck_m >= low.wall_m, "over its side");
});

test("a pad gives by its stuff's stiffness, as far as its thickness lets it", () => {
  const S = CAT.mechanics.substances, W = 75 * 9.81;
  const foam = softSink({ load_n: W, modulus_pa: S.polyurethane_foam.E_gpa * 1e9, nu: S.polyurethane_foam.nu, pad_m: 0.12 });
  const fill = softSink({ load_n: W, modulus_pa: S.polyester_fill.E_gpa * 1e9, nu: S.polyester_fill.nu, pad_m: 0.14 });
  const oak = softSink({ load_n: W, modulus_pa: S.white_oak_dry.E_gpa * 1e9, pad_m: 0.03 });
  assert.ok(foam.depth_m > 0.03 && foam.depth_m <= 0.7 * 0.12 + 1e-9, `a foam seat gives ${foam.depth_m}`);
  assert.ok(fill.bottomed && Math.abs(fill.depth_m - 0.7 * 0.14) < 1e-9, "a pillow mushes flat");
  assert.ok(oak.depth_m < 1e-4, "a table does not");
  // Stepped on, it goes down and stays down; let go of, it comes back.
  const s = { d: 0, v: 0 };
  for (let i = 0; i < 60; i += 1) sinkStep(s, W, foam.k_n_m, foam.most_m, 75, 1 / 30);
  assert.ok(Math.abs(s.d - foam.depth_m) < 0.004, `settled ${s.d}`);
  for (let i = 0; i < 90; i += 1) sinkStep(s, 0, foam.k_n_m, foam.most_m, 6, 1 / 30);
  assert.ok(s.d < 0.004);
});

const crate = (key, x, base, kg = 12, side = 0.6) => ({ key, kg, x, z: 0, hx: side / 2, hz: side / 2, yaw: 0, base, top: base + side });

test("one loaded thing: it holds while the weight is over its foot, and goes over when it is not", () => {
  const stool = [{ key: "s", kg: 4, x: 0, z: 0, hx: 0.17, hz: 0.17, yaw: 0, base: 0, top: 0.45 }];
  const mid = stackState(stool, { kg: 75, x: 0.05, z: 0, key: "s" });
  assert.ok(mid.stable && mid.margin_m > 0.1);
  const edge = stackState(stool, { kg: 75, x: 0.17 + STAND.hang_off_m, z: 0, key: "s" });   // hung on its side
  assert.ok(!edge.stable && edge.by.get("s").way[0] > 0.9, "it comes over toward the weight");
  assert.equal(needsRing(mid, { key: "s", kg: 75 }), null, "stood on still, the rules settle it");
  assert.equal(needsRing(mid, { key: "s", kg: 75, vh: 3 }), "light", "landed on at a run, a stool is kicked along");
  assert.equal(needsRing(edge, { key: "s", kg: 75 }), "unstable");
  const table = [{ key: "t", kg: 28, x: 0, z: 0, hx: 0.4, hz: 0.4, yaw: 0, base: 0, top: 0.75 }];
  assert.equal(needsRing(stackState(table, { kg: 75, x: 0.1, z: 0, key: "t" }), { key: "t", kg: 75 }), null, "a table stood on in the middle needs no solving");
  assert.equal(needsRing(stackState(stool, { kg: 75, x: 0.14, z: 0, key: "s" }), { key: "s", kg: 75 }), "near the edge", "a foot at a stool's edge: the ring carries it out");
});

test("a tall narrow tower cannot simply be climbed: the weight hung on its side takes it over", () => {
  const tower = [0, 1, 2, 3].map((i) => crate(`c${i}`, 0, i * 0.4, 9, 0.4));
  const alone = stackState(tower);
  assert.ok(alone.stable && alone.by.get("c0").carried_kg === 36);
  assert.deepEqual(alone.by.get("c3").on, ["c2"]);
  // Stood square on its top it holds (the weight is over its foot).
  assert.ok(stackState(tower, { kg: 75, x: 0.05, z: 0, key: "c3" }).stable);
  // Hung on its top edge (the body 0.3 m off the face) every joint is past its edge.
  const hung = stackState(tower, { kg: 75, x: 0.2 + STAND.hang_off_m, z: 0, key: "c3" });
  assert.ok(!hung.stable);
  assert.ok(hung.unstable.includes("c0"), "the whole of it goes, from its foot");
  // A wide low thing the same weight holds the same climber.
  assert.ok(stackState([{ key: "w", kg: 36, x: 0, z: 0, hx: 0.8, hz: 0.8, yaw: 0, base: 0, top: 1.6 }], { kg: 75, x: 0.8 + STAND.hang_off_m, z: 0, key: "w" }).stable, "the same weight with a wide foot holds");
  assert.ok(stackState([{ key: "w", kg: 300, x: 0, z: 0, hx: 0.8, hz: 0.8, yaw: 0, base: 0, top: 1.6 }], { kg: 75, x: 0.8 + STAND.hang_off_m, z: 0, key: "w" }).stable, "a heavy one does not come over");
});

test("a stack, object by object: the one too far over the edge of what it rests on goes alone", () => {
  // Three crates stepped out a little each (stable), and a fourth put far out on the third.
  const stack = [crate("a", 0, 0), crate("b", 0.1, 0.6), crate("c", 0.2, 1.2), crate("d", 0.2 + 0.36, 1.8)];
  const st = stackState(stack);
  assert.deepEqual(st.unstable, ["d"], "only the overhanging one");
  assert.ok(st.by.get("d").margin_m < 0 && st.by.get("d").way[0] > 0.9);
  assert.ok(st.by.get("c").stable && st.by.get("b").stable && st.by.get("a").stable, "the rest stand");
  assert.ok(Math.abs(st.by.get("a").carried_kg - 48) < 1e-9, "each carries all that is on it");
  // Its own centre of gravity decides it: weighted at its inner end it holds.
  const held = stackState([...stack.slice(0, 3), { ...stack[3], cx: stack[3].x - 0.2 }]);
  assert.ok(held.stable);
  // A stack leaning as a whole: each joint within its edge, the foot past it.
  const lean = [0, 1, 2, 3, 4].map((i) => crate(`k${i}`, i * 0.2, i * 0.6));
  const ls = stackState(lean);
  assert.ok(!ls.stable && ls.unstable.includes("k0") && ls.by.get("k4").stable);
  // Nothing under it: it is in the air.
  assert.ok(stackState([crate("a", 0, 0), crate("z", 2, 1)]).by.get("z").margin_m === -Infinity);
  // Resting on two: the support is the span of both.
  const bridge = stackState([crate("l", -0.5, 0), crate("r", 0.5, 0), { key: "plank", kg: 10, x: 0, z: 0, hx: 0.8, hz: 0.2, yaw: 0, base: 0.6, top: 0.65 }], { kg: 75, x: 0, z: 0, key: "plank" });
  assert.ok(bridge.stable && bridge.by.get("plank").on.length === 2);
});

test("pushing off: firm ground gives the whole jump; a light thing is kicked back; a pad eats some", () => {
  const v = [2.5, LEGS.speed, 0];
  const table = pushOff({ kg: 75, v, thing_kg: 300 });
  assert.ok(!table.slid && Math.abs(table.walker[0] - 2.5) < 1e-9 && table.back_ns === 0);
  assert.ok(Math.abs(table.impulse[0]) < 1e-9, "its feet hold it against the whole push");
  assert.ok(table.down_ns > 75 * LEGS.speed, "which goes down into it");
  const stool = pushOff({ kg: 75, v, thing_kg: 4, mu: 0.3 });
  assert.ok(stool.slid && stool.back_ns > 0 && stool.walker[0] < 2.5, "the stool goes back, and you go less far");
  assert.ok(stool.back_ns / 4 > 0.3, `kicked back at ${(stool.back_ns / 4).toFixed(2)} m/s`);
  const pad = pushOff({ kg: 75, v: [0, LEGS.speed, 0], thing_kg: 60, give_m: 0.06 });
  assert.ok(pad.walker[1] < LEGS.speed * 0.97 && pad.walker[1] > LEGS.speed * 0.6);
});

test("a roof overhead is walked under, not a wall; drawn roofs keep their undersides", () => {
  // A shelter's roof alone (its own thing, as the page draws it): 2.3 to 2.4 m up.
  const rb = [-1.7, 0, -0.85, 1.7, 2.4, 0.85], roof = at0(shapeOf(rb, fieldOfParts(rb, [[-1.7, 2.3, -0.85, 1.7, 2.4, 0.85]])));
  assert.ok(Math.abs(lowAt(roof.shape, 0, 0) - 2.3) < 1e-6);
  assert.equal(stepBlocked([roof], 0, 0, 0), null, "from the ground");
  assert.equal(stepBlocked([roof], 0, 0, 0.46), null, "from a seat under it");
  assert.ok(stepBlocked([roof], 0, 0, 0.7), "but stood high enough under it the head meets it");
  // Drawn triangles: a roof slab's lows are its underside, a post's its foot.
  const f = makeField(rb), tri = (a, b, c) => rasterTop(f, ...a, ...b, ...c);
  for (const y of [2.3, 2.4]) { tri([-1.7, y, -0.85], [1.7, y, -0.85], [1.7, y, 0.85]); tri([-1.7, y, -0.85], [1.7, y, 0.85], [-1.7, y, 0.85]); }
  tri([-1.65, 0, -0.8], [-1.65, 2.3, -0.8], [-1.6, 2.3, -0.8]);
  const s = shapeOf(rb, f);
  assert.ok(Math.abs(lowAt(s, 0, 0) - 2.3) < 1e-6 && Math.abs(topAt(s, 0, 0) - 2.4) < 1e-6);
  assert.ok(lowAt(s, -1.64, -0.8) < 1e-6, "the post's cell reaches the ground");
  assert.ok(stepBlocked([at0(s)], -1.64, -0.8, 0), "and stops a step");
});

test("the lock never lands where the page keeps the walker out (a building's outline), nor where something stands through the body", () => {
  const seat = at0(block(2.2, 0.46, 0.42), 0, 0.8);
  const go = { at: { x: 0, z: 0 }, feet: 0, dir: [0, 1], speed: 1.5, jump: LEGS, things: [seat] };
  assert.equal(lockOn(go).action, "land");
  const r = lockOn({ ...go, clear: (ax, az, bx, bz) => bz < 0.62 });
  assert.equal(r.action, "none"); assert.equal(r.reason, "a wall in the way");
  // A shelf low over the seat: no room to stand there.
  const shelf = at0(shapeOf([-1, 0, -0.3, 1, 1.4, 0.3], fieldOfParts([-1, 0, -0.3, 1, 1.4, 0.3], [[-1, 1.3, -0.3, 1, 1.4, 0.3]])), 0, 0.8, 0, 0, "shelf");
  assert.equal(lockOn({ ...go, things: [seat, shelf] }).action === "land", false);
});

test("underfoot keeps the thing stood on against another at its height, and takes a clearly higher one", () => {
  const a = at0(block(1, 0.46, 0.4), 0, 0, 0, 0, "a"), b = at0(block(1, 0.465, 0.4), 0, 0, 0, 0, "b"), c = at0(block(1, 0.6, 0.4), 0, 0, 0, 0, "c");
  assert.equal(underfoot([a, b], 0, 0, 0.46).thing.key, "b", "with nothing stood on: the highest");
  const k = underfoot([a, b], 0, 0, 0.46, STAND.step_m, a);
  assert.equal(k.thing.key, "a"); assert.ok(Math.abs(k.y - 0.46) < 1e-9);
  assert.equal(underfoot([a, c], 0, 0, 0.46, STAND.step_m, a).thing.key, "c");
});
