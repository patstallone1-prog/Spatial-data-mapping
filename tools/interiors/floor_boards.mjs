#!/usr/bin/env node
// Calm oak, gray oak and soft walnut for the homes' floors, from Poly Haven's CC0 oak: floor_boards.mjs SURFACES_DIR docs/interior-assets/floors
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
const [from, out] = process.argv.slice(2), N = 768, BOARDS = { oakPale: "#b79f7f", oakHoney: "#a58158", oakGrey: "#98918a", walnutSoft: "#745a46" };
for (const [name, tone] of Object.entries(BOARDS)) {
  const src = name === "oakHoney" || name === "walnutSoft" ? "oak_veneer_01" : "white_oak_veneer", c = [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16)), dir = path.join(out, name); fs.mkdirSync(dir, { recursive: true });
  const { data } = await sharp(path.join(from, `${src}_diff.jpg`)).rotate(90).resize(N, N).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let m = [0, 0, 0]; for (let i = 0; i < data.length; i += 3) for (let j = 0; j < 3; j += 1) m[j] += data[i + j]; m = m.map((v) => v / (N * N));
  const o = Buffer.alloc(data.length); for (let i = 0; i < data.length; i += 3) { const l = (data[i] / m[0] + data[i + 1] / m[1] + data[i + 2] / m[2]) / 3; for (let j = 0; j < 3; j += 1) o[i + j] = Math.max(0, Math.min(255, c[j] * (0.35 * (data[i + j] / m[j]) + 0.65 * l))); }
  await sharp(o, { raw: { width: N, height: N, channels: 3 } }).jpeg({ quality: 82 }).toFile(path.join(dir, "basecolor.jpg"));
  await sharp(path.join(from, `${src}_nor.jpg`)).rotate(90).resize(512, 512).jpeg({ quality: 80 }).toFile(path.join(dir, "normal.jpg"));
  await sharp(path.join(from, `${src}_arm.jpg`)).rotate(90).resize(512, 512).extractChannel(1).toColourspace("srgb").jpeg({ quality: 75 }).toFile(path.join(dir, "roughness.jpg"));
}
