// The panes of a building told in triangles, and what stands behind each: a landmark's glass is a
// sheet in a frame, and Kerbside's glass is seen through (module 02 realGlass), so there has to be
// something there to see. ``panesOf`` finds each sheet, which way is out and how far it is to the
// first thing behind it; ``dressed`` puts a drape, a blind or a shade a hand's breadth inside, and
// a dark room beyond them -- shapes, never a picture of a room.
const CM = 100;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, at = (o, d, t) => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];

//: Everything solid, to be looked through from a point: ``ray(o, d, most)`` is how far to the first triangle, or ``most``.
export function looker(parts, cell = 1.5) {
  const grid = new Map(), tris = [];
  for (const P of parts) for (let i = 0; i + 8 < P.length; i += 9) {
    const n = tris.length; tris.push([P, i]);
    const lo = [0, 1, 2].map((a) => Math.floor(Math.min(P[i + a], P[i + 3 + a], P[i + 6 + a]) / cell)), hi = [0, 1, 2].map((a) => Math.floor(Math.max(P[i + a], P[i + 3 + a], P[i + 6 + a]) / cell));
    if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 60000) continue;
    for (let x = lo[0]; x <= hi[0]; x += 1) for (let y = lo[1]; y <= hi[1]; y += 1) for (let z = lo[2]; z <= hi[2]; z += 1) { const k = `${x},${y},${z}`; (grid.get(k) || grid.set(k, []).get(k)).push(n); }
  }
  return (o, d, most) => {
    let best = most; const seen = new Set();
    for (let t = 0; t <= most + cell; t += cell * 0.5) {
      const p = at(o, d, Math.min(t, most)), k = p.map((v) => Math.floor(v / cell)).join();
      if (seen.has(k)) continue; seen.add(k);
      for (const n of grid.get(k) || []) {
        const [P, i] = tris[n], a = [P[i], P[i + 1], P[i + 2]], e = sub([P[i + 3], P[i + 4], P[i + 5]], a), f = sub([P[i + 6], P[i + 7], P[i + 8]], a), q = cross(d, f), det = dot(e, q);
        if (Math.abs(det) < 1e-10) continue;
        const s = sub(o, a), u = dot(s, q) / det; if (u < 0 || u > 1) continue;
        const r = cross(s, e), v = dot(d, r) / det; if (v < 0 || u + v > 1) continue;
        const h = dot(f, r) / det; if (h > 1e-4 && h < best) best = h;
      }
    }
    return best;
  };
}

//: How much sky a point sees: of a dozen ways up and out, the share that meet nothing in 40 m.
const SKY = Array.from({ length: 12 }, (_, i) => { const a = i * 2.39996, y = 0.25 + 0.06 * i, r = Math.sqrt(Math.max(0, 1 - y * y)); return [Math.cos(a) * r, y, Math.sin(a) * r]; });
const sky = (p, ray) => SKY.reduce((n, d) => n + (ray(p, d, 40) >= 40 ? 1 : 0), 0);

//: The upright sheets of glass: [{ out, run, mid, w, h, area, free, tris }], metres.
//: ``drawn``: their normals as drawn, right but for the back sheet of a pane drawn as a thin box.
export function panesOf(glass, drawn, ray) {
  // (For the sky, the panes themselves shut the building.)
  const panes = looker([glass]), shut = (o, d, most) => Math.min(ray(o, d, most), panes(o, d, most));
  const n = glass.length / 9, own = Array.from({ length: n }, (_, i) => i), root = (i) => { while (own[i] !== i) i = own[i] = own[own[i]]; return i; }, by = new Map(), face = [];
  for (let t = 0; t < n; t += 1) {
    const c = [0, 3, 6].map((k) => [...glass.slice(t * 9 + k, t * 9 + k + 3)]), x = cross(sub(c[1], c[0]), sub(c[2], c[0])), area = Math.hypot(...x) / 2, nn = unit(x), s = Math.sign(nn[Math.abs(nn[0]) > 0.5 ? 0 : Math.abs(nn[2]) > 0.5 ? 2 : 1]) || 1;
    face.push({ c, area, n: nn });
    const plane = `${nn.map((v) => Math.round(v * s * 20)).join()}`;
    for (const p of c) { const k = `${p.map((v) => Math.round(v * CM)).join()}|${plane}`; if (by.has(k)) own[root(t)] = root(by.get(k)); else by.set(k, t); }
  }
  const sheets = new Map(); for (let t = 0; t < n; t += 1) { const r = root(t); (sheets.get(r) || sheets.set(r, []).get(r)).push(t); }
  const out = [];
  for (const tris of sheets.values()) {
    const area = tris.reduce((a, t) => a + face[t].area, 0); if (area < 0.03) continue;
    let nn = unit(tris.reduce((a, t) => { const s = dot(face[t].n, face[tris[0]].n) < 0 ? -1 : 1; return a.map((v, k) => v + face[t].n[k] * face[t].area * s); }, [0, 0, 0]));
    if (Math.abs(nn[1]) > 0.35) continue;
    const run = unit(cross([0, 1, 0], nn)), up = cross(nn, run); let u0 = 9e9, u1 = -9e9, v0 = 9e9, v1 = -9e9, d0 = 0;
    for (const t of tris) for (const p of face[t].c) { const u = dot(p, run), v = dot(p, up); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    d0 = dot(face[tris[0]].c[0], nn);
    const place = (u, v, d = 0) => [0, 1, 2].map((k) => run[k] * u + up[k] * v + nn[k] * (d0 + d)), w = u1 - u0, h = v1 - v0; if (w < 0.12 || h < 0.12) continue;
    const spots = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]].map(([a, b]) => place(u0 + w * a, v0 + h * b)), mid = (a) => a.sort((p, q) => p - q)[2];
    const ahead = mid(spots.map((p) => ray(at(p, nn, 0.002), nn, 6))), back = mid(spots.map((p) => ray(at(p, nn, -0.002), nn.map((v) => -v), 6)));
    // (Out is the way it was drawn, unless the sky is plainly on the other side.)
    const c0 = place((u0 + u1) / 2, (v0 + v1) / 2), said = tris.reduce((a, t) => a + dot(nn, [drawn[t * 9], drawn[t * 9 + 1], drawn[t * 9 + 2]]) * face[t].area, 0) < 0 ? -1 : 1;
    const more = (sky(at(c0, nn, 0.25), shut) - sky(at(c0, nn, -0.25), shut)) * said, flip = (more <= -4 ? -said : said) < 0; if (flip) nn = nn.map((v) => -v);
    out.push({ out: nn, run, up, u: [u0, u1], v: [v0, v1], d: flip ? -d0 : d0, w, h, area, free: flip ? ahead : back, sure: Math.abs(more), mid: c0, tris });   // (c0, not place() again: by now nn may be turned, and a turned pane would land across the building.)
  }
  // (A pane drawn as a thin box is two sheets: the inner one is not another window.)
  return out.filter((a) => !out.some((b) => b !== a && dot(a.out, b.out) < -0.9 && Math.hypot(...sub(a.mid, b.mid)) < 0.12 && (b.sure > a.sure || (b.sure === a.sure && out.indexOf(b) < out.indexOf(a)))));
}

//: Nearer than this to what is behind it a pane lies on a wall: it stays a dark sheet.
export const ON_WALL_M = 0.02;
//: Sheets a sash bar apart, in one plane, are one window: [{ out, run, up, u, v, d, w, h, free, tris }].
export function windowsOf(panes, bar = 0.11) {
  const own = panes.map((_, i) => i), root = (i) => { while (own[i] !== i) i = own[i] = own[own[i]]; return i; };
  const near = (a, b) => dot(a.out, b.out) > 0.985 && Math.abs(dot(sub(a.mid, b.mid), a.out)) < 0.1 && (() => {
    const s = sub(b.mid, a.mid), du = Math.abs(dot(s, a.run)), dv = Math.abs(dot(s, a.up)); return du < (a.w + b.w) / 2 + bar && dv < (a.h + b.h) / 2 + bar; })();
  for (let i = 0; i < panes.length; i += 1) for (let j = 0; j < i; j += 1) if (near(panes[i], panes[j])) own[root(i)] = root(j);
  const sets = new Map(); panes.forEach((p, i) => { const r = root(i); (sets.get(r) || sets.set(r, []).get(r)).push(p); });
  return [...sets.values()].map((set) => {
    const a = set[0], u = [9e9, -9e9], v = [9e9, -9e9];
    for (const p of set) for (const [x, y] of [[-1, -1], [1, 1]]) { const c = [0, 1, 2].map((k) => p.mid[k] + p.run[k] * p.w / 2 * x + p.up[k] * p.h / 2 * y), cu = dot(c, a.run), cv = dot(c, a.up);
      u[0] = Math.min(u[0], cu); u[1] = Math.max(u[1], cu); v[0] = Math.min(v[0], cv); v[1] = Math.max(v[1], cv); }
    return { out: a.out, run: a.run, up: a.up, u, v, d: Math.min(...set.map((p) => dot(p.mid, a.out))), w: u[1] - u[0], h: v[1] - v[0], free: Math.min(...set.map((p) => p.free)), tris: set.flatMap((p) => p.tris) };
  });
}

//: A warehouse's windows are steel sash, many small panes: bars up and across, proud of the glass, each cut
//: to the pane's own outline (an arch keeps its arch). ``glass``: the sheets' triangles, nine numbers each.
export const SASH = { wide_m: 0.46, high_m: 0.6, bar_m: 0.034, proud_m: 0.028, col: [0.045, 0.075, 0.06] };
export function barred(windows, glass) {
  const out = { P: [], N: [], C: [] };
  const quad = (p, n) => { for (const i of [0, 1, 2, 0, 2, 3]) { out.P.push(...p[i]); out.N.push(...n); out.C.push(...SASH.col); } };
  for (const w of windows) {
    if (w.w < 0.8 || w.h < 1) continue;
    const flat = w.tris.map((t) => [0, 3, 6].map((k) => { const p = [...glass.slice(t * 9 + k, t * 9 + k + 3)]; return [dot(p, w.run), dot(p, w.up)]; }));
    const span = (axis, c) => { let lo = 9e9, hi = -9e9; // where the line meets the pane
      for (const t of flat) for (let i = 0; i < 3; i += 1) { const a = t[i], b = t[(i + 1) % 3]; if ((a[axis] - c) * (b[axis] - c) > 0 || a[axis] === b[axis]) continue;
        const q = a[1 - axis] + (b[1 - axis] - a[1 - axis]) * (c - a[axis]) / (b[axis] - a[axis]); lo = Math.min(lo, q); hi = Math.max(hi, q); }
      return hi - lo > 0.08 ? [lo, hi] : null; };
    const spot = (axis, c, along, over) => { const u = axis ? along : c, v = axis ? c : along; return [0, 1, 2].map((k) => w.run[k] * u + w.up[k] * v + w.out[k] * (w.d + over)); };
    for (const [axis, from, size, step] of [[0, w.u[0], w.w, SASH.wide_m], [1, w.v[0], w.h, SASH.high_m]]) {
      const many = Math.max(2, Math.round(size / step)), side = axis ? w.up : w.run, h = SASH.bar_m / 2;
      for (let i = 1; i < many; i += 1) {
        const c = from + size * i / many, s = span(axis, c); if (!s) continue;
        quad([spot(axis, c - h, s[0], SASH.proud_m), spot(axis, c + h, s[0], SASH.proud_m), spot(axis, c + h, s[1], SASH.proud_m), spot(axis, c - h, s[1], SASH.proud_m)], w.out);
        for (const e of [-1, 1]) quad([spot(axis, c + h * e, s[0], 0), spot(axis, c + h * e, s[0], SASH.proud_m), spot(axis, c + h * e, s[1], SASH.proud_m), spot(axis, c + h * e, s[1], 0)], side.map((v) => v * e));
      }
    }
  }
  return out;
}

//: The same number for the same window, 0 to 1.
const chance = (w, k) => { const s = Math.sin(w.u[0] * 12.9898 + w.v[0] * 78.233 + w.d * 37.719 + k * 19.19) * 43758.5453; return s - Math.floor(s); };
//: Cloth, in light (linear): linen, cream, a grey, a faded green.
const CLOTH = [[0.62, 0.57, 0.47], [0.70, 0.66, 0.58], [0.45, 0.44, 0.42], [0.36, 0.38, 0.30]];
//: What stands behind a building's glass: { room, cloth }, each { P, N, C }. ``home``: drapes and
//: shades, most of them; else blinds in a few windows (a museum); ``bare``: none (a pier shed).
export function dressed(windows, home, bare = false) {
  const out = { room: { P: [], N: [], C: [] }, cloth: { P: [], N: [], C: [] } };
  const tri = (b, a, c, d, n, k) => { b.P.push(...a, ...c, ...d); for (let i = 0; i < 3; i += 1) b.N.push(...n); for (const q of k) b.C.push(...q); };
  const quad = (b, p, n, k) => { tri(b, p[0], p[1], p[2], n, [k[0], k[1], k[2]]); tri(b, p[0], p[2], p[3], n, [k[0], k[2], k[3]]); };
  for (const w of windows) {
    if (w.free < ON_WALL_M) continue;
    const at3 = (u, v, back) => [0, 1, 2].map((k) => w.run[k] * u + w.up[k] * v + w.out[k] * (w.d - back)), [u0, u1] = w.u, [v0, v1] = w.v;
    // The recess: its sides plaster at the pane, going dark; its back the dark of a room by day.
    const deep = Math.min(w.free - 0.008, 0.7), lit = [0.20, 0.19, 0.17], dim = [0.022, 0.021, 0.02], neg = (a) => a.map((q) => -q), front = 0.006;
    if (deep > front) {
      quad(out.room, [at3(u0, v0, deep), at3(u1, v0, deep), at3(u1, v1, deep), at3(u0, v1, deep)], w.out, [dim, dim, dim, dim]);
      for (const [a, b, n] of [[[u0, v0], [u0, v1], w.run], [[u1, v1], [u1, v0], neg(w.run)], [[u1, v0], [u0, v0], w.up], [[u0, v1], [u1, v1], neg(w.up)]])
        quad(out.room, [at3(...a, front), at3(...b, front), at3(...b, deep), at3(...a, deep)], n, [lit, lit, dim, dim]);
    }
    if (bare || w.w > 4.5 || w.w < 0.3 || w.h < 0.5) continue;
    const pick = chance(w, 1), cloth = CLOTH[Math.floor(chance(w, 2) * CLOTH.length)].map((q) => q * (0.85 + 0.3 * chance(w, 3))), hang = Math.min(0.09, deep * 0.55), fold = Math.min(0.028, deep * 0.25);
    const drape = (a, b, seed) => { // hung in folds from a rail just under the head
      const waves = Math.max(2, Math.round((b - a) / 0.11)), n = waves * 4, x = (i) => a + (b - a) * i / n, z = (i, low) => hang + fold * Math.sin(i * Math.PI / 2 + seed) * (low ? 1.15 : 0.8);
      for (let i = 0; i < n; i += 1) {
        const p = [at3(x(i), v0 + 0.02, z(i, 1)), at3(x(i + 1), v0 + 0.02, z(i + 1, 1)), at3(x(i + 1), v1 - 0.02, z(i + 1, 0)), at3(x(i), v1 - 0.02, z(i, 0))];
        let m = unit(cross(sub(p[1], p[0]), sub(p[3], p[0]))); if (dot(m, w.out) < 0) m = neg(m);
        const c = (k) => { const s = 0.72 + 0.28 * (1 - (z(k, 0) - hang + fold) / (2 * fold || 1)); return cloth.map((q) => q * s); };
        quad(out.cloth, p, m, [c(i), c(i + 1), c(i + 1), c(i)]);
      }
    };
    const shade = (share) => { const low = v1 - (v1 - v0) * share; quad(out.cloth, [at3(u0, low, hang), at3(u1, low, hang), at3(u1, v1, hang), at3(u0, v1, hang)], w.out, Array(4).fill(cloth));
      quad(out.cloth, [at3(u0, low - 0.025, hang * 0.85), at3(u1, low - 0.025, hang * 0.85), at3(u1, low, hang * 0.85), at3(u0, low, hang * 0.85)], w.out, Array(4).fill(cloth.map((q) => q * 0.7))); };
    if (home ? pick < 0.45 : pick < 0) { const s = w.w * (0.16 + 0.12 * chance(w, 4)); drape(u0, u0 + s, chance(w, 5) * 6); drape(u1 - s, u1, chance(w, 6) * 6); if (chance(w, 7) < 0.35) shade(0.2 + 0.25 * chance(w, 8)); }
    else if (pick < (home ? 0.75 : 0.3)) shade(0.18 + 0.5 * chance(w, 4));
    else if (home && pick < 0.85) drape(u0, u1, chance(w, 5) * 6);
  }
  return out;
}

//: Leaves over what was a smooth green lump: small folded blades standing out of the clipped face, a
//: shade or two either side of it. ``most``: triangles to spend; the fewer to the metre, the bigger.
export const LEAVES_MOST = 34000;
export function leafed(b, most = LEAVES_MOST) {
  const n = b.P.length / 9, area = [], out = { P: [], N: [], C: [] }; let total = 0;
  for (let t = 0; t < n; t += 1) { const q = t * 9, e = [0, 1, 2].map((k) => b.P[q + 3 + k] - b.P[q + k]), f = [0, 1, 2].map((k) => b.P[q + 6 + k] - b.P[q + k]), x = cross(e, f), a = Math.hypot(...x) / 2; area.push(a); total += a; }
  if (!total) return out;
  const each = Math.min(150, most / 2 / total), size = Math.min(0.2, 0.075 * Math.sqrt(150 / each)); let owed = 0, seed = 1;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let t = 0; t < n; t += 1) { owed += area[t] * each; const q = t * 9;
    while (owed >= 1) { owed -= 1;
      let u = rand(), v = rand(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const w = 1 - u - v, mix = (A) => [0, 1, 2].map((k) => A[q + k] * w + A[q + 3 + k] * u + A[q + 6 + k] * v), p = mix(b.P), nn = unit(mix(b.N)), c = mix(b.C);
      const way = unit([nn[0] * 0.9 + rand() - 0.5, nn[1] * 0.9 + rand() * 0.9 - 0.25, nn[2] * 0.9 + rand() - 0.5]), side = unit(cross(way, [rand() - 0.5, rand() - 0.5, rand() - 0.5])), s = size * (0.7 + rand() * 0.6), tint = 0.85 + rand() * 0.8, warm = 0.9 + rand() * 0.3;
      const root = at(p, nn, -s * 0.15), tip = at(root, way, s), mid = at(root, way, s * 0.45), up = cross(side, way), l = at(at(mid, side, s * 0.32), up, s * 0.08), r = at(at(mid, side, -s * 0.32), up, s * 0.06), look = unit([nn[0] + up[0] * 0.35, nn[1] + up[1] * 0.35 + 0.2, nn[2] + up[2] * 0.35]);
      const dark = [c[0] * tint * 0.6, c[1] * tint * 0.65, c[2] * tint * 0.6], lit = [c[0] * tint * warm * 1.1, c[1] * tint * 1.1, c[2] * tint];
      for (const tri of [[root, l, tip], [root, tip, r]]) { for (const k of tri) out.P.push(...k); for (let k = 0; k < 3; k += 1) out.N.push(...look); out.C.push(...dark, ...lit, ...lit); }
    } }
  return out;
}
