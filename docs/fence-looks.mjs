// Fences that differ from one property to the next, and that catch the light (docs/108).
//
// The ground build gives each block one kind of back fence (scripts/build_ground_cover.py
// FENCE_KINDS: board, tall board, picket, chain link, low wall), so a block's fences match. Every
// board fence in the city was then one redwood picture in one dark brown, laid on a plane with no
// thickness: from the street a flat dark band with a hard line where the light changed on it (the
// owner, 2026-12-05: "a perfectly diagonal dark line of fence versus light gray").
//
// Here a fence's look is chosen per property (per run of fence, seeded by where it starts), from
// the looks San Francisco's fences of that kind have: how it is built (vertical boards, horizontal
// slats, shadowbox, boards with a lattice top; pickets close or spaced; stucco, brick or block
// walls; galvanised or black chain link) and how it is finished (bare redwood, weathered grey,
// stained, painted). Its height varies a little, as built fences do. The finish is a colour the
// picture is multiplied by, so one material draws every finish of a pattern.
//
// Pure: no three.js, no DOM.

//: A fence's patterns and finishes by kind: each { pattern, w } and { finish, w } (w: how common).
//: The finishes are sRGB, stated about a stop under the paint chip (the scene runs hot on flat
//: diffuse surfaces: module 17 FENCE_STYLE).
export const FENCE_LOOKS = {
  board: {
    patterns: [{ pattern: "vertical", w: 6 }, { pattern: "horizontal", w: 3 }, { pattern: "shadowbox", w: 2 }, { pattern: "lattice_top", w: 2 }],
    finishes: [
      { finish: 0x8a6448, w: 4, name: "redwood" },
      { finish: 0x9b7a5a, w: 3, name: "cedar" },
      { finish: 0x8c8880, w: 4, name: "weathered grey" },
      { finish: 0x5a4130, w: 2, name: "dark stain" },
      { finish: 0x3e3d3b, w: 2, name: "charcoal" },
      { finish: 0xcfcbc1, w: 1, name: "white paint" },
      { finish: 0x7d8873, w: 1, name: "sage paint" },
    ],
    heightJitter: 0.15,
  },
  board_tall: {
    patterns: [{ pattern: "vertical", w: 5 }, { pattern: "horizontal", w: 3 }, { pattern: "shadowbox", w: 2 }, { pattern: "lattice_top", w: 3 }],
    finishes: [
      { finish: 0x8a6448, w: 4, name: "redwood" },
      { finish: 0x8c8880, w: 4, name: "weathered grey" },
      { finish: 0x5a4130, w: 2, name: "dark stain" },
      { finish: 0x3e3d3b, w: 2, name: "charcoal" },
    ],
    heightJitter: 0.12,
  },
  picket: {
    patterns: [{ pattern: "picket", w: 3 }, { pattern: "picket_spaced", w: 2 }],
    finishes: [
      { finish: 0xdedad0, w: 5, name: "white" },
      { finish: 0xd2c7ad, w: 2, name: "cream" },
      { finish: 0x3f4a42, w: 1, name: "dark green" },
      { finish: 0x9b7a5a, w: 1, name: "natural" },
    ],
    heightJitter: 0.1,
  },
  wall: {
    patterns: [{ pattern: "stucco", w: 5 }, { pattern: "brick", w: 2 }, { pattern: "block", w: 2 }],
    finishes: [
      { finish: 0xcdc4b2, w: 4, name: "cream" },
      { finish: 0xbab7ae, w: 3, name: "grey" },
      { finish: 0xc7a487, w: 2, name: "sand" },
      { finish: 0xa86d55, w: 1, name: "terracotta" },
    ],
    // (Brick and block wear their own colour: their finish is the mortar's tint only.)
    heightJitter: 0.15,
  },
  // A clipped hedge: privet, boxwood, pittosporum -- leaf clumps the sun lights on top and in
  // front, shade between them; its greens vary by garden (it was one flat dark green slab).
  hedge: {
    patterns: [{ pattern: "hedge", w: 1 }],
    finishes: [
      { finish: 0x4f6b3e, w: 4, name: "privet" },
      { finish: 0x3f5a34, w: 3, name: "boxwood" },
      { finish: 0x5d7448, w: 2, name: "pittosporum" },
      { finish: 0x6b7a45, w: 1, name: "yellowed" },
    ],
    heightJitter: 0.12,
  },
  chainlink: {
    patterns: [{ pattern: "chainlink", w: 1 }],
    finishes: [
      { finish: 0x8e9497, w: 5, name: "galvanised" },
      { finish: 0x1e2022, w: 3, name: "black vinyl" },
      { finish: 0x2e4a33, w: 1, name: "green vinyl" },
    ],
    heightJitter: 0.1,
  },
};

//: The board fences' parts (m): a top cap laid flat along the top, posts a post-spacing apart
//: standing proud of one face, a kick board along the foot. They give a fence thickness and
//: edges the sun can catch -- a lit top, a shadow under the cap, posts that throw their stripes.
export const FENCE_PARTS = {
  cap: { w: 0.14, t: 0.04 },          // a 2x6 laid flat
  post: { w: 0.09, every: 2.44 },     // 4x4 posts at 8 ft
  board_t: 0.02,                       // the boards' own thickness: the fence is two faces this far apart
  kick: { h: 0.15, t: 0.035 },
  coping: { w: 0.26, t: 0.06 },        // a wall's cap, wider than the wall
  wall_t: 0.2,
};

//: A stable small hash of a string or a number: the same fence gets the same look on every load.
export function fenceSeed(key) {
  const s = String(key);
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function pick(list, r) {
  const total = list.reduce((t, x) => t + x.w, 0);
  let at = r * total;
  for (const x of list) { at -= x.w; if (at < 0) return x; }
  return list[list.length - 1];
}
//: The look of one fence of ``kind``, seeded by ``key`` (where it starts): { kind, pattern, finish,
//: finishName, heightScale }. Unknown kinds are drawn as board.
export function fenceLook(kind, key) {
  const spec = FENCE_LOOKS[kind] || FENCE_LOOKS.board;
  const seed = fenceSeed(key);
  const r1 = (seed & 0xffff) / 0x10000, r2 = ((seed >>> 16) & 0xffff) / 0x10000, r3 = ((Math.imul(seed, 2654435761) >>> 8) & 0xffff) / 0x10000;
  const p = pick(spec.patterns, r1), f = pick(spec.finishes, r2);
  return { kind, pattern: p.pattern, finish: f.finish, finishName: f.name,
    heightScale: 1 + (r3 * 2 - 1) * spec.heightJitter * 0.5 };
}
//: A run's key from its first point (x, z in metres): fences that start within 2 m of each other
//: are the same property's.
export function fenceRunKey(kind, x, z) { return `${kind}:${Math.round(x / 2)}:${Math.round(z / 2)}`; }

//: Each pattern's relief, for its normal map: the height (0..1) at u across one tile and v up it
//: (both 0..1). Boards stand proud of their gaps, rails and caps of the boards, mortar sits back.
export function patternHeight(pattern, u, v) {
  const fr = (x) => x - Math.floor(x);
  switch (pattern) {
    case "vertical": {
      const b = fr(u * 10); // ten boards a tile
      const gap = b > 0.93 ? 0 : 1, edge = b < 0.06 ? 0.85 : 1;
      return gap * edge;
    }
    case "horizontal": {
      const b = fr(v * 14); // slats about 13 cm with a 1 cm gap
      return b > 0.9 ? 0.15 : b < 0.08 ? 0.85 : 1;
    }
    case "shadowbox": {
      const b = fr(u * 7);
      return b < 0.5 ? 1 : (b > 0.55 && b < 0.95 ? 0.55 : 0.2);
    }
    case "lattice_top": {
      if (v > 0.8) { const a = fr((u * 10 + v * 10)), c = fr((u * 10 - v * 10)); return (a < 0.18 || c < 0.18) ? 1 : 0; }
      if (v > 0.77) return 1; // the rail under the lattice
      const b = fr(u * 10);
      return b > 0.93 ? 0 : 0.8;
    }
    case "picket": case "picket_spaced": {
      const b = fr(u * (pattern === "picket" ? 9 : 7));
      const rail = (v > 0.25 && v < 0.32) || (v > 0.72 && v < 0.79);
      return rail ? 1 : (b < 0.62 ? 0.8 : 0);
    }
    case "brick": {
      const row = Math.floor(v * 16), off = row % 2 ? 0.5 : 0, cu = fr(u * 8 + off), cv = fr(v * 16);
      return cu < 0.06 || cv < 0.1 ? 0.2 : 1;
    }
    case "block": {
      // 16 x 8 in blocks (0.4 x 0.2 m) on a 1.6 x 1.0 m tile.
      const row = Math.floor(v * 5), off = row % 2 ? 0.5 : 0, cu = fr(u * 4 + off), cv = fr(v * 5);
      return cu < 0.025 || cv < 0.05 ? 0.3 : 1;
    }
    case "stucco": {
      // Orange peel: a few octaves of hash noise, shallow.
      const n = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
      return 0.5 + 0.25 * n(Math.floor(u * 64), Math.floor(v * 64)) + 0.25 * n(Math.floor(u * 23), Math.floor(v * 23));
    }
    case "hedge": {
      // Leaf clumps: value noise at three sizes, the largest the clumps, the smallest the leaves.
      const h2 = (x, y) => { const t = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return t - Math.floor(t); };
      const vn = (x, y, n) => {
        const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y), fx = X - i, fy = Y - j;
        const w = (k) => ((k % n) + n) % n, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
        const a = h2(w(i), w(j)), b = h2(w(i + 1), w(j)), c = h2(w(i), w(j + 1)), d = h2(w(i + 1), w(j + 1));
        return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
      };
      return 0.5 * vn(u, v, 6) + 0.3 * vn(u, v, 17) + 0.2 * vn(u, v, 53);
    }
    default: return 1;
  }
}

//: A normal map (RGBA bytes, tangent space, +z out of the surface) from heights over a w x h grid
//: (row 0 at the top), by central differences with wrap; ``strength`` scales the slopes.
export function normalsFromHeights(heights, w, h, strength = 2) {
  const out = new Uint8ClampedArray(w * h * 4);
  const at = (x, y) => heights[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    // (v grows up the tile while rows grow down it: the y slope's sign flips.)
    let nx = -dx, ny = dy, nz = 1;
    const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L;
    const i = (y * w + x) * 4;
    out[i] = Math.round((nx * 0.5 + 0.5) * 255); out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255); out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255); out[i + 3] = 255;
  }
  return out;
}
