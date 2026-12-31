// No door from outside opens into a bathroom (module 23 doorsOffBathrooms): moved along its wall,
// or gone where the house has another, never left where there is a choice.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const M23 = readFileSync(new URL("../src/smc/renderer/page/module/23-pins-1-2-and-3.js", import.meta.url), "utf8");
const cut = (from, to) => { const a = M23.indexOf(from), b = M23.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, from); return M23.slice(a, b); };
const src = `${cut("const BATHROOM_KINDS", "window.kerbsideBathroomDoors")}\n${cut("function doorOn(entry, edge, t, width, source) {", "// The wall segments within reach of a point")}\nreturn { doorsOffBathrooms, doorOpensIntoBathroom, bathroomDoorStats, doorOn };`;
// A house 12 m along x (z from 0 to 8), its front the z = 0 edge; a bathroom in its front-left 3 m.
function house(rooms) {
  const entry = { local: [[0, 0], [12, 0], [12, 8], [0, 8], [0, 0]], doors: [] };
  const insideFootprint = (e, x, z) => x > 0 && x < 12 && z > 0 && z < 8;
  const api = new Function("insideFootprint", "hideDoor", "garageSpansOnEdge", "terrainGroundAt", "entryFloorY", "DOOR_HEIGHT_M", src)(insideFootprint, () => {}, () => [], () => 0, () => 0.2, 2.1);
  const kindAt = (x, z) => (rooms.find((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) || {}).kind || null;
  return { entry, kindAt, ...api };
}
const ROOMS = [{ kind: "full_bathroom", x0: 0, x1: 3, z0: 0, z1: 3 }, { kind: "living", x0: 3, x1: 12, z0: 0, z1: 8 }, { kind: "bedroom", x0: 0, x1: 3, z0: 3, z1: 8 }];

test("a door into a bathroom is moved along its wall to the next room", () => {
  const { entry, kindAt, doorsOffBathrooms, doorOpensIntoBathroom, doorOn, bathroomDoorStats } = house(ROOMS);
  entry.doors = [doorOn(entry, 0, 1.5 / 12, 1.0, 2)];
  assert.ok(doorOpensIntoBathroom(entry.doors[0], kindAt));
  assert.equal(doorsOffBathrooms(entry, kindAt), 1);
  const d = entry.doors[0];
  assert.equal(entry.doors.length, 1);
  assert.ok(!doorOpensIntoBathroom(d, kindAt));
  assert.ok(d.cx > 3.4 && d.cx < 4.5, `just past the bathroom: ${d.cx}`);
  assert.equal(bathroomDoorStats.moved, 1);
  assert.equal(entry.shellNeedsRebuild, true);
});

test("a door into a living room is left alone", () => {
  const { entry, kindAt, doorsOffBathrooms, doorOn } = house(ROOMS);
  entry.doors = [doorOn(entry, 0, 0.6, 1.0, 2)];
  const before = { ...entry.doors[0] };
  assert.equal(doorsOffBathrooms(entry, kindAt), 0);
  assert.deepEqual({ ...entry.doors[0] }, before);
});

test("where its whole wall is the bathroom's, the door goes if there is another, and stays if it is the only one", () => {
  const rooms = [{ kind: "toilet", x0: 0, x1: 12, z0: 0, z1: 2 }, { kind: "living", x0: 0, x1: 12, z0: 2, z1: 8 }];
  const two = house(rooms);
  two.entry.doors = [two.doorOn(two.entry, 0, 0.5, 1.0, 2), two.doorOn(two.entry, 2, 0.5, 1.0, 1)];
  assert.equal(two.doorsOffBathrooms(two.entry, two.kindAt), 1);
  assert.equal(two.entry.doors.length, 1);
  assert.equal(two.entry.doors[0].edge, 2);
  const one = house(rooms);
  one.entry.doors = [one.doorOn(one.entry, 0, 0.5, 1.0, 2)];
  assert.equal(one.doorsOffBathrooms(one.entry, one.kindAt), 0);
  assert.equal(one.entry.doors.length, 1);
  assert.equal(one.bathroomDoorStats.left, 1);
});

test("both kinds of rooms are checked: a stored house's and a fitted plan's", () => {
  assert.match(M23, /doorsOffBathrooms\(entry, \(x, z\) => \{ const lx = x - origin\[0\], ly = -z - origin\[1\];/);
  const M26 = readFileSync(new URL("../src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js", import.meta.url), "utf8");
  assert.match(M26, /doorsOffBathrooms\(entry, roomKindAt\)/);
});

test("the way in stays clear at a door just moved off a bathroom, and in a house too shallow for a hall", () => {
  const M26 = readFileSync(new URL("../src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js", import.meta.url), "utf8"), a = M26.indexOf("function entryAccessZones("), b = M26.indexOf("\nfunction ", a + 9);
  const zonesIn = (deep) => new Function("insideFootprint", `${M26.slice(a, b)}\nreturn entryAccessZones;`)((e, x, z) => x > 0 && x < 12 && z > 0 && z < deep);
  const holds = (ring, x, z) => { let s = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > z) !== (ring[j][1] > z) && x < (ring[j][0] - ring[i][0]) * (z - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) s = !s; return s; };
  const { entry, kindAt, doorsOffBathrooms, doorOn } = house(ROOMS);
  entry.doors = [doorOn(entry, 0, 1.5 / 12, 1.0, 2)]; doorsOffBathrooms(entry, kindAt);
  const d = entry.doors[0]; assert.ok(!d.mesh);
  for (const [deep, reach] of [[8, 1.8], [2, 1.8]]) { const z = zonesIn(deep)(entry, []); assert.ok(z.length, `house ${deep} m deep`); assert.ok(z.some((ring) => holds(ring, d.cx, reach) && holds(ring, d.cx - 0.45, 0.5) && holds(ring, d.cx + 0.45, 0.5))); }
  assert.equal(zonesIn(8)({ doors: [{ ...d, offBath: false }] }, []).length, 0, "a door that is never drawn asks for nothing");
});

test("a door moved off a bathroom is clear of its wall's windows before the rooms are furnished, and is not moved again", () => {
  const M24 = readFileSync(new URL("../src/smc/renderer/page/module/24-nearby-what-is-round-the.js", import.meta.url), "utf8"), a = M24.indexOf("const doorWindowStats ="), b = M24.indexOf("window.kerbsideDoorWindows", a);
  const entry = { local: [[0, 0], [12, 0], [12, 8], [0, 8], [0, 0]], doors: [] }, inside = (e, x, z) => x > 0 && x < 12 && z > 0 && z < 8;
  const kindAt = (x, z) => (ROOMS.find((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) || {}).kind || null;
  const make = (windows) => new Function("insideFootprint", "hideDoor", "garageSpansOnEdge", "knownWindowsOnEdge", "WOOD_DOORS", "DOOR_HEIGHT_M", "terrainGroundAt", "entryFloorY", `${M24.slice(a, b)}\n${src.replace(/return \{ doorsOffBathrooms/, "return { doorClearOfWindows, doorsOffBathrooms")}`)(
    inside, () => {}, () => [], () => windows, { clear_m: 0.1, move_step_m: 0.1, move_most_m: 3 }, 2.1, () => 0, () => 0.2);
  const w = make([{ u: 3.2, w: 1.6, v: 0.9, h: 1.2 }]), door = w.doorOn(entry, 0, 1.5 / 12, 1.0, 2); entry.doors = [Object.assign(door, { entry })];
  w.doorsOffBathrooms(entry, kindAt);
  assert.equal(door.windowsSettled, true); assert.ok(door.cx > 5.3, `past the window: ${door.cx}`);
  const at = door.cx; w.doorClearOfWindows(door, 0, 0.2); assert.equal(door.cx, at, "the zone kept clear for it stays right");
  assert.ok(!w.doorOpensIntoBathroom(door, kindAt)); assert.equal(door.overWindows.length, 0);
  const all = make([{ u: 0, w: 12, v: 0.9, h: 1.2 }]), tight = all.doorOn(entry, 0, 1.5 / 12, 1.0, 2); entry.doors = [Object.assign(tight, { entry })]; all.doorsOffBathrooms(entry, kindAt);
  assert.ok(!all.doorOpensIntoBathroom(tight, kindAt), "off the bathroom all the same"); assert.equal(tight.overWindows.length, 1, "and the window gives way");
});

test("an export settles a fitted house's doors before it hangs them, and moves none that hangs", () => {
  const M26 = readFileSync(new URL("../src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js", import.meta.url), "utf8"), a = M26.indexOf("function fittedPlan("), b = M26.indexOf("function buildInterior(", a);
  assert.ok(a > 0 && b > a);
  const { entry, kindAt, doorsOffBathrooms, doorOpensIntoBathroom, doorOn } = house(ROOMS);
  // The same house as a plan of 12 x 8 m about its middle, y northwards: a bathroom front left, a living room, a bedroom.
  const plan = { l: 12, w: 8, rooms: [[0, [-600, 100, -300, 100, -300, 400, -600, 400]], [1, [-300, -400, 600, -400, 600, 400, -300, 400]], [2, [-600, -400, -300, -400, -300, 100, -600, 100]]] };
  const { fittedPlan, settleFittedDoors } = new Function("INTERIORS", "xy", "HEADSET", "commercialInterior", "doorsOffBathrooms", "pointInRing", `${M26.slice(a, b)}\nreturn { fittedPlan, settleFittedDoors };`)(
    { library: [plan], kinds: ["bathroom", "living", "bedroom"] }, () => [6, -4], false, () => false, doorsOffBathrooms, (x, z, ring) => { let s = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > z) !== (ring[j][1] > z) && x < (ring[j][0] - ring[i][0]) * (z - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) s = !s; return s; });
  entry.fit = [0, false, 1, 1, 0, 0, 0, 12, 8, 1, 3]; entry.way = {};
  assert.deepEqual(fittedPlan(entry).rooms.map((r) => r.kind), ["bathroom", "living", "bedroom"]);
  entry.doors = [doorOn(entry, 0, 1.5 / 12, 1.0, 2)]; assert.ok(doorOpensIntoBathroom(entry.doors[0], kindAt));
  assert.equal(settleFittedDoors(entry), 1); assert.ok(!doorOpensIntoBathroom(entry.doors[0], kindAt));
  assert.equal(settleFittedDoors({ ...entry, generatedInteriorRef: {} }), 0, "a stored house's rooms are not known yet");
  const hung = { ...entry, doorsHung: true, doors: [doorOn(entry, 0, 1.5 / 12, 1.0, 2)] }, at = hung.doors[0].cx;
  assert.equal(doorsOffBathrooms(hung, kindAt), 0); assert.equal(hung.doors[0].cx, at);
  const exporter = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8");
  assert.ok(exporter.indexOf("R.settleDoors?.(e)") < exporter.indexOf("kerbsideDoors?.showAll(") && exporter.indexOf("kerbsideDoors?.showAll(") < exporter.indexOf("e.doorsHung = true"));
});
