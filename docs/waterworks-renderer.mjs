// Water above and below the street (smc/waterworks): streams in their beds, the concrete gutter
// along every kerb, each storm drain as it is built (an opening in the kerb face over a grate in
// the gutter, an opening alone, a flat grate, a trench slot), the wet line of the gutter leading
// down to it, sewer lids fixed flush in the road, water tanks and towers, and a treatment plant's
// clarifiers and open basins. Pipes, cisterns and buried reservoirs are data only.
// Copied to docs/waterworks-renderer.mjs by scripts/build_waterworks.py; the page imports it with
// THREE and its own ground, kerbs and roads, so nothing here knows the page.

//: Sizes, metres. A San Francisco catch basin's curb opening is about 3 ft long; its grate 36 x
//: 18 in (drawn 14 in: the pan's lip falls beside it); a gutter pan 18 in; a sewer lid 26 in across (SFPUC standard plans).
export const SIZE = {
  curbOpening: 0.95, openingH: 0.085, openingDeep: 0.12,
  grateAlong: 0.9, grateAcross: 0.36, apronAlong: 1.9, apronAcross: 0.75,
  roundGrate: 0.33, trenchAlong: 3.0, trenchAcross: 0.22, lid: 0.33,
  gutter: 0.46, strip: 0.2, wetRun: 9.0, kerbReach: 3.5,
};
const COLOUR = {
  iron: 0x2e2c29, slot: 0x080807, gutter: 0xb0a48f, apron: 0x7f7c75, wet: 0x262a2c,
  creek: 0x3f5a52, river: 0x3b5d6a, dry: 0x9c9077, bank: 0x5a4d3a,
  tank: 0xc4c2b2, tower: 0xb9c1bd, concrete: 0xb3b0a6, effluent: 0x56623f, clear: 0x4b6a72,
};

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

// -- pure geometry (tested without a page) ------------------------------------------------------------

//: How far a drain's opening keeps from a sign post at the kerb (m): the post's foot and the
//: opening's half-length.
const POST_CLEAR_M = 0.75;
//: How a drain stands at the kerb: its centre in the gutter, the way along the kerb, the way out
//: of the road. ``kerb`` is the page's nearest kerb ({x, z, nx, nz, ax, az}) or null.
export function seatDrain(form, x, z, kerb) {
  const atKerb = kerb && Math.hypot(kerb.x - x, kerb.z - z) <= SIZE.kerbReach;
  if (!atKerb) return { x, z, ax: kerb ? kerb.ax : 1, az: kerb ? kerb.az : 0, nx: 0, nz: 0, atKerb: false };
  const inGutter = form === "curb_opening" ? 0 : SIZE.grateAcross / 2 + 0.02;
  return { x: kerb.x - kerb.nx * inGutter, z: kerb.z - kerb.nz * inGutter, kx: kerb.x, kz: kerb.z,
    ax: kerb.ax, az: kerb.az, nx: kerb.nx, nz: kerb.nz, atKerb: true };
}

//: How far a kerb's face leans out to its foot, a metre down (the page's KERB_PROFILE).
const KERB_BATTER = 0.25;
//: Where a storm drain is built (docs/184). The data's point is a hint, good to a few metres: a
//: drain stands in the gutter, against the kerb, on the way the water runs, just upstream of the
//: crossing or the turn of the corner that it keeps dry.
export const DRAIN_PLACE = {
  reach_m: 8,        // the kerb a data point may belong to
  slide_m: 12,       // how far along the kerb it may be moved
  step_m: 0.5,
  half_m: 0.75,      // the drain's half length and a hand's width: this much kerb, whole and straight
  turn_m: 2.5,       // a corner's turn, for a drain, is never shorter than this along each kerb
  corner_m: 7,       // nearer than this to a corner's turn, both its streets' gutters are asked
  fall_worth_m: 8,   // metres of move that a metre of fall is worth, so the low side is chosen
  fall_most_m: 6,    // ... and no more than this many metres either way
  merge_m: 3,        // two on one kerb nearer than this are one
  box_m: 0.9,        // the walk a kerb inlet's box needs behind the kerb
  steep: 0.05,       // a gutter steeper than this runs past an opening with no grate
};
//: The type, by the kerb there: no opening in a kerb with no walk behind it for its box (one that is
//: let down never holds a drain, placeDrains); and on a steep gutter an opening has a grate in front of it.
export function drainForm(form, { box = true, grade = 0 } = {}, P = DRAIN_PLACE) {
  if (form === "round_grate" || form === "trench") return form;
  if (!box) return "grate";
  return form === "curb_opening" && grade > P.steep ? "curb_grate" : form;
}
/**
 * Where each drain stands. ``drains``: [{ x, z, form }]; ``kerb(x, z, reach)`` the kerb as drawn, null past it;
 * ``clear(x, z)`` whether the kerb at a point is whole there (no ramp, driveway, crossing, tree pit or post);
 * ``onRoad`` whether a point is roadway (null: the page does not say); ``height`` the ground; ``corners`` the corner pieces ([{ path: [{ p, n }], turns: [{ x, z, r }] }], or a turn by itself { x, z, r }). Returns a row for each drain:
 * { x, z, kerb, form, moved } or { out: why } where none is built ("merged", "no kerb", "no room").
 */
export function placeDrains(drains, { kerb, clear = () => true, onRoad = null, height = () => 0, corners = [], walkAt = () => true }, P = DRAIN_PLACE) {
  const cells = new Map(), at = (x, z) => `${Math.floor(x / 20)}:${Math.floor(z / 20)}`;
  // Each turn of each corner piece ([{ x, z, r }]), and where the street's kerb lies past it, for a drain to go to.
  const turns = corners.flatMap((c) => (c.turns || [c]).map((t) => ({ x: t.x, z: t.z, r: Math.max(t.r || 0, P.turn_m), ends: (c.path || []).filter(({ p }) => { const d = Math.hypot(p[0] - t.x, p[1] - t.z), r = Math.max(t.r || 0, P.turn_m) + 1; return d > r && d < r + 1.5; }).map(({ p }) => p) })));
  for (const c of turns) for (const [i, j] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 0], [0, 1], [1, -1], [1, 0], [1, 1]]) {
    const key = at(c.x + i * 20, c.z + j * 20); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(c);
  }
  const near = (x, z) => cells.get(at(x, z)) || [];
  const inTurn = (x, z, slack) => near(x, z).some((t) => Math.hypot(x - t.x, z - t.z) < t.r + slack);
  const same = (a, b) => a.nx * b.nx + a.nz * b.nz > 0.97;
  // The kerb whole and straight for a drain's length about a place on it.
  const stands = (k) => {
    for (const d of [-P.half_m, -P.half_m / 2, 0, P.half_m / 2, P.half_m]) {
      const x = k.x + k.ax * d, z = k.z + k.az * d, q = kerb(x, z, 0.3);
      if (!q || !same(q, k) || Math.hypot(q.x - x, q.z - z) > 0.12 || !clear(q.x, q.z)) return false;
    }
    if (onRoad && (!onRoad(k.x - k.nx * 0.5, k.z - k.nz * 0.5) || onRoad(k.x + k.nx * 0.35, k.z + k.nz * 0.35))) return false;
    return !inTurn(k.x, k.z, P.half_m);
  };
  const along = (k, into) => {
    for (const s of [1, -1]) {
      let q = k;
      for (let d = 0; d <= P.slide_m; d += P.step_m) {
        if (d || s > 0) into.push(q);
        const n = kerb(q.x + q.ax * P.step_m * s, q.z + q.az * P.step_m * s, 0.6);
        if (!n || !same(n, q)) break;
        q = n.ax * q.ax + n.az * q.az < 0 ? { ...n, ax: -n.ax, az: -n.az } : n;
      }
    }
  };
  const taken = [];
  return drains.map((d) => {
    const k0 = kerb(d.x, d.z, P.reach_m), kerbed = d.form !== "round_grate" && d.form !== "trench";
    if (!kerbed && !onRoad?.(d.x, d.z)) return { x: d.x, z: d.z, kerb: null, form: d.form, moved: 0 };
    if (!k0) return onRoad?.(d.x, d.z) ? { out: "no kerb" } : { x: d.x, z: d.z, kerb: null, form: kerbed ? "grate" : d.form, moved: 0 };
    const places = [];
    along(k0, places);
    for (const c of near(d.x, d.z)) {
      if (Math.hypot(c.x - d.x, c.z - d.z) > c.r + P.corner_m) continue;
      for (const p of c.ends) { const s = kerb(p[0], p[1], 0.8); if (s) along(s, places); }
    }
    let best = null, least = Infinity;
    const from = height(k0.x, k0.z);
    places.forEach((q) => {
      const cost = Math.hypot(q.x - k0.x, q.z - k0.z) + Math.max(-P.fall_most_m, Math.min(P.fall_most_m, (height(q.x, q.z) - from) * P.fall_worth_m));
      if (cost < least - 1e-6 && stands(q)) { least = cost; best = q; }
    });
    if (!best) return { out: "no room" };
    if (taken.some((t) => Math.hypot(t.x - best.x, t.z - best.z) < P.merge_m && same(t, best))) return { out: "merged" };
    taken.push(best);
    const grade = Math.abs(height(best.x + best.ax * 2, best.z + best.az * 2) - height(best.x - best.ax * 2, best.z - best.az * 2)) / 4;
    const form = drainForm(kerbed ? d.form : "curb_grate", { box: walkAt(best.x + best.nx * P.box_m, best.z + best.nz * P.box_m), grade }, P);
    return { x: best.x, z: best.z, kerb: best, form, moved: Math.hypot(best.x - d.x, best.z - d.z) };
  });
}

//: Which ways along the kerb water runs down to a drain: a side whose gutter rises away from it
//: drains into it. ``height(x, z)`` is the ground. Both when the street is flat (crowned and
//: pitched to it), neither only when the drain stands on a crest.
export function uphillSides(seat, height, run = SIZE.wetRun) {
  const h0 = height(seat.x, seat.z);
  const sides = [];
  for (const s of [1, -1]) {
    const h = height(seat.x + seat.ax * run * s, seat.z + seat.az * run * s);
    if (h - h0 > -0.02) sides.push({ side: s, rise: h - h0 });
  }
  return sides;
}

//: A ribbon down a polyline, ``width`` wide, at ``y(x, z)``: positions and indices.
export function ribbon(points, width, y) {
  const pos = [], idx = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    const [x, z] = points[i];
    const h = y(x, z);
    pos.push(x - dz * width / 2, h, z + dx * width / 2, x + dz * width / 2, h, z - dx * width / 2);
    // Wound to face up: seen from above, not culled as the underside.
    if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  return { pos, idx };
}

// -- textures ---------------------------------------------------------------------------------------------

function canvas(doc, w, h, draw) {
  if (!doc?.createElement) return null;
  const c = doc.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (!g) return null;
  draw(g, w, h);
  return c;
}

function grateTexture(THREE, doc) {
  const c = canvas(doc, 128, 64, (g, w, h) => {
    g.fillStyle = "#2b2926"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#070707";
    // Bars across the flow, the way a bicycle-safe grate's are.
    for (let x = 10; x < w - 8; x += 9) g.fillRect(x, 7, 5, h - 14);
    g.strokeStyle = "#3f3c37"; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
  });
  return c ? asColour(THREE, new THREE.CanvasTexture(c)) : null;
}

//: A painted canvas is colour, in sRGB: read as linear data it comes out washed pale (a cast
//: iron lid drawn silver).
function asColour(THREE, texture) {
  texture.anisotropy = 4;
  if ("colorSpace" in texture && THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function gutterTexture(THREE, doc) {
  const c = canvas(doc, 192, 32, (g, w, h) => {
    // (Warmer than the walk's squares, the kerb's top the same: the owner, 2026-12-20.)
    g.fillStyle = "#b0a48f"; g.fillRect(0, 0, w, h);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1400; i += 1) {
      const v = 130 + Math.floor(rnd() * 70);
      g.fillStyle = `rgba(${v},${v - 8},${v - 24},0.35)`;
      g.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1 + Math.floor(rnd() * 2), 1);
    }
    // The darker lip against the kerb, where grit lies. (No joint scored across the pan: one
    // every repeat read as lines ruled across the gutter, the owner, 2026-12-03.)
    g.fillStyle = "rgba(70,68,62,0.35)"; g.fillRect(0, 0, w, 3);
  });
  if (!c) return null;
  const t = asColour(THREE, new THREE.CanvasTexture(c));
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function lidTexture(THREE, doc, word) {
  const c = canvas(doc, 128, 128, (g, w) => {
    const r = w / 2;
    g.fillStyle = "#3b3935"; g.beginPath(); g.arc(r, r, r - 1, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#57534d"; g.lineWidth = 2;
    for (const k of [0.92, 0.72, 0.52]) { g.beginPath(); g.arc(r, r, r * k, 0, Math.PI * 2); g.stroke(); }
    // The cast pattern: a raised grid of little diamonds for grip.
    g.fillStyle = "#4c4944";
    for (let y = 8; y < w; y += 9) for (let x = 8; x < w; x += 9) {
      if (Math.hypot(x - r, y - r) > r * 0.88 || Math.abs(y - r) < 13) continue;
      g.fillRect(x - 2, y - 2, 4, 4);
    }
    g.fillStyle = "#6a665e"; g.font = "bold 17px Arial, Helvetica, sans-serif"; g.textAlign = "center";
    g.textBaseline = "middle"; g.fillText(word, r, r);
  });
  return c ? asColour(THREE, new THREE.CanvasTexture(c)) : null;
}

//: How far over the road the gutter pan is laid: clear of where the road's chords and its own
//: part on a hill (see the gutters, below).
export const GUTTER_LIFT_M = 0.03;
//: The gutter (docs/190, the owner, 2026-12-27): a strip of the walk's own concrete, darker and grainier, that goes
//: round each block without a break, level with the street. Only at a catch basin does it fall: the ground there is
//: let down ``deep_m`` in front of the grate, over a lip ``lip_m`` wide, and beside it the lip comes round in a quarter
//: circle to the kerb (``dishDepth``). The dish is real geometry under the road's top. It is seen through the asphalt
//: drawn over it by its depth, not by cutting the road: each vertex is given the depth of the road's surface along the
//: eye's own ray (``sunkenMaterial``), so it lies in the picture where a dip would and still goes behind a wheel, a
//: kerb or a wall exactly as paint on the road does. ``margin_m``: taken as that much deeper again, to clear the
//: road's own chords between its nodes. (docs/112 had it a channel 3.8 cm deep all along, broken at corners and crossings.)
export const GUTTER = { deep_m: 0.055, lip_m: 0.09, margin_m: 0.035, step_m: 0.08, columns: 9 };
//: How far under the road's top the strip is, ``along`` metres from a drain and ``across`` from the kerb.
export function dishDepth(along, across, G = GUTTER) {
  const in_m = SIZE.gutter - Math.hypot(Math.max(0, Math.abs(along) - SIZE.grateAlong / 2), Math.max(0, across));
  const t = Math.min(1, Math.max(0, in_m / G.lip_m));
  return G.deep_m * t * t * (3 - 2 * t);
}
//: How far out from the kerb a drain's dish comes, ``along`` metres from it: its quarter circles' edge.
export function dishEdge(along) {
  const d = Math.max(0, Math.abs(along) - SIZE.grateAlong / 2);
  return d < SIZE.gutter ? Math.sqrt(SIZE.gutter * SIZE.gutter - d * d) : 0;
}
//: How the runs of a gutter are joined round a block (``joinStrips``): the furthest two ends may be apart; how far
//: from the curve between them the road's edge is looked for; a vertex this often; how much of the way it must be found.
export const GUTTER_JOIN = { reach_m: 20, edge_m: 3, step_m: 0.4, found: 0.7, near_m: 1.5, round: 0.3 };
/**
 * Runs of the strip along streets and round corners ([[{ ex, ez, nx, nz, wide }...]...], n out of the road) as chains,
 * each going on round its block: an end and the next run's start are joined by a curve that lies on the road's edge.
 * ``edge(x, z, nx, nz)``: how far along (nx, nz) from there the road stops, or null.
 * Returns [{ samples, closed }]; a joined sample carries ``join``.
 */
export function joinStrips(runs, edge, J = GUTTER_JOIN) {
  // All one way round, with the walk on the one hand.
  const list = runs.filter((r) => r.length > 1).map((r) => {
    let way = 0;
    for (let i = 1; i < r.length; i += 1) way += (r[i].ex - r[i - 1].ex) * r[i].nz - (r[i].ez - r[i - 1].ez) * r[i].nx;
    return way < 0 ? [...r].reverse() : r;
  });
  const tangent = (r, end) => {
    // (Over a metre or so: the last step of a run may be a few centimetres.)
    const n = r.length, a = end ? r[n - 1] : r[0];
    for (let k = 1; k < n; k += 1) { const b = end ? r[n - 1 - k] : r[k], d = Math.hypot(a.ex - b.ex, a.ez - b.ez); if (d > 0.8 || k === n - 1) { const s = end ? 1 / d : -1 / d; return d ? [(a.ex - b.ex) * s, (a.ez - b.ez) * s] : [a.nz, -a.nx]; } }
    return [a.nz, -a.nx];
  };
  const starts = new Map(), cell = J.reach_m, key = (x, z) => `${Math.floor(x / cell)}:${Math.floor(z / cell)}`;
  list.forEach((r, i) => { const k = key(r[0].ex, r[0].ez); if (!starts.has(k)) starts.set(k, []); starts.get(k).push(i); });
  const curve = (a, ta, b, tb, d) => {
    const n = Math.max(1, Math.ceil(d * 1.2 / J.step_m)), out = [];
    let found = 0;
    for (let k = 1; k < n; k += 1) {
      const t = k / n, t2 = t * t, t3 = t2 * t, h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2], g = [6 * t2 - 6 * t, 3 * t2 - 4 * t + 1, 6 * t - 6 * t2, 3 * t2 - 2 * t];
      const at = (p, u, q, v, w) => p * w[0] + u * d * w[1] + q * w[2] + v * d * w[3];
      const x = at(a.ex, ta[0], b.ex, tb[0], h), z = at(a.ez, ta[1], b.ez, tb[1], h), dx = at(a.ex, ta[0], b.ex, tb[0], g), dz = at(a.ez, ta[1], b.ez, tb[1], g), l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l, off = edge(x, z, nx, nz);
      if (off !== null) found += 1;
      out.push({ ex: x, ez: z, nx, nz, off, wide: a.wide + (b.wide - a.wide) * t, join: true });
    }
    if (out.length && d > J.near_m && found < out.length * J.found) return null;
    // On the road's edge, eased from one to the next, and onto the two runs at its ends.
    let last = 0;
    for (const s of out) if (s.off === null) s.off = last; else last = s.off;
    for (let pass = 0; pass < 4; pass += 1) { const was = [0, ...out.map((s) => s.off), 0]; out.forEach((s, i) => { s.off = (was[i] + 2 * was[i + 1] + was[i + 2]) / 4; }); }
    for (const s of out) { s.ex += s.nx * s.off; s.ez += s.nz * s.off; delete s.off; }
    return out;
  };
  const wanted = [];
  list.forEach((r, i) => {
    const a = r[r.length - 1], ta = tangent(r, true), cx = Math.floor(a.ex / cell), cz = Math.floor(a.ez / cell);
    for (let u = -1; u <= 1; u += 1) for (let v = -1; v <= 1; v += 1) for (const j of starts.get(`${cx + u}:${cz + v}`) || []) {
      const b = list[j][0], tb = tangent(list[j], false), dx = b.ex - a.ex, dz = b.ez - a.ez, d = Math.hypot(dx, dz);
      if (d > J.reach_m || (i === j && r.length < 8)) continue;
      // (Ahead of the one and behind the other, unless they all but touch.)
      if (d > J.near_m && (dx * ta[0] + dz * ta[1] < -0.2 * d || dx * tb[0] + dz * tb[1] < -0.2 * d)) continue;
      wanted.push({ i, j, d, cost: d * (1.6 - 0.6 * (ta[0] * tb[0] + ta[1] * tb[1])), a, b, ta, tb });
    }
  });
  wanted.sort((p, q) => p.cost - q.cost);
  const next = new Map(), before = new Map();
  for (const w of wanted) {
    if (next.has(w.i) || before.has(w.j)) continue;
    const path = w.d < 0.05 ? [] : curve(w.a, w.ta, w.b, w.tb, w.d);
    if (!path) continue;
    next.set(w.i, { j: w.j, path }); before.set(w.j, w.i);
  }
  const chains = [], done = new Set();
  const walk = (from) => {
    const samples = [];
    let i = from, closed = false;
    for (;;) {
      done.add(i); samples.push(...list[i].map((s) => ({ ...s })));
      const n = next.get(i);
      if (!n) break;
      samples.push(...n.path);
      if (n.j === from) { closed = true; break; }
      if (done.has(n.j)) break;
      i = n.j;
    }
    chains.push({ samples: smoothed(samples, closed, J), closed });
  };
  list.forEach((_, i) => { if (!before.has(i)) walk(i); });
  list.forEach((_, i) => { if (!done.has(i)) walk(i); });
  return chains;
}
//: A chain with no hard corner in it: points on one place dropped, and round each turn sharper than ``round`` (rad) a
//: curve through the points about it.
function smoothed(samples, closed, J) {
  let s = samples.filter((p, i) => !i || Math.hypot(p.ex - samples[i - 1].ex, p.ez - samples[i - 1].ez) > 0.05);
  if (closed && s.length > 2 && Math.hypot(s[0].ex - s[s.length - 1].ex, s[0].ez - s[s.length - 1].ez) <= 0.05) s.pop();
  for (let pass = 0; pass < 12; pass += 1) {
    const n = s.length, hard = new Set();
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i += 1) {
      const a = s[(i + n - 1) % n], b = s[i], c = s[(i + 1) % n], ux = b.ex - a.ex, uz = b.ez - a.ez, vx = c.ex - b.ex, vz = c.ez - b.ez;
      if (Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)) > J.round) hard.add(i);
    }
    if (!hard.size) break;
    // (Cut across, as a paver's string would be: each hard corner becomes two half as hard.)
    const out = [];
    s.forEach((b, i) => {
      if (!hard.has(i)) { out.push(b); return; }
      const a = s[(i + n - 1) % n], c = s[(i + 1) % n], ka = Math.min(0.5, 0.6 / (Math.hypot(b.ex - a.ex, b.ez - a.ez) || 1)) * 0.5, kc = Math.min(0.5, 0.6 / (Math.hypot(b.ex - c.ex, b.ez - c.ez) || 1)) * 0.5;
      const mix = (q, k) => ({ ...b, ex: b.ex + (q.ex - b.ex) * k, ez: b.ez + (q.ez - b.ez) * k, wide: b.wide + (q.wide - b.wide) * k });
      out.push(mix(a, ka), mix(c, kc));
    });
    s = out;
  }
  // The way out of the road at each point, from the line itself.
  const n = s.length;
  return s.map((p, i) => {
    const a = s[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = s[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], dx = b.ex - a.ex, dz = b.ez - a.ez, l = Math.hypot(dx, dz);
    return l > 1e-6 ? { ...p, nx: -dz / l, nz: dx / l } : p;
  });
}
//: A material whose surface lies under the road's top and is seen through it: a vertex
//: ``kbSink`` metres down (an attribute, with ``sink`` more for every vertex) is drawn where it
//: is and given the depth it would have on the road's surface along the same ray.
export function sunkenMaterial(material, sink = 0, G = GUTTER) {
  const u = { value: sink + G.margin_m };
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    if (!shader.vertexShader.includes("#include <project_vertex>") || !shader.vertexShader.includes("#include <logdepthbuf_vertex>")) return;
    shader.uniforms.kbSinkU = u;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float kbSink; uniform float kbSinkU;")
      .replace("#include <logdepthbuf_vertex>", `#include <logdepthbuf_vertex>
{
  vec3 kbV = normalize(mvPosition.xyz);
  vec3 kbUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float kbPull = min((kbSink + kbSinkU) / max(abs(dot(kbV, kbUp)), 0.03), 3.0);
  #ifdef USE_LOGDEPTHBUF
    #ifdef USE_LOGDEPTHBUF_EXT
      vFragDepth = max(1.0 + gl_Position.w - kbPull * max(-kbV.z, 0.0), 1.0001);
    #endif
  #else
    vec4 kbNear = projectionMatrix * vec4(mvPosition.xyz - kbV * kbPull, 1.0);
    gl_Position.z = kbNear.z / kbNear.w * gl_Position.w;
  #endif
}`);
  };
  // (With the material's own key: the strip is concrete by the page's near finish and a grate is not, and one key was one program.)
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = function () { return `${key.call(this)}|kbSunken`; };
  material.userData = { ...material.userData, sunken: true, sink };
  return material;
}
//: How far a gutter sample may be moved to reach the kerb the page drew (m).
export const GUTTER_SNAP_M = 1.2;
//: How far past a kerb the roadway may come back for that kerb to be an island's (m): a median
//: or a traffic island has no gutter pan of its own -- a pan laid along one was a flat olive strip
//: down the middle of Lombard Street and over Richardson Avenue's centre lines (2026-11-22).
export const ISLAND_REACH_M = 4;
//: Is the kerb at (x, z), facing out of the road along (nx, nz), an island's: roadway again
//: within ISLAND_REACH_M behind it?
export function islandKerb(onRoad, x, z, nx, nz, reach = ISLAND_REACH_M) {
  for (let d = 1; d <= reach + 1e-9; d += 0.75) if (onRoad(x + nx * d, z + nz * d, 0)) return true;
  return false;
}
//: The strip's picture where the page gives it none (a test, another page), a tile this long (m).
export const GUTTER_JOINT_M = 3;
//: How far the wet line leading to a drain may be from the kerb the page drew and still go on (m).
export const WET_KERB_M = 0.6;

//: Kerb segments ([ax, az, bx, bz, half]) as blocks: runs that go straight on, end to start,
//: at one width -- a street between two corners, however many pieces its line is drawn in.
export function kerbBlocks(segments, { turn = 0.07, gap = 0.6 } = {}) {
  const blocks = [];
  let block = null, last = null;
  for (const seg of segments) {
    const [ax, az, bx, bz, half] = seg, len = Math.hypot(bx - ax, bz - az);
    if (!(len > 0)) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len;
    const on = last && Math.hypot(ax - last.bx, az - last.bz) < gap && Math.abs(half - last.half) < 0.6
      && ux * last.ux + uz * last.uz > Math.cos(turn);
    if (!on) { block = []; blocks.push(block); }
    block.push(seg);
    last = { bx, bz, ux, uz, half };
  }
  return blocks;
}
//: How far out from a street's middle its kerb stands: the first place, going out from 2.5 m
//: inside the nominal half-width to 2.5 m beyond it, where ``road(o)`` (is it roadway, o metres
//: out?) stops being true -- to a tenth of a metre -- or null where the roadway does not stop
//: (a junction's mouth) or is not there.
export function kerbOffset(road, half, reach = 2.5) {
  let o = Math.max(0.6, half - reach);
  if (!road(o)) return null;
  for (o += 0.5; o <= half + reach + 1e-9; o += 0.5) {
    if (road(o)) continue;
    let lo = o - 0.5, hi = o;
    while (hi - lo > 0.1) { const mid = (lo + hi) / 2; if (road(mid)) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }
  return null;
}
//: Which samples of a kerb's line carry the gutter: the kerbed ones, with breaks of up to
//: ``fill`` samples between two kerbed stretches closed (a driveway, a sample that fell on the
//: wrong side of a wobble), and stretches shorter than ``least`` left out (a scrap is not a gutter).
export function gutterRuns(kerbed, { fill = 9, least = 5 } = {}) {
  const keep = kerbed.map(Boolean), n = keep.length;
  for (let i = 0; i < n;) {
    if (keep[i]) { i += 1; continue; }
    let j = i;
    while (j < n && !keep[j]) j += 1;
    if (i > 0 && j < n && j - i <= fill) for (let k = i; k < j; k += 1) keep[k] = true;
    i = j;
  }
  for (let i = 0; i < n;) {
    if (!keep[i]) { i += 1; continue; }
    let j = i;
    while (j < n && keep[j]) j += 1;
    if (j - i < least) for (let k = i; k < j; k += 1) keep[k] = false;
    i = j;
  }
  return keep;
}

// -- the drawing ------------------------------------------------------------------------------------------

export function buildWaterworks(THREE, tiles, {
  place, ground, roadTop = 0.06, kerbH = 0.126, kerb = () => null, onRoad: roadway = null, postNear = () => false,
  wet = () => false, kerbSegments = () => [], inArea = () => true, document: doc = globalThis.document,
  headset = false, gutterSeen = () => true, kerbLow = () => false, corners = [], walkAt = () => true,
  cleared = () => false, gutterLook = null,
} = {}) {
  const group = new THREE.Group(), onRoad = roadway || (() => false);
  group.name = "waterworks";
  const routesOf = new Map();
  const counts = { gutter_dishes: 0, drains_in_gutter: 0, streams: 0, drains: 0, lids: 0, lids_inferred: 0, gutters_m: 0, tanks: 0, towers: 0,
    clarifiers: 0, digesters: 0, basins: 0, plants: 0, underground: 0 };
  const forms = {};
  const near = [];
  const textures = [];
  const keep = (t) => { if (t) textures.push(t); return t; };
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra });
  const ironMat = std(COLOUR.iron, { roughness: 0.75, metalness: 0.15 });
  const slotMat = std(COLOUR.slot, { roughness: 1 });
  const grateMap = keep(grateTexture(THREE, doc));
  const grateMat = std(grateMap ? 0xffffff : COLOUR.iron, { map: grateMap, roughness: 0.75, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const apronMat = std(COLOUR.apron, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
  const lidMats = {};
  const lidMat = (system) => {
    const word = system === "storm" ? "STORM" : system === "water" ? "WATER" : "SEWER";
    if (!lidMats[word]) {
      const map = keep(lidTexture(THREE, doc, word));
      lidMats[word] = std(map ? 0xffffff : COLOUR.iron, { map, roughness: 0.75, metalness: 0.15 });
    }
    return lidMats[word];
  };
  const level = (x, z) => ground(x, z);
  const surfaceAt = (x, z) => {
    if (onRoad(x, z)) return level(x, z) + roadTop;
    const k = kerb(x, z, 6);
    return level(x, z) + (k ? roadTop + kerbH : 0.03);
  };

  const all = (key) => tiles.flatMap((t) => (Array.isArray(t?.[key]) ? t[key].map((row) => [row, t]) : []));

  // ---- streams --------------------------------------------------------------------------------------
  const streamPos = { creek: [], river: [], dry: [], bank: [] };
  const streamIdx = { creek: [], river: [], dry: [], bank: [] };
  const push = (key, { pos, idx }) => {
    const base = streamPos[key].length / 3;
    streamPos[key].push(...pos);
    for (const i of idx) streamIdx[key].push(base + i);
  };
  for (const [s] of all("streams")) {
    if (s.under || !Array.isArray(s.c)) continue;
    const pts = s.c.map(([lon, lat]) => { const p = place(lon, lat); return [p.x, p.z]; });
    // A run in the open: off the roads (a creek under a street is in its culvert) and out of
    // water the map already draws (a river between its mapped banks).
    let run = [];
    const flush = () => {
      if (run.length >= 2) {
        const w = Math.max(0.6, Math.min(s.w || 2, 40));
        const key = s.intermittent ? "dry" : w >= 8 ? "river" : "creek";
        push("bank", ribbon(run, w + Math.min(2.4, 0.6 + w * 0.4), (x, z) => level(x, z) + 0.035));
        push(key, ribbon(run, w, (x, z) => level(x, z) + 0.05));
        counts.streams += 1;
      }
      run = [];
    };
    for (let i = 0; i < pts.length; i += 1) {
      const [x, z] = pts[i];
      if (i) {   // densify, so the bed follows the ground between mapped points
        const [px, pz] = pts[i - 1];
        const n = Math.min(40, Math.floor(Math.hypot(x - px, z - pz) / 4));
        for (let k = 1; k < n; k += 1) {
          const qx = px + (x - px) * k / n, qz = pz + (z - pz) * k / n;
          if (!inArea(qx, qz) || onRoad(qx, qz) || wet(qx, qz)) flush(); else run.push([qx, qz]);
        }
      }
      if (!inArea(x, z) || onRoad(x, z) || wet(x, z)) flush(); else run.push([x, z]);
    }
    flush();
  }
  const streamMat = {
    creek: std(COLOUR.creek, { roughness: 0.25, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2 }),
    river: std(COLOUR.river, { roughness: 0.2, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2 }),
    dry: std(COLOUR.dry, { roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }),
    bank: std(COLOUR.bank, { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }),
  };
  for (const key of ["bank", "dry", "creek", "river"]) {
    if (!streamIdx[key].length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(streamPos[key], 3));
    g.setIndex(streamIdx[key]);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, streamMat[key]);
    mesh.name = `waterworks-stream-${key}`;
    mesh.userData = { surface: key === "bank" ? "waterworks:stream_bank" : "waterworks:stream" };
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---- where each drain stands (first: a gutter is dished to its drain) -----------------------------------
  const seats = [], mapped = [];
  for (const [d, tile] of all("drains")) { const p = place(d.p[0], d.p[1]); if (inArea(p.x, p.z)) mapped.push({ x: p.x, z: p.z, form: d.f, d, tile }); }
  const stood = placeDrains(mapped, { kerb, onRoad: roadway && ((x, z) => roadway(x, z, 0)), height: level, corners, walkAt,
    clear: (x, z) => !kerbLow(x, z) && !postNear(x, z, POST_CLEAR_M) });
  counts.left_out = {};
  stood.forEach((s, i) => {
    const { d, tile, x, z } = mapped[i];
    if (s.out) { counts.left_out[s.out] = (counts.left_out[s.out] || 0) + 1; return; }
    if (s.moved > 1) counts.moved = (counts.moved || 0) + 1;
    seats.push({ d: { ...d, f: s.form }, tile, from: [x, z], seat: seatDrain(s.form, s.x, s.z, s.kerb) });
  });
  const dishCells = new Map();
  for (const { d, seat } of seats) {
    if (!seat.atKerb || d.f === "round_grate" || d.f === "trench") continue;
    const key = `${Math.floor(seat.kx / 4)}:${Math.floor(seat.kz / 4)}`;
    if (!dishCells.has(key)) dishCells.set(key, []);
    dishCells.get(key).push(seat);
  }
  counts.gutter_dishes = [...dishCells.values()].reduce((n, list) => n + list.length, 0);
  // ---- gutters: a concrete pan along every kerb, falling to the kerb ---------------------------------------
  if (!headset) {
    const pos = [], idx = [], uv = [], sink = [];
    //: Whether a place on a kerb is a corner's own (its strip is laid with it).
    const cornerCells = new Map();
    for (const c of corners) for (const { p } of c.path || []) for (const i of [-2, -1, 0, 1, 2]) for (const j of [-2, -1, 0, 1, 2]) {
      const key = `${Math.floor(p[0]) + i}:${Math.floor(p[1]) + j}`; if (!cornerCells.has(key)) cornerCells.set(key, new Set()); cornerCells.get(key).add(c);
    }
    //: (A hand or two beside its line as well: the street's own middle line of a block runs through a walk that stands
    //: out there, or lies in the road before one that stands back.)
    const onCorner = (x, z, nx, nz) => {
      for (const c of cornerCells.get(`${Math.floor(x)}:${Math.floor(z)}`) || []) for (let i = 1; i < c.path.length; i += 1) {
        const [a, b] = [c.path[i - 1].p, c.path[i].p], ux = b[0] - a[0], uz = b[1] - a[1], L = Math.hypot(ux, uz) || 1, s = ((x - a[0]) * ux + (z - a[1]) * uz) / L;
        if (s > -0.05 && s < L + 0.05 && Math.abs(((x - a[0]) * uz - (z - a[1]) * ux) / L) < 1.5 && c.path[i].n[0] * nx + c.path[i].n[1] * nz > 0.7) return true;
      }
      return false;
    };
    //: The runs of strip found, to be joined round their blocks: ``samples`` ([{ ex, ez, nx, nz, narrow or wide }]), broken where ``laid`` says no.
    const strips = [];
    const layStrip = (samples, laid) => {
      let run = [];
      const done = () => {
        // (The width most of the samples about it have, eased: a verdict of the photograph's for a few metres was a notch.)
        if (run.length > 1) {
          const mean = (list, i, r) => { let sum = 0, n = 0; for (let k = Math.max(0, i - r); k <= Math.min(list.length - 1, i + r); k += 1) { sum += list[k]; n += 1; } return sum / n; };
          const most = run.map((s) => (s.narrow ? 0 : 1)).map((_, i, all) => (mean(all, i, 8) >= 0.5 ? SIZE.gutter : SIZE.strip));
          strips.push(run.map((s, i) => ({ ex: s.ex, ez: s.ez, nx: s.nx, nz: s.nz, wide: s.wide ?? mean(most, i, 2) })));
        }
        run = [];
      };
      // (A break closed over samples that found no drawn kerb is still left open here: they lie
      // where the line was, not on a kerb, out in the road round a bulb.)
      samples.forEach((s, i) => {
        if (!laid(s, i)) { done(); return; }
        const last = run[run.length - 1];
        // (Two samples at one place, where one piece of the block ends and the next begins.)
        if (!last || Math.hypot(s.ex - last.ex, s.ez - last.ez) >= 0.05) run.push(s);
      });
      done();
    };
    //: How far from (x, z) along (nx, nz) the roadway stops: road on the near side, none on the far; the nearest such place.
    //: (Ground a corner's old walk was taken back from is road, though the street's own line says kerb there.)
    const isRoad = (x, z) => onRoad(x, z, 0) || cleared(x, z);
    const roadEdge = (x, z, nx, nz) => {
      let best = null, was = isRoad(x - nx * GUTTER_JOIN.edge_m, z - nz * GUTTER_JOIN.edge_m);
      for (let o = 0.25 - GUTTER_JOIN.edge_m; o <= GUTTER_JOIN.edge_m; o += 0.25) {
        const is = isRoad(x + nx * o, z + nz * o);
        if (was && !is) { let lo = o - 0.25, hi = o; while (hi - lo > 0.03) { const mid = (lo + hi) / 2; if (isRoad(x + nx * mid, z + nz * mid)) lo = mid; else hi = mid; } if (best === null || Math.abs(lo) < Math.abs(best)) best = lo; }
        was = is;
      }
      return best;
    };
    //: A chain of the strip, level with the road, and let down at each drain that stands on it.
    const layChain = ({ samples, closed }) => {
      if (samples.length < 2) return;
      const pts = closed ? [...samples, samples[0]] : samples, at = [0];
      for (let i = 1; i < pts.length; i += 1) at.push(at[i - 1] + Math.hypot(pts[i].ex - pts[i - 1].ex, pts[i].ez - pts[i - 1].ez));
      const total = at[at.length - 1];
      // The drains on it: each at its place along the chain.
      const dishes = [], half = SIZE.grateAlong / 2 + SIZE.gutter + 0.04;
      for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1], b = pts[i], L = at[i] - at[i - 1], near = new Set();
        for (const p of [a, b]) for (let u = -1; u <= 1; u += 1) for (let v = -1; v <= 1; v += 1) for (const seat of dishCells.get(`${Math.floor(p.ex / 4) + u}:${Math.floor(p.ez / 4) + v}`) || []) near.add(seat);
        for (const seat of near) {
          const t = ((seat.kx - a.ex) * (b.ex - a.ex) + (seat.kz - a.ez) * (b.ez - a.ez)) / (L * L || 1);
          if (t < 0 || t >= 1 || Math.hypot(a.ex + (b.ex - a.ex) * t - seat.kx, a.ez + (b.ez - a.ez) * t - seat.kz) > 0.5 || a.nx * seat.nx + a.nz * seat.nz < 0.7) continue;
          dishes.push(at[i - 1] + L * t); seat.pan = a.wide + (b.wide - a.wide) * t;
        }
      }
      const stations = at.map((d, i) => ({ d, i }));
      for (const c of dishes) for (let d = Math.max(0, c - half); d <= Math.min(total, c + half); d += GUTTER.step_m) stations.push({ d, fine: true });
      stations.sort((p, q) => p.d - q.d);
      let row = null, k = 0;
      for (const { d } of stations) {
        if (row && d - row.d < 0.02 && d < total) continue;
        while (k < pts.length - 2 && at[k + 1] < d) k += 1;
        const a = pts[k], b = pts[k + 1], t = Math.min(1, Math.max(0, (d - at[k]) / (at[k + 1] - at[k] || 1))), mix = (key) => a[key] + (b[key] - a[key]) * t;
        const x = mix("ex"), z = mix("ez"), nl = Math.hypot(mix("nx"), mix("nz")) || 1, nx = mix("nx") / nl, nz = mix("nz") / nl;
        const here = dishes.filter((c) => Math.abs(d - c) <= half + 1e-6), wide = Math.max(mix("wide"), ...here.map((c) => dishEdge(d - c)));
        const first = pos.length / 3, cols = here.length ? GUTTER.columns : 1, y0 = level(x, z) + roadTop + 0.002, y1 = level(x - nx * wide, z - nz * wide) + roadTop + 0.002;
        // (From a finger's width under the kerb's foot, so no line of road shows between the two.)
        const put = (o, deep) => { const px = x - nx * o, pz = z - nz * o; pos.push(px, y0 + (y1 - y0) * Math.max(0, o / wide) - deep, pz); sink.push(deep); const m = gutterLook?.uv_m || GUTTER_JOINT_M; uv.push(px / m, pz / m); };
        const deepAt = (o) => here.reduce((m, c) => Math.max(m, dishDepth(d - c, o)), 0);
        put(-0.03, 0);
        if (here.length) for (let c = 0; c <= cols; c += 1) put(wide * c / cols, deepAt(wide * c / cols)); else put(wide, 0);
        const now = { d, first, last: pos.length / 3 - 1, fine: here.length > 0 };
        if (row) {
          if (row.fine && now.fine) for (let c = 0; c < now.last - now.first; c += 1) { const p = row.first + c, q = now.first + c; idx.push(p, p + 1, q, q, p + 1, q + 1); }
          else idx.push(row.first, row.last, now.first, now.first, row.last, now.last);
          counts.gutters_m += d - row.d;
          if (wide < (SIZE.strip + SIZE.gutter) / 2) counts.strips_m = (counts.strips_m || 0) + d - row.d;
        }
        row = now;
      }
      counts.gutter_chains = (counts.gutter_chains || 0) + 1;
      if (closed) counts.gutter_loops = (counts.gutter_loops || 0) + 1;
    };
    // A metre a vertex, half the terrain grid's step, and a hand's width over the ground. The
    // road under it is cut on the terrain grid and runs straight between its nodes; the pan,
    // sampled every two metres at a few millimetres over the ground, ran straight between points
    // of its own, and on a hill the two crossed: the asphalt came up through the pan in patches
    // and the grey strip along the kerb was left in jagged pieces (Walnut Street by the Oxford
    // Tract). Over the road by GUTTER_LIFT_M it clears the road's own chords; a pan is flush with
    // the road, and three centimetres under a thirteen-centimetre kerb does not read as a step.
    const step = 1;
    // A gutter is one straight strip along a block, beside the kerb, from one corner to the
    // next. It was laid sample by sample at the street's nominal half-width, kept or dropped at
    // each by whether the roadway happened to stop just there: where the drawn kerb stood a
    // little further out or in than the nominal line the pan came and went every metre or two
    // -- 2,385 pieces along the Marina's kerbs, with ragged ends (2026-11-19). Now, for each run
    // of street that goes straight on (a block), the kerb's real distance out is found at every
    // few metres, their middle one taken for the whole block, and the pan laid on that line;
    // breaks shorter than a driveway or two are closed and scraps shorter than a car left out.
    for (const block of kerbBlocks(kerbSegments())) {
      for (const side of [1, -1]) {
        // The kerb's distance from the street's middle, measured along the block.
        const found = [];
        for (const [ax, az, bx, bz, half] of block) {
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 1 || half < 1.2) continue;
          const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz * side, nz = ux * side;
          for (let t = Math.min(1.5, len / 2); t < len; t += 3) {
            const e = kerbOffset((o) => onRoad(ax + ux * t + nx * o, az + uz * t + nz * o, 0.3), half);
            if (e !== null && inArea(ax + ux * t + nx * e, az + uz * t + nz * e)) found.push(e);
          }
        }
        // (Where the roadway cannot be asked for -- a page that gives none -- the nominal line,
        // as before.)
        const measured = found.length >= 2;
        if (!measured) for (const seg of block) found.push(seg[4]);
        if (!found.length) continue;
        found.sort((a, b) => a - b);
        const out = found[Math.floor(found.length / 2)];
        // Where the kerb is there at all (not across a junction's mouth), a metre at a time.
        // Each sample is then put on the kerb the page DREW (``kerb``: the nearest point of a
        // drawn carriageway edge and the way out of the road there), not on the line the
        // roadway test gave: that test is asked with 0.3 m of slack, and the block's middle
        // offset is not the kerb where the kerb wanders, so the pan lay up to half a metre out
        // in the road with a strip of asphalt between it and the kerb -- a second, pale kerb in
        // the street (Chestnut Street, 2026-11-22) -- and where the kerb stepped out round a bus
        // stop it ran straight on across the bus box. On the drawn kerb it turns with it; where
        // no drawn kerb faces this side within reach, there is no pan.
        const samples = [];
        let snapped = 0;
        for (const [ax, az, bx, bz, half] of block) {
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 1 || half < 1.2) continue;
          const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz * side, nz = ux * side;
          const n = Math.max(1, Math.ceil(len / step));
          for (let i = 0; i <= n; i += 1) {
            const t = Math.min(len, i * step), ex = ax + ux * t + nx * out, ez = az + uz * t + nz * out;
            const k = kerb(ex, ez, GUTTER_SNAP_M);
            const facing = k && Number.isFinite(k.x) && Number.isFinite(k.nx) && k.nx * nx + k.nz * nz > 0.8
              && Math.hypot(k.x - ex, k.z - ez) <= GUTTER_SNAP_M;
            if (facing) snapped += 1;
            const s = facing
              ? { ex: k.x, ez: k.z, nx: k.nx, nz: k.nz, onKerb: true, kerbed: inArea(k.x, k.z) }
              : { ex, ez, nx, nz, onKerb: false, kerbed: inArea(ex, ez) && !onRoad(ex + nx * 0.45, ez + nz * 0.45, 0.3) && (!measured || onRoad(ex - nx * 0.6, ez - nz * 0.6, 0.3)) };
            // (A median's or an island's kerb: no pan.)
            if (s.kerbed && measured && islandKerb(onRoad, s.ex, s.ez, s.nx, s.nz)) s.kerbed = false;
            samples.push(s);
          }
        }
        // (A page that draws kerbs: only the samples on one carry the pan. One that gives none --
        // a test, the headset's -- keeps the line as found.)
        if (snapped) for (const s of samples) if (!s.onKerb) s.kerbed = false;
        // Where the photograph shows a pan (``gutterSeen``) it is the 18 inch pan; along every
        // other kerb an 8 inch strip of the same warm concrete up to it (``SIZE.strip``, the
        // owner, 2026-12-20), so the road always meets the walk on a strip and never raw.
        for (const s of samples) if (s.kerbed && !gutterSeen(s.ex, s.ez)) s.narrow = true;
        const keep = gutterRuns(samples.map((s) => s.kerbed));
        // (Round a corner laid as one piece the pan goes with its kerb, below. Where the walk behind this line was
        // taken back to that kerb, ``cleared``, the line's own pan lay alone in the road: seen at (-1240, -818), 2026-12-27.)
        layStrip(samples, (s, i) => keep[i] && (!snapped || s.onKerb) && !onCorner(s.ex, s.ez, s.nx, s.nz) && !cleared(s.ex + s.nx * 0.3, s.ez + s.nz * 0.3));
      }
    }
    for (const c of corners) {
      // One strip round the corner, from the width of one street's pan to the other's along it.
      const list = (c.path || []).map(({ p, n }) => ({ ex: p[0], ez: p[1], nx: n[0], nz: n[1] })), first = list[0], last = list[list.length - 1];
      if (!first || !(inArea(first.ex, first.ez) || inArea(last.ex, last.ez))) continue;
      const wide = [first, last].map((s) => (gutterSeen(s.ex, s.ez) ? SIZE.gutter : SIZE.strip));
      let way = 0;
      const far = list.map((s, i) => (way += i ? Math.hypot(s.ex - list[i - 1].ex, s.ez - list[i - 1].ez) : 0));
      list.forEach((s, i) => { s.wide = wide[0] + (wide[1] - wide[0]) * far[i] / (way || 1); });
      layStrip(list, () => true);
      counts.corner_gutters = (counts.corner_gutters || 0) + 1;
    }
    // Round each block in one piece: past a crossing's ramp, a corner left as the streets draw it, a scrap of kerb missed.
    const chains = joinStrips(strips, roadway ? roadEdge : () => null);
    for (const c of chains) layChain(c);
    counts.gutter_joins = strips.length - chains.filter((c) => !c.closed).length;
    counts.gutter_open = chains.filter((c) => !c.closed).slice(0, 200).map(({ samples: [a], samples }) => { const b = samples[samples.length - 1]; return [a.ex, a.ez, b.ex, b.ez].map((v) => +v.toFixed(1)); });
    if (idx.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute("kbSink", new THREE.Float32BufferAttribute(sink, 1));
      g.setIndex(idx);
      g.computeVertexNormals();
      // Drawn over the road without writing depth, before the drains: a grate or a lid always
      // lies on the pan, never under it, whatever a few millimetres of interpolation say.
      // (``gutterLook``: the page's own walk concrete, darker and coarser -- its picture, tint and near finish.)
      const panMap = gutterLook ? gutterLook.map : keep(gutterTexture(THREE, doc));
      const material = std(gutterLook ? gutterLook.color : panMap ? 0xffffff : COLOUR.gutter,
        { map: panMap, polygonOffset: true, polygonOffsetFactor: -1, depthWrite: false, side: THREE.DoubleSide });
      if (gutterLook) { material.roughness = 0.95; material.userData.nearSurface = gutterLook.near; }
      const mesh = new THREE.Mesh(g, sunkenMaterial(material));
      mesh.renderOrder = 1;
      mesh.name = "waterworks-gutters";
      mesh.userData = { surface: "waterworks:gutter" };
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  // ---- drains and lids --------------------------------------------------------------------------------------
  const placed = { grate: [], sunkGrate: [], round: [], trench: [], slot: [], lip: [], apron: [], lid: {} };
  const wetPos = [], wetIdx = [], wetSink = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), s3 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const pose = (x, y, z, yaw, sx, sy, sz, lean = 0) => {
    e.set(lean, yaw, 0, "YXZ"); q.setFromEuler(e);
    return m4.compose(v3.set(x, y, z), q, s3.set(sx, sy, sz)).clone();
  };
  const routeText = (row, tile) => {
    const r = Number.isInteger(row.r) ? tile.routes?.[row.r] : null;
    return r || null;
  };
  //: What the Nearby panel says of it: what it rests on, and where its water goes.
  const basisText = (row, route) => [row.inferred ? "inferred (a lid at the junction; not published)" : "mapped",
    route?.to && `drains to ${route.to}`].filter(Boolean).join(" · ");
  const tag = (matrix, text) => Object.assign(matrix, { basis: text });
  for (const { d, tile, seat, from } of seats) {
    const yaw = Math.atan2(-seat.az, seat.ax);
    const road = level(seat.x, seat.z) + roadTop;
    // On a strip that was laid, the drain is in its dish.
    const onPan = Boolean(seat.pan), flowLine = GUTTER.deep_m;
    forms[d.f] = (forms[d.f] || 0) + 1;
    counts.drains += 1;
    const route = routeText(d, tile), basis = basisText(d, route);
    near.push({ x: seat.x, z: seat.z, kind: "drain", form: d.f, id: d.id, system: d.s, route, from, kerb: seat.atKerb ? [seat.kx, seat.kz, seat.nx, seat.nz] : null });
    if (seat.atKerb && (d.f === "curb_grate" || d.f === "curb_opening")) {
      // The opening in the kerb face, and the angle iron over it.
      // It lies on the kerb's battered face, a centimetre proud of it, leaning with it: a box
      // stood across the kerb line showed as a black block 14 cm out in the gutter (docs/184).
      // (On a pan the mouth reaches down to the dished flow line under the road's top.)
      const down = onPan ? flowLine : 0, tall = SIZE.openingH + down, mid = (SIZE.openingH - down) / 2;
      const face = (h) => -KERB_BATTER * Math.max(0, kerbH - 0.025 - h);
      const lean = Math.atan(KERB_BATTER) * Math.sign(-seat.az * seat.nx + seat.ax * seat.nz || 1);
      placed.slot.push(tag(pose(seat.kx + seat.nx * face(mid), road + mid + 0.004, seat.kz + seat.nz * face(mid), yaw, SIZE.curbOpening, tall, 0.02, lean), basis));
      const over = SIZE.openingH + 0.012, lip = face(over) - 0.008;
      placed.lip.push(pose(seat.kx + seat.nx * lip, road + over, seat.kz + seat.nz * lip, yaw, SIZE.curbOpening + 0.06, 0.02, 0.02, lean));
      // The dished apron the gutter falls into, round the inlet.
      const ax = seat.kx - seat.nx * SIZE.apronAcross / 2, az = seat.kz - seat.nz * SIZE.apronAcross / 2;
      // (Where the pan is laid it is the apron itself, dished: no flat sheet over it.)
      if (!onPan) placed.apron.push(pose(ax, road + GUTTER_LIFT_M + 0.006, az, yaw, SIZE.apronAlong, 1, SIZE.apronAcross));
      // The gutter's wet line leading down to it from the side (or sides) it drains.
      // It follows the kerb as drawn, and ends where the kerb turns away: laid straight on from
      // a drain near a corner it ran out across the road, or over the walk round the curve, a
      // glossy stripe that mirrored the sky blue (Marina Boulevard, Avila Street, 2026-11-22).
      for (const { side } of uphillSides(seat, level)) {
        // (Close together over the dish's lip, so that it lies in the dish and comes up out of it with it.)
        const steps = [0.3, 0.5, 0.6, 0.68, 0.76, 0.84, 0.92, 1.2, 2, 3.4, 5, 7, SIZE.wetRun];
        for (let i = 0; i < steps.length; i += 1) {
          // (Inside the strip, or the dish where that is wider: past its edge it was a dark band down the road.)
          const t = steps[i], room = onPan ? Math.max(seat.pan, dishEdge(t)) - 0.13 : 0.22, w = Math.max(0.01, Math.min(0.22, room)) * (1 - t / SIZE.wetRun) + 0.004;
          const lx = seat.kx + seat.ax * t * side, lz = seat.kz + seat.az * t * side;
          const k = kerb(lx, lz, WET_KERB_M);
          const along = k && Number.isFinite(k.x) && Number.isFinite(k.nx) && k.nx * seat.nx + k.nz * seat.nz > 0.8
            && Math.hypot(k.x - lx, k.z - lz) <= WET_KERB_M;
          if (!along) break;
          const cx = k.x - k.nx * 0.1, cz = k.z - k.nz * 0.1;
          // On the pan, not under it: down in the channel where the pan is laid, its flow line.
          const wetDeep = onPan ? dishDepth(t, 0.1) : 0, wetOut = onPan ? dishDepth(t, 0.1 + w) : 0;
          const y = level(cx, cz) + roadTop + (onPan ? 0.004 : GUTTER_LIFT_M + 0.008);
          const base = wetPos.length / 3;
          wetPos.push(cx, y - wetDeep, cz, cx - k.nx * w, y - wetOut, cz - k.nz * w);
          wetSink.push(wetDeep, wetOut);
          if (i) wetIdx.push(base - 2, base - 1, base, base - 1, base + 1, base);
        }
      }
    }
    if (d.f === "curb_opening") continue;
    // A grate in a laid gutter lies on the floor of its dish.
    const grateDeep = GUTTER.deep_m;
    const sunk = onPan && d.f !== "round_grate" && d.f !== "trench";
    const y = sunk ? road - grateDeep + 0.006 : seat.atKerb ? road + GUTTER_LIFT_M + 0.017 : surfaceAt(seat.x, seat.z) + 0.02;
    if (onPan) counts.drains_in_gutter += 1;
    if (sunk) { placed.sunkGrate.push(tag(pose(seat.x, y, seat.z, yaw, SIZE.grateAlong, 1, SIZE.grateAcross), basis)); continue; }
    if (d.f === "round_grate") placed.round.push(tag(pose(seat.x, y, seat.z, hash(d.id) * Math.PI, SIZE.roundGrate, 1, SIZE.roundGrate), basis));
    else if (d.f === "trench") placed.trench.push(tag(pose(seat.x, y, seat.z, yaw, SIZE.trenchAlong, 1, SIZE.trenchAcross), basis));
    else placed.grate.push(tag(pose(seat.x, y, seat.z, yaw, SIZE.grateAlong, 1, SIZE.grateAcross), basis));
  }
  for (const [lid, tile] of all("lids")) {
    const p = place(lid.p[0], lid.p[1]);
    if (!inArea(p.x, p.z)) continue;
    const y = surfaceAt(p.x, p.z) + 0.014;
    const word = lid.s === "storm" ? "storm" : lid.s === "water" ? "water" : "sewer";
    const route = routeText(lid, tile);
    (placed.lid[word] ||= []).push(tag(pose(p.x, y, p.z, hash(lid.id) * Math.PI * 2, SIZE.lid, 1, SIZE.lid), basisText(lid, route)));
    counts.lids += 1;
    if (lid.inferred) counts.lids_inferred += 1;
    near.push({ x: p.x, z: p.z, kind: "lid", id: lid.id, system: lid.s, inferred: !!lid.inferred, route });
  }
  const instanced = (geometry, material, matrices, name, surface, shadow = false, order = 4) => {
    if (!matrices.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    mesh.renderOrder = order;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.name = name;
    mesh.userData = { surface };
    if (matrices.some((m) => m.basis)) mesh.userData.instanceBasis = matrices.map((m) => m.basis || "mapped");
    mesh.receiveShadow = true;
    mesh.castShadow = shadow;
    group.add(mesh);
  };
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const disc = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const box = new THREE.BoxGeometry(1, 1, 1);
  instanced(flat, apronMat, placed.apron, "waterworks-drain-aprons", "waterworks:gutter", false, 2);
  instanced(flat, grateMat, placed.grate, "waterworks-grates", "waterworks:storm_drain");
  // (Grates down in a dished gutter: seen through the road's top as the pan is.)
  if (placed.sunkGrate.length) instanced(flat, sunkenMaterial(grateMat.clone(), GUTTER.deep_m), placed.sunkGrate, "waterworks-grates-in-gutter", "waterworks:storm_drain");
  instanced(flat, grateMat, placed.trench, "waterworks-trench-drains", "waterworks:storm_drain");
  instanced(disc, grateMat, placed.round, "waterworks-round-grates", "waterworks:storm_drain");
  instanced(box, slotMat, placed.slot, "waterworks-curb-openings", "waterworks:storm_drain");
  instanced(box, ironMat, placed.lip, "waterworks-curb-lips", "waterworks:storm_drain");
  for (const [word, list] of Object.entries(placed.lid)) {
    const lidGeo = new THREE.CylinderGeometry(1, 1, 0.025, 24);
    instanced(lidGeo, [std(COLOUR.iron, { roughness: 0.6, metalness: 0.35 }), lidMat(word), ironMat], list,
      `waterworks-lids-${word}`, "waterworks:sewer_lid");
  }
  if (wetIdx.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(wetPos, 3));
    g.setAttribute("kbSink", new THREE.Float32BufferAttribute(wetSink, 1));
    g.setIndex(wetIdx);
    g.computeVertexNormals();
    // Damp concrete darkens; it does not shine: at a roughness of 0.3 the line mirrored the sky,
    // a blue stripe along the kerb.
    const mesh = new THREE.Mesh(g, sunkenMaterial(std(COLOUR.wet, { roughness: 0.9, transparent: true, opacity: 0.3,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), 0.004));
    mesh.renderOrder = 3;
    mesh.name = "waterworks-gutter-flow";
    mesh.userData = { surface: "waterworks:gutter" };
    group.add(mesh);
  }

  // ---- tanks, towers and a plant's clarifiers, digesters and basins -----------------------------------------
  const ring = (c) => c.map(([lon, lat]) => { const p = place(lon, lat); return [p.x, p.z]; });
  const roundness = (pts) => {
    let a = 0, per = 0;
    for (let i = 0; i < pts.length; i += 1) {
      const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length];
      a += x1 * z2 - x2 * z1; per += Math.hypot(x2 - x1, z2 - z1);
    }
    a = Math.abs(a) / 2;
    return { area: a, round: per ? (4 * Math.PI * a) / (per * per) : 0 };
  };
  const tankMat = std(COLOUR.tank, { roughness: 0.55, metalness: 0.2 });
  const towerMat = std(COLOUR.tower, { roughness: 0.5, metalness: 0.3 });
  const concreteMat = std(COLOUR.concrete);
  const effluentMat = std(COLOUR.effluent, { roughness: 0.3, metalness: 0.05 });
  const clearMat = std(COLOUR.clear, { roughness: 0.2, metalness: 0.05 });
  const addMesh = (geometry, material, x, y, z, surface, name) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData = { surface };
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  const clarifier = (id, x, z, r, g0) => {
    // An open round tank: its wall a metre or so above the ground, the water just under the
    // rim, the bridge out to the centre hub that turns the scraper.
    const wallH = 1.3;
    const wall = new THREE.CylinderGeometry(r, r, wallH + 0.5, 48, 1, true);
    addMesh(wall, std(COLOUR.concrete, { side: THREE.DoubleSide }), x, g0 + (wallH - 0.5) / 2, z, "waterworks:clarifier", "waterworks-clarifier-wall");
    addMesh(new THREE.CircleGeometry(r - 0.15, 48).rotateX(-Math.PI / 2), clearMat, x, g0 + wallH - 0.3, z, "waterworks:clarifier", "waterworks-clarifier-water");
    addMesh(new THREE.CylinderGeometry(1.2, 1.2, 1.9, 16), concreteMat, x, g0 + wallH - 0.1, z, "waterworks:clarifier", "waterworks-clarifier-hub");
    const yaw = hash(id) * Math.PI * 2;
    const bridge = addMesh(new THREE.BoxGeometry(r, 0.5, 1.1), ironMat, x + Math.cos(yaw) * r / 2, g0 + wallH + 0.35,
      z + Math.sin(yaw) * r / 2, "waterworks:clarifier", "waterworks-clarifier-bridge");
    bridge.rotation.y = -yaw;
    counts.clarifiers += 1;
  };
  for (const [t] of all("tanks")) {
    const p = place(t.p[0], t.p[1]);
    if (!inArea(p.x, p.z)) continue;
    const pts = t.c ? ring(t.c) : null;
    const shape = pts ? roundness(pts) : { area: Math.PI * ((t.diameter_m || 8) / 2) ** 2, round: 1 };
    const d = t.diameter_m || 2 * Math.sqrt(shape.area / Math.PI) || 8;
    const g0 = level(p.x, p.z);
    if (t.building && t.kind !== "clarifier") continue;   // the buildings layer draws its walls
    if (t.kind === "tower") {
      const h = t.height_m || 30, r = Math.max(3, d / 2);
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        addMesh(new THREE.CylinderGeometry(0.35, 0.45, h * 0.78, 8), towerMat, p.x + Math.cos(a) * r * 0.8,
          g0 + h * 0.39, p.z + Math.sin(a) * r * 0.8, "waterworks:water_tank", "waterworks-tower-leg");
      }
      addMesh(new THREE.CylinderGeometry(0.9, 0.9, h * 0.8, 10), towerMat, p.x, g0 + h * 0.4, p.z, "waterworks:water_tank", "waterworks-tower-riser");
      const bowl = addMesh(new THREE.SphereGeometry(r, 24, 14), towerMat, p.x, g0 + h * 0.86, p.z, "waterworks:water_tank", "waterworks-tower-bowl");
      bowl.scale.set(1, 0.62, 1);
      counts.towers += 1;
      continue;
    }
    if (t.kind === "clarifier") { clarifier(t.id, p.x, p.z, d / 2, g0); continue; }
    const digester = t.kind === "digester";
    // Unmeasured: a digester about as tall as it is wide; a steel storage tank under half its
    // width; a small tank (a pressure tank, a rain cistern) about as tall as it is wide.
    const h = t.height_m || (digester ? Math.min(18, Math.max(8, d * 0.6))
      : d < 4 ? Math.max(1.2, d * 1.1) : Math.min(14, Math.max(4, d * 0.45)));
    const material = digester ? concreteMat : tankMat;
    if (pts && shape.round < 0.82 && pts.length >= 3) {
      // Not round: the footprint stood up as it is mapped.
      const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x - p.x, -(z - p.z))));
      const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2);
      addMesh(geo, material, p.x, g0, p.z, "waterworks:water_tank", "waterworks-tank");
    } else {
      const r = d / 2;
      addMesh(new THREE.CylinderGeometry(r, r, h, 40), material, p.x, g0 + h / 2, p.z, "waterworks:water_tank", "waterworks-tank");
      const cap = addMesh(new THREE.SphereGeometry(r, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2), material, p.x, g0 + h, p.z,
        "waterworks:water_tank", "waterworks-tank-roof");
      cap.scale.set(1, digester ? 0.32 : 0.12, 1);
    }
    counts[digester ? "digesters" : "tanks"] += 1;
  }
  for (const [b] of all("basins")) {
    const pts = ring(b.c);
    if (pts.length < 3 || !pts.some(([x, z]) => inArea(x, z))) continue;
    const c = place(b.p[0], b.p[1]);
    const g0 = level(c.x, c.z);
    const shape = roundness(pts);
    if (shape.round > 0.88) { clarifier(b.id, c.x, c.z, Math.sqrt(shape.area / Math.PI), g0); continue; }
    // The basin's concrete walls round its edge and the water standing inside them.
    for (let i = 0; i < pts.length; i += 1) {
      const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 0.3) continue;
      const wall = addMesh(new THREE.BoxGeometry(len, 1.5, 0.35), concreteMat, (x1 + x2) / 2, g0 + 0.5, (z1 + z2) / 2,
        "waterworks:treatment_basin", "waterworks-basin-wall");
      wall.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    }
    const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x - c.x, -(z - c.z))));
    addMesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), effluentMat, c.x, g0 + 0.95, c.z, "waterworks:treatment_basin", "waterworks-basin-water");
    counts.basins += 1;
  }
  const plants = all("plants").map(([p]) => p);
  counts.plants = plants.length;
  const underground = all("underground").map(([u]) => u);
  counts.underground = underground.length;

  group.userData = {
    summary: { ...counts, forms },
    plants: plants.map((p) => ({ id: p.id, name: p.name, kind: p.kind, operator: p.operator })),
    underground,
    // Drains and lids within ``radius`` of a point, nearest first, each with where its water goes.
    near(x, z, radius = 6) {
      return near.map((n) => ({ ...n, d: Math.hypot(n.x - x, n.z - z) })).filter((n) => n.d <= radius)
        .sort((a, b) => a.d - b.d);
    },
    dispose: () => textures.forEach((t) => t.dispose()),
  };
  routesOf.clear();
  return group;
}
