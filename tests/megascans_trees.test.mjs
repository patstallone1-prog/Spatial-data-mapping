// The Megascans street trees (docs/megascans-trees.mjs): which Quixel tree and which form a surveyed
// tree is drawn as, the label it keeps, and how the page takes them.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { KITS, KIT_OF_GENUS, MEGASCANS_TREES, THIN, UNIT_HEIGHT, crownLit, drawnHeight, formFor, kindFor, kitFor, labelOf, open, ownNumber, partsOf, tintOf } from "../docs/megascans-trees.mjs";
import { floatCopy, streetTreeFor } from "../docs/street-trees.mjs";
import { SIZES } from "../tools/quixel_trees/pack.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const tree = (species, more = {}) => ({ id: "7", p: [-122.43, 37.8], species, v: "street", d: 10, plot: [1.2, 0.9], ...more });
const forms = { "a-natural": { height_m: 5, width_m: 4 }, "a-slim": { height_m: 5, width_m: 2 }, "b-natural": { height_m: 14, width_m: 9 }, "b-slim": { height_m: 14, width_m: 4.5 } };
const set = { index: { kits: Object.fromEntries(KITS.map((k) => [k, { quixel: `Quixel ${k}`, quixel_species: `${k} sp.`, forms }])) } };

test("each species is drawn as the closest Quixel has: its own, its genus or family, then its leaf", () => {
  const as = (species, more) => kitFor(tree(species, more)).kit;
  assert.equal(as("Prunus x yedoensis :: Yoshino Cherry"), "cherry");
  assert.equal(as("Eriobotrya deflexa :: Bronze Loquat"), "loquat");
  assert.equal(as("Acer palmatum :: Japanese Maple"), "maple");
  assert.equal(as("Quercus agrifolia :: Coast Live Oak"), "oak");
  assert.equal(as("Betula pendula :: European White Birch"), "birch");
  assert.equal(as("Pinus radiata :: Monterey Pine"), "pine");
  assert.equal(as("Maytenus boaria :: Mayten"), "spindle");
  assert.equal(as("Platanus x hispanica :: Sycamore, London Plane"), "maple");
  assert.equal(as("Olea europaea :: Olive Tree"), "willow");
  assert.equal(as("Washingtonia robusta :: Mexican Fan Palm", { v: "palm" }), "palmfan");
  assert.equal(as("Phoenix canariensis :: Canary Island Date Palm", { v: "palm" }), "palmfeather");
  assert.equal(as("Cordyline australis :: Dracena Palm", { v: "palm" }), "cabbage");
  // A purple-leaf plum keeps its purple.
  const [r, g] = kitFor(tree("Prunus cerasifera :: Cherry Plum")).tint;
  assert.ok(r > g * 2);
  // One of no recorded species is a street tree all the same, and always the same one.
  assert.ok(KITS.includes(as("Tree(s) ::")));
  assert.equal(as("Tree(s) ::"), as("Tree(s) ::"));
  assert.equal(as(":: To Be Determine", { v: "palm" }), "palmfan");
});

test("no genus is in two kits, and nearly every surveyed tree's genus is in one", () => {
  const all = read("docs/megascans-trees.mjs").match(/^  \["\w+", \[.*\], ".*", "(.*)"\],$/gm).flatMap((l) => l.match(/"([^"]*)"\],$/)[1].split(" "));
  assert.equal(new Set(all).size, all.length);
  assert.equal(KIT_OF_GENUS.size, all.length);
  const dir = new URL("../docs/sf-tree-survey/", import.meta.url);
  let known = 0, total = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json") && x !== "manifest.json"))
    for (const t of JSON.parse(readFileSync(new URL(f, dir)))) { total += 1; known += KIT_OF_GENUS.has(String(t.species || "").split(" ::")[0].trim().split(/\s+/)[0]); }
  assert.ok(total > 100000 && known / total > 0.95, `${known} of ${total}`);
});

test("the form nearest its height, scaled to stand exactly as tall", () => {
  const small = formFor(tree("Olea europaea", { h: 5.2 }), forms), tall = formFor(tree("Olea europaea", { h: 13 }), forms);
  assert.equal(small.form, "a-natural");
  assert.equal(tall.form, "b-natural");
  assert.ok(Math.abs(small.scale * 5 - 5.2) < 1e-9 && Math.abs(tall.scale * 14 - 13) < 1e-9);
  // With no measured height, as module 17's treeScale sizes it, by the trunk.
  assert.ok(Math.abs(drawnHeight({ d: 10 }) - UNIT_HEIGHT * 3.4) < 1e-9);
  assert.equal(drawnHeight({ d: 200 }), UNIT_HEIGHT * 7.4);
});

test("the slim crown: on a narrow sidewalk, beside a house, by measurement, by nature", () => {
  const as = (more, place) => formFor(tree("Ficus microcarpa", { h: 5, ...more }), forms, place);
  assert.deepEqual([as({ plot: [THIN.opening_m, 1] }).form, as({ plot: [0.6, 1] }).why], ["a-slim", "narrow sidewalk"]);
  assert.equal(as({ walk_m: 2 }).form, "a-slim");
  assert.equal(as({}, { clear: (r) => r < 1.5 }).why, "a house beside it");
  assert.equal(as({}, { clear: (r) => r < 2.5 }).form, "a-natural");
  assert.equal(as({ crown_m: 1.8 }).form, "a-slim");
  assert.equal(as({ crown_m: 4.4 }).form, "a-natural");
  assert.equal(formFor(tree("Juniperus chinensis", { h: 5 }), forms, kitFor(tree("Juniperus chinensis"))).form, "a-slim");
});

test("neighbours of a kind are not all one tree, and each stays the same tree", () => {
  const near = { ...forms, "c-natural": { height_m: 5.5, width_m: 3 }, "c-slim": { height_m: 5.5, width_m: 2 } };
  const seen = new Set(Array.from({ length: 40 }, (_, i) => formFor(tree("Ficus", { id: String(i), h: 5.2 }), near).form));
  assert.deepEqual([...seen].sort(), ["a-natural", "c-natural"]);
  assert.equal(ownNumber(tree("x")), ownNumber(tree("y")));
  assert.notDeepEqual(tintOf(tree("Ficus", { id: "1" })), tintOf(tree("Ficus", { id: "2" })));
});

test("a drawn tree keeps its real species beside the Quixel tree and form", () => {
  const t = tree("Ficus microcarpa nitida 'Green Gem' :: Indian Laurel Fig Tree 'Green Gem'", { h: 5 }), kind = kindFor(t, set);
  assert.equal(kind, "quixel:beech:a-natural");
  assert.deepEqual(partsOf(kind), { kit: "beech", form: "a-natural" });
  const label = labelOf(t, kind, set);
  assert.equal(label.species, "Ficus microcarpa nitida 'Green Gem'");
  assert.equal(label.common, "Indian Laurel Fig Tree 'Green Gem'");
  assert.equal(label.quixel, "Quixel beech");
  assert.equal(label.form, "a-natural");
  assert.equal(label.height_from, "measured");
  assert.equal(kindFor(t, { index: { kits: {} } }), null);
});

test("where the store has none the page is told so, and the plainer trees are still there", async () => {
  const asked = [];
  const got = await open(THREE, { base: "https://example.test/store/", loader: null, floatCopy, fetcher: async (u) => { asked.push(u); return { ok: false }; } });
  assert.equal(got, null);
  assert.deepEqual(asked, [`https://example.test/store/${MEGASCANS_TREES}/trees.json`]);
  assert.match(MEGASCANS_TREES, /^trees\/[0-9a-f]{12}$/);
  assert.equal(streetTreeFor(tree("Olea europaea :: Olive Tree")).model, "gnarled");
});

test("shapes come a unit tree tall, the near ones when their kit's file has come", async () => {
  const gltf = (names) => { const scene = new THREE.Group(); for (const n of names) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 5, 1).translate(0, 2.5, 0)); m.name = n; scene.add(m); } return { scene }; };
  const files = { "far.glb": gltf(["willow__a-natural__bark", "willow__a-natural__leaves"]), "willow.glb": gltf(["a-natural__bark", "a-natural__leaves"]) };
  const loader = { loadAsync: async (u) => files[u.split("/").pop()] };
  const got = await open(THREE, { base: "https://two.test/store/", loader, floatCopy, fetcher: async () => ({ ok: true, json: async () => set.index }) });
  const far = got.far("quixel:willow:a-natural");
  assert.ok(Math.abs(far.bark.boundingBox.max.y - UNIT_HEIGHT) < 1e-6);
  assert.equal(got.near("quixel:willow:a-natural"), null);
  await new Promise((done) => setTimeout(done, 5));
  const near = got.near("quixel:willow:a-natural");
  assert.ok(near.leaves.isBufferGeometry);
  assert.equal(got.near("quixel:willow:a-natural").leaves, near.leaves);
});

test("a leaf card is lit as its crown from either side", () => {
  const m = crownLit(THREE, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }));
  const shader = { fragmentShader: "#include <normal_fragment_begin>", vertexShader: "" };
  m.onBeforeCompile(shader, null);
  assert.ok(shader.fragmentShader.includes("vec3 normal = normalize( vNormal )"));
  assert.ok(!/normal\s*\*=\s*faceDirection/.test(shader.fragmentShader));
  assert.match(m.customProgramCacheKey(), /crown-lit-2$/);
});

test("the page: Megascans first, the plainer trees where the store has none, not in the headset", () => {
  const M17 = read("src/smc/renderer/page/module/17-trees-a-trunk-limbs-and.js"), M18 = read("src/smc/renderer/page/module/18-inside-the-parks-playgrounds-dog.js");
  assert.match(M17, /const megascansReady = HEADSET \|\| !vegetationLibrary/);
  assert.match(M17, /if \(await megascansReady\) return null;\n  const lib = await import\(sharedAsset\("street-trees\.mjs"\)\);/);
  // The one shape is every tree's: letting a tree go lets only its place go.
  assert.match(M17, /if \(o\.isInstancedMesh\) o\.dispose\(\); else if \(o\.isMesh\) o\.geometry\.dispose\(\);/);
  assert.match(M18, /quixelTrees\.lib\.kindFor\(tree, quixelTrees\.set, \{ clear:/);
  assert.match(M18, /window\.kerbsideTreeLabels = /);
  // The Unreal exporter reads the live store with no way to decode the pictures: it is told not to.
  assert.match(read("tools/unreal/export_tiles.mjs"), /^globalThis\.__kerbsideMegascansTrees = false;$/m);
  assert.match(M17, /globalThis\.__kerbsideMegascansTrees === false \? Promise\.resolve\(null\)/);
  // (The house map is made before the trees are given their forms.)
  assert.ok(M18.indexOf("const wallMask =") < M18.indexOf("quixelTrees.lib.kindFor("));
});

test("nothing cut from the scans is in this public repository; the tools name every source", () => {
  assert.ok(!existsSync(new URL("../docs/trees", import.meta.url)) && !existsSync(new URL("../docs/store", import.meta.url)));
  assert.ok(readdirSync(new URL("../tools/quixel_trees/", import.meta.url)).every((f) => /\.(py|mjs|js|json)$/.test(f) || f === "__pycache__"));
  const sources = JSON.parse(read("tools/quixel_trees/sources.json"));
  assert.deepEqual(Object.keys(sources).sort(), [...KITS].sort());
  for (const [k, s] of Object.entries(sources)) assert.ok(s.tree && s.species && (s.id || s.scan), k);
  assert.ok(SIZES.leaf === 1024 && SIZES.bark <= 512);
});
