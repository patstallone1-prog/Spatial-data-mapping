// Planter boxes and front-garden beds (docs/165): what a box is made of, what stands in it and
// where, in the wall's own frame -- ``u`` metres along the wall, ``v`` metres out from it, ``y`` up.
// Pure: the page (module 25c) turns it into meshes; tests/planter_kit.test.mjs.

//: Every kind is timber or painted concrete (the owner, 2026-12-23), a house keeping one.
export const PLANTER_KINDS = Object.freeze([
  { id: "cedar", wood: true, colour: 0xa9744a }, { id: "redwood", wood: true, colour: 0x8a5238 }, { id: "silvered", wood: true, colour: 0x9a8f80 },
  { id: "black-stain", wood: true, colour: 0x3b3835 }, { id: "green-paint", wood: true, colour: 0x4b5d49 }, { id: "white-paint", wood: true, colour: 0xe6e1d6 },
  { id: "concrete-white", colour: 0xdcd7cc }, { id: "concrete-grey", colour: 0xa7a49c }, { id: "concrete-charcoal", colour: 0x55565a },
  { id: "concrete-sage", colour: 0x93a08a }, { id: "concrete-clay", colour: 0xb5785c }, { id: "concrete-sand", colour: 0xcbb899 },
]);
//: The plants (docs/city/models/plants/<id>.glb): how tall and wide each variant (node v0, v1 ...) is as modelled.
export const PLANTS = Object.freeze({
  gazania: [[0.166, 0.338], [0.124, 0.288], [0.11, 0.312], [0.1, 0.266]], empodium: [[0.267, 0.251], [0.191, 0.205], [0.179, 0.217], [0.168, 0.194]],
  ursinia: [[0.164, 0.424], [0.148, 0.261], [0.13, 0.275], [0.132, 0.186]], periwinkle: [[0.3, 0.167], [0.265, 0.184], [0.206, 0.141], [0.16, 0.103]],
  fern: [[0.428, 0.989], [0.349, 0.874], [0.287, 0.61], [0.213, 0.593]], boxwood: [[0.45, 0.56], [0.47, 0.55]], lavender: [[0.38, 0.5], [0.38, 0.5]],
  "hydrangea-blue": [[0.48, 0.65], [0.47, 0.62]], "hydrangea-pink": [[0.48, 0.65], [0.45, 0.64]],
});
//: What a house plants: its bushes at the back and its flowers in front, by how often each is seen.
export const PLANTINGS = Object.freeze([
  { id: "clipped", share: 0.2, bush: ["boxwood"], flower: ["periwinkle"] }, { id: "lavender", share: 0.2, bush: ["lavender"], flower: ["gazania", "ursinia"] },
  { id: "hydrangea", share: 0.18, bush: ["hydrangea-blue"], flower: ["periwinkle", "fern"] }, { id: "pink", share: 0.14, bush: ["hydrangea-pink", "boxwood"], flower: ["periwinkle"] },
  { id: "sunny", share: 0.16, bush: ["lavender", "boxwood"], flower: ["gazania", "empodium"] }, { id: "shade", share: 0.12, bush: ["fern", "boxwood"], flower: ["empodium", "periwinkle"] },
]);
export const BOX = Object.freeze({ post_m: 0.07, board_m: 0.14, gap_m: 0.006, plank_m: 0.028, wall_m: 0.055, soil_down_m: 0.055 });
export const BED = Object.freeze({ min_depth_m: 1.75, max_depth_m: 8.6, walk_clear_m: 0.45, share: 0.62, edge_m: 0.09, edge_h: 0.13 });

export function hashOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
const shade = (hex, k) => { const c = (s) => Math.max(0, Math.min(255, Math.round(((hex >> s) & 255) * k))); return (c(16) << 16) | (c(8) << 8) | c(0); };
export const plantingOf = (seed) => { let x = hashOf(`${seed}:planting`); for (const p of PLANTINGS) { x -= p.share; if (x <= 0) return p; } return PLANTINGS[0]; };
export const kindOf = (seed) => PLANTER_KINDS[Math.floor(hashOf(`${seed}:kind`) * PLANTER_KINDS.length) % PLANTER_KINDS.length];

//: A box ``w`` long, ``d`` deep and ``h`` high, about (0, 0) on the ground: its boards, posts and
//: rim (or its four cast walls), open at the top on soil a little under the rim. Parts:
//: {u, v, y (foot), w, d, h, colour, of: "wood" | "concrete" | "soil"}.
export function planterBox({ w, d, h, kind, seed = "" }) {
  const out = [], k = typeof kind === "string" ? PLANTER_KINDS.find((x) => x.id === kind) : kind, of = k.wood ? "wood" : "concrete";
  const put = (u, v, y, pw, pd, ph, colour, what = of) => out.push({ u, v, y, w: pw, d: pd, h: ph, colour, of: what });
  const soilY = h - BOX.soil_down_m, wall = k.wood ? BOX.plank_m : BOX.wall_m;
  if (k.wood) {
    const rows = Math.max(2, Math.round((h - 0.05) / BOX.board_m)), bh = (h - 0.05 - 0.03) / rows;
    for (let r = 0; r < rows; r += 1) {
      const y = 0.03 + r * bh, tone = (s) => shade(k.colour, 0.88 + 0.2 * hashOf(`${seed}:${r}:${s}`));
      for (const s of [-1, 1]) {
        put(0, s * (d / 2 - BOX.plank_m / 2), y, w - 0.02, BOX.plank_m, bh - BOX.gap_m, tone(`f${s}`));
        put(s * (w / 2 - BOX.plank_m / 2), 0, y, BOX.plank_m, d - 2 * BOX.plank_m, bh - BOX.gap_m, tone(`e${s}`));
      }
    }
    // Posts at the corners, and one between where the run is long.
    const n = Math.max(1, Math.round(w / 1.4));
    for (let i = 0; i <= n; i += 1) for (const s of [-1, 1]) put(-w / 2 + BOX.post_m / 2 + (w - BOX.post_m) * i / n, s * (d / 2 + 0.006), 0, BOX.post_m, BOX.plank_m + 0.012, h - 0.02, shade(k.colour, 0.92));
    // The cap: four boards flat round the rim.
    for (const s of [-1, 1]) { put(0, s * (d / 2 - 0.03), h - 0.02, w + 0.05, 0.095, 0.025, shade(k.colour, 1.06)); put(s * (w / 2 - 0.03), 0, h - 0.02, 0.095, d - 0.155, 0.025, shade(k.colour, 1.03)); }
  } else {
    for (const s of [-1, 1]) {
      put(0, s * (d - wall) / 2, 0.02, w, wall, h - 0.02, k.colour); put(s * (w - wall) / 2, 0, 0.02, wall, d - 2 * wall, h - 0.02, k.colour);
      // A lip under the rim, and the shadow gap it stands on.
      put(0, s * (d / 2 + 0.006), h - 0.075, w + 0.024, 0.012, 0.075, shade(k.colour, 1.03)); put(s * (w / 2 + 0.006), 0, h - 0.075, 0.012, d, 0.075, shade(k.colour, 1.03));
    }
    put(0, 0, 0, w - 0.08, d - 0.08, 0.02, shade(k.colour, 0.45));
  }
  put(0, 0, soilY - 0.06, w - 2 * wall + 0.004, d - 2 * wall + 0.004, 0.06, 0x553f2e, "soil");
  out.push(...clods({ w: w - 2 * wall, d: d - 2 * wall, y: soilY, seed }));
  return out;
}
//: Earth is not flat: low lumps of it over the bed, a shade apart, so the dirt reads as dirt.
export function clods({ w, d, y, seed, u = 0, v = 0, a_m2 = 28 }) {
  const out = [], n = Math.min(60, Math.round(w * d * a_m2) + 3);
  for (let i = 0; i < n; i += 1) {
    const r = (s) => hashOf(`${seed}:clod:${i}:${s}`), s = 0.03 + 0.06 * r("s");
    out.push({ u: u + (r("u") - 0.5) * (w - s), v: v + (r("v") - 0.5) * (d - s), y: y - 0.012, w: s, d: s * (0.7 + 0.5 * r("d")), h: 0.016 + 0.018 * r("h"), colour: shade(0x5b4433, 0.75 + 0.6 * r("c")), of: "soil", turn: r("t") * Math.PI });
  }
  return out;
}

//: What stands in ``w`` by ``d`` of earth at height ``y``: bushes along the back (the wall's side,
//: -v), flowers along the front and between them. [{plant, part, u, v, y, scale, yaw}]. ``tall``:
//: no plant higher than this above the earth (a window's sill).
export function planted({ w, d, y = 0, seed, planting = plantingOf(seed), tall = 0.7 }) {
  const out = [];
  const put = (plant, i, u, v, k, room) => {
    const list = PLANTS[plant], part = Math.floor(hashOf(`${seed}:${i}:part`) * list.length) % list.length, [ph, pw] = list[part];
    const scale = Math.min((0.88 + 0.3 * hashOf(`${seed}:${i}:size`)) * k, tall / ph, room / pw);
    out.push({ plant, part, u, v, y: y - 0.012, scale, yaw: hashOf(`${seed}:${i}:yaw`) * Math.PI * 2 });
    return pw * scale;
  };
  // (A bush spreads over the rim, a hand's width and no more.)
  const spread = d + 0.16, bushes = Math.max(1, Math.round(w / 0.62)), step = w / bushes;
  for (let i = 0; i < bushes; i += 1) {
    if (w > 1.6 && hashOf(`${seed}:${i}:gap`) < 0.14) continue;
    const plant = planting.bush[Math.floor(hashOf(`${seed}:${i}:bush`) * planting.bush.length)];
    put(plant, `b${i}`, -w / 2 + step * (i + 0.5) + (hashOf(`${seed}:${i}:bu`) - 0.5) * 0.12, d > 0.7 ? -d * 0.24 : -d * 0.06, 1, Math.min(spread, step * 1.15));
  }
  const rows = Math.max(1, Math.floor((d - 0.25) / 0.3)), per = Math.max(1, Math.round(w / 0.3));
  for (let r = 0; r < rows; r += 1) for (let i = 0; i < per; i += 1) {
    const id = `f${r}:${i}`;
    if (hashOf(`${seed}:${id}:has`) < 0.22) continue;
    const plant = planting.flower[Math.floor(hashOf(`${seed}:${Math.floor(i / 3)}:fl`) * planting.flower.length)];
    put(plant, id, -w / 2 + w * (i + 0.5) / per + (hashOf(`${seed}:${id}:u`) - 0.5) * 0.1, d / 2 - 0.13 - r * 0.28 + (hashOf(`${seed}:${id}:v`) - 0.5) * 0.06, plant === "fern" ? 0.5 : 1.15, 0.42);
  }
  return out;
}

//: Where along a wall's stations [{u, depth}] (sorted) a run is free of what it must keep off
//: ([[a, b]]): [{u0, u1, depth (the least), list}], none shorter than ``min``.
export function runsClear(stations, keepOut, step, min = 1) {
  const free = stations.filter((p) => !keepOut.some(([a, b]) => p.u >= a && p.u <= b)).sort((a, b) => a.u - b.u), runs = [];
  for (const p of free) { const run = runs.at(-1); if (run && p.u - run.at(-1).u <= step * 1.6) run.push(p); else runs.push([p]); }
  return runs.map((list) => {
    let u0 = list[0].u - step * 0.45, u1 = list.at(-1).u + step * 0.45;
    for (const [a, b] of keepOut) { if (a < u1 && b >= u1) u1 = a; if (a <= u0 && b > u0) u0 = b; }
    return { u0, u1, depth: Math.min(...list.map((p) => p.depth)), list };
  }).filter((r) => r.u1 - r.u0 >= min);
}
//: A front garden's bed on a run ``w`` long with ``depth`` between the wall and the footway: how
//: deep the earth is, what edges it and what stands in it; null where there is no room. A bed
//: never reaches the footway: BED.walk_clear_m of paving is kept before it.
export function gardenBed({ w, depth, seed, kind = kindOf(seed), planting = plantingOf(seed) }) {
  if (depth < BED.min_depth_m || w < 1.1) return null;
  const d = Math.min(depth - BED.walk_clear_m, 0.9 + 0.9 * hashOf(`${seed}:bed`)), parts = [], e = BED.edge_m, tone = (k) => shade(kind.colour, k), of = kind.wood ? "wood" : "concrete";
  parts.push({ u: 0, v: d - e / 2, y: 0, w, d: e, h: BED.edge_h, colour: tone(0.96), of });
  for (const s of [-1, 1]) parts.push({ u: s * (w - e) / 2, v: (d - e) / 2, y: 0, w: e, d: d - e, h: BED.edge_h, colour: tone(0.92 + 0.05 * s), of });
  parts.push({ u: 0, v: (d - e) / 2, y: 0.005, w: w - 2 * e, d: d - e, h: 0.075, colour: 0x553f2e, of: "soil" }, ...clods({ w: w - 2 * e, d: d - e, y: 0.08, seed, v: (d - e) / 2, a_m2: 16 }));
  const plants = planted({ w: w - 0.3, d: d - 0.2, y: 0.08, seed, planting, tall: 0.85 }).map((p) => ({ ...p, v: p.v + (d - e) / 2 }));
  return { d, parts, plants };
}
