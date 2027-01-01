import test from "node:test";
import assert from "node:assert/strict";
import { landingGuards, railingOf } from "../docs/inferred-interiors/stair-guards.mjs";
import { TourWorld } from "../docs/inferred-interiors/tour-world.mjs";
import { columns, glbOf, headOf, layRailing, layWall, patchTile, railsFor, SURFACE } from "../tools/unreal/stair_rails.mjs";
import { trianglesOf } from "../tools/unreal/check_doors.mjs";

const rect = (x0, z0, x1, z1) => ({ type: "Polygon", coordinates: [[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]] });
const wall = (x0, z0, x1, z1) => ({ segment: { type: "LineString", coordinates: [[x0, z0], [x1, z1]] }, height_m: 2.85 });
// A stair that doubles back in a well 2.24 m wide, open to the hall (z < 2) and walled on its three other sides.
const flight = (level) => ({ id: `s${level}`, from_level: level, to_level: level + 1, footprint: rect(0, 2, 2.24, 5), slab_opening: rect(0, 2, 2.24, 5), flight_width_m: 1.04, tread_m: 0.27,
  guard_segment: { coordinates: [[1.12, 2], [1.12, 3.9]] }, rise_m: 0.18, riser_count: 16,
  steps: [{ footprint: rect(0.02, 2, 1.06, 2.27), top_m: 3 * level + 0.18 }, { footprint: rect(1.18, 2, 2.22, 2.27), top_m: 3 * level + 3 }] });
const house = (storeys) => ({ schema: "kerbside.inferred_house/1", stairs: Array.from({ length: storeys - 1 }, (_, i) => flight(i)),
  storeys: Array.from({ length: storeys }, (_, level) => ({ level, elevation_m: 3 * level, height_m: 3, footprint: rect(-4, -4, 6, 5.1), inside: rect(-4, -4, 6, 5.1), rooms: [], objects: [], openings: [], slab_holes: level ? [rect(0, 2, 2.24, 5)] : [],
    walls: [wall(0, 2, 0, 5), wall(0, 5, 2.24, 5), wall(2.24, 2, 2.24, 5)] })) });

test("only the top storey has a railing at the stair's head, over the flight that goes down", () => {
  for (const n of [2, 3]) {
    const got = landingGuards(house(n));
    assert.equal(got.length, 1);
    assert.equal(got[0].level, n - 1);
    const xs = [got[0].a[0], got[0].b[0]].sort((a, b) => a - b);
    assert.ok(xs[0] < 0.25 && xs[1] > 1 && xs[1] < 1.25, `${xs}: over the first flight, clear of the way off the second`);
    assert.ok(got[0].a[1] < 2 && got[0].a[1] > 1.9, "on the floor, not over the well");
  }
  assert.equal(landingGuards(house(1)).length, 0);
});

test("a side of the well with no wall is railed all along", () => {
  const h = house(2); h.storeys[1].walls = h.storeys[1].walls.slice(0, 2);
  assert.equal(landingGuards(h).length, 2);
  assert.ok(railingOf(landingGuards(h).find((g) => Math.abs(g.a[0] - g.b[0]) < 0.01)).posts.length >= 11);
});

test("the page's walker is stopped by it and still gets off the stair", () => {
  const w = new TourWorld(house(2));
  assert.equal(w.clear(0.5, 1.9, 3), false);
  assert.equal(w.clear(1.7, 1.7, 3), true);
});

// The exported rooms: a floor with the well's hole, the ground floor, and walls on three sides.
function drawn(h, { flip = false } = {}) {
  const position = [], put = (a, b, c, d) => { for (const p of flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) position.push(...p); };
  const flat = (x0, z0, x1, z1, y) => put([x0, y, -z0], [x1, y, -z0], [x1, y, -z1], [x0, y, -z1]);
  flat(-4, -4, 6, 5.1, 0.5); flat(-4, -4, 6, 2, 3.5); flat(-4, 2, 0, 5.1, 3.5); flat(2.24, 2, 6, 5.1, 3.5);
  for (const w of h.storeys[1].walls) { const [[x0, z0], [x1, z1]] = w.segment.coordinates; put([x0, 3.5, -z0], [x1, 3.5, -z1], [x1, 6.3, -z1], [x0, 6.3, -z0]); }
  flat(1.18, 2, 2.22, 2.27, 3.5);
  return [{ surface: "room_structure", position: Float32Array.from(position), index: Uint32Array.from({ length: position.length / 3 }, (_, i) => i) }];
}

test("an exported house gets the missing railing at its own floor's height, whichever way its faces look", () => {
  for (const flip of [false, true]) {
    const h = house(2), got = railsFor(h, [-122.41975, 37.79775], columns(drawn(h, { flip })));
    assert.equal(got.length, 1);
    assert.ok(Math.abs(got[0].y - 3.5) < 1e-3 && Math.abs(got[0].fall - 3) < 1e-3);
  }
});

test("a house whose stair is closed by a wall already gets none", () => {
  const h = house(2), shut = { ...h, storeys: h.storeys.map((f) => ({ ...f, walls: [...f.walls, wall(0, 1.98, 1.12, 1.98)] })) }, why = {};
  assert.equal(railsFor(h, [-122.41975, 37.79775], columns(drawn(shut)), why).length, 0);
  assert.equal(why["a wall is there"], 1);
});

test("the added model reads back, and its line in the manifest takes up nothing but itself", () => {
  const m = { name: SURFACE, key: "0_0", position: [], normal: [], color: [] };
  layRailing(m, { a: [0, 0], b: [1.2, 0], y: 3 }, { post: "#333333", rail: "#8a6d4f" });
  const glb = glbOf([m]), [part] = trianglesOf(glb);
  assert.equal(part.surface, "stair_guard");
  assert.equal(part.index.length / 3, m.position.length / 9);
  const ys = part.position.filter((_, i) => i % 3 === 1);
  assert.ok(Math.min(...ys) >= 3 - 1e-6 && Math.max(...ys) < 3.95);
  const t = patchTile({ ix: 0, iz: 0 }, glb, "rails1", { file: "rooms/tile_0_0.glb", surface: SURFACE, triangles: 5, models: 1 });
  assert.equal(t.rooms.sha256, t.sha256); assert.ok(t.rooms_only && t.patch_surfaces === "^stair_guard" && !t.patch_indoors);
});

test("a doorway straight on to the fall is walled up to its own head", () => {
  const position = [], put = (a, b, c, d) => { for (const p of [a, b, c, a, c, d]) position.push(...p); };
  put([0, 5.1, 0], [1, 5.1, 0], [1, 6, 0], [0, 6, 0]);     // (the wall over a door 2.1 m high, on a floor at 3)
  const at = columns([{ surface: "room_structure", position: Float32Array.from(position), index: Uint32Array.from({ length: 6 }, (_, i) => i) }]);
  const line = { a: [0.1, 0.02], b: [0.9, 0.02], y: 3 }, head = headOf(at, line);
  assert.ok(head >= 2.1 && head < 2.2, `${head}`);
  assert.equal(headOf(at, { ...line, y: 8 }), null);
  const m = { position: [], normal: [], color: [] }; layWall(m, { ...line, wall_m: head });
  assert.equal(m.position.length, 36);
  assert.ok(Math.max(...m.position.filter((_, i) => i % 3 === 1)) < 3 + 2.2);
});

test("a door straight on to the well slides along its wall to where there is floor on both sides", async () => {
  const { applyLayoutRules } = await import("../docs/inferred-interiors/layout-rules.mjs");
  // A bedroom behind the stair (x < 0) that reaches along the well as a strip of a centimetre; the hall is at z < 2.
  const poly = (...c) => ({ type: "Polygon", coordinates: [[...c, c[0]]] });
  const h = house(2), f = h.storeys[1], seg = (p, q) => ({ type: "LineString", coordinates: [p, q] });
  f.rooms = [{ id: "bed", kind: "bedroom", polygon: poly([-4, 1.99], [2.24, 1.99], [2.24, 2], [0, 2], [0, 5], [-4, 5]) }, { id: "hall", kind: "hallway", polygon: poly([-4, -4], [6, -4], [6, 1.99], [-4, 1.99]) }];
  f.openings = [{ id: "d", type: "single_door", rooms: ["bed", "hall"], segment: seg([1, 2], [1.88, 2]), clearance: poly([1, 2], [1.88, 2], [1.88, 2.8], [1, 2.8]) }];
  f.walls.push({ rooms: ["bed", "hall"], height_m: 2.85, segment: seg([-4, 2], [1, 2]) }, { rooms: ["bed", "hall"], height_m: 2.85, segment: seg([1.88, 2], [2.24, 2]) });
  const out = applyLayoutRules(h), door = out.storeys[1].openings[0], xs = door.segment.coordinates.map((p) => p[0]);
  assert.equal(out.layout_rules.doors_moved, 1);
  assert.ok(Math.max(...xs) < 0 && Math.min(...xs) > -4, `${xs}`);
  const own = out.storeys[1].walls.filter((w) => w.rooms).map((w) => w.segment.coordinates.map((p) => p[0]).sort((a, b) => a - b));
  assert.ok(!own.some(([p, q]) => p < Math.max(...xs) - 0.01 && q > Math.min(...xs) + 0.01), "no wall across the door");
  assert.ok(own.some(([p, q]) => p <= 1.01 && q >= 1.87), "the old doorway is walled up");
  assert.deepEqual(h.storeys[1].openings[0].segment.coordinates, [[1, 2], [1.88, 2]], "the stored plan is not touched");
});
