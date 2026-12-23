// ---- planter boxes at house fronts, and the garages' surrounds and signs -------------------
//
// The owner, 2026-12-20: "integrate inferred planter boxes at building fronts where the space
// between the house front and property line edge is wide enough to fit a planter box probably
// around 1 sidewalk square but not so big a whole lawn could fit ... add little signs like no
// parking on some garages do not enter ... some small indents can be inferred for garages
// because most are built slightly into the building rather than flat to the wall."
//
// A planter stands where a house front is a little back from the footway: the paved strip the
// frontage passes measured (FRONT_PLANTER_STATIONS, module 16) between ``depth_m`` deep -- about
// a sidewalk square, room for a box and a step past it -- and no deeper, where a lawn would be.
// It runs along the wall in pieces, clear of every door (and the stoop in front of it) and every
// garage, in a material the house keeps -- timber in boards, or painted concrete (the owner,
// 2026-12-23: "can be wooden or painted concrete should have dirt in the pot plus of course the
// realistic plant flowers or bush") -- open on its earth, with bushes along the back and flowers
// in front. Where the house stands further back, a front garden: a bed of earth along the wall,
// edged in the same material, planted deeper. What is in them: docs/city/planter-kit.mjs
// (docs/165); the plants: docs/city/models/plants. All inferred: nothing records a planter.
//
// A garage's opening already stands GARAGE_RECESS_M into its wall (docs/108); its edges read as a
// cut only when something marks them, so each gets a head over it and jambs either side, standing
// a little proud of the wall. On some of them, beside the door, a sign: no parking, do not block
// the driveway, tow-away, do not enter, private.
const FRONT_PLANTERS = Object.freeze({
  depth_m: [0.62, 1.75], box_d: [0.36, 0.55], box_h: [0.4, 0.62], clear_door_m: 0.75, clear_garage_m: 0.45,
  piece_m: [1.0, 3.2], gap_m: 0.25, wall_gap_m: 0.03, share: 0.7,      // of the fronts with room, those that have them
  bed_m: 6, garden_m: 8.6,              // a bed's pieces are no longer than this; no garden where the wall is further back
  near_m: 38, cell_m: 40,               // the plants themselves near to, a tuft each beyond
  tuft: { boxwood: 0x4c6d33, lavender: 0x8a80a8, "hydrangea-blue": 0x7d92b0, "hydrangea-pink": 0xb98a94, fern: 0x55783c, gazania: 0x8a7f3a, empodium: 0x8f9a45, ursinia: 0x97803a, periwinkle: 0x8a6a62 },
});
const GARAGE_SURROUND = Object.freeze({ head_h: 0.14, jamb_w: 0.11, proud_m: 0.045, share: 0.85, colours: [0xeae5da, 0xd8d2c4, 0x3a3a38, 0x8a8a84] });
const GARAGE_SIGNS = Object.freeze({ share: 0.32, w: 0.3, h: 0.4, at_m: 1.55,
  kinds: ["NO PARKING", "DO NOT BLOCK DRIVEWAY", "TOW AWAY", "DO NOT ENTER", "PRIVATE", "DRIVEWAY IN USE 24 HRS"] });
var FRONT_PLANTERS_DONE = false, FRONT_PLANTER_STATS = null;

function planterHash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
//: One sign face each, in a strip of a picture: red on white, or the red disc of do not enter.
let GARAGE_SIGN_ATLAS = null;
function garageSignAtlas() {
  if (GARAGE_SIGN_ATLAS || typeof document === "undefined") return GARAGE_SIGN_ATLAS;
  const n = GARAGE_SIGNS.kinds.length, cw = 96, ch = 128;
  const canvas = document.createElement("canvas"); canvas.width = cw * n; canvas.height = ch;
  const g = canvas.getContext("2d");
  GARAGE_SIGNS.kinds.forEach((text, i) => {
    const x = i * cw;
    g.fillStyle = "#f4f2ec"; g.fillRect(x + 2, 2, cw - 4, ch - 4);
    g.strokeStyle = "#b0201c"; g.lineWidth = 4; g.strokeRect(x + 6, 6, cw - 12, ch - 12);
    if (text === "DO NOT ENTER") {
      g.fillStyle = "#c0221d"; g.beginPath(); g.arc(x + cw / 2, ch / 2 - 6, 34, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#fff"; g.fillRect(x + cw / 2 - 24, ch / 2 - 12, 48, 12);
      g.fillStyle = "#b0201c"; g.font = "bold 12px Arial, Helvetica, sans-serif"; g.textAlign = "center"; g.fillText("DO NOT ENTER", x + cw / 2, ch - 16);
      return;
    }
    g.fillStyle = "#b0201c"; g.textAlign = "center";
    const words = text.split(" "), lines = [];
    for (const w of words) { if (lines.length && (lines.at(-1) + " " + w).length <= 8) lines[lines.length - 1] += " " + w; else lines.push(w); }
    const size = lines.length > 3 ? 15 : 19;
    g.font = `bold ${size}px Arial, Helvetica, sans-serif`;
    lines.forEach((l, k) => g.fillText(l, x + cw / 2, ch / 2 - (lines.length - 1) * size * 0.6 + k * size * 1.2 + size * 0.35));
  });
  const t = new THREE.CanvasTexture(canvas);
  if ("colorSpace" in t) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return (GARAGE_SIGN_ATLAS = t);
}

//: A box in the wall's frame (along u, out v from the wall's face toward the street, up y),
//: coloured, as a piece for mergeParts.
function frontBox(x, z, ux, uz, nx, nz, u, v, y, w, d, h, colour) {
  const g = new THREE.BoxGeometry(w, h, d);
  // (A right-handed frame: across is along x up, whichever way the wall's normal was given.)
  const ax = new THREE.Vector3(ux, 0, uz), up = new THREE.Vector3(0, 1, 0);
  const m = new THREE.Matrix4().makeBasis(ax, up, ax.clone().cross(up));
  m.setPosition(x + ux * u + nx * v, y + h / 2, z + uz * u + nz * v);
  g.applyMatrix4(m);
  const c = new THREE.Color(colour), n = g.getAttribute("position").count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

//: The grain of timber and the pores of cast concrete: a small grey picture each, a metre to a side.
const PLANTER_GRAIN = {};
function planterGrain(of) {
  if (of in PLANTER_GRAIN) return PLANTER_GRAIN[of];
  if (typeof document === "undefined") return (PLANTER_GRAIN[of] = null);
  // (Mixed well: a plain hash of "c1x" and "c1y" put every pore along one slant.)
  const speck = (t) => { let v = Math.imul((planterHash(t) * 4294967296) >>> 0, 0x2c1b3c6d); v ^= v >>> 15; v = Math.imul(v, 0x297a2d39); return ((v ^ (v >>> 15)) >>> 0) / 4294967296; };
  const n = 256, canvas = document.createElement("canvas"); canvas.width = canvas.height = n;
  const g = canvas.getContext("2d");
  g.fillStyle = "#f2f2f2"; g.fillRect(0, 0, n, n);
  if (of === "wood") {
    for (let i = 0; i < 150; i += 1) {
      const y = speck(`w${i}y`) * n, k = Math.round(120 + 100 * speck(`w${i}c`)), sway = 3 * speck(`w${i}s`), x0 = speck(`w${i}x`) * n;
      g.strokeStyle = `rgba(${k},${k},${k},0.4)`; g.lineWidth = 0.6 + 1.4 * speck(`w${i}w`); g.beginPath();
      for (const shift of [-n, 0]) { g.moveTo(x0 + shift, y); g.bezierCurveTo(x0 + shift + n * 0.3, y + sway, x0 + shift + n * 0.6, y - sway, x0 + shift + n * (0.5 + 0.5 * speck(`w${i}l`)), y); }
      g.stroke();
    }
  } else for (let i = 0; i < 900; i += 1) {
    const k = Math.round(speck(`c${i}c`) < 0.5 ? 150 + 60 * speck(`c${i}k`) : 255), r = 0.4 + 2.2 * speck(`c${i}r`) ** 3;
    g.fillStyle = `rgba(${k},${k},${k},0.45)`; g.beginPath(); g.arc(speck(`c${i}x`) * n, speck(`c${i}y`) * n, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if ("colorSpace" in t) t.colorSpace = THREE.SRGBColorSpace;
  return (PLANTER_GRAIN[of] = t);
}
//: The boxes' and beds' parts gathered a cell of 80 m at a time, by what they are made of: timber,
//: concrete and earth (in its own mesh, drawn only near to).
function plantingSink() {
  const cells = new Map(), colour = new THREE.Color();
  const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]];     // (never the underside)
  return {
    //: ``part`` with its middle at [x, z] and its foot ``y`` + part.y, squared to the wall ``f``.
    box(part, [x, z], y, f, solid) {
      const key = `${Math.floor(x / 80)}:${Math.floor(z / 80)}|${part.of}|${solid ? 1 : 0}`;
      if (!cells.has(key)) cells.set(key, { p: [], n: [], uv: [], c: [], i: [] });
      const k = cells.get(key), t = part.turn || 0, ct = Math.cos(t), st = Math.sin(t);
      // Along the wall and out of it, turned about the vertical by the part's own turn.
      const ax = f.ux * ct - f.dx * st, az = f.uz * ct - f.dz * st, bx = -f.dx * ct - f.ux * st, bz = -f.dz * ct - f.uz * st;
      const long = part.w >= part.d && part.w >= part.h ? 0 : part.d >= part.h ? 2 : 1;
      colour.setHex(part.colour);
      const size = [part.w, part.h, part.d], slip = planterHash(`${x.toFixed(2)}:${z.toFixed(2)}:${part.y}`);
      for (const [fx, fy, fz] of FACES) {
        const axis = fx ? 0 : fy ? 1 : 2, s1 = (axis + 1) % 3, s2 = (axis + 2) % 3, base = k.p.length / 3, sign = fx || fy || fz;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const q = [0, 0, 0]; q[axis] = sign; q[s1] = a; q[s2] = b;
          // (A lump of earth narrows to its top.)
          const taper = part.turn !== undefined && q[1] > 0 ? 0.55 : 1, lu = q[0] * size[0] / 2 * taper, lv = q[2] * size[2] / 2 * taper;
          k.p.push(x + ax * lu + bx * lv, y + part.y + (q[1] + 1) / 2 * size[1], z + az * lu + bz * lv);
          k.n.push(ax * fx + bx * fz, fy, az * fx + bz * fz);
          const run = [q[0] * size[0] / 2, q[1] * size[1] / 2, q[2] * size[2] / 2], other = [s1, s2].find((m) => m !== long);
          k.uv.push((s1 === long || s2 === long ? run[long] : run[s1]) + slip, run[other] + slip * 7);
          k.c.push(colour.r, colour.g, colour.b);
        }
        // Faces out whichever way the wall's frame is handed: wound by where its corners came out.
        const P3 = (m) => k.p.slice((base + m) * 3, (base + m) * 3 + 3), [A, B, C] = [P3(0), P3(1), P3(2)], e = B.map((v, m) => v - A[m]), h = C.map((v, m) => v - A[m]), nn = k.n.slice(base * 3, base * 3 + 3);
        const facing = (e[1] * h[2] - e[2] * h[1]) * nn[0] + (e[2] * h[0] - e[0] * h[2]) * nn[1] + (e[0] * h[1] - e[1] * h[0]) * nn[2];
        if (facing > 0) k.i.push(base, base + 1, base + 2, base, base + 2, base + 3); else k.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    },
    meshes() {
      const materials = {}, out = [];
      for (const [key, k] of cells) {
        const [, of, solid] = key.split("|"), g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(k.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(k.n, 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute(k.uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(k.c, 3)); g.setIndex(k.i);
        materials[of] ||= new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: of === "wood" ? 0.8 : of === "soil" ? 1 : 0.88, map: of === "soil" ? null : planterGrain(of) });
        const mesh = new THREE.Mesh(g, materials[of]);
        mesh.receiveShadow = true; mesh.castShadow = of !== "soil";
        mesh.userData = { surface: of === "soil" ? "planter_soil" : "planter", liftedOntoGround: true, grade: "inferred_not_measured", ...(solid === "1" && of !== "soil" ? {} : { noSolid: true }) };
        out.push(mesh);
      }
      return out;
    },
  };
}

//: Built once the doors and garages are known (pumped from the frame loop, module 24).
function pumpFrontPlanters() {
  if (FRONT_PLANTERS_DONE || typeof HOME_OPENINGS_SETTLED === "undefined" || !HOME_OPENINGS_SETTLED || !INTERIORS_SETTLED) return;
  FRONT_PLANTERS_DONE = true;
  try { buildFrontPlanters(); } catch (error) { console.warn("kerbside: no planters", error); }
}
function buildFrontPlanters() {
  const P = FRONT_PLANTERS, stats = FRONT_PLANTER_STATS = { stations: FRONT_PLANTER_STATIONS.length, fronts: 0, planters: 0, metres: 0, plants: 0, garages: 0, signs: 0, at: [], garagesAt: [] };
  // The stations of each house front, measured to its wall exactly.
  const fronts = new Map();
  for (const s of FRONT_PLANTER_STATIONS.splice(0)) {
    const [x0, z0] = s.point(s.from), [x1, z1] = s.point(s.from + 1);
    const nx = x1 - x0, nz = z1 - z0, nl = Math.hypot(nx, nz) || 1;
    const dx = nx / nl, dz = nz / nl;
    const way = buildingAt(...s.point(s.to + 0.12));
    if (!way) continue;
    const id = String(way.osm_id);
    if (!HOME_RENDER.has(id)) continue;
    const wall = typeof rayFootprintDistance === "function" ? rayFootprintDistance(x0, z0, dx, dz, P.garden_m + 0.6) : s.to - s.from;
    const depth = Number.isFinite(wall) ? wall : s.to - s.from;
    if (!(depth >= P.depth_m[0] && depth <= P.garden_m)) continue;
    const key = `${id}|${Math.round(Math.atan2(dz, dx) * 8)}`;
    if (!fronts.has(key)) fronts.set(key, { id, dx, dz, ux: -dz, uz: dx, list: [] });
    fronts.get(key).list.push({ x: x0 + dx * depth, z: z0 + dz * depth, top: s.top, depth });
  }
  const parts = [], K = planterKit, kit = K ? plantingSink() : null, plants = new Map();
  for (const f of K ? fronts.values() : []) {
    const entry = footprintById.get(f.id);
    if (!entry) continue;
    const ox = f.list[0].x, oz = f.list[0].z;
    const along = (x, z) => (x - ox) * f.ux + (z - oz) * f.uz;
    // What a planter keeps clear of, along this wall: doors (and their stoops), garages.
    const keepOut = [];
    for (const d of entry.doors || []) {
      const off = Math.abs((d.cx - ox) * f.dx + (d.cz - oz) * f.dz);
      if (off > 2.2) continue;
      const half = (d.frontStair ? Math.max(d.width + 0.4, d.frontStair.width || 0) : d.width) / 2 + P.clear_door_m;
      keepOut.push([along(d.cx, d.cz) - half, along(d.cx, d.cz) + half]);
    }
    for (const g of entry.way.garages || []) {
      const fr = typeof garageFrameFor === "function" ? garageFrameFor(g) : null;
      if (!fr) continue;
      const gx = fr.cx, gz = -fr.cy;
      if (Math.abs((gx - ox) * f.dx + (gz - oz) * f.dz) > 2.2) continue;
      keepOut.push([along(gx, gz) - fr.width / 2 - P.clear_garage_m, along(gx, gz) + fr.width / 2 + P.clear_garage_m]);
    }
    const stations = f.list.map((p) => ({ ...p, u: along(p.x, p.z) }));
    const kind = K.kindOf(f.id), planting = K.plantingOf(f.id);
    const boxH = P.box_h[0] + (P.box_h[1] - P.box_h[0]) * planterHash(`${f.id}:h`);
    let any = false;
    //: One box or bed laid at ``mid`` along the wall, its middle ``out`` from it.
    const lay = (run, mid, out, made, stood, solid) => {
      // On the paving at its middle: the nearest station's level, as the ground was lifted.
      const near = run.list.reduce((best, p) => (Math.abs(p.u - mid) < Math.abs(best.u - mid) ? p : best), run.list[0]);
      const at = (u, v) => [ox + f.ux * (mid + u) - f.dx * (out + v), oz + f.uz * (mid + u) - f.dz * (out + v)], [wx, wz] = at(0, 0), y = near.top + groundLiftAt(wx, wz);
      for (const part of made) kit.box(part, at(part.u, part.v), y, f, solid);
      for (const p of stood) {
        const [x, z] = at(p.u, p.v), key = `${p.plant}|${p.part}`;
        if (!plants.has(key)) plants.set(key, []);
        plants.get(key).push({ x, y: y + p.y, z, yaw: p.yaw, scale: p.scale, h: K.PLANTS[p.plant][p.part][0] * p.scale, w: K.PLANTS[p.plant][p.part][1] * p.scale });
      }
      stats.plants += stood.length; any = true;
      if (stats.at.length < 400) stats.at.push([+wx.toFixed(2), +(y).toFixed(2), +wz.toFixed(2), +f.dx.toFixed(3), +f.dz.toFixed(3)]);
    };
    const shallow = stations.filter((p) => p.depth <= P.depth_m[1]), deep = stations.filter((p) => p.depth > P.depth_m[1]);
    if (planterHash(`${f.id}:planters`) <= P.share) for (const run of K.runsClear(shallow, keepOut, FRONTAGE_STEP_M, P.piece_m[0])) {
      const d = Math.min(P.box_d[1], Math.max(P.box_d[0], run.depth - 0.3)), long = run.u1 - run.u0;
      const pieces = Math.max(1, Math.ceil(long / P.piece_m[1])), w = (long - P.gap_m * (pieces - 1)) / pieces;
      for (let k = 0; k < pieces; k += 1) {
        const seed = `${f.id}:${run.u0.toFixed(1)}:${k}`;
        lay(run, run.u0 + k * (w + P.gap_m) + w / 2, P.wall_gap_m + d / 2, K.planterBox({ w, d, h: boxH, kind, seed }), K.planted({ w: w - 0.16, d: d - 0.1, y: boxH - K.BOX.soil_down_m, seed, planting }), true);
        stats.planters += 1; stats.metres += w;
      }
    }
    if (planterHash(`${f.id}:garden`) <= K.BED.share) for (const run of K.runsClear(deep, keepOut, FRONTAGE_STEP_M, 1.2)) {
      const long = run.u1 - run.u0, pieces = Math.max(1, Math.ceil(long / P.bed_m)), w = long / pieces;
      for (let k = 0; k < pieces; k += 1) {
        const bed = K.gardenBed({ w, depth: run.depth, seed: `${f.id}:${run.u0.toFixed(1)}:${k}`, kind, planting });
        if (!bed) continue;
        lay(run, run.u0 + (k + 0.5) * w, 0.02, bed.parts, bed.plants, false);
        stats.gardens = (stats.gardens || 0) + 1; stats.garden_m2 = (stats.garden_m2 || 0) + w * bed.d;
      }
    }
    if (any) stats.fronts += 1;
  }
  // The garages: a head and jambs round each opening, proud of the wall; signs beside some.
  const signs = [];
  for (const id of HOME_RENDER.keys()) {
    const entry = footprintById.get(id);
    for (const g of entry?.way?.garages || []) {
      const fr = typeof garageFrameFor === "function" ? garageFrameFor(g) : null;
      if (!fr || !(fr.width > 1.5)) continue;
      const S = GARAGE_SURROUND, cx = fr.cx, cz = -fr.cy, onx = fr.nx, onz = -fr.ny;
      // (Out of the house: the frame's normal, as garagePanel takes it.)
      const ux = -onz, uz = onx, y0 = fr.base, top = fr.base + fr.height;
      stats.garages += 1;
      if (stats.garagesAt.length < 400) stats.garagesAt.push([+cx.toFixed(2), +(y0 + 1.2).toFixed(2), +cz.toFixed(2), +onx.toFixed(3), +onz.toFixed(3)]);
      if (planterHash(`${id}:${g.t}:surround`) < S.share) {
        const c = S.colours[Math.floor(planterHash(`${id}:surround`) * S.colours.length) % S.colours.length];
        parts.push(frontBox(cx, cz, ux, uz, onx, onz, 0, S.proud_m / 2, top, fr.width + 2 * S.jamb_w, S.proud_m, S.head_h, c));
        // A drip over the head: the little overhang.
        parts.push(frontBox(cx, cz, ux, uz, onx, onz, 0, S.proud_m + 0.02, top + S.head_h - 0.03, fr.width + 2 * S.jamb_w + 0.06, 0.05, 0.03, c));
        for (const side of [-1, 1]) parts.push(frontBox(cx, cz, ux, uz, onx, onz, side * (fr.width / 2 + S.jamb_w / 2), S.proud_m / 2, y0, S.jamb_w, S.proud_m, fr.height, c));
      }
      if (planterHash(`${id}:${g.t}:sign`) < GARAGE_SIGNS.share) {
        const k = Math.floor(planterHash(`${id}:${g.t}:which`) * GARAGE_SIGNS.kinds.length) % GARAGE_SIGNS.kinds.length;
        const side = planterHash(`${id}:side`) < 0.5 ? -1 : 1;
        // On the wall beside the door, or where that is too near a corner, on the door itself.
        const onDoor = planterHash(`${id}:${g.t}:door`) < 0.35;
        const u = onDoor ? side * fr.width * 0.22 : side * (fr.width / 2 + GARAGE_SURROUND.jamb_w + 0.08 + GARAGE_SIGNS.w / 2);
        // (Clear of the door's raised panels, 12 mm proud: at their own depth it was drawn through them.)
        const v = onDoor ? -GARAGE_RECESS_M + 0.022 : 0.012;
        signs.push({ x: cx + ux * u + onx * v, y: y0 + Math.min(GARAGE_SIGNS.at_m, fr.height - 0.4), z: cz + uz * u + onz * v, yaw: Math.atan2(onx, onz), k });
        stats.signs += 1;
      }
    }
  }
  const groupFor = typeof groups !== "undefined" ? groups.furniture : null;
  if (!groupFor) return;
  const merged = parts.length ? mergeParts(parts) : null;
  for (const g of parts) g.dispose();
  if (merged) {
    const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 }));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = { surface: "garage_surround", liftedOntoGround: true, grade: "inferred_not_measured" };
    groupFor.add(mesh);
  }
  for (const mesh of kit ? kit.meshes() : []) groupFor.add(mesh);
  // The plants, a variant at a time; beyond near_m each is a tuft of its own colour (not in the
  // Unreal tiles, where a plant is its own at any distance: ``street:`` and detailFrom).
  const tufts = new Map();
  for (const [key, spots] of plants) {
    const [plant, part] = key.split("|");
    placeStreetModels(`plants/${plant}`, spots, { group: groupFor, surface: "planter_plants", castShadow: true, part: `v${part}`, cell: P.cell_m, extra: { noSolid: true, detailTo: P.near_m, plant } });
    for (const s of spots) { const c = `${Math.floor(s.x / 80)}:${Math.floor(s.z / 80)}`; if (!tufts.has(c)) tufts.set(c, []); tufts.get(c).push([s, P.tuft[plant] || 0x55703c]); }
  }
  const tuft = tufts.size ? new THREE.IcosahedronGeometry(0.5, 0) : null, tuftMaterial = tuft ? new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, flatShading: true }) : null;
  for (const list of tufts.values()) {
    const mesh = new THREE.InstancedMesh(tuft, tuftMaterial, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    list.forEach(([s, colour], i) => {
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y + s.h * 0.48, s.z), q.setFromAxisAngle(up, s.yaw), new THREE.Vector3(s.w * 0.9, s.h * 0.95, s.w * 0.9)));
      mesh.setColorAt(i, c.setHex(colour).multiplyScalar(0.82));
    });
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.userData = { surface: "planter_plants", model: "street:planter-tuft", liftedOntoGround: true, noSolid: true, detailFrom: P.near_m };
    groupFor.add(mesh);
  }
  const atlas = signs.length ? garageSignAtlas() : null;
  if (atlas) {
    const n = GARAGE_SIGNS.kinds.length, pos = [], uv = [], idx = [];
    for (const s of signs) {
      const ux = Math.cos(s.yaw), uz = -Math.sin(s.yaw), hw = GARAGE_SIGNS.w / 2, hh = GARAGE_SIGNS.h / 2, b = pos.length / 3;
      for (const [cu, cv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(s.x + ux * hw * cu, s.y + hh * cv, s.z + uz * hw * cu);
        uv.push((s.k + (cu + 1) / 2) / n, (cv + 1) / 2);
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    mesh.userData = { surface: "garage_sign", liftedOntoGround: true, noSolid: true };
    groupFor.add(mesh);
  }
  try { cullForced = true; } catch { /* the cull indexes them when it is defined */ }
}
window.kerbsideFrontPlanters = () => FRONT_PLANTER_STATS;
