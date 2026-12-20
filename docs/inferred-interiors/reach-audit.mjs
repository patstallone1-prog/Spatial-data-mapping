// Can the whole floor be walked, and can every piece be reached from its front? The method is the
// owner's from their Spawn world (its plan audit), written here for Kerbside's stored houses:
//
//   - The storey rasterised at 10 cm. Every wall and every standing piece grown by the body's
//     radius (0.32 m), so a corner is rounded the way a person turns.
//   - Filled from the doors through side-adjacent cells only: a diagonal crack, or two aisles
//     meeting at a point, is not a way through.
//   - A piece with a front (a bed, a sofa, a dresser, a counter, a toilet) needs floor that can be
//     walked in front of that face, within the radius and a forearm (0.23 m) of it. A dresser
//     facing a wall fails even if you can walk round its end.
//   - Each room keeps at least CROWDED_BELOW of its floor open. A rug is never in the way.
//
// Plan frame: x and z in metres (a room's polygon, a wall's segment and a piece's footprint all
// use it). A piece's front is its own +z, turned by -rotation_deg about the vertical.

export const REACH = { cell: 0.1, radius: 0.32, forearm: 0.23, reachedShare: 0.985, crowdedBelow: 0.54 };
//: Pieces that stand on the floor but are never in the way (a rug, what stands on a table, what
//: hangs on a wall or from the ceiling).
const NOT_IN_THE_WAY = /^(rug|table_item|counter_item|bath_item|wall_art|wall_mirror|wall_shelf|ceiling_lamp|bulb|pendant|curtain|window_display|towel|plant_small)$/;
//: Pieces that need their front reached.
const FACED = /^(bed|sofa|armchair|dresser|wardrobe|closet_rail|nightstand|desk|bookshelf|tv_stand|counter|sink_counter|cooker|refrigerator|washing_machine|clothes_dryer|toilet|bath_sink|bath_shower|bathtub|dry_storage|checkout_lane|gondola_shelf|bakery_display|refrigerated_case|freezer_case|drink_cooler|prep_table)$/;

const ringOf = (polygon) => (polygon?.coordinates?.[0] || []);
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function segmentDistance(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}
function ringDistance(x, z, ring) {
  let d = Infinity;
  for (let i = 0; i < ring.length - 1; i += 1) d = Math.min(d, segmentDistance(x, z, ring[i], ring[i + 1]));
  return inRing(x, z, ring) ? 0 : d;
}

//: The audit of one storey ``f``: { cells, reached, share, doors, blockedDoors, noAccess: [piece ids],
//: crowded: [room ids] }.
export function auditStorey(f, R = REACH) {
  const outline = ringOf(f.inside || f.footprint);
  if (outline.length < 4) return null;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of outline) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const nx = Math.ceil((x1 - x0) / R.cell), nz = Math.ceil((z1 - z0) / R.cell), N = nx * nz;
  const at = (i) => [x0 + ((i % nx) + 0.5) * R.cell, z0 + (Math.floor(i / nx) + 0.5) * R.cell];
  const openings = (f.openings || []).filter((o) => /door|opening|arch/.test(o.type || "") && o.segment?.coordinates?.length === 2);
  const pieces = (f.objects || []).filter((o) => !NOT_IN_THE_WAY.test(o.role || "") && ringOf(o.footprint).length >= 4
    && (o.size_m?.[1] ?? 1) > 0.05 && (o.position_m?.[1] ?? 0) < 1.2);
  // 0 out of the house, 1 floor, 2 in the way.
  const grid = new Uint8Array(N);
  for (let i = 0; i < N; i += 1) {
    const [x, z] = at(i);
    if (!inRing(x, z, outline)) continue;
    let blocked = false;
    for (const w of f.walls || []) {
      const [a, b] = w.segment?.coordinates || [];
      if (!a || !b) continue;
      if (segmentDistance(x, z, a, b) < R.radius + (w.thickness_m || 0.1) / 2) {
        // A door in the wall is a way through it: its opening, not the wall, is what is there.
        const through = openings.some((o) => segmentDistance(x, z, o.segment.coordinates[0], o.segment.coordinates[1]) < (o.width_m || 0.8) / 2 + 0.05
          && segmentDistance((o.segment.coordinates[0][0] + o.segment.coordinates[1][0]) / 2, (o.segment.coordinates[0][1] + o.segment.coordinates[1][1]) / 2, a, b) < 0.3);
        if (!through) { blocked = true; break; }
      }
    }
    if (!blocked) for (const p of pieces) if (ringDistance(x, z, ringOf(p.footprint)) < R.radius) { blocked = true; break; }
    grid[i] = blocked ? 2 : 1;
  }
  // Fill from every door's middle (the floor either side of it), side to side only.
  const reached = new Uint8Array(N), queue = [];
  const cellOf = (x, z) => { const ix = Math.floor((x - x0) / R.cell), iz = Math.floor((z - z0) / R.cell); return ix < 0 || iz < 0 || ix >= nx || iz >= nz ? -1 : iz * nx + ix; };
  let blockedDoors = 0;
  for (const o of openings) {
    const [[ax, az], [bx, bz]] = o.segment.coordinates, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const L = Math.hypot(bx - ax, bz - az) || 1, ux = -(bz - az) / L, uz = (bx - ax) / L;
    let seeded = false;
    for (const s of [-0.45, -0.3, 0.3, 0.45]) {
      const i = cellOf(mx + ux * s, mz + uz * s);
      if (i >= 0 && grid[i] === 1 && !reached[i]) { reached[i] = 1; queue.push(i); seeded = true; }
      else if (i >= 0 && reached[i]) seeded = true;
    }
    if (!seeded) blockedDoors += 1;
  }
  for (let q = 0; q < queue.length; q += 1) {
    const i = queue[q], ix = i % nx;
    for (const j of [ix > 0 ? i - 1 : -1, ix < nx - 1 ? i + 1 : -1, i - nx, i + nx]) {
      if (j < 0 || j >= N || grid[j] !== 1 || reached[j]) continue;
      reached[j] = 1; queue.push(j);
    }
  }
  let cells = 0, got = 0;
  for (let i = 0; i < N; i += 1) if (grid[i] === 1) { cells += 1; if (reached[i]) got += 1; }
  // Each faced piece: walked floor in front of its face.
  const noAccess = [];
  for (const p of pieces) {
    if (!FACED.test(p.role || "")) continue;
    const [px, , pz] = p.position_m || [0, 0, 0], [w, , d] = p.size_m || [1, 1, 1], t = -(p.rotation_deg || 0) * Math.PI / 180;
    const fx = Math.sin(t), fz = Math.cos(t), sx = Math.cos(t), sz = -Math.sin(t);
    let ok = false;
    for (let k = -0.4; k <= 0.4 && !ok; k += 0.2) for (const out of [R.radius, R.radius + R.forearm]) {
      const i = cellOf(px + fx * (d / 2 + out) + sx * w * k, pz + fz * (d / 2 + out) + sz * w * k);
      if (i >= 0 && reached[i]) { ok = true; break; }
    }
    if (!ok) noAccess.push(p.id);
  }
  // Each room: how much of its floor is open.
  const crowded = [];
  for (const room of f.rooms || []) {
    const ring = ringOf(room.polygon);
    if (ring.length < 4) continue;
    let all = 0, open = 0;
    for (let i = 0; i < N; i += 1) {
      if (!grid[i]) continue;
      const [x, z] = at(i);
      if (!inRing(x, z, ring)) continue;
      all += 1;
      if (!pieces.some((p) => inRing(x, z, ringOf(p.footprint)))) open += 1;
    }
    if (all > 20 && open / all < R.crowdedBelow) crowded.push(room.id);
  }
  return { cells, reached: got, share: cells ? got / cells : 1, doors: openings.length, blockedDoors, noAccess, crowded };
}

//: The audit of a house: each storey's, and the house's worst share and its totals.
export function auditHouse(house, R = REACH) {
  const storeys = (house.storeys || []).map((f) => auditStorey(f, R)).filter(Boolean);
  return {
    storeys,
    share: storeys.length ? Math.min(...storeys.map((s) => s.share)) : 1,
    blockedDoors: storeys.reduce((n, s) => n + s.blockedDoors, 0),
    noAccess: storeys.flatMap((s) => s.noAccess),
    crowded: storeys.flatMap((s) => s.crowded),
  };
}
