// Litter and grime where a street really gathers it: in the gutter's low spots and at the drain
// mouths, where the water carries it and leaves it; against what stops it -- a pole, a sign or a
// meter at the kerb, a tree's well, the foot of a wall -- and, now and then, a scrap anywhere
// along the gutter. Sparse: most of a block's kerb is clean; a drain mouth almost never is. (The
// owner, 2026-12-02: "add some trash and dirt to the roads and sidewalks placed to be at low points
// or where objects block movement or in gutter mouths where water would naturally trap it, just
// not too condensed".) What lies in the gutter -- at a drain, in a sag, along it -- is swept away
// on the street side's sweeping days and gathers again over the days after (``swept``: how many
// days since the gutter there was last swept; refuse.mjs and the sweepers, sweeper-run.mjs).
//
// The first half is pure -- where the sites are and what lies at each -- with the world asked
// through the functions it is given (tests/city_street_litter.test.mjs); the second draws them
// round the walker (the page's kerb module: streetLitterStep).

//: How the kerb is looked at, and how likely each kind of place is to have something.
export const LITTER = {
  // The kerb is found from a world grid this many metres apart, within ``kerb_reach_m`` of a
  // point; two finds nearer than ``same_m`` are one place on the kerb.
  spacing_m: 3, kerb_reach_m: 1.6, same_m: 2.4,
  // The world is taken a tile at a time (m), and tiles kept round the walker within ``near_m``
  // (dropped past ``keep_m``); never more than ``most`` pieces and ``most_grime`` patches drawn.
  tile_m: 24, near_m: 42, keep_m: 60, most: 1400, most_grime: 220,
  // The gutter: a strip ``gutter_m`` out from the kerb face into the road. A low spot sags at least
  // ``low_drop_m`` under the gutter ``low_look_m`` either way along the street.
  gutter_m: 0.28, low_look_m: 3, low_drop_m: 0.012,
  // The chance of something at each kind of place.
  chance: { drain: 0.85, low: 0.55, post: 0.3, tree: 0.25, wall: 0.05, gutter: 0.045 },
  // How many pieces lie there [least, most], and whether a patch of silt and grime does.
  pieces: { drain: [2, 6], low: [1, 4], post: [1, 3], tree: [1, 3], wall: [1, 2], gutter: [1, 1] },
  grime: { drain: 1, low: 0.85, post: 0.15, tree: 0.25, wall: 0.3, gutter: 0.12 },
  // What a sweeper sweeps (the road's gutter, not the pavement), and the days its litter takes to
  // gather again as it was; how much is left just after (a scrap the broom missed).
  swept_kinds: ["drain", "low", "gutter"], regrow_days: 9, left_after: 0.06,
};
//: How much of a gutter site's litter is there ``days`` after the sweeper (0..1; 1 when unknown).
export const fillAfter = (days, L = LITTER) => (Number.isFinite(days) ? Math.min(1, L.left_after + Math.max(0, days) / L.regrow_days) : 1);

//: The things that lie about, by how often: what each is (``shape`` drawn), how big (m) and its
//: colours.
export const LITTER_KINDS = [
  { kind: "paper", share: 0.24, shape: "crumple", size: [0.05, 0.1], colours: [[0.86, 0.85, 0.8], [0.93, 0.92, 0.88], [0.78, 0.74, 0.64]] },
  { kind: "wrapper", share: 0.18, shape: "flat", size: [0.06, 0.14], colours: [[0.75, 0.12, 0.1], [0.95, 0.75, 0.15], [0.2, 0.35, 0.7], [0.85, 0.85, 0.88], [0.15, 0.5, 0.25]] },
  { kind: "receipt", share: 0.1, shape: "flat", size: [0.05, 0.09], colours: [[0.95, 0.94, 0.9]] },
  { kind: "cup", share: 0.1, shape: "can", size: [0.09, 0.12], colours: [[0.93, 0.92, 0.9], [0.55, 0.38, 0.24], [0.2, 0.45, 0.25]] },
  { kind: "can", share: 0.07, shape: "can", size: [0.1, 0.12], colours: [[0.72, 0.74, 0.76], [0.75, 0.12, 0.12], [0.15, 0.25, 0.6]] },
  { kind: "cardboard", share: 0.06, shape: "flat", size: [0.12, 0.26], colours: [[0.58, 0.44, 0.28], [0.64, 0.5, 0.33]] },
  { kind: "butt", share: 0.15, shape: "crumple", size: [0.02, 0.03], colours: [[0.88, 0.72, 0.5], [0.92, 0.9, 0.86]] },
  { kind: "leaf", share: 0.1, shape: "flat", size: [0.05, 0.1], colours: [[0.42, 0.3, 0.14], [0.55, 0.4, 0.16], [0.3, 0.22, 0.1]] },
];

// A number 0..1 from a seed and a count (the same place, the same litter, every visit).
function rand(seed, k) {
  let h = (Math.imul(seed | 0, 374761393) + Math.imul(k | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
//: A place's seed: from where it is, to a decimetre.
export const seedAt = (x, z, salt = 0) => ((Math.round(x * 10) * 73856093) ^ (Math.round(z * 10) * 19349663) ^ Math.imul(salt + 1, 83492791)) | 0;

//: The places in one tile (``i``, ``j``: tile_m squares) where litter could lie, each {x, z (where
//: it gathers), kind, ax, az (along the kerb, where there is one), seed}: the drains the
//: waterworks know of; each place along a kerb, as a post's foot, a low spot in the gutter or the
//: plain gutter; a tree's well beside the kerb; and the foot of a wall behind the pavement.
//: ``env``: kerb(x, z, reach) -> {x, z, nx, nz (out of the road), ax, az} | null; drains(x, z, r)
//: -> [{x, z, kind}]; ground(x, z); post(x, z, r) -> bool; trees(x, z, r) -> [{x, z}];
//: building(x, z) -> bool.
export function sitesInTile(i, j, env, L = LITTER) {
  const T = L.tile_m, x0 = i * T, z0 = j * T, out = [];
  const inTile = (x, z) => x >= x0 && x < x0 + T && z >= z0 && z < z0 + T;
  const drains = (env.drains?.(x0 + T / 2, z0 + T / 2, T * 0.75) || []).filter((d) => d.kind !== "lid" && inTile(d.x, d.z));
  for (const d of drains) out.push({ x: d.x, z: d.z, kind: "drain", seed: seedAt(d.x, d.z, 1) });
  const nearDrain = (x, z) => drains.some((d) => Math.hypot(d.x - x, d.z - z) < 2.5);
  // Along the kerbs: each place on one found from the world's grid, once.
  const kerbs = [];
  const S = L.spacing_m;
  for (let gx = Math.ceil(x0 / S) * S; gx < x0 + T; gx += S) for (let gz = Math.ceil(z0 / S) * S; gz < z0 + T; gz += S) {
    const k = env.kerb?.(gx, gz, L.kerb_reach_m);
    if (!k || !inTile(k.x, k.z) || kerbs.some((q) => Math.hypot(q.x - k.x, q.z - k.z) < L.same_m)) continue;
    kerbs.push(k);
  }
  for (const k of kerbs) {
    const gx = k.x - k.nx * L.gutter_m, gz = k.z - k.nz * L.gutter_m;
    if (nearDrain(gx, gz)) continue;
    const along = { ax: k.ax, az: k.az, nx: k.nx, nz: k.nz };
    // A post at the kerb's edge stops what blows along the pavement.
    const px = k.x + k.nx * 0.45, pz = k.z + k.nz * 0.45;
    if (env.post?.(px, pz, 0.7)) { out.push({ x: px, z: pz, kind: "post", ...along, seed: seedAt(px, pz, 2) }); continue; }
    // A sag in the gutter holds what the water leaves.
    const g = env.ground?.(gx, gz), D = L.low_look_m;
    const ga = env.ground?.(gx + k.ax * D, gz + k.az * D), gb = env.ground?.(gx - k.ax * D, gz - k.az * D);
    const low = [g, ga, gb].every(Number.isFinite) && ga - g >= L.low_drop_m && gb - g >= L.low_drop_m;
    out.push({ x: gx, z: gz, kind: low ? "low" : "gutter", ...along, seed: seedAt(gx, gz, 3) });
    // The foot of a wall at the back of the pavement (the first building within a few metres).
    if (env.building) for (const back of [2.5, 3.5, 4.5, 5.5]) {
      const wx = k.x + k.nx * back, wz = k.z + k.nz * back;
      if (!env.building(wx, wz)) continue;
      const fx = k.x + k.nx * (back - 0.75), fz = k.z + k.nz * (back - 0.75);
      if (!env.building(fx, fz)) out.push({ x: fx, z: fz, kind: "wall", ...along, seed: seedAt(fx, fz, 4) });
      break;
    }
  }
  // A tree in the pavement: its well catches what passes.
  for (const t of env.trees?.(x0 + T / 2, z0 + T / 2, T * 0.75) || []) {
    if (!inTile(t.x, t.z)) continue;
    const k = env.kerb?.(t.x, t.z, 2.6);
    if (k) out.push({ x: t.x, z: t.z, kind: "tree", ax: k.ax, az: k.az, nx: k.nx, nz: k.nz, seed: seedAt(t.x, t.z, 5) });
  }
  return out;
}

//: What lies at a site: {pieces: [{x, z, size, kind, shape, colour, turn, tilt}], grime: {x, z,
//: long, wide, turn, tone} | null} -- nothing at most of them (LITTER.chance by its kind).
//: ``solid(x, z)``: a piece is never put inside a building. ``fill`` (0..1): how much of it has
//: gathered since the gutter was swept (fillAfter) -- each piece there or not by its own number,
//: so the same pieces come back as the days go.
export function litterAt(site, { solid = () => false, fill = 1 } = {}, L = LITTER) {
  const s = site.seed, kind = site.kind;
  if (rand(s, 1) >= (L.chance[kind] ?? 0)) return { pieces: [], grime: null };
  const [n0, n1] = L.pieces[kind] || [1, 1], n = n0 + Math.floor(rand(s, 2) * (n1 - n0 + 1));
  const ax = Number.isFinite(site.ax) ? site.ax : 1, az = Number.isFinite(site.az) ? site.az : 0;
  // How they lie: in the gutter strung out along it (the water lays them so), round a post or a
  // tree, along the foot of a wall; at a drain, mostly just upstream of its mouth.
  const [along, across] = kind === "drain" ? [0.9, 0.22] : kind === "low" ? [0.8, 0.12] : kind === "gutter" ? [0.4, 0.08] : kind === "wall" ? [0.9, 0.12] : [0.35, 0.35];
  const pieces = [];
  const total = LITTER_KINDS.reduce((a, b) => a + b.share, 0);
  for (let q = 0; q < n; q += 1) {
    const u = rand(s, 10 + q * 7), v = (rand(s, 11 + q * 7) - 0.5) * 2, w = (rand(s, 12 + q * 7) - 0.5) * 2;
    let pick = rand(s, 13 + q * 7) * total, K = LITTER_KINDS[0];
    for (const c of LITTER_KINDS) { pick -= c.share; if (pick <= 0) { K = c; break; } }
    // (Round a post or a tree: on its far side as often as its near.)
    const off = kind === "post" || kind === "tree" ? 0.25 + u * 0.25 : 0;
    const ang = rand(s, 15 + q * 7) * Math.PI * 2;
    const dx = off ? Math.cos(ang) * off : ax * v * along;
    const dz = off ? Math.sin(ang) * off : az * v * along;
    // (Across the gutter: towards the kerb face, never far out into the road.)
    const nx = Number.isFinite(site.nx) ? site.nx : 0, nz = Number.isFinite(site.nz) ? site.nz : 0, c = off ? 0 : w * across;
    const x = site.x + dx + nx * c, z = site.z + dz + nz * c;
    if (solid(x, z) || rand(s, 40 + q) >= fill) continue;
    const [a, b] = K.size;
    pieces.push({ x, z, kind: K.kind, shape: K.shape, size: a + (b - a) * rand(s, 14 + q * 7), colour: K.colours[Math.floor(rand(s, 16 + q * 7) * K.colours.length)],
      turn: rand(s, 17 + q * 7) * Math.PI * 2, tilt: (rand(s, 18 + q * 7) - 0.5) * 0.5 });
  }
  let grime = null;
  if (rand(s, 3) < (L.grime[kind] ?? 0) * (0.3 + 0.7 * fill)) {
    // Silt lies in a streak along the gutter; at a post, a tree, a wall, a rounder stain.
    const long = kind === "drain" ? 0.9 + rand(s, 4) * 0.9 : kind === "low" ? 0.7 + rand(s, 4) * 1.1 : kind === "gutter" ? 0.4 + rand(s, 4) * 0.8 : 0.35 + rand(s, 4) * 0.4;
    const wide = kind === "drain" || kind === "low" || kind === "gutter" ? 0.16 + rand(s, 5) * 0.14 : long * (0.6 + rand(s, 5) * 0.3);
    grime = { x: site.x, z: site.z, long, wide, turn: Math.atan2(ax, az), tone: rand(s, 6) };
  }
  return { pieces, grime };
}

// ---- drawn --------------------------------------------------------------------------------------

//: The litter round the walker: three instanced shapes (a crumpled lump, a flat scrap, a cup or
//: can on its side) and the patches of grime, rebuilt a tile at a time as the walker goes. ``env``
//: as sitesInTile's, and ``solid(x, z)``; ``parent`` the group they go in.
export function createStreetLitter(THREE, { parent, ...env }) {
  const L = LITTER;
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const shapes = {
    crumple: (() => { const g = new THREE.IcosahedronGeometry(0.5, 0); g.scale(1, 0.55, 0.85); g.translate(0, 0.25, 0); return g; })(),
    flat: (() => { const g = new THREE.BoxGeometry(1, 0.02, 0.7); g.translate(0, 0.01, 0); return g; })(),
    can: (() => { const g = new THREE.CylinderGeometry(0.33, 0.28, 1, 8, 1, false); g.rotateZ(Math.PI / 2); g.translate(0, 0.32, 0); return g; })(),
  };
  const meshes = {};
  for (const [k, g] of Object.entries(shapes)) {
    const m = new THREE.InstancedMesh(g, mat, L.most);
    m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false; m.name = `street-litter-${k}`;
    m.userData = { surface: "litter:street", inferred: true, confidence: "placed where gutters, drains and kerb obstacles gather it" };
    parent.add(m); meshes[k] = m;
  }
  const grimeGeo = (() => {
    // A soft-edged blot: a disc with a ragged edge, a unit across.
    const n = 14, P = [0, 0, 0], I = [];
    for (let i = 0; i < n; i += 1) { const a = (i / n) * Math.PI * 2, r = 0.5 * (0.78 + 0.22 * Math.sin(i * 2.7) * Math.cos(i * 1.3)); P.push(Math.sin(a) * r, 0, Math.cos(a) * r); I.push(0, 1 + i, 1 + ((i + 1) % n)); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
  })();
  const grimeMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const grime = new THREE.InstancedMesh(grimeGeo, grimeMat, L.most_grime);
  grime.count = 0; grime.frustumCulled = false; grime.receiveShadow = true; grime.castShadow = false; grime.renderOrder = 1; grime.name = "street-grime";
  grime.userData = { surface: "litter:grime", inferred: true };
  parent.add(grime);
  const tiles = new Map();   // "i:j" -> {i, j, pieces, grime}
  const stale = new Set();
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  let last = { x: Infinity, z: Infinity };
  const stats = { tiles: 0, sites: 0, pieces: 0, grime: 0, built_ms: 0 };
  function tile(i, j) {
    const sites = sitesInTile(i, j, env);
    const pieces = [], blots = [];
    for (const site of sites) {
      const fill = env.swept && L.swept_kinds.includes(site.kind) ? fillAfter(env.swept(site.x, site.z)) : 1;
      const got = litterAt(site, { solid: env.solid, fill });
      for (const p of got.pieces) { p.y = env.ground(p.x, p.z); if (Number.isFinite(p.y)) pieces.push(p); }
      if (got.grime) { got.grime.y = env.ground(got.grime.x, got.grime.z); if (Number.isFinite(got.grime.y)) blots.push(got.grime); }
    }
    return { i, j, sites: sites.length, pieces, grime: blots };
  }
  //: Each frame (cheap when the walker has not gone far): ``at`` the walker's feet. Builds at most
  //: ``perStep`` new tiles a call, nearest first, so a run across the district does not hitch.
  function step(at, perStep = 2) {
    if (!at) return;
    // Tiles a sweeper has been through, built again where they are (the old drawn till then).
    if (stale.size) {
      const redo = [...stale].slice(0, perStep);
      for (const key of redo) { stale.delete(key); const t = tiles.get(key); if (t) tiles.set(key, tile(t.i, t.j)); }
      lay(at);
      return;
    }
    const T = L.tile_m, moved = Math.hypot(at.x - last.x, at.z - last.z) > 4;
    const ci = Math.floor(at.x / T), cj = Math.floor(at.z / T), r = Math.ceil(L.near_m / T);
    const want = [];
    for (let i = ci - r; i <= ci + r; i += 1) for (let j = cj - r; j <= cj + r; j += 1) {
      const d = Math.hypot((i + 0.5) * T - at.x, (j + 0.5) * T - at.z);
      if (d < L.near_m + T * 0.71 && !tiles.has(`${i}:${j}`)) want.push([d, i, j]);
    }
    want.sort((a, b) => a[0] - b[0]);
    let built = 0;
    const t0 = globalThis.performance?.now?.() ?? 0;
    for (const [, i, j] of want.slice(0, perStep)) { tiles.set(`${i}:${j}`, tile(i, j)); built += 1; }
    let dropped = false;
    for (const [key, t] of tiles) if (Math.hypot((t.i + 0.5) * T - at.x, (t.j + 0.5) * T - at.z) > L.keep_m + T) { tiles.delete(key); dropped = true; }
    if (!built && !dropped && !moved) return;
    if (built) stats.built_ms = Math.round(((globalThis.performance?.now?.() ?? 0) - t0) * 10) / 10;
    if (moved) last = { x: at.x, z: at.z };
    if (built || dropped) lay(at);
  }
  function lay(at) {
    const order = [...tiles.values()].sort((a, b) => Math.hypot((a.i + 0.5) * L.tile_m - at.x, (a.j + 0.5) * L.tile_m - at.z) - Math.hypot((b.i + 0.5) * L.tile_m - at.x, (b.j + 0.5) * L.tile_m - at.z));
    const n = { crumple: 0, flat: 0, can: 0 };
    let g = 0, sites = 0;
    for (const t of order) {
      sites += t.sites;
      for (const p of t.pieces) {
        const m = meshes[p.shape], k = n[p.shape];
        if (k >= L.most) continue;
        E.set(p.tilt * (p.shape === "flat" ? 0.4 : 1), p.turn, 0); Q.setFromEuler(E);
        M.compose(P.set(p.x, p.y + 0.004, p.z), Q, S.set(p.size, p.size, p.size));
        m.setMatrixAt(k, M); m.setColorAt(k, C.setRGB(p.colour[0], p.colour[1], p.colour[2])); n[p.shape] = k + 1;
      }
      for (const b of t.grime) {
        if (g >= L.most_grime) continue;
        E.set(0, b.turn, 0); Q.setFromEuler(E);
        M.compose(P.set(b.x, b.y + 0.006, b.z), Q, S.set(b.wide, 1, b.long));
        grime.setMatrixAt(g, M);
        // (Silt: dark, wet grey-brown to a dry, dusty one.)
        grime.setColorAt(g, C.setRGB(0.16 + b.tone * 0.14, 0.14 + b.tone * 0.12, 0.11 + b.tone * 0.09)); g += 1;
      }
    }
    for (const [k, m] of Object.entries(meshes)) { m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    grime.count = g; grime.instanceMatrix.needsUpdate = true; if (grime.instanceColor) grime.instanceColor.needsUpdate = true;
    stats.tiles = tiles.size; stats.sites = sites; stats.pieces = n.crumple + n.flat + n.can; stats.grime = g;
  }
  const all = [...Object.values(meshes), grime];
  return {
    meshes: all, stats, tiles, step,
    set visible(v) { for (const m of all) m.visible = v; },
    refresh: () => { tiles.clear(); stale.clear(); last = { x: Infinity, z: Infinity }; },
    //: The tiles within ``r`` of (x, z) to be built again (a sweeper going by).
    refreshNear: (x, z, r = 10) => { for (const [key, t] of tiles) { const T = L.tile_m, cx = Math.max(t.i * T, Math.min((t.i + 1) * T, x)), cz = Math.max(t.j * T, Math.min((t.j + 1) * T, z)); if (Math.hypot(cx - x, cz - z) <= r) stale.add(key); } },
    dispose: () => { for (const m of all) { m.removeFromParent(); m.geometry.dispose(); } mat.dispose(); grimeMat.dispose(); tiles.clear(); },
  };
}
