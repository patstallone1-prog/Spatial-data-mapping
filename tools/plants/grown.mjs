// Garden plants grown leaf by leaf (own work, no pictures): a boxwood dome, a hydrangea in flower
// and a clump of lavender. Vertex coloured, two triangles a leaf, two variants each (nodes v0, v1),
// each standing on its foot at the origin, in metres.
//
//     node tools/plants/grown.mjs docs/city/models/plants     (needs @gltf-transform/core)
import { Document, NodeIO } from "@gltf-transform/core";
import path from "node:path";

const out = process.argv[2];
const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const lin = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255].map((v) => { const u = v / 255; return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; });
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const dirOn = (r) => { const y = 1 - 2 * r(), t = 2 * Math.PI * r(), s = Math.sqrt(1 - y * y); return [Math.cos(t) * s, y, Math.sin(t) * s]; };
const across = (n, r) => { const t = unit(cross(n, dirOn(r))); return [t, cross(n, t)]; };
const times = (c, k) => c.map((x) => x * k);

function sink() {
  const P = [], N = [], C = [], I = [];
  const v = (p, n, c) => { P.push(...p); N.push(...n); C.push(...c); return P.length / 3 - 1; };
  return {
    P, N, C, I,
    //: A leaf from its foot along ``dir``, folded along its rib, pointed; ``n``: the light it takes.
    leaf(at, dir, side, len, wide, col, n, fold = 0.18) {
      const up = unit(cross(side, dir)), m = add(at, dir, len * 0.45), tip = add(add(at, dir, len), up, -len * 0.12);
      const a = v(at, n, times(col, 0.72)), l = v(add(add(m, side, wide / 2), up, wide * fold), n, col), t = v(tip, n, col), r = v(add(add(m, side, -wide / 2), up, wide * fold), n, col);
      // (Wound to face the way it is lit: a two-sided face seen from behind takes its normal turned.)
      if (up[0] * n[0] + up[1] * n[1] + up[2] * n[2] >= 0) I.push(a, r, l, l, r, t); else I.push(a, l, r, l, t, r);
    },
    stem(a, b, w, col) {
      const d = unit(add(b, a, -1)), s = unit(cross(d, [0.3, 0.1, 0.95])), n = [0, 1, 0];
      for (const k of [s, cross(d, s)]) {
        const i = [v(add(a, k, w / 2), n, col), v(add(a, k, -w / 2), n, col), v(add(b, k, -w / 3), n, col), v(add(b, k, w / 3), n, col)];
        I.push(i[0], i[1], i[2], i[0], i[2], i[3]);
      }
    },
    //: The dark inside a plant, so it is never seen through.
    blob(at, r, squash, col, seg = 7, rows = 4) {
      const base = P.length / 3;
      for (let j = 0; j <= rows; j += 1) for (let k = 0; k < seg; k += 1) {
        const a = Math.PI * j / rows, b = 2 * Math.PI * k / seg, n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
        v([at[0] + n[0] * r, at[1] + n[1] * r * squash, at[2] + n[2] * r], n, times(col, 0.55 + 0.45 * (n[1] + 1) / 2));
      }
      for (let j = 0; j < rows; j += 1) for (let k = 0; k < seg; k += 1) {
        const a = base + j * seg + k, b = base + j * seg + (k + 1) % seg;
        I.push(a, b, a + seg, b, b + seg, a + seg);
      }
    },
  };
}

function boxwood(seed) {
  const g = sink(), r = rng(seed), R = 0.23, greens = [0x54793a, 0x648b45, 0x769c55, 0x486b35, 0x88ad60].map(lin);
  g.blob([0, R * 0.95, 0], R * 0.76, 0.98, lin(0x34502a));
  for (let i = 0; i < 1400; i += 1) {
    const n = dirOn(r);
    if (n[1] < -0.75) { i -= 1; continue; }
    const grow = r(), d = R * (0.84 + 0.2 * grow + 0.05 * Math.sin(n[0] * 9 + n[2] * 7 + seed));
    const at = [n[0] * d, R * 0.95 + n[1] * d * 0.98, n[2] * d], [s, t] = across(n, r), dir = unit(add(t, n, 0.1 + 0.6 * r()));
    g.leaf(at, dir, s, 0.046 + 0.014 * r(), 0.03 + 0.008 * r(), times(greens[i % 5], (0.6 + 0.5 * grow) * (0.75 + 0.3 * (n[1] + 1) / 2)), unit(add(n, [0, 0.5, 0])));
  }
  return g;
}

function hydrangea(seed, bloom) {
  const g = sink(), r = rng(seed), greens = [0x4a7030, 0x5a8238, 0x3d6029, 0x6a9146].map(lin), B = bloom.map(lin), heads = [];
  for (let i = 0; i < 9; i += 1) { const a = i * 2.4 + r(), k = Math.sqrt((i + 0.4) / 9) * 0.24; heads.push([Math.cos(a) * k, 0.42 - k * 0.55 + r() * 0.05, Math.sin(a) * k]); }
  for (const [i, h] of heads.entries()) {
    g.stem([h[0] * 0.15, 0, h[2] * 0.15], h, 0.007, lin(0x6b6a3a));
    const away = unit([h[0], 0.22, h[2]]);
    for (let j = 0; j < 15; j += 1) {
      const f = 0.22 + 0.72 * r(), at = [h[0] * (0.15 + 0.85 * f), h[1] * f, h[2] * (0.15 + 0.85 * f)], a = r() * 6.28;
      const dir = unit([Math.cos(a) + away[0] * 0.8, 0.25 + 0.3 * r(), Math.sin(a) + away[2] * 0.8]), side = unit(cross(dir, [0, 1, 0]));
      g.leaf(at, dir, side, 0.085 + 0.045 * r(), 0.055 + 0.02 * r(), times(greens[(i + j) % 4], 0.55 + 0.55 * f), unit([dir[0] * 0.4, 1, dir[2] * 0.4]), 0.12);
    }
    if (i % 5 === 4) continue;      // (a shoot with no flower yet)
    const rad = 0.058 + 0.018 * r(), c0 = B[i % B.length];
    g.blob(h, rad * 0.8, 0.8, times(c0, 0.5), 6, 3);
    for (let j = 0; j < 46; j += 1) {
      const n = dirOn(r);
      if (n[1] < -0.45) { j -= 1; continue; }
      const p = [h[0] + n[0] * rad, h[1] + n[1] * rad * 0.82, h[2] + n[2] * rad], [s, t] = across(n, r), w = 0.0125, k = 0.78 + 0.35 * r();
      const c = c0.map((x) => Math.min(1, x * k + 0.02));
      for (const [q, u] of [[s, t], [t, s]]) g.leaf(add(p, q, -w), unit(add(q, n, 0.12)), u, w * 2, w * 1.35, c, n, 0.05);
    }
  }
  return g;
}

function lavender(seed) {
  const g = sink(), r = rng(seed), leaves = [0x7d8f6d, 0x8d9f7c, 0x6c7f5e].map(lin), flowers = [0x8263c8, 0x9a7ade, 0x7352b4].map(lin);
  for (let i = 0; i < 230; i += 1) {
    const a = r() * 6.28, sp = Math.sqrt(r()) * 0.09, lean = 0.25 + r() * 0.9, dir = unit([Math.cos(a) * lean, 1, Math.sin(a) * lean]);
    g.leaf([Math.cos(a) * sp, 0.01 + r() * 0.09, Math.sin(a) * sp], dir, unit(cross(dir, [0, 1, 0.01])), 0.07 + 0.08 * r(), 0.0075, times(leaves[i % 3], 0.6 + 0.5 * r()), unit([dir[0], 1.2, dir[2]]));
  }
  for (let i = 0; i < 40; i += 1) {
    const a = i * 2.4, sp = Math.sqrt((i + 0.5) / 40), lean = sp * 0.62, dir = unit([Math.cos(a) * lean, 1, Math.sin(a) * lean]);
    const foot = [Math.cos(a) * sp * 0.06, 0.04, Math.sin(a) * sp * 0.06], L = 0.27 + 0.1 * r();
    g.stem(foot, add(foot, dir, L), 0.0035, lin(0x8a9a70));
    for (let j = 0; j < 15; j += 1) {
      const f = 1 - j * 0.0173 / L - (j > 11 ? 0.05 : 0), b = j * 2.4, u = unit([Math.cos(b), 0.55, Math.sin(b)]);
      g.leaf(add(foot, dir, L * f), u, unit(cross(u, dir)), 0.017 + 0.004 * r(), 0.014, times(flowers[(i + j) % 3], 0.8 + 0.4 * r()), unit([u[0], 0.8, u[2]]), 0.2);
    }
  }
  return g;
}

const plants = {
  boxwood: [boxwood(3), boxwood(8)],
  "hydrangea-blue": [hydrangea(5, [0x8ea4e0, 0x9fb4ea, 0x7f8fd6]), hydrangea(12, [0x9aa8e4, 0xb1a3e2])],
  "hydrangea-pink": [hydrangea(21, [0xe39ab4, 0xeeb2c4, 0xd9819f]), hydrangea(27, [0xf3efe4, 0xe9ecd8])],
  lavender: [lavender(2), lavender(9)],
};
const io = new NodeIO(), sheet = {};
for (const [name, list] of Object.entries(plants)) {
  const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
  const material = doc.createMaterial(name).setRoughnessFactor(0.8).setMetallicFactor(0).setDoubleSided(true);
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  sheet[name] = list.map((g, i) => {
    let low = Infinity, h = 0, w = 0;
    for (let k = 1; k < g.P.length; k += 3) low = Math.min(low, g.P[k]);
    for (let k = 1; k < g.P.length; k += 3) { g.P[k] -= low + 0.004; h = Math.max(h, g.P[k]); w = Math.max(w, 2 * Math.hypot(g.P[k - 1], g.P[k + 1])); }
    const n = g.C.length / 3, col = new Uint8Array(n * 4).fill(255);
    for (let k = 0; k < n; k += 1) for (let c = 0; c < 3; c += 1) col[k * 4 + c] = Math.round(Math.max(0, Math.min(1, g.C[k * 3 + c])) * 255);
    const prim = doc.createPrimitive().setMaterial(material).setIndices(acc("SCALAR", new Uint16Array(g.I)))
      .setAttribute("POSITION", acc("VEC3", new Float32Array(g.P))).setAttribute("NORMAL", acc("VEC3", new Float32Array(g.N))).setAttribute("COLOR_0", acc("VEC4", col).setNormalized(true));
    scene.addChild(doc.createNode(`v${i}`).setMesh(doc.createMesh().addPrimitive(prim)));
    return { h: +h.toFixed(2), w: +w.toFixed(2), tris: g.I.length / 3 };
  });
  await io.write(path.join(out, `${name}.glb`), doc);
}
console.log(JSON.stringify(sheet));
