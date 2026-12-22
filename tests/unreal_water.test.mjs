// The water handed to Unreal: shores traced from the page's sea test, ponds at their own level.
import { test } from "node:test";
import assert from "node:assert/strict";
import { marchingLoops, shoreRuns, signedArea, simplifyLoop, waterBodies } from "../tools/unreal/water_outlines.mjs";

test("a block of water traces one counter-clockwise shore of its area", () => {
  const loops = marchingLoops((i, j) => i >= 2 && i < 8 && j >= 2 && j < 8, 10, 10, 0, 0, 1);
  assert.equal(loops.length, 1);
  assert.ok(Math.abs(signedArea(loops[0]) - 35.5) < 1e-9); // midpoint contour: the corners cut
});

test("land inside water is a hole: clockwise, so it is not a body", () => {
  const loops = marchingLoops((i, j) => i >= 1 && i < 9 && j >= 1 && j < 9 && !(i >= 4 && i < 6 && j >= 4 && j < 6), 10, 10, 0, 0, 1);
  const areas = loops.map(signedArea).sort((a, b) => b - a);
  assert.ok(areas[0] > 0 && areas[1] < 0);
});

test("the open bay is the ocean, a basin of its own a lake at sea level, a pond at its own level", () => {
  const bodies = waterBodies({
    isSea: (x, z) => z < 40 || (x > 60 && x < 80 && z > 60 && z < 80),
    seaY: 0.4,
    inland: [{ level: 2.1, name: "lagoon", rings: [[[10, 60], [30, 60], [30, 80], [10, 80], [10, 60]]] }],
  }, [0, 0, 100, 100], { step: 2 });
  assert.deepEqual(bodies.map((b) => [b.kind, b.surface_y]), [["ocean", 0.4], ["lake", 0.4], ["lake", 2.1]]);
  assert.ok(Math.abs(bodies[0].area_m2 - 4000) < 50);
  assert.equal(bodies[2].name, "lagoon");
  for (const b of bodies) assert.ok(signedArea(b.outline) > 0, "every shore counter-clockwise");
});

test("a pond wholly outside the tiles is left out; a ring given clockwise is turned", () => {
  const bodies = waterBodies({ isSea: () => false, seaY: 0, inland: [
    { level: 1, rings: [[[500, 500], [520, 500], [520, 520], [500, 520]]] },
    { level: 3, rings: [[[10, 10], [10, 30], [30, 30], [30, 10]]] },
  ] }, [0, 0, 100, 100]);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].surface_y, 3);
  assert.ok(signedArea(bodies[0].outline) > 0);
});

test("a shore is simplified within its tolerance", () => {
  const circle = Array.from({ length: 400 }, (_, k) => [100 * Math.cos(k * Math.PI / 200), 100 * Math.sin(k * Math.PI / 200)]);
  const fewer = simplifyLoop(circle, 1.0);
  assert.ok(fewer.length < 60 && fewer.length > 12);
  assert.ok(Math.abs(signedArea(fewer) - signedArea(circle)) / signedArea(circle) < 0.02);
});

test("the shore is where the ground meets the sea, not the coarse map; low ground apart from it is no sea", () => {
  // The map's sea is a coarse block (z < 30); the ground is at sea level to z < 42, and a hollow
  // inland (60..70) is low too but does not join the sea.
  const bodies = waterBodies({
    isSea: (x, z) => z < 30,
    isLow: (x, z) => z < 42 || (x > 60 && x < 70 && z > 60 && z < 70),
    seaY: 0, inland: [],
  }, [0, 0, 100, 100], { step: 2 });
  assert.equal(bodies.length, 1);
  assert.ok(Math.abs(bodies[0].area_m2 - 100 * 42) < 150, String(bodies[0].area_m2));
});

test("the shore: a stone wall up to the land's height, sand by a beach, nothing along the tiles' edge", () => {
  // The bay to the north (z < 40); land south of it, 3 m up, but a low beach for x < 30.
  const sample = {
    isSea: (x, z) => z < 40,
    seaY: 0,
    groundY: (x, z) => (z < 40 ? -4 : x < 30 ? 0.6 : 3),  // the seabed under the bay
    sandAt: (x, z) => x < 30 && z > 38,
  };
  const runs = shoreRuns(sample, [0, 0, 100, 100], { step: 2 });
  const walls = runs.filter((r) => r.kind === "wall"), sand = runs.filter((r) => r.kind === "sand");
  assert.equal(walls.length, 1);
  assert.equal(sand.length, 1);
  const wall = walls[0].points;
  for (const [x, z, top] of wall) {
    assert.ok(x > 2 && x < 98, "not along the tiles' own edge");
    assert.ok(Math.abs(z - 40) <= 1.01, "on the waterline");
    assert.ok(x < 31 || Math.abs(top - 3.12) < 1e-6, "the land's height and a coping");
  }
  assert.ok(wall.length <= 4, "a straight wall is a few points");
  for (const [x] of sand[0].points) assert.ok(x < 32);
});

test("a low shore still has a wall above the water", () => {
  const runs = shoreRuns({ isSea: (x, z) => z < 40, seaY: 0.2, groundY: () => 0.25 }, [0, 0, 100, 100], { step: 2 });
  assert.equal(runs.length, 1);
  for (const [, , top] of runs[0].points) assert.ok(Math.abs(top - (0.2 + 0.35 + 0.12)) < 1e-6);
});
