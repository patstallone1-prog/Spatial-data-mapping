// A basketball court as the game needs it: its own frame, its hoops, its lines (docs/180). The frame:
// x along the court, z across it, y up from its surface, the middle at nought. The page's own
// court ({x, z, a, l, w, s}, sf-corridor-parks.json) sits in the world turned by ``a``. The hoops stand
// where module 17 draws them. Pure.

import { RIM_R, RIM_Y } from "./ball.mjs";

export const BOARD_FROM_END = 1.2, RIM_FROM_BOARD = 0.4, ARC_R = 6.75, CORNER_IN = 0.9, FT_FROM_END = 5.79;
export const isHoops = (s) => /^basketball/.test(s || "");

//: How far out the three-point line is (m): the real 6.75 where there is room for it, nearer on a small court. The line that is
//: painted is this one (module 17 markCourt, KerbsideHoops.cpp): what is counted and cleared is what one sees. A single basket
//: on bare ground has no line on the page; there it is this distance all the same.
export const arcOf = (l, w, ends) => Math.min(ARC_R, w / 2 - 0.35, l / ends - 2.2);
export function makeCourt(c) {
  const ends = c.s === "basketball" ? [-1, 1] : [-1], L = c.l, W = c.w;
  const hoops = ends.map((dir) => {
    const bx = dir * (L / 2 - BOARD_FROM_END), x = bx - dir * RIM_FROM_BOARD;
    return { dir, x, z: 0, y: RIM_Y,
      board: { x0: bx - 0.03, x1: bx + 0.03, y0: RIM_Y + 0.3 - 0.525, y1: RIM_Y + 0.3 + 0.525, z0: -0.9, z1: 0.9 },
      pole: { x: dir * (L / 2 + 0.45), z: 0, r: 0.08, y1: 3.4 }, ft: x - dir * Math.max(3.2, Math.min(4.2, FT_FROM_END - (L / 2 - Math.abs(x)))) };
  });
  // The pad runs past the lines; the fence stands on its edge.
  const run = c.run ?? 1.7;
  const cs = Math.cos(c.a || 0), sn = Math.sin(c.a || 0);
  const C = { ...c, l: L, w: W, hoops, lined: c.s !== "basketball_hoop", full: ends.length === 2, y: c.y || 0,
    box: { x0: -L / 2 - run, x1: L / 2 + run, z0: -W / 2 - run, z1: W / 2 + run, h: 3.05 },
    arc: arcOf(L, W, ends.length),
    toWorld: (x, z) => [C.x + cs * x + sn * z, C.z - sn * x + cs * z],
    toCourt: (X, Z) => [cs * (X - C.x) - sn * (Z - C.z), sn * (X - C.x) + cs * (Z - C.z)],
    yawToWorld: (y) => y + (c.a || 0), yawToCourt: (y) => y - (c.a || 0) };
  return C;
}
export const envOf = (C) => ({ hoops: C.hoops, box: C.box });
//: How far (x, z) is from the middle of hoop ``h``, over the ground.
export const rimDist = (h, x, z) => Math.hypot(x - h.x, z - h.z);
export const inBounds = (C, x, z, m = 0) => Math.abs(x) <= C.l / 2 + m && Math.abs(z) <= C.w / 2 + m;
export const isThree = (C, h, x, z) => rimDist(h, x, z) > C.arc || (Math.abs(z) > C.w / 2 - CORNER_IN && rimDist(h, x, z) > C.arc - 0.6);
export { RIM_R, RIM_Y };
