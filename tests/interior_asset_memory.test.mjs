// A long walk must not pile up furniture nobody draws (12-09: 1,900 textures, 4 GB after five
// minutes past the Marina's shops). Each furniture file is loaded once for the page and shared;
// a house taken down gives back its own geometry and its label canvases; the shared files no
// house draws are swept; a placeholder replaced by its model is disposed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const M23 = read("src/smc/renderer/page/module/23-pins-1-2-and-3.js");
const M26 = read("src/smc/renderer/page/module/26-rooms-laid-out-as-rooms.js");
const ENGINE = read("docs/inferred-interiors/renderer.mjs");

test("generated interiors load each furniture file once and share it", () => {
  assert.match(M23, /loadAsset: generatedInteriorAsset,/);
  assert.doesNotMatch(M23, /loadAsset: url => new GLTFLoader\(\)/);
  const body = M23.slice(M23.indexOf("function generatedInteriorAsset("), M23.indexOf("function sweepGeneratedInteriorAssets("));
  assert.match(body, /cache\.get\(url\)/);
  assert.match(body, /sharedInteriorAsset = true/);
});

test("the shared files no built house draws are let go after a minute idle", () => {
  const body = M23.slice(M23.indexOf("function sweepGeneratedInteriorAssets("));
  assert.match(body, /interiorGroup\.traverse/);
  assert.match(body, /now - held\.asked < INTERIOR_ASSET_IDLE_MS/);
  assert.match(body, /geometry\?\.dispose\(\)/);
  assert.match(body, /m === modelGlass/);
  assert.match(M26, /sweepGeneratedInteriorAssets\(\)/);
});

test("a house taken down disposes its own geometry and its label canvases", () => {
  const body = M26.slice(M26.indexOf("function removeInterior("), M26.indexOf("window.kerbsideInteriors"));
  assert.match(body, /if \(o\.userData\.sharedInteriorAsset\) return;/);
  assert.match(body, /isCanvasTexture\) m\.map\.dispose\(\)/);
});

test("the engine disposes a placeholder when its model replaces it", () => {
  assert.match(ENGINE, /holder\.remove\(placeholder\);placeholder\.traverse\(n=>n\.geometry\?\.dispose\(\)\)/);
});
