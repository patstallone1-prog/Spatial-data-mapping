// What stands in a room, as boxes a walker is stopped by (docs/193-rooms-you-walk-in.md).
//
// The page keeps every piece of furniture solid (docs/object-catalogue.mjs createProximity). The export
// left it all without a body, "so no chair can shut anyone in": in Unreal one walked through sofas,
// counters and shelves. The rooms' triangles are too many to be a body, and a shop's fittings are
// merged by their stuff, so there are no pieces to box one at a time. So: where furniture stands
// between a walker's shin and shoulder is marked on a grid of a tenth of a metre, a storey at a time,
// and covered with as few boxes as will do.
//
// Nobody is shut in: from the door every place one could stand in with the rooms empty can still be got
// to. Where furniture would close a way, the narrowest gap through it is left open.
//
// Nothing here knows three.js: triangles are flat arrays of x, y, z in metres, y up.

export const CELL = 0.1;
//: A walker (check_doors.mjs WALKER) stopped by what is between these over the floor, and how broad they are.
export const BODY = { low: 0.22, high: 1.6, radius: 0.24 };
//: Floors: up-facing structure, this much of it (m2) at one height, storeys this far apart (m).
const FLOOR_LEAST_M2 = 3, STOREY_LEAST_M = 1.9;
//: A place that must stay within reach is at least this big (m2, where the middle of a body may be).
const PLACE_LEAST_M2 = 0.25;
//: Just inside a door nothing stands (m).
const DOOR_CLEAR_M = 0.7;
//: What is closed in by furniture and walls and has a top over it, to this height (m), is the inside of a wardrobe, not a place
//: to stand; a bigger closed place (m2) is a room.
const LID_M = 2.5, INSIDE_MOST_M2 = 4;
//: A box is as high as what is in it, to this (m).
const TOP_STEP = 0.2;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

//: The heights of the floors in ``tris``, lowest first.
export function floorsOf(tris) {
  const area = new Map();
  for (let t = 0; t + 9 <= tris.length; t += 9) {
    const a = [tris[t], tris[t + 1], tris[t + 2]], u = sub([tris[t + 3], tris[t + 4], tris[t + 5]], a), v = sub([tris[t + 6], tris[t + 7], tris[t + 8]], a);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(...n);
    if (size < 1e-9 || n[1] / size < 0.98) continue;
    const k = Math.round((a[1] + (u[1] + v[1]) / 3) / 0.05);
    area.set(k, (area.get(k) || 0) + size / 2);
  }
  const out = [];
  for (const k of [...area.keys()].sort((p, q) => p - q)) {
    if ((area.get(k) || 0) + (area.get(k + 1) || 0) < FLOOR_LEAST_M2) continue;
    const y = k * 0.05;
    if (!out.length || y - out.at(-1) >= STOREY_LEAST_M) out.push(y);
  }
  return out;
}

//: What of a triangle is between two heights, as a polygon in the plan.
function slab(tri, low, high) {
  let poly = tri;
  for (const [line, over] of [[low, true], [high, false]]) {
    const next = [], off = (p) => (over ? p[1] - line : line - p[1]);
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = off(a), db = off(b);
      if (da >= 0) next.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const s = da / (da - db); next.push(a.map((q, k) => q + (b[k] - q) * s)); }
    }
    poly = next;
    if (!poly.length) return poly;
  }
  return poly;
}

//: A storey's plan: ``n`` by ``m`` cells turned by the house's own angle.
class Plan {
  constructor(box, yaw) {
    this.c = Math.cos(yaw); this.s = Math.sin(yaw);
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (const [x, z] of box) { const [u, v] = this.into(x, z); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    this.u0 = u0 - 0.5; this.v0 = v0 - 0.5;
    this.n = Math.min(900, Math.ceil((u1 - u0 + 1) / CELL)); this.m = Math.min(900, Math.ceil((v1 - v0 + 1) / CELL));
  }
  into(x, z) { return [x * this.c + z * this.s, z * this.c - x * this.s]; }
  out(u, v) { return [u * this.c - v * this.s, v * this.c + u * this.s]; }
  cell(x, z) { const [u, v] = this.into(x, z); return [Math.floor((u - this.u0) / CELL), Math.floor((v - this.v0) / CELL)]; }
  //: Marks the cells a polygon lies over, with the highest of it.
  mark(grid, poly) {
    if (!poly.length) return;
    const top = Math.max(...poly.map((p) => p[1])), at = poly.map((p) => { const [u, v] = this.into(p[0], p[2]); return [(u - this.u0) / CELL, (v - this.v0) / CELL]; });
    const put = (i, j) => { if (i >= 0 && j >= 0 && i < this.n && j < this.m) { const k = j * this.n + i; if (grid[k] < top) grid[k] = top; } };
    for (let i = 0; i < at.length; i += 1) {
      const a = at[i], b = at[(i + 1) % at.length], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2.5));
      for (let s = 0; s < steps; s += 1) put(Math.floor(a[0] + (b[0] - a[0]) * s / steps), Math.floor(a[1] + (b[1] - a[1]) * s / steps));
    }
    const j0 = Math.max(0, Math.floor(Math.min(...at.map((p) => p[1])))), j1 = Math.min(this.m - 1, Math.floor(Math.max(...at.map((p) => p[1]))));
    for (let j = j0; j <= j1; j += 1) {
      const line = j + 0.5, cuts = [];
      for (let i = 0; i < at.length; i += 1) { const a = at[i], b = at[(i + 1) % at.length]; if ((a[1] <= line) !== (b[1] <= line)) cuts.push(a[0] + (b[0] - a[0]) * (line - a[1]) / (b[1] - a[1])); }
      cuts.sort((p, q) => p - q);
      for (let c = 0; c + 1 < cuts.length; c += 2) for (let i = Math.max(0, Math.ceil(cuts[c] - 0.5)); i + 0.5 <= cuts[c + 1] && i < this.n; i += 1) put(i, j);
    }
  }
}

//: The cells within ``r`` cells of a marked one.
function grown(marked, n, m, r) {
  const out = new Uint8Array(n * m), R = Math.ceil(r), reach = [];
  for (let j = -R; j <= R; j += 1) for (let i = -R; i <= R; i += 1) if (Math.hypot(i, j) <= r) reach.push([i, j]);
  for (let k = 0; k < marked.length; k += 1) {
    if (!marked[k]) continue;
    const i = k % n, j = (k - i) / n;
    // (Only from an edge: what is inside is covered by its neighbours.)
    if (i > 0 && j > 0 && i < n - 1 && j < m - 1 && marked[k - 1] && marked[k + 1] && marked[k - n] && marked[k + n]) { out[k] = 1; continue; }
    for (const [a, b] of reach) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < n && y < m) out[y * n + x] = 1; }
  }
  return out;
}

const NEXT = (k, n, m) => { const i = k % n, out = []; if (i > 0) out.push(k - 1); if (i < n - 1) out.push(k + 1); if (k >= n) out.push(k - n); if (k < n * (m - 1)) out.push(k + n); return out; };

//: The cells of ``open`` joined to ``from``.
function flood(open, n, m, from) {
  const got = new Uint8Array(open.length), list = from.filter((k) => open[k]);
  for (const k of list) got[k] = 1;
  while (list.length) for (const q of NEXT(list.pop(), n, m)) if (open[q] && !got[q]) { got[q] = 1; list.push(q); }
  return got;
}

//: The insides of tall pieces, made solid with them: their tops are over a walker's shoulders, so only their sides were marked.
function fillInsides(solid, tops, walls, lids, n, m, high) {
  const open = new Uint8Array(n * m), seen = new Uint8Array(n * m);
  for (let k = 0; k < open.length; k += 1) open[k] = solid[k] || walls[k] ? 0 : 1;
  for (let k = 0; k < open.length; k += 1) {
    if (!open[k] || seen[k]) continue;
    const list = [k], got = [k]; seen[k] = 1; let under = 0;
    while (list.length) for (const q of NEXT(list.pop(), n, m)) if (open[q] && !seen[q]) { seen[q] = 1; list.push(q); got.push(q); }
    if (got.length * CELL ** 2 > INSIDE_MOST_M2) continue;
    for (const q of got) if (lids[q] > -Infinity) under += 1;
    if (under >= got.length * 0.6) for (const q of got) { solid[q] = 1; tops[q] = Math.max(tops[q], high); }
  }
}

//: Furniture cells cleared so that every place within the walls that was in reach still is. Returns how many were.
function leaveWays(solid, walls, n, m, seeds) {
  const r = BODY.radius / CELL, shut = grown(walls, n, m, r), room = new Uint8Array(n * m);
  for (let k = 0; k < room.length; k += 1) room[k] = shut[k] ? 0 : 1;
  const start = seeds.length ? seeds : [];
  let within = flood(room, n, m, start), cleared = 0;
  if (!within.some(Boolean)) {   // no door of this storey known: the biggest room of it
    const seen = new Uint8Array(n * m); let most = 0;
    for (let k = 0; k < room.length; k += 1) if (room[k] && !seen[k]) { const got = flood(room, n, m, [k]); let size = 0; for (let q = 0; q < got.length; q += 1) if (got[q]) { seen[q] = 1; size += 1; } if (size > most) { most = size; within = got; } }
    if (!most) return 0;
  }
  const least = PLACE_LEAST_M2 / CELL ** 2;
  for (let round = 0; round < 40; round += 1) {
    const taken = grown(solid, n, m, r), open = new Uint8Array(n * m);
    for (let k = 0; k < open.length; k += 1) open[k] = within[k] && !taken[k] ? 1 : 0;
    let from = start.filter((k) => within[k]);
    if (!from.length || !from.some((k) => open[k])) {
      if (from.length) from = [from[0]];
      else { const seen = new Uint8Array(n * m); let most = 0; for (let k = 0; k < open.length; k += 1) if (open[k] && !seen[k]) { const got = flood(open, n, m, [k]); let size = 0; for (let q = 0; q < got.length; q += 1) if (got[q]) { seen[q] = 1; size += 1; } if (size > most) { most = size; from = [k]; } } if (!most) return cleared; }
      open[from[0]] = 1;
    }
    const mine = flood(open, n, m, from);
    // The nearest place out of reach, by the least furniture on the way to it.
    const far = new Float64Array(n * m).fill(Infinity), back = new Int32Array(n * m).fill(-1), queue = [[], []];
    const cut = new Uint8Array(n * m);
    { const seen = new Uint8Array(n * m); for (let k = 0; k < open.length; k += 1) if (open[k] && !mine[k] && !seen[k]) { const got = flood(open, n, m, [k]); let size = 0; for (let q = 0; q < got.length; q += 1) if (got[q]) { seen[q] = 1; size += 1; } if (size >= least) for (let q = 0; q < got.length; q += 1) if (got[q]) cut[q] = 1; } }
    if (!cut.some(Boolean)) return cleared;
    for (let k = 0; k < mine.length; k += 1) if (mine[k]) { far[k] = 0; queue[0].push(k); }
    let goal = -1;
    for (let d = 0; d < queue.length && goal < 0; d += 1) for (let h = 0; h < (queue[d] || []).length; h += 1) {
      const k = queue[d][h]; if (far[k] !== d) continue;
      if (cut[k]) { goal = k; break; }
      for (const q of NEXT(k, n, m)) { if (!within[q]) continue; const c = d + (open[q] ? 0 : 1); if (c < far[q]) { far[q] = c; back[q] = k; (queue[c] ||= []).push(q); } }
      if (d + 1 >= queue.length && queue[d + 1]) queue.length = d + 2;
    }
    if (goal < 0) return cleared;
    const reach = Math.ceil(r);
    for (let k = goal; k >= 0; k = back[k]) {
      if (open[k]) continue;
      const i = k % n, j = (k - i) / n;
      for (let b = -reach; b <= reach; b += 1) for (let a = -reach; a <= reach; a += 1) {
        const x = i + a, y = j + b, q = y * n + x;
        if (x >= 0 && y >= 0 && x < n && y < m && Math.hypot(a, b) <= r + 0.01 && solid[q]) { solid[q] = 0; cleared += 1; }
      }
    }
  }
  return cleared;
}

//: The marked cells as boxes: [i, j, wide, deep], each as big as it goes, of cells of about one height.
function boxesOver(solid, tops, n, m) {
  const left = Uint8Array.from(solid), step = (k) => Math.round(tops[k] / TOP_STEP), out = [];
  for (let j = 0; j < m; j += 1) for (let i = 0; i < n; i += 1) {
    const k = j * n + i; if (!left[k]) continue;
    const h = step(k); let wide = 1, deep = 1;
    while (i + wide < n && left[k + wide] && Math.abs(step(k + wide) - h) <= 1) wide += 1;
    grow: while (j + deep < m) { for (let a = 0; a < wide; a += 1) { const q = k + deep * n + a; if (!left[q] || Math.abs(step(q) - h) > 1) break grow; } deep += 1; }
    let top = -Infinity;
    for (let b = 0; b < deep; b += 1) for (let a = 0; a < wide; a += 1) { const q = k + b * n + a; left[q] = 0; top = Math.max(top, tops[q]); }
    out.push([i, j, wide, deep, top]);
  }
  return out;
}

//: The boxes of a building's rooms. ``structure`` and ``furniture``: triangles, nine numbers each;
//: ``doors``: [{x, z, y, nx, nz}], n into the house; ``yaw``: the way its walls run.
//: Returns {yaw, boxes: [[x, y, z, wide, high, deep]] (the middle, metres, turned by yaw about the
//: upright as x towards z), floors, cleared}.
export function roomSolids({ structure, furniture, doors = [], yaw = 0 }) {
  const box = [];
  for (const list of [structure, furniture]) for (let t = 0; t + 3 <= list.length; t += 3) box.push([list[t], list[t + 2]]);
  if (!box.length || !furniture.length) return { yaw, boxes: [], floors: [], cleared: 0 };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of box) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const plan = new Plan([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], yaw), { n, m } = plan, floors = floorsOf(structure), boxes = [];
  let cleared = 0;
  const tri = (list, t) => [[list[t], list[t + 1], list[t + 2]], [list[t + 3], list[t + 4], list[t + 5]], [list[t + 6], list[t + 7], list[t + 8]]];
  floors.forEach((floor, at) => {
    const over = (floors[at + 1] ?? Infinity) - 0.35, most = Math.min(floor + BODY.high, over);
    const drawn = (list, low = floor + BODY.low, high = most) => { const g = new Float32Array(n * m).fill(-Infinity); for (let t = 0; t + 9 <= list.length; t += 9) { const a = Math.min(list[t + 1], list[t + 4], list[t + 7]), b = Math.max(list[t + 1], list[t + 4], list[t + 7]); if (b > low && a < high) plan.mark(g, slab(tri(list, t), low, high)); } return g; };
    const tops = drawn(furniture); if (!tops.some((v) => v > -Infinity)) return;
    const wall = drawn(structure), solid = new Uint8Array(n * m), walls = new Uint8Array(n * m);
    for (let k = 0; k < solid.length; k += 1) { walls[k] = wall[k] > -Infinity ? 1 : 0; solid[k] = tops[k] > -Infinity && !walls[k] ? 1 : 0; }
    fillInsides(solid, tops, walls, drawn(furniture, most, Math.min(floor + LID_M, over)), n, m, most);
    const seeds = [];
    for (const d of doors) {
      if (Math.abs(d.y - floor) > 1) continue;
      for (let s = 0; s <= DOOR_CLEAR_M + BODY.radius; s += CELL / 2) {
        const [i, j] = plan.cell(d.x + d.nx * s, d.z + d.nz * s), r = Math.ceil(0.4 / CELL);
        for (let b = -r; b <= r; b += 1) for (let a = -r; a <= r; a += 1) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < n && y < m && Math.hypot(a, b) <= r) solid[y * n + x] = 0; }
        if (s > BODY.radius && i >= 0 && j >= 0 && i < n && j < m) seeds.push(j * n + i);
      }
    }
    cleared += leaveWays(solid, walls, n, m, seeds);
    for (const [i, j, wide, deep, top] of boxesOver(solid, tops, n, m)) {
      const [x, z] = plan.out(plan.u0 + (i + wide / 2) * CELL, plan.v0 + (j + deep / 2) * CELL), high = Math.max(0.3, top - floor);
      boxes.push([x, floor + high / 2, z, wide * CELL, high, deep * CELL].map((v) => Math.round(v * 1000) / 1000));
    }
  });
  return { yaw: Math.round(yaw * 1e4) / 1e4, boxes, floors: floors.map((f) => Math.round(f * 1000) / 1000), cleared };
}
