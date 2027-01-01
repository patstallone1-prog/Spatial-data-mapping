import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { GROUP_MAX, NOTCHES, VOICES_MAX, choose, gainOf, levelAt, notchesOf, panOf, reachOf } from "../docs/city/sound-levels.mjs";
import { COMMAND_SOUND, HAPPENINGS, Soundscape, bustle, roomOf, stepDb } from "../docs/city/soundscape.mjs";

const list = JSON.parse(readFileSync(new URL("../docs/city/sounds.json", import.meta.url), "utf8")).sounds;
const chance = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const you = (over = {}) => ({ x: 0, z: 0, yaw: 0, speed: 0, on: "concrete", air: false, swim: false, car: null, ride: false, room: null, ...over });
const calm = { rain: 0, wind: 0.3, fog: 0 };

test("nearer is louder, and nothing under one notch is played", () => {
  assert.ok(levelAt(80, 5) > levelAt(80, 10) && levelAt(80, 10) > levelAt(80, 40));
  assert.ok(Math.abs(levelAt(80, 10) - levelAt(80, 20) - 6) < 0.5);
  const src = (d, db = 80) => [{ key: "a", db, x: d, z: 0 }], reach = reachOf(80, 7);
  assert.equal(choose(src(reach * 0.95), { you: you(), volume: 7 }).size, 1);
  assert.equal(choose(src(reach * 1.05), { you: you(), volume: 7 }).size, 0);
  assert.ok(choose(src(reach * 0.95), { you: you(), volume: 7 }).get("a").notches >= 1);
  assert.equal(choose(src(1), { you: you(), volume: 0 }).size, 0);
  assert.ok(reachOf(80, 10) > reach && reachOf(80, 7, 1) < reach / 3);
  // Turned down a notch, everything is a notch less.
  assert.ok(Math.abs(notchesOf(60, 8) - notchesOf(60, 7) - 1) < 1e-9);
  assert.equal(gainOf(NOTCHES), 1); assert.ok(gainOf(1) < 0.02); assert.equal(gainOf(0), 0);
});
test("one that is playing is not cut at the very edge of hearing", () => {
  const s = [{ key: "a", db: 80, x: reachOf(80, 7) * 1.03, z: 0 }];
  assert.equal(choose(s, { you: you(), volume: 7 }).size, 0);
  assert.equal(choose(s, { you: you(), volume: 7, playing: new Set(["a"]) }).size, 1);
});
test("a crowd of sounds is held to a few, the loudest, and each group to its own", () => {
  const cars = Array.from({ length: 40 }, (_, i) => ({ key: `c${i}`, group: "engine", db: 90, x: 3 + i, z: 0 }));
  const out = choose(cars, { you: you(), volume: 10 });
  assert.equal(out.size, GROUP_MAX.engine); assert.ok(out.has("c0") && !out.has("c20"));
  const all = Object.keys(GROUP_MAX).flatMap((g) => Array.from({ length: 9 }, (_, i) => ({ key: g + i, group: g, db: 95, x: 2, z: i })));
  assert.equal(choose(all, { you: you(), volume: 10 }).size, VOICES_MAX);
});
test("left is left, whichever way you face", () => {
  assert.ok(panOf({ x: 0, z: 0, yaw: 0 }, 10, 0) > 0.5 && panOf({ x: 0, z: 0, yaw: 0 }, -10, 0) < -0.5);
  assert.ok(panOf({ x: 0, z: 0, yaw: Math.PI }, 10, 0) < -0.5);
  assert.ok(Math.abs(panOf({ x: 0, z: 0, yaw: 0 }, 0, -10)) < 0.01);
});
test("every sound the city can ask for is there, as a file", () => {
  const asked = new Set(Object.values(HAPPENINGS).flat().map(([s]) => s));
  for (const k of Object.values(COMMAND_SOUND)) assert.ok(HAPPENINGS[k], k);
  const S = new Soundscape({ random: chance(7) });
  const models = ["sedan", "bus", "truck", "motorcycle", "bike", "patrol"];
  for (let i = 0; i < 24000; i += 1) {
    const t = i * 0.1, phase = i % 4000;
    const s = S.step({ t, hour: (i / 1000) % 24, shore_m: 60, green: 0.8, unread: Math.floor(i / 5000), cooking: i % 700 < 90 ? 2 : 0, weather: { rain: phase > 2000 ? (phase - 2000) / 2000 : 0, wind: 0.5, fog: phase < 1000 ? 0.6 : 0 },
      you: you({ x: i * 0.14, speed: 1.4, on: ["concrete", "grass", "gravel", "wood", "tile", "metal"][Math.floor(i / 50) % 6], room: [null, null, "cafe", "restaurant", "bar", "home", "shop", "court", "hospital"][Math.floor(i / 300) % 9], swim: i % 900 > 860 }),
      vehicles: models.map((model, k) => ({ id: model, model, x: i * 0.14 + 40 * Math.sin(i / 30 + k), z: 6, speed: i % 200 < 40 ? 0 : 9, siren: model === "patrol", chase: i % 2000 > 1000, blocked: i % 200 < 30 ? 9 : 0 })),
      dogs: [{ id: "d", x: i * 0.14, z: 4 }], people: Array.from({ length: 7 }, (_, k) => ({ id: `p${k}`, x: i * 0.14 + k, z: 3, speed: 1.3, moving: true })) });
    for (const q of [...s.steady, ...s.once]) { asked.add(q.sound); assert.ok(Number.isFinite(q.db), q.sound); }
  }
  const missing = [...asked].filter((s) => !list[s]?.clips.length);
  assert.deepEqual(missing, []);
  assert.ok(asked.size > 55, `${asked.size}`);
  for (const [name, v] of Object.entries(list)) for (const c of v.clips) assert.ok(existsSync(new URL(`../docs/city/sounds/${c.file}`, import.meta.url)), `${name} ${c.file}`);
  // (A sound in the list that nothing asks for is only weight.)
  assert.deepEqual(Object.keys(list).filter((s) => !asked.has(s)), []);
});
test("a steady sound goes round, and a step does not", () => {
  const S = new Soundscape({ random: chance(3) }), loops = new Set(), shorts = new Set();
  for (let i = 0; i < 3000; i += 1) {
    const s = S.step({ t: i / 10, hour: 12, shore_m: 40, green: 0.5, weather: { rain: i > 1500 ? 0.9 : 0, wind: 0.4, fog: 0.5 }, you: you({ x: i * 0.13, speed: 1.3 }), vehicles: [{ id: "c", model: "bus", x: i * 0.13 + 9, z: 0, speed: i % 100 > 50 ? 8 : 0 }], people: [] });
    s.steady.forEach((q) => loops.add(q.sound)); s.once.forEach((q) => shorts.add(q.sound));
  }
  for (const n of loops) assert.equal(list[n].loop, true, n);
  for (const n of shorts) if (n !== "church") assert.equal(list[n].loop, false, n);
});
test("your steps keep to your pace and to what is under you; none in a car or in the air", () => {
  const steps = (over, n = 200) => { const S = new Soundscape({ random: chance(5) }); let k = 0, x = 0; const kinds = new Set(); for (let i = 0; i < n; i += 1) { x += (over.speed || 0) * 0.1; for (const q of S.step({ t: i / 10, hour: 12, weather: calm, you: you({ ...over, x }), vehicles: [], people: [] }).once) if (q.group === "steps") { k += 1; kinds.add(q.sound); } } return [k, [...kinds]]; };
  const [walk, on] = steps({ speed: 1.4, on: "grass" });
  assert.deepEqual(on, ["step_grass"]); assert.ok(walk / 20 > 1.5 && walk / 20 < 2.3, `${walk / 20} steps a second`);
  assert.ok(steps({ speed: 4 })[0] > walk);
  assert.equal(steps({ speed: 1.4, air: true })[0], 0); assert.equal(steps({ speed: 9, car: { id: "c", speed: 9 } })[0], 0); assert.equal(steps({ speed: 0 })[0], 0);
});
test("walking is quiet, quieter still on grass and the slower it is; running is loud; nothing falls silent", () => {
  const at = (v, on, run) => stepDb(v, on, run), heard = (db) => notchesOf(levelAt(db, 1), 7);
  assert.ok(at(3.22, "concrete", false) <= 66 - 8, "a walk is well under what every step was");
  assert.ok(at(3.22, "grass", false) <= at(3.22, "concrete", false) - 3 && at(1.4, "concrete", false) < at(3.22, "concrete", false));
  for (const on of ["concrete", "grass", "wood", "wet"]) { assert.ok(at(4.29, on, true) >= at(3.22, on, false) + 8, on); for (const v of [0.4, 1.4, 3.22]) assert.ok(heard(at(v, on, false)) >= 1, `${on} at ${v}`); }
});
test("what happens is heard: in at a door, into a car, down from a jump, a till", () => {
  const S = new Soundscape({ random: chance(2) }); let t = 0;
  const go = (over = {}, more = {}) => { t += 0.1; return S.step({ t, hour: 12, weather: calm, vehicles: [], people: [], you: you(over), ...more }).once.map((q) => q.sound); };
  go(); assert.ok(go({ room: "home" }).includes("door")); assert.ok(go().includes("door"));
  assert.ok(go({ room: "shop" }).includes("door_bell")); go();
  assert.ok(go({ car: { id: "c", model: "sedan", speed: 0 } }).includes("car_start")); go();
  go({ air: true, fall_ms: 7 }); assert.ok(go().includes("fall"));
  assert.ok(go({}, { unread: 1 }).includes("phone_note"));
  S.hear("till"); assert.ok(go().includes("till")); assert.equal(S.hear("no such thing"), false);
});
test("the street is quieter at night and dulled through a wall; a siren carries", () => {
  assert.ok(bustle(3.5) < 0.3 && bustle(8.5) > 0.95);
  const S = new Soundscape({ random: chance(4) });
  const s = S.step({ t: 0, hour: 12, weather: calm, you: you({ room: "home" }), people: [], vehicles: [{ id: "p", model: "patrol", x: 200, z: 0, speed: 15, siren: true }] });
  assert.equal(s.steady.find((q) => q.sound === "traffic_far").walls, 1);
  assert.ok(reachOf(106, 7) > 250);
  assert.ok(s.steady.some((q) => q.sound === "siren_wail" && q.walls === 1));
  assert.equal(roomOf(["shop:bar"]), "bar"); assert.equal(roomOf(["shop:hardware"]), "shop"); assert.equal(roomOf(["house"]), "home");
});
