// Where grass grows on a tile, for Unreal: the page's own sods (docs/grass-strands.mjs) -- half-metre
// squares of park and yard ground, each cut in sixteen so that a path, a walk, a court, a kerb or a
// tree pit over the lawn keeps its edge. Written packed, 16 bytes a sod; AKerbsideGrassField reads
// them and stands blades on the ones round the eye. Inferred ground cover, not surveyed plants.
import { SOD_M, SOD_CUTS, SOD_LEVELS, SWARD, GRASS_RANGE_M, TUFT_SHEET, THATCH_REACH, bladesAt, sodBlades, sodThatch, fescueHlsl, woodsFrom, lookColour } from "../../docs/grass-strands.mjs";

export const SOD_BYTES = 16, CUT_M = SOD_M / SOD_CUTS;
export const LAWN = new Set(["park", "yard"]);
//: The kind of sward (SWARD's kind) goes in the byte AKerbsideGrassField hands on as a hundredth.
export const KIND_STEP = 30;
//: What lies or stands over a lawn without stopping the grass under it.
export const SOFT = (s) => LAWN.has(s) || s === "terrain" || /^(tree|foliage|understorey|litter|deadwood):/.test(s)
  || s.startsWith("building") || s === "roof" || s.startsWith("fence") || s === "wall" || s === "mapped_wall";

//: What lies this far under a lawn is buried, and stops nothing (a wharf's old slab under its park).
export const BURIED_M = 0.08;

//: Every ``CUT_M`` square whose middle a triangle covers, seen from above.
function cover(p, k, put) {
  const ax = p[k], az = p[k + 2], bx = p[k + 3], bz = p[k + 5], cx = p[k + 6], cz = p[k + 8];
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(d) < 1e-9) return;
  const z0 = Math.ceil(Math.min(az, bz, cz) / CUT_M - .5), z1 = Math.floor(Math.max(az, bz, cz) / CUT_M - .5);
  const x0 = Math.ceil(Math.min(ax, bx, cx) / CUT_M - .5), x1 = Math.floor(Math.max(ax, bx, cx) / CUT_M - .5);
  for (let j = z0; j <= z1; j += 1) for (let i = x0; i <= x1; i += 1) {
    const x = (i + .5) * CUT_M, z = (j + .5) * CUT_M;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) put(i, j, u * p[k + 1] + v * p[k + 4] + (1 - u - v) * p[k + 7]);
  }
}

//: ``meshes``: [{surface, positions (nine numbers a triangle, world metres, y up)}]; ``trees``: [{x, z}].
export function lawnSods(meshes, trees = []) {
  const flatEnough = (p, k) => {
    const ux = p[k + 3] - p[k], uy = p[k + 4] - p[k + 1], uz = p[k + 5] - p[k + 2], vx = p[k + 6] - p[k], vy = p[k + 7] - p[k + 1], vz = p[k + 8] - p[k + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz);
    return len > 1e-9 && Math.abs(ny) / len >= .7;
  };
  const lawns = meshes.filter((m) => LAWN.has(m.surface)), hard = meshes.filter((m) => !SOFT(m.surface));
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const { positions: p } of lawns) for (let k = 0; k < p.length; k += 3) {
    x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); z0 = Math.min(z0, p[k + 2]); z1 = Math.max(z1, p[k + 2]);
  }
  if (!(x1 > x0)) return { count: 0, data: Buffer.alloc(0) };
  const i0 = Math.floor(x0 / SOD_M), j0 = Math.floor(z0 / SOD_M), wide = Math.floor(x1 / SOD_M) - i0 + 1, deep = Math.floor(z1 / SOD_M) - j0 + 1;
  const W = wide * SOD_CUTS, H = deep * SOD_CUTS;
  if (W * H > 1.2e8) throw new Error(`a tile's lawns span ${wide * SOD_M} by ${deep * SOD_M} m`);
  const ground = new Float32Array(W * H).fill(NaN), shut = new Uint8Array(W * H), park = new Uint8Array(W * H);
  const at = (i, j) => { const u = i - i0 * SOD_CUTS, v = j - j0 * SOD_CUTS; return u < 0 || v < 0 || u >= W || v >= H ? -1 : v * W + u; };
  for (const { surface, positions: p } of lawns) for (let k = 0; k + 8 < p.length; k += 9) if (flatEnough(p, k))
    cover(p, k, (i, j, y) => { const o = at(i, j); if (o >= 0 && !(ground[o] >= y)) { ground[o] = y; park[o] = surface === "park" ? 1 : 0; } });
  for (const { positions: p } of hard) for (let k = 0; k + 8 < p.length; k += 9) {
    const far = Math.max(p[k], p[k + 3], p[k + 6]) < x0 || Math.min(p[k], p[k + 3], p[k + 6]) > x1
      || Math.max(p[k + 2], p[k + 5], p[k + 8]) < z0 || Math.min(p[k + 2], p[k + 5], p[k + 8]) > z1;
    if (!far && flatEnough(p, k)) cover(p, k, (i, j, y) => { const o = at(i, j); if (o >= 0 && !(y < ground[o] - BURIED_M)) shut[o] = 1; });
  }
  const woods = woodsFrom(trees), rows = [], byte = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  for (let b = 0; b < deep; b += 1) for (let a = 0; a < wide; a += 1) {
    let mask = 0, n = 0, y = 0, dx = 0, dz = 0, parks = 0;
    for (let q = 0; q < 16; q += 1) {
      const u = q % 4, v = q >> 2, o = (b * SOD_CUTS + v) * W + a * SOD_CUTS + u;
      if (shut[o] || !(ground[o] === ground[o])) continue;
      mask |= 1 << q; n += 1; parks += park[o]; y += ground[o]; dx += ground[o] * (u - 1.5); dz += ground[o] * (v - 1.5);
    }
    if (!mask) continue;
    const i = i0 + a, j = j0 + b, sward = woods((i + .5) * SOD_M, (j + .5) * SOD_M) ? SWARD.forest : parks * 2 > n ? SWARD.park : SWARD.lawn, whole = n === 16;
    const row = Buffer.alloc(SOD_BYTES);
    row.writeInt16LE(i, 0); row.writeInt16LE(j, 2); row.writeFloatLE(y / n, 4); row.writeUInt16LE(mask, 8);
    row.writeInt8(whole ? byte(dx / (20 * CUT_M) * 64, -127, 127) : 0, 10); row.writeInt8(whole ? byte(dz / (20 * CUT_M) * 64, -127, 127) : 0, 11);
    row.writeUInt8(byte(sward.cover * 255, 0, 255), 12); row.writeUInt8(byte(sward.len * 100, 0, 255), 13);
    row.writeInt8(sward.kind * KIND_STEP, 14);
    rows.push(row);
  }
  return { count: rows.length, data: Buffer.concat(rows) };
}

//: The tufts, the thatch, the levels and the shader's words, for grass_setup.py (tools/unreal/grass_shape.json;
//: ``node tools/unreal/grass_sods.mjs`` writes it, and a test holds it to docs/grass-strands.mjs).
//: (``lawn_share``: what the look makes of a flat lawn's mean colour, for the pictures painted before it.)
const LAWN_MEAN = [0.070, 0.119, 0.034];
//: (``in_unreal``: how light Unreal's grass is of the page's. Under its own sky and lens a lawn came out a quarter lighter
//: against the paving beside it than the owner set it in the grass editor, in every colour alike: photos, 28 December 2026.)
const IN_UNREAL = 0.8;
export function grassShape() {
  const short = (v) => +v.toFixed(5);
  return { schema: "kerbside.grass_shape/2", sheet: TUFT_SHEET.size, kind_step: KIND_STEP / 100, thatch_reach: THATCH_REACH, sod_m: SOD_M, cuts: SOD_CUTS, range_m: GRASS_RANGE_M, lawn_mean: LAWN_MEAN, lawn_share: lookColour(LAWN_MEAN).map((v, k) => short(v / LAWN_MEAN[k])), in_unreal: IN_UNREAL, ...fescueHlsl(),
    levels: SOD_LEVELS.map((l) => ({ ...l, dense: short(bladesAt(l.to)) })),
    blades: sodBlades().map((b) => [b.x, b.z, ...b.s, ...b.o].map(short)), squares: sodThatch().map((b) => [b.x, b.z].map(short)) };
}
if (process.argv[1]?.endsWith("grass_sods.mjs")) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(new URL("./grass_shape.json", import.meta.url), JSON.stringify(grassShape()) + "\n");
}
