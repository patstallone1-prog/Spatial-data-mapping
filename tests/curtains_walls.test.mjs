// The owner, 2026-12-26: "each house can only have one curtain design per window shape", and a mapped
// wall "should be done in concrete as a wall not white shapes".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { CLOTHS, CLOTH_COLOURS, HEM_M, OPENS, curtainOf, habitOf, ofPick, pickOf } from "../docs/curtains.mjs";
import { windowDressing } from "../docs/house-detail.mjs";

const page = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const cut = (s, from, to) => { const i = s.indexOf(from), j = s.indexOf(to, i + from.length); assert.ok(i >= 0 && j > i, from); return s.slice(i, j); };
const M2 = page("02-reconstructed-world-objects.js"), M7 = page("07-materials.js"), M13 = page("13-photographed-facades.js"), M25 = page("25-one-physical-visual-shell-shared.js"), M25b = page("25b-painted-window-frames.js");

const { dressWindows, builtWindowFaces } = vm.runInNewContext(`${cut(M7, "function random(seed) {", "function facadeTexture")}
${cut(M25b, "const PAINTED_FRAMES", "//: What is built round one")} ({ dressWindows, builtWindowFaces })`);
const win = (u, w, h, more = {}) => ({ u, v: 1, w, h, bars: [], ...more });

test("a house hangs one cloth in every window of a shape, each window drawn, wide open or 20 to 70 % open, by its house's way", () => {
  const habits = {}, cloths = new Set(), opens = [];
  for (let id = 1; id <= 300; id += 1) {
    // (One side of a house has them a hand wider than the next; so has a photograph's measure.)
    const house = String(id * 7919), row = Array.from({ length: 12 }, (_, i) => win(i * 2, [1.2, 1.4, 1.05][i % 3], [1.6, 1.52, 1.75][i % 3])), big = [win(40, 2.4, 1.6), win(44, 2.4, 1.6)];
    dressWindows(house, [...row, ...big]); const all = [...row, ...big].map((o) => ofPick(o.pick)), way = habitOf(house);
    assert.equal(new Set(all.slice(0, 12).map((c) => c.cloth)).size, 1); assert.equal(all[12].cloth, all[13].cloth);
    // (The page's own twin of the rule says what the rule says.)
    assert.equal(all[0].cloth, way.cloths[0]); assert.equal(all[12].cloth, way.cloths.at(-1)); assert.equal(curtainOf(house, 1.2, 1.6, "a").cloth, all[0].cloth); assert.equal(curtainOf(house, 2.4, 1.6, "a").cloth, all[12].cloth);
    for (const c of all) { cloths.add(c.cloth); assert.ok(way.habit === "drawn" ? c.open === 0 : way.habit === "open" ? c.open === 1 : true); opens.push(c.open); }
    habits[way.habit] = (habits[way.habit] || 0) + 1;
    // The same on a larger building's windows, built flat.
    for (const o of row) { const f = builtWindowFaces({ ...o, u: 0, w: 1.1, h: 1.6 }, o.pick).filter((q) => q.kind === "back"), c = ofPick(o.pick); assert.equal(f.some((q) => q.c === CLOTH_COLOURS[c.cloth]), c.open < 1); }
  }
  assert.ok(habits.drawn > 10 && habits.open > 150 && habits.mixed > 55, JSON.stringify(habits));
  // (Of ten windows about seven open, two part open, one drawn: a room has light and a view.)
  const share = (f) => opens.filter(f).length / opens.length; assert.ok(Math.abs(share((v) => v === 1) - 0.7) < 0.06 && Math.abs(share((v) => v > 0 && v < 1) - 0.2) < 0.05 && Math.abs(share((v) => v === 0) - 0.1) < 0.05, JSON.stringify([share((v) => v === 1), share((v) => v === 0)])); assert.equal(cloths.size, CLOTHS.length);
  assert.equal(windowDressing(win(0, 0.3, 1), dressWindows("1", [win(0, 0.3, 1)])[0].pick), null, "a slit has none");
});

test("the same choice near, far and on what is exported", () => {
  assert.match(M25, /dressWindows\(id, edges\.flatMap\(\(e\) => e\.windows\)\)/);
  assert.match(M25, /const pick = o\.pick \?\? random\(seed\), hang = CURTAINS\?\.curtainGroup\(/);
  assert.match(M25, /sc\.set\(o\.w, o\.h, 0\.5 \+ 0\.5 \* \(o\.pick \?\? 0\)\);/);
  assert.match(M2, /kbRmPick = length\(instanceMatrix\[2\]\.xyz\) \* 2\.0 - 1\.0;/);
  assert.match(M25b, /dressWindows\(record\.id, walls\.flatMap\(\(w\) => w\.windows\)\)/);
  // The matrix gives back the pick to well within its step of a 1024th, however the wall is turned.
  for (const pick of [0, 1 / 1024, 429 / 1024, 1023 / 1024]) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(4000, 3, -3000), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7), new THREE.Vector3(1.1, 1.6, 0.5 + 0.5 * pick));
    const f = new Float32Array(m.elements), got = Math.hypot(f[8], f[9], f[10]) * 2 - 1;
    assert.equal(Math.floor(got * 1024 + 0.5) / 1024, pick);
  }
});

test("a curtain keeps its cloth and its place as you come up to it, and nothing is let down from above", () => {
  const from = M2.indexOf("const WINDOW_ROOM = Object.freeze({"), to = M2.indexOf("//: Draws the room behind a window's glass");
  const { WINDOW_ROOM: W, windowRoomGlsl } = Function("THREE", `${M2.slice(from, to)}\nreturn { WINDOW_ROOM, windowRoomGlsl };`)(THREE), hex = (l) => l.map((h) => parseInt(h.slice(1), 16)), g = windowRoomGlsl(), flat = Function(`return ${/const BUILT_WINDOW = Object\.freeze\((\{[\s\S]*?\})\);/.exec(M25b)[1]}`)();
  const colours = CLOTHS.map((c) => CLOTH_COLOURS[c]); assert.deepEqual(hex(W.cloths), colours); assert.deepEqual(flat.cloth, colours);
  for (const o of [W.opens, flat.opens]) assert.deepEqual([...o], [...OPENS]); for (const h of [W.hem_m, flat.hem_m]) assert.equal(h, HEM_M);
  for (const c of CLOTHS) for (const open of OPENS) assert.deepEqual(ofPick(pickOf({ cloth: c, open })), { cloth: c, open }); assert.equal(ofPick(pickOf(null)), null);
  assert.ok(g.includes("int cloth = int(mod(n, 16.0)), step_ = int(floor(n / 16.0));") && g.includes(`y > h - ${HEM_M.toFixed(4)}`));
  for (const s of [g, M25b, M25.slice(M25.indexOf("// Its curtains, just behind the lining"), M25.indexOf("// (Until the house detail has loaded"))]) assert.doesNotMatch(s, /blind|venetian|roller|roman|cafe/i);
});

const wallLib = (ground = () => 0, cutBand = () => false) => vm.runInNewContext(`${cut(M13, "//: What a mapped wall is made of.", "//: A tunnel bore")} ({ addWall, wallLine, wallSides, wallFinishOf, WALL_FINISHES })`,
  { THREE, Map, Object, Math, WAY_LIFT: null, groundLiftAt: ground, groundTopAt: () => 0, insideCutBand: cutBand, xy: (a, b) => [a, b], lonLatFromXZ: (x, z) => [x, -z] });

test("a mapped wall is concrete unless the map says stone or brick, with a colour of its own", () => {
  const { addWall, wallFinishOf } = wallLib();
  for (const [m, want] of [["concrete", "concrete"], [undefined, "concrete"], ["brick", "brick"], ["stone", "stone"]]) assert.equal(wallFinishOf({ material: m }), want);
  const mesh = addWall({ points: [[0, 0], [10, 0]], height_m: 1.6 }), c = mesh.material.color, lum = 0.21 * c.r + 0.72 * c.g + 0.07 * c.b;
  assert.ok(lum > 0.2 && lum < 0.45, `concrete, not white: ${lum}`);
  assert.equal(mesh.material.map, null, "nothing an export can lose"); assert.equal(mesh.material.userData.nearSurface, "concrete"); assert.ok(mesh.material.userData.wallRelief.pattern);
});

test("a wall is one closed thing: its corners met, no loose plates, its foot in the ground", () => {
  // The Fort Mason wall's own jogs, 2 m back and forth.
  const { addWall, wallLine } = wallLib((x) => 0.02 * Math.sin(x)), pts = [[-920, 968], [-927, 963], [-932, 959], [-929, 959], [-932, 957], [-933, 958], [-940, 953], [-939, 952], [-941, 951], [-941.2, 951], [-944, 950], [-945, 951], [-1025, 899]];
  const line = wallLine(pts.map(([x, y]) => [x, -y]));
  assert.ok(line.length >= 5 && line.length < pts.length);
  assert.deepEqual([...line[0]], [-920, -968]); assert.deepEqual([...line.at(-1)], [-1025, -899]);
  for (const way of [{ points: pts, height_m: 1.6 }, { points: [[0, 0], [8, 0], [8, 6], [2, 9]], height_m: 1.2 }]) {
    const g = addWall(way).geometry, p = g.getAttribute("position"), ix = g.getIndex().array, edges = new Map(), key = (i) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join();
    for (let t = 0; t < ix.length; t += 3) for (let k = 0; k < 3; k += 1) { const e = [key(ix[t + k]), key(ix[t + (k + 1) % 3])].sort().join("|"); edges.set(e, (edges.get(e) || 0) + 1); }
    let low = Infinity; for (let i = 0; i < p.count; i += 1) { low = Math.min(low, p.getY(i)); assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))); }
    // Every edge joins two faces, but those of the open foot, which is under the ground.
    for (const [e, n] of edges) if (n < 2) for (const q of e.split("|")) assert.ok(Number(q.split(",")[1]) < -0.1, `open at ${e}`);
    assert.ok(low < -0.2);
  }
});

test("a wall's top runs in long slopes over a rough bank, and the bank never stands over it", () => {
  // A bank 4 m high beside the line, with a survey's bumps and one bush in it.
  const ground = (x, z) => 0.05 * x + (z > 0.4 ? 4 : z > -0.4 ? 2 + 2.5 * z : 1) + 0.5 * Math.sin(x * 2.1) * Math.cos(z * 3) + (Math.abs(x - 20) < 0.8 ? 1.2 : 0);
  for (const wall of ["retaining_wall", "wall"]) {
    const p = wallLib(ground).addWall({ points: [[0, 0], [40, 0]], height_m: 1.6, wall }).geometry.getAttribute("position"), cols = new Map();
    for (let i = 0; i < p.count; i += 1) { const k = p.getX(i).toFixed(2); cols.set(k, Math.max(cols.get(k) ?? -Infinity, p.getY(i))); }
    const top = [...cols].map(([x, y]) => [Number(x), y]).sort((m, n) => m[0] - n[0]);
    for (let i = 1; i < top.length - 1; i += 1) {
      const [m, q, n] = [top[i - 1], top[i], top[i + 1]];
      assert.ok(Math.abs((n[1] - q[1]) / (n[0] - q[0]) - (q[1] - m[1]) / (q[0] - m[0])) < 0.45, `a spike at ${q[0]}`);
      assert.ok(q[1] > Math.max(ground(q[0], 1), ground(q[0], 0), ground(q[0], -1)), `under the bank at ${q[0]}`);
    }
  }
  // Built at its real height: the merge and the lift leave it so.
  const M5 = readFileSync(new URL("../src/smc/renderer/page/module/05-near-the-walker-whole-blocks.js", import.meta.url), "utf8");
  assert.match(M5, /const placed=surface==="mapped_wall";/); assert.match(M5, /if\(bucket\.surface==="mapped_wall"\)mesh\.userData\.liftedOntoGround=true;/); assert.match(M5, /if \(WAY_LIFT && !deferredLift && !placed\)/);
});

test("a wall still leaves a tunnel's cut to the cut's own wall", () => {
  const { addWall } = wallLib(() => 0, ({ points }) => points.every((p) => p[0] > 4 && p[0] < 8)), p = addWall({ points: [[0, 0], [12, 0]] }).geometry.getAttribute("position");
  let inside = 0; for (let i = 0; i < p.count; i += 1) if (p.getX(i) > 4.8 && p.getX(i) < 7.2) inside += 1;
  assert.equal(inside, 0); assert.equal(addWall.call(null, { points: [[5, 0], [7, 0]] }), null);
});
