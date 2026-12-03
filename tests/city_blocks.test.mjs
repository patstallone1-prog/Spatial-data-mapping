// Each block's own day (docs/city/blocks.mjs, docs/city/blocks.json): what is on a block decides
// when it is busy -- a school's at the bell, a restaurant row's at lunch and dinner -- how readily
// the people living on it go out, and which shops a visitor stops at by the hour.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { CELL, attachBlocks, blockAt, categoryOf, describeBlock, drawAt, fingerprints, outgoingOf, peakOf } from "../docs/city/blocks.mjs";
import { loadRules } from "../docs/city/core.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const R = loadRules(json("../docs/city/rules.json"));
const BLOCKS = json("../docs/city/blocks.json");
// Places on one block (lon, lat in its square) and a quiet one beside it.
const at = (i, j, k) => ({ lon: (i + 0.2 + k * 0.01) * CELL.lon, lat: (j + 0.5) * CELL.lat });
const place = (id, keys, i, j, k = 0) => ({ id, keys: new Set(keys), ...at(i, j, k) });

test("a place counts as what it is on the street", () => {
  const C = R.business.curve_by_kind;
  assert.equal(categoryOf(new Set(["use:school"]), C), "school");
  assert.equal(categoryOf(new Set(["shop:bar", "use:restaurant"]), C), "night");
  assert.equal(categoryOf(new Set(["shop:cafe"]), C), "cafe");
  assert.equal(categoryOf(new Set(["shop:thai"]), C), "food");
  assert.equal(categoryOf(new Set(["shop:grocery"]), C), "grocery");
  assert.equal(categoryOf(new Set(["use:office"]), C), "office");
  assert.equal(categoryOf(new Set(["shop:clothing"]), C), "retail");
  assert.equal(categoryOf(new Set(["use:residential"]), C), null);
});

test("a school's block is busiest at the bell, a restaurant row's at dinner, a café's in the morning", () => {
  const fp = fingerprints(R, { places: [
    place("s", ["use:school"], 10, 10),
    ...Array.from({ length: 6 }, (_, k) => place(`r${k}`, ["shop:italian"], 20, 10, k)),
    ...Array.from({ length: 4 }, (_, k) => place(`c${k}`, ["shop:cafe"], 30, 10, k)),
  ] });
  const school = fp["10,10"], food = fp["20,10"], cafe = fp["30,10"];
  assert.deepEqual(school.tags, ["school"]);
  assert.ok(school.curve[8] > school.curve[12] && school.curve[15] > school.curve[12], "in at eight, out at three");
  assert.ok(school.curve[8] > 4 * school.curve[20]);
  assert.equal(food.tags[0], "dining");
  assert.ok(food.curve[12] > food.curve[10] && food.curve[19] > food.curve[16], "lunch and dinner");
  assert.ok(cafe.curve[8] > cafe.curve[15]);
  assert.ok(describeBlock(school).startsWith("school; busiest 08:00"));
  assert.deepEqual(peakOf([0, 0, 1, 0.9, 0.5]), [2, 4]);
});

test("homes count by their real residents, and a block takes in half of the blocks round it", () => {
  const fp = fingerprints(R, { places: [place("h1", ["use:residential"], 5, 5), place("r1", ["shop:pizza"], 6, 5)], residents: new Map([["h1", 120]]) });
  assert.equal(fp["5,5"].residents, 120);
  assert.equal(fp["6,5"].around_residents, 60);
  assert.equal(fp["5,5"].around.food, 0.5);
  assert.ok(fp["5,5"].tags.includes("residential"));
});

test("the record: the City's blocks, with schools, dining and parks among them", () => {
  assert.equal(BLOCKS.schema, "kerbside.city_blocks/1");
  const cells = Object.values(BLOCKS.cells), tags = new Set(cells.flatMap((c) => c.tags));
  assert.ok(cells.length > 100);
  for (const t of ["school", "dining", "shopping", "park", "residential"]) assert.ok(tags.has(t), t);
  for (const c of cells) { assert.equal(c.curve.length, 24); assert.ok(c.tags.length >= 1 && c.tags.length <= 3); }
  const school = cells.find((c) => c.tags[0] === "school");
  assert.ok(school.peak[0] >= 7 && school.peak[0] <= 9, `a school block's peak ${school.peak}`);
});

test("people on a block with more to go out to go out more readily; the average is the old one", () => {
  const R2 = loadRules(json("../docs/city/rules.json"));
  attachBlocks(R2, BLOCKS);
  const lived = [...R2.blocks.cells.values()].filter((c) => c.residents > 0);
  const out = lived.map((c) => outgoingOf(R2, c));
  const [lo, hi] = R2.density.block_outgoing;
  assert.ok(out.every((x) => x >= lo && x <= hi));
  const mean = out.reduce((a, b) => a + b, 0) / out.length;
  assert.ok(Math.abs(mean - (lo + hi) / 2) < 0.03, `mean ${mean}`);
  const busiest = lived.reduce((a, b) => (a.amenity > b.amenity ? a : b)), quietest = lived.reduce((a, b) => (a.amenity < b.amenity ? a : b));
  assert.ok(outgoingOf(R2, busiest) > outgoingOf(R2, quietest));
  // A key in the record is found from a point in it; outside, nothing (the rules' density then).
  const [key] = R2.blocks.cells.keys(), [i, j] = key.split(",").map(Number);
  assert.ok(blockAt(R2, (i + 0.5) * CELL.lon, (j + 0.5) * CELL.lat));
  assert.equal(blockAt(R2, -100, 10), null);
  assert.equal(outgoingOf(R2, null), null);
});

test("a visitor is drawn to a restaurant at dinner, a café in the morning, an office in working hours", () => {
  const rest = { keys: new Set(["shop:italian"]) }, cafe = { keys: new Set(["shop:cafe"]) }, office = { keys: new Set(["use:office"]) }, bar = { keys: new Set(["shop:bar"]) };
  assert.ok(drawAt(R, rest, 19) > drawAt(R, rest, 16));
  assert.ok(drawAt(R, cafe, 8) > drawAt(R, cafe, 21));
  assert.ok(drawAt(R, office, 10) > drawAt(R, office, 22));
  assert.ok(drawAt(R, bar, 22) > drawAt(R, bar, 10));
  assert.equal(drawAt(R, { keys: new Set(["use:residential"]) }, 12), 0);
});
