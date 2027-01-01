import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ailsOf, blowOn, bodyFor, crushOf, damaged, intoCar, lineInto, metBy, outOfCar, repairOf, shotAt, THINGS, zoneOfWay } from "../docs/city/car-crash.mjs";
import { shadeFor } from "../docs/city/cars.mjs";
import { damageLevel } from "../docs/city/crash.mjs";
import { bentAt, fieldOf } from "../docs/city/car-dents.mjs";
import { loadRules } from "../docs/city/core.mjs";

const read = (f) => JSON.parse(readFileSync(new URL(`../docs/${f}`, import.meta.url), "utf8"));
const C = read("object-catalogue.json"), R = loadRules(read("city/rules.json")), car = (id) => ({ model: id.split(".")[0], shade: shadeFor(id) }), B = (id) => bodyFor(R, C, car(id));
const into = (b, mps) => crushOf(b, "front", null, "front", 0.5 * b.kg * mps * mps, 2 * b.half)[0];

test("harder is deeper, and a light car gives more than a heavy one it meets", () => {
  const k = B("sedan.civic"); let last = 0; for (const v of [2, 5, 9, 13.4, 18]) { const c = into(k, v); assert.ok(c >= last); last = c; }
  assert.ok(into(k, 13.4) > 0.3 && into(k, 13.4) < 0.7, `30 mph into a wall: ${into(k, 13.4)}`);     // (a crash test's half metre)
  assert.ok(into(k, 1) < 0.03);
  const [minnow, drayman] = crushOf(B("economy.cuore"), "front", B("box_truck.truck"), "front", 80_000, 1.5); assert.ok(minnow > 1.3 * drayman, `${minnow} ${drayman}`);
  const [a, b] = crushOf(k, "front", k, "left", 60_000, 1.6); assert.ok(b > a, "a door gives before a front does");
});
test("the blow lands where it was: in the car's own frame, whichever way the car stands", () => {
  for (const yaw of [0, 1, 2.4, -2]) {
    const c = { x: 10, z: -4, yaw }, k = B("sedan.civic"), [x, z] = outOfCar(c, 0.5, -k.dims[2] / 2), back = intoCar(c, x, z); assert.ok(Math.hypot(back[0] - 0.5, back[1] + k.dims[2] / 2) < 1e-9);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), hit = blowOn(c, k, { at: { x, z, y: 0.5 }, way: { x: -fx, z: -fz }, crush: 0.4, by: THINGS.post, hard: 9 });
    assert.equal(hit.zone, "front"); assert.ok(hit.bias > 0.5); assert.equal(hit.marks[0][0], "d"); assert.ok(Math.abs(hit.marks[0][1] - 0.5) < 0.01 && hit.marks[0][6] > 0.99);
  }
  assert.equal(zoneOfWay(-1, 0.2), "right"); assert.equal(zoneOfWay(0, -1), "rear");
  const c = { x: 0, z: 0, yaw: 0 }, k = B("sedan.civic"), rub = blowOn(c, k, { at: { x: 1, z: -1, y: 0.6 }, way: { x: -1, z: 0 }, crush: 0.02, by: THINGS.wall, slip: { x: 0, z: 9 }, hard: 1.5 }), s = rub.marks.find((m) => m[0] === "s");
  assert.ok(s && s[6] > s[3] + 1, "scraped along towards its rear"); assert.equal(s[1], k.half);
});
test("the books and the eye agree: what the blow left is what is drawn, and it adds up", () => {
  const k = B("sedan.civic"), c = { x: 0, z: 0, yaw: 0 }, hit = (crush) => blowOn(c, k, { at: { x: 0, z: -2.3, y: 0.5 }, way: { x: 0, z: 1 }, crush, by: metBy(k, "front"), hard: 8 });
  const one = damaged(null, hit(0.3), { ...car("sedan.civic"), speed: 8 }), two = damaged(one, hit(0.3), { ...car("sedan.civic"), speed: 8 }), in1 = bentAt(fieldOf(one.marks, k.dims, k.body), k.dims, 0, 0.5, -2.27)[2], in2 = bentAt(fieldOf(two.marks, k.dims, k.body), k.dims, 0, 0.5, -2.27)[2];
  assert.ok(two.front > one.front && in2 > in1 && in1 > 0.2); assert.equal(damageLevel(two), "crumpled"); assert.ok(!one.marks.some((m) => two.marks.includes(m)), "the old record is left alone");
  const city = damaged(null, { zone: "rear" }, { ...car("suv.glk"), speed: 9 }); assert.ok(city.marks.length && city.rear > 0.2);
});
test("a shot goes in where it was aimed", () => {
  const k = B("sedan.civic"), c = { x: 0, z: 0, yaw: 0, y: 0 }, from = { x: 8, y: 1.5, z: 0 }, aim = (x, y, z) => { const v = [x - from.x, y - from.y, z - from.z], n = Math.hypot(...v); return { x: v[0] / n, y: v[1] / n, z: v[2] / n }; };
  const door = lineInto(c, k, from, aim(0.9, 0.6, 0), 60); assert.equal(door.pane, null); assert.ok(Math.abs(door.mark[1] - 0.9) < 0.01 && Math.abs(door.mark[2] - 0.6) < 0.05);
  assert.equal(lineInto(c, k, from, aim(0.8, 1.15, 0.2), 60).pane, "right"); assert.equal(lineInto(c, k, from, { x: 1, y: 0, z: 0 }, 60), null); assert.equal(lineInto(c, k, from, aim(0.9, 0.6, 0), 5), null);
  const d = shotAt(shotAt(null, door.mark, null, car("sedan.civic")), door.mark, "right", car("sedan.civic")); assert.equal(d.marks.length, 2); assert.equal(d.glass[3], 1);
});
test("hurt badly it is slower, pulls to the side that was hit, and smokes; lightly it is not", () => {
  assert.deepEqual(ailsOf(null), { pace: 1, pull: 0, smoke: 0 }); const nudge = ailsOf({ front: 0.1, bias: 0.8 }, 95); assert.deepEqual(nudge, { pace: 1, pull: 0, smoke: 0 });
  const bad = ailsOf({ front: 0.9, bias: -0.8 }, 20); assert.ok(bad.pace < 0.6 && bad.pace > 0.3 && bad.pull < -0.1 && bad.smoke > 0.8);
});
test("put right for what it is worth and how bad it is", () => {
  const d = { front: 0.5, rear: 0, left: 0, right: 0, scratch: 0.5, glass: [1, 0, 0, 0], marks: [["h", 0, 0, 0, 0, 0, 1]] }, ask = (id, dmg = d, condition = 70) => repairOf(R, { ...car(id), damage: dmg, condition })?.total ?? 0;
  assert.ok(ask("sports.porsche") > ask("sedan.civic") && ask("sedan.civic") > ask("economy.cuore")); assert.ok(ask("sedan.civic", { ...d, front: 0.9 }) > ask("sedan.civic")); assert.equal(repairOf(R, { ...car("sedan.civic"), damage: null, condition: 100 }), null);
  assert.ok(ask("economy.cuore", { front: 1, rear: 1, left: 1, right: 1, scratch: 1, glass: [1, 1, 1, 1] }, 0) < R.vehicles.cars["economy.cuore"].price, "never dearer than another of it");
});
