// What crashes and bullets have left on one car's body, to be drawn as it happened (the owner, 1 January 2027: "real damage and
// collision from crashes ... realistic car crash crinkling paint scratches and even bullet holes").
//
// crash.mjs keeps how badly each end and side is in, for the books: its condition, what it costs, how it drives. This keeps the
// marks themselves, each where it was hit, in the direction it was hit and as deep, in the same record (``damage.marks``), and
// makes of them the field that bends the body: how far each place of it has gone, on a small lattice round the car. Every part of
// the body but its wheels is bent by the one field, by where it stands, so nothing comes apart at a seam.
//
// The method -- an obstacle pushed into a lattice round the car, the metal beside it dragged along, the sheet folding where the
// field shortens it, the cabin and the wheels holding -- is that of Open Road's Deformer (github.com/daranjacquet/open-road, MIT,
// (c) 2026 Open Road contributors: its licence goes with the helper, tools/unreal/bundle_helper.mjs SOURCES), written anew here: worked out from the marks each
// time and never kept, so a car bends the same after a restart.
//
// Pure. The car's frame is its model's: x to its right, y up from the road, z to its rear, metres, from the middle of its box.
// Drawn by tools/unreal/car_damage.hlsl. tests/city_car_dents.test.mjs.

//: A mark is a short list of numbers, its kind first:
//:   ["d", x, y, z, nx, ny, nz, depth, half, lo, hi]   pushed in at (x, y, z) towards (nx, ny, nz) by ``depth``, by something
//:                                                     ``half`` to each side wide (0: a wall, as wide as you like), from ``lo`` to ``hi`` high
//:   ["s", ax, ay, az, bx, by, bz, half, deep]         scraped from a to b, ``half`` to each side; ``deep`` 0 paint .. 1 to the metal
//:   ["h", x, y, z, nx, ny, nz]                        shot through there, going that way
export const DENTS = Object.freeze({
  //: The lattice: across, up, along.
  nx: 12, ny: 8, nz: 24, margin: 0.06,
  //: So many marks of each kind at the most: past that two that lie together are made one.
  most: { d: 12, s: 10, h: 24 },
  //: The deepest one end goes (m, and as a share of the length: crash.mjs CRASH.crush_m, crush_share), a side, the roof.
  end_m: 0.95, end_share: 0.2, side_m: 0.32, top_m: 0.22,
  //: How far the metal behind what is pushed in gives with it (m, and for each metre of depth), and beside it.
  reach_m: 0.22, reach: 1.9, beside_m: 0.1, beside: 0.4, above_m: 0.16,
  //: A second blow in the same place adds this share of the smaller of the two (crash.mjs impactOn).
  again: 0.35,
  //: Room left between the bodywork and a tyre (m).
  clear_m: 0.03,
});
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mm = (x) => Math.round(x * 1000) / 1000;
const num = (x, a, b) => (Number.isFinite(+x) ? clamp(+x, a, b) : 0);

//: Where each body's wheels are: [z of the front pair, z of the rear, radius], metres (the models' own hubs, tools/unreal/car_wheels.mjs),
//: and how far out its doors are (a model's width is over its mirrors).
export const WHEELS = Object.freeze({
  bus: [-3.612, 2.702, 0.468, 1.2], civic: [-1.351, 1.34, 0.348, 0.9], cuore: [-1.224, 1.381, 0.292, 0.78], e450: [-2.625, 1.368, 0.375, 1.265], frontier: [-1.75, 1.321, 0.416, 1], glk: [-1.453, 1.314, 0.369, 0.935],
  jeep: [-1.308, 1.343, 0.364, 0.863], porsche: [-1.22, 1.162, 0.328, 0.9], promaster: [-2.182, 1.895, 0.359, 1.04], sonata: [-1.48, 1.338, 0.3, 0.9], truck: [-2.767, 1.789, 0.351, 1],
});
export const wheelsOf = (body, dims) => WHEELS[body] || [-dims[2] * 0.3, dims[2] * 0.3, 0.34, dims[0] / 2 - 0.08];

//: The same mark with nothing in it that could not be (a mark comes from Unreal): null for none at all.
export function cleanMark(m, dims, body = null) {
  if (!Array.isArray(m)) return null;
  const [, h, l] = dims, X = wheelsOf(body, dims)[3], Z = l / 2, at = (i) => [mm(num(m[i], -X, X)), mm(num(m[i + 1], 0, h)), mm(num(m[i + 2], -Z, Z))];
  const way = (i) => { const v = [num(m[i], -1, 1), num(m[i + 1], -1, 1), num(m[i + 2], -1, 1)], n = Math.hypot(...v); return n > 0.1 ? v.map((q) => mm(q / n)) : null; };
  if (m[0] === "d") { const n = way(4), depth = num(m[7], 0, deepest(n || [0, 0, 1], dims)); return n && depth >= 0.004 ? ["d", ...at(1), ...n, mm(depth), mm(num(m[8], 0, 6)), mm(num(m[9], 0, h)), mm(num(m[10] ?? h, 0, 9))] : null; }
  if (m[0] === "s") { const a = at(1), b = at(4); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.02 ? ["s", ...a, ...b, mm(num(m[7], 0.01, 0.3)), mm(num(m[8], 0, 1))] : null; }
  if (m[0] === "h") { const n = way(4); return n ? ["h", ...at(1), ...n] : null; }
  return null;
}
//: How far in a blow going ``n`` can push this car.
export const deepest = (n, dims) => (Math.abs(n[1]) > 0.7 ? DENTS.top_m : Math.abs(n[2]) >= Math.abs(n[0]) ? Math.min(DENTS.end_m, DENTS.end_share * dims[2]) : DENTS.side_m);

const apart = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2], a[3] - b[3]);
//: Two of a kind made one, where there are too many.
function join(a, b, dims) {
  if (a[0] === "d") {
    const [p, q] = a[7] >= b[7] ? [a, b] : [b, a], out = [...p];
    out[7] = mm(Math.min(deepest(p.slice(4, 7), dims), p[7] + q[7] * DENTS.again)); out[8] = p[8] === 0 || q[8] === 0 ? 0 : mm(Math.max(p[8], q[8])); out[9] = Math.min(p[9], q[9]); out[10] = Math.max(p[10], q[10]);
    return out;
  }
  if (a[0] === "s") {
    // (The longest line between their four ends.)
    const ends = [a.slice(1, 4), a.slice(4, 7), b.slice(1, 4), b.slice(4, 7)]; let best = null, far = -1;
    for (let i = 0; i < 4; i += 1) for (let j = i + 1; j < 4; j += 1) { const d = Math.hypot(...ends[i].map((q, k) => q - ends[j][k])); if (d > far) { far = d; best = [ends[i], ends[j]]; } }
    return ["s", ...best[0], ...best[1], Math.max(a[7], b[7]), Math.max(a[8], b[8])];
  }
  return a;
}
const mostAlike = (a, b) => (a[0] !== "d" ? 1 : a[4] * b[4] + a[5] * b[5] + a[6] * b[6]);

//: The marks with ``more`` put to them: a blow where one was goes deeper there, and there are never more than DENTS.most.
export function addMarks(marks, more, dims, body = null) {
  const out = (marks || []).map((m) => [...m]);
  for (const raw of more || []) {
    const m = cleanMark(raw, dims, body); if (!m) continue;
    const near = m[0] === "d" ? out.findIndex((q) => q[0] === "d" && apart(q, m) < 0.25 && mostAlike(q, m) > 0.8) : -1;
    if (near >= 0) out[near] = join(out[near], m, dims); else out.push(m);
    const same = out.map((q, i) => [q, i]).filter(([q]) => q[0] === m[0]);
    if (same.length <= DENTS.most[m[0]]) continue;
    let best = null, d = Infinity;
    for (let i = 0; i < same.length; i += 1) for (let j = i + 1; j < same.length; j += 1) { const e = apart(same[i][0], same[j][0]) + (mostAlike(same[i][0], same[j][0]) > 0.5 ? 0 : 50); if (e < d) { d = e; best = [same[i][1], same[j][1]]; } }
    out[best[0]] = join(out[best[0]], out[best[1]], dims); out.splice(best[1], 1);
  }
  return out;
}

//: What the books' own word for a crash looks like as marks, for the ones nobody measured (two of the city's cars, far off):
//: ``where`` is crash.mjs impactOn's {zone, bias, at, level, wide}. ``face``: what it was: "wall", "post" or "car".
export function marksOf(where, dims, { speed = 0, height = 0.55, scraped = true, body = null } = {}) {
  const [, h, l] = dims, w = 2 * wheelsOf(body, dims)[3], zone = where?.zone || "front", end = zone === "front" || zone === "rear", sign = zone === "front" || zone === "left" ? -1 : 1;
  const level = Number.isFinite(where?.level) ? where.level : speed < 3.5 ? 0 : speed < 7 ? 0.08 + 0.2 * (speed - 3.5) / 3.5 : 0.3 + 0.7 * clamp((speed - 7) / 13, 0, 1);
  const bias = clamp(where?.bias || 0, -1, 1), at = clamp(where?.at || 0, -1, 1), wide = where?.wide ?? 1, n = end ? [0, 0, -sign] : [-sign, 0, 0];
  const p = end ? [bias * w * 0.4, Math.min(height, h * 0.45), sign * l / 2] : [sign * w / 2, Math.min(height, h * 0.45), at * l * 0.42];
  const across = end ? w : l, half = end ? (wide >= 0.95 && Math.abs(bias) < 0.25 ? 0 : Math.max(0.1, wide * across * 0.5)) : Math.max(0.15, Math.min(0.95, wide * across * 0.5)), out = [];
  const depth = level * deepest(n, dims); if (depth >= 0.008) out.push(["d", ...p, ...n, depth, half, 0.15, Math.min(h, height + 0.45)]);
  if (scraped) { const s = 0.18 + 0.5 * Math.max(level, 0.2), deep = clamp(0.35 + level, 0, 1); out.push(end ? ["s", p[0] - s, p[1], p[2], p[0] + s, p[1] + 0.02, p[2], 0.07, deep] : ["s", p[0], p[1], p[2] - s * 1.6, p[0], p[1] + 0.03, p[2] + s * 1.6, 0.07, deep]); }
  return out.map((m) => cleanMark(m, dims, body)).filter(Boolean);
}

//: The lattice's box: its low corner, and the steps between its places.
export function latticeOf(dims) {
  const { nx, ny, nz, margin: m } = DENTS, [w, h, l] = dims, lo = [-w / 2 - m, -m, -l / 2 - m];
  return { lo, step: [(w + 2 * m) / (nx - 1), (h + 2 * m) / (ny - 1), (l + 2 * m) / (nz - 1)], n: [nx, ny, nz] };
}

//: How far each place of the lattice has gone, and how much the sheet there is shortened: x, y, z (m), 0 .. 0.9, across first, then
//: up, then along. Null for a car nothing has been pushed into.
export function fieldOf(marks, dims, body = null) {
  const dents = (marks || []).filter((m) => m[0] === "d"); if (!dents.length) return null;
  const K = DENTS, h = dims[1], { lo, step, n: [NX, NY, NZ] } = latticeOf(dims), out = new Float32Array(NX * NY * NZ * 4), [zf, zr, r, skin] = wheelsOf(body, dims);
  const gauss = (past, s) => (past <= 0 ? 1 : Math.exp(-(past * past) / (s * s)));
  for (const [, px, py, pz, nx, ny, nz, depth, half, low, high] of dents) {
    const reach = K.reach_m + K.reach * depth, beside = K.beside_m + K.beside * depth, above = K.above_m + 0.5 * depth, across = [-nz, nx], al = Math.hypot(...across) || 1;
    for (let k = 0, o = 0; k < NZ; k += 1) for (let j = 0; j < NY; j += 1) for (let i = 0; i < NX; i += 1, o += 4) {
      const x = lo[0] + i * step[0], y = lo[1] + j * step[1], z = lo[2] + k * step[2], dx = x - px, dy = y - py, dz = z - pz;
      // Given way all along its reach, most in front: never so steep that the metal would lie in layers on itself, and always clear
      // of what came in.
      const s = Math.max(0, dx * nx + dy * ny + dz * nz), t = 1 - s / reach; if (t <= 0) continue;
      const push = depth * t * t * (1.5 - 0.5 * t);
      const u = Math.abs(dx * across[0] + dz * across[1]) / al;
      const g = Math.abs(ny) > 0.7 ? gauss(Math.hypot(dx, dz) - half, beside + 0.15) : (half > 0 ? gauss(u - half, beside) : 1) * (half > 0 || high < h ? gauss(Math.max(y - high, low - y), above) : 1);
      const go = push * g; if (go < 1e-4) continue;
      const was = out[o] * nx + out[o + 1] * ny + out[o + 2] * nz, to = was > 0 ? Math.max(was, go) + K.again * Math.min(was, go) : go, add = Math.min(to, deepest([nx, ny, nz], dims)) - Math.max(0, was);
      if (add > 0) { out[o] += nx * add; out[o + 1] += ny * add; out[o + 2] += nz * add; }
      // The bonnet and the boot fold up in front of what does not give.
      if (Math.abs(nz) > 0.6 && depth > 0.1) { const tall = clamp((y / h - 0.32) / 0.2, 0, 1), fold = Math.sin(Math.PI * clamp((1 - s / reach) * 1.1, 0, 1)) * depth * 0.3 * g * tall; out[o + 1] = Math.max(out[o + 1], fold); }
    }
  }
  // (Eased where the wings are held by the wheels and the bonnet beside them is not, and held again.)
  hold(out, dims, [zf, zr, r, skin]); ease(out, NX, NY, NZ); hold(out, dims, [zf, zr, r, skin]);
  shorten(out, step, NX, NY, NZ);
  return out;
}
//: The tyres and the people inside stay where they are: bodywork stops short of a wheel, and the cabin gives at its skin only.
function hold(F, dims, [zf, zr, r, skin]) {
  const K = DENTS, [, h, l] = dims, { lo, step, n: [NX, NY, NZ] } = latticeOf(dims), inner = skin - 0.26, over = 2 * r + 0.05;
  const cabin = { x: skin - 0.16, z0: Math.max(zf + r + 0.15, -l / 2 + 0.25), z1: Math.min(zr + 0.1, l / 2 - 0.3), y0: 0.25, y1: h - 0.14 };
  for (let k = 0, o = 0; k < NZ; k += 1) for (let j = 0; j < NY; j += 1) for (let i = 0; i < NX; i += 1, o += 4) {
    const x = lo[0] + i * step[0], y = lo[1] + j * step[1], z = lo[2] + k * step[2];
    if (Math.abs(x) > inner - step[0] * 0.5 && y < over + step[1] * 0.5) for (const at of [zf, zr]) {
      const front = at - r - K.clear_m, back = at + r + K.clear_m;
      if (z <= at - r * 0.5) F[o + 2] = Math.min(F[o + 2], Math.max(0, front - z));
      if (z >= at + r * 0.5) F[o + 2] = Math.max(F[o + 2], Math.min(0, back - z));
      if (Math.abs(z - at) < r + step[2] * 0.6) { F[o] = clamp(F[o], x > 0 ? -0.035 : -9, x > 0 ? 9 : 0.035); F[o + 1] = Math.max(F[o + 1], y > r ? -0.03 : 0); if (Math.abs(z - at) < r * 0.5) F[o + 2] *= 0.1; }
    }
    // Into the cabin: the nearest way to its skin, and no further than it stands off it.
    if (z + F[o + 2] > cabin.z0 && z <= cabin.z0) F[o + 2] = Math.min(F[o + 2], cabin.z0 - z + 0.05);
    if (z + F[o + 2] < cabin.z1 && z >= cabin.z1) F[o + 2] = Math.max(F[o + 2], cabin.z1 - z - 0.05);
    if (z > cabin.z0 && z < cabin.z1) {
      F[o + 2] *= 0.25;
      const deep = Math.min(cabin.x - Math.abs(x), y - cabin.y0, cabin.y1 - y); if (deep > 0) { const s = Math.exp(-deep * 9); F[o] *= s; F[o + 1] *= s; F[o + 2] *= s; }
    }
    // (Nothing under the road.)
    F[o + 1] = Math.max(F[o + 1], Math.min(0, 0.08 - y));
  }
}
function ease(F, NX, NY, NZ) {
  const was = Float32Array.from(F), by = [4, 4 * NX, 4 * NX * NY], n = [NX, NY, NZ];
  for (let k = 0, o = 0; k < NZ; k += 1) for (let j = 0; j < NY; j += 1) for (let i = 0; i < NX; i += 1, o += 4) for (let c = 0; c < 3; c += 1) {
    let sum = was[o + c] * 6, w = 6; for (let a = 0; a < 3; a += 1) { const q = [i, j, k][a]; if (q > 0) { sum += was[o - by[a] + c]; w += 1; } if (q < n[a] - 1) { sum += was[o + by[a] + c]; w += 1; } }
    F[o + c] = sum / w;
  }
}
//: How much the field shortens the sheet at each place, along the axis it does so most (Open Road's computeCompression).
function shorten(F, step, NX, NY, NZ) {
  const by = [4, 4 * NX, 4 * NX * NY], n = [NX, NY, NZ];
  for (let k = 0, o = 0; k < NZ; k += 1) for (let j = 0; j < NY; j += 1) for (let i = 0; i < NX; i += 1, o += 4) {
    let most = 0;
    for (let a = 0; a < 3; a += 1) {
      const q = [i, j, k][a], up = q < n[a] - 1 ? by[a] : 0, down = q > 0 ? by[a] : 0, d = (up + down) / by[a] * step[a]; let sq = 0;
      for (let c = 0; c < 3; c += 1) { const e = (c === a ? 1 : 0) + (F[o + up + c] - F[o - down + c]) / d; sq += e * e; }
      most = Math.max(most, 1 - Math.sqrt(sq));
    }
    F[o + 3] = Math.min(0.9, most);
  }
}
//: How far the body has gone at a place (the drawing's own reading of the lattice): [x, y, z, shortened].
export function bentAt(field, dims, x, y, z) {
  if (!field) return [0, 0, 0, 0];
  const { lo, step, n } = latticeOf(dims), g = [x, y, z].map((q, a) => clamp((q - lo[a]) / step[a], 0, n[a] - 1.0001)), i = g.map(Math.floor), f = g.map((q, a) => q - i[a]), out = [0, 0, 0, 0];
  for (let c = 0; c < 8; c += 1) {
    const s = [c & 1, (c >> 1) & 1, c >> 2], w = s.reduce((p, q, a) => p * (q ? f[a] : 1 - f[a]), 1); if (!w) continue;
    const o = 4 * (((i[2] + s[2]) * n[1] + i[1] + s[1]) * n[0] + i[0] + s[0]); for (let a = 0; a < 4; a += 1) out[a] += field[o + a] * w;
  }
  return out;
}

// ---- as the drawing reads it ------------------------------------------------------------------------
//: One car's part of the drawing's table: ROW.wide across and ROW.high down, four numbers each. The lattice's slices side by side
//: (each ``nx`` across and ``ny`` down), and under them one line: [half width, height, half length, how many marks], the panes
//: [windscreen, rear, left, right], [how scraped it is all over, 0, 0, 0], then two places for each scrape and hole.
export const ROW = Object.freeze({ wide: DENTS.nx * DENTS.nz, high: DENTS.ny + 1, head: 3 });
export function rowOf(damage, dims, body = null) {
  const marks = damage?.marks || [], out = new Float32Array(ROW.wide * ROW.high * 4), F = fieldOf(marks, dims, body), { nx, ny, nz } = DENTS;
  if (F) for (let k = 0, o = 0; k < nz; k += 1) for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1, o += 4) out.set(F.subarray(o, o + 4), (j * ROW.wide + k * nx + i) * 4);
  const line = ny * ROW.wide * 4, put = (i, ...v) => out.set(v, line + i * 4), shown = marks.filter((m) => m[0] !== "d");
  put(0, dims[0] / 2, dims[1], dims[2] / 2, shown.length); put(1, ...(damage?.glass || [0, 0, 0, 0])); put(2, damage?.scratch || 0, marks.reduce((m, q) => (q[0] === "d" ? Math.max(m, q[7]) : m), 0), 0, 0);   // (and its deepest dent: a slight one folds nothing)
  shown.forEach((m, i) => { const o = ROW.head + 2 * i; if (m[0] === "s") { put(o, m[1], m[2], m[3], 1 + m[8] * 0.5); put(o + 1, m[4], m[5], m[6], m[7]); } else { put(o, m[1], m[2], m[3], 0); put(o + 1, m[4], m[5], m[6], 0); } });
  return out;
}
//: The same as sixteen-bit halves, for the way to Unreal (base64, 20 kB a car, asked for when it is hit and when it comes into sight).
export function halfOf(floats) {
  const out = new Uint16Array(floats.length), f = new Float32Array(1), u = new Uint32Array(f.buffer);
  for (let i = 0; i < floats.length; i += 1) { f[0] = floats[i]; const b = u[0], s = (b >>> 16) & 0x8000, e = ((b >>> 23) & 255) - 112; out[i] = e <= 0 ? s : e >= 31 ? s | 0x7bff : s | (e << 10) | ((b >>> 13) & 1023); }
  return out;
}
