// How the ground and its paint reach Unreal without fighting for the same depth.
//
// On the web the page stacks road, sidewalk, patches and paint as separate meshes a few
// millimetres apart and keeps them apart with the GPU's depth bias (polygonOffset). glTF cannot
// carry a depth bias, so in Unreal those layers fought: paint flickered through asphalt, and
// Nanite's simplification pushed the asphalt up through the paint at a distance.
//
// Unreal draws them instead through a runtime virtual texture (RVT), seen from above:
//
//   * GROUND surfaces (road, sidewalk, kerb, terrain...) write their colour and height into the
//     ground RVT and are drawn reading it back, so two ground meshes lying within a few
//     centimetres of each other show the very same texel and any fight between them is
//     invisible;
//   * PAINT surfaces (lane lines, crossings, patches...) are written into the RVT only, in the
//     page's own order, and are never a surface of their own in the main pass.
//
// What the RVT cannot do is tell two levels apart at one place: it is seen from above. Ground
// that something lies over (a street under a freeway, a tunnel under a hill) is COVERED: it
// draws its own colour (vertex alpha 0), and a surface mostly covered in a tile (a tunnel) writes
// nothing into the RVT there. Paint that is covered, or has another writing level over or under
// it, stays a mesh of its own (surface "<paint>:geometry"), exactly as before. So does paint that
// does not face up (kerb paint on a kerb's face). Nothing here moves a vertex: only where a
// triangle is drawn changes.

/** Which archetypes of docs/object-catalogue.json are ground: flat, at grade, walked or driven
 *  on or lying under what is. Steps and the like keep their own relief. */
export const GROUND_ARCHETYPES = new Set([
  "ground.road", "ground.sidewalk", "ground.kerb", "ground.curb_ramp", "ground.terrain",
  "ground.tree_pit", "ground.lawn", "ground.court", "ground.trail", "ground.forest_floor",
  "ground.sand", "ground.gutter", "ground.deck",
]);
/** Paint is the catalogue's road paint and markings. */
export const PAINT_ARCHETYPE = "ground.paint";
/** Set flush in the ground it lies on, so drawn into it as paint is: a crossing's pad. (As a mesh
 *  of its own, 3 cm proud of its ramp, it stood on the ramp like a card laid down.) */
export const FLUSH_ARCHETYPES = new Set(["ground.tactile"]);
export const TERRAIN_ARCHETYPE = "ground.terrain";
/** A triangle faces up when its normal is within ~25 degrees of vertical. */
export const UP = 0.9;
/** Another ground level this far above or below makes a place stacked. */
export const STACK_M = 1.0;
/** Suffix for paint that stays a mesh of its own (stacked, or not facing up). */
export const GEOMETRY_SUFFIX = ":geometry";
const CELL_M = 2;

export const baseName = (surface) => String(surface).split("|")[0];

/** The catalogue's spelling of a surface (src/smc/world/catalogue.py normalise). */
export function normalise(surface) {
  return String(surface).split("|")[0].trim().toLowerCase().replace(" ", ":");
}

/** A surface's archetype id: exact, then "<name>_post", then the longest prefix (catalogue.py
 *  resolve). Paint kept as a mesh ("<paint>:geometry") is still paint. */
export function archetypeOf(surface, catalogue) {
  let name = normalise(surface);
  if (name.endsWith(GEOMETRY_SUFFIX)) name = name.slice(0, -GEOMETRY_SUFFIX.length);
  const { exact, prefix } = catalogue.surfaces;
  if (Object.hasOwn(exact, name)) return exact[name];
  if (name.endsWith("_post") && Object.hasOwn(exact, name.slice(0, -5))) return exact[name.slice(0, -5)];
  let best = null;
  for (const p of Object.keys(prefix)) if (name.startsWith(p) && (!best || p.length > best.length)) best = p;
  return best ? prefix[best] : null;
}

/** What the page asked of a material's depth: its bias and whether it writes depth. */
export function depthOrder(material, renderOrder = 0) {
  const offset = Boolean(material?.polygonOffset);
  return {
    factor: offset ? Number(material.polygonOffsetFactor) || 0 : 0,
    units: offset ? Number(material.polygonOffsetUnits) || 0 : 0,
    order: Number(renderOrder) || 0,
    depthWrite: material?.depthWrite !== false,
    transparent: Boolean(material?.transparent),
  };
}

/** Per-surface tallies the exporter keeps while it cuts meshes into tiles. */
export class SurfaceStats {
  constructor() { this.map = new Map(); }

  note(surface, depth, position, triangles) {
    let s = this.map.get(surface);
    if (!s) this.map.set(surface, s = { area: 0, up: 0, depths: new Map(), minY: Infinity, maxY: -Infinity });
    const key = `${depth.factor}/${depth.units}/${depth.order}/${depth.depthWrite ? 1 : 0}`;
    s.depths.set(key, depth);
    const p = position;
    for (const t of triangles) {
      const o = t * 3;
      const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2];
      const vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      s.area += len / 2;
      if (len > 0 && Math.abs(ny) / len >= UP) s.up += len / 2;
      for (let v = 0; v < 3; v += 1) {
        const y = p[o + v * 3 + 1];
        if (y < s.minY) s.minY = y;
        if (y > s.maxY) s.maxY = y;
      }
    }
  }
}

/** A depth bias drawn on top of another sorts after it: more negative factor, then units, then
 *  a later render order. */
function drawnAfter(a, b) {
  return (b.factor - a.factor) || (b.units - a.units) || (a.order - b.order);
}

/**
 * The role of every surface: "ground", "paint" or null (drawn as before), and for ground and
 * paint the RVT sort priority that reproduces the page's depth order (0 bottom).
 */
export function surfaceRoles(stats, catalogue) {
  const roles = {};
  const layered = [];
  for (const [surface, s] of stats.map) {
    const archetype = archetypeOf(surface, catalogue);
    const depths = [...s.depths.values()];
    // The surface's place in the stack is its topmost material's.
    const top = depths.slice().sort((a, b) => -drawnAfter(a, b))[0]
      || { factor: 0, units: 0, order: 0, depthWrite: true, transparent: false };
    const upFraction = s.area > 0 ? s.up / s.area : 0;
    let layer = null;
    if (GROUND_ARCHETYPES.has(archetype)) layer = "ground";
    else if ((archetype === PAINT_ARCHETYPE || FLUSH_ARCHETYPES.has(archetype)) && !normalise(surface).endsWith(GEOMETRY_SUFFIX)) layer = "paint";
    roles[surface] = { layer, archetype, terrain: archetype === TERRAIN_ARCHETYPE, offset: [top.factor, top.units], render_order: top.order,
                       up_fraction: +upFraction.toFixed(4), area_m2: +s.area.toFixed(2),
                       height_m: Number.isFinite(s.minY) ? [+s.minY.toFixed(3), +s.maxY.toFixed(3)] : null };
    if (layer) layered.push([surface, top]);
  }
  // Ground in the page's depth order from 0, then paint above all of it, in its own order: a
  // line some ground draws level with (bike paint at the road's own bias) still lands on top.
  let next = 0;
  for (const layer of ["ground", "paint"]) {
    const mine = layered.filter(([surface]) => roles[surface].layer === layer);
    const order = [...new Map(mine.map(([, d]) => [`${d.factor}/${d.units}/${d.order}`, d])).values()].sort(drawnAfter);
    for (const [surface, d] of mine) {
      const rank = order.findIndex((o) => o.factor === d.factor && o.units === d.units && o.order === d.order);
      roles[surface].priority = Math.min(127, next + rank);
    }
    next += order.length;
  }
  return roles;
}

// ---- per tile: which ground places are stacked ------------------------------------------

/** A 2 m grid of a tile's up-facing ground triangles (x, z plan; y up). */
export function groundGrid(parts) {
  const cells = new Map();
  for (const { position: p, terrain } of parts) {
    for (let o = 0; o + 8 < p.length; o += 9) {
      if (!facesUp(p, o)) continue;
      const tri = [p[o], p[o + 1], p[o + 2], p[o + 3], p[o + 4], p[o + 5], p[o + 6], p[o + 7], p[o + 8], terrain ? 1 : 0];
      const x0 = Math.floor(Math.min(p[o], p[o + 3], p[o + 6]) / CELL_M), x1 = Math.floor(Math.max(p[o], p[o + 3], p[o + 6]) / CELL_M);
      const z0 = Math.floor(Math.min(p[o + 2], p[o + 5], p[o + 8]) / CELL_M), z1 = Math.floor(Math.max(p[o + 2], p[o + 5], p[o + 8]) / CELL_M);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 40000) continue;      // a sliver kilometres long
      for (let gx = x0; gx <= x1; gx += 1) for (let gz = z0; gz <= z1; gz += 1) {
        const key = `${gx}:${gz}`;
        let list = cells.get(key);
        if (!list) cells.set(key, list = []);
        list.push(tri);
      }
    }
  }
  return cells;
}

export function facesUp(p, o) {
  const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2];
  const vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  return len > 0 && Math.abs(ny) / len >= UP;
}

/** Height of triangle t's plane at (x, z), or null when (x, z) is not inside it. */
export function heightIn(t, x, z) {
  const d = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8]);
  if (Math.abs(d) < 1e-12) return null;
  const a = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / d;
  const b = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / d;
  const c = 1 - a - b;
  if (a < -1e-6 || b < -1e-6 || c < -1e-6) return null;
  return a * t[1] + b * t[4] + c * t[7];
}

/** Whether ground lies more than STACK_M over (x, y, z): the RVT sees it from above, so a place
 *  under a freeway, in a tunnel or under a lid is covered. Terrain counts (a hill over a tunnel). */
export function coveredAt(grid, x, y, z) {
  for (const t of grid.get(`${Math.floor(x / CELL_M)}:${Math.floor(z / CELL_M)}`) || []) {
    const h = heightIn(t, x, z);
    if (h !== null && h - y > STACK_M) return true;
  }
  return false;
}

/** Whether another level lies more than STACK_M above or below (x, y, z). Terrain under a place
 *  is hidden by it and does not count. */
export function otherLevelAt(grid, x, y, z) {
  for (const t of grid.get(`${Math.floor(x / CELL_M)}:${Math.floor(z / CELL_M)}`) || []) {
    const h = heightIn(t, x, z);
    if (h === null || Math.abs(h - y) <= STACK_M) continue;
    if (t[9] && h < y) continue;
    return true;
  }
  return false;
}

/** Per triangle of non-indexed positions p: 1 where test(grid, centroid) holds. */
export function trianglesWhere(grid, p, test) {
  const out = new Uint8Array(Math.floor(p.length / 9));
  for (let t = 0, o = 0; o + 8 < p.length; t += 1, o += 9) {
    const x = (p[o] + p[o + 3] + p[o + 6]) / 3, y = (p[o + 1] + p[o + 4] + p[o + 7]) / 3, z = (p[o + 2] + p[o + 5] + p[o + 8]) / 3;
    out[t] = test(grid, x, y, z) ? 1 : 0;
  }
  return out;
}

/** A surface covered over at least this share of its triangles in a tile (a tunnel) does not
 *  write into the RVT there: it would put its colour and height under the street above. */
export const NON_WRITER_SHARE = 0.5;

/**
 * The colour Unreal's ground and paint materials read, per vertex, RGBA: the page's vertex
 * colour (when its material uses one) times the material colour, linear; alpha the paint's
 * opacity, or for ground 1 where it writes into the RVT and 0 where it is stacked.
 */
export function bakedColours(count, colour, materialRGB, alphaFor) {
  const out = new Float32Array(count * 4);
  const size = colour ? colour.itemSize : 0;
  for (let i = 0; i < count; i += 1) {
    for (let c = 0; c < 3; c += 1) out[i * 4 + c] = (colour ? colour.array[i * size + c] : 1) * materialRGB[c];
    out[i * 4 + 3] = alphaFor(Math.floor(i / 3)) * (size === 4 ? colour.array[i * size + 3] : 1);
  }
  return out;
}

// ---- audit: what still fights in Unreal's main pass -------------------------------------

/**
 * Overlapping up-facing triangles of two different surfaces whose heights differ by less than
 * `within` metres at the overlap, sampled at each triangle's centroid and three inner points.
 * Paint written only into the RVT is not drawn in the main pass and is left out; two ground
 * surfaces read the same RVT texel there, so their overlap is counted as resolved, not a risk.
 *
 * meshes: [{ surface, role, position: Float32Array (non-indexed or indexed with index) }]
 */
export function coplanarOverlaps(meshes, { within = 0.02 } = {}) {
  const drawn = meshes.filter((m) => m.role !== "paint");
  const flat = drawn.map((m) => ({ ...m, position: unindexed(m.position, m.index) }));
  const cells = new Map();
  flat.forEach((m, mi) => {
    const p = m.position;
    for (let o = 0; o + 8 < p.length; o += 9) {
      if (!facesUp(p, o)) continue;
      const x0 = Math.floor(Math.min(p[o], p[o + 3], p[o + 6]) / CELL_M), x1 = Math.floor(Math.max(p[o], p[o + 3], p[o + 6]) / CELL_M);
      const z0 = Math.floor(Math.min(p[o + 2], p[o + 5], p[o + 8]) / CELL_M), z1 = Math.floor(Math.max(p[o + 2], p[o + 5], p[o + 8]) / CELL_M);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 40000) continue;
      const tri = [p[o], p[o + 1], p[o + 2], p[o + 3], p[o + 4], p[o + 5], p[o + 6], p[o + 7], p[o + 8], mi];
      for (let gx = x0; gx <= x1; gx += 1) for (let gz = z0; gz <= z1; gz += 1) {
        const key = `${gx}:${gz}`;
        let list = cells.get(key);
        if (!list) cells.set(key, list = []);
        list.push(tri);
      }
    }
  });
  const pairs = new Map();
  const W = [[1 / 3, 1 / 3], [2 / 3, 1 / 6], [1 / 6, 2 / 3], [1 / 6, 1 / 6]];
  flat.forEach((m, mi) => {
    const p = m.position;
    for (let o = 0; o + 8 < p.length; o += 9) {
      if (!facesUp(p, o)) continue;
      const area = triangleArea(p, o) / W.length;
      for (const [a, b] of W) {
        const c = 1 - a - b;
        const x = a * p[o] + b * p[o + 3] + c * p[o + 6], y = a * p[o + 1] + b * p[o + 4] + c * p[o + 7], z = a * p[o + 2] + b * p[o + 5] + c * p[o + 8];
        const seen = new Set();
        for (const t of cells.get(`${Math.floor(x / CELL_M)}:${Math.floor(z / CELL_M)}`) || []) {
          const other = t[9];
          if (other === mi || seen.has(other) || flat[other].surface === m.surface) continue;
          const h = heightIn(t, x, z);
          if (h === null || Math.abs(h - y) > within) continue;
          seen.add(other);
          const both = m.role === "ground" && flat[other].role === "ground";
          const key = [m.surface, flat[other].surface].sort().join(" ~ ");
          let entry = pairs.get(key);
          if (!entry) pairs.set(key, entry = { pair: key, from: {}, resolved_by_rvt: both });
          // Sampled from each side: a large triangle's four points can miss a small patch on it.
          entry.from[m.surface] = (entry.from[m.surface] || 0) + area;
        }
      }
    }
  });
  const list = [...pairs.values()].map(({ from, ...e }) => ({ ...e, area_m2: +Math.max(...Object.values(from)).toFixed(3) }))
    .sort((a, b) => b.area_m2 - a.area_m2);
  return {
    risk_m2: +list.filter((e) => !e.resolved_by_rvt).reduce((s, e) => s + e.area_m2, 0).toFixed(3),
    resolved_m2: +list.filter((e) => e.resolved_by_rvt).reduce((s, e) => s + e.area_m2, 0).toFixed(3),
    pairs: list,
  };
}

function triangleArea(p, o) {
  const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2];
  const vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}

function unindexed(position, index) {
  if (!index) return position;
  const out = new Float32Array(index.length * 3);
  for (let i = 0; i < index.length; i += 1) {
    const v = index[i] * 3;
    out[i * 3] = position[v]; out[i * 3 + 1] = position[v + 1]; out[i * 3 + 2] = position[v + 2];
  }
  return out;
}
