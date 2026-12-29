// The bought-in cars' geometry, made right for the page and cut to its coarser levels
// (scripts/build_city_cars.mjs). Pure JavaScript but for the simplifier it is handed
// (meshoptimizer's), so tests/city_car_lod.test.mjs can run it on small shapes.
//
// What was wrong (2026-12-03, docs/city/car-angles.html from every side): the downloads' panels are
// single sheets, many wound the wrong way round, and the page draws them from both sides lit by
// the way each faces -- so whole panels lit as if they faced into the car came out as flat bright
// or dark rectangles on a van's side and a car's doors; the coarse levels were cut from Blender's
// own coarse files with each vertex's normal carried from the fine mesh, so a simplified door was
// lit as the fine one's bumps (a crumpled look), and the far level's shell, cut to 1,600 triangles
// with its hidden insides still in it, tore into shards with star-shaped wheels. Here:
//
//   orientFaces   every triangle turned to face the side of it that sees more of the open sky
//                 (the outside of a panel), by rays; where neither side is plainly more open, the
//                 way its own vertex normals said.
//   smoothNormals the normals worked out again from the triangles as they now are: smooth across a
//                 panel, a crease where two faces meet at more than ``crease_deg``.
//   visibleFaces  which triangles can be seen at all from round the car (a ray from them reaches
//                 the open air above the road): the coarse levels leave out the inner skins, the
//                 engine bay and the floor's top -- triangles nobody sees that a simplifier would
//                 otherwise spend its budget keeping.
//   simplifyPart  a part cut towards a triangle count, its colours kept (meshoptimizer's simplifier
//                 with the colour as an attribute), loose specks pruned.

import { buildTree, nearestHit, hemisphere } from "./car_shade_bake.mjs";

export const LOD_RULES = {
  //: Rays a triangle sends each way to tell its outside from its inside, and how far they look (m).
  orient: { rays: 24, reach_m: 3, plain: 0.12 },
  //: Where two faces meet at more than this, an edge (the normals not averaged across it).
  crease_deg: { full: 40, npc: 44, mid: 55 },
  //: Rays a sample point of a triangle sends over the whole sphere to look for the open air, and
  //: how far they look (m) -- past that, out.
  visible: { rays: 96, far_m: 6, below: -0.02 },
};
//: The far level's shell (shellLevel): passes of clearing specks, the colour's weight against
//: position (an attribute's unit change over a metre counts as 1/weight metres), and the error
//: it may move the surface by (m), from and at most.
export const SHELL_RULES = { speck_passes: 2, error_m: [0.004, 0.15], flags: [], blend_m: 0.04 };

const cross = (ax, ay, az, bx, by, bz) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
//: A triangle's corners, its centre and its normal (not unit: twice its area long).
function triangle(part, t) {
  const a = part.idx[t] * 3, b = part.idx[t + 1] * 3, c = part.idx[t + 2] * 3, p = part.pos;
  const n = cross(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]);
  return { a, b, c, cx: (p[a] + p[b] + p[c]) / 3, cy: (p[a + 1] + p[b + 1] + p[c + 1]) / 3, cz: (p[a + 2] + p[b + 2] + p[c + 2]) / 3, n };
}
//: One tree over every part that stops light (``occluder`` false: the glass, which does not).
export function treeOf(parts, { glass = false } = {}) {
  let total = 0;
  for (const p of parts) if (glass || p.occluder !== false) total += p.idx.length / 3;
  const tris = new Float32Array(total * 9);
  let k = 0;
  for (const p of parts) {
    if (!glass && p.occluder === false) continue;
    for (let i = 0; i < p.idx.length; i += 1) { const v = p.idx[i] * 3; tris[k++] = p.pos[v]; tris[k++] = p.pos[v + 1]; tris[k++] = p.pos[v + 2]; }
  }
  return buildTree(tris);
}
//: A frame round the unit vector (nx, ny, nz): two unit vectors square to it and each other.
function frame(nx, ny, nz) {
  const ax = Math.abs(nx) < 0.9 ? 1 : 0, ay = ax ? 0 : 1;
  let tx = ay * nz, ty = -ax * nz, tz = ax * ny - ay * nx;
  const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
  return [tx, ty, tz, ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx];
}
//: The share of ``dirs`` (a hemisphere round +z) that, laid round (nx, ny, nz) from (x, y, z), meet
//: nothing within ``reach`` -- the road below included.
function openness(tree, dirs, x, y, z, nx, ny, nz, reach) {
  const [tx, ty, tz, bx, by, bz] = frame(nx, ny, nz), n = dirs.length / 3;
  const ox = x + nx * 0.003, oy = y + ny * 0.003, oz = z + nz * 0.003;
  let open = 0;
  for (let r = 0; r < n; r += 1) {
    const u = dirs[r * 3], v = dirs[r * 3 + 1], w = dirs[r * 3 + 2];
    const dx = tx * u + bx * v + nx * w, dy = ty * u + by * v + ny * w, dz = tz * u + bz * v + nz * w;
    if (dy < 0 && -oy / dy < reach) continue;
    if (nearestHit(tree, ox, oy, oz, dx, dy, dz, reach, true) >= reach) open += 1;
  }
  return open / n;
}

//: Every triangle of every part turned to face its open side (in place). Returns how many were
//: turned, by part.
export function orientFaces(parts, { rays = LOD_RULES.orient.rays, reach = LOD_RULES.orient.reach_m, plain = LOD_RULES.orient.plain } = {}) {
  const tree = treeOf(parts), dirs = hemisphere(rays), turned = {};
  for (const part of parts) {
    let count = 0;
    for (let t = 0; t < part.idx.length; t += 3) {
      const { a, b, c, cx, cy, cz, n } = triangle(part, t), l = Math.hypot(n[0], n[1], n[2]);
      if (!(l > 1e-10)) continue;
      const nx = n[0] / l, ny = n[1] / l, nz = n[2] / l;
      const front = openness(tree, dirs, cx, cy, cz, nx, ny, nz, reach), back = openness(tree, dirs, cx, cy, cz, -nx, -ny, -nz, reach);
      let flip;
      if (front - back > plain) flip = false;
      else if (back - front > plain) flip = true;
      else {
        // Neither side plainly more open (a spoiler's blade, a panel inside the car): as the
        // triangle's own vertex normals have it.
        const N = part.nor;
        const said = N ? (N[a] + N[b] + N[c]) * nx + (N[a + 1] + N[b + 1] + N[c + 1]) * ny + (N[a + 2] + N[b + 2] + N[c + 2]) * nz : 1;
        flip = said < 0;
      }
      if (flip) { const k = part.idx[t + 1]; part.idx[t + 1] = part.idx[t + 2]; part.idx[t + 2] = k; count += 1; }
    }
    turned[part.name] = count;
  }
  return turned;
}

//: ``part`` with its normals worked out again from its triangles: each corner the mean of the faces
//: at that place within ``creaseDeg`` of its own face, weighed by their areas; a vertex split where
//: its corners' normals differ. Its colours (and any ``extra`` per-vertex arrays, ``{ name:
//: [array, size] }``) carried with it.
export function smoothNormals(part, creaseDeg = 40) {
  const p = part.pos, nv = p.length / 3, place = new Int32Array(nv), key = new Map();
  for (let i = 0; i < nv; i += 1) {
    const k = `${Math.round(p[i * 3] * 10000)},${Math.round(p[i * 3 + 1] * 10000)},${Math.round(p[i * 3 + 2] * 10000)}`;
    let j = key.get(k);
    if (j === undefined) { j = key.size; key.set(k, j); }
    place[i] = j;
  }
  const nt = part.idx.length / 3, fn = new Float32Array(nt * 3), fu = new Float32Array(nt * 3), at = Array.from({ length: key.size }, () => []);
  for (let f = 0; f < nt; f += 1) {
    const { n } = triangle(part, f * 3), l = Math.hypot(n[0], n[1], n[2]) || 1e-12;
    fn.set(n, f * 3); fu[f * 3] = n[0] / l; fu[f * 3 + 1] = n[1] / l; fu[f * 3 + 2] = n[2] / l;
    for (let k = 0; k < 3; k += 1) at[place[part.idx[f * 3 + k]]].push(f);
  }
  const cos = Math.cos(creaseDeg * Math.PI / 180), out = { ...part, pos: [], nor: [], col: part.col ? [] : null, idx: new Uint32Array(part.idx.length), extra: {} };
  const extra = Object.entries(part.extra || {});
  for (const [name] of extra) out.extra[name] = [[], part.extra[name][1]];
  // At each place the faces there in smoothing groups: each joins the first group whose normal so
  // far is within the crease of its own, else starts one (so every corner of a group has the same
  // normal, and a vertex is split only where a crease is).
  const group = new Map(), sums = new Map();
  for (let pl = 0; pl < at.length; pl += 1) {
    const list = [];
    for (const f of at[pl]) {
      let g = list.findIndex((s) => { const l = Math.hypot(s[0], s[1], s[2]) || 1; return (s[0] * fu[f * 3] + s[1] * fu[f * 3 + 1] + s[2] * fu[f * 3 + 2]) / l >= cos; });
      if (g < 0) { g = list.length; list.push([0, 0, 0]); }
      list[g][0] += fn[f * 3]; list[g][1] += fn[f * 3 + 1]; list[g][2] += fn[f * 3 + 2];
      group.set(pl * 1e7 + f, g);
    }
    sums.set(pl, list);
  }
  const made = new Map(), q = (v) => Math.round(v * 1000);
  for (let f = 0; f < nt; f += 1) {
    for (let k = 0; k < 3; k += 1) {
      const i = part.idx[f * 3 + k], pl = place[i], g = group.get(pl * 1e7 + f), s = sums.get(pl)[g];
      let x = s[0], y = s[1], z = s[2];
      const l = Math.hypot(x, y, z);
      if (l > 0) { x /= l; y /= l; z /= l; } else { x = fu[f * 3]; y = fu[f * 3 + 1]; z = fu[f * 3 + 2]; }
      // (One vertex a place, smoothing group, colour and extras: copies the source kept apart for
      // its own old normals are one again.)
      let mk = `${pl}|${g}`;
      if (part.col) mk += `|${q(part.col[i * 3])},${q(part.col[i * 3 + 1])},${q(part.col[i * 3 + 2])}`;
      for (const [, [arr, size]] of extra) for (let c = 0; c < size; c += 1) mk += `,${q(arr[i * size + c])}`;
      let j = made.get(mk);
      if (j === undefined) {
        j = out.pos.length / 3; made.set(mk, j);
        out.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); out.nor.push(x, y, z);
        if (part.col) out.col.push(part.col[i * 3], part.col[i * 3 + 1], part.col[i * 3 + 2]);
        for (const [name, [arr, size]] of extra) for (let s = 0; s < size; s += 1) out.extra[name][0].push(arr[i * size + s]);
      }
      out.idx[f * 3 + k] = j;
    }
  }
  out.pos = Float32Array.from(out.pos); out.nor = Float32Array.from(out.nor); if (out.col) out.col = Float32Array.from(out.col);
  for (const name of Object.keys(out.extra)) out.extra[name] = [Float32Array.from(out.extra[name][0]), out.extra[name][1]];
  return out;
}

//: Directions over the whole sphere (a Fibonacci sphere).
export function sphere(n) {
  const out = new Float32Array(n * 3), golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i += 1) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * golden;
    out[i * 3] = r * Math.cos(a); out[i * 3 + 1] = y; out[i * 3 + 2] = r * Math.sin(a);
  }
  return out;
}
//: For every part, a Uint8Array a triangle: 1 if it can be seen from somewhere round the car (from
//: its middle or a point towards any corner, some ray reaches the air past ``far`` without going
//: down into the road or meeting the car on the way; the glass lets rays through).
export function visibleFaces(parts, { rays = LOD_RULES.visible.rays, far = LOD_RULES.visible.far_m, below = LOD_RULES.visible.below } = {}) {
  const tree = treeOf(parts), dirs = sphere(rays), out = [];
  for (const part of parts) {
    const seen = new Uint8Array(part.idx.length / 3), p = part.pos;
    for (let t = 0; t < part.idx.length; t += 3) {
      const { a, b, c, cx, cy, cz, n } = triangle(part, t), l = Math.hypot(n[0], n[1], n[2]) || 1;
      const nx = n[0] / l, ny = n[1] / l, nz = n[2] / l;
      const points = [[cx, cy, cz], ...[a, b, c].map((v) => [cx * 0.55 + p[v] * 0.45, cy * 0.55 + p[v + 1] * 0.45, cz * 0.55 + p[v + 2] * 0.45])];
      let found = false;
      for (const [x, y, z] of points) {
        for (const side of [1, -1]) {
          const ox = x + nx * side * 0.004, oy = y + ny * side * 0.004, oz = z + nz * side * 0.004;
          for (let r = 0; r < rays && !found; r += 1) {
            const dx = dirs[r * 3], dy = dirs[r * 3 + 1], dz = dirs[r * 3 + 2];
            if (dy < below || (dx * nx + dy * ny + dz * nz) * side <= 0.02) continue;
            if (nearestHit(tree, ox, oy, oz, dx, dy, dz, far, true) >= far) found = true;
          }
          if (found) break;
        }
        if (found) break;
      }
      seen[t / 3] = found ? 1 : 0;
    }
    out.push(seen);
  }
  return out;
}
//: ``part`` with only the triangles ``keep`` says (1), its unused vertices dropped.
export function keepFaces(part, keep) {
  const used = new Map(), idx = [];
  const out = { ...part, pos: [], nor: part.nor ? [] : null, col: part.col ? [] : null };
  for (let t = 0; t < part.idx.length / 3; t += 1) {
    if (!keep[t]) continue;
    for (let k = 0; k < 3; k += 1) {
      const i = part.idx[t * 3 + k];
      let j = used.get(i);
      if (j === undefined) {
        j = out.pos.length / 3; used.set(i, j);
        out.pos.push(part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]);
        if (part.nor) out.nor.push(part.nor[i * 3], part.nor[i * 3 + 1], part.nor[i * 3 + 2]);
        if (part.col) out.col.push(part.col[i * 3], part.col[i * 3 + 1], part.col[i * 3 + 2]);
      }
      idx.push(j);
    }
  }
  out.pos = Float32Array.from(out.pos); if (out.nor) out.nor = Float32Array.from(out.nor); if (out.col) out.col = Float32Array.from(out.col);
  out.idx = Uint32Array.from(idx);
  return out;
}
//: The wheels made whole (in place): of the four (``wheelDiscs``, vehicles.mjs, on the wheel parts'
//: vertices), the one with the most triangles -- the least torn -- is copied to the other three
//: corners (mirrored across the car to the other side), theirs taken out; then tyres
//: (``fittedTyres(discs)``, a part named "tyre") round any wheel that has none. A wheel is every
//: triangle of the metal, the trim and the tyres within its radius of its axle, from its outer face
//: to ``inboard_m`` inside it (the disc and calliper with it); the arch round it is further out.
//: Returns what was done.
export function repairWheels(parts, { wheelDiscs, fittedTyres, inboard_m = 0.3 }) {
  const wheelParts = parts.filter((p) => ["metal", "trim", "tyre"].includes(p.name));
  const all = [];
  for (const p of wheelParts) for (const v of p.pos) all.push(v);
  const discs = wheelDiscs(Float32Array.from(all));
  if (discs.length !== 4) return { discs: discs.length, done: false };
  const of = (d, x, y, z) => {
    const side = Math.sign(d.x0 + d.x1), outer = Math.max(Math.abs(d.x0), Math.abs(d.x1)), inner = Math.min(Math.abs(d.x0), Math.abs(d.x1)) - inboard_m;
    return Math.sign(x) === side && Math.abs(x) <= outer + 0.02 && Math.abs(x) >= inner && Math.hypot(y - d.cy, z - d.cz) <= d.radius * 1.01;
  };
  // Each triangle's wheel (-1: none), and the wheel any corner of it is in (the torn wheels' long
  // shards reach out of them: one corner in the wheel, the others under the sill or up the arch).
  const owner = [], touches = [];
  for (const p of wheelParts) {
    const w = new Int8Array(p.idx.length / 3).fill(-1), some = new Int8Array(p.idx.length / 3).fill(-1);
    for (let t = 0; t < p.idx.length; t += 3) {
      for (const [k, d] of discs.entries()) {
        const inside = [0, 1, 2].map((q) => { const v = p.idx[t + q] * 3; return of(d, p.pos[v], p.pos[v + 1], p.pos[v + 2]); });
        if (inside.every(Boolean)) { w[t / 3] = k; some[t / 3] = k; break; }
        if (inside.some(Boolean)) { some[t / 3] = k; break; }
      }
    }
    owner.push(w); touches.push(some);
  }
  const counts = discs.map((_, k) => owner.reduce((s, w) => s + w.reduce((a, x) => a + (x === k ? 1 : 0), 0), 0));
  const best = counts.indexOf(Math.max(...counts)), b = discs[best], bside = Math.sign(b.x0 + b.x1);
  for (const [i, p] of wheelParts.entries()) {
    // (A tyre the source has is kept whole: only the metal and trim are torn.)
    const keep = Uint8Array.from(owner[i], (w, t) => (w === best || (w < 0 && (p.name === "tyre" || touches[i][t] < 0 || touches[i][t] === best)) ? 1 : 0));
    const kept = keepFaces(p, keep), pos = Array.from(kept.pos), nor = Array.from(kept.nor || []), col = Array.from(kept.col || []), idx = Array.from(kept.idx);
    for (const [k, d] of discs.entries()) {
      if (k === best) continue;
      const mirror = Math.sign(d.x0 + d.x1) !== bside, dy = d.cy - b.cy, dz = d.cz - b.cz;
      for (let t = 0; t < p.idx.length; t += 3) {
        if (owner[i][t / 3] !== best) continue;
        const base = pos.length / 3, corners = mirror ? [0, 2, 1] : [0, 1, 2];
        for (const q of corners) {
          const v = p.idx[t + q] * 3;
          pos.push(mirror ? -p.pos[v] : p.pos[v], p.pos[v + 1] + dy, p.pos[v + 2] + dz);
          if (p.nor) nor.push(mirror ? -p.nor[v] : p.nor[v], p.nor[v + 1], p.nor[v + 2]);
          if (p.col) col.push(p.col[v], p.col[v + 1], p.col[v + 2]);
        }
        idx.push(base, base + 1, base + 2);
      }
    }
    p.pos = Float32Array.from(pos); if (p.nor) p.nor = Float32Array.from(nor); if (p.col) p.col = Float32Array.from(col); p.idx = Uint32Array.from(idx);
  }
  let tyres = 0;
  if (!parts.some((p) => p.name === "tyre") && fittedTyres) {
    const made = fittedTyres(discs);
    if (made) { parts.push(made); tyres = discs.length; }
  }
  return { discs: 4, best, triangles: counts, tyres, done: true };
}
//: Stray shards taken out (in place): in the parts named ``names``, every island (triangles joined
//: by shared corners, welded at half a millimetre) of at most ``most`` triangles that reaches
//: ``min_m`` or more corner to corner -- a lone flat triangle stuck out past a mirror or hanging
//: under a sill, left over from the source's own clean-up. (One triangle, not two: a lone quad is
//: as often a grille slat. Even so, only for a car that asks: the Frontier's lower grille slats
//: are lone triangles.) Returns how many triangles went, by part.
export function dropStrays(parts, { names = ["trim", "metal", "interior"], most = 1, min_m = 0.1 } = {}) {
  const gone = {};
  for (const p of parts) {
    if (!names.includes(p.name)) continue;
    const n = p.pos.length / 3, weld = new Int32Array(n), seen = new Map();
    for (let i = 0; i < n; i += 1) {
      const k = `${Math.round(p.pos[i * 3] * 2000)},${Math.round(p.pos[i * 3 + 1] * 2000)},${Math.round(p.pos[i * 3 + 2] * 2000)}`;
      if (!seen.has(k)) seen.set(k, i);
      weld[i] = seen.get(k);
    }
    const up = Int32Array.from({ length: n }, (_, i) => i);
    const root = (x) => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; };
    const T = p.idx.length / 3;
    for (let t = 0; t < T; t += 1) {
      const a = root(weld[p.idx[t * 3]]);
      for (let k = 1; k < 3; k += 1) { const b = root(weld[p.idx[t * 3 + k]]); if (a !== b) up[b] = a; }
    }
    const islands = new Map();
    for (let t = 0; t < T; t += 1) { const r = root(weld[p.idx[t * 3]]); if (!islands.has(r)) islands.set(r, []); islands.get(r).push(t); }
    const keep = new Uint8Array(T).fill(1);
    let dropped = 0;
    for (const tris of islands.values()) {
      if (tris.length > most) continue;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const t of tris) for (let k = 0; k < 3; k += 1) { const v = p.idx[t * 3 + k] * 3; for (let a = 0; a < 3; a += 1) { lo[a] = Math.min(lo[a], p.pos[v + a]); hi[a] = Math.max(hi[a], p.pos[v + a]); } }
      if (Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) < min_m) continue;
      for (const t of tris) keep[t] = 0;
      dropped += tris.length;
    }
    if (!dropped) continue;
    Object.assign(p, keepFaces(p, keep));
    gone[p.name] = dropped;
  }
  return gone;
}
//: A van's back doors put in their opening (in place), for a car that asks (``back_doors: "shut"``).
//: The Movano was sold with them open, and scripts/blender_city_cars.py turned them shut about a
//: line of its own reckoning: they stood 23 cm behind the van, a gap all round, "hovering slightly
//: behind the body" (the owner, 2026-12-28). The doors are the paint's islands that lie wholly
//: behind the shell's back edge; what is on them (handles, badge, the trim along their foot) goes
//: with them. Each is brought forward till its outer edge is flush with the shell beside it, and
//: across till the two meet. Returns { ahead, across } in metres, or null where all is shut.
export function shutBackDoors(parts, { least_m = 0.03, seam_m = 0.004 } = {}) {
  const body = parts.find((p) => p.name === "body");
  if (!body) return null;
  const islandsOf = (p) => {
    const n = p.pos.length / 3, seen = new Map(), up = Int32Array.from({ length: n }, (_, i) => i);
    const root = (x) => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; };
    for (let i = 0; i < n; i += 1) {
      const k = [0, 1, 2].map((a) => Math.round(p.pos[i * 3 + a] * 1000)).join();
      if (seen.has(k)) up[root(i)] = root(seen.get(k)); else seen.set(k, i);
    }
    for (let k = 0; k < p.idx.length; k += 3) { up[root(p.idx[k + 1])] = root(p.idx[k]); up[root(p.idx[k + 2])] = root(p.idx[k]); }
    const out = new Map();
    for (let i = 0; i < n; i += 1) {
      const r = root(i);
      if (!out.has(r)) out.set(r, { part: p, ids: [], lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
      const g = out.get(r);
      g.ids.push(i);
      for (let a = 0; a < 3; a += 1) { const v = p.pos[i * 3 + a]; g.lo[a] = Math.min(g.lo[a], v); g.hi[a] = Math.max(g.hi[a], v); }
    }
    return [...out.values()];
  };
  const panels = islandsOf(body), half = Math.max(...panels.map((g) => g.hi[0])), back = Math.max(...panels.map((g) => g.hi[2]));
  // The shell: the panels as wide as the van at its back end. Its back edge: where they end.
  const shell = panels.filter((g) => g.hi[0] > half * 0.9 && g.lo[0] < -half * 0.9 && g.hi[2] > back - 0.6);
  if (!shell.length) return null;
  const edge = Math.max(...shell.map((g) => g.hi[2])), leaves = panels.filter((g) => g.lo[2] > edge && g.hi[1] - g.lo[1] > 1);
  let ahead = 0;
  const across = [];
  for (const side of [-1, 1]) {
    const leaf = leaves.filter((g) => Math.sign(g.lo[0] + g.hi[0]) === side);
    if (!leaf.length) continue;
    const lo = [0, 1, 2].map((a) => Math.min(...leaf.map((g) => g.lo[a]))), hi = [0, 1, 2].map((a) => Math.max(...leaf.map((g) => g.hi[a])));
    const outer = side < 0 ? -lo[0] : hi[0], inner = side < 0 ? hi[0] : lo[0];
    // How far each stands off, every 10 cm of its height: its outer edge's back against the shell's.
    const off = [];
    const reach = (list, y, x0, x1) => { let z = -Infinity; for (const g of list) for (const i of g.ids) { const x = body.pos[i * 3] * side; if (x >= x0 && x <= x1 && Math.abs(body.pos[i * 3 + 1] - y) < 0.06) z = Math.max(z, body.pos[i * 3 + 2]); } return z; };
    for (let y = lo[1] + 0.1; y < hi[1] - 0.05; y += 0.1) {
      const z0 = reach(leaf, y, outer - 0.06, outer), z1 = reach(shell, y, outer - 0.03, outer + 0.08);
      if (Number.isFinite(z0) && Number.isFinite(z1)) off.push(z0 - z1);
    }
    off.sort((a, b) => a - b);
    const dz = off.length ? off[off.length >> 1] : 0, dx = side * seam_m - inner;
    if (dz < least_m) continue;
    ahead = Math.max(ahead, dz); across.push(dx);
    // With each leaf what is on it: any part's islands behind the shell with their middle on the leaf's half (the lock
    // on the seam is on one) and no further out than the leaf.
    const on = parts.flatMap((p) => (p === body ? panels : islandsOf(p))).filter((g) => g.lo[2] > edge && (g.lo[0] + g.hi[0]) / 2 * side > 0 && (g.lo[0] + g.hi[0]) / 2 * side <= outer && g.lo[1] >= lo[1] - 0.12 && g.hi[1] <= hi[1] + 0.02);
    for (const g of on) for (const i of g.ids) { g.part.pos[i * 3] += dx; g.part.pos[i * 3 + 2] -= dz; }
  }
  return ahead ? { ahead: +ahead.toFixed(3), across: across.map((d) => +d.toFixed(3)) } : null;
}
//: Corners dragged down put back (in place): a vertex of the ``names`` parts lower by ``drop_m`` or
//: more than every corner it shares a triangle with, outside every wheel (``discs``, vehicles.mjs
//: wheelDiscs, their radius ``grow`` times over), goes to the middle of those corners. Blender's
//: collapse pulled the middle of the Sonata's inner door panels down past its sills, where each
//: showed as a dark spike under the door; put back, the panel is flat behind the door again.
//: Returns how many moved.
export function liftDropped(parts, discs, { names = ["trim", "interior"], drop_m = 0.1, grow = 1.15 } = {}) {
  const inWheel = (x, y, z) => discs.some((d) => Math.sign(x) === Math.sign(d.x0 + d.x1) && Math.hypot(y - d.cy, z - d.cz) <= d.radius * grow);
  let moved = 0;
  for (const p of parts) {
    if (!names.includes(p.name)) continue;
    const n = p.pos.length / 3, seen = new Map(), weld = new Int32Array(n);
    for (let i = 0; i < n; i += 1) {
      const k = `${Math.round(p.pos[i * 3] * 2000)},${Math.round(p.pos[i * 3 + 1] * 2000)},${Math.round(p.pos[i * 3 + 2] * 2000)}`;
      if (!seen.has(k)) seen.set(k, i);
      weld[i] = seen.get(k);
    }
    const ring = new Map();
    for (let t = 0; t < p.idx.length; t += 3) {
      for (let k = 0; k < 3; k += 1) {
        const a = weld[p.idx[t + k]];
        if (!ring.has(a)) ring.set(a, new Set());
        for (let q = 1; q < 3; q += 1) { const b = weld[p.idx[t + (k + q) % 3]]; if (b !== a) ring.get(a).add(b); }
      }
    }
    const to = new Map();
    for (const [a, near] of ring) {
      const y = p.pos[a * 3 + 1];
      if (near.size < 3 || inWheel(p.pos[a * 3], y, p.pos[a * 3 + 2])) continue;
      if (![...near].every((b) => p.pos[b * 3 + 1] - y >= drop_m)) continue;
      const mid = [0, 0, 0];
      for (const b of near) for (let c = 0; c < 3; c += 1) mid[c] += p.pos[b * 3 + c] / near.size;
      to.set(a, mid);
    }
    for (let i = 0; i < n; i += 1) { const m = to.get(weld[i]); if (m) { p.pos.set(m, i * 3); moved += 1; } }
  }
  return moved;
}
//: The arch liners made black plastic (in place): every grey triangle (its colour's channels within
//: ``grey`` of each other: the seats' tan is not) of the ``names`` parts whose middle is round a
//: wheel's arch -- on its side, ``x_m`` or more out from the middle of the car, within ``reach``
//: wheel radii of the axle -- takes ``colour`` at its corners. (The Sonata's liners came in its
//: grey cloth, joined to the cabin's tub: a pale hoop round each tyre.) Returns how many triangles
//: were painted.
export function blackenLiners(parts, discs, { names = ["interior"], x_m = 0.55, reach = 2, grey = 0.06, colour = [0.035, 0.035, 0.038] } = {}) {
  const near = (x, y, z) => Math.abs(x) >= x_m && discs.some((d) => Math.sign(x) === Math.sign(d.x0 + d.x1) && Math.hypot(y - d.cy, z - d.cz) <= d.radius * reach);
  let painted = 0;
  for (const p of parts) {
    if (!names.includes(p.name) || !p.col) continue;
    for (let t = 0; t < p.idx.length; t += 3) {
      const mid = [0, 1, 2].map((a) => (p.pos[p.idx[t] * 3 + a] + p.pos[p.idx[t + 1] * 3 + a] + p.pos[p.idx[t + 2] * 3 + a]) / 3);
      if (!near(...mid)) continue;
      const c = p.idx[t] * 3;
      if (Math.max(p.col[c], p.col[c + 1], p.col[c + 2]) - Math.min(p.col[c], p.col[c + 1], p.col[c + 2]) > grey) continue;
      for (let k = 0; k < 3; k += 1) p.col.set(colour, p.idx[t + k] * 3);
      painted += 1;
    }
  }
  return painted;
}
//: Parts joined into one (``name``).
export function joinParts(name, list, extra = {}) {
  const pos = [], nor = [], col = [], idx = [];
  for (const p of list) {
    const base = pos.length / 3;
    for (const v of p.pos) pos.push(v);
    for (let i = 0; i < p.pos.length / 3; i += 1) {
      nor.push(p.nor ? p.nor[i * 3] : 0, p.nor ? p.nor[i * 3 + 1] : 1, p.nor ? p.nor[i * 3 + 2] : 0);
      col.push(p.col ? p.col[i * 3] : 1, p.col ? p.col[i * 3 + 1] : 1, p.col ? p.col[i * 3 + 2] : 1);
    }
    for (const i of p.idx) idx.push(base + i);
  }
  return { name, ...extra, pos: Float32Array.from(pos), nor: Float32Array.from(nor), col: Float32Array.from(col), idx: Uint32Array.from(idx) };
}

//: ``part`` cut towards ``target`` triangles by ``simplifier`` (meshoptimizer's MeshoptSimplifier),
//: moving the surface no further than ``error`` (metres) if it can, up to ``most`` (metres) if it
//: must: the same places welded first (the colour kept apart: a seam between two colours stays a
//: seam), the colour weighed as an attribute, specks smaller than the error pruned.
export function simplifyPart(part, target, simplifier, { error = 0.01, most = 0.08, colourWeight = 0.6 } = {}) {
  if (part.idx.length / 3 <= target) return part;
  const key = new Map(), pos = [], col = [], remap = new Uint32Array(part.pos.length / 3);
  for (let i = 0; i < part.pos.length / 3; i += 1) {
    const c = part.col ? [part.col[i * 3], part.col[i * 3 + 1], part.col[i * 3 + 2]] : [1, 1, 1];
    const k = `${Math.round(part.pos[i * 3] * 2000)},${Math.round(part.pos[i * 3 + 1] * 2000)},${Math.round(part.pos[i * 3 + 2] * 2000)}|${c.map((v) => Math.round(v * 40)).join(",")}`;
    let j = key.get(k);
    if (j === undefined) { j = pos.length / 3; key.set(k, j); pos.push(part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]); col.push(...c); }
    remap[i] = j;
  }
  const I = Uint32Array.from(part.idx, (i) => remap[i]), P = Float32Array.from(pos), C = Float32Array.from(col);
  // (Colours in linear light: a dark trim's differences are small numbers; their square roots
  // weigh a black against a grey as the eye does.)
  const A = Float32Array.from(C, (v) => Math.sqrt(Math.max(0, v)));
  let idx = I, e = error;
  for (; e <= most + 1e-9; e *= 1.5) {
    [idx] = simplifier.simplifyWithAttributes(I, P, 3, A, 3, [colourWeight, colourWeight, colourWeight], null, Math.max(3, target * 3), e, ["ErrorAbsolute", "Prune"]);
    if (idx.length <= target * 3 * 1.1) break;
  }
  // (Still well over -- a part of a thousand pieces each a colour, the GLK's rims -- the colours'
  // seams may be crossed.)
  if (idx.length > target * 3 * 1.25) [idx] = simplifier.simplifyWithAttributes(I, P, 3, A, 3, [colourWeight, colourWeight, colourWeight], null, Math.max(3, target * 3), most, ["ErrorAbsolute", "Prune", "Permissive"]);
  const used = new Map(), out = { ...part, pos: [], nor: null, col: [], idx: new Uint32Array(idx.length) };
  for (let k = 0; k < idx.length; k += 1) {
    const i = idx[k];
    let j = used.get(i);
    if (j === undefined) { j = out.pos.length / 3; used.set(i, j); out.pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); out.col.push(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]); }
    out.idx[k] = j;
  }
  out.pos = Float32Array.from(out.pos); out.col = Float32Array.from(out.col);
  out.error_m = Math.min(e, most);
  return out;
}

//: The far level as one closed shell (meshoptimizer's remesher, ``Shell``: the car's outside at
//: ``resolution`` cells along its longest side), cut to ``target`` triangles. A shell of 1,600
//: triangles cut from the car's own pieces -- hundreds of open sheets, its wheels' spokes and
//: bolts -- tore into shards and star-shaped wheels (2026-12-03); a shell has no edges to tear
//: along. Before it is cut, each of the fine shell's vertices is given what is seen there from
//: outside (the first of the car's own surfaces a ray meets coming in along its normal: which part,
//: and its colour), each triangle the part most of its corners are, and the vertices split where
//: two parts meet -- so the simplifier keeps those seams as seams (a window's edge, a bumper's
//: line) and lets go of everything else first.
//: ``parts``: the full level's (seen from outside: visibleFaces); ``into``: the part each source
//: part is drawn as at this level (null: left out). Returns the level's parts.
export function shellLevel(parts, simplifier, { resolution = 160, target = 1600, into = {} } = {}) {
  const src = parts.filter((p) => into[p.name] !== null && p.idx.length);
  const joined = joinParts("shell", src);
  const soup = simplifier.remesh(joined.idx, joined.pos, 3, resolution, SHELL_RULES.flags);
  // Welded (the remesher's triangles share their corners by value).
  const key = new Map(), pos = [], idx = new Uint32Array(soup.length / 3);
  for (let i = 0; i < soup.length / 3; i += 1) {
    const k = `${Math.round(soup[i * 3] * 1e5)},${Math.round(soup[i * 3 + 1] * 1e5)},${Math.round(soup[i * 3 + 2] * 1e5)}`;
    let j = key.get(k);
    if (j === undefined) { j = pos.length / 3; key.set(k, j); pos.push(soup[i * 3], soup[i * 3 + 1], soup[i * 3 + 2]); }
    idx[i] = j;
  }
  const P = Float32Array.from(pos), nv = P.length / 3, nt = idx.length / 3;
  // The fine shell's vertex normals (area-weighted).
  const N = new Float32Array(nv * 3);
  for (let t = 0; t < nt; t += 1) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const n = cross(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2], P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]);
    for (const v of [a, b, c]) { N[v] += n[0]; N[v + 1] += n[1]; N[v + 2] += n[2]; }
  }
  // What each vertex is (the number of the part it is drawn in, -1: nothing found) and its colour.
  const drawn = [...new Set(src.map((p) => into[p.name] ?? p.name))];
  const tree = treeOf(src, { glass: true }), owner = [];
  for (const [k, p] of src.entries()) for (let t = 0; t < p.idx.length; t += 3) owner.push([k, t]);
  const label = new Int32Array(nv).fill(-1), colour = new Float32Array(nv * 3).fill(1);
  for (let v = 0; v < nv; v += 1) {
    const l = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]) || 1, nx = N[v * 3] / l, ny = N[v * 3 + 1] / l, nz = N[v * 3 + 2] / l;
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    let d = nearestHit(tree, x + nx * 0.06, y + ny * 0.06, z + nz * 0.06, -nx, -ny, -nz, 0.3), hit = nearestHit.hit;
    if (!(d < 0.3 && hit >= 0)) { d = nearestHit(tree, x, y, z, nx, ny, nz, 0.2); hit = nearestHit.hit; }
    if (hit < 0) continue;
    const [k, ft] = owner[hit], from = src[k];
    label[v] = drawn.indexOf(into[from.name] ?? from.name);
    if (from.col) for (let q = 0; q < 3; q += 1) colour[v * 3 + q] = (from.col[from.idx[ft] * 3 + q] + from.col[from.idx[ft + 1] * 3 + q] + from.col[from.idx[ft + 2] * 3 + q]) / 3;
  }
  // (A vertex nothing was found for: its neighbours' part, a few passes.)
  for (let pass = 0; pass < 4; pass += 1) {
    for (let t = 0; t < nt; t += 1) for (let q = 0; q < 3; q += 1) {
      const v = idx[t * 3 + q];
      if (label[v] >= 0) continue;
      const o = [idx[t * 3 + (q + 1) % 3], idx[t * 3 + (q + 2) % 3]].find((u) => label[u] >= 0);
      if (o !== undefined) { label[v] = label[o]; colour.set(colour.subarray(o * 3, o * 3 + 3), v * 3); }
    }
  }
  const body = Math.max(0, drawn.indexOf("body"));
  // Specks and thin lines of one part among another's (a badge, a seal round a window a voxel or
  // two wide) are the part round them: each pass every vertex takes the part most common among
  // itself (counted twice) and its neighbours. (Every seam is triangles the simplifier must keep:
  // at 1,600 triangles there is no room for a window's rubber.)
  const nbr = Array.from({ length: nv }, () => []);
  for (let t = 0; t < nt; t += 1) for (let q = 0; q < 3; q += 1) nbr[idx[t * 3 + q]].push(idx[t * 3 + (q + 1) % 3], idx[t * 3 + (q + 2) % 3]);
  for (let pass = 0; pass < SHELL_RULES.speck_passes; pass += 1) {
    const next = Int32Array.from(label);
    for (let v = 0; v < nv; v += 1) {
      const count = new Map([[label[v], 2]]);
      for (const u of nbr[v]) count.set(label[u], (count.get(label[u]) || 0) + 1);
      const same = count.get(label[v]);
      const [best, n] = [...count.entries()].sort((x, y) => y[1] - x[1])[0];
      if (best >= 0 && n > same) {
        next[v] = best;
        const u = nbr[v].find((w) => label[w] === best);
        colour.set(colour.subarray(u * 3, u * 3 + 3), v * 3);
      }
    }
    label.set(next);
  }
  // The shell cut to its budget with nothing held: its outline is the car's, and nothing tears.
  // (Holding the windows' outlines as seams cost the wheels: at 1,600 triangles they went to
  // spikes, 2026-12-03.)
  let cut = idx, e = SHELL_RULES.error_m[0];
  for (; e <= SHELL_RULES.error_m[1]; e *= 1.25) {
    [cut] = simplifier.simplify(idx, P, 3, target * 3, e, ["ErrorAbsolute", "Prune"]);
    if (cut.length <= target * 3 * 1.03) break;
  }
  // What the fine shell is near a point: its vertices within ``r`` (nearer ones counting more),
  // widening until some are found.
  const glass = drawn.indexOf("glass"), isGlass = (l) => glass >= 0 && l === glass;
  const cell = SHELL_RULES.blend_m, grid = new Map(), at = (x) => Math.floor(x / cell);
  for (let v = 0; v < nv; v += 1) {
    const k = `${at(P[v * 3])},${at(P[v * 3 + 1])},${at(P[v * 3 + 2])}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(v);
  }
  const around = (x, y, z, each) => {
    for (let reach = 1; reach <= 4; reach += 1) {
      let found = 0;
      const r = cell * reach;
      for (let a = -reach; a <= reach; a += 1) for (let b = -reach; b <= reach; b += 1) for (let c = -reach; c <= reach; c += 1) {
        for (const v of grid.get(`${at(x) + a},${at(y) + b},${at(z) + c}`) || []) {
          const d = Math.hypot(P[v * 3] - x, P[v * 3 + 1] - y, P[v * 3 + 2] - z);
          if (d <= r) { each(v, 1 - d / r); found += 1; }
        }
      }
      if (found) return;
    }
  };
  // Each triangle glass or not: what most of seven points of it are on the fine shell.
  const B = [[1 / 3, 1 / 3, 1 / 3], [0.7, 0.15, 0.15], [0.15, 0.7, 0.15], [0.15, 0.15, 0.7], [0.45, 0.45, 0.1], [0.1, 0.45, 0.45], [0.45, 0.1, 0.45]];
  const glassTri = new Uint8Array(cut.length / 3);
  for (let t = 0; t < cut.length; t += 3) {
    let gw = 0, ow = 0;
    for (const [wa, wb, wc] of B) {
      const p = [0, 1, 2].map((q) => P[cut[t] * 3 + q] * wa + P[cut[t + 1] * 3 + q] * wb + P[cut[t + 2] * 3 + q] * wc);
      around(p[0], p[1], p[2], (v, w) => { if (isGlass(label[v])) gw += w; else ow += w; });
    }
    glassTri[t / 3] = gw > ow ? 1 : 0;
  }
  // Each vertex of an opaque triangle: what the fine shell round it is, glass aside -- the share
  // of it that is paint, and the colour of the rest (the black trim's, the tyres' rubber, a rim's
  // metal). The glass's triangles their own vertices, the glass's colour, unpainted: a window's
  // edge is an edge, the paint and a grille's black meet across a triangle (as they blur at the
  // distance this level is drawn at).
  let gr = 0, gg = 0, gb = 0, gn = 0;
  for (let v = 0; v < nv; v += 1) if (isGlass(label[v])) { gr += colour[v * 3]; gg += colour[v * 3 + 1]; gb += colour[v * 3 + 2]; gn += 1; }
  const glassColour = gn ? [gr / gn, gg / gn, gb / gn].map((c) => Math.min(0.12, c)) : [0.05, 0.06, 0.07];
  const used = new Map(), vpos = [], col = [], paint = [], out = new Uint32Array(cut.length);
  for (let k = 0; k < cut.length; k += 1) {
    const i = cut[k], g = glassTri[Math.floor(k / 3)];
    const key = g ? -1 - k : i;
    let j = used.get(key);
    if (j === undefined) {
      j = vpos.length / 3; used.set(key, j);
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      vpos.push(x, y, z);
      if (g) { paint.push(0); col.push(...glassColour); }
      else {
        let wp = 0, wr = 0, r = 0, gg2 = 0, b = 0;
        around(x, y, z, (v, w) => {
          const l = label[v] < 0 ? body : label[v];
          if (isGlass(l)) return;
          if (l === body) wp += w;
          else { wr += w; r += colour[v * 3] * w; gg2 += colour[v * 3 + 1] * w; b += colour[v * 3 + 2] * w; }
        });
        if (wp + wr === 0) wp = 1;
        paint.push(wp / (wp + wr));
        col.push(wr > 0 ? r / wr : 1, wr > 0 ? gg2 / wr : 1, wr > 0 ? b / wr : 1);
      }
    }
    out[k] = j;
  }
  let painted = 0;
  for (const s of paint) painted += s;
  shellLevel.last = { fine: nt, cut: cut.length / 3, error_m: +Math.min(e, SHELL_RULES.error_m[1]).toFixed(4), glass: glassTri.reduce((a, b) => a + b, 0), paint_share: +(painted / paint.length).toFixed(3) };
  return [{ name: "body", occluder: true, pos: Float32Array.from(vpos), nor: null, col: Float32Array.from(col), idx: out, extra: { _paint: [Float32Array.from(paint), 1] } }];
}
