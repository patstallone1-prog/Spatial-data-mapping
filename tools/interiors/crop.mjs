#!/usr/bin/env node
// One cell (or several) out of a sheet of home_look.mjs: crop.mjs sheet.jpg out.jpg n [n ...]   (0 is the plan, three in a row)
import sharp from "sharp";
const [file, out, ...cells] = process.argv.slice(2), W = 640, H = 422;
const parts = await Promise.all(cells.map((n) => sharp(file).extract({ left: (n % 3) * W, top: Math.floor(n / 3) * H, width: W, height: H }).toBuffer()));
await sharp({ create: { width: W * Math.min(2, parts.length), height: H * Math.ceil(parts.length / 2), channels: 3, background: "#fff" } }).composite(parts.map((input, i) => ({ input, left: (i % 2) * W, top: Math.floor(i / 2) * H }))).jpeg({ quality: 88 }).toFile(out);
