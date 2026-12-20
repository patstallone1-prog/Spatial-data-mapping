// Kerbside's own geometry builder for pieces made in the owner's Spawn world.
//
// A Spawn piece describes its shape as calls on a builder, ``g``: points as tri() and quad(), with
// a pen of colour (OKLCH), roughness, metalness, emissive, opacity, a printed texture or a PBR
// surface, a crease angle for smoothing, and a transform stack. Those calls are documented in
// Spawn's public engine reference ("modeling: on g"). This file is a fresh implementation of that
// documented interface for Node -- none of Spawn's library is used -- so the owner's pieces can be
// run here and written out as glTF, in metres, for three.js.
//
// The result of build() is a list of "buckets": triangles that share one material, with their
// positions (after the transform stack), uvs, vertex colours and crease angle.

const DEG = Math.PI / 180;

//: OKLCH (l 0-1, c, h degrees) to linear sRGB.
export function oklchToLinear(l, c, h) {
  const a = c * Math.cos(h * DEG), b = c * Math.sin(h * DEG);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v) => Math.min(1, Math.max(0, v));
  return [
    clamp(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    clamp(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    clamp(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ];
}

// 4x4 column-major matrices, as plain arrays.
const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
const translation = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const scaling = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
function rotation(x, y, z) {
  // Applied x, then y, then z (each about the local axes of the stack).
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  const X = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
  const Y = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
  const Z = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  return mul(mul(Z, Y), X);
}
const apply = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

//: Runs ``draw(g)`` and returns its buckets. ``thingColor`` is the pen's colour at the start (the
//: placed thing's own colour in Spawn; a neutral grey here).
export function collect(draw, { thingColor = [0.72, 0.03, 80] } = {}) {
  const buckets = new Map();
  let pen = { color: thingColor, roughness: 1, metalness: 0, emissive: null, opacity: 1, texture: null, surface: null, meters: 1, smooth: 0.52 };
  let matrix = identity();
  const stack = [];
  const key = () => JSON.stringify([pen.roughness, pen.metalness, pen.emissive, pen.opacity, pen.texture, pen.surface, pen.surface ? pen.meters : 0, pen.smooth]);
  function bucket() {
    const k = key();
    if (!buckets.has(k)) buckets.set(k, { roughness: pen.roughness, metalness: pen.metalness, emissive: pen.emissive, opacity: pen.opacity,
      texture: pen.texture, surface: pen.surface, meters: pen.meters, smooth: pen.smooth, positions: [], uvs: [], colors: [], hasUv: false });
    return buckets.get(k);
  }
  function emit(points) {
    const b = bucket(), rgb = pen.color ? oklchToLinear(...pen.color) : [1, 1, 1];
    for (const p of points) {
      const q = apply(matrix, p);
      b.positions.push(q[0], q[1], q[2]);
      if (p.length >= 5) { b.uvs.push(p[3], p[4]); b.hasUv = true; } else b.uvs.push(0, 0);
      b.colors.push(rgb[0], rgb[1], rgb[2]);
    }
  }
  const g = {
    tri(a, b, c) { emit([a, b, c]); },
    quad(a, b, c, d) { emit([a, b, c, a, c, d]); },
    color(l, c, h) { pen.color = l === null || l === undefined ? thingColor : [l, c ?? 0, h ?? 0]; },
    roughness(v = 1) { pen.roughness = v; },
    metalness(v = 0) { pen.metalness = v; },
    emissive(l, c, h, strength = 1) { pen.emissive = l === null || l === undefined ? null : [...oklchToLinear(l, c ?? 0, h ?? 0), strength]; },
    opacity(v = 1) { pen.opacity = v; },
    texture(name) { pen.texture = name || null; },
    surface(name, meters = 1) { pen.surface = name || null; pen.meters = meters || 1; },
    smooth(angle = 0.52) { pen.smooth = angle; },
    flat() { pen.smooth = 0; },
    save() { stack.push({ matrix, pen: { ...pen } }); },
    restore() { const s = stack.pop(); if (s) { matrix = s.matrix; pen = s.pen; } },
    translate(x = 0, y = 0, z = 0) { matrix = mul(matrix, translation(x, y, z)); },
    rotate(x = 0, y = 0, z = 0) { matrix = mul(matrix, rotation(x, y, z)); },
    scale(x = 1, y = x, z = x) { matrix = mul(matrix, scaling(x, y, z)); },
    // Shapes some pieces call on g (our own, from points like everything else).
    box(min, max, bevel = 0) { boxShape(g, min, max, bevel); },
    sphere(...args) { sphereShape(g, ...args); },
  };
  draw(g);
  return [...buckets.values()].filter((b) => b.positions.length);
}

function boxShape(g, [x0, y0, z0], [x1, y1, z1]) {
  const c = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  for (const [a, b, cc, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]]) g.quad(c[a], c[b], c[cc], c[d]);
}
function sphereShape(g, centre = [0, 0, 0], r = 0.5, n = 16) {
  const [cx, cy, cz] = Array.isArray(centre) ? centre : [0, 0, 0];
  const R = typeof r === "number" ? r : 0.5;
  const p = (i, j) => { const t = (i / n) * Math.PI, f = (j / n) * 2 * Math.PI; return [cx + R * Math.sin(t) * Math.cos(f), cy + R * Math.cos(t), cz + R * Math.sin(t) * Math.sin(f)]; };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) g.quad(p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1));
}

// --- what a piece imports from "lib/mesh" -------------------------------------------------------
// build(m, draw): the mesh handle m collects the buckets. material(): a stand-in shader string (the
// pieces only edit it as text). attributes: none extra.
export function build(m, draw) { m.buckets.push(...collect(draw)); }
export function material() { return "fn meshFirst_() -> i32 { return none; }\nif (wears_) { let s = 0; }\nnormal = select(-s.normal, s.normal, c.frontFacing);"; }
export const attributes = {};
export const lods = [];
