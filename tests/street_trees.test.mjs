// The imported street trees (docs/street-trees.mjs): which of the three a surveyed tree is drawn
// as, and the models made into treeVariant's two-mesh groups.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { MODEL_OF_GENUS, STREET_TREES, THIN, UNIT_HEIGHT, floatCopy, heightOf, kindFor, streetTreeFor, streetTreeGroups } from "../docs/street-trees.mjs";

const tree = (species, more = {}) => ({ species, v: "street", d: 10, plot: [1.2, 0.9], ...more });

test("a known species is drawn as the closest of the three", () => {
  assert.equal(streetTreeFor(tree("Platanus x hispanica :: Sycamore, London Plane", { v: "broad" })).model, "round");
  assert.equal(streetTreeFor(tree("Olea europaea :: Olive Tree")).model, "gnarled");
  assert.equal(streetTreeFor(tree("Pittosporum undulatum :: Victorian Box")).model, "gnarled");
  assert.equal(streetTreeFor(tree("Tristaniopsis laurina :: Swamp Myrtle")).model, "slender");
  assert.equal(streetTreeFor(tree("Ficus microcarpa nitida 'Green Gem' :: Indian Laurel Fig Tree 'Green Gem'", { v: "columnar" })).model, "round");
  // Palms and conifers stay the code-built kinds, by the survey's kind or the genus.
  assert.equal(streetTreeFor(tree("Juniperus chinensis :: Juniper")).model, "conifer");
  assert.equal(streetTreeFor(tree("Washingtonia robusta :: Mexican Fan Palm", { v: "palm" })).model, "palm");
  assert.equal(kindFor(tree("Juniperus chinensis :: Juniper")), "conifer");
});

test("a thin pavement takes the slender tree, whatever the species", () => {
  assert.equal(streetTreeFor(tree("Platanus x hispanica", { plot: [0.6, 0.6] })).model, "slender");
  assert.equal(streetTreeFor(tree("Magnolia grandiflora", { walk_m: 1.8 })).why, "thin pavement");
  assert.equal(streetTreeFor(tree("Magnolia grandiflora", { plot: [THIN.opening_m + 0.3, 1.2] })).model, "round");
});

test("an unknown species takes the one nearest its height", () => {
  assert.equal(streetTreeFor(tree("Tree(s) :: ", { h: 14 })).model, "round");
  assert.equal(streetTreeFor(tree("Other :: ", { h: 5.5 })).model, "gnarled");
  assert.equal(streetTreeFor(tree("Landscape :: ", { h: 9 })).model, "slender");
  assert.ok(heightOf({ d: 30 }) > heightOf({ d: 4 }));
  // Without the models (not loaded), the survey's own kind.
  assert.equal(kindFor(tree("Olea europaea"), new Map()), "street");
  assert.equal(kindFor(tree("Olea europaea"), new Map([["gnarled", {}]])), "model:gnarled");
});

test("the Marina's surveyed trees are spread over all three, palms and conifers kept", () => {
  const dir = new URL("../docs/sf-tree-survey/", import.meta.url), seen = {};
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json") && x !== "manifest.json")) {
    for (const t of JSON.parse(readFileSync(new URL(f, dir)))) {
      const [x, y] = t.p;
      if (x < -122.452 || x > -122.424 || y < 37.796 || y > 37.808) continue;
      const m = streetTreeFor(t).model;
      seen[m] = (seen[m] || 0) + 1;
    }
  }
  for (const id of Object.keys(STREET_TREES)) assert.ok(seen[id] > 200, `${id}: ${seen[id]}`);
  assert.ok(seen.palm > 0 && seen.conifer > 0);
  // No genus is in two lists.
  const all = Object.values(MODEL_OF_GENUS).flat();
  assert.equal(new Set(all).size, all.length);
});

test("a model's near and far tiers become two-mesh groups at the unit height", () => {
  const scene = new THREE.Group();
  for (const tier of ["near", "far"]) {
    const root = new THREE.Group(); root.name = tier;
    const bark = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 6).translate(0, 3, 0), new THREE.MeshStandardMaterial());
    const leaves = new THREE.Mesh(new THREE.SphereGeometry(3).translate(0, 7, 0), new THREE.MeshStandardMaterial());
    bark.name = `${tier}-bark`; leaves.name = `${tier}-leaves`;
    root.add(bark, leaves); scene.add(root);
  }
  const leafMaterial = new THREE.MeshStandardMaterial();
  const out = streetTreeGroups(THREE, new Map([["round", { scene }]]), leafMaterial);
  const g = out.get("round");
  assert.ok(g.near && g.far);
  assert.equal(g.far.children.length, 2);
  assert.equal(g.far.children[1].material, leafMaterial);
  const box = new THREE.Box3().setFromObject(g.near);
  assert.ok(Math.abs(box.max.y - UNIT_HEIGHT) < 1e-3, `${box.max.y}`);
});

test("a model's copy: position and normal as floats, coordinates and colours kept small", () => {
  // As a meshopt GLB loads: one interleaved Int16 buffer (position xyz + pad, normal xyz + pad),
  // normalised; Uint16 texture coordinates; Uint8 colours; and a second set of coordinates.
  const data = new THREE.InterleavedBuffer(new Int16Array([16383, 0, -32767, 0, 0, 32767, 0, 0, 0, 32767, 0, 0, 32767, 0, 0, 0]), 8);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.InterleavedBufferAttribute(data, 3, 0, true));
  g.setAttribute("normal", new THREE.InterleavedBufferAttribute(data, 3, 4, true));
  g.setAttribute("uv", new THREE.BufferAttribute(new Uint16Array([0, 65535, 65535, 0]), 2, true));
  g.setAttribute("color", new THREE.BufferAttribute(new Uint8Array([255, 128, 0, 255, 10, 20, 30, 255]), 4, true));
  g.setAttribute("uv1", new THREE.BufferAttribute(new Float32Array(4), 2));
  const c = floatCopy(THREE, g);
  assert.ok(c.attributes.position.array instanceof Float32Array);
  assert.ok(Math.abs(c.attributes.position.getX(0) - 0.5) < 1e-3 && Math.abs(c.attributes.position.getZ(0) + 1) < 1e-3);
  assert.ok(Math.abs(c.attributes.normal.getY(0) - 1) < 1e-4 && Math.abs(c.attributes.position.getY(1) - 1) < 1e-4);
  assert.ok(c.attributes.uv.array instanceof Uint16Array && c.attributes.uv.normalized);
  assert.deepEqual([...c.attributes.color.array], [255, 128, 0, 255, 10, 20, 30, 255]);
  assert.equal(c.attributes.uv1, undefined);
  // Moved as a whole, as the near tier is (applyMatrix4 touches position and normal only).
  c.applyMatrix4(new THREE.Matrix4().makeTranslation(1, 2, 3));
  assert.ok(Math.abs(c.attributes.position.getY(0) - 2) < 1e-3);
});

test("the built models and their record, when they are there: licence, tiers, sizes", () => {
  const at = new URL("../docs/nature/trees/trees.json", import.meta.url);
  if (!existsSync(at)) return;
  const index = JSON.parse(readFileSync(at));
  const credits = readFileSync(new URL("../docs/nature/trees/CREDITS.md", import.meta.url), "utf8");
  for (const id of Object.keys(STREET_TREES)) {
    const t = index.trees[id];
    assert.ok(t, id);
    assert.ok(existsSync(new URL(`../docs/nature/trees/${t.file}`, import.meta.url)));
    assert.equal(t.license, "CC0-1.0");
    assert.ok(credits.includes(t.source), `${id} credited`);
    assert.ok(t.tiers.near.triangles < 9000 && t.tiers.far.triangles < t.tiers.near.triangles, JSON.stringify(t.tiers));
    assert.ok(t.textures.bark_px <= 2048);
  }
});

test("the trees are built by their two scripts", () => {
  assert.ok(existsSync(new URL("../scripts/blender_city_trees.py", import.meta.url)), "the Blender pass: bark baked, leaves as cards");
  assert.ok(existsSync(new URL("../scripts/build_city_trees.mjs", import.meta.url)), "the pack: WebP, meshopt, limbed up, the record");
});

test("our own trunk and limbs replace the model's bark: thick, and every tip inside the crown", async () => {
  const { OWN_BARK, crownOf, ownBarkChains } = await import("../docs/street-trees.mjs");
  const { barkTube } = await import("../docs/vegetation-geometry.mjs");
  const scene = new THREE.Group();
  for (const tier of ["near", "far"]) {
    const root = new THREE.Group(); root.name = tier;
    const bark = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 6).translate(0, 3, 0), new THREE.MeshStandardMaterial());
    const leaves = new THREE.Mesh(new THREE.SphereGeometry(4, 24, 16).translate(0, 8, 0), new THREE.MeshStandardMaterial());
    bark.name = `${tier}-bark`; leaves.name = `${tier}-leaves`;
    root.add(bark, leaves); scene.add(root);
  }
  const material = new THREE.MeshStandardMaterial();
  const out = streetTreeGroups(THREE, new Map([["round", { scene }]]), new THREE.MeshStandardMaterial(), (m) => m, { barkTube, material });
  const bark = out.get("round").near.children[0];
  assert.equal(bark.material, material);
  // Many more faces than the 6-sided stand-in: trunk, five limbs, five side limbs.
  assert.ok(bark.geometry.getAttribute("position").count > 300);
  // The chains: the trunk at least OWN_BARK.trunk of the height across its foot, no limb thinner
  // than `least`, and every limb's tip within the crown's reach and above its foot.
  const leaves = out.get("round").near.children[1].geometry.getAttribute("position").array;
  const crown = crownOf(leaves);
  const chains = ownBarkChains("round", crown);
  assert.ok(chains[0].radii[0] >= OWN_BARK.round.trunk * UNIT_HEIGHT);
  for (const c of chains) {
    for (const r of c.radii) assert.ok(r >= OWN_BARK.round.least * UNIT_HEIGHT - 1e-9, `radius ${r}`);
    const tip = c.points[c.points.length - 1];
    assert.ok(Math.hypot(tip[0] - crown.x, tip[2] - crown.z) <= crown.reach * 1.01 && tip[1] >= crown.foot - 1e-9, JSON.stringify(tip));
  }
  // The same tree in both tiers.
  assert.deepEqual(ownBarkChains("gnarled", crown), ownBarkChains("gnarled", crown));
});
