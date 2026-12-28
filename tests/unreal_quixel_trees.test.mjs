// The Quixel street trees on their way to Unreal (tools/unreal/quixel_forms.mjs, quixel_plan.mjs, docs/189): a model a
// form with its trunk, and for each tree of an export the shape the page itself would choose, as tall as it was measured.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { drawnHeight, kindFor } from "../docs/megascans-trees.mjs";
import { assetOf, formsOf, readGlb, trunkOf, writeGlb } from "../tools/unreal/quixel_forms.mjs";
import { planTile, SINK_M, standing } from "../tools/unreal/quixel_plan.mjs";
import { heldAt, placeKey, treeFacts, TREE_FIELDS } from "../tools/unreal/world_points.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const forms = () => ({ "a-natural": { height_m: 12, width_m: 7, clear_m: 3 }, "a-slim": { height_m: 12, width_m: 4, clear_m: 3 }, "b-natural": { height_m: 5, width_m: 3.4, clear_m: 1.4 }, "b-slim": { height_m: 5, width_m: 2, clear_m: 1.4 } });
const set = { index: { kits: Object.fromEntries(["maple", "beech", "spindle", "loquat", "willow", "cherry", "rowan", "aspen", "birch", "alder", "oak", "pine", "palmfan", "palmfeather", "cabbage"].map((k) => [k, { quixel: `Quixel ${k}`, quixel_species: `Species ${k}`, forms: forms() }])) } };
const plane = { id: 7, p: [-122.4401, 37.8001], species: "Platanus x hispanica :: Sycamore, London Plane", v: "street", d: 12, h: 11, walk_m: 4 };

test("a tree goes out with everything its form is chosen by, and how wide a crown it has room for", () => {
  const facts = treeFacts({ ...plane, plot: [0.9, 0.9], other: 1, crown_m: null }, (r) => r <= 2.6);
  assert.equal(facts.clear_m, 2.5); assert.equal(facts.other, undefined); assert.equal("crown_m" in facts, false);
  // Found again by its place, though that was rounded on the way.
  const held = new Map([[placeKey(-1654.755, -430.25), 7]]);
  assert.equal(heldAt(held, Math.fround(-1654.755), Math.fround(-430.25)), 7); assert.equal(heldAt(held, -1654.8, -430.25), null);
  // (Every field of the tree the page's own choice reads.)
  const used = new Set([...read("docs/megascans-trees.mjs").matchAll(/\btree\.(\w+)/g)].map((m) => m[1]));
  for (const f of used) assert.ok(TREE_FIELDS.includes(f), f);
  assert.match(read("src/smc/renderer/page/module/18-inside-the-parks-playgrounds-dog.js"), /__kerbsideTreePlan\?\.\(trees,/);
});

test("Unreal's tree is the page's, as tall as the city measured it, its species kept beside the Quixel tree", () => {
  const facts = treeFacts(plane, (r) => r <= 1), row = [-1500.5, 4.1, -300.25, 40, 10.9, 2, "model:round", { ...facts, ground_y: 4.2 }], t = standing(row, set);
  assert.equal(t.kind, kindFor(plane, set, { clear: (r) => r <= 1 }));
  assert.match(t.kind, /^quixel:maple:a-slim$/);      // (a house a metre off: the slim crown)
  assert.ok(Math.abs(t.scale * 12 - drawnHeight(plane)) < 1e-3);
  assert.equal(t.y, +(4.2 - SINK_M).toFixed(3));
  assert.match(t.species, /Platanus x hispanica \(Sycamore/); assert.match(t.quixel, /^Quixel maple \(Species maple\), a-slim$/);
  const own = standing([1, 2, 3, 0, 5, 1, "model:round", null, 2.4], set);
  assert.match(own.species, /not in the survey/); assert.ok(Math.abs(own.y - 2.37) < 1e-9);
  const plan = planTile([row, [1, 2, 3, 0, 0, 1, "palm", null]], set);
  assert.equal(plan.left, 1); assert.deepEqual(Object.keys(plan.cells), ["-13:-3"]);
  assert.equal(plan.cells["-13:-3"][t.kind][0].length, 11);
});

test("the models come out whole: bark and leaves, how far up the tree each point is, and a trunk to walk into", () => {
  const ring = (r, y) => Array.from({ length: 8 }, (_, i) => [0.1 + r * Math.cos(i * Math.PI / 4), y, r * Math.sin(i * Math.PI / 4)]), bark = [...ring(0.2, 0), ...ring(0.2, 0.7), ...ring(0.2, 1.2), ...ring(0.1, 4)];
  const flat = (p) => Float32Array.from(p.flat()), part = (material, pos, index) => ({ material, POSITION: flat(pos), NORMAL: flat(pos.map(() => [0, 1, 0])), TEXCOORD_0: flat(pos.map(() => [0.25, 0.5])), TEXCOORD_1: flat(pos.map(() => [0, 0])), COLOR_0: flat(pos.map(() => [1, 0.5, 0.25, 1])), index: Uint32Array.from(index) });
  const trunk = trunkOf(flat(bark), 3);
  assert.ok(Math.abs(trunk.r - 0.2) < 0.1 && trunk.top === 2.5, JSON.stringify(trunk));
  const at = mkdtempSync(join(tmpdir(), "forms-")), leaves = [[0, 3, 0], [1, 5, 0], [0, 5, 1]];
  // (A kit's file has a mesh a tier and part; each is one material's.)
  writeFileSync(join(at, "maple.glb"), writeGlb(Object.keys(forms()).flatMap((f) => [{ name: `${f}:near:bark`, parts: [part("bark", bark, [0, 8, 1])] }, { name: `${f}:near:leaves`, parts: [part("leaves", leaves, [0, 1, 2])] }])));
  for (const n of ["leaf.png", "leaf_n.png", "bark.jpg", "bark_n.jpg"]) writeFileSync(join(at, `maple_${n}`), "x");
  const got = formsOf(at, { kits: { maple: { ...set.index.kits.maple, source: "s", license: "l" } } });
  assert.equal(got.models.length, 4); assert.equal(got.forms["quixel:maple:b-slim"].asset, "SM_Tree_quixel_maple_b_slim"); assert.equal(assetOf("maple", "b-slim"), "SM_Tree_quixel_maple_b_slim");
  const m = got.models.find((q) => q.name.endsWith("b_slim")), l = m.parts[1];
  assert.deepEqual(m.parts.map((p) => p.material), ["bark", "leaves"]);
  assert.ok(Math.abs(l.TEXCOORD_1[0] - 0.6) < 1e-6 && l.TEXCOORD_1[1] === 5 && Math.abs(l.COLOR_0[1] - 0.5) < 1e-6);
  const back = readGlb(writeGlb(got.models.map((q) => ({ name: q.name, parts: q.parts.slice(1) }))));
  assert.deepEqual([...back.get(m.name).index], [0, 1, 2]);
});
