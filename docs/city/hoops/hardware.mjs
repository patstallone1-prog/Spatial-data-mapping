// A playground basket, built to size (docs/180 section 10): a bent steel post on a bolted foot, the arm and its
// braces, a framed steel backboard with its painted square, the ring with its bracket, braces and net hooks.
// One mesh, one material: the colours are at its vertices, and the paint's chips and rust are a scan's
// (docs/textures/court/steel.jpg, tools/materials/court_surface.py) laid by the steel's own metres. Its frame: the
// ring's middle over the origin, the ground at y 0, the board toward +x, as court.mjs has them. three.js.

import { RIM_R, RIM_Y } from "./ball.mjs";
import { BOARD_FROM_END, RIM_FROM_BOARD } from "./court.mjs";

const BOARD_X = RIM_FROM_BOARD, POST_X = RIM_FROM_BOARD + BOARD_FROM_END + 0.45, BOARD_Y = RIM_Y + 0.3, W = 1.8, H = 1.05;
const GREY = [0.34, 0.36, 0.37], DARK = [0.05, 0.055, 0.06], WHITE = [0.72, 0.73, 0.7], RED = [0.5, 0.035, 0.02], ORANGE = [0.72, 0.13, 0.025], ZINC = [0.42, 0.43, 0.42], STONE = [0.3, 0.29, 0.27];

//: Everything added is put into one geometry, a colour a piece; ``wear``: how much its paint has gone (0 to 1).
function sink(THREE) {
  const P = [], N = [], C = [], I = [], X = [], v = new THREE.Vector3(), n = new THREE.Matrix3();
  return {
    add(g, color, wear = 0.5, m = null) {
      const o = P.length / 3, p = g.attributes.position, q = g.attributes.normal; if (m) n.getNormalMatrix(m);
      for (let i = 0; i < p.count; i += 1) { v.fromBufferAttribute(p, i); if (m) v.applyMatrix4(m); P.push(v.x, v.y, v.z); v.fromBufferAttribute(q, i); if (m) v.applyMatrix3(n).normalize(); N.push(v.x, v.y, v.z); C.push(...color); X.push(wear); }
      const k = g.index; if (k) for (let i = 0; i < k.count; i += 1) I.push(k.getX(i) + o); else for (let i = 0; i < p.count; i += 1) I.push(i + o); g.dispose();
    },
    out() { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); g.setAttribute("kbWear", new THREE.Float32BufferAttribute(X, 1)); g.setIndex(I); return g; },
  };
}
//: The basket. ``near`` false: fewer sides, for a court far off.
export function hoopGeometry(THREE, { near = true, net = false } = {}) {
  const S = sink(THREE), V = (x, y, z) => new THREE.Vector3(x, y, z), M = new THREE.Matrix4(), at = (x, y, z, rx = 0, ry = 0, rz = 0) => M.clone().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z), k = near ? 1 : 0.5, sides = (s) => Math.max(5, Math.round(s * k));
  const box = (w, h, d, x, y, z, c, wear, r = [0, 0, 0]) => S.add(new THREE.BoxGeometry(w, h, d), c, wear, at(x, y, z, ...r));
  const rod = (a, b, r, c, wear, n = 8) => { const d = b.clone().sub(a), l = d.length(), g = new THREE.CylinderGeometry(r, r, l, sides(n), 1); S.add(g, c, wear, M.clone().compose(a.clone().addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1))); };
  // The post: straight up, then bent over to the back of the board, off a foot bolted to the slab.
  const R = 0.4, top = BOARD_Y - 0.02, path = new THREE.CurvePath(); path.add(new THREE.LineCurve3(V(POST_X, 0, 0), V(POST_X, top - R, 0))); path.add(new THREE.QuadraticBezierCurve3(V(POST_X, top - R, 0), V(POST_X, top, 0), V(POST_X - R, top, 0))); path.add(new THREE.LineCurve3(V(POST_X - R, top, 0), V(BOARD_X + 0.11, top, 0)));
  S.add(new THREE.TubeGeometry(path, near ? 40 : 12, 0.07, sides(16)), GREY, 0.42);
  S.add(new THREE.CylinderGeometry(0.27, 0.29, 0.03, sides(20)), STONE, 0, at(POST_X, 0.012, 0)); box(0.32, 0.018, 0.32, POST_X, 0.036, 0, GREY, 0.75);
  if (near) for (const a of [-1, 1]) for (const b of [-1, 1]) { S.add(new THREE.CylinderGeometry(0.018, 0.018, 0.022, 6), ZINC, 0.8, at(POST_X + a * 0.125, 0.056, b * 0.125)); S.add(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 6), ZINC, 0.8, at(POST_X + a * 0.125, 0.078, b * 0.125)); box(0.07, 0.12, 0.008, POST_X + a * 0.095, 0.1, 0, GREY, 0.6); }
  // The board: a steel plate with a lip round it, its frame behind, and the paint on its face.
  box(0.016, H, W, BOARD_X, BOARD_Y, 0, WHITE, 0.3); const f = BOARD_X - 0.0085;
  for (const s of [-1, 1]) { box(0.05, 0.022, W, BOARD_X + 0.012, BOARD_Y + s * (H / 2 - 0.011), 0, WHITE, 0.5); box(0.05, H, 0.022, BOARD_X + 0.012, BOARD_Y, s * (W / 2 - 0.011), WHITE, 0.5); }
  const face = (y, z, h, w, c) => box(0.0024, h, w, f, y, z, c, 0.42), L = 0.05, sq = RIM_Y + 0.15 + 0.225;
  for (const s of [-1, 1]) { face(BOARD_Y + s * (H / 2 - 0.05), 0, L, W - 0.06, RED); face(BOARD_Y, s * (W / 2 - 0.05), H - 0.1, L, RED); face(sq + s * 0.2, 0, L, 0.59, RED); face(sq, s * 0.27, 0.45, L, RED); }
  // (Behind it: two uprights, two rails, the plate the arm is welded to, and four braces back to the arm.)
  for (const s of [-1, 1]) { box(0.04, H - 0.1, 0.045, BOARD_X + 0.03, BOARD_Y, s * 0.42, GREY, 0.55); box(0.036, 0.045, W - 0.12, BOARD_X + 0.028, BOARD_Y + s * 0.36, 0, GREY, 0.55); }
  box(0.02, 0.36, 0.3, BOARD_X + 0.06, BOARD_Y - 0.02, 0, GREY, 0.6); box(0.05, 0.05, 0.84, BOARD_X + 0.035, BOARD_Y - 0.02, 0, GREY, 0.6);
  for (const a of [-1, 1]) for (const b of [-1, 1]) rod(V(BOARD_X + 0.05, BOARD_Y + a * 0.36, b * 0.42), V(BOARD_X + 0.72, top + a * 0.03, b * 0.04), 0.017, GREY, 0.55);
  // The ring: two rods, one on the other, on its bracket, with braces back to the board and hooks for the net.
  const ring = (r, y, t) => S.add(new THREE.TorusGeometry(r, t, sides(8), near ? 40 : 18), ORANGE, 0.55, at(0, y, 0, Math.PI / 2)); ring(RIM_R + 0.009, RIM_Y, 0.009); if (near) ring(RIM_R + 0.009, RIM_Y - 0.021, 0.0075);
  const back = BOARD_X - 0.01, edge = RIM_R + 0.012; box(0.012, 0.15, 0.17, back - 0.006, RIM_Y - 0.035, 0, ORANGE, 0.6); box(back - edge + 0.01, 0.014, 0.12, (back + edge) / 2, RIM_Y - 0.004, 0, ORANGE, 0.6); box(back - edge + 0.01, 0.055, 0.014, (back + edge) / 2, RIM_Y - 0.035, 0.05, ORANGE, 0.6); box(back - edge + 0.01, 0.055, 0.014, (back + edge) / 2, RIM_Y - 0.035, -0.05, ORANGE, 0.6);
  for (const s of [-1, 1]) { const a = 0.95; rod(V(back, RIM_Y - 0.09, s * 0.06), V(Math.cos(a) * edge, RIM_Y - 0.012, s * Math.sin(a) * edge), 0.007, ORANGE, 0.6, 6); if (near) for (const y of [0.02, -0.085]) S.add(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 6), ZINC, 0.7, at(back - 0.016, RIM_Y + y, s * 0.065, 0, 0, Math.PI / 2)); }
  if (near) for (let i = 0; i < 12; i += 1) { const a = (i / 12) * Math.PI * 2; S.add(new THREE.TorusGeometry(0.011, 0.0028, 5, 8), ORANGE, 0.6, M.clone().makeRotationY(-a).setPosition(Math.cos(a) * (RIM_R + 0.004), RIM_Y - 0.037, Math.sin(a) * (RIM_R + 0.004))); }
  if (net) for (let r = 0; r < 5; r += 1) for (let i = 0; i < 12; i += 1) for (const s of [-1, 1]) { const q = (j, u) => { const a = ((u + (j % 2) / 2) / 12) * Math.PI * 2, w = RIM_R * (1 - (j / 5) * 0.44); return V(Math.cos(a) * w, RIM_Y - 0.03 - (j / 5) * 0.42, Math.sin(a) * w); }; rod(q(r, i), q(r + 1, i + (r % 2 ? (s > 0 ? 1 : 0) : s > 0 ? 0 : -1)), 0.0042, [0.7, 0.69, 0.65], 0, 3); }
  return S.out();
}
let STEEL = null;
//: The patch that chips the paint and lets the rust through. (For patchMaterial, or a material nobody else patches.)
export function steelWear(THREE, url = (p) => p) {
  if (!STEEL) { const t = new THREE.DataTexture(new Uint8Array([0, 128, 0, 255]), 1, 1); t.needsUpdate = true; STEEL = { kbStMap: { value: t } }; new THREE.TextureLoader().load(url("textures/court/steel.jpg"), (m) => { m.wrapS = m.wrapT = THREE.RepeatWrapping; m.anisotropy = 4; STEEL.kbStMap.value = m; }, undefined, () => console.warn("kerbside: the baskets' steel did not load")); }
  return (sh) => {
    Object.assign(sh.uniforms, STEEL);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float kbWear; varying vec3 kbStP, kbStN; varying float kbStW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nkbStP = position; kbStN = normal; kbStW = kbWear;\n#ifdef USE_INSTANCING\nkbStP += fract(vec3(instanceMatrix[3].z, 0.0, instanceMatrix[3].x) * 0.137) * 3.0;\n#endif");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 kbStP, kbStN; varying float kbStW; uniform sampler2D kbStMap; float kbStR = 0.0;")
      .replace("#include <color_fragment>", `#include <color_fragment>
{ vec3 w = pow(abs(normalize(kbStN)), vec3(6.0)); w /= w.x + w.y + w.z; vec3 q = kbStP / 0.9;
  vec2 a = texture2D(kbStMap, q.zy).rg * w.x + texture2D(kbStMap, q.xz).rg * w.y + texture2D(kbStMap, q.xy).rg * w.z, b = texture2D(kbStMap, q.zy * 0.37 + 0.31).rg * w.x + texture2D(kbStMap, q.xz * 0.37 + 0.31).rg * w.y + texture2D(kbStMap, q.xy * 0.37 + 0.31).rg * w.z;
  float chip = smoothstep(1.3 - kbStW * 0.75, 1.42 - kbStW * 0.75, a.r * 0.55 + b.r * 0.6); kbStR = chip;
  // Rust weeps a little below where it is; the paint is chalky and handled.
  vec3 rust = mix(vec3(0.12, 0.045, 0.02), vec3(0.3, 0.12, 0.045), a.g); diffuseColor.rgb = mix(diffuseColor.rgb * (0.72 + 0.56 * b.g) * mix(vec3(1.0), vec3(0.86, 0.74, 0.62), smoothstep(0.5, 1.0, b.r) * 0.35 * step(0.01, kbStW)), rust, chip); }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.92, kbStR);");
  };
}
export const hoopMaterial = (THREE) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.12 });
