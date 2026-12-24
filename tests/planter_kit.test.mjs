// Planter boxes and front-garden beds (docs/165, docs/city/planter-kit.mjs): timber or painted
// concrete, open on earth, planted; never over a door, a garage or the footway.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { BED, BOX, PLANTER_KINDS, PLANTINGS, PLANTS, gardenBed, kindOf, planted, planterBox, plantingOf, runsClear } from "../docs/city/planter-kit.mjs";

const at = (u, v, p) => Math.abs(u - p.u) <= p.w / 2 + 1e-6 && Math.abs(v - p.v) <= p.d / 2 + 1e-6;
test("a box is timber or painted concrete, open at the top on earth just under its rim", () => {
  for (const kind of PLANTER_KINDS) for (const [w, d, h] of [[1, 0.36, 0.4], [2.4, 0.5, 0.55], [3.2, 0.55, 0.62]]) {
    const parts = planterBox({ w, d, h, kind, seed: `x${w}` });
    assert.ok(parts.every((p) => p.w > 0 && p.d > 0 && p.h > 0), kind.id);
    assert.deepEqual([...new Set(parts.map((p) => p.of))].sort(), [kind.wood ? "wood" : "concrete", "soil"].sort());
    // Looking down into it, what is highest anywhere inside is earth.
    for (let i = 1; i < 20; i += 1) for (const v of [-0.2, 0, 0.2]) {
      const u = -w / 2 + 0.12 + (w - 0.24) * i / 20, vv = v * (d - 0.2), top = parts.filter((p) => p.turn === undefined && at(u, vv, p)).sort((a, b) => b.y + b.h - a.y - a.h)[0];
      assert.equal(top?.of, "soil", `${kind.id} ${u} ${vv}`);
      assert.ok(Math.abs(top.y + top.h - (h - BOX.soil_down_m)) < 1e-6);
    }
    for (const p of parts) assert.ok(Math.abs(p.u) + p.w / 2 <= w / 2 + 0.06 && Math.abs(p.v) + p.d / 2 <= d / 2 + 0.06, "nothing far out of the box");
  }
});
test("plants stand in the earth, at a plant's own size, bushes and flowers both; a house keeps its own", () => {
  let bushes = 0, flowers = 0;
  for (let k = 0; k < 200; k += 1) {
    const w = 1 + (k % 23) / 10, d = 0.36 + (k % 3) * 0.08, list = planted({ w, d, y: 0.5, seed: `h${k}` });
    assert.ok(list.length >= 2, `${k}: ${list.length}`);
    for (const p of list) {
      const [h, wide] = PLANTS[p.plant][p.part];
      assert.ok(Math.abs(p.u) <= w / 2 + 0.06 && Math.abs(p.v) <= d / 2, `${p.plant} ${p.u} ${p.v}`);
      assert.ok(h * p.scale <= 0.72 && p.scale > 0.25 && p.scale < 1.45 && wide * p.scale <= d + 0.17, `${p.plant} ${p.scale}`);
      if (plantingOf(`h${k}`).bush.includes(p.plant)) bushes += 1; else flowers += 1;
    }
    assert.deepEqual(planted({ w, d, y: 0.5, seed: `h${k}` }), list);
  }
  assert.ok(bushes > 300 && flowers > 500);
  assert.ok(Math.abs(PLANTINGS.reduce((n, p) => n + p.share, 0) - 1) < 1e-9);
  assert.ok(new Set(Array.from({ length: 300 }, (_, i) => kindOf(`h${i}`).id)).size === PLANTER_KINDS.length, "every kind is somewhere");
  for (const p of PLANTINGS) for (const x of [...p.bush, ...p.flower]) assert.ok(PLANTS[x], x);
});
test("the plants' files are there, a node each variant, credited", () => {
  const credits = readFileSync(new URL("../docs/city/models/plants/CREDITS.md", import.meta.url), "utf8");
  for (const [name, variants] of Object.entries(PLANTS)) {
    const url = new URL(`../docs/city/models/plants/${name}.glb`, import.meta.url);
    assert.ok(existsSync(url), name); assert.match(credits, new RegExp(name.split("-")[0]));
    const b = readFileSync(url), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
    for (let i = 0; i < variants.length; i += 1) assert.ok(json.nodes.some((n) => n.name === `v${i}`), `${name} v${i}`);
    assert.ok(b.length < 700_000, `${name} ${b.length}`);
  }
});
test("a run keeps off doors and garages; a bed keeps off the footway and is not laid where there is no room", () => {
  const st = Array.from({ length: 12 }, (_, i) => ({ u: i, depth: 3 - (i === 9 ? 0.6 : 0) }));
  const keep = [[2.6, 4.7], [7.9, 8.2]], runs = runsClear(st, keep, 1);
  assert.ok(runs.length >= 2);
  for (const r of runs) for (const [a, b] of keep) assert.ok(r.u1 <= a + 1e-9 || r.u0 >= b - 1e-9, JSON.stringify([r.u0, r.u1, a, b]));
  assert.ok(Math.min(...runs.map((r) => r.depth)) === 2.4);
  assert.equal(gardenBed({ w: 4, depth: 1.4, seed: "a" }), null); assert.equal(gardenBed({ w: 0.8, depth: 4, seed: "a" }), null);
  for (let k = 0; k < 100; k += 1) {
    const depth = 1.75 + (k % 30) / 10, w = 1.2 + (k % 17) / 4, bed = gardenBed({ w, depth, seed: `g${k}` });
    assert.ok(bed.d >= 0.9 - 1e-9 && bed.d <= depth - BED.walk_clear_m + 1e-9);
    for (const p of [...bed.parts, ...bed.plants]) assert.ok(p.v >= -0.02 && p.v <= bed.d + 1e-9 && Math.abs(p.u) <= w / 2 + 0.05, JSON.stringify(p));
    assert.ok(bed.plants.length >= 3 && bed.parts.some((p) => p.of === "soil"));
  }
});
