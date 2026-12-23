// Nothing drawn waits for its shader (docs/first-draw.mjs), against a stand-in for three's renderer.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createFirstDraw, drawKind } from "../docs/first-draw.mjs";

function world({ compileMs = 0 } = {}) {
  let now = 0, target = null;
  const store = new Map(), programs = [], drawn = [], compiled = [], lit = [];
  const props = { get: (m) => { if (!store.has(m)) store.set(m, {}); return store.get(m); } };
  const sun = { isLight: true, visible: true, parent: null }, off = { isLight: true, visible: true, parent: { visible: false, parent: null } };
  const objects = [], scene = { traverse: (f) => objects.forEach(f), traverseVisible: () => { throw Error("the whole scene looked through"); } };
  Object.setPrototypeOf(scene, { traverseVisible: scene.traverseVisible }); delete scene.traverseVisible;
  const renderer = {
    properties: props, getRenderTarget: () => target, setRenderTarget: (t) => { target = t; },
    renderBufferDirect: (cam, of, geometry, material, object) => drawn.push([material.name, target ? "picture" : "screen"]),
    compile(part, camera, of) {
      lit.length = 0; of.traverseVisible((l) => lit.push(l));
      part.traverse((o) => { now += compileMs; compiled.push([o.material.name, target ? "picture" : "screen", Boolean(o.isInstancedMesh)]); programs.push(props.get(o.material).currentProgram = { made: false, isReady() { return this.made; } }); });
    },
  };
  const F = createFirstDraw({ renderer, scene, camera: {}, target: () => "one pixel", lights: () => [sun, off], budgetMs: 5, longestMs: 1000, clock: () => now });
  const draw = (m, o = {}, picture = false) => { target = picture ? "stand-in" : null; F.begin(); renderer.renderBufferDirect({}, scene, null, m, o, null); F.end(); target = null; };
  return { F, renderer, scene, objects, props, drawn, compiled, lit, sun, draw, made: () => { for (const p of programs) p.made = true; } };
}

test("each way of drawing a material is a bit of its own", () => {
  const all = new Set();
  for (let n = 0; n < 32; n += 1) all.add(drawKind({ isInstancedMesh: n & 2, instanceColor: n & 4, isSkinnedMesh: n & 8, receiveShadow: n & 16 }, n & 1));
  assert.equal(all.size, 32);
});

test("a page still loading draws everything, and what it drew is known", () => {
  const w = world(), m = { name: "wall" };
  w.draw(m); w.F.arm(); w.draw(m);
  assert.equal(w.drawn.length, 2); assert.equal(w.F.stats.skipped, 0);
});

test("a new thing is left out till its shader is made, then drawn", () => {
  const w = world(), m = { name: "car" };
  w.F.arm(); w.draw(m); w.draw(m);
  assert.equal(w.drawn.length, 0); assert.equal(w.F.waiting, 1);
  w.F.step(10); assert.deepEqual(w.compiled, [["car", "screen", false]]);
  assert.deepEqual(w.lit, [w.sun]);              // the lights that are on, and not the scene looked through
  assert.equal(Object.hasOwn(w.scene, "traverseVisible"), false);
  w.F.step(20); w.draw(m); assert.equal(w.drawn.length, 0);
  w.made(); w.F.step(30); w.draw(m);
  assert.deepEqual(w.drawn, [["car", "screen"]]); assert.equal(w.F.waiting, 0);
});

test("a picture's shader is another, asked for with a picture set; a crowd's another again", () => {
  const w = world(), m = { name: "tree" };
  w.draw(m); w.F.arm(); w.draw(m, {}, true); w.draw(m, { isInstancedMesh: true });
  w.F.step(1); assert.deepEqual(w.compiled, [["tree", "picture", false], ["tree", "screen", true]]);
  assert.equal(w.renderer.getRenderTarget(), null);
  w.made(); w.F.step(2); w.draw(m, {}, true); w.draw(m, { isInstancedMesh: true });
  assert.equal(w.drawn.length, 3);
});

test("only so many are asked for in a frame, and none is waited for without end", () => {
  const w = world({ compileMs: 3 }), all = Array.from({ length: 7 }, (_, i) => ({ name: `m${i}` }));
  w.F.arm(); for (const m of all) w.draw(m);
  w.F.step(1); assert.equal(w.compiled.length, 2);
  for (let k = 2; k < 8; k += 1) w.F.step(k);
  assert.equal(w.compiled.length, 7);
  w.F.step(2000); for (const m of all) w.draw(m);
  assert.equal(w.drawn.length, 7); assert.equal(w.F.stats.forced, 7);
});

test("what is drawn outside the view -- another scene, a shadow, a one-pixel draw -- is let through", () => {
  const w = world(); w.F.arm();
  w.renderer.renderBufferDirect({}, null, null, { name: "shadow" }, {}, null);
  w.renderer.renderBufferDirect({}, w.scene, null, { name: "pixel" }, {}, null);
  assert.equal(w.drawn.length, 2);
});

test("the page arms it once loaded, and the light's stand-in takes a part again that had something left out", () => {
  const dir = new URL("../src/smc/renderer/page/module/", import.meta.url);
  const m27 = fs.readFileSync(new URL(fs.readdirSync(dir).find((f) => f.startsWith("27-")), dir), "utf8");
  assert.match(m27, /!kbFirstDraw\.stats\.armed && worldLoadedNow\) kbFirstDraw\.arm\(\)/);
  assert.match(m27, /kbFirstDraw\?\.begin\(\);\n\s+try \{ renderer\.render\(scene, camera\); \} finally \{ kbFirstDraw\?\.end\(\); \}/);
  const proxy = fs.readFileSync(new URL("../docs/proxy-light.mjs", import.meta.url), "utf8");
  assert.match(proxy, /first\.stats\.skipped !== left && \(job\.again = \(job\.again \|\| 0\) \+ 1\) < 6/);
});

test("what a shader is asked on its first use is asked ahead, a few a frame", () => {
  let now = 0, asked = 0;
  const store = new Map(), get = (m) => store.get(m) || store.set(m, {}).get(m), drawn = [];
  const renderer = { properties: { get }, getRenderTarget: () => null, setRenderTarget() {}, renderBufferDirect: (c, s, g, m) => drawn.push(m),
    compile(part) { part.traverse((o) => { get(o.material).currentProgram = { isReady: () => true, getUniforms() { now += 10; asked += 1; }, getAttributes() {} }; }); } };
  const scene = { traverse() {} }, F = createFirstDraw({ renderer, scene, camera: {}, target: () => null, lights: () => [], budgetMs: 15, clock: () => now });
  F.arm(); F.begin(); for (let i = 0; i < 6; i += 1) renderer.renderBufferDirect({}, scene, null, { i }, {}, null); F.end();
  F.step(0); assert.equal(asked, 0);
  F.step(1); assert.equal(asked, 2); F.step(2); F.step(3);
  assert.equal(asked, 6); assert.equal(F.waiting, 0);
});
