// The 12-01 frame-hitch pass (docs/93): answers that do not change are kept, the crowd's pass
// stops for the frame after a first plan, the profile card's face is read without waiting on the
// GPU, and the far city's roofs face up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { City } from "../docs/city/fleet.mjs";
import { Streets } from "../docs/city/people.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

function grid(n = 4, step = 100) {
  const ways = [];
  for (let i = 0; i <= n; i += 1) {
    const along = Array.from({ length: n + 1 }, (_, j) => j * step);
    ways.push({ kind: "street", pts: along.map((v) => [i * step, v]), lanes: 2, oneway: 0, id: `v${i}`, name: `${i} Avenue` });
    ways.push({ kind: "street", pts: along.map((v) => [v, i * step]), lanes: 2, oneway: 0, id: `h${i}`, name: `${i} Street` });
  }
  return new Streets(ways);
}

test("the nearest corner is kept, and is the same answer as worked out afresh", () => {
  const s = grid();
  for (const [x, z] of [[12, 7], [151, 260], [399, 1], [-30, 50]]) {
    for (const mode of ["walk", "drive", "kerb"]) assert.equal(s.nearest(x, z, mode, 200), s.nearestFresh(x, z, mode, 200));
  }
  assert.ok(s._nearest.size > 0, "answers kept");
  let asked = 0;
  const fresh = s.nearestFresh.bind(s);
  s.nearestFresh = (...a) => { asked += 1; return fresh(...a); };
  s.nearest(12, 7, "walk", 200); s.nearest(12, 7, "walk", 200);
  assert.equal(asked, 0, "a kept answer is not worked out again");
  s.reach = new Set(s.reach);   // a new drivable network: everything asked again
  s.nearest(12, 7, "walk", 200);
  assert.equal(asked, 1);
});

test("the kerb at a point is asked of the page once, and 'no kerb' again after a while", () => {
  let asks = 0, answer = null;
  const kerbside = { kerbAt: () => { asks += 1; return answer; } };
  const city = { kerbside };
  const near = (x) => City.prototype.kerbNear.call(city, x, 5, 1, 0);
  assert.equal(near(1), null); assert.equal(near(1), null);
  assert.equal(asks, 1, "'no kerb' is kept for a while");
  answer = { x: 1, z: 6, nx: 0, nz: 1, ax: 1, az: 0 };
  const kept = city._kerbMemo.get("1,5,1,0"); kept.at -= 60_000;   // ... and asked again after it
  assert.deepEqual(near(1), answer); assert.deepEqual(near(1), answer);
  assert.equal(asks, 2, "a kerb found is kept");
  city.kerbside = { kerbAt: () => { asks += 1; return null; } };   // a new world: asked again
  assert.equal(near(1), null);
  assert.equal(asks, 3);
});

test("a kerb asked for along a street is kept under the street and the distance along it", () => {
  let asks = 0;
  const city = { kerbside: { kerbAt: (x, z) => { asks += 1; return { x, z: z + 1, nx: 0, nz: 1, ax: 1, az: 0 }; } } };
  const edge = { to: 2 }, other = { to: 3 };
  const near = (e, along) => City.prototype.kerbNear.call(city, along, 5, 1, 0, e, along);
  assert.deepEqual(near(edge, 12), { x: 12, z: 6, nx: 0, nz: 1, ax: 1, az: 0 });
  near(edge, 12); near(edge, 12);
  assert.equal(asks, 1);
  near(edge, 14); near(other, 12);
  assert.equal(asks, 3, "another point, another street: asked");
  assert.equal(city._kerbMemo.size, 0, "nothing written out as text");
});

test("a parked car's spot clashes with the next car's only along the same kerb", () => {
  const city = { taken: new Map() };
  City.prototype.take.call(city, 100.5, -40.2, 1, 0, 2.3);
  const clashes = (x, z) => City.prototype.clashes.call(city, x, z, 1, 0, 2.3);
  assert.equal(clashes(103, -40.2), true, "a car's length on");
  assert.equal(clashes(110, -40.2), false, "a car's length and the gap on");
  assert.equal(clashes(100.5, -36), false, "across the street");
  assert.equal(clashes(-100.5, 40.2), false, "the other side of the origin");
  for (const k of city.taken.keys()) assert.equal(typeof k, "number");
});

test("the crowd's pass gives the frame back straight after a first plan", () => {
  const src = read("../docs/city/fleet.mjs");
  const scan = src.slice(src.indexOf("  scanMore(budget"), src.indexOf("const plan = this.planOf(p, t), seg"));
  assert.match(scan, /this\.plans\.size !== planned/);
  assert.match(scan, /planned = this\.plans\.size;\s*$/);
});

test("the profile card's face is read after the GPU has drawn it, not by waiting for it", () => {
  const page = read("../src/smc/renderer/page/module/30-the-living-city.js");
  const later = page.slice(page.indexOf("function readTargetLater"), page.indexOf("function cityPortrait"));
  assert.match(later, /PIXEL_PACK_BUFFER/); assert.match(later, /fenceSync/); assert.match(later, /clientWaitSync\(fence, 0, 0\)/);
  assert.match(page, /portrait: \(size = 96, done = null\) => cityPortrait\(size, done\)/);
  const view = read("../docs/city/view.mjs");
  assert.match(view, /ctx\.portrait\(96, \(url\) => \{ if \(url\) face = url; \}\)/);
});

test("a far building's roof faces up whichever way its ring runs, and its normals are its faces'", () => {
  const js = read("../src/smc/renderer/page/module/04-the-bay-s-bridges-built.js");
  const src = js.slice(js.indexOf("function tileBuildings("), js.indexOf("function natureTileStations("));
  const tileBuildings = new Function("THREE", "TILE_GROUND_Y", "TILE_ARCHETYPES", "earthDrop", "tileInventedColour", "NATURE",
    `${src}; return tileBuildings;`)(THREE, 7, ["residential"], () => 2, () => new THREE.Color(0.5, 0.5, 0.5), undefined);
  const f = { x0: 0, y0: 0, sx: 0.01, sy: 0.01 };
  const rings = [[0, 0, 1000, 0, 1000, 1000, 0, 1000], [0, 0, 0, 1000, 1000, 1000, 1000, 0],
    [0, 0, 1500, 200, 900, 1300, 300, 900, -200, 500], [0, 0, -200, 500, 300, 900, 900, 1300, 1500, 200]];
  for (const ring of rings) {
    const [mesh] = tileBuildings([[1000, 0x998877, 0, ...ring, ring[0], ring[1]]], f, () => 0, () => 0, new THREE.MeshBasicMaterial());
    const written = mesh.geometry.attributes.normal.array.slice();
    mesh.geometry.deleteAttribute("normal"); mesh.geometry.computeVertexNormals();
    const worked = mesh.geometry.attributes.normal.array;
    for (let i = 0; i < worked.length; i += 1) assert.ok(Math.abs(worked[i] - written[i]) < 1e-6, `normal ${i} of ring ${ring}`);
    const ys = mesh.geometry.attributes.position.array.filter((_, i) => i % 3 === 1), top = Math.max(...ys);
    for (let v = 0; v < ys.length; v += 1) if (ys[v] === top && worked[v * 3 + 1] !== 0) assert.ok(worked[v * 3 + 1] > 0.99, `roof of ring ${ring} faces up`);
  }
});

test("a far lawn's and road's normals are the library's, worked out in one pass", () => {
  const js = read("../src/smc/renderer/page/module/04-the-bay-s-bridges-built.js");
  const src = js.slice(js.indexOf("function tileNormals("), js.indexOf("//: ``until``: stop after the ring"));
  const tileNormals = new Function("THREE", `${src}; return tileNormals;`)(THREE);
  const g = new THREE.BufferGeometry(), pos = [], index = [];
  for (let i = 0; i < 9; i += 1) for (let j = 0; j < 9; j += 1) pos.push(i * 3, Math.sin(i) * Math.cos(j * 0.7) * 2, j * 3);
  for (let i = 0; i < 8; i += 1) for (let j = 0; j < 8; j += 1) { const a = i * 9 + j; index.push(a, a + 1, a + 9, a + 1, a + 10, a + 9); }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index);
  tileNormals(g);
  const mine = g.attributes.normal.array.slice();
  g.deleteAttribute("normal"); g.computeVertexNormals();
  const theirs = g.attributes.normal.array;
  for (let i = 0; i < theirs.length; i += 1) assert.ok(Math.abs(theirs[i] - mine[i]) < 1e-5, `normal ${i}`);
  const lawns = js.slice(js.indexOf("function tileLawns("), js.indexOf("function tileRoads("));
  const roads = js.slice(js.indexOf("function tileRoads("), js.indexOf("function tileCrossings("));
  for (const body of [lawns, roads]) { assert.match(body, /tileNormals\(geometry\)/); assert.doesNotMatch(body, /computeVertexNormals/); }
});

test("a room coming in has its shaders built before it is drawn, and your face is drawn alone", () => {
  const shells = read("../src/smc/renderer/page/module/25-one-physical-visual-shell-shared.js");
  assert.match(shells, /interiorGroup\.userData\.compileGate = true;\nroot\.add\(interiorGroup\)/);
  const page = read("../src/smc/renderer/page/module/30-the-living-city.js");
  const portrait = page.slice(page.indexOf("function cityPortrait"), page.indexOf("function cityPhoto"));
  assert.match(portrait, /portraitCamera\.layers\.set\(PORTRAIT_LAYER\)/);
  assert.match(portrait, /portraitLayer\(false\)/);
});

test("a gated room's pictures go up so many bytes a frame before it is drawn", () => {
  const js = read("../src/smc/renderer/page/module/27-detail-by-zoom-the-city.js");
  const src = js.slice(js.indexOf("var COMPILE_GATE_TEXTURE_BYTES"), js.indexOf("function compileGateMaterial("));
  const props = new Map(), sent = [];
  const renderer = { properties: { get: (t) => { if (!props.has(t)) props.set(t, {}); return props.get(t); } },
    initTexture: (t) => { sent.push(t.name); props.get(t).__version = t.version; } };
  const upload = new Function("renderer", `${src}; return { upload: compileGateUpload, BYTES: COMPILE_GATE_TEXTURE_BYTES };`)(renderer);
  const tex = (name, side, version = 1) => ({ name, isTexture: true, version, generateMipmaps: true, image: { width: side, height: side } });
  const sofa = tex("sofa", 2048), lamp = tex("lamp", 1024), rug = tex("rug", 2048), shared = tex("wall", 512), empty = tex("unloaded", 512, 0);
  const object = { traverse: (f) => [{ material: { map: sofa, normalMap: lamp } }, { material: [{ map: rug }, { map: shared, aoMap: empty }] }, {}].forEach(f) };
  const job = { object };
  let room = upload.upload(job, upload.BYTES);
  assert.ok(sent.length >= 1 && sent.length < 4, `some, not all, the first frame (${sent})`);
  assert.ok(room <= 0);
  for (let frame = 0; frame < 5 && job.textures.length; frame += 1) upload.upload(job, upload.BYTES);
  assert.equal(job.textures.length, 0);
  assert.deepEqual([...sent].sort(), ["lamp", "rug", "sofa", "wall"], "each once; one with no picture yet left to its draw");
  const again = { object };
  upload.upload(again, upload.BYTES);
  assert.equal(sent.length, 4, "what is already up is not sent again");
  const gate = js.slice(js.indexOf("function runCompileGate"), js.indexOf("// A nonessential callback"));
  assert.match(gate, /room = compileGateUpload\(j, room\);\s*return !j\.textures\.length;/);
});

test("the compile gate draws a few times a second, without working out the whole world's places", () => {
  const js = read("../src/smc/renderer/page/module/27-detail-by-zoom-the-city.js");
  const gate = js.slice(js.indexOf("function runCompileGate"), js.indexOf("// A nonessential callback"));
  assert.match(gate, /now - compileGateDrawnAt < COMPILE_GATE_EVERY_MS/);
  assert.match(gate, /scene\.matrixWorldAutoUpdate = false;/);
  assert.match(gate, /scene\.matrixWorldAutoUpdate = autoMatrices;/);
  assert.match(gate, /j\.object\.updateMatrixWorld\(true\)/);
  assert.match(gate, /const lights = kbSceneLights\(now\);/);
  assert.match(js, /now - compileGateLights\.at > 2000/);
});

test("tables of one size in a room share their laid places", () => {
  const src = read("../docs/inferred-interiors/renderer.mjs");
  const lay = src.slice(src.indexOf("function layTable("), src.indexOf("function box(parent"));
  assert.match(lay, /let laid=laidTables\.get\(key\);/);
  assert.match(lay, /laidTables\.set\(key,laid\);/);
  assert.match(lay, /new THREE\.Mesh\(geo,mats\[k\]\)/);
});
