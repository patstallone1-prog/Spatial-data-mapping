// The game's hands and body (docs/city/handling.mjs), the bar of eight and the inventory grid
// (docs/city/inventory.mjs), the world's checks behind them (world.mjs: pick up, throw, swing,
// checkout, rest at a bed), and people going in and out by doors (fleet.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { cityTime, loadRules } from "../docs/city/core.mjs";
import { City, DOOR_STEP_M, Roster } from "../docs/city/fleet.mjs";
import { canLift, jumpOf, liftKg, physOf, swingOf, throwOf, weightClass } from "../docs/city/handling.mjs";
import { BAR, SLOTS, STACK, arrange, barSlotOf, bulky, canTake, carried, pocketable, swap } from "../docs/city/inventory.mjs";
import { Streets, placeFromBuilding } from "../docs/city/people.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { cardFee } from "../docs/city/wallet.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const timeAt = (ms) => cityTime(ms, R.clock.zone);
const NOON = Date.UTC(2026, 9, 6, 19, 0);

test("every thing has a material, a way to be held and a length", () => {
  for (const [id, it] of Object.entries(R.items)) {
    if (typeof it !== "object" || it.service) continue;
    assert.ok(R.handling.materials[it.material_of], `${id}: material ${it.material_of}`);
    assert.ok(["hand", "two_hands", "shoulder", "tool"].includes(it.hold), `${id}: hold ${it.hold}`);
    assert.ok(it.length_m > 0, `${id}: length`);
  }
});

test("lifting by strength: a cinder block is heavy, an 80 lb bag too heavy for the untrained", () => {
  assert.equal(liftKg(R, 20), 24);
  assert.equal(weightClass(R, 0.4, 20), "light");
  assert.equal(weightClass(R, 16, 20), "very heavy");
  assert.equal(weightClass(R, 36, 20), "too heavy to lift");
  assert.equal(weightClass(R, 36, 60), "very heavy");
  assert.equal(canLift(R, "concrete_mix", 20).ok, false);
  assert.match(canLift(R, "concrete_mix", 20).reason, /too heavy for you to lift/);
  assert.equal(canLift(R, "brick", 20, 14, 15).ok, false);   // liftable, but more than you can carry
});

test("throws: light things fly, heavy ones are heaved or refused; glass breaks, drinks spill", () => {
  const ball = throwOf(R, "apple", 20), brick = throwOf(R, "brick", 20), block = throwOf(R, "cinder_block", 20);
  assert.ok(ball.ok && brick.ok && block.ok);
  assert.ok(ball.speed > brick.speed && brick.speed > block.speed, `${ball.speed} > ${brick.speed} > ${block.speed}`);
  assert.ok(ball.range > 8 && block.range < 2.5, `apple ${ball.range} m, block ${block.range} m`);
  assert.equal(throwOf(R, "car_door", 20).ok, false);          // 25 kg: too heavy for you to lift
  assert.equal(throwOf(R, "car_door", 100).ok, true);          // the strong heave it
  assert.equal(throwOf(R, "ladder", 100).ok, false);           // unwieldy
  assert.equal(throwOf(R, "beer", 20).lands, "breaks");
  assert.equal(throwOf(R, "coffee", 20).lands, "spills");
  assert.ok(throwOf(R, "axe", 100).range > throwOf(R, "axe", 0).range);
});

test("swings: tools as tools, rigid things as a blunt blow, soft things and lumps not at all", () => {
  assert.equal(swingOf(R, null, 20).kind, "fists");
  assert.equal(swingOf(R, "axe", 20).kind, "axe");
  const plank = swingOf(R, "lumber", 20), bottle = swingOf(R, "glass_bottle", 20);
  assert.ok(plank.ok && plank.kind === "blunt" && plank.joules > bottle.joules);
  assert.ok(bottle.ok && bottle.breaks);
  assert.equal(swingOf(R, "t_shirt", 20).ok, false);
  assert.equal(swingOf(R, "cinder_block", 100).ok, false);    // both arms to hold
  assert.equal(swingOf(R, "nails", 20).ok, false);             // too small to swing
});

test("jumps by strength, against body and load", () => {
  const plain = jumpOf(R, 20), strong = jumpOf(R, 100), loaded = jumpOf(R, 20, 20), tall = jumpOf(R, 20, 0, { height_m: 1.95 });
  assert.ok(plain.height > 0.25 && plain.height < 0.45, `${plain.height} m`);
  assert.ok(strong.height > 0.6 && strong.height < 0.9, `${strong.height} m`);
  assert.ok(loaded.height < plain.height * 0.7);
  assert.ok(tall.height > plain.height);
  assert.ok(Math.abs(plain.flight - (2 * plain.speed) / 9.81) < 1e-9);
});

test("the bar and the grid keep where things are; new things go to the bar first", () => {
  let slots = arrange([], { apple: 2, axe: 1 });
  assert.equal(slots.length, SLOTS);
  assert.deepEqual(slots.slice(0, 2).sort(), ["apple", "axe"]);
  slots = swap(slots, 0, 12);
  const moved = slots[12];
  slots = arrange(slots, { apple: 2, axe: 1, water: 1 });
  assert.equal(slots[12], moved);              // kept where it was put
  assert.equal(slots[0], "water");             // the new thing in the first free bar slot
  slots = arrange(slots, { water: 1 });
  assert.equal(slots.filter(Boolean).length, 1);
  assert.equal(barSlotOf(slots, "water"), 0);
  // Full bar: the next thing goes into the grid.
  const many = Object.fromEntries(["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((k) => [k, 1]));
  const full = arrange([], many);
  assert.equal(full.slice(0, BAR).filter(Boolean).length, BAR);
  assert.equal(full[BAR], "i");
});

function world() {
  const w = new CityWorld(R, { seed: "controls", now: NOON });
  w.submit("me", "join", { name: "Tester", at: { x: 0, z: 0, lon: -122.4335, lat: 37.8006 } });
  return w;
}

test("the world: too heavy to pick up, a throw lands (or breaks), a swing with a soft thing is refused", () => {
  const w = world(), p = w.players.get("me");
  w.items.set("bag1", { id: "bag1", item: "concrete_mix", qty: 1, x: 1, z: 0 });
  const heavy = w.submit("me", "pick_up", { id: "bag1" });
  assert.equal(heavy.ok, false);
  assert.match(heavy.error, /too heavy for you to lift/);
  w.items.set("b1", { id: "b1", item: "brick", qty: 1, x: 1, z: 0 });
  const got = w.submit("me", "pick_up", { id: "b1" });
  assert.ok(got.ok, got.error);
  assert.equal(got.class, "medium");
  w.submit("me", "hold", { item: "brick" });
  const r = w.submit("me", "throw", { to: { x: 4, z: 0 } });
  assert.ok(r.ok, r.error);
  assert.equal(p.inventory.brick, undefined);
  assert.equal(p.hands, null);
  assert.equal(w.items.get(r.dropped).item, "brick");
  // Too far for the throw: it lands where the throw goes.
  p.inventory.brick = 1; p.hands = "brick";
  const far = w.submit("me", "throw", { to: { x: 500, z: 0 } });
  assert.ok(far.ok && far.at.x < 15, `${far.at.x}`);
  // A bottle breaks where it lands: shards there, not the bottle.
  p.inventory.glass_bottle = 1; p.hands = "glass_bottle";
  const bottle = w.submit("me", "throw", { to: { x: 3, z: 1 } });
  assert.equal(bottle.lands, "breaks");
  assert.equal(w.items.get(bottle.dropped).item, "glass_shards");
  // A T-shirt does not swing.
  p.inventory.t_shirt = 1; p.hands = "t_shirt";
  const soft = w.submit("me", "strike", { target: { key: "bench@1,1", archetype: "furniture.bench", x: 1, z: 1, spec: { name: "Bench", material: "lumber", break_j: 900 } } });
  assert.equal(soft.ok, false);
  assert.match(soft.error, /too soft to swing/);
});

test("a thrown thing that hits someone hurts them, and is battery", () => {
  const w = world(), p = w.players.get("me");
  p.inventory.brick = 1; p.hands = "brick";
  const r = w.submit("me", "throw", { to: { x: 5, z: 0 }, hit: { id: "npc:x:1", name: "Sam", x: 5, z: 0 }, witnesses: 2 });
  assert.ok(r.ok, r.error);
  assert.ok(r.hit.injury.type);
  assert.ok(r.hit.offence && r.hit.fine === 0, "battery, charged when it is caught (law.mjs)");
  assert.ok(w.harm.get("npc:x:1").health < 100);
});

test("the shop's checkout: the whole basket with tax, or nothing", () => {
  const w = world(), p = w.players.get("me");
  const place = { id: "shop1", x: 0, z: 0, keys: ["shop:hardware"] };
  const before = w.ledger.balance(p.account);
  const r = w.submit("me", "checkout", { place, cart: [{ item: "hammer", qty: 1 }, { item: "nails", qty: 2 }] });
  assert.ok(r.ok, r.error);
  assert.equal(p.inventory.hammer, 1);
  assert.equal(p.inventory.nails, 2);
  assert.ok(r.tax > 0);
  assert.equal(before - w.ledger.balance(p.account), r.total + cardFee(R, r.total));
  // Not sold here; more than you can pay for: nothing bought.
  assert.equal(w.submit("me", "checkout", { place, cart: [{ item: "coffee", qty: 1 }] }).ok, false);
  const rich = w.submit("me", "checkout", { place, cart: [{ item: "drill", qty: 20 }, { item: "ladder", qty: 20 }] });
  assert.equal(rich.ok, false);
  assert.equal(p.inventory.drill, undefined);
});

test("rest only at a bed", () => {
  const w = world();
  const none = w.submit("me", "rest", { on: true });
  assert.equal(none.ok, false);
  assert.match(none.error, /bed/);
  assert.ok(w.submit("me", "rest", { on: true, bed: { building: "b1" } }).ok);
  assert.ok(w.submit("me", "rest", { on: false }).ok);
});

test("people leave and enter by the door: out along its line, never through the wall", () => {
  const ways = [];
  for (let i = 0; i <= 4; i += 1) {
    const along = Array.from({ length: 5 }, (_, j) => j * 100);
    ways.push({ kind: "street", pts: along.map((v) => [i * 100, v]), lanes: 2, oneway: 0, id: `v${i}`, name: `${i} Avenue` });
    ways.push({ kind: "street", pts: along.map((v) => [v, i * 100]), lanes: 2, oneway: 0, id: `h${i}`, name: `${i} Street` });
  }
  const streets = new Streets(ways), roster = new Roster(R, { seed: "doors" }), places = [];
  for (let i = 0; i < 4; i += 1) for (let j = 0; j < 4; j += 1) {
    // A 30 m square building in each block, its door in the middle of the wall facing z = j*100.
    const cx = i * 100 + 50, cz = j * 100 + 50;
    const b = { id: `b${i}${j}`, x: cx, z: cz, archetype: (i + j) % 3 ? "residential" : "office", floors: 3, area: 900, shops: (i * 4 + j) % 5 ? [] : [{ t: "cafe", n: "Cup" }], name: `${i}${j} Test St`, tag: "apartments",
      door: { x: cx, z: cz - 15, nx: 0, nz: 1 } };
    const pl = placeFromBuilding(b, streets, R);
    if (pl) places.push(pl);
  }
  roster.add(places);
  const city = new City(R, roster, streets, { seed: "doors", timeAt });
  const inside = (P, x, z) => Math.abs(x - P.x) < 14.9 && Math.abs(z - P.z) < 14.9;
  const dayStart = Date.UTC(2026, 9, 6, 7, 0);
  let doorways = 0, checked = 0;
  for (const p of [...roster.people.values()].slice(0, 60)) {
    for (let s = 6 * 3600; s < 21 * 3600; s += 4) {
      const pos = city.personAt(p, timeAt(dayStart + s * 1000), undefined, { x: 200, z: 200 });
      if (!pos || pos.indoors || pos.mode !== "walk") continue;
      checked += 1;
      if (pos.through) doorways += 1;
      for (const P of places) {
        if (!inside(P, pos.x, pos.z)) continue;
        // Inside a building only on its threshold, in the doorway.
        assert.ok(pos.through && Math.hypot(pos.x - P.door.x, pos.z - P.door.z) < 1, `${p.id} inside ${P.id} at ${pos.x.toFixed(1)},${pos.z.toFixed(1)} (${pos.activity})`);
      }
    }
  }
  assert.ok(checked > 300, `${checked} samples`);
  assert.ok(doorways > 0, "nobody went through a door");
  assert.equal(DOOR_STEP_M, 1.6);
});

test("up to four of a thing share a slot; more take the next free slots", async () => {
  const { STACK, slotCount, slotsUsed } = await import("../docs/city/inventory.mjs");
  assert.equal(STACK, 4);
  let slots = arrange([], { apple: 9, axe: 1 });
  assert.equal(slots.filter((id) => id === "apple").length, 3);          // 4 + 4 + 1
  const counts = slots.map((_, i) => slotCount(slots, { apple: 9, axe: 1 }, i)).filter((n, i) => slots[i] === "apple");
  assert.deepEqual(counts, [4, 4, 1]);
  assert.equal(slotsUsed({ apple: 9, axe: 1 }), 4);
  // Eating some: the last stack goes first, and the others keep their places.
  const before = slots.indexOf("apple");
  slots = arrange(slots, { apple: 4, axe: 1 });
  assert.equal(slots.filter((id) => id === "apple").length, 1);
  assert.equal(slots.indexOf("apple"), before);
  // A thing moved to the grid keeps its stack there.
  slots = swap(slots, before, 20);
  slots = arrange(slots, { apple: 6, axe: 1 });
  assert.equal(slots[20], "apple");
  // Stacks fill in slot order: the new stack (earlier, on the bar) is full, the grid's holds the rest.
  assert.equal(slotCount(slots, { apple: 6, axe: 1 }, slots.indexOf("apple")), 4);
  assert.equal(slotCount(slots, { apple: 6, axe: 1 }, 20), 2);
});

test("picking up the same thing twice stacks it, and a full inventory says so", () => {
  const w = world();
  const p = w.players.get("me");
  w.items.set("a1", { id: "a1", item: "apple", qty: 1, x: 0.5, z: 0 });
  w.items.set("a2", { id: "a2", item: "apple", qty: 1, x: 0.5, z: 0.2 });
  assert.ok(w.submit("me", "pick_up", { id: "a1" }).ok);
  assert.ok(w.submit("me", "pick_up", { id: "a2" }).ok);
  assert.equal(p.inventory.apple, 2);
  const things = Object.keys(R.items).filter((id) => pocketable(R, id) && id !== "hammer").sort((a, b) => R.items[a].kg - R.items[b].kg).slice(0, 32);
  for (const id of things) p.inventory[id] = 1;   // every slot taken
  w.items.set("a3", { id: "a3", item: "hammer", qty: 1, x: 0.5, z: 0 });
  const r = w.submit("me", "pick_up", { id: "a3" });
  assert.equal(r.ok, false);
  assert.match(r.error, /no room/);
});

test("only things of use go in the inventory; the rest is carried, one load at a time (docs/148)", () => {
  for (const id of ["shovel", "hammer", "jacket", "boots", "bandage", "prescription", "duct_tape", "flashlight", "umbrella", "leash"]) assert.ok(pocketable(R, id), `${id} is kept`);
  for (const id of ["apple", "groceries", "coffee", "grass_blades", "twig", "pebble", "bouquet", "toy", "lamp", "cushion", "candle", "brick", "bicycle", "parcel", "ladder"]) assert.ok(!pocketable(R, id), `${id} is carried`);
  for (const id of R.inventory.items) assert.ok(R.items[id], `${id} is an item`);
  const w = world(), p = w.players.get("me"), put = (id, item, extra = {}) => w.items.set(id, { id, item, qty: 1, x: 0.5, z: 0, ...extra });
  put("a", "apple"); put("b", "twig"); put("h", "hammer");
  assert.ok(w.submit("me", "pick_up", { id: "a" }).ok);
  const no = w.submit("me", "pick_up", { id: "b" });
  assert.equal(no.ok, false); assert.match(no.error, /put down the apples first/i);
  // A thing of use still goes in the inventory; but it is not held while the hands carry something.
  assert.ok(w.submit("me", "pick_up", { id: "h" }).ok);
  assert.match(w.submit("me", "hold", { item: "hammer" }).error, /hands are full/);
  assert.ok(w.submit("me", "hold", { item: "apple" }).ok);
  const down = w.submit("me", "drop", { item: "apple", spot: { x: 0.4, z: 0.1, y: 0.74 } });
  assert.ok(down.ok); assert.equal(w.items.get(down.dropped).y, 0.74, "on the table it was put on");
  assert.ok(w.submit("me", "hold", { item: "hammer" }).ok);
  assert.ok(w.submit("me", "pick_up", { id: "b" }).ok);
  assert.equal(p.hands, null, "the hammer is back in the inventory");
  assert.ok(w.submit("me", "drop", { item: "twig" }).ok);
  // A till bags what goes in a bag; the bag is put down and taken up whole.
  p.inventory.bread = 1; p.inventory.milk = 2; p.bag = true;
  const bag = w.submit("me", "drop", { item: "bread", all: true });
  assert.ok(bag.ok, bag.error); assert.deepEqual(carried(R, p.inventory), []); assert.deepEqual(w.items.get(bag.dropped).contents, { bread: 1, milk: 2 });
  assert.ok(w.submit("me", "pick_up", { id: bag.dropped }).ok);
  assert.equal(p.inventory.milk, 2); assert.equal(p.inventory.hammer, 1);
  assert.equal(p.inventory.grocery_tote, undefined, "the bag is what it is in, not another thing");
  assert.ok(canTake(R, p, "eggs", 1, { till: true }).ok && !canTake(R, p, "eggs").ok, "a till packs it in; off the ground it does not go in");
  assert.ok(bulky(R, "flat_pack_shelf") && !canTake(R, p, "flat_pack_shelf", 1, { till: true }).ok);
  // Things that came with no bag to carry them (a box unpacked): at your feet, but for one.
  p.bag = null; const n = w.items.size;
  const r = w.submit("me", "status");
  assert.equal(carried(R, p.inventory).length, 1); assert.equal(w.items.size, n + 1); assert.equal(r.fell.length, 1);
  assert.ok(!canTake(R, { inventory: { pebble: STACK } }, "pebble").ok, "a handful is a handful");
});

test("a thing let go of lies where it came to rest: told once by who let go of it, near it", () => {
  const w = world(), p = w.players.get("me");
  p.inventory.apple = 1;
  const { dropped: id } = w.submit("me", "drop", { item: "apple" });
  const pose = { x: 0.6, y: 0.76, z: 0.2, qx: 0, qy: 0.7071, qz: 0, qw: 0.7071 };
  assert.ok(w.submit("me", "settle_item", { id, pose }).ok);
  assert.equal(w.items.get(id).y, 0.76); assert.equal(w.items.get(id).q.length, 4);
  assert.equal(w.submit("me", "settle_item", { id, pose: { ...pose, x: 60 } }).ok, false, "not that far");
  assert.equal(w.submit("me", "settle_item", { id, pose: { x: 1, y: NaN, z: 1 } }).ok, false);
  assert.ok(w.submit("me", "move_item", { id, to: { x: 1, z: 0 } }).ok);
  assert.equal(w.items.get(id).y, undefined, "pushed off it, it is on the ground again");
});

test("X aims at the nearest target's height and turns to it; G walks over with the legs", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  // aimOf, run: the arm's forward angle to a person's chest, a bench's top, a tree's trunk.
  const body = src.slice(src.indexOf("  const SHOULDER_M"), src.indexOf("  //: U (or a right click)"));
  const aimOf = new Function(`${body}; return aimOf;`)();
  const person = aimOf({ kind: "person", d: 0.9 }).arm, bench = aimOf({ kind: "thing", t: {}, d: 0.8 }).arm;
  assert.ok(Math.abs(person - Math.PI / 2) < 0.15, `a punch at a person is level: ${person}`);
  assert.ok(bench < person - 0.4, `at a bench it goes down: ${bench}`);
  assert.ok(bench >= 0.5 && person <= 2.1);
  // The swing turns you to what it is aimed at, and the blow lands on that.
  assert.match(src, /const aim = theirs \? \{[^\n]*\} : nearestHittable\(R\.tools\.reach_m, p\.hands \? R\.tools\.reach_m : FIST_THING_M\);\n    if \(aim\) ctx\.faceTo\?\.\(aim\.x, aim\.z\);/);
  // (Something held: the captured swing's own length and strike where it is loaded, else SWING's.)
  assert.match(src, /startAct\("swing", heldDur \? heldDur \/ 1\.15 : p\.hands \? SWING\.dur_s : PUNCH\.dur_s,\s*heldDur && heldReach \? Math\.min\(0\.9, heldReach\.at_s \/ heldDur\) : p\.hands \? SWING\.hit : PUNCH\.hit,\s*\(\) => \(aim\?\.kind === "person" && !p\.hands \? punchLands\(aim, "right"\) : aim\?\.kind === "car" \? strikeCar\(aim, p\.hands \? null : "right"\) : aim \? strikeKey\(null, aim, \{ exact: true \}\) : null\)\)/);
  // An empty hand punches straight out at that height rather than swinging overhead; what is held
  // is swung through it (body-moves.mjs; city_body_moves.test.mjs reads the curves).
  assert.match(src, /const S = p\?\.hands \? swingPose\(t, arm, hold === "two_hands" \|\| hold === "shoulder"\) : punchPose\(t, arm\);/);
  // The walk over to a thing is stepped by the page's walker (legs moving), not slid.
  assert.match(src, /ctx\.animateWalk\?\.\(moved, dx \/ d, dz \/ d\);/);
  assert.match(src, /autoWalk: \(dt\) => \(doorWalk\.on \? doorWalk\.step\(dt\) : stepReach\(dt\)/);
});

test("an empty hand stays empty: something picked up goes to another slot, and is held only when chosen", () => {
  // Slot 0 is chosen and empty: the apple goes to slot 1, not into the hand.
  let slots = arrange([], { apple: 1 }, 0);
  assert.equal(slots[0], null);
  assert.equal(slots[1], "apple");
  // With something already chosen and held, the next thing takes the first free place as before.
  slots = arrange(["axe"], { axe: 1, apple: 1 }, -1);
  assert.deepEqual(slots.slice(0, 2), ["axe", "apple"]);
  // Only when everywhere else is full does it land in the kept slot.
  const full = Array.from({ length: SLOTS }, (_, i) => (i === 3 ? null : `thing${i}`));
  const inv = Object.fromEntries(full.filter(Boolean).map((id) => [id, 1]));
  assert.equal(arrange(full, { ...inv, apple: 1 }, 3)[3], "apple");
});
