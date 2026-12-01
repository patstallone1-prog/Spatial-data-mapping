// Car paint as paint (the owner, 2026-12-01: "tone down the overall reflectiveness to be paint
// reflecting, not straight metal ... the white trucks especially look completely metallic"):
// no metalness on a painted body, a clear coat whose glint is soft enough to follow the panel's
// curve, and a photographed atlas's baked glare pressed down rather than brightened.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { fleetMaterial, vehicleMaterials } from "../docs/city/vehicles.mjs";
import { CAR_PAINT } from "../docs/reflectance.mjs";

const geometry = (paint = true) => { const g = new THREE.BoxGeometry(1, 1, 1); if (paint) g.setAttribute("_paint", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1)); return g; };

test("a painted body is not metal, near you or far off", () => {
  const body = { name: "body", tint: true, geometry: geometry() };
  const near = fleetMaterial(THREE, body, { standard: true }), far = fleetMaterial(THREE, body);
  assert.equal(near.metalness, 0, "the full one, your own and the one you ride");
  assert.ok(near.roughness >= 0.45, "the base coat under the clear coat is not a mirror");
  assert.ok(far.isMeshLambertMaterial);
  for (const m of [near, far]) assert.equal(m.defines.KB_GLOSS, String(CAR_PAINT.gloss), "the clear coat as the figures have it");
  assert.ok(CAR_PAINT.gloss >= 0.28, "soft enough to follow the panel's curve, not light a whole facet");
  // The workshop's and the parked cars' shared paint, too.
  assert.equal(vehicleMaterials(THREE).paint.metalness, 0);
  // Bare metal parts keep their sheen where the model says so (the catalogue's optics, KB_PLAIN).
  const trim = fleetMaterial(THREE, { name: "trim", geometry: geometry(false) });
  assert.ok(!("KB_GLOSS" in (trim.defines || {})));
});

test("a photographed paint atlas keeps its shadows and loses its baked glare", () => {
  const atlas = fleetMaterial(THREE, { name: "paint-atlas", tint: true, map: new THREE.Texture(), geometry: geometry(false) });
  const shader = { vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader, uniforms: {} };
  atlas.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /shade = shade < 1\.0 \? max\(shade, 0\.3\) : 1\.0 \+ \(shade - 1\.0\) \* 0\.15;/);
  assert.match(shader.fragmentShader, /min\(shade, 1\.04\)/);
  assert.ok(!/1\.18/.test(shader.fragmentShader), "a highlight in the photograph is not made brighter than the paint");
  // (The same in numbers: a patch of glare at 1.5x the atlas's mean comes out within 4% of the paint.)
  const shade = (lum) => { let s = lum / 0.72; s = s < 1 ? Math.max(s, 0.3) : 1 + (s - 1) * 0.15; return Math.min(s, 1.04); };
  assert.ok(shade(0.72 * 1.5) <= 1.04 && shade(0.36) === 0.5);
});
