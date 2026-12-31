// ---- the dropped kerb at every garage ----
//
// A driveway is not a ramp laid on the pavement: it is the pavement itself, let down to the
// gutter across the width of the door and flared a little either side, so a car rolls up off
// the street. The apron slab drew that ramp -- and drew it inside the solid pavement, whose
// kerb ran straight past every garage at full height with the slope buried under it. The
// pavement and its kerb tile are lowered here, on their own vertices, along the city's 14,130
// dropped kerbs: the kerb edge to the gutter, rising to footway level at the property line,
// flared over APRON_FLARE_M beyond the door on each side.
//: Longest triangle edge left over a driveway's drop, so the ramp has vertices to bend on.
const DROP_MAX_EDGE_M = 0.9;
//: Where a car may not stand at the kerb, as the street is drawn: every driveway let down
//: (filled here) and every stretch of painted kerb (addOfficialCurbZoneBands). The living city
//: parks only where neither is (kerbParking).
const KERB_RULES = { drops: [], ramps: [], paint: [], paintGrid: null, dropGrid: null };
//: A generator: the build runs it between frames (dropKerbsAtDrivewaysSteps). The arrays of a
//: plain attribute are read directly -- getX and getComponent a value at a time were most of its
//: half second a window (2026-11-05); they return the same numbers.
function* subdivideNearDropsSteps(geometry, grid, cell) {
  const source = geometry.getAttribute("position");
  // Quick test first: does any triangle of this mesh reach into a driveway at all?
  const index = geometry.getIndex();
  const triangles = index ? index.count / 3 : source.count / 3;
  const plain = (a) => !a.isInterleavedBufferAttribute && !a.normalized;
  const I = index && plain(index) ? index.array : null;
  const vertexOf = I ? (t, k) => I[t * 3 + k] : (t, k) => (index ? index.getX(t * 3 + k) : t * 3 + k);
  const SP = plain(source) && source.itemSize === 3 ? source.array : null;
  const dropsFor = (minX, maxX, minZ, maxZ) => {
    const found = new Set();
    for (let ix = Math.floor(minX / cell); ix <= Math.floor(maxX / cell); ix += 1) {
      for (let iz = Math.floor(minZ / cell); iz <= Math.floor(maxZ / cell); iz += 1) {
        for (const d of grid.get(`${ix}:${iz}`) || []) {
          if (d.maxX >= minX && d.minX <= maxX && d.maxZ >= minZ && d.minZ <= maxZ) found.add(d);
        }
      }
    }
    return found.size;
  };
  const near = new Uint8Array(triangles);
  let any = false;
  for (let t = 0; t < triangles; t += 1) {
    if ((t & 8191) === 8191) yield;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, high = false;
    for (let k = 0; k < 3; k += 1) {
      const v = vertexOf(t, k);
      const x = SP ? SP[v * 3] : source.getX(v), z = SP ? SP[v * 3 + 2] : source.getZ(v);
      if ((SP ? SP[v * 3 + 1] : source.getY(v)) >= ROAD_TOP_M + 0.03) high = true;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    if (!high || (maxX - minX <= DROP_MAX_EDGE_M && maxZ - minZ <= DROP_MAX_EDGE_M)) continue;
    if (dropsFor(minX, maxX, minZ, maxZ)) { near[t] = 1; any = true; }
  }
  if (!any) return geometry;
  const names = Object.keys(geometry.attributes);
  const sizes = names.map((n) => geometry.getAttribute(n).itemSize);
  const out = names.map(() => []);
  const read = (v) => names.map((n, a) => {
    const attr = geometry.getAttribute(n), row = [];
    for (let c = 0; c < sizes[a]; c += 1) row.push(attr.getComponent(v, c));
    return row;
  });
  const write = (p) => p.forEach((row, a) => out[a].push(...row));
  const mid = (p, q) => p.map((row, a) => row.map((value, c) => (value + q[a][c]) / 2));
  const span = (p, q) => Math.hypot(p[0][0] - q[0][0], p[0][1] - q[0][1], p[0][2] - q[0][2]);
  const split = (p, q, r, depth) => {
    const e0 = span(p, q), e1 = span(q, r), e2 = span(r, p);
    const longest = Math.max(e0, e1, e2);
    if (longest <= DROP_MAX_EDGE_M || depth > 14) { write(p); write(q); write(r); return; }
    // Halve the longest edge, keeping the winding.
    if (longest === e0) { const m = mid(p, q); split(p, m, r, depth + 1); split(m, q, r, depth + 1); }
    else if (longest === e1) { const m = mid(q, r); split(p, q, m, depth + 1); split(p, m, r, depth + 1); }
    else { const m = mid(r, p); split(p, q, m, depth + 1); split(m, q, r, depth + 1); }
  };
  const attrs = names.map((n) => geometry.getAttribute(n));
  const raw = attrs.map((a) => (plain(a) ? a.array : null));
  for (let t = 0; t < triangles; t += 1) {
    if ((t & 4095) === 4095) yield;
    if (near[t]) { split(read(vertexOf(t, 0)), read(vertexOf(t, 1)), read(vertexOf(t, 2)), 0); continue; }
    for (let k = 0; k < 3; k += 1) {
      const v = vertexOf(t, k);
      for (let a = 0; a < attrs.length; a += 1) {
        const A = raw[a], n = sizes[a], dst = out[a];
        if (A) for (let c = 0; c < n; c += 1) dst.push(A[v * n + c]);
        else for (let c = 0; c < n; c += 1) dst.push(attrs[a].getComponent(v, c));
      }
    }
  }
  const finer = new THREE.BufferGeometry();
  names.forEach((n, a) => {
    const attr = geometry.getAttribute(n);
    finer.setAttribute(n, new THREE.BufferAttribute(new attr.array.constructor(out[a]), sizes[a],
                                                    attr.normalized));
  });
  finer.userData = { ...geometry.userData };
  return finer;
}
//: How far out from a photographed garage its kerb is looked for.
const PHOTO_KERB_REACH_M = 25;
const photoDropStats = { cut: 0, noKerb: 0 };
//: The dropped kerb in front of a photographed garage: walked straight out from the door until
//: the kerb this model drew, facing back at the door. The ramp runs from the gutter up to the
//: footway over the pavement's width, flared either side (the drop below), so a car rolls up it.
function photoKerbDrop(g) {
  const [ax, ay] = xy(g.a[0], g.a[1]), [bx, by] = xy(g.b[0], g.b[1]);
  const gx = ax + (bx - ax) * g.t, gz = -(ay + (by - ay) * g.t);
  const bearing = (g.n || 0) * Math.PI / 180;
  const ox = Math.sin(bearing), oz = -Math.cos(bearing);
  for (let s = 0.5; s <= PHOTO_KERB_REACH_M; s += 0.5) {
    const kerb = nearestKerbAt(gx + ox * s, gz + oz * s, 1.0);
    // The kerb's normal points out of the road, back at the door.
    if (!kerb || kerb.nx * ox + kerb.nz * oz > -0.7) continue;
    const walk = Math.hypot(kerb.x - gx, kerb.z - gz);
    return { x: kerb.x, z: kerb.z, ox: kerb.nx, oz: kerb.nz, half: Math.max(1.1, (g.w || 2.6) / 2),
      depth: Math.max(1.5, Math.min(walk - 0.2, 3.0)), photo: true };
  }
  photoDropStats.noKerb += 1;
  return null;
}
// ---- the curb ramp under every crossing's pad (docs/103) ----
//
// The owner, 2026-12-04: the pad lies level with the street, on the pavement let down to it; the
// ramp's shape is drawn in the walk in a grey a shade off the walk's, its inner line where the
// footway first starts down, its edges cutting the squares, never laid over them. Two pads at one
// corner may share one shape, sloping both ways; a pad is never two crossings'. The shapes are
// docs/crossing-ramps.mjs; here they are let down with the driveways, on the walk's own vertices.
const CROSSING_RAMPS = await import(sharedAsset("crossing-ramps.mjs"));
//: How far over its ramp a pad lies.
const CROSSING_PAD_ABOVE_M = 0.004;
const crossingRampStats = { pads: 0, ramps: 0, joined: 0, noRoom: 0, dropped: 0, cut: 0, setbacks: 0 };
window.kerbsideCrossingRamps = (x = null, z = null, r = 30) => ({ ...crossingRampStats,
  shapes: KERB_RULES.ramps.filter((d) => x === null || Math.hypot(d.kerb[0] - x, d.kerb[1] - z) < r).slice(0, 400)
    .map((d) => ({ pads: d.pads.length, corner: Boolean(d.corner), sides: d.rise.length, inner: +d.inner.toFixed(2), at: d.kerb.map((v) => +v.toFixed(1)), ...(x === null ? {} : { shape: d.shape.map((p) => p.map((v) => +v.toFixed(2))), level: d.level.map((p) => p.map((v) => +v.toFixed(2))) }) })) });
//: The ramps, from the pads module 09 laid (tactilePadFrames): none on an island (the crossing
//: goes over it at the street's level already).
function crossingRampDrops() {
  const frames = typeof tactilePadFrames !== "undefined" ? tactilePadFrames.filter((p) => !p.island) : [];
  crossingRampStats.pads = frames.length;
  const room = (x, z) => pavementTopAt(x, z) !== undefined && !insideCarriageway(x, z, -0.05) && !buildingAt(x, z);
  // (The walk as laid, exactly: where it ends in front of a pad is the pad's kerb.)
  const onWalk = (x, z) => pavementSurfaceAt(x, z) !== null;
  const ramps = [];
  for (const pad of frames) {
    const r = CROSSING_RAMPS.rampOf(pad, room, CROSSING_RAMPS.RAMP, TACTILE_PAD_SETBACK_M, onWalk);
    if (r) ramps.push(r); else crossingRampStats.noRoom += 1;
  }
  const joined = CROSSING_RAMPS.joinRamps(ramps, CROSSING_RAMPS.RAMP, room);
  crossingRampStats.ramps = joined.length;
  crossingRampStats.joined = joined.filter((r) => r.pads.length > 1).length;
  crossingRampStats.dropped = ramps.length - joined.reduce((n, r) => n + r.pads.length, 0);
  return joined;
}
//: A walk or kerb mesh's triangles cut along every ramp's outline that crosses them: { geometry,
//: inside (per triangle, 1 where it lies in a ramp) }, or null where no ramp touches the mesh. The
//: cut points carry every attribute (uv, colour) across. Interleaved meshes are left whole.
function* crossingRampCutSteps(geometry, grid, cell) {
  const names = Object.keys(geometry.attributes);
  const attrs = names.map((n) => geometry.getAttribute(n));
  if (attrs.some((a) => a.isInterleavedBufferAttribute)) return null;
  const pi = names.indexOf("position");
  if (pi < 0) return null;   // (nothing laid in it: nothing to cut)
  const P = attrs[pi].array, count = attrs[pi].count;
  const index = geometry.getIndex();
  const I = index ? index.array : null;
  const triangles = I ? index.count / 3 : count / 3;
  const vertexOf = (t, k) => (I ? I[t * 3 + k] : t * 3 + k);
  // (By number, not by text: this is asked for every triangle of the streets. Nothing near the whole mesh: nothing asked.)
  const cells = new Map();
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  for (const [key, list] of grid) { const [ix, iz] = key.split(":").map(Number); if ((ix + 1) * cell >= box.min.x && ix * cell <= box.max.x && (iz + 1) * cell >= box.min.z && iz * cell <= box.max.z) cells.set(ix * 1048576 + iz, list); }
  if (!cells.size) return null;
  const rampsAt = (minX, maxX, minZ, maxZ) => {
    let found = null;
    for (let ix = Math.floor(minX / cell); ix <= Math.floor(maxX / cell); ix += 1) for (let iz = Math.floor(minZ / cell); iz <= Math.floor(maxZ / cell); iz += 1) {
      const list = cells.get(ix * 1048576 + iz); if (list) for (const d of list) if (d.ramp && d.maxX >= minX && d.minX <= maxX && d.maxZ >= minZ && d.minZ <= maxZ) (found ||= new Set()).add(d);
    }
    return found;
  };
  const rowOf = (v) => attrs.map((a) => { const n = a.itemSize, r = new Array(n); for (let c = 0; c < n; c += 1) r[c] = a.array[v * n + c]; return r; });
  const lerp = (a, b, t) => { const rows = a.rows.map((r, k) => r.map((x, c) => x + (b.rows[k][c] - x) * t)); return { v: -1, rows, p: [rows[pi][0], rows[pi][2]] }; };
  const extra = attrs.map(() => []);
  let next = count, touched = false;
  const outIndex = [], inside = [];
  const emit = (poly, flag) => {
    const ids = poly.map((q) => { if (q.v >= 0) return q.v; q.rows.forEach((r, k) => extra[k].push(...r)); return (q.v = next++); });
    for (let k = 1; k + 1 < ids.length; k += 1) { outIndex.push(ids[0], ids[k], ids[k + 1]); inside.push(flag); }
  };
  for (let t = 0, worked = 0; t < triangles; t += 1) {
    if ((t & 8191) === 8191 || worked >= 128) { worked = 0; yield; }
    const a = vertexOf(t, 0), b = vertexOf(t, 1), c = vertexOf(t, 2);
    const xa = P[a * 3], xb = P[b * 3], xc = P[c * 3], za = P[a * 3 + 2], zb = P[b * 3 + 2], zc = P[c * 3 + 2];
    const ramps = rampsAt(Math.min(xa, xb, xc), Math.max(xa, xb, xc), Math.min(za, zb, zc), Math.max(za, zb, zc));
    if (!ramps) { outIndex.push(a, b, c); inside.push(0); continue; }
    worked += 1;
    let pieces = [[a, b, c].map((v) => ({ v, rows: rowOf(v), p: [P[v * 3], P[v * 3 + 2]] }))];
    const kept = [];
    for (const r of ramps) {
      const rest = [];
      for (const poly of pieces) {
        if (!CROSSING_RAMPS.convexMeet(poly.map((q) => q.p), r.shape, 0)) { rest.push(poly); continue; }
        const { inside: inn, outside } = CROSSING_RAMPS.clipByShape(poly, r.shape, lerp);
        if (inn) kept.push(inn);
        rest.push(...outside);
      }
      pieces = rest;
    }
    const whole = (poly) => poly.length === 3 && poly.every((q) => q.v >= 0);
    if (!kept.length && pieces.length === 1 && whole(pieces[0])) { outIndex.push(a, b, c); inside.push(0); continue; }
    if (kept.length === 1 && !pieces.length && whole(kept[0])) { outIndex.push(a, b, c); inside.push(1); touched = true; continue; }
    for (const poly of kept) emit(poly, 1);
    for (const poly of pieces) emit(poly, 0);
    touched = true;
  }
  if (!touched) return null;
  crossingRampStats.cut += 1;
  const out = new THREE.BufferGeometry();
  names.forEach((n, k) => {
    const src = attrs[k], arr = new src.array.constructor(src.array.length + extra[k].length);
    arr.set(src.array); arr.set(extra[k], src.array.length);
    out.setAttribute(n, new THREE.BufferAttribute(arr, src.itemSize, src.normalized));
  });
  out.setIndex(outIndex);
  return { geometry: out, inside: Uint8Array.from(inside) };
}
//: A ramp's walk in its own mesh, in the walk's material a shade greyer (the same squares, the
//: same joints): so it reads as the ramp, and its edge is the cut.
const rampMaterials = new Map();
//: A ramp's concrete against the walk's.
const CROSSING_RAMP_TONE = 0.93;
function crossingRampMaterial(m) {
  let r = rampMaterials.get(m);
  // One plain pour, a shade off the walk: the walk's concrete and broom finish without its squares'
  // joints (NEAR_SURFACE "apron"), so the shape reads as itself, not as squares tinted grey.
  // (docs/110: the ramp is the walk's own concrete -- the same squares carried across it from the
  // world's grid, the same weather -- a little greyer, as a newer pour beside an older one is; it
  // was a flat blue-grey sheet that read as a different material, metres across at a wide corner.)
  if (!r) { r = m.clone(); r.color.multiplyScalar(CROSSING_RAMP_TONE); r.userData = { ...m.userData, crossingRamp: true }; delete r.userData.nearSurface; r.needsUpdate = true; rampMaterials.set(m, r); }
  return r;
}
//: How far under a drop the property-line underlay is kept, where it is let down too.
const UNDERLAY_UNDER_DROP_M = 0.03;
//: A mesh's triangles inside a ramp's outline (``inside``, from crossingRampCutSteps), taken out of
//: it: the walk, its kerb, the underlay and any paving laid there give way to the ramp's own surface.
function trianglesOutOfRamps(o, inside) {
  const index = o.geometry.getIndex();
  if (!index) return 0;
  const I = index.array, keep = [];
  for (let t = 0; t < inside.length; t += 1) if (!inside[t]) keep.push(I[t * 3], I[t * 3 + 1], I[t * 3 + 2]);
  o.geometry.setIndex(keep);
  return inside.length - keep.length / 3;
}
//: A ramp is its own surface (docs/104), not the walk's triangles let down: it is laid over its
//: whole outline -- the kerb, its natural side, and its three sides -- whatever the walk had there
//: (where two walk ribbons left a gap, the underlay used to stand up through the ramp in strips),
//: as cells this size clipped exactly to the outline, each corner at the ramp's height.
const RAMP_SURFACE_CELL_M = 0.25;
function rampSurfaceMesh(r, template, gutter) {
  const shape = r.shape;
  const cx = shape.reduce((s, p) => s + p[0], 0) / shape.length, cz = shape.reduce((s, p) => s + p[1], 0) / shape.length;
  // The footway's own top just beyond each rising side, which the ramp rises to.
  let foot = -Infinity;
  for (const [p, q] of r.rise) {
    const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, dx = mx - cx, dz = mz - cz, L = Math.hypot(dx, dz) || 1;
    for (const k of [0.15, 0.4]) { const t = pavementTopAt(mx + dx / L * k, mz + dz / L * k); if (Number.isFinite(t) && t > foot) foot = t; }
  }
  if (!(foot > gutter + 0.05 && foot < gutter + 0.4)) foot = gutter - 0.002 + CROSSING_RAMPS.RAMP.lip_m;
  const names = Object.keys(template.geometry.attributes);
  const src = names.map((n) => template.geometry.getAttribute(n));
  const colour = names.includes("color") ? Array.from({ length: src[names.indexOf("color")].itemSize }, (_, k) => src[names.indexOf("color")].getComponent(0, k)) : null;
  const uvM = typeof WALK_UV_M === "number" ? WALK_UV_M : 0.9144;
  const out = names.map(() => []);
  const vertex = (x, y, z) => names.forEach((n, k) => {
    const size = src[k].itemSize;
    if (n === "position") out[k].push(x, y, z);
    else if (n === "normal") out[k].push(0, 1, 0);
    else if (n === "uv" || n === "uv1" || n === "uv2") out[k].push(x / uvM, z / uvM);
    else if (n === "color" && colour) out[k].push(...colour);
    else for (let c = 0; c < size; c += 1) out[k].push(0);
  });
  const heightAt = (x, z) => CROSSING_RAMPS.rampHeight(r, x, z, foot, gutter) ?? foot;
  const tri = (a, b, c) => { for (const [x, z, y] of [a, b, c]) vertex(x, y ?? heightAt(x, z), z); };
  // The top: the outline's cells, each clipped to it.
  const [ux, uz] = r.out, [vx, vz] = r.across, o = shape[0];
  const us = shape.map(([x, z]) => (x - o[0]) * ux + (z - o[1]) * uz), vs = shape.map(([x, z]) => (x - o[0]) * vx + (z - o[1]) * vz);
  const lerp = (a, b, t) => ({ p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t] });
  const at = (u, v) => ({ p: [o[0] + ux * u + vx * v, o[1] + uz * u + vz * v] });
  const C = RAMP_SURFACE_CELL_M;
  for (let u = Math.min(...us); u < Math.max(...us) - 1e-9; u += C) for (let v = Math.min(...vs); v < Math.max(...vs) - 1e-9; v += C) {
    const { inside } = CROSSING_RAMPS.clipByShape([at(u, v), at(u + C, v), at(u + C, v + C), at(u, v + C)], shape, lerp);
    if (!inside) continue;
    for (let k = 1; k + 1 < inside.length; k += 1) tri(inside[0].p, inside[k].p, inside[k + 1].p);
  }
  // The natural side (the kerb's line, out just past the kerb's face): a face from the ramp's edge
  // down into the gutter, so the flares' let-down kerb is closed, not open to the street.
  const onRise = (a, b) => r.rise.some(([p, q]) => [[p, q], [q, p]].some(([m, n]) => Math.hypot(m[0] - a[0], m[1] - a[1]) < 1e-6 && Math.hypot(n[0] - b[0], n[1] - b[1]) < 1e-6));
  for (let i = 0; i < shape.length; i += 1) {
    const a = shape[i], b = shape[(i + 1) % shape.length];
    if (onRise(a, b)) continue;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / C));
    for (let k = 0; k < n; k += 1) {
      const p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], q = [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n];
      const hp = heightAt(...p), hq = heightAt(...q), low = gutter - 0.02;
      if (hp < gutter + 0.005 && hq < gutter + 0.005) continue;
      tri([...p, hp], [...q, hq], [...q, low]); tri([...p, hp], [...q, low], [...p, low]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  names.forEach((n, k) => geometry.setAttribute(n, new THREE.Float32BufferAttribute(out[k], src[k].itemSize, src[k].normalized)));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, crossingRampMaterial(template.material));
  mesh.name = "walk:ramp";
  mesh.userData = { ...template.userData, surface: template.userData.surface === "walk_narrow" ? "walk_narrow" : "walk", crossingRamp: true, footY: foot };
  mesh.position.copy(template.position); mesh.quaternion.copy(template.quaternion); mesh.scale.copy(template.scale);
  mesh.matrixAutoUpdate = template.matrixAutoUpdate; mesh.matrix.copy(template.matrix); mesh.matrixWorldNeedsUpdate = true;
  mesh.renderOrder = template.renderOrder; mesh.castShadow = false; mesh.receiveShadow = template.receiveShadow;
  mesh.frustumCulled = template.frustumCulled; mesh.layers.mask = template.layers.mask;
  return mesh;
}
//: The ramps let into a walk laid after the streets were (the ground pass's setback paving,
//: module 18), while it is still flat: cut along their outlines and lowered as the street's walks
//: were. Returns the ramp's own mesh for the caller to lay beside it, or null.
let crossingRampGrid = null;
function crossingRampsOnto(mesh) {
  // (The ground pass may run before this module's own steps: then there are no ramps yet.)
  try { if (!KERB_RULES.ramps.length) return null; } catch { return null; }
  if (!KERB_RULES.ramps.length || !mesh?.geometry || Array.isArray(mesh.material)) return null;
  const cell = 6.0;
  if (!crossingRampGrid || crossingRampGrid.count !== KERB_RULES.ramps.length) {
    crossingRampGrid = new Map(); crossingRampGrid.count = KERB_RULES.ramps.length;
    for (const r of KERB_RULES.ramps) for (let ix = Math.floor(r.minX / cell); ix <= Math.floor(r.maxX / cell); ix += 1)
      for (let iz = Math.floor(r.minZ / cell); iz <= Math.floor(r.maxZ / cell); iz += 1) {
        const key = `${ix}:${iz}`; let b = crossingRampGrid.get(key); if (!b) crossingRampGrid.set(key, b = []); b.push(r);
      }
  }
  const grid = crossingRampGrid;
  const run = (gen) => { let r = gen.next(); while (!r.done) r = gen.next(); return r.value; };
  const finer = run(subdivideNearDropsSteps(mesh.geometry, grid, cell));
  if (finer !== mesh.geometry) { mesh.geometry.dispose(); mesh.geometry = finer; }
  const cut = run(crossingRampCutSteps(mesh.geometry, grid, cell));
  if (!cut) return null;
  mesh.geometry.dispose(); mesh.geometry = cut.geometry;
  // (The ramp's own surface is laid over its whole outline already: this paving gives way there.)
  trianglesOutOfRamps(mesh, cut.inside);
  const pos = mesh.geometry.getAttribute("position"), gutter = ROAD_TOP_M + 0.002;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    if (y < ROAD_TOP_M + 0.03) continue;
    const x = pos.getX(i), z = pos.getZ(i);
    let lowest = y;
    for (const r of grid.get(`${Math.floor(x / cell)}:${Math.floor(z / cell)}`) || []) {
      const h = CROSSING_RAMPS.rampHeight(r, x, z, y, gutter);
      if (h !== null && h < lowest) lowest = h;
    }
    if (lowest < y - 1e-4) pos.setY(i, lowest);
  }
  pos.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingSphere();
  crossingRampStats.setbacks += 1;
  return null;
}
function* dropKerbsAtDrivewaysSteps(ways) {
  const cell = 6.0;
  const grid = new Map();
  let openings = 0;
  let seen = 0;
  for (const way of ways) {
    if ((++seen & 255) === 0) yield;
    // Every cut the city measured, whichever house's door it turned out to be.
    const cuts = way.kerb_cuts || way.garages;
    if (way.kind !== "building" || !cuts) continue;
    for (const opening of cuts) {
      if (!opening.kp || opening.on === undefined) continue;
      const [kx, ky] = xy(opening.kp[0], opening.kp[1]);
      const bearing = opening.on * Math.PI / 180;
      const drop = {
        x: kx, z: -ky, ox: Math.sin(bearing), oz: -Math.cos(bearing),
        half: Math.max(1.1, (opening.w || 3.5) / 2), depth: Math.max(1.5, Math.min(opening.walk || 3.0, 5.0)),
      };
      // The city's kerb point is on the city's kerb line, which runs a metre or two from this
      // model's kerb on many blocks. The drop is made at the kerb that is drawn: the nearest
      // one, going inward from it the way the pavement does. Where none is near, the record
      // is of a driveway this model's kerb does not run past.
      const kerb = nearestKerbAt(drop.x, drop.z, 4.0);
      if (!kerb) continue;
      drop.x = kerb.x;
      drop.z = kerb.z;
      drop.ox = kerb.nx;
      drop.oz = kerb.nz;
      // And at the edge the pavement is actually drawn to: where the walk is laid a little past
      // the roadway's own edge (a corner piece, a wide walk by a junction), a drop begun at the
      // roadway's edge left the walk standing between it and the street, and showed as a
      // stepped trench set in from the kerb. Out to the walk's edge, to a metre and a half.
      if (typeof pavementTopAt === "function") {
        let out = 0;
        while (out < 1.5 && pavementTopAt(drop.x - drop.ox * (out + 0.1), drop.z - drop.oz * (out + 0.1)) !== undefined) out += 0.1;
        if (out > 0.05 && out < 1.5) { drop.x -= drop.ox * out; drop.z -= drop.oz * out; drop.depth += out; KERB_RULES.movedOut = (KERB_RULES.movedOut || 0) + 1; }
      }
      const reach = drop.half + APRON_FLARE_M + drop.depth;
      drop.minX = drop.x - reach; drop.maxX = drop.x + reach;
      drop.minZ = drop.z - reach; drop.maxZ = drop.z + reach;
      KERB_RULES.drops.push(drop);
      for (let ix = Math.floor((drop.x - reach) / cell); ix <= Math.floor((drop.x + reach) / cell); ix += 1) {
        for (let iz = Math.floor((drop.z - reach) / cell); iz <= Math.floor((drop.z + reach) / cell); iz += 1) {
          const key = `${ix}:${iz}`;
          let bucket = grid.get(key);
          if (!bucket) grid.set(key, bucket = []);
          bucket.push(drop);
        }
      }
      openings += 1;
    }
    // And a drop in front of every garage the photograph is sure of, cut or no cut on record.
    for (const g of way.garages || []) {
      if (!g.photo || !PHOTO_GARAGE_CERTAINTY.has(g.certainty)) continue;
      const drop = photoKerbDrop(g);
      if (!drop) continue;
      const reach = drop.half + APRON_FLARE_M + drop.depth;
      drop.minX = drop.x - reach; drop.maxX = drop.x + reach;
      drop.minZ = drop.z - reach; drop.maxZ = drop.z + reach;
      KERB_RULES.drops.push(drop);
      for (let ix = Math.floor(drop.minX / cell); ix <= Math.floor(drop.maxX / cell); ix += 1) {
        for (let iz = Math.floor(drop.minZ / cell); iz <= Math.floor(drop.maxZ / cell); iz += 1) {
          const key = `${ix}:${iz}`;
          let bucket = grid.get(key);
          if (!bucket) grid.set(key, bucket = []);
          bucket.push(drop);
        }
      }
      photoDropStats.cut += 1;
      openings += 1;
    }
  }
  // And where a car park's, a yard's or a garage's way out crosses the walk (docs/202, module 13 noteLotMouths).
  for (const drop of typeof LOT_MOUTHS !== "undefined" ? LOT_MOUTHS : []) {
    KERB_RULES.drops.push(drop);
    for (let ix = Math.floor(drop.minX / cell); ix <= Math.floor(drop.maxX / cell); ix += 1) for (let iz = Math.floor(drop.minZ / cell); iz <= Math.floor(drop.maxZ / cell); iz += 1) {
      const key = `${ix}:${iz}`; let bucket = grid.get(key); if (!bucket) grid.set(key, bucket = []); bucket.push(drop);
    }
    openings += 1;
  }
  // The curb ramp under every crossing's pad, let down the same way (docs/103, crossingRampDrops).
  for (const ramp of crossingRampDrops()) {
    const xs = ramp.shape.map((p) => p[0]), zs = ramp.shape.map((p) => p[1]);
    Object.assign(ramp, { ramp: true, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) });
    KERB_RULES.ramps.push(ramp);
    for (let ix = Math.floor(ramp.minX / cell); ix <= Math.floor(ramp.maxX / cell); ix += 1) {
      for (let iz = Math.floor(ramp.minZ / cell); iz <= Math.floor(ramp.maxZ / cell); iz += 1) {
        const key = `${ix}:${iz}`;
        let bucket = grid.get(key);
        if (!bucket) grid.set(key, bucket = []);
        bucket.push(ramp);
      }
    }
    openings += 1;
  }
  if (!openings) return 0;
  const gutter = ROAD_TOP_M + 0.002;
  let lowered = 0;
  let rampTemplate = null;
  const dropped = [];
  // (And the property-line underlay beneath the walk: left at its height, it stood up through a
  // ramp let down past it, as strips of squares across the ramp -- docs/104.)
  groups.streets.traverse((o) => { if (o.isMesh && ["walk", "walk_narrow", "walk_underlay", "kerb", "tactile_warning"].includes(o.userData.surface)) dropped.push(o); });
  for (const o of dropped) {
    // The kerb and the pavement carry a vertex every few metres along the street. Lowering only
    // the ones inside a driveway let the drop run on, as one long slope, to the next vertex
    // outside it -- a diagonal slice out of the kerb metres long. The triangles over a driveway
    // are split first, so the drop is made exactly where the driveway is and nowhere else.
    const finer = yield* subdivideNearDropsSteps(o.geometry, grid, cell);
    if (finer !== o.geometry) { o.geometry.dispose(); o.geometry = finer; }
    // And cut exactly along each ramp's outline, so its grey ends on a line through the squares
    // rather than on the triangles' stair (crossingRampCut).
    const cut = o.userData.surface === "tactile_warning" ? null : yield* crossingRampCutSteps(o.geometry, grid, cell);
    if (cut) { o.geometry.dispose(); o.geometry = cut.geometry; }
    const pos = o.geometry.getAttribute("position");
    let touched = !!cut;
    for (let i = 0; i < pos.count; i += 1) {
      if ((i & 8191) === 8191) yield;
      const y = pos.getY(i);
      if (y < ROAD_TOP_M + 0.03) continue;                 // a face's foot, already at the gutter
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const bucket = grid.get(`${Math.floor(x / cell)}:${Math.floor(z / cell)}`);
      if (!bucket) continue;
      let lowest = y;
      for (const d of bucket) {
        if (d.ramp) {
          const h = CROSSING_RAMPS.rampHeight(d, x, z, y, gutter);
          if (h !== null && h < lowest) lowest = h;
          continue;
        }
        const dx = x - d.x;
        const dz = z - d.z;
        const inward = dx * d.ox + dz * d.oz;
        const across = Math.abs(-dx * d.oz + dz * d.ox);
        const side = d.flare || APRON_FLARE_M;
        if (inward < -0.35 || inward > d.depth || across > d.half + side) continue;
        // Up the ramp from the gutter to footway level at the property line, and out across
        // the flare from full drop to none.
        // (A car park's way out is level all the way through: the lot behind it lies at the street's own level.)
        // (But a finger over it from the kerb on: two millimetres over it, the asphalt laid under it came through in slivers.)
        const rise = d.through ? 0 : Math.max(0, Math.min(1, inward / d.depth));
        const flare = across <= d.half ? 1 : 1 - (across - d.half) / side;
        const ramp = d.through ? gutter + LOT_MOUTH.over_m * Math.max(0, Math.min(1, inward / 0.3)) : gutter + (y - gutter) * rise;
        const target = y - (y - ramp) * flare;
        if (target < lowest) lowest = target;
      }
      // (A warning pad lies on the ramp, a hair above it, following it: tilted where it is on a slope.)
      if (o.userData.surface === "tactile_warning" && lowest < y - 1e-4) lowest += CROSSING_PAD_ABOVE_M;
      // (The underlay stays under whatever was let down over it.)
      if (o.userData.surface === "walk_underlay" && lowest < y - 1e-4) lowest -= UNDERLAY_UNDER_DROP_M;
      if (lowest < y - 1e-4) {
        pos.setY(i, lowest);
        touched = true;
        lowered += 1;
      }
    }
    if (touched) {
      pos.needsUpdate = true;
      o.geometry.computeVertexNormals();
      o.geometry.computeBoundingSphere();
      // Under a ramp there is the ramp (rampSurfaceMesh): the walk's, the kerb's and the underlay's
      // triangles inside its outline are taken out.
      if (cut && (o.userData.surface === "walk" || o.userData.surface === "walk_narrow") && !rampTemplate && o.parent) rampTemplate = o;
      if (cut) crossingRampStats.removed = (crossingRampStats.removed || 0) + trianglesOutOfRamps(o, cut.inside);
      if (!["kerb", "tactile_warning", "walk_underlay"].includes(o.userData.surface)) apronsOutOf(o, grid, cell);
    }
    yield;
  }
  // Each ramp's own surface over its whole outline, in the walk's material a shade greyer.
  if (rampTemplate?.parent) for (const r of KERB_RULES.ramps) {
    const mesh = rampSurfaceMesh(r, rampTemplate, gutter);
    if (!mesh.geometry.getAttribute("position").count) { mesh.geometry.dispose(); continue; }
    rampTemplate.parent.add(mesh);
    crossingRampStats.surfaces = (crossingRampStats.surfaces || 0) + 1;
    yield;
  }
  return lowered;
}
//: Where the curb is cut, the walk let down to the gutter. The walk's triangles whose middle is
//: over a cut -- the driveway's width and half its flare, from the gutter back to the property
//: line -- are taken out of its mesh into one of their own, with their own copies of the vertices
//: (the lift and the terrain drape that follow move each mesh's vertices once). It keeps the
//: walk's own material, so its squares are the walk's: the joints run on across the driveway in
//: line with the squares either side. (It was a plain pour with no joints, NEAR_SURFACE "apron",
//: and a walker by a garage stood on a blank patch in a scored walk -- the owner, 2026-12-02:
//: "the sidewalk must remain lined".)
function apronsOutOf(o, grid, cell) {
  const g = o.geometry, pos = g.getAttribute("position"), index = g.getIndex();
  const triangles = index ? index.count / 3 : pos.count / 3;
  const vertexOf = index ? (t, k) => index.getX(t * 3 + k) : (t, k) => t * 3 + k;
  const keep = [], cut = [];
  for (let t = 0; t < triangles; t += 1) {
    const a = vertexOf(t, 0), b = vertexOf(t, 1), c = vertexOf(t, 2);
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    let over = false;
    for (const d of grid.get(`${Math.floor(x / cell)}:${Math.floor(z / cell)}`) || []) {
      if (d.ramp) continue;
      const dx = x - d.x, dz = z - d.z, inward = dx * d.ox + dz * d.oz;
      if (inward >= -0.35 && inward <= d.depth && Math.abs(-dx * d.oz + dz * d.ox) <= d.half + (d.flare || APRON_FLARE_M) / 2) { over = true; break; }
    }
    (over ? cut : keep).push(a, b, c);
  }
  if (!cut.length || !o.parent || Array.isArray(o.material)) return;
  // The apron's own vertices, in the order its triangles first use them.
  const slot = new Map(), order = [];
  const local = cut.map((v) => { let s = slot.get(v); if (s === undefined) { slot.set(v, s = order.length); order.push(v); } return s; });
  const apron = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const src = g.getAttribute(name), size = src.itemSize, out = new Float32Array(order.length * size);
    order.forEach((v, i) => { for (let k = 0; k < size; k += 1) out[i * size + k] = src.getComponent(v, k); });
    apron.setAttribute(name, new THREE.BufferAttribute(out, size, src.normalized));
  }
  apron.setIndex(local);
  apron.computeBoundingSphere();
  g.setIndex(keep);
  const mesh = new THREE.Mesh(apron, o.material);
  mesh.name = `${o.name || "walk"}:apron`;
  mesh.userData = { ...o.userData, apron: true };
  mesh.position.copy(o.position); mesh.quaternion.copy(o.quaternion); mesh.scale.copy(o.scale);
  mesh.matrixAutoUpdate = o.matrixAutoUpdate; mesh.matrix.copy(o.matrix); mesh.matrixWorldNeedsUpdate = true;
  mesh.renderOrder = o.renderOrder; mesh.castShadow = o.castShadow; mesh.receiveShadow = o.receiveShadow;
  mesh.frustumCulled = o.frustumCulled; mesh.layers.mask = o.layers.mask;
  o.parent.add(mesh);
}
// Before the lift, while every height is still the flat model's: the drop reads the gutter as
// ROAD_TOP_M, and run after the lift it let every kerb and pavement near a driveway on a hill
// down to sea level -- a crater at each garage, eighty metres deep on Nob Hill.
if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();   // between whole steps too (a hop's longest task)
const kerbVerticesDropped = await runStepsSliced(dropKerbsAtDrivewaysSteps(DATA.ways));
// ---- the street's corners from its one outline (docs/184, docs/street-outline.mjs, docs/street-corners.mjs) ----
//
// A corner was what nine builders left there: two walks, two kerbs, a square, a closing, strips and
// ramps, each ended by its own rule. Where they disagreed a wedge of walk stood in the road and the
// kerb stopped short of the corner. Here, with everything laid and let down and the ground still
// flat, the roads about each junction are joined into one shape and its corners rounded; what was
// laid along that edge is cut out, and one walk, one kerb and the road in front are laid on it,
// out along each street to where the street's own kerb lies on the same line. Any angle, any number
// of streets: a bend, a fork and a square corner are all turns of one line.
const STREET_CORNERS = HEADSET ? null : await import(sharedAsset("street-corners.mjs")).catch(() => null);
const STREET_OUTLINE = HEADSET ? null : await import(sharedAsset("street-outline.mjs")).catch(() => null);
//: ... and those worked out ahead (docs/street-plans/).
const STREET_PLANS = HEADSET ? null : await import(sharedAsset("street-plans.mjs")).catch(() => null);
const POLYGON_CLIPPING = HEADSET ? null : await import(sharedAsset("vendor/polygon-clipping-0.15.7/index.mjs")).then((m) => m.default, () => null);
//: Every road as drawn, [[x, z, half width]...], and where two of them end at one place, [x, z, half].
//: The mapped footways, by 8 m: how far the nearest is from (x, z), up to ``most``.
function streetFootways() {
  const cells = new Map();
  for (const way of DATA.ways) if (/^(sidewalk|path)$/.test(way.kind) && way.points) for (let i = 1; i < way.points.length; i += 1) {
    const [a, b] = [way.points[i - 1], way.points[i]].map((q) => { const [px, py] = xy(...q); return [px, -py]; });
    for (let u = Math.floor(Math.min(a[0], b[0]) / 8); u <= Math.floor(Math.max(a[0], b[0]) / 8); u += 1) for (let v = Math.floor(Math.min(a[1], b[1]) / 8); v <= Math.floor(Math.max(a[1], b[1]) / 8); v += 1) { const k = u * 1048576 + v; if (!cells.has(k)) cells.set(k, []); cells.get(k).push([a, b]); }
  }
  return (x, z, most) => {
    let best = most;
    for (let u = Math.floor((x - most) / 8); u <= Math.floor((x + most) / 8); u += 1) for (let v = Math.floor((z - most) / 8); v <= Math.floor((z + most) / 8); v += 1) for (const [a, b] of cells.get(u * 1048576 + v) || []) {
      const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
    }
    return best;
  };
}
function streetRoads() {
  const roads = [], ends = new Map();
  for (const way of DATA.ways) {
    if (way.kind !== "street" || !way.points || way.points.length < 2 || isUnmarkedService(way) || isUndergroundWay(way) || isRoadTunnel(way) || way.bridge || Number(way.layer) > 0
        || CENTRAL_FREEWAY_WAYS.includes(way) || BRIDGE_LIFTS.get(way)) continue;
    const along = way._spans ? alongDistances(way.points) : null, whole = renderedRoadWidth(way) / 2;
    const pts = way.points.map(([lon, lat], k) => { const [x, y] = xy(lon, lat); return [x, -y, along ? halfWidthAt(way, along[k]) : whole]; });
    roads.push(pts);
    for (const [x, z, h] of [pts[0], pts[pts.length - 1]]) { const key = `${Math.round(x * 2)}:${Math.round(z * 2)}`, e = ends.get(key); if (e) { e[2] = Math.min(e[2], h); e.n += 1; } else ends.set(key, Object.assign([x, z, h], { n: 1 })); }
  }
  return { roads, nodes: [...ends.values()].filter((e) => e.n > 1), bulbs: streetBulbs() };
}
//: The kerb extensions at the corners (cornerLegs' ``bulb``: how far a street's kerb stands out there), as ground.
function streetBulbs() {
  const out = [], done = new Set();
  for (const leg of cornerLegs) for (const side of [1, -1]) {
    if (leg.way._junctionInternal) continue;
    const B = cornerNeighbourAny(leg, side), key = B && [leg.id + ":" + side, B.id + ":" + -side].sort().join("|");
    if (!B || done.has(key)) continue;
    done.add(key);
    const bulb = [leg.bulb?.[side] || 0, B.bulb?.[-side] || 0];
    if (!(bulb[0] > 0.3 || bulb[1] > 0.3)) continue;
    const frame = cornerFrame(leg, B, side); if (!frame) continue;
    const inner = [legInner(leg, side), legInner(B, -side)], at = frame.meet(...inner);
    if (!at.every((t) => Math.abs(t) < 40)) continue;
    const [kx, ky] = frame.alongA(at[0], inner[0]), run = (l, s, t) => {
      // (As far along as the city's kerb line stands out there; past the corner's own round at least.)
      let e = Math.max(t + 4, Math.min(t + 12, pavementCornerLaid.get(l.id + ":" + s)?.cut || 0));
      const out = (d) => bulbDepthAt(l.way, l.end === 0 ? s : -s, l.end === 0 ? d : l.length - d) > BULB_MIN_M;
      while (e < BULB_ZONE_M && e < l.length / 2 && (out(e) || out(e + BULB_STATION_M))) e += 0.5;
      return e - t;
    };
    out.push({ K: [kx, -ky], sides: [{ dir: [leg.dx, -leg.dy], into: [frame.na[0], -frame.na[1]], bulb: bulb[0], run: run(leg, side, at[0]) }, { dir: [B.dx, -B.dy], into: [frame.nb[0], -frame.nb[1]], bulb: bulb[1], run: run(B, -side, at[1]) }] });
  }
  return out;
}
//: The strip between a street's walk and the lots behind it (docs/street-outline.mjs lotStrips), at the walk's height,
//: with a face down to the lot. Called where the ground cover is laid (module 18): ``ground`` its rings.
var streetLawnAt;      // (set before this line is reached)
async function layLotStrips(ground, lawnAt = null) {
  streetLawnAt = lawnAt;
  // (Both by themselves: this runs before the constants further down are there.)
  const [O, C] = HEADSET || globalThis.__kerbsideStreetCorners === false ? [] : await Promise.all(["street-outline.mjs", "street-corners.mjs"].map((f) => import(sharedAsset(f)).catch(() => null)));
  if (!O?.lotStrips || !C?.stretches) return null;
  const stats = { quads: 0, m2: 0, ms: 0 };
  await runStepsSliced(timedSteps(lotStripSteps(ground, O, C, stats), stats));
  return stats;
}
function* lotStripSteps(ground, O, C, stats) {
  stats.doing = "the lots";
  const t0 = performance.now(), cell = 16, cells = new Map();
  let filed = 0;
  for (const list of ["yards", "lawns", "backyards", "front_walks", "plazas", "service_yards", "inferred"]) for (const { p } of ground[list] || []) {
    const ring = p.map((q) => { const [x, y] = xy(...q); return [x, -y]; }), xs = ring.map((q) => q[0]), zs = ring.map((q) => q[1]);
    for (let i = Math.floor(Math.min(...xs) / cell); i <= Math.floor(Math.max(...xs) / cell); i += 1) for (let j = Math.floor(Math.min(...zs) / cell); j <= Math.floor(Math.max(...zs) / cell); j += 1) { const k = i * 1048576 + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(ring); }
    if ((filed += 1) % 256 === 0) yield;
  }
  yield;
  const lot = (x, z) => Boolean(buildingAt(x, z)) || (cells.get(Math.floor(x / cell) * 1048576 + Math.floor(z / cell)) || []).some((r) => pointInRing(x, z, r));
  const world = { lot, paved: (x, z) => pavementSurfaceAt(x, z) !== null, refused: (x, z) => insideCarriageway(x, z, 0) || insideJunctionBox(x, z) || Boolean(surveyedIslandAt(x, z)) };
  const position = [], uv = [], index = [];
  const { roads } = streetRoads(), mine = (x, z) => inBoxNear(x, z) && globalThis.__kerbsideStreetCornersAt?.(x, z) !== false;
  stats.doing = "a street";
  yield;
  // (Only the stretches in this page's own ground, 40 m of street a step.)
  for (const road of roads) for (const part of C.stretches(road, mine)) {
    yield;
    for (const quad of O.lotStrips([part], world)) {
      const [a, b, c, d] = quad, tops = [a, b].map((p, k) => { const o = k ? c : d; return pavementSurfaceAt(p[0] - (o[0] - p[0]) * 0.1, p[1] - (o[1] - p[1]) * 0.1) ?? pavementSurfaceAt(p[0], p[1]); }).filter((v) => v !== null);
      if (!tops.length) continue;
      const top = Math.max(...tops), low = ROAD_TOP_M - 0.05, base = position.length / 3, up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
      for (const [x, z] of quad) { position.push(x, top, z); uv.push(x / WALK_UV_M, z / WALK_UV_M); }
      for (const [x, z] of [c, d]) { position.push(x, low, z); uv.push(x / WALK_UV_M, (z + top - low) / WALK_UV_M); }
      for (const [i, j, k] of [[0, 1, 2], [0, 2, 3], [3, 2, 4], [3, 4, 5]]) index.push(base + i, base + (up ? k : j), base + (up ? j : k));
      stampPavedRing(quad, top);
      stats.quads += 1; stats.m2 += Math.abs((c[0] - a[0]) * (d[1] - b[1]) - (c[1] - a[1]) * (d[0] - b[0])) / 2;
    }
  }
  stats.doing = "the strips' mesh";
  yield;
  if (index.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, surfaceMaterial("walk", 0xffffff, 1.0));
    mesh.userData.basis = "inferred";
    addGround(mesh, "walk");
  }
  stats.m2 = Math.round(stats.m2); stats.ms = Math.round(performance.now() - t0);
}
//: The corners laid, for what is built after (the gutter and the drains, module 21; audits).
const STREET_CORNER_PLANS = [];
//: Where a street turns, laid or left as it was: { x, z, r }, no place for a drain.
const STREET_CORNER_TURNS = [];
//: Where old walk stood in the road in front of a street's own kerb, near the junctions: cleared, nothing laid.
const STREET_STRAYS = [];
//: Ground between two roads that was neither: paved as road ([ring...]).
const STREET_THORNS = [];
//: As far in from the window's edge the page's own streets are not all there (street-plans.mjs near_m, and a street's width).
const STREET_WINDOW_EDGE_M = 50;
//: Where walk was taken back and road lies now: a street's own line still says kerb there, and the gutter (module 21) asks.
let streetGroundCleared = () => false;
const streetCornerStats = { junctions: 0, laid: 0, triangles: 0, cut: 0, refused: {}, at: [] };
window.kerbsideStreetCorners = () => ({ ...streetCornerStats, plans: STREET_CORNER_PLANS });
//: Whether a corner here is this page's to lay (its own ground and a little round it).
function inBoxNear(x, z) { return typeof detailClipBox === "undefined" || !detailClipBox.value || typeof inBoxSet !== "function" || inBoxSet(detailClipBox.value, x, z); }
//: How far (x, z) is inside this page's ground (m). A page that builds a window of the city has not all the streets about
//: a junction near the window's edge, nor their widths: what was worked out ahead from the whole city is right there.
function insideBox(x, z) { return typeof detailClipBox === "undefined" || !detailClipBox.value ? Infinity : Math.max(...detailClipBox.value.map((b) => Math.min(x - b.x, b.z - x, z - b.y, b.w - z))); }
//: Where kerbs are drawn near the corners, by tenths of a metre: asked before a corner is planned.
function* drawnKerbNearSteps(spots, reach = 17) {
  // (A bit for each ten centimetres, 8 m square by square: one set of every point was more than a set can hold, a city over.)
  const near = new Set(), squares = new Map(), big = 8, side = 80, q = big / side;
  const mark = (i, j) => { const k = Math.floor(i / side) * 1048576 + Math.floor(j / side), at = (i - Math.floor(i / side) * side) * side + j - Math.floor(j / side) * side; let b = squares.get(k); if (!b) squares.set(k, b = new Uint8Array(side * side / 8)); b[at >> 3] |= 1 << (at & 7); };
  const has = (i, j) => { const b = squares.get(Math.floor(i / side) * 1048576 + Math.floor(j / side)); if (!b) return false; const at = (i - Math.floor(i / side) * side) * side + j - Math.floor(j / side) * side; return (b[at >> 3] >> (at & 7) & 1) === 1; };
  for (const [x, z] of spots) for (let i = Math.floor((x - reach) / big); i <= Math.floor((x + reach) / big); i += 1) for (let j = Math.floor((z - reach) / big); j <= Math.floor((z + reach) / big); j += 1) near.add(i * 1048576 + j);
  const kerbs = []; groups.streets.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.userData.surface === "kerb") kerbs.push(o); });
  for (const o of kerbs) {
    const P = o.geometry.getAttribute("position"), I = o.geometry.getIndex(), n = I ? I.count : P.count;
    for (let t = 0; t < n; t += 3) for (let k = 0; k < 2; k += 1) {
      if (k === 0 && t % 12288 === 12285) yield;
      const a = I ? I.getX(t + k) : t + k, b = I ? I.getX(t + k + 1) : t + k + 1, ax = P.getX(a), az = P.getZ(a), dx = P.getX(b) - ax, dz = P.getZ(b) - az;
      if (!near.has(Math.floor(ax / big) * 1048576 + Math.floor(az / big)) && !near.has(Math.floor((ax + dx) / big) * 1048576 + Math.floor((az + dz) / big))) continue;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.09));
      for (let i = 0; i <= steps; i += 1) mark(Math.floor((ax + dx * i / steps) / q), Math.floor((az + dz * i / steps) / q));
    }
  }
  return (x, z) => { const i = Math.floor(x / q), j = Math.floor(z / q); for (let u = -1; u <= 1; u += 1) for (let v = -1; v <= 1; v += 1) if (has(i + u, j + v)) return true; return false; };
}
//: The junctions whose corners are laid here: { x, z } each, those a few steps apart as one.
function streetSpots() {
  const spots = [];
  for (const leg of cornerLegs) {
    const x = leg.nx, z = -leg.ny;
    // (An export of a few tiles asks for the corners about those alone.)
    if (leg.way._junctionInternal || !inBoxNear(x, z) || globalThis.__kerbsideStreetCornersAt?.(x, z) === false) continue;
    const q = spots.find((p) => Math.hypot(p.x - x, p.z - z) < 14); if (!q) spots.push({ x, z });
  }
  return spots;
}
//: What was worked out ahead about ``spots`` (docs/street-plans.mjs): rows by their place, only the files they stand in.
//: None in the run that makes the files.
async function streetPlanRows(spots) {
  const rows = new Map();
  if (!STREET_PLANS || globalThis.__kerbsideStreetPlans) return rows;
  const tiles = [...new Set(spots.map((p) => STREET_PLANS.tileOf(p.x, p.z)))];
  const index = await fetch(sharedAsset("street-plans/index.json"), { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (index?.schema !== STREET_PLANS.PLANS.schema) return rows;
  await Promise.all(tiles.filter((t) => index.tiles[t]).map((t) => fetch(sharedAsset(`street-plans/${t}.json?v=${index.tiles[t].sha}`)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((file) => { for (const row of file?.rows || []) rows.set(row.at.map((v) => v.toFixed(1)).join(":"), row); })));
  return rows;
}
function* planStreetCornersSteps(spots = streetSpots(), known = new Map()) {
  const S = streetCornerStats, O = STREET_OUTLINE.OUTLINE, { roads, nodes, rings = [], bulbs = [] } = streetRoads(), big = 40, cells = new Map();
  // (An export may ask for the roads themselves, for the flat test ground: tools/dev/corner_trial.mjs.)
  // (With every carriageway, lanes and all, and the junctions' boxes: what is roadway though it has no kerb line here.)
  globalThis.__kerbsideStreetRoads?.({ roads, nodes, bulbs, lanes: [...new Set([...carriagewayGrid.values()].flat())].map((s) => [0, 1, 2, 3, 4, 7, 8].map((k) => +s[k].toFixed(2))),
    boxes: [...new Set([...junctionBoxGrid.values()].flat())].map((h) => h.map(([x, y]) => [+x.toFixed(2), +(-y).toFixed(2)])), pads: tactilePadFrames.filter((p) => !p.island).map((p) => p.corners), spots: cornerLegs.filter((l) => !l.way._junctionInternal).map((l) => [+l.nx.toFixed(2), +(-l.ny).toFixed(2)]) });
  const cellsOf = (x0, z0, x1, z1) => { const out = []; for (let i = Math.floor(x0 / big); i <= Math.floor(x1 / big); i += 1) for (let j = Math.floor(z0 / big); j <= Math.floor(z1 / big); j += 1) out.push(i * 1048576 + j); return out; };
  for (const pts of roads) { const at = new Set(); for (const [x, z, h] of pts) for (const c of cellsOf(x - h, z - h, x + h, z + h)) at.add(c); for (const c of at) { if (!cells.has(c)) cells.set(c, []); cells.get(c).push(pts); } }
  const spotCells = new Map(); for (const p of spots) { const k = `${Math.floor(p.x / 60)}:${Math.floor(p.z / 60)}`; if (!spotCells.has(k)) spotCells.set(k, []); spotCells.get(k).push(p); }
  const nearestSpot = (x, z) => { let best = null, d = Infinity; for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const p of spotCells.get(`${Math.floor(x / 60) + i}:${Math.floor(z / 60) + j}`) || []) { const e = Math.hypot(p.x - x, p.z - z); if (e < d) { d = e; best = p; } } return best; };
  let footway = null;       // (old walk that a mapped footway runs on is real, and stays; looked up as the drawn kerbs are)
  const pads = tactilePadFrames.filter((p) => !p.island), padsAt = (p, r) => pads.filter((q) => Math.hypot(q.corners[0][0] - p.x, q.corners[0][1] - p.z) < r).map((q) => q.corners);
  let kerbAt = null;     // (looked up only where a junction is worked out here)
  //: How deep the walk is from the kerb at (x, z): across a gap to more of it, or to a house, of up to 1.5 m.
  const walkDepth = (x, z, nx, nz) => {
    let last = 0;
    for (let d = 0.3; d <= O.depth_most_m && d - last <= 1.5; d += 0.1) {
      const px = x + nx * d, pz = z + nz * d;
      if (buildingAt(px, pz)) return last ? d : 0;
      if (pavementSurfaceAt(px, pz) !== null) last = d;
    }
    return last;
  };
  // Where a piece's kerb lies already, by tenths of a metre.
  const lines = new Set(), tenth = (x, z) => Math.round(x * 10) * 4194304 + Math.round(z * 10), laid = (x, z) => [-0.1, 0, 0.1].some((a) => [-0.1, 0, 0.1].some((b) => lines.has(tenth(x + a, z + b))));
  const mark = (path) => { for (let i = 1; i < path.length; i += 1) { const [a, b] = [path[i - 1].p, path[i].p], k = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1) || 1; for (let j = 0; j <= k; j += 1) lines.add(tenth(a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k)); } };
  const flat = (ring) => ring.map((p) => new THREE.Vector2(p[0], p[1]));
  const triangulate = (ring, holes) => { const all = [ring, ...holes].flat(); return THREE.ShapeUtils.triangulateShape(flat(ring), holes.map(flat)).map((t) => t.map((i) => all[i])); };
  //: A plan taken in: its height, its ramps for the ones laid by the old kerb.
  const take = (plan) => {
    const tops = plan.path.map(({ p, n }) => pavementSurfaceAt(p[0] + n[0] * 0.5, p[1] + n[1] * 0.5)).filter((v) => v !== null).sort((x, y) => x - y);
    plan.top = tops.length ? tops[tops.length >> 1] : ROAD_TOP_M + 0.126;
    const r = plan.length / 2 + 8;
    // (Its own ramps for the ones laid by the old kerb.)
    for (let i = KERB_RULES.ramps.length - 1; i >= 0; i -= 1) if (Math.hypot(KERB_RULES.ramps[i].kerb[0] - plan.K[0], KERB_RULES.ramps[i].kerb[1] - plan.K[1]) < r + 6 && STREET_OUTLINE.rampReplaced(KERB_RULES.ramps[i], plan)) { KERB_RULES.ramps.splice(i, 1); S.ramps_gone = (S.ramps_gone || 0) + 1; }
    KERB_RULES.ramps.push(...plan.ramps); S.ramps_made = (S.ramps_made || 0) + plan.ramps.length;
    plan.drops = KERB_RULES.drops.filter((d) => Math.hypot(d.x - plan.K[0], d.z - plan.K[1]) < r + d.half + d.depth + 1);
    mark(plan.path); STREET_CORNER_PLANS.push(plan); STREET_CORNER_TURNS.push(...plan.turns);
  };
  const refuse = (left) => {
    for (const [x, z, why] of left) { S.refused[why] = (S.refused[why] || 0) + 1; S.at.push([+x.toFixed(1), +z.toFixed(1), why]); STREET_CORNER_TURNS.push({ x, z, r: 3 }); }
  };
  for (const spot of spots) {
    S.junctions = (S.junctions || 0) + 1; S.doing = "a junction";
    if (S.junctions % 4 === 0) yield;
    const R = O.reach_m, here = new Set(cellsOf(spot.x - R, spot.z - R, spot.x + R, spot.z + R).flatMap((c) => cells.get(c) || [])), said = {};
    // Worked out ahead, from the same ground: read, not made again.
    const ground = STREET_PLANS && STREET_PLANS.groundOf([spot.x, spot.z], { roads: here, nodes, bulbs, pads: padsAt(spot, R * 1.6) }), row = known.get(`${spot.x.toFixed(1)}:${spot.z.toFixed(1)}`);
    const fits = row && STREET_PLANS.sameGround(ground, row.ground);
    if (fits || (row && insideBox(spot.x, spot.z) < STREET_WINDOW_EDGE_M)) {
      if (!fits) S.at_edge = (S.at_edge || 0) + 1;
      const got = STREET_PLANS.unpackSpot(row, triangulate);
      STREET_STRAYS.push(...got.strays); STREET_THORNS.push(...got.thorns);
      for (const plan of got.plans) take(plan);
      refuse(got.left); S.read = (S.read || 0) + 1;
      continue;
    }
    S.made = (S.made || 0) + 1; (S.made_at ||= []).push([+spot.x.toFixed(1), +spot.z.toFixed(1), Math.round(Math.min(insideBox(spot.x, spot.z), 9999)), Boolean(row)]);
    if (globalThis.__kerbsideStreetWhy) (S.made_from ||= []).push({ at: [spot.x, spot.z], ground, row: row?.ground });
    yield;
    if (!kerbAt) { S.doing = "the drawn kerbs"; kerbAt = yield* drawnKerbNearSteps(spots.map((p) => [p.x, p.z]), O.reach_m); yield; footway = streetFootways(); yield; }
    const from = [STREET_CORNER_PLANS.length, STREET_STRAYS.length, STREET_THORNS.length];
    let edgeLines, edges;
    try { edges = STREET_OUTLINE.roadwayRings(POLYGON_CLIPPING, here, nodes.filter((n) => Math.hypot(n[0] - spot.x, n[1] - spot.z) < R * 1.5), [spot.x, spot.z], O, rings, bulbs); edgeLines = STREET_OUTLINE.outlineLines(edges); }
    catch (error) { S.refused["no outline"] = (S.refused["no outline"] || 0) + 1; continue; }
    const world = { pads: padsAt(spot, R), ramps: KERB_RULES.ramps.filter((r) => Math.hypot(r.kerb[0] - spot.x, r.kerb[1] - spot.z) < R),
      road: edges.road || [], roads: [...here], bulbs: edges.bulbs || [], clip: POLYGON_CLIPPING, walkDepth, onKerb: kerbAt, paved: (x, z) => pavementSurfaceAt(x, z) !== null, strips: STREET_STRAYS, thorns: STREET_THORNS, opening: (x, z) => insideCarriageway(x, z, 0), shut: (x, z) => Boolean(buildingAt(x, z)) || Boolean(streetLawnAt?.(x, z)), lane: (x, z) => insideCarriageway(x, z, 0) || insideJunctionBox(x, z), footway: (x, z) => footway(x, z, 0.6) < 0.6, laid, island: (x, z) => Boolean(surveyedIslandAt(x, z)), mine: (x, z) => nearestSpot(x, z) === spot };
    yield;
    for (const { line, closed } of edgeLines) {
      for (const plan of yield* STREET_OUTLINE.planLineSteps(line, closed, world, O, said)) {
        yield;
        STREET_OUTLINE.finishPlan(plan, triangulate, { island: surveyedIslandAt, road: world.road });
        if (!plan.pieces.length) { (said.left ||= []).push([...plan.K, "no shape"]); continue; }
        take(plan);
      }
      yield;
    }
    STREET_STRAYS.push(...STREET_OUTLINE.mouthStrips(STREET_CORNER_PLANS.slice(from[0]), STREET_CORNER_PLANS.slice(0, from[0]).filter((p) => Math.hypot(p.K[0] - spot.x, p.K[1] - spot.z) < O.reach_m * 1.5), world));
    refuse(said.left || []);
    globalThis.__kerbsideStreetPlans?.([spot.x, spot.z], STREET_PLANS.packSpot([spot.x, spot.z], ground, { plans: STREET_CORNER_PLANS.slice(from[0]), strays: STREET_STRAYS.slice(from[1]), thorns: STREET_THORNS.slice(from[2]), left: said.left || [] }));
  }
  globalThis.__kerbsideStreetPlans?.(null);
  return STREET_CORNER_PLANS;
}
//: The height of the walk at (x, z) of a planned corner: its top, let down by its ramps and by any
//: driveway beside it, as dropKerbsAtDrivewaysSteps lets the walk down.
function streetCornerTop(plan, x, z, gutter = ROAD_TOP_M + 0.002) {
  let low = plan.top;
  // (Its ramps and driveways by 2 m squares: this is asked for every corner of the walk.)
  if (!plan.lets) { plan.lets = new Map(); for (const [k, list] of [["r", plan.ramps], ["d", plan.drops]]) for (const q of list) for (let i = Math.floor(q.minX / 2); i <= Math.floor(q.maxX / 2); i += 1) for (let j = Math.floor(q.minZ / 2); j <= Math.floor(q.maxZ / 2); j += 1) { const c = i * 1048576 + j; let l = plan.lets.get(c); if (!l) plan.lets.set(c, l = { r: [], d: [] }); l[k].push(q); } }
  const here = plan.lets.get(Math.floor(x / 2) * 1048576 + Math.floor(z / 2));
  if (!here) return low;
  for (const r of here.r) { const h = CROSSING_RAMPS.rampHeight(r, x, z, plan.top, gutter); if (h !== null && h < low) low = h; }
  for (const d of here.d) {
    const dx = x - d.x, dz = z - d.z, inward = dx * d.ox + dz * d.oz, across = Math.abs(-dx * d.oz + dz * d.ox);
    const side = d.flare || APRON_FLARE_M;
    if (inward < -0.35 || inward > d.depth || across > d.half + side) continue;
    const flare = across <= d.half ? 1 : 1 - (across - d.half) / side;
    low = Math.min(low, plan.top - (plan.top - (d.through ? gutter + LOT_MOUTH.over_m * Math.max(0, Math.min(1, inward / 0.3)) : gutter + (plan.top - gutter) * Math.max(0, Math.min(1, inward / d.depth)))) * flare);
  }
  return low;
}
//: Steps as they are, their own work told: ``work_ms`` in all, ``longest_ms`` without a pause and what that was at;
//: ``long`` every one over 50 ms.
function* timedSteps(steps, into) {
  into.work_ms = into.longest_ms = 0; into.by = {};
  for (;;) {
    const t = performance.now(), r = steps.next(), ms = performance.now() - t;
    into.work_ms += ms; into.by[into.doing] = Math.round(((into.by[into.doing] || 0) + ms) * 10) / 10; if (ms > into.longest_ms) { into.longest_ms = ms; into.longest_in = into.doing; }
    if (ms > 50) (into.long ||= []).push(`${into.doing} ${Math.round(ms)}`);
    if (r.done) return r.value;
    yield r.value;
  }
}
function* layStreetCornersSteps(spots, known) {
  const triangles = (ring) => THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), []).map((t) => t.map((i) => ring[i]));
  const S = streetCornerStats, t0 = performance.now(), plans = yield* planStreetCornersSteps(spots, known);
  S.doing = "the grid";
  yield;
  if (!plans.length) return S;
  // What was laid there, cut out along each plan's outline.
  // (What strays in front of a street's own kerb is walk: the kerb itself is left. The road's paint ends at the new kerb.)
  const grid = new STREET_CORNERS.CutGrid(), walkGrid = new STREET_CORNERS.CutGrid(), paintGrid = new STREET_CORNERS.CutGrid(), paints = new Set(["crossing", "crossing_edges", "marking"]), kinds = new Set(["walk", "walk_narrow", "kerb", ...paints]), templates = {}, meshes = [];
  for (const plan of plans) {
    if (STREET_CORNERS.closeNose(plan, (x, z) => pavementSurfaceAt(x, z) !== null)) {
      (S.noses ||= []).push(plan.K.map((v) => +v.toFixed(1)));
      // (Road in front of it, a hair under the road that is there: the old one had a hole where the walk ran out.)
      STREET_THORNS.push(Object.assign(plan.front, { under: 0.004 }));
    }
    // (Its pieces of walk head the list of what is cleared.)
    plan.joined = STREET_CORNERS.joinConvex(plan.pieces);
    for (const ring of STREET_CORNERS.joinConvex([...plan.joined, ...plan.clear.slice(plan.pieces.length)])) { grid.add(ring); walkGrid.add(ring); }
    for (const ring of plan.joined) paintGrid.add(ring);
    yield;
  }
  for (const ring of STREET_STRAYS) walkGrid.add(ring);
  for (const ring of STREET_THORNS.flatMap((q) => triangles(q).map(CROSSING_RAMPS.hull))) { grid.add(ring); walkGrid.add(ring); }
  walkCutAway = streetGroundCleared = (x, z) => STREET_CORNERS.inGrid(walkGrid, x, z) && !STREET_CORNERS.inGrid(paintGrid, x, z);
  yield;
  groups.streets.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material) && (kinds.has(o.userData.surface) || o.userData.surface === "road")) meshes.push(o); });
  for (const o of meshes) {
    S.doing = `cutting ${o.userData.surface}`;
    const kind = o.userData.crossingRamp ? "ramp" : o.userData.surface === "walk_narrow" ? "walk" : o.userData.surface, was = o.geometry;
    const count = was.getIndex()?.count || 0;
    if (count > (templates[kind]?.count || 0) && !o.userData.apron) templates[kind] = { o, count };
    if (kind === "road") continue;
    const names = Object.keys(was.attributes), attrs = names.map((n) => was.getAttribute(n));
    if (attrs.some((a) => a.isInterleavedBufferAttribute)) continue;
    let within = paints.has(kind) ? paintGrid : kind === "kerb" ? grid : walkGrid;
    if (kind === "crossing" && was.getAttribute("uv")) {
      // (A stripe the new corner covers a good part of goes whole.)
      const stripes = yield* STREET_CORNERS.coveredStripes(was.getAttribute("position").array, was.getAttribute("uv").array, was.getIndex()?.array || null, attrs[0].count, paintGrid);
      if (stripes.length) { within = new STREET_CORNERS.CutGrid(); for (const plan of plans) for (const ring of plan.joined) within.add(ring); for (const ring of stripes) within.add(ring); S.stripes = (S.stripes || 0) + stripes.length; }
    }
    const cut = yield* STREET_CORNERS.cutAwaySteps(attrs, names.indexOf("position"), was.getIndex()?.array || null, attrs[0].count, within);
    if (!cut) continue;
    yield;
    const now = new THREE.BufferGeometry(), arrays = yield* STREET_CORNERS.tidySteps(attrs, cut.extra, attrs[0].count, cut.index);
    names.forEach((n, k) => now.setAttribute(n, new THREE.BufferAttribute(arrays[k], attrs[k].itemSize, attrs[k].normalized)));
    now.setIndex(new THREE.BufferAttribute(cut.index, 1));
    // (No larger than it was, and its normals were mixed with the rest.)
    if (was.boundingBox) now.boundingBox = was.boundingBox.clone();
    if (was.boundingSphere) now.boundingSphere = was.boundingSphere.clone();
    if (!now.getAttribute("normal")) { yield; now.computeVertexNormals(); }
    was.dispose(); o.geometry = now; S.cut += cut.cut;
    if (!cut.index.length) { o.parent?.remove(o); now.dispose(); }
    yield;
  }
  // (The warning pads lie on the walk as it now is.)
  S.doing = "the pads";
  const padCells = new Map(); for (const plan of plans) for (const ring of plan.pieces) for (let i = Math.floor(Math.min(...ring.map((p) => p[0])) / 4); i <= Math.floor(Math.max(...ring.map((p) => p[0])) / 4); i += 1) for (let j = Math.floor(Math.min(...ring.map((p) => p[1])) / 4); j <= Math.floor(Math.max(...ring.map((p) => p[1])) / 4); j += 1) { const k = `${i}:${j}`; if (!padCells.has(k)) padCells.set(k, []); padCells.get(k).push([ring, plan]); }
  groups.streets.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.surface !== "tactile_warning") return;
    const P = o.geometry.getAttribute("position"); let moved = false;
    for (let i = 0; i < P.count; i += 1) { const x = P.getX(i), z = P.getZ(i), hit = (padCells.get(`${Math.floor(x / 4)}:${Math.floor(z / 4)}`) || []).find(([ring]) => CROSSING_RAMPS.inConvex(x, z, ring, 0.02)); if (hit) { P.setY(i, streetCornerTop(hit[1], x, z) + CROSSING_PAD_ABOVE_M); moved = true; } }
    if (moved) { P.needsUpdate = true; o.geometry.computeVertexNormals(); o.geometry.computeBoundingSphere(); }
  });
  // One pavement, one kerb and the bit of road the turn leaves: a tile's corners in one mesh a kind.
  yield; S.doing = "a corner's meshes";
  // (A tile is built and done with before the next: the triangles of every corner, held as lists, took gigabytes.)
  const tiles = new Map(), uvM = typeof WALK_UV_M === "number" ? WALK_UV_M : 0.9144;
  const tileAt = ([x, z]) => { const key = `${Math.floor(x / MERGE_TILE_M)}:${Math.floor(z / MERGE_TILE_M)}`; if (!tiles.has(key)) tiles.set(key, { plans: [], thorns: [] }); return tiles.get(key); };
  for (const plan of plans) tileAt(plan.K).plans.push(plan);
  for (const ring of STREET_THORNS) tileAt(ring[0]).thorns.push(ring);
  for (const held of tiles.values()) {
  const tile = {};
  S.doing = "a corner's meshes";
  for (const plan of held.plans) {
    const into = (kind, position, uv = null, index = null) => { if (position.length) (tile[kind] ||= []).push(STREET_CORNERS.meshBlock(position, { uv, index, uv_m: uvM })); };
    const top = (x, z) => streetCornerTop(plan, x, z), fine = (x0, z0, x1, z1) => plan.ramps.some((r) => r.maxX >= x0 && r.minX <= x1 && r.maxZ >= z0 && r.minZ <= z1) || plan.drops.some((d) => d.maxX >= x0 && d.minX <= x1 && d.maxZ >= z0 && d.minZ <= z1);
    const walk = STREET_CORNERS.cornerWalk(plan, { top, shapes: plan.ramps, fine });
    into("walk", walk.walk); if (walk.ramp.length) into("ramp", walk.ramp);
    const kerb = STREET_CORNERS.cornerKerb(plan, { top, road: ROAD_TOP_M, profile: KERB_PROFILE, uv_m: uvM, fine });
    into("kerb", kerb.position, kerb.uv, kerb.index);
    const wedge = [];
    for (const [p, q, r] of plan.wedge) { const up = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); for (const w of up > 0 ? [p, r, q] : [p, q, r]) wedge.push(w[0], ROAD_TOP_M, w[1]); }
    into("road", wedge, wedge.flatMap((_, i) => (i % 3 === 0 ? [wedge[i] / 8, wedge[i + 2] / 8] : [])));
    // (What is built after knows this ground: paved in the kerb, road in the turn.)
    for (const ring of plan.joined) stampPavedRing(ring, plan.top);
    // (Its line and its turns are all that is asked of it from here on.)
    for (const k of ["pieces", "clear", "walk", "wedge", "outs", "joined", "lets", "drops"]) delete plan[k];
    S.laid += 1;
    yield;
  }
  for (const ring of held.thorns) {
    const position = [];
    for (const [p, q, r] of triangles(ring)) { const up = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); for (const w of up > 0 ? [p, r, q] : [p, q, r]) position.push(w[0], ROAD_TOP_M - (ring.under || 0), w[1]); }
    if (position.length) (tile.road ||= []).push(STREET_CORNERS.meshBlock(position, { uv_m: 8 }));
  }
  S.doing = "a tile's mesh";
  for (const [kind, blocks] of Object.entries(tile)) {
    yield;
    const like = (templates[kind] || templates.walk)?.o;
    if (!like) continue;
    const t = STREET_CORNERS.joinBlocks(blocks), n = t.position.length / 3, geometry = new THREE.BufferGeometry(), sizes = { position: 3, uv: 2, normal: 3 };
    for (const [name, size] of Object.entries(sizes)) geometry.setAttribute(name, new THREE.BufferAttribute(t[name], size));
    // (What else the mesh it stands in for carries: its colour, and nothing for the rest.)
    for (const [name, src] of Object.entries(like.geometry.attributes)) if (!sizes[name]) {
      const c = new Float32Array(n * src.itemSize);
      if (name === "color") for (let k = 0; k < src.itemSize; k += 1) { const v = src.getComponent(0, k); for (let i = k; i < c.length; i += src.itemSize) c[i] = v; }
      geometry.setAttribute(name, new THREE.BufferAttribute(c, src.itemSize));
    }
    yield;
    geometry.setIndex(new THREE.BufferAttribute(t.index, 1)); geometry.computeBoundingSphere();
    const material = kind === "ramp" && !templates.ramp ? crossingRampMaterial(like.material) : like.material, mesh = new THREE.Mesh(geometry, material);
    mesh.name = `street-corner:${kind}`;
    mesh.userData = { surface: kind === "ramp" ? "walk" : kind, streetCorner: true, ...(kind === "ramp" ? { crossingRamp: true } : {}) };
    mesh.renderOrder = like.renderOrder; mesh.receiveShadow = like.receiveShadow; mesh.castShadow = false; mesh.layers.mask = like.layers.mask;
    like.parent.add(mesh);
    S.triangles += t.index.length / 3;
  }
  yield;
  }
  STREET_STRAYS.length = STREET_THORNS.length = 0;
  S.ms = Math.round(performance.now() - t0);
  console.log(`kerbside: ${S.laid} kerb corners laid as one outline at ${S.junctions} junctions in ${S.ms} ms`);
  return S;
}
// (globalThis.__kerbsideStreetCorners = false: as laid before, for a comparison.)
if (STREET_CORNERS && STREET_OUTLINE && POLYGON_CLIPPING && globalThis.__kerbsideStreetCorners !== false) {
  try { const spots = streetSpots(); await runStepsSliced(timedSteps(layStreetCornersSteps(spots, await streetPlanRows(spots)), streetCornerStats)); } catch (error) { streetCornerStats.error = String(error?.stack || error).slice(0, 400); console.warn("kerbside: the street corners were left as laid", error); }
}
Object.assign(garageStats, { photoKerbCuts: photoDropStats.cut, photoKerbMissing: photoDropStats.noKerb });
//: Every kerb measured where it is laid, before the lift (docs/103: "some are drawing on the ground
//: and others not at all"): along each walk's street edge (NEAR_SURFACE.walkGrid's lines of this
//: page), every 2 m, whether a kerb tile stands within 0.35 m, and how high its top is; and the
//: kerb tiles lying at the road's own height away from any driveway or ramp.
function kerbAudit() {
  const cell = 1.0, tops = new Map();
  let flat = 0, flatAt = [];
  groups.streets.traverse((o) => {
    if (!o.isMesh || o.userData.surface !== "kerb") return;
    const P = o.geometry.getAttribute("position"), I = o.geometry.getIndex(), n = I ? I.count : P.count;
    for (let t = 0; t < n; t += 3) {
      const a = I ? I.getX(t) : t, b = I ? I.getX(t + 1) : t + 1, c = I ? I.getX(t + 2) : t + 2;
      const x = (P.getX(a) + P.getX(b) + P.getX(c)) / 3, z = (P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3;
      const y = Math.max(P.getY(a), P.getY(b), P.getY(c));
      const key = `${Math.floor(x / cell)}:${Math.floor(z / cell)}`;
      tops.set(key, Math.max(tops.get(key) ?? -Infinity, y));
    }
  });
  const lowAt = (x, z) => {
    for (const d of KERB_RULES.drops) if (Math.abs(x - d.x) < 6 && Math.abs(z - d.z) < 6) return true;
    for (const r of KERB_RULES.ramps) if (CROSSING_RAMPS.inConvex(x, z, r.shape, 0.4)) return true;
    return false;
  };
  for (const [key, y] of tops) {
    if (y >= ROAD_TOP_M + 0.05) continue;
    const [cx, cz] = key.split(":").map(Number);
    if (lowAt((cx + 0.5) * cell, (cz + 0.5) * cell)) continue;
    flat += 1; if (flat % 3 === 1 && flatAt.length < 30) flatAt.push([+((cx + 0.5) * cell).toFixed(1), +((cz + 0.5) * cell).toFixed(1), +(y - ROAD_TOP_M).toFixed(3)]);
  }
  let edge = 0, missing = 0, missingAt = [];
  const lines = (NEAR_SURFACE.walkGrid?.lines || []).filter((l) => l.realm === KB_WALK_REALM && l.street && !l.under && l.left && l.right);
  for (const l of lines) {
    const E = l.street > 0 ? l.left : l.right;
    for (let i = 1; i < E.length; i += 1) {
      const a = E[i - 1], b = E[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = 1; s < L; s += 2) {
        const x = a[0] + (b[0] - a[0]) * s / L, z = a[1] + (b[1] - a[1]) * s / L;
        if (!insideCarriageway(x, z, -0.6) || lowAt(x, z) || onMappedCrossing(x, z, 0.5)) continue;
        edge += 1;
        let found = false;
        for (let dx = -1; dx <= 1 && !found; dx += 1) for (let dz = -1; dz <= 1 && !found; dz += 1) {
          const y = tops.get(`${Math.floor(x / cell) + dx}:${Math.floor(z / cell) + dz}`);
          if (y !== undefined && y > ROAD_TOP_M + 0.05) found = true;
        }
        if (!found) { missing += 1; if (missing % 97 === 1 && missingAt.length < 40) missingAt.push([+x.toFixed(1), +z.toFixed(1)]); }
      }
    }
  }
  // Which merge each sample comes from (the walk without a kerb; the kerb lying on the road).
  const whose = (points, surfaces, inset) => {
    const meshes = [];
    groups.streets.traverse((o) => { if (o.isMesh && surfaces.includes(o.userData.surface)) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); meshes.push(o); } });
    const counts = {};
    for (const [x, z] of points.slice(0, 24)) {
      let key = "none";
      for (const o of meshes) {
        const b = o.geometry.boundingBox;
        if (x < b.min.x - inset || x > b.max.x + inset || z < b.min.z - inset || z > b.max.z + inset) continue;
        const P = o.geometry.getAttribute("position"), I = o.geometry.getIndex(), n = I ? I.count : P.count;
        let hit = false;
        for (let t = 0; t < n && !hit; t += 3) {
          const a = I ? I.getX(t) : t, bb = I ? I.getX(t + 1) : t + 1, c = I ? I.getX(t + 2) : t + 2;
          const ax = P.getX(a), az = P.getZ(a), bx = P.getX(bb), bz = P.getZ(bb), cx = P.getX(c), cz = P.getZ(c);
          for (const [dx, dz] of [[0, 0], [inset, 0], [-inset, 0], [0, inset], [0, -inset]]) {
            const qx = x + dx, qz = z + dz;
            const d1 = (qx - bx) * (az - bz) - (ax - bx) * (qz - bz), d2 = (qx - cx) * (bz - cz) - (bx - cx) * (qz - cz), d3 = (qx - ax) * (cz - az) - (cx - ax) * (qz - az);
            if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) { hit = true; break; }
          }
        }
        if (hit) { key = o.userData.mergeKey || o.name || o.userData.surface; break; }
      }
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  };
  return { kerbCells: tops.size, flatOnRoad: flat, flatAt, flatFrom: whose(flatAt, ["kerb"], 0.3), edgePoints: edge, edgeNoKerb: missing, missingAt,
    missingFrom: whose(missingAt, ["walk", "walk_narrow"], 0.4) };
}
const KERB_AUDIT = kerbAudit();
window.kerbsideKerbAudit = () => ({ ...KERB_AUDIT });

// Everything at ground level stands on the ground the lidar measured (the tunnels carry their own).
await liftOntoGroundAsync(groups.streets, "Standing the streets on the ground");
installTunnelVoidCuts(groups.streets,true);
installTunnelVoidCuts(groups.mapped3d,true);
for(const tile of terrainTiles)installTunnelVoidCuts(tile);
// The survey layers that were built in the flat model's frame, beside the streets, stand on
// the same ground. Left out of the lift, the measured-kerb bands lay at the flat model's
// height while the city around them had been raised onto the hill: 2,244 ribbons at y = 0.24
// under a Sunset that the lidar puts at 79 m, which is 74 m of solid ground between the
// viewer and the layer. Nobody had seen it because the layer is off until asked for -- which
// is exactly why it was worth asking.
for (const [name, label] of [["kerbs", "Standing the measured kerbs on the ground"],
                             ["official", "Standing the city's records on the ground"],
                             ["chunks", "Standing the survey chunks on the ground"]]) {
  if (groups[name] && groups[name].children.length) {
    await liftOntoGroundAsync(groups[name], label);
  }
}
await settleOntoPavement();
// Pits set into the pavement once both are down (PIT_SETTLE_RULE); openings cut on these walks.
await runStepsSliced(cellFineSurfacesSteps(groups.streets));
markStreetSurfacesLaid?.();
groundReady.then(async ok => {
  if (ok === false || !vegetationLibrary || !treePlotCorners.size) return;
  const n=await settleOnto(PIT_SETTLE_RULE);
  const api=await import(sharedAsset("sf-tree-placement.mjs"));
  const grid=api.plotIndex(treePlotCorners.values()), walks=[];
  groups.streets.traverse(o=>{
    if (o.isMesh && ["walk","walk_narrow","walk_underlay"].includes(o.userData.surface)) walks.push(o);
  });
  const unitTreeScale=new THREE.Vector3(1,1,1);
  for (const mesh of walks) {
    // Ground ribbons are built in region coordinates. Translate plots into a placed
    // mesh's frame only when its geometry actually uses one.
    if (!mesh.position.lengthSq() && mesh.quaternion.w===1 && mesh.scale.equals(unitTreeScale))
      api.cutPavement(THREE,mesh.geometry,grid,vegetationLibrary.clipOutsidePrisms);
    await maybeYield("Cutting tree plots into the pavement");
  }
  window.kerbsideReady = Object.assign(window.kerbsideReady || {}, { treePits:n });
}).catch(error=>console.warn("kerbside: tree plot settlement",error));
clipDetailWorld();
groundReady.then(()=>clipDetailWorld());
// The lowered houses' floors cut through whatever else is laid on the hill (INDOOR_CUT_SURFACES).
installIndoorGroundCut(groups.streets);
groundReady.then(() => installIndoorGroundCut(groups.ground));
//: For anything driving the page -- the audit's photographs, a test -- the moment the streets
//: are finished; the ground cover sets its own flag when it is down (see the ground fetch).
window.kerbsideReady = Object.assign(window.kerbsideReady || {}, { streets: true });
// Every material's shader compiled now, in the background where the driver can (parallel
// compile), rather than the first frame each thing comes into view -- a stall of up to a
// second, every time, the first time a house, a sign or a tree kind appeared.
if (renderer.compileAsync) renderer.compileAsync(scene, camera).catch(() => {});

const districtColors = [0x1d4d58, 0x355038, 0x4a3e61, 0x5a4930, 0x533749, 0x29475f];
DATA.districts.forEach((d, i) => {
  const [x1, y1] = xy(d.west, d.north);
  const [x2, y2] = xy(d.east, d.south);
  // A district is a label for a part of the city, not a thing standing in it. This used to be
  // a six-metre-tall translucent box covering a whole neighbourhood, and it was eating the
  // bottoms of buildings: a transparent mesh still writes depth by default, and the transparent
  // queue is sorted by object rather than by fragment, so wherever a district sorted in front
  // of a building the building's lowest six metres failed the depth test and vanished. What was
  // left was the top of a tower hanging in the air with nothing under it -- which looked like a
  // geometry bug in the buildings and was nothing of the kind.
  //
  // It is now a tint on the ground, under the roadway, writing no depth at all.
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.abs(x2 - x1), Math.abs(y1 - y2)),
    new THREE.MeshBasicMaterial({
      color: districtColors[i % districtColors.length],
      // Faint. As a six-metre box at 0.2 this was a tinted volume you looked through; as a
      // ground plane the same opacity is a sheet of colour over a dark background, and the
      // block interiors came out mint green.
      transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((x1 + x2) / 2, -0.08, -(y1 + y2) / 2);
  groups.districts.add(mesh);
  labelAt(d.name, (d.west + d.east) / 2, (d.south + d.north) / 2, 54, groups.districts, "#ffffff", "district");
});

const FURNITURE_POST_H_M = 2.7;
const FURNITURE_PANEL_BOTTOM_M = 2.05;
const MUNI_SHELTER_LENGTH_M = 4.0;
const MUNI_SHELTER_DEPTH_M = 1.45;
const MUNI_SHELTER_HEIGHT_M = 2.6;

//: How far a published curb-policy line may sit from this model's own kerb and still be taken to
//: describe it. Beyond this the line belongs to a street this model does not draw.
const CURB_SNAP_REACH_M = 14.0;
//: A jump further than this between consecutive snapped points means the policy line has left
//: this kerb for another one, not that it has bent.
const CURB_RUN_BREAK_M = 8.0;
//: Sampling step along a policy line before snapping. Finer than the kerb's own curvature.
const CURB_SAMPLE_M = 1.5;
//: The paint on a kerb is the top of the kerb and its face. This is the top.
const CURB_BAND_W_M = 0.16;

//: A kerb running more than this away from the policy line's own direction is a different kerb.
const CURB_ALIGN_DEG = 38.0;

//: Whether a car may stand at the kerb point (x, z), along (ax, az), ``halfLen`` either way:
//: null where it may, else why not -- a driveway, or paint: red (no stopping) and blue
//: (disabled) never; yellow (commercial loading) only a delivery vehicle; white (passenger
//: loading) only a fare or a ride-hail stop; green (short-term) anyone. ``kind``: "delivery",
//: "passenger" or null.
function kerbParking(x, z, ax, az, halfLen = 2.4, kind = null) {
  if (!KERB_RULES.dropGrid || KERB_RULES.dropGrid.count !== KERB_RULES.drops.length) {
    const grid = new Map();
    for (const d of KERB_RULES.drops)
      for (let ix = Math.floor(d.minX / 16); ix <= Math.floor(d.maxX / 16); ix += 1)
        for (let iz = Math.floor(d.minZ / 16); iz <= Math.floor(d.maxZ / 16); iz += 1) {
          const k = ix * 1048576 + iz;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(d);
        }
    grid.count = KERB_RULES.drops.length;
    KERB_RULES.dropGrid = grid;
  }
  const near = new Set();
  for (let ix = Math.floor((x - halfLen) / 16); ix <= Math.floor((x + halfLen) / 16); ix += 1)
    for (let iz = Math.floor((z - halfLen) / 16); iz <= Math.floor((z + halfLen) / 16); iz += 1)
      for (const d of KERB_RULES.dropGrid.get(ix * 1048576 + iz) || []) near.add(d);
  for (const d of near) {
    if (x < d.minX - halfLen || x > d.maxX + halfLen || z < d.minZ - halfLen || z > d.maxZ + halfLen) continue;
    const along = (d.x - x) * ax + (d.z - z) * az, across = Math.abs((d.x - x) * az - (d.z - z) * ax);
    if (Math.abs(along) < halfLen + d.half + 0.3 && across < 3) return "driveway";
  }
  if (!KERB_RULES.paintGrid) {
    KERB_RULES.paintGrid = new Map();
    for (const s of KERB_RULES.paint) {
      for (let ix = Math.floor(Math.min(s[0], s[2]) / 8); ix <= Math.floor(Math.max(s[0], s[2]) / 8); ix += 1)
        for (let iz = Math.floor(Math.min(s[1], s[3]) / 8); iz <= Math.floor(Math.max(s[1], s[3]) / 8); iz += 1) {
          const k = ix * 1048576 + iz;
          if (!KERB_RULES.paintGrid.has(k)) KERB_RULES.paintGrid.set(k, []);
          KERB_RULES.paintGrid.get(k).push(s);
        }
    }
  }
  for (let t = -halfLen; t <= halfLen + 1e-6; t += 1) {
    const px = x + ax * t, pz = z + az * t, list = KERB_RULES.paintGrid.get(Math.floor(px / 8) * 1048576 + Math.floor(pz / 8)) || [];
    for (const [sx, sz, ex, ez, colour] of list) {
      const ux = ex - sx, uz = ez - sz, L2 = ux * ux + uz * uz || 1, k = Math.max(0, Math.min(1, ((px - sx) * ux + (pz - sz) * uz) / L2));
      if (Math.hypot(px - sx - ux * k, pz - sz - uz * k) > 1.2) continue;
      if (colour === "red" || colour === "blue") return `${colour} kerb`;
      if (colour === "yellow" && kind !== "delivery") return "yellow kerb (loading)";
      if (colour === "white" && kind !== "passenger") return "white kerb (passengers)";
    }
  }
  return null;
}
//: How much nearer a piece's round end has to be than any straight edge to be the kerb (m).
//: (A var: the kerb is asked for by modules that run before this line is reached.)
var KERB_END_NEARER_M = 0.75;
//: A street's name as a key the transit agencies' and the map's spellings share: "Laguna St",
//: "Laguna Street" and "LAGUNA ST" are one street.
const STREET_SUFFIXES = new Set(["st", "street", "ave", "av", "avenue", "blvd", "boulevard", "rd", "road", "dr", "drive",
  "way", "ter", "terrace", "pl", "place", "ln", "lane", "ct", "court", "hwy", "highway"]);
function kerbStreetKey(name) {
  if (!name) return null;
  const words = String(name).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  while (words.length > 1 && STREET_SUFFIXES.has(words[words.length - 1])) words.pop();
  return words.join(" ") || null;
}
//: The street a stop stands on: the first of the two in its name ("Laguna St & Chestnut St" is on
//: Laguna, at Chestnut).
function stopStreetKey(stopName) {
  const first = String(stopName || "").split(/\s*(?:&|\bat\b|\/)\s*/i)[0];
  return kerbStreetKey(first);
}
function nearestKerbAt(x, z, reach = CURB_SNAP_REACH_M, alongX = null, alongZ = null, street = null) {
  // The closest point on a carriageway edge, and the way out of the road from there.
  //
  // SFMTA digitises its curb policy against its own centrelines. This model derives its kerbs
  // from measured curb geometry clamped to the room between neighbouring streets. The two are
  // close and never equal, so a policy line drawn where its own data puts it lands in the middle
  // of the roadway on one block and out on the pavement on the next -- which is exactly what red
  // zones floating in traffic looked like. Snapped to the kerb this model actually drew, it
  // lands on the kerb.
  const cx = Math.floor(x / CARRIAGEWAY_CELL);
  const cz = Math.floor(z / CARRIAGEWAY_CELL);
  const span = Math.max(1, Math.ceil(reach / CARRIAGEWAY_CELL));
  // A piece's edge is two straight lines and, as the roadway test has it, a round end past each
  // of its ends. Beside a corner of the street's line -- and a street that follows its kerb has
  // one every few metres -- a point a hand inside the kerb is nearer the next piece's round end
  // than the straight edge it stands beside, and that round end lies inside the roadway there:
  // the "kerb" it gave stood up to 0.2 m in from the kerb for a metre or two either side of
  // every corner of the line, and a gutter laid on it went in and out along the block (Webster
  // Street, 2026-11-24). So the straight edges are asked first (``best``), and a round end
  // (``cap``) is the kerb only where it is clearly the nearer: the end of a street, the outside
  // of a bend.
  let best = null, cap = null;
  for (let dx = -span; dx <= span; dx += 1) {
    for (let dz = -span; dz <= span; dz += 1) {
      const bucket = carriagewayGrid.get((cx + dx) * 1048576 + (cz + dz));
      if (!bucket) continue;
      for (const [ax, az, bx, bz, mean, , way, halfA, halfB] of bucket) {
        // (``street``: only a kerb of the street of that name -- a bus stop named for it.)
        if (street && kerbStreetKey(way?.name) !== street) continue;
        const ux = bx - ax;
        const uz = bz - az;
        const lengthSquared = ux * ux + uz * uz;
        if (lengthSquared < 1e-9) continue;
        const raw = ((x - ax) * ux + (z - az) * uz) / lengthSquared;
        const t = Math.max(0, Math.min(1, raw)), past = raw < 0 || raw > 1;
        // (The width beside this point: a street that follows its kerb tapers along the piece.)
        const half = halfA === halfB || halfA === undefined ? mean : halfA + (halfB - halfA) * t;
        const px = ax + ux * t;
        const pz = az + uz * t;
        const ox = x - px;
        const oz = z - pz;
        const away = Math.hypot(ox, oz);
        if (away < 1e-6) continue;                 // on the centreline: no side to be on
        const gap = Math.abs(away - half);
        if (gap > reach || (past ? cap && gap >= cap.gap : best && gap >= best.gap)) continue;
        const run = Math.sqrt(lengthSquared);
        // A kerb only describes this policy line if it runs the same way the line does. Without
        // that, consecutive samples near a corner snap alternately to the two streets meeting
        // there and the band comes out as a fan of triangles instead of a strip along one kerb.
        if (alongX !== null) {
          const dot = Math.abs((ux / run) * alongX + (uz / run) * alongZ);
          if (dot < Math.cos((CURB_ALIGN_DEG * Math.PI) / 180)) continue;
        }
        const nx = ox / away;
        const nz = oz / away;
        const kerbX = px + nx * half;
        const kerbZ = pz + nz * half;
        // A kerb is where a roadway stops. Where streets overlap -- an alley meeting an avenue,
        // a tunnel portal under a surface street -- the nearest carriageway edge can be the
        // alley's, and the alley's edge lies in the middle of the avenue. Snapping to it put
        // red zones and transit boxes out in the traffic lanes of Stockton Street. If the
        // candidate is still inside a roadway it is not a kerb, whatever it is nearest to.
        if (insideCarriageway(kerbX, kerbZ, 0.30)) continue;
        const found = {
          gap,
          x: kerbX, z: kerbZ,                      // the kerb itself
          nx, nz,                                  // out of the road
          ax: ux / run, az: uz / run,              // along the street
          half,
        };
        // (Asked for a named street -- a bus stop's -- whether this kerb is a divided half's
        // median side, the left of its traffic: no bus stops there but at an island, docs/127.)
        if (street && typeof isDividedHalf === "function" && isDividedHalf(way)) {
          const sign = onewaySign(way);
          if (sign) found.median = (nx * -(sign * uz) + nz * (sign * ux)) / run < 0;
        }
        if (past) cap = found; else best = found;
      }
    }
  }
  return best && cap ? (cap.gap < best.gap - (KERB_END_NEARER_M ?? 0.75) ? cap : best) : best || cap;
}

function kerbRunsFor(record, maxTurnDeg = null) {
  // A policy record's lines, resampled and snapped onto this model's kerb, broken wherever the
  // snap jumps to a different street.
  //
  // `maxTurnDeg` breaks the run where the kerb turns. A thin band of paint follows a kerb round
  // a corner quite happily, but anything offset far into the road cannot: offset three metres
  // inward, the two sides of a corner converge and cross, and the strip comes out as a fan of
  // wedges with its far edge collapsed to nothing. A bus zone is a straight stretch of kerb in
  // any case -- no bus loads passengers round a corner -- so breaking there is right twice over.
  const runs = [];
  const turnLimit = maxTurnDeg === null ? null : Math.cos((maxTurnDeg * Math.PI) / 180);
  for (const coords of record.lines || []) {
    if (!Array.isArray(coords) || coords.length < 2) continue;
    let run = [];
    const flush = () => { if (run.length >= 2) runs.push(run); run = []; };
    for (let i = 1; i < coords.length; i += 1) {
      const a = coords[i - 1];
      const b = coords[i];
      if (!a || !b) continue;
      const [ax, ay] = xy(a[0], a[1]);
      const [bx, by] = xy(b[0], b[1]);
      const az = -ay;
      const bz = -by;
      const span = Math.hypot(bx - ax, bz - az);
      if (span < 1e-6) continue;
      const lineX = (bx - ax) / span;
      const lineZ = (bz - az) / span;
      const steps = Math.max(1, Math.ceil(span / CURB_SAMPLE_M));
      for (let step = i === 1 ? 0 : 1; step <= steps; step += 1) {
        const t = step / steps;
        const snap = nearestKerbAt(ax + (bx - ax) * t, az + (bz - az) * t,
                                   CURB_SNAP_REACH_M, lineX, lineZ);
        if (!snap) { flush(); continue; }
        const last = run[run.length - 1];
        if (last) {
          // A jump to another kerb, or a reversal of the side we are painting, ends the run.
          const moved = Math.hypot(snap.x - last.x, snap.z - last.z);
          const sameSide = snap.nx * last.nx + snap.nz * last.nz > 0.2;
          const turned = turnLimit !== null
            && snap.nx * last.nx + snap.nz * last.nz < turnLimit;
          if (moved > CURB_RUN_BREAK_M || !sameSide || turned) flush();
        }
        run.push(snap);
      }
    }
    flush();
  }
  return runs;
}

//: A sign point inside the roadway is carried this far onto the pavement from the nearest
//: kerb: a post stands a foot or so back from the kerb face.
const FURNITURE_KERB_SETBACK_M = 0.45;
//: And no further than this. A stop sign is digitised in the middle of the junction it
//: controls, seven metres from any kerb of a fifteen-metre street.
const FURNITURE_SNAP_REACH_M = 12.0;
//: A post's foot stands at least this far behind the kerb's face: one nearer (or in the road by
//: less than a hand, which a slack of +0.25 let stand) is carried back to the setback. 58 posts
//: stood in the gutter or straddled the kerb in the Marina (docs/103).
const FURNITURE_KERB_CLEAR_M = 0.3;

//: The roadway no carriageway covers: where an island was said to be and is not, and none was
//: built (module 15 kbStaleIslandAt), and the asphalt the fill laid between the kerbs (module 16
//: roadFillAreaAt) -- no kerb is there, and no post or shelter stands there (docs/135a).
function kbStaleGround(x, z) {
  return (typeof kbStaleIslandAt === "function" && kbStaleIslandAt(x, z))
    || (typeof roadFillAreaAt === "function" && roadFillAreaAt(x, z));
}
function nearestGroundOffRoad(x, z, reach) {
  // The nearest point to (x, z) that is on neither a carriageway nor a junction box, by rings
  // of samples outward.
  for (let r = 0.6; r <= reach; r += 0.4) {
    for (let k = 0; k < 16; k += 1) {
      const a = (k / 16) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (insideCarriageway(px, pz, 0.15) || insideJunctionBox(px, pz)) continue;
      const sx = px + Math.cos(a) * FURNITURE_KERB_SETBACK_M;
      const sz = pz + Math.sin(a) * FURNITURE_KERB_SETBACK_M;
      if (buildingAt(sx, sz) || insideCarriageway(sx, sz, -FURNITURE_KERB_CLEAR_M)
          || insideJunctionBox(sx, sz) || (typeof kbStaleGround === "function" && kbStaleGround(sx, sz))) continue;
      return [sx, sz];
    }
  }
  return null;
}

//: A stop's flag stands on a pavement or on a kerbed island beside the stop, never in the road.
//: "Off the carriageway" was not enough: at Fillmore & Chestnut the gap between the street's two
//: halves is not carriageway, and the Muni flag's pole stood there, in the asphalt beside the
//: bus island (2026-11-26). Raised pavement or a surveyed island, clear of the crossings.
const STOP_FLAG_GROUND_REACH_M = 10;
function onStopFlagGround(x, z) {
  if (insideCarriageway(x, z, 0.05) || insideJunctionBox(x, z) || buildingAt(x, z)) return false;
  // (Nor where an island was said to be and is not, docs/135a.)
  if (typeof kbStaleIslandAt === "function" && kbStaleIslandAt(x, z)) return false;
  if (typeof onCrossingGround === "function" && onCrossingGround(x, z)) return false;
  // On an island, a hand in from its kerb all round.
  if (typeof surveyedIslandAt === "function" && surveyedIslandAt(x, z)) {
    return [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].every(([dx, dz]) => surveyedIslandAt(x + dx, z + dz));
  }
  const top = pavementTopAt(x, z);
  return top !== undefined && top > ROAD_TOP_M + 0.04;
}
//: A stop's pole stands at the edge of the pavement: this far behind the kerb's face, as the
//: city sets a sign post (18 inches), where a rider waits by it and a driver pulls in to it.
//: The stop's own point is a schedule's point, digitised against a centre line: it lies in the
//: roadway as often as beside it, and on a wide pavement it can be anywhere across it.
const STOP_FLAG_KERB_SETBACK_M = 0.5;
//: The pavement-edge spot for a stop at (x, z): beside the nearest kerb this model drew, a
//: little in from it, on stop-flag ground. Null where there is no kerb within reach or the
//: ground behind it is not pavement (the caller falls back on the nearest stop-flag ground).
function stopFlagKerbSpot(x, z, reach = STOP_FLAG_GROUND_REACH_M) {
  // On a boarding island the pole is the island's: it stays where it is.
  if (typeof surveyedIslandAt === "function" && surveyedIslandAt(x, z)) return null;
  const kerb = typeof nearestKerbAt === "function" ? nearestKerbAt(x, z, reach) : null;
  if (!kerb) return null;
  for (const back of [STOP_FLAG_KERB_SETBACK_M, 0.7, 0.9, 0.35]) {
    const px = kerb.x + kerb.nx * back, pz = kerb.z + kerb.nz * back;
    if (onStopFlagGround(px, pz)) return [px, pz];
  }
  // Beside a park or a green there is no poured pavement behind the kerb, and the stop is real
  // all the same: its pole stands on the verge there. Not in the gap between a street's two
  // halves, though (the road is a few metres further out that way too).
  const px = kerb.x + kerb.nx * STOP_FLAG_KERB_SETBACK_M, pz = kerb.z + kerb.nz * STOP_FLAG_KERB_SETBACK_M;
  const clear = (x2, z2) => !insideCarriageway(x2, z2, 0.05) && !insideJunctionBox(x2, z2);
  if (clear(px, pz) && !buildingAt(px, pz) && !(typeof onCrossingGround === "function" && onCrossingGround(px, pz))
      && [1.5, 3, 5, 7].every((out) => clear(kerb.x + kerb.nx * out, kerb.z + kerb.nz * out))) return [px, pz];
  return null;
}
//: The nearest stop-flag ground to (x, z), within reach, as an anchor; or null. The pavement's
//: edge first (stopFlagKerbSpot), wherever the point itself is; else the nearest ground to it.
function stopFlagGroundNear(x, z, reach = STOP_FLAG_GROUND_REACH_M) {
  const at = (px, pz) => {
    const top = pavementTopAt(px, pz);
    return { x: px, z: pz, y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(px, pz) };
  };
  const edge = stopFlagKerbSpot(x, z, reach);
  if (edge) { stopFlagGroundStats.atKerb += 1; return at(edge[0], edge[1]); }
  if (onStopFlagGround(x, z)) return at(x, z);
  for (let r = 0.3; r <= reach + 1e-6; r += 0.3) {
    const n = Math.max(12, Math.round(r * 8));
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (onStopFlagGround(px, pz)) return at(px, pz);
    }
  }
  return null;
}
//: A stop flag's anchor: the sign's own, moved on to stop-flag ground if it is not on it, or
//: null (the flag is not drawn) where there is none within reach.
function stopFlagAnchor(item) {
  const a = furnitureAnchor(item);
  if (!a) return null;
  const spot = stopFlagGroundNear(a.x, a.z);
  if (!spot) { stopFlagGroundStats.dropped += 1; return null; }
  if (spot.x !== a.x || spot.z !== a.z) stopFlagGroundStats.moved += 1;
  return spot;
}
var stopFlagGroundStats = { moved: 0, dropped: 0, atKerb: 0 };
window.kerbsideStopFlagGround = () => ({ ...stopFlagGroundStats });

function furnitureAnchor(item, reach = FURNITURE_SNAP_REACH_M) {
  if (item && item.fixedAnchor) return item.fixedAnchor;
  if (!item || !item.p || item.p.length < 2) return null;
  let [x, y] = xy(item.p[0], item.p[1]);
  let z = -y;
  // (Off a sharp island nose it stands on the nose instead, docs/103: module 15 kbOffNose.)
  const nose = typeof kbPoleMoved === "function" ? kbPoleMoved(x, z) : null;
  if (nose) { x = nose[0]; z = nose[1]; }
  // (On the roadway beside an island built, or where an island was said to be and is not: onto
  // the island built; on one, a hand in from its kerb. Else, on the roadway, to the kerb.
  // Module 15 kbTransfer, docs/134 and docs/135a.)
  const snap = typeof kbTransfer === "function" ? kbTransfer(x, z) : null;
  if (snap?.island) { if (snap.moved) kbStaleStats.furnitureMoved += 1; x = snap.x; z = snap.z; }
  else if (snap?.road) kbStaleStats.furnitureOff += 1;
  // (On a kerb island it stands where the city put it: the island was built round it, docs/98.)
  const onIsland = Boolean(snap?.island) || (typeof surveyedIslandAt === "function" && surveyedIslandAt(x, z));
  if (!onIsland && (snap?.road || insideBikeLane(x, z, 0.15) || insideCarriageway(x, z, -FURNITURE_KERB_CLEAR_M))) {
    // SFMTA's sign points are digitised against its centrelines and a good half of them land
    // on the roadway of this model, whose kerbs are a metre or two from where the city's
    // lines put them. They were dropped -- 14,000 of 24,600 signs -- when they are simply
    // on the wrong side of a kerb that is close by. Carried to the nearest kerb and set back
    // from it, a sign stands where a sign stands.
    const kerb = nearestKerbAt(x, z, reach);
    let moved = false;
    if (kerb) {
      const kx = kerb.x + kerb.nx * FURNITURE_KERB_SETBACK_M;
      const kz = kerb.z + kerb.nz * FURNITURE_KERB_SETBACK_M;
      // (Nor where an island was said to be and is not: a kerb there is the old ring's.)
      if (!insideCarriageway(kx, kz, -FURNITURE_KERB_CLEAR_M) && !insideJunctionBox(kx, kz)
          && !buildingAt(kx, kz) && !(typeof kbStaleGround === "function" && kbStaleGround(kx, kz))) { x = kx; z = kz; moved = true; }
    }
    if (!moved) {
      // At a junction the nearest kerb of one street is inside the other, and nearestKerbAt
      // rightly refuses it. The nearest ground that is not roadway is the corner, and that is
      // where a stop sign stands.
      const spot = nearestGroundOffRoad(x, z, reach);
      if (!spot) return null;
      x = spot[0];
      z = spot[1];
    }
  }
  // (On a walk or an island: else carried onto the nearest walk, or left out on the roadway with
  // none near. Docs/137b.)
  if (!onIsland && typeof furnitureWalkSpot === "function" && !(typeof walks1218Off === "function" && walks1218Off("furniture"))) {
    const spot = furnitureWalkSpot(x, z);
    if (spot === null) return null;
    x = spot[0]; z = spot[1];
  }
  if (typeof offWarningPad === "function") [x, z] = offWarningPad(x, z);
  // (In a car park's way out, or before a garage: to the side of it, docs/202.)
  if (!onIsland && typeof clearOfDriveway === "function" && typeof LOT_MOUTHS !== "undefined") {
    const side = clearOfDriveway(x, z, DRIVEWAY_SIDE_CLEAR_M, (a, b) => pavementTopAt(a, b) !== undefined);
    if (side) { x = side.x; z = side.z; lotMouthStats.things_moved += 1; }
  }
  const top = pavementTopAt(x, z);
  // On the hill over a tunnel mouth, on the hill: a sign post at ground level there stood
  // in the middle of the bore.
  const lift = groundLiftAt(x, z);
  return { x, z, y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + lift };
}
//: No post stands on a crossing's yellow warning pad (docs/184): it steps to the nearest walk beside the pad, a metre and a
//: half at most, and stays where it is when there is none. A lamp stood in the middle of one at (-1619, -543).
const WARNING_PAD_CLEAR_M = 0.2, warningPads = { n: -1, cells: new Map(), moved: 0 };
function onWarningPad(x, z) {
  if (typeof tactilePadFrames === "undefined") return false;
  if (warningPads.n !== tactilePadFrames.length) {
    warningPads.n = tactilePadFrames.length; warningPads.cells.clear();
    for (const pad of tactilePadFrames) for (const key of new Set(pad.corners.flatMap(([px, pz]) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${Math.floor(px / 2) + i}:${Math.floor(pz / 2) + j}`))))) { if (!warningPads.cells.has(key)) warningPads.cells.set(key, []); warningPads.cells.get(key).push(pad.corners); }
  }
  return (warningPads.cells.get(`${Math.floor(x / 2)}:${Math.floor(z / 2)}`) || []).some((c) => {
    // (Between both pairs of its sides, or within a hand of them.)
    const [o, a, , b] = c, side = (q) => { const L = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, t = ((x - o[0]) * (q[0] - o[0]) + (z - o[1]) * (q[1] - o[1])) / L; return t > -WARNING_PAD_CLEAR_M && t < L + WARNING_PAD_CLEAR_M; };
    return side(a) && side(b);
  });
}
function offWarningPad(x, z) {
  if (!onWarningPad(x, z)) return [x, z];
  for (let r = 0.2; r <= 1.5; r += 0.1) for (let k = 0; k < 24; k += 1) {
    const px = x + Math.cos(k * Math.PI / 12) * r, pz = z + Math.sin(k * Math.PI / 12) * r;
    if (!onWarningPad(px, pz) && furnitureOnWalkAt(px, pz)) { warningPads.moved += 1; return [px, pz]; }
  }
  return [x, z];
}
//: Docs/137b: every post, pole, meter, bench or box beside the street stands on a piece of walk
//: (or an island). One whose foot is on the roadway -- a carriageway, a junction's box, the road
//: fill, where an island was said to be -- or within FURNITURE_WALK_BAND_M of a carriageway and not
//: on raised pavement (the kerbside fill's asphalt or concrete, a gap at a corner) is carried to the
//: nearest raised pavement within FURNITURE_WALK_REACH_M, at least FURNITURE_KERB_CLEAR_M behind the
//: kerb; with none there it is left out if it was on the roadway, and stays where it is otherwise.
//: Further from the street (a yard, a park, a plaza) nothing is asked of it.
const FURNITURE_WALK_REACH_M = 4.0, FURNITURE_WALK_BAND_M = 1.5;
const furnitureWalkStats = { kept: 0, moved: 0, dropped: 0, left: 0, movedAt: [], droppedAt: [] };
function furnitureOnWalkAt(x, z) {
  if (typeof surveyedIslandAt === "function" && surveyedIslandAt(x, z)) return true;
  if (typeof kbBuiltIslandAt === "function" && kbBuiltIslandAt(x, z)) return true;
  // (The pavement's own outline, not the 1.5 m cells pavementTopAt keeps: a cell on the kerb line
  // is the walk's over the asphalt beside it too.)
  const top = pavementSurfaceAt(x, z);
  return top !== null && top > ROAD_TOP_M + 0.04 && !insideCarriageway(x, z, -FURNITURE_KERB_CLEAR_M)
    && !insideJunctionBox(x, z) && !buildingAt(x, z) && !(typeof kbStaleGround === "function" && kbStaleGround(x, z));
}
function furnitureWalkSpot(x, z, reach = FURNITURE_WALK_REACH_M) {
  const S = furnitureWalkStats;
  if (furnitureOnWalkAt(x, z)) { S.kept += 1; return [x, z]; }
  const roadway = insideCarriageway(x, z, 0) || insideJunctionBox(x, z) || (typeof kbStaleGround === "function" && Boolean(kbStaleGround(x, z)));
  if (!roadway && !insideCarriageway(x, z, -FURNITURE_WALK_BAND_M)) { S.left += 1; return [x, z]; }
  for (let r = 0.25; r <= reach + 1e-6; r += 0.25) {
    const n = Math.max(12, Math.round(r * 10));
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (furnitureOnWalkAt(px, pz)) { S.moved += 1; if (S.movedAt.length < 200) S.movedAt.push([+x.toFixed(1), +z.toFixed(1), +r.toFixed(2)]); return [px, pz]; }
    }
  }
  if (roadway) { S.dropped += 1; if (S.droppedAt.length < 200) S.droppedAt.push([+x.toFixed(1), +z.toFixed(1)]); return null; }
  S.left += 1;
  return [x, z];
}
window.kerbsideFurnitureWalk = () => ({ ...furnitureWalkStats, movedAt: furnitureWalkStats.movedAt.slice(), droppedAt: furnitureWalkStats.droppedAt.slice() });

function furnitureBearing(item, index, anchor = null) {
  // A stated bearing is a measurement and is used as it stands.
  if (Number.isFinite(item.bearing)) return item.bearing * Math.PI / 180;
  // Otherwise it faces the road, because that is what street furniture does. This used to be a
  // random draw over the full circle: every one of the corridor's 19 shelters, 616 bus stop
  // flags and 375 bearingless stop signs pointed somewhere arbitrary, and a shelter with its
  // back to the kerb is not a shelter.
  const spot = anchor || furnitureAnchor(item);
  if (spot) {
    const kerb = nearestKerbAt(spot.x, spot.z);
    // The face looks back across the kerb into the roadway, so its normal is the inward one.
    if (kerb) return Math.atan2(-kerb.nx, -kerb.nz);
  }
  // Nothing near enough to face. Square to the world beats a spin of the wheel.
  return 0;
}

function panelMaterial(color, opacity = 1) {
  return new THREE.MeshStandardMaterial({
    color, roughness: 0.62, metalness: 0.08, side: THREE.DoubleSide,
    transparent: opacity < 1, opacity,
  });
}

function addInstancedFurniturePanels(records, width, height, color, name, yBottom = FURNITURE_PANEL_BOTTOM_M,
                                      clash = null) {
  const anchors = records.map((item, index) => ({ item, index, anchor: furnitureAnchor(item) }))
    .filter((row) => row.anchor);
  // A panel is a sign too: it is placed against the plates already standing, lowered under one
  // it would meet ("lower") or left out ("skip"), never drawn through it.
  if (clash) {
    for (const row of anchors) {
      const yaw = furnitureBearing(row.item, row.index, row.anchor);
      const top = row.anchor.y + yBottom + height;
      let rect = null;
      if (clash === "lower") rect = placePlate(null, row.anchor.x, row.anchor.z, yaw, width, height, top, row.anchor.y + PLATE_MIN_BOTTOM_M);
      else {
        const trial = plateRect(null, row.anchor.x, row.anchor.z, yaw, width, top - height, top);
        if (!plateClash(trial)) rect = registerPlate(trial);
      }
      if (!rect) { row.anchor = null; signStats.droppedPanels += 1; continue; }
      row.bottom = rect.bottom - row.anchor.y;
    }
  }
  const kept = anchors.filter((row) => row.anchor);
  anchors.length = 0;
  anchors.push(...kept);
  if (!anchors.length) return 0;
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(width, height),
    panelMaterial(color),
    anchors.length);
  const dummy = new THREE.Object3D();
  anchors.forEach((row, i) => {
    dummy.position.set(row.anchor.x, row.anchor.y + (row.bottom ?? yBottom) + height / 2, row.anchor.z);
    dummy.rotation.set(0, furnitureBearing(row.item, row.index, row.anchor), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.userData.surface = name;
  groups.furniture.add(mesh);
  return anchors.length;
}

function addStreetFurniturePosts(records) {
  const anchors = records.map((item, index) => ({ item, index, anchor: furnitureAnchor(item) }))
    .filter((row) => row.anchor);
  if (!anchors.length) return 0;
  const mesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.026, 0.032, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0x9aa1a3, roughness: 0.48, metalness: 0.54 }),
    anchors.length);
  const dummy = new THREE.Object3D();
  anchors.forEach((row, i) => {
    dummy.position.set(row.anchor.x, row.anchor.y + FURNITURE_POST_H_M / 2, row.anchor.z);
    dummy.rotation.set(0, furnitureBearing(row.item, row.index, row.anchor), 0);
    dummy.scale.set(1, FURNITURE_POST_H_M, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  groups.furniture.add(mesh);
  return anchors.length;
}

// Billboard faces are not bus-shelter posters. Keep their physical dimensions,
// support height and individual creative metadata instead of instancing one tiny sign.
const billboardFaces = [];
const billboardTextureCache = new Map();
const billboardFrameMaterial = new THREE.MeshStandardMaterial({color:0x454b4a,roughness:.7,metalness:.5});
function safeBillboardWebsite(value) {
  if(typeof value!=="string" || /[\s\u0000-\u001f\u007f]/.test(value))return null;
  try { const url=new URL(value);return ["https:","http:"].includes(url.protocol)
    && !url.username && !url.password ? url.href : null; } catch {return null;}
}
//: The artwork an advertising face wears: its own registered creative, or else one of the
//: rotation's (docs/billboard-creatives.json ``rotation``), the same one for the same face every
//: time (by a hash of its id). Each carries its picture's focus -- where its name and its message
//: are -- for a face of another shape (billboardTexture).
function adCreativeFor(id,creatives) {
  if(creatives?.schema!=="kerbside.billboard_creatives/1")return null;
  const rotation=(creatives.rotation || []).filter(c=>c?.approved && c.sha256);
  const own=creatives.boards?.[id];
  if(own)return own.focus ? own : {...own,focus:rotation.find(c=>c.image===own.image)?.focus || null};
  if(!rotation.length)return null;
  let h=2166136261;for(const ch of String(id)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}
  return rotation[(h>>>0)%rotation.length];
}
//: The buildings whose footprints come within ``reach`` of (x, z), nearest first, each with its
//: footprint's ring closed and its distance (0 inside it).
function footprintsNear(x,z,reach) {
  const out=[],seen=new Set();
  for(let cx=Math.floor((x-reach)/FOOTPRINT_CELL);cx<=Math.floor((x+reach)/FOOTPRINT_CELL);cx++)
    for(let cz=Math.floor((z-reach)/FOOTPRINT_CELL);cz<=Math.floor((z+reach)/FOOTPRINT_CELL);cz++)
      for(const entry of footprintGrid.get(`${cx}:${cz}`) || []) {
        if(seen.has(entry) || entry.local.length<3)continue;seen.add(entry);
        const ring=entry.local.slice();
        if(ring[0][0]!==ring[ring.length-1][0] || ring[0][1]!==ring[ring.length-1][1])ring.push(ring[0]);
        let d=insideFootprint(entry,x,z) ? 0 : Infinity;
        for(let i=1;d>0 && i<ring.length;i++) {
          const [ax,az]=ring[i-1],[bx,bz]=ring[i],ux=bx-ax,uz=bz-az,l2=ux*ux+uz*uz;if(l2<1e-6)continue;
          const t=Math.max(0,Math.min(1,((x-ax)*ux+(z-az)*uz)/l2));d=Math.min(d,Math.hypot(x-ax-ux*t,z-az-uz*t));
        }
        if(d<=reach)out.push({entry,ring,d});
      }
  return out.sort((a,b)=>a.d-b.d);
}
//: Where a permitted sign whose record gives only its address stands, and which way it faces
//: (SF Planning's General Advertising Sign Program: scripts/build_ad_media.py). The city's
//: general advertising signs are wall signs high on a side wall seen over a lower neighbour,
//: or on the wall facing the street; rooftop boards on the low buildings; boards on poles on the
//: lots with nothing built. So here: a building of more than the face's height and four metres
//: takes it on such a wall, just under its parapet; a lower one on its roof, at its street edge,
//: facing the street; an empty lot on poles. Every face looks out of its wall or towards the
//: street, never into a building.
function autoBillboardMount(x,z,spec) {
  const kerb=nearestKerbAt(x,z,45);
  const tx=kerb ? -kerb.nx : 0,tz=kerb ? -kerb.nz : 1;   // from the pavement into the road
  const ground=(px,pz)=>groundLiftAt(px,pz)+(pavementTopAt(px,pz) ?? ROAD_TOP_M);
  const near=footprintsNear(x,z,12)[0];
  if(!near) {
    let px=x,pz=z;
    if(kerb && (insideCarriageway(px,pz,0.3) || insideJunctionBox(px,pz))){px=kerb.x+kerb.nx*3;pz=kerb.z+kerb.nz*3;}
    return {x:px,z:pz,y:ground(px,pz),yaw:Math.atan2(tx,tz),support:"poles",bottom:4.2};
  }
  return autoBillboardOn(near,kerb,tx,tz,x,z,spec,0);
}
//: The top of a building (m, the world's): its floor and its height.
const buildingTopOf=(entry)=>(typeof entryFloorY==="function" ? entryFloorY(entry) : groundLiftAt(entry.local[0][0],entry.local[0][1])+ROAD_TOP_M)
  +(Number(entry.way.height_m)||8);
//: The sign on one building (autoBillboardMount): on a wall, or on its roof -- and if the roof's
//: place for it is under a taller building's mass (a low annex of a block), on that building.
function autoBillboardOn({entry,ring},kerb,tx,tz,x,z,spec,depth) {
  const height=Number(entry.way.height_m)||8;
  const floor=typeof entryFloorY==="function" ? entryFloorY(entry) : groundLiftAt(x,z)+ROAD_TOP_M;
  const edges=[];
  for(let i=1;i<ring.length;i++) {
    const [ax,az]=ring[i-1],[bx,bz]=ring[i],len=Math.hypot(bx-ax,bz-az);if(len<1)continue;
    const ux=(bx-ax)/len,uz=(bz-az)/len,mx=(ax+bx)/2,mz=(az+bz)/2;
    let nx=-uz,nz=ux;if(insideFootprint(entry,mx+nx*.3,mz+nz*.3)){nx=-nx;nz=-nz;}
    // Nearer the street end of the wall: the end the kerb is nearer.
    const da=kerb ? Math.hypot(ax-kerb.x,az-kerb.z) : 0,db=kerb ? Math.hypot(bx-kerb.x,bz-kerb.z) : 0;
    edges.push({ax,az,bx,bz,ux,uz,len,nx,nz,facing:nx*tx+nz*tz,street:Math.min(da,db),fromA:da<=db});
  }
  if(!edges.length)return null;
  const top=height-0.9,bottom=top-spec.height;
  if(bottom>=4.0) {
    const walls=[];
    for(const e of edges) {
      if(e.len<spec.width+0.6 || e.facing<-0.25)continue;
      // Seen over its neighbour: nothing built against it as high as the sign's foot.
      const mx=(e.ax+e.bx)/2+e.nx*1.5,mz=(e.az+e.bz)/2+e.nz*1.5,next=buildingAt(mx,mz);
      if(next && (Number(next.height_m)||8)>bottom-0.5)continue;
      const side=1-Math.abs(e.facing);
      walls.push({...e,score:side+0.6*Math.max(0,e.facing)-e.street/60});
    }
    walls.sort((a,b)=>b.score-a.score);
    // A sign of two faces (two permits at the address) takes the next wall that looks another way.
    const chosen=walls.slice(0,1);
    if(spec.sides===2)for(const w of walls.slice(1))if(w.nx*chosen[0].nx+w.nz*chosen[0].nz<0.7){chosen.push(w);break;}
    const onWall=(w)=>{
      const run=spec.width/2+0.3,sx=w.fromA ? w.ax+w.ux*run : w.bx-w.ux*run,sz=w.fromA ? w.az+w.uz*run : w.bz-w.uz*run;
      return {x:sx+w.nx*.13,z:sz+w.nz*.13,y:floor,yaw:Math.atan2(w.nx,w.nz),support:"wall",bottom};
    };
    if(chosen.length)return {...onWall(chosen[0]),also:chosen.slice(1).map(onWall)};
  }
  // On the roof, at the edge that faces the street most, set a metre back from the parapet.
  const front=edges.reduce((a,b)=>(b.facing-b.street/80>a.facing-a.street/80 ? b : a));
  const mx=(front.ax+front.bx)/2-front.nx*1.0,mz=(front.az+front.bz)/2-front.nz*1.0;
  // Where the face and its posts would stand, is any building higher than this roof?
  const roof=floor+height;
  let taller=null;
  for(const a of [-0.5,-0.25,0,0.25,0.5])for(const b of [-0.8,0,0.8]) {
    const px=mx+front.ux*a*spec.width-front.nx*b,pz=mz+front.uz*a*spec.width-front.nz*b;
    for(const hit of footprintsNear(px,pz,0.01))
      if(hit.d===0 && hit.entry!==entry && buildingTopOf(hit.entry)>roof+0.5 && (!taller || buildingTopOf(hit.entry)>buildingTopOf(taller.entry)))taller=hit;
  }
  if(taller && depth<2)return autoBillboardOn(taller,kerb,tx,tz,x,z,spec,depth+1);
  return {x:mx,z:mz,y:roof,yaw:Math.atan2(front.nx,front.nz),support:"roof",bottom:1.6};
}
function billboardSpec(item) {
  const raw=item.display_geometry || {},large=item.ad_kind==="billboard";
  const positive=(value,fallback)=>Number.isFinite(value) && value>0 && value<=200 ? value : fallback;
  const width=positive(raw.width_m,large ? 7.62 : 1.2),height=positive(raw.height_m,large ? 3.66 : 1.8);
  return {width,height,bottom:Number.isFinite(raw.bottom_m) && raw.bottom_m>=0 && raw.bottom_m<=200 ? raw.bottom_m : 2.84,
    sides:raw.sides===2 ? 2 : 1,support:raw.support || "poles",location:raw.location || "ground",
    azimuth:Number.isFinite(raw.azimuth_deg) ? raw.azimuth_deg : null,
    dimensionsBasis:raw.dimensions_basis || "inferred_standard_poster_not_measured",
    heightBasis:raw.height_basis || "inferred_mount_height"};
}
function billboardAnchor(item,spec) {
  if(!Array.isArray(item.p) || !item.p.slice(0,2).every(Number.isFinite))return null;
  const [px,py]=xy(...item.p);let x=px,z=-py,wallYaw=null;
  if(spec.support==="auto")return autoBillboardMount(x,z,spec);
  // A board mapped as a point inside a building, its mount and heights not tagged, is on that
  // building (a wall or its roof), not on poles in its rooms: placed as a permitted sign is.
  if(spec.support==="poles" && spec.heightBasis==="inferred_mount_height" && buildingAt(x,z))return autoBillboardMount(x,z,spec);
  // A mapped advertising structure stays at its mapped site, not snapped into
  // the sidewalk by the street-sign anchor correction.
  if(spec.support.includes("wall")) {
    let best=9;
    for(const entry of footprintById.values()) {
      if(x<entry.minX-3 || x>entry.maxX+3 || z<entry.minZ-3 || z>entry.maxZ+3)continue;
      for(let i=1;i<entry.local.length;i++) {
        const a=entry.local[i-1],b=entry.local[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<.1)continue;
        const t=Math.max(0,Math.min(1,((px-a[0])*dx+(-py-a[1])*dz)/(len*len)));
        const qx=a[0]+t*dx,qz=a[1]+t*dz,d=(px-qx)**2+(-py-qz)**2;if(d>=best)continue;
        let nx=-dz/len,nz=dx/len;if(insideFootprint(entry,qx+nx*.2,qz+nz*.2)){nx=-nx;nz=-nz;}
        best=d;x=qx+nx*.13;z=qz+nz*.13;wallYaw=Math.atan2(nx,nz);
      }
    }
  }
  let base=groundLiftAt(x,z)+(pavementTopAt(x,z) ?? ROAD_TOP_M);
  if((spec.location==="roof" || spec.support.includes("roof")) && spec.heightBasis==="inferred_mount_height") {
    const building=buildingAt(x,z);if(building)base+=Number(building.height_m)||0;
  }
  return {x,z,y:base,wallYaw};
}
function billboardImagePlacement(iw,ih,width,height,fit="contain") {
  const scale=(fit==="cover" ? Math.max : Math.min)(width/iw,height/ih);
  return [(width-iw*scale)/2,(height-ih*scale)/2,iw*scale,ih*scale];
}
//: One artwork laid out on a face of ``W`` by ``H`` px. On a face near its own shape, or wider
//: (a billboard, a bulletin), all of it, the margins filled with its own colours softened; on a
//: tall face (a shelter's end, a kiosk) its focus filling the face and the whole of it in a band
//: along the foot, as a poster version of a banner is made. ``fit: "cover"`` crops to fill.
function composeAdFace(context,image,iw,ih,W,H,fit="contain",focus=null) {
  const [fx,fy]=Array.isArray(focus) && focus.every(Number.isFinite) ? focus : [0.5,0.5];
  const s=Math.max(W/iw,H/ih),cw=iw*s,ch=ih*s;
  const cx=Math.min(0,Math.max(W-cw,W/2-fx*cw)),cy=Math.min(0,Math.max(H-ch,H/2-fy*ch));
  if(fit==="cover"){context.drawImage(image,cx,cy,cw,ch);return;}
  if(W/H>=0.8*iw/ih || W/H>=1.3) {
    const pad=Math.round(Math.max(W,H)*0.02);
    context.save();context.filter=`blur(${pad}px) brightness(0.82)`;
    context.drawImage(image,(W-cw)/2-pad,(H-ch)/2-pad,cw+2*pad,ch+2*pad);context.restore();
    context.drawImage(image,...billboardImagePlacement(iw,ih,W,H,"contain"));
    return;
  }
  // The focus above, filling the face down to the band; the band dark, the whole picture in it.
  const bw=W*0.92,bh=bw*ih/iw,by=H-bh-W*0.05,topH=by-W*0.04;
  const ts=Math.max(W/iw,topH/ih),tw=iw*ts,th=ih*ts;
  const tx=Math.min(0,Math.max(W-tw,W/2-fx*tw)),ty=Math.min(0,Math.max(topH-th,topH/2-fy*th));
  context.fillStyle="#0b0d12";context.fillRect(0,0,W,H);
  context.save();context.beginPath();context.rect(0,0,W,topH);context.clip();
  context.drawImage(image,tx,ty,tw,th);
  const fade=context.createLinearGradient(0,topH-W*0.12,0,topH);
  fade.addColorStop(0,"rgba(11,13,18,0)");fade.addColorStop(1,"rgba(11,13,18,0.9)");
  context.fillStyle=fade;context.fillRect(0,topH-W*0.12,W,W*0.12);context.restore();
  context.drawImage(image,(W-bw)/2,by,bw,bh);
}
//: An artwork's texture for a face ``width`` by ``height`` m, ``copies`` times side by side (a
//: column's wrap shows it twice round). Faces of near the same shape share one (their aspect is
//: taken in steps of an eighth of a doubling): a few textures for every face in the city.
function billboardTexture(creative,width,height,maxPx=2048,copies=1) {
  if(!creative?.approved || !creative.license || !creative.sha256
    || !/^billboards\/[a-zA-Z0-9_.-]+\.(png|jpe?g|webp|svg)$/i.test(creative.image || ""))return null;
  const aspect=Math.exp(Math.round(Math.log(width/copies/height)*8)/8);
  const key=`${creative.sha256}:${aspect.toFixed(3)}:${creative.fit || "contain"}:${maxPx}:${copies}`;
  if(billboardTextureCache.has(key))return billboardTextureCache.get(key);
  const promise=new Promise(resolve=>{
    new THREE.ImageLoader().load(`${sharedAsset(creative.image)}?v=${encodeURIComponent(creative.sha256)}`,image=>{
      const iw=image.naturalWidth || image.width,ih=image.naturalHeight || image.height;
      if(!iw || !ih || iw*ih>16777216){resolve(null);return;}
      const canvas=document.createElement("canvas"),full=aspect*copies;
      canvas.width=Math.max(64,Math.min(maxPx,Math.round(full>=1 ? maxPx : maxPx*full)));
      canvas.height=Math.max(64,Math.min(maxPx,Math.round(canvas.width/full)));
      const context=canvas.getContext("2d");context.fillStyle="#f4f1e8";context.fillRect(0,0,canvas.width,canvas.height);
      const each=canvas.width/copies;
      for(let k=0;k<copies;k++){context.save();context.translate(k*each,0);context.beginPath();context.rect(0,0,each,canvas.height);context.clip();
        composeAdFace(context,image,iw,ih,each,canvas.height,creative.fit,creative.focus);context.restore();}
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
      resolve(texture);
    },undefined,()=>resolve(null));
  });
  billboardTextureCache.set(key,promise);return promise;
}
function addBillboards(records,creatives={}) {
  let rendered=0;
  for(const item of records) {
    const spec=billboardSpec(item),first=billboardAnchor(item,spec);if(!first)continue;
    // (A sign placed by its address alone says where it stands, its mount and its foot --
    // autoBillboardMount -- and a second face on a second wall, ``also``.)
    for(const anchor of [first,...(first.also || [])]) {
    const support=anchor.support || spec.support,bottom=anchor.bottom ?? spec.bottom;
    const sides=support==="wall" ? 1 : spec.sides;
    const group=new THREE.Group();group.position.set(anchor.x,anchor.y,anchor.z);
    group.rotation.y=Number.isFinite(anchor.yaw) ? anchor.yaw : spec.azimuth===null ? anchor.wallYaw ?? furnitureBearing({...item,bearing:null},0,anchor)
      : Math.PI-spec.azimuth*Math.PI/180;
    const frame=new THREE.Mesh(new THREE.BoxGeometry(spec.width+.16,spec.height+.16,.16),billboardFrameMaterial);
    frame.position.y=bottom+spec.height/2;group.add(frame);
    // On poles from the ground, or from the roof it stands on; a wall sign hangs on its wall.
    if(!/wall/.test(support)) {
      const count=support==="pole" ? 1 : 2;
      for(let i=0;i<count;i++) {
        const post=new THREE.Mesh(new THREE.CylinderGeometry(.12,.16,Math.max(.01,bottom),8),billboardFrameMaterial);
        post.position.set(count===1 ? 0 : (i ? 1 : -1)*spec.width*.27,bottom/2,-.02);group.add(post);
      }
    }
    const creative=adCreativeFor(item.id,creatives);
    const source=/^osm:ad_panel:(node|way):(\d+)$/.exec(item.id || "");
    // A board wearing approved artwork links where the artwork says, or nowhere; a bare board
    // links to its operator's site or its map record.
    const href=creative?.approved ? safeBillboardWebsite(creative.href || null)
      : safeBillboardWebsite(item.website) || (source ? `https://www.openstreetmap.org/${source[1]}/${source[2]}` : null);
    // Printed vinyl, matt; floodlit at night unless the map says it is not lit.
    const material=new THREE.MeshStandardMaterial({color:0xf4f1e8,roughness:.8,metalness:0,side:THREE.FrontSide});
    if(item.tags?.lit!=="no")nightLitFace(material,0.45);
    let requested=false;
    const loadCreative=()=>{
      if(requested)return;requested=true;
      const map=billboardTexture(creative,spec.width,spec.height);
      if(map)map.then(texture=>{
        if(!texture)return;
        if(!billboardFaces.some(face=>face.parent===group)){texture.dispose();return;}
        material.map=texture;material.color.set(0xffffff);material.needsUpdate=true;
      });
    };
    for(let side=0;side<sides;side++) {
      const face=new THREE.Mesh(new THREE.PlaneGeometry(spec.width,spec.height),material);
      face.position.set(0,bottom+spec.height/2,side ? -.083 : .083);face.rotation.y=side ? Math.PI : 0;
      face.userData={billboard:item,href,creativeLabel:creative?.label || "Mapped billboard; artwork not supplied",
        dimensionsBasis:spec.dimensionsBasis};face.onBeforeRender=loadCreative;
      group.add(face);billboardFaces.push(face);
    }
    group.userData={surface:"furniture:billboard",source:item.source,provenance:item.provenance,
      dimensionsBasis:spec.dimensionsBasis};groups.furniture.add(group);rendered++;
    }
  }
  return rendered;
}
function activateBillboard(raycaster) {
  const visible=face=>{for(let p=face;p;p=p.parent){if(!p.visible)return false;if(p.isScene)return true;}return false;};
  const faces=billboardFaces.concat(activeGuest?.ready ? activeGuest.api.billboardFaces || [] : []);
  const hit=raycaster.intersectObjects(faces.filter(visible),false)[0];if(!hit)return false;
  // Clicking a wall does not activate a board behind it. Picking is performed
  // only on a click, not every animation frame or pointer movement.
  const blockers=raycaster.intersectObjects([groups.mapped3d,groups.ground,groups.furniture,...terrainTiles,
    ...(activeGuest?.ready && activeGuest.root ? [activeGuest.root] : [])],true);
  if(blockers.some(other=>visible(other.object) && other.distance<hit.distance-.03))return false;
  const href=safeBillboardWebsite(hit.object.userData.href);if(!href)return false;
  window.open(href,"_blank","noopener,noreferrer");return true;
}

// ---- the smaller advertising: shelters' ends, kiosks and poster panels ---------------------------
//
// The artwork of the billboards (billboard-creatives.json), laid out again for each shape of face
// (billboardTexture): a bus shelter's light box at its downstream end (SF's shelters carry one, as
// the advertising that pays for them), the advertising columns and the poster panels mapped on the
// pavements. Each is a light box: a satin face behind its glass, lit from within at night.
const AD_LIGHT_BOX = { width: 1.18, height: 1.75 };       // a 4 by 6 ft poster's visible area
const adKioskMaterial = new THREE.MeshStandardMaterial({ color: 0x1f3a33, roughness: 0.55, metalness: 0.45 });
const adBoxMaterial = new THREE.MeshStandardMaterial({ color: 0x5f676b, roughness: 0.45, metalness: 0.55 });
//: Faces of one size, many of them (a light box each): one instanced mesh to each artwork. Each
//: placement is a face's centre {x, y, z, yaw, id} (its picture looks along +z turned by yaw);
//: ``clip`` [x, z], where the thing it belongs to stands, keeps it with that thing at a window's
//: edge (applyBoxClip, wholeClip). The picture is fetched the first time a face is drawn.
function addAdFaceInstances(placements, width, height, creatives, surface, { whole = false, lit = 0.6, maxPx = 1024 } = {}) {
  if (!placements.length) return 0;
  const byArt = new Map();
  for (const p of placements) {
    const creative = adCreativeFor(p.id, creatives);
    const key = creative?.sha256 || "";
    if (!byArt.has(key)) byArt.set(key, { creative, list: [] });
    byArt.get(key).list.push(p);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
  for (const { creative, list } of byArt.values()) {
    const geometry = new THREE.PlaneGeometry(width, height);
    const clip = whole ? new Float32Array(list.length * 2) : null;
    if (clip) geometry.setAttribute("clipAt", new THREE.InstancedBufferAttribute(clip, 2));
    // Satin print behind acrylic: a little sheen, no metal.
    const material = new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.32, metalness: 0 });
    if (lit) nightLitFace(material, lit);
    if (whole) material.userData.wholeClip = true;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, m.compose(at.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), one));
      if (clip) { clip[2 * i] = p.clip?.[0] ?? p.x; clip[2 * i + 1] = p.clip?.[1] ?? p.z; }
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.userData = { surface, liftedOntoGround: true, creative: creative?.label || null };
    let requested = false;
    mesh.onBeforeRender = () => {
      if (requested) return;
      requested = true;
      billboardTexture(creative, width, height, maxPx)?.then((texture) => {
        if (!texture) return;
        material.map = texture; material.color.set(0xffffff); material.needsUpdate = true;
      });
    };
    groups.furniture.add(mesh);
  }
  return placements.length;
}
//: A point ``(lx, ly, lz)`` in the frame of a thing at (x, y, z) turned ``yaw``, in the world.
function framePoint(x, y, z, yaw, lx, ly, lz) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: x + lx * c + lz * s, y: y + ly, z: z - lx * s + lz * c };
}
//: A shelter's light box: the cased panel at its downstream end (+x in its frame), across its
//: depth, a face to each side -- one to the people inside it, one to the pavement ahead.
//: (The case round it is SHELTER_AD_PARTS; ``out`` a face from the box's middle, in its frame.)
const SHELTER_AD_BOX = { x: 1.97, y: 1.265, out: 0.056 };
function addShelterAdFaces(shelters, creatives) {
  const faces = [], box = SHELTER_AD_BOX;
  for (const sh of shelters) {
    const id = `shelter:${Math.round(sh.x)}:${Math.round(sh.z)}`;
    for (const side of [1, -1]) {
      const p = framePoint(sh.x, sh.y, sh.z, sh.yaw, box.x + side * box.out, box.y, 0);
      faces.push({ ...p, yaw: sh.yaw + side * Math.PI / 2, id, clip: [sh.x, sh.z] });
    }
  }
  return addAdFaceInstances(faces, AD_LIGHT_BOX.width, AD_LIGHT_BOX.height, creatives, "furniture:shelter_ad", { whole: true }) / 2;
}
//: The advertising columns and poster panels OpenStreetMap maps on the pavements (advertising=
//: column, board, poster_box), each as what it is:
//:   a column -- a drum 1.2 m across and 2.4 m of picture round it, on a plinth, under a cap;
//:   a panel -- a two-sided light box on two legs, square to the kerb so each face reads along
//:   the pavement.
const AD_COLUMN = { radius: 0.6, picture: 2.4, plinth: 0.3, cap: 0.16 };
function addAdStructures(records, creatives) {
  const panels = [];
  let columns = 0;
  const columnArt = new Map();
  for (let i = 0; i < records.length; i += 1) {
    const item = records[i];
    const anchor = furnitureAnchor(item);
    if (!anchor || buildingAt(anchor.x, anchor.z) || insideCarriageway(anchor.x, anchor.z, 0.1)) continue;
    if (item.ad_kind === "column") {
      const group = new THREE.Group();
      group.position.set(anchor.x, anchor.y, anchor.z);
      const { radius, picture, plinth, cap } = AD_COLUMN;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.06, radius + 0.1, plinth, 24), adKioskMaterial);
      base.position.y = plinth / 2; group.add(base);
      const creative = adCreativeFor(item.id, creatives), key = creative?.sha256 || "";
      if (!columnArt.has(key)) {
        const material = new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.32, metalness: 0 });
        nightLitFace(material, 0.6);
        let requested = false;
        columnArt.set(key, { material, load: () => {
          if (requested) return; requested = true;
          billboardTexture(creative, Math.PI * 2 * radius, picture, 2048, 2)?.then((texture) => {
            if (!texture) return; material.map = texture; material.color.set(0xffffff); material.needsUpdate = true;
          });
        } });
      }
      const art = columnArt.get(key);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, picture, 32, 1, true), art.material);
      drum.position.y = plinth + picture / 2; drum.onBeforeRender = art.load; group.add(drum);
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.12, radius + 0.04, cap, 24), adKioskMaterial);
      lid.position.y = plinth + picture + cap / 2; group.add(lid);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.8, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), adKioskMaterial);
      dome.scale.y = 0.45; dome.position.y = plinth + picture + cap; group.add(dome);
      group.rotation.y = furnitureBearing(item, i, anchor);
      group.userData = { surface: "furniture:ad_column", source: item.source, provenance: item.provenance };
      groups.furniture.add(group);
      columns += 1;
      continue;
    }
    // Square to the kerb: the faces look up and down the pavement.
    const yaw = furnitureBearing(item, i, anchor) + Math.PI / 2;
    const ax = Math.sin(yaw), az = Math.cos(yaw);
    if (buildingAt(anchor.x + ax * 0.6, anchor.z + az * 0.6) || buildingAt(anchor.x - ax * 0.6, anchor.z - az * 0.6)) continue;
    const group = new THREE.Group();
    group.position.set(anchor.x, anchor.y, anchor.z);
    group.rotation.y = yaw;
    const box = new THREE.Mesh(new THREE.BoxGeometry(AD_LIGHT_BOX.width + 0.14, AD_LIGHT_BOX.height + 0.16, 0.14), adBoxMaterial);
    box.position.y = 0.55 + AD_LIGHT_BOX.height / 2; group.add(box);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.08), adBoxMaterial);
      leg.position.set(sx * (AD_LIGHT_BOX.width / 2 - 0.12), 0.275, 0); group.add(leg);
    }
    group.userData = { surface: "furniture:ad_panel", source: item.source, provenance: item.provenance };
    groups.furniture.add(group);
    for (const side of [1, -1]) {
      const p = framePoint(anchor.x, anchor.y, anchor.z, yaw, 0, 0.55 + AD_LIGHT_BOX.height / 2, side * 0.073);
      panels.push({ ...p, yaw: side > 0 ? yaw : yaw + Math.PI, id: item.id });
    }
  }
  addAdFaceInstances(panels, AD_LIGHT_BOX.width, AD_LIGHT_BOX.height, creatives, "furniture:ad_panel");
  return { columns, panels: panels.length / 2 };
}

//: A public bench: the seat, its back, and the two legs under it. Measured off the ones on
//: Market Street and within a few centimetres of every municipal bench in the four cities.
const BENCH_LENGTH_M = 1.8;
const BENCH_DEPTH_M = 0.52;
const BENCH_SEAT_Y_M = 0.44;
const BENCH_SEAT_THICK_M = 0.06;
const BENCH_BACK_H_M = 0.46;
const BENCH_LEG_M = 0.06;
const BENCH_SLATS = 0xa5714a;      // weathered hardwood
const BENCH_FRAME = 0x5c6266;      // painted cast iron

//: Where a bench, a planter or any loose piece of street furniture must not stand, whatever a
//: record says: in the road or a junction's box, across a driveway, in the way of a crossing
//: (its landing and the walk up to it), or on an island or a refuge in the road -- pavement with
//: the roadway close on both sides of it, where people cross and nobody sits. (A bench stood on
//: the island at Chestnut and Filbert, 2026-11-23, in the middle of the legal way across.) A bus
//: stop's bench is asked too; its shelter is placed by the stop's own fit.
const FURNITURE_ISLAND_REACH_M = 3.2, FURNITURE_CROSSING_CLEAR_M = 1.8;
const furnitureGuardStats = { road: 0, junction: 0, driveway: 0, crossing: 0, island: 0 };
function furnitureMisplaced(x, z) {
  if (insideCarriageway(x, z, 0.1) || insideBikeLane(x, z, 0.1)) return "road";
  // (Where an island was said to be and is not: the roadway, docs/134.)
  if (typeof kbStaleIslandAt === "function" && kbStaleIslandAt(x, z)) return "road";
  if (insideJunctionBox(x, z)) return "junction";
  if (inDriveway(x, z)) return "driveway";
  const cx = Math.floor(x / CROSSING_DEDUPE_CELL_M), cz = Math.floor(z / CROSSING_DEDUPE_CELL_M);
  for (let dx = -3; dx <= 3; dx += 1) for (let dz = -3; dz <= 3; dz += 1)
    for (const p of crossingDrawGrid.get(`${cx + dx}:${cz + dz}`) || []) {
      const a = x - p.x, b = z - p.z, c = Math.cos(p.bearing), s = Math.sin(p.bearing);
      if (Math.abs(a * c + b * s) < p.length / 2 + FURNITURE_CROSSING_CLEAR_M && Math.abs(b * c - a * s) < (p.width || 3.7) / 2 + FURNITURE_CROSSING_CLEAR_M) return "crossing";
    }
  // An island: the roadway within reach on two opposite sides, in any of eight directions.
  for (let k = 0; k < 4; k += 1) {
    const ux = Math.cos(k * Math.PI / 4), uz = Math.sin(k * Math.PI / 4);
    let fore = false, aft = false;
    for (let d = 0.8; d <= FURNITURE_ISLAND_REACH_M && !(fore && aft); d += 0.6) {
      fore ||= insideCarriageway(x + ux * d, z + uz * d, 0);
      aft ||= insideCarriageway(x - ux * d, z - uz * d, 0);
    }
    if (fore && aft) return "island";
  }
  return null;
}
window.kerbsideFurnitureGuard = () => ({ ...furnitureGuardStats, stopKerbs: typeof stopKerbStats === "undefined" ? null : { ...stopKerbStats } });

function addBenches(records) {
  // One geometry, one placement each: there are a few hundred to a region and they are
  // identical but for where they stand and which way they face.
  const anchors = records.map((item, index) => ({ item, index, anchor: furnitureAnchor(item) }))
    // A bench somebody has measured is drawn as measured (renderWorldMeshes); the catalogue
    // bench is only the fallback for the ones nobody has.
    .filter((row) => row.anchor && !furnitureClaimedAt(row.anchor.x, row.anchor.z, "bench"))
    // And nowhere a bench could not be (furnitureMisplaced): left out, and counted.
    .filter((row) => { const why = furnitureMisplaced(row.anchor.x, row.anchor.z); if (why) furnitureGuardStats[why] += 1; return !why; });
  if (!anchors.length) return 0;
  // One instanced mesh a part, sharing the same placement. The page has no geometry-merge
  // helper loaded and a bench is four boxes; four instanced draws for a few hundred benches
  // is cheaper than pulling in BufferGeometryUtils for them.
  const wood = new THREE.MeshStandardMaterial({ color: BENCH_SLATS, roughness: 0.78 });
  const iron = new THREE.MeshStandardMaterial({ color: BENCH_FRAME, roughness: 0.52, metalness: 0.42 });
  const parts = [];
  const seat = new THREE.BoxGeometry(BENCH_LENGTH_M, BENCH_SEAT_THICK_M, BENCH_DEPTH_M);
  seat.translate(0, BENCH_SEAT_Y_M, 0);
  parts.push([seat, wood]);
  const back = new THREE.BoxGeometry(BENCH_LENGTH_M, BENCH_BACK_H_M, BENCH_SEAT_THICK_M);
  back.translate(0, BENCH_SEAT_Y_M + BENCH_BACK_H_M / 2, -BENCH_DEPTH_M / 2 + BENCH_SEAT_THICK_M);
  parts.push([back, wood]);
  for (const sx of [-1, 1]) {
    const leg = new THREE.BoxGeometry(BENCH_LEG_M, BENCH_SEAT_Y_M, BENCH_DEPTH_M * 0.8);
    leg.translate(sx * (BENCH_LENGTH_M / 2 - 0.12), BENCH_SEAT_Y_M / 2, 0);
    parts.push([leg, iron]);
  }
  const dummy = new THREE.Object3D();
  const matrices = anchors.map((row, index) => {
    dummy.position.set(row.anchor.x, row.anchor.y, row.anchor.z);
    // Along the kerb, not across it: furnitureBearing already turns a piece of furniture to
    // the street it stands on, and a bench is set along the pavement rather than blocking it.
    dummy.rotation.set(0, furnitureBearing(row.item, row.index, row.anchor) + Math.PI / 2, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  });
  const drawn = [];
  for (const [geometry, material] of parts) {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData.surface = "furniture:bench";
    mesh.castShadow = false;
    groups.furniture.add(mesh);
    drawn.push(mesh);
  }
  // The bench as it is modelled (Spawn's slatted bench, docs/city/models/street): back to -z
  // like the boxes, so it stands at the same turn.
  placeStreetModels(STREET_BENCH_MODEL, anchors.map((row, index) => ({ x: row.anchor.x, y: row.anchor.y, z: row.anchor.z,
    yaw: furnitureBearing(row.item, row.index, row.anchor) + Math.PI / 2 })), { group: groups.furniture, surface: "furniture:bench", hide: drawn });
  return anchors.length;
}
//: The model a pavement's bench and a stop's bench are drawn as (placeStreetModels).
const STREET_BENCH_MODEL = "harbour-bench";

//: The public litter and recycling cans OpenStreetMap maps (scripts/build_litter_cans.py:
//: litter-cans.json), drawn as they look (docs/city/bin-models.mjs): dark green slatted steel
//: under a hooded top, blue where it is a recycling can. Where it was mapped, off the road and
//: the crossings (furnitureMisplaced), its slot to the street. Surface "furniture:litter_bin",
//: which the living city's people throw their rubbish into (view.mjs).
async function addLitterCans(records) {
  const rows = (records || []).map((item, index) => ({ item, index, anchor: furnitureAnchor(item) }))
    .filter((row) => row.anchor && !furnitureClaimedAt(row.anchor.x, row.anchor.z, "litter_bin"))
    .filter((row) => { const why = furnitureMisplaced(row.anchor.x, row.anchor.z); if (why) furnitureGuardStats[why] += 1; return !why; });
  if (!rows.length) return 0;
  const lib = await import(sharedAsset("city/bin-models.mjs?rev=__CITY_HASH__")).catch((error) => { console.warn("kerbside: bin models unavailable", error); return null; });
  if (!lib) return 0;
  const parts = lib.litterCanParts(THREE), C = lib.BIN_COLOURS;
  const steel = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.35 });
  const dummy = new THREE.Object3D(), drawnLitter = [];
  for (const kind of ["litter", "recycling"]) {
    const mine = rows.filter((row) => row.item.kind === kind);
    if (!mine.length) continue;
    const matrices = mine.map((row) => {
      dummy.position.set(row.anchor.x, row.anchor.y, row.anchor.z);
      // Its slot (-z) to the street: furnitureBearing turns a thing to the street it stands on.
      dummy.rotation.set(0, furnitureBearing(row.item, row.index, row.anchor) + Math.PI, 0);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    });
    for (const [geometry, material] of [[parts.body, steel(kind === "recycling" ? C.canRecycle : C.can)], [parts.trim, steel(C.canTrim)]]) {
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData.surface = "furniture:litter_bin";
      mesh.userData.kind = kind;
      mesh.castShadow = true;
      groups.furniture.add(mesh);
      if (kind === "litter") drawnLitter.push(mesh);
    }
  }
  // The litter cans as the owner's Spawn can (docs/city/models/spawn: slatted green steel, the
  // LITTER plate to the street); the blue recycling cans stay as drawn.
  const litter = rows.filter((row) => row.item.kind === "litter");
  if (litter.length) placeStreetModelPair("spawn/litter-can", litter.map((row) => ({ x: row.anchor.x, y: row.anchor.y, z: row.anchor.z,
    yaw: furnitureBearing(row.item, row.index, row.anchor) })), { group: groups.furniture, surface: "furniture:litter_bin", castShadow: true,
    swapM: STREET_OBJECT_SWAP_M, hide: drawnLitter });
  return rows.length;
}

function addMuniShelters(records, creatives = {}) {
  let added = 0;
  const adFaces = [];
  for (let i = 0; i < records.length; i += 1) {
    const item = records[i];
    const anchor = furnitureAnchor(item);
    if (!anchor) continue;
    const group = new THREE.Group();
    const yaw = furnitureBearing(item, i, anchor);
    group.position.set(anchor.x, anchor.y, anchor.z);
    group.rotation.y = yaw;
    boxPart(group, 0, MUNI_SHELTER_HEIGHT_M, 0, MUNI_SHELTER_LENGTH_M, 0.12, MUNI_SHELTER_DEPTH_M, 0xcfd8dc, 0.42);
    boxPart(group, -MUNI_SHELTER_LENGTH_M / 2 + 0.15, MUNI_SHELTER_HEIGHT_M / 2, -MUNI_SHELTER_DEPTH_M / 2, 0.08, MUNI_SHELTER_HEIGHT_M, 0.08, 0x9aa1a3, 0.46);
    boxPart(group, MUNI_SHELTER_LENGTH_M / 2 - 0.15, MUNI_SHELTER_HEIGHT_M / 2, -MUNI_SHELTER_DEPTH_M / 2, 0.08, MUNI_SHELTER_HEIGHT_M, 0.08, 0x9aa1a3, 0.46);
    boxPart(group, -MUNI_SHELTER_LENGTH_M / 2 + 0.5, 1.2, MUNI_SHELTER_DEPTH_M / 2 + 0.012, 1.2, 1.8, 0.035, 0xffffff, 0.35);
    // The light box's two faces, the rotation's artwork on them (addAdFaceInstances).
    for (const side of [1, -1]) {
      const p = framePoint(anchor.x, anchor.y, anchor.z, yaw, -MUNI_SHELTER_LENGTH_M / 2 + 0.5, 1.2, MUNI_SHELTER_DEPTH_M / 2 + 0.012 + side * 0.019);
      adFaces.push({ ...p, yaw: side > 0 ? yaw : yaw + Math.PI, id: item.id || `shelter:${i}` });
    }
    boxPart(group, 0.3, 0.45, 0.25, 2.6, 0.16, 0.42, 0x546068, 0.66);
    group.userData = { source: item.source, provenance: item.provenance, spec: item.spec };
    groups.furniture.add(group);
    added += 1;
  }
  addAdFaceInstances(adFaces, 1.14, 1.74, creatives, "furniture:shelter_ad");
  return added;
}


// ---- transit stops, as the agencies publish them ----------------------------------------------
//
// Every stop of every agency in the region (scripts/ingest_transit.py: transit-stops.json), each
// drawn as what stands there. A shelter: a roof on four posts, glass at the back and the upstream
// end, a bench inside and a route panel. A bench: a seat beside the pole. Every stop: the pole and
// its flag. Where the stop has a marked zone in the road (SFMTA's bus zones and bulbs), the zone is
// painted: a white box in the curb lane behind the stop, with BUS STOP lettered in it to read in
// the bus's direction of travel. A rail stop on a safety island stands on its island in the road.
//
// The shelters used to be built from parts queued for the buildings' merge, which had already
// been made by the time the furniture arrived: they were never drawn, anywhere. These are
// instanced, one mesh a part, placed stop by stop.
const STOP_SHELTER = { length: 4.0, depth: 1.5, height: 2.65 };
const STOP_ZONE = { behind: 18.0, ahead: 2.0, from: 0.25, width: 3.0, line: 0.15 };
const stopMaterials = {
  frame: new THREE.MeshStandardMaterial({ color: 0x5f676b, roughness: 0.45, metalness: 0.55 }),
  // The advertising case: the shelter model's own dark painted steel.
  case: new THREE.MeshStandardMaterial({ color: 0x2b3439, roughness: 0.42, metalness: 0.5 }),
  roof: new THREE.MeshStandardMaterial({ color: STOP_ROOF_RED, roughness: 0.45, metalness: 0.25 }),
  // A shelter's panels are glass (module 02 realGlass, below).
  glass: new THREE.MeshStandardMaterial({ color: 0xcfe3ea, roughness: 0.05, metalness: 0.1, transparent: true,
    opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
  seat: new THREE.MeshStandardMaterial({ color: 0x8c949a, roughness: 0.5, metalness: 0.4 }),
  panel: new THREE.MeshStandardMaterial({ color: 0xf1f2ee, roughness: 0.6, emissive: 0x30302c }),
  island: new THREE.MeshStandardMaterial({ color: 0xb9b6ad, roughness: 0.9 }),
  islandEdge: new THREE.MeshStandardMaterial({ color: 0xe8c547, roughness: 0.7 }),
};
realGlass(stopMaterials.glass, { paneUv: true });   // a box's every face runs 0 to 1

//: A part of a stop as a unit box scaled and placed in the stop's own frame: x along the kerb,
//: y up, z towards the road (the open side of a shelter faces the road).
const SHELTER_PARTS = [
  ["roof", 0, STOP_SHELTER.height, 0, STOP_SHELTER.length + 0.2, 0.1, STOP_SHELTER.depth + 0.25],
  ["frame", -STOP_SHELTER.length / 2, STOP_SHELTER.height / 2, -STOP_SHELTER.depth / 2, 0.07, STOP_SHELTER.height, 0.07],
  // (The downstream end's posts, as the model's are: in from the advertising case beyond them.)
  ["frame", STOP_SHELTER.length / 2 - 0.22, STOP_SHELTER.height / 2, -STOP_SHELTER.depth / 2, 0.07, STOP_SHELTER.height, 0.07],
  ["frame", -STOP_SHELTER.length / 2, STOP_SHELTER.height / 2, STOP_SHELTER.depth / 2, 0.07, STOP_SHELTER.height, 0.07],
  ["frame", STOP_SHELTER.length / 2 - 0.22, STOP_SHELTER.height / 2, STOP_SHELTER.depth / 2, 0.07, STOP_SHELTER.height, 0.07],
  ["glass", 0, 1.3, -STOP_SHELTER.depth / 2, STOP_SHELTER.length - 0.1, 2.0, 0.02],
  ["glass", -STOP_SHELTER.length / 2, 1.3, 0, 0.02, 2.0, STOP_SHELTER.depth - 0.1],
  ["seat", -0.4, 0.46, -STOP_SHELTER.depth / 2 + 0.28, 2.2, 0.05, 0.42],
  ["frame", -1.4, 0.23, -STOP_SHELTER.depth / 2 + 0.28, 0.06, 0.46, 0.36],
  ["frame", 0.6, 0.23, -STOP_SHELTER.depth / 2 + 0.28, 0.06, 0.46, 0.36],
  ["panel", STOP_SHELTER.length / 2 - 0.6, 1.25, -STOP_SHELTER.depth / 2 + 0.03, 1.0, 1.7, 0.05],
];
//: The advertising case across the downstream end (the owner's ask, 2026-12-23: posts wide enough to
//: hold the poster). It was a bare box 1.32 m across hung on the model's 5 cm posts, off the ground,
//: its poster wider than the 0.9 m between them. Now a case that stands by itself: two posts 12 cm
//: wide from the pavement to the roof's beam, a skirt and a foot, a rail under the poster and a
//: deeper head over it, and the light box set back 3 cm inside them, so a 4 by 6 ft poster
//: (AD_LIGHT_BOX, the two faces: addShelterAdFaces) has a frame round it on either side. Beyond the
//: model's end post (x 1.87), under its roof's width, and within the ground a shelter is
//: fitted on (its length and SHELTER_AD_OVER, its depth).
const SHELTER_AD_OVER = 0.12;
const SHELTER_AD_PARTS = [
  ["case", SHELTER_AD_BOX.x, 1.24, -0.665, 0.18, 2.48, 0.12],
  ["case", SHELTER_AD_BOX.x, 1.24, 0.665, 0.18, 2.48, 0.12],
  ["case", SHELTER_AD_BOX.x, 0.3, 0, 0.17, 0.16, 1.21],
  ["case", SHELTER_AD_BOX.x, 2.255, 0, 0.17, 0.21, 1.21],
  ["case", SHELTER_AD_BOX.x, 0.13, 0, 0.11, 0.18, 1.21],
  ["case", SHELTER_AD_BOX.x, 0.02, 0, 0.19, 0.04, 1.49],
  ["frame", SHELTER_AD_BOX.x, SHELTER_AD_BOX.y, 0, 0.105, 1.78, 1.21],
];
//: The shelters: the owner's Spawn shelter (docs/city/models/spawn: canopy, glazed back and end,
//: bench and route cabinet; its open side +z to the kerb, as the drawn one's) over the drawn body,
//: which is hidden once it is in; the advertising case (SHELTER_AD_PARTS) stays drawn, with its
//: faces (addShelterAdFaces), at the downstream end.
function stopShelters(shelters) {
  const body = [];
  const placed = instanceParts(SHELTER_PARTS, shelters, "furniture:shelter", body);
  instanceParts(SHELTER_AD_PARTS, shelters, "furniture:shelter");
  placeStreetModelPair("spawn/bus-shelter", shelters.map(({ x, y, z, yaw }) => ({ x, y, z, yaw })), { group: groups.furniture,
    surface: "furniture:shelter", castShadow: true, swapM: 60, hide: body });
  return placed;
}
const BENCH_PARTS = [
  ["seat", 0, 0.46, 0, 1.8, 0.05, 0.45],
  ["seat", 0, 0.75, -0.2, 1.8, 0.4, 0.04],
  ["frame", -0.8, 0.23, 0, 0.06, 0.46, 0.4],
  ["frame", 0.8, 0.23, 0, 0.06, 0.46, 0.4],
];
const unitBox = new THREE.BoxGeometry(1, 1, 1);
function instanceParts(parts, placements, surface, drawn = null) {
  if (!placements.length) return 0;
  const byMaterial = new Map();
  for (const part of parts) {
    if (!byMaterial.has(part[0])) byMaterial.set(part[0], []);
    byMaterial.get(part[0]).push(part);
  }
  const local = new THREE.Matrix4(), world = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const [materialName, list] of byMaterial) {
    // Each part carries where its stop stands (clipAt): a window's edge takes or leaves a stop
    // whole (applyBoxClip, material.userData.wholeClip), never a part of one.
    const count = placements.length * list.length, at = new Float32Array(count * 2);
    const geometry = unitBox.clone();
    geometry.setAttribute("clipAt", new THREE.InstancedBufferAttribute(at, 2));
    stopMaterials[materialName].userData.wholeClip = true;
    const mesh = new THREE.InstancedMesh(geometry, stopMaterials[materialName], count);
    let i = 0;
    for (const { x, y, z, yaw } of placements) {
      world.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1));
      for (const [, px, py, pz, w, h, d] of list) {
        local.compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion(), new THREE.Vector3(w, h, d));
        mesh.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(world, local));
        at[2 * i] = x; at[2 * i + 1] = z;
        i += 1;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.userData.surface = surface;
    mesh.userData.liftedOntoGround = true;
    if (stopMaterials[materialName].userData.realGlass) mesh.castShadow = false;   // glass casts none
    groups.furniture.add(mesh);
    if (drawn) drawn.push(mesh);
  }
  return placements.length;
}
//: BUS STOP, white, in a tile the road text quads all share.
let busStopTextMaterial = null;
function busStopText() {
  if (busStopTextMaterial) return busStopTextMaterial;
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 256, 512);
  ctx.fillStyle = "#f4f4ef";
  // Road lettering is drawn long: tall letters, as a driver sees them foreshortened.
  ctx.font = "bold 150px system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.save(); ctx.translate(128, 140); ctx.scale(0.62, 1.55); ctx.fillText("STOP", 0, 0); ctx.restore();
  ctx.save(); ctx.translate(128, 380); ctx.scale(0.62, 1.55); ctx.fillText("BUS", 0, 0); ctx.restore();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  busStopTextMaterial = new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.35, roughness: 0.75,
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
  return busStopTextMaterial;
}
//: A stop's island in the road: eighteen metres of kerb, 2.4 m across, its bus side edged yellow.
const STOP_ISLAND_HALF_LENGTH_M = 9.0;
const STOP_ISLAND_HALF_M = 1.2;
//: A kerb point turned square to its street. nearestKerbAt's normal runs from the nearest point of
//: the carriageway's centreline to the point asked about; near a corner that nearest point is the
//: segment's end, and the normal comes out on a diagonal -- and with it every bus zone painted
//: there. The street's own direction is the segment's: the normal here is square to it, on the
//: side the point is, and the kerb point square off the centreline.
function streetSquareKerb(kerb) {
  if (!kerb || !Number.isFinite(kerb.ax) || !Number.isFinite(kerb.az)) return kerb;
  let nx = -kerb.az, nz = kerb.ax;
  if (nx * kerb.nx + nz * kerb.nz < 0) { nx = -nx; nz = -nz; }
  const fx = kerb.x - kerb.nx * kerb.half, fz = kerb.z - kerb.nz * kerb.half;
  return { ...kerb, nx, nz, x: fx + nx * kerb.half, z: fz + nz * kerb.half };
}
//: How the stops found their kerbs: the street of their name, or (none of that name in reach) the nearest.
const stopKerbStats = { named: 0, nearest: 0 };
function addTransitStops(transit, creatives = {}) {
  const stops = (transit.stops || []).filter((stop) => Number.isFinite(stop.lon) && Number.isFinite(stop.lat));
  const shelters = [], benches = [], poles = [], islands = [];
  stopZones.length = 0;
  const lonOf = (x) => midLon + x / metersPerLon, latOf = (z) => midLat - z / metersPerLat;
  for (const stop of stops) {
    const item = { p: [stop.lon, stop.lat], bearing: null, source: `gtfs:${stop.agency}`, provenance: stop.physical_source,
      routes: stop.routes || [] };
    let [x, y] = xy(stop.lon, stop.lat);
    let z = -y;
    // A stop on an island station stands on the island, which has its own canopy and benches.
    if (TRANSIT_ISLAND_SPOTS.some(([ix, iz, r]) => Math.hypot(ix - x, iz - z) < r + 6)) {
      poles.push(item);
      continue;
    }
    // A stop on an island beside a busway: the island runs along the busway, just clear of its
    // lane on the stop's side, and short of the junction and its crosswalks. Turned to the
    // nearest kerb it lay across the avenue wherever that kerb was the cross street's corner.
    const lane = stop.type === "SI" ? nearestBuswayAt(x, z, 14) : null;
    if (lane) {
      const nx = -lane.uz * lane.side, nz = lane.ux * lane.side;
      const out = lane.half + STOP_ISLAND_HALF_M + 0.15;
      let at = null;
      for (const shift of [0, 3, -3, 6, -6, 9, -9, 12, -12, 15, -15]) {
        const cx = lane.x + nx * out + lane.ux * shift, cz = lane.z + nz * out + lane.uz * shift;
        const clear = [-STOP_ISLAND_HALF_LENGTH_M, 0, STOP_ISLAND_HALF_LENGTH_M].every((a) =>
          !insideJunctionBox(cx + lane.ux * a, cz + lane.uz * a));
        if (clear) { at = [cx, cz]; break; }
      }
      // The other agencies' stops at the same island: one island, one shelter.
      if (!at || islands.some((island) => Math.hypot(island.x - at[0], island.z - at[1]) < 2 * STOP_ISLAND_HALF_LENGTH_M)) {
        poles.push(item);
        continue;
      }
      const [cx, cz] = at, ground = groundLiftAt(cx, cz) + ROAD_TOP_M, yaw = Math.atan2(-lane.uz, lane.ux);
      // The island's yellow edge is its local +z side: the side the bus pulls up to.
      islands.push({ x: cx, y: ground, z: cz, yaw: lane.side > 0 ? yaw + Math.PI : yaw });
      if (stop.physical === "shelter") shelters.push({ x: cx + nx * 0.3, y: ground + 0.25, z: cz + nz * 0.3, yaw: lane.side > 0 ? yaw + Math.PI : yaw });
      poles.push({ ...item, p: [lonOf(cx + lane.ux * (STOP_ISLAND_HALF_LENGTH_M - 1.5)), latOf(cz + lane.uz * (STOP_ISLAND_HALF_LENGTH_M - 1.5))] });
      continue;
    }
    const onIsland = stop.type === "SI" && insideCarriageway(x, z, 0.0);
    // The kerb of the street the stop is named for: at a corner the nearest kerb is as often the
    // cross street's, and the 43's shelter on Laguna stood on Chestnut beside the 30's, the two
    // side by side facing one way (Moscone, 2026-12-12). Where the street of that name has no
    // kerb in reach, the nearest kerb, as before.
    const street = stopStreetKey(stop.name);
    let named = street ? nearestKerbAt(x, z, 25, null, null, street) : null;
    // A stop is at the kerb on the bus's right. On a divided street the kerb nearest the stop's
    // published point can be its half's median side: the agencies' points stand in the roadway,
    // and Lombard's halves are 10 m apart, so the westbound stop at Fillmore (2.9 m off its half's
    // line, toward the median) had its pole, shelter and BUS STOP box against the hedge, in the
    // lane beside it. SFMTA lists no island there (a stop on one is type SI, handled above), so the
    // stop is at its half's outer kerb, the same distance across (docs/127).
    if (named && named.median && stop.type !== "SI") {
      const across = 2 * named.half, ox = named.x - named.nx * across, oz = named.z - named.nz * across;
      if (!insideCarriageway(ox - named.nx * 0.3, oz - named.nz * 0.3, 0)) {
        named = { ...named, x: ox, z: oz, nx: -named.nx, nz: -named.nz, median: false };
        stopKerbStats.medianMoved = (stopKerbStats.medianMoved || 0) + 1;
      }
    }
    const kerb = streetSquareKerb(named || nearestKerbAt(x, z, 25));
    if (!kerb) continue;
    if (named) {
      // The pole too, on that kerb, set back from it (furnitureAnchor would take it to the nearest).
      const kx = kerb.x + kerb.nx * FURNITURE_KERB_SETBACK_M, kz = kerb.z + kerb.nz * FURNITURE_KERB_SETBACK_M;
      if (!buildingAt(kx, kz) && !insideCarriageway(kx, kz, -FURNITURE_KERB_CLEAR_M)) {
        item.p = [lonOf(kx), latOf(kz)];
        stopKerbStats.named += 1;
      }
    } else stopKerbStats.nearest += 1;
    // Along the kerb, and out of the road (n): the bus travels with the kerb on its right.
    const nx = kerb.nx, nz = kerb.nz;
    const dx = nz, dz = -nx;
    // A boarding island the city lists that an island built stands at (module 15 KB_ISLANDS): the
    // stop is on that island -- its shelter square to its kerb, wholly on it -- and lays no pad of
    // its own across it (docs/135a: the pad was laid at the schedule's point, through the island).
    const builtIsle = onIsland && typeof kbNearestIsland === "function" ? kbNearestIsland(x, z, 6) : null;
    if (builtIsle && typeof kbStopOnIsland === "function") {
      const ground = groundLiftAt(x, z) + ROAD_TOP_M;
      const fit = stop.physical === "shelter" ? kbStopOnIsland({ x, y: ground + 0.25, z, yaw: Math.atan2(-nx, -nz) }, STOP_SHELTER.length + SHELTER_AD_OVER, STOP_SHELTER.depth) : null;
      if (fit) shelters.push(fit);
      const p = typeof kbtInset === "function" ? kbtInset(x, z, builtIsle.s.ring, 0.5) : [x, z];
      poles.push({ ...item, p: [lonOf(p[0]), latOf(p[1])] });
      continue;
    }
    if (onIsland) {
      const ground = groundLiftAt(x, z) + ROAD_TOP_M;
      // Its length along the street: local x turned onto the direction of travel.
      islands.push({ x, y: ground, z, yaw: Math.atan2(-dz, dx) });
      const at = { x, y: ground + 0.25, z, yaw: Math.atan2(-dz, dx) };
      if (stop.physical === "shelter") shelters.push(at);
      else poles.push({ ...item, p: [lonOf(x), latOf(z)] });
      continue;
    }
    const anchor = furnitureAnchor(item);
    if (!anchor) continue;
    // Facing the road: the shelter's open side, the bench's seat.
    const yaw = Math.atan2(-nx, -nz);
    poles.push(item);
    // A shelter where its whole roof fits between the kerb and the frontage. Only its middle
    // was asked before, and on a narrow pavement its back half stood in the building behind it:
    // the wall cut the shelter off at the glass. Tried a little nearer the kerb and up or down
    // the kerb from the pole; where none fits, the stop has a bench.
    let shelterAt = null;
    if (stop.physical === "shelter") {
      // The walls are asked with a pad: a building's garage doors and shopfront stand proud of
      // the outline buildingAt knows, by most of a metre at Lombard and Steiner. The road is
      // asked at the roof's own edge.
      const pad = 0.6, halfL = STOP_SHELTER.length / 2 + 0.1, halfD = (STOP_SHELTER.depth + 0.25) / 2;
      const fits = (sx, sz) => {
        const at = (a, b) => [sx + dx * a - nx * b, sz + dz * a - nz * b];   // a along the kerb, b towards the road
        for (const a of [-halfL, -halfL / 2, 0, halfL / 2, halfL]) for (const b of [-halfD, 0, halfD]) {
          if (insideCarriageway(...at(a, b), 0.1)) return false;
        }
        for (const a of [-halfL - pad, -halfL / 2, 0, halfL / 2, halfL + pad]) for (const b of [-halfD - pad, -halfD, 0, halfD]) {
          if (buildingAt(...at(a, b))) return false;
        }
        return true;
      };
      search: for (const back of [STOP_SHELTER.depth / 2 + 0.25, STOP_SHELTER.depth / 2 + 0.1])
        for (const along of [3.0, 4.5, 1.5, 6.0, 0, -1.5, 7.5]) {
          const sx = anchor.x + nx * back - dx * along, sz = anchor.z + nz * back - dz * along;
          // (Nor on top of another stop's shelter: two agencies, or two lines, at one pole.)
          if (fits(sx, sz) && !shelters.some((o) => Math.hypot(o.x - sx, o.z - sz) < STOP_SHELTER.length + 1)) { shelterAt = { x: sx, y: anchor.y, z: sz, yaw }; break search; }
        }
      // (On or by an island built: wholly on it, square to its kerb, or not there. Docs/135a.)
      if (shelterAt && typeof kbStopOnIsland === "function") shelterAt = kbStopOnIsland(shelterAt, STOP_SHELTER.length + SHELTER_AD_OVER, STOP_SHELTER.depth + 0.25);
      if (shelterAt) shelters.push(shelterAt);
    }
    if (stop.physical === "bench" || (stop.physical === "shelter" && !shelterAt)) {
      const bx = anchor.x + nx * 0.6 - dx * 1.8, bz = anchor.z + nz * 0.6 - dz * 1.8;
      // (Nor on an island or in the way of a crossing, bus stop or not: the bench at Chestnut
      // Street's stop stood on the island people cross by. furnitureMisplaced.)
      const why = buildingAt(bx, bz) || insideCarriageway(bx, bz, 0.1) ? "road" : furnitureMisplaced(bx, bz);
      const bench = why ? null : typeof kbStopOnIsland === "function" ? kbStopOnIsland({ x: bx, y: anchor.y, z: bz, yaw }, 1.9, 0.75) : { x: bx, y: anchor.y, z: bz, yaw };
      if (why) furnitureGuardStats[why] += 1; else if (bench) benches.push(bench);
    }
    if (stop.painted) {
      // The zone, in the curb lane behind the stop: a box of white line and the words in it.
      // Slid back up the kerb until none of it is in the junction or its crosswalks: a zone ends
      // short of the corner.
      let kx = kerb.x, kz = kerb.z, fits = false;
      for (const back of [0, 4, 8, 12, 16, 20]) {
        const bx = kerb.x - dx * back, bz = kerb.z - dz * back;
        let clear = true;
        for (let along = -STOP_ZONE.behind; along <= STOP_ZONE.ahead + 1.5 && clear; along += 2) {
          for (const across of [STOP_ZONE.from + 0.2, STOP_ZONE.from + STOP_ZONE.width - 0.2]) {
            const px = bx + dx * along - nx * across, pz = bz + dz * along - nz * across;
            // Asphalt only: not in the junction, not over a crosswalk, not under an island's
            // paving (a box run on beneath a median showed as two loose ends either side of it).
            if (!insideCarriageway(px, pz, 0) || insideJunctionBox(px, pz) || onCrossingGround(px, pz, 0.3)
                || (across > STOP_ZONE.from + 1 && pavementTopAt(px, pz) !== undefined)
                || (typeof kbBuiltIslandAt === "function" && kbBuiltIslandAt(px, pz))) { clear = false; break; }
          }
        }
        if (clear) { kx = bx; kz = bz; fits = true; break; }
      }
      // Not painted here: noted, and claimed on the paint plan once the city's red zones are
      // known (claimStopZones). A stop the city lists as a zone has its words in that zone, not
      // a second box beside it; two agencies' stops at one kerb are one box.
      // (A box that fits nowhere clear is still noted: the city's zone may hold its words.)
      stopZones.push({ kx, kz, dx, dz, nx, nz, fits, id: stop.id ?? stop.stop_id ?? `${stop.agency}:${stopZones.length}` });
    }
  }
  // One pole and one flag to a stop. Where the city's inventory has the stop's flag up (drawn
  // with the signs, addOfficialSignPlates), or another agency's stop has its pole at the same
  // kerb, that pole is the stop's: at Fillmore & Chestnut three flags stood within 8 m.
  const flagged = [];
  if (typeof addStopFlags === "function") {
    const at = [];
    for (const item of poles) {
      const a = stopFlagAnchor(item);
      if (!a) continue;
      item.fixedAnchor = a;
      if (stopFlagNear(a.x, a.z) || at.some((b) => Math.hypot(b.x - a.x, b.z - a.z) < 4)) {
        transitStats.sharedFlag = (transitStats.sharedFlag || 0) + 1;
        continue;
      }
      at.push(a); flagged.push(item);
    }
  } else flagged.push(...poles);
  const placed = {
    stops: stops.length,
    poles: addStreetFurniturePosts(flagged),
    flags: typeof addStopFlags === "function" ? addStopFlags(flagged)
      : addInstancedFurniturePanels(flagged, 0.48, 0.34, 0x2a6db8, "furniture:bus_stop", 2.25, "lower"),
    shelters: stopShelters(shelters),
    shelter_ads: addShelterAdFaces(shelters, creatives),
    benches: stopBenches(benches),
    islands: instanceParts([["island", 0, 0.12, 0, 2 * STOP_ISLAND_HALF_LENGTH_M, 0.25, 2 * STOP_ISLAND_HALF_M],
      ["islandEdge", 0, 0.251, STOP_ISLAND_HALF_M - 0.1, 2 * STOP_ISLAND_HALF_LENGTH_M, 0.01, 0.3]], islands, "furniture:shelter"),
    painted: stopZones.filter((zone) => zone.fits).length,
    entrances: addStationEntrances(transit.entrances || []),
  };
  transitStats.placed = placed;
  return placed;
}
//: A stop's benches: the boxes (BENCH_PARTS), and the bench model over them once it is in. The
//: boxes' seat faces +z with the back at -z; the model's back is at -z as well.
function stopBenches(benches) {
  const drawn = [];
  const n = instanceParts(BENCH_PARTS, benches, "furniture:bench", drawn);
  placeStreetModels(STREET_BENCH_MODEL, benches.map(({ x, y, z, yaw }) => ({ x, y, z, yaw })), { group: groups.furniture, surface: "furniture:bench", hide: drawn });
  return n;
}
//: The marked zones noted by addTransitStops, each ``{ kx, kz, dx, dz, nx, nz }``: the kerb point
//: at the stop, the direction the bus travels and the way out of the road.
const stopZones = [];
//: The paint of every noted stop zone, claimed on the plan. Where one of the city's red zones
//: (addBusZonePaint) lies under the box the stop would paint, the stop's words go in the red
//: zone and no white box is drawn: one stop, one zone. Otherwise the white box and its words.
function claimStopZones(plan) {
  const counts = { noted: stopZones.length, inCityZone: 0, boxes: 0, sharedZone: 0, noRoom: 0 };
  const { behind, ahead, from, width, line } = STOP_ZONE;
  const worded = new Set();
  stopZones.forEach((zone, i) => {
    const { kx, kz, dx, dz, nx, nz } = zone;
    const at = (along, across) => [kx + dx * along - nx * across, kz + dz * along - nz * across];
    const [bx, bz] = at((ahead - behind) / 2, from + width / 2);
    const box = { x: bx, z: bz, ux: dx, uz: dz, along: (behind + ahead) / 2, across: width / 2 };
    // The words: 5 m long down the lane, 2.4 m across, reading towards where the bus is going.
    const word = { kind: "word", text: "BUS STOP", rank: 1, ux: dx, uz: dz, along: 2.5, across: 1.2,
      data: { surface: "furniture:bus_zone" } };
    // The city's zone along this kerb, going the same way: the one that covers most of the box.
    const cover = (c) => Math.min(c.along, box.along) - Math.abs((c.x - box.x) * dx + (c.z - box.z) * dz) / 2;
    const zones = plan.overlapping(box, "zone", 1.0)
      .filter((c) => Math.abs(c.ux * dx + c.uz * dz) > 0.94)
      .sort((p, q) => cover(q) - cover(p));
    if (zones.length) {
      const home = zones[0];
      if (worded.has(home.id)) { counts.sharedZone += 1; return; }
      worded.add(home.id);
      // In the zone's lane, level with where the stop's words would have been, kept inside it.
      const wordAt = at(-behind / 2, from + width / 2);
      const reach = Math.max(0, home.along - word.along - 0.3);
      const along = Math.max(-reach, Math.min(reach, (wordAt[0] - home.x) * home.ux + (wordAt[1] - home.z) * home.uz));
      plan.claim({ ...word, id: `busword:${i}`, group: home.group, within: home.id, rank: 2,
        x: home.x + home.ux * along, z: home.z + home.uz * along, slides: [2, -2, 4, -4] });
      counts.inCityZone += 1;
      return;
    }
    if (!zone.fits) { counts.noRoom += 1; return; }
    const group = `stopbox:${i}`;
    const borders = [[-behind, ahead, from, from + line], [-behind, ahead, from + width - line, from + width],
      [-behind, -behind + line, from, from + width], [ahead - line, ahead, from, from + width]]
      .map(([a0, a1, c0, c1]) => [at(a0, c0), at(a1, c0), at(a1, c1), at(a0, c1)]);
    plan.claim({ kind: "box", id: `stopbox:${i}`, group, rank: 1, ...box, data: { borders, surface: "furniture:bus_zone" } });
    const [wx, wz] = at(-behind / 2, from + width / 2);
    plan.claim({ ...word, id: `busword:${i}`, group, within: `stopbox:${i}`, x: wx, z: wz });
    counts.boxes += 1;
  });
  return counts;
}
const transitStats = { placed: null };
window.kerbsideTransit = () => ({ ...transitStats });



// ---- litter and grime in the gutters (docs/city/street-litter.mjs) -------------------------------
//: A little of a street's litter where the street gathers it: at the drain mouths, in the
//: gutter's sags, against the posts at the kerb, in the trees' wells and at the foot of walls --
//: round the walker, a tile at a time, and not from high above. Never in the headset.
var streetLitter = null, streetLitterLoading = null;
//: (Where it was last asked for, and the kerb there: for checks from outside.)
const streetLitterAt = { x: NaN, z: NaN, view: NaN };
//: (A sweeper going by: the litter near it drawn again, from when each gutter was swept.)
window.kerbsideLitterSwept = (x, z, r) => streetLitter?.refreshNear?.(x, z, r);
window.kerbsideLitterProbe = (r = 60) => ({ ...streetLitterAt, kerb: Number.isFinite(streetLitterAt.x) ? nearestKerbAt(streetLitterAt.x, streetLitterAt.z, r) : null, ready: Boolean(streetLitter?.ready), loaded: Boolean(streetLitter) });
function streetLitterStep(at, now, viewHeight = 0) {
  if (HEADSET || !at || typeof nearestKerbAt !== "function") return;
  streetLitterAt.x = at.x; streetLitterAt.z = at.z; streetLitterAt.view = viewHeight;
  if (!streetLitter) {
    if (!streetLitterLoading) streetLitterLoading = import(sharedAsset("city/street-litter.mjs?rev=__CITY_HASH__")).then((lib) => {
      let refY = at.y;
      streetLitter = lib.createStreetLitter(THREE, {
        parent: groups.ground,
        kerb: (x, z, reach) => nearestKerbAt(x, z, reach),
        drains: (x, z, r) => (typeof window.kerbsideDrainsNear === "function" ? window.kerbsideDrainsNear(x, z, r) : []),
        ground: (x, z) => { const g = walkerGroundAt(x, z, refY); return Number.isFinite(g) ? g : refY; },
        post: (x, z, r) => typeof kerbPostNear === "function" && kerbPostNear(x, z, r),
        trees: (x, z, r) => (typeof leafTrees === "function" ? leafTrees(x, z, r) : []),
        building: (x, z) => Boolean(buildingAt(x, z)),
        solid: (x, z) => Boolean(buildingAt(x, z)),
        // (How long since the gutter there was swept: the City's sweepers, when it is running.)
        swept: (x, z) => (typeof window.kerbsideSweptAt === "function" ? window.kerbsideSweptAt(x, z) : null),
      });
      streetLitter.setRef = (y) => { refY = y; };
      window.kerbsideLitter = () => ({ ...streetLitter.stats });
    }).catch((error) => { console.warn("kerbside: street litter unavailable", error); streetLitterLoading = Promise.resolve(); });
    return;
  }
  if (viewHeight > 40) { streetLitter.visible = false; return; }
  // (Not before the kerbs are there to find -- a tile built before them would stay empty -- and
  // all of it again once the drains are: the waterworks are a layer of their own, loaded later.)
  if (!streetLitter.ready) {
    if (now - (streetLitter.tried || 0) < 1000) return;
    streetLitter.tried = now;
    if (!nearestKerbAt(at.x, at.z, 60)) return;
    streetLitter.ready = true; streetLitter.refresh();
  }
  if (!streetLitter.drains && typeof window.kerbsideDrainsNear === "function") { streetLitter.drains = true; streetLitter.refresh(); }
  streetLitter.visible = true;
  streetLitter.setRef(at.y);
  streetLitter.step(at);
}
