// A building's inside woodwork: baseboard, crown moulding, casings round every open doorway, the
// board lining each doorway's thickness, and a guard on every outside corner and wall end
// (docs/154-room-trim.md).
//
// It is not laid wall by wall. The walls of a storey are put together in plan (their rectangles
// joined, polygon-clipping), and what is left of the floor inside the outside walls has an outline:
// every wall face there is, in order round each room, with every corner known for an inside or an
// outside one. A moulding is that outline swept with its profile, so it meets itself in a mitre at
// every corner, comes round every wall end, and passes behind nothing that is not there. The base
// follows the outline of the floor; the crown follows the same with the walls over the doorways
// put in, so it runs on over a doorway the base stops at.
//
// Pure geometry: ``trimPlan`` (plan, in the storey's own metres), ``trimGeometry`` (triangles by
// material), and ``trimMeshes`` with THREE. One mesh for each material of a storey, the materials
// shared by every house (a handful of paints and woods, one kind of shader).
import clipping from "./vendor/polygon-clipping-0.15.7/index.mjs";

//: The paints and woods. ``linen`` is the paint of the windows' trim (page module 25,
//: HOUSE_FIXTURE_MATERIALS.inside): a painted house's doors and windows are one colour.
export const TRIM_PAINTS = { linen: 0xf0ece2, white: 0xf4f2ec, cream: 0xe9dfc9 };
export const TRIM_WOODS = { oak: 0xb08a5c, walnut: 0x6f4e37, mahogany: 0x7a4632 };
export const TRIM_RUBBER = { stone: 0x8a8276, cocoa: 0x5e5147 };

// Profiles: points from the wall's face ([out from the wall, up from the floor]) for a base; from
// the wall under it to the ceiling for a crown ([out, down from the ceiling]); across a casing
// ([from the opening's edge outward, thickness]).
const base = (h, t, cap, shoe = 0) => [...(shoe ? [[t + shoe, 0], [t + shoe, shoe * 1.3], [t, shoe * 2.1]] : [[t, 0]]),
  ...(cap ? [[t, h - 0.03], [t * 0.62, h - 0.016], [t * 0.55, h - 0.004], [0, h]] : [[t, h - 0.004], [t - 0.004, h], [0, h]])];
const cove = (drop, out) => [[0, drop], [0.008, drop], [0.012, drop * 0.82], [out * 0.42, drop * 0.45], [out * 0.8, drop * 0.2], [out, drop * 0.14], [out, 0]];
//: A house's way with its trim. ``w`` a casing's width (the windows' own, DETAIL.inside_w, on a
//: plain house), ``head`` its head's height and ``cap`` the strip over it, ``reveal`` the lining's
//: edge left showing inside it. ``rail``: a chair rail's height.
export const TRIM_LOOKS = {
  modern: { base: base(0.095, 0.016, false), crown: cove(0.05, 0.045), w: 0.07, t: [0.022, 0.022], head: 0.07, cap: 0, corner: 0.022 },
  painted: { base: base(0.14, 0.015, true, 0.008), crown: cove(0.11, 0.085), w: 0.08, t: [0.017, 0.027], head: 0.095, cap: 0.018, corner: 0.03 },
  craftsman: { base: base(0.15, 0.016, false, 0.007), crown: cove(0.075, 0.05), w: 0.09, t: [0.024, 0.024], head: 0.125, cap: 0.022, corner: 0.035 },
  victorian: { base: base(0.18, 0.016, true, 0.009), crown: cove(0.14, 0.11), w: 0.095, t: [0.018, 0.029], head: 0.115, cap: 0.024, corner: 0.032, rail: 0.86 },
  // Shops and restaurants: a rubber or plain wood base, square casings, a slim bead at the ceiling.
  // (The rubber stands proud of the corner guards behind it: at one thickness the two fought.)
  shop: { base: [[0.014, 0], [0.009, 0.02], [0.009, 0.1], [0, 0.1]], crown: [[0, 0.03], [0.018, 0.03], [0.018, 0]], w: 0.06, t: [0.018, 0.018], head: 0.06, cap: 0, corner: 0.03 },
  dining: { base: base(0.14, 0.015, true), crown: cove(0.09, 0.07), w: 0.08, t: [0.017, 0.025], head: 0.09, cap: 0.018, corner: 0.03 },
};
export const JAMB_T = 0.018, GUARD_T = 0.007, CAP_T = 0.022;
//: How high a look's baseboard stands: a wet room's wall tiles start on it.
export const baseHeight = (look) => Math.max(...(TRIM_LOOKS[look.shape] || TRIM_LOOKS.modern).base.map((p) => p[1]));
const REVEAL = 0.006, STUB_M = 0.3, EPS = 1e-6;

export function trimSeed(id) {
  const digits = /(\d{5,})/.exec(String(id ?? ""));
  if (digits) return Number(digits[1]) >>> 0;
  let h = 2166136261; for (const c of String(id ?? "")) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
const nearestWood = (hex) => {
  const v = typeof hex === "number" ? hex : parseInt(String(hex || "#b08a5c").slice(1), 16);
  let best = "oak", d0 = Infinity;
  for (const [k, c] of Object.entries(TRIM_WOODS)) { const d = Math.hypot((v >> 16) - (c >> 16), ((v >> 8) & 255) - ((c >> 8) & 255), (v & 255) - (c & 255)); if (d < d0) { d0 = d; best = k; } }
  return best;
};
//: A house's look: { shape, tone, floorTone } -- ``shape`` of TRIM_LOOKS, ``tone`` the woodwork's
//: colour (a key of the palettes), ``floorTone`` its base's where that is another (a shop's
//: rubber). By the layout's own style where it has one, and the house's number.
export function trimLook({ id = "", style = null, usage = null, tier = null, service = null, wood = null } = {}) {
  const n = trimSeed(id), pick = (list, salt) => list[((Math.imul(n ^ salt, 2654435761) >>> 0) >>> 8) % list.length];
  if (usage) {
    const fine = service === "dining" || (usage === "restaurant" && tier === "premium");
    if (fine) return { shape: "dining", tone: nearestWood(wood) === "oak" ? "walnut" : nearestWood(wood), floorTone: null };
    if (usage === "restaurant" && service !== "counter" && tier !== "economy") return { shape: "shop", tone: nearestWood(wood), floorTone: null };
    return { shape: "shop", tone: "white", floorTone: pick(["stone", "cocoa"], 5) };
  }
  const old = ["traditional", "classic", "victorian", "edwardian", "craftsman"].includes(style);
  if (old) return pick([{ shape: "painted", tone: "linen" }, { shape: "painted", tone: "cream" }, { shape: "craftsman", tone: "oak" }, { shape: "victorian", tone: "linen" }, { shape: "victorian", tone: "walnut" }, { shape: "craftsman", tone: "linen" }], 11);
  return pick([{ shape: "modern", tone: "linen" }, { shape: "modern", tone: "white" }, { shape: "painted", tone: "linen" }, { shape: "craftsman", tone: "linen" }, { shape: "modern", tone: "linen" }, { shape: "modern", tone: "oak" }], 23);
}

// ---- the plan ------------------------------------------------------------------------------------
const snap = (v) => Math.round(v * 1e4) / 1e4;
const areaOf = (r) => { let a = 0; for (let i = 0; i < r.length; i += 1) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const open = (ring) => { const r = ring.map(([x, z]) => [snap(x), snap(z)]); if (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]) r.pop(); return r; };
//: The rectangle a stretch of wall (or the piece over a doorway) covers, run ``ea``/``eb`` past its ends.
export function wallRect(a, b, thick, ea = 0, eb = 0) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, h = thick / 2;
  const p = [a[0] - ux * ea, a[1] - uz * ea], q = [b[0] + ux * eb, b[1] + uz * eb];
  return [[p[0] + uz * h, p[1] - ux * h], [q[0] + uz * h, q[1] - ux * h], [q[0] - uz * h, q[1] + ux * h], [p[0] - uz * h, p[1] + ux * h]].map(([x, z]) => [snap(x), snap(z)]);
}
//: A closed ring moved ``d`` metres in from its own line, its corners met.
export function insetRing(ring, d) {
  const r = open(ring); if (r.length < 3) return r;
  const k = areaOf(r) > 0 ? 1 : -1;
  return r.map((c, i) => {
    const p = r[(i - 1 + r.length) % r.length], n = r[(i + 1) % r.length], l1 = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, l2 = Math.hypot(n[0] - c[0], n[1] - c[1]) || 1;
    const n1 = [-(c[1] - p[1]) / l1 * k, (c[0] - p[0]) / l1 * k], n2 = [-(n[1] - c[1]) / l2 * k, (n[0] - c[0]) / l2 * k], q = Math.max(0.25, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [c[0] + (n1[0] + n2[0]) / q * d, c[1] + (n1[1] + n2[1]) / q * d];
  });
}
//: Corners less than a few millimetres apart, and points along a straight side, taken out.
function tidy(ring, near = 0.004) {
  let r = ring.slice(), again = true;
  while (again && r.length > 3) {
    again = false;
    for (let i = 0; i < r.length; i += 1) {
      const p = r[(i - 1 + r.length) % r.length], c = r[i], n = r[(i + 1) % r.length];
      const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(n[0] - c[0], n[1] - c[1]);
      if (l1 < near || Math.abs((c[0] - p[0]) * (n[1] - c[1]) - (c[1] - p[1]) * (n[0] - c[0])) < 0.004 * Math.max(l1, l2) * Math.min(1, Math.min(l1, l2) / 0.05) && (c[0] - p[0]) * (n[0] - c[0]) + (c[1] - p[1]) * (n[1] - c[1]) > 0) { r.splice(i, 1); again = true; break; }
    }
  }
  return r;
}
//: What is left of ``outline`` (a list of rings: the inside of the outside walls, and any bay that
//: opens off it) with ``solids`` taken out: its faces as closed loops, the room on the left.
export function floorLoops(outline, solids) {
  const shell = outline.map((r) => [[...open(r)]]);
  let free = null;
  for (const grid of [1e4, 1e3, 5e2]) {
    const g = (r) => [r[0].map(([x, z]) => [Math.round(x * grid) / grid, Math.round(z * grid) / grid])];
    try { const whole = shell.length > 1 ? clipping.union(...shell.map(g)) : [g(shell[0])]; free = solids.length ? clipping.difference(whole, ...solids.map((s) => g([s]))) : whole; break; } catch { free = null; }
  }
  if (!free) return null;
  const loops = [];
  for (const poly of free) {
    const outer = open(poly[0]); let per = 0;
    for (let i = 0; i < outer.length; i += 1) { const p = outer[i], q = outer[(i + 1) % outer.length]; per += Math.hypot(q[0] - p[0], q[1] - p[1]); }
    // (A slit between two walls, or a wall and the outside one: nobody sees into it.)
    if (Math.abs(areaOf(outer)) * 2 / (per || 1) < 0.06) continue;
    poly.forEach((ring, k) => {
      let r = tidy(open(ring)); if (r.length < 3 || Math.abs(areaOf(r)) < 0.002) return;
      if ((areaOf(r) > 0) !== (k === 0)) r = r.reverse();
      loops.push(loopOf(r));
    });
  }
  return loops;
}
//: Each side of a loop with its way, its length and the way into the room, and each corner's kind:
//: ``turn`` over 0 for the corner of a room, under 0 for a corner of the wall that stands out into it.
function loopOf(pts) {
  const n = pts.length, sides = pts.map((a, i) => { const b = pts[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len; return { a, b, len, ux, uz, nx: -uz, nz: ux }; });
  const corners = pts.map((p, i) => { const s = sides[(i - 1 + n) % n], t = sides[i], turn = Math.atan2(s.ux * t.uz - s.uz * t.ux, s.ux * t.ux + s.uz * t.uz), k = Math.max(0.34, 1 + s.nx * t.nx + s.nz * t.nz); return { p, turn, m: [(s.nx + t.nx) / k, (s.nz + t.nz) / k] }; });
  return { pts, sides, corners };
}
//: The first wall face met from ``c`` along (ux, uz): how far.
function reach(loops, c, ux, uz, most) {
  let best = Infinity;
  for (const L of loops) for (const s of L.sides) {
    const den = ux * s.uz - uz * s.ux; if (Math.abs(den) < 0.2) continue;
    const dx = s.a[0] - c[0], dz = s.a[1] - c[1], t = (dx * s.uz - dz * s.ux) / den, w = (dx * uz - dz * ux) / den;
    if (t > 1e-4 && w >= -0.002 && w <= s.len + 0.002 && t < best) best = t;
  }
  return best <= most ? best : null;
}
//: The clear length of the wall's face that runs away from a doorway's edge at ``p`` along (ux, uz).
function faceFrom(loops, p, ux, uz) {
  for (const L of loops) for (const s of L.sides) {
    if (Math.abs(s.ux * ux + s.uz * uz) < 0.99) continue;
    const off = (p[0] - s.a[0]) * s.nx + (p[1] - s.a[1]) * s.nz, at = (p[0] - s.a[0]) * s.ux + (p[1] - s.a[1]) * s.uz;
    if (Math.abs(off) > 0.006 || at < -0.012 || at > s.len + 0.012) continue;
    const away = s.ux * ux + s.uz * uz > 0 ? s.len - at : at;
    if (away > 0.012) return away;
  }
  return 0;
}
//: Whether an opening between two rooms gets a wall over it and a casing round it: every doorway,
//: and a way through up to ``CASED_WIDE_M``. Wider than that it is one room, and at a stair the way
//: is left open to the ceiling (heads go up through it); those have their wall ends finished.
export const CASED_WIDE_M = 2.4;
export function casedHeight(o, ceiling) {
  if (o.entrance || !(o.width > 0.5) || ["partial_cabinet"].includes(o.type) || (o.stair && !o.leaf) || o.width > CASED_WIDE_M) return null;
  const h = Math.min(o.width > 1.3 ? Math.max(o.height || 2.1, 2.25) : o.height || 2.1, ceiling - 0.28);
  return h > 1.85 ? h : null;
}

//: The plan of a storey's trim, heights over its floor.
//:   outline   [ring, ...]    the inside face of the outside walls
//:   walls     [{a, b, thick, ea, eb, top}]  top null for a wall to the ceiling
//:   openings  [{a, b, width, height, thick, type, leaf, stair, entrance}] between rooms
//:   gaps      [{p, q, y0, y1}]    where an outside wall is open (a window, a garage) at those heights
//:   doors     [{p, q, h}]         the doors to the street, cased on the room's side
//:   wells     [ring, ...]         holes in the floor (a stair's), edged in wood
//:   outlineTop  the outline at the ceiling, where that is another (a bay lower than the room)
//:   cut       the walls are cut low for a look in from above (the editor): no crown
export function trimPlan({ outline, outlineTop = null, walls = [], openings = [], gaps = [], doors = [], wells = [], ceiling = 2.6, cut = false }, look) {
  const S = TRIM_LOOKS[look.shape] || TRIM_LOOKS.modern;
  const rects = walls.map((w) => wallRect(w.a, w.b, w.thick, w.ea, w.eb));
  const loops = floorLoops(outline, rects); if (!loops) return null;
  const plan = { loops, S, ceiling, openings: [], runs: [], corners: [], ends: [], caps: [], doors: [], wells: [], headers: [] }, blocks = [];
  // The doorways: where their two sides really are, what face there is either side to put a casing on.
  for (const o of openings) {
    const h = casedHeight(o, ceiling); if (h === null) continue;
    const L = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]); if (L < 0.4) continue;
    const ux = (o.b[0] - o.a[0]) / L, uz = (o.b[1] - o.a[1]) / L, vx = -uz, vz = ux, c = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], T = o.thick || 0.1;
    // (Its real sides are the walls' own: two doors laid out over one another are one way through,
    // as wide as the walls leave it.)
    const lo = reach(loops, c, -ux, -uz, L / 2 + 0.9), hi = reach(loops, c, ux, uz, L / 2 + 0.9);
    if (lo === null || hi === null || lo + hi < 0.5 || lo + hi > CASED_WIDE_M + 0.1) continue;
    if (plan.openings.some((d) => { const x = c[0] - d.c[0], z = c[1] - d.c[1], u = x * d.ux + z * d.uz; return Math.abs(x * d.vx + z * d.vz) < 0.12 && u > -d.lo && u < d.hi && Math.abs(ux * d.ux + uz * d.uz) > 0.9; })) continue;
    const jambs = [[-lo, -1], [hi, 1]].map(([u, dir]) => ({ u, dir, legs: [-1, 1].map((v) => {
      const face = faceFrom(loops, [c[0] + ux * u + vx * v * T / 2, c[1] + uz * u + vz * v * T / 2], ux * dir, uz * dir);
      return Math.max(0, Math.min(S.w, face - 0.001));
    }).map((w) => (w < 0.012 ? 0 : w)) }));
    const d = { c, ux, uz, vx, vz, T, h, lo, hi, jambs };
    plan.openings.push(d);
    plan.headers.push({ a: [c[0] - ux * lo, c[1] - uz * lo], b: [c[0] + ux * hi, c[1] + uz * hi], thick: T, y0: h, opening: o });
    // (The base goes in under a casing by a centimetre and stops there.)
    for (const [i, v] of [[0, -1], [1, 1]]) blocks.push({ c, ux, uz, u0: -lo - Math.max(0, jambs[0].legs[i] - 0.01) - 0.002, u1: hi + Math.max(0, jambs[1].legs[i] - 0.01) + 0.002, v0: v < 0 ? -T / 2 - 0.005 : 0, v1: v < 0 ? 0 : T / 2 + 0.005, lo: 0, hi: h });
  }
  const over = plan.headers.map((d) => wallRect(d.a, d.b, d.thick, 0.02, 0.02));
  const top = cut ? [] : floorLoops(outlineTop || outline, [...rects.filter((_, i) => !walls[i].top), ...over]) || loops;
  plan.top = top;
  // The street's doors: a casing on the room's face of the outside wall.
  for (const d of doors) {
    const L = Math.hypot(d.q[0] - d.p[0], d.q[1] - d.p[1]); if (L < 0.5) continue;
    let ux = (d.q[0] - d.p[0]) / L, uz = (d.q[1] - d.p[1]) / L; const c = [(d.p[0] + d.q[0]) / 2, (d.p[1] + d.q[1]) / 2];
    const s = sideAt(loops, c, 0.2); if (!s) continue;
    if (s.ux * ux + s.uz * uz < 0) { ux = -ux; uz = -uz; }
    const on = (c[0] - s.a[0]) * s.ux + (c[1] - s.a[1]) * s.uz, off = (c[0] - s.a[0]) * s.nx + (c[1] - s.a[1]) * s.nz;
    const legs = [on - L / 2, s.len - on - L / 2].map((room) => Math.max(0, Math.min(S.w, room - 0.001))).map((w) => (w < 0.012 ? 0 : w));
    c[0] -= s.nx * off; c[1] -= s.nz * off;
    plan.doors.push({ c, ux: s.ux, uz: s.uz, vx: s.nx, vz: s.nz, half: L / 2, h: Math.min(d.h, ceiling - 0.05), legs });
    blocks.push({ c, ux: s.ux, uz: s.uz, u0: -L / 2 - Math.max(0, legs[0] - 0.01), u1: L / 2 + Math.max(0, legs[1] - 0.01), v0: -0.06, v1: 0.06, lo: 0, hi: d.h });
  }
  for (const g of gaps) {
    const L = Math.hypot(g.q[0] - g.p[0], g.q[1] - g.p[1]); if (L < 0.02) continue;
    blocks.push({ c: [(g.p[0] + g.q[0]) / 2, (g.p[1] + g.q[1]) / 2], ux: (g.q[0] - g.p[0]) / L, uz: (g.q[1] - g.p[1]) / L, u0: -L / 2, u1: L / 2, v0: -0.06, v1: 0.06, lo: g.y0, hi: g.y1 });
  }
  const crownDrop = Math.max(...S.crown.map((p) => p[1])), baseTop = Math.max(...S.base.map((p) => p[1]));
  // (A low wall -- a counter's back, a half wall -- keeps its base; the crown passes over it.)
  plan.runs.push(...runsOf(loops, blocks, 0.01, baseTop, "base"));
  if (!cut) plan.runs.push(...runsOf(top, blocks, ceiling - crownDrop, ceiling, "crown"));
  if (S.rail && !cut) plan.runs.push(...runsOf(loops, blocks, S.rail - 0.03, S.rail + 0.03, "rail"));
  // A low wall's top, boarded from end to end.
  for (const w of walls) if (w.top && w.top < ceiling - 0.01 && !cut) plan.caps.push(w);
  // The outside corners the doorways have not covered: a wall's end wrapped, any other guarded.
  const covered = (p) => plan.openings.some((d) => { const x = p[0] - d.c[0], z = p[1] - d.c[1], u = x * d.ux + z * d.uz, v = x * d.vx + z * d.vz; return Math.abs(v) < d.T / 2 + 0.01 && (Math.abs(u + d.lo) < 0.01 || Math.abs(u - d.hi) < 0.01); });
  for (const L of loops) {
    const n = L.pts.length, done = new Set();
    for (let i = 0; i < n; i += 1) {
      const s = L.sides[i], a = L.corners[i], b = L.corners[(i + 1) % n];
      if (s.len > STUB_M || s.len < 0.03 || a.turn > -1.2 || b.turn > -1.2 || covered(a.p) || covered(b.p)) continue;
      const before = L.sides[(i - 1 + n) % n], after = L.sides[(i + 1) % n];
      plan.ends.push({ s, before, after, h: heightAt(walls, rects, a.p, ceiling), legs: [Math.min(S.corner + 0.02, before.len), Math.min(S.corner + 0.02, after.len)] });
      done.add(i); done.add((i + 1) % n);
    }
    for (let i = 0; i < n; i += 1) {
      const c = L.corners[i]; if (done.has(i) || Math.abs(c.turn) < 0.5) continue;
      const before = L.sides[(i - 1 + n) % n], after = L.sides[i];
      if (c.turn < 0) { if (Math.min(before.len, after.len) > 0.05 && !covered(c.p)) plan.corners.push({ c, before, after, h: heightAt(walls, rects, c.p, ceiling), w: Math.min(S.corner, before.len, after.len) }); }
      else if (Math.min(before.len, after.len) > 0.1) plan.corners.push({ c, before, after, h: ceiling, w: 0.014, inside: true, foot: blocks.some((k) => k.lo < 0.1 && inBlock(k, c.p)) });
    }
  }
  // A stair's hole in the floor: its open edges faced and lipped in wood (where no wall stands on them).
  for (const ring of wells) {
    let r = tidy(open(ring)); if (r.length < 3) continue; if (areaOf(r) < 0) r = r.reverse();
    const L = loopOf(r);
    L.sides.forEach((s, i) => { for (const [u0, u1] of openStretch(loops, s)) plan.wells.push({ s, u0, u1, ma: u0 < 0.02 ? L.corners[i].m : null, mb: u1 > s.len - 0.02 ? L.corners[(i + 1) % L.sides.length].m : null }); });
  }
  return plan;
}
const inBlock = (k, p) => { const x = p[0] - k.c[0], z = p[1] - k.c[1], u = x * k.ux + z * k.uz, v = -x * k.uz + z * k.ux; return u > k.u0 && u < k.u1 && v > k.v0 && v < k.v1; };
function sideAt(loops, c, within = 0.12) {
  let best = null, d0 = within;
  for (const L of loops) for (const s of L.sides) {
    const u = (c[0] - s.a[0]) * s.ux + (c[1] - s.a[1]) * s.uz, d = Math.abs((c[0] - s.a[0]) * s.nx + (c[1] - s.a[1]) * s.nz);
    if (u > 0 && u < s.len && d < d0) { d0 = d; best = s; }
  }
  return best;
}
//: How high the wall at ``p`` stands: a low wall's own height.
function heightAt(walls, rects, p, ceiling) {
  let h = null;
  rects.forEach((r, i) => { const w = walls[i], L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, x = p[0] - w.a[0], z = p[1] - w.a[1], u = (x * (w.b[0] - w.a[0]) + z * (w.b[1] - w.a[1])) / L, v = Math.abs(-x * (w.b[1] - w.a[1]) + z * (w.b[0] - w.a[0])) / L;
    if (u > -(w.ea || 0) - 0.01 && u < L + (w.eb || 0) + 0.01 && v < w.thick / 2 + 0.01) h = Math.max(h ?? 0, w.top || ceiling); });
  return h ?? ceiling;
}
//: The stretches of a hole's side with floor (not wall) along it.
function openStretch(loops, s) {
  const step = 0.05, n = Math.max(2, Math.ceil(s.len / step)), out = [];
  const inside = (x, z) => { let c = false; for (const L of loops) for (const e of L.sides) if ((e.a[1] > z) !== (e.b[1] > z) && x < (e.b[0] - e.a[0]) * (z - e.a[1]) / (e.b[1] - e.a[1]) + e.a[0]) c = !c; return c; };
  let from = null;
  for (let i = 0; i <= n; i += 1) {
    const u = Math.min(s.len - 0.004, Math.max(0.004, i / n * s.len)), x = s.a[0] + s.ux * u, z = s.a[1] + s.uz * u;
    // (Floor on the far side of it, clear of a wall along the edge.)
    const ok = inside(x, z) && inside(x - s.nx * 0.08, z - s.nz * 0.08);
    if (ok && from === null) from = i / n * s.len;
    if ((!ok || i === n) && from !== null) { const to = ok ? s.len : (i - 1) / n * s.len; if (to - from > 0.1) out.push([from, to]); from = null; }
  }
  return out;
}
//: The loops cut where ``blocks`` stand at heights lo..hi: each piece left on a side, with its
//: mitre at an end where the moulding goes on round the corner (none where it stops square).
function runsOf(loops, blocks, lo, hi, kind) {
  const here = blocks.filter((k) => k.lo < hi && k.hi > lo), out = [];
  for (const L of loops) {
    const n = L.pts.length, keep = L.sides.map((s) => {
      let spans = [[0, s.len]];
      for (const k of here) {
        const x = s.a[0] - k.c[0], z = s.a[1] - k.c[1], u = x * k.ux + z * k.uz, v = -x * k.uz + z * k.ux, du = s.ux * k.ux + s.uz * k.uz, dv = -s.ux * k.uz + s.uz * k.ux;
        let t0 = 0, t1 = s.len;
        for (const [p, d, a, b] of [[u, du, k.u0, k.u1], [v, dv, k.v0, k.v1]]) {
          if (Math.abs(d) < 1e-3) { if (p <= a || p >= b) { t0 = 1; t1 = 0; } } else { const q = [(a - p) / d, (b - p) / d]; t0 = Math.max(t0, Math.min(...q)); t1 = Math.min(t1, Math.max(...q)); }
        }
        if (t1 - t0 > 1e-4) spans = spans.flatMap(([p, q]) => (t1 <= p || t0 >= q ? [[p, q]] : [[p, t0], [t1, q]].filter(([r, w]) => w - r > 1e-4)));
      }
      return spans;
    });
    const pieces = [], starts = keep.map((sp) => sp.length && sp[0][0] < EPS), ends = keep.map((sp, i) => sp.length && sp.at(-1)[1] > L.sides[i].len - EPS);
    keep.forEach((spans, i) => { for (const [p, q] of spans) {
      const s = L.sides[i], j = (i + 1) % n, ma = p < EPS && ends[(i - 1 + n) % n] ? L.corners[i].m : null, mb = q > s.len - EPS && starts[j] ? L.corners[j].m : null;
      // (A side too short for its two mitres -- a jog of a centimetre between two corners -- has none.)
      const lean = (mb ? mb[0] * s.ux + mb[1] * s.uz : 0) - (ma ? ma[0] * s.ux + ma[1] * s.uz : 0);
      if (q - p > 0.003 && q - p + lean * 0.016 > 0.001) pieces.push({ s, p, q, ma, mb });
    } });
    if (pieces.length) out.push({ kind, closed: pieces.every((p) => p.ma && p.mb), pieces });
  }
  return out;
}

// ---- the triangles -------------------------------------------------------------------------------
//: Flat faces collected for one mesh: positions, normals and uvs (u along the wood's grain, metres).
export class TrimFaces {
  constructor() { this.position = []; this.normal = []; this.uv = []; this.index = []; }
  get triangles() { return this.index.length / 3; }
  //: A quad a b c d (in order round it), its face toward ``way``; the grain along a-b.
  quad(a, b, c, d, way) {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], g = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    let k = f, n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n);
    if (l < 1e-9) { k = g; n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]]; l = Math.hypot(...n); }
    if (l < 1e-9) return;
    const flip = n[0] * way[0] + n[1] * way[1] + n[2] * way[2] < 0, s = (flip ? -1 : 1) / l, i = this.position.length / 3;
    const long = Math.hypot(...e), high = Math.hypot(...k);
    this.position.push(...a, ...b, ...c, ...d);
    for (let j = 0; j < 4; j += 1) this.normal.push(n[0] * s, n[1] * s, n[2] * s);
    this.uv.push(0, 0, long, 0, long, high, 0, high);
    this.index.push(...(flip ? [i, i + 2, i + 1, i, i + 3, i + 2] : [i, i + 1, i + 2, i, i + 2, i + 3]));
  }
  //: A profile's cut end, as a fan from ``o``.
  end(o, pts, way) { for (let i = 0; i + 1 < pts.length; i += 1) this.quad(o, pts[i], pts[i + 1], pts[i + 1], way); }
}
//: One profile along one stretch of wall: ``pts`` [[out, y]...], each end square or mitred (m).
function sweep(F, s, u0, u1, ma, mb, pts, capA, capB) {
  const at = (u, m, [d, y]) => [s.a[0] + s.ux * u + (m ? m[0] : s.nx) * d, y, s.a[1] + s.uz * u + (m ? m[1] : s.nz) * d];
  const A = pts.map((p) => at(u0, ma, p)), B = pts.map((p) => at(u1, mb, p));
  for (let i = 0; i + 1 < pts.length; i += 1) {
    const dd = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1];
    F.quad(A[i], B[i], B[i + 1], A[i + 1], [s.nx * dy, -dd, s.nz * dy]);
  }
  if (capA) F.end(at(u0, null, [0, pts.at(-1)[1]]), A, [-s.ux, 0, -s.uz]);
  if (capB) F.end(at(u1, null, [0, pts.at(-1)[1]]), B, [s.ux, 0, s.uz]);
}
//: A box in a wall's frame: u along, v out of the wall, y up; without the faces named in ``skip``.
function block(F, c, ux, uz, vx, vz, u0, u1, v0, v1, y0, y1, skip = "") {
  if (u1 - u0 < 1e-4 || v1 - v0 < 1e-4 || y1 - y0 < 1e-4) return;
  const p = (u, y, v) => [c[0] + ux * u + vx * v, y, c[1] + uz * u + vz * v], tall = y1 - y0 > u1 - u0;
  const f = (a, b, d, e, w) => F.quad(a, b, d, e, w);
  if (!skip.includes("F")) tall ? f(p(u0, y0, v1), p(u0, y1, v1), p(u1, y1, v1), p(u1, y0, v1), [vx, 0, vz]) : f(p(u0, y0, v1), p(u1, y0, v1), p(u1, y1, v1), p(u0, y1, v1), [vx, 0, vz]);
  if (!skip.includes("B")) f(p(u0, y0, v0), p(u1, y0, v0), p(u1, y1, v0), p(u0, y1, v0), [-vx, 0, -vz]);
  if (!skip.includes("L")) f(p(u0, y0, v0), p(u0, y1, v0), p(u0, y1, v1), p(u0, y0, v1), [-ux, 0, -uz]);
  if (!skip.includes("R")) f(p(u1, y0, v0), p(u1, y1, v0), p(u1, y1, v1), p(u1, y0, v1), [ux, 0, uz]);
  if (!skip.includes("T")) f(p(u0, y1, v0), p(u1, y1, v0), p(u1, y1, v1), p(u0, y1, v1), [0, 1, 0]);
  if (!skip.includes("D")) f(p(u0, y0, v0), p(u1, y0, v0), p(u1, y0, v1), p(u0, y0, v1), [0, -1, 0]);
}
//: A casing on one face of a wall, round an opening from ``u0`` to ``u1`` and ``h`` high: ``out``
//: the way out of the wall, ``face`` where the wall's face is along it. Its legs stand on the
//: floor, its head lies over them and past them by nothing (a cap over that, on a house with one).
function casing(F, c, ux, uz, vx, vz, u0, u1, h, legs, face, S, pad = 0) {
  const at = (u, y, v) => [c[0] + ux * u + vx * v, y, c[1] + uz * u + vz * v], [thin, thick] = S.t;
  for (const [i, u, dir] of [[0, u0, -1], [1, u1, 1]]) {
    const w = legs[i]; if (!w) continue;
    const e = u + dir * REVEAL * (w > 0.03 ? 1 : 0), o = u + dir * w;
    // Across it: thin at the opening, a bead, thick at its outer edge (square on a plain house).
    const pts = thin === thick ? [[e, 0], [e, thick], [o, thick], [o, 0]] : [[e, 0], [e, thin], [e + (o - e) * 0.62, thin + 0.002], [e + (o - e) * 0.74, thick], [o, thick], [o, 0]];
    for (let k = 0; k + 1 < pts.length; k += 1) {
      const [p, q] = [pts[k], pts[k + 1]], du = q[0] - p[0], dv = q[1] - p[1], sgn = dir;
      F.quad(at(p[0], 0, face + p[1]), at(p[0], h + REVEAL, face + p[1]), at(q[0], h + REVEAL, face + q[1]), at(q[0], 0, face + q[1]), [ux * -dv * sgn + vx * du * sgn, 0, uz * -dv * sgn + vz * du * sgn]);
    }
  }
  const a = u0 - (legs[0] || pad), b = u1 + (legs[1] || pad), y1 = h + S.head, lap = S.cap ? 0.012 : 0, tight = (i) => legs[i] >= S.w - 0.002;
  block(F, c, ux, uz, vx, vz, a, b, face, face + thick, h + REVEAL, y1, "B" + (S.cap ? "T" : ""));
  if (S.cap) block(F, c, ux, uz, vx, vz, a - (tight(0) ? lap : 0), b + (tight(1) ? lap : 0), face, face + thick + 0.012, y1, y1 + S.cap, "B");
}
//: Every piece of a storey's trim as faces, by what it is made of: {wood, floor}. ``y`` its floor,
//: ``wells`` how thick the floor is at a stair's hole.
export function trimGeometry(plan, { y = 0, slab = 0.155, split = false } = {}) {
  const wood = new TrimFaces(), floor = split ? new TrimFaces() : wood, { S, ceiling } = plan, count = {};
  const tell = (k, F, run) => { const n = F.triangles; run(); count[k] = (count[k] || 0) + F.triangles - n; };
  const crownDrop = Math.max(...S.crown.map((p) => p[1]));
  const shapes = { base: S.base.map(([d, h]) => [d, h + 0.001]), crown: S.crown.map(([d, h]) => [d, ceiling - h]), rail: S.rail ? [[0, S.rail - 0.03], [0.012, S.rail - 0.026], [0.022, S.rail + 0.012], [0.014, S.rail + 0.03], [0, S.rail + 0.03]] : [] };
  for (const r of plan.runs) tell(r.kind, r.kind === "base" ? floor : wood, () => {
    const F = r.kind === "base" ? floor : wood;
    r.pieces.forEach((p) => sweep(F, p.s, p.p, p.q, p.ma, p.mb, shapes[r.kind], !p.ma, !p.mb));
  });
  for (const d of plan.openings) tell("casing", wood, () => {
    const { c, ux, uz, vx, vz, T, lo, hi, h } = d, half = T / 2 + 0.003, J = JAMB_T;
    // The lining: a board up each side and one across the head, the wall's whole thickness.
    block(wood, c, ux, uz, vx, vz, -lo, -lo + J, -half, half, 0, h, "LDT"); block(wood, c, ux, uz, vx, vz, hi - J, hi, -half, half, 0, h, "RDT");
    block(wood, c, ux, uz, vx, vz, -lo + J, hi - J, -half, half, h - J, h, "LRT");
    for (const [i, v] of [[0, -1], [1, 1]]) casing(wood, c, ux, uz, vx * v, vz * v, -lo + J, hi - J, h - J, [d.jambs[0].legs[i] && d.jambs[0].legs[i] + J, d.jambs[1].legs[i] && d.jambs[1].legs[i] + J], T / 2, S, J);
  });
  for (const d of plan.doors) tell("casing", wood, () => casing(wood, d.c, d.ux, d.uz, d.vx, d.vz, -d.half, d.half, d.h, d.legs, 0, S));
  for (const e of plan.ends) tell("corner", wood, () => {
    const top = e.h < ceiling - 0.01 ? e.h : ceiling, g = GUARD_T, { s, before, after } = e;
    // The end of a wall in one piece: a board over it, turned back along both faces.
    const wrap = (side, u0, u1, skip) => block(wood, side.a, side.ux, side.uz, side.nx, side.nz, u0, u1, 0, g, 0, top, "BD" + skip);
    wrap(s, -g, s.len + g, "T"); wrap(before, before.len - e.legs[0], before.len, "RT"); wrap(after, 0, e.legs[1], "LT");
  });
  for (const w of plan.caps) tell("corner", wood, () => {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, ux = (w.b[0] - w.a[0]) / L, uz = (w.b[1] - w.a[1]) / L, o = GUARD_T + 0.008, half = w.thick / 2 + o;
    // (Run into the wall it meets; past its own end by the lip.)
    block(wood, w.a, ux, uz, -uz, ux, -(w.ea || o), L + (w.eb || o), -half, half, w.top - 0.002, w.top + CAP_T);
  });
  for (const k of plan.corners) tell("corner", wood, () => {
    const { before, after, w } = k, g = GUARD_T, top = k.h < ceiling - 0.01 ? k.h : ceiling - (k.inside ? crownDrop * 0.8 : 0), at = (d, y) => [k.c.p[0] + k.c.m[0] * d, y, k.c.p[1] + k.c.m[1] * d];
    if (k.inside) {
      // A slim cove down the corner of a room, over the joint of its two walls.
      const y0 = k.foot ? 0 : 0.05, p = [k.c.p[0] - before.ux * w, k.c.p[1] - before.uz * w], q = [k.c.p[0] + after.ux * w, k.c.p[1] + after.uz * w];
      wood.quad([p[0], y0, p[1]], [p[0], top, p[1]], [q[0], top, q[1]], [q[0], y0, q[1]], [before.nx + after.nx, 0, before.nz + after.nz]);
      return;
    }
    const leg = (side, u, dir) => {
      const o = (d, y) => [side.a[0] + side.ux * u + side.nx * d, y, side.a[1] + side.uz * u + side.nz * d];
      wood.quad(at(g, 0), at(g, top), o(g, top), o(g, 0), [side.nx, 0, side.nz]);
      wood.quad(o(0, 0), o(0, top), o(g, top), o(g, 0), [side.ux * dir, 0, side.uz * dir]);
    };
    leg(before, before.len - w, -1); leg(after, w, 1);
  });
  for (const e of plan.wells) tell("well", wood, () => {
    const pts = [[0.001, -slab - 0.01], [0.014, -slab - 0.01], [0.014, -0.02], [0.026, -0.016], [0.026, 0.012], [0.02, 0.018], [-0.045, 0.018], [-0.05, 0.011]];
    sweep(wood, e.s, e.u0, e.u1, e.ma, e.mb, pts, false, false);
  });
  for (const F of new Set([wood, floor])) if (y) for (let i = 1; i < F.position.length; i += 3) F.position[i] += y;
  return { wood, floor: split ? floor : null, count, triangles: wood.triangles + (split ? floor.triangles : 0) };
}

// ---- with THREE ----------------------------------------------------------------------------------
const materials = new Map();
//: The wood's grain, one small picture for every wood (tinted by the material): fine streaks along
//: u, a metre and a half of board to a tile. (A DataTexture: taking a house down disposes the
//: canvases drawn for it alone, page module 26 removeInterior.)
let grain = null;
function grainMap(THREE) {
  if (grain) return grain;
  const W = 32, H = 128, data = new Uint8Array(W * H * 4); let n = 7; const r = () => { n = (Math.imul(n, 1103515245) + 12345) >>> 0; return (n >>> 8) / 16777216; };
  for (let j = 0; j < H; j += 1) {
    const streak = 0.86 + 0.14 * r() - (r() < 0.12 ? 0.16 : 0), wave = r() * 6.28;
    for (let i = 0; i < W; i += 1) { const v = Math.round(255 * Math.min(1, streak + 0.03 * Math.sin(i / W * 6.283 + wave))), k = (j * W + i) * 4; data[k] = v; data[k + 1] = Math.round(v * 0.985); data[k + 2] = Math.round(v * 0.96); data[k + 3] = 255; }
  }
  grain = new THREE.DataTexture(data, W, H, THREE.RGBAFormat); grain.colorSpace = THREE.SRGBColorSpace;
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(0.66, 6); grain.magFilter = THREE.LinearFilter; grain.minFilter = THREE.LinearMipmapLinearFilter; grain.generateMipmaps = true; grain.anisotropy = 4; grain.needsUpdate = true;
  return grain;
}
export const trimColour = (tone) => TRIM_PAINTS[tone] ?? TRIM_WOODS[tone] ?? TRIM_RUBBER[tone] ?? TRIM_PAINTS.linen;
//: The one material of a tone, for every house that has it.
export function trimMaterial(THREE, tone) {
  if (!materials.has(tone)) {
    const wood = tone in TRIM_WOODS, m = new THREE.MeshStandardMaterial({ color: trimColour(tone), roughness: tone in TRIM_RUBBER ? 0.85 : wood ? 0.6 : 0.55, metalness: 0, ...(wood ? { map: grainMap(THREE) } : {}) });
    m.name = `room-trim:${tone}`; m.userData.kbIndoor = true; m.userData.shared = true;
    materials.set(tone, m);
  }
  return materials.get(tone);
}
export function facesGeometry(THREE, F) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(F.position, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(F.normal, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(F.uv, 2));
  g.setIndex(F.index); return g;
}
//: A storey's trim as meshes, one for each material: ``material(tone)`` gives it (the shared ones by
//: default; a room lit another way brings its own).
export function trimMeshes(THREE, plan, look, { y = 0, material = (tone) => trimMaterial(THREE, tone) } = {}) {
  if (!plan) return [];
  const split = Boolean(look.floorTone), G = trimGeometry(plan, { y, split }), out = [];
  for (const [F, tone] of [[G.wood, look.tone], [G.floor, look.floorTone]]) {
    if (!F?.index.length) continue;
    const mesh = new THREE.Mesh(facesGeometry(THREE, F), material(tone));
    mesh.receiveShadow = true; mesh.userData = { surface: "room_trim", grade: "inferred", shape: look.shape, tone, count: G.count };
    out.push(mesh);
  }
  return out;
}
//: The same for a room drawn unlit (the city's shops): one mesh, each face's colour and its light by
//: hand in its corners (``material`` takes vertex colours).
export function unlitTrimMesh(THREE, plan, look, material) {
  if (!plan) return null;
  const G = trimGeometry(plan, { split: true }), all = new TrimFaces(), colour = [];
  for (const [F, tone] of [[G.wood, look.tone], [G.floor, look.floorTone || look.tone]]) {
    const c = new THREE.Color(trimColour(tone)), at = all.position.length / 3;
    for (let i = 0; i < F.position.length; i += 3) {
      const light = Math.min(1, 0.86 + 0.14 * F.normal[i + 1] - 0.07 * Math.abs(F.normal[i])); colour.push(c.r * light, c.g * light, c.b * light);
      all.position.push(F.position[i], F.position[i + 1], F.position[i + 2]); all.normal.push(F.normal[i], F.normal[i + 1], F.normal[i + 2]);
    }
    for (const v of F.uv) all.uv.push(v); for (const k of F.index) all.index.push(k + at);
  }
  const g = facesGeometry(THREE, all); g.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
  const mesh = new THREE.Mesh(g, material); mesh.userData = { surface: "room_trim", grade: "inferred", shape: look.shape, tone: look.tone, count: G.count };
  return mesh;
}

// ---- from the page -------------------------------------------------------------------------------
//: The inside face of a building's outside walls on the page (module 25/26), for its rooms' trim, in
//: a layout's own metres (``local`` takes a page point to them; heights over its floor), for the rooms' trim: the footprint in to the lining, the bays
//: that open off it, and every hole in it -- read off the lining's own panels (module 25
//: liningFaces), so nothing is laid across a window, a garage or a bay -- and the street doors.
export const LINING_M=.08,STREET_DOOR_M=2.1;
export function liningOf(entry,local,floorY,glass=null){
  if(!entry?.local?.length)return null;
  const rings=[insetRing(entry.local,LINING_M).map(local)],gaps=[],bays=[],doors=[];
  const faces=entry.homeShell?.liningFaces||null;
  const hole=(f,u0,u1,y0,y1,inset)=>{const at=u=>local([f.a[0]+f.ux*u+f.nx*inset,f.a[1]+f.uz*u+f.nz*inset]);gaps.push({p:at(u0),q:at(u1),y0:y0-floorY,y1:y1-floorY});};
  if(faces){
    let chain=[];
    const close=()=>{ // a bay's faces, end to end, closed back into the room behind it
      if(!chain.length)return;
      const pts=[chain[0].a,...chain.map(f=>[f.a[0]+f.ux*f.length,f.a[1]+f.uz*f.length])],inset=chain[0].inset??.04;
      const first=pts[0],last=pts.at(-1),L=Math.hypot(last[0]-first[0],last[1]-first[1])||1;let nx=-(last[1]-first[1])/L,nz=(last[0]-first[0])/L;
      const mid=pts.reduce((m,p)=>[m[0]+p[0]/pts.length,m[1]+p[1]/pts.length],[0,0]);if((mid[0]-first[0])*nx+(mid[1]-first[1])*nz>0){nx=-nx;nz=-nz;}
      const back=[...pts,[last[0]+nx*.4,last[1]+nz*.4],[first[0]+nx*.4,first[1]+nz*.4]],ys=chain.flatMap(f=>f.panels.flatMap(q=>[q[1],q[3]]));
      if(ys.length&&L>.5)bays.push({ring:insetRing(back,inset).map(local),y0:Math.min(...ys)-floorY,y1:Math.max(...ys)-floorY});chain=[];
    };
    for(const f of faces){
      const inset=f.inset??LINING_M,wall=f.panels;if(f.edge===null){const end=chain.at(-1);if(end&&Math.hypot(end.a[0]+end.ux*end.length-f.a[0],end.a[1]+end.uz*end.length-f.a[1])>.02)close();chain.push(f);}else close();
      const ys=[...new Set(wall.flatMap(q=>[q[1],q[3]]).map(y=>Math.round(y*1e3)/1e3))].sort((a,b)=>a-b);
      for(let k=0;k+1<ys.length;k++){
        if(ys[k+1]-ys[k]<.02)continue;
        const y=(ys[k]+ys[k+1])/2;let at=0;
        for(const [u0,u1] of wall.filter(q=>q[1]<y&&q[3]>y).map(q=>[q[0],q[2]]).sort((a,b)=>a[0]-b[0])){if(u0-at>.03)hole(f,at,u0,ys[k],ys[k+1],inset);at=Math.max(at,u1);}
        if(f.length-at>.03)hole(f,at,f.length,ys[k],ys[k+1],inset);
      }
    }
    close();
  }else if(glass){
   let area=0;for(let i=0;i+1<entry.local.length;i++)area+=entry.local[i][0]*entry.local[i+1][1]-entry.local[i+1][0]*entry.local[i][1];const into=area>0?1:-1;
   for(const [i,panes] of glass){
    const a=entry.local[i],b=entry.local[i+1];if(!a||!b)continue;const L=Math.hypot(b[0]-a[0],b[1]-a[1])||1,ux=(b[0]-a[0])/L,uz=(b[1]-a[1])/L,f={a,ux,uz,nx:-uz*into,nz:ux*into};
    for(const [t0,t1,sill,head] of panes)hole(f,t0*L,t1*L,floorY+sill,floorY+head,LINING_M);
   }
  }
  for(const d of entry.doors||[]){
    if(faces&&entry.homeShell.cutDoors&&!entry.homeShell.cutDoors.has(d))continue;
    const a=entry.local[d.edge],b=entry.local[d.edge+1];if(!a||!b)continue;
    const at=t=>local([a[0]+(b[0]-a[0])*t+(d.nx||0)*LINING_M,a[1]+(b[1]-a[1])*t+(d.nz||0)*LINING_M]),foot=!faces?floorY:d.stoopPlan?d.stoopPlan.street+(d.stoopPlan.rise||0):Number.isFinite(d.leafGround)?d.leafGround:floorY;
    doors.push({p:at(d.t0),q:at(d.t1),y0:Math.max(0,foot-floorY),y1:foot-floorY+STREET_DOOR_M});
  }
  return {rings,bays,gaps,doors};
}
//: The windows' trim in the rooms (the shell's own mesh) in the house's woodwork, so its windows
//: and its doorways are one set. ``entry.trimMaterial``: what the shell uses when it is built again.
export function dressWindows(THREE,entry,tone){
  const mat=entry.trimMaterial=trimMaterial(THREE,tone);
  entry.homeShell?.group?.traverse(o=>{if(o.isMesh&&(o.material?.userData?.windowTrim||String(o.material?.name).startsWith('room-trim:')))o.material=mat;});
  return mat;
}
