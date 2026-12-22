// Every piece in a house stands on, hangs on or hangs from something that can hold it
// (docs/inferred-interiors/grounding.mjs, docs/148), and stays there.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { GROUND, againstWall, findPlace, groundStorey, heightField, standsAt, wallFaces } from "../docs/inferred-interiors/grounding.mjs";
import { buildInferredHouse } from "../docs/inferred-interiors/renderer.mjs";
import { isPartOfRoom } from "../docs/city/world-changes.mjs";

const box = (x0, y0, z0, x1, y1, z1) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).toNonIndexed(); return [...g.attributes.position.array]; };
const close = (a, b, e = 0.004) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const ring = (w, d) => ({ type: "Polygon", coordinates: [[[0, 0], [w, 0], [w, d], [0, d], [0, 0]]] });
const piece = (id, role, at, size, support, extra = {}) => ({ id, role, position_m: at, size_m: size, rotation_deg: 0, room_id: "r", support: { kind: "floor", ...support }, asset: { procedural: true }, materials: {}, ...extra });
const storey = (objects, extra = {}) => ({ level: 0, elevation_m: 0, height_m: 3, footprint: ring(6, 5), inside: ring(6, 5), rooms: [{ id: "r", polygon: ring(6, 5) }], walls: [], openings: [], objects, ...extra });
const run = (f, tri = () => null, opt) => Object.fromEntries([...groundStorey(f, tri, opt)].filter(Boolean).map((g) => [g.id, g]));

test("a desk with a raised back: the lamp stands on the wood, not at the top of the box", () => {
  // The desk's box is 1.1 m high: its top is at 0.75, and only its back board reaches 1.1.
  const desk = [...box(-0.6, 0, -0.3, 0.6, 0.75, 0.3), ...box(-0.6, 0.75, -0.3, 0.6, 1.1, -0.26)];
  const f = storey([piece("d", "desk", [3, 0, 2], [1.2, 1.1, 0.6]), piece("l", "table_lamp", [3.2, 1.1, 2.05], [0.2, 0.4, 0.2], { kind: "object", id: "d" })]);
  const g = run(f, (id) => (id === "d" ? desk : null)).l;
  close(g.at[1], 0.75); close(g.at[0], 3.2); close(g.at[2], 2.05);
});

test("over an edge, over a gap or where something stands already, a thing is moved to the nearest place that holds it", () => {
  const F = heightField([...box(-0.5, 0.7, -0.3, -0.1, 0.75, 0.3), ...box(0.1, 0.7, -0.3, 0.5, 0.75, 0.3)], [1, 0.75, 0.6]);
  assert.equal(standsAt(F, 0, 0, [0.03, 0.03], 0), null, "over the gap between two boards");
  assert.equal(standsAt(F, 0.52, 0, [0.05, 0.05], 0), null, "off the end");
  const p = findPlace(F, 0, 0, [0.03, 0.03], 0); assert.ok(p && Math.abs(p.x) > 0.1 && p.moved_m < 0.25); close(p.y, 0.75);
  // Two things planned at one spot stand side by side.
  const f = storey([piece("t", "side_table", [2, 0, 2], [0.6, 0.5, 0.6]), piece("a", "vase", [2, 0.5, 2], [0.14, 0.3, 0.14], { kind: "object", id: "t" }), piece("b", "mug", [2, 0.5, 2], [0.1, 0.1, 0.1], { kind: "object", id: "t" })]);
  const g = run(f); assert.ok(!g.a, "the larger keeps its place"); assert.ok(Math.hypot(g.b.at[0] - 2, g.b.at[2] - 2) > 0.07); close(g.b.at[1], 0.5);
});

test("what cannot be held is left out: no flat place, a supporter that is not there, a lamp shade for a shelf", () => {
  const f = storey([piece("cone", "coffee_table", [2, 0, 2], [0.6, 0.6, 0.6]), piece("m", "mug", [2, 0.6, 2], [0.1, 0.1, 0.1], { kind: "object", id: "cone" }),
    piece("n", "mug", [4, 0.6, 2], [0.1, 0.1, 0.1], { kind: "object", id: "nobody" }),
    piece("fl", "floor_lamp", [5, 0, 1], [0.3, 1.6, 0.3]), piece("bk", "book", [5, 1.6, 1], [0.2, 0.03, 0.15], { kind: "object", id: "fl" })]);
  const spike = [...new THREE.ConeGeometry(0.3, 0.6, 24).translate(0, 0.3, 0).toNonIndexed().attributes.position.array];
  const g = run(f, (id) => (id === "cone" ? spike : null));
  assert.ok(g.m.drop && g.n.drop && g.bk.drop);
});

test("a cushion lies on the seat, not on the arm or the back", () => {
  const sofa = [...box(-0.9, 0, -0.4, 0.9, 0.42, 0.4), ...box(-0.9, 0.42, -0.4, 0.9, 0.85, -0.2), ...box(-0.9, 0.42, -0.4, -0.72, 0.62, 0.4), ...box(0.72, 0.42, -0.4, 0.9, 0.62, 0.4)];
  const f = storey([piece("s", "sofa", [3, 0, 2], [1.8, 0.85, 0.8]), piece("c", "cushion", [3.6, 0.5, 2.05], [0.4, 0.3, 0.2], { kind: "seat", id: "s" })]);
  close(run(f, (id) => (id === "s" ? sofa : null)).c.at[1], 0.42);
});

test("a lamp meets its ceiling; a pendant keeps its height on a longer cord", () => {
  const f = storey([piece("a", "ceiling_lamp", [2, 2.37, 2], [0.4, 0.25, 0.4], { kind: "ceiling" }), piece("p", "ceiling_lamp", [4, 2.07, 2], [0.4, 0.55, 0.4], { kind: "ceiling" })], { height_m: 3.4 });
  const g = run(f); close(g.a.at[1] + 0.25, 3.25); close(g.p.cord_m, 3.25 - 2.62);
});

test("a picture's back is on the wall's drawn face, inside and out, and one with no wall behind it finds one clear of the windows", () => {
  const inner = { segment: { type: "LineString", coordinates: [[3, 0], [3, 5]] }, thickness_m: 0.1, height_m: 3 };
  const f = storey([
    piece("in", "wall_art", [3.12, 1.4, 1], [0.6, 0.5, 0.04], { kind: "wall" }, { rotation_deg: -90 }),   // facing +x
    piece("out", "wall_art", [1.5, 1.4, 0.22], [0.6, 0.5, 0.04], { kind: "wall" }),                       // facing +z off the outside wall
    piece("air", "wall_art", [4.5, 1.4, 2.4], [0.6, 0.5, 0.04], { kind: "wall" })], { walls: [inner] });
  const windows = [{ edge: 0, u: 3.4, w: 2.2, v: 0.8, h: 1.6 }];
  const g = run(f, () => null, { windows });
  close(g.in.at[0], 3.05 + 0.02 + GROUND.back_m, 1e-6);
  close(g.out.at[2], GROUND.outer_m + 0.02 + GROUND.back_m, 1e-6);
  const a = g.air; assert.ok(a.at && !a.drop);
  assert.ok(againstWall(wallFaces(f, windows), { ...f.objects[2], position_m: a.at, rotation_deg: a.rotation_deg }), "it has a wall now");
  assert.ok(!(a.at[2] < 0.3 && a.at[0] > 3.0 && a.at[0] < 6), "not across the window");
});

test("the drawn house: small things on their table's real top, shown only once they are, and every piece fixed", async () => {
  const table = new THREE.Group(); table.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 1).translate(0, 0.35, 0))); table.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 1).translate(-0.47, 0.85, 0)));
  const f = storey([piece("t", "side_table", [2, 0, 2], [1, 1, 1], {}, { asset: { model: "t.glb" } }), piece("v", "vase", [2.1, 1, 2], [0.1, 0.2, 0.1], { kind: "object", id: "t" })]);
  f.rooms[0] = { ...f.rooms[0], kind: "living_room", area_m2: 30, materials: { floor: "#aaa", wall: "#ccc" } };
  const house = { id: "h", schema: "kerbside.inferred_house/1", style: { wood: "#a87", fabric: "#abc", metal: "#333", accent: "#555", walls: ["#eee"], stone: "#999" }, storeys: [f], stairs: [], envelope: { windows: [] } };
  let come; const built = buildInferredHouse(THREE, house, { exterior: false, assetBase: "https://x.test/", loadAsset: () => new Promise((r) => { come = () => r(table); }) });
  const find = (id) => { let h = null; built.group.traverse((o) => { if (o.userData?.id === id) h = o; }); return h; };
  assert.equal(find("v").visible, false, "not hung in the air while the table's model is on its way");
  await Promise.resolve(); come(); await built.ready;
  assert.equal(find("v").visible, true); close(find("v").position.y, 0.7);
  assert.ok(isPartOfRoom(find("v")) && isPartOfRoom(find("t")));
  assert.deepEqual(built.assetErrors, []);
});
