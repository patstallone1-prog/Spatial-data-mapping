// ---- the windows of every building that is not a house --------------------------------------------
//
// A house's windows are built (module 25). A shop's upper floors, an office, a hotel, a school wore
// theirs as a picture tiled over the wall: drawn glass, drawn frames, the same dozen drawings all
// over the city (the owner, 2026-12-23: "check for remaining painted on windows, remove them, then in
// the same area put in glass windows with panes and mouldings"). The wall is bare now, and in the
// same places stand windows: a pane of the houses' own glass standing off what is behind it (a dark
// room, a blind part way down or a pair of curtains), its bars, and round it a frame, a casing, a
// head and a sill standing out from the wall.
//
// Where they are: where a photograph of this building measured them (the facade run's accepted fit,
// feature._photoWindows, or the openings read off the photographs, HOME_OPENINGS), and on a wall
// nobody has read where its bays and storeys put them (module 07 WINDOW_STYLES by the building's seed,
// "procedural_not_measured": a rule's guess, not that building's own).
//
// Two layers. The windows themselves -- glass, what is behind it, and the trim's faces -- stand for
// the whole district, merged into two meshes a cell, built once when the doors are known, as the
// houses' far windows are. Near you each has its trim in the round as well (paintedWindowParts), whose
// boxes hold the flat faces inside them, so nothing changes shape as they go up.
const PAINTED_FRAMES = Object.freeze({ reach_m: 55, keep_m: 75, buildings: 14, windows: 600, slice_ms: 2.5, up_m: 34, seen_far_m: 38,
  frame_w: 0.05, frame_out: 0.055, casing_w: 0.075, casing_out: 0.04, sill_h: 0.045, sill_out: 0.1, head_h: 0.05, head_out: 0.075, bar_w: 0.03, bar_out: 0.042 });
//: How far out from the wall each flat face of a window stands: what is behind the glass, the glass,
//: its bars and its trim (each inside the box of the same part, above).
const BUILT_WINDOW = Object.freeze({ back: 0.012, glass: 0.024, bar: 0.034, trim: 0.036, cell_m: 400, arch: 6,
  dark: 0x1d2225, blinds: [0xd8d2c4, 0xc9c6bd, 0xb9b3a4], cloth: [0xcfc6b4, 0xb7b0a6, 0xd9d5cc], frame: "#eeede8" });

//: A window's flat faces, not one over another: [{ kind: back | glass | bar | trim, d, c, pts: 4 x [u, v] }].
//: ``pick`` (0 to 1, the building's for this shape of window: dressWindows) says what is behind it; ``c`` is a colour, or null for the trim's.
function builtWindowFaces(o, pick = 0, P = PAINTED_FRAMES, B = BUILT_WINDOW) {
  const f = Math.min(P.frame_w, o.w / 6), c = P.casing_w, out = [], mid = o.u + o.w / 2;
  const rect = (kind, d, colour, u0, v0, u1, v1) => { if (u1 - u0 > 1e-4 && v1 - v0 > 1e-4) out.push({ kind, d, c: colour, pts: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] }); };
  const x0 = o.u + f, x1 = o.u + o.w - f, y0 = o.v + f, r = o.w / 2, spring = o.arched ? o.v + o.h - r : o.v + o.h - f;
  // Behind the glass. (High on a tower, ``o.high``: a blind or not, and no bars.)
  const tone = Math.floor(pick * 997) % 3;
  if (o.high) rect("back", B.back, (o.down ?? pick < 0.3) ? B.blinds[tone] : B.dark, x0, y0, x1, spring);
  else if (o.shop || pick >= 0.62) rect("back", B.back, B.dark, x0, y0, x1, spring);
  else if (pick < 0.34) {
    const drop = spring - (spring - y0) * (0.3 + 0.7 * ((pick * 31) % 1));
    rect("back", B.back, B.dark, x0, y0, x1, drop); rect("back", B.back, B.blinds[tone], x0, drop, x1, spring);
  } else {
    const w = (x1 - x0) * (0.16 + 0.16 * ((pick * 53) % 1));
    rect("back", B.back, B.cloth[tone], x0, y0, x0 + w, spring); rect("back", B.back, B.dark, x0 + w, y0, x1 - w, spring); rect("back", B.back, B.cloth[tone], x1 - w, y0, x1, spring);
  }
  rect("glass", B.glass, null, x0, y0, x1, spring);
  // The trim: its foot (with the sill), its sides, its head.
  const u0 = o.u - c, u1 = o.u + o.w + c, foot = o.v - P.sill_h, top = o.arched ? spring : o.v + o.h + c + P.head_h;
  rect("trim", B.trim, null, u0, foot, u1, y0);
  rect("trim", B.trim, null, u0, y0, x0, top); rect("trim", B.trim, null, x1, y0, u1, top);
  if (!o.arched) rect("trim", B.trim, null, x0, spring, x1, top);
  else for (let k = 0; k < B.arch; k += 1) {
    const at = (i, rad) => { const a = Math.PI * i / B.arch; return [mid + Math.cos(a) * rad, spring + Math.sin(a) * rad]; }, i = r - f, e = r + c;
    out.push({ kind: "trim", d: B.trim, c: null, pts: [at(k, i), at(k, e), at(k + 1, e), at(k + 1, i)] });
    out.push({ kind: "back", d: B.back, c: B.dark, pts: [[mid, spring], at(k, i), at(k + 1, i), at(k + 1, i)] }, { kind: "glass", d: B.glass, c: null, pts: [[mid, spring], at(k, i), at(k + 1, i), at(k + 1, i)] });
  }
  if (!o.high) for (const b of o.bars) {
    if (b.vertical) { const u = o.u + o.w * b.at; rect("bar", B.bar, null, Math.max(x0, u - P.bar_w / 2), y0, Math.min(x1, u + P.bar_w / 2), spring); }
    else { const v = o.v + o.h * (1 - b.at); if (v - P.bar_w / 2 > y0 && v + P.bar_w / 2 < spring) rect("bar", B.bar, null, x0, v - P.bar_w / 2, x1, v + P.bar_w / 2); }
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
  if (!o.arched) out.push({ kind: "head", u: mid, v: o.v + o.h + c + P.head_h / 2, w: o.w + 2 * c + 0.06, h: P.head_h, d: P.head_out });
  out.push({ kind: "sill", u: mid, v: o.v - P.sill_h / 2, w: o.w + 2 * c + 0.04, h: P.sill_h, d: P.sill_out });
  return out;
}

//: A box on a wall into ``out``: its middle on the wall's face at (x, y, z), ``w`` along the wall (ux, uz),
//: ``h`` up it (both turned by ``turn`` in the wall's plane) and ``d`` out along (nx, nz). Its back, on
//: the wall, is not drawn. (Written straight into the arrays: a hotel has two thousand of them.)
function paintedBox(out, { x, y, z, ux, uz, nx, nz, w, h, d, turn, colour }) {
  const c = Math.cos(turn), s = Math.sin(turn), A = [ux * c, s, uz * c], B = [-ux * s, c, -uz * s], N = [nx, 0, nz];
  for (const [n, a, b, on, ha, hb, lo, hi] of [[N, A, B, d, w / 2, h / 2, 0, 0], [A, N, B, w / 2, d, h / 2, 1, 1], [A, N, B, -w / 2, d, h / 2, 1, -1], [B, A, N, h / 2, w / 2, d, 2, 1], [B, A, N, -h / 2, w / 2, d, 2, -1]]) {
    const side = lo === 0 ? 1 : hi, at = out.pos.length / 3, sa = lo === 1 ? [0, 1, 1, 0] : [-1, 1, 1, -1], sb = lo === 2 ? [0, 0, 1, 1] : [-1, -1, 1, 1];
    for (let k = 0; k < 4; k += 1) {
      out.pos.push(x + n[0] * on + a[0] * sa[k] * ha + b[0] * sb[k] * hb, y + n[1] * on + a[1] * sa[k] * ha + b[1] * sb[k] * hb, z + n[2] * on + a[2] * sa[k] * ha + b[2] * sb[k] * hb);
      out.nor.push(n[0] * side, n[1] * side, n[2] * side); out.uv.push(sa[k], sb[k]);
      if (colour) out.col.push(colour.r, colour.g, colour.b);
    }
    // Wound to face its normal.
    const cx = a[1] * b[2] - a[2] * b[1], cy = a[2] * b[0] - a[0] * b[2], cz = a[0] * b[1] - a[1] * b[0], right = (cx * n[0] + cy * n[1] + cz * n[2]) * side > 0;
    out.ix.push(...(right ? [at, at + 1, at + 2, at, at + 2, at + 3] : [at, at + 2, at + 1, at, at + 3, at + 2]));
  }
}

//: The sashes of a window nothing says the bars of: a meeting rail across a tall one, a post up the
//: middle of a wide one, and a small one a single light.
const sashBars = (w, h) => [...(h > w * 1.15 && h > 0.9 ? [{ vertical: false, at: 0.5 }] : []), ...(w > 1.45 ? [{ vertical: true, at: 0.5 }] : [])];

//: A shop's fronts, a photograph's windows and the laid out ones as walls to build on: a wall is a
//: point of it (x, y, z), the way along (ux, uz) and out (nx, nz), and its windows ({ u, v, w, h, bars,
//: arched, shop }) in metres from that point.
const windowGrades = { measured: "reviewed_inferred_visual_parameters", read: "image_on_prior_geometry", laid: "procedural_not_measured" };
function windowWallsBuilt(record) {
  if (record.walls) return record.walls;
  const { feature, id } = record, walls = record.walls = [], entry = footprintById.get(id), runs = paintedWallRuns(record.tris);
  record.skinned = record.tris.length > 0 && record.tris.every((t) => t.style < 0); record.styled = record.tris.some((t) => t.style >= 0); record.tris = null;
  if (!entry) return walls;
  const flat = [], own = (p) => p && String(p.osm_id) === id;
  for (const run of runs) {
    const L = Math.hypot(run.U[0], run.U[2]), ux = run.U[0] / L, uz = run.U[2] / L;
    // Out of the building: the side of the wall its footprint is not on, and the wall's own normal
    // where that does not say (a court, a part standing on another).
    let nx = -uz, nz = ux;
    if (run.n && run.n[0] * nx + run.n[2] * nz < 0) { nx = -nx; nz = -nz; }
    const us = run.tris.flat().map((t) => t[0] * L), mid = (Math.min(...us) + Math.max(...us)) / 2, mx = run.O[0] + ux * mid, mz = run.O[2] + uz * mid;
    const front = insideFootprint(entry, mx + nx * 0.25, mz + nz * 0.25), back = insideFootprint(entry, mx - nx * 0.25, mz - nz * 0.25);
    if (front && !back) { nx = -nx; nz = -nz; }
    flat.push({ run, x: run.O[0], y: run.O[1], z: run.O[2], ux, uz, nx, nz, u0: Math.min(...us), u1: Math.max(...us) });
  }
  // How far a point stands out from the wall of this building it is against (0 where none is near).
  const proud = (x, z, nx, nz) => {
    let best = null;
    for (const w of flat) {
      if (w.nx * nx + w.nz * nz < 0.995) continue;
      const off = (w.x - x) * nx + (w.z - z) * nz, u = (x - w.x) * w.ux + (z - w.z) * w.uz;
      if (Math.abs(off) < 0.35 && u > w.u0 - 0.3 && u < w.u1 + 0.3 && (best === null || off > best)) best = off;
    }
    return best;
  };
  const keep = (wall, list, laid) => list.filter((o) => {
    const x = wall.x + wall.ux * (o.u + o.w / 2), z = wall.z + wall.uz * (o.u + o.w / 2), y = wall.y + o.v;
    const next = [0.12, 0.5, 0.88].some((t) => { const b = buildingAt(wall.x + wall.ux * (o.u + o.w * t) + wall.nx * 0.3, wall.z + wall.uz * (o.u + o.w * t) + wall.nz * 0.3); return b && !own(b); });
    if (laid && next) return false;                                                             // against the next building
    if (y + o.h * 0.45 < terrainGroundAt(x + wall.nx * 0.3, z + wall.nz * 0.3)) return false;      // or mostly in the hill
    // Never over a door: the door is a made thing, standing in the wall (module 24).
    return !(entry.doors || []).some((d) => Math.abs((d.cx - x) * wall.nx + (d.cz - z) * wall.nz) < 0.5
      && Math.abs((d.cx - x) * wall.ux + (d.cz - z) * wall.uz) < (d.width + o.w) / 2 + 0.12 && y < entryFloorY(entry) + DOOR_HEIGHT_M + 0.35);
  });
  // Measured: the facade run's accepted fit of this front.
  const F = feature._photoWindows, read = [];
  if (F) {
    const long = F.list.reduce((m, o) => Math.max(m, o.u + o.w), 0) / 2, out = proud(F.x + F.tx * long, F.z + F.tz * long, F.nx, F.nz) ?? 0.05;
    const wall = { x: F.x + F.nx * out, y: F.lift, z: F.z + F.nz * out, ux: F.tx, uz: F.tz, nx: F.nx, nz: F.nz, grade: "measured" };
    wall.windows = F.list.map((o) => {
      const d = o.design || {}, bars = [...(d.vertical_bars || []).map((at) => ({ vertical: true, at })), ...(d.horizontal_bars || []).map((at) => ({ vertical: false, at }))];
      return { u: o.u, v: o.v, w: o.w, h: o.h, bars, arched: d.shape === "arched" && o.h > o.w * 0.75, frame: /^#[0-9a-f]{6}$/i.test(d.trim?.colour || "") ? d.trim.colour : null };
    });
    walls.push(wall);
  }
  // Read: the openings found in the photographs of one of its walls.
  if (!feature.exteriorEdit) for (const [edge, list] of Object.entries(HOME_OPENINGS.buildings[id]?.walls || {})) {
    const a = entry.local[Number(edge)], b = entry.local[Number(edge) + 1], L = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
    if (!(L > 0.2) || !list?.length) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; let nx = -uz, nz = ux;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (insideFootprint(entry, mx + nx * 0.2, mz + nz * 0.2)) { nx = -nx; nz = -nz; }
    if (F && F.nx * nx + F.nz * nz > 0.99 && Math.abs((mx - F.x) * nx + (mz - F.z) * nz) < 0.5) continue;   // (the fit has this wall)
    const out = proud(mx, mz, nx, nz); if (out === null) continue;
    const top = feature._hillLiftM ? feature._hillLiftM + record.height : record.height, wall = { x: a[0] + nx * out, y: entryFloorY(entry), z: a[1] + nz * out, ux, uz, nx, nz, grade: "read" };
    wall.windows = keep(wall, list.map(([u, v, w, h]) => ({ u, v, w, h, bars: sashBars(w, h), arched: false })).filter((o) => o.w > 0.25 && o.h > 0.25 && o.u >= 0.05 && o.u + o.w <= L - 0.05 && wall.y + o.v + o.h < top - 0.1), false);
    if (wall.windows.length) { walls.push(wall); read.push(wall); }
  }
  // A shop's own street floor, glazed round its door (module 11).
  const S = record.shop;
  if (S) {
    const q = wallPoint(S.wall, 0, 0), ux = Math.cos(S.wall.yaw), uz = -Math.sin(S.wall.yaw), { nx, nz } = S.wall;
    const doors = (entry.doors || []).filter((d) => Math.abs((d.cx - q.x) * nx + (d.cz - q.z) * nz) < 0.6).map((d) => { const u = (d.cx - q.x) * ux + (d.cz - q.z) * uz; return [u - d.width / 2, u + d.width / 2]; });
    const wall = { x: q.x + nx * S.out, y: S.lift, z: q.z + nz * S.out, ux, uz, nx, nz, grade: "laid", frame: S.frame };
    wall.windows = S.fronts.flatMap((f) => storefrontGlazing(f.trade, f.variant, f.from, f.width, S.height, S.standalone, doors));
    if (wall.windows.length) walls.push(wall);
  }
  // Laid out: everywhere else, where the wall's bays and storeys put them.
  for (const w of flat) {
    if (w.run.style < 0) continue;
    if (read.some((r) => r.nx * w.nx + r.nz * w.nz > 0.99 && Math.abs((r.x - w.x) * w.nx + (r.z - w.z) * w.nz) < 0.3)) continue;
    let list = paintedWindowsOn(w.run);
    if (S && S.wall.nx * w.nx + S.wall.nz * w.nz > 0.99 && Math.abs((S.wall.x - w.x) * w.nx + (S.wall.z - w.z) * w.nz) < 0.3) list = list.filter((o) => w.y + o.v > S.lift + S.top + 0.05);
    if (!list.length) continue;
    const wall = { x: w.x, y: w.y, z: w.z, ux: w.ux, uz: w.uz, nx: w.nx, nz: w.nz, grade: "laid" };
    wall.windows = keep(wall, list, true);
    for (const o of wall.windows) { if (!o.bars.length) o.bars = sashBars(o.w, o.h); if (w.y + o.v - entryFloorY(entry) > PAINTED_FRAMES.up_m) o.high = true; }
    if (wall.windows.length) walls.push(wall);
  }
  return walls;
}

//: The trim's colour of a wall's window, as the vertices carry it.
const trimColours = new Map();
function trimColour(of) {
  const key = of ?? BUILT_WINDOW.frame;
  if (!trimColours.has(key)) trimColours.set(key, new THREE.Color(key));
  return trimColours.get(key);
}
//: The trim and what is behind the glass (colours on the vertices), and the glass itself: the houses'
//: own (module 25), a centimetre proud of what is behind it -- offset, or far off the two would fight.
const builtTrimMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.8, envMapIntensity: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
const builtGlassMaterial = new THREE.MeshStandardMaterial({ color: WINDOW_GLASS.tint, transparent: true, opacity: WINDOW_GLASS.opacity, depthWrite: false, side: THREE.FrontSide,
  map: paneGlassTexture(), roughness: WINDOW_GLASS.roughness, metalness: 0.0, envMapIntensity: WINDOW_GLASS.envMapIntensity, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
if (typeof nightWindows === "function") nightWindows(builtGlassMaterial);
realGlass(builtGlassMaterial, { paneUv: true });

const builtWindowStats = { buildings: 0, windows: 0, measured: 0, read: 0, laid: 0, triangles: 0, draws: 0, ms: 0 };
const newWindowSink = () => ({ pos: [], nor: [], uv: [], col: [], ix: [], of: [] });
//: One window's flat faces into its cell's two sinks.
function buildWindowFaces(cell, wall, o) {
  const x = wall.x + wall.ux * o.u, z = wall.z + wall.uz * o.u, y = wall.y + o.v, trim = trimColour(o.frame || wall.frame), glassU = [o.u, o.u + o.w], glassV = [o.v, o.v + o.h];
  const own = random(Math.round(x * 10) * 1.7 + Math.round(z * 10) * 3.1 + Math.round(y * 10) * 7.3), pick = o.pick ?? own;
  if (o.high) o.down = own < 0.3;   // (high on a tower: one blind for all of a shape, down in some)
  // (Wound to face out, whichever way along the wall runs.)
  const right = wall.uz * wall.nx - wall.ux * wall.nz < 0;
  for (const q of builtWindowFaces(o, pick)) {
    const s = q.kind === "glass" ? cell.glass : cell.trim, at = s.pos.length / 3, colour = q.c === null ? trim : trimColour(q.c);
    for (const [u, v] of q.pts) {
      s.pos.push(wall.x + wall.ux * u + wall.nx * q.d, wall.y + v, wall.z + wall.uz * u + wall.nz * q.d); s.nor.push(wall.nx, 0, wall.nz);
      if (q.kind === "glass") s.uv.push((u - glassU[0]) / (glassU[1] - glassU[0]), (v - glassV[0]) / (glassV[1] - glassV[0])); else s.col.push(colour.r, colour.g, colour.b);
    }
    const flat = q.pts[2][0] === q.pts[3][0] && q.pts[2][1] === q.pts[3][1];
    s.ix.push(...(right ? [at, at + 1, at + 2] : [at, at + 2, at + 1])); if (!flat) s.ix.push(...(right ? [at, at + 2, at + 3] : [at, at + 3, at + 2]));
  }
}
const windowGeometry = (s) => {
  const g = new THREE.BufferGeometry(), n = s.pos.length / 3;
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(s.nor, 3));
  if (s.uv.length) g.setAttribute("uv", new THREE.Float32BufferAttribute(s.uv, 2));
  if (s.col.length) g.setAttribute("color", new THREE.Float32BufferAttribute(s.col, 3));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(s.ix) : new Uint16Array(s.ix), 1));
  g.computeBoundingSphere();
  return g;
};
const builtWindowGroup = new THREE.Group(); builtWindowGroup.name = "built-windows"; groups.mapped3d.add(builtWindowGroup);
builtWindowGroup.userData.stats = builtWindowStats;
//: Every record's windows, merged by cell and put up together; a few milliseconds at a time.
let builtWindowsUp = false;
function* buildAllWindows(want = null) {
  const cells = new Map(), t0 = performance.now(); let n = 0;
  for (const record of PAINTED_WALLS.values()) {
    const entry = footprintById.get(record.id);
    if (want && entry && !want((entry.minX + entry.maxX) / 2, (entry.minZ + entry.maxZ) / 2)) continue;
    const walls = windowWallsBuilt(record);
    if (++n % 8 === 0) yield;
    if (!walls.length || !entry) continue;
    dressWindows(record.id, walls.flatMap((w) => w.windows));   // (one design a window shape, all round the building)
    const C = BUILT_WINDOW.cell_m, key = `${Math.floor((entry.minX + entry.maxX) / 2 / C)}:${Math.floor((entry.minZ + entry.maxZ) / 2 / C)}`;
    if (!cells.has(key)) cells.set(key, { trim: newWindowSink(), glass: newWindowSink() });
    const cell = cells.get(key), from = [cell.trim.ix.length, cell.glass.ix.length];
    for (const wall of walls) for (const o of wall.windows) { buildWindowFaces(cell, wall, o); builtWindowStats.windows += 1; builtWindowStats[wall.grade] += 1; }
    builtWindowStats.buildings += 1;
    cell.trim.of.push([record.id, from[0], cell.trim.ix.length]); cell.glass.of.push([record.id, from[1], cell.glass.ix.length]);
  }
  yield;
  const meshes = [];
  for (const cell of cells.values()) for (const [kind, material, surface] of [["trim", builtTrimMaterial, "window_frame"], ["glass", builtGlassMaterial, "window"]]) {
    const s = cell[kind]; if (!s.ix.length) continue;
    const mesh = new THREE.Mesh(windowGeometry(s), material); mesh.receiveShadow = kind === "trim"; mesh.renderOrder = kind === "glass" ? 1 : 0;
    mesh.userData = { surface, grade: "measured_or_procedural_by_building" };
    // (Put out of sight with their building's walls: setBatchedHomeVisible.)
    const index = mesh.geometry.getIndex().array;
    for (const [id, start, end] of s.of) {
      if (end === start) continue;
      if (!BUILDING_VISUAL_RANGES.has(id)) BUILDING_VISUAL_RANGES.set(id, []);
      BUILDING_VISUAL_RANGES.get(id).push({ mesh, start, indices: index.slice(start, end) });
      if (BATCH_HIDDEN.has(id)) index.fill(index[start], start, end);
    }
    builtWindowStats.triangles += index.length / 3; builtWindowStats.draws += 1; meshes.push(mesh);
    yield;
  }
  for (const mesh of meshes) builtWindowGroup.add(mesh);
  builtWindowStats.ms = Math.round(performance.now() - t0); builtWindowsUp = true;
}
//: Up once the doors and the read openings are in (as the houses' far windows are), or a quarter of a
//: minute on without them.
let windowsUnderWay = null;
const windowsBuiltNow = (want) => { windowsUnderWay ||= buildAllWindows(want); while (!windowsUnderWay.next().done); };
(async () => {
  if (globalThis.__kerbsideWindowsHeld) return;   // (the export asks for those of its own tiles: build)
  const until = performance.now() + 15_000;
  while (!(INTERIORS_SETTLED && HOME_OPENINGS_SETTLED) && performance.now() < until) await new Promise((r) => setTimeout(r, 60));
  while (!builtWindowsUp) {
    windowsUnderWay ||= buildAllWindows();
    const slice = performance.now() + 6;
    do { if (windowsUnderWay.next().done) return; } while (performance.now() < slice);
    await new Promise((r) => setTimeout(r, 4));
  }
})();

const paintedFrameGroup = new THREE.Group(); paintedFrameGroup.name = "painted-window-frames"; root.add(paintedFrameGroup);
const paintedFrames = new Map();     // building id -> { mesh, windows } (mesh null: it has none)
//: What stands, on the group itself: each window of the world runs this code for itself, and a
//: figure on the page would be whichever ran last.
const paintedFrameStats = paintedFrameGroup.userData.stats = { buildings: 0, windows: 0, built: 0, near: 0, walls: 0, ticks: 0 };

//: A building's trim in the round into ``out``, every ``rest`` windows a yield; how many it has.
function* windowTrim(record, out, { windows = Infinity, up = Infinity, rest = 8 } = {}) {
  let n = 0;
  for (const wall of windowWallsBuilt(record)) for (const o of wall.windows) {
    if (n >= windows || o.v > up) continue;
    n += 1; if (n % rest === 0) yield;
    const colour = trimColour(o.frame || wall.frame);
    for (const b of paintedWindowParts(o)) paintedBox(out, { x: wall.x + wall.ux * b.u, y: wall.y + b.v, z: wall.z + wall.uz * b.u, ux: wall.ux, uz: wall.uz, nx: wall.nx, nz: wall.nz, w: b.w, h: b.h, d: b.d, turn: b.turn || 0, colour });
  }
  return n;
}
function windowTrimMesh(record, out) {
  const mesh = new THREE.Mesh(windowGeometry(out), builtTrimMaterial), grades = new Set(record.walls.map((w) => windowGrades[w.grade]));
  mesh.receiveShadow = true;
  mesh.userData = { surface: "window_frame", canonicalBuilding: record.id, grade: grades.size === 1 ? [...grades][0] : [...grades].join("+") };
  return mesh;
}
//: Built a few windows a frame (``slice_ms``), all of a building put up at once when it is done.
function* buildPaintedFrames(entry) {
  const id = String(entry.way.osm_id), record = PAINTED_WALLS.get(id), out = newWindowSink();
  yield;
  const windows = yield* windowTrim(record, out, { windows: PAINTED_FRAMES.windows, up: PAINTED_FRAMES.up_m });
  if (!out.ix.length) { paintedFrames.set(id, { mesh: null, windows: 0 }); return; }
  yield;
  const mesh = windowTrimMesh(record, out);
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
  if (!builtWindowsUp || ++paintedFrameTick % 6) return;
  const arriving = framesArrival(x, z);
  for (const [id] of [...paintedFrames]) {
    const e = footprintById.get(id);
    if (!e || entryDistance(e, x, z) > P.keep_m) dropPaintedFrames(id);
    else if (e.customWindowShell || BATCH_HIDDEN.has(id)) dropPaintedFrames(id);   // (no wall for them to be on)
  }
  const near = [];
  for (const e of framedFootprints(x, z, P.reach_m)) {
    const id = String(e.way.osm_id);
    if (paintedFrames.has(id) || HOME_RENDER.has(id) || e.customWindowShell || BATCH_HIDDEN.has(id) || !PAINTED_WALLS.get(id)?.walls?.length) continue;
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

//: For the Unreal export (tools/unreal/export_tiles.mjs) and checks from outside: every building's
//: windows, what says where they are, and their trim in the round, all of it at once.
window.kerbsideWallWindows = {
  stats: builtWindowStats,
  ready: () => builtWindowsUp,
  build: (want = null) => { if (!builtWindowsUp) windowsBuiltNow(want); return builtWindowStats; },
  //: One mesh a building of its frames, bars, casings, heads and sills, for each ``want(x, z)`` takes.
  *trim(want = () => true) {
    for (const record of PAINTED_WALLS.values()) {
      const e = footprintById.get(record.id);
      if (!e || !record.walls?.length || !want((e.minX + e.maxX) / 2, (e.minZ + e.maxZ) / 2)) continue;
      const out = newWindowSink(), going = windowTrim(record, out);
      while (!going.next().done);
      if (out.ix.length) yield windowTrimMesh(record, out);
    }
  },
  //: Every building and where its windows' places come from (docs/152).
  *sources() {
    for (const e of footprintById.values()) {
      const id = String(e.way.osm_id), way = e.way, record = PAINTED_WALLS.get(id), home = HOME_RENDER.get(id), fit = frontageFitFor(way);
      const row = { id, x: (e.minX + e.maxX) / 2, z: (e.minZ + e.maxZ) / 2, archetype: way.archetype, home: Boolean(home), fit: Boolean(fit), fit_windows: (fit?.openings || []).filter((o) => (o.role || o.kind) === "window").length,
        read: Boolean(HOME_OPENINGS.buildings[id]), plan: Boolean(typeof storeExteriorFor === "function" && storeExteriorFor(way)), wall_reading: MATERIAL_ASSIGNMENTS.assigned?.[id]?.basis || null };
      if (record) { row.one_storey_shop = Boolean(record.oneStorey); row.skin = Boolean(record.skinned && !record.oneStorey); row.shop_glazing = Boolean(record.shop); row.was_painted = Boolean(record.styled) && !record.oneStorey; for (const w of record.walls || []) { const k = w.grade === "read" ? "read_windows" : w.grade; row[k] = (row[k] || 0) + w.windows.length; } }
      if (home) { const layout = homeWindowLayout(e, home); for (const edge of layout?.edges || []) for (const o of edge.windows) { const k = o.grade === "image_on_prior_geometry" ? (o.id !== undefined || o.sourceOpeningId !== undefined || o.role !== undefined ? "measured" : "read_windows") : "laid"; row[k] = (row[k] || 0) + 1; } }
      yield row;
    }
  },
};
