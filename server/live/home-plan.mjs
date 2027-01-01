// A home's rooms as they stand in the city, piece by piece: the stored house file (the interior engine's) put through the
// same steps the page puts it through before it is drawn (docs/inferred-interiors/kerbside-adapter.mjs), and so the export
// the game's map was made from. What is in the map as one joined model a block is here every sofa with its place and size.
//
// A house's own frame: x east, z north, metres from its origin; height from its entrance floor. The city's: z south.
import { applyLayoutRules } from "../../docs/inferred-interiors/layout-rules.mjs";
import { withSpawnFurniture } from "../../docs/inferred-interiors/home-kit-swap.mjs";
import { underTheRoof } from "../../docs/inferred-interiors/under-the-roof.mjs";

//: The stored ``house`` as it is drawn. ``room_m``: from its floor to the top of its walls.
export function asDrawn(house, room_m = null) {
  const e = house.envelope || {}, room = room_m ?? (Number.isFinite(e.shell_top_y_m) && Number.isFinite(e.floor_y_m) ? e.shell_top_y_m - e.floor_y_m : null);
  return underTheRoof(withSpawnFurniture(applyLayoutRules(structuredClone(house))), room);
}

// ---- small geometry -------------------------------------------------------------------------------
export const ringOf = (poly) => poly?.coordinates?.[0] || [];
export function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i], b = ring[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
//: A piece's four corners on the floor ([x, z] ...), ``more`` metres wider all round.
export function cornersOf({ position_m: [x, , z], size_m: [w, , d], rotation_deg = 0 }, more = 0) {
  const t = rotation_deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), a = w / 2 + more, b = d / 2 + more;
  return [[-a, -b], [a, -b], [a, b], [-a, b]].map(([p, q]) => [x + p * c - q * s, z + p * s + q * c]);
}
export const footOf = (o, more = 0) => { const r = cornersOf(o, more); return { type: "Polygon", coordinates: [[...r, r[0]]] }; };
//: Whether two pieces' boxes lie in each other, with ``gap`` metres to spare between them.
export function touch(a, b, gap = 0) {
  const A = cornersOf(a), B = cornersOf(b);
  if (a.position_m[1] + a.size_m[1] + gap <= b.position_m[1] || b.position_m[1] + b.size_m[1] + gap <= a.position_m[1]) return false;
  for (const R of [A, B]) for (let i = 0; i < 4; i += 1) {
    const [px, pz] = R[i], [qx, qz] = R[(i + 1) % 4], L = Math.hypot(qx - px, qz - pz) || 1, nx = (qz - pz) / L, nz = (px - qx) / L;
    const on = (S) => { const v = S.map(([x, z]) => x * nx + z * nz); return [Math.min(...v), Math.max(...v)]; }, [a0, a1] = on(A), [b0, b1] = on(B);
    if (a1 + gap <= b0 || b1 + gap <= a0) return false;
  }
  return true;
}
const distTo = (px, pz, [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - ax - t * dx, pz - az - t * dz); };

// ---- where one can walk ----------------------------------------------------------------------------
const CELL = 0.2, BODY_M = 0.24, FLAT_M = 0.12, WALL_M = 0.18;
//: A way over one storey's floor from ``from`` to ``to`` ([x, z], the house's own frame), round what stands there and through the
//: doorways: [[x, z], ...], or null. It ends at the place nearest to ``to`` that can be walked to.
export function walkWay(storey, from, to) {
  const rooms = (storey.rooms || []).map((r) => ringOf(r.polygon)).filter((r) => r.length > 3); if (!rooms.length) return null;
  const all = rooms.flat(), x0 = Math.min(...all.map((p) => p[0])), z0 = Math.min(...all.map((p) => p[1])), W = Math.ceil((Math.max(...all.map((p) => p[0])) - x0) / CELL) + 1, H = Math.ceil((Math.max(...all.map((p) => p[1])) - z0) / CELL) + 1;
  const at = (i) => [x0 + (i % W + 0.5) * CELL, z0 + (Math.floor(i / W) + 0.5) * CELL], free = new Uint8Array(W * H);
  for (let i = 0; i < free.length; i += 1) { const [x, z] = at(i); free[i] = rooms.some((r) => inRing(x, z, r)) ? 1 : 0; }
  const near = (pts, m, run) => { const u = pts.map((p) => p[0]), v = pts.map((p) => p[1]); for (let k = Math.max(0, Math.floor((Math.min(...v) - m - z0) / CELL)); k <= Math.min(H - 1, Math.floor((Math.max(...v) + m - z0) / CELL)); k += 1) for (let j = Math.max(0, Math.floor((Math.min(...u) - m - x0) / CELL)); j <= Math.min(W - 1, Math.floor((Math.max(...u) + m - x0) / CELL)); j += 1) run(k * W + j, ...at(k * W + j)); };
  // (A wall may run on through its doorway: a cell whose nearest bit of wall is the doorway's own, a hand in from its posts, is free.)
  const ways = (storey.openings || []).filter((o) => o.segment?.coordinates?.length > 1 && !/window|cabinet/i.test(o.type || "")).map((o) => { const p = o.segment.coordinates[0], q = o.segment.coordinates.at(-1), L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, t = Math.min(0.45, 0.2 / L), u = [q[0] - p[0], q[1] - p[1]]; return [[p[0] + u[0] * t, p[1] + u[1] * t], [q[0] - u[0] * t, q[1] - u[1] * t]]; });
  for (const w of storey.walls || []) { const c = w.segment?.coordinates || []; for (let i = 0; i + 1 < c.length; i += 1) near([c[i], c[i + 1]], WALL_M, (n, x, z) => { const d = distTo(x, z, c[i], c[i + 1]); if (free[n] && d < WALL_M && !ways.some(([a, b]) => distTo(x, z, a, b) < d + 0.03)) free[n] = 0; }); }
  for (const o of storey.objects || []) if ((o.support?.kind || "floor") === "floor" && o.size_m[1] > FLAT_M) { const r = cornersOf(o, BODY_M); near(r, 0, (n, x, z) => { if (free[n] && inRing(x, z, r)) free[n] = 0; }); }
  const nearest = ([x, z]) => { let b = -1, bd = Infinity; for (let i = 0; i < free.length; i += 1) if (free[i]) { const [p, q] = at(i), d = (p - x) ** 2 + (q - z) ** 2; if (d < bd) { bd = d; b = i; } } return b; };
  const a = nearest(from); if (a < 0) return null;
  const far = new Float64Array(free.length).fill(Infinity), last = new Int32Array(free.length).fill(-1), heap = [[0, a]]; far[a] = 0;
  const up = (q) => { heap.push(q); let i = heap.length - 1; while (i && heap[(i - 1) >> 1][0] > heap[i][0]) { const p = (i - 1) >> 1; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; } };
  const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; for (let i = 0; ;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k += 1; if (heap[k][0] >= heap[i][0]) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } } return top; };
  while (heap.length) {
    const [d, n] = pop(); if (d > far[n]) continue;
    const j = n % W, k = Math.floor(n / W);
    for (let dk = -1; dk <= 1; dk += 1) for (let dj = -1; dj <= 1; dj += 1) {
      const p = j + dj, q = k + dk; if ((!dj && !dk) || p < 0 || q < 0 || p >= W || q >= H) continue; const m = q * W + p;
      if (!free[m] || (dj && dk && (!free[k * W + p] || !free[q * W + j]))) continue;
      const e = d + CELL * (dj && dk ? Math.SQRT2 : 1); if (e < far[m]) { far[m] = e; last[m] = n; up([e, m]); }
    }
  }
  let b = a, bd = Infinity; for (let i = 0; i < free.length; i += 1) if (Number.isFinite(far[i])) { const [p, q] = at(i), d = (p - to[0]) ** 2 + (q - to[1]) ** 2; if (d < bd) { bd = d; b = i; } }
  const cells = [b]; while (cells[0] !== a) cells.unshift(last[cells[0]]);
  // Pulled straight: a corner is kept only where the straight way is not free.
  const clear = (m, n) => { const [ax, az] = at(m), [bx, bz] = at(n), N = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 2)); for (let i = 0; i <= N; i += 1) { const t = i / (N || 1), c = Math.floor((az + (bz - az) * t - z0) / CELL) * W + Math.floor((ax + (bx - ax) * t - x0) / CELL); if (!free[c]) return false; } return true; };
  const out = [a]; for (let i = 0; i < cells.length - 1;) { let k = cells.length - 1; while (k > i + 1 && !clear(cells[i], cells[k])) k -= 1; out.push(cells[k]); i = k; }
  return [from, ...out.map(at)].filter((p, i, l) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 0.05);
}
//: The entrance: its storey, the middle of its doorway and the way in there ({storey, x, z, nx, nz}, the house's own frame), or null.
export function entranceOf(house) {
  for (const storey of house.storeys || []) for (const o of storey.openings || []) if (o.entrance && o.segment?.coordinates?.length > 1) {
    const c = o.segment.coordinates, a = c[0], b = c.at(-1), x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ring = ringOf(storey.footprint);
    let nx = (b[1] - a[1]) / L, nz = (a[0] - b[0]) / L; if (ring.length > 3 && !inRing(x + nx * 0.4, z + nz * 0.4, ring)) { nx = -nx; nz = -nz; }
    return { storey, x, z, nx, nz };
  }
  return null;
}
//: The same in the city ({x, z, nx, nz}), for a house whose origin is at ``origin`` there.
export function streetDoor(house, origin) { const e = entranceOf(house); return e && { x: origin.x + e.x, z: origin.z - e.z, nx: e.nx, nz: -e.nz }; }
