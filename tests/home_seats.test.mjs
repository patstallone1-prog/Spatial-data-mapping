// Where one sits in the new homes (server/live/seats.mjs, docs/230-homes.md).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { homeSeats, seatShape, slim } from "../server/live/seats.mjs";

const PIECES = JSON.parse(readFileSync(new URL("../src/smc/interiors/homes/pieces.json", import.meta.url), "utf8"));
const SHAPES = JSON.parse(readFileSync(new URL("../server/live/seat-shapes.json", import.meta.url), "utf8"));
const SIT = /^(dining_|office_|arm)?chair$|sofa|sectional|^bench|bar_stool|ottoman|bed$/;
const thing = (id, role, over = {}) => ({ role, position_m: [2, 0, 3], size_m: PIECES[id].size, rotation_deg: 0, support: { kind: "floor" }, asset: { id, as_is: true }, ...over });
const home = (...objects) => ({ id: "osm-1", storeys: [{ elevation_m: 0, openings: [{ entrance: true }], objects }] });
const bed = Object.keys(PIECES).find((k) => PIECES[k].role === "bed"), loft = "B07RGR6XYT";

test("every piece one sits on has its own height, as a person's legs allow", () => {
  for (const [id, p] of Object.entries(PIECES)) if (SIT.test(p.role)) {
    assert.ok(SHAPES[id], `${id} ${p.role} was never measured`);
    if (SHAPES[id].none) continue;
    const { h } = seatShape(id, p.size, { bar_stool: "Stool", bed: "Bed", single_bed: "Bed" }[p.role] || "Chair");
    assert.ok(h > 0.33 && h < 0.8, `${id} ${p.role} ${h}`);
  }
});
test("a piece is sat on as it is drawn: no kit model stands in for it", () => {
  const sofa = Object.keys(PIECES).find((k) => PIECES[k].role === "sofa"), [seat] = homeSeats(home(thing(sofa, "sofa")), "1", { x: 0, z: 0 }, 10);
  assert.ok(Math.abs(seat.h - SHAPES[sofa].h * PIECES[sofa].size[1]) < 0.002);
});
test("a bed against the wall is sat on from the room alone", () => {
  const at = { x: 0, z: 0 };
  assert.equal(homeSeats(home(thing(bed, "bed")), "1", at, 10).length, 2);
  const one = homeSeats(home(thing(bed, "bed", { sides: [1] })), "1", at, 10);
  assert.equal(one.length, 1);
  assert.ok(one[0].x > 2, "it looks out of the free side");
  assert.equal(homeSeats(home(thing(bed, "bed", { sides: [] })), "1", at, 10).length, 0);
});
test("nobody sits on a loft bed", () => assert.equal(homeSeats(home(thing(loft, "bed")), "1", { x: 0, z: 0 }, 10).length, 0));
test("what is kept of a house file keeps all that", () => {
  const had = homeSeats(home(thing(bed, "bed", { sides: [-1] })), "1", { x: 5, z: 5 }, 10);
  assert.deepEqual(homeSeats(slim(home(thing(bed, "bed", { sides: [-1] }))), "1", { x: 5, z: 5 }, 10), had);
});
