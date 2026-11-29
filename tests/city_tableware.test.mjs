// The imported plate and bowl (scripts/build_city_tableware.mjs; docs/city/tableware.mjs): real
// models at their real sizes, in three tiers, credited, physical things in the catalogue (ceramic,
// mass, size, wall, what they break into), and drawn with the model once it is in.

import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

import { VESSELS, loadWare, makeVessel, placeSetting, useImportedWare, wareTier } from "../docs/city/tableware.mjs";

const O = JSON.parse(readFileSync(new URL("../docs/city/objects.json", import.meta.url)));
const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)));
const CREDITS = readFileSync(new URL("../docs/city/models/objects/CREDITS.md", import.meta.url), "utf8");

test("the plate and bowl are imported models in three tiers, small, credited with their licence line", () => {
  for (const kind of ["plate", "bowl"]) {
    const id = VESSELS[kind].imported, a = O.assets[id];
    assert.ok(a, id);
    const file = new URL(`../docs/city/models/objects/${a.file}`, import.meta.url);
    assert.ok(existsSync(file) && statSync(file).size === a.bytes && a.bytes < 120_000, `${id} ${a.bytes}`);
    assert.deepEqual(a.tiers.map((t) => t.node), ["near", "far", "low"]);
    assert.ok(a.tiers[0].triangles <= 3500, `${id} near ${a.tiers[0].triangles}`);
    assert.ok(a.tiers[1].triangles < a.tiers[0].triangles / 3 && a.tiers[2].triangles < a.tiers[1].triangles / 2, `${id} tiers ${a.tiers.map((t) => t.triangles)}`);
    if (a.textures) assert.ok(a.textures.base_px <= 1024 && a.textures.normal_px <= 1024 && a.textures.format === "webp");
    assert.ok(CREDITS.includes(a.file) && CREDITS.includes(a.source) && /licen[cs]e/i.test(CREDITS), `${id} credited`);
    assert.equal(O.items[kind].asset, id);
  }
  assert.match(CREDITS, /Royalty Free License \(no AI\)/);
  assert.match(CREDITS, /CC0/);
});

test("the vessels' profiles are the imported models' own, measured: a dish sits on the real well", () => {
  for (const kind of ["plate", "bowl"]) {
    const v = O.assets[VESSELS[kind].imported].vessel, spec = VESSELS[kind];
    assert.ok(Math.abs(spec.top - v.top) < 0.001, `${kind} top ${spec.top} vs ${v.top}`);
    assert.ok(Math.abs(spec.radius - v.radius) < 0.002, `${kind} radius`);
    const tallest = Math.max(...spec.outer.map(([, y]) => y));
    assert.ok(Math.abs(tallest - v.height) < 0.002, `${kind} height ${tallest} vs ${v.height}`);
    if (spec.rim) assert.ok(Math.abs(spec.rim - v.rim) < 0.002, `${kind} rim`);
  }
  assert.ok(VESSELS.plate.radius * 2 > 0.26 && VESSELS.plate.radius * 2 < 0.28, "a 27 cm dinner plate");
  assert.ok(VESSELS.bowl.radius * 2 > 0.15 && VESSELS.bowl.radius * 2 < 0.17, "a 16 cm bowl");
});

test("plate and bowl are physical things: ceramic, mass, size, wall, held in the hand, and what they break into", () => {
  for (const kind of ["plate", "bowl"]) {
    const it = R.items[kind], spec = VESSELS[kind];
    assert.equal(it.material_of, "ceramic");
    assert.equal(it.hold, "hand");
    assert.ok(it.kg > 0.2 && it.kg < 1, `${kind} kg`);
    assert.equal(it.kg, spec.kg);
    assert.equal(it.wall_m, spec.wall_m);
    assert.equal(it.size_m.length, 3);
    assert.ok(Math.abs(it.size_m[0] - spec.radius * 2) < 0.003 && Math.abs(it.length_m - spec.radius * 2) < 0.003);
    assert.equal(it.model, spec.imported);
    assert.ok(R.items[it.breaks_into.item], `${kind} breaks into a real item`);
    assert.equal(R.items[it.breaks_into.item].material_of, "ceramic");
    assert.ok(it.breaks_into.pieces[0] >= 2 && it.breaks_into.pieces[1] > it.breaks_into.pieces[0]);
  }
  assert.equal(R.items.plate.wall_m, 0.006, "party 2's figure for a plate");
  assert.equal(R.items.bowl.wall_m, 0.005, "and for a bowl");
});

test("a plate made before its model is in turns into the model when it arrives; after, it is the model at once", async () => {
  const T = { ...THREE };   // a THREE of its own: tableware keeps its shared things per THREE
  let fetched = 0;
  const model = (tierTris) => {
    const scene = new THREE.Group();
    for (const tier of ["near", "far", "low"]) {
      const n = new THREE.Group(); n.name = tier;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.136, 0.136, 0.02, tierTris[tier]), new THREE.MeshStandardMaterial());
      m.scale.setScalar(1);
      n.add(m); scene.add(n);
    }
    return { scene };
  };
  useImportedWare(T, { loadModel: async (url) => { fetched += 1; assert.match(url, /city\/models\/objects\/ware-plate\.glb$/); return model({ near: 40, far: 12, low: 6 }); }, asset: (p) => `/${p}` });
  const before = makeVessel(T, "plate");
  const body = before.children[0];
  assert.equal(body.name, "ware:plate");
  assert.ok(body.geometry.type === "LatheGeometry", "the lathe stands in while it loads");
  await loadWare(T, "plate");
  assert.notEqual(body.geometry.type, "LatheGeometry", "the stand-in is now the model");
  assert.ok(wareTier(T, "plate", "far"));
  const after = makeVessel(T, "plate");
  assert.equal(after.children[0].geometry, wareTier(T, "plate", "near").geometry);
  assert.equal(fetched, 1, "fetched once");
  // A place laid at a restaurant's table uses the plate's far tier.
  const laid = placeSetting(T, { segments: 28 });
  assert.ok(laid.porcelain.attributes.position.count > 0);
});

test("the plate and bowl are built by their script", () => {
  assert.ok(existsSync(new URL("../scripts/build_city_tableware.mjs", import.meta.url)), "the build that measures and tiers them");
});
