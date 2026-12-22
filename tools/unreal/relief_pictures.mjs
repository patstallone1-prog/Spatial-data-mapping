// The page's worked-out wall patterns (docs/wall-relief.mjs: lap siding, shingles, board and
// batten, brick bonds, ashlar, tile, smooth stucco, board-marked concrete) as pictures Unreal can
// import, beside the scanned ones it already has (docs/textures/relief).
//
//   node tools/unreal/relief_pictures.mjs
//
// Writes tools/unreal/textures/<pattern>-nh.png (red and green the facing, blue the height),
// <pattern>-color.png (each piece's own shade, as light and dark about a mean of a half) and
// patterns.json (the metres a repeat spans, the depth, the mean height), which surfaces_setup.py
// reads. Run again when a pattern changes; tests/test_unreal_skins.py checks they agree.

import { createCanvas } from "@napi-rs/canvas";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PATTERNS, bake } from "../../docs/wall-relief.mjs";

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "textures");
const srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export function pictures(id) {
  const baked = bake(id), n = baked.size;
  const nh = new Uint8ClampedArray(n * n * 4), color = new Uint8ClampedArray(n * n * 4);
  // (The first row baked is the pattern's foot; a picture's first row is its top.)
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    const from = ((n - 1 - j) * n + i) * 4, to = (j * n + i) * 4;
    for (let c = 0; c < 3; c += 1) {
      nh[to + c] = baked.data[from + c];
      color[to + c] = Math.round(srgb(baked.data[from + 3] / 255) * 255);
    }
    nh[to + 3] = color[to + 3] = 255;
  }
  return { size: n, nh, color, entry: { tile_m: baked.tile_m, depth_m: baked.depth_m, mean_height: +baked.mean.toFixed(4) } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(OUT, { recursive: true });
  const index = {};
  for (const id of Object.keys(PATTERNS)) {
    const made = pictures(id);
    for (const which of ["nh", "color"]) {
      const canvas = createCanvas(made.size, made.size), ctx = canvas.getContext("2d");
      const image = ctx.createImageData(made.size, made.size);
      image.data.set(made[which]);
      ctx.putImageData(image, 0, 0);
      writeFileSync(resolve(OUT, `${id}-${which}.png`), canvas.toBuffer("image/png"));
    }
    index[id] = made.entry;
  }
  writeFileSync(resolve(OUT, "patterns.json"), JSON.stringify({ schema: "kerbside.wall_patterns/1", source: "docs/wall-relief.mjs", patterns: index }, null, 1) + "\n");
  console.log(`${Object.keys(index).length} patterns in ${OUT}`);
}
