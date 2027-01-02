// The stairs of a home as a joiner makes them (docs/230-homes.md): wooden treads with a nosing, painted risers and strings,
// a closed sloping underside, a handrail on balusters between newel posts, a rail on the wall side, a runner in some homes.
// Drawn from ``stair.flights``; what one walks on are the plan's own flat steps.
const TREAD = 0.035, NOSE = 0.022, UNDER = 0.12, RAIL = 0.92, APART = 0.115;
export const STAIR = { TREAD, NOSE, UNDER, RAIL };
const hash = (s) => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

//: Which of its dresses a home's stair wears.
export function stairDress(house) {
  const h = hash(house.id), style = house.style?.id;
  return { iron: style === "modern" || style === "city" || (style === "midcentury" && h % 2 === 0), runner: (h >>> 3) % 5 < 2, cloth: ["#7d8a86", "#9a8f7c", "#54606b", "#8a5f4c", "#b0a489"][(h >>> 6) % 5], box: (h >>> 9) % 2 === 0 };
}

//: Solids by material: {tread, paint, iron, rail, runner}: lists of eight corners (a box's, bottom then top, each round).
export function stairSolids(house, stair, dress = stairDress(house)) {
  const out = { tread: [], paint: [], baluster: [], rail: [], runner: [] }, straight = stair.shape === "straight";
  const guard = stair.guard_segment?.coordinates;
  for (const f of stair.flights || []) {
    const [ax, az] = f.a, L = Math.hypot(f.b[0] - ax, f.b[1] - az) || 1e-6, ux = (f.b[0] - ax) / L, uz = (f.b[1] - az) / L, nx = -uz, nz = ux, n = f.risers, rise = (f.to_m - f.from_m) / n, run = n > 1 ? L / (n - 1) : L, half = f.width_m / 2;
    const P = (t, s, y) => [ax + ux * t + nx * s, y, az + uz * t + nz * s];
    // between t0 and t1 along, s0 and s1 across, its floor and top given at each end (so it can slope)
    const beam = (k, t0, t1, s0, s1, lo0, lo1, hi0, hi1) => out[k].push([P(t0, s0, lo0), P(t1, s0, lo1), P(t1, s1, lo1), P(t0, s1, lo0), P(t0, s0, hi0), P(t1, s0, hi1), P(t1, s1, hi1), P(t0, s1, hi0)]);
    for (let k = 0; k < n; k += 1) {
      const y = f.from_m + rise * (k + 1), t = run * k;
      beam("paint", t, t + 0.02, -half, half, y - rise - (k ? TREAD : 0), y - rise - (k ? TREAD : 0), y - TREAD, y - TREAD);
      if (k < n - 1) beam("tread", t - NOSE, t + run + 0.004, -half, half, y - TREAD, y - TREAD, y, y); else beam("tread", t - NOSE, t + 0.07, -half, half, y - TREAD, y - TREAD, y + 0.003, y + 0.003);
      if (dress.runner) { const w = half - 0.16; if (k < n - 1) beam("runner", t - NOSE - 0.006, t + run, -w, w, y, y, y + 0.008, y + 0.008); beam("runner", t - 0.007, t + 0.001, -w, w, y - rise + (k ? 0.008 : 0), y - rise + (k ? 0.008 : 0), y - TREAD + 0.002, y - TREAD + 0.002); }
    }
    // the sloping underside, and a string each side that closes the steps' ends
    const at = (t) => f.from_m + (rise * t) / run, low = (t) => Math.max(at(t) - UNDER, stair.from_level === 0 ? f.from_m : -1e9);
    const mid = Math.min(L, (UNDER * run) / rise);
    if (stair.from_level === 0 && f.from_m < 0.01) beam("paint", mid, L, -half, half, low(mid), low(L), low(mid) + 0.02, low(L) + 0.02); else beam("paint", 0, L, -half, half, at(0) - UNDER, at(L) - UNDER, at(0) - UNDER + 0.02, at(L) - UNDER + 0.02);
    for (const e of [-1, 1]) { const s0 = e * half, s1 = e * (half + 0.03), [p, q] = [Math.min(s0, s1), Math.max(s0, s1)]; beam("paint", 0, mid, p, q, low(0), low(mid), at(0) + rise + 0.045, at(mid) + rise + 0.045); beam("paint", mid, L, p, q, low(mid), low(L), at(mid) + rise + 0.045, at(L) + 0.0 + rise * 0.5 + 0.045); }
    // which side is open: the one the plan guards
    const side = guard ? Math.sign(((guard[0][0] + guard[1][0]) / 2 - ax) * nx + ((guard[0][1] + guard[1][1]) / 2 - az) * nz) || 1 : 1;
    const open = side * (half - 0.035), wall = -side * (half - 0.055);
    // the open side: posts, balusters, the handrail
    const post = (t, y0, y1, w = 0.045) => { beam("paint", t - w, t + w, open - w, open + w, y0, y0, y1, y1); beam("rail", t - w - 0.012, t + w + 0.012, open - w - 0.012, open + w + 0.012, y1, y1, y1 + 0.03, y1 + 0.03); };
    const railAt = (t) => at(t) + rise + RAIL - 0.02;
    post(-0.03, f.from_m, f.from_m + rise + RAIL + 0.12); post(L + 0.02, f.to_m - rise - UNDER, f.to_m + RAIL + 0.1);
    const count = Math.floor((L - 0.06) / APART), b = dress.iron ? 0.0075 : 0.015;
    for (let k = 1; k <= count; k += 1) { const t = (L * k) / (count + 1), step = f.from_m + rise * (Math.min(n - 2, Math.floor(t / run)) + 1); beam("baluster", t - b, t + b, open - b, open + b, step, step, railAt(t) - 0.02, railAt(t) - 0.02); }
    beam("rail", 0.01, L - 0.02, open - 0.028, open + 0.028, railAt(0) - 0.025, railAt(L) - 0.025, railAt(0) + 0.02, railAt(L) + 0.02);
    // the wall side: a rail on brackets
    beam("rail", 0.06, L - 0.06, wall - 0.021, wall + 0.021, railAt(0.06) - 0.02, railAt(L - 0.06) - 0.02, railAt(0.06) + 0.02, railAt(L - 0.06) + 0.02);
    for (const t of [L * 0.15, L * 0.85]) beam("baluster", t - 0.008, t + 0.008, Math.min(wall, -side * half), Math.max(wall, -side * half), railAt(t) - 0.05, railAt(t) - 0.05, railAt(t) - 0.03, railAt(t) - 0.03);
    // under a straight flight: closed to the floor on its open side, so nobody looks (or falls) into the one below
    if (straight) { const s0 = side * half, s1 = side * (half + 0.03); beam("paint", mid, L, Math.min(s0, s1), Math.max(s0, s1), f.from_m - (stair.from_level ? 0.15 : 0), f.from_m - (stair.from_level ? 0.15 : 0), low(mid) + 0.02, low(L) + 0.02); beam("paint", mid + 0.3, L, Math.min(s1, s1 + side * 0.012), Math.max(s1, s1 + side * 0.012), f.from_m, f.from_m, f.from_m + 0.12, f.from_m + 0.12); }
  }
  // the landing where a stair turns
  if (stair.landing) {
    const ring = stair.landing.coordinates[0].slice(0, -1), y = stair.flights[0].to_m;
    out.landing = { ring, top: y, board: TREAD, low: y - 0.16 };
  }
  return out;
}

//: The stair drawn: one mesh a material.
export function stairMeshes(THREE, house, stair, mats) {
  const dress = stairDress(house), solids = stairSolids(house, stair, dress), group = new THREE.Group();
  const faces = [[0, 1, 2, 3, 1], [4, 5, 6, 7, 0], [0, 1, 5, 4, 0], [2, 3, 7, 6, 0], [1, 2, 6, 5, 0], [3, 0, 4, 7, 0]];
  const mesh = (list, mat, name) => {
    const pos = [], nor = [], uv = [];
    for (const c of list) {
      const m = [0, 1, 2].map((i) => c.reduce((s, p) => s + p[i], 0) / 8);
      for (const q of faces) {
        let p = q.slice(0, 4).map((i) => c[i]); const e1 = [0, 1, 2].map((i) => p[1][i] - p[0][i]), e2 = [0, 1, 2].map((i) => p[3][i] - p[0][i]); let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const l = Math.hypot(...n); if (l < 1e-9) continue; n = n.map((v) => v / l);
        if (n[0] * (p[0][0] - m[0]) + n[1] * (p[0][1] - m[1]) + n[2] * (p[0][2] - m[2]) < 0) { p = [p[0], p[3], p[2], p[1]]; n = n.map((v) => -v); }
        const w = Math.hypot(...[0, 1, 2].map((i) => p[1][i] - p[0][i])), h = Math.hypot(...[0, 1, 2].map((i) => p[3][i] - p[0][i])), T = [[0, 0], [w, 0], [w, h], [0, h]];
        for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...p[i]); nor.push(...n); uv.push(...(w > h ? [T[i][1], T[i][0]] : T[i])); }
      }
    }
    if (!pos.length) return; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const made = new THREE.Mesh(g, mat); made.castShadow = made.receiveShadow = true; made.name = `stair:${name}`; made.userData = { surface: `stair_${name}`, editorTarget: { type: "stairs", level: stair.from_level } }; group.add(made);
  };
  mesh(solids.tread, mats.wood, "tread"); mesh(solids.paint, mats.paint, "paint"); mesh(solids.baluster, dress.iron ? mats.iron : mats.paint, "baluster"); mesh(solids.rail, dress.iron && dress.box ? mats.iron : mats.wood, "rail"); if (dress.runner) mesh(solids.runner, mats.runner(dress.cloth), "runner");
  if (solids.landing) {
    const { ring, top, board, low } = solids.landing, slab = (y0, y1, mat, name) => { const s = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z))), m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false }), mat); m.rotation.x = -Math.PI / 2; m.position.y = y0; m.castShadow = m.receiveShadow = true; m.name = `stair:${name}`; m.userData = { surface: `stair_${name}` }; group.add(m); };
    slab(top - board, top, mats.wood, "tread"); slab(low, top - board, mats.paint, "paint");
  }
  return group;
}
