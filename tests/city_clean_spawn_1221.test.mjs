// The owner's 2026-12-21 pass: the Spawn third-person view indoors, walls that draw from both
// sides, the owner's Spawn furniture in the inferred houses, and the street models the Unreal
// export now carries.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { HOME_KIT } from "../docs/interior-assets/spawn/home-kit.mjs";
import { fits, spawnAssetFor, withSpawnFurniture, OWN_HEIGHT } from "../docs/inferred-interiors/home-kit-swap.mjs";

const MOD = new URL("../src/smc/renderer/page/module/", import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, MOD), "utf8");
const M12 = read("12-what-a-roof-is-made.js"), M21 = read("21-the-electrical-network-poles-towers.js");

//: The indoor camera on its own, with a stand-in walker and walls.
function indoorRig(walls, things = []) {
  const src = M21.slice(M21.indexOf("const INDOOR_CAMERA"), M21.indexOf("//: Pulled in closer than this"));
  const camera = new THREE.PerspectiveCamera();
  const avatar = new THREE.Object3D();
  const state = { yaw: 0, pitch: 0, firstPerson: false, explore: false, floorY: 0 };
  const rig = Function("THREE", "state", "avatar", "camera", "wallSegmentsNear", "walkerGroundAt", "fitViewToAltitude", "objectProximity",
    `let dragging = false, cameraPulledIn = false, walkerHiddenByCamera = false; ${src}\nreturn { indoorCamera, indoorLensLeft, INDOOR_CAMERA, get pulledIn() { return cameraPulledIn; }, get hidden() { return walkerHiddenByCamera; } };`)(
    THREE, state, avatar, camera, () => walls, () => 0, () => {}, { solidsNear: () => things });
  return { ...rig, rig, state, avatar, camera };
}

test("indoors the view is behind the walker at the Spawn reach, and a wall pulls it in", () => {
  // An open floor: the camera stands its full reach behind and over the right shoulder.
  const open = indoorRig([]);
  assert.equal(open.indoorCamera(), true);
  const C = open.INDOOR_CAMERA;
  assert.equal(open.state.pitch, C.pitch0, "in through the door, at the room's own look-down");
  const flat = Math.hypot(open.camera.position.x, open.camera.position.z);
  assert.ok(Math.abs(flat - Math.hypot(C.reach_m * Math.cos(C.pitch0), C.shoulder_m)) < 1e-6, `open floor reach ${flat}`);
  assert.ok(open.camera.position.z > 3, "behind (yaw 0 looks to -z)");
  assert.ok(open.camera.position.x > 0.2, "out over the right shoulder");
  assert.equal(open.avatar.visible, true);
  // A wall 1.2 m behind: the camera stops its gap short of it, at once (it snaps in).
  const near = indoorRig([[-5, 1.2, 5, 1.2]]);
  near.indoorCamera();
  assert.ok(near.camera.position.z < 1.2 - C.wall_gap_m * 0.95, `stopped at ${near.camera.position.z}`);
  assert.ok(near.camera.position.z > 0.5);
  assert.equal(near.rig.pulledIn, true);
  assert.ok(near.camera.position.distanceTo(new THREE.Vector3(0, C.pivot_m, 0)) < 1.3);
  // Backed against a wall: the camera is closer than hide_m, and the walker is not drawn over it.
  const tight = indoorRig([[-5, 0.4, 5, 0.4]]);
  tight.indoorCamera();
  assert.equal(tight.avatar.visible, false);
  // Never up through the ceiling, whatever the pitch.
  const up = indoorRig([]);
  up.indoorCamera();
  up.state.pitch = 5;
  for (let i = 0; i < 5; i += 1) up.indoorCamera();
  assert.ok(up.camera.position.y <= C.ceiling_m + 1e-9);
  // In the eyes (the player's own choice, V) the rig stands aside.
  const eyes = indoorRig([]);
  eyes.state.firstPerson = true;
  assert.equal(eyes.indoorCamera(), false);
});

test("indoors the picture never turns by itself: the arm coming in moves the view and does not tip it", () => {
  const look = (r) => r.camera.getWorldDirection(new THREE.Vector3());
  const open = indoorRig([]), near = indoorRig([[-5, 1.2, 5, 1.2]]);
  open.indoorCamera(); near.indoorCamera();
  open.camera.updateMatrixWorld(); near.camera.updateMatrixWorld();
  assert.ok(look(open).distanceTo(look(near)) < 1e-6);
  // The outdoor view's turn round walls is not worked out in there, to be handed over at a drag.
  const M32 = read("32-the-magic-camera.js"), step = M32.slice(M32.indexOf("function plainViewStep"), M32.indexOf("var PLAIN_TRIES"));
  assert.ok(step.indexOf("state.indoors || state.indoorRoom") < step.indexOf("plainViewDodge()"));
  assert.match(step, /MAGIC\.yawOff = MAGIC\.pitchOff = MAGIC\.goalYaw = MAGIC\.goalPitch = 0/);
});

test("indoors the lens is a room's, and the street's again outside", () => {
  const r = indoorRig([]);
  r.camera.fov = 50; r.camera.aspect = 1.6;
  const t0 = performance.now(), real = performance.now.bind(performance);
  let t = 0;
  performance.now = () => t0 + (t += 16);
  try {
    for (let i = 0; i < 120; i += 1) r.indoorCamera();
    assert.ok(Math.abs(r.camera.fov - r.INDOOR_CAMERA.fov) < 0.2, `lens ${r.camera.fov}`);
    for (let i = 0; i < 120; i += 1) r.indoorLensLeft();
    assert.equal(r.camera.fov, 50);
  } finally { performance.now = real; }
});

test("a wardrobe behind you stops the view, a coffee table is looked over", () => {
  const thing = (z, h) => ({ holder: true, object: {}, box: [-0.6, 0, -0.3, 0.6, h, 0.3], low: 0, pts: [-0.6, z - 0.3, 0.6, z - 0.3, 0.6, z + 0.3, -0.6, z + 0.3] });
  const tall = indoorRig([], [thing(2, 2.1)]), low = indoorRig([], [thing(2, 0.45)]);
  tall.indoorCamera(); low.indoorCamera();
  assert.ok(tall.camera.position.z < 1.7 - tall.INDOOR_CAMERA.wall_gap_m * 0.9, `stopped at ${tall.camera.position.z}`);
  assert.ok(low.camera.position.z > 3, `over it at ${low.camera.position.z}`);
});

test("building walls and roofs draw from both faces, so no wall is seen through from inside", () => {
  const body = M12.slice(M12.indexOf("function buildingMesh(feature) {"));
  const walls = body.slice(body.indexOf("const walls = new THREE.MeshStandardMaterial({"));
  assert.match(walls.slice(0, walls.indexOf("});")), /side: THREE\.DoubleSide/);
  const roof = body.slice(body.indexOf("const roof = new THREE.MeshStandardMaterial({"));
  assert.match(roof.slice(0, roof.indexOf("});")), /side: THREE\.DoubleSide/);
});

test("the Spawn home kit is a library of real models, each fitted only where its shape suits", () => {
  assert.ok(HOME_KIT.length >= 50);
  for (const p of HOME_KIT) {
    assert.ok(fs.existsSync(new URL(`../docs/interior-assets/${p.model}`, import.meta.url)), p.model);
    assert.ok(fs.existsSync(new URL(`../docs/interior-assets/${p.far_model}`, import.meta.url)), p.far_model);
    assert.ok(p.dimensions_m.every((v) => v > 0), p.id);
  }
  const bed = HOME_KIT.find((p) => p.role === "bed");
  assert.equal(fits(bed, [1.5, 0.85, 2.0], "bed"), true, "a double bed's plan");
  assert.equal(fits(bed, [0.95, 0.8, 2.0], "bed"), false, "a single is not stretched from a double");
  assert.ok(OWN_HEIGHT.has("bed"));
  // A plan's double bed takes a Spawn bed at the Spawn bed's own height, headboard and all.
  const o = { id: "b1", role: "bed", size_m: [1.6, 0.85, 2.05], asset: { id: "proc_bed", procedural: true } };
  const swapped = spawnAssetFor(o, "house-1");
  assert.ok(swapped && swapped.kit === "spawn-home" && swapped.model.startsWith("spawn/home/"));
  assert.ok(swapped.height > 1.0);
  // The same house, the same choice, every time.
  assert.deepEqual(spawnAssetFor(o, "house-1"), swapped);
});

test("a house keeps its plan: only the models change, and a share keeps the engine's own", () => {
  const objects = [];
  for (let i = 0; i < 40; i++) objects.push({ id: `n${i}`, role: "nightstand", size_m: [0.45, 0.5, 0.4], position: [i, 0, 0], asset: { id: "cc0_nightstand" } });
  objects.push({ id: "t1", role: "toilet", size_m: [0.55, 0.78, 0.72], position: [0, 0, 0], asset: { id: "cc0_toilet" } });
  const houses = Array.from({ length: 30 }, (_, h) => ({ id: `h${h}`, storeys: [{ objects }] }));
  let swapped = 0, kept = 0;
  for (const house of houses) {
    const out = withSpawnFurniture(house);
    const before = house.storeys[0].objects, after = out.storeys[0].objects;
    assert.equal(after.length, before.length);
    after.forEach((o, i) => { assert.deepEqual(o.position, before[i].position); });
    assert.equal(after.at(-1).asset.id, "cc0_toilet", "no Spawn toilet: the engine's own stays");
    if (after[0].asset.kit === "spawn-home") swapped++; else kept++;
    assert.equal(before[0].asset.id, "cc0_nightstand", "the stored house is not changed");
  }
  assert.ok(swapped > 15 && kept > 0, `swapped ${swapped}, kept ${kept}`);
});

test("the Unreal export carries the street models, not the boxes they replaced", () => {
  const src = fs.readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8");
  const rooms = src.match(/const ROOM_MODEL = (\/.*\/);/)[1];
  const re = eval(rooms);
  assert.ok(re.test("https://x/city/models/street/bistro-set.glb"));
  assert.ok(re.test("https://x/city/models/spawn/hydrant.glb"));
  assert.ok(!re.test("https://x/city/models/cars/sedan.glb"), "nothing that moves");
  assert.match(src, /if \(o\.userData\?\.modelInstead\) return;/);
});

test("the kit index is what tools/spawn-kit/home.mjs exports, every piece named in its list", () => {
  const src = fs.readFileSync(new URL("../tools/spawn-kit/home.mjs", import.meta.url), "utf8");
  for (const piece of HOME_KIT) {
    const name = piece.model.replace(/^spawn\/home\//, "").replace(/\.glb$/, "");
    assert.ok(src.includes(`"${name}"`) || src.includes(`'${name}'`) || src.includes(name.replace(/-\d+$/, "")), name);
  }
  assert.match(fs.readFileSync(new URL("../tools/spawn-kit/pieces/kerbhome.js", import.meta.url), "utf8"), /FRAME/);
});

test("a shop front's stand-in room is gone while the building has rooms, and back when they go", () => {
  const M26 = read("26-rooms-laid-out-as-rooms.js"), at = M26.indexOf("function kbRoomsBackdrop");
  const back = { visible: true }, way = { osm_id: 1 }, drawn = new Map([[way, { getObjectByName: () => back }]]);
  const fn = Function("storeExteriorDrawn", `${M26.slice(at, M26.indexOf("\n}\n", at) + 3)}; return kbRoomsBackdrop;`)(drawn);
  const entry = { way, interior: {} };
  fn(entry); assert.equal(back.visible, false);
  entry.interior = null; fn(entry); assert.equal(back.visible, true);
  entry.cityRoom = true; fn(entry); assert.equal(back.visible, false);
  // Asked in every place rooms come and go, of the region that holds the building.
  assert.match(M26, /interiorsBuilt\.delete\(entry\);\n  if \(typeof kbRoomsBackdrop/);
  assert.match(read("23-pins-1-2-and-3.js"), /entry\.interior = interior;\n    kbRoomsBackdrop\(entry\);/);
  assert.match(M12, /feature\._roomsIn/);
  assert.match(read("30-the-living-city.js"), /cityShop\.backdrop\?\.\(id, on\)/);
});
