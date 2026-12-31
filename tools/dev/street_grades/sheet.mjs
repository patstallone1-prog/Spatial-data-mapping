#!/usr/bin/env node
// Two folders of the same pictures side by side, before and after, one row a picture:
//     node tools/dev/street_grades/sheet.mjs <out.png> <before dir> <after dir> [name name ...] [--half]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

function readPng(file) {
  const b = fs.readFileSync(file); let at = 8, w = 0, h = 0, c = 0; const data = [];
  while (at < b.length) { const n = b.readUInt32BE(at), type = b.toString("latin1", at + 4, at + 8); if (type === "IHDR") { w = b.readUInt32BE(at + 8); h = b.readUInt32BE(at + 12); c = b[at + 17] === 6 ? 4 : 3; } if (type === "IDAT") data.push(b.subarray(at + 8, at + 8 + n)); at += n + 12; }
  const raw = zlib.inflateSync(Buffer.concat(data)), row = w * c, px = Buffer.alloc(row * h);
  for (let y = 0; y < h; y += 1) {
    const f = raw[y * (row + 1)], from = y * (row + 1) + 1, to = y * row;
    for (let i = 0; i < row; i += 1) {
      const a = i >= c ? px[to + i - c] : 0, u = y ? px[to + i - row] : 0, d = i >= c && y ? px[to + i - row - c] : 0, p = a + u - d, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - d);
      px[to + i] = raw[from + i] + (f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? u : d) : 0);
    }
  }
  return { w, h, c, px };
}
function writePng(file, w, h, px) {
  const crc = (b) => { let r = ~0; for (const v of b) { r ^= v; for (let k = 0; k < 8; k += 1) r = (r >>> 1) ^ (r & 1 ? 0xedb88320 : 0); } return ~r >>> 0; };
  const part = (t, d) => { const o = Buffer.alloc(d.length + 12); o.writeUInt32BE(d.length, 0); o.write(t, 4, "latin1"); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, d.length + 8)), d.length + 8); return o; };
  const raw = Buffer.alloc((w * 3 + 1) * h), head = Buffer.alloc(13);
  for (let y = 0; y < h; y += 1) px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", zlib.deflateSync(raw)), part("IEND", Buffer.alloc(0))]));
}
const args = process.argv.slice(2), half = args.includes("--half") ? 2 : 1, [out, before, after, ...names] = args.filter((a) => !a.startsWith("--"));
const list = names.length ? names : fs.readdirSync(before).filter((f) => f.endsWith(".png") && fs.existsSync(path.join(after, f))).map((f) => f.slice(0, -4));
const rows = list.map((n) => [before, after].map((d) => readPng(path.join(d, `${n}.png`)))), gap = 6, w = Math.floor(rows[0][0].w / half), h = Math.floor(rows[0][0].h / half), W = w * 2 + gap, H = rows.length * (h + gap) - gap, px = Buffer.alloc(W * H * 3, 255);
rows.forEach((pair, r) => pair.forEach((im, k) => {
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) for (let q = 0; q < 3; q += 1) {
    let s = 0; for (let j = 0; j < half; j += 1) for (let i = 0; i < half; i += 1) s += im.px[((y * half + j) * im.w + x * half + i) * im.c + q];
    px[((r * (h + gap) + y) * W + k * (w + gap) + x) * 3 + q] = s / (half * half);
  }
}));
writePng(out, W, H, px);
console.log(`${out}: ${list.join(", ")}`);
