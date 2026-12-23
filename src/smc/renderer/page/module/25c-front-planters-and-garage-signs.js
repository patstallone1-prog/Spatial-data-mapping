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
// garage, in a material the house keeps: board-formed concrete, painted timber, cedar, weathering
// steel or brick, capped, its soil a little under the rim and planted with shrubs, some in
// flower. All inferred: nothing records a planter.
//
// A garage's opening already stands GARAGE_RECESS_M into its wall (docs/108); its edges read as a
// cut only when something marks them, so each gets a head over it and jambs either side, standing
// a little proud of the wall. On some of them, beside the door, a sign: no parking, do not block
// the driveway, tow-away, do not enter, private.
const FRONT_PLANTERS = Object.freeze({
  depth_m: [0.62, 1.75], box_d: [0.36, 0.55], box_h: [0.4, 0.62], clear_door_m: 0.75, clear_garage_m: 0.45,
  piece_m: [1.0, 3.2], gap_m: 0.25, wall_gap_m: 0.03, rim_m: 0.035, soil_down_m: 0.05,
  // A house's planters: concrete, three paints, cedar, corten, brick.
  kinds: [["concrete", 0xa9a59c], ["paint", 0x3f4a3a], ["paint", 0x34373a], ["paint", 0xe4dfd3], ["cedar", 0x8b5a3c], ["corten", 0x7a4a2e], ["brick", 0x8a4b3a]],
  share: 0.7,      // of the fronts with room, those that have them
  leaf: [0x4f6b3a, 0x5c7a3f, 0x3e5a35, 0x6c8a4a, 0x587048], bloom: [0xd96a8a, 0xf2efe6, 0xe8c44a, 0x9a6bc7, 0xe0853f],
  detail_m: 130, plants_m: 70,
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
    const wall = typeof rayFootprintDistance === "function" ? rayFootprintDistance(x0, z0, dx, dz, 3) : s.to - s.from;
    const depth = Number.isFinite(wall) ? wall : s.to - s.from;
    if (!(depth >= P.depth_m[0] && depth <= P.depth_m[1])) continue;
    const key = `${id}|${Math.round(Math.atan2(dz, dx) * 8)}`;
    if (!fronts.has(key)) fronts.set(key, { id, dx, dz, ux: -dz, uz: dx, list: [] });
    fronts.get(key).list.push({ x: x0 + dx * depth, z: z0 + dz * depth, top: s.top, depth });
  }
  const parts = [], shrubs = [], blooms = [];
  for (const f of fronts.values()) {
    if (planterHash(`${f.id}:planters`) > P.share) continue;
    const entry = footprintById.get(f.id);
    if (!entry) continue;
    stats.fronts += 1;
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
    const clear = (u) => !keepOut.some(([a, b]) => u >= a && u <= b);
    const pts = f.list.map((p) => ({ ...p, u: along(p.x, p.z) })).filter((p) => clear(p.u)).sort((a, b) => a.u - b.u);
    // Runs of stations a step or so apart.
    const runs = [];
    for (const p of pts) {
      const run = runs.at(-1);
      if (run && p.u - run.at(-1).u <= FRONTAGE_STEP_M * 1.6) run.push(p); else runs.push([p]);
    }
    const h = planterHash(`${f.id}:kind`), [kind, colour] = P.kinds[Math.floor(h * P.kinds.length) % P.kinds.length];
    const boxH = P.box_h[0] + (P.box_h[1] - P.box_h[0]) * planterHash(`${f.id}:h`);
    for (const run of runs) {
      let u0 = run[0].u - FRONTAGE_STEP_M * 0.45, u1 = run.at(-1).u + FRONTAGE_STEP_M * 0.45;
      // (Trimmed back to clear what it was kept from.)
      for (const [a, b] of keepOut) { if (a < u1 && b > u1) u1 = a; if (a < u0 && b > u0) u0 = b; }
      if (u1 - u0 < P.piece_m[0]) continue;
      const depth = Math.min(...run.map((p) => p.depth));
      const boxD = Math.min(P.box_d[1], Math.max(P.box_d[0], depth - 0.3));
      const pieces = Math.max(1, Math.ceil((u1 - u0) / P.piece_m[1]));
      const each = (u1 - u0 - P.gap_m * (pieces - 1)) / pieces;
      for (let k = 0; k < pieces; k += 1) {
        const a = u0 + k * (each + P.gap_m), mid = a + each / 2;
        // On the paving at its middle: the nearest station's level, as the ground was lifted.
        const near = run.reduce((best, p) => (Math.abs(p.u - mid) < Math.abs(best.u - mid) ? p : best), run[0]);
        const wx = ox + f.ux * mid, wz = oz + f.uz * mid;
        const y = near.top + groundLiftAt(wx, wz);
        const v = -(P.wall_gap_m + boxD / 2);   // (out from the wall: the station's direction runs into it)
        const bx = ox, bz = oz, ux = f.ux, uz = f.uz, nx = f.dx, nz = f.dz;
        parts.push(frontBox(bx, bz, ux, uz, nx, nz, mid, v, y, each, boxD, boxH, colour));
        // The cap: a rim proud all round on timber, concrete and brick; a steel box has none.
        if (kind !== "corten") {
          const cap = new THREE.Color(colour).multiplyScalar(kind === "brick" ? 0.82 : 1.08).getHex();
          parts.push(frontBox(bx, bz, ux, uz, nx, nz, mid, v, y + boxH, each + 2 * P.rim_m, boxD + 2 * P.rim_m, 0.035, kind === "brick" ? 0x9a948a : cap));
        }
        parts.push(frontBox(bx, bz, ux, uz, nx, nz, mid, v, y + boxH - P.soil_down_m - 0.02, each - 0.06, boxD - 0.06, 0.02, 0x3b2c20));
        // Planted: shrubs along it, a few in flower.
        const count = Math.max(2, Math.round(each * 2.4)), soil = y + boxH - P.soil_down_m;
        for (let i = 0; i < count; i += 1) {
          const r = planterHash(`${f.id}:${k}:${i}:${run[0].u.toFixed(1)}`);
          const uu = a + (i + 0.5) / count * each + (r - 0.5) * 0.2;
          const vv = v + (planterHash(`${r}`) - 0.5) * boxD * 0.35;
          const size = 0.16 + 0.16 * planterHash(`${r}s`);
          shrubs.push([bx + ux * uu + nx * vv, soil + size * 0.55, bz + uz * uu + nz * vv, size, P.leaf[Math.floor(r * 97) % P.leaf.length]]);
          if (planterHash(`${f.id}bloom`) < 0.55 && planterHash(`${r}b`) < 0.6) {
            const c = P.bloom[Math.floor(planterHash(`${f.id}bc`) * P.bloom.length) % P.bloom.length];
            for (let j = 0; j < 3; j += 1) {
              const q = planterHash(`${r}:${j}`);
              blooms.push([bx + ux * (uu + (q - 0.5) * size) + nx * vv, soil + size * (0.9 + 0.2 * q), bz + uz * (uu + (q - 0.5) * size) + nz * vv, 0.035, c]);
            }
          }
        }
        stats.planters += 1; stats.metres += each;
        if (stats.at.length < 400) stats.at.push([+wx.toFixed(2), +(y).toFixed(2), +wz.toFixed(2), +nx.toFixed(3), +nz.toFixed(3)]);
      }
    }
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
    mesh.userData = { surface: "planter", liftedOntoGround: true, grade: "inferred_not_measured" };
    groupFor.add(mesh);
  }
  for (const [list, surface, detail] of [[shrubs, "planter_plants", 1], [blooms, "planter_plants", 0]]) {
    if (!list.length) continue;
    const geometry = new THREE.IcosahedronGeometry(1, detail);
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, flatShading: true }), list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    list.forEach(([x, y, z, s, col], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (x * 7.3 + z * 3.1) % 6.28);
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s * 0.8, s));
      mesh.setMatrixAt(i, m); mesh.setColorAt(i, c.setHex(col).offsetHSL(0, 0, ((i * 0.618) % 1 - 0.5) * 0.08));
    });
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.userData = { surface, liftedOntoGround: true, noSolid: true };
    groupFor.add(mesh);
    stats.plants += list.length;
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
