// What the exporter makes of things the page draws in its own way (tools/unreal/export_tiles.mjs),
// and the shelter's advertising case and the boxes by a front door (modules 19 and 25). The
// exporter runs as it is loaded, so its functions are taken from its text.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

//: The tests that need three run where the exporter is installed (tools/unreal, npm install); CI has not got it.
const skip = !existsSync(new URL("../tools/unreal/node_modules/three", import.meta.url));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const TILES = read("tools/unreal/export_tiles.mjs"), M19 = read("src/smc/renderer/page/module/19-the-dropped-kerb-at-every.js");
const M25 = read("src/smc/renderer/page/module/25-one-physical-visual-shell-shared.js");
const taken = (text, from) => { const at = text.indexOf(from); assert.ok(at >= 0, from); return text.slice(at, text.indexOf("\n}\n", at) + 3).replace(/^export /, ""); };

test("a traffic light's lenses go out with their place, their facing and their colour", () => {
  const signalRecord = Function(`${taken(TILES, "export function signalRecord")}; return signalRecord;`)();
  const yaw = 2.1, s = 0.048, e = [Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 0.1, 0, 0, Math.sin(yaw) * s, 0, Math.cos(yaw) * s, 0, 12.5, 4.49, -80.25, 1];
  assert.deepEqual(signalRecord(e, 2), [12.5, 4.49, -80.25, 2.1, 2]);
  assert.match(TILES, /found\.spots\.length \|\| found\.signals\.length/);     // a tile of signals alone has its file
  assert.match(TILES, /signals: found\.signals\.length/);
});

test("a finish kept in a picture goes out as the picture's own mean, not as bare metal", () => {
  const finishOf = Function(`const finishes = new Map(); ${taken(TILES, "export function finishOf")}; return finishOf;`)();
  const image = { width: 2, height: 1, data: new Uint8ClampedArray([0, 128, 0, 255, 0, 128, 51, 255]) }, map = { image };
  const got = finishOf({ uuid: "a", roughness: 1, metalness: 1, roughnessMap: map, metalnessMap: map });
  assert.ok(Math.abs(got.roughness - 0.502) < 0.01 && Math.abs(got.metalness - 0.1) < 0.01, JSON.stringify(got));
  assert.deepEqual(finishOf({ uuid: "b", roughness: 0.4, metalness: 0.6 }), { roughness: 0.4, metalness: 0.6 });
});

test("the advertising is asked for though nothing is drawn", () => {
  const askPictures = Function(`${taken(TILES, "export function askPictures")}; return askPictures;`)();
  let asked = 0;
  const plain = { isMesh: true }, ad = { isMesh: true, onBeforeRender: () => { asked += 1; } }, needy = { isMesh: true, onBeforeRender: (r) => r.x };
  assert.equal(askPictures({ traverse: (f) => [plain, ad, needy].forEach(f) }), 1);
  assert.equal(asked, 1);
});

test("chain link is laid by its place in the world, eight diamonds to a tile", { skip }, () => {
  const THREE = createRequire(new URL("../tools/unreal/package.json", import.meta.url))("three");
  const wireUv = Function("THREE_REAL", "WIRE_TILE_M", `${taken(TILES, "export function wireUv")}; return wireUv;`)(THREE, 8 / 14.142);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([500, 0, 7, 502, 0, 7, 502, 1.5, 7]), 3));
  wireUv(g);
  const uv = g.getAttribute("uv");
  assert.ok(Math.abs(Math.abs(uv.getX(1) - uv.getX(0)) - 2 * 14.142 / 8) < 1e-3);
  assert.ok(Math.abs(uv.getY(2) - uv.getY(1) - 1.5 * 14.142 / 8) < 1e-3);
  assert.ok(uv.getX(0) >= 0 && uv.getX(0) < 1);
});

test("a shelter's poster has a case that holds it, clear of the bench and on the shelter's ground", () => {
  const text = [...["const STOP_SHELTER =", "const AD_LIGHT_BOX =", "const SHELTER_AD_BOX =", "const SHELTER_AD_OVER ="].map((s) => { const at = M19.indexOf(s); return M19.slice(at, M19.indexOf(";", at) + 1); }),
    ...["const SHELTER_PARTS =", "const SHELTER_AD_PARTS ="].map((s) => { const at = M19.indexOf(s); return M19.slice(at, M19.indexOf("\n];", at) + 3); })].join("\n");
  const { S, A, B, over, parts, ad } = Function(`${text}; return { S: STOP_SHELTER, A: AD_LIGHT_BOX, B: SHELTER_AD_BOX, over: SHELTER_AD_OVER, parts: SHELTER_PARTS, ad: SHELTER_AD_PARTS };`)();
  const posts = ad.filter((p) => p[0] === "case" && p[5] > 2);
  assert.equal(posts.length, 2);
  // Between the posts, under the head, over the rail; its faces outside the box and inside the case.
  assert.ok(posts.every((p) => p[6] >= 0.1 && Math.abs(p[3]) - p[6] / 2 >= A.width / 2));
  const box = ad.find((p) => p[0] === "frame"), rails = ad.filter((p) => p[0] === "case" && p[6] > 1 && p[4] > 0.15 && p[5] > 0.1);
  assert.equal(rails.length, 2);
  for (const p of rails) assert.ok(Math.abs(p[2] - B.y) - p[5] / 2 >= A.height / 2);
  assert.ok(B.out > box[4] / 2 && B.out < posts[0][4] / 2 - 0.02);
  const seat = parts.find((p) => p[0] === "seat");
  for (const [, x, , z, w, , d] of ad) {
    assert.ok(x - w / 2 > seat[1] + seat[4] / 2 + 0.5 && x - w / 2 > 1.8, "clear of the bench and the model's end post");
    assert.ok(x + w / 2 <= S.length / 2 + over / 2 + 0.01 && Math.abs(z) + d / 2 <= S.depth / 2 + 1e-9, "on the ground the stop is fitted to");
  }
});

test("a letter box and the meters are made things, on the wall and within their own box", () => {
  const M = Object.fromEntries(["dark", "metal", "camera", "mailGreen", "brass", "vent", "lens"].map((k) => [k, k]));
  const houseBoxParts = Function("HOUSE_FIXTURE_MATERIALS", `${taken(M25, "function houseBoxParts")}; return houseBoxParts;`)(M);
  for (const b of [{ kind: "mailbox", u: 2, v: 1.4, n: -0.05, w: 0.3, h: 0.38, d: 0.1 }, { kind: "gas_meter", u: 2, v: 0.28, n: -0.14, w: 0.32, h: 0.42, d: 0.26 },
    { kind: "electric_meter", u: 2, v: 1.55, n: -0.07, w: 0.24, h: 0.34, d: 0.13 }]) for (const seed of [0, 8, 16, 24]) {
    const parts = houseBoxParts(b, seed);
    assert.ok(parts.length >= 4 && new Set(parts.map((p) => p.material)).size >= 2);
    for (const { box: q, material } of parts) {
      assert.ok(material && [q.u, q.v, q.n, q.w, q.h, q.d].every(Number.isFinite));
      assert.ok(q.n + q.d / 2 <= 1e-6, `${b.kind} into the wall`);
      assert.ok(q.n - q.d / 2 >= b.n - b.d / 2 - 0.03 && Math.abs(q.u - b.u) + q.w / 2 <= b.w / 2 + 0.03 && Math.abs(q.v - b.v) + q.h / 2 <= b.h / 2 + 0.04);
    }
  }
});

test("a field's pad in a park goes out as the lawn it is; a paved court's stays a court", () => {
  const turfPad = Function(`${taken(TILES, "export const turfPad").split("\n\n")[0]}; return turfPad;`)();
  const grass = {}, paving = {}, kinds = new Map([["park:2", grass]]);
  assert.equal(turfPad("court", { map: grass }, kinds), true);
  assert.equal(turfPad("court", { map: paving }, kinds), false);
  assert.equal(turfPad("walk", { map: grass }, kinds), false);
  assert.equal(turfPad("court", { map: grass }, undefined), false);
  assert.match(TILES, /turfPad\(given, material_of\(o\)\) \? "park"/);
});
