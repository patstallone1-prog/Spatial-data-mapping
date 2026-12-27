// The owner, 2026-12-26: "each house can only have one curtain design per window shape", and a mapped
// wall "should be done in concrete as a wall not white shapes".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { DRESS_COLOURS, dressingOf, windowDressing } from "../docs/house-detail.mjs";

const page = (n) => readFileSync(new URL(`../src/smc/renderer/page/module/${n}`, import.meta.url), "utf8");
const cut = (s, from, to) => { const i = s.indexOf(from), j = s.indexOf(to, i + from.length); assert.ok(i >= 0 && j > i, from); return s.slice(i, j); };
const M2 = page("02-reconstructed-world-objects.js"), M7 = page("07-materials.js"), M13 = page("13-photographed-facades.js"), M25 = page("25-one-physical-visual-shell-shared.js"), M25b = page("25b-painted-window-frames.js");

const { dressWindows, builtWindowFaces } = vm.runInNewContext(`${cut(M7, "function random(seed) {", "function facadeTexture")}
${cut(M25b, "const PAINTED_FRAMES", "//: What is built round one")} ({ dressWindows, builtWindowFaces })`);
const win = (u, w, h, more = {}) => ({ u, v: 1, w, h, bars: [], ...more });

test("a house hangs one design in every window of a shape, and houses differ", () => {
  const kinds = new Set();
  for (let id = 1; id <= 60; id += 1) {
    // (One side of a house has them a hand wider than the next; so has a photograph's measure.)
    const row = [win(0, 1.2, 1.6), win(2, 1.4, 1.52), win(4, 1.05, 1.75)], big = [win(6, 2.4, 1.6), win(9, 2.4, 1.6)], arch = [win(12, 1.1, 1.6, { design: { shape: "arched" } })];
    dressWindows(String(id * 7919), [...row, ...big, ...arch]);
    assert.equal(new Set(row.map((o) => o.pick)).size, 1); assert.equal(big[0].pick, big[1].pick);
    assert.ok(row[0].pick !== big[0].pick || big[0].pick !== arch[0].pick, "each shape has its own");
    for (const o of row) assert.deepEqual(windowDressing({ ...o, w: 1.1, h: 1.6, u: 0 }, o.pick), windowDressing({ ...row[0], w: 1.1, h: 1.6, u: 0 }, row[0].pick));
    kinds.add(windowDressing(row[0], row[0].pick)?.kind || "none");
    // The same on a larger building's windows, built flat.
    const back = (o) => JSON.stringify(builtWindowFaces({ ...o, u: 0, w: 1.1, h: 1.6 }, o.pick).filter((f) => f.kind === "back"));
    assert.equal(new Set(row.map(back)).size, 1);
  }
  assert.deepEqual([...kinds].sort(), ["blinds", "curtains", "none"]);
  // (Alike goes on from one to the next, whichever comes first; one with nothing between stays its own.)
  for (const order of [[1.0, 1.3, 1.7], [1.7, 1.0, 1.3], [1.0, 1.7, 1.3]]) { const row = dressWindows("chain", order.map((w, i) => win(i * 3, w, 1.6))); assert.equal(new Set(row.map((o) => o.pick)).size, 1); }
  assert.equal(new Set(dressWindows("chain", [win(0, 1.0, 1.6), win(3, 1.7, 1.6)]).map((o) => o.pick)).size, 2);
});

test("the same choice near, far and on what is exported", () => {
  assert.match(M25, /dressWindows\(id, edges\.flatMap\(\(e\) => e\.windows\)\)/);
  assert.match(M25, /const dress = D\.windowDressing\(o, o\.pick \?\? random\(seed\)\);/);
  assert.match(M25, /sc\.set\(o\.w, o\.h, 0\.5 \+ 0\.5 \* \(o\.pick \?\? 0\)\);/);
  assert.match(M2, /kbRmPick = length\(instanceMatrix\[2\]\.xyz\) \* 2\.0 - 1\.0;/);
  assert.match(M25b, /dressWindows\(record\.id, walls\.flatMap\(\(w\) => w\.windows\)\)/);
  // The matrix gives back the pick to well within its step of a 1024th, however the wall is turned.
  for (const pick of [0, 1 / 1024, 429 / 1024, 1023 / 1024]) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(4000, 3, -3000), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7), new THREE.Vector3(1.1, 1.6, 0.5 + 0.5 * pick));
    const f = new Float32Array(m.elements), got = Math.hypot(f[8], f[9], f[10]) * 2 - 1;
    assert.equal(Math.floor(got * 1024 + 0.5) / 1024, pick);
  }
  // The far shader's shares are the near house's: blinds to 0.42, curtains to 0.82.
  const near = /near: \[([\d.]+), ([\d.]+)\]/.exec(M2).slice(1).map(Number), kind = (p) => windowDressing(win(0, 1, 1.5), p)?.kind;
  assert.equal(kind(near[0] - 1e-6), "blinds"); assert.equal(kind(near[0] + 1e-6), "curtains"); assert.equal(kind(near[1] - 1e-6), "curtains"); assert.equal(kind(near[1] + 1e-6), undefined);
});

test("a house's blinds and curtains keep their colour and their place as you come up to it", () => {
  const from = M2.indexOf("const WINDOW_ROOM = Object.freeze({"), to = M2.indexOf("//: Draws the room behind a window's glass");
  const { WINDOW_ROOM: W, windowRoomGlsl } = Function("THREE", `${M2.slice(from, to)}\nreturn { WINDOW_ROOM, windowRoomGlsl };`)(THREE), hex = (l) => l.map((h) => parseInt(h.slice(1), 16)), g = windowRoomGlsl();
  assert.deepEqual([...DRESS_COLOURS.blinds], hex(W.blinds)); assert.deepEqual([...DRESS_COLOURS.curtains], hex(W.curtains));
  // The shader's own workings, which dressingOf repeats.
  for (const text of ["float lower = 0.18 + 0.72 * hs.w;", "KB_RM_BLINDS[int(fract(hs.x * 4.7) * 3.99)]", "KB_RM_BLINDS[int(fract(hs.y * 4.3) * 3.99)]", "KB_RM_CURTAINS[int(fract(hs.x * 7.7) * 7.99)]", "bool across = fract(hs.z * 4.9) < 0.14;", "w * (0.1 + 0.26 * hs.w)"]) assert.ok(g.includes(text), text);
  assert.match(M2, /vec4 kbDs = vec4\(fract\(kbHg \* 91\.37 \+ 0\.13\), fract\(kbHg \* 517\.3 \+ 0\.71\), fract\(kbHg \* 33\.7 \+ 0\.29\), fract\(kbHg \* 7\.13 \+ 0\.57\)\);/);
  const colours = new Set();
  for (let k = 0; k < 1024; k += 1) { const d = dressingOf(k / 1024), s = windowDressing(win(0, 1.2, 1.6), k / 1024); assert.equal(s?.kind, d?.kind); if (d) { colours.add(d.colour); assert.equal(s.colour, d.colour); } if (d?.kind === "blinds") { assert.ok(d.down >= 0.18 && d.down <= 0.9); assert.ok(Math.abs(s.slats.h - d.down * 1.6) < 1e-9); } }
  assert.ok(colours.size >= 10, "all the colours are worn somewhere");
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
