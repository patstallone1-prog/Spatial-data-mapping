import test from "node:test";
import assert from "node:assert/strict";
import { underTheRoof, LOW_ROOM_M } from "../docs/inferred-interiors/under-the-roof.mjs";

const house = () => ({ total_height_m: 8.8, stairs: [{ from_level: 0, to_level: 1, rise_m: 0.2, steps: [{ top_m: 2.2 }, { top_m: 4.4 }] }],
  storeys: [0, 1].map((level) => ({ level, elevation_m: 4.4 * level, height_m: 4.4, rooms: [], walls: [{ height_m: 4.25 }],
    objects: [{ position_m: [0, 4.4 * level + 0.75, 0], size_m: [1, 0.2, 1], support: { kind: "surface", surface_y_m: 4.4 * level + 0.75 } },
      { position_m: [0, 4.4 * level + 3.9, 0], size_m: [0.4, 0.3, 0.4], support: { kind: "ceiling" } }] })) });

test("a house that fits under its roof is left as it is", () => {
  const h = house();
  assert.equal(underTheRoof(h, 9), h);
  assert.equal(underTheRoof(h, null), h);
});

test("rooms entered up a stair end where the walls do, with their things on their floors and ceilings", () => {
  const h = house(), out = underTheRoof(h, 7.3), [low, high] = out.storeys;
  assert.ok(Math.abs(high.elevation_m + high.height_m - 7.3) < 1e-9);
  assert.ok(Math.abs(low.height_m - 3.65) < 1e-9 && Math.abs(high.elevation_m - 3.65) < 1e-9);
  assert.ok(Math.abs(high.objects[0].position_m[1] - 4.4) < 1e-9, "the vase is still on its table");
  assert.ok(high.objects[1].position_m[1] + 0.3 < 7.3, "the lamp still hangs under the ceiling");
  assert.ok(Math.abs(out.stairs[0].steps.at(-1).top_m - high.elevation_m) < 1e-9, "the stair still ends on the floor above");
  assert.equal(h.storeys[1].elevation_m, 4.4, "the stored house is not changed");
});

test("a storey there is no height for is left out, and its stair with it", () => {
  const out = underTheRoof(house(), 3.0);
  assert.equal(out.storeys.length, 1);
  assert.equal(out.stairs.length, 0);
  assert.ok(out.storeys[0].height_m >= LOW_ROOM_M && out.storeys[0].height_m <= 3.0 + 1e-9);
});
