// The finished ground of a square, counted, one export beside another (docs/199-street-grades.md). No browser and no Unreal:
//
//   node tools/unreal/export_tiles.mjs --out <dir> --only "-6:0" --no-store --ground-only --ground-shapes <dir>/shapes [--street-grades]
//   node tools/dev/street_grades/ground.mjs <dir> [<dir> ...] --tiles="-6:0,-6:-2" [--places]
//
// On a grid of 10 cm, in the page's own heights (Unreal's import lifts and lowers some surfaces by up to 2.5 cm: check_layers.mjs):
//   bare_over    m2 where the bare terrain shows over the street or its walk; margin: the least it lies under them, and the hundredth part of places
//   slits        m of 10 cm places with nothing laid between two that are, the terrain or nothing seen through them
//   steps        places 10 cm apart, road beside road or walk beside walk, more than 3 cm and more than the hill there apart
//   together     m2 where two surfaces of the road, or two of the walk, lie less than 5 mm apart
//   kerb_cm      how high the walk stands over the gutter, along every corner's two kerbs: the middle one, and 5 and 95 of a hundred
//   squares      how the squares lie by the kerb: degrees off it (95 of a hundred), and how long one is along the hill (m, the middle one, 5 and 95)
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readTile } from "../../unreal/recut_squares.mjs";

const args = process.argv.slice(2), opt = (n) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3), dirs = args.filter((a) => !a.startsWith("--"));
const M = 250, S = 0.1, N = M / S, { abs, min, max, floor, ceil, hypot, round, PI } = Math;
const ROAD = /^(road|road_fill|crossing|busway|bike)$/, WALK = /^(walk|walk_narrow|tactile_warning)$/, OTHER = /^(parking_lot|front_walk|plaza|neutral_ground|inferred:)/, KERB = /^kerb/, BARE = /^terrain$/;
const pick = (l, f) => (l.length ? [...l].sort((a, b) => a - b)[min(l.length - 1, floor(l.length * f))] : NaN), cm = (v) => +(v * 100).toFixed(1);

function shapes(dir, key) {
  const raw = gunzipSync(readFileSync(`${dir}/shapes/ground_${key.replace(":", "_")}.bin.gz`)), nl = raw.indexOf(10), head = JSON.parse(raw.subarray(0, nl)), body = raw.buffer.slice(raw.byteOffset + nl + 1, raw.byteOffset + raw.length), I = new Int32Array(body);
  let at = 0; return head.parts.map((p) => { const t = I.subarray(at, at += p.triangles * 9); return { surface: p.surface, t }; });
}
//: The top of what ``which`` names, on the grid; ``under``: the next face below it, of any of them.
function top(parts, which) {
  const y = new Float32Array(N * N).fill(-1e9), under = new Float32Array(N * N).fill(-1e9);
  for (const { surface, t } of parts) if (which.test(surface)) for (let k = 0; k < t.length; k += 9) {
    const ax = t[k] / 100 - 0.5, az = t[k + 2] / 100 - 0.5, bx = t[k + 3] / 100 - 0.5, bz = t[k + 5] / 100 - 0.5, cx = t[k + 6] / 100 - 0.5, cz = t[k + 8] / 100 - 0.5, d = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (abs(d) < 1e-4) continue;
    for (let j = max(0, ceil(min(az, bz, cz))); j <= min(N - 1, floor(max(az, bz, cz))); j += 1) for (let i = max(0, ceil(min(ax, bx, cx))); i <= min(N - 1, floor(max(ax, bx, cx))); i += 1) {
      const u = ((i - ax) * (cz - az) - (j - az) * (cx - ax)) / d, w = ((bx - ax) * (j - az) - (bz - az) * (i - ax)) / d;
      if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
      const h = (t[k + 1] + (t[k + 4] - t[k + 1]) * u + (t[k + 7] - t[k + 1]) * w) / 1000, g = j * N + i;
      if (h > y[g]) { if (y[g] > -1e8 && h - y[g] > 2e-4) under[g] = y[g]; y[g] = h; } else if (h < y[g] - 2e-4 && h > under[g]) under[g] = h;
    }
  }
  return { y, under };
}
function count(dir, key) {
  const parts = shapes(dir, key), [ix, iz] = key.split(":").map(Number), road = top(parts, ROAD), walk = top(parts, WALK), kerb = top(parts, KERB), bare = top(parts, BARE), other = top(parts, OTHER), out = {}, places = {}, said = (name, i, j, v) => { (places[name] ||= []).push([+(ix * M + (i + 0.5) * S).toFixed(1), +(iz * M + (j + 0.5) * S).toFixed(1), cm(v)]); };
  const has = (v) => v > -1e8, laid = new Float32Array(N * N), margin = [];
  let over = 0, slit = 0, near = 0, step = 0, most = 0;
  for (let g = 0; g < N * N; g += 1) {
    laid[g] = max(road.y[g], walk.y[g], kerb.y[g]); const i = g % N, j = (g - i) / N;
    if (has(laid[g]) && has(bare.y[g])) { const m = laid[g] - bare.y[g]; margin.push(m); if (m < 0 && other.y[g] < bare.y[g]) { over += 1; said("bare_over", i, j, -m); } }
    for (const s of [road, walk]) if (has(s.under[g]) && s.y[g] >= laid[g] && s.y[g] - s.under[g] < 0.005) near += 1;
  }
  for (let j = 2; j < N - 2; j += 1) for (let i = 2; i < N - 2; i += 1) {
    const g = j * N + i;
    if (!has(laid[g])) { if ((has(laid[g - 1]) && has(laid[g + 1])) || (has(laid[g - N]) && has(laid[g + N]))) { slit += 1; said("slits", i, j, 0); } continue; }
    for (const d of [1, N]) for (const s of [road, walk]) if (s.y[g] === laid[g] && has(s.y[g + d]) && s.y[g + d] === laid[g + d]) {
      const rise = s.y[g + d] - s.y[g], before = has(s.y[g - d]) ? s.y[g] - s.y[g - d] : 0, after = has(s.y[g + 2 * d] ?? -1e9) ? s.y[g + 2 * d] - s.y[g + d] : 0;
      if (abs(rise - (before + after) / 2) > 0.03) { step += 1; most = max(most, abs(rise)); said("steps", i, j, rise); }
    }
  }
  Object.assign(out, { street_m2: round(laid.reduce((n, v) => n + (has(v) ? 1 : 0), 0) * S * S), bare_over_m2: +(over * S * S).toFixed(2), margin_cm: [cm(margin.length ? margin.reduce((a, b) => min(a, b), 1e9) : NaN), cm(pick(margin, 0.01))], slits_m: +(slit * S).toFixed(1), steps: step, step_most_cm: cm(most), together_m2: +(near * S * S).toFixed(1) });
  // The kerbs of its corners, as drawn.
  const C = JSON.parse(gunzipSync(readFileSync(`${dir}/shapes/corners.json.gz`))), high = [], kerbs = [], read = (s, x, z) => { const i = floor((x - ix * M) / S), j = floor((z - iz * M) / S); return i < 0 || j < 0 || i >= N || j >= N ? -1e9 : s.y[j * N + i]; };
  for (const c of C.corners) for (const line of [c.kerbA, c.kerbB]) for (const q of line || []) {
    if (!q || floor(q[0] / M) !== ix || floor(q[1] / M) !== iz) continue;
    kerbs.push(q); let best = null;
    for (const side of [1, -1]) { const w = read(walk, q[0] + q[2] * side * 0.35, q[1] + q[3] * side * 0.35), r = read(road, q[0] - q[2] * side * 0.25, q[1] - q[3] * side * 0.25); if (has(w) && has(r)) best = w - r; }
    if (best !== null) high.push(best);
  }
  out.corners = C.corners.filter((c) => floor(c.x / M) === ix && floor(c.z / M) === iz).length;
  out.kerb_cm = [0.5, 0.05, 0.95].map((f) => cm(pick(high, f))); out.kerb_low = high.filter((v) => v < 0.05).length; out.kerb_points = high.length;
  // The squares: how the picture lies on the walk's triangles, read from the tile itself.
  // (Only with --ground-only's own files; the ground's shapes are written a while before them.)
  const made = existsSync(`${dir}/manifest.json`) && JSON.parse(readFileSync(`${dir}/manifest.json`)).tiles.find((t) => t.ix === ix && t.iz === iz), file = made && `${dir}/${made.file}`;
  if (file && existsSync(file)) {
    const { doc, data } = readTile(file), off = [], long = []; let thin = 0, all = 0;
    const cells = new Map(); for (const q of kerbs) { const k = `${floor(q[0] / 4)},${floor(q[1] / 4)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(q); }
    for (const mesh of doc.meshes) for (const p of mesh.primitives) {
      const surface = String(p.extras?.surface || mesh.extras?.surface || mesh.name || doc.materials[p.material]?.name || "").split(/[@|]/)[0];
      if (surface !== "walk" || p.attributes.TEXCOORD_0 === undefined) continue;
      const P = data[p.attributes.POSITION], U = data[p.attributes.TEXCOORD_0], I = p.indices === undefined ? null : data[p.indices], n = I ? I.length : P.length / 3;
      for (let t = 0; t + 2 < n; t += 3) {
        const v = [0, 1, 2].map((k) => (I ? I[t + k] : t + k)), [a, b, c] = v.map((k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]), [ua, ub, uc] = v.map((k) => [U[k * 2], U[k * 2 + 1]]);
        const x1 = b[0] - a[0], z1 = b[2] - a[2], x2 = c[0] - a[0], z2 = c[2] - a[2], d = x1 * z2 - x2 * z1; if (abs(d) < 1e-6) continue;
        const area = abs(d) / 2, side = max(hypot(x1, z1), hypot(x2, z2), hypot(x1 - x2, z1 - z2)); all += 1; if (2 * area / side < 0.01) thin += 1; if (area < 0.02) continue;
        const X = (a[0] + b[0] + c[0]) / 3, Z = (a[2] + b[2] + c[2]) / 3; let k = null, dist = 9;
        for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const q of cells.get(`${floor(X / 4) + i},${floor(Z / 4) + j}`) || []) { const e = hypot(q[0] - X, q[1] - Z); if (e < dist && e < 2.5) { dist = e; k = q; } }
        const grad = (m) => [((ub[m] - ua[m]) * z2 - (uc[m] - ua[m]) * z1) / d, ((uc[m] - ua[m]) * x1 - (ub[m] - ua[m]) * x2) / d], [gu, gv] = [grad(0), grad(1)], lu = hypot(...gu), lv = hypot(...gv); if (!(lu > 0.1 && lv > 0.1)) continue;
        if (k) { const w = abs(Math.atan2(gv[1], gv[0]) - Math.atan2(k[3], k[2])) % (PI / 2); off.push(min(w, PI / 2 - w) * 180 / PI); }
        // (One square along u, as long as it is on the slope.)
        const e1 = b.map((q, i) => q - a[i]), e2 = c.map((q, i) => q - a[i]), s = 1 / (lu * lu), wx = gu[0] * s, wz = gu[1] * s, A = (wx * z2 - x2 * wz) / d, B = (x1 * wz - wx * z1) / d; long.push(hypot(...e1.map((q, i) => q * A + e2[i] * B)));
      }
    }
    Object.assign(out, { square_off_deg: [0.5, 0.95].map((f) => +pick(off, f).toFixed(1)), square_long_m: [0.5, 0.05, 0.95].map((f) => +pick(long, f).toFixed(3)), walk_triangles: all, thinner_than_1cm: thin });
  }
  return { out, places };
}
for (const key of (opt("tiles") || "-6:0").split(",")) {
  const got = dirs.map((d) => count(d, key));
  console.log(`\n${key}`.padEnd(24), dirs.map((d) => d.split("/").at(-1).padEnd(30)).join(""));
  for (const name of Object.keys(got[0].out)) console.log(name.padEnd(23), got.map((g) => String(g.out[name]).padEnd(30)).join(""));
  if (args.includes("--places")) got.forEach((g, i) => { for (const [name, l] of Object.entries(g.places)) { const far = []; for (const p of l.sort((a, b) => abs(b[2]) - abs(a[2]))) { if (far.length >= 12) break; if (far.every((q) => hypot(q[0] - p[0], q[1] - p[1]) > 3)) far.push(p); } console.log(dirs[i].split("/").at(-1), name, JSON.stringify(far)); } });
}
