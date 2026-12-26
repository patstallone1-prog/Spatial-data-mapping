// A basketball court's painted concrete, weathered (docs/180 section 11): the paint worn through to the slab where
// feet have been, bleached where they have not, the slab's own pits and cracks, stains, and the lines
// flaked away with the paint under them. The patterns are scans (tools/materials/court_surface.py: Poly
// Haven, CC0), laid by the ground's own metres, so a court and the pour round it are one floor and no two
// courts are worn alike. A patch on whatever standard material the court is drawn with. three.js.

//: ``tile_m``: metres a picture spans. ``mean``: the concrete picture's middle grey (sRGB; sources.json).
export const COURT = Object.freeze({ tile_m: 2.2, paint_m: 3.4, crack_m: 5.6, stain_m: 8.5, mean: [0.449, 0.425, 0.396], slab: [0.285, 0.275, 0.25], relief: 0.75 });
const f = (v) => Number(v).toFixed(5), v3 = (a) => `vec3(${a.map(f).join(", ")})`;

let shots = null;
//: The three pictures, once a page.
function pictures(THREE, url) {
  if (shots) return shots;
  const blank = (r, g, b) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; return t; };
  shots = { kbCtGround: { value: blank(114, 108, 101) }, kbCtNormal: { value: blank(128, 128, 255) }, kbCtWear: { value: blank(255, 0, 200) }, kbCtOn: { value: 0 } };
  const loader = new THREE.TextureLoader(); let left = 3;
  for (const [slot, file, srgb] of [["kbCtGround", "ground-color", true], ["kbCtNormal", "ground-normal", false], ["kbCtWear", "wear", false]]) loader.load(url(`textures/court/${file}.jpg`), (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; shots[slot].value = t; left -= 1; if (!left) shots.kbCtOn.value = 1; }, undefined, () => console.warn("kerbside: a court's surface did not load", file));
  return shots;
}
//: The patch: given to patchMaterial (module 02) or called with a shader. ``line``: the paint of the lines, not the floor's.
export function courtWeather(THREE, { url = (p) => p, line = false } = {}) {
  const U = pictures(THREE, url), C = COURT;
  return (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 kbCtW;").replace("#include <project_vertex>", "#include <project_vertex>\nkbCtW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 kbCtW;
uniform sampler2D kbCtGround, kbCtNormal, kbCtWear; uniform float kbCtOn;
float kbCtH(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float kbCtN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(kbCtH(i), kbCtH(i + vec2(1.0, 0.0)), f.x), mix(kbCtH(i + vec2(0.0, 1.0)), kbCtH(i + vec2(1.0, 1.0)), f.x), f.y); }
// How bare the slab is here, 0 to 1: two scans of peeling paint, turned and sized apart so neither is seen to
// repeat, against how hard this part of the court is used (a slow noise, metres across).
float kbCtBare(vec2 p) {
  float a = texture2D(kbCtWear, mat2(0.857, 0.515, -0.515, 0.857) * p / ${f(C.paint_m)}).r, b = texture2D(kbCtWear, mat2(0.292, -0.956, 0.956, 0.292) * p / ${f(C.paint_m * 2.37)} + 0.37).r;
  float use = kbCtN(p * 0.21 + 5.3) * 0.6 + kbCtN(p * 0.62 + 1.9) * 0.28 + kbCtN(p * 2.1) * 0.12;
  return smoothstep(0.0, 0.22, mix(-0.12, 0.66, smoothstep(0.3, 0.78, use)) - (a * 0.62 + b * 0.38));
}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
float kbCtRough = 0.0;
if (kbCtOn > 0.5) {
  vec2 p = kbCtW.xz; float bare = kbCtBare(p);
${line ? `  // A line is a second coat: it goes where the coat under it went, and a little sooner.
  float gone = max(bare, smoothstep(0.55, 0.9, kbCtN(p * 3.1 + 8.0) * 0.55 + (1.0 - texture2D(kbCtWear, p / 1.9).r) * 0.75));
  if (gone > 0.62) discard;
  diffuseColor.rgb *= 0.86 - 0.2 * gone;` : `  vec3 ground = texture2D(kbCtGround, p / ${f(C.tile_m)}).rgb / pow(${v3(C.mean)}, vec3(2.2)), slab = ${v3(C.slab)} * ground;
  // The paint: bleached in broad patches, thin enough for the slab's pits to show in it.
  float sun = smoothstep(0.35, 0.8, kbCtN(p * 0.13 + 11.0) * 0.7 + kbCtN(p * 0.47) * 0.3);
  vec3 coat = diffuseColor.rgb * mix(vec3(1.0), ground, 0.55); coat = mix(coat, vec3(dot(coat, vec3(0.3, 0.59, 0.11))) * 1.5 + 0.02, 0.24 * sun);
  diffuseColor.rgb = mix(coat, slab, bare * 0.82);
  kbCtRough = bare;`}
  // Cracks, in the parts that have cracked; stains and the dirt that lies where water stood.
  float gate = smoothstep(0.52, 0.68, kbCtN(p * 0.17 + 23.0)), crack = texture2D(kbCtWear, mat2(0.766, 0.643, -0.643, 0.766) * p / ${f(C.crack_m)}).g * gate;
  float stain = texture2D(kbCtWear, mat2(0.97, -0.242, 0.242, 0.97) * p / ${f(C.stain_m)}).b;
  diffuseColor.rgb *= (1.0 - 0.6 * crack) * mix(0.74, 1.06, smoothstep(0.05, 0.75, stain));
}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
if (kbCtOn > 0.5) { vec3 kbCtT = texture2D(kbCtNormal, kbCtW.xz / ${f(C.tile_m)}).xyz * 2.0 - 1.0; normal = normalize(normal + (viewMatrix * vec4(kbCtT.x, 0.0, -kbCtT.y, 0.0)).xyz * ${f(C.relief)} * (0.45 + 0.55 * kbCtRough)); }`);
  };
}
//: The same for a material nobody else patches (the sheet).
export function weatherCourt(THREE, material, o) { const patch = courtWeather(THREE, o), key = `kbCourt${o?.line ? "Line" : ""}`; material.onBeforeCompile = (sh) => patch(sh); material.customProgramCacheKey = () => key; return material; }
