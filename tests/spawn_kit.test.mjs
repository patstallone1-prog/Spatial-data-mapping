// tools/spawn-kit: Kerbside's own builder for the documented Spawn mesh API (builder.mjs), the
// library list (library.mjs), and the exporter and index writer (export.mjs, index.mjs: these need
// the converter's node_modules, so here they are only parsed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { collect, oklchToLinear } from "../tools/spawn-kit/builder.mjs";
import { LIBRARY } from "../tools/spawn-kit/library.mjs";

test("OKLCH white is white and black is black", () => {
  for (const v of oklchToLinear(1, 0, 0)) assert.ok(Math.abs(v - 1) < 1e-3);
  for (const v of oklchToLinear(0, 0, 0)) assert.ok(Math.abs(v) < 1e-9);
});

test("the pen sorts triangles into buckets by finish and the matrix moves them", () => {
  const buckets = collect((g) => {
    g.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]);
    g.save(); g.metalness(1); g.translate(2, 0, 0); g.tri([0, 0, 0], [1, 0, 0], [0, 1, 0]); g.restore();
    g.tri([0, 0, 0], [1, 0, 0], [0, 1, 0]);
  });
  assert.equal(buckets.length, 2);
  const [plain, metal] = buckets;
  assert.equal(plain.positions.length, (6 + 3) * 3);
  assert.equal(metal.metalness, 1);
  assert.equal(metal.positions[0], 2, "moved by the translate");
  assert.equal(collect((g) => g.box([0, 0, 0], [1, 1, 1]))[0].positions.length, 6 * 6 * 3);
});

test("every library entry names a piece, a size and a place; built ones are in the indexes", () => {
  assert.ok(LIBRARY.length > 20);
  const street = JSON.parse(fs.readFileSync(new URL("../docs/city/models/spawn/models.json", import.meta.url))).models;
  const interior = JSON.parse(fs.readFileSync(new URL("../docs/interior-assets/spawn/library.json", import.meta.url))).models;
  for (const [name, piece, thing, size, where] of LIBRARY) {
    assert.ok(name && piece && typeof thing === "object", name);
    assert.ok(size.length === 3 && size.every((v) => v > 0), name);
    assert.ok(["street", "interior"].includes(where), name);
  }
  assert.ok(Object.keys(street).every((n) => LIBRARY.some(([name]) => name === n)));
  assert.ok(Object.keys(interior).every((n) => LIBRARY.some(([name]) => name === n)));
});

test("the exporter and the index writer parse", () => {
  for (const file of ["../tools/spawn-kit/export.mjs", "../tools/spawn-kit/index.mjs", "../tools/spawn-kit/library.mjs"])
    execFileSync(process.execPath, ["--check", new URL(file, import.meta.url).pathname]);
});
