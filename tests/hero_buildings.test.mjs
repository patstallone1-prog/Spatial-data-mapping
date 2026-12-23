// The hero buildings (docs/heroes.json, module 25d, docs/162-hero-buildings.md): the owner's Spawn
// landmarks stood on Kerbside's streets in place of the houses generated there.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { finishOf, isStain, FINISH_OF, NEAR_MOST } from "../tools/spawn-kit/landmark.mjs";

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), read = (p) => readFileSync(at(p), "utf8");
const HEROES = JSON.parse(read("docs/heroes.json")), MODULES = "src/smc/renderer/page/module/";
const module = (n) => read(MODULES + readdirSync(at(MODULES)).find((f) => f.startsWith(`${n}-`)));
const lift = (text, name) => { const i = text.indexOf(`function ${name}(`); let d = 0, j = text.indexOf("{", text.indexOf(")", i)); for (; j < text.length; j += 1) { if (text[j] === "{") d += 1; else if (text[j] === "}" && !--d) break; } return text.slice(i, j + 1); };

test("every hero has its two models, no bigger than they should be, and says whose they are", () => {
  assert.equal(HEROES.schema, "kerbside.heroes/1");
  assert.equal(HEROES.license, "owner's content");
  assert.ok(HEROES.heroes.length >= 20, `${HEROES.heroes.length} heroes`);
  for (const h of HEROES.heroes) {
    for (const f of [`${h.id}.glb`, `${h.id}-far.glb`]) {
      const path = at(`docs/city/models/heroes/${f}`);
      assert.ok(existsSync(path), f); assert.ok(statSync(path).size < 2.2e6, `${f} is too big to fetch on a street`);
      assert.equal(readFileSync(path).subarray(0, 4).toString(), "glTF");
    }
    assert.ok(h.triangles <= NEAR_MOST * 1.06, `${h.id}: ${h.triangles} triangles`);
    assert.ok(Math.hypot(...h.move) <= 4, `${h.id} moved ${h.move}`);
  }
});
//: Built against each other: the bathhouse's end stands into its own west terrace.
const TOUCHING = new Set(["sfmaritime sfterracewest", "sfterracewest sfmaritime"]);
test("two heroes never take one house, and no two heroes' outlines overlap", () => {
  const seen = new Map();
  for (const h of HEROES.heroes) for (const id of h.replaces) { assert.ok(!seen.has(id), `${id}: ${h.id} and ${seen.get(id)}`); seen.set(id, h.id); }
  const inside = ([x, y], ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i][1] > y !== ring[j][1] > y && x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c; return c; };
  for (const a of HEROES.heroes) for (const b of HEROES.heroes) if (a !== b && !TOUCHING.has(`${a.id} ${b.id}`)) for (const r of a.rings) for (const q of b.rings) for (const p of r) assert.ok(!inside(p, q), `${a.id} stands in ${b.id}`);
});
test("a hero takes the houses and the private drive it stands on out of the page's world, and only there", () => {
  const takeHeroPlaces = new Function(`${lift(module("00"), "takeHeroPlaces")}; return takeHeroPlaces;`)();
  const places = { schema: "kerbside.heroes/1", heroes: [{ id: "a", at: [1, 1], replaces: ["7", "8"], drives: ["9"], rings: [] }, { id: "far", at: [50, 50], replaces: ["70"], rings: [] }, { id: "steps", at: [2, 2], replaces: [], rings: [] }, { id: "elsewhere", at: [60, 60], replaces: [], rings: [] }] };
  const data = { bbox: { west: 0, east: 10, south: 0, north: 10 }, ways: [{ kind: "building", osm_id: 7 }, { kind: "building", osm_id: 6 }, { kind: "street", osm_id: 7 }, { kind: "street", osm_id: 9 }] };
  assert.deepEqual(takeHeroPlaces(data, places).map((h) => h.id), ["a", "steps"]);
  assert.deepEqual(data.ways, [{ kind: "building", osm_id: 6 }, { kind: "street", osm_id: 7 }]);
  assert.deepEqual(takeHeroPlaces(data, null), []);
});
test("a hero is solid, and no house: no door, garage or room is ever made for it", () => {
  assert.match(module("08"), /kind: "hero", osm_id: `hero:\$\{h\.id\}:\$\{i\}`/);
  assert.match(module("23"), /if \(entry\.way\.kind !== "hero"\) footprintById\.set/);
  const catalogue = JSON.parse(read("docs/object-catalogue.json")).surfaces;
  assert.equal(catalogue.prefix["hero:"], "building.exterior"); assert.equal(catalogue.exact["hero:glass"], "building.window");
});
test("every finish a model has is one the page lays, with a photograph the page has", () => {
  const src = module("25d"), kinds = module("02"), table = new Function(`return ${src.match(/HERO_FINISHES = Object\.freeze\((\{[\s\S]*?\n\})\)/)[1]}`)();
  for (const h of HEROES.heroes) for (const f of h.finishes) assert.ok(table[f], `${h.id}: ${f}`);
  for (const [f] of FINISH_OF) assert.ok(table[f], f);
  for (const { near } of Object.values(table)) if (near) assert.match(kinds, new RegExp(`\\n    "?${near}"?: \\{ tile_m`));
});
test("what that world washes over a wall is not drawn as a black patch", () => {
  assert.ok(isStain({ word: "clear", size: 6 })); assert.ok(!isStain({ word: "clear", size: 60 })); assert.ok(!isStain({ word: "glass", size: 6 }));
  assert.equal(finishOf("tuckbrick"), "brick"); assert.equal(finishOf("pantile"), "clay"); assert.equal(finishOf("no such stuff"), "plain");
});
test("a hero stands turned as its row says, on the ground before its front; Lombard's beds lie on the hill, off the road", async () => {
  const require = createRequire(at("tools/unreal/node_modules/x.js"));
  let THREE; try { THREE = require("three"); } catch { return; }      // (no three on this machine: the page's own export looks)
  const src = module("25d"), box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 10).translate(0, 1, 0), new THREE.MeshStandardMaterial({ name: "hero:brick" })), scene = new THREE.Group(); scene.add(box);
  const heroes = [{ id: "h", at: [0, 0], front: [0, -5], level_y: null, turn: 90, rings: [[[-1, -1], [1, -1], [1, 1], [-1, 1]]], replaces: [] }, { id: "lombard", at: [100, 0], front: [100, 0], level_y: null, turn: 0, rings: [], replaces: [], drape: true }];
  const groups = { mapped3d: new THREE.Group() }, camera = new THREE.Object3D(), window = {};
  new Function("THREE", "HERO_BUILDINGS", "groups", "camera", "window", "xy", "groundLiftAt", "insideCarriageway", "streetModelFile", "setInterval", src)(
    THREE, heroes, groups, camera, window, (lon, lat) => [lon, lat], (x, z) => 10 + z * 0.5, (x, z) => z > 4, async () => ({ scene }), () => 0);
  const stats = await window.kerbsideHeroes.showAll();
  assert.equal(stats.standing, 2); assert.equal(stats.near, 2); assert.ok(stats.draped_off_road > 0);
  groups.mapped3d.updateMatrixWorld(true);
  const [house, beds] = groups.mapped3d.children.map((g) => new THREE.Box3().setFromObject(g));
  // Turned 90, its front (+z) looks west: ten metres long east to west, two north to south.
  assert.ok(Math.abs(house.max.x - 5) < 1e-6 && Math.abs(house.max.z - 1) < 1e-6);
  assert.ok(Math.abs(house.min.y - 12.5) < 1e-6, `floor at ${house.min.y}`);      // the ground at its front, z = 5
  assert.ok(beds.min.y < 8 && beds.max.y > 12, "the beds follow the ground");
  assert.equal(groups.mapped3d.children.length, 2, "the plain models are taken away");
});

test("the Unreal export lets the heroes' models in: a model it does not know never answers", () => {
  const src = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8");
  const lets = new RegExp(src.match(/const ROOM_MODEL = \/(.*)\/;/)[1]);
  assert.ok(lets.test("file:///x/docs/city/models/heroes/sfoctagon.glb") && lets.test("/store/city/models/heroes/sfoctagon-far.glb"));
  assert.ok(!lets.test("file:///x/docs/city/models/cars/van.glb"));
});
