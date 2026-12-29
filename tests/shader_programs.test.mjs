// A house must not be drawn as windows and a doorway in the air: the page's shader patches, laid
// on three.js's real programs, must still be shaders a driver compiles (docs/shader-check.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";
import { flatten, redeclared, failedPrograms } from "../docs/shader-check.mjs";

const WORLD = readFileSync(new URL("../src/smc/renderer/page/module/02-reconstructed-world-objects.js", import.meta.url), "utf8");
// The page's own hooks, as written: the stand-in light, the near photographs, the plain light.
const from = WORLD.indexOf("const PROXY_LIGHT = "), to = WORLD.indexOf("if (!ATTACH && !THREE.Material.prototype.onBeforeCompile.kbProxyLight)");
assert.ok(from > 0 && to > from, "the page's shader hooks are where this test reads them");
const scope = {};
const HOOKS = Function("THREE", "globalThis", `${WORLD.slice(from, to)}\nreturn { PROXY_LIGHT, NEAR_SURFACE, PLAIN_LIGHT };`)(THREE, scope);
// (The photographs themselves are not loaded here: only the program text is under test.)
HOOKS.NEAR_SURFACE.uniformsFor = () => new Proxy({}, { get: () => ({ value: null }) });

// What the renderer defines for a wall in daylight, and for the same wall with more switched on.
const BASE = { STANDARD: "", NUM_DIR_LIGHTS: 1, NUM_HEMI_LIGHTS: 1, NUM_POINT_LIGHTS: 0, NUM_SPOT_LIGHTS: 0, NUM_RECT_AREA_LIGHTS: 0, NUM_DIR_LIGHT_SHADOWS: 0, NUM_SPOT_LIGHT_SHADOWS: 0, NUM_SPOT_LIGHT_MAPS: 0, NUM_SPOT_LIGHT_COORDS: 0, NUM_POINT_LIGHT_SHADOWS: 0, NUM_LIGHT_PROBES: 0, NUM_CLIPPING_PLANES: 0, UNION_CLIPPING_PLANES: 0, USE_LOGDEPTHBUF: "", USE_LOGDEPTHBUF_EXT: "" };
const SETS = {
  plain: {},
  textured: { USE_MAP: "", USE_UV: "", MAP_UV: "vMapUv" },
  "textured, bumped, flat": { USE_MAP: "", USE_UV: "", MAP_UV: "vMapUv", USE_NORMALMAP: "", USE_NORMALMAP_TANGENTSPACE: "", NORMALMAP_UV: "vNormalMapUv", FLAT_SHADED: "", DOUBLE_SIDED: "" },
  "lamps and fog": { NUM_POINT_LIGHTS: 4, NUM_SPOT_LIGHTS: 1, USE_FOG: "", FOG_EXP2: "", USE_COLOR: "", USE_EMISSIVEMAP: "", EMISSIVEMAP_UV: "vEmissiveMapUv", USE_UV: "" },
  "shadows and clips": { USE_SHADOWMAP: "", NUM_DIR_LIGHT_SHADOWS: 1, SHADOWMAP_TYPE_PCF: "", NUM_CLIPPING_PLANES: 2, USE_ALPHAHASH: "", USE_AOMAP: "", AOMAP_UV: "vAoMapUv", USE_UV: "" },
};
const standard = () => ({ uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader });
const wall = () => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
// As the page's hook on every material runs them.
function patched(material, kind = null) {
  const shader = standard();
  HOOKS.PLAIN_LIGHT.patch(shader, material);
  HOOKS.PROXY_LIGHT.patch(shader, material);
  if (kind) HOOKS.NEAR_SURFACE.patch(shader, kind);
  return shader;
}

test("three.js's own standard program has nothing declared twice (the check reads it right)", () => {
  for (const [name, set] of Object.entries(SETS)) {
    const shader = standard();
    for (const stage of ["vertexShader", "fragmentShader"]) assert.deepEqual(redeclared(flatten(shader[stage], THREE.ShaderChunk, { ...BASE, ...set })), [], `${stage}, ${name}`);
  }
});

test("a wall's patched program compiles: nothing is declared twice", () => {
  const kinds = [null, ...Object.keys(HOOKS.NEAR_SURFACE.kinds)];
  let plain = 0;
  for (const kind of kinds) for (const [name, set] of Object.entries(SETS)) {
    const shader = patched(wall(), kind);
    if (shader.fragmentShader.includes("lights_lambert_fragment")) plain += 1;
    for (const stage of ["vertexShader", "fragmentShader"]) {
      const flat = flatten(shader[stage], THREE.ShaderChunk, { ...BASE, ...set });
      assert.deepEqual(redeclared(flat), [], `${stage}, ${kind || "no photograph"}, ${name}`);
    }
    // What the matt light calls is there for it, once.
    const flat = flatten(shader.fragmentShader, THREE.ShaderChunk, { ...BASE, ...set });
    assert.equal((flat.match(/\bvarying\s+vec3\s+vViewPosition\s*;/g) || []).length, 1, `one view position: ${kind}, ${name}`);
    assert.equal((flat.match(/\bvoid\s+RE_Direct_Lambert\s*\(/g) || []).length, 1, `the matt light's terms: ${kind}, ${name}`);
    assert.ok(!/RE_Direct_Physical|PhysicalMaterial\s+material/.test(flat), `no half of the highlight left: ${kind}, ${name}`);
    // The sun's one glint is put back for a plain-lit surface, at its own roughness, and is cut by the shadow.
    assert.equal((flat.match(/reflectedLight\.directSpecular \+= kbSpec;/g) || []).length, 1, `the sun's glint: ${kind}, ${name}`);
    assert.match(flat, /kbLit \* kbSNL \* min\(kbSD \* kbSFr \* kbSVis, 8\.0\)/);
    assert.match(flat, /float kbFSLit\(sampler2D kbFSm, vec2 kbFSuv, float kbFSz\)/, "the fine shadows are read");
    assert.match(flat, /uniform vec4 kbFSW;/, "and the still map read as the sun is now");
  }
  assert.equal(plain, kinds.length * Object.keys(SETS).length, "the plain light is what walls use: this test is of the program that is drawn");
});

test("a plain-lit surface with an occlusion map, in a scene with a sky to mirror, still compiles", () => {
  // (Refused on the page, 2026-12-01: 'roughness' : no such field in structure.)
  const set = { ...BASE, USE_AOMAP: "", AOMAP_UV: "vAoMapUv", USE_UV: "", USE_ENVMAP: "", ENVMAP_TYPE_CUBE_UV: "", ENVMAP_MODE_REFLECTION: "", ENVMAP_BLENDING_NONE: "", CUBEUV_TEXEL_WIDTH: 0.001, CUBEUV_TEXEL_HEIGHT: 0.001, CUBEUV_MAX_MIP: "8.0" };
  const flat = flatten(patched(wall()).fragmentShader, THREE.ShaderChunk, set);
  assert.match(flat, /RE_Direct_Lambert/, "the plain light is what is under test");
  assert.match(flat, /reflectedLight\.indirectDiffuse \*= ambientOcclusion;/, "the occlusion still darkens the sky's fill");
  assert.ok(!/computeSpecularOcclusion|material\.roughness/.test(flat), "nothing of the highlight's material asked for");
  assert.deepEqual(redeclared(flat), []);
  // The full light keeps it.
  const full = flatten(patched(new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.6 })).fragmentShader, THREE.ShaderChunk, set);
  assert.match(full, /computeSpecularOcclusion\( dotNV, ambientOcclusion, material\.roughness \)/);
});

test("each material's own roughness and mirrored share reach the glint, one uniform to a material", () => {
  const a = wall(), b = wall();
  const sa = patched(a), sb = patched(b);
  assert.ok(sa.uniforms.kbSOpt && sa.uniforms.kbSOpt !== sb.uniforms.kbSOpt, "a material has its own figures");
  assert.equal(sa.uniforms.kbSOpt, HOOKS.PROXY_LIGHT.opticsOf(a), "and they are the ones the catalogue's pass sets");
  assert.deepEqual(sa.uniforms.kbSOpt.value.toArray(), [-1, 0.04], "until it is told, the drawn roughness and a non-metal's 4%");
  const flat = flatten(sa.fragmentShader, THREE.ShaderChunk, BASE);
  assert.match(flat, /kbSOpt\.x > 0\.0 \? kbSOpt\.x : roughnessFactor/);
  assert.match(flat, /kbSF0 = kbSOpt\.y/);
  // And a rough surface scatters back towards the light (the matt light is not evenly matt).
  assert.equal((flat.match(/reflectedLight\.directDiffuse \*= mix\(1\.0, kbOA \+ kbOS \* kbOA \* kbOs/g) || []).length, 1);
  const metal = flatten(patched(new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.6 })).fragmentShader, THREE.ShaderChunk, BASE);
  assert.ok(!metal.includes("kbOA"), "only what is lit plainly");
});

test("car paint: a clear coat's glint and the sky mirrored, on the plain paint and the full one", () => {
  const lambert = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  HOOKS.PROXY_LIGHT.patch(lambert);
  const L = { ...BASE, KB_GLOSS: "0.2" }; delete L.STANDARD;
  for (const stage of ["vertexShader", "fragmentShader"]) assert.deepEqual(redeclared(flatten(lambert[stage], THREE.ShaderChunk, L)), [], stage);
  const flat = flatten(lambert.fragmentShader, THREE.ShaderChunk, L);
  assert.match(flat, /float kbSR = KB_GLOSS/);
  // The sky along a glancing panel: its radiance (its light over pi), the dark street below, and
  // no more of it than a coat that rough mirrors -- not the whole sky's light on every panel seen
  // edge-on, which made the white vans look bare metal (2026-12-01).
  assert.match(flat, /mix\(hemisphereLights\[0\]\.groundColor, hemisphereLights\[0\]\.skyColor, smoothstep\(-0\.1, 0\.3, kbSRw\.y\)\)/, "the sky along a glancing panel");
  assert.match(flat, /kbSSky \* \(RECIPROCAL_PI \* kbSFv \* kbSky\)/);
  assert.match(flat, /max\(1\.0 - kbSR, kbSF0\)/, "Fresnel held to what a rough coat mirrors");
  // The sun's glint off paint held to a few times the paint's own light.
  assert.match(flat, /min\(kbSD \* kbSFr \* kbSVis, 2\.5\)/);
  const full = patched(new THREE.MeshStandardMaterial({ metalness: 0.45, roughness: 0.38 }));
  const F = flatten(full.fragmentShader, THREE.ShaderChunk, { ...BASE, KB_GLOSS: "0.2" });
  assert.deepEqual(redeclared(F), []);
  assert.match(F, /float kbSR = KB_GLOSS/);
  assert.ok(!F.includes("kbSRw"), "the full material mirrors the sky itself");
});

test("glass and metal keep their own program, and it compiles too", () => {
  for (const material of [new THREE.MeshStandardMaterial({ roughness: 0.1 }), new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.6 })]) {
    const shader = patched(material);
    assert.ok(shader.fragmentShader.includes("#include <lights_physical_fragment>"));
    assert.deepEqual(redeclared(flatten(shader.fragmentShader, THREE.ShaderChunk, { ...BASE, ...SETS.textured })), []);
  }
});

test("the mistake that left houses as floating windows is one this test catches", () => {
  // The patch as it shipped in November 2026: Lambert's terms put in whole.
  const shader = standard();
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <lights_physical_pars_fragment>", "#include <lights_lambert_pars_fragment>")
    .replace("#include <lights_physical_fragment>", "float specularStrength = 1.0;\n#include <lights_lambert_fragment>");
  assert.deepEqual(redeclared(flatten(shader.fragmentShader, THREE.ShaderChunk, BASE)), ["variable vViewPosition"]);
  assert.deepEqual(redeclared("uniform float a;\nfloat f(vec3 p){ float a; return a; }\nfloat f(vec2 p){ return 0.0; }\nstruct S { float a; };"), [], "locals, overloads and members are not globals");
  assert.deepEqual(redeclared("float f(in vec3 p){return 0.;}\nfloat f(vec3 q){return 1.;}\nstruct S{float a;};\nstruct S{float b;};\nuniform vec2 u, v;\nuniform vec2 v;"), ["function f(vec3)", "struct S", "variable v"]);
});

test("the preprocessor is followed the way a driver follows it", () => {
  const src = "#define A 2\n#if defined( B ) && A > 1\nint yes;\n#elif A == 2\nint second;\n#else\nint no;\n#endif\n#ifndef C\nint c;\n#endif\n#include <x>";
  assert.equal(flatten(src, { x: "int inc;" }, {}).trim(), "int second;\nint c;\nint inc;");
  assert.equal(flatten(src, { x: "" }, { B: "", C: "" }).trim(), "int yes;");
  assert.throws(() => flatten("#include <missing>", {}, {}), /no shader chunk/);
});

test("on a live page a refused shader is reported once, with what it is", () => {
  const FRAGMENT = 35632, bad = { type: FRAGMENT, ok: false }, good = { type: 35633, ok: true };
  const gl = { FRAGMENT_SHADER: FRAGMENT, COMPILE_STATUS: 1, SHADER_TYPE: 2, getAttachedShaders: (p) => p.shaders,
    getShaderParameter: (s, what) => (what === 1 ? s.ok : s.type), getShaderInfoLog: () => "'vViewPosition' : redefinition" };
  const programs = [{ program: { shaders: [good, bad] }, usedTimes: 3, cacheKey: "MeshStandardMaterial|plain-light" }, { program: { shaders: [good] }, usedTimes: 1, cacheKey: "ok" }, { program: { shaders: [bad] }, usedTimes: 0, cacheKey: "not drawn yet" }];
  const renderer = { getContext: () => gl, info: { programs } }, seen = new WeakSet();
  assert.deepEqual(failedPrograms(renderer, seen), [{ key: "MeshStandardMaterial|plain-light", stage: "fragment", log: "'vViewPosition' : redefinition" }]);
  assert.deepEqual(failedPrograms(renderer, seen), [], "what was looked at is not looked at again");
  const later = new WeakSet(), met = new WeakSet();
  assert.deepEqual(failedPrograms(renderer, later, met), [], "a program just made is left a turn");
  assert.equal(failedPrograms(renderer, later, met).length, 1);
});

test("a shader the driver is still compiling is asked about later, not waited for", () => {
  const COMPLETION = 0x91b1, bad = { type: 35632, ok: false, done: false };
  const gl = { FRAGMENT_SHADER: 35632, COMPILE_STATUS: 1, SHADER_TYPE: 2, getAttachedShaders: (p) => p.shaders,
    getExtension: (name) => (name === "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR: COMPLETION } : null),
    getShaderParameter: (s, what) => (what === COMPLETION ? s.done : what === 1 ? s.ok : s.type), getShaderInfoLog: () => "refused" };
  const renderer = { getContext: () => gl, info: { programs: [{ program: { shaders: [bad] }, usedTimes: 1, cacheKey: "gated" }] } }, seen = new WeakSet();
  assert.deepEqual(failedPrograms(renderer, seen), [], "still compiling: not asked");
  bad.done = true;
  assert.equal(failedPrograms(renderer, seen).length, 1, "asked once it is done");
});

test("the page looks for refused shaders itself and falls back to the full light", () => {
  assert.match(WORLD, /import\(sharedAsset\("shader-check\.mjs"\)\)/);
  assert.match(WORLD, /PLAIN_LIGHT\.enabled = false;/);
  assert.match(WORLD, /window\.kerbsideShaderCheck = /);
});

test("the outline of you through a wall is drawn only where you are hidden, and never in your portrait", () => {
  const magic = readFileSync(new URL("../src/smc/renderer/page/module/32-the-magic-camera.js", import.meta.url), "utf8");
  const made = /magicGhostMaterial = new THREE\.MeshBasicMaterial\(\{([^}]*)\}\)/.exec(magic)?.[1] || "";
  assert.match(made, /depthTest: true/); assert.match(made, /depthFunc: THREE\.GreaterDepth/);
  assert.ok(Number(/opacity: ([\d.]+)/.exec(made)[1]) <= 0.3, "faint: a hint of where you are, not a pale body");
  const city = readFileSync(new URL("../src/smc/renderer/page/module/30-the-living-city.js", import.meta.url), "utf8");
  const shot = city.slice(city.indexOf("avatar.userData.magicGhosts"), city.indexOf("renderer.readRenderTargetPixels(portraitTarget"));
  assert.ok(shot.indexOf("o.visible = false") < shot.indexOf("renderer.render(scene, portraitCamera)") && shot.indexOf("renderer.render(scene, portraitCamera)") < shot.indexOf("o.visible = true"));
});

test("a road is worked out at the pixel close to, and its paint flakes; nothing else pays for it", () => {
  const frag = (kind) => patched(wall(), kind).fragmentShader;
  const road = frag("asphalt"), paint = frag("road-paint"), walk = frag("sidewalk");
  // The aggregate's stones, the specks, the cracks; the photograph read coarser where they are drawn
  // and gone far off, so a distant road is its one colour.
  assert.ok(road.includes("vec3 kbRdStones(vec2 p)") && road.includes("kbRdS.z < 0.46") && road.includes("kbRdCrack"));
  assert.ok(road.includes("texture2D(kbNsMap, kbNsAt, 2.5 * kbRdFine)"));
  assert.ok(road.includes("kbNsF *= 1.0 - smoothstep(kbNsGrain.y, kbNsGrain.z, distance(kbNsW, cameraPosition));"));
  // Everything thins by the ground a pixel covers, not by a ring round the camera.
  assert.ok(road.includes("float kbRdPx = max(length(fwidth(kbNsW.xz)), 1e-5);"));
  // Paint: flakes gone close to (the road shows through), a third of the photograph's light and dark.
  assert.ok(paint.includes("if (kbRdGone * (1.0 - kbRdLeft) * kbRdNear > 0.5) discard;") && paint.includes("clamp(kbNsD, 0.0, 2.5), 0.300)"));
  // Worn unevenly (the owner, 2026-12-20: contrast, not an even spread): a slow zone of wear sets
  // how much goes; flakes go whole along a warped net of cracks (zigzag, angular edges), the big
  // ones only where it is heavily worn; flecks stay behind in a peeled patch; the crazing dark.
  assert.ok(paint.includes("float kbRdWorn = smoothstep(") && paint.includes("float kbRdGo = mix(0.985, 0.32, kbRdWorn);"));
  assert.ok(paint.includes("vec3 kbRdFlake = kbRdStones(kbRdQ);") && paint.includes("float kbRdLeft = ") && paint.includes("float kbRdCraze = "));
  assert.ok(!paint.includes("kbRdStones(kbRdP"), "paint is not gravel: its flakes are a warped net, not the road's stones");
  // Small paint (parking marks, words) by the same rule, worn less than half as far.
  const fine = frag("road-paint-fine");
  assert.equal(fine.replace("kbRdZone) * 0.45;", "kbRdZone);"), paint);
  // A pavement is as it was: no grain, the whole of its photograph.
  assert.ok(!walk.includes("kbRd") && !walk.includes("kbNsGrain") && walk.includes("clamp(kbNsD, 0.0, 2.5), 1.150)"));
  assert.equal(patched(wall(), "asphalt").uniforms.kbNsGrain, HOOKS.NEAR_SURFACE.grain);
  assert.equal(patched(wall(), "sidewalk").uniforms.kbNsGrain, undefined);
});

test("one photograph is loaded once, whichever kinds lay it", () => {
  const loads = [];
  globalThis.sharedAsset = (path) => path;
  const T = { ...THREE, TextureLoader: class { load(url, done) { loads.push({ url, done }); } } };
  const own = Function("THREE", "globalThis", `${WORLD.slice(from, to)}\nreturn NEAR_SURFACE;`)(T, {});
  const walk = own.uniformsFor("sidewalk"), kerb = own.uniformsFor("curb"), road = own.uniformsFor("asphalt"), paint = own.uniformsFor("road-paint");
  assert.deepEqual(loads.map((l) => l.url).sort(), ["textures/near/asphalt-color.jpg", "textures/near/asphalt-normal.jpg", "textures/near/concrete-color.jpg", "textures/near/concrete-normal.jpg"]);
  assert.equal(walk.map, kerb.map);
  assert.equal(road.relief, paint.relief);
  assert.notEqual(walk.tile, kerb.tile);
  // Each kind is switched on when its photograph arrives, and a kind first asked for after that is on at once.
  assert.deepEqual([walk.tile.value.z, kerb.tile.value.z], [0, 0]);
  loads.find((l) => l.url === "textures/near/concrete-color.jpg").done({ wrapS: 0, wrapT: 0 });
  assert.deepEqual([walk.tile.value.z, kerb.tile.value.z, road.tile.value.z], [1, 1, 0]);
  assert.equal(own.uniformsFor("apron").tile.value.z, 1);
  delete globalThis.sharedAsset;
});
