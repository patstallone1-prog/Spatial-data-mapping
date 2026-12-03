// 2026-12-02's fixes pinned where they are made: a shop's floor level on a hill, doors and garages
// put into a made-good wall, no painted door left on a facade, a held person's facing steady.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const mod = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const M02 = mod("02-reconstructed-world-objects.js"), M07 = mod("07-materials.js"), M10 = mod("10-what-is-actually-standing-there.js");
const M15 = mod("15-interchanges-every-deck-s-height.js"), M24 = mod("24-nearby-what-is-round-the.js"), M29 = mod("29-one-world-a-region-built.js"), M30 = mod("30-the-living-city.js");
const VIEW = readFileSync(new URL("../docs/city/view.mjs", import.meta.url), "utf8"), LOCK = readFileSync(new URL("../docs/city/close-lock.mjs", import.meta.url), "utf8");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };

test("on a hill the pavement and the ground inside any building with rooms are cut above its floor", () => {
  const re = new Function(`${cut(M02, "const INDOOR_CUT_SURFACES =", "function installIndoorGroundCut")}\nreturn INDOOR_CUT_SURFACES;`)();
  for (const s of ["walk", "walk_narrow", "walk_underlay", "kerb", "curb_ramp", "tactile_warning", "inferred:paving", "front_walk", "plaza", "yard"]) assert.ok(re.test(s), s);
  for (const s of ["road", "wall", "roof", "building", "furnishing:chair", "interior_base_floor", "crossing", "marking"]) assert.ok(!re.test(s), s);
  const upd = cut(M24, "function updateIndoorGroundCut(x, z) {", "//: The cut set to");
  assert.doesNotMatch(upd, /if \(!entry\.roomsLowered\) continue;/, "not only the houses brought down to their door");
  assert.match(upd, /if \(shopFloorCut\) \{ setIndoorCut\(shopFloorCut\.entry, shopFloorCut\.floorY\); return; \}/);
});

test("a footprint of more points than the shader takes is thinned, not left uncut; a city shop room asks for its own cut", () => {
  const INDOOR_CUT_MAX = 8;
  const indoorCut = { ring: { value: Array.from({ length: INDOOR_CUT_MAX }, () => ({ set(x, z) { this.x = x; this.z = z; } })) }, count: { value: 0 }, floor: { value: 0 } };
  const footprintById = new Map();
  const api = new Function("indoorCut", "INDOOR_CUT_MAX", "footprintById", `let indoorCutEntry = null;\n${cut(M24, "function setIndoorCut(entry, floorY) {", "  return Boolean(shopFloorCut);\n}")}  return Boolean(shopFloorCut);\n}\nreturn { setIndoorCut, kbShopFloorCut, state: () => ({ entry: indoorCutEntry, shop: shopFloorCut }) };`)(indoorCut, INDOOR_CUT_MAX, footprintById);
  const ring = Array.from({ length: 21 }, (_, i) => [Math.cos(i / 20 * 2 * Math.PI) * 10, Math.sin(i / 20 * 2 * Math.PI) * 10]);
  const entry = { local: ring, floorY: 12 };
  api.setIndoorCut(entry, 12);
  assert.equal(indoorCut.count.value, INDOOR_CUT_MAX);
  assert.equal(indoorCut.floor.value, 12);
  api.setIndoorCut(null, null);
  assert.equal(indoorCut.count.value, 0);
  footprintById.set("7", entry);
  assert.equal(api.kbShopFloorCut(7, 9.5), true);
  assert.equal(indoorCut.floor.value, 9.5);
  assert.equal(api.kbShopFloorCut(null, null), false);
  assert.equal(api.state().shop, null);
  // The city tells whichever world holds the building.
  assert.match(VIEW, /ctx\.floorCut\?\.\(place\.id, F\.y\);/);
  assert.match(VIEW, /ctx\.setFloor\?\.\(null\); ctx\.floorCut\?\.\(null, null\);/);
  assert.match(M30, /floorCut: \(id, y\) => \{/);
  assert.match(M29, /floorCut: \(id, y\) => \(typeof kbShopFloorCut === "function" \? kbShopFloorCut\(id, y\) : false\),/);
});

test("no picture of a door is laid on a facade; a door and a garage stand in a wall made good a foot round them", () => {
  const detail = cut(M10, "function addGroundFacadeDetail(", "//: How far a wall's outward side");
  assert.doesNotMatch(detail, /planePart\(group, anchor\.x[\s\S]*entryTextureFor/, "the painted entry");
  assert.match(detail, /feature\._frontDoor = \{ x: anchor\.x, z: anchor\.z/, "where the door is, is kept");
  const pad = Number(/const OPENING_PAD_M = ([0-9.]+)/.exec(M07)[1]), feather = Number(/OPENING_FEATHER_M = ([0-9.]+)/.exec(M07)[1]);
  assert.ok(pad >= 0.3 && pad <= 0.35, "a foot");
  assert.ok(feather > 0.1 && feather < pad, "faded out inside the pad: no edge");
  assert.match(M07, /alphaMap: WALL_FEATHER, transparent: true, depthWrite: false/);
  assert.match(M15, /wallBackingGeometry\(p\.width, p\.height\), wallBackingMaterial\(/);
  assert.ok(M15.indexOf('addMerged("garage:wall", back, "garage_wall")') < M15.indexOf('rememberGarageDoor(panel, way.osm_id); addMerged("garage", panel, "garage");'), "the wall first, then the door");
  const show = cut(M24, "function showDoor(door) {", "const stoopMaterial");
  assert.match(show, /wallBackingGeometry\(door\.width \+ 2 \* C, DOOR_HEIGHT_M \+ C\), wallBackingMaterial\(colour\)/);
  assert.match(show, /const doorSeed = Math\.abs\(Number\(door\.entry\.way\.osm_id\) \|\| 0\);/);
});

test("the made-good wall is a pad wider than its opening, opaque over it and clear at its edge", async () => {
  const T = await import("../docs/vendor/three-0.160.0/three.module.min.js");
  const src = `${cut(M07, "const OPENING_PAD_M", "let WALL_FEATHER")}\n${cut(M07, "function wallBackingGeometry(w, h) {", "const GARAGE_CACHE")}\nreturn { wallBackingGeometry, OPENING_PAD_M, OPENING_FEATHER_M };`;
  const { wallBackingGeometry, OPENING_PAD_M, OPENING_FEATHER_M } = new Function("THREE", src)(T);
  const g = wallBackingGeometry(2.4, 2.7), pos = g.attributes.position, uv = g.attributes.uv;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.count; i += 1) { x0 = Math.min(x0, pos.getX(i)); x1 = Math.max(x1, pos.getX(i)); y0 = Math.min(y0, pos.getY(i)); y1 = Math.max(y1, pos.getY(i)); }
  assert.ok(Math.abs(x1 - x0 - (2.4 + 2 * OPENING_PAD_M)) < 1e-6 && Math.abs(y1 - (2.7 + OPENING_PAD_M)) < 1e-6 && Math.abs(y0) < 1e-6);
  for (let i = 0; i < pos.count; i += 1) {
    const edge = Math.abs(Math.abs(pos.getX(i)) - (x1 - x0) / 2) < 1e-6 || Math.abs(pos.getY(i) - y1) < 1e-6;
    const u = uv.getX(i), v = uv.getY(i), clear = u === 0 || u === 1 || v === 1;
    assert.equal(clear, edge, `vertex ${i}: clear only at the outer edge`);
    if (!edge) assert.ok(Math.abs(pos.getX(i)) <= (x1 - x0) / 2 - OPENING_FEATHER_M + 1e-6);
  }
});

test("someone held at their place is not turned to face each wander of it", () => {
  assert.match(LOCK, /face_m: 1\.0,/);
  assert.match(LOCK, /if \(Math\.hypot\(dx, dz\) > CLOSE\.face_m\) r\.yaw = e\.yaw = Math\.atan2\(-dx, -dz\);\s*else if \(r\.yaw !== undefined\) e\.yaw = r\.yaw; else r\.yaw = e\.yaw;/);
  assert.match(VIEW, /strides\.follow\(e, now, dt, e\.person\?\.pace \?\? 1\.35, e\.indoors \|\| e\.through \|\| shop\.place \? null : bodyOpen\);/);
  assert.match(VIEW, /const bodyOpen = \(x, z\) => !wallAt\(x, z\) && !carBoxes\.at\(x, z\);/);
});
