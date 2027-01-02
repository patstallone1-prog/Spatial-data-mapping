#!/usr/bin/env node
// A car's file as it is, all round, without a browser or Unreal: each triangle by its color and its picture, and what is only the back of a sheet in
// magenta (Unreal leaves that out where the material has one side, and one sees through the car).
//
//     node tools/unreal/car_look.mjs --out <picture.jpg> [--views fl,fr,rl,rr,l,r,f,b] [--near x,y,z,distance] <model.glb> [<model.glb> ...]
//
// A row for each file. ``--near``: what is looked at and from how far, metres in the car's frame (-z ahead).
import fs from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import { TWO_SIDED } from "./car_sides.mjs";

export const VIEWS = { f: [0, 0.18, -1], b: [0, 0.18, 1], l: [-1, 0.1, 0], r: [1, 0.1, 0], fl: [-1, 0.35, -1], fr: [1, 0.35, -1], rl: [-1, 0.35, 1], rr: [1, 0.35, 1], top: [0.01, 1, 0.2] };
let io = null;
export async function readModel(file) {
  await MeshoptDecoder.ready; io ||= new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const doc = await io.read(file); await doc.transform(dequantize()); return doc;
}
//: Every triangle in the car's frame: {p: 9 numbers, n: 9 or null, c: color [r, g, b], uv, map, part, two}.
export async function trianglesOf(doc) {
  const out = [], maps = new Map();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue; const m = node.getWorldMatrix(), v = [];
    for (const part of mesh.listPrimitives()) {
      const P = part.getAttribute("POSITION"), N = part.getAttribute("NORMAL"), C = part.getAttribute("COLOR_0"), U = part.getAttribute("TEXCOORD_0"), ix = part.getIndices(), mat = part.getMaterial(), base = mat?.getBaseColorFactor() || [1, 1, 1, 1], tex = mat?.getBaseColorTexture();
      if (tex && !maps.has(tex)) { const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); maps.set(tex, { w: info.width, h: info.height, d: data }); }
      const at = (i) => { P.getElement(i, v); return [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]); }, way = (i) => { N.getElement(i, v); return [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2]); };
      const count = ix ? ix.getCount() : P.getCount();
      for (let k = 0; k + 2 < count; k += 3) {
        const ids = [0, 1, 2].map((j) => (ix ? ix.getScalar(k + j) : k + j)), c = [0, 0, 0]; if (C) for (const i of ids) { C.getElement(i, v); for (let j = 0; j < 3; j += 1) c[j] += v[j] / 3; }
        out.push({ p: ids.flatMap(at), n: N ? ids.flatMap(way) : null, c: base.slice(0, 3).map((b, j) => b * (C ? c[j] : 1)), uv: U ? ids.flatMap((i) => U.getElement(i, v).slice(0, 2)) : null, map: tex ? maps.get(tex) : null, part: mat?.getName() || "", node: node.getName(), two: Boolean(mat?.getDoubleSided()) && !/^(glass|lamp|tyre|metal|trim|interior)/.test(mat?.getName() || "") || TWO_SIDED.test(mat?.getName() || ""), clear: mat?.getAlphaMode() === "BLEND" });
      }
    }
  }
  return out;
}
//: Drawn from ``eye`` toward ``to``. Returns {pixels, W, H, back: how many places show only a back}.
export function draw(tris, eye, to, W = 640, H = 400, zoom = 2.1) {
  const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const f = unit(sub(to, eye)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), depth = new Float32Array(W * H).fill(Infinity), px = new Uint8ClampedArray(W * H * 4), sun = unit([-0.5, 1, -0.6]); let back = 0;
  for (let i = 0; i < W * H; i += 1) { px[i * 4] = 120; px[i * 4 + 1] = 165; px[i * 4 + 2] = 190; px[i * 4 + 3] = 255; }
  const isBack = new Uint8Array(W * H);
  for (const t of tris) {
    const s = []; let bad = false;
    for (let j = 0; j < 3; j += 1) { const d = sub(t.p.slice(j * 3, j * 3 + 3), eye), z = dot(d, f); if (z < 0.05) { bad = true; break; } s.push([W / 2 + (dot(d, r) / z) * zoom * H * 0.5, H / 2 - (dot(d, u) / z) * zoom * H * 0.5, 1 / z]); } if (bad) continue;
    const g = unit(cross(sub(t.p.slice(3, 6), t.p.slice(0, 3)), sub(t.p.slice(6, 9), t.p.slice(0, 3)))), faces = dot(g, sub(eye, t.p.slice(0, 3))) > 0, area = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (s[1][1] - s[0][1]); if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(s[0][0], s[1][0], s[2][0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(s[0][0], s[1][0], s[2][0]))), y0 = Math.max(0, Math.floor(Math.min(s[0][1], s[1][1], s[2][1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(s[0][1], s[1][1], s[2][1])));
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
      const qx = x + 0.5, qy = y + 0.5, b = ((qx - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (qy - s[0][1])) / area, c = ((s[1][0] - s[0][0]) * (qy - s[0][1]) - (qx - s[0][0]) * (s[1][1] - s[0][1])) / area, a = 1 - b - c; if (a < 0 || b < 0 || c < 0) continue;
      const w = a * s[0][2] + b * s[1][2] + c * s[2][2], d = 1 / w + (!faces && !t.two ? 0.004 : 0), o = y * W + x;   // (a second sheet facing this way comes first)
      if (d >= depth[o] - 1e-5) continue; depth[o] = d;
      let col = t.c; if (t.map && t.uv) { const wa = (a * s[0][2]) / w, wb = (b * s[1][2]) / w, wc = (c * s[2][2]) / w, U = wa * t.uv[0] + wb * t.uv[2] + wc * t.uv[4], V = wa * t.uv[1] + wb * t.uv[3] + wc * t.uv[5], mx = Math.floor((U - Math.floor(U)) * t.map.w), my = Math.floor((V - Math.floor(V)) * t.map.h), q = (Math.min(my, t.map.h - 1) * t.map.w + Math.min(mx, t.map.w - 1)) * 4; col = [0, 1, 2].map((k) => t.c[k] * (t.map.d[q + k] / 255) ** 2.2); }
      const n = t.n ? unit([0, 1, 2].map((k) => a * t.n[k] + b * t.n[3 + k] + c * t.n[6 + k])) : g, lit = 0.35 + 0.75 * Math.max(0, dot(n, sun)) + 0.15 * Math.max(0, -dot(n, f)); isBack[o] = !faces && !t.two ? 1 : 0;
      for (let k = 0; k < 3; k += 1) px[o * 4 + k] = 255 * Math.min(1, col[k] * lit) ** (1 / 2.2); if (isBack[o]) { px[o * 4] = 230; px[o * 4 + 1] = 0; px[o * 4 + 2] = 200; }
    }
  }
  for (const q of isBack) back += q; return { pixels: px, W, H, back, depth };
}
if (process.argv[1]?.endsWith("car_look.mjs")) {
  const args = process.argv.slice(2), get = (k, d) => { const i = args.indexOf(`--${k}`); if (i < 0) return d; return args.splice(i, 2)[1]; }, out = get("out"), views = String(get("views", "fl,rr,l,b")).split(","), near = get("near", null)?.split(",").map(Number), cull = args.includes("--cull") && args.splice(args.indexOf("--cull"), 1), W = 640, H = 400;
  const sheet = createCanvas(W * views.length, H * args.length), g = sheet.getContext("2d");
  for (const [row, file] of args.entries()) {
    let tris = await trianglesOf(await readModel(file)); let lo = Infinity, hi = -Infinity; for (const t of tris) for (let j = 2; j < 9; j += 3) { lo = Math.min(lo, t.p[j]); hi = Math.max(hi, t.p[j]); }
    for (const [i, name] of views.entries()) {
      const d = VIEWS[name], l = Math.hypot(...d), far = near ? near[3] : (hi - lo) * 0.95, to = near ? near.slice(0, 3) : [0, 0.65, (lo + hi) / 2], eye = to.map((q, k) => q + (d[k] / l) * far);
      const list = cull ? tris.filter((t) => { if (t.two) return true; const e = [0, 1, 2].map((k) => t.p[3 + k] - t.p[k]), f = [0, 1, 2].map((k) => t.p[6 + k] - t.p[k]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; return n[0] * (eye[0] - t.p[0]) + n[1] * (eye[1] - t.p[1]) + n[2] * (eye[2] - t.p[2]) > 0; }) : tris;
      const pic = draw(list, eye, to, W, H), one = createCanvas(W, H), h = one.getContext("2d"), im = h.createImageData(W, H); im.data.set(pic.pixels); h.putImageData(im, 0, 0); g.drawImage(one, i * W, row * H); g.fillStyle = "#000"; g.font = "16px sans-serif"; g.fillText(`${file.split("/").slice(-2).join("/")} ${name} back ${pic.back}`, i * W + 8, row * H + 18);
    }
  }
  fs.writeFileSync(out, sheet.toBuffer("image/jpeg", 88)); console.log(out);
}
