// How a wire fence stands: its net joined to a bar along its top and into the ground at its foot, posts at even
// distances, and no hole left in its line that nothing maps (docs/202). Numbers only: the page draws them
// (modules 17, 18 and 23) and tools/unreal/fence_net.mjs mends the finished squares with the same rules.
export const NET = {
  step_m: 0.75,        // the net's own pieces along the ground (module 17 FENCE_GROUND_STEP_M)
  bay_m: 2.8,          // the most between two posts
  post_over_m: 0.08, post_d: 0.06,
  rail_d: 0.042, foot_d: 0.012, foot_h: 0.06,
  bury_m: 0.6,         // the net's foot under the ground asked for: the ground drawn is lower than that in places
  straight_m: 0.012,   // a bar runs on in one piece while it stays this near the net's top
  gap_least_m: 0.3, gap_most_m: 5.6,   // a leftover hole: up to two bays (more is an open side, not a leftover)
  two_posts_m: 1.2,    // a hole this wide gets two posts in it, as far from the one side as from the other
};
const { hypot, ceil, max, min, abs } = Math;

//: The places the net is bent at along a run: the same ones its panel is made of.
export function stations(ax, az, bx, bz, step = NET.step_m) {
  const n = max(1, ceil(hypot(bx - ax, bz - az) / step));
  return Array.from({ length: n + 1 }, (_, k) => [ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
}
//: A bar through points [x, y, z], in as few straight pieces as stay within ``tol`` of it: [[p, q], ...].
export function straightPieces(points, tol = NET.straight_m) {
  const out = [];
  for (let i = 0; i + 1 < points.length;) {
    let j = i + 1;
    for (let k = j + 1; k < points.length; k += 1) {
      const a = points[i], b = points[k], L = hypot(b[0] - a[0], b[2] - a[2]) || 1;
      let ok = true;
      for (let m = i + 1; m < k && ok; m += 1) { const t = hypot(points[m][0] - a[0], points[m][2] - a[2]) / L; ok = abs(a[1] + (b[1] - a[1]) * t - points[m][1]) <= tol; }
      if (!ok) break;
      j = k;
    }
    out.push([points[i], points[j]]); i = j;
  }
  return out;
}
//: The posts of a run from a to b: one at each end and the rest at even distances, no bay over ``bay``: [[x, z], ...].
export function postsAlong(ax, az, bx, bz, bay = NET.bay_m) {
  const n = max(1, ceil(hypot(bx - ax, bz - az) / bay - 1e-6));
  return Array.from({ length: n + 1 }, (_, k) => [ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
}
//: What holds a net of height ``h`` from a to b over the ground ``groundAt(x, z)``: { posts: [[x, z, h]], rails:
//: [[x, y, z, x, y, z, d]] } -- the top bar and the wire the foot is laced to, both bent where the net is.
export function netFrame(ax, az, bx, bz, h, groundAt, { foot = true, bay = NET.bay_m } = {}) {
  const line = stations(ax, az, bx, bz).map(([x, z]) => [x, groundAt(x, z), z]);
  const bars = (up, d) => straightPieces(line.map(([x, y, z]) => [x, y + up, z])).map(([p, q]) => [...p, ...q, d]);
  return { posts: postsAlong(ax, az, bx, bz, bay).map(([x, z]) => [x, z, h + NET.post_over_m]), rails: [...bars(h, NET.rail_d), ...(foot ? bars(NET.foot_h, NET.foot_d) : [])] };
}

// ---- the holes ----------------------------------------------------------------------------------
const CELL = 6, key = (x, z) => Math.floor(x / CELL) * 1048576 + Math.floor(z / CELL);
function lineGrid(lines) {
  const grid = new Map();
  lines.forEach((l, i) => {
    const n = max(1, ceil(hypot(l[2] - l[0], l[3] - l[1]) / (CELL / 2)));
    for (let k = 0; k <= n; k += 1) { const c = key(l[0] + (l[2] - l[0]) * k / n, l[1] + (l[3] - l[1]) * k / n); if (!grid.has(c)) grid.set(c, []); const b = grid.get(c); if (b.at(-1) !== i) b.push(i); }
  });
  return (x, z) => { const s = new Set(); for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const v of grid.get(key(x + i * CELL, z + j * CELL)) || []) s.add(v); return s; };
}
const onLine = (l, x, z) => { const vx = l[2] - l[0], vz = l[3] - l[1], L2 = vx * vx + vz * vz, t = L2 > 0 ? max(0, min(1, ((x - l[0]) * vx + (z - l[1]) * vz) / L2)) : 0; return [hypot(x - l[0] - vx * t, z - l[1] - vz * t), l[0] + vx * t, l[1] + vz * t]; };
//: The holes nothing maps in the lines of fence ``lines`` ([ax, az, bx, bz, ...]): from each end that meets no fence
//: and no wall (``wallAt(x, z)``) to the nearest end, fence or wall within NET.gap_most_m -- straight on or to a side,
//: never back along itself -- with nothing on the way that is an opening (``openAt(x, z, ux, uz)``: a gate, a path, a
//: driveway, a road, a door's way out). [{ line, a: [x, z], b: [x, z], m, to: "end"|"fence"|"wall" }], each hole once.
export function leftoverGaps(lines, { wallAt = () => false, openAt = () => false, meet = 0.22, rules = NET } = {}) {
  const near = lineGrid(lines), out = [], taken = [];
  const ends = [];
  lines.forEach((l, i) => { const L = hypot(l[2] - l[0], l[3] - l[1]); if (!(L > 0.05)) return; const ux = (l[2] - l[0]) / L, uz = (l[3] - l[1]) / L; ends.push([i, l[0], l[1], -ux, -uz], [i, l[2], l[3], ux, uz]); });
  const free = ends.filter(([i, x, z, ux, uz]) => {
    for (const j of near(x, z)) if (j !== i && onLine(lines[j], x, z)[0] < meet) return false;
    for (const d of [0.1, 0.3]) for (const [a, b] of [[0, 0], [ux, uz], [-uz, ux], [uz, -ux]]) if (wallAt(x + a * d, z + b * d)) return false;
    return true;
  });
  const clear = (x, z, tx, tz) => {
    const L = hypot(tx - x, tz - z), ux = (tx - x) / L, uz = (tz - z) / L, n = max(2, ceil(L / 0.2));
    for (let k = 0; k <= n; k += 1) { const px = x + ux * L * k / n, pz = z + uz * L * k / n; if (openAt(px, pz, ux, uz) || (k > 1 && k < n - 1 && wallAt(px, pz))) return false; }
    return true;
  };
  for (const [i, x, z, ux, uz] of free) {
    let best = null;
    const offer = (tx, tz, to) => {
      const m = hypot(tx - x, tz - z);
      if (m < rules.gap_least_m || m > rules.gap_most_m || (best && m >= best.m) || ((tx - x) * ux + (tz - z) * uz) / m < -0.35) return;
      if (clear(x, z, tx, tz)) best = { line: i, a: [x, z], b: [tx, tz], m, to };
    };
    for (const j of near(x, z)) if (j !== i) { const l = lines[j], [, qx, qz] = onLine(l, x, z), atEnd = min(hypot(qx - l[0], qz - l[1]), hypot(qx - l[2], qz - l[3])) < 0.05; offer(qx, qz, atEnd ? "end" : "fence"); }
    // (A wall: straight on, and square to either hand.)
    for (const [vx, vz] of [[ux, uz], [-uz, ux], [uz, -ux]]) for (let d = 0.2; d <= rules.gap_most_m; d += 0.1) if (wallAt(x + vx * d, z + vz * d)) { offer(x + vx * d, z + vz * d, "wall"); break; }
    if (!best) continue;
    // (The hole seen from its other side too is one hole.)
    if (taken.some((t) => (hypot(t.a[0] - best.b[0], t.a[1] - best.b[1]) < 0.3 && hypot(t.b[0] - best.a[0], t.b[1] - best.a[1]) < 0.3))) continue;
    taken.push(best); out.push(best);
  }
  return out;
}
//: The posts in a hole of ``m`` metres from a to b: two, each as far from its side as the other is from its own.
export function gapPosts(a, b) {
  const m = hypot(b[0] - a[0], b[1] - a[1]), at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return m < NET.two_posts_m ? [at(0), at(1)] : [at(1 / 3), at(2 / 3)];
}

// ---- the ways through ---------------------------------------------------------------------------
//: A way in through a fence, as a piece of ground no other fence may stand on: its middle (x, z), the direction it is walked
//: (nx, nz), half its width, and from where to where it goes along that direction (m). ``gateWay``: a gate from a to b, both ways.
export const GATE_WAY_M = 1.0;
export function gateWay(a, b, reach = GATE_WAY_M) {
  const m = hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, nx: -(b[1] - a[1]) / m, nz: (b[0] - a[0]) / m, half: m / 2, from: -reach, to: reach };
}
//: A house door's way out, as module 23 keeps it (DOOR_WAY): the door's width and a shoulder either side, four metres out.
//: ``into``: the direction into the house.
export const DOOR_WAY_M = { from: 0.05, to: 4, beside: 0.35 };
export function doorWay({ at: [x, , z], into: [nx, nz], width }) { return { x, z, nx: -nx, nz: -nz, half: width / 2 + DOOR_WAY_M.beside, from: DOOR_WAY_M.from, to: DOOR_WAY_M.to }; }
//: Whether a line of fence from a to b stands in a way (somewhere along it).
export function standsInWay(a, b, way, step = 0.1) {
  const n = max(1, ceil(hypot(b[0] - a[0], b[1] - a[1]) / step));
  for (let i = 0; i <= n; i += 1) { const x = a[0] + (b[0] - a[0]) * i / n - way.x, z = a[1] + (b[1] - a[1]) * i / n - way.z, o = x * way.nx + z * way.nz; if (o > way.from && o < way.to && abs(z * way.nx - x * way.nz) < way.half) return true; }
  return false;
}
//: A face (three corners, each [x, y, z, ...whatever goes with it]) with what of it lies in a way cut out, exactly at the way's sides:
//: the faces that are left, or null where none of it lies there. The net beside a gate stays whole up to the gate's own post.
export function cutAtWay(face, way) {
  const rest = [], place = (v) => { const x = v[0] - way.x, z = v[2] - way.z; return [z * way.nx - x * way.nz, x * way.nx + z * way.nz]; };
  const split = (poly, side) => { const on = [], off = []; for (let i = 0; i < poly.length; i += 1) { const p = poly[i], q = poly[(i + 1) % poly.length], a = side(p), b = side(q); (a >= 0 ? on : off).push(p); if ((a >= 0) !== (b >= 0)) { const t = a / (a - b), m = p.map((v, k) => v + (q[k] - v) * t); on.push(m); off.push(m); } } return [on, off]; };
  let poly = face;
  for (const side of [(v) => way.half - place(v)[0], (v) => way.half + place(v)[0], (v) => place(v)[1] - way.from, (v) => way.to - place(v)[1]]) { const [on, off] = split(poly, side); if (off.length > 2) rest.push(off); poly = on; if (poly.length < 3) return null; }
  return rest.flatMap((q) => Array.from({ length: q.length - 2 }, (_, i) => [q[0], q[i + 1], q[i + 2]])).filter(([a, b, c]) => { const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => c[k] - a[k]); return hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) > 1e-7; });
}
