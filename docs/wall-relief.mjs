// Wall relief: the few patterns a wall material is built in, as a height at every point.
//
// A wall in the city is a flat sheet of triangles. What makes a brick wall brick is a centimetre
// of depth: the mortar set back from the faces, the edge of each brick catching the sun and the
// joint under it in shadow. This module holds that depth as a picture a pattern -- how far out the
// surface stands at each point (blue), which way it faces there (red, green: the slope along the
// wall and up it) and how its own colour differs from the wall's (alpha: one brick a shade off the
// next) -- and the page's shader (module 02, WALL_RELIEF) walks the eye's ray through it at every
// pixel, so a brick hides the joint behind it and throws its shadow, with no triangle added.
//
// Every pattern is worked out here from a seed, the same on every machine, and repeats without a
// seam: nothing is downloaded and nothing is stored but the numbers below.
//
// Pure: no three.js, no DOM. ``bake(id)`` returns bytes; the page makes the texture.

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);
const wrap = (i, n) => ((i % n) + n) % n;

//: A number in [0, 1) from two whole numbers and a seed, the same everywhere.
export function hash(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul((seed | 0) + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

//: Smooth noise over the unit square that repeats: ``px`` by ``py`` cells across it.
export function noise(u, v, px, py, seed = 0) {
  const x = u * px, y = v * py;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let fx = x - x0, fy = y - y0;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(wrap(x0, px), wrap(y0, py), seed), b = hash(wrap(x0 + 1, px), wrap(y0, py), seed);
  const c = hash(wrap(x0, px), wrap(y0 + 1, py), seed), d = hash(wrap(x0 + 1, px), wrap(y0 + 1, py), seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

//: Several sizes of it laid over one another (each half the size and half the strength), 0..1.
export function fbm(u, v, px, py, octaves, seed = 0) {
  let sum = 0, amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += noise(u, v, px << o, py << o, seed + o * 17) * amp;
    total += amp; amp *= 0.5;
  }
  return sum / total;
}

//: Where a row's pieces end, as fractions of the row that sum to one: pieces between ``lo`` and
//: ``hi`` of the row wide, by the seed.
export function pieces(row, lo, hi, seed) {
  const cuts = [0];
  let at = 0, i = 0;
  while (at < 1 - lo * 1.5) {
    at += lo + (hi - lo) * hash(row, i, seed);
    i += 1;
    if (at < 1 - lo * 0.6) cuts.push(at); else break;
  }
  cuts.push(1);
  return cuts;
}
function pieceAt(cuts, x) {
  let k = 0;
  while (k < cuts.length - 2 && x >= cuts[k + 1]) k += 1;
  return k;
}

// The patterns. ``tile_m``: the metres one repeat spans along the wall and up it. ``depth_m``:
// how far the lowest point lies behind the highest. ``at(u, v)``: [height 0..1, shade], u along
// the wall and v up it, each 0..1 over one repeat; shade is the surface's own colour there as a
// multiple of the wall's (1: the same).
function brick(bond) {
  // A modular brick, 194 by 57 mm in a 10 mm joint: 203 mm along and 67 mm a course.
  const COLS = 6, ROWS = 18, MOD = [203, 67], JOINT = 10;
  return {
    size: 512, tile_m: [COLS * MOD[0] / 1000, ROWS * MOD[1] / 1000], depth_m: 0.009, mortar: true,
    at(u, v) {
      const row = Math.min(ROWS - 1, Math.floor(v * ROWS));
      // Common bond: every sixth course is headers, the bricks laid end on.
      const header = bond === "common" && row % 6 === 5;
      const cols = header ? COLS * 2 : COLS, long = header ? MOD[0] / 2 : MOD[0];
      const x = u * cols + (row % 2 ? 0.5 : 0), col = wrap(Math.floor(x), cols);
      const fx = x - Math.floor(x), fy = v * ROWS - row;
      const edge = Math.min(Math.min(fx, 1 - fx) * long, Math.min(fy, 1 - fy) * MOD[1]) - JOINT / 2;
      const grit = fbm(u, v, 96, 96, 3, 5);
      if (edge <= 0) {
        // The joint: struck a little hollow, sandy.
        return [0.1 + 0.1 * smooth(-JOINT / 2, 0, edge) + 0.08 * grit, 1.0];
      }
      const id = hash(col, row, header ? 91 : 7);
      // Each brick sits a hair proud or shy and is never flat; its arris is rounded.
      const face = 0.82 + 0.12 * (id - 0.5) + 0.1 * (grit - 0.5) + 0.05 * (noise(u, v, 24, 24, 3) - 0.5);
      const h = 0.34 + (face - 0.34) * smooth(0, 3.5, edge);
      // One brick a shade off the next; one in eleven burnt dark.
      const shade = (id > 0.91 ? 0.7 : 0.88 + 0.26 * hash(col, row, 31)) * (0.96 + 0.08 * grit);
      return [h, shade];
    },
  };
}
function lap(exposureMm, rows, widthM, buttMm) {
  // Boards laid each over the one below: its lower edge stands proud and the face runs back
  // under the board above. The shadow under every edge is what a boarded wall looks like.
  return {
    size: 256, tile_m: [widthM, rows * exposureMm / 1000], depth_m: buttMm / 1000,
    at(u, v) {
      const row = Math.min(rows - 1, Math.floor(v * rows)), fy = v * rows - row;
      // The butt joint where two lengths meet, a different place on every board.
      const joint = hash(row, 3, 11), gap = Math.abs(fract(u - joint + 0.5) - 0.5) * widthM * 1000;
      const grain = noise(u, v, 6, 96, 21 + row) - 0.5;
      let h = 1 - 0.72 * smooth(0.0, 0.94, fy) + 0.05 * grain;
      // The edge itself is eased, not a knife.
      h -= 0.06 * (1 - smooth(0, 0.06, fy));
      if (gap < 1.6) h = Math.min(h, 0.2);
      return [clamp(h), 0.97 + 0.06 * hash(row, 5, 13) + 0.03 * grain];
    },
  };
}
//: Planks laid flat to one another with a channel between them, painted all through: ``cut`` is the
//: channel's shape from a board's edge -- "bevel" (the edges planed off at 45 degrees into a gap, so
//: the light slides down into it), "square" (the boards close, the edges straight down: a thin black
//: line in the sun) or "cove" (San Francisco's rustic: a hollow scooped along the top of each board,
//: the next one's square edge over it).
function plank(cut, { boardMm, gapMm, rows, widthM, depthMm }) {
  return {
    size: 512, tile_m: [widthM, rows * boardMm / 1000], depth_m: depthMm / 1000,
    at(u, v) {
      const row = Math.min(rows - 1, Math.floor(v * rows)), mm = (v * rows - row) * boardMm;
      const id = hash(row, 7, 151), grain = noise(u, v, 5, 24 * rows, 153 + row) - 0.5;
      // Each board sits a hair in or out, and is a little cupped.
      const cup = Math.abs(mm / boardMm - 0.5) * 2;
      const face = 0.9 + 0.05 * (id - 0.5) - 0.03 * cup * cup + 0.035 * grain;
      const edge = Math.min(mm, boardMm - mm) - gapMm / 2;
      let h = face;
      if (cut === "bevel") h = Math.min(face, 0.04 + Math.max(0, edge) / depthMm * 0.96);
      else if (cut === "square") h = edge < 0 ? 0.05 : Math.min(face, 0.55 + edge / 1.6 * 0.5);
      else {
        // (Up the wall: the board's face, then the hollow along its top, then the next one's edge.)
        const hollow = 34, into = mm - (boardMm - hollow);
        if (into > 0) { const t = into / hollow; h = face * (1 - 0.9 * Math.sqrt(clamp(1 - (1 - t) ** 2))); }
        if (mm < 1.2) h = Math.min(h, 0.6 + 0.3 * mm / 1.2);
      }
      // Where two lengths meet: caulked and painted, a hairline.
      const at = hash(row, 3, 155), off = Math.abs(fract(u - at + 0.5) - 0.5) * widthM * 1000;
      if (off < 1.8 && cut !== "square") h = Math.min(h, face - 0.12);
      // A nail either end of a length and at the studs, set and filled: a shallow dimple.
      const stud = (fract(u * widthM / 0.6 + 0.5 * id) - 0.5) * 600, up = mm - boardMm * 0.3, r = Math.hypot(stud, up);
      if (r < 3.4) h = Math.min(h, face - 0.1 * (1 - r / 3.4));
      return [clamp(h), 0.985 + 0.03 * id + 0.02 * grain];
    },
  };
}
//: Shakes and shingles for a roof (and rough walls): split, thick at the butt, no two alike.
function shake() {
  const ROWS = 6, EXPOSURE = 0.19, WIDTH = 2.0, rowsCuts = Array.from({ length: ROWS }, (_, r) => pieces(r, 0.045, 0.12, 161));
  return {
    size: 512, tile_m: [WIDTH, ROWS * EXPOSURE], depth_m: 0.022,
    at(u, v) {
      const row = Math.min(ROWS - 1, Math.floor(v * ROWS)), uu = fract(u + hash(row, 9, 163)), cuts = rowsCuts[row], k = pieceAt(cuts, uu);
      const id = hash(row, k, 165), low = 0.12 * (hash(row, k, 167) - 0.3), fy = clamp((v * ROWS - row - low * 0.6) / (1 - low * 0.6));
      const gap = Math.min(uu - cuts[k], cuts[k + 1] - uu) * WIDTH * 1000, split = noise(u, v, 110, 5, 169 + row) - 0.5;
      let h = (0.72 + 0.28 * id) * (1 - 0.74 * smooth(0, 0.96, fy)) + 0.13 * split;
      if (v * ROWS - row < low * 0.6) h = 0.2;
      if (gap < 4) h = Math.min(h, 0.08);
      return [clamp(h), (0.8 + 0.4 * hash(row, k, 171)) * (1 + 0.16 * split)];
    },
  };
}
//: Laminated asphalt shingles: courses five and five eighths, the tabs of the upper layer uneven in
//: width over the lower, every tab its own blend of granules.
function asphaltShingle() {
  const ROWS = 8, EXPOSURE = 0.143, WIDTH = 2.0, rowsCuts = Array.from({ length: ROWS }, (_, r) => pieces(r, 0.05, 0.13, 181));
  return {
    size: 512, tile_m: [WIDTH, ROWS * EXPOSURE], depth_m: 0.007,
    at(u, v) {
      const row = Math.min(ROWS - 1, Math.floor(v * ROWS)), fy = v * ROWS - row, uu = fract(u + hash(row, 9, 183)), cuts = rowsCuts[row], k = pieceAt(cuts, uu);
      const upper = (k + row) % 2 === 0, id = hash(row, k, 185), granule = hash(Math.floor(u * 512), Math.floor(v * 512), 187) - 0.5;
      let h = (upper ? 0.92 : 0.52) - 0.34 * fy + 0.12 * granule;
      if (fy < 0.05) h = Math.min(h, 0.3 + 12 * fy * 0.5);
      return [clamp(h), (0.74 + 0.46 * id) * (upper ? 1.04 : 0.9) * (1 + 0.34 * granule)];
    },
  };
}
//: Standing-seam metal: flat pans, a rib folded up between each two, pencil stiffeners in the pan.
function standingSeam() {
  const PANS = 5, PAN = 0.4;
  return {
    size: 512, tile_m: [PANS * PAN, 2.4], depth_m: 0.024,
    at(u, v) {
      const x = u * PANS, col = wrap(Math.floor(x), PANS), off = Math.min(fract(x), 1 - fract(x)) * PAN * 1000;
      const stiff = Math.min(Math.abs(fract(x) - 1 / 3), Math.abs(fract(x) - 2 / 3)) * PAN * 1000;
      const oil = fbm(u, v, 6, 4, 2, 191);
      let h = 0.17 + 0.06 * oil + 0.06 * (1 - smooth(0, 9, stiff));
      if (off < 9) h = 0.2 + 0.78 * (1 - smooth(5, 9, off));
      return [clamp(h), 0.97 + 0.05 * hash(col, 1, 193)];
    },
  };
}
//: Formed metal wall panels: trays 600 by 1200 with a finger-wide joint, a little oil-canned.
function metalPanel() {
  const NX = 2, NY = 4, W = 2.4, H = 2.4;
  return {
    size: 512, tile_m: [W, H], depth_m: 0.014,
    at(u, v) {
      const fx = fract(u * NX), fy = fract(v * NY), edge = Math.min(Math.min(fx, 1 - fx) * W / NX, Math.min(fy, 1 - fy) * H / NY) * 1000 - 5;
      const id = hash(wrap(Math.floor(u * NX), NX), wrap(Math.floor(v * NY), NY), 195), oil = fbm(u, v, 5, 6, 2, 197);
      return [edge < 0 ? 0.05 : clamp(0.3 + 0.55 * smooth(0, 7, edge) + 0.05 * oil + 0.03 * id), 0.96 + 0.07 * id];
    },
  };
}
function shingle() {
  // Sawn shingles: courses five inches to the weather, each shingle its own width and thickness,
  // a gap between neighbours.
  const ROWS = 8, EXPOSURE = 0.13, WIDTH = 1.6;
  const rowsCuts = Array.from({ length: ROWS }, (_, r) => pieces(r, 0.055, 0.13, 41));
  return {
    size: 512, tile_m: [WIDTH, ROWS * EXPOSURE], depth_m: 0.012,
    at(u, v) {
      const row = Math.min(ROWS - 1, Math.floor(v * ROWS)), fy = v * ROWS - row;
      // (Each course starts somewhere of its own, so no joint runs up the wall at the repeat.)
      const uu = fract(u + hash(row, 9, 45)), cuts = rowsCuts[row], k = pieceAt(cuts, uu);
      const gap = Math.min(uu - cuts[k], cuts[k + 1] - uu) * WIDTH * 1000;
      const id = hash(row, k, 43), grain = noise(u, v, 96, 6, 47 + row) - 0.5;
      let h = (0.86 + 0.14 * id) * (1 - 0.7 * smooth(0, 0.95, fy)) + 0.05 * grain;
      if (gap < 2.2) h = Math.min(h, 0.12);
      return [clamp(h), (0.9 + 0.2 * hash(row, k, 53)) * (1 + 0.05 * grain)];
    },
  };
}
function boardBatten() {
  // Wide boards upright, a batten over every joint.
  const BOARDS = 4, BOARD = 0.3, BATTEN = 0.05;
  return {
    size: 256, tile_m: [BOARDS * BOARD, 2.4], depth_m: 0.019,
    at(u, v) {
      const x = u * BOARDS, col = wrap(Math.floor(x), BOARDS), fx = x - Math.floor(x);
      const off = Math.min(fx, 1 - fx) * BOARD;
      const grain = noise(u, v, 96, 5, 61 + col) - 0.5;
      const batten = 1 - smooth(BATTEN / 2 - 0.004, BATTEN / 2, off);
      return [clamp(0.16 + 0.06 * grain + 0.8 * batten), 0.98 + 0.04 * hash(col, 0, 63) + 0.03 * grain];
    },
  };
}
function stucco(kind) {
  if (kind === "dash") {
    // A knock-down or lace finish: flat-topped islands with the rough coat showing between.
    return {
      size: 512, tile_m: [1.6, 1.6], depth_m: 0.006,
      at(u, v) {
        const blobs = fbm(u, v, 22, 22, 3, 71), fine = fbm(u, v, 128, 128, 2, 73);
        const top = smooth(0.46, 0.56, blobs);
        return [clamp(0.22 + 0.2 * fine + top * (0.55 + 0.06 * fine)), 0.98 + 0.04 * top];
      },
    };
  }
  if (kind === "smooth") {
    // A steel-trowelled finish: nearly flat, the trowel's long shallow sweeps.
    return {
      size: 256, tile_m: [2.4, 2.4], depth_m: 0.0025,
      at(u, v) {
        const sweep = fbm(u, v, 5, 7, 3, 81), fine = fbm(u, v, 96, 96, 2, 83);
        return [clamp(0.25 + 0.5 * sweep + 0.25 * fine), 1.0];
      },
    };
  }
  // A sand-float finish, the city's commonest: fine pits and grains, no direction to it.
  return {
    size: 512, tile_m: [1.2, 1.2], depth_m: 0.0035,
    at(u, v) {
      const grains = fbm(u, v, 72, 72, 4, 91), lumps = fbm(u, v, 9, 9, 2, 93);
      return [clamp(0.5 + 1.1 * (grains - 0.5) + 0.3 * (lumps - 0.5)), 0.99 + 0.04 * (lumps - 0.5)];
    },
  };
}
function concrete(kind) {
  if (kind === "board") {
    // Cast against sawn boards: each board's grain and its step from the next left in the face,
    // a fin of paste where two boards met, and the form ties' holes.
    const ROWS = 8, BOARD = 0.15, WIDTH = 2.4;
    return {
      size: 512, tile_m: [WIDTH, ROWS * BOARD], depth_m: 0.005,
      at(u, v) {
        const row = Math.min(ROWS - 1, Math.floor(v * ROWS)), fy = v * ROWS - row;
        const grain = noise(u, v, 5, 192, 101 + row);
        let h = 0.45 + 0.22 * (hash(row, 1, 103) - 0.5) + 0.3 * (grain - 0.5);
        const seam = Math.min(fy, 1 - fy) * BOARD * 1000;
        if (seam < 1.5) h = 0.95;
        // A tie every 600 mm along, in every fourth board.
        if (row % 4 === 1) {
          const tx = (fract(u * 4) - 0.5) * WIDTH / 4, ty = (fy - 0.5) * BOARD, r = Math.hypot(tx, ty);
          if (r < 0.014) h = Math.min(h, 0.05 + 0.5 * smooth(0.006, 0.014, r));
        }
        return [clamp(h), 0.97 + 0.07 * (hash(row, 2, 105) - 0.5) + 0.04 * (grain - 0.5)];
      },
    };
  }
  // Cast against plywood: flat panels with a rebate between them, tie holes, air pockets.
  const W = 2.4, H = 2.4, PANEL = 1.2;
  return {
    size: 512, tile_m: [W, H], depth_m: 0.007,
    at(u, v) {
      const px = fract(u * W / PANEL), py = fract(v * H / PANEL);
      const rebate = Math.min(Math.min(px, 1 - px), Math.min(py, 1 - py)) * PANEL * 1000;
      const cloud = fbm(u, v, 6, 6, 3, 111), fine = fbm(u, v, 128, 128, 2, 113);
      let h = 0.8 + 0.1 * (cloud - 0.5) + 0.06 * (fine - 0.5);
      if (rebate < 9) h = 0.12 + 0.68 * smooth(6, 9, rebate);
      for (const [cx, cy] of [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]]) {
        const r = Math.hypot((px - cx) * PANEL, (py - cy) * PANEL);
        if (r < 0.016) h = Math.min(h, 0.04 + 0.7 * smooth(0.008, 0.016, r));
      }
      // Bug holes: a few pockets where air stayed against the form.
      const cell = [Math.floor(u * 40), Math.floor(v * 40)];
      if (hash(cell[0], cell[1], 115) > 0.965) {
        const r = Math.hypot(fract(u * 40) - 0.5, fract(v * 40) - 0.5);
        if (r < 0.16) h = Math.min(h, 0.35);
      }
      return [clamp(h), 0.97 + 0.08 * (cloud - 0.5)];
    },
  };
}
function stone(kind) {
  if (kind === "rubble") {
    // Rubble: stones as they came, fitted, the mortar deep between them.
    const NX = 8, NY = 7;
    return {
      size: 512, tile_m: [2.0, 1.75], depth_m: 0.03, mortar: true,
      at(u, v) {
        const x = u * NX, y = v * NY, cx = Math.floor(x), cy = Math.floor(y);
        let d1 = 9, d2 = 9, id = 0;
        for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) {
          const gx = wrap(cx + i, NX), gy = wrap(cy + j, NY);
          const dx = cx + i + 0.15 + 0.7 * hash(gx, gy, 121) - x, dy = cy + j + 0.15 + 0.7 * hash(gx, gy, 123) - y;
          const d = Math.hypot(dx, dy);
          if (d < d1) { d2 = d1; d1 = d; id = hash(gx, gy, 125); } else if (d < d2) d2 = d;
        }
        const edge = d2 - d1, rough = fbm(u, v, 48, 48, 3, 127);
        const h = 0.08 + smooth(0.03, 0.2, edge) * (0.5 + 0.3 * id + 0.14 * (1 - d1)) + 0.14 * (rough - 0.5);
        return [clamp(h), edge < 0.05 ? 1.0 : (0.84 + 0.32 * id) * (0.95 + 0.1 * rough)];
      },
    };
  }
  // Coursed ashlar, rock-faced: tall courses and short in turn, each block's face left rough and
  // standing out from its margins.
  const COURSES = [0.15, 0.1, 0.15, 0.1, 0.15, 0.1, 0.15, 0.1], W = 2.4, H = 2.0;
  const tops = COURSES.reduce((list, c) => (list.push(list[list.length - 1] + c), list), [0]);
  const rowsCuts = COURSES.map((_, r) => pieces(r, 0.13, 0.26, 131));
  return {
    size: 512, tile_m: [W, H], depth_m: 0.024, mortar: true,
    at(u, v) {
      const row = pieceAt(tops, v), uu = fract(u + hash(row, 9, 137)), cuts = rowsCuts[row], k = pieceAt(cuts, uu);
      const ex = Math.min(uu - cuts[k], cuts[k + 1] - uu) * W * 1000, ey = Math.min(v - tops[row], tops[row + 1] - v) * H * 1000;
      const edge = Math.min(ex, ey) - 5, id = hash(row, k, 133), rough = fbm(u, v, 40, 40, 4, 135);
      if (edge <= 0) return [0.06 + 0.06 * rough, 1.0];
      const h = 0.3 + smooth(0, 28, edge) * (0.38 + 0.16 * id) + 0.3 * (rough - 0.5) * smooth(0, 14, edge);
      return [clamp(h), (0.86 + 0.28 * id) * (0.95 + 0.1 * rough)];
    },
  };
}
function tile() {
  // Glazed tile, six inches square, each a little pillowed, the grout below the glaze.
  const N = 8, TILE = 0.152;
  return {
    size: 512, tile_m: [N * TILE, N * TILE], depth_m: 0.003, mortar: true,
    at(u, v) {
      const x = u * N, y = v * N, fx = x - Math.floor(x), fy = y - Math.floor(y);
      const edge = Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy)) * TILE * 1000 - 3;
      if (edge <= 0) return [0.1, 0.9];
      const id = hash(wrap(Math.floor(x), N), wrap(Math.floor(y), N), 141);
      return [0.55 + 0.4 * smooth(0, 9, edge) + 0.04 * (id - 0.5), 0.96 + 0.08 * id];
    },
  };
}

export const PATTERNS = Object.freeze({
  "brick-running": brick("running"),
  "brick-common": brick("common"),
  "lap-narrow": lap(102, 8, 2.4, 12),      // four-inch clapboard, the Victorian and Edwardian houses'
  "lap-wide": lap(152, 8, 3.0, 14),        // six-inch: a later house's, and vinyl's
  "plank-bevel": plank("bevel", { boardMm: 142, gapMm: 7, rows: 6, widthM: 2.6, depthMm: 12 }),   // a 1x6, its edges planed off into the gap
  "plank-square": plank("square", { boardMm: 128, gapMm: 4, rows: 7, widthM: 2.6, depthMm: 10 }),  // the same boards close, straight down between
  "plank-cove": plank("cove", { boardMm: 178, gapMm: 0, rows: 5, widthM: 2.8, depthMm: 13 }),      // rustic: the Victorian and Edwardian houses' own
  shingle: shingle(),
  shake: shake(),
  "roof-asphalt": asphaltShingle(),
  "roof-seam": standingSeam(),
  "metal-panel": metalPanel(),
  "board-batten": boardBatten(),
  "stucco-sand": stucco("sand"),
  "stucco-dash": stucco("dash"),
  "stucco-smooth": stucco("smooth"),
  "concrete-board": concrete("board"),
  "concrete-panel": concrete("panel"),
  "stone-ashlar": stone("ashlar"),
  "stone-rubble": stone("rubble"),
  tile: tile(),
});

//: The steepest slope a pattern's picture records (rise over run): a board's edge is a step, and
//: a step's slope is whatever the picture's texel makes it.
export const MAX_SLOPE = 2;

const BAKED = new Map();
//: A baked pattern let go: once its picture is on the graphics card the page has no use for the
//: bytes (a megabyte a pattern), and works them out again if it ever has.
export function forget(id) { return BAKED.delete(id); }
//: A pattern as a picture: {size, data (RGBA bytes, row 0 the bottom of the wall), tile_m,
//: depth_m, mean (its average height), mortar}. Red and green: the unit normal's lean along the
//: wall and up it; blue: height; alpha: shade / 2. (The same layout as a scanned wall's picture,
//: docs/textures/relief: there the shade is a colour picture of its own.)
export function bake(id) {
  if (BAKED.has(id)) return BAKED.get(id);
  const p = PATTERNS[id];
  if (!p) return null;
  const n = p.size, heights = new Float32Array(n * n), data = new Uint8Array(n * n * 4);
  let sum = 0;
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
    const [h, shade] = p.at((x + 0.5) / n, (y + 0.5) / n);
    heights[y * n + x] = h; sum += h;
    data[(y * n + x) * 4 + 2] = Math.round(clamp(h) * 255);
    data[(y * n + x) * 4 + 3] = Math.round(clamp(shade / 2) * 255);
  }
  const texel = [p.tile_m[0] / n, p.tile_m[1] / n];
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
    const hx = heights[y * n + wrap(x + 1, n)] - heights[y * n + wrap(x - 1, n)];
    const hy = heights[wrap(y + 1, n) * n + x] - heights[wrap(y - 1, n) * n + x];
    const sx = clamp(hx * p.depth_m / (2 * texel[0]), -MAX_SLOPE, MAX_SLOPE), sy = clamp(hy * p.depth_m / (2 * texel[1]), -MAX_SLOPE, MAX_SLOPE);
    const len = Math.hypot(sx, sy, 1);
    data[(y * n + x) * 4] = Math.round((-sx / len * 0.5 + 0.5) * 255);
    data[(y * n + x) * 4 + 1] = Math.round((-sy / len * 0.5 + 0.5) * 255);
  }
  const baked = { id, size: n, data, tile_m: p.tile_m, depth_m: p.depth_m, mean: sum / (n * n), mortar: Boolean(p.mortar) };
  BAKED.set(id, baked);
  return baked;
}

//: The height of a baked pattern at a point (u, v in repeats), read as the shader reads it:
//: the four texels about the point, weighed. For the tests' own ray walk.
export function heightAt(baked, u, v) {
  const n = baked.size, x = fract(u) * n - 0.5, y = fract(v) * n - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (i, j) => baked.data[(wrap(j, n) * n + wrap(i, n)) * 4 + 2] / 255;
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

//: The shader's ray walk, in plain numbers (the tests check the shader's method against the
//: pattern it walks): from a point of the wall's plane (u, v in metres along and up), looking
//: along ``view`` (toward the eye: along, up, out of the wall), the point of the relief the eye
//: sees: {u, v (metres), depth (0 at the wall's plane .. 1 the pattern's floor)}.
export function trace(baked, u, v, view, steps = 16) {
  const out = Math.max(view[2], 0.12), dir = [-view[0] / out * baked.depth_m, -view[1] / out * baked.depth_m];
  const at = (d) => 1 - heightAt(baked, (u + dir[0] * d) / baked.tile_m[0], (v + dir[1] * d) / baked.tile_m[1]);
  const layer = 1 / steps;
  let d = 0, floor = at(0), dPrev = 0, floorPrev = floor;
  for (let i = 0; i < steps && d < floor; i += 1) { dPrev = d; floorPrev = floor; d += layer; floor = at(d); }
  const after = floor - d, before = floorPrev - dPrev;
  const hit = before - after > 1e-6 ? dPrev + (d - dPrev) * clamp(before / (before - after)) : d;
  return { u: u + dir[0] * hit, v: v + dir[1] * hit, depth: hit };
}

//: Whether the sun reaches a point of the relief (``depth`` down at u, v metres), the sun toward
//: ``sun`` (along, up, out): 1 lit .. 0 shaded, as the shader finds it in ``steps`` looks.
export function sunlit(baked, u, v, depth, sun, steps = 5) {
  if (sun[2] <= 0.03) return 1;
  const k = baked.depth_m / Math.max(sun[2], 0.15);
  let shade = 0;
  for (let j = 1; j <= steps; j += 1) {
    const f = j / steps, ray = depth * (1 - f);
    const floor = 1 - heightAt(baked, (u + sun[0] * k * depth * f) / baked.tile_m[0], (v + sun[1] * k * depth * f) / baked.tile_m[1]);
    shade = Math.max(shade, ray - floor);
  }
  return 1 - clamp(shade * 6);
}

export default { PATTERNS, bake, forget, heightAt, trace, sunlit, hash, noise, fbm, MAX_SLOPE, TAU };
