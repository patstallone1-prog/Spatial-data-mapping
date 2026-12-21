// The owner's second 2026-12-20 pass: a warm 8 inch strip along every kerb, rooms with blinds and
// curtains behind the windows, eased building corners, wall dust, planters at shallow fronts,
// garage surrounds and signs, and tan and not-quite-white ceilings and trim.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { buildInferredHouse } from "../docs/inferred-interiors/renderer.mjs";

const MOD = new URL("../src/smc/renderer/page/module/", import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, MOD), "utf8");
const M02 = read("02-reconstructed-world-objects.js"), M10 = read("10-what-is-actually-standing-there.js"), M12 = read("12-what-a-roof-is-made.js");
const M16 = read("16-the-rest-of-the-roadway.js"), M24 = read("24-nearby-what-is-round-the.js"), M25C = read("25c-front-planters-and-garage-signs.js");

test("a building's convex corners are eased into short arcs, its concave ones left square", () => {
  const src = M12.slice(M12.indexOf("const BUILDING_CORNER_ROUND"), M12.indexOf("function buildingMesh(feature) {"));
  const { roundedFootprintShape, BUILDING_CORNER_ROUND: R } = Function("THREE", `${src}\nreturn { roundedFootprintShape, BUILDING_CORNER_ROUND };`)(THREE);
  const shape = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return s; };
  // A 10 m square: every corner an arc of segments + 1 points, inside the square, none of it
  // more than (1 - 1/sqrt 2) r in from the corner's point along the diagonal.
  const sq = roundedFootprintShape(shape([[0, 0], [10, 0], [10, 10], [0, 10]])).extractPoints(1).shape;
  assert.equal(sq.length, 4 * (R.segments + 1));
  assert.ok(sq.every((p) => p.x >= -1e-9 && p.x <= 10 + 1e-9 && p.y >= -1e-9 && p.y <= 10 + 1e-9));
  const nearCorner = sq.filter((p) => p.x < 1 && p.y < 1);
  assert.ok(Math.min(...nearCorner.map((p) => Math.hypot(p.x, p.y))) > R.r_m * (1 - Math.SQRT1_2) * Math.SQRT2 - 1e-6);
  assert.ok(Math.max(...nearCorner.map((p) => Math.max(p.x, p.y))) <= R.r_m + 1e-9, "the arc no longer than the radius along either wall");
  // An L: five convex corners eased, the inside corner kept exactly.
  const L = roundedFootprintShape(shape([[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]])).extractPoints(1).shape;
  assert.equal(L.length, 5 * (R.segments + 1) + 1);
  assert.ok(L.some((p) => Math.abs(p.x - 3) < 1e-9 && Math.abs(p.y - 3) < 1e-9), "the inside corner as it was");
  // (Not where a researched storefront is cut out of the plain shell.)
  assert.match(M12, /const plainShell = !shaped && !\(typeof storeExteriorFor === "function" && storeExteriorFor\(feature\)\);/);
});

test("the kerb's top and face and the gutter strip are one warm concrete, warmer than the squares", () => {
  assert.match(M02, /edge: \{ level: 0\.665, tint: \[1\.075, 0\.995, 0\.85\] \}/);
  assert.match(M02, /curb: \{[^}]*scored: "lip"[^}]*edge: true \}/);
  assert.match(M02, /NEAR_SURFACE\.kinds\[kind\]\.slab_m, !!NEAR_SURFACE\.kinds\[kind\]\.edge\)/);
  const W = fs.readFileSync(new URL("../docs/waterworks-renderer.mjs", import.meta.url), "utf8");
  assert.match(W, /gutter: 0\.46, strip: 0\.2,/);
  assert.match(W, /gutter: 0xb0a48f,/);
  // The squares' own grey, for comparison: the edge is tanner (more red than blue by more).
  const grey = [1.035, 1.0, 0.94], edge = [1.075, 0.995, 0.85];
  assert.ok(edge[0] - edge[2] > grey[0] - grey[2] + 0.1);
});

test("a window shows a room, and two in three are dressed: blinds (some open), shades, curtains", () => {
  const from = M02.indexOf("const WINDOW_ROOM = Object.freeze({"), to = M02.indexOf("//: Draws the room behind a window's glass");
  assert.ok(from > 0 && to > from);
  const { WINDOW_ROOM: W, windowRoomGlsl } = Function("THREE", `${M02.slice(from, to)}\nreturn { WINDOW_ROOM, windowRoomGlsl };`)(THREE);
  assert.ok(Math.abs(W.dress.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(W.dress[0] < 0.4, "most windows have something in them");
  assert.ok(W.open_share > 0.2 && W.open_share < 0.5, "some blinds tilted open (slitted)");
  const glsl = windowRoomGlsl();
  for (const name of ["kbRmRoom", "kbRmDress", "kbRmBox", "KB_RM_WALLS[12]", "KB_RM_CURTAINS[8]", "KB_RM_BLINDS[4]"]) assert.ok(glsl.includes(name), name);
  // Mostly tans and not-quite-whites on its walls, never pure white.
  const walls = W.walls.map((h) => new THREE.Color(h));
  assert.ok(walls.every((c) => !(c.r > 0.98 && c.g > 0.98 && c.b > 0.98)));
  assert.ok(walls.filter((c) => c.r >= c.b).length >= 8, "warm more often than cool");
  // On every house window decal (after the night's patch and the glass), and on every wall's
  // painted panes; lit by a steady indoor light, not the front's dithered one.
  assert.equal((M10.match(/windowRoom\(material\);/g) || []).length, 2);
  assert.match(M10, /windowRoom\(homeDecalMaterial, \{ frame: "wall" \}\);/);
  assert.match(M02, /if \(coded && !curtain && !metal\) windowRoom\(material, \{ frame: "wall" \}\);/);
  assert.doesNotMatch(M02, /reflectedLight\.indirectDiffuse \/ kbDc/);
  assert.doesNotMatch(M02, /KB_ROOM_DEBUG/, "no debug switch left in");
});

test("walls take dust, streaks under the sills and a fine relief near to", () => {
  assert.match(M02, /if \(!curtain && !metal\) wallDust\(material\);/);
  const from = M02.indexOf("const WALL_DUST = Object.freeze({");
  const D = Function(`${M02.slice(from, M02.indexOf("function wallDust(material)"))}\nreturn WALL_DUST;`)();
  assert.ok(D.streak + D.patch + D.sill * 1.55 < 0.4, "dust darkens a little, never paints the wall over");
  assert.ok(D.relief_to_m <= 30, "the relief is only near to");
});

test("planters stand where a house front is a sidewalk square or so back, clear of doors and garages", () => {
  // Both frontage passes record where a house front was found, with the strip's depth.
  assert.equal((M16.match(/FRONT_PLANTER_STATIONS\.push\(/g) || []).length, 2);
  assert.match(M24, /pumpHomeDecals\(\);\n  pumpFrontPlanters\(\);/);
  const P = Function(`${M25C.slice(M25C.indexOf("const FRONT_PLANTERS"), M25C.indexOf("const GARAGE_SURROUND"))}\nreturn FRONT_PLANTERS;`)();
  assert.ok(P.depth_m[0] >= 0.6 && P.depth_m[0] <= 0.7, "room for a box and a step");
  assert.ok(P.depth_m[1] <= 1.8, "not a lawn's depth");
  assert.ok(P.box_d[1] < P.depth_m[0] + 0.1);
  assert.match(M25C, /for \(const d of entry\.doors \|\| \[\]\)/);
  assert.match(M25C, /for \(const g of entry\.way\.garages \|\| \[\]\)/);
  assert.match(M25C, /if \(!HOME_RENDER\.has\(id\)\) continue;/);
  // Built once, after the openings settle; a right-handed frame for every box.
  assert.match(M25C, /!HOME_OPENINGS_SETTLED \|\| !INTERIORS_SETTLED\) return;/);
  assert.match(M25C, /makeBasis\(ax, up, ax\.clone\(\)\.cross\(up\)\)/);
  for (const s of ["planter", "planter_plants", "garage_sign"]) assert.ok(M25C.includes(`"${s}"`), s);
});

const rect = (x0, z0, x1, z1) => ({ type: "Polygon", coordinates: [[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]] });
const line = (a, b) => ({ type: "LineString", coordinates: [a, b] });
function house(id) {
  const materials = { floor: "#b9ad96", wall: "#6b8bb0", wood: "#927457" };
  const room = (rid, p) => ({ id: rid, kind: "bedroom", polygon: p, materials });
  return {
    schema: "kerbside.inferred_house/1", id, units: "metres",
    style: { style: "classic", walls: ["#6b8bb0"], wood: "#927457", fabric: "#6b8b7a", metal: "#747d79", stone: "#c6c4b6" },
    stairs: [], ramps: [], envelope: { windows: [] },
    storeys: [{ level: 0, elevation_m: 0, height_m: 3, footprint: rect(0, 0, 10, 8), inside: rect(0, 0, 10, 8), slab_holes: [],
      rooms: [room("a", rect(0, 0, 5, 4)), room("b", rect(5, 0, 10, 4)), room("c", rect(0, 4, 10, 8))],
      walls: [{ segment: line([0, 4], [10, 4]), thickness_m: 0.1, height_m: 3 }], objects: [], openings: [] }],
  };
}

test("rooms keep their wall colours; ceilings and trim are tans and not-quite-whites", () => {
  const neutral = new Set(["efe8da", "f3f0e8", "e6dbc6", "f0ece2", "f2ebdd", "e9dfcb", "ece4d4", "e3d1ae", "d9c7a8", "d4c8b4", "dcc9aa", "cdbfae"]);
  const ceilings = new Set();
  for (let k = 0; k < 24; k += 1) {
    const built = buildInferredHouse(THREE, house(`c${k}`), { wallHeight: 2.6, exterior: false, ceilings: true });
    (built.group || built).traverse((o) => {
      if (o.userData?.surface !== "ceiling") return;
      const hex = (Array.isArray(o.material) ? o.material[0] : o.material).color.getHexString();
      assert.ok(neutral.has(hex), `ceiling #${hex}`);
      ceilings.add(hex);
    });
  }
  assert.ok(ceilings.size >= 3, `not one ceiling colour for every house (${[...ceilings]})`);
  const R = fs.readFileSync(new URL("../docs/inferred-interiors/renderer.mjs", import.meta.url), "utf8");
  assert.match(R, /:ROOM_NEUTRALS\[\(houseSeed>>3\)%ROOM_NEUTRALS\.length\];/, "paint trim from the same shades");
});
