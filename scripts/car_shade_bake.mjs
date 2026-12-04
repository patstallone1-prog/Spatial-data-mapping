// The shade a car's own shape puts on itself, baked into its files: how much of the sky each
// vertex of each part can see past the rest of the car and the road under it (ambient occlusion).
// What the page does with it is vehicles.mjs CAR_SHADE: it darkens the light a vertex gets by this
// much, scaled by the day's light, so the regions are where the car's shape says -- under the
// sills and bumpers, up in the wheel arches, round the lamps and mirror stalks, where a panel
// curves under -- and never a shape painted on.
//
// Each vertex sends ``rays`` rays over the hemisphere round its normal (cosine-weighted, so what is
// square in front of a face counts most) and a hit nearer than ``reach_m`` occludes it, the more
// the nearer (1 - t / reach, squared): a crease is dark and the dark fades out within a hand's
// width or two of it, quickly but with no edge. The road (y = 0) is a hit like any other. Both
// sides of a face are tried and the more open side kept: the models' panels are single sheets
// drawn from both sides, and some face inward. Then the values are smoothed over each vertex's
// neighbours (``smooth`` passes), so a lone dark vertex on a coarse mesh is not a spot.
//
// Pure JavaScript (no three.js): scripts/build_city_cars.mjs and scripts/rework_city_cars.mjs
// call it, tests/city_car_shade.test.mjs checks it.

export const SHADE_BAKE = {
  //: Rays a vertex sends, on each side.
  rays: 40,
  //: How near a hit occludes (m): past this the car's other parts and the road cast nothing.
  reach_m: { full: 0.7, npc: 0.7, mid: 0.9 },
  //: The step off the surface a ray starts from (m), so a face does not hit itself.
  start_m: 0.004,
  //: Passes of averaging over neighbours (a vertex with the mean of those it shares an edge with).
  smooth: 2,
  //: The most a vertex is occluded (a vertex shut in on every side still sees a little bounce).
  most: 0.92,
};

// ---- a bounding-volume tree over triangles --------------------------------------------------------
//: The tree of ``tris`` (a Float32Array of 9 numbers a triangle): nodes of [min x, y, z, max x, y,
//: z] boxes, each either two children or a run of triangles.
export function buildTree(tris) {
  const n = tris.length / 9, order = new Uint32Array(n), centre = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    order[i] = i;
    for (let a = 0; a < 3; a += 1) centre[i * 3 + a] = (tris[i * 9 + a] + tris[i * 9 + 3 + a] + tris[i * 9 + 6 + a]) / 3;
  }
  const box = [], left = [], right = [], start = [], count = [];
  const make = (s, e) => {
    const id = left.length;
    left.push(-1); right.push(-1); start.push(s); count.push(e - s);
    let lo0 = Infinity, lo1 = Infinity, lo2 = Infinity, hi0 = -Infinity, hi1 = -Infinity, hi2 = -Infinity;
    let c0 = Infinity, c1 = Infinity, c2 = Infinity, d0 = -Infinity, d1 = -Infinity, d2 = -Infinity;
    for (let k = s; k < e; k += 1) {
      const t = order[k] * 9;
      for (let v = 0; v < 9; v += 3) {
        const x = tris[t + v], y = tris[t + v + 1], z = tris[t + v + 2];
        if (x < lo0) lo0 = x; if (x > hi0) hi0 = x; if (y < lo1) lo1 = y; if (y > hi1) hi1 = y; if (z < lo2) lo2 = z; if (z > hi2) hi2 = z;
      }
      const cx = centre[order[k] * 3], cy = centre[order[k] * 3 + 1], cz = centre[order[k] * 3 + 2];
      if (cx < c0) c0 = cx; if (cx > d0) d0 = cx; if (cy < c1) c1 = cy; if (cy > d1) d1 = cy; if (cz < c2) c2 = cz; if (cz > d2) d2 = cz;
    }
    box.push(lo0, lo1, lo2, hi0, hi1, hi2);
    if (e - s <= 4) return id;
    const ext = [d0 - c0, d1 - c1, d2 - c2], axis = ext[0] > ext[1] ? (ext[0] > ext[2] ? 0 : 2) : ext[1] > ext[2] ? 1 : 2;
    if (!(ext[axis] > 0)) return id;
    const mid = [c0, c1, c2][axis] + ext[axis] / 2;
    let i = s, j = e - 1;
    while (i <= j) {
      if (centre[order[i] * 3 + axis] < mid) i += 1;
      else { const t = order[i]; order[i] = order[j]; order[j] = t; j -= 1; }
    }
    const cut = i === s || i === e ? (s + e) >> 1 : i;
    left[id] = make(s, cut);
    right[id] = make(cut, e);
    return id;
  };
  if (n) make(0, n);
  return { tris, order, box: Float32Array.from(box), left: Int32Array.from(left), right: Int32Array.from(right), start: Uint32Array.from(start), count: Uint32Array.from(count) };
}
//: The distance along the ray from (ox, oy, oz) in the direction (dx, dy, dz) to the nearest
//: triangle of ``tree`` closer than ``far``; ``far`` itself if none is. ``any``: the first hit
//: found, not the nearest (is anything in the way?). The triangle hit is left in nearestHit.hit
//: (its number in the tree's ``tris``), -1 if none.
export function nearestHit(tree, ox, oy, oz, dx, dy, dz, far, any = false) {
  nearestHit.hit = -1;
  if (!tree.left.length) return far;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz, stack = nearestHit.stack ||= new Int32Array(1024);
  let best = far, top = 0;
  stack[top++] = 0;
  const { box, left, right, start, count, order, tris } = tree;
  while (top) {
    const node = stack[--top], b = node * 6;
    let t0 = (box[b] - ox) * ix, t1 = (box[b + 3] - ox) * ix;
    let tmin = Math.min(t0, t1), tmax = Math.max(t0, t1);
    t0 = (box[b + 1] - oy) * iy; t1 = (box[b + 4] - oy) * iy;
    tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
    t0 = (box[b + 2] - oz) * iz; t1 = (box[b + 5] - oz) * iz;
    tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
    if (tmax < Math.max(tmin, 0) || tmin > best) continue;
    if (left[node] < 0) {
      for (let k = start[node], e = start[node] + count[node]; k < e; k += 1) {
        const t = order[k] * 9;
        const ax = tris[t], ay = tris[t + 1], az = tris[t + 2];
        const e1x = tris[t + 3] - ax, e1y = tris[t + 4] - ay, e1z = tris[t + 5] - az;
        const e2x = tris[t + 6] - ax, e2y = tris[t + 7] - ay, e2z = tris[t + 8] - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az;
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (d > 1e-5 && d < best) { best = d; nearestHit.hit = order[k]; if (any) return best; }
      }
    } else if (top < stack.length - 2) {
      stack[top++] = left[node];
      stack[top++] = right[node];
    }
  }
  return best;
}
// ---- the directions -----------------------------------------------------------------------------
//: ``n`` directions over the hemisphere round +z, cosine-weighted (a Fibonacci spiral of the disc,
//: lifted onto the hemisphere).
export function hemisphere(n) {
  const out = new Float32Array(n * 3), golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i += 1) {
    const r = Math.sqrt((i + 0.5) / n), a = i * golden;
    out[i * 3] = r * Math.cos(a); out[i * 3 + 1] = r * Math.sin(a); out[i * 3 + 2] = Math.sqrt(Math.max(0, 1 - r * r));
  }
  return out;
}

// ---- the bake -----------------------------------------------------------------------------------
//: The occlusion (0 open sky, up to SHADE_BAKE.most shut in) of every vertex of every part.
//: ``parts``: [{ name, pos (x, y, z a vertex, metres, the road y = 0), nor, idx, occluder }] --
//: ``occluder`` false for what lets the light through (the glass). ``lod``: which reach to use.
//: Returns a Float32Array a part (one value a vertex), in the parts' order.
export function bakeShade(parts, { lod = "full", rays = SHADE_BAKE.rays, reach = SHADE_BAKE.reach_m[lod] ?? 0.7, smooth = SHADE_BAKE.smooth, ground = true } = {}) {
  let total = 0;
  for (const p of parts) if (p.occluder !== false) total += p.idx.length / 3;
  const tris = new Float32Array(total * 9);
  let k = 0;
  for (const p of parts) {
    if (p.occluder === false) continue;
    for (let i = 0; i < p.idx.length; i += 1) { const v = p.idx[i] * 3; tris[k++] = p.pos[v]; tris[k++] = p.pos[v + 1]; tris[k++] = p.pos[v + 2]; }
  }
  const tree = buildTree(tris), dirs = hemisphere(rays);
  // One answer a place and facing: a part's vertices that share a place and a normal are one.
  const memo = new Map();
  const occlusionAt = (x, y, z, nx, ny, nz) => {
    // A frame round the normal, turned about it by the vertex's own angle (a hash of where it is)
    // so neighbours' rays do not line up into bands.
    const tx0 = Math.abs(nx) < 0.9 ? 1 : 0, ty0 = tx0 ? 0 : 1;
    let tx = ty0 * nz - 0 * ny, ty = 0 * nx - tx0 * nz, tz = tx0 * ny - ty0 * nx;
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const spin = ((Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453) % 1) * Math.PI * 2, cs = Math.cos(spin), sn = Math.sin(spin);
    const ox = x + nx * SHADE_BAKE.start_m, oy = y + ny * SHADE_BAKE.start_m, oz = z + nz * SHADE_BAKE.start_m;
    let shut = 0;
    for (let r = 0; r < rays; r += 1) {
      const u0 = dirs[r * 3], v0 = dirs[r * 3 + 1], w = dirs[r * 3 + 2];
      const u = u0 * cs - v0 * sn, v = u0 * sn + v0 * cs;
      const dx = tx * u + bx * v + nx * w, dy = ty * u + by * v + ny * w, dz = tz * u + bz * v + nz * w;
      let t = nearestHit(tree, ox, oy, oz, dx, dy, dz, reach);
      if (ground && dy < -1e-6) t = Math.min(t, Math.max(0, -oy / dy));
      if (t < reach) { const f = 1 - t / reach; shut += f * f; }
    }
    return shut / rays;
  };
  const out = [];
  for (const p of parts) {
    const n = p.pos.length / 3, occ = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const x = p.pos[i * 3], y = p.pos[i * 3 + 1], z = p.pos[i * 3 + 2];
      let nx = p.nor ? p.nor[i * 3] : 0, ny = p.nor ? p.nor[i * 3 + 1] : 1, nz = p.nor ? p.nor[i * 3 + 2] : 0;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const key = `${Math.round(x * 500)},${Math.round(y * 500)},${Math.round(z * 500)},${Math.round(nx * 8)},${Math.round(ny * 8)},${Math.round(nz * 8)}`;
      let o = memo.get(key);
      if (o === undefined) {
        o = occlusionAt(x, y, z, nx, ny, nz);
        // (The other side too, if this one is shut in: a sheet facing the wrong way.)
        if (o > 0.08) o = Math.min(o, occlusionAt(x, y, z, -nx, -ny, -nz));
        memo.set(key, o);
      }
      occ[i] = o;
    }
    out.push(smoothed(p, occ, smooth));
  }
  for (const occ of out) for (let i = 0; i < occ.length; i += 1) occ[i] = Math.min(SHADE_BAKE.most, occ[i]);
  return out;
}
//: ``occ`` over ``part``'s vertices, each pass every vertex the mean of itself and those it shares
//: a triangle with (the copies of one place -- a seam's -- counted as one vertex).
function smoothed(part, occ, passes) {
  if (!passes || !part.idx.length) return occ;
  const n = occ.length, place = new Int32Array(n), key = new Map();
  for (let i = 0; i < n; i += 1) {
    const k = `${Math.round(part.pos[i * 3] * 2000)},${Math.round(part.pos[i * 3 + 1] * 2000)},${Math.round(part.pos[i * 3 + 2] * 2000)}`;
    let j = key.get(k);
    if (j === undefined) { j = key.size; key.set(k, j); }
    place[i] = j;
  }
  const m = key.size, links = Array.from({ length: m }, () => new Set());
  for (let t = 0; t < part.idx.length; t += 3) {
    const a = place[part.idx[t]], b = place[part.idx[t + 1]], c = place[part.idx[t + 2]];
    links[a].add(b).add(c); links[b].add(a).add(c); links[c].add(a).add(b);
  }
  let value = new Float32Array(m), count = new Float32Array(m);
  for (let i = 0; i < n; i += 1) { value[place[i]] += occ[i]; count[place[i]] += 1; }
  for (let j = 0; j < m; j += 1) value[j] /= count[j] || 1;
  for (let pass = 0; pass < passes; pass += 1) {
    const next = new Float32Array(m);
    for (let j = 0; j < m; j += 1) {
      let s = value[j], c = 1;
      for (const o of links[j]) { if (o !== j) { s += value[o]; c += 1; } }
      next[j] = s / c;
    }
    value = next;
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = value[place[i]];
  return out;
}
