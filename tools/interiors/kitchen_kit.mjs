#!/usr/bin/env node
// Fitted kitchens and bathroom glass as pieces of real cabinet sizes (docs/230-homes.md): there is no free
// model set of built-in cabinets with a license we may use, so these are built once, from panels with
// Poly Haven's CC0 veneers, and stored as models like every other piece.
//   node tools/interiors/kitchen_kit.mjs --out DIR --surfaces DIR
import fs from "node:fs";
import path from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRMaterialsTransmission } from "@gltf-transform/extensions";
import { dedup, join, prune, weld } from "@gltf-transform/functions";
import sharp from "sharp";
const HERE = path.dirname(new URL(import.meta.url).pathname), arg = (k) => process.argv[process.argv.indexOf(`--${k}`) + 1], OUT = arg("out"), SURF = arg("surfaces");
fs.mkdirSync(OUT, { recursive: true });
const rgb = (h) => [1, 3, 5].map((i) => ((parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2)), io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const veneer = async (name, tint) => { const t = [1, 3, 5].map((i) => parseInt(tint.slice(i, i + 2), 16)); const { data, info } = await sharp(path.join(SURF, `${name}_diff.jpg`)).resize(512, 512).greyscale().raw().toBuffer({ resolveWithObject: true }); let m = 0; for (const v of data) m += v; m /= data.length; const out = Buffer.alloc(info.width * info.height * 3); for (let i = 0; i < data.length; i += 1) for (let c = 0; c < 3; c += 1) out[i * 3 + c] = Math.max(0, Math.min(255, t[c] * (1 + ((data[i] - m) / m) * 1.5))); return sharp(out, { raw: { width: 512, height: 512, channels: 3 } }).jpeg({ quality: 84 }).toBuffer(); };
// Tiles 15 x 7.5 cm in a running bond, each a shade of its own: one picture is 60 x 60 cm.
const tiles = async (color, grout) => { const t = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)); let s = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${grout}"/>`; for (let r = 0; r < 8; r += 1) for (let c = -1; c < 4; c += 1) { const k = 1 + ((((r * 7 + ((c + 4) % 4) * 13) % 9) - 4) * 0.008); s += `<rect x="${c * 128 + (r % 2) * 64 + 1.5}" y="${r * 64 + 1.5}" width="125" height="61" rx="3" fill="rgb(${t.map((v) => Math.min(255, Math.round(v * k))).join(",")})"/><rect x="${c * 128 + (r % 2) * 64 + 3}" y="${r * 64 + 2.5}" width="122" height="5" rx="2" fill="#fff" opacity=".25"/>`; } return sharp(Buffer.from(`${s}</svg>`)).jpeg({ quality: 86 }).toBuffer(); };
// Engineered stone: a pale ground with soft veins.
const stone = async (ground, vein, n) => { let s = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><filter id="f"><feGaussianBlur stdDeviation="1.6"/></filter><filter id="g"><feGaussianBlur stdDeviation="7"/></filter><rect width="512" height="512" fill="${ground}"/>`, q = n * 7919 + 1; const r = () => ((q = (q * 16807) % 2147483647) / 2147483647); for (let i = 0; i < n; i += 1) { const y = r() * 512, a = (r() - 0.5) * 260, d = `M -20 ${y} C 140 ${y + a}, 300 ${y - a * 0.6}, 540 ${y + a * 0.4}`; s += `<path d="${d}" stroke="${vein}" stroke-width="${9 + r() * 16}" opacity=".10" fill="none" filter="url(#g)"/><path d="${d}" stroke="${vein}" stroke-width="${0.6 + r() * 1.6}" opacity=".42" fill="none" filter="url(#f)"/>`; } return sharp(Buffer.from(`${s}</svg>`)).jpeg({ quality: 88 }).toBuffer(); };

const FINISH = {
  white: { door: "#e9e7e0", shaker: true, metal: "#a98748", top: ["#eeece7", "#9b978f", 7], splash: ["#f4f2ec", "#cfcbc2"] },
  sage: { door: "#8b9a86", shaker: true, metal: "#a98748", top: ["#efede8", "#a59f92", 5], splash: ["#efe9da", "#cdc5b4"] },
  navy: { door: "#2e3d50", shaker: true, metal: "#b3925a", top: ["#f0efec", "#8e9297", 9], splash: ["#f5f4f1", "#bfc2c4"] },
  oak: { door: "#b98f5f", wood: "oak_veneer_01", metal: "#26282a", top: ["#33363a", "#767b80", 5], splash: ["#dcdfdd", "#b4b8b6"] },
  walnut: { door: "#7d573a", wood: "american_walnut_veneer", metal: "#b3925a", top: ["#e8e4dc", "#a2998a", 6], splash: ["#eae6dd", "#c6c0b4"] },
  cream: { door: "#ddd2ba", shaker: true, metal: "#4a4a48", top: ["#b98f5f", null, 0], splash: ["#dfe5dd", "#b9c2b8"] },
};
//: ``--only kit_art_``: those pieces alone.
const list = {}, ONLY = process.argv.includes("--only") ? arg("only") : "";
async function piece(id, kind, finish, build, meta = {}) {
  if (ONLY && !id.startsWith(ONLY)) return;
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(), F = FINISH[finish] || FINISH.white, mats = {};
  const tex = (name, bytes) => doc.createTexture(name).setImage(bytes).setMimeType("image/jpeg");
  const mat = (k) => mats[k];
  const make = (k, color, rough, metal = 0, image = null) => { const m = doc.createMaterial(k).setBaseColorFactor([...(image ? [1, 1, 1] : rgb(color)), 1]).setRoughnessFactor(rough).setMetallicFactor(metal); if (image) m.setBaseColorTexture(tex(k, image)); mats[k] = m; return m; };
  make("door", F.door, 0.48, 0, F.wood ? await veneer(F.wood, F.door) : null);
  make("metal", F.metal, 0.3, 0.85); make("steel", "#b9bcbd", 0.28, 0.85); make("dark", "#1a1b1c", 0.6); make("toe", "#2b2a28", 0.8); make("white", "#f2f1ed", 0.22); if (meta.mat) make("mat", meta.mat, 1, 0, await veneer("waffle_pique_cotton", meta.mat));
  if (meta.sign) make("sign", "#c9a55c", 0.35, 0.3, await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="96"><rect width="64" height="96" fill="#c2a05a"/><text x="32" y="74" font-size="74" font-weight="bold" font-family="Helvetica, Arial" text-anchor="middle" fill="#1d1a16">${meta.sign}</text></svg>`)).jpeg({ quality: 90 }).toBuffer());
  if (meta.art) { make("art", "#ffffff", 0.7, 0, await sharp(meta.art).resize(512, 512, { fit: "fill" }).jpeg({ quality: 84 }).toBuffer()); make("mount", "#f3efe6", 0.95); make("frame", "#6b4a31", 0.5); }
  make("top", F.top[0], 0.24, 0, F.top[1] ? await stone(...F.top) : await veneer("oak_veneer_01", F.top[0]));
  make("splash", F.splash[0], 0.18, 0, await tiles(...F.splash));
  const glass = doc.createMaterial("glass").setBaseColorFactor([0.8, 0.9, 0.9, 0.18]).setAlphaMode("BLEND").setRoughnessFactor(0.05).setMetallicFactor(0); mats.glass = glass;
  const geo = {};
  const quad = (m, p, n, uv) => { const g = (geo[m] ??= { pos: [], nor: [], uv: [], idx: [] }), b = g.pos.length / 3; for (let i = 0; i < 4; i += 1) { g.pos.push(...p[i]); g.nor.push(...n); g.uv.push(...uv[i]); } g.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  // A box by its middle foot; the picture on it in metres (``s`` of them a tile), grain up, or along when ``lie``.
  const box = (m, w, h, d, x, y, z, { s = 0.6, lie = false, fit = false } = {}) => {
    const X = [x - w / 2, x + w / 2], Y = [y, y + h], Z = [z - d / 2, z + d / 2], o = (x * 0.37 + y * 0.21 + z * 0.13) % 1;
    const face = (n, pts, uw, uh) => { if (fit) { quad(m, pts, n, n[2] === 1 ? [[0, 1], [1, 1], [1, 0], [0, 0]] : [[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01]]); return; } const U = uw / s, V = uh / s; quad(m, pts, n, lie ? [[o, 0], [o, U], [o + V, U], [o + V, 0]] : [[o, V], [o + U, V], [o + U, 0], [o, 0]]); };
    face([0, 0, 1], [[X[0], Y[0], Z[1]], [X[1], Y[0], Z[1]], [X[1], Y[1], Z[1]], [X[0], Y[1], Z[1]]], w, h);
    face([0, 0, -1], [[X[1], Y[0], Z[0]], [X[0], Y[0], Z[0]], [X[0], Y[1], Z[0]], [X[1], Y[1], Z[0]]], w, h);
    face([1, 0, 0], [[X[1], Y[0], Z[1]], [X[1], Y[0], Z[0]], [X[1], Y[1], Z[0]], [X[1], Y[1], Z[1]]], d, h);
    face([-1, 0, 0], [[X[0], Y[0], Z[0]], [X[0], Y[0], Z[1]], [X[0], Y[1], Z[1]], [X[0], Y[1], Z[0]]], d, h);
    face([0, 1, 0], [[X[0], Y[1], Z[1]], [X[1], Y[1], Z[1]], [X[1], Y[1], Z[0]], [X[0], Y[1], Z[0]]], w, d);
    face([0, -1, 0], [[X[0], Y[0], Z[0]], [X[1], Y[0], Z[0]], [X[1], Y[0], Z[1]], [X[0], Y[0], Z[1]]], w, d);
  };
  // A round bar from a to b.
  const rod = (m, a, b, r, k = 10) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d), t = d.map((v) => v / L), up = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]], ul = Math.hypot(...u); for (let i = 0; i < 3; i += 1) u[i] /= ul; const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const g = (geo[m] ??= { pos: [], nor: [], uv: [], idx: [] }), base = g.pos.length / 3; for (let i = 0; i <= k; i += 1) { const q = (i / k) * 2 * Math.PI, n = [0, 1, 2].map((c) => u[c] * Math.cos(q) + v[c] * Math.sin(q)); for (const p of [a, b]) { g.pos.push(p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r); g.nor.push(...n); g.uv.push(i / k, p === a ? 0 : 1); } if (i < k) { const j = base + i * 2; g.idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3); } }
    for (const [p, s] of [[a, -1], [b, 1]]) { const c = g.pos.length / 3; g.pos.push(...p); g.nor.push(...t.map((q) => q * s)); g.uv.push(0, 0); for (let i = 0; i <= k; i += 1) { const q = (i / k) * 2 * Math.PI; g.pos.push(...[0, 1, 2].map((e) => p[e] + (u[e] * Math.cos(q) + v[e] * Math.sin(q)) * r)); g.nor.push(...t.map((e) => e * s)); g.uv.push(0, 0); if (i < k) g.idx.push(c, ...(s > 0 ? [c + i + 1, c + i + 2] : [c + i + 2, c + i + 1])); } }
  };
  // A cabinet front w x h, its face at z: a frame round a sunk panel (shaker) or one slab; with its handle.
  const front = (w, h, x, y, z, handle = "pull") => {
    const g = 0.0025, W = w - 2 * g, H = h - 2 * g, yy = y + g;
    if (F.shaker && h > 0.24) { const r = 0.058; box("door", W, r, 0.02, x, yy, z + 0.01); box("door", W, r, 0.02, x, yy + H - r, z + 0.01); for (const e of [-1, 1]) box("door", r, H - 2 * r, 0.02, x + e * (W / 2 - r / 2), yy + r, z + 0.01); box("door", W - 2 * r, H - 2 * r, 0.008, x, yy + r, z + 0.004); } else box("door", W, H, 0.02, x, yy, z + 0.01);
    const zz = z + 0.045; let a; let b;
    if (handle === "pull") { const l = Math.min(0.16, W * 0.4), yh = h > 0.24 ? y + h - 0.045 : y + h / 2; a = [x - l, yh, zz]; b = [x + l, yh, zz]; } else if (handle === "left" || handle === "right" || handle === "low-left" || handle === "low-right") { const xh = x + (handle.endsWith("left") ? -1 : 1) * (W / 2 - 0.03), yh = handle.startsWith("low") ? y + 0.13 : y + h - 0.13; a = [xh, yh - 0.075, zz]; b = [xh, yh + 0.075, zz]; } else return;
    rod("metal", a, b, 0.006); for (const p of [a, b]) { const q = p.map((v, i) => v + (i === 2 ? 0 : (a[i] + b[i]) / 2 - v) * 0.15); rod("metal", q, [q[0], q[1], z + 0.018], 0.0045, 8); }
  };
  const base = (w, { top = true, d = 0.58 } = {}) => { box("toe", w, 0.1, d - 0.06, 0, 0, -0.03); box("dark", w - 0.002, top ? 0.78 : 0.56, d, 0, 0.1, 0); for (const e of [-1, 1]) box("door", 0.018, 0.78, d, e * (w / 2 - 0.009), 0.1, 0.0005); if (top) box("top", w, 0.035, d + 0.045, 0, 0.88, 0.0225, { s: 1.4, lie: true }); };
  build({ box, rod, front, base, quad, F });
  for (const [m, g] of Object.entries(geo)) { const A = (arr, type, C = Float32Array) => doc.createAccessor().setType(type).setArray(new C(arr)).setBuffer(buf); scene.addChild(doc.createNode(m).setMesh(doc.createMesh(m).addPrimitive(doc.createPrimitive().setAttribute("POSITION", A(g.pos, "VEC3")).setAttribute("NORMAL", A(g.nor, "VEC3")).setAttribute("TEXCOORD_0", A(g.uv, "VEC2")).setIndices(A(g.idx, "SCALAR", Uint16Array)).setMaterial(mat(m))))); }
  void KHRMaterialsTransmission; await doc.transform(weld(), dedup(), join(), prune()); await io.write(path.join(OUT, `${id}.glb`), doc);
  const lo = [9, 9, 9], hi = [-9, -9, -9]; let t = 0; for (const g of Object.values(geo)) { t += g.idx.length / 3; g.pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }); }
  list[id] = { kind, name: `${finish} ${kind}`, size: [0, 1, 2].map((i) => +(hi[i] - lo[i]).toFixed(3)), low: lo.map((v) => +v.toFixed(3)), triangles: t, finish, ...(meta.top ? { top: meta.top } : {}), ...(meta.credit ? { credit: meta.credit, page: meta.page } : {}) };
}
const Z = 0.29; // the cabinet's face: half of its 58 cm
for (const fin of Object.keys(FINISH)) {
  for (const w of [0.4, 0.6, 0.8]) await piece(`kit_${fin}_base${w * 100}`, "kitchen_base", fin, ({ front, base }) => { base(w); if (w < 0.5) { for (const [y, h] of [[0.1, 0.31], [0.41, 0.25], [0.66, 0.22]]) front(w, h, 0, y, Z); } else { front(w, 0.18, 0, 0.7, Z); if (w > 0.7) { front(w / 2, 0.6, -w / 4, 0.1, Z, "right"); front(w / 2, 0.6, w / 4, 0.1, Z, "left"); } else front(w, 0.6, 0, 0.1, Z, "right"); } });
  await piece(`kit_${fin}_sink80`, "kitchen_sink", fin, ({ box, rod, front, base }) => {
    const w = 0.8; base(w, { top: false }); front(w / 2, 0.78, -w / 4, 0.1, Z, "right"); front(w / 2, 0.78, w / 4, 0.1, Z, "left");
    // the top round the basin, the basin under it
    const bw = 0.56, bd = 0.38, y = 0.88; box("top", w, 0.035, 0.1225, 0, y, 0.25, { s: 1.4, lie: true }); box("top", w, 0.035, 0.1225, 0, y, -0.2287, { s: 1.4, lie: true }); for (const e of [-1, 1]) box("top", (w - bw) / 2, 0.035, bd, e * (w / 2 - (w - bw) / 4), y, 0.005, { s: 1.4, lie: true });
    box("steel", bw + 0.02, 0.004, bd + 0.02, 0, y - 0.19, 0.005); for (const e of [-1, 1]) { box("steel", 0.006, 0.19, bd, e * (bw / 2 - 0.001), y - 0.188, 0.005); box("steel", bw, 0.19, 0.006, 0, y - 0.188, 0.005 + e * (bd / 2 - 0.001)); } rod("dark", [0, y - 0.1855, 0.005], [0, y - 0.1835, 0.005], 0.035, 16);
    // a gooseneck tap
    const x0 = 0, z0 = -0.235; rod("metal", [x0, y + 0.035, z0], [x0, y + 0.05, z0], 0.026, 16); let p = [x0, y + 0.05, z0], q = [x0, y + 0.29, z0]; rod("metal", p, q, 0.012, 12); for (let i = 1; i <= 8; i += 1) { const a = (i / 8) * Math.PI, n = [x0, y + 0.29 + Math.sin(a) * 0.085, z0 + 0.085 - Math.cos(a) * 0.085]; rod("metal", q, n, 0.012, 12); q = n; } rod("metal", q, [q[0], q[1] - 0.06, q[2]], 0.014, 12); rod("metal", [x0 + 0.02, y + 0.075, z0], [x0 + 0.095, y + 0.1, z0], 0.006, 8);
  }, { top: 0.915 });
  await piece(`kit_${fin}_dish60`, "dishwasher", fin, ({ box, rod, base }) => { base(0.6); box("steel", 0.594, 0.775, 0.022, 0, 0.103, Z + 0.011); rod("steel", [-0.24, 0.8, Z + 0.055], [0.24, 0.8, Z + 0.055], 0.009, 12); for (const e of [-0.22, 0.22]) rod("steel", [e, 0.8, Z + 0.055], [e, 0.8, Z + 0.02], 0.006, 8); });
  await piece(`kit_${fin}_corner`, "kitchen_base", fin, ({ box, base }) => { base(0.625, { d: 0.58 }); box("door", 0.625, 0.78, 0.02, 0, 0.1, Z + 0.01); });
  for (const w of [0.4, 0.6, 0.8]) await piece(`kit_${fin}_upper${w * 100}`, "kitchen_upper", fin, ({ box, front }) => { box("door", w, 0.76, 0.32, 0, 0, 0); if (w > 0.7) { front(w / 2, 0.76, -w / 4, 0, 0.16, "low-right"); front(w / 2, 0.76, w / 4, 0, 0.16, "low-left"); } else front(w, 0.76, 0, 0, 0.16, "low-right"); });
  await piece(`kit_${fin}_tall60`, "pantry_cabinet", fin, ({ box, front }) => { box("toe", 0.6, 0.1, 0.52, 0, 0, -0.03); box("door", 0.6, 2.08, 0.58, 0, 0.1, 0); front(0.6, 1.28, 0, 0.1, Z, "right"); front(0.6, 0.8, 0, 1.38, Z, "low-right"); });
  for (const w of [0.4, 0.6, 0.8]) await piece(`kit_${fin}_splash${w * 100}`, "backsplash", fin, ({ box }) => box("splash", w, 0.5, 0.01, 0, 0, 0));
  for (const w of [1.2, 1.5, 2.0]) await piece(`kit_${fin}_island${w * 100}`, "kitchen_island", fin, ({ box, front }) => {
    const d = 0.62, z = w < 1.4 ? -0.01 : -0.16; /* the small one has no side to sit at */ box("toe", w - 0.1, 0.1, d - 0.1, 0, 0, z); box("door", w - 0.06, 0.78, d, 0, 0.1, z); const n = Math.round((w - 0.06) / 0.48), c = (w - 0.06) / n; for (let i = 0; i < n; i += 1) { const x = -(w - 0.06) / 2 + (i + 0.5) * c; if (i % 2) for (const [y, h] of [[0.1, 0.31], [0.41, 0.25], [0.66, 0.22]]) front(c, h, x, y, z - d / 2 - 0.02, "none"); else front(c, 0.78, x, 0.1, z - d / 2 - 0.02, "none"); }
    box("top", w, 0.04, w < 1.4 ? 0.68 : 0.98, 0, 0.88, 0.0, { s: 1.4, lie: true });
  });
  for (const w of [0.6, 0.8, 1.2]) await piece(`kit_${fin}_vanity${w * 100}`, "bath_sink", fin, ({ box, rod, front }) => {
    const d = 0.48, basins = w > 1 ? [-0.29, 0.29] : [0]; box("toe", w - 0.06, 0.1, d - 0.08, 0, 0, -0.03); box("door", w, 0.7, d, 0, 0.1, 0); for (let k = 0; k < (w > 1 ? 4 : 2); k += 1) { const c = w / (w > 1 ? 4 : 2); front(c, 0.66, -w / 2 + (k + 0.5) * c, 0.12, d / 2, k % 2 ? "left" : "right"); } box("top", w + 0.02, 0.03, d + 0.035, 0, 0.8, 0.015, { s: 1.4, lie: true }); box("top", w + 0.02, 0.09, 0.015, 0, 0.83, -d / 2 + 0.0075, { s: 1.4, lie: true });
    for (const X of basins) { const r = 1, h = 0.09, y = 0.83; const bw = 0.46, bd = 0.32, t = 0.014; box("white", bw, 0.012, bd, X, y, 0.02); for (const e of [-1, 1]) { box("white", t, h * r, bd, X + e * (bw / 2 - t / 2), y, 0.02); box("white", bw - 2 * t, h * r, t, X, y, 0.02 + e * (bd / 2 - t / 2)); } rod("steel", [X, y + 0.012, 0.02], [X, y + 0.0145, 0.02], 0.022, 14); }
    const z0 = -0.17; for (const X of basins) { rod("metal", [X, 0.83, z0], [X, 1.03, z0], 0.012, 12); rod("metal", [X, 1.02, z0], [X, 1.0, z0 + 0.13], 0.01, 12); rod("metal", [X + 0.012, 0.96, z0], [X + 0.07, 0.985, z0], 0.005, 8); }
  }, { top: 0.83 });
}
for (const [n, c] of [["white", "#eceae3"], ["sage", "#a3ae9c"], ["sand", "#cdbfa6"], ["grey", "#9ea2a3"]]) await piece(`kit_mat_${n}`, "bath_mat", "white", ({ box }) => { box("mat", 0.8, 0.014, 0.5, 0, 0, 0, { s: 0.3 }); for (const e of [-1, 1]) box("mat", 0.8, 0.018, 0.03, 0, 0, e * 0.2, { s: 0.3 }); }, { mat: c });
await piece("kit_mat_door", "door_mat", "white", ({ box }) => { box("mat", 1.1, 0.014, 0.66, 0, 0, 0, { s: 0.3 }); }, { mat: "#5b5148" });
// Letter boxes for a house of flats: a case with rows of small doors, each with its slot and its lock.
await piece("kit_letterboxes", "letterboxes", "white", ({ box, rod }) => { const C = 4, R = 4, cw = 0.27, ch = 0.16, W = C * cw + 0.05, Hh = R * ch + 0.05; box("metal", W, Hh, 0.14, 0, 0, 0); for (let r = 0; r < R; r += 1) for (let c = 0; c < C; c += 1) { const x = (c - (C - 1) / 2) * cw, y = 0.025 + r * ch; box("white", cw - 0.012, ch - 0.012, 0.012, x, y + 0.006, 0.074); box("dark", 0.15, 0.012, 0.003, x, y + ch * 0.68, 0.081); rod("metal", [x + cw * 0.34, y + ch * 0.3, 0.08], [x + cw * 0.34, y + ch * 0.3, 0.088], 0.009, 10); } });
// Numbers and letters of brass for the flats: one a piece, two side by side make 2B.
for (const c of "0123456789ABCDEFGHIJKL") await piece(`kit_plate_${c}`, "door_number", "white", ({ box }) => { box("sign", 0.05, 0.075, 0.006, 0, 0, 0, { fit: true }); }, { sign: c });
// Pictures by painters long dead (CC0, Art Institute of Chicago), behind a mount, in a frame.
if (arg("art") && process.argv.includes("--art")) { const art = JSON.parse(fs.readFileSync(path.join(arg("art"), "art.json"))); const KEEP = [10926, 111436, 14620, 16487, 16549, 16568, 16571, 19018, 20684, 24645, 27992, 28560, 4368, 4371, 64818, 76395, 76571, 81551, 87008, 87088, 889, 68792, 6658], SMALL = [4378, 4374, 11050, 11054, 874, 90048, 97933, 14598, 81537, 4796, 109938, 69780, 38666, 16794, 30928, 8991, 125577, 104328, 27943, 19339, 13506, 4783, 109926, 44017, 196328, 28849, 3015, 240488, 14561, 138, 16617, 64957, 21682, 895, 51719, 144340, 65011, 54071, 159063, 56905, 16146];
  for (const [i, id] of [...KEEP, ...SMALL].entries()) { const r = art[id].ratio, long = (i < KEEP.length ? [0.62, 0.84, 1.02] : [0.44, 0.56, 0.56, 0.72])[i % (i < KEEP.length ? 3 : 4)], w = r > 1 ? long : long * r, h = r > 1 ? long / r : long, m = i % 4 === 1 ? 0 : 0.05, f = 0.024, W = w + 2 * (m + f), Hh = h + 2 * (m + f), tone = ["dark", "top", "frame", "metal"][i % 4];
    await piece(`kit_art_${id}`, "wall_art", "cream", ({ box }) => { for (const e of [-1, 1]) { box(tone, f, Hh, 0.03, e * (W / 2 - f / 2), 0, 0); } box(tone, W - 2 * f, f, 0.03, 0, 0, 0); box(tone, W - 2 * f, f, 0.03, 0, Hh - f, 0); if (m) box("mount", W - 2 * f, Hh - 2 * f, 0.008, 0, f, -0.004); box("art", w, h, 0.004, 0, f + m, 0.002, { fit: true }); }, { art: path.join(arg("art"), `${id}.jpg`), credit: `${art[id].title}, ${art[id].artist || "unknown"}, Art Institute of Chicago (CC0)`, page: art[id].source }); } }
await piece("kit_hood", "range_hood", "white", ({ box }) => { box("steel", 0.62, 0.06, 0.46, 0, 0, 0); box("dark", 0.5, 0.004, 0.36, 0, -0.003, 0); box("steel", 0.3, 0.72, 0.26, 0, 0.06, -0.1); });
await piece("kit_shower90", "shower", "white", ({ box, rod }) => {
  const w = 0.9, d = 0.9, H = 2.0; box("white", w, 0.05, d, 0, 0, 0); box("white", w - 0.1, 0.004, d - 0.1, 0, 0.05, 0); rod("steel", [0, 0.054, 0], [0, 0.057, 0], 0.05, 16);
  box("glass", 0.008, H - 0.1, d - 0.02, w / 2 - 0.02, 0.05, 0); box("glass", w * 0.4, H - 0.1, 0.008, w * 0.28, 0.05, d / 2 - 0.02); for (const y of [0.05, H - 0.05]) { box("steel", 0.02, 0.02, d, w / 2 - 0.02, y, 0); box("steel", w, 0.02, 0.02, 0, y, d / 2 - 0.02); }
  rod("steel", [-0.12, 1.0, -d / 2 + 0.05], [-0.12, 2.02, -d / 2 + 0.05], 0.011, 12); rod("steel", [-0.12, 2.02, -d / 2 + 0.05], [-0.12, 2.02, -d / 2 + 0.36], 0.011, 12); rod("steel", [-0.12, 2.0, -d / 2 + 0.36], [-0.12, 1.985, -d / 2 + 0.36], 0.1, 20); box("steel", 0.16, 0.05, 0.05, -0.12, 1.0, -d / 2 + 0.045); rod("steel", [-0.12, 1.1, -d / 2 + 0.05], [-0.12, 1.04, -d / 2 + 0.12], 0.009, 10);
});
for (const w of [0.9, 1.3]) await piece(`kit_tv${w * 100}`, "television", "white", ({ box }) => { const h = w * 0.5625; box("dark", w, h, 0.035, 0, 0.055, 0); box("toe", w - 0.016, h - 0.022, 0.001, 0, 0.068, 0.018); box("dark", 0.05, 0.06, 0.03, 0, 0.01, -0.01); box("dark", 0.38, 0.012, 0.2, 0, 0, 0); });
await piece("kit_rail100", "closet_rail", "oak", ({ box, rod }) => { box("door", 1.0, 0.022, 0.42, 0, 1.78, 0); box("door", 1.0, 0.022, 0.42, 0, 0.3, 0); rod("metal", [-0.5, 1.68, 0.02], [0.5, 1.68, 0.02], 0.012, 12); for (const e of [-0.489, 0.489]) box("door", 0.022, 1.8, 0.42, e, 0, 0); });
//: A throw laid over the foot of a bed: cloth in a soft ridge or two, hanging down both sides (the curtains' cloths).
for (const cloth of ["linen_sand", "linen_rust", "linen_sage", "herringbone_grey", "weave_ochre", "velvet_navy", "velvet_green"]) for (const wide of [0.92, 1.3, 1.39, 1.5, 1.57, 1.64, 1.77, 1.84, 1.91]) {
  const doc = new Document(), buf = doc.createBuffer(), D = 0.62, drop = 0.13, r = 0.05, W = wide + 0.03, line = [], pos = [], uv = [], idx = [];
  line.push([-W / 2 - 0.02, 0], [-W / 2 - 0.006, drop * 0.5], [-W / 2, drop - r], [-W / 2 + r * 0.3, drop - r * 0.3], [-W / 2 + r, drop]); for (let i = 1; i < 12; i += 1) line.push([-W / 2 + r + ((W - 2 * r) * i) / 12, drop + 0.004 * Math.sin(i * 2.1)]); line.push([W / 2 - r, drop], [W / 2 - r * 0.3, drop - r * 0.3], [W / 2, drop - r], [W / 2 + 0.006, drop * 0.5], [W / 2 + 0.02, 0]);
  const rows = 14; let s = 0; line.forEach(([x, y], i) => { if (i) s += Math.hypot(x - line[i - 1][0], y - line[i - 1][1]); for (let k = 0; k <= rows; k += 1) { const t = k / rows, ridge = 0.009 * Math.sin(t * 19 + Math.sin(i * 0.8) * 1.2) * Math.sin(Math.PI * t), side = y < drop - r; pos.push(x + (side ? Math.sign(x) * ridge * 1.5 : 0), Math.max(0, y + (side ? (i === 0 || i === line.length - 1 ? 0.012 * Math.sin(k * 1.7) + 0.012 : 0) : ridge + 0.01 + (k === 0 || k === rows ? -0.006 : 0))), (t - 0.5) * D + 0.012 * Math.sin(i * 0.9)); uv.push(s / 0.62, (t * D) / 0.62); } });
  for (let i = 0; i + 1 < line.length; i += 1) for (let k = 0; k < rows; k += 1) { const a = i * (rows + 1) + k, b = a + rows + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const nor = new Float32Array(pos.length); for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]].map((q) => pos.slice(q * 3, q * 3 + 3)), u = b.map((v, j) => v - a[j]), w = c.map((v, j) => v - a[j]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const q of [idx[i], idx[i + 1], idx[i + 2]]) for (let j = 0; j < 3; j += 1) nor[q * 3 + j] += n[j]; }
  for (let i = 0; i < nor.length; i += 3) { const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1; for (let j = 0; j < 3; j += 1) nor[i + j] /= l; }
  const A = (v, t, C = Float32Array) => doc.createAccessor().setType(t).setArray(new C(v)).setBuffer(buf), m = doc.createMaterial("cloth").setRoughnessFactor(0.97).setMetallicFactor(0).setDoubleSided(true).setBaseColorTexture(doc.createTexture(cloth).setImage(fs.readFileSync(path.join(HERE, `../../docs/interior-assets/curtains/${cloth}.jpg`))).setMimeType("image/jpeg"));
  doc.createScene().addChild(doc.createNode("throw").setMesh(doc.createMesh("throw").addPrimitive(doc.createPrimitive().setAttribute("POSITION", A(pos, "VEC3")).setAttribute("NORMAL", A(nor, "VEC3")).setAttribute("TEXCOORD_0", A(uv, "VEC2")).setIndices(A(idx, "SCALAR", Uint16Array)).setMaterial(m))));
  const id = `kit_throw_${cloth}_${Math.round(wide * 100)}`; await io.write(path.join(OUT, `${id}.glb`), doc); list[id] = { kind: "throw", name: `${cloth} throw`, size: [W, drop + 0.02, D], triangles: idx.length / 3, finish: cloth, drop };
}
fs.writeFileSync(path.join(OUT, "pieces.json"), JSON.stringify(list, null, 1)); console.log(Object.keys(list).length, "pieces");
