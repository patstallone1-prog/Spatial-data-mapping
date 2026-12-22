// Everything is a body, and one law for any two of them meeting (docs/city/bodies.mjs).
//
// Two kinds of test. The table walks unlike pairs through the same function and checks that
// what comes out differs for the physical reason it should (never because a rule names the
// pair: there is none to name). The coverage tests fail when something the game draws has no
// physical entry. docs/80-physics.md.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createMechanics } from "../docs/city/mechanics.mjs";
import { createCollisions } from "../docs/city/mechanics-collide.mjs";
import { createWork } from "../docs/city/mechanics-work.mjs";
import { createBodies, BODIES } from "../docs/city/bodies.mjs";
import { VEHICLE_DIMS } from "../docs/city/vehicles.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const CAT = JSON.parse(read("../docs/object-catalogue.json")), R = JSON.parse(read("../docs/city/rules.json"));
const M = createMechanics(CAT), C = createCollisions(M, CAT), W = createWork(M), B = createBodies(M, C, CAT, R, W);
const MPH = 0.44704;
const car = (model = "sedan", opt = {}) => B.body(`vehicle:${model}`, { moving: true, dims: VEHICLE_DIMS[model], ...opt });
const hit = (q, mph, opt, o = {}) => B.meet(car(), B.body(q, opt), { speed_mps: mph * MPH, ...o });

// ---- a car leaving the road ------------------------------------------------------------------------

test("a car into a pole, a fence and a wall at the same speed: three different results, each for its own reason", () => {
  const pole = hit("furniture.street_light", 20), fence = hit("barrier.fence_board", 20), wall = hit("wall:concrete", 20);
  // The pole's own tube yields at its plastic moment before its four bolts let go: it bends over.
  assert.equal(pole.struck.whole, "bent"); assert.ok(pole.struck.bend_deg > 5 && pole.struck.bend_deg < 69);
  assert.equal(pole.lead.whole, "crumpled"); assert.ok(pole.lead.crush_m > 0.2, "a narrow thing goes deep into the car");
  // The fence's posts plough out of garden soil at about a kilonewton: it goes down and hardly slows the car.
  assert.equal(fence.struck.whole, "torn_out"); assert.ok(fence.lead.speed_after_mps > 0.95 * 20 * MPH);
  assert.ok(fence.lead.crush_m < 0.01, "the fence does not dent the car");
  // Reinforced concrete carries far more than a car's front can push: the car takes all of it.
  assert.equal(wall.struck.whole, "holds"); assert.ok(Math.abs(wall.lead.speed_after_mps) < 0.5); assert.equal(wall.lead.whole, "crumpled");
  // The same energy against a wide flat thing crushes less deep than against a narrow one (narrow_object).
  assert.ok(wall.lead.crush_m < pole.lead.crush_m + 0.02);
  assert.notEqual(pole.text, fence.text); assert.notEqual(fence.text, wall.text);
});

test("walls differ by how they are built: wood frame is broken through where brick cracks and concrete holds", () => {
  const at = (cls, mph) => hit(`wall:${cls}`, mph).struck.whole;
  assert.equal(at("stucco_render", 4), "holds");
  assert.equal(at("stucco_render", 11), "cracked", "the stucco cracks before the studs go");
  assert.equal(at("stucco_render", 22), "breached");
  assert.equal(at("brick", 22), "cracked");
  assert.equal(at("brick", 32), "breached");
  assert.equal(at("concrete", 25), "holds"); assert.notEqual(at("concrete", 45), "breached");
  // Broken through, the car goes on slower: it paid for the wall and took its weight with it.
  const through = hit("wall:stucco_render", 30);
  assert.ok(through.lead.speed_after_mps > 2 && through.lead.speed_after_mps < 30 * MPH * 0.8);
  assert.ok(through.struck.hole_m2 > 1 && through.struck.fragments.kg > 50);
  // The yield-line load is the catalogue's moment through 2 pi (m + m'), widened for the patch.
  const g = B.gives(B.body("wall:stucco_render"), 0.5, 1.84)[0];
  assert.equal(g.mode, "breach"); assert.ok(g.force_n > 4 * Math.PI * 12e3 && g.force_n < 3 * 4 * Math.PI * 12e3);
  assert.ok(B.gives(B.body("wall:concrete"), 0.5, 1.84)[0].force_n > 5 * g.force_n);
});

test("what a pole does follows its own section and its own hold", () => {
  // A parking meter's thin tube folds at a jogging pace; a street light needs a road speed; a utility
  // pole (solid wood, planted through paving) stops a car that a street light would not.
  assert.equal(hit("furniture.parking_meter", 11).struck.whole, "folded");
  assert.equal(hit("furniture.street_light", 11).struck.whole, "holds");
  assert.equal(hit("furniture.street_light", 30).struck.whole, "folded");
  assert.equal(hit("furniture.utility_pole", 30).struck.whole, "holds");
  assert.equal(hit("furniture.utility_pole", 45).struck.whole, "snapped", "wood breaks where steel bends");
  // The hydrant's breakaway flange shears first, and it lets the main's water out.
  const hy = hit("furniture.hydrant", 11);
  assert.equal(hy.struck.whole, "sheared"); assert.equal(hy.struck.releases, "water");
  // A bolted bench: its slats break first; a faster car then shears its bolts and throws it.
  assert.equal(hit("furniture.bench", 3).struck.whole, "cracked");
  assert.equal(hit("furniture.bench", 20).struck.whole, "sheared");
  // Changing only the bolts changes the answer: the same light on bolts half as thick shears instead of bending.
  const weak = B.meet(car(), B.body("furniture.street_light", { hold: { bolt_mm: 12 } }), { speed_mps: 20 * MPH });
  assert.equal(weak.struck.whole, "sheared");
});

test("a tree: a sapling goes down, a street tree stops the car, and the root plate grows with dbh squared times height", () => {
  // (A sapling's stem and its roots are about as strong as each other: it snaps or it is uprooted.)
  assert.ok(["uprooted", "snapped"].includes(hit("vegetation.tree", 30, { d_m: 0.12, height_m: 5 }).struck.whole));
  assert.equal(hit("vegetation.tree", 35, { d_m: 0.3, height_m: 10 }).struck.whole, "uprooted");
  const big = hit("vegetation.tree", 30, { d_m: 0.6, height_m: 15 });
  assert.equal(big.struck.whole, "holds"); assert.ok(big.lead.crush_m > 0.5);
  const g = (d, h) => B.gives(B.body("vegetation.tree", { d_m: d, height_m: h }), 0.5).find((x) => x.mode === "uproot").moment_nm;
  assert.ok(Math.abs(g(0.6, 10) / g(0.3, 10) - 4) < 0.01);
  assert.ok(Math.abs(g(0.3, 10) - CAT.mechanics.holds.constants.root_knm_per_m3 * 1e3 * 0.09 * 10) < 1);
});

test("loose things are knocked along by what the collision leaves, and slide to rest on their own friction", () => {
  const j = hit("barrier.jersey", 20), mv = j.struck;
  assert.equal(mv.whole, "slid");
  // Momentum is kept between the car and the two tonnes of barrier.
  const mP = car().kg, v1 = j.lead.speed_after_mps, v2 = mv.speed_after_mps;
  assert.ok(mP * v1 + 2000 * v2 <= mP * 20 * MPH + 1e-6 && mP * v1 + 2000 * v2 > 0.9 * mP * 20 * MPH);
  assert.ok(mv.moved_m > 1 && mv.moved_m < 8);
  // A shrub is run down, not struck: nothing dented, hardly slowed.
  const shrub = hit("vegetation.shrub", 20);
  assert.equal(shrub.lead.crush_m, 0); assert.ok(shrub.lead.speed_after_mps > 0.95 * 20 * MPH);
  // A window shatters and does not stop a car.
  const pane = hit("building.window", 11);
  assert.equal(pane.struck.whole, "shattered"); assert.ok(pane.lead.speed_after_mps > 0.9 * 11 * MPH);
});

test("car on car: both crush by their own stiffness, the softer side more; the struck car is shoved along", () => {
  const r = B.meet(car(), B.body("vehicle:sedan", { dims: VEHICLE_DIMS.sedan }), { speed_mps: 25 * MPH, struck_zone: "left" });
  assert.ok(r.struck.crush_m > 1.5 * r.lead.crush_m, "a door is softer than a front");
  assert.ok(r.struck.glass.some((g) => g.pane === "left" && g.how === "shattered"), "the door folds on its tempered pane");
  assert.ok(r.struck.speed_after_mps > 2 && r.lead.speed_after_mps < 25 * MPH);
  // A bus is ten times the mass: the car that hits its side stops and hardly moves it.
  const bus = B.meet(car(), B.body("vehicle:bus", { dims: VEHICLE_DIMS.bus }), { speed_mps: 25 * MPH, struck_zone: "left" });
  assert.ok(bus.struck.speed_after_mps < r.struck.speed_after_mps / 3);
  assert.ok(bus.lead.crush_m > r.lead.crush_m);
});

test("a car's glass: the laminated windscreen cracks once the crush reaches it; tempered panes go when the frame folds", () => {
  assert.deepEqual(hit("wall:concrete", 20).lead.glass, []);
  // A tall narrow thing (a tree, a pole) reaches the screen sooner than a flat wall does.
  const tree = hit("vegetation.tree", 40, { d_m: 0.6, height_m: 15 }), wall = hit("wall:concrete", 40);
  assert.ok(tree.lead.glass.some((g) => g.pane === "windscreen" && g.how === "cracked"));
  assert.ok(tree.lead.crush_m > wall.lead.crush_m);
  // Reversing into something: the rear pane, not the windscreen.
  const back = B.meet(car(), B.body("wall:concrete"), { speed_mps: 25 * MPH, zone: "rear" });
  assert.ok(back.lead.glass.every((g) => g.pane === "rear"));
});

test("the crush follows the published law: 30 mph into a rigid barrier is about half a metre, and the work is A C + B C^2/2 + A^2/2B a metre", () => {
  const r = hit("wall:concrete", 30);
  assert.ok(r.lead.crush_m > 0.4 && r.lead.crush_m < 0.65, `crush ${r.lead.crush_m}`);
  const [a, b] = CAT.mechanics.vehicles.classes.car.front.map((x) => x * 1e3), c = r.lead.crush_m, w = VEHICLE_DIMS.sedan[0];
  const work = w * (a * c + b * c * c / 2 + a * a / (2 * b));
  assert.ok(Math.abs(work - r.energy.in_j) / r.energy.in_j < 0.03, `work ${work} vs ${r.energy.in_j}`);
  // Twice the speed, four times the energy, and the crush grows with it.
  assert.ok(hit("wall:concrete", 40).lead.crush_m > 1.25 * hit("wall:concrete", 30).lead.crush_m);
  // No energy is made: what is left moving is never more than what came in.
  for (const q of ["furniture.street_light", "barrier.jersey", "wall:stucco_render", "furniture.hydrant", "furniture.bench"]) for (const mph of [5, 15, 30, 45]) { const x = hit(q, mph); assert.ok(x.energy.left_j <= x.energy.in_j * 1.0001, `${q} at ${mph}`); }
});

// ---- on foot --------------------------------------------------------------------------------------------

test("on foot, nothing is walked through and nothing stops you by decree", () => {
  const walk = (q, o = {}, opt) => B.walkInto(opt ? B.body(q, opt) : q, { speed_mps: 1.4, strength: 50, ...o });
  // Leaves are trodden on and crunch; a stick snaps under your weight; a thick one would hold.
  assert.equal(walk("vegetation.litter").pass, "trodden"); assert.equal(walk("vegetation.litter").struck.whole, "crushed");
  assert.equal(walk("vegetation.stick").struck.whole, "snapped");
  assert.notEqual(walk({ name: "branch", kg: 6, size_m: [1.5, 0.09, 0.09], hold: { kind: "loose" }, substance: "red_oak_dry", form: { shape: "round", section: { d_m: 0.09 }, span_m: 0.5, edge_r_m: 0.045, face_m2: 0.05 } }).struck.whole, "snapped");
  // A bottle or a can on the ground is kicked on; a brick too, less far.
  const can = walk("item:soda"), brick = walk("item:brick");
  assert.equal(can.pass, "kicked"); assert.equal(brick.pass, "kicked"); assert.ok(can.struck.moved_m > brick.struck.moved_m);
  // Long grass and a shrub are pushed through, the shrub slower.
  assert.equal(walk("vegetation.grass").pass, "brushed"); assert.ok(walk("vegetation.shrub").slow < walk("vegetation.grass").slow);
  // A chair is knocked aside without breaking stride; a table shifts if you lean on it.
  assert.equal(walk("furnishing:dining_chair").pass, "shoved"); assert.ok(walk("furnishing:dining_chair").struck.moved_m > 0.1);
  assert.equal(walk("furnishing:dining_table").pass, "pushed");
  // A loaded gondola stops you. At a walk a quarter of a tonne is hardly jerked and keeps its goods;
  // run into, the things nearest its edge go. A light table bumped at a walk sheds a little.
  const g = walk("furnishing:gondola"), gRun = walk("furnishing:gondola", { speed_mps: 4.5, strength: 100 });
  assert.equal(g.pass, "blocked"); assert.equal(g.struck.sheds_kg, 0);
  assert.equal(gRun.pass, "blocked"); assert.ok(gRun.struck.sheds_kg > 0.5 && gRun.struck.sheds_kg < 20);
  const table = walk("furnishing:display_table");
  assert.ok(table.struck.sheds_kg > 0.2 && table.struck.sheds_kg < 6, `a bumped table sheds ${table.struck.sheds_kg}`);
  // A free-standing shelf is tall for its base: a bump rocks it; run into at a sprint it goes over.
  assert.equal(walk("furnishing:shelf").struck.whole, "rocked");
  assert.equal(walk("furnishing:shelf", { speed_mps: 5, strength: 100 }).struck.whole, "tipped");
  // A wall, a pole and a tree stop you.
  for (const q of ["wall:stucco_render", "furniture.street_light", "vegetation.tree", "furnishing:till"]) assert.equal(walk(q).pass, "blocked", q);
  // A car in neutral gives to a full push (0.012 rolling resistance); braked it only rocks on its springs.
  const neutral = walk("vehicle:sedan", { strength: 100, pushing: true }, { braked: false }), braked = walk("vehicle:sedan", { strength: 100, pushing: true }, { braked: true });
  assert.equal(neutral.pass, "pushed"); assert.ok(neutral.need_n < neutral.push_n);
  assert.equal(braked.pass, "blocked"); assert.equal(braked.struck.whole, "rocked"); assert.ok(braked.struck.sway_m > 0.004 && braked.struck.sway_m < 0.03);
  // Walking into water is wading.
  assert.equal(walk("water.body").pass, "wade");
});

test("a bump's force is the body's own: about a kilonewton walking, and it rises with speed", () => {
  const slow = B.walkInto("wall:concrete", { speed_mps: 1.4 }), fast = B.walkInto("wall:concrete", { speed_mps: 5 });
  assert.ok(slow.force_n > 700 && slow.force_n < 1500, `walking bump ${slow.force_n}`);
  assert.ok(Math.abs(fast.force_n / slow.force_n - 5 / 1.4) < 0.1);
  assert.equal(slow.hurt, false); assert.equal(fast.hurt, true);
  // Whether a thing tips or slides is statics: mu against b / 2h.
  const tall = B.gives(B.body("furnishing:shelf"), 1.0)[0], low = B.gives(B.body("furnishing:coffee_table"), 0.25)[0];
  assert.equal(tall.mode, "tip"); assert.equal(low.mode, "slide");
  assert.ok(Math.abs(tall.force_n - (45 + 60) * 9.81 * (0.45 / 2) / 1.0) < 1);
});

// ---- let go of ------------------------------------------------------------------------------------------

test("a dropped thing: glass and china shatter on paving and not on turf; a can dents; an apple bounces", () => {
  const drop = (it, on, h) => B.drop(`item:${it}`, on, { height_m: h }).whole;
  assert.equal(drop("glass_bottle", "ground.sidewalk", 1), "shattered");
  assert.equal(drop("glass_bottle", "ground.lawn", 1), "holds");
  assert.equal(drop("mug", "ground.sidewalk", 1), "shattered");
  assert.equal(drop("mug", "ground.sidewalk", 0.03), "holds");
  assert.equal(drop("mug", "interior.floor_covering", 0.5), "holds", "a carpet beds it in");
  assert.notEqual(drop("apple", "ground.sidewalk", 1), "shattered");
  assert.notEqual(drop("brick", "ground.sidewalk", 1), "shattered");
  assert.equal(B.drop("item:glass_bottle", "ground.sidewalk", { height_m: 1 }).breaks_to, "glass_shards");
  // A plate or a bowl needs nothing but its material, its weight, its size and how thick it is.
  const plate = B.body({ name: "Plate", kg: 0.55, size_m: [0.27, 0.025, 0.27], substance: "ceramic_stoneware", form: { shape: "panel", section: { b_m: 0.27, h_m: 0.006 }, span_m: 0.27, edge_r_m: 0.003, face_m2: 0.04 } });
  assert.equal(B.drop(plate, "interior.floor", { height_m: 0.9 }).whole, "shattered");
  assert.equal(B.drop(plate, "interior.floor", { height_m: 0.01 }).whole, "holds");
});

// ---- the ground -----------------------------------------------------------------------------------------

test("the ground is material: each kind says what a hand can take, and each thing taken is an item", () => {
  const cases = { yard: "grass_blades", park: "grass_blades", terrain: "handful_of_dirt", tree_pit: "handful_of_mulch", beach: "handful_of_sand", nature_trail: "pebble", nature_forest_floor: "fallen_leaves", "litter:leaves": "fallen_leaves" };
  for (const [surface, item] of Object.entries(cases)) {
    const g = B.ground(surface);
    assert.ok(g, surface); assert.equal(g.takes[0].item, item, surface);
    assert.ok(M.substance(g.substance), surface);
  }
  for (const s of ["road", "walk", "kerb", "court"]) assert.deepEqual(B.ground(s).takes, [], `${s} gives nothing to a bare hand`);
  assert.equal(B.ground("door"), null); assert.equal(B.ground("furniture:street_light"), null);
  for (const [kind, g] of Object.entries(CAT.mechanics.ground)) {
    if (!g || typeof g !== "object" || !g.takes) continue;
    for (const t of g.takes) {
      const it = R.items[t.item];
      assert.ok(it, `${kind}: ${t.item} is not an item`);
      assert.ok(Math.abs(it.kg - t.kg) < 1e-9, `${t.item}: the ground gives ${t.kg} kg, the item weighs ${it.kg}`);
      assert.ok(B.body(`item:${t.item}`).stats, t.item);
    }
  }
  // Every ground archetype has a ground entry (what is it, even if nothing can be taken).
  for (const [id, a] of Object.entries(CAT.archetypes)) if (a.family === "ground") assert.ok(CAT.mechanics.ground[a.material] || a.material === "paint_marking" || a.material === "tactile_polymer" || a.material === "lumber", `${id}: ground material ${a.material}`);
});

// ---- coverage: nothing drawn without a physical entry ----------------------------------------------------

test("every archetype in the catalogue is a body: a substance, a hold, a size, and a mass unless it is built in", () => {
  const KINDS = new Set(Object.keys(CAT.mechanics.holds).filter((k) => !["about", "constants"].includes(k)));
  for (const id of Object.keys(CAT.archetypes)) {
    const b = B.body(id);
    if (b.not_physical) { assert.ok(["trigger.interactive", "view.marker"].includes(id), `${id} is drawn but not physical?`); continue; }
    assert.ok(b.stats?.layers?.length, `${id}: no substance`);
    assert.ok(KINDS.has(b.hold?.kind), `${id}: hold ${b.hold?.kind}`);
    assert.ok(b.size && b.size.w > 0 && b.size.h > 0, `${id}: size`);
    if (!["built_in"].includes(b.hold.kind) && !b.soft && !b.fluid && !b.ground) assert.ok(b.kg > 0, `${id}: no mass (hold ${b.hold.kind})`);
    if (b.wall) assert.ok(b.wall.moment_knm_m > 0 && b.wall.kg_m2 > 0, `${id}: wall`);
    // And it answers both questions without throwing.
    assert.ok(B.meet(car(), b, { speed_mps: 8 }).text !== undefined, id);
    assert.ok(B.walkInto(b, { speed_mps: 1.4 }).pass, id);
  }
});

test("every body entry is well formed, and every wall class and vehicle class is complete", () => {
  const MX = CAT.mechanics;
  for (const [key, e] of Object.entries(MX.bodies)) {
    if (key === "about" || key === "defaults") continue;
    if (e.not_physical || e.part_of) { if (e.part_of) assert.ok(MX.bodies[e.part_of], `${key}: part of ${e.part_of}`); continue; }
    assert.ok(e.hold?.kind && MX.holds[e.hold.kind], `${key}: hold`);
    if (e.form_of) assert.ok(MX.forms[e.form_of] || MX.bodies[e.form_of]?.form, `${key}: form_of ${e.form_of}`);
    if (e.substance) assert.ok(MX.substances[e.substance], `${key}: substance ${e.substance}`);
    if (e.form?.substance) assert.ok(MX.substances[e.form.substance], `${key}: form substance`);
    if (e.wall) assert.ok(MX.walls[e.wall], `${key}: wall ${e.wall}`);
    if (e.hold.kind === "bolted") assert.ok(e.hold.bolts > 0 && e.hold.bolt_mm > 0 && e.hold.circle_m > 0, `${key}: bolts`);
    if (e.hold.kind === "embedded") assert.ok(e.hold.depth_m > 0 && (["concrete", "paving"].includes(e.hold.in) || MX.substances[e.hold.in]), `${key}: embedded in ${e.hold.in}`);
    if (!key.includes(".") && !key.startsWith("furnishing:")) assert.fail(`${key}: a body key is an archetype id or furnishing:<role>`);
    if (key.includes(".")) assert.ok(CAT.archetypes[key], `${key}: not an archetype`);
    assert.ok(B.body(key).stats, key);
  }
  for (const [cls, w] of Object.entries(MX.walls)) { if (cls === "about") continue; assert.ok(MX.substances[w.face] && w.moment_knm_m > 0 && w.kg_m2 > 0 && w.breach_j_m2 > 0 && w.crack_share > 0, cls); for (const s of w.sources) assert.ok(MX.sources[s], `${cls}: source ${s}`); }
  for (const cls of Object.keys(CAT.claddings.classes)) assert.ok(MX.walls[cls], `cladding ${cls} has no wall assembly`);
  for (const [cls, v] of Object.entries(MX.vehicles.classes)) for (const k of ["kg", "front", "side", "rear", "bumper_m", "bonnet_edge_m", "bonnet_m", "glass_from_m", "max_length_m", "max_height_m"]) assert.ok(v[k] !== undefined, `${cls}.${k}`);
  for (const [k, s] of Object.entries(MX.holds)) if (s?.sources) for (const src of s.sources) assert.ok(MX.sources[src], `${k}: source ${src}`);
});

test("every vehicle model the city draws is a body, in a class that fits it", () => {
  for (const [model, dims] of Object.entries(VEHICLE_DIMS)) {
    const b = B.body(`vehicle:${model}`, { dims });
    assert.ok(b.kg > 500 && b.vehicle.front && b.vehicle.id, model);
    assert.ok(CAT.mechanics.vehicles.by_model[model], `${model}: name its class in mechanics.vehicles.by_model`);
    const r = B.meet(b, B.body("wall:concrete"), { speed_mps: 10 });
    assert.ok(r.lead.crush_m > 0.02, model);
  }
  // One nobody has listed is classed by its size.
  assert.equal(B.body("vehicle:new_hatchback", { dims: [1.7, 1.5, 4.0] }).vehicle.id, "small_car");
  assert.equal(B.body("vehicle:new_minibus", { dims: [2.2, 2.8, 7.5] }).vehicle.id, "truck");
  // A heavier class crushes less at the same speed against the same wall.
  assert.ok(B.meet(B.body("vehicle:bus", { dims: VEHICLE_DIMS.bus }), B.body("wall:concrete"), { speed_mps: 10 }).decel_g < B.meet(car(), B.body("wall:concrete"), { speed_mps: 10 }).decel_g);
});

test("every item in the rules is a body with a substance, and everything a shop room or a fitted interior stands on its floor has a furnishing entry", () => {
  for (const [id, it] of Object.entries(R.items)) {
    if (!it || typeof it !== "object" || it.service) continue;
    const b = B.body(`item:${id}`);
    assert.ok(b.kg > 0 && b.stats.layers.length, id);
    assert.ok(CAT.mechanics.item_materials[it.material_of || "plastic"] || CAT.materials[it.material_of], `${id}: material ${it.material_of} has no substance`);
    assert.ok(R.handling.materials[it.material_of || "plastic"], `${id}: material ${it.material_of} is not in handling.materials`);
  }
  for (const id of Object.keys(R.fixtures)) if (id !== "basis") assert.ok(B.body(`item:${id}`).kg > 0, id);
  // The roles the code draws: the shop rooms' fixtures (store-room.mjs, grocery-room.mjs) ...
  const roles = new Set();
  const store = read("../docs/city/store-room.mjs"), grocery = read("../docs/city/grocery-room.mjs");
  for (const m of store.match(/const SIZE = \{[\s\S]*?\};/)[0].matchAll(/([a-z_]+): \[/g)) roles.add(m[1]);
  for (const src of [store, grocery]) for (const m of src.matchAll(/case "([a-z_]+)"/g)) roles.add(m[1]);
  for (const m of grocery.matchAll(/role: "([a-z_]+)"/g)) roles.add(m[1]);
  // ... the furniture the page lays out in a fitted room (module 26) ...
  for (const m of read("../src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js").matchAll(/furniturePiece\([^,]+, "([a-z_]+)"/g)) roles.add(m[1]);
  // ... and every role in the interiors on disk (inferred houses, shops and restaurants).
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") { if (typeof x.role === "string" && (x.footprint || x.size || x.position || x.dims)) roles.add(x.role); Object.values(x).forEach(walk); } };
  for (const dir of ["../docs/inferred-interiors/", "../docs/inferred-interiors/houses/", "../docs/inferred-restaurants/"]) {
    let names = [];
    try { names = readdirSync(new URL(dir, import.meta.url)).filter((n) => n.endsWith(".json")); } catch { names = []; }
    for (const n of names.slice(0, 400)) { try { walk(JSON.parse(read(dir + n))); } catch { /* not a house */ } }
  }
  roles.delete("stocked");   // (the shop's own stocked shelves: drawn as shelves, role "shelf")
  assert.ok(roles.size > 40, `found ${roles.size} roles`);
  const missing = [...roles].filter((r) => !CAT.mechanics.bodies[`furnishing:${r}`]);
  assert.deepEqual(missing, [], `furnishing roles with no body: add mechanics.bodies["furnishing:<role>"]`);
  // A role nobody listed still gets a body, from its drawn size.
  const odd = B.body("furnishing:lobster_tank", { size_m: [1.2, 1.0, 0.6] });
  assert.ok(odd.kg > 20 && odd.hold.kind === "loose"); assert.equal(B.walkInto(odd).pass === "free", false);
});

test("every surface name the code writes resolves to an archetype, and so to a body", () => {
  const names = new Set();
  const sources = ["../docs/city/view.mjs", "../docs/city/courthouse.mjs", "../docs/inferred-interiors/renderer.mjs", ...readdirSync(new URL("../src/smc/renderer/page/module/", import.meta.url)).map((n) => `../src/smc/renderer/page/module/${n}`)];
  for (const f of sources) for (const m of read(f).matchAll(/surface\s*[:=]\s*["']([a-z0-9_:]+)["']/g)) names.add(m[1]);
  assert.ok(names.size > 60);
  // (Names the catalogue has never listed, each a view overlay or a part that is its host's:
  // listed here so a new one cannot join them unnoticed.)
  const KNOWN_GAPS = new Set(JSON.parse(read("./fixtures/uncatalogued_surfaces.json")));
  const missing = [...names].filter((n) => !B.archetypeOf(n) && !KNOWN_GAPS.has(n)).sort();
  assert.deepEqual(missing, [], "surface names with no archetype: add them to docs/object-catalogue.json surfaces");
  for (const n of names) if (B.archetypeOf(n)) assert.ok(B.body(n), n);
});

test("the law is pure: the same meeting gives the same answer, and nothing is changed by asking", () => {
  const before = JSON.stringify(CAT.mechanics.bodies);
  const a = hit("furniture.street_light", 25), b = hit("furniture.street_light", 25);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  assert.equal(JSON.stringify(CAT.mechanics.bodies), before);
  assert.ok(BODIES.crush_share > 0);
});

test("take_ground: a hand takes what the ground gives, within reach, and only things that come from the ground", async () => {
  const { CityWorld } = await import("../docs/city/world.mjs");
  const { loadRules } = await import("../docs/city/core.mjs");
  const w = new CityWorld(loadRules(JSON.parse(read("../docs/city/rules.json"))), { now: Date.UTC(2026, 10, 4, 21, 0) });
  const at = { x: 0, z: 0, lon: -122.4194, lat: 37.7749 };
  w.submit("ana", "join", { name: "Ana", at });
  const g = B.ground("yard");
  const r = w.submit("ana", "take_ground", { x: 1, z: 0.5, item: g.takes[0].item, surface: g.surface, at });
  assert.equal(r.ok, true, r.error); assert.equal(r.item, "grass_blades"); assert.equal(r.surface, "yard");
  assert.equal(w.player("ana").inventory.grass_blades, 1);
  assert.equal(w.submit("ana", "take_ground", { x: 40, z: 0, item: "handful_of_dirt", at }).ok, false, "too far");
  assert.equal(w.submit("ana", "take_ground", { x: 1, z: 0, item: "umbrella", at }).ok, false, "not the ground's to give");
  // One thing in the hands at a time: the grass goes down before the dirt is taken up.
  assert.match(w.submit("ana", "take_ground", { x: 1, z: 0, item: "handful_of_dirt", at }).error, /hands are full: put down the/);
  assert.equal(w.submit("ana", "drop", { item: "grass_blades", at }).ok, true);
  assert.equal(w.submit("ana", "take_ground", { x: 1, z: 0, item: "handful_of_dirt", at }).ok, true);
});

// ---- the page's colliders (docs/object-catalogue.mjs): a furnishing is solid whatever is under its holder ----
test("a furnishing's holder is one solid box: still solid when its model is nested deep, and it follows the holder when pushed", async () => {
  const THREE = await import("../docs/vendor/three-0.160.0/three.module.min.js");
  const { createCatalogue, createProximity } = await import("../docs/object-catalogue.mjs");
  const root = new THREE.Group();
  // As the page fits a room (module 26 furniturePiece): a holder named for its role, the model
  // two levels under it (a loaded file's own nodes), no name on the meshes themselves.
  const holder = new THREE.Group(); holder.position.set(4, 0, 0); holder.userData = { surface: "furnishing:shelf", editorFurnishing: { role: "shelf", size: [1.0, 2.0, 0.45] } };
  const model = new THREE.Group(), node = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.45).translate(0, 1, 0), new THREE.MeshBasicMaterial());
  node.add(mesh); model.add(node); holder.add(model); root.add(holder);
  // One with no size given: its box is taken round what is under it.
  const chair = new THREE.Group(); chair.position.set(0, 0, 3); chair.userData = { surface: "furnishing:dining_chair" };
  const seat = new THREE.Group(); seat.add(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.85, 0.5).translate(0, 0.425, 0), new THREE.MeshBasicMaterial())); chair.add(seat); root.add(chair);
  // A carpet is no obstacle, and a picture is its wall's.
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(2, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial()); rug.userData = { surface: "furnishing:carpet" }; rug.position.set(-4, 0.01, 0); root.add(rug);
  root.updateMatrixWorld(true);
  const p = createProximity({ THREE, catalogue: createCatalogue(CAT), roots: () => [root] });
  p.update(3, 0, 0, true);
  assert.ok(p.blocked(4, 0, 0.3), "the shelf stops a walker");
  assert.ok(p.blocked(4.45, 0.1, 0.3), "anywhere on its box");
  assert.equal(p.blocked(4, 1.2, 0.3), null, "and not beside it");
  assert.equal(p.blocked(4, 0, 0.3).c.surface, "furnishing:shelf");
  p.update(0, 0, 2.2, true);
  assert.ok(p.blocked(0, 3, 0.3), "the chair, by the box round its model");
  assert.equal(p.blocked(0, 3, 0.3, chair), null, "skipped when it is the thing being pushed");
  p.update(-4, 0, 0, true);
  assert.equal(p.blocked(-4, 0, 0.3), null, "a carpet is walked on");
  // Pushed: the box goes with the holder.
  holder.position.x = 5.5; p.update(4, 0, 0, true);
  assert.equal(p.blocked(4, 0, 0.3), null); assert.ok(p.blocked(5.5, 0, 0.3));
  assert.deepEqual(p.unresolved(), {});
});

test("the page asks the engine when the walker meets a thing, and the city answers", () => {
  const mover = read("../src/smc/renderer/page/module/23-pins-1-2-and-3.js"), city = read("../src/smc/renderer/page/module/30-the-living-city.js"), view = read("../docs/city/view.mjs");
  assert.match(mover, /livingCity\.walkerMeets\(struck, p\.x, p\.z, toX, toZ\)/);
  assert.match(mover, /met === "through"/);
  assert.match(city, /wallsStop: \(ax, az, bx, bz\) =>/);
  assert.match(view, /walkerSlide, carsAt, walkerMeets,/);
  for (const fn of ["function walkerMeets(", "function shiftThing(", "function tipThing(", "function rockThing(", "function stepMovers(", "function shopBump(", "function crashInto(", "function layObject(", "function holeIn(", "function kickThings(", "function crashTarget(", "function layThing(", "function wallBreak("]) assert.ok(view.includes(fn), fn);
  // Nothing of a crash is a thing to pick up: the kit's parts are no longer thrown.
  assert.ok(!/debrisKit|loadDebris\(/.test(view), "the debris kit is gone");
  assert.match(view, /const debrisParts = \[\];/);
});
