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

//: "#rrggbb" (or "#rgb", "white") to linear sRGB.
export function hexToLinear(text) {
  let t = { white: "#ffffff", black: "#000000" }[text] || text;
  if (/^#[0-9a-f]{3}$/i.test(t)) t = `#${[...t.slice(1)].map((c) => c + c).join("")}`;
  if (!/^#[0-9a-f]{6}$/i.test(t)) throw new Error(`not a colour: ${text}`);
  return [1, 3, 5].map((i) => { const v = parseInt(t.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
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
    const b = bucket(), rgb = pen.color?.rgb || (pen.color ? oklchToLinear(...pen.color) : [1, 1, 1]);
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
    //: OKLCH, or a colour as the web writes it ("#b97142").
    color(l, c, h) { pen.color = l === null || l === undefined ? thingColor : typeof l === "string" ? { rgb: hexToLinear(l) } : [l, c ?? 0, h ?? 0]; },
    roughness(v = 1) { pen.roughness = v; },
    metalness(v = 0) { pen.metalness = v; },
    emissive(l, c, h, strength = 1) { pen.emissive = l === null || l === undefined ? null : typeof l === "string" ? ((c ?? 1) > 0 && !/^#0+$/.test(l) ? [...hexToLinear(l), c ?? 1] : null) : [...oklchToLinear(l, c ?? 0, h ?? 0), strength]; },
    opacity(v = 1) { pen.opacity = v; },
    //: ``index``: which picture of a texture that is a list of them.
    texture(name, index) { pen.texture = name ? (index === undefined ? name : `${name}#${index}`) : null; },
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
    cylinder(a, b, r = 0.5, t = r, n = 16) { cylinderShape(g, a, b, r, t, n); },
    tube(points, r, n = 8) { tubeShape(g, points, r, n); },
    torus(centre, axis, R, r, n = 24) { torusShape(g, centre, axis, R, r, n); },
    lathe(profile, n = 24) { latheShape(g, profile, n); },
    extrude(outline, depth, bevel = 0) { extrudeShape(g, outline, depth); },
    parametric(f, nu = 16, nv = nu) { sheet(g, nu, nv, (i, j) => f(i / nu, j / nv)); },
  };
  // (Every call can be followed by the next.)
  for (const k of Object.keys(g)) { const f = g[k]; g[k] = (...args) => { f(...args); return g; }; }
  //: What is drawn by ``f`` as buckets of its own, in the frame it is called in (trades.mjs).
  g.apart = (f) => { const was = { buckets: new Map(buckets), matrix, pen }; buckets.clear(); matrix = identity(); f(); const got = [...buckets.values()]; buckets.clear(); for (const [k, b] of was.buckets) buckets.set(k, b); matrix = was.matrix; pen = was.pen; return got.filter((b) => b.positions.length); };
  Object.defineProperty(g, "n", { get: () => [...buckets.values()].reduce((s, b) => s + b.positions.length / 9, 0) });
  draw(g);
  return [...buckets.values()].filter((b) => b.positions.length);
}

function boxShape(g, [x0, y0, z0], [x1, y1, z1], bevel = 0) {
  const lo = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], hi = [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)];
  const r = Math.min(bevel || 0, ...hi.map((v, i) => (v - lo[i]) * 0.49));
  if (r < 0.0015) {
    const [a0, b0, c0] = lo, [a1, b1, c1] = hi;
    const c = [[a0, b0, c0], [a1, b0, c0], [a1, b1, c0], [a0, b1, c0], [a0, b0, c1], [a1, b0, c1], [a1, b1, c1], [a0, b1, c1]];
    for (const [a, b, cc, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]]) g.quad(c[a], c[b], c[cc], c[d]);
    return;
  }
  // Six faces held in by the bevel, twelve chamfers and eight corners.
  const P = (s, k) => s.map((v, i) => (v < 0 ? lo[i] + (i === k ? 0 : r) : hi[i] - (i === k ? 0 : r)));
  const centre = lo.map((v, i) => (v + hi[i]) / 2);
  const out = (pts) => {
    const u = pts[1].map((v, i) => v - pts[0][i]), w = pts[2].map((v, i) => v - pts[0][i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const m = pts[0].map((_, i) => pts.reduce((s, p) => s + p[i], 0) / pts.length - centre[i]);
    const q = n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0 ? [...pts].reverse() : pts;
    if (q.length === 4) g.quad(...q); else g.tri(...q);
  };
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const [i, j] = [(k + 1) % 3, (k + 2) % 3], at = (a, b) => { const v = [0, 0, 0]; v[k] = s; v[i] = a; v[j] = b; return P(v, k); };
    out([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]);
    for (const t of [-1, 1]) {
      // the edge between faces k and i, along j
      const e = (face, b) => { const v = [0, 0, 0]; v[k] = s; v[i] = t; v[j] = b; return P(v, face); };
      out([e(k, -1), e(k, 1), e(i, 1), e(i, -1)]);
    }
  }
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) out([P([a, b, c], 0), P([a, b, c], 1), P([a, b, c], 2)]);
}
//: A sheet of nu by nv quads, uv over it once.
function sheet(g, nu, nv, at) {
  const p = (i, j) => { const q = at(i, j); return q.length >= 5 ? q : [...q.slice(0, 3), i / nu, j / nv]; };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) g.quad(p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1));
}
function sphereShape(g, centre = [0, 0, 0], r = 0.5, n = 16) {
  const [cx, cy, cz] = Array.isArray(centre) ? centre : [0, 0, 0];
  const [rx, ry, rz] = Array.isArray(r) ? r : typeof r === "number" ? [r, r, r] : [0.5, 0.5, 0.5];
  const p = (i, j) => { const t = (i / n) * Math.PI, f = (j / n) * 2 * Math.PI; return [cx + rx * Math.sin(t) * Math.cos(f), cy + ry * Math.cos(t), cz + rz * Math.sin(t) * Math.sin(f)]; };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) g.quad(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j));
}
const V = { sub: (a, b) => a.map((v, i) => v - b[i]), add: (a, b, k = 1) => a.map((v, i) => v + b[i] * k), cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit: (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); } };
const across = (d) => { const u = V.unit(V.cross(Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], d)); return [u, V.cross(d, u)]; };
const onRing = (c, u, w, r, a) => c.map((v, i) => v + r * (Math.cos(a) * u[i] + Math.sin(a) * w[i]));
function cylinderShape(g, a, b, r, t, n) {
  const d = V.unit(V.sub(b, a)), [u, w] = across(d), A = (k) => (k / n) * 2 * Math.PI;
  for (let k = 0; k < n; k++) {
    const p = [...onRing(a, u, w, r, A(k)), k / n, 1], q = [...onRing(a, u, w, r, A(k + 1)), (k + 1) / n, 1], e = [...onRing(b, u, w, t, A(k + 1)), (k + 1) / n, 0], f = [...onRing(b, u, w, t, A(k)), k / n, 0];
    if (r > 0 && t > 0) g.quad(p, q, e, f); else if (r > 0) g.tri(p, q, e); else if (t > 0) g.tri(p, e, f);
    if (r > 0) g.tri(a, q.slice(0, 3), p.slice(0, 3));
    if (t > 0) g.tri(b, f.slice(0, 3), e.slice(0, 3));
  }
}
function tubeShape(g, points, r, n) {
  const m = points.length; if (m < 2) return;
  const way = points.map((_, i) => V.unit(V.sub(points[Math.min(m - 1, i + 1)], points[Math.max(0, i - 1)])));
  let [u] = across(way[0]);
  const rings = points.map((p, i) => {
    // (The same side carried along, so that the tube does not twist.)
    const d = way[i], k = u.reduce((s, v, j) => s + v * d[j], 0); u = V.unit(V.add(u, d, -k));
    const w = V.cross(d, u), R = Array.isArray(r) ? r[i] : r;
    return Array.from({ length: n + 1 }, (_, j) => onRing(p, u, w, R, (j / n) * 2 * Math.PI));
  });
  for (let i = 0; i + 1 < m; i++) for (let j = 0; j < n; j++) g.quad(rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]);
  for (let j = 0; j < n; j++) { g.tri(points[0], rings[0][j + 1], rings[0][j]); g.tri(points[m - 1], rings[m - 1][j], rings[m - 1][j + 1]); }
}
function torusShape(g, c, axis, R, r, n) {
  const d = V.unit(axis), [u, w] = across(d), m = Math.max(6, Math.round(n / 3));
  const p = (i, j) => { const a = (i / n) * 2 * Math.PI, b = (j / m) * 2 * Math.PI, o = onRing([0, 0, 0], u, w, 1, a); return c.map((v, k) => v + o[k] * (R + r * Math.cos(b)) + d[k] * r * Math.sin(b)); };
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) g.quad(p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1));
}
//: ``profile``: [radius, height] from the bottom up, turned about y.
function latheShape(g, profile, n) {
  const p = (i, j) => { const [r, y] = profile[i], a = (j / n) * 2 * Math.PI; return [r * Math.cos(a), y, r * Math.sin(a)]; };
  for (let i = 0; i + 1 < profile.length; i++) for (let j = 0; j < n; j++) {
    if (profile[i][0] < 1e-6) g.tri(p(i, j), p(i + 1, j), p(i + 1, j + 1)); else if (profile[i + 1][0] < 1e-6) g.tri(p(i, j), p(i + 1, j), p(i, j + 1)); else g.quad(p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1));
  }
}
//: An outline in x and y, ``depth`` thick about z 0 (its ears cut by the longest way round: outlines here are simple).
function extrudeShape(g, outline, depth) {
  let area = 0; outline.forEach(([x, y], i) => { const [X, Y] = outline[(i + 1) % outline.length]; area += x * Y - X * y; });
  const ring = area < 0 ? [...outline].reverse() : [...outline], h = depth / 2, left = ring.map((_, i) => i);
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let guard = 0; left.length > 2 && guard < 9999; guard++) {
    const i = guard % left.length, a = ring[left[(i + left.length - 1) % left.length]], b = ring[left[i]], c = ring[left[(i + 1) % left.length]];
    if (turn(a, b, c) <= 1e-12 || left.some((k) => ![a, b, c].includes(ring[k]) && turn(a, b, ring[k]) >= 0 && turn(b, c, ring[k]) >= 0 && turn(c, a, ring[k]) >= 0)) continue;
    g.tri([...a, h], [...b, h], [...c, h]); g.tri([...c, -h], [...b, -h], [...a, -h]); left.splice(i, 1); guard = -1;
  }
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; g.quad([...a, -h], [...b, -h], [...b, h], [...a, h]); });
}

// --- what a piece imports from "lib/mesh" -------------------------------------------------------
// build(m, draw): the mesh handle m collects the buckets. material(): a stand-in shader string (the
// pieces only edit it as text). attributes: none extra.
export function build(m, draw) { m.buckets.push(...collect(draw)); }
export function material() { return "fn meshFirst_() -> i32 { return none; }\nif (wears_) { let s = 0; }\nnormal = select(-s.normal, s.normal, c.frontFacing);"; }
export const attributes = {};
export const lods = [];
