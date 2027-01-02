#!/usr/bin/env node
// The curtains' cloths, from Poly Haven's CC0 fabrics dyed and striped: curtain_cloths.mjs SURFACES_DIR docs/interior-assets/curtains
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
const [from, out] = process.argv.slice(2), N = 512; fs.mkdirSync(out, { recursive: true });
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
//: name: surface, dye, how strongly its weave shows, and a second color in stripes or checks.
const CLOTHS = {
  linen_white: ["rough_linen", "#eeeae0", 2.2], linen_sand: ["rough_linen", "#d6c8ae", 2.2], linen_grey: ["rough_linen", "#a7aaa6", 2.2], linen_rust: ["rough_linen", "#b07f66", 2], linen_sage: ["rough_linen", "#98a58f", 2.2],
  herringbone_grey: ["poly_wool_herringbone", "#8b9091", 1.3], weave_oat: ["waffle_pique_cotton", "#d9ccb0", 1.8], weave_ochre: ["waffle_pique_cotton", "#bda273", 1.8],
  gingham_blue: ["gingham_check", "#f3f1ea", 0, { check: "#7391ad" }], stripe_blue: ["rough_linen", "#efebe1", 2, { stripe: "#61809b", wide: 64 }], stripe_sand: ["rough_linen", "#f0ece3", 2, { stripe: "#b79f7c", wide: 32 }],
  damask_cream: ["floral_jacquard", "#ded3bb", 1.5], floral_green: ["floral_jacquard", "#8b9c86", 1.5], velvet_green: ["velour_velvet", "#4b6352", 1.2], velvet_navy: ["velour_velvet", "#3a4860", 1.2],
};
for (const [name, [surface, dye, gain, more]] of Object.entries(CLOTHS)) {
  const g = await sharp(path.join(from, `${surface}_diff.jpg`)).resize(N, N).greyscale().raw().toBuffer(), c = hex(dye), d = more ? hex(more.stripe || more.check) : null, rgb = Buffer.alloc(N * N * 3);
  let mean = 0, lo = 255, hi = 0; for (const v of g) { mean += v; lo = Math.min(lo, v); hi = Math.max(hi, v); } mean /= g.length;
  for (let i = 0; i < g.length; i += 1) {
    const x = i % N, k = more?.check ? 1 - (g[i] - lo) / (hi - lo || 1) : more?.stripe ? (Math.floor(x / more.wide) % 2 ? 1 : 0) : 0, f = gain ? 1 + ((g[i] - mean) / mean) * gain : 1;
    for (let j = 0; j < 3; j += 1) rgb[i * 3 + j] = Math.max(0, Math.min(255, (c[j] * (1 - k) + (d ? d[j] * k : 0)) * f));
  }
  await sharp(rgb, { raw: { width: N, height: N, channels: 3 } }).jpeg({ quality: 82 }).toFile(path.join(out, `${name}.jpg`));
}
console.log(Object.keys(CLOTHS).length, "cloths");
