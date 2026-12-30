// What stands in a room, as boxes a walker is stopped by (docs/193-rooms-you-walk-in.md).
//
// The page keeps every piece of furniture solid (docs/object-catalogue.mjs createProximity). The export
// left it all without a body, "so no chair can shut anyone in": in Unreal one walked through sofas,
// counters and shelves. The rooms' triangles are too many to be a body, and a shop's fittings are
// merged by their stuff, so there are no pieces to box one at a time. So: where furniture stands
// between a walker's shin and shoulder is marked on a grid of a tenth of a metre, a storey at a time,
// and covered, where one can come up against it, with as few boxes as will do.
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

export const insideRing = (ring, x, z) => { let s = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) s = !s; } return s; };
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
  // The broadest first: from the lowest up, the ledges of a house's shell (its sills, 3 m2 in all) were taken for a
  // storey and the floor over them was left out, its furniture without a body (Clay Street, 30 December 2026).
  const wide = (k) => (area.get(k) || 0) + (area.get(k + 1) || 0), all = [...area.keys()].filter((k) => wide(k) >= FLOOR_LEAST_M2), out = [];
  for (const k of [...all].sort((p, q) => wide(q) - wide(p) || p - q)) {
    if (out.some((q) => Math.abs(q - k) * 0.05 < STOREY_LEAST_M)) continue;
    // (The slab under it lies a hand lower: a floor is where its lowest broad face is.)
    out.push(all.filter((q) => q <= k && k - q <= 3 && wide(q) >= wide(k) * 0.3).sort((p, q) => p - q)[0] ?? k);
  }
  return out.sort((p, q) => p - q).map((k) => k * 0.05);
}

//: The way most of the walls in ``tris`` run (radians, x towards z, within a quarter turn), or 0.
export function wayOf(tris) {
  const share = new Float64Array(180);
  for (let t = 0; t + 9 <= tris.length; t += 9) {
    const u = [tris[t + 3] - tris[t], tris[t + 4] - tris[t + 1], tris[t + 5] - tris[t + 2]], v = [tris[t + 6] - tris[t], tris[t + 7] - tris[t + 1], tris[t + 8] - tris[t + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(...n);
    if (size < 1e-9 || Math.abs(n[1]) / size > 0.1) continue;
    const a = Math.atan2(n[2], n[0]) * 360 / Math.PI;   // half degrees
    share[((Math.round(a) % 180) + 180) % 180] += size;
  }
  const near = (k) => [-1, 0, 1].map((d) => [d, share[(k + d + 180) % 180]]), sum = (k) => near(k).reduce((a, q) => a + q[1], 0);
  let best = 0; for (let k = 1; k < 180; k += 1) if (sum(k) > sum(best)) best = k;
  const all = sum(best); if (!all) return 0;
  return (best + near(best).reduce((a, [d, w]) => a + d * w, 0) / all) * Math.PI / 360;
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


//: The cells of ``open`` joined to ``from``.
function flood(open, n, m, from) {
  const got = new Uint8Array(open.length), list = from.filter((k) => open[k]);
  for (const k of list) got[k] = 1;
  while (list.length) { const k = list.pop(), i = k % n; for (const q of [i > 0 ? k - 1 : -1, i < n - 1 ? k + 1 : -1, k - n, k + n]) if (q >= 0 && q < open.length && open[q] && !got[q]) { got[q] = 1; list.push(q); } }
  return got;
}
//: The separate places in ``open``: {of: each cell's number (0: none), size: by number}.
function places(open, n) {
  const of = new Int32Array(open.length), size = [0], list = [];
  for (let k = 0; k < open.length; k += 1) {
    if (!open[k] || of[k]) continue;
    const id = size.length; size.push(0); of[k] = id; list.push(k);
    while (list.length) { const c = list.pop(), i = c % n; size[id] += 1; for (const q of [i > 0 ? c - 1 : -1, i < n - 1 ? c + 1 : -1, c - n, c + n]) if (q >= 0 && q < open.length && open[q] && !of[q]) { of[q] = id; list.push(q); } }
  }
  return { of, size };
}

//: The insides of tall pieces, made solid with them: their tops are over a walker's shoulders, so only their sides were marked.
function fillInsides(solid, tops, walls, lids, n, m, high) {
  const open = new Uint8Array(n * m), seen = new Uint8Array(n * m);
  for (let k = 0; k < open.length; k += 1) open[k] = solid[k] || walls[k] ? 0 : 1;
  for (let k = 0; k < open.length; k += 1) {
    if (!open[k] || seen[k]) continue;
    const list = [k], got = [k]; seen[k] = 1; let under = 0;
    while (list.length) { const c = list.pop(), i = c % n; for (const q of [i > 0 ? c - 1 : -1, i < n - 1 ? c + 1 : -1, c - n, c + n]) if (q >= 0 && q < open.length && open[q] && !seen[q]) { seen[q] = 1; list.push(q); got.push(q); } }
    if (got.length * CELL ** 2 > INSIDE_MOST_M2) continue;
    for (const q of got) if (lids[q] > -Infinity) under += 1;
    if (under >= got.length * 0.6) for (const q of got) { solid[q] = 1; tops[q] = Math.max(tops[q], high); }
  }
}

//: Furniture cells cleared so that every place within the walls that was in reach still is. Returns how many were.
function leaveWays(solid, walls, n, m, seeds) {
  const r = BODY.radius / CELL, shut = grown(walls, n, m, r), room = new Uint8Array(n * m), least = PLACE_LEAST_M2 / CELL ** 2;
  for (let k = 0; k < room.length; k += 1) room[k] = shut[k] ? 0 : 1;
  let within = flood(room, n, m, seeds), cleared = 0;
  if (!within.some(Boolean)) {   // no door of this storey known: the biggest room of it
    const all = places(room, n), most = all.size.indexOf(Math.max(...all.size.slice(1), 0), 1);
    if (most < 1) return 0;
    for (let k = 0; k < within.length; k += 1) within[k] = all.of[k] === most ? 1 : 0;
  }
  for (let round = 0; round < 40; round += 1) {
    const taken = grown(solid, n, m, r), open = new Uint8Array(n * m);
    for (let k = 0; k < open.length; k += 1) open[k] = within[k] && !taken[k] ? 1 : 0;
    const from = seeds.filter((k) => within[k]);
    if (from.length && !from.some((k) => open[k])) open[from[0]] = 1;
    const all = places(open, n), start = from.find((k) => open[k]);
    let home = start === undefined ? 0 : all.of[start];
    if (!home) { let most = 0; for (let id = 1; id < all.size.length; id += 1) if (all.size[id] > most) { most = all.size[id]; home = id; } }
    if (!home || !all.size.some((v, id) => id && id !== home && v >= least)) return cleared;
    // The nearest place out of reach, by the least furniture on the way to it.
    const far = new Int32Array(n * m).fill(1 << 30), back = new Int32Array(n * m).fill(-1), queue = [[]];
    for (let k = 0; k < open.length; k += 1) if (all.of[k] === home) { far[k] = 0; queue[0].push(k); }
    let goal = -1;
    for (let d = 0; d < queue.length && goal < 0; d += 1) for (let h = 0, list = queue[d] || []; h < list.length; h += 1) {
      const k = list[h], i = k % n; if (far[k] !== d) continue;
      if (all.of[k] && all.of[k] !== home && all.size[all.of[k]] >= least) { goal = k; break; }
      for (const q of [i > 0 ? k - 1 : -1, i < n - 1 ? k + 1 : -1, k - n, k + n]) {
        if (q < 0 || q >= open.length || !within[q]) continue;
        const c = d + (open[q] ? 0 : 1); if (c < far[q]) { far[q] = c; back[q] = k; (queue[c] ||= []).push(q); }
      }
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

//: How high a box is: a seat or a low table, a table or a counter, or over one's middle (m over the floor).
const HEIGHTS = [0.55, 1.15, Infinity];
//: The furniture as boxes: [i, j, wide, deep, top]. Only what one can come up against needs one, and a box may run on over
//: what nobody gets to -- a wall, the middle of a table, the gap behind a bed -- so that few are enough.
function boxesOver(solid, tops, walls, n, m, floor) {
  const r = BODY.radius / CELL, blocked = new Uint8Array(n * m);
  for (let k = 0; k < blocked.length; k += 1) blocked[k] = solid[k] || walls[k] ? 1 : 0;
  const taken = grown(blocked, n, m, r), open = new Uint8Array(n * m);
  for (let k = 0; k < open.length; k += 1) open[k] = taken[k] ? 0 : 1;
  const all = places(open, n), stood = new Uint8Array(n * m), least = PLACE_LEAST_M2 / CELL ** 2;
  for (let k = 0; k < open.length; k += 1) stood[k] = all.of[k] && all.size[all.of[k]] >= least ? 1 : 0;
  const free = grown(stood, n, m, r), near = grown(free, n, m, 1.5), sort = (k) => HEIGHTS.findIndex((h) => tops[k] - floor <= h), out = [];
  //: 2: must be covered; 1: may be; 0: may not.
  const state = new Uint8Array(n * m);
  for (let k = 0; k < state.length; k += 1) state[k] = free[k] ? 0 : solid[k] && near[k] ? 2 : 1;
  const fits = (k, h) => state[k] === 1 || (state[k] === 2 && sort(k) === h);
  for (let j = 0; j < m; j += 1) for (let i = 0; i < n; i += 1) {
    const k = j * n + i; if (state[k] !== 2) continue;
    // (Grown every way in turn while it takes in something that needs covering within a hand's breadth.)
    const h = sort(k), line = (x0, x1, y0, y1) => { let needs = 0; for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) { if (x < 0 || y < 0 || x >= n || y >= m || !fits(y * n + x, h)) return -1; if (state[y * n + x] === 2) needs += 1; } return needs; };
    let x0 = i, x1 = i, y0 = j, y1 = j, grew = true;
    while (grew) {
      grew = false;
      for (const side of [0, 1, 2, 3]) for (let by = 1; by <= 3; by += 1) {
        const got = side === 0 ? line(x1 + 1, x1 + by, y0, y1) : side === 1 ? line(x0, x1, y1 + 1, y1 + by) : side === 2 ? line(x0 - by, x0 - 1, y0, y1) : line(x0, x1, y0 - by, y0 - 1);
        if (got < 0) break;
        if (!got) continue;
        if (side === 0) x1 += by; else if (side === 1) y1 += by; else if (side === 2) x0 -= by; else y0 -= by;
        grew = true; break;
      }
    }
    let top = -Infinity;
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) { const q = y * n + x; if (state[q] === 2) { state[q] = 1; top = Math.max(top, tops[q]); } }
    out.push([x0, y0, x1 - x0 + 1, y1 - y0 + 1, top]);
  }
  return out;
}

//: The boxes of a building's rooms. ``structure`` and ``furniture``: triangles, nine numbers each;
//: ``doors``: [{x, z, y, nx, nz}], n into the house; ``yaw``: the way its walls run (else as they do: wayOf);
//: ``ring``: the house's outline, [[x, z]]: past it nobody walks from room to room.
//: Returns {yaw, boxes: [[x, y, z, wide, high, deep]] (the middle, metres, turned by yaw about the
//: upright as x towards z), floors, cleared}.
export function roomSolids({ structure, furniture, doors = [], yaw = wayOf(structure), ring = null }) {
  const box = [];
  for (const list of [structure, furniture]) for (let t = 0; t + 3 <= list.length; t += 3) box.push([list[t], list[t + 2]]);
  if (!box.length || !furniture.length) return { yaw, boxes: [], floors: [], cleared: 0 };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of box) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const plan = new Plan([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], yaw), { n, m } = plan, floors = floorsOf(structure), boxes = [];
  let cleared = 0;
  const outside = new Uint8Array(n * m);
  if (ring) for (let j = 0; j < m; j += 1) for (let i = 0; i < n; i += 1) { const [x, z] = plan.out(plan.u0 + (i + 0.5) * CELL, plan.v0 + (j + 0.5) * CELL); outside[j * n + i] = insideRing(ring, x, z) ? 0 : 1; }
  const tri = (list, t) => [[list[t], list[t + 1], list[t + 2]], [list[t + 3], list[t + 4], list[t + 5]], [list[t + 6], list[t + 7], list[t + 8]]];
  floors.forEach((floor, at) => {
    const over = (floors[at + 1] ?? Infinity) - 0.35, most = Math.min(floor + BODY.high, over);
    const drawn = (list, low = floor + BODY.low, high = most) => { const g = new Float32Array(n * m).fill(-Infinity); for (let t = 0; t + 9 <= list.length; t += 9) { const a = Math.min(list[t + 1], list[t + 4], list[t + 7]), b = Math.max(list[t + 1], list[t + 4], list[t + 7]); if (b > low && a < high) plan.mark(g, slab(tri(list, t), low, high)); } return g; };
    const tops = drawn(furniture); if (!tops.some((v) => v > -Infinity)) return;
    const wall = drawn(structure), solid = new Uint8Array(n * m), walls = new Uint8Array(n * m);
    for (let k = 0; k < solid.length; k += 1) { walls[k] = wall[k] > -Infinity || outside[k] ? 1 : 0; solid[k] = tops[k] > -Infinity && !walls[k] ? 1 : 0; }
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
    for (const [i, j, wide, deep, top] of boxesOver(solid, tops, walls, n, m, floor)) {
      const [x, z] = plan.out(plan.u0 + (i + wide / 2) * CELL, plan.v0 + (j + deep / 2) * CELL), high = Math.max(0.3, top - floor);
      boxes.push([x, floor + high / 2, z, wide * CELL, high, deep * CELL].map((v) => Math.round(v * 1000) / 1000));
    }
  });
  return { yaw: Math.round(yaw * 1e4) / 1e4, boxes, floors: floors.map((f) => Math.round(f * 1000) / 1000), cleared };
}
