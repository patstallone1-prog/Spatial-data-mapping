// Through a door (docs/153): the sequence worked from where the walker really is, and an open
// doorway a way through the wall for the body as well as for the eye.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { createThroughDoor, leafDistance, THROUGH } from "../docs/city/through-door.mjs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MODULE = "src/smc/renderer/page/module/";
const VIEW = read("docs/city/view.mjs");
const M23 = read(`${MODULE}23-pins-1-2-and-3.js`), M24 = read(`${MODULE}24-nearby-what-is-round-the.js`), M26 = read(`${MODULE}26-rooms-laid-out-as-rooms.js`);
const fn = (src, name) => { const at = src.indexOf(`\nfunction ${name}(`); assert.ok(at >= 0, name); return src.slice(at + 1, src.indexOf("\n}\n", at) + 2); };
const line = (src, re) => { const m = re.exec(src); assert.ok(m, String(re)); return m[0]; };

//: Taken through one door: every frame looked at.
function go({ dir = 1, dt = 0.05, w = 0.92, a = -0.5, i = dir * -1.4, h = 1.2, free = "both", readyAt = 0, latchRight = true, sliding = false, blockAt = null, each = null }) {
  const T = createThroughDoor(), out = T.begin({ w, latchRight, sliding }, dir, { free, h }), seen = [], hand = [0, 0];
  let t = 0, near = 9, turned = 0, leapt = 0, swung = 0, was = { h: out.h, angle: out.angle };
  while (out.going && t < 60) {
    T.frame(dt, a, i, t >= readyAt);
    if (seen.at(-1) !== out.phase) seen.push(out.phase);
    const step = Math.hypot(out.da, out.di), to = i + out.di;
    // (A shut leaf is a wall.)
    assert.ok(!(Math.sign(i) !== Math.sign(to) && out.angle < 0.45 && !sliding), "walked through a shut door");
    leapt = Math.max(leapt, step / dt); swung = Math.max(swung, Math.abs(out.angle - was.angle) / dt);
    turned = Math.max(turned, Math.abs(Math.atan2(Math.sin(out.h - was.h), Math.cos(out.h - was.h))) / dt);
    if (blockAt === null || dir * to < dir * blockAt) { a += out.da; i = to; }
    t += dt; was = { h: out.h, angle: out.angle };
    if (!sliding) near = Math.min(near, leafDistance(w, out.angle, a, i));
    T.handleAt(hand); each?.(out, a, i, hand, T);
  }
  return { out, seen, t, near, turned, leapt, swung, a, i };
}

test("in and out: turned to it, up to it, the handle, the leaf, through, and shut again", () => {
  assert.deepEqual(go({ dir: 1 }).seen, ["go", "face", "reach", "push", "through", "back", "shut", "settle"]);
  assert.deepEqual(go({ dir: -1, a: 0.1, i: 1.8, h: 0 }).seen, ["go", "face", "reach", "pull", "out", "draw", "shut", "settle"]);
});

test("it ends the far side of a shut door from anywhere near, at any frame rate, whatever the leaf's width", () => {
  for (const dir of [1, -1]) for (const w of [0.76, 0.92, 1.05, 1.2]) for (const dt of [1 / 60, 0.05, 0.1]) for (const [a, i, h] of [[-0.6, 1.4, 1.2], [0.45, 0.6, 0], [2.6, 1.1, -2.5], [0.2, 3.4, 3]]) {
    const r = go({ dir, w, dt, a, i: i * -dir, h }), at = JSON.stringify({ dir, w, dt, a, i });
    assert.equal(r.out.ended, "through", at);
    assert.equal(r.out.angle, 0, at);
    assert.ok(dir > 0 ? r.i > 1.4 : r.i < -0.3, `${at}: ended at ${r.i}`);   // (in: a step or two on, room behind for the view)
    assert.ok(r.near > 0.18, `${at}: the leaf came to ${r.near.toFixed(2)} m of them`);
    assert.ok(r.leapt < 1.4 && r.turned < THROUGH.turn_rad_s + 0.01 && r.swung < 2.2, `${at}: ${r.leapt} m/s, ${r.turned} and ${r.swung} rad/s`);
    assert.ok(r.t < 16, `${at}: ${r.t} s`);
  }
});

test("the leaf moves under the hand: it is on the handle, within an arm of them, while they swing it", () => {
  for (const dir of [1, -1]) go({ dir, each: (out, a, i, hand, T) => {
    if (out.phase !== "push" && out.phase !== "pull" && out.phase !== "shut") return;
    assert.equal(out.hold, 1, out.phase);
    assert.ok(T.handleFrom(a, i, out.angle) < 0.85, `${out.phase}: ${T.handleFrom(a, i, out.angle).toFixed(2)} m to the handle`);
  } });
});

test("the hand on the handle's side; the other when that one is full; an elbow when both are", () => {
  const first = (o) => { let hand = null; go({ ...o, each: (out) => { if (out.phase === "push" || out.phase === "pull") hand ??= out.hand; } }); return hand; };
  assert.equal(first({ latchRight: true }), "R");
  assert.equal(first({ latchRight: false }), "L");
  assert.equal(first({ dir: -1, latchRight: true }), "L");
  assert.equal(first({ latchRight: true, free: "L" }), "L");
  assert.equal(first({ free: "none" }), "elbow");
});

test("rooms still coming: they stand at the open door until there are some", () => {
  const r = go({ readyAt: 9, each: (out, a, i) => { if (out.phase === "wait") assert.ok(i < 0, "waited outside"); } });
  assert.ok(r.seen.includes("wait"));
  assert.equal(r.out.ended, "through");
  assert.ok(r.t > 9);
  assert.equal(go({ readyAt: Infinity }).out.ended, "no rooms");
});

test("something in the way: it gives up, it does not go on for ever", () => {
  for (const dir of [1, -1]) { const r = go({ dir, blockAt: dir * -0.9 }); assert.equal(r.out.ended, "blocked"); assert.ok(r.t < 12); }
});

// ---- the page's walls --------------------------------------------------------------------------
//: A house 10 m square, its front along z = 0, its door in the middle of it: the page's own guards
//: over it. (d.nz = 1: in is +z.)
function house(door = {}, entry0 = {}) {
  const ring = [[-5, 0], [5, 0], [5, 10], [-5, 10], [-5, 0]];
  const entry = { local: ring, minX: -5, maxX: 5, minZ: 0, maxZ: 10, way: { osm_id: 1 }, interior: { rooms: [] }, floorY: 0, ...entry0 };
  const d = { entry, edge: 0, t0: 0.455, t1: 0.545, width: 0.9, cx: 0, cz: 0, ux: 1, uz: 0, nx: 0, nz: 1, open: false, angle: 0, mesh: {}, stoopPlan: null, ...door };
  entry.doors = [d];
  const src = [
    "const FOOTPRINT_CELL = 32, WALKER_RADIUS_M = 0.3; let enteredEntry = null;",
    line(M24, /const DOORWAY_CLEAR_RAD = [^\n]+/), line(M24, /const DOORWAY_PAST_M = [^\n]+/),
    ...["stairRecessClear", "doorwayOpen", "openDoorwayAt", "passDoorway"].map((n) => fn(M24, n)),
    fn(M26, "firstBuildingCollision"),
    fn(M23, "walkerFootprintInside"), fn(M23, "walkerFootprintBlocked"),
    "return { firstBuildingCollision, walkerFootprintBlocked, walkerFootprintInside, passDoorway, openDoorwayAt, entered: () => enteredEntry };",
  ].join("\n");
  const inside = (e, x, z) => x > e.minX && x < e.maxX && z > e.minZ && z < e.maxZ;
  const grid = { get: () => [entry] };
  const near = (x, z, ax, az, bx, bz) => { const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2))); return (x - ax - t * (bx - ax)) ** 2 + (z - az - t * (bz - az)) ** 2; };
  return { d, entry, ...new Function("footprintGrid", "insideFootprint", "distanceToSegmentSquared", src)(grid, inside, near) };
}
//: Walked straight at the door from the street, in steps: how far in it gets.
function walkIn(H, x = 0) {
  let z = -1.5;
  for (let k = 0; k < 60; k += 1) {
    const to = z + 0.06;
    if (H.firstBuildingCollision(x, z, x, to) !== null || H.walkerFootprintBlocked(x, to, x, z) || H.walkerFootprintInside(x, to)) break;
    z = to; H.passDoorway(x, z);
  }
  return z;
}
test("an open door is walked in at (the outline was solid but by Enter: stopped at nothing you could see)", () => {
  const open = house({ open: true, angle: 1.49 });
  assert.ok(walkIn(open) > 1.5, `got to ${walkIn(open)}`);
  assert.equal(open.entered(), open.entry, "and the house is the one they are in");
});
test("a shut door, the wall beside an open one, and a door with nothing behind it stay solid", () => {
  assert.ok(walkIn(house()) < 0);
  assert.ok(walkIn(house({ open: true, angle: 1.49 }), 1.2) < 0);
  assert.ok(walkIn(house({ open: true, angle: 0.4 })) < 0, "not until the leaf is out of the way");
  assert.ok(walkIn(house({ open: true, angle: 1.49 }, { interior: null })) < 0);
  assert.ok(walkIn(house({ open: true, angle: 1.49, atGrade: true })) < 0);
});
test("a flat alcove is walked into, up to its door, and through it when it is open", () => {
  const alcove = { stoopPlan: { depth: 0.9, width: 1.2, steps: 0 }, stoopSurface: { stairs: true } };
  const shut = walkIn(house(alcove)); assert.ok(shut > 0.4 && shut < 0.75, `to its door: ${shut}`);
  assert.ok(walkIn(house({ ...alcove, open: true, angle: 1.49 })) > 1.8);
});

test("a designed front's own door is the way in: the doorway goes to it, one leaf of a pair, before the rooms are made", () => {
  const ring = [[0, 0], [12, 0], [12, 10], [0, 10], [0, 0]], inside = (e, x, z) => x > 0 && x < 12 && z > 0 && z < 10;
  const settle = (openings, at = 0.5) => {
    const entry = { local: ring, way: {} };
    const plan = { origin_lon_lat: [0, 0], facades: [{ a: [0, 0], b: [12, 0], openings }] };
    const { doorOn, doorsToDrawnFront } = new Function("storeExteriorFor", "xy", "insideFootprint", [line(M23, /const DRAWN_DOOR_MAX_M = [^\n]+/), fn(M23, "doorOn"), fn(M23, "doorsToDrawnFront"), "return { doorOn, doorsToDrawnFront };"].join("\n"))(() => plan, () => [0, 0], inside);
    const door = doorOn(entry, 0, at, 1, 2); entry.doors = [door]; doorsToDrawnFront(entry, entry.doors); return door;
  };
  const door = (u, w, o = {}) => ({ component_kind: "door", u, v: 0, w, h: 2.3, ...o });
  const one = settle([{ component_kind: "window", u: 5, v: 0.6, w: 3, h: 2 }, door(2, 1.05), door(9.5, 1.05)]);
  assert.ok(Math.abs(one.cx - 2.525) < 1e-9 && one.width === 1.05, "the nearer of the two");
  const pair = settle([door(4, 1.8)]);
  // (Going in along +z, the right hand is toward -x.)
  assert.ok(Math.abs(pair.cx - 4.45) < 1e-9 && Math.abs(pair.width - 0.9) < 1e-9, `one leaf: ${pair.cx}, ${pair.width}`);
  assert.equal(settle([door(4, 0.55)]).cx, 6, "not one too narrow for a body");
  assert.equal(settle([]).cx, 6);
});

test("a guessed door on another wall gives way to the front's drawn one; a door the map knows stays beside it (docs/175)", () => {
  const ring = [[0, 0], [12, 0], [12, 10], [0, 10], [0, 0]], inside = (e, x, z) => x > 0 && x < 12 && z > 0 && z < 10;
  const plan = { origin_lon_lat: [0, 0], facades: [{ a: [0, 0], b: [0, -10], role: "secondary", openings: [{ component_kind: "door", u: 3, v: 0, w: 1.4 }] }, { a: [0, 0], b: [12, 0], role: "public", openings: [{ component_kind: "door", u: 8, v: 0, w: 1.3, leaf_count: 2 }] }] };
  const far = (px, pz, ax, az, bx, bz) => { const L = (bx - ax) ** 2 + (bz - az) ** 2, t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / L)); return (px - ax - t * (bx - ax)) ** 2 + (pz - az - t * (bz - az)) ** 2; };
  const { doorOn, doorsToDrawnFront } = new Function("storeExteriorFor", "xy", "insideFootprint", "distanceToSegmentSquared", [line(M23, /const DRAWN_DOOR_MAX_M = [^\n]+/), fn(M23, "doorOn"), fn(M23, "doorsToDrawnFront"), "return { doorOn, doorsToDrawnFront };"].join("\n"))(() => plan, () => [0, 0], inside, far);
  for (const [source, left] of [[2, 1], [1, 2]]) {
    const entry = { local: ring, way: {} }; entry.doors = [doorOn(entry, 2, 0.5, 1, source)];
    doorsToDrawnFront(entry, entry.doors);
    const d = entry.doors.at(-1);
    assert.equal(entry.doors.length, left);
    assert.ok(d.edge === 0 && Math.abs(d.cx - 8.65) < 1e-9 && d.width === 1.3 && d.nz > 0.99, JSON.stringify([d.edge, d.cx, d.width]));
  }
});

test("the drawn door swings: its own vertices turned about its hinge, and put back as they were", async () => {
  const THREE = await import("../docs/vendor/three-0.160.0/three.module.min.js");
  const { Mesher } = await import("../docs/storefront-renderer.mjs");
  const mesher = new Mesher(THREE), material = new THREE.MeshBasicMaterial(), group = new THREE.Group(), front = new THREE.Group();
  mesher.face(new THREE.Matrix4());   // (the front along +x, out +z)
  const leaf = { hinge: [2, 0, 0], along: [1, 0], out: [0, 1], w: 1, r: 0.9, sliding: false, parts: [] };
  mesher.box(material, 0.5, 1, 0, 1, 2, 0.1, "#ffffff");
  mesher.leafOf(leaf, () => mesher.box(material, 2.5, 1, 0, 1, 2, 0.1, "#ffffff"));
  mesher.box(material, 4, 1, 0, 1, 2, 0.1, "#ffffff");
  mesher.finish(front, {}); front.userData.doorLeaves = [leaf]; group.add(front);
  const at = front.children[0].geometry.attributes.position, was = at.array.slice(), way = { _hasDesignedFront: true };
  const entry = { way }, d = { entry, cx: 2.5, cz: 0, ux: 1, uz: 0, nx: 0, nz: -1, width: 1, angle: 0 };
  const swing = new Function("storeExteriorDrawn", `${line(M24, /const FRONT_DOOR_NEAR_M = [^\n]+/)}\n${fn(M24, "frontLeafOf")}\n${fn(M24, "swingFrontLeaf")}\nreturn swingFrontLeaf;`)(new Map([[way, group]]));
  assert.equal(leaf.parts.length, 1);
  const [, from, n] = leaf.parts[0];
  swing(d); assert.deepEqual(at.array, was, "shut: nothing touched");
  d.angle = Math.PI / 2; swing(d);
  let minZ = 9, maxX = -9;
  for (let v = 0; v < at.count; v += 1) {
    if (v >= from && v < from + n) { minZ = Math.min(minZ, at.getZ(v)); maxX = Math.max(maxX, at.getX(v)); } else assert.ok(at.getX(v) === was[v * 3] && at.getZ(v) === was[v * 3 + 2], "the rest of the front stays");
  }
  assert.ok(Math.abs(minZ + 1) < 1e-6 && maxX < 2.06, `swung in: ${minZ}, ${maxX}`);
  d.angle = 0; swing(d); for (let k = 0; k < was.length; k += 1) assert.ok(Math.abs(at.array[k] - was[k]) < 1e-6);
});

// ---- the two joined: the walker, its legs and the leaf (city/door-walk.mjs) ----------------------
//: A door in a wall that runs any way about, its hinge at (10, 20), and a walker with no walls but it.
async function walked({ dir = 1, turn = 0.7, mirror = 1, held = null, cancelAt = null, start = [0.2, -1.6 * dir], dt = 0.06, viewRoom = undefined } = {}) {
  const THREE = await import("../docs/vendor/three-0.160.0/three.module.min.js");
  const { createDoorWalk } = await import("../docs/city/door-walk.mjs");
  const u = { x: Math.cos(turn), z: Math.sin(turn) }, n = { x: -u.z * mirror, z: u.x * mirror }, log = { steps: [], ready: 0, done: null, crossed: 0, finish: null, angles: [], yaws: [] };
  const avatar = new THREE.Group(); avatar.position.set(10 + u.x * start[0] + n.x * start[1], 1, 20 + u.z * start[0] + n.z * start[1]);
  const P = { x: 10, y: 0, z: 20, ux: u.x, uz: u.z, nx: n.x, nz: n.z, w: 0.92, r: 0.83, handleY: 1, before: [], inside: dir < 0, angle: 0,
    possible: () => true, ready: () => true, ask() {}, begin() {}, drive: (a) => log.angles.push(a), cityRoom() {}, finish: (open) => { log.finish = open; } };
  const ctx = { avatar, moveWalker: (dx, dz) => { avatar.position.x += dx; avatar.position.z += dz; }, viewRoom, followYaw(y) { if (log.yaws.at(-1) !== y) log.yaws.push(y); },
    doorStep: (speed, h, turning) => { avatar.rotation.y = h; log.steps.push([speed, h, turning]); } };
  const W = createDoorWalk({ THREE, ctx, me: () => avatar.position, free: () => "both", curl() {}, elbow() {}, stopped: () => false });
  assert.ok(W.start(P, { dir, held, crossed: () => { log.crossed += 1; }, done: (why) => { log.done = why; } }));
  for (let t = 0; W.on && t < 40; t += dt) { if (cancelAt === W.phase) W.cancel(); else W.step(dt); W.pose(dt); }
  const p = avatar.position;
  return { W, log, i: (p.x - 10) * n.x + (p.z - 20) * n.z, facing: Math.sin(avatar.rotation.y) * n.x + Math.cos(avatar.rotation.y) * n.z };
}
test("the walker ends past the door, facing on their way, whichever way the wall runs and the world is mirrored", async () => {
  for (const dir of [1, -1]) for (const mirror of [1, -1]) for (const turn of [0, 0.7, 2.4, -1.9]) {
    const { log, i, facing } = await walked({ dir, mirror, turn }), at = JSON.stringify({ dir, mirror, turn });
    assert.equal(log.done, "through", at); assert.equal(log.crossed, 1, at); assert.equal(log.finish, false, at);
    assert.ok(dir * i > 0.3 && dir * facing > 0.9, `${at}: ${i}, facing ${facing}`);
    assert.ok(log.steps.some(([s]) => s < 0) || dir > 0, `${at}: steps back as it is drawn in`);
  }
});
test("given back when an arrow is pressed: the door left open or shut, never held; arrows already down do not count", async () => {
  const mid = await walked({ cancelAt: "through" });
  assert.equal(mid.W.on, false); assert.equal(mid.log.finish, true, "standing in the doorway: it stays open");
  assert.equal((await walked({ cancelAt: "go" })).log.finish, false);
  const { createDoorWalk } = await import("../docs/city/door-walk.mjs"), THREE = await import("../docs/vendor/three-0.160.0/three.module.min.js");
  const avatar = new THREE.Group(), held = new Set(["ArrowUp"]);
  const W = createDoorWalk({ THREE, ctx: { avatar, moveWalker() {}, doorStep() {} }, me: () => avatar.position, free: () => "both", curl() {}, elbow() {}, stopped: () => false });
  W.start({ x: 0, y: 0, z: 1, ux: 1, uz: 0, nx: 0, nz: 1, w: 0.9, r: 0.8, handleY: 1, before: [], angle: 0, ready: () => true, ask() {}, begin() {}, cityRoom() {}, drive() {}, finish() {} }, { dir: 1, held });
  assert.equal(W.keepsGoing(held), true); assert.equal(W.keepsGoing(new Set(["ArrowUp", "ArrowLeft"])), false);
  assert.equal(W.keepsGoing(new Set()), true); assert.equal(W.keepsGoing(held), false, "let go and pressed again");
});

test("the way in is left clear of furniture: the recess and a stride past the leaf, and what stood on it", () => {
  const { clearTheWayIn } = new Function("window", `${line(M23, /const WAY_IN = [^\n]+/)}\n${line(M23, /const wayInStats = [^\n]+/)}\n${fn(M23, "clearTheWayIn")}\nreturn { clearTheWayIn };`)({});
  // (A house in from z = 0, the layout's own axes east and north of an origin at 100, 50.)
  const door = { width: 1, cx: 104, cz: -50, ux: 1, uz: 0, nx: 0, nz: -1, stoopPlan: { depth: 0.9, width: 1.6 } }, entry = { doors: [door], way: {} };
  const at = (id, role, x0, y0, x1, y1, support = "floor", h = 0.8, on = null) => ({ id, role, size_m: [x1 - x0, h, y1 - y0], support: { kind: support, id: on }, footprint: { coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] } });
  const objects = [at("sofa", "sofa", 3, 0.2, 5.2, 1.1), at("cushion", "cushion", 4, 0.4, 4.3, 0.7, "seat", 0.2, "sofa"), at("table", "side_table", 3.9, 2, 4.2, 2.3), at("rug", "rug", 3, 1.5, 5, 3, "floor", 0.01),
    at("lamp", "ceiling_light", 3.9, 0.5, 4.1, 0.7, "ceiling"), at("chair", "armchair", 5, 1.5, 5.8, 2.3), at("far", "bed", 3, 4, 5, 6)];
  const house = { storeys: [{ objects }, { objects: [at("up", "sofa", 3, 0.2, 5.2, 1.1)] }] }, out = clearTheWayIn(entry, house, [100, 50]);
  assert.deepEqual(out.storeys[0].objects.map((o) => o.id), ["rug", "lamp", "chair", "far"]);
  assert.equal(out.storeys[1].objects.length, 1); assert.equal(objects.length, 7, "the stored house is not touched");
  // Before the rooms are built, and once the doors are where they stay.
  const made = M23.slice(M23.indexOf("function requestGeneratedInterior(")), order = ["doorsOffBathrooms(entry", "clearTheWayIn(entry, house, origin)", "adapter.mountGeneratedInterior("].map((k) => made.indexOf(k));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], String(order));
});
test("a door goes down with its rooms: its leaf is hung at the floor they were lowered to, in reach of a hand", () => {
  const show = fn(M24, "showDoor");
  assert.match(show, /ground = door\.entry\.floorY = street \+ 0\.05;/);
  assert.ok(show.indexOf("ground = door.entry.floorY") < show.indexOf("const leafGround = door.atGrade ? street : ground;"));
});

test("once the leaf is shut it is a wall again, to the view as to a step, before the walker has turned away", () => {
  assert.match(M24, /drive: \(angle\) => \{ door\.drive = door\.angle = angle; door\.open = angle > 0\.02;/);
  assert.match(VIEW, /if \(P && doorWalk\.justStopped\) return 0;[^\n]*\n\s*if \(P && walkOut\(\)\) return null;/, "stopped half way in, a held arrow does not set them walking out");
});
test("the view goes round to the side of the door where there is room for it, and is left alone out in the street", async () => {
  const seen = async (viewRoom) => (await walked({ viewRoom, turn: 0 })).log.yaws;
  const wide = await seen(() => 3), street = await seen(() => null), nook = await seen((yaw) => (Math.cos(yaw - 1) > 0.5 ? 3 : 0.4));
  assert.deepEqual(wide, street);
  assert.ok(nook.some((y) => Math.cos(y - 1) > 0.5) && nook.length < 6, String(nook));
});

test("a designed shop front has no stair cut into the house behind it: its door and rooms are at the pavement", () => {
  // (Seen in the page 2026-12-22: nine steps behind a drawn glass front, and the walker stopped at it.)
  const src = fs.readFileSync(new URL("../src/smc/renderer/page/module/24-nearby-what-is-round-the.js", import.meta.url), "utf8");
  const show = src.slice(src.indexOf("const pe = door.photoEntry;"), src.indexOf("const leafGround = door.atGrade"));
  assert.match(show, /const shopFront = Boolean\(door\.entry\.way\._hasDesignedFront\);\n  if \(shopFront\) \{\n    ground = entryFloorY\(door\.entry\);\n    stoopPlan = null;/);
  assert.match(show, /shopFront \? SHOP_LOWERED_MAX_M : ROOMS_LOWERED_MAX_M/);
});

test("a shop's room is laid out round the door that is drawn, and clear past it", async () => {
  const view = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /const doorAt = drawnDoors\.get\(String\(place\.id\)\) \|\| place\.door;/);
  assert.match(view, /if \(!F \|\| \(at && !roomMeetsDoor\(F, at\)\)\) return false;/);
  const { planStore, canWalkStore } = await import("../docs/city/store-room.mjs");
  for (const kind of ["shop", "bakery", "laundry", "bank", "clothing", "pharmacy"]) for (const width of [4, 6, 9, 14]) for (const depth of [5, 8, 14]) for (const f of [-0.9, -0.4, 0, 0.4, 0.9]) {
    const doorX = f * (width / 2 - 0.6), plan = planStore({ width, depth, doorX, name: "" }, kind);
    assert.ok(Math.abs(plan.doorX - doorX) < 0.01);
    for (let u = 0.6; u <= 1.6; u += 0.1) assert.ok(canWalkStore(plan, plan.doorX, u, false), `${kind} ${width}x${depth} door ${doorX.toFixed(1)}: ${u.toFixed(1)} m in`);
  }
});

test("beside a door, level with its wall, is not through it", () => {
  const source = fs.readFileSync(new URL("../docs/city/door-walk.mjs", import.meta.url), "utf8");
  assert.match(source, /const overSill = \(a, i\) => a > -0\.35 && a < P\.w \+ 0\.35 && \(O\.dir > 0 \? i > 0\.05 : i < -0\.05\);/);
  assert.equal(source.match(/overSill\(/g).length, 2);
});

test("stopped on the way up to a door, the walker goes in without the walk", () => {
  const view = fs.readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8");
  assert.match(view, /else if \(why === "blocked"\) enterShop\(place, \{ asStaff, own: true \}\);/);
  assert.match(view, /why === "blocked" && !ctx\.doorWithoutWalk\?\.\(\)/);
  assert.match(view, /if \(!crossed && why === "blocked"\) leaveShop\(\);/);
});
