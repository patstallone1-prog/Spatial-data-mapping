// ---- the windows painted on a wall, given their frames ------------------------------------------
//
// A house's windows are built (module 25). A shop's upper floors, an office, a hotel, a school wear
// theirs as a picture tiled over the wall (module 07 facadeFor): glass that mirrors the street, and
// nothing standing out of it, a flat drawing from the pavement (the owner, 2026-12-22: "every window
// is getting glass panes window mold etc"). Near you, each of those painted panes has its frame,
// bars, casing and sill built round it, exactly where the picture has it: the place is read back
// from the wall's own triangles, their picture's uv and the rule that painted it (WINDOW_STYLES).
const PAINTED_FRAMES = Object.freeze({ reach_m: 55, keep_m: 75, buildings: 14, windows: 600, slice_ms: 2.5, up_m: 34, seen_far_m: 38,
  frame_w: 0.05, frame_out: 0.03, casing_w: 0.075, casing_out: 0.022, sill_h: 0.045, sill_out: 0.07, bar_w: 0.03, bar_out: 0.022 });

const paintedPanes = new Map();
//: The panes of window style ``style``, as shares of its tile, v up: [{ u0, u1, v0, v1, bars, arched }].
function paintedPanesOf(style) {
  if (paintedPanes.has(style)) return paintedPanes.get(style);
  // (The style draws on a canvas that keeps nothing: only what it says it paints is wanted.)
  const nothing = new Proxy({}, { get: (_, k) => (k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  const was = PANE_SINK, got = [];
  PANE_SINK = got;
  try { WINDOW_STYLES[style % WINDOW_STYLES.length](nothing, 1); } finally { PANE_SINK = was; }
  const out = got.map(([, , , , , full]) => ({ u0: full.x / 64, u1: (full.x + full.w) / 64, v0: 1 - (full.y + full.h) / 64, v1: 1 - full.y / 64, bars: full.bars || [], arched: Boolean(full.arched) }));
  paintedPanes.set(style, out);
  return out;
}

//: The flat pieces of wall in ``triangles`` ([{ p: [3 x [x, y, z]], t: [3 x [u, v]], style }]): those of
//: one plane and one run of its picture together, as { style, O, U, V, tris: [[u, v] x 3] } with a
//: point of the wall at O + U u + V v.
function paintedWallRuns(triangles) {
  const runs = new Map();
  for (const { p, t, style } of triangles) {
    const du1 = t[1][0] - t[0][0], dv1 = t[1][1] - t[0][1], du2 = t[2][0] - t[0][0], dv2 = t[2][1] - t[0][1], det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-7) continue;
    const e1 = [0, 1, 2].map((i) => p[1][i] - p[0][i]), e2 = [0, 1, 2].map((i) => p[2][i] - p[0][i]);
    const U = e1.map((e, i) => (e * dv2 - e2[i] * dv1) / det), V = e2.map((e, i) => (e * du1 - e1[i] * du2) / det);
    // (A wall: its picture upright on it, and its ``u`` level.)
    if (!(V[1] > 1) || Math.abs(U[1]) > 0.05 || Math.hypot(U[0], U[2]) < 1) continue;
    const O = p[0].map((c, i) => c - U[i] * t[0][0] - V[i] * t[0][1]);
    const key = `${style}|${[...O, ...U, ...V].map((n) => Math.round(n * 25)).join(",")}`;
    if (!runs.has(key)) runs.set(key, { style, O, U, V, tris: [] });
    runs.get(key).tris.push(t);
  }
  return [...runs.values()];
}
const inUvTriangle = (u, v, [a, b, c]) => {
  const s = (p, q) => (q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0]), x = s(a, b), y = s(b, c), z = s(c, a), e = 1e-6;
  return (x >= -e && y >= -e && z >= -e) || (x <= e && y <= e && z <= e);
};
//: The painted windows whole on a run: [{ u, v, w, h, row, bars, arched }], metres along it and up it
//: from O. One cut by the wall's end, its top or an opening is not built.
function paintedWindowsOn(run) {
  const L = Math.hypot(run.U[0], run.U[2]), H = run.V[1], out = [];
  const us = run.tris.flat().map((p) => p[0]), vs = run.tris.flat().map((p) => p[1]);
  const whole = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [(u0 + u1) / 2, (v0 + v1) / 2]].every(([u, v]) => run.tris.some((t) => inUvTriangle(u, v, t)));
  for (let i = Math.floor(Math.min(...us)); i < Math.max(...us); i += 1) for (let j = Math.floor(Math.min(...vs)); j < Math.max(...vs); j += 1) {
    for (const p of paintedPanesOf(run.style)) {
      if (!whole(i + p.u0, i + p.u1, j + p.v0, j + p.v1)) continue;
      out.push({ u: (i + p.u0) * L, v: (j + p.v0) * H, w: (p.u1 - p.u0) * L, h: (p.v1 - p.v0) * H, row: j, bars: p.bars, arched: p.arched });
    }
  }
  return out;
}
//: What is built round one: boxes on the wall's face ({ u, v, w, h, d } middle, size and how far out).
function paintedWindowParts(o, P = PAINTED_FRAMES) {
  const f = Math.min(P.frame_w, o.w / 6), c = P.casing_w, mid = o.u + o.w / 2, out = [];
  const spring = o.arched ? o.h - o.w / 2 : o.h;     // (an arched head is a half circle: its frame is in short straights)
  for (const s of [-1, 1]) {
    out.push({ kind: "frame", u: mid + s * (o.w - f) / 2, v: o.v + spring / 2, w: f, h: spring, d: P.frame_out });
    out.push({ kind: "casing", u: mid + s * (o.w + c) / 2, v: o.v + spring / 2, w: c, h: spring, d: P.casing_out });
  }
  out.push({ kind: "frame", u: mid, v: o.v + f / 2, w: o.w, h: f, d: P.frame_out });
  if (o.arched) {
    const r = o.w / 2, N = 6;
    for (let k = 0; k < N; k += 1) {
      const a = Math.PI * (k + 0.5) / N, seg = (rad) => 2 * rad * Math.tan(Math.PI / (2 * N));
      out.push({ kind: "frame", u: mid + Math.cos(a) * (r - f / 2), v: o.v + spring + Math.sin(a) * (r - f / 2), w: f, h: seg(r), d: P.frame_out, turn: a });
      out.push({ kind: "casing", u: mid + Math.cos(a) * (r + c / 2), v: o.v + spring + Math.sin(a) * (r + c / 2), w: c, h: seg(r + c), d: P.casing_out, turn: a });
    }
  } else {
    out.push({ kind: "frame", u: mid, v: o.v + o.h - f / 2, w: o.w, h: f, d: P.frame_out });
    out.push({ kind: "casing", u: mid, v: o.v + o.h + c / 2, w: o.w + 2 * c, h: c, d: P.casing_out });
  }
  for (const b of o.bars) out.push(b.vertical ? { kind: "bar", u: o.u + o.w * b.at, v: o.v + o.h / 2, w: P.bar_w, h: o.h, d: P.bar_out }
    : { kind: "bar", u: mid, v: o.v + o.h * (1 - b.at), w: o.w, h: P.bar_w, d: P.bar_out });
  out.push({ kind: "sill", u: mid, v: o.v - P.sill_h / 2, w: o.w + 2 * c + 0.04, h: P.sill_h, d: P.sill_out });
  return out;
}

//: A box on a wall into ``out``: its middle on the wall's face at (x, y, z), ``w`` along the wall (ux, uz),
//: ``h`` up it (both turned by ``turn`` in the wall's plane) and ``d`` out along (nx, nz). Its back, on
//: the wall, is not drawn. (Written straight into the arrays: a hotel has two thousand of them.)
function paintedBox(out, { x, y, z, ux, uz, nx, nz, w, h, d, turn }) {
  const c = Math.cos(turn), s = Math.sin(turn), A = [ux * c, s, uz * c], B = [-ux * s, c, -uz * s], N = [nx, 0, nz];
  for (const [n, a, b, on, ha, hb, lo, hi] of [[N, A, B, d, w / 2, h / 2, 0, 0], [A, N, B, w / 2, d, h / 2, 1, 1], [A, N, B, -w / 2, d, h / 2, 1, -1], [B, A, N, h / 2, w / 2, d, 2, 1], [B, A, N, -h / 2, w / 2, d, 2, -1]]) {
    const side = lo === 0 ? 1 : hi, at = out.pos.length / 3, sa = lo === 1 ? [0, 1, 1, 0] : [-1, 1, 1, -1], sb = lo === 2 ? [0, 0, 1, 1] : [-1, -1, 1, 1];
    for (let k = 0; k < 4; k += 1) {
      out.pos.push(x + n[0] * on + a[0] * sa[k] * ha + b[0] * sb[k] * hb, y + n[1] * on + a[1] * sa[k] * ha + b[1] * sb[k] * hb, z + n[2] * on + a[2] * sa[k] * ha + b[2] * sb[k] * hb);
      out.nor.push(n[0] * side, n[1] * side, n[2] * side); out.uv.push(sa[k], sb[k]);
    }
    // Wound to face its normal.
    const cx = a[1] * b[2] - a[2] * b[1], cy = a[2] * b[0] - a[0] * b[2], cz = a[0] * b[1] - a[1] * b[0], right = (cx * n[0] + cy * n[1] + cz * n[2]) * side > 0;
    out.ix.push(...(right ? [at, at + 1, at + 2, at, at + 2, at + 3] : [at, at + 2, at + 1, at, at + 3, at + 2]));
  }
}

//: A building's painted walls as the runs above, from its stretches of the merged meshes.
function paintedRunsOf(id) {
  const triangles = [];
  for (const { mesh, start, count } of PAINTED_WALLS.get(id) || []) {
    const said = mesh.material?.map?.userData;
    if (!said || said.bare || said.flat || !Number.isFinite(said.style) || ["glass", "metal"].includes(said.material?.name)) continue;
    const pos = mesh.geometry.getAttribute("position"), uv = mesh.geometry.getAttribute("uv");
    const index = mesh.geometry.getIndex();
    if (!uv || !index) continue;
    for (let k = start; k + 2 < start + count; k += 3) {
      const at = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
      triangles.push({ style: said.style, p: at.map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]), t: at.map((i) => [uv.getX(i), uv.getY(i)]) });
    }
  }
  return paintedWallRuns(triangles);
}

const paintedFrameGroup = new THREE.Group(); paintedFrameGroup.name = "painted-window-frames"; root.add(paintedFrameGroup);
const paintedFrames = new Map();     // building id -> { mesh, windows } (mesh null: it has none)
//: What stands, on the group itself: each window of the world runs this code for itself, and a
//: figure on the page would be whichever ran last.
const paintedFrameStats = paintedFrameGroup.userData.stats = { buildings: 0, windows: 0, built: 0, near: 0, walls: 0, ticks: 0 };

//: Built a few windows a frame (``slice_ms``), all of a building put up at once when it is done.
function* buildPaintedFrames(entry) {
  const id = String(entry.way.osm_id), feature = entry.way, shop = typeof hasStorefront === "function" && hasStorefront(feature), out = { pos: [], nor: [], uv: [], ix: [] };
  let windows = 0;
  yield;
  for (const run of paintedRunsOf(id)) {
    const L = Math.hypot(run.U[0], run.U[2]), ux = run.U[0] / L, uz = run.U[2] / L, list = paintedWindowsOn(run);
    if (!list.length) continue;
    const at = (u, off = 0) => [run.O[0] + ux * u + nx * off, run.O[2] + uz * u + nz * off];
    // Out of the building: the side of the wall that is not in it.
    let nx = -uz, nz = ux;
    const [mx, mz] = at(list[0].u + list[0].w / 2);
    if (insideFootprint(entry, mx + nx * 0.25, mz + nz * 0.25)) { nx = -nx; nz = -nz; }
    // (A shop's street front has its own ground floor built over the picture.)
    const front = shop && streetDistanceFacing({ x: mx, z: mz, nx, nz }) < 26;
    yield;
    for (const o of list) {
      if (windows >= PAINTED_FRAMES.windows) break;
      if (front && o.row === 0) continue;
      const [x, z] = at(o.u + o.w / 2, 0.3), next = buildingAt(x, z);
      if (next && String(next.osm_id) !== id) continue;            // a wall against the next building's
      if (run.O[1] + o.v + o.h * 0.45 < terrainGroundAt(x, z)) continue;  // or one mostly in the hill
      if (o.v > PAINTED_FRAMES.up_m) continue;
      windows += 1;
      if (windows % 8 === 0) yield;
      for (const b of paintedWindowParts(o)) {
        paintedBox(out, { x: run.O[0] + ux * b.u, y: run.O[1] + b.v, z: run.O[2] + uz * b.u, ux, uz, nx, nz, w: b.w, h: b.h, d: b.d, turn: b.turn || 0 });
      }
    }
  }
  // A photographed front's windows stand a hand out from the wall as flat panels: framed as they stand.
  const F = feature._photoWindows;
  if (F) for (const o of F.list) {
    if (windows >= PAINTED_FRAMES.windows || o.v > PAINTED_FRAMES.up_m) continue;
    windows += 1;
    for (const b of paintedWindowParts({ ...o, bars: [] })) paintedBox(out, { x: F.x + F.tx * b.u, y: b.v + F.lift, z: F.z + F.tz * b.u, ux: F.tx, uz: F.tz, nx: F.nx, nz: F.nz, w: b.w, h: b.h, d: F.out + b.d, turn: b.turn || 0 });
  }
  if (!out.ix.length) { paintedFrames.set(id, { mesh: null, windows: 0 }); return; }
  yield;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(out.pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(out.nor, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(out.uv, 2));
  geometry.setIndex(out.ix);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, homeFrameMaterial);
  mesh.receiveShadow = true;
  mesh.userData = { surface: "window_frame", canonicalBuilding: id, grade: "procedural_not_measured" };
  paintedFrameGroup.add(mesh);
  paintedFrames.set(id, { mesh, windows });
  paintedFrameStats.built += 1;
}
function dropPaintedFrames(id) {
  const had = paintedFrames.get(id);
  if (had?.mesh) { paintedFrameGroup.remove(had.mesh); had.mesh.geometry.dispose(); }
  paintedFrames.delete(id);
}
//: The buildings standing within ``r`` metres, each once.
function framedFootprints(x, z, r) {
  const out = new Set(), C = FOOTPRINT_CELL;
  for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i += 1) for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j += 1)
    for (const e of footprintGrid.get(`${i}:${j}`) || []) if (e.way && entryDistance(e, x, z) <= r) out.add(e);
  return out;
}
//: One building's frames at a time, the nearest first, put up out of sight or from far enough that
//: they are a pixel or two, as a house's shell is; taken down past ``keep_m``.
let paintedFrameTick = 0, framesUnderWay = null;
function updatePaintedFrames(x, z) {
  const P = PAINTED_FRAMES;
  if (framesUnderWay) {
    const until = performance.now() + P.slice_ms;
    do { if (framesUnderWay.next().done) { framesUnderWay = null; break; } } while (performance.now() < until);
    return;
  }
  if (++paintedFrameTick % 6) return;
  const arriving = framesArrival(x, z);
  for (const [id] of [...paintedFrames]) {
    const e = footprintById.get(id);
    if (!e || entryDistance(e, x, z) > P.keep_m) dropPaintedFrames(id);
    else if (e.customWindowShell || BATCH_HIDDEN.has(id)) dropPaintedFrames(id);   // (no wall for them to be on)
  }
  const near = [];
  for (const e of framedFootprints(x, z, P.reach_m)) {
    const id = String(e.way.osm_id);
    if (paintedFrames.has(id) || HOME_RENDER.has(id) || e.customWindowShell || BATCH_HIDDEN.has(id) || !(PAINTED_WALLS.has(id) || e.way._photoWindows)) continue;
    near.push([entryDistance(e, x, z), e]);
  }
  near.sort((a, b) => a[0] - b[0]);
  let standing = 0; for (const f of paintedFrames.values()) if (f.mesh) standing += 1;
  if (standing < P.buildings) for (const [d, e] of near) {
    if (d < P.seen_far_m && !arriving && !unseenForSwap(e.minX, -50, e.minZ, e.maxX, 200, e.maxZ)) continue;
    framesUnderWay = buildPaintedFrames(e);
    break;
  }
  paintedFrameStats.buildings = standing; paintedFrameStats.near = near.length; paintedFrameStats.walls = PAINTED_WALLS.size; paintedFrameStats.ticks += 1;
  paintedFrameStats.windows = [...paintedFrames.values()].reduce((s, f) => s + f.windows, 0);
}
//: Just arrived -- the page opened, or the walker set down somewhere else (a taxi, a hospital) -- they
//: go up in sight as well: nothing there has been looked at yet for them to change.
let framesArrivedAt = -Infinity, framesAt = null;
function framesArrival(x, z) {
  const now = performance.now();
  if (!framesAt || Math.hypot(x - framesAt[0], z - framesAt[1]) > 40) framesArrivedAt = now;
  framesAt = [x, z];
  return now - framesArrivedAt < 15_000;
}
