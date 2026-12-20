// The owner's 2026-12-20 pass: bare tree pits heaped and pebbled (module 18b), exterior corners
// finished by cladding (module 24b cornerTrimKind), and rooms trimmed and shaded house by house
// (docs/inferred-interiors/renderer.mjs).
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { buildInferredHouse } from "../docs/inferred-interiors/renderer.mjs";

const MOD = new URL("../src/smc/renderer/page/module/", import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, MOD), "utf8");
const M18 = read("18-inside-the-parks-playgrounds-dog.js"), M18B = read("18b-tree-pit-soil-and-pebbles.js"), M24B = read("24b-window-hoods-and-corners.js");
const hashString = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

test("a bare pit is soil heaped to the trunk, held at its lip, never below the flat pit", () => {
  const { PIT_SOIL, pitSoilHeap } = Function("hashString", `${M18B.slice(0, M18B.indexOf("//: The pebbles of one pit"))}\nreturn { PIT_SOIL, pitSoilHeap };`)(hashString);
  const out = { positions: [], uvs: [], colours: [], indices: [] };
  pitSoilHeap([[0, 0], [0.9144, 0], [0.9144, 0.9144], [0, 0.9144]], 10, out);
  const N = PIT_SOIL.grid + 1, y = (i, j) => out.positions[(j * N + i) * 3 + 1] - 10;
  const all = Array.from({ length: N * N }, (_, k) => y(k % N, Math.floor(k / N)));
  assert.ok(all.every((h) => h >= 0), "never under the flat pit");
  for (let k = 0; k < N; k += 1) for (const [i, j] of [[k, 0], [0, k], [k, N - 1], [N - 1, k]]) assert.ok(y(i, j) < 1e-9, "held at the lip");
  const mid = Math.floor(N / 2);
  assert.ok(y(mid, mid) > PIT_SOIL.base_m && y(mid, mid) < 0.09, `crown ${y(mid, mid)}`);
  assert.ok(new Set(all.map((h) => h.toFixed(3))).size > 10, "lumpy, not a smooth dome");
  assert.equal(out.indices.length, PIT_SOIL.grid * PIT_SOIL.grid * 6);
});

test("only the pits without a grate get the heap, and the pebbles stay off the road", () => {
  assert.match(M18, /else BARE_PITS\.push\(\{ corners: /);
  assert.match(M18, /addPitSoil\(BARE_PITS\.splice\(0\)\);/);
  assert.match(M18B, /if \(pavementSurfaceAt\(x, z\) === null \|\| insideCarriageway\(x, z, 0\) \|\| buildingAt\(x, z\)\) continue;/);
  assert.match(M18B, /surface: "tree_pit_soil"/);
  assert.match(M18B, /surface: "pebbles", noSolid: true \};\n      groups\.ground\.add\(mesh\);/);
  // Laid at the flat pit's height before the ground is stood on the hill, and lifted with it.
  assert.ok(M18.indexOf("addPitSoil(BARE_PITS.splice(0));") < M18.indexOf('await liftOntoGroundAsync(groups.ground, "Standing the ground cover on the hill");'));
  assert.doesNotMatch(M18B, /liftedOntoGround/);
});

test("outside corners are finished by cladding: boards on timber, a bead on some render, none on brick", () => {
  const { cornerTrimKind } = Function(`${M24B.slice(M24B.indexOf("const CORNER_POST"), M24B.indexOf("function cornerPostMesh"))}\nreturn { cornerTrimKind };`)();
  assert.equal(cornerTrimKind("wood", {}, 1), "board");
  assert.equal(cornerTrimKind("painted", {}, 1), "board");
  for (const m of ["brick", "stone", "glass", "metal"]) assert.equal(cornerTrimKind(m, {}, 1), null, m);
  assert.equal(cornerTrimKind("stucco", { quoins: true }, 1), null, "quoins are its corners");
  const render = Array.from({ length: 200 }, (_, s) => cornerTrimKind("stucco", {}, s));
  assert.ok(render.includes("bead") && render.includes(null), "some render beaded, some bare");
});

const rect = (x0, z0, x1, z1) => ({ type: "Polygon", coordinates: [[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]] });
const line = (...c) => ({ type: "LineString", coordinates: c });
function house(id, style) {
  const materials = { floor: "#b9ad96", wall: "#ddd5c4", wood: "#927457" };
  const room = (rid, p) => ({ id: rid, kind: "bedroom", polygon: p, materials });
  return {
    schema: "kerbside.inferred_house/1", id, units: "metres",
    style: { style, walls: ["#ddd5c4"], wood: "#927457", fabric: "#6b8b7a", metal: "#747d79", stone: "#c6c4b6" },
    stairs: [], ramps: [], envelope: { windows: [] },
    storeys: [{ level: 0, elevation_m: 0, height_m: 3, footprint: rect(0, 0, 10, 8), inside: rect(0, 0, 10, 8), slab_holes: [],
      rooms: [room("a", rect(0, 0, 5, 4)), room("b", rect(5, 0, 10, 4)), room("c", rect(0, 4, 10, 8))],
      walls: [{ segment: line([0, 4], [10, 4]), thickness_m: 0.1, height_m: 3 }, { segment: line([5, 0], [5, 4]), thickness_m: 0.1, height_m: 3 }],
      objects: [], openings: [] }],
  };
}
const posts = (g) => { const out = []; g.traverse((o) => { if (o.userData?.surface === "corner_post") out.push(o); }); return out; };

test("rooms are trimmed house by house: posts where walls meet, skirting, cornice, shaded walls", () => {
  const built = buildInferredHouse(THREE, house("trim-a", "contemporary"), { wallHeight: 2.6, exterior: false });
  const group = built.group || built;
  // The T where the partition meets the cross wall has a post; the free ends do not.
  const p = posts(group);
  assert.equal(p.length, 1);
  assert.ok(Math.hypot(p[0].position.x - 5, p[0].position.z - 4) < 0.01);
  let shaded = 0;
  group.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.userData?.kbRoomShade) shaded += 1; });
  assert.ok(shaded >= 4, "the walls' faces take the room's shade");
  // Different houses take different trim: some classic ones a chair rail, some modern ones a slim board.
  const heights = new Set();
  for (let k = 0; k < 12; k += 1) for (const style of ["classic", "contemporary"]) {
    const g = buildInferredHouse(THREE, house(`h${k}`, style), { wallHeight: 2.6, exterior: false });
    let skirt = 0; (g.group || g).traverse((o) => { if (o.userData?.surface === "skirting") skirt = o.geometry.parameters.height; });
    heights.add(skirt.toFixed(3));
  }
  assert.ok(heights.size >= 3, `skirting heights ${[...heights]}`);
});
