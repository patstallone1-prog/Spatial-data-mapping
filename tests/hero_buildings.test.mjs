// The hero buildings (docs/heroes.json, module 25d, docs/162-hero-buildings.md): the owner's Spawn
// landmarks stood on Kerbside's streets in place of the houses generated there.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { finishOf, isStain, FINISH_OF, NEAR_MOST, HOMES, touchedUp } from "../tools/spawn-kit/landmark.mjs";
import { LEAVES_MOST, ON_WALL_M, looker, panesOf, windowsOf, dressed, leafed, SASH } from "../tools/spawn-kit/panes.mjs";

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
      assert.ok(existsSync(path), f); assert.ok(statSync(path).size < 2.5e6, `${f} is too big to fetch on a street`);
      assert.equal(readFileSync(path).subarray(0, 4).toString(), "glTF");
    }
    assert.ok(h.triangles <= NEAR_MOST * 1.06 + LEAVES_MOST + 16000, `${h.id}: ${h.triangles} triangles`);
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
  assert.match(module("23"), /if \(entry\.way\.kind !== "hero" && entry\.way\.kind !== "party_gap"\) footprintById\.set/);
  const catalogue = JSON.parse(read("docs/object-catalogue.json")).surfaces;
  assert.equal(catalogue.prefix["hero:"], "building.exterior"); assert.equal(catalogue.exact["hero:glass"], "building.window");
});
test("every finish a model has is one the page lays, with a photograph the page has", () => {
  const src = module("25d"), kinds = module("02"), table = new Function(`${src.match(/const heroRelief = .*/)[0]}\nreturn ${src.match(/HERO_FINISHES = Object\.freeze\((\{[\s\S]*?\n\})\)/)[1]}`)();
  for (const h of HEROES.heroes) for (const f of h.finishes) assert.ok(table[f], `${h.id}: ${f}`);
  for (const [f] of FINISH_OF) assert.ok(table[f], f);
  for (const { near } of Object.values(table)) if (near) assert.match(kinds, new RegExp(`\\n    "?${near}"?: \\{ tile_m`));
  for (const { relief } of Object.values(table)) if (relief) assert.ok(kinds.includes(`"${relief.pattern}": { tile_m`), relief.pattern);
  // Glass is the page's own glass near, and the dark sheet it was far off; what is behind a pane throws no shadow of its own.
  assert.ok(table.glass.glass && !table.pane.glass && src.includes("if (f.glass) realGlass(material);"));
  for (const h of HEROES.heroes) assert.ok(!h.finishes.includes("glass") || h.finishes.includes("room"), `${h.id}: clear glass with nothing behind it`);
});
test("what that world washes over a wall is not drawn as a black patch", () => {
  assert.ok(isStain({ word: "clear", size: 6 })); assert.ok(!isStain({ word: "clear", size: 60 })); assert.ok(!isStain({ word: "glass", size: 6 }));
  assert.equal(finishOf("tuckbrick"), "brick"); assert.equal(finishOf("pantile"), "rooftile"); assert.equal(finishOf("slate"), "shingle"); assert.equal(finishOf("leaded"), "stained"); assert.equal(finishOf("no such stuff"), "plain");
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
  const own = new THREE.Box3().setFromObject(groups.mapped3d.children[0].children[0]);
  assert.ok(Math.abs(own.min.y - 12.5) < 1e-6, `floor at ${own.min.y}`);      // the ground at its front, z = 5
  assert.ok(Math.abs(house.min.y - 9.2) < 1e-4, `its walls end at ${house.min.y}`);   // and on down into the hill behind, 9.5 there
  assert.ok(beds.min.y < 8 && beds.max.y > 12, "the beds follow the ground");
  assert.equal(groups.mapped3d.children.length, 2, "the plain models are taken away");
});

test("the Unreal export lets the heroes' models in: a model it does not know never answers", () => {
  const src = readFileSync(new URL("../tools/unreal/export_tiles.mjs", import.meta.url), "utf8");
  const lets = new RegExp(src.match(/const ROOM_MODEL = \/(.*)\/;/)[1]);
  assert.ok(lets.test("file:///x/docs/city/models/heroes/sfoctagon.glb") && lets.test("/store/city/models/heroes/sfoctagon-far.glb"));
  assert.ok(!lets.test("file:///x/docs/city/models/cars/van.glb"));
});

// ---- glass, drapes and leaves (tools/spawn-kit/panes.mjs) ----
//: A box of triangles, its faces out; ``open``: the wall z = d left out, with a pane in it.
const box = (w, h, d) => { const v = [[0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0], [0, 0, d], [w, 0, d], [w, h, d], [0, h, d]], P = []; for (const q of [[1, 0, 3, 2], [0, 4, 7, 3], [5, 1, 2, 6], [3, 7, 6, 2], [0, 1, 5, 4]]) for (const k of [q[0], q[1], q[2], q[0], q[2], q[3]]) P.push(...v[k]); return Float32Array.from(P); };
const sheet = (x0, x1, y0, y1, z, out = 1) => { const c = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], P = [], N = [], C = []; for (const k of out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { P.push(...c[k]); N.push(0, 0, out); C.push(0.1, 0.1, 0.1); } return { P: Float32Array.from(P), N: Float32Array.from(N), C: Float32Array.from(C) }; };
const both = (...a) => ({ P: Float32Array.from(a.flatMap((b) => [...b.P])), N: Float32Array.from(a.flatMap((b) => [...b.N])), C: Float32Array.from(a.flatMap((b) => [...b.C])) });
test("a pane faces the street, whichever way it was drawn, and its sashes are one window", () => {
  const front = [[0, 6, 0, 1], [0, 6, 3, 4], [0, 1, 1, 3], [2, 4, 1, 3], [5, 6, 1, 3]].map(([a, b, c, d]) => sheet(a, b, c, d, 5).P), ray = looker([box(6, 4, 5), ...front]), glass = both(sheet(1, 2, 1, 2, 5), sheet(1, 2, 2.06, 3, 5), sheet(4, 5, 1, 3, 5, -1));
  const panes = panesOf(glass.P, glass.N, ray), windows = windowsOf(panes);
  assert.equal(panes.length, 3); assert.equal(windows.length, 2);
  for (const w of windows) { assert.ok(w.out[2] > 0.99, `out is ${w.out}`); assert.ok(Math.abs(w.free - 5) < 0.05, `${w.free} m free behind`); }
  assert.ok(Math.abs(windows.find((w) => w.w < 1.01 && w.h > 1.9 && w.tris.length === 4).h - 2) < 1e-4);
});
test("behind clear glass there is a recess and cloth, all of it inside; a pane on a wall stays a dark sheet", () => {
  const wall = sheet(0, 3, 0, 3, 4.99), by = { plaster: { P: box(12, 4, 5), N: new Float32Array(90 * 3), C: new Float32Array(90 * 3) }, wall, glass: both(...Array.from({ length: 6 }, (_, i) => sheet(4 + i * 1.3, 5 + i * 1.3, 1, 3, 5)), sheet(1, 2, 1, 2, 5)) };
  const n = touchedUp(by, true);
  assert.equal(n, 7); assert.equal(by.pane.P.length, 18, "the pane on the wall"); assert.equal(by.glass.P.length, 6 * 18);
  for (const f of ["room", "cloth"]) for (let i = 2; i < by[f].P.length; i += 3) assert.ok(by[f].P[i] < 5 - 0.003 && by[f].P[i] > 4.2, `${f} at ${by[f].P[i]}`);
  assert.ok(by.cloth.P.length > 0 && by.room.P.length === 6 * 10 * 9); assert.ok(ON_WALL_M < 0.05);
  // A warehouse has blinds in some windows and drapes in none.
  const w = windowsOf(panesOf(by.glass.P, by.glass.N, looker([box(12, 4, 5)]))); assert.ok(dressed(w, false).cloth.P.length <= 6 * 4 * 9);
  assert.ok(HOMES.test("sfoctagon") && !HOMES.test("sfmasonstores") && !HOMES.test("ghirardelli"));
});
test("a hedge has leaves of its own colour, standing out of it, and no more than its allowance", () => {
  const green = sheet(0, 10, 0, 2, 0); for (let i = 0; i < green.C.length; i += 3) green.C.set([0.05, 0.12, 0.03], i);
  const leaves = leafed(green, 5000), n = leaves.P.length / 9; assert.ok(n > 4000 && n <= 5000, `${n} triangles`);
  let out = 0, high = 0; for (let i = 2; i < leaves.P.length; i += 3) { if (leaves.P[i] > 0.01) out += 1; high = Math.max(high, leaves.P[i]); }
  assert.ok(out / (leaves.P.length / 3) > 0.5 && high < 0.3);
  const mean = [0, 1, 2].map((k) => leaves.C.filter((_, i) => i % 3 === k).reduce((a, b) => a + b, 0)); assert.ok(mean[1] > mean[0] && mean[0] > mean[2]);
});

test("grass may ask for a landmark's lawn before the landmarks' own part of the page has run", () => {
  const page = readFileSync(new URL("../src/smc/renderer/page/module/25d-hero-buildings.js", import.meta.url), "utf8");
  const lines = page.split("\n"), at = lines.findIndex((l) => l.startsWith("function heroLawnAt"));
  const body = lines.slice(at, lines.indexOf("}", at) + 1).join("\n"), made = lines.find((l) => /^(var|let|const) heroLawns/.test(l));
  assert.equal(new Function(`const early = heroLawnAt(1, 1); ${made}\n${body}\nreturn early;`)(), null);
});

test("a pier shed's windows are steel sash: bars up and across each pane, inside its outline, and no blinds", () => {
  // One pane 1.4 m by 3 m with a pointed head, facing +z.
  const P = [[0, 0], [1.4, 0], [1.4, 2.4], [0, 0], [1.4, 2.4], [0, 2.4], [0, 2.4], [1.4, 2.4], [0.7, 3]].flatMap(([x, y]) => [x, y, 0]), N = P.map((_, i) => (i % 3 === 2 ? 1 : 0));
  const by = { glass: { P: Float32Array.from(P), N: Float32Array.from(N), C: Float32Array.from(P.map(() => 0.1)) } };
  assert.equal(touchedUp(by, false, true), 1);
  assert.ok(by.paint.P.length / 9 >= 2 * 6, "two up at the least"); assert.ok(!by.cloth, "no blind in a shed");
  for (let i = 0; i < by.paint.P.length; i += 3) {
    const [x, y, z] = by.paint.P.slice(i, i + 3), top = 2.4 + 0.6 * (1 - Math.abs(x - 0.7) / 0.7);
    assert.ok(y >= -0.02 && y <= top + 0.04 && x >= -0.02 && x <= 1.42 && z >= -1e-6 && z <= SASH.proud_m + 1e-6, `${x} ${y} ${z}`);
  }
});

test("a pane drawn facing in still has its room behind it, not across the building", () => {
  // Two windows of a 20 m house, back to back; the second is drawn with its face turned inside.
  const sheet = (z, n) => ({ P: [-1, 1, z, 1, 1, z, 1, 3, z, -1, 1, z, 1, 3, z, -1, 3, z], N: Array.from({ length: 6 }, () => [0, 0, n]).flat() });
  const wall = (z) => [-9, 0, z, 9, 0, z, 9, 8, z, -9, 0, z, 9, 8, z, -9, 8, z], front = sheet(10, 1), back = sheet(-10, 1);
  const g = [...front.P, ...back.P], ray = looker([wall(7), wall(-7), [-30, 3.2, -9.99, 30, 3.2, -9.99, 30, 3.2, 9.99, -30, 3.2, -9.99, 30, 3.2, 9.99, -30, 3.2, 9.99]]);   // (and a roof)
  const windows = windowsOf(panesOf(g, [...front.N, ...back.N], ray));
  assert.equal(windows.length, 2);
  const { room } = dressed(windows, false);
  for (let i = 2; i < room.P.length; i += 3) assert.ok(Math.abs(room.P[i]) > 9 && Math.abs(room.P[i]) <= 10.001, `a room at ${room.P[i]} m`);
  for (const w of windows) assert.ok(Math.abs(w.out[2] * w.d - (w.tris[0] < 2 ? 10 : -10)) < 0.01, "the pane is where it was drawn");
});
test("a hero's wall that ends in the air goes on into the hill, in its own colour, and no other does", () => {
  const src = module("25d"), feet = new Function(`${src.match(/const HERO_FEET = [\s\S]*?\nconst HERO_FEET_OF = .*/)[0]}\n${lift(src, "heroFeet")}\nreturn heroFeet;`)();
  const wall = (x0, x1, y, top, z) => [x0, y, z, x1, y, z, x1, top, z, x0, y, z, x1, top, z, x0, top, z], red = (at) => at.map((_, i) => (i % 3 ? 0 : 1));
  const slope = (x) => 10 - x * 0.5;   // the hill falls to the east: 10 m at x = 0, 5 m at x = 10
  const at = [...wall(0, 10, 10, 14, 0), ...wall(0, 10, 13, 14, 5)];   // a wall from the floor, and a parapet up at 13 m
  const [made, ...rest] = feet([{ finish: "brick", at, tint: red(at) }, { finish: "glass", at: wall(0, 10, 10, 12, 8), tint: null }], 10, slope);
  assert.equal(rest.length, 0);
  const pts = Array.from({ length: made.at.length / 3 }, (_, i) => made.at.slice(i * 3, i * 3 + 3));
  assert.ok(pts.every((p) => p[2] === 0), "the parapet and the glass stay as they are");
  assert.ok(Math.abs(Math.min(...pts.map((p) => p[1])) - 4.7) < 1e-6 && Math.max(...pts.map((p) => p[1])) === 10);
  for (const [x, y] of pts) if (y < 10) assert.ok(y <= slope(x) - 0.29, `at ${x} it ends ${y}`);
  assert.deepEqual(made.tint.slice(0, 3), [1, 0, 0]);
  // Not where the model itself goes on below, nor where the ground is as high as the floor.
  assert.equal(feet([{ finish: "brick", at: [...wall(0, 10, 10, 14, 0), ...wall(0, 10, 4, 10, 0)], tint: null }], 10, slope).length, 0);
  assert.equal(feet([{ finish: "brick", at: wall(0, 10, 10, 14, 0), tint: null }], 10, () => 10).length, 0);
  // Of a model made for a whole hill, the trim of a roof a hand out from its wall is no foot; the wall's own foot is.
  const trim = [{ finish: "stone", at: wall(0, 10, 10, 10.3, 0.8), tint: null }, { finish: "brick", at: wall(0, 10, 7, 10, 0), tint: null }];
  assert.deepEqual(feet(trim, 10, slope).map((m) => m.finish), ["stone", "brick"]);
  assert.deepEqual(feet(trim, 10, slope, 2).map((m) => m.finish), ["brick"]);
});
test("the hill is let down under a hero, only down, and only on the grid it was reckoned for", () => {
  const settle = new Function(`${lift(module("00"), "settleHeroGround")}; return settleHeroGround;`)(), frame = { x0: 0, y0: 0, step_m: 2, cols: 3, rows: 2, nodata: -32768 };
  const terrain = () => ({ meta: { frame }, data: Int16Array.from([100, 200, 300, 400, -32768, 600]) }), places = { ground_frame: { x0: 0, y0: 0, step_m: 2, cols: 3, rows: 2 } };
  const t = terrain(); assert.equal(settle(t, places, [{ ground: [[1, 0, 50], [0, 1, 900], [1, 1, 5]] }, {}]), 1); assert.deepEqual([...t.data], [100, 50, 300, 400, -32768, 600]);
  const u = terrain(); assert.equal(settle(u, { ground_frame: { ...places.ground_frame, x0: 4 } }, [{ ground: [[1, 0, 50]] }]), 0); assert.equal(u.data[1], 200);
  assert.equal(settle(null, places, []), 0);
  const ground = JSON.parse(read("docs/sf-corridor-terrain.json")).frame;
  for (const k of ["x0", "y0", "step_m", "cols", "rows"]) assert.equal(HEROES.ground_frame[k], ground[k], k);
  assert.ok(HEROES.heroes.find((h) => h.id === "ghirardelli").ground.length > 300);   // (2,147 while it stood ten metres too low)
  // And what a landmark leaves open is made even, up or down, after the hill is let down.
  const v = terrain(); settle(v, places, [{ ground: [[1, 0, 50]], even: [[1, 0, 70], [2, 0, 320], [1, 1, 9]] }]); assert.deepEqual([...v.data], [100, 70, 320, 400, -32768, 600]);
  for (const h of HEROES.heroes) if (!h.drape) assert.ok(Number.isFinite(h.floor_y), h.id);
  // (One on several levels stands at a height told for it, not at its front point's street.)
  for (const h of HEROES.heroes) if (h.terraced) assert.ok(Number.isFinite(h.level_y) && h.floor_y === h.level_y, h.id);
});

test("the ground round a landmark: spikes in its yard and lumps outside go, a slope and a street stay", { skip: !existsSync(new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url)) && "the exporter's modules are not here (tools/unreal: npm ci)" }, async () => {
  const { evenGround } = await import("../tools/spawn-kit/hero_ground.mjs");
  const f = { x0: 0, y0: 0, step_m: 2, cols: 40, rows: 40, base_m: 0, nodata: -32768 }, slope = (c) => c * 0.2;
  const bumps = new Map([["20,11", 0.5], ["20,20", 6]]);   // (a lump outside; the old hill in the yard)
  const node = (c, r) => (c < 0 || r < 0 || c >= f.cols || r >= f.rows ? NaN : slope(c) + (bumps.get(`${c},${r}`) || 0));
  const at = (x, z, get = node) => { const c = x / 2, r = -z / 2, i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j; return (get(i, j) * (1 - u) + get(i + 1, j) * u) * (1 - v) + (get(i, j + 1) * (1 - u) + get(i + 1, j + 1) * u) * v; };
  // A floor 24 m square, at 6 m, with a hole in it.
  const top = new Map(); for (let i = 56; i <= 104; i += 1) for (let j = -104; j <= -56; j += 1) if (Math.hypot(i - 80, j + 80) > 3) top.set(`${i},${j}`, 6);
  const ring = [[[28, -28], [52, -28], [52, -52], [28, -52]]], out = new Map(evenGround({ f, node, at }, top, ring, node).map(([c, r, cm]) => [`${c},${r}`, cm / 100]));
  assert.ok(out.get("20,20") <= 6 - 0.1, "the spike is under the floor");
  const lump = out.get("20,12") ?? node(20, 12); assert.ok(Math.abs(lump - slope(20)) < 0.15, "beside the lump, the slope");
  assert.ok(Math.abs((out.get("20,11") ?? 99) - slope(20)) < 0.25, `the lump goes down: ${out.get("20,11")}`);
  assert.ok([...out].filter(([k]) => { const [c, r] = k.split(",").map(Number); return Math.hypot(c - 20, r - 11) > 6 && Math.hypot(c - 20, r - 20) > 9; }).length === 0, "a plain slope is left alone");
  assert.equal(evenGround({ f, node, at }, top, ring, node, () => true).length === 0 || !evenGround({ f, node, at }, top, ring, node, () => true).some(([c, r]) => c === 20 && r === 11), true, "a street keeps its ground");
});

test("a terraced landmark: what its model leaves open is paved level by level, never over the floors beside it, and the city's paths and walls are not laid there", async () => {
  const takeHeroPlaces = new Function(`${lift(module("00"), "takeHeroPlaces")}; return takeHeroPlaces;`)();
  const ring = [[1, 1], [3, 1], [3, 3], [1, 3]], places = { schema: "kerbside.heroes/1", heroes: [{ id: "a", at: [2, 2], replaces: [], rings: [ring], terraced: true }] };
  const data = { bbox: { west: 0, east: 10, south: 0, north: 10 }, ways: [{ kind: "wall", points: [[1.5, 1.5], [2, 2]] }, { kind: "path", points: [[2, 2], [2.5, 2]] }, { kind: "wall", points: [[5, 5], [6, 6]] }, { kind: "street", points: [[2, 2], [2.5, 2]] }] };
  takeHeroPlaces(data, places); assert.deepEqual(data.ways.map((w) => w.kind), ["wall", "street"]); assert.ok(data.heroOwns([[2, 2], [2, 2.5], [9, 9]]));
  // As kept in docs/heroes.json: Ghirardelli Square's.
  const g = HEROES.heroes.find((h) => h.id === "ghirardelli"), paved = g.fill.pave.reduce((t, [, , w, d]) => t + w * d, 0) * g.fill.cell ** 2;
  assert.ok(paved > 1000 && paved < 2500, `${Math.round(paved)} m2`);
  const cells = new Map(); for (const [i, j, w, d, cm] of g.fill.pave) for (let u = 0; u < w; u += 1) for (let v = 0; v < d; v += 1) { const k = `${i + u},${j + v}`; assert.ok(!cells.has(k), "paved once"); cells.set(k, cm); }
  assert.ok(new Set(cells.values()).size < 12, "a few levels"); assert.ok(g.fill.walls.every(([, , long, , top, foot]) => long > 0 && (foot === null || foot < top)));
  const heroFill = new Function(`const HERO_FILL_INTO = 0.4; ${lift(module("25d"), "heroFill")}; return heroFill;`)();
  const [part] = heroFill({ cell: 0.5, looks: [["brick", 1, 0, 0]], pave: [[0, 0, 4, 2, 150, 0]], walls: [[0, 0, 4, 0, 150, null, 0]] }, 10, () => 9);
  const ys = part.at.filter((_, n) => n % 3 === 1); assert.equal(part.at.length, 4 * 9); assert.equal(Math.max(...ys), 11.5); assert.equal(Math.min(...ys), 8.6); assert.equal(part.tint.length, part.at.length);
});

test("a garage given the height of the tower on it is its podium; one that stands alone keeps its own", () => {
  const settle = new Function(`const PODIUM_M = 7, PODIUM_FROM_M = 30; ${lift(module("00"), "settlePodiums")}; return settlePodiums;`)();
  const at = (x) => [[x, 37], [x + 0.0002, 37], [x + 0.0002, 37.0002]], b = (height_m, building, x) => ({ kind: "building", height_m, tags: { building }, points: at(x) });
  const data = { ways: [b(54.9, "residential", -122), b(54.9, "parking", -122), b(54.9, "parking", -122.1), b(26, "parking", -122)] };
  assert.equal(settle(data), 1); assert.deepEqual(data.ways.map((w) => w.height_m), [54.9, 7, 54.9, 26]);
});
