// ---- the electrical network: poles, towers, masts and the wires between them ----
//
// Poles, transmission towers and power lines come from OpenStreetMap; so do the cell and
// broadcast masts. Only an explicitly mapped overhead line supplies connectivity.
// Nearby poles (including photograph detections) are NOT evidence of a span: court lights
// and park poles otherwise acquire imaginary conductors across playing surfaces.
//
// A conductor hangs as a catenary, y = a cosh(x / a), where a is its horizontal tension over
// its weight per metre. One realistic starting point sets it: a forty-metre distribution span
// sags about a metre (2.5 per cent), which is a = 40^2 / (8 x 1.0) = 200 m. Holding the tension
// fixed, the sag then grows with the square of the span -- 0.4 m over 25 m, 2.3 m over 60 m --
// which is how a real line hangs, and spans between points at different heights are solved
// as the true asymmetric catenary through both.
const WIRE_CATENARY_A_M = 200;
const WIRE_SAMPLES = 14;
const POLE_DEFAULT_M = 10.5;
//: A small cell's own pole: a street light's height.
const SMALL_CELL_POLE_M = 8.5;
const TOWER_DEFAULT_M = 32;
//: A mapped line turning more than this at a point turns on a pole there.
const POWER_BEND_DEG = 15;
const MAST_DEFAULT_M = 30;
//: A pole's steel (docs/107): the near photograph of painted and galvanised metal -- its scuffs,
//: seams and the paint's unevenness, and a normal map for the light -- laid from the world on
//: whichever of the three planes each face lies nearest (module 02 NEAR_SURFACE "metal"), so a
//: round pole needs no UVs and every pole in the city shares the one picture.
function poleMetal(material) {
  if (material) material.userData = { ...material.userData, nearSurface: "metal" };
  return material;
}
//: The concrete a street pole stands in: a round footing a hand's height proud of the pavement,
//: the walk's own concrete (NEAR_SURFACE "concrete"). One material for every footing.
const POLE_FOOTING = { height_m: 0.12, wider: 1.9, least_r_m: 0.2 };
let poleFootingMaterial = null;
function poleFootings(list, surface, source) {
  if (!list.length) return null;
  poleFootingMaterial ||= (() => { const m = new THREE.MeshStandardMaterial({ color: 0xa9a59b, roughness: 0.95, metalness: 0 }); m.userData.nearSurface = "concrete"; return m; })();
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1.06, 1, 14), poleFootingMaterial, list.length), dummy = new THREE.Object3D();
  list.forEach((f, i) => {
    const r = Math.max(POLE_FOOTING.least_r_m, f.r * POLE_FOOTING.wider);
    dummy.position.set(f.x, f.y + POLE_FOOTING.height_m / 2, f.z); dummy.scale.set(r, POLE_FOOTING.height_m, r); dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  // (The foot of the pole it holds: the same thing in the catalogue, not a thing of its own.)
  mesh.userData = { surface, source, liftedOntoGround: true };
  return mesh;
}
function ringCentroid(ring) {
  let sx = 0, sy = 0;
  const n = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.length - 1 : ring.length;
  for (let i = 0; i < n; i += 1) { sx += ring[i][0]; sy += ring[i][1]; }
  return [sx / Math.max(1, n), sy / Math.max(1, n)];
}
//: Where a floodlight mapped at (x, z) stands, and what it is aimed at: outside any court pad it
//: is on, just past the nearest edge; aimed at the nearest pad's middle within thirty metres.
function courtLightSpot(x, z, pads = COURT_PADS) {
  let spot = { x, z }, aim = null, best = 30;
  for (const pad of pads) {
    if (pointInRing(x, z, pad.local)) {
      let q = null, d = Infinity, normal = null;
      for (let i = 0; i + 1 < pad.local.length; i += 1) {
        const [ax, az] = pad.local[i], [bx, bz] = pad.local[i + 1];
        const L2 = (bx - ax) ** 2 + (bz - az) ** 2;
        if (!L2) continue;
        const s = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2));
        const px = ax + (bx - ax) * s, pz = az + (bz - az) * s, dd = Math.hypot(x - px, z - pz);
        if (dd < d) { d = dd; q = [px, pz]; const L = Math.sqrt(L2); normal = [(bz - az) / L, -(bx - ax) / L]; }
      }
      if (q) {
        let out = [q[0] + normal[0] * COURT_LIGHT_OUT_M, q[1] + normal[1] * COURT_LIGHT_OUT_M];
        if (pointInRing(out[0], out[1], pad.local)) out = [q[0] - normal[0] * COURT_LIGHT_OUT_M, q[1] - normal[1] * COURT_LIGHT_OUT_M];
        spot = { x: out[0], z: out[1] };
      }
      return { ...spot, aim: [pad.cx, pad.cz] };
    }
    const reach = Math.hypot(x - pad.cx, z - pad.cz);
    if (reach < best + 40) {
      for (let i = 0; i + 1 < pad.local.length; i += 1) {
        const d = Math.sqrt(distanceToSegmentSquared(x, z, ...pad.local[i], ...pad.local[i + 1]));
        if (d < best) { best = d; aim = [pad.cx, pad.cz]; }
      }
    }
  }
  return { ...spot, aim };
}
function seatCourtLights() {
  if (!courtLights) return;
  const { rows, pole, lamps } = courtLights;
  const dummy = new THREE.Object3D();
  rows.forEach((row, index) => {
    const spot = courtLightSpot(row.anchor.x, row.anchor.z);
    const H = Math.max(6, Math.min(40, parseFloat(row.item.height_m) || FLOODLIGHT_DEFAULT_M));
    const baseY = groundLiftAt(spot.x, spot.z);
    dummy.position.set(spot.x, baseY + H / 2, spot.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, H, 1);
    dummy.updateMatrix();
    pole.setMatrixAt(index, dummy.matrix);
    const yaw = spot.aim ? Math.atan2(spot.aim[0] - spot.x, spot.aim[1] - spot.z) : (row.item.bearing || 0) * Math.PI / 180;
    for (let k = 0; k < 4; k += 1) {
      const across = (k % 2 ? 0.32 : -0.32), up = (k < 2 ? 0.25 : -0.25);
      dummy.position.set(spot.x + Math.sin(yaw) * 0.35 + Math.cos(yaw) * across, baseY + H + up,
        spot.z + Math.cos(yaw) * 0.35 - Math.sin(yaw) * across);
      dummy.rotation.set(0, 0, 0);
      dummy.rotateY(yaw);
      dummy.rotateX(0.35);   // tilted down at the court
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lamps.setMatrixAt(index * 4 + k, dummy.matrix);
    }
  });
  pole.instanceMatrix.needsUpdate = true;
  lamps.instanceMatrix.needsUpdate = true;
  pole.computeBoundingSphere(); lamps.computeBoundingSphere();
}

function catenaryPoints(a, b, out, parameter = WIRE_CATENARY_A_M) {
  // Points of the conductor from a to b ({x, y, z}), as line-segment pairs pushed onto out.
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  if (L < 0.5) return;
  const h = b.y - a.y;
  const A = parameter;
  // The lowest point's offset along the span, for ends at different heights.
  const x0 = L / 2 - A * Math.asinh(h / (2 * A * Math.sinh(L / (2 * A))));
  const c = a.y - A * Math.cosh((0 - x0) / A);
  let prev = null;
  for (let i = 0; i <= WIRE_SAMPLES; i += 1) {
    const s = (i / WIRE_SAMPLES) * L;
    const p = [a.x + (b.x - a.x) * (s / L), A * Math.cosh((s - x0) / A) + c, a.z + (b.z - a.z) * (s / L)];
    if (prev) out.push(...prev, ...p);
    prev = p;
  }
}

function electricalAnchor(item) {
  const anchor = furnitureAnchor(item);
  if (anchor) return anchor;
  if (!item || !item.p) return null;
  const [x, y] = xy(item.p[0], item.p[1]);
  return { x, z: -y, y: groundLiftAt(x, -y) + ROAD_TOP_M };
}

function mappedOverheadLine(line) {
  return line && line.source === "openstreetmap"
    && line.geometry_basis === "osm_overhead_line_way"
    && /^osm:power_line:way:\d+$/.test(String(line.id))
    && ["line", "minor_line"].includes(line.power_kind)
    && !["underground", "submarine", "indoor"].includes(line.location)
    && Array.isArray(line.points) && line.points.length >= 2
    && line.points.every((p) => Array.isArray(p) && p.length >= 2
      && Number.isFinite(p[0]) && Number.isFinite(p[1]));
}

function addElectricalNetwork(furniture, lightRows = []) {
  const inferred = furniture.inferred || {};
  // OpenStreetMap's poles and the ones Mapillary placed from its photographs (ingest_kerb_assets:
  // none within 7 m of a mapped one), one network.
  // A pole in the way from a kerb cut to its garage stands to the side of the driveway instead.
  const poleRows = (inferred.utility_poles || []).concat(inferred.detected_utility_poles || [])
    .map((item) => ({ item, anchor: furnitureAnchor(item) }))
    .filter((row) => row.anchor);
  for (const row of poleRows) {
    const clear = clearOfDriveway(row.anchor.x, row.anchor.z);
    if (!clear) continue;
    const top = pavementTopAt(clear.x, clear.z);
    row.anchor = { x: clear.x, z: clear.z,
      y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(clear.x, clear.z) };
    row.movedOutOfDriveway = true;
  }
  poleRows.forEach((row) => {
    row.height = Math.max(7, Math.min(16, parseFloat(row.item.height_m) || POLE_DEFAULT_M));
    row.yaw = furnitureBearing(row.item, 0, row.anchor);
  });
  // A pole that carries a reconstructed span turns its crossarm square to the line.
  const spans = electricalSpans();
  const poleById = new Map(poleRows.map((row) => [String(row.item.id), row]));
  for (const span of spans) {
    for (const id of [span.a, span.b]) {
      const row = poleById.get(String(id));
      if (!row || row.spanYaw !== undefined) continue;
      const [ax, ay] = xy(span.pa[0], span.pa[1]), [bx, by] = xy(span.pb[0], span.pb[1]);
      const dx = bx - ax, dz = -(by - ay), d = Math.hypot(dx, dz) || 1;
      const rx = -dz / d, rz = dx / d;
      row.spanYaw = Math.atan2(-rz, rx);
      row.yaw = row.spanYaw;
    }
  }
  const lines = (inferred.power_lines || []).filter(mappedOverheadLine).map((line) => ({ line,
    path: (line.points || []).map(([lon, lat]) => { const [x, y] = xy(lon, lat); return { x, z: -y }; }) }));
  // A conductor cannot turn in the air: where a mapped line bends, something holds it. Where no
  // pole is mapped or photographed at a bend, one stands there, marked inferred; where none can
  // stand (a roof, a carriageway), the spans either side of the bend are not drawn.
  const unsupportedBends = new Set();
  for (const { line, path } of lines) {
    if (line.power_kind === "line") continue;  // towers: spans need mapped supports at both ends
    for (let i = 1; i < path.length - 1; i += 1) {
      const a = path[i - 1], b = path[i], c = path[i + 1];
      const l0 = Math.hypot(b.x - a.x, b.z - a.z), l1 = Math.hypot(c.x - b.x, c.z - b.z);
      if (l0 < 1 || l1 < 1) continue;
      const cos = ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / (l0 * l1);
      if (cos > Math.cos(POWER_BEND_DEG * Math.PI / 180)) continue;
      if (poleRows.some((row) => Math.hypot(row.anchor.x - b.x, row.anchor.z - b.z) < 4)) continue;
      if (buildingAt(b.x, b.z) || insideCarriageway(b.x, b.z, 0.05)) { unsupportedBends.add(`${line.id}:${i}`); continue; }
      const top = pavementTopAt(b.x, b.z);
      poleRows.push({ item: { id: `inferred:line_bend_pole:${line.id}:${i}`, inferred: true,
        basis: "mapped overhead line turns here; no pole mapped or photographed" },
        anchor: { x: b.x, z: b.z, y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(b.x, b.z) },
        height: POLE_DEFAULT_M, yaw: Math.atan2(-(c.x - a.x), -(c.z - a.z)), inferredAtBend: true });
    }
  }
  // Poles.
  const dummy = new THREE.Object3D();
  if (poleRows.length) {
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.16, 1, 8),
      new THREE.MeshStandardMaterial({ color: 0x5f4d3f, roughness: 0.95 }), poleRows.length);
    const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x4d4237, roughness: 0.9 }), poleRows.length * 2);
    const insulators = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.06, 1, 6),
      new THREE.MeshStandardMaterial({ color: 0x8a9a8f, roughness: 0.4 }), poleRows.length * 3);
    poleRows.forEach((row, index) => {
      const { anchor, height, yaw } = row;
      dummy.position.set(anchor.x, anchor.y + height / 2, anchor.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, height, 1);
      dummy.updateMatrix();
      pole.setMatrixAt(index, dummy.matrix);
      // Primary crossarm near the top; a short secondary arm lower down for the service drop.
      [[height - 0.9, 2.4], [height - 3.2, 1.2]].forEach(([h, w], k) => {
        dummy.position.set(anchor.x, anchor.y + h, anchor.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(w, 0.11, 0.11);
        dummy.updateMatrix();
        arm.setMatrixAt(index * 2 + k, dummy.matrix);
      });
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      [-1.05, 0, 1.05].forEach((off, k) => {
        dummy.position.set(anchor.x + rx * off, anchor.y + height - 0.9 + 0.14, anchor.z + rz * off);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 0.22, 1);
        dummy.updateMatrix();
        insulators.setMatrixAt(index * 3 + k, dummy.matrix);
      });
    });
    for (const mesh of [pole, arm, insulators]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData = { surface: "furniture:utility_pole", source: "openstreetmap+mapillary_map_features" };
      groups.furniture.add(mesh);
    }
  }
  // Transmission towers: four battered legs, cross-bracing levels and two arms.
  const towerRows = (inferred.power_towers || []).map((item) => ({ item, anchor: electricalAnchor(item) }))
    .filter((row) => row.anchor);
  if (towerRows.length) {
    const steel = poleMetal(new THREE.MeshStandardMaterial({ color: 0x8e9496, roughness: 0.55, metalness: 0.6 }));
    const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, towerRows.length * 4);
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, towerRows.length * 6);
    towerRows.forEach((row, index) => {
      const H = Math.max(18, Math.min(60, parseFloat(row.item.height_m) || TOWER_DEFAULT_M));
      row.height = H;
      const base = 3.2, top = 0.9;
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz], k) => {
        const bx = sx * base, bz = sz * base, tx = sx * top, tz = sz * top;
        const len = Math.hypot(H, bx - tx, bz - tz);
        dummy.position.set(row.anchor.x + (bx + tx) / 2, row.anchor.y + H / 2, row.anchor.z + (bz + tz) / 2);
        dummy.lookAt(row.anchor.x + tx, row.anchor.y + H, row.anchor.z + tz);
        dummy.rotateX(Math.PI / 2);
        dummy.scale.set(0.16, len, 0.16);
        dummy.updateMatrix();
        legs.setMatrixAt(index * 4 + k, dummy.matrix);
      });
      const yaw = furnitureBearing(row.item, 0, row.anchor);
      [[0.35, 2.2 * 2], [0.6, 1.6 * 2], [0.8, 1.2 * 2], [0.86, 9], [0.94, 6.5], [0.99, 1.5]].forEach(([f, w], k) => {
        dummy.position.set(row.anchor.x, row.anchor.y + H * f, row.anchor.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(w, 0.18, 0.18);
        dummy.updateMatrix();
        bars.setMatrixAt(index * 6 + k, dummy.matrix);
      });
    });
    for (const mesh of [legs, bars]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData = { surface: "furniture:power_tower", source: "openstreetmap" };
      groups.furniture.add(mesh);
    }
  }
  // Cell and broadcast masts: a tapering monopole with three sectors of panel antennas.
  const lighting = (item) => item?.tags?.["tower:type"] === "lighting";
  const floodRows = (inferred.comm_towers || []).filter(lighting).map((item) => ({ item, anchor: electricalAnchor(item) }))
    .filter((row) => row.anchor);
  if (floodRows.length) {
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.2, 1, 10),
      new THREE.MeshStandardMaterial({ color: 0x8e9496, roughness: 0.45, metalness: 0.6 }), floodRows.length);
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.42, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x4a4f53, emissive: 0x2a2a24, roughness: 0.5, metalness: 0.4 }), floodRows.length * 4);
    courtLights = { rows: floodRows, pole, lamps };
    seatCourtLights();
    for (const mesh of [pole, lamps]) {
      mesh.userData = { surface: "furniture:floodlight", source: "openstreetmap" };
      groups.furniture.add(mesh);
    }
  }
  const mastRows = (inferred.comm_towers || []).filter((item) => !lighting(item))
    .map((item) => ({ item, anchor: electricalAnchor(item) })).filter((row) => row.anchor);
  if (mastRows.length) {
    const mast = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.32, 0.6, 1, 10),
      poleMetal(new THREE.MeshStandardMaterial({ color: 0x9aa0a2, roughness: 0.5, metalness: 0.55 })), mastRows.length);
    const panels = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 1.6, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xe8e8e3, roughness: 0.6 }), mastRows.length * 9);
    mastRows.forEach((row, index) => {
      // A mast on a roof stands on the roof: shorter, and from the roof up.
      const roof = buildingAt(row.anchor.x, row.anchor.z);
      const H = Math.max(6, Math.min(80, parseFloat(row.item.height_m) || (roof ? 6 : MAST_DEFAULT_M)));
      const baseY = roof ? row.anchor.y + (roof.height_m || 0) : row.anchor.y;
      dummy.position.set(row.anchor.x, baseY + H / 2, row.anchor.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(roof ? 0.4 : 1, H, roof ? 0.4 : 1);
      dummy.updateMatrix();
      mast.setMatrixAt(index, dummy.matrix);
      for (let sector = 0; sector < 3; sector += 1) {
        for (let k = 0; k < 3; k += 1) {
          const yaw = sector * (2 * Math.PI / 3) + (k - 1) * 0.35;
          const r = 0.75;
          dummy.position.set(row.anchor.x + Math.sin(yaw) * r, baseY + H - 1.2, row.anchor.z + Math.cos(yaw) * r);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          panels.setMatrixAt(index * 9 + sector * 3 + k, dummy.matrix);
        }
      }
    });
    for (const mesh of [mast, panels]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData = { surface: "furniture:comm_tower", source: "openstreetmap" };
      groups.furniture.add(mesh);
    }
  }
  // Small cells: the carriers' antennas on the city's poles (Public Works' permits). San
  // Francisco's are on its streetlights: on the top of the nearest arm or pendant light's pole
  // within a few metres, else of a utility pole; only where neither stands, on a slim pole of
  // their own at a streetlight's height. A canister at the top, the radio box lower down.
  const hostPoles = lightRows.filter((row) => row.form === "mast_arm" || row.form === "pendant");
  const cellRows = ((furniture.geometry_based || {}).small_cells || [])
    .map((item) => ({ item, anchor: furnitureAnchor(item) })).filter((row) => row.anchor);
  if (cellRows.length) {
    const grey = poleMetal(new THREE.MeshStandardMaterial({ color: 0x8d9396, roughness: 0.55, metalness: 0.4 }));
    const canisters = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.17, 1.3, 12), grey, cellRows.length);
    const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.75, 0.3), grey, cellRows.length);
    const ownPoles = [];
    cellRows.forEach((row, index) => {
      let host = null;
      for (const poles of [hostPoles, poleRows]) {
        for (const pole of poles) {
          const d = Math.hypot(pole.anchor.x - row.anchor.x, pole.anchor.z - row.anchor.z);
          if (d < 5 && (!host || d < host.d)) host = { d, pole };
        }
        if (host) break;
      }
      const at = host ? host.pole.anchor : row.anchor;
      const top = host ? host.pole.height : SMALL_CELL_POLE_M;
      if (!host) ownPoles.push(at);
      dummy.position.set(at.x, at.y + top + 0.65, at.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      canisters.setMatrixAt(index, dummy.matrix);
      const yaw = furnitureBearing(row.item, 0, at);
      dummy.position.set(at.x + Math.sin(yaw) * 0.26, at.y + 3.0, at.z + Math.cos(yaw) * 0.26);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      boxes.setMatrixAt(index, dummy.matrix);
    });
    const meshes = [canisters, boxes];
    if (ownPoles.length) {
      const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.12, 1, 8), grey, ownPoles.length);
      ownPoles.forEach((at, index) => {
        dummy.position.set(at.x, at.y + SMALL_CELL_POLE_M / 2, at.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, SMALL_CELL_POLE_M, 1);
        dummy.updateMatrix();
        poles.setMatrixAt(index, dummy.matrix);
      });
      meshes.push(poles);
    }
    for (const mesh of meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData = { surface: "furniture:small_cell", source: "sfdpw_wireless_permits" };
      groups.furniture.add(mesh);
    }
  }
  // The conductors.
  const mapped = [];
  const supportsNear = (x, z) => {
    let best = null;
    for (const row of poleRows.concat(towerRows)) {
      const d = Math.hypot(row.anchor.x - x, row.anchor.z - z);
      if (d < 4 && (!best || d < best.d)) best = { d, row };
    }
    return best && best.row;
  };
  let mappedSpans = 0;
  for (const { line, path } of lines) {
    const tower = line.power_kind === "line";
    const offsets = tower ? [-3.6, 0, 3.6] : [-1.05, 0, 1.05];
    for (let i = 1; i < path.length; i += 1) {
      const a = path[i - 1], b = path[i];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 1 || d > (tower ? 450 : 90)) continue;
      if (unsupportedBends.has(`${line.id}:${i - 1}`) || unsupportedBends.has(`${line.id}:${i}`)) continue;
      const sa = supportsNear(a.x, a.z), sb = supportsNear(b.x, b.z);
      // A transmission line is strung only between supports that are mapped: its height is
      // the tower's, and guessed at both ends it flew across the city at roof height. An
      // unsupported distribution span is kept short enough to be a span at all.
      if (tower && !(sa && sb)) continue;
      if (!tower && !(sa && sb) && d > 60) continue;
      const ground = (p) => (pavementTopAt(p.x, p.z) ?? ROAD_TOP_M) + groundLiftAt(p.x, p.z);
      const ya = sa ? sa.anchor.y + (sa.height || POLE_DEFAULT_M) - (tower ? 0.14 * sa.height : 0.76) : ground(a) + (tower ? 27 : 9.6);
      const yb = sb ? sb.anchor.y + (sb.height || POLE_DEFAULT_M) - (tower ? 0.14 * sb.height : 0.76) : ground(b) + (tower ? 27 : 9.6);
      const rx = -(b.z - a.z) / d, rz = (b.x - a.x) / d;
      for (const off of offsets) {
        catenaryPoints({ x: a.x + rx * off, y: ya, z: a.z + rz * off },
          { x: b.x + rx * off, y: yb, z: b.z + rz * off }, mapped, tower ? 900 : WIRE_CATENARY_A_M);
      }
      mappedSpans += 1;
    }
  }
  // Reconstructed spans: PG&E's route says which poles are consecutive on a line; a photograph
  // showed the conductor. Phase count sets how many primaries hang from the crossarm, with the
  // neutral/secondary lower down; a span the photographs showed only at the communications
  // height is one cable there.
  const grip = [];
  let gripSpans = 0, telecomSpans = 0;
  for (const span of spans) {
    if (span.osm) continue;   // OpenStreetMap's own line already drew it
    const ra = poleById.get(String(span.a)), rb = poleById.get(String(span.b));
    const ea = ra ? ra.anchor : electricalAnchor({ p: span.pa }), eb = rb ? rb.anchor : electricalAnchor({ p: span.pb });
    if (!ea || !eb) continue;
    const d = Math.hypot(eb.x - ea.x, eb.z - ea.z);
    if (d < 4 || d > 100) continue;
    const ha = ra ? ra.height : POLE_DEFAULT_M, hb = rb ? rb.height : POLE_DEFAULT_M;
    const rx = -(eb.z - ea.z) / d, rz = (eb.x - ea.x) / d;
    if (span.type === "telecom") {
      catenaryPoints({ x: ea.x, y: ea.y + Math.min(6.2, ha - 3.8), z: ea.z },
        { x: eb.x, y: eb.y + Math.min(6.2, hb - 3.8), z: eb.z }, grip, 150);
      telecomSpans += 1;
      continue;
    }
    // The phase count is PG&E's attribute and ships only with its leave; without it one
    // primary is hung (and the neutral below), not an invented three-phase crossarm.
    const phases = Math.max(1, Math.min(3, Number(span.phases) || 1));
    const offsets = phases === 3 ? [-1.05, 0, 1.05] : phases === 2 ? [-1.05, 1.05] : [0.5];
    for (const off of offsets) {
      catenaryPoints({ x: ea.x + rx * off, y: ea.y + ha - 0.76, z: ea.z + rz * off },
        { x: eb.x + rx * off, y: eb.y + hb - 0.76, z: eb.z + rz * off }, grip);
    }
    catenaryPoints({ x: ea.x + rx * 0.45, y: ea.y + ha - 3.06, z: ea.z + rz * 0.45 },
      { x: eb.x + rx * 0.45, y: eb.y + hb - 3.06, z: eb.z + rz * 0.45 }, grip);
    gripSpans += 1;
  }
  const wireMaterial = new THREE.LineBasicMaterial({ color: 0x2c302f, opacity: 0.9, transparent: true });
  for (const [points, basis] of [[mapped, "osm_mapped_line"], [grip, "pge_route_poles_photo_confirmed"]]) {
    if (!points.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    const wires = new THREE.LineSegments(geometry, wireMaterial);
    wires.userData = { surface: "furniture:overhead_wire", basis, sag: "catenary_a200m_inferred" };
    groups.furniture.add(wires);
  }
  return { utility_poles: poleRows.length, power_towers: towerRows.length, comm_towers: mastRows.length, floodlights: floodRows.length,
    small_cells: cellRows.length, mapped_wire_spans: mappedSpans, inferred_wire_spans: 0,
    reconstructed_spans: gripSpans, telecom_spans: telecomSpans };
}

//: The reconstructed spans for this world, only if the sidecar is the expected schema.
function electricalSpans() {
  if (ELECTRICAL_SPANS?.schema !== "kerbside.electrical_spans/1") return [];
  return (ELECTRICAL_SPANS.spans || []).filter((span) => Array.isArray(span.pa) && Array.isArray(span.pb)
    && ["electrical", "telecom"].includes(span.type) && span.c >= 0.85);
}

// ---- bicycle racks -------------------------------------------------------------------------------
//
// The city's racks (DataSF Bicycle Parking Racks: scripts/build_bike_racks.py, bike-racks.json),
// each site's racks in a row along its kerb, and the sign inventory's BIKE RACK assets where the
// city's list has none near. SFMTA's rack is an inverted U of galvanised pipe, 36 in high, set on
// the pavement parallel to the kerb about three feet in from it, a bicycle locked along each
// side; in a corral (a parking space given over to bicycles) square to the kerb, a metre apart.
// The living city's riders lock up to them (``cityBikeRacks``: the racks and their places for a
// bicycle, read by fleet.mjs spotOf through module 30's ``bikeRacks``).
const BIKE_RACK = { height: 0.9, half: 0.275, pipe: 0.03, row: 2.4, corral: 0.9, slot: 0.16 };
var inventoryRackAnchors = [];
var cityBikeRacks = [];
//: Where each rack of the city's sites stands: {id, x, y, z, yaw, corral, slots}. ``yaw`` turns
//: the U's own +x (across its legs) onto the world; each slot is a bicycle's place beside it,
//: {x, z, yaw} (yaw the city's way: a bicycle facing (dx, dz) has yaw atan2(-dx, -dz)), and the
//: lock {x, y, z, yaw} that holds it to the rack's leg.
var bikeRackStats = {};
function placeCityBikeRacks(records, standing = []) {
  //: A rack stands this far (m) from a post on the pavement: room for the bicycle beside it.
  const BIKE_RACK_POST_CLEAR_M = 1.1;
  const out = [], taken = [];
  const why = bikeRackStats = { sites: records.length, racks: 0, no_kerb: 0, junction: 0, building: 0, door: 0, road: 0, crowded: 0, post: 0 };
  const clearOf = (x, z) => taken.every(([tx, tz]) => (tx - x) ** 2 + (tz - z) ** 2 > 0.8 * 0.8);
  // The posts already standing on the pavement (street lights, sign posts), as [x, z]: a rack
  // and its two bicycles keep clear of them. A rack put down on a lamp post's own spot read as
  // bicycles piled round the post (2026-11-14).
  const posts = standing.map((q) => (Array.isArray(q) ? q : [q?.x, q?.z])).filter(([x, z]) => Number.isFinite(x) && Number.isFinite(z));
  const clearOfPosts = (x, z) => posts.every(([tx, tz]) => (tx - x) ** 2 + (tz - z) ** 2 > BIKE_RACK_POST_CLEAR_M * BIKE_RACK_POST_CLEAR_M);
  for (const site of records) {
    if (!Array.isArray(site.p) || site.p.length < 2) continue;
    const [px, py] = xy(site.p[0], site.p[1]);
    // (A site is often recorded at its address, inside the building: its kerb is the street in front.)
    const raw = nearestKerbAt(px, -py, 30);
    if (!raw) { why.no_kerb += 1; continue; }
    const k = streetSquareKerb(raw);
    const corral = site.placement === "roadway" || site.placement === "parklet";
    const along = (px - k.x) * k.ax + (-py - k.z) * k.az;
    const kx = k.x + k.ax * along, kz = k.z + k.az * along;
    const n = Math.max(1, Math.min(20, site.racks | 0 || 1)), step = corral ? BIKE_RACK.corral : BIKE_RACK.row;
    let last = null;
    const fits = (x, z) => {
      if (!clearOf(x, z)) { last = "crowded"; return false; }
      if (!clearOfPosts(x, z)) { last = "post"; return false; }
      if (insideJunctionBox(x, z) || onCrossingGround(x, z, 1.2)) { last = "junction"; return false; }
      // A corral is in the parking lane: on the roadway, off the bike lane.
      if (corral) { last = "road"; return insideCarriageway(x, z, 0) && !insideBikeLane(x, z, 0.3); }
      // On the pavement, with room behind it for the bicycle on its building side and the walk
      // past it (SFMTA keeps a clear path behind a rack), and not in front of a door.
      if (insideCarriageway(x, z, 0.2)) { last = "road"; return false; }
      if (buildingAt(x, z) || buildingAt(x + k.nx * 1.5, z + k.nz * 1.5)) { last = "building"; return false; }
      if (typeof doorsNear === "function" && doorsNear(x + k.nx * 1.2, z + k.nz * 1.2, 1.6).length) { last = "door"; return false; }
      return true;
    };
    let placed = 0;
    for (let i = 0; i < n; i += 1) {
      const a0 = (i - (n - 1) / 2) * step;
      let at = null;
      search: for (const off of corral ? [-1.3, -1.0] : [0.95, 0.75, 1.25])
        for (const shift of [0, 1.2, -1.2, 2.4, -2.4, 3.6, -3.6]) {
          const x = kx + k.ax * (a0 + shift) + k.nx * off, z = kz + k.az * (a0 + shift) + k.nz * off;
          if (fits(x, z)) { at = [x, z]; break search; }
        }
      if (!at) { why[last || "road"] += 1; continue; }
      taken.push(at);
      why.racks += 1;
      const [x, z] = at;
      const top = corral ? undefined : pavementTopAt(x, z);
      const y = rackFootAt(x, z, groundLiftAt(x, z) + (corral ? ROAD_TOP_M : top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top));
      // The U's +x along the kerb on the pavement, across it in a corral.
      const ux = corral ? k.nx : k.ax, uz = corral ? k.nz : k.az;
      const yaw = Math.atan2(-uz, ux);
      // Square to the U, the side each bicycle stands; along it, the way it faces.
      const sx = -uz, sz = ux;
      const slots = [];
      for (const side of [1, -1]) {
        // Facing alternately up and down the row on the pavement; front wheel to the kerb in a corral.
        const fx = corral ? k.nx : ux * side, fz = corral ? k.nz : uz * side;
        const bx = x + sx * side * BIKE_RACK.slot, bz = z + sz * side * BIKE_RACK.slot;
        // The lock round the rack's leg nearer the bicycle's back wheel and its seat tube.
        const lx = x - fx * (BIKE_RACK.half + 0.02) + sx * side * BIKE_RACK.slot / 2, lz = z - fz * (BIKE_RACK.half + 0.02) + sz * side * BIKE_RACK.slot / 2;
        slots.push({ x: bx, z: bz, yaw: Math.atan2(-fx, -fz), lock: { x: lx, y: y + 0.48, z: lz, yaw: Math.atan2(sx * side, sz * side) } });
      }
      out.push({ id: `${site.id}:${i}`, site: site.id, x, y, z, yaw, corral, slots });
      placed += 1;
    }
    if (!placed) continue;
  }
  return out;
}
//: What a rack at (x, z) stands on: the ground as it is walked on there. ``y`` is the height a kerb's
//: pavement would have, and held only where there is pavement: in a plaza, a lot or a strip the
//: walk leaves out, a rack stood its kerb's height (15 to 19 cm) in the air (one in six, docs/148).
function rackFootAt(x, z, y) {
  const g = typeof walkerGroundAt === "function" ? walkerGroundAt(x, z, y) : null;
  return Number.isFinite(g) && Math.abs(g - y) < 0.6 ? g : y;
}
//: The racks drawn: two legs and the bend over them, galvanised, for every rack of the city's
//: and every inventory rack not already standing among them.
function addBikeRacks(cityRacks, inventory = []) {
  const racks = cityRacks.slice();
  for (const a of inventory) {
    if (!a || racks.some((r) => (r.x - a.x) ** 2 + (r.z - a.z) ** 2 < 6 * 6)) continue;
    const raw = nearestKerbAt(a.x, a.z);
    const k = raw ? streetSquareKerb(raw) : null;
    racks.push({ id: `inventory:${racks.length}`, x: a.x, y: rackFootAt(a.x, a.z, a.y), z: a.z, yaw: k ? Math.atan2(-k.az, k.ax) : 0, corral: false, slots: [] });
  }
  if (!racks.length) return 0;
  const { height, half, pipe } = BIKE_RACK, legH = height - half;
  const steel = new THREE.MeshStandardMaterial({ color: 0xa3a9ab, roughness: 0.38, metalness: 0.85 });
  const legs = new THREE.InstancedMesh(new THREE.CylinderGeometry(pipe, pipe, legH, 10).translate(0, legH / 2, 0), steel, racks.length * 2);
  const bends = new THREE.InstancedMesh(new THREE.TorusGeometry(half, pipe, 8, 18, Math.PI).translate(0, legH, 0), steel, racks.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
  racks.forEach((r, i) => {
    q.setFromAxisAngle(up, r.yaw);
    const ux = Math.cos(r.yaw), uz = -Math.sin(r.yaw);
    for (const side of [0, 1]) legs.setMatrixAt(i * 2 + side, m.compose(at.set(r.x + ux * half * (side ? 1 : -1), r.y, r.z + uz * half * (side ? 1 : -1)), q, one));
    bends.setMatrixAt(i, m.compose(at.set(r.x, r.y, r.z), q, one));
  });
  for (const mesh of [legs, bends]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.userData.surface = "furniture:bike_rack";
    groups.furniture.add(mesh);
  }
  return racks.length;
}

function curbZoneColor(record) {
  const colors = {
    red: 0xd92d2d,
    yellow: 0xe3ba22,
    white: 0xf4f1e7,
    green: 0x24945a,
    blue: 0x2878d8,
  };
  return colors[record.curb_color] || null;
}

//: How far from a snapped policy line a kerb vertex may sit and still take its paint. The lip
//: is four inches wide, but the line is snapped to the model's kerb line and the kerb tile is laid
//: where the walk settles (one kerb, setbacks), up to half a metre or more off it: at 0.45 m the
//: top passed and the face, a hand's breadth further out, did not -- painted tops over bare
//: faces, a colour that came and went along an angled line, metres with none (12-09 audit). A
//: kerb is the only thing painted, and the next kerb is a lane away.
const KERB_PAINT_REACH_M = 0.9;

//: A Color Curb Program asset is a point and a length in feet: the middle of a painted zone
//: and how much of it there is. It becomes a line along the kerb the point is nearest, half
//: the length each way, and is painted like a policy zone. This is the inventory of paint
//: itself -- every driveway red, every green zone in the corridor is here and nowhere else.
const COLOR_CURB_MIN_M = 1.0;
function colorCurbRecordLines(record) {
  if (!record.p || record.p.length < 2) return [];
  const feet = Number(record.length_ft);
  const length = Math.max(COLOR_CURB_MIN_M, Number.isFinite(feet) && feet > 0 ? feet * 0.3048 : 6.0);
  const [x, y] = xy(record.p[0], record.p[1]);
  const kerb = nearestKerbAt(x, -y, CURB_SNAP_REACH_M);
  if (!kerb) return [];
  const half = length / 2;
  return [[lonLatFromXZ(kerb.x - kerb.ax * half, kerb.z - kerb.az * half),
           lonLatFromXZ(kerb.x + kerb.ax * half, kerb.z + kerb.az * half)]];
}

//: The owner, 2026-12-04: "make sure the curb edges also have shadows so you can really see the
//: height". A kerb's street face turns from the sky to the street, and the sun's shadow of a six
//: inch step is a texel or two of the fine map: so the face carries its own shade, in its vertex
//: colour (over the paint), darkest where it faces straight out, none on the top. The kerb also
//: casts in the fine shadow map (docs/fine-shadows.mjs: a kerb is not ground).
const KERB_FACE_SHADE = { face: 0.55 };
function shadeKerbFaces() {
  let shaded = 0;
  groups.streets.traverse((o) => {
    if (!o.isMesh || o.userData?.surface !== "kerb" || o.userData.faceShaded) return;
    const col = o.geometry.getAttribute("color"), nor = o.geometry.getAttribute("normal");
    if (!col || !nor) return;
    for (let i = 0; i < col.count; i += 1) {
      // (Street ribbons are wound face down and drawn both sides: the top is |y| = 1 either way.)
      const up = Math.min(1, Math.abs(nor.getY(i)));
      const k = KERB_FACE_SHADE.face + (1 - KERB_FACE_SHADE.face) * up * up;
      col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
    }
    col.needsUpdate = true;
    o.userData.faceShaded = true;
    shaded += 1;
  });
  return shaded;
}
//: Kerb paint with a hard edge (docs/110). ``segsNear(x, z)``: the painted lines near a point,
//: each [ax, az, bx, bz, r, g, b, beginsRun, endsRun]. A kerb triangle a line's end falls across
//: is cut square to the line there, and each piece is then painted whole (its middle within
//: ``reach`` of a line, between that line's ends) or left whole: no vertex shares paint with
//: bare concrete, so nothing fades. Painted pieces get vertices of their own. Returns
//: { geometry, painted (triangles) } or null where no line passes.
function kerbPaintHard(geometry, segsNear, reach) {
  const names = Object.keys(geometry.attributes), attrs = names.map((n) => geometry.getAttribute(n));
  if (attrs.some((a) => a.isInterleavedBufferAttribute)) return null;
  const pi = names.indexOf("position"), ci = names.indexOf("color");
  if (pi < 0 || ci < 0) return null;
  const P = attrs[pi].array, count = attrs[pi].count, index = geometry.getIndex(), I = index ? index.array : null;
  const triangles = I ? index.count / 3 : count / 3, vertexOf = (t, k) => (I ? I[t * 3 + k] : t * 3 + k);
  const rowOf = (v) => attrs.map((a) => { const n = a.itemSize, r = new Array(n); for (let c = 0; c < n; c += 1) r[c] = a.array[v * n + c]; return r; });
  const lerp = (a, b, t) => ({ rows: a.rows.map((r, k) => r.map((x, c) => x + (b.rows[k][c] - x) * t)) });
  const xz = (q) => [q.rows[pi][0], q.rows[pi][2]];
  // A piece's side of a line square to a painted line at one of its ends: both halves kept.
  const split = (poly, ox, oz, dx, dz) => {
    const side = poly.map((q) => { const [x, z] = xz(q); return (x - ox) * dx + (z - oz) * dz; });
    if (side.every((v) => v >= -1e-6) || side.every((v) => v <= 1e-6)) return [poly];
    const front = [], back = [];
    for (let i = 0; i < poly.length; i += 1) {
      const j = (i + 1) % poly.length, a = poly[i], b = poly[j], sa = side[i], sb = side[j];
      if (sa >= 0) front.push(a); if (sa <= 0) back.push(a);
      if ((sa > 0 && sb < 0) || (sa < 0 && sb > 0)) { const m = lerp(a, b, sa / (sa - sb)); front.push(m); back.push(m); }
    }
    return [front, back].filter((q) => q.length >= 3);
  };
  // The paint a point takes: the nearest line it lies beside (within reach of it, and between
  // its ends -- an end that ends the paint is exact, one that joins the next line has a little
  // over, so a bend leaves no bare wedge).
  const paintAt = (x, z, segs) => {
    let best = null, bestD = reach;
    for (const s of segs) {
      const dx = s[2] - s[0], dz = s[3] - s[1], L = Math.hypot(dx, dz);
      if (L < 1e-6) continue;
      const t = ((x - s[0]) * dx + (z - s[1]) * dz) / L, d = Math.abs((x - s[0]) * dz - (z - s[1]) * dx) / L;
      if (t < (s[7] ? -1e-4 : -0.25) || t > L + (s[8] ? 1e-4 : 0.25)) continue;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  };
  const extra = attrs.map(() => []), outIndex = [];
  let next = count, painted = 0, touched = false;
  const emit = (poly, seg) => {
    const ids = poly.map((q) => { const rows = seg ? q.rows.map((r, k) => (k === ci ? [seg[4], seg[5], seg[6], ...r.slice(3)] : r)) : q.rows; rows.forEach((r, k) => extra[k].push(...r)); return next++; });
    for (let k = 1; k + 1 < ids.length; k += 1) { outIndex.push(ids[0], ids[k], ids[k + 1]); if (seg) painted += 1; }
  };
  for (let t = 0; t < triangles; t += 1) {
    const a = vertexOf(t, 0), b = vertexOf(t, 1), c = vertexOf(t, 2);
    const mx = (P[a * 3] + P[b * 3] + P[c * 3]) / 3, mz = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3;
    const span = Math.max(Math.hypot(P[a * 3] - mx, P[a * 3 + 2] - mz), Math.hypot(P[b * 3] - mx, P[b * 3 + 2] - mz), Math.hypot(P[c * 3] - mx, P[c * 3 + 2] - mz));
    const segs = segsNear(mx, mz).filter((s) => distanceToSegmentSquared(mx, mz, s[0], s[1], s[2], s[3]) < (reach + span) * (reach + span));
    if (!segs.length) { outIndex.push(a, b, c); continue; }
    let pieces = [[a, b, c].map((v) => ({ rows: rowOf(v) }))];
    for (const s of segs) {
      const dx = s[2] - s[0], dz = s[3] - s[1];
      if (s[7]) pieces = pieces.flatMap((q) => split(q, s[0], s[1], dx, dz));
      if (s[8]) pieces = pieces.flatMap((q) => split(q, s[2], s[3], dx, dz));
    }
    for (const poly of pieces) {
      const m = poly.reduce((acc, q) => { const [x, z] = xz(q); acc[0] += x / poly.length; acc[1] += z / poly.length; return acc; }, [0, 0]);
      // (Paint is on the kerb, not on a wide piece that only touches it: every corner beside the line too.)
      // (Beside any stretch of that paint: at a bend the line is several, and a piece along one runs on beside the next.)
      const seg = paintAt(m[0], m[1], segs), beside = seg && poly.every((q) => { const [x, z] = xz(q); return segs.some((o) => o[4] === seg[4] && o[5] === seg[5] && o[6] === seg[6] && distanceToSegmentSquared(x, z, o[0], o[1], o[2], o[3]) < (reach + 0.3) * (reach + 0.3)); });
      emit(poly, beside ? seg : null);
      touched = true;
    }
  }
  if (!touched) return null;
  const out = new THREE.BufferGeometry();
  names.forEach((n, k) => {
    const src = attrs[k], arr = new src.array.constructor(src.array.length + extra[k].length);
    arr.set(src.array); arr.set(extra[k], src.array.length);
    out.setAttribute(n, new THREE.BufferAttribute(arr, src.itemSize, src.normalized));
  });
  out.setIndex(outIndex);
  out.userData = { ...geometry.userData };
  if (geometry.boundingSphere) out.boundingSphere = geometry.boundingSphere.clone();
  if (geometry.boundingBox) out.boundingBox = geometry.boundingBox.clone();
  return { geometry: out, painted };
}
function addOfficialCurbZoneBands(records) {
  // Kerb paint, painted onto the kerb.
  //
  // The kerb is a tile of its own, laid with the pavement: four inches of the top and the whole
  // face. This colours that tile's vertices along each policy line -- red no stopping, yellow
  // commercial loading, white passenger loading, green short-term, blue accessible -- and the
  // paint is then in the pavement rather than a separate band floating over it, which is what
  // it was: a strip drawn where SFMTA had digitised the line, in traffic on one block and up on
  // the footway the next. Now the line is snapped to the kerb the model drew and the kerb's own
  // vertices take the colour, so it cannot be anywhere but on the kerb.
  const kerbs = [];
  groups.streets.traverse((o) => {
    if (o.isMesh && o.userData && o.userData.surface === "kerb"
        && o.geometry.getAttribute("color")) kerbs.push(o);
  });
  if (!kerbs.length) return { segments: 0, unplaced: records.length, painted: 0 };

  // Every snapped policy segment, with its colour, in a grid.
  const CELL = 8;
  const grid = new Map();
  let segments = 0;
  let unplaced = 0;
  const byColour = {};
  for (const record of records) {
    const color = curbZoneColor(record);
    if (!color) continue;
    const lines = Array.isArray(record.lines) ? record.lines : colorCurbRecordLines(record);
    if (!lines.length) { unplaced += 1; continue; }
    const c = new THREE.Color(color);
    const runs = kerbRunsFor({ lines });
    if (!runs.length) { unplaced += 1; continue; }
    byColour[record.curb_color] = (byColour[record.curb_color] || 0) + 1;
    for (const run of runs) {
      for (let i = 1; i < run.length; i += 1) {
        const a = run[i - 1];
        const b = run[i];
        const seg = [a.x, a.z, b.x, b.z, c.r, c.g, c.b, i === 1 ? 1 : 0, i === run.length - 1 ? 1 : 0];
        // And for the living city's parking (kerbParking): where the paint is, and its colour.
        if (typeof KERB_RULES !== "undefined") { KERB_RULES.paint.push([a.x, a.z, b.x, b.z, String(record.curb_color || "").toLowerCase()]); KERB_RULES.paintGrid = null; }
        const x0 = Math.floor(Math.min(a.x, b.x) / CELL), x1 = Math.floor(Math.max(a.x, b.x) / CELL);
        const z0 = Math.floor(Math.min(a.z, b.z) / CELL), z1 = Math.floor(Math.max(a.z, b.z) / CELL);
        for (let ix = x0; ix <= x1; ix += 1) {
          for (let iz = z0; iz <= z1; iz += 1) {
            const key = `${ix}:${iz}`;
            let bucket = grid.get(key);
            if (!bucket) grid.set(key, bucket = []);
            bucket.push(seg);
          }
        }
        segments += 1;
      }
    }
  }
  // Then every kerb triangle is cut where a painted line ends and takes the paint whole or not
  // at all (kerbPaintHard): the paint's edge is a hard line, across the kerb's top from the
  // squares' outer joint and down its face to the road.
  let painted = 0;
  const near = (x, z) => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), out = [];
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) { const bucket = grid.get(`${cx + dx}:${cz + dz}`); if (bucket) out.push(...bucket); }
    return out;
  };
  for (const kerb of kerbs) {
    const made = kerbPaintHard(kerb.geometry, near, KERB_PAINT_REACH_M);
    if (!made) continue;
    kerb.geometry.dispose();
    kerb.geometry = made.geometry;
    painted += made.painted;
  }
  return { segments, unplaced, painted, byColour };
}

//: The painted lines as laid ([ax, az, bx, bz, colour] in this page's metres), for audits.
window.kerbsideKerbPaint = () => KERB_RULES.paint.slice();
//: What stands at a point of the kerb line where no kerb is drawn: a driveway's drop, a crossing's
//: ramp, a mapped crossing -- or nothing that explains it.
window.kerbsideKerbLowAt = (x, z) => {
  for (const d of KERB_RULES.drops) {
    if (x < d.minX || x > d.maxX || z < d.minZ || z > d.maxZ) continue;
    const along = Math.abs((x - d.x) * -d.oz + (z - d.z) * d.ox), across = Math.abs((x - d.x) * d.ox + (z - d.z) * d.oz);
    if (along <= d.half + APRON_FLARE_M + 0.3 && across < 2.5) return "driveway";
  }
  for (const r of KERB_RULES.ramps) if (CROSSING_RAMPS.inConvex(x, z, r.shape, 0.6)) return "ramp";
  if (typeof onMappedCrossing === "function" && onMappedCrossing(x, z, 0.8)) return "crossing";
  return null;
};

//: The curb lane a bus pulls into. Three metres is the lane, and the paint covers it.
const BUS_ZONE_WIDTH_M = 3.0;
//: The white edge SFMTA outlines a transit zone with.
const BUS_ZONE_BORDER_M = 0.12;
//: Below the lane lines, above the asphalt: the box is a surface treatment and the markings are
//: painted over it.
const BUS_ZONE_Y = ROAD_TOP_M + 0.006;
//: A bus zone (its red, its white edge, a concrete pad) and the words painted in it, set on the
//: road surface as it is drawn once they are laid: stood a few millimetres over the ground
//: there, the road's own triangles, bowed differently over the grade, came up through them --
//: a pad at Fillmore and Chestnut in pale patches with the asphalt in holes across it, "chunks
//: missing" (2026-11-21). Their quads are already cut to half a metre (``quad``), so they are
//: not refined (which would drop their clipAt).
const BUS_ZONE_SETTLE_RULE = { from: () => [groups.furniture], onto: new Set(["road", "bike", "parking_lot"]),
  above: { "bus_zone:fill": 0.012, "bus_zone:pad": 0.012, "bus_zone:border": 0.016, "furniture:road_legend": 0.02 },
  grid: 0, label: "Laying the bus zones on the road" };
const BUS_ZONE_BORDER_Y = ROAD_TOP_M + 0.010;
//: Where the kerb turns more than this, the zone ends. Twenty degrees is a bend in a street;
//: more than that is a corner, and a bus zone does not wrap one.
const BUS_ZONE_MAX_TURN_DEG = 20.0;

// ---- parking meters --------------------------------------------------------------------------
//
// SFMTA's meters (scripts/ingest_kerb_assets.py: every on-street meter in service, from the city's
// own inventory) and, elsewhere, the parking ticket machines OpenStreetMap maps. A single-space
// meter is a head on a post -- two where two spaces share the post -- with its cap in the colour
// that says what kind of space it is; a pay station is a kiosk. Each stands just in from the kerb,
// square to the street, its face to the road.
const METER_SPEC = { setback: 0.45, post: 1.12, head: [0.22, 0.34, 0.16], kiosk: [0.42, 1.55, 0.32] };
const METER_CAP_COLOURS = { grey: 0x8e9599, yellow: 0xe6c229, black: 0x22262a, green: 0x2f8f4e, red: 0xc0392b,
  blue: 0x2b6cb0, purple: 0x6b46c1, brown: 0x7a5230 };
function meterSpot(item) {
  const [x, y] = xy(item.p[0], item.p[1]);
  const kerb = streetSquareKerb(nearestKerbAt(x, -y, 8));
  if (kerb) {
    let mx = kerb.x + kerb.nx * METER_SPEC.setback, mz = kerb.z + kerb.nz * METER_SPEC.setback;
    // (On the walk, docs/137b: furnitureWalkSpot carries it there, or refuses it on the roadway.)
    const onWalk = typeof furnitureWalkSpot === "function" && !(typeof walks1218Off === "function" && walks1218Off("furniture")) ? furnitureWalkSpot(mx, mz) : [mx, mz];
    if (onWalk) { mx = onWalk[0]; mz = onWalk[1]; }
    if (onWalk && !insideCarriageway(mx, mz, 0.05) && !buildingAt(mx, mz)) {
      const top = pavementTopAt(mx, mz);
      return { x: mx, z: mz, y: (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(mx, mz),
        yaw: Math.atan2(-kerb.nx, -kerb.nz), ax: kerb.nz, az: -kerb.nx };
    }
  }
  const anchor = furnitureAnchor(item);
  return anchor ? { ...anchor, yaw: furnitureBearing(item, 0, anchor), ax: 1, az: 0 } : null;
}
function addParkingMeters(records) {
  const singles = [], kiosks = [];
  for (const item of records) {
    if (!item?.p) continue;
    const spot = meterSpot(item);
    if (!spot) continue;
    (item.meter_type === "pay_station" ? kiosks : singles).push({ item, spot });
  }
  const dummy = new THREE.Object3D();
  const metal = poleMetal(new THREE.MeshStandardMaterial({ color: 0x3d4247, roughness: 0.45, metalness: 0.6 }));
  if (singles.length) {
    const heads = singles.reduce((n, r) => n + Math.max(1, Math.min(2, r.item.heads || 1)), 0);
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.045, 1, 8), metal, singles.length);
    const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(...METER_SPEC.head),
      new THREE.MeshStandardMaterial({ color: 0x5b6267, roughness: 0.5, metalness: 0.45 }), heads);
    const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(METER_SPEC.head[0] + 0.01, 0.06, METER_SPEC.head[2] + 0.01),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }), heads);
    let h = 0;
    const colour = new THREE.Color();
    singles.forEach(({ item, spot }, i) => {
      dummy.position.set(spot.x, spot.y + METER_SPEC.post / 2, spot.z);
      dummy.rotation.set(0, spot.yaw, 0);
      dummy.scale.set(1, METER_SPEC.post, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
      const n = Math.max(1, Math.min(2, item.heads || 1));
      for (let k = 0; k < n; k += 1) {
        const along = n === 2 ? (k ? 0.13 : -0.13) : 0;
        const hx = spot.x + spot.ax * along, hz = spot.z + spot.az * along;
        dummy.scale.set(1, 1, 1);
        dummy.position.set(hx, spot.y + METER_SPEC.post + METER_SPEC.head[1] / 2, hz);
        dummy.updateMatrix();
        bodies.setMatrixAt(h, dummy.matrix);
        dummy.position.set(hx, spot.y + METER_SPEC.post + METER_SPEC.head[1] + 0.03, hz);
        dummy.updateMatrix();
        caps.setMatrixAt(h, dummy.matrix);
        caps.setColorAt(h, colour.setHex(METER_CAP_COLOURS[item.cap_color] ?? METER_CAP_COLOURS.grey));
        h += 1;
      }
    });
    for (const mesh of [posts, bodies, caps]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.userData = { surface: "furniture:parking_meter", source: "sfmta_parking_meters", liftedOntoGround: true };
      groups.furniture.add(mesh);
    }
    // The meters as the owner's Spawn meter (docs/city/models/spawn): a head on its own post, its
    // face to the pavement where the driver pays; a double head as two side by side.
    const spots = [];
    for (const { item, spot } of singles) {
      const n = Math.max(1, Math.min(2, item.heads || 1));
      for (let k = 0; k < n; k += 1) {
        const along = n === 2 ? (k ? 0.17 : -0.17) : 0;
        spots.push({ x: spot.x + spot.ax * along, y: spot.y, z: spot.z + spot.az * along, yaw: spot.yaw + Math.PI });
      }
    }
    placeStreetModelPair("spawn/parking-meter", spots, { group: groups.furniture, surface: "furniture:parking_meter", castShadow: true,
      swapM: STREET_OBJECT_SWAP_M, hide: [posts, bodies, caps] });
  }
  if (kiosks.length) {
    const kiosk = new THREE.InstancedMesh(new THREE.BoxGeometry(...METER_SPEC.kiosk), metal, kiosks.length);
    const screen = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.26, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x9fd3e6, roughness: 0.2, emissive: 0x1d3a45 }), kiosks.length);
    kiosks.forEach(({ spot }, i) => {
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(0, spot.yaw, 0);
      dummy.position.set(spot.x, spot.y + METER_SPEC.kiosk[1] / 2, spot.z);
      dummy.updateMatrix();
      kiosk.setMatrixAt(i, dummy.matrix);
      // The screen on the face to the pavement, where a driver stands to pay.
      const fx = -Math.sin(spot.yaw) * (METER_SPEC.kiosk[2] / 2 + 0.005), fz = -Math.cos(spot.yaw) * (METER_SPEC.kiosk[2] / 2 + 0.005);
      dummy.position.set(spot.x + fx, spot.y + 1.2, spot.z + fz);
      dummy.rotation.set(0, spot.yaw + Math.PI, 0);
      dummy.updateMatrix();
      screen.setMatrixAt(i, dummy.matrix);
    });
    for (const mesh of [kiosk, screen]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData = { surface: "furniture:parking_meter", source: "parking_pay_stations", liftedOntoGround: true };
      groups.furniture.add(mesh);
    }
  }
  return { single_space: singles.length, pay_stations: kiosks.length };
}

// ---- Muni's trolleybus wires ------------------------------------------------------------------
//
// The streets OpenStreetMap marks trolley_wire=yes carry Muni's overhead contact wires: a pair
// over each direction's lane (two wires, a trolley pole to each), about 5.6 m up, held by span
// wires strung between poles at the kerbs every forty metres or so. They are drawn as the power
// wires are -- thin dark lines -- with their span poles and the cross wires between them.
//: A span pole this close to one of the city's trolley poles is that pole.
const TROLLEY_POLE_SNAP_M = 9;
//: A span pole this close to another already standing is that pole.
const TROLLEY_POLE_SHARE_M = 6;
const TROLLEY = { height: 5.6, pair: 0.6, laneOffset: 2.4, onewayOffset: 1.4, span: 36, poleHeight: 7.6, crossAt: 6.6 };
//: Way ends this close are one node.
const TROLLEY_JOIN_M = 0.5;
//: A line's last span stands this far back from a junction it ends at, on the block, where
//: there are kerbs to stand its poles on (the junction's middle has none).
const TROLLEY_END_SPAN_BACK_M = 6;
//: Chestnut Street through the Marina hangs its wire from tall wooden poles at the back of the
//: pavement, with the street's name signs hung on them, not from the steel poles downtown. A
//: span is tied high on the pole, well over the contact wires, and pulled down taut to them.
const TROLLEY_WOOD_STREETS = new Set(["Chestnut Street"]);
const TROLLEY_WOOD_POLE = { height: 10.7, crossAt: 7.8, radius: 0.15 };
//: The span wire crosses this far over each contact wire, a hanger down to it: the span holds
//: the contact wires up, so it meets them, rather than passing a metre over their heads.
const TROLLEY_HANGER_M = 0.35;
//: Where the wires of two streets cross in a junction, Muni hangs a black steel frame (the
//: crossing) that carries both pairs: it reaches this far past the outermost crossing point.
const TROLLEY_FRAME_MARGIN_M = 0.25;
//: Crossings this close are one frame (a pair over a pair crosses at four points 0.6 m apart).
const TROLLEY_FRAME_CLUSTER_M = 1.2;
//: Wires crossing at less than this are one street's wires, not a crossing.
const TROLLEY_FRAME_MIN_DEG = 30;
//: A corner's name blades hang on the wooden pole nearest it on its side of the street, this
//: far off at most, this high up, off a bracket clear of the pole.
const TROLLEY_SIGN_REACH_M = 15;
const TROLLEY_SIGN_AT_M = 3.3;
//: On a street of wooden poles a span stands beside each corner the line passes (within this
//: of its middle), so there is a pole at the corner to hang the names on; the regular spans
//: within TROLLEY_CORNER_SPAN_GAP_M of it give way to it.
const TROLLEY_CORNER_REACH_M = 16;
const TROLLEY_CORNER_SPAN_GAP_M = 14;

function trolleyCornerStations(stations, path, lengths, spots) {
  // stations: distances along path (lengths: the distance at each vertex) where spans stand;
  // spots: [[x, z], ...] the corners' name posts. Returns the stations with one at each
  // corner the line passes, inside the first and last, and none within the gap of it.
  const first = stations[0], last = stations.at(-1);
  const corners = [];
  for (const [x, z] of spots) {
    let best = null;
    for (let i = 1; i < path.length; i += 1) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i];
      const len = lengths[i] - lengths[i - 1];
      if (len < 1e-6) continue;
      const t = Math.max(0, Math.min(len, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len));
      const d = Math.hypot(ax + (bx - ax) * t / len - x, az + (bz - az) * t / len - z);
      if (!best || d < best.d) best = { d, along: lengths[i - 1] + t };
    }
    if (best && best.d <= TROLLEY_CORNER_REACH_M && best.along > first && best.along < last) corners.push(best.along);
  }
  if (!corners.length) return stations;
  const kept = stations.filter((d, i) => i === 0 || i === stations.length - 1
    || corners.every((c) => Math.abs(c - d) >= TROLLEY_CORNER_SPAN_GAP_M));
  return kept.concat(corners).sort((a, b) => a - b);
}

function trolleyChains(paths) {
  // OpenStreetMap splits a street's wire into ways at every tag change, and a route that turns
  // the corner (Fillmore into Green) is two ways meeting at the junction. Drawn one way at a
  // time, each way's offset wires stop square at its end and the next way's start square at
  // its own: at a turn, the four wires end in the air across the junction. Ways meeting end to
  // end, where nothing else meets them, are one line -- two-way ways in either direction,
  // one-way ways only head to tail. paths: [{ path: [[x, z], ...], oneway }].
  // Returns [{ path, oneway, startOpen, endOpen }], open meaning nothing else meets that end.
  const keyOf = ([x, z]) => `${Math.round(x / TROLLEY_JOIN_M)},${Math.round(z / TROLLEY_JOIN_M)}`;
  const ends = new Map();
  paths.forEach((w, i) => {
    if (w.path.length < 2) return;
    for (const [at, end] of [[0, "start"], [w.path.length - 1, "end"]]) {
      const k = keyOf(w.path[at]);
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push({ i, end });
    }
  });
  const used = new Set();
  const partner = (i, end) => {
    const here = ends.get(keyOf(end === "start" ? paths[i].path[0] : paths[i].path.at(-1))) || [];
    if (here.length !== 2) return null;
    const other = here.find((e) => e.i !== i);
    if (!other || used.has(other.i) || paths[other.i].oneway !== paths[i].oneway) return null;
    if (paths[i].oneway && other.end === end) return null;  // head to head: opposite directions
    return other;
  };
  const degree = (pt) => (ends.get(keyOf(pt)) || []).length;
  const chains = [];
  paths.forEach((w, i) => {
    if (used.has(i) || w.path.length < 2) return;
    used.add(i);
    let path = w.path.slice();
    // Forward from the end, then back from the start.
    for (let cur = { i, end: "end" }, next; (next = partner(cur.i, cur.end));) {
      used.add(next.i);
      const p = paths[next.i].path;
      const along = next.end === "start" ? p : p.slice().reverse();
      path = path.concat(along.slice(1));
      cur = { i: next.i, end: next.end === "start" ? "end" : "start" };
    }
    for (let cur = { i, end: "start" }, next; (next = partner(cur.i, cur.end));) {
      used.add(next.i);
      const p = paths[next.i].path;
      const along = next.end === "end" ? p : p.slice().reverse();
      path = along.slice(0, -1).concat(path);
      cur = { i: next.i, end: next.end === "end" ? "start" : "end" };
    }
    chains.push({ path, oneway: w.oneway, wood: Boolean(w.wood),
      startOpen: degree(path[0]) <= 1, endOpen: degree(path.at(-1)) <= 1 });
  });
  return chains;
}

function mitredOffsets(path) {
  // Each vertex's offset direction and length: the mean of the two segments' left normals,
  // lengthened so an offset line keeps its distance through the bend (at most twice, so a
  // hairpin does not throw a wire across the street). [[nx, nz, scale], ...]
  const normals = [];
  for (let i = 1; i < path.length; i += 1) {
    const dx = path[i][0] - path[i - 1][0], dz = path[i][1] - path[i - 1][1];
    const len = Math.hypot(dx, dz) || 1;
    normals.push([-dz / len, dx / len]);
  }
  return path.map((_, i) => {
    const a = normals[Math.max(0, i - 1)], b = normals[Math.min(normals.length - 1, i)];
    let mx = a[0] + b[0], mz = a[1] + b[1];
    const m = Math.hypot(mx, mz);
    if (m < 1e-6) return [a[0], a[1], 1];
    mx /= m; mz /= m;
    const cosHalf = mx * a[0] + mz * a[1];
    return [mx, mz, Math.min(2, 1 / Math.max(cosHalf, 0.5))];
  });
}

function trolleySpanStations(length, startOpen, endOpen) {
  // Distances along a line where its span wires cross: every TROLLEY.span metres, the first
  // and last on the block -- at an open end, at the end itself (the wire ends on that span);
  // at a junction, TROLLEY_END_SPAN_BACK_M short of it -- so no length of wire hangs past its
  // last support.
  const first = startOpen ? 0 : TROLLEY_END_SPAN_BACK_M;
  const last = length - (endOpen ? 0 : TROLLEY_END_SPAN_BACK_M);
  if (last <= first) return [length / 2];
  const stations = [];
  for (let d = first; d < last - TROLLEY.span / 4; d += TROLLEY.span) stations.push(d);
  stations.push(last);
  return stations;
}

//: At a junction where more than two ways meet (Chestnut crossing Fillmore, where Fillmore also
//: splits into two one-way ways), no ways are chained into one line, so each way's wires stopped
//: at the junction's middle, a few metres short of the wires going on across it: broken over the
//: middle of the street. A wire end there is joined to the nearest wire end of another way going
//: on nearly straight (within TROLLEY_LINK_DEG) and at most TROLLEY_LINK_M away -- the crossing
//: Muni hangs through the junction.
//:
//: The wires go on a pair to a pair, each in its place across the street. Joined one wire at a
//: time, nearest first, a one-way pair coming into a two-way street's pair a little to one side
//: (Fillmore's northbound pair, 1.1 and 1.7 m off its middle, into the pair at 2.07 and 2.67)
//: took the two nearest ends first (1.7 to 2.07) and the other wire went over it to the far
//: one: the pair crossed in the air, one wire dropping out of it across the other -- at 21
//: junctions of the corridor (Chestnut and Fillmore, Columbus, Van Ness, Market).
const TROLLEY_LINK_DEG = 40;
const TROLLEY_LINK_M = 5;
function trolleyJunctionLinks(ends) {
  // ends: [{ node, chain, x, z, dx, dz }] -- each wire's end at a junction, with (dx, dz) the
  // unit direction from the junction back along its own way. Returns [[i, j], ...] index pairs
  // to join, each end in one pair at most: a way's ends taken two at a time in their order
  // across the street (its wire pairs), each pair joined to the pair of a way going on across
  // that is nearest, first wire to first wire and second to second -- or, where the way going
  // on is turned so far that those two would cross (a pair jogging sideways over Market
  // Street), the other way round.
  const straight = -Math.cos(TROLLEY_LINK_DEG * Math.PI / 180);
  const byWay = new Map();
  ends.forEach((e, i) => {
    const key = `${e.node}|${e.chain}`;
    if (!byWay.has(key)) byWay.set(key, []);
    byWay.get(key).push(i);
  });
  const ways = [...byWay.values()];
  const options = [];
  for (let g = 0; g < ways.length; g += 1) {
    for (let h = g + 1; h < ways.length; h += 1) {
      const a = ends[ways[g][0]], b = ends[ways[h][0]];
      if (a.node !== b.node || a.chain === b.chain) continue;
      if (a.dx * b.dx + a.dz * b.dz > straight) continue;   // not going on across the junction
      // Across the street: to the left of the first way, the same measure for both ways.
      const across = (i) => ends[i].x * -a.dz + ends[i].z * a.dx;
      // Two at a time (a wire left over on its own, if there is one, goes alone).
      const pairsOf = (list) => {
        const sorted = list.slice().sort((p, q) => across(p) - across(q));
        const out = [];
        for (let k = 0; k < sorted.length; k += 2) out.push(sorted.slice(k, k + 2));
        return out;
      };
      const side = (p, q, r) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
      const crossed = ([a0, a1], [b0, b1]) => {
        if (a1 === undefined) return false;
        const [p, q, r, t] = [a0, b0, a1, b1].map((i) => ends[i]);
        return side(p, q, r) * side(p, q, t) < 0 && side(r, t, p) * side(r, t, q) < 0;
      };
      for (const pa of pairsOf(ways[g])) {
        for (const order of pairsOf(ways[h])) {
          if (order.length !== pa.length) continue;
          const pb = crossed(pa, order) ? [order[1], order[0]] : order;
          const gaps = pa.map((a, n) => Math.hypot(ends[a].x - ends[pb[n]].x, ends[a].z - ends[pb[n]].z));
          if (Math.max(...gaps) <= TROLLEY_LINK_M) options.push({ gap: gaps.reduce((t, d) => t + d, 0) / gaps.length, pa, pb });
        }
      }
    }
  }
  options.sort((p, q) => p.gap - q.gap);
  const used = new Set(), links = [];
  for (const { pa, pb } of options) {
    if ([...pa, ...pb].some((i) => used.has(i))) continue;
    for (let n = 0; n < pa.length; n += 1) {
      used.add(pa[n]); used.add(pb[n]);
      links.push([Math.min(pa[n], pb[n]), Math.max(pa[n], pb[n])]);
    }
  }
  return links;
}

//: Overhead wire never turns a corner sharply in the air: it rounds it in a curve of short
//: chords, each held out to a pole on the outside of the turn by a pull-off wire. A bend
//: sharper than TROLLEY_BEND_DEG is drawn so, on a curve of about TROLLEY_CURVE_R_M.
const TROLLEY_BEND_DEG = 20;
const TROLLEY_CURVE_R_M = 9;
//: The pull-off pole stands at the kerb about this far out from the bend's apex.
const TROLLEY_PULL_OFF_M = 9;
function filletTrolleyPath(path) {
  // path: [[x, z], ...]. Returns { path, bends: [{ apex, out, from, to }] }: each bend
  // sharper than TROLLEY_BEND_DEG replaced by an arc (indices from..to in the new path), with
  // out the unit vector to the outside of the turn.
  const out = [path[0]], bends = [];
  for (let i = 1; i < path.length - 1; i += 1) {
    const [px, pz] = path[i - 1], [cx, cz] = path[i], [nx, nz] = path[i + 1];
    const l0 = Math.hypot(cx - px, cz - pz), l1 = Math.hypot(nx - cx, nz - cz);
    if (l0 < 1e-6 || l1 < 1e-6) { out.push(path[i]); continue; }
    const d0 = [(cx - px) / l0, (cz - pz) / l0], d1 = [(nx - cx) / l1, (nz - cz) / l1];
    const turn = Math.acos(Math.max(-1, Math.min(1, d0[0] * d1[0] + d0[1] * d1[1])));
    if (turn < TROLLEY_BEND_DEG * Math.PI / 180) { out.push(path[i]); continue; }
    const t = Math.min(TROLLEY_CURVE_R_M * Math.tan(turn / 2), 0.45 * l0, 0.45 * l1);
    const r = t / Math.tan(turn / 2);
    const left = [-d0[1], d0[0]], side = d1[0] * left[0] + d1[1] * left[1] >= 0 ? 1 : -1;
    const inside = [left[0] * side, left[1] * side];
    const A = [cx - d0[0] * t, cz - d0[1] * t], B = [cx + d1[0] * t, cz + d1[1] * t];
    const C = [A[0] + inside[0] * r, A[1] + inside[1] * r];
    const steps = Math.max(3, Math.ceil(turn / (15 * Math.PI / 180)));
    const a0 = Math.atan2(A[1] - C[1], A[0] - C[0]);
    const rot = (sign) => [C[0] + Math.cos(a0 + sign * turn) * r, C[1] + Math.sin(a0 + sign * turn) * r];
    const sign = Math.hypot(...[0, 1].map((k) => rot(1)[k] - B[k])) < Math.hypot(...[0, 1].map((k) => rot(-1)[k] - B[k])) ? 1 : -1;
    const from = out.length;
    for (let k = 0; k <= steps; k += 1) {
      const a = a0 + sign * turn * (k / steps);
      out.push([C[0] + Math.cos(a) * r, C[1] + Math.sin(a) * r]);
    }
    const ox = d0[0] - d1[0], oz = d0[1] - d1[1], ol = Math.hypot(ox, oz) || 1;
    bends.push({ apex: [cx, cz], out: [ox / ol, oz / ol], from, to: out.length - 1 });
  }
  out.push(path.at(-1));
  return { path: out, bends };
}

function trolleyCrossingFrames(segs) {
  // segs: [{ node, a: [x, z], b: [x, z] }] -- the wires in and through a junction. Where wires
  // of two streets cross (at more than TROLLEY_FRAME_MIN_DEG), the crossing points close
  // together are one frame. Returns [{ x, z, ux, uz, hu, hv }]: the centre, the first street's
  // direction, and the half-lengths along it and across it.
  const byNode = new Map();
  for (const seg of segs) {
    if (!byNode.has(seg.node)) byNode.set(seg.node, []);
    byNode.get(seg.node).push(seg);
  }
  const sharp = Math.cos(TROLLEY_FRAME_MIN_DEG * Math.PI / 180);
  const frames = [];
  for (const list of byNode.values()) {
    const points = [];
    for (let i = 0; i < list.length; i += 1) {
      const [ax, az] = list[i].a, [bx, bz] = list[i].b;
      const rx = bx - ax, rz = bz - az, rl = Math.hypot(rx, rz);
      if (rl < 1e-6) continue;
      for (let j = i + 1; j < list.length; j += 1) {
        const [cx, cz] = list[j].a, [dx, dz] = list[j].b;
        const sx = dx - cx, sz = dz - cz, sl = Math.hypot(sx, sz);
        if (sl < 1e-6 || Math.abs(rx * sx + rz * sz) / (rl * sl) > sharp) continue;
        const den = rx * sz - rz * sx;
        const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        points.push({ x: ax + rx * t, z: az + rz * t, ux: rx / rl, uz: rz / rl });
      }
    }
    const clusters = [];
    for (const pt of points) {
      const home = clusters.find((c) => c.some((q) => Math.hypot(q.x - pt.x, q.z - pt.z) < TROLLEY_FRAME_CLUSTER_M));
      if (home) home.push(pt); else clusters.push([pt]);
    }
    for (const c of clusters) {
      const { ux, uz } = c[0];
      const along = c.map((q) => q.x * ux + q.z * uz), across = c.map((q) => -q.x * uz + q.z * ux);
      const ma = (Math.min(...along) + Math.max(...along)) / 2, mc = (Math.min(...across) + Math.max(...across)) / 2;
      frames.push({ x: ma * ux - mc * uz, z: ma * uz + mc * ux, ux, uz,
        hu: (Math.max(...along) - Math.min(...along)) / 2 + TROLLEY_FRAME_MARGIN_M,
        hv: (Math.max(...across) - Math.min(...across)) / 2 + TROLLEY_FRAME_MARGIN_M });
    }
  }
  return frames;
}

function addTrolleyWires(records, lightRows = [], nameBlades = []) {
  const segments = [], poles = [];
  // The wires in and through each junction, for the crossing frames.
  const junctionWires = [];
  // Muni's span wires hang from the city's trolley poles, which carry streetlights and are in
  // its layer (TP-*): a span pole falling near one is that pole, already standing.
  const trolleyLights = lightRows.filter((row) => String(row.item.pole_type || "").startsWith("TP-"));
  const standing = (x, z) => {
    let best = null;
    for (const row of trolleyLights) {
      const d = Math.hypot(row.anchor.x - x, row.anchor.z - z);
      if (d < TROLLEY_POLE_SNAP_M && (!best || d < best.d)) best = { d, row };
    }
    return best && best.row;
  };
  // Each way places its own span poles, so a street mapped as two one-way ways, and every
  // junction where ways meet, stood a second pole a few metres from the first. A span pole
  // falling this close to one already standing hangs from that one.
  const placedPoles = new Map();
  const cellOf = (x, z) => `${Math.floor(x / TROLLEY_POLE_SHARE_M)},${Math.floor(z / TROLLEY_POLE_SHARE_M)}`;
  const standingSpanPole = (x, z) => {
    const cx = Math.floor(x / TROLLEY_POLE_SHARE_M), cz = Math.floor(z / TROLLEY_POLE_SHARE_M);
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
      for (const pole of placedPoles.get(`${cx + dx},${cz + dz}`) || []) {
        if (Math.hypot(pole.x - x, pole.z - z) < TROLLEY_POLE_SHARE_M) return pole;
      }
    }
    return null;
  };
  const groundAt = (x, z) => groundLiftAt(x, z) + ROAD_TOP_M;
  const supportAt = (x, z, reach, wood = false) => {
    // Where a wire is tied off near (x, z): the city's trolley pole, a span pole already
    // standing, or a new pole at the kerb -- a tall wooden one on the streets that have them.
    // [x, y, z] of the tie, or null where none can stand.
    const kerb = streetSquareKerb(nearestKerbAt(x, z, reach));
    if (!kerb) return null;
    let qx = kerb.x + kerb.nx * 0.5, qz = kerb.z + kerb.nz * 0.5;
    if (buildingAt(qx, qz) || insideCarriageway(qx, qz, 0.05)) return null;
    // (A kerb no island was built along -- where one was said to be, or the fill's asphalt -- is
    // the roadway's: the pole goes onto the island built beside it, or is not stood. docs/135a.)
    if (typeof kbStaleGround === "function" && kbStaleGround(qx, qz)) {
      const t = typeof kbTransfer === "function" ? kbTransfer(qx, qz) : null;
      if (!t?.island) return null;
      qx = t.x; qz = t.z;
    }
    const real = standing(qx, qz);
    if (real) return [real.anchor.x, real.anchor.y + TROLLEY.crossAt, real.anchor.z];
    const shared = standingSpanPole(qx, qz);
    if (shared) return [shared.x, shared.y + (shared.wood ? TROLLEY_WOOD_POLE.crossAt : TROLLEY.crossAt), shared.z];
    const top = pavementTopAt(qx, qz);
    const y = (top === undefined ? ROAD_TOP_M + KERB_FALLBACK : top) + groundLiftAt(qx, qz);
    const pole = { x: qx, y, z: qz, wood };
    poles.push(pole);
    const key = cellOf(qx, qz);
    if (!placedPoles.has(key)) placedPoles.set(key, []);
    placedPoles.get(key).push(pole);
    return [qx, y + (wood ? TROLLEY_WOOD_POLE.crossAt : TROLLEY.crossAt), qz];
  };
  const spanAt = (px, pz, nx, nz, offsets, wood) => {
    // A span wire across the street at (px, pz), between poles at the kerbs either side: down
    // from the pole on the left (+n) to just over the leftmost contact wire, across over each
    // of them with a hanger down to it, and up to the pole on the right.
    const ends = [1, -1].map((side) => supportAt(px + nx * side * 7, pz + nz * side * 7, 6, wood));
    if (!ends[0] || !ends[1]) return false;
    let from = ends[0];
    for (const o of offsets.slice().sort((a, b) => b - a)) {
      const x = px + nx * o, z = pz + nz * o, y = groundAt(x, z) + TROLLEY.height;
      const over = [x, y + TROLLEY_HANGER_M, z];
      segments.push(...from, ...over, ...over, x, y, z);
      from = over;
    }
    segments.push(...from, ...ends[1]);
    return true;
  };
  const projected = records.map((wire) => ({
    oneway: Boolean(wire.oneway),
    wood: TROLLEY_WOOD_STREETS.has(wire.name),
    path: (wire.points || []).map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; }),
  }));
  // The corners' name blades, by corner: hung on the wooden poles once the wires are up.
  const corners = new Map();
  for (const row of nameBlades) {
    if (!row.p) continue;
    const id = String(row.id || "").replace(/:\d+$/, "");
    if (!corners.has(id)) corners.set(id, []);
    corners.get(id).push(row);
  }
  const cornerSpots = [...corners.values()].map((rows) => { const [x, y] = xy(rows[0].p[0], rows[0].p[1]); return [x, -y]; });
  const junctionEnds = [];
  const nodeOf = ([x, z]) => `${Math.round(x / TROLLEY_JOIN_M)},${Math.round(z / TROLLEY_JOIN_M)}`;
  for (const [chainIndex, chain] of trolleyChains(projected).entries()) {
    const cleaned = chain.path.filter((pt, i, all) => i === 0 || Math.hypot(pt[0] - all[i - 1][0], pt[1] - all[i - 1][1]) >= 0.5);
    if (cleaned.length < 2) continue;
    const { path, bends } = filletTrolleyPath(cleaned);
    const offsets = chain.oneway
      ? [TROLLEY.onewayOffset - TROLLEY.pair / 2, TROLLEY.onewayOffset + TROLLEY.pair / 2]
      : [-TROLLEY.laneOffset - TROLLEY.pair / 2, -TROLLEY.laneOffset + TROLLEY.pair / 2,
         TROLLEY.laneOffset - TROLLEY.pair / 2, TROLLEY.laneOffset + TROLLEY.pair / 2];
    const mitres = mitredOffsets(path);
    const at = (i, o) => [path[i][0] + mitres[i][0] * mitres[i][2] * o, path[i][1] + mitres[i][1] * mitres[i][2] * o];
    // The ends of this line at a junction, and the reach of a crossing frame from them.
    const junctions = [[chain.startOpen, chain.path[0]], [chain.endOpen, chain.path.at(-1)]]
      .filter(([open]) => !open).map(([, pt]) => ({ node: nodeOf(pt), x: pt[0], z: pt[1] }));
    const lengths = [0];
    for (let i = 1; i < path.length; i += 1) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i];
      const len = Math.hypot(bx - ax, bz - az);
      lengths.push(lengths[i - 1] + len);
      const steps = Math.max(1, Math.ceil(len / 12));
      for (const o of offsets) {
        const a = at(i - 1, o), b = at(i, o);
        for (let k = 0; k < steps; k += 1) {
          const t0 = k / steps, t1 = (k + 1) / steps;
          const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
          const p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
          segments.push(p0[0], groundAt(...p0) + TROLLEY.height, p0[1], p1[0], groundAt(...p1) + TROLLEY.height, p1[1]);
          for (const j of junctions) {
            if (Math.hypot(p0[0] - j.x, p0[1] - j.z) < 20 || Math.hypot(p1[0] - j.x, p1[1] - j.z) < 20) {
              junctionWires.push({ node: j.node, a: p0, b: p1 });
            }
          }
        }
      }
    }
    // Wire ends at a junction, joined to the wires going on across it once every line is laid.
    for (const [open, i, j] of [[chain.startOpen, 0, 1], [chain.endOpen, path.length - 1, path.length - 2]]) {
      if (open) continue;
      const dx = path[j][0] - path[i][0], dz = path[j][1] - path[i][1], l = Math.hypot(dx, dz) || 1;
      for (const o of offsets) {
        const [x, z] = at(i, o);
        junctionEnds.push({ node: nodeOf(chain.path[i === 0 ? 0 : chain.path.length - 1]), chain: chainIndex, x, z, dx: dx / l, dz: dz / l });
      }
    }
    // Each curve hangs from a pole on the outside of its turn: a pull-off wire from the pole to
    // every wire at each of the curve's inner points. Where no pole can stand there, a span
    // across the street at either end of the curve holds it instead.
    for (const bend of bends) {
      const reach = TROLLEY.laneOffset + TROLLEY_PULL_OFF_M;
      const tie = supportAt(bend.apex[0] + bend.out[0] * reach, bend.apex[1] + bend.out[1] * reach, 7, chain.wood)
        || supportAt(bend.apex[0] + bend.out[0] * reach, bend.apex[1] + bend.out[1] * reach, 12, chain.wood);
      if (tie) {
        for (let k = bend.from + 1; k < bend.to; k += 1) {
          for (const o of offsets) {
            const w = at(k, o);
            segments.push(...tie, w[0], groundAt(...w) + TROLLEY.height, w[1]);
          }
        }
        continue;
      }
      for (const k of [bend.from, bend.to]) {
        const j = Math.min(path.length - 1, Math.max(1, k));
        const dx = path[j][0] - path[j - 1][0], dz = path[j][1] - path[j - 1][1], l = Math.hypot(dx, dz) || 1;
        spanAt(path[k][0], path[k][1], -dz / l, dx / l, offsets, chain.wood);
      }
    }
    // Span wires along the line, the first and last where they hold its ends -- and on a street
    // of wooden poles, one beside each corner.
    let seg = 1;
    const stations = trolleySpanStations(lengths.at(-1), chain.startOpen, chain.endOpen);
    for (const d of chain.wood ? trolleyCornerStations(stations, path, lengths, cornerSpots) : stations) {
      while (seg < path.length - 1 && lengths[seg] < d) seg += 1;
      const [ax, az] = path[seg - 1], [bx, bz] = path[seg];
      const len = lengths[seg] - lengths[seg - 1] || 1;
      const ux = (bx - ax) / len, uz = (bz - az) / len, t = d - lengths[seg - 1];
      spanAt(ax + ux * t, az + uz * t, -uz, ux, offsets, chain.wood);
    }
  }
  let links = 0;
  for (const [i, j] of trolleyJunctionLinks(junctionEnds)) {
    const a = junctionEnds[i], b = junctionEnds[j];
    segments.push(a.x, groundAt(a.x, a.z) + TROLLEY.height, a.z, b.x, groundAt(b.x, b.z) + TROLLEY.height, b.z);
    junctionWires.push({ node: a.node, a: [a.x, a.z], b: [b.x, b.z] });
    links += 1;
  }
  // The crossings: a black steel frame where two streets' wires cross, four bars round the
  // crossing points, just over the wires.
  const frames = trolleyCrossingFrames(junctionWires);
  if (frames.length) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x141617, roughness: 0.6, metalness: 0.6 }), frames.length * 4);
    const dummy = new THREE.Object3D();
    let n = 0;
    for (const f of frames) {
      const y = groundAt(f.x, f.z) + TROLLEY.height + 0.05;
      const yaw = Math.atan2(-f.uz, f.ux);
      for (const [du, dv, long] of [[0, f.hv, true], [0, -f.hv, true], [f.hu, 0, false], [-f.hu, 0, false]]) {
        dummy.position.set(f.x + f.ux * du - f.uz * dv, y, f.z + f.uz * du + f.ux * dv);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(long ? 2 * f.hu + 0.07 : 0.07, 0.09, long ? 0.07 : 2 * f.hv + 0.07);
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
        n += 1;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData = { surface: "furniture:trolley_wire", source: "openstreetmap", part: "crossing_frame" };
    groups.furniture.add(mesh);
  }
  // The corners' name blades, hung on the wooden poles: each corner's on the pole nearest it on
  // its own side of the street, off a bracket.
  const woodPoles = poles.filter((pole) => pole.wood);
  const signSinks = new Map(), hung = new Set();
  let blades = 0;
  for (const rows of corners.values()) {
    const [cx, cy] = xy(rows[0].p[0], rows[0].p[1]), cz = -cy;
    let best = null;
    for (const pole of woodPoles) {
      const d = Math.hypot(pole.x - cx, pole.z - cz);
      if (d > TROLLEY_SIGN_REACH_M || hung.has(pole) || (best && d >= best.d)) continue;
      const across = [0.25, 0.5, 0.75].some((t) => insideCarriageway(cx + (pole.x - cx) * t, cz + (pole.z - cz) * t, 0));
      if (!across) best = { d, pole };
    }
    if (!best) continue;
    const pole = best.pole;
    hung.add(pole);
    rows.sort((a, b) => (a.blade ?? 0) - (b.blade ?? 0)).forEach((row, k) => {
      const slot = plateSlot(row);
      const yaw = furnitureBearing(row, 0, pole);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw), nx = Math.sin(yaw), nz = Math.cos(yaw);
      const bottom = pole.y + TROLLEY_SIGN_AT_M + k * (slot.h + 0.12), top = bottom + slot.h;
      const out = TROLLEY_WOOD_POLE.radius + 0.06 + slot.w / 2;
      const bx = pole.x + rx * out, bz = pole.z + rz * out;
      if (!signSinks.has(slot.atlas)) signSinks.set(slot.atlas, newSink());
      const sink = signSinks.get(slot.atlas);
      for (const side of [1, -1]) {
        const fx = bx + nx * side * BLADE_FACE_OFFSET_M, fz = bz + nz * side * BLADE_FACE_OFFSET_M;
        const sx = rx * side * slot.w / 2, sz = rz * side * slot.w / 2;
        const base = sink.positions.length / 3;
        sink.positions.push(fx - sx, bottom, fz - sz, fx + sx, bottom, fz + sz, fx + sx, top, fz + sz, fx - sx, top, fz - sz);
        sink.uvs.push(slot.u0, slot.v0, slot.u1, slot.v0, slot.u1, slot.v1, slot.u0, slot.v1);
        sink.colours.push(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
        sink.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      // The bracket it hangs from: out from the pole along its top edge.
      segments.push(pole.x + rx * TROLLEY_WOOD_POLE.radius, top + 0.04, pole.z + rz * TROLLEY_WOOD_POLE.radius,
        pole.x + rx * (out + slot.w / 2), top + 0.04, pole.z + rz * (out + slot.w / 2));
      blades += 1;
    });
  }
  for (const [atlas, sink] of signSinks) {
    const mesh = flushSink(sink, plateMaterial(atlas), "furniture:sign_plate");
    if (mesh) groups.furniture.add(mesh);
  }
  if (segments.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x2c302f }));
    lines.userData = { surface: "furniture:trolley_wire", source: "openstreetmap" };
    groups.furniture.add(lines);
  }
  const steel = poles.filter((pole) => !pole.wood);
  for (const [list, geometry, material, height, surface] of [
    [steel, new THREE.CylinderGeometry(0.11, 0.15, 1, 10),
      poleMetal(new THREE.MeshStandardMaterial({ color: 0x4a5250, roughness: 0.55, metalness: 0.5 })), TROLLEY.poleHeight, "furniture:trolley_pole"],
    [woodPoles, new THREE.CylinderGeometry(TROLLEY_WOOD_POLE.radius * 0.8, TROLLEY_WOOD_POLE.radius * 1.15, 1, 10),
      new THREE.MeshStandardMaterial({ color: 0x5e4a36, roughness: 0.92, metalness: 0 }), TROLLEY_WOOD_POLE.height, "furniture:utility_pole"],
  ]) {
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    const dummy = new THREE.Object3D();
    list.forEach((pole, i) => {
      dummy.position.set(pole.x, pole.y + height / 2, pole.z);
      dummy.scale.set(1, height, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData = { surface, source: "openstreetmap", liftedOntoGround: true };
    groups.furniture.add(mesh);
    // A steel pole stands in a concrete footing (a wooden one is set straight in the ground).
    if (surface === "furniture:trolley_pole") { const foot = poleFootings(list.map((pole) => ({ x: pole.x, y: pole.y, z: pole.z, r: 0.15 })), surface, "openstreetmap"); if (foot) groups.furniture.add(foot); }
  }
  return { wire_segments: segments.length / 6, span_poles: poles.length, wood_poles: woodPoles.length,
    junction_links: links, crossing_frames: frames.length, pole_blades: blades };
}

//: A bus zone shorter than this, once cut back from the crossings, is not painted.
const BUS_ZONE_MIN_M = 6.0;
//: The pieces of a zone's kerb run that are a bus zone: never through a junction or over a
//: crossing (a zone ends before the crosswalk, and the next one starts after it), never where
//: the paint would leave the roadway, and all on one side -- the side most of the run is on.
//: The kerb snap can catch the cross street's kerb round a corner, and the strip's white edge
//: came out on the other side of the zone across the crosswalk.
function busZonePieces(run) {
  if (run.length < 2) return [];
  const mid = BUS_ZONE_WIDTH_M / 2;
  // The side: the way the paint goes off the run's direction of travel.
  const dx = run[run.length - 1].x - run[0].x, dz = run[run.length - 1].z - run[0].z;
  const sideOf = (k) => Math.sign(dx * -k.nz - dz * -k.nx) || 1;
  let left = 0;
  for (const k of run) left += sideOf(k) > 0 ? 1 : 0;
  const side = left * 2 >= run.length ? 1 : -1;
  const pieces = [];
  let piece = [];
  const length = (p) => p.reduce((sum, k, i) => sum + (i ? Math.hypot(k.x - p[i - 1].x, k.z - p[i - 1].z) : 0), 0);
  const flush = () => { if (piece.length >= 2 && length(piece) >= BUS_ZONE_MIN_M) pieces.push(piece); piece = []; };
  for (const k of run) {
    const px = k.x - k.nx * mid, pz = k.z - k.nz * mid;
    const ok = sideOf(k) === side && !insideJunctionBox(px, pz) && !onCrossingGround(px, pz, 0.4)
      && insideCarriageway(px, pz, 0);
    if (ok) piece.push(k); else flush();
  }
  flush();
  return pieces;
}

//: Two pieces of one street side's transit zone this close end to end are one zone (m).
const BUS_ZONE_JOIN_M = 4.0;
//: SFMTA lists a bus stop as several zones, split at a meter or a sign: on Lombard at Fillmore
//: a 13 m zone and a 3 m one with 3 m between them. Each was painted by itself, so the short
//: one fell under BUS_ZONE_MIN_M and the red stopped short of the crosswalk (2026-11-10). And
//: one zone listed again for each of its time windows was painted once per window.
function joinBusZones(records) {
  const metres = (p) => { const [x, y] = xy(p[0], p[1]); return [x, -y]; };
  const gap = (p, q) => { const a = metres(p), b = metres(q); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const seen = new Set();
  const groups = new Map();
  for (const record of records) {
    for (const line of record.lines || []) {
      if (!Array.isArray(line) || line.length < 2) continue;
      const key = JSON.stringify(line);
      if (seen.has(key)) continue;
      seen.add(key);
      const side = `${record.street_name || ""}|${record.side_of_street || ""}`;
      if (!groups.has(side)) groups.set(side, []);
      groups.get(side).push({ record, line: line.slice() });
    }
  }
  const out = [];
  for (const pieces of groups.values()) {
    let joined = true;
    while (joined) {
      joined = false;
      for (let i = 0; i < pieces.length && !joined; i += 1) {
        for (let j = i + 1; j < pieces.length && !joined; j += 1) {
          const a = pieces[i].line, b = pieces[j].line;
          const ends = [[a, b, gap(a[a.length - 1], b[0])], [a, b.slice().reverse(), gap(a[a.length - 1], b[b.length - 1])],
            [b, a, gap(b[b.length - 1], a[0])], [b.slice().reverse(), a, gap(b[0], a[0])]];
          const [first, second, d] = ends.reduce((m, e) => (e[2] < m[2] ? e : m));
          if (d > BUS_ZONE_JOIN_M) continue;
          pieces[i] = { record: pieces[i].record, line: first.concat(second) };
          pieces.splice(j, 1);
          joined = true;
        }
      }
    }
    for (const piece of pieces) out.push({ ...piece.record, lines: [piece.line] });
  }
  return out;
}

// ---- what the aerial photograph says (docs/imagery-truth.json, tools/build_imagery_truth.py) ----
//
// Some of what is painted here is inferred: a transit-red box in the road at every bus zone, a
// word at every stop. The photograph of the same ground has been looked at, thing by thing, and
// where it could see that something is not there, it is not drawn: of the Marina's 27 bus zones
// none has red paint in the road (16 are bare asphalt, 10 a pale concrete bus pad, one is under
// a tree), and 21 of its 270 road legends are not on the road. What the photograph could not
// see (a tree, a parked bus, deep shade) is left as it was.
// (``var``, and never set here: the ground is laid (module 18) before this line is reached, and
// asks for the file first.)
var IMAGERY_TRUTH, IMAGERY_TRUTH_ASKED;
//: The photograph's row for the thing of ``kind`` nearest (x, z), within ``reach`` m, or null.
function imageryVerdict(kind, x, z, reach = 6) {
  const rows = IMAGERY_TRUTH?.[kind];
  if (!rows) return null;
  let best = null, near = reach;
  for (const row of rows) { const d = Math.hypot(row.x - x, row.z - z); if (d < near) { near = d; best = row; } }
  return best;
}
//: The file, if it is of this page's ground: it carries one point both ways (longitude and
//: latitude, and the page's metres), and a page whose own map puts that point elsewhere is not
//: the page it was made for.
function loadImageryTruth() { return (IMAGERY_TRUTH_ASKED ||= readImageryTruth()); }
async function readImageryTruth() {
  try {
    const doc = await fetch(sharedAsset("imagery-truth.json"), { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null));
    if (doc?.schema !== "kerbside.imagery_truth/1" || !doc.check) return null;
    const [x, y] = xy(doc.check.lon, doc.check.lat);
    if (Math.hypot(x - doc.check.x, -y - doc.check.z) > 1.5) return null;
    IMAGERY_TRUTH = doc;
  } catch (error) { console.warn("kerbside: the photograph's verdicts did not load", error); }
  return IMAGERY_TRUTH || null;
}

const BUS_PAD_COLOUR = 0x77786f;
//: Whether a photographed concrete bus pad is drawn in the kerb lane (it is not: see addBusZonePaint).
const BUS_PADS_DRAWN = false;
function addBusZonePaint(records, plan = null) {
  // The red box in the roadway at a bus zone.
  records = joinBusZones(records);
  //
  // The curb beside it is already red -- every one of these carries curb_color red and is drawn
  // by the band pass above. What was missing is the part in the road: San Francisco marks its
  // transit stops with the curb lane itself in transit red, edged in white, so a driver can see
  // the zone from behind rather than having to read the kerb.
  const fill = { positions: [], index: [], at: [] };
  const border = { positions: [], index: [], at: [] };
  const pad = { positions: [], index: [], at: [] };
  let zones = 0;
  // Where the zone being painted stands: every vertex of it carries that (clipAt), so a
  // window's edge takes or leaves the zone whole and the words in it are never left on bare road.
  let zoneAt = [0, 0];
  const quad = (sink, ax, az, bx, bz, cx, cz, dx, dz, y) => {
    // Cut into a grid of small quads, and every corner stood on the ground here (the
    // mesh is marked as standing): the words laid in the zone are stood on it every half metre,
    // and on a hill a zone in long flat quads rose through them and took letters away.
    // Half a metre each way: settled on the road (BUS_ZONE_SETTLE_RULE), a zone two vertices
    // across let the road's crown come up through its middle in a jagged strip.
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
    const m = Math.max(2, Math.ceil(Math.hypot(dx - ax, dz - az) / 0.5));
    const at = (i, j) => {
      const s = i / n, t = j / m;
      const x = (ax * (1 - s) + bx * s) * (1 - t) + (dx * (1 - s) + cx * s) * t;
      const z = (az * (1 - s) + bz * s) * (1 - t) + (dz * (1 - s) + cz * s) * t;
      return [x, y + groundLiftAt(x, z), z];
    };
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < m; j += 1) {
        const base = sink.positions.length / 3;
        sink.positions.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j + 1));
        sink.at.push(zoneAt[0], zoneAt[1], zoneAt[0], zoneAt[1], zoneAt[0], zoneAt[1], zoneAt[0], zoneAt[1]);
        sink.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  };
  for (const record of records) {
    // Square to the street at every sample: the zone runs parallel to the road, never on the
    // diagonal a corner's segment end gives (streetSquareKerb).
    for (const raw of kerbRunsFor(record, BUS_ZONE_MAX_TURN_DEG).map((run) => run.map(streetSquareKerb))) {
      for (const run of busZonePieces(raw)) {
        if (run.length < 2) continue;
        // Beyond a bike lane along the kerb -- the bus pulls in across it -- or from the kerb:
        // decided once for the whole stretch, by most of it, so the red does not step out and
        // back for a block where a lane was found under a sample or two and none is drawn.
        const inLane = run.filter((k) => insideBikeLane(k.x - k.nx * 0.6, k.z - k.nz * 0.6)).length;
        // And from the kerb as drawn. The zone is snapped to the carriageway's edge; where the
        // pavement is built out past it (a bus bulb) the red lay half under the paving, and the
        // words in it were cut along the kerb. The build-out is read at each sample and the
        // middle one taken, so the edge stays straight.
        const builtOut = run.map((k) => {
          let t = 0;
          while (t < 2.5 && pavementSurfaceAt(k.x - k.nx * (t + 0.1), k.z - k.nz * (t + 0.1)) !== null) t += 0.1;
          return t;
        }).sort((p, q) => p - q)[Math.floor(run.length / 2)];
        const from = (inLane >= run.length * 0.6 ? BIKE_LANE_M + 0.35 : 0) + (builtOut > 0.15 ? builtOut : 0);
        // One rectangle a zone: along the street from the run's first kerb point to its last,
        // from the kerb line (the middle one of its points, so a point caught round a corner or
        // on a build-out does not tilt it) out the lane's width -- and the whole of it red, with
        // its white edge. Laid as a quad from each kerb point to the next, the zone followed
        // every wobble of the kerb: skewed where a point sat on the cross street's corner, in
        // pieces where a wedge was left out, and part of it up on the pavement (2026-11-17).
        const first = run[0], last = run[run.length - 1];
        const span = Math.hypot(last.x - first.x, last.z - first.z);
        if (span < BUS_ZONE_MIN_M) continue;
        const ux = (last.x - first.x) / span, uz = (last.z - first.z) / span;
        // Into the road: square to the street, on the side the kerb's own way in points.
        let px = -uz, pz = ux, facing = 0;
        for (const k of run) facing += -k.nx * px + -k.nz * pz;
        if (facing < 0) { px = -px; pz = -pz; }
        const lateral = run.map((k) => (k.x - first.x) * px + (k.z - first.z) * pz).sort((p, q) => p - q)[Math.floor(run.length / 2)];
        const near = lateral + from;
        const corner = (t, across) => [first.x + ux * t + px * across, first.z + uz * t + pz * across];
        // Only on the roadway: a rectangle most of which is not carriageway (the kerb line was
        // a pavement's far edge, or the wrong street's) is not painted at all.
        let onRoad = 0;
        const probes = [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.2], [0.5, 0.8], [0.15, 0.8], [0.85, 0.8]];
        for (const [f, g] of probes) { const [qx, qz] = corner(span * f, near + BUS_ZONE_WIDTH_M * g); if (insideCarriageway(qx, qz, 0)) onRoad += 1; }
        if (onRoad < probes.length - 1) continue;
        zones += 1;
        const [ax, az] = corner(0, near), [bx, bz] = corner(span, near);
        const [cx, cz] = corner(span, near + BUS_ZONE_WIDTH_M), [dx, dz] = corner(0, near + BUS_ZONE_WIDTH_M);
        zoneAt = [(ax + cx) / 2, (az + cz) / 2];
        // Looked for in the photograph: red only where it is red. Bare road is left bare, and so
        // is a concrete bus pad (BUS_PADS_DRAWN): drawn as one, a flat grey band in the kerb lane,
        // it read as a strip laid on the road by mistake (Chestnut at Fillmore, twice, 2026-11-22).
        // The stop's own box and words are laid as at any stop.
        const seen = imageryVerdict("bus_zones", zoneAt[0], zoneAt[1]);
        if (seen && seen.verdict !== "red") {
          zones -= 1;
          if (seen.verdict === "pad" && BUS_PADS_DRAWN) quad(pad, ax, az, bx, bz, cx, cz, dx, dz, BUS_ZONE_Y);
          continue;
        }
        // The zone's rectangle of asphalt, claimed on the paint plan as paint already down: a
        // stop's white box is not laid over it, and the stop's words go inside it.
        if (plan && span > 0.5) {
          // Between the zone's two lines -- the kerb and its white edge -- so its words are centred
          // between them, not across the edge line.
          const inner = BUS_ZONE_WIDTH_M - BUS_ZONE_BORDER_M, [qx, qz] = corner(span / 2, near + inner / 2);
          plan.claim({ kind: "zone", id: `zone:${zones}`, group: `zone:${zones}`, fixed: true, rank: 4,
            x: qx, z: qz, ux, uz, along: span / 2, across: inner / 2 });
        }
        quad(fill, ax, az, bx, bz, cx, cz, dx, dz, BUS_ZONE_Y);
        // The white edge: along the traffic side and across each end (the kerb side is the kerb).
        const w = BUS_ZONE_BORDER_M, far = near + BUS_ZONE_WIDTH_M;
        const edge = (t0, a0, t1, a1) => {
          const [e0x, e0z] = corner(t0, a0), [e1x, e1z] = corner(t1, a0), [e2x, e2z] = corner(t1, a1), [e3x, e3z] = corner(t0, a1);
          quad(border, e0x, e0z, e1x, e1z, e2x, e2z, e3x, e3z, BUS_ZONE_BORDER_Y);
        };
        edge(0, far - w, span, far);
        edge(0, near, w, far - w);
        edge(span - w, near, span, far - w);
      }
    }
  }
  const emit = (sink, color, name, roughness) => {
    if (!sink.positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(sink.positions, 3));
    geometry.setAttribute("clipAt", new THREE.Float32BufferAttribute(sink.at, 2));
    geometry.setIndex(sink.index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color, roughness, metalness: 0.0, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10,
    }));
    mesh.material.userData.wholeClip = true;
    // (The red ground and its border are paint; the pad is concrete.)
    if (name !== "bus_zone:pad") kbMarkRoadPaint(mesh.material, name === "bus_zone:border" ? "road-paint-fine" : "road-paint");
    mesh.userData = { surface: name, source: "sfmta_curb_zones", liftedOntoGround: true,
                      provenance: "official_transit_vehicle_loading_zone" };
    groups.furniture.add(mesh);
  };
  emit(fill, 0x8c2f2a, "bus_zone:fill", 0.9);
  emit(border, 0xf2f5ef, "bus_zone:border", 0.82);
  // A bus pad is old concrete in the kerb lane, a shade lighter than the asphalt and no lighter
  // than the pavement beside it: at 0xa7a8a1 it was the palest thing in the street, a white strip
  // where the photograph shows weathered grey (Chestnut at Fillmore, 2026-11-22).
  emit(pad, BUS_PAD_COLOUR, "bus_zone:pad", 0.95);
  return zones;
}

//: The marks that set out a metered space: at each of the city's single-space meters a white T on
//: the road at the parking lane's outer edge -- its bar along the lane, its stem towards the
//: kerb -- as San Francisco paints them where it meters (the owner, 2026-11-24: "the corner
//: shaped paint that marks parking ... drawn in the roadway where it exists"). Inferred from the
//: meter's record: the city publishes the meters, not the paint. None at a driveway, on a
//: painted kerb (a bus zone, a loading zone, a red kerb) or in a bike lane.
const STALL_MARK = { out_m: 2.4, bar_m: 0.6, stem_m: 0.5, line_m: 0.1, reach_m: 5 };
function addParkingStallMarks(records) {
  const positions = [], at = [], index = [];
  let marks = 0;
  const quad = (cx, cz, ux, uz, half, vx, vz, deep) => {
    // A rectangle ``half`` either way along (ux, uz) from (cx, cz) and ``deep`` along (vx, vz).
    const base = positions.length / 3;
    for (const [s, t] of [[-half, 0], [half, 0], [half, deep], [-half, deep]]) {
      const x = cx + ux * s + vx * t, z = cz + uz * s + vz * t;
      positions.push(x, BUS_ZONE_BORDER_Y + groundLiftAt(x, z), z); at.push(cx, cz);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (const record of records) {
    if (!record || !Array.isArray(record.p) || (record.meter_type && record.meter_type !== "single_space")) continue;
    const [mx, my] = xy(record.p[0], record.p[1]), mz = -my;
    const k = nearestKerbAt(mx, mz, STALL_MARK.reach_m);
    if (!k || !Number.isFinite(k.ax)) continue;
    // (At the kerb beside the meter, out into the road the width of a space.)
    const px = k.x - k.nx * STALL_MARK.out_m, pz = k.z - k.nz * STALL_MARK.out_m;
    if (!insideCarriageway(px, pz, 0) || !insideCarriageway(k.x - k.nx * 0.8, k.z - k.nz * 0.8, 0)) continue;
    if (kerbParking(k.x, k.z, k.ax, k.az, 0.6) !== null) continue;
    if (typeof insideBikeLane === "function" && (insideBikeLane(px, pz) || insideBikeLane(k.x - k.nx * 0.8, k.z - k.nz * 0.8))) continue;
    quad(px, pz, k.ax, k.az, STALL_MARK.bar_m / 2, k.nx, k.nz, STALL_MARK.line_m);
    quad(px + k.nx * STALL_MARK.line_m, pz + k.nz * STALL_MARK.line_m, k.ax, k.az, STALL_MARK.line_m / 2, k.nx, k.nz, STALL_MARK.stem_m);
    marks += 1;
  }
  if (!index.length) return 0;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("clipAt", new THREE.Float32BufferAttribute(at, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0xf2f5ef, roughness: 0.82, metalness: 0.0, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10,
  }));
  mesh.material.userData.wholeClip = true;
  kbMarkRoadPaint(mesh.material, "road-paint-fine");
  mesh.userData = { surface: "marking", kind: "parking_stall", source: "sfmta_parking_meters", liftedOntoGround: true, inferred: true,
                    provenance: "inferred_from_official_meter_inventory" };
  groups.furniture.add(mesh);
  return marks;
}

//: Two mapped shelters closer than this are one shelter that somebody mapped twice, or the two
//: halves of one structure. Shorter than a shelter is long, so a genuine pair at opposite kerbs
//: of a wide street both survive.
const SHELTER_CLUSTER_M = 15.0;

function dedupeByDistance(records, metres) {
  const kept = [];
  for (const item of records) {
    if (!item || !item.p || item.p.length < 2) continue;
    const [x, y] = xy(item.p[0], item.p[1]);
    const z = -y;
    if (kept.some((other) => Math.hypot(other.x - x, other.z - z) < metres)) continue;
    kept.push({ x, z, item });
  }
  return kept.map((row) => row.item);
}

// The city's streetlights (SFPUC's layer, scripts/ingest_streetlights.py), each drawn as its pole
// type is built in the SFPUC Streetlight Catalog: a standard steel or concrete pole of 25 to 30 ft
// with an upswept mast arm of 4 to 8 ft out over the road and a cobra head at its end; a fluted
// pole with an acorn pendant hanging from its arm; a 14 or 16 ft pedestrian pole with its lamp
// on top; Market Street's three-globe Path of Gold; Chinatown's twin lanterns.
const STREET_LIGHT_FINISHES = {
  galvanized_steel: 0x9ea3a2, concrete: 0xb8b3a8, wood: 0x5f4d3f, dark_blue_steel: 0x2d3a4b,
  aluminium: 0xb6babc, dark_steel: 0x383c3b, red_steel: 0x9a2b22,
};
//: Base radius of each form's shaft; it tapers to 0.6 of it at the top.
const STREET_LIGHT_SHAFT_R = { mast_arm: 0.13, pendant: 0.13, post_top: 0.08, trident: 0.16, twin_pendant: 0.12 };
const STREET_LIGHT_ARM_R = 0.045;

//: One light's parts in its own frame: x across, y up, z out over the road from the pole's foot.
//: shaft: its height; rods: arm pieces a to b; heads: cobra heads; globes: lamps (sx, sy their
//: radii); caps: the hat over a lamp.
function streetLightParts(form, height, arm) {
  const H = height, A = Math.max(1.2, arm || 0);
  const parts = { shaft: H, rods: [], heads: [], globes: [], caps: [] };
  if (form === "pendant") {
    // A horizontal arm from the pole's top, the acorn hung from its end.
    parts.shaft = H + 0.15;
    parts.rods.push({ a: [0, H + 0.05, 0], b: [0, H + 0.12, A] }, { a: [0, H + 0.12, A], b: [0, H - 0.22, A], r: 0.025 });
    parts.caps.push({ at: [0, H - 0.25, A], r: 0.26 });
    parts.globes.push({ at: [0, H - 0.62, A], sx: 0.22, sy: 0.36 });
  } else if (form === "post_top") {
    parts.shaft = H - 0.75;
    parts.globes.push({ at: [0, H - 0.38, 0], sx: 0.22, sy: 0.38 });
    parts.caps.push({ at: [0, H - 0.02, 0], r: 0.2 });
  } else if (form === "dome") {
    parts.shaft = H - 0.3;
    parts.globes.push({ at: [0, H - 0.22, 0], sx: 0.32, sy: 0.12 });
    parts.caps.push({ at: [0, H - 0.08, 0], r: 0.4 });
  } else if (form === "trident") {
    parts.shaft = H - 0.55;
    parts.rods.push({ a: [-0.75, H - 0.7, 0], b: [0.75, H - 0.7, 0] });
    for (const [x, y] of [[0, H - 0.2], [-0.75, H - 0.4], [0.75, H - 0.4]]) {
      parts.globes.push({ at: [x, y, 0], sx: 0.22, sy: 0.26 });
    }
  } else if (form === "twin_pendant") {
    for (const side of [-1, 1]) {
      parts.rods.push({ a: [0, H - 0.35, 0], b: [side * A, H - 0.15, 0] });
      parts.caps.push({ at: [side * A, H - 0.3, 0], r: 0.2 });
      parts.globes.push({ at: [side * A, H - 0.62, 0], sx: 0.16, sy: 0.3 });
    }
  } else {
    // The mast arm: from a bracket below the pole's top it sweeps up and out over the road -- a
    // backwards L -- to the cobra head, whose lens faces down at the street.
    parts.shaft = H - 0.35;
    const knee = [0, H - 0.2, Math.max(0.5, 0.35 * A)];
    parts.rods.push({ a: [0, H - 0.95, 0], b: knee }, { a: knee, b: [0, H, A] });
    parts.heads.push({ at: [0, H - 0.04, A + 0.32] });
  }
  return parts;
}

function communicationMast(item,headset) {
  if(headset)return true; // independently released Quest appearance remains unchanged
  const type=item.tags?.["tower:type"];
  return type!=="lighting" && (type==="communication" || item.mobile===true);
}
function parkLightingRecords(inferred,headset) {
  if(headset)return [];
  const records=[...(inferred.lighting_masts || []),...(inferred.comm_towers || []).filter(r=>r.tags?.["tower:type"]==="lighting")];
  const seen=new Set();
  return records.filter(r=>{if(seen.has(r.id))return false;seen.add(r.id);return true;}).map(r=>({...r,
    form:"mast_arm",finish:"galvanized_steel",height_m:Math.max(4,Math.min(20,parseFloat(r.height_m)||8)),arm_m:.8,
    dimension_basis:r.height_m ? "mapped_height" : "visual_lighting_prior_not_measured"}));
}
function courtEquipmentClear(x,z,ground) {
  return !(ground?.courts || []).some(c=>{
    const paint=courtPainter(c,null),[cx,cz]=paint.at(0,0),dx=x-cx,dz=z-cz;
    const a=-c.a, u=dx*Math.cos(a)+dz*Math.sin(a),v=-dx*Math.sin(a)+dz*Math.cos(a);
    return Math.abs(u)<c.l/2+.15 && Math.abs(v)<c.w/2+.15;
  });
}
//: Where the birds can sit up off the street: each street light the map has, at the top of its
//: arm or its pole, in this page's metres, with room for so many birds -- indexed in 32 m cells
//: (the living city's animals ask streetPerchesNear, through module 30 for an attached region).
var STREET_PERCH_CELL_M = 32, streetPerchGrid = new Map(), streetPerchCount = 0;
function streetPerchAdd(x, y, z, room) {
  if (![x, y, z].every(Number.isFinite)) return;
  const k = `${Math.floor(x / STREET_PERCH_CELL_M)}:${Math.floor(z / STREET_PERCH_CELL_M)}`;
  if (!streetPerchGrid.has(k)) streetPerchGrid.set(k, []);
  streetPerchGrid.get(k).push({ key: `lamp:${streetPerchCount++}`, x, y, z, room });
}
function streetPerchesNear(x, z, reach) {
  const out = [], c = STREET_PERCH_CELL_M, n = Math.ceil(reach / c);
  for (let i = Math.floor(x / c) - n; i <= Math.floor(x / c) + n; i += 1) for (let j = Math.floor(z / c) - n; j <= Math.floor(z / c) + n; j += 1)
    for (const q of streetPerchGrid.get(`${i}:${j}`) || []) if (Math.abs(q.x - x) <= reach && Math.abs(q.z - z) <= reach) out.push(q);
  return out;
}
//: A pole stands on a median, not in the lanes beside it. The city's lights down the middle of a
//: divided street are surveyed where its median is; the page's median is the divider it draws
//: (DIVIDER_BEDS, module 16), narrower than the city's and cut short of each crossing, and where
//: it was cut away or never raised the light was left standing in the road (79 of Lombard's 150,
//: 2026-12-02: "where I suspect road divider used to exist"). A pole on the roadway is moved to
//: the middle line of the nearest divider within POLE_MEDIAN.reach_m, at a place where the
//: divider is wide enough to hold it clear of both kerbs (clear_m each side); with no divider
//: near, to the nearest ground off the road; with neither, it is not drawn.
const POLE_MEDIAN = { reach_m: 9, along_m: 25, gap_m: 10, kerb_m: 16, clear_m: 0.4, road_slack_m: 0.15, step_m: 0.5 };
const poleMedianStats = { looked: 0, onRoad: 0, toMedian: 0, toKerb: 0, dropped: 0 };
//: The place on a divider's middle line nearest (x, z) where it is at least ``clear`` wide each
//: side: { x, z, top, d } or null. ``beds``: [{ pts: [[x, z]...], half: [...], top }].
function medianStandAt(x, z, beds, P = POLE_MEDIAN) {
  let best = null;
  for (const bed of beds || []) {
    const pts = bed.pts || [], half = bed.half || [];
    for (let i = 0; i + 1 < pts.length; i += 1) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
      if (!(L > 1e-6)) continue;
      const n = Math.max(1, Math.ceil(L / P.step_m));
      for (let k = 0; k <= n; k += 1) {
        const t = k / n, w = (half[i] ?? 0) + ((half[i + 1] ?? 0) - (half[i] ?? 0)) * t;
        if (w < P.clear_m) continue;
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        if (d <= P.reach_m && (!best || d < best.d)) best = { x: px, z: pz, top: bed.top, d };
      }
    }
  }
  return best;
}
//: Roadway on two opposite sides of (x, z), within ``gap_m`` in all: the strip between two
//: carriageways, which is drawn as road where no divider is drawn (module 18 fillRoadwayGaps).
function betweenRoads(x, z, P = POLE_MEDIAN) {
  for (let a = 0; a < 4; a += 1) {
    const ux = Math.cos(a * Math.PI / 4), uz = Math.sin(a * Math.PI / 4);
    let d1 = 0, d2 = 0;
    for (let d = P.step_m; d <= P.gap_m && !d1; d += P.step_m) if (insideCarriageway(x + ux * d, z + uz * d, 0)) d1 = d;
    if (!d1) continue;
    for (let d = P.step_m; d1 + d <= P.gap_m && !d2; d += P.step_m) if (insideCarriageway(x - ux * d, z - uz * d, 0)) d2 = d;
    if (d2) return true;
  }
  return false;
}
//: ``anchor`` ({x, y, z}) as a pole may stand: itself where it is off the roadway (and not in the
//: strip between two carriageways, unless on raised ground there); else on a divider; else at the
//: nearest ground off the road; else null.
function poleOffRoad(anchor) {
  poleMedianStats.looked += 1;
  const P = POLE_MEDIAN;
  poleOffRoad.how = "none";
  if (!anchor) return anchor;
  // (On the roadway beside an island built, or where an island was said to be and is not: onto
  // the island built, a hand in from its kerb. Module 15 kbTransfer, docs/134 and docs/135a.)
  const snap = typeof kbTransfer === "function" ? kbTransfer(anchor.x, anchor.z) : null;
  if (snap?.island && !snap.moved) { poleOffRoad.how = "on_island"; return anchor; }
  if (snap?.island) { kbStaleStats.furnitureMoved += 1; poleOffRoad.how = "to_island"; return { x: snap.x, z: snap.z, y: (pavementSurfaceAt?.(snap.x, snap.z) ?? anchor.y - groundLiftAt(anchor.x, anchor.z)) + groundLiftAt(snap.x, snap.z) }; }
  // ("Well on" raised ground -- a refuge, a bus island, a raised median: raised under it and
  // clear_m every way round it.)
  const raised = (x, z) => { if (typeof pavementSurfaceAt !== "function") return false; const top = pavementSurfaceAt(x, z); return top !== null && top !== undefined && top > ROAD_TOP_M + 0.05; };
  const wellOn = (x, z) => { const c = P.clear_m; return raised(x, z) && [[c, 0], [-c, 0], [0, c], [0, -c]].every(([dx, dz]) => raised(x + dx, z + dz)); };
  const onRoad = insideCarriageway(anchor.x, anchor.z, P.road_slack_m) || (typeof insideJunctionBox === "function" && insideJunctionBox(anchor.x, anchor.z))
    || Boolean(snap?.road);
  if (wellOn(anchor.x, anchor.z)) { poleOffRoad.how = "raised"; return anchor; }
  const between = !onRoad && betweenRoads(anchor.x, anchor.z);
  poleOffRoad.how = "off_road";
  if (!onRoad && !between) return anchor;
  poleMedianStats.onRoad += 1;
  if (between) poleMedianStats.between = (poleMedianStats.between || 0) + 1;
  const m = medianStandAt(anchor.x, anchor.z, typeof DIVIDER_BEDS !== "undefined" ? DIVIDER_BEDS : [], between ? { ...P, reach_m: P.along_m } : P);
  if (m) { poleMedianStats.toMedian += 1; poleOffRoad.how = "to_median"; return { x: m.x, z: m.z, y: m.top + groundLiftAt(m.x, m.z) }; }
  // (The nearest ground that is neither roadway nor the strip between carriageways.)
  let spot = null;
  for (let r = 1; r <= P.kerb_m && !spot; r += 1) for (let a = 0; a < 16; a += 1) {
    const x = anchor.x + Math.cos(a * Math.PI / 8) * r, z = anchor.z + Math.sin(a * Math.PI / 8) * r;
    if (insideCarriageway(x, z, P.clear_m) || (typeof insideJunctionBox === "function" && insideJunctionBox(x, z)) || buildingAt(x, z)) continue;
    if (pavementTopAt(x, z) === undefined || (!wellOn(x, z) && betweenRoads(x, z))) continue;
    if (typeof kbStaleIslandAt === "function" && kbStaleIslandAt(x, z)) continue;
    spot = [x, z]; break;
  }
  if (spot) {
    poleMedianStats.toKerb += 1; poleOffRoad.how = "to_kerb";
    return { x: spot[0], z: spot[1], y: pavementTopAt(spot[0], spot[1]) + groundLiftAt(spot[0], spot[1]) };
  }
  poleMedianStats.dropped += 1;
  return null;
}
const poleAnchorsPlaced = [];   // (for checks: where each light's foot was put)
window.kerbsidePoleMedians = () => ({ ...poleMedianStats, placed: poleAnchorsPlaced.length, onRoadNow: poleAnchorsPlaced.filter((a) => insideCarriageway(a.x, a.z, POLE_MEDIAN.road_slack_m)).length, sample: poleAnchorsPlaced.filter((a) => insideCarriageway(a.x, a.z, POLE_MEDIAN.road_slack_m)).slice(0, 6).map((a) => [+a.x.toFixed(1), +a.z.toFixed(1), window.kerbsidePoleWhy(a.x, a.z)]) });
window.kerbsidePolesPlaced = () => poleAnchorsPlaced.map((a) => ({ ...a }));   // (for checks: each light's foot and the rule that put it there)
window.kerbsidePoleWhy = (x, z) => {   // (for checks: how the rule reads one place)
  const top = typeof pavementSurfaceAt === "function" ? pavementSurfaceAt(x, z) : undefined;
  const m = medianStandAt(x, z, typeof DIVIDER_BEDS !== "undefined" ? DIVIDER_BEDS : []);
  return { road: insideCarriageway(x, z, POLE_MEDIAN.road_slack_m), box: typeof insideJunctionBox === "function" && insideJunctionBox(x, z), top: top ?? null, roadTop: ROAD_TOP_M, median: m ? +m.d.toFixed(1) : null, beds: typeof DIVIDER_BEDS !== "undefined" ? DIVIDER_BEDS.length : -1 };
};
function addStreetLights(records,anchorFor=furnitureAnchor) {
  const rows = records.map((item) => { const from = anchorFor(item); const anchor = poleOffRoad(from); return { item, anchor, from, how: poleOffRoad.how }; }).filter((row) => row.anchor);
  if (!rows.length) return { rows, drawn: 0 };
  for (const row of rows) poleAnchorsPlaced.push({ x: row.anchor.x, z: row.anchor.z, how: row.how, from: row.from ? [row.from.x, row.from.z] : null });
  const colour = new THREE.Color();
  const shafts = [], rods = [], heads = [], globes = [], caps = [];
  for (const row of rows) {
    const { item, anchor } = row;
    const form = item.luminaire === "dome" ? "dome" : item.form;
    const H = Math.max(3.5, Math.min(11, parseFloat(item.height_m) || 8.7));
    const parts = streetLightParts(form, H, parseFloat(item.arm_m) || 0);
    const yaw = furnitureBearing(item, 0, anchor);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const world = ([x, y, z]) => new THREE.Vector3(anchor.x + x * cos + z * sin, anchor.y + y, anchor.z - x * sin + z * cos);
    const finish = STREET_LIGHT_FINISHES[item.finish] ?? STREET_LIGHT_FINISHES.galvanized_steel;
    row.height = parts.shaft;
    row.form = form;
    shafts.push({ anchor, h: parts.shaft, r: STREET_LIGHT_SHAFT_R[form] || 0.1, c: finish });
    for (const rod of parts.rods) rods.push({ a: world(rod.a), b: world(rod.b), r: rod.r || STREET_LIGHT_ARM_R, c: finish });
    for (const head of parts.heads) heads.push({ at: world(head.at), yaw });
    for (const globe of parts.globes) globes.push({ ...globe, at: world(globe.at), yaw });
    // Where a bird sits: on the arm over the lamp (room for a few) or on the pole's top (one).
    { const arm = parts.heads[0] || parts.globes[0], at = arm ? world(arm.at) : world([0, parts.shaft, 0]);
      streetPerchAdd(at.x, at.y + (arm ? 0.16 : 0.06), at.z, arm && (form === "mast_arm" || form === "twin_pendant") ? 4 : arm ? 2 : 1); }
    // (Where each lamp is, for the pools of light they throw at night: proxy-light.mjs.)
    { const L = globalThis.__kerbsideProxyLight?.lamps; if (L && L.length < 60000) for (const q of [...parts.heads, ...parts.globes]) { const w = world(q.at); L.push(w.x, w.y, w.z); } }
    for (const cap of parts.caps) caps.push({ ...cap, at: world(cap.at), c: item.finish === "red_steel" ? finish : 0x2a2f33 });
  }
  const dummy = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  const meshes = [];
  const instanced = (geometry, material, list, place, tinted = false) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((part, i) => {
      dummy.position.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.quaternion.identity(); dummy.scale.set(1, 1, 1);
      place(part);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (tinted) mesh.setColorAt(i, colour.setHex(part.c));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    meshes.push(mesh);
  };
  const painted = poleMetal(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.35 }));
  instanced(new THREE.CylinderGeometry(0.6, 1, 1, 10), painted, shafts, (s) => {
    dummy.position.set(s.anchor.x, s.anchor.y + s.h / 2, s.anchor.z);
    dummy.scale.set(s.r, s.h, s.r);
  }, true);
  instanced(new THREE.CylinderGeometry(1, 1, 1, 6), painted, rods, (rod) => {
    dir.subVectors(rod.b, rod.a);
    const length = dir.length();
    dummy.position.addVectors(rod.a, rod.b).multiplyScalar(0.5);
    dummy.quaternion.setFromUnitVectors(up, dir.normalize());
    dummy.scale.set(rod.r, length, rod.r);
  }, true);
  // The cobra head: a flat housing along the arm, its lens a pale panel underneath.
  instanced(new THREE.BoxGeometry(0.34, 0.15, 0.78),
    new THREE.MeshStandardMaterial({ color: 0x8b9192, roughness: 0.45, metalness: 0.5 }), heads, (h) => {
      dummy.position.copy(h.at); dummy.rotation.set(0, h.yaw, 0);
    });
  // The lens and the globes: a faint glint by day, lit after dark (nightLamp), and a glow round
  // each at night (nightLampGlow) so a lit street reads as lit from down the block.
  instanced(new THREE.BoxGeometry(0.26, 0.02, 0.5),
    nightLamp(new THREE.MeshStandardMaterial({ color: 0xe9edf0, emissive: 0xfff4e2, emissiveIntensity: 0.25, roughness: 0.3 }), 4.0),
    heads, (h) => { dummy.position.set(h.at.x, h.at.y - 0.085, h.at.z); dummy.rotation.set(0, h.yaw, 0); });
  instanced(new THREE.SphereGeometry(1, 14, 10),
    nightLamp(new THREE.MeshStandardMaterial({ color: 0xf2ead6, emissive: 0xfff0cc, emissiveIntensity: 0.2, roughness: 0.25 }), 3.0),
    globes, (g) => { dummy.position.copy(g.at); dummy.scale.set(g.sx, g.sy, g.sx); });
  { const glow = nightLampGlow([...heads.map((h) => [h.at.x, h.at.y - 0.12, h.at.z]), ...globes.map((g) => [g.at.x, g.at.y, g.at.z])].flat());
    if (glow) { glow.userData = { surface: "furniture:street_light_glow", source: "sfpuc_streetlights" }; groups.furniture.add(glow);
      globalThis.__kerbsideProxyLight?.dynamic?.add(glow); } }   // (light, not a thing: kept out of the stand-in)
  instanced(new THREE.ConeGeometry(1, 0.6, 12), painted, caps, (cap) => {
    dummy.position.copy(cap.at); dummy.scale.set(cap.r, cap.r, cap.r);
  }, true);
  for (const mesh of meshes) {
    mesh.userData = { surface: "furniture:street_light", source: "sfpuc_streetlights" };
    groups.furniture.add(mesh);
  }
  // Each light's pole in its concrete footing.
  { const foot = poleFootings(shafts.map((sh) => ({ x: sh.anchor.x, y: sh.anchor.y, z: sh.anchor.z, r: sh.r })), "furniture:street_light", "sfpuc_streetlights");
    if (foot) { delete foot.userData.liftedOntoGround; groups.furniture.add(foot); } }
  const forms = {};
  for (const row of rows) forms[row.form] = (forms[row.form] || 0) + 1;
  return { rows, drawn: rows.length, forms };
}

//: The plates' pictures, painted a slice at a time before they are placed. Each is painted once
//: and kept by its style and legend (plateSlot), so placing them after only reads them back;
//: painted inside the placement -- a few hundred legends measured word by word -- they were one
//: frame of 0.2-0.4 s whenever the furniture arrived.
async function prepaintPlates(records) {
  for (const item of records) {
    if (item && plateStyleFor(item) !== "street_name") plateSlot(item);
    if (performance.now() - lastYieldAt > sliceBudget()) await yieldFrame();
  }
}

async function renderStreetFurniture(furniture, transit = null, creatives = {}, cityPaint = null, bikeRacks = null) {
  // The streets have been recentred on the city's kerbs since the buildings were built; the
  // junctions the signs and signals stand at are read from where the streets are now.
  junctionVertexGrid = null;
  const inferred = furniture.inferred || {};
  const official = furniture.geometry_based || {};
  // No ALL WAY plaques, and the street names come from the corner posts below: one post on a
  // corner of each junction with a blade for each street, rather than the inventory's blades
  // wherever each was digitised.
  const officialSigns = (official.street_signs || [])
    .filter((s) => !["all_way", "street_name"].includes(plateStyleFor(s)));
  // OpenStreetMap's stop and give-way points, one plate per approach they govern. Where the
  // city's own inventory has a stop or all-way sign within 25 m, the city's stands alone; the
  // inferred ones fill the junctions it does not list.
  const officialStopPoints = (official.street_signs || []).filter((s) => ["stop", "all_way"].includes(s.sign_kind) && s.p)
    .map((s) => { const [x, y] = xy(s.p[0], s.p[1]); return [x, -y]; });
  legendApproaches.length = 0; legendApproachKeys.clear();
  for (const [x, z] of officialStopPoints) noteOfficialStopApproach(x, z);
  // The city's stop-sign record (docs/street-paint.json), each row an approach: matched to the
  // drawn approach by street and bearing, and painted whether or not a crosswalk is mapped there.
  const cityStops = cityPaint?.schema === "kerbside.street_paint/1" ? (cityPaint.stop_approaches || []) : [];
  streetPaintStats.city = { stop_records: cityStops.length, matched: cityStops.filter((record) => noteCityStopApproach(record)).length };
  // Every pass that paints the road claims its paint here; it is laid, settled, at the end.
  const paintPlan = newPaintPlan();
  for (const arrow of paintedArrows) paintPlan.claim({ kind: "arrow", fixed: true, rank: 5, ...arrow });
  // The islands built hold their ground: a word or a stop's box claimed under one is slid clear
  // along its lane, or not laid (docs/135a; the STOP and the bus box at Bay and Fillmore lay under
  // the island built, laid where the lane was before it).
  if (typeof kbtIslandStrips === "function" && typeof SURVEYED_ISLANDS !== "undefined") {
    let k = 0;
    for (const s of SURVEYED_ISLANDS) for (const strip of kbtIslandStrips(s.ring)) paintPlan.claim({ kind: "island", fixed: true, rank: 9, id: `island:${k++}`, ...strip });
  }
  // The bike lanes' bands, laid already: no word or box is laid in a bike lane.
  for (const band of (typeof paintedBikeBands !== "undefined" ? paintedBikeBands : [])) paintPlan.claim({ kind: "bike", fixed: true, rank: 5, ...band });
  const osmApproach = expandApproachSigns((inferred.street_signs || [])
    .filter((s) => s.sign_kind === "stop" || s.sign_kind === "yield"))
    .filter((s) => {
      const [x, y] = xy(s.p[0], s.p[1]);
      return !officialStopPoints.some(([ox, oz]) => Math.hypot(ox - x, oz + y) < 25);
    });
  const signs = officialSigns.length ? [] : (inferred.street_signs || [])
    .filter((s) => !["stop", "yield", "traffic_signal"].includes(s.sign_kind));
  const signalRecords = (official.traffic_signals || []).filter((r) => String(r.signal_type || "").toUpperCase() === "SIGNAL");
  const signalHeads = expandSignalApproaches(signalRecords.length ? signalRecords
    : (inferred.street_signs || []).filter((s) => s.sign_kind === "traffic_signal"));
  // The agencies' own stops, where the region has them, in place of OpenStreetMap's: every stop,
  // drawn as what stands there (addTransitStops). OpenStreetMap's shelters fed that reading.
  const transitStops = transit && (transit.stops || []).length ? transit : null;
  const stops = transitStops ? [] : inferred.bus_stops || [];
  // One shelter to a stop.
  //
  // A bus moves through an intersection two to four ways and each direction has its own stop,
  // but the shelter is built for one of them -- the others are a flag on a pole and paint on the
  // road. OpenStreetMap maps the structures individually, so two nodes twelve metres apart on
  // the same corner arrived as two shelters standing inside each other.
  const shelters = transitStops ? [] : dedupeByDistance(inferred.shelters || [], SHELTER_CLUSTER_M);
  const ads = inferred.ad_panels || [];
  const billboards=ads.filter(r=>r.ad_kind==="billboard"),smallAds=ads.filter(r=>r.ad_kind!=="billboard");
  // Every plate goes through one placement, so none is drawn inside another: the city's, the
  // approach plates, the corner blades, and OpenStreetMap's other signs where the city has none.
  const generic = officialSigns.length ? [] : signs.filter((s) => s.p);
  const corners = cornerStreetNameSigns();
  // The inventory's Muni flags carry no routes: the routes are the nearest Muni stop's.
  const muniStops = (transitStops?.stops || []).filter((stop) => stop.agency === "sfmta" && Number.isFinite(stop.lon));
  const withRoutes = officialSigns.map((sign) => {
    if (plateStyleFor(sign) !== "muni_flag" || !sign.p || !muniStops.length) return sign;
    const [sx, sy] = xy(sign.p[0], sign.p[1]);
    let best = null, bestD = 25;
    for (const stop of muniStops) {
      const [tx, ty] = xy(stop.lon, stop.lat);
      const d = Math.hypot(tx - sx, ty - sy);
      if (d < bestD) { best = stop; bestD = d; }
    }
    return best ? { ...sign, routes: best.routes || [] } : sign;
  });
  const plateRecords = withRoutes.concat(osmApproach, generic, corners);
  await prepaintPlates(plateRecords);
  const plates = addOfficialSignPlates(plateRecords, signalHeads);
  await maybeYield();
  // (The small advertising stands on its own feet, addAdStructures: no sign post under it.)
  const posts = stops;
  const lights = addStreetLights(official.street_lights || []);
  await maybeYield();
  // Sports lights keep their mapped anchors, never snap across a park to a street
  // kerb and never acquire cellular antennas merely because OSM calls them masts.
  const parkLights=addStreetLights(parkLightingRecords(inferred,HEADSET),item=>{
    const a=electricalAnchor(item);return a && courtEquipmentClear(a.x,a.z,GROUND) ? a : null;
  });
  const municipalCurbs=(MUNICIPAL_CONTEXT?.curb_colours || []).filter(r=>!BUILD_WINDOW || BUILD_WINDOW.near(r));
  municipalUsage.curbColourRecords=municipalCurbs.length;
  const placed = {
    street_lights: { drawn: lights.drawn, forms: lights.forms },
    park_lights: {drawn:parkLights.drawn,basis:"mapped_anchor_visual_fixture_prior"},
    posts: addStreetFurniturePosts(posts),
    official_signs: plates.signs,
    official_posts: plates.posts,
    traffic_signal_heads: addTrafficSignalHeads(signalHeads),
    inferred_approach_signs: osmApproach.length,
    electrical: addElectricalNetwork(furniture, lights.rows),
    // The hedges on the planted dividers, round the poles that stand on them.
    divider_hedges: addDividerHedges(lights.rows.map((row) => row.anchor).concat(plates.spots || [])),
    bike_racks: (() => {
      cityBikeRacks = placeCityBikeRacks((bikeRacks?.racks || []).filter((r) => !BUILD_WINDOW || BUILD_WINDOW.near(r)),
        lights.rows.map((row) => row.anchor).concat(plates.spots || []));
      return { city: cityBikeRacks.length, drawn: addBikeRacks(cityBikeRacks, inventoryRackAnchors), inventory: plates.racks, placing: bikeRackStats };
    })(),
    generic_signs: generic.length,
    corner_name_posts: signStats.cornerPosts,
    bus_flags: addStopFlags(stops.filter((item) => { const a = furnitureAnchor(item); return a && !stopFlagNear(a.x, a.z); })),
    ad_panels: addAdStructures(smallAds, creatives),
    billboards: addBillboards(billboards,creatives),
    shelters: addMuniShelters(shelters, creatives),
    transit: transitStops ? addTransitStops(transitStops, creatives) : null,
    benches: addBenches(inferred.benches || []),
    // The paint inventory first, then the policy zones that are paint by definition.
    curb_zone_bands: addOfficialCurbZoneBands((official.color_curbs || []).concat(official.curb_zones || [],
      municipalCurbs)),
    // Then each kerb's face in its own shade, over its paint (docs/103).
    kerb_faces_shaded: shadeKerbFaces(),
    bus_zone_paint: addBusZonePaint((official.curb_zones || [])
      .filter((zone) => zone.policy_category === "Transit Vehicle Loading"), paintPlan),
    stop_zone_paint: claimStopZones(paintPlan),
    parking_meters: addParkingMeters((official.parking_meters || []).concat(inferred.parking_meters || [],
      inferred.detected_parking_meters || [])),
    parking_stall_marks: addParkingStallMarks(official.parking_meters || []),
    trolley_wires: addTrolleyWires(inferred.trolley_wires || [], lights.rows, corners),
    road_legends: paintRoadLegends(paintPlan),
    street_paint: layStreetPaint(paintPlan),
  };
  placed.bus_zones_settled = await settleOnto(BUS_ZONE_SETTLE_RULE);
  // Checked once everything stands: no two plates meet, no post is on a crossing.
  placed.sign_audit = auditSignPlates(plates.spots);
  // Where the sign posts stand, for the storm drains (waterworks, below): a drain's opening is
  // not drawn under a post.
  kerbPostSpots = plates.spots.slice();
  if (signStats.clashes || signStats.onCrossing) console.warn("sign placement", { ...signStats });
  const note = document.getElementById("furniturenote");
  if (note) {
    const counts = furniture.summary?.inferred_counts || {};
    const officialCounts = furniture.summary?.geometry_based_counts || {};
    note.innerHTML = `<b>Street furniture</b> — ${Number(counts.street_signs || 0).toLocaleString()} inferred OSM sign anchors, `
      + `${Number(counts.bus_stops || 0).toLocaleString()} bus stop anchors, `
      + `${Number(counts.shelters || 0).toLocaleString()} shelter tags, `
      + `${Number(placed.billboards || 0).toLocaleString()} billboards; ${Number((placed.ad_panels?.panels || 0) + (placed.ad_panels?.columns || 0)).toLocaleString()} advertising panels and columns. `
      + `Official geometry: ${Number(officialCounts.street_signs || 0).toLocaleString()} signs, `
      + `${Number(officialCounts.traffic_signals || 0).toLocaleString()} signals, `
      + `${Number(officialCounts.curb_zones || 0).toLocaleString()} curb policy bands, `
      + `${Number(placed.bus_zone_paint || 0).toLocaleString()} transit zones painted; `
      + `${Number((placed.parking_meters?.single_space || 0) + (placed.parking_meters?.pay_stations || 0)).toLocaleString()} parking meters; `
      + `${Number(placed.trolley_wires?.span_poles || 0).toLocaleString()} trolleybus span poles; `
      + `${Number(placed.electrical?.utility_poles || 0).toLocaleString()} utility poles strung with `
      + `${Number((placed.electrical?.mapped_wire_spans || 0) + (placed.electrical?.reconstructed_spans || 0)
          + (placed.electrical?.telecom_spans || 0)).toLocaleString()} wire spans; `
      + `${Number(placed.electrical?.small_cells || 0).toLocaleString()} small cells.`;
    note.userData = placed;
  }
  tileGroup(groups.furniture);
}

registerLazyLayer("furniture", async () => {
  let furniture;
  try {
    furniture = await streetFurnitureOnce();
  } catch (err) {
    console.warn("Could not load street furniture", err);
    return;
  }
  const transit = windowLists(await fetch(asset("transit-stops.json"), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const creatives=await fetch(sharedAsset("billboard-creatives.json"),{cache:"no-cache"})
    .then(r=>r.ok ? r.json() : {}).catch(()=>({}));
  // The city's record of what is painted on the road (tools/build_street_paint.py), beside
  // OpenStreetMap's streets: shared by every page, so cut to this page's window here.
  const cityPaint = paintLibrary ? windowLists(await fetch(sharedAsset("street-paint.json"), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null)) : null;
  // The city's bicycle racks (scripts/build_bike_racks.py), where the region has them.
  const bikeRacks = await fetch(asset("bike-racks.json"), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  await loadImageryTruth();
  await renderStreetFurniture(furniture, transit, creatives, cityPaint, bikeRacks?.schema === "kerbside.bike_racks/1" ? bikeRacks : null);
  // The public litter and recycling cans OpenStreetMap maps, where the region has them.
  const litterCans = await fetch(asset("litter-cans.json"), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (litterCans?.schema === "kerbside.litter_cans/1") {
    const drawn = await addLitterCans(windowLists({ cans: litterCans.cans }).cans || []);
    globalThis.kerbsideLitterCans = () => ({ mapped: litterCans.cans.length, drawn });
  }
  // The hydrants, post boxes, fountains, bollards, pay phones and paper boxes OpenStreetMap maps
  // (module 21b), where the region has them.
  const streetObjects = await fetch(asset("street-objects.json"), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (streetObjects?.schema === "kerbside.street_objects/1") {
    await addStreetObjects(windowLists({ objects: streetObjects.objects }).objects || []);
    globalThis.kerbsideStreetObjects = () => streetObjectStats;
  }
});

// Freeway guide signs (smc.highways; scripts/build_highway_signs.py), inferred from
// OpenStreetMap's exits and their ramps' destinations and published the way the storefronts
// are: a small shared manifest names each tile by its area, and only the tiles over this page's
// are fetched. A tile must be a highway-signs/<name>.json on this site and the renderer has one
// fixed name beside the manifest, so a manifest can never point the page at other code.
const HIGHWAY_SIGN_TILE_PATH = /^highway-signs\/[a-z0-9-]+\.json$/;
registerLazyLayer("highway_signs", async () => {
  const index=await fetch(sharedAsset("highway-signs.manifest.json"),{cache:"no-cache"})
    .then(r=>r.ok?r.json():null).catch(()=>null);
  if(index?.schema!=="kerbside.highway_sign_tiles/1" || !Array.isArray(index.tiles))return;
  const b=LIGHT_SPEC ? {west:LIGHT_SPEC.box[0],south:LIGHT_SPEC.box[1],east:LIGHT_SPEC.box[2],north:LIGHT_SPEC.box[3]} : DATA.bbox;
  const wanted=index.tiles.filter(t=>typeof t?.path==="string" && HIGHWAY_SIGN_TILE_PATH.test(t.path)
    && Array.isArray(t.bbox) && t.bbox[0]<=b.east && t.bbox[2]>=b.west && t.bbox[1]<=b.north && t.bbox[3]>=b.south);
  if(!wanted.length)return;
  const [tiles, module] = await Promise.all([
    Promise.all(wanted.map(t=>fetch(sharedAsset(`${t.path}?v=${encodeURIComponent(t.sha256 || "")}`))
      .then(r=>r.ok?r.json():null).catch(()=>null))),
    import(sharedAsset(`highway-sign-renderer.mjs?v=${encodeURIComponent(index.renderer_sha256 || "")}`)),
  ]);
  // A sign a few hundred metres outside the page still stands on its ground: the half-mile
  // sign for an exit inside it, seen down the road.
  const m=0.004;
  const signs=tiles.flatMap(t=>t?.schema==="kerbside.highway_signs/1" && Array.isArray(t.signs) ? t.signs : [])
    .filter(s=>Array.isArray(s?.p) && s.p[0]>=b.west-m && s.p[0]<=b.east+m && s.p[1]>=b.south-m && s.p[1]<=b.north+m);
  if(!signs.length)return;
  const group=module.buildHighwaySigns(THREE,signs,{
    place:(lon,lat)=>{const [x,y]=xy(lon,lat);return {x,z:-y};},
    ground:(x,z)=>groundLiftAt(x,z), decks:(x,z)=>elevatedRoadsAt(x,z), maxPanels:HEADSET ? 60 : 240});
  groups.furniture.add(group);
  window.kerbsideHighwaySigns=()=>group.userData.summary;
});

// Toll plazas and gantries (smc.highways.tolls; scripts/build_highway_tolls.py): every bridge's
// toll gantry, the booths still standing at the plazas and the canopies over them, from
// OpenStreetMap's toll_gantry and toll_booth, oriented and sized by the freeway each stands on.
// One small file for the whole Bay; the renderer has a fixed name beside it. The plazas stand at
// the bridges' ends, past every detailed region, in the world the page draws itself (with the
// bridges): so the page draws all of them, with the bridges, and a region's window none.
registerLazyLayer("highway_tolls", async () => {
  if (ATTACH) return;
  const index=await fetch(sharedAsset("highway-tolls.json"),{cache:"no-cache"})
    .then(r=>r.ok?r.json():null).catch(()=>null);
  if(index?.schema!=="kerbside.highway_tolls/1" || !Array.isArray(index.tolls))return;
  const tolls=index.tolls.filter(t=>Array.isArray(t?.p) && t.p.every(Number.isFinite));
  if(!tolls.length)return;
  const module=await import(sharedAsset(`highway-toll-renderer.mjs?v=${encodeURIComponent(index.renderer_sha256 || "")}`));
  const group=module.buildTolls(THREE,tolls,{
    place:(lon,lat)=>{const [x,y]=xy(lon,lat);return {x,z:-y};},
    ground:(x,z)=>groundLiftAt(x,z), decks:(x,z)=>elevatedRoadsAt(x,z)});
  // Bay-wide, as the bridges are: kept when the page lets its own world go for a window, and not
  // clipped to the detail window's box (clipDetailWorld) -- every plaza stands outside it.
  group.userData.bayWide = true;
  root.add(group);
  window.kerbsideHighwayTolls=()=>group.userData.summary;
});

// Water above and below the street (smc.waterworks; scripts/build_waterworks.py): streams, the
// gutter along every kerb, each storm drain as it is built and the wet line leading down to it,
// sewer lids fixed in the road, water tanks and a treatment plant's clarifiers and basins.
// Published as the freeway signs are: a manifest of tiles by area, and only the tiles over this
// page are fetched. Each drain carries where its water goes (window.kerbsideDrainsNear).
const WATERWORKS_TILE_PATH = /^waterworks\/[a-z0-9-]+\.json$/;
//: The sign posts standing at the kerbs (set when the street furniture is placed): a var, so the
//: furniture's build may set it whenever it runs.
var kerbPostSpots = [];
//: Whether a post stands within ``r`` of (x, z).
function kerbPostNear(x, z, r) {
  for (const p of kerbPostSpots) if (Math.abs(p.x - x) < r && Math.abs(p.z - z) < r && Math.hypot(p.x - x, p.z - z) < r) return true;
  return false;
}
//: Whether the aerial photograph shows a gutter pan along the kerb at (x, z): the imagery truth's
//: verdict for the gutter run that passes within GUTTER_TRUTH_REACH_M of it. A pan is a pale band
//: in the road; on 167 of the Marina's 311 runs the photograph has none -- the kerb meets the
//: asphalt -- and a pale strip drawn there is a strip of street that is not there (Chestnut
//: Street, 2026-11-22). Where no run was judged, or the photograph could not see it, the pan is
//: drawn as before.
const GUTTER_TRUTH_REACH_M = 1.5;
//: How much darker than the walk the strip along the kerb is (its material's tint over the walk's concrete).
const GUTTER_TINT = 0x726e68;
function gutterInPhotograph(x, z) {
  const rows = IMAGERY_TRUTH?.gutters;
  if (!Array.isArray(rows)) return true;
  let best = null, near = GUTTER_TRUTH_REACH_M;
  for (const row of rows) {
    const dx = row.x1 - row.x0, dz = row.z1 - row.z0, len2 = dx * dx + dz * dz;
    if (!(len2 > 0)) continue;
    const t = ((x - row.x0) * dx + (z - row.z0) * dz) / len2, len = Math.sqrt(len2);
    if (t < -1 / len || t > 1 + 1 / len) continue;
    const c = Math.min(1, Math.max(0, t)), d = Math.hypot(x - (row.x0 + dx * c), z - (row.z0 + dz * c));
    if (d < near) { near = d; best = row; }
  }
  return best?.verdict !== "absent";
}
registerLazyLayer("waterworks", async () => {
  const index=await fetch(sharedAsset("waterworks.manifest.json"),{cache:"no-cache"})
    .then(r=>r.ok?r.json():null).catch(()=>null);
  if(index?.schema!=="kerbside.waterworks_tiles/1" || !Array.isArray(index.tiles))return;
  const b=LIGHT_SPEC ? {west:LIGHT_SPEC.box[0],south:LIGHT_SPEC.box[1],east:LIGHT_SPEC.box[2],north:LIGHT_SPEC.box[3]} : DATA.bbox;
  const wanted=index.tiles.filter(t=>typeof t?.path==="string" && WATERWORKS_TILE_PATH.test(t.path)
    && Array.isArray(t.bbox) && t.bbox[0]<=b.east && t.bbox[2]>=b.west && t.bbox[1]<=b.north && t.bbox[3]>=b.south);
  if(!wanted.length)return;
  const [tiles, module] = await Promise.all([
    Promise.all(wanted.map(t=>fetch(sharedAsset(`${t.path}?v=${encodeURIComponent(t.sha256 || "")}`))
      .then(r=>r.ok?r.json():null).catch(()=>null))),
    import(sharedAsset(`waterworks-renderer.mjs?v=${encodeURIComponent(index.renderer_sha256 || "")}`)),
    loadImageryTruth(),
  ]);
  // A window let go while its tiles were on their way has no ground left to stand them on.
  if (ATTACH && !groups.furniture.parent) return;
  const [w0,n0]=xy(b.west,b.north), [e0,s0]=xy(b.east,b.south);
  const minX=Math.min(w0,e0), maxX=Math.max(w0,e0), minZ=Math.min(-n0,-s0), maxZ=Math.max(-n0,-s0);
  const inArea=(x,z)=>x>=minX-30 && x<=maxX+30 && z>=minZ-30 && z<=maxZ+30;
  // Each carriageway segment once (the grid files one under every cell it crosses).
  const kerbSegments=()=>{ const seen=new Set(), out=[];
    for(const bucket of carriagewayGrid.values())for(const seg of bucket){
      if(seen.has(seg))continue; seen.add(seg);
      // A driveway or a parking aisle has no gutter of its own, and a bore has none to show.
      const way=seg[6]; if(way && (isUnmarkedService(way) || isTunnelWay(way)))continue;
      if(inArea(seg[0],seg[1])||inArea(seg[2],seg[3]))out.push(seg);
    }
    return out; };
  const builtAt=performance.now();
  const group=module.buildWaterworks(THREE,tiles.filter(t=>t?.schema==="kerbside.waterworks/1"),{
    place:(lon,lat)=>{const [x,y]=xy(lon,lat);return {x,z:-y};},
    ground:(x,z)=>groundLiftAt(x,z), roadTop:ROAD_TOP_M, kerbH:renderedKerbHeight(null),
    kerb:(x,z,reach)=>nearestKerbAt(x,z,reach), onRoad:(x,z,slack=0.4)=>insideCarriageway(x,z,slack),
    wet:(x,z)=>mappedWaterAt(x,z)===true, kerbSegments, inArea, headset:HEADSET, postNear:kerbPostNear,
    gutterSeen:gutterInPhotograph, kerbLow:(x,z)=>window.kerbsideKerbLowAt(x,z)!==null,
    // (The corners laid as one piece, module 19: their gutter goes round with the kerb, and no
    // drain stands in the turn. ``walkAt``: a walk there to take a kerb inlet's box. docs/184.)
    corners:typeof STREET_CORNER_PLANS!=="undefined"?[...STREET_CORNER_PLANS,...STREET_CORNER_TURNS]:[], walkAt:(x,z)=>pavementSurfaceAt(x,z)!==null,
    cleared:(x,z)=>typeof streetGroundCleared==="function"&&streetGroundCleared(x,z),
    // (The walk's own concrete, darker and in a coarser mix: NEAR_SURFACE.kinds.gutter, docs/190.)
    gutterLook:{map:surfaceBase("walk"), uv_m:WALK_UV_M, color:GUTTER_TINT, near:"gutter"}});
  // (Its gutter round an island that is not there, cut: docs/134, module 18.)
  try{ if(typeof cutStaleIslandScraps==="function") cutStaleIslandScraps(group); if(typeof cutLooseGround==="function") cutLooseGround([group]); }catch(error){ console.warn("kerbside: island scraps in the gutters",error); }
  groups.furniture.add(group);
  const w=group.userData.summary;
  console.info(`kerbside: waterworks: ${w.drains} drains, ${w.lids} lids, ${w.streams} stream runs, `
    +`${Math.round(w.gutters_m)} m of gutter, ${w.tanks+w.towers+w.clarifiers+w.digesters} tanks in ${Math.round(performance.now()-builtAt)} ms`);
  window.kerbsideWaterworks=()=>({...group.userData.summary, plants:group.userData.plants,
    underground:group.userData.underground.length});
  window.kerbsideDrainsNear=(x,z,radius)=>group.userData.near(x,z,radius);
});

registerLazyLayer("coverage", () => {
for (const c of DATA.coverage) {
  const height = 10 + 92 * Math.min(1, c.score || 0);
  const radius = 9 + Math.min(26, c.eligible * 1.1);
  const color = c.score > 0.58 ? 0x4fbe86 : c.score > 0.34 ? 0xe0a84e : 0x355866;
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 6, 1),
    new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.46, roughness: 0.64 })
  );
  const [x, y] = xy(c.lon, c.lat);
  mesh.position.set(x, height / 2, -y);
  mesh.userData = c;
  groups.coverage.add(mesh);
}
});

registerLazyLayer("observations", () => {
for (const o of DATA.observations) {
  const geom = new THREE.ConeGeometry(o.eligible ? 5 : 3.5, o.eligible ? 24 : 12, 8);
  const mat = new THREE.MeshStandardMaterial({ color: o.provider === "kartaview" ? 0xff4d8f : 0x54c8e8, transparent: true, opacity: o.eligible ? 0.85 : 0.35 });
  const cone = new THREE.Mesh(geom, mat);
  const [x, y] = xy(o.lon, o.lat);
  cone.position.set(x, 18, -y);
  cone.rotation.z = Math.PI;
  cone.rotation.y = ((o.heading || 0) * Math.PI) / 180;
  groups.observations.add(cone);
}
});

registerLazyLayer("sequences", () => {
for (const s of DATA.sequence_paths) {
  groups.sequences.add(line(s.points, s.provider === "kartaview" ? 0xff4d8f : 0x54c8e8, 0.52, 32));
}
});

//: The opening view: the whole rendered region in its country, five miles of it every way,
//: with the other regions' markers standing in it -- from high enough that all of it fits,
//: which for a region a few kilometres across is a dozen kilometres up. A click brings the
//: walker down to a street; the wheel zooms in from here.
const OVERVIEW = { yaw: -0.45, pitch: 1.1, dist: 12500, look: 0.0, tilt: 0 };
//: How far the view turns up or down: just short of straight up and straight down (exactly
//: vertical, "up" is undefined and the view would spin).
const LOOK_LIMIT = 1.55;
//: The orbit's lowest pitch. Dragged on past it the view stops, as it stops at the ground
//: (ORBIT_GROUND_CLEAR_M). It used to tilt up instead (state.tilt), so that a drag that met the
//: ground kept going and swung the view round to the sky: it read as the camera bouncing off
//: the street and spinning, and it is gone. ``state.tilt`` stays 0; a saved view's is cleared.
const ORBIT_MIN_PITCH = 0.25;
//: Under the plain views the view may look up from lower down (2026-12-04: "allow more range
//: looking up"): down to just over level, the walker's eye line, where the ground still holds it.
const PLAIN_MIN_PITCH = 0.02;
function orbitMinPitch() { return typeof plainViewOn === "function" && plainViewOn() ? PLAIN_MIN_PITCH : ORBIT_MIN_PITCH; }
//: How far over the ground the orbit camera stops: swung down towards a hill, or round to the
//: uphill side of the walker, it comes to rest this high over the ground instead of under it.
var ORBIT_GROUND_CLEAR_M = 0.8, cameraOnGround = false;
//: Blocked by a building, the orbit camera rises over it this much pitch at a time, up to this
//: pitch, before it is pulled in to the wall (placeCamera). Nearly overhead: beside a tower a
//: view from above the street is the one that clears it, and pulled in instead the camera stood
//: a few metres off the walker in the dark under the shopfronts.
var ORBIT_RISE_STEP = 0.06, ORBIT_RISE_MAX_PITCH = 1.52;
const ORBIT_MAX_TILT = ORBIT_MIN_PITCH + LOOK_LIMIT;
//: With the globe (docs/globe.mjs) the view goes out until the whole Earth is in it.
const MAX_ORBIT_DIST_M = globe ? 18000000 : 20000;
//: In City mode (the game) the view stays down among the streets: out no further than 65 m,
//: a tenth in from 72 (San Francisco's blocks run 100 to 125 m; it was 90 m, then 72), and in
//: as close as CITY_MIN_ORBIT_M, over the walker's shoulder. Explore, the map, still goes out
//: to the globe and in to 8 m.
const CITY_MAX_ORBIT_M = 65;
const CITY_MIN_ORBIT_M = 3;
const MIN_ORBIT_DIST_M = 8;
function maxOrbitDist() {
  return typeof cityGame === "function" && cityGame() ? CITY_MAX_ORBIT_M : MAX_ORBIT_DIST_M;
}
function minOrbitDist() {
  return typeof cityGame === "function" && cityGame() ? CITY_MIN_ORBIT_M : MIN_ORBIT_DIST_M;
}
//: ``autoFirstPerson``: the walker went into a building and the view went to its eyes by
//: itself; walking out puts back the view it had. There is no view from above into a house:
//: a house keeps its roof, always.
const state = { ...OVERVIEW, target: new THREE.Vector3(0, 0, 0), firstPerson: false, autoFirstPerson: false };
function placeCamera() {
  // In the headset the headset places the view.
  if (META && renderer.xr.isPresenting) return;
  // (Guarded: the tests run this on its own.)
  const cap = typeof maxOrbitDist === "function" ? maxOrbitDist() : Infinity;
  if (!state.firstPerson && state.dist > cap) state.dist = cap;
  camera.up.set(0, 1, 0);
  if (state.firstPerson && typeof avatar !== "undefined") {
    // Out of the walker's eyes: the camera stands at eye height where the walker stands and
    // looks the way the arrows walk, so forward is forward. Dragging turns the head.
    const eye = avatar.position.clone();
    // A floor of the living city's own (inside a shop) stands in for the ground there.
    eye.y = AVATAR_EYE_Y + (Number.isFinite(state.floorY) ? state.floorY : walkerGroundAt(avatar.position.x, avatar.position.z));
    const forward = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw)).negate();
    const aim = eye.clone().add(forward.multiplyScalar(10 * Math.cos(state.look))).add(new THREE.Vector3(0, Math.sin(state.look) * 10, 0));
    camera.position.copy(eye);
    camera.lookAt(aim);
    return;
  }
  // Indoors the view stays behind the walker, as the owner's Spawn world does it (indoorCamera).
  if ((state.indoors || state.indoorRoom) && !META && typeof avatar !== "undefined" && indoorCamera()) return;
  if (typeof indoorLensLeft === "function") indoorLensLeft();
  // The headset's follow view is always on the walker, wherever it was put down or walked to.
  if (META && typeof avatar !== "undefined") state.target.copy(avatar.position);
  // The camera rig's views off the orbit: on the car (hood, bumper), or beside the road (module 32).
  if (typeof cameraRigPlace === "function" && cameraRigPlace()) return;
  // In City mode the view looks after itself (module 32): turned and raised a little to see past
  // a building, a little ahead of you, further back at speed.
  const magic = typeof magicCameraOn === "function" && magicCameraOn();
  const aim = magic ? magicAim(state.target) : state.target;
  const yawV = magic ? state.yaw + MAGIC.yawOff : state.yaw;
  const pitchV = magic ? Math.min(MAGIC.maxPitch, state.pitch + MAGIC.pitchOff) : state.pitch;
  const distV = magic ? state.dist * (1 + MAGIC.back) * (MAGIC.distK || 1) : state.dist;
  const x = Math.sin(yawV) * Math.cos(pitchV) * distV;
  const z = Math.cos(yawV) * Math.cos(pitchV) * distV;
  const y = Math.sin(pitchV) * distV;
  camera.position.copy(aim).add(new THREE.Vector3(x, y, z));
  // The cameraman's shot (module 32): over a shoulder, a little higher, the aim moved toward what
  // you are dealing with. Where it looks from here on.
  const look = magic && typeof magicShotLook === "function" ? magicShotLook(aim, yawV) : aim;
  // A building between what the view looks at and where the camera would stand stops the camera
  // short of it, as its wall would stop you: turning the view round a house shows its wall, never
  // the rooms behind it. The distance asked for is kept, so turning back out lets the view out.
  cameraPulledIn = false;
  // From further out (the overview, a city from the air) nothing is pulled in: a tower near what
  // the view looks at would otherwise drag the camera down to the street.
  let blocked = state.dist <= ORBIT_BLOCK_REACH_M ? orbitBlockedAt(look, camera.position) : null;
  // The magic camera is not shoved or stopped: where nothing it tried clears the building (or
  // the view was turned there), it zooms in, eased, to stand on your side of it (magicPullIn).
  // For the moment the ease has not caught up you are drawn through the wall as an outline.
  let magicNear = null;
  if (magic) {
    const full = camera.position.distanceTo(look);
    magicNear = magicPullIn(blocked, full);
    MAGIC.placed = { blocked, full: +full.toFixed(2), home: orbitBuildingTop(look.x, look.z)?.way ?? null, look: [look.x, look.y, look.z].map((v) => +v.toFixed(2)), cam: camera.position.toArray().map((v) => +v.toFixed(2)) };
    if (magicNear !== null) { camera.position.sub(look).setLength(magicNear).add(look); cameraPulledIn = true; }
    const buildingGhost = blocked !== null && (magicNear === null || magicNear > blocked + 0.05);
    magicShowGhost(typeof cameramanOn === "function" && cameramanOn() ? cameramanGhost(blocked, buildingGhost) : buildingGhost);
    blocked = null;
  } else if (typeof magicShowGhost === "function") magicShowGhost(false);
  // Over it first. Pulled straight in, a camera with a shop behind it was shoved from sixty
  // metres out to the shop's wall, under its awning, in the dark between the shopfront and the
  // pavement, away from the walker: "auto full zoomed while still at some distance". So the view
  // keeps its distance and rises, as a camera crane would, until it clears the roofs behind;
  // only where no pitch clears them (a walker in a narrow lane between towers) is it pulled in.
  // state.pitch is left as it was, so turning away from the building brings the view back down.
  if (blocked !== null) {
    for (let pitch = state.pitch + ORBIT_RISE_STEP; pitch <= ORBIT_RISE_MAX_PITCH + 1e-6; pitch += ORBIT_RISE_STEP) {
      const at = new THREE.Vector3(Math.sin(state.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(state.yaw) * Math.cos(pitch))
        .multiplyScalar(state.dist).add(state.target);
      if (orbitBlockedAt(state.target, at) === null) { camera.position.copy(at); blocked = null; break; }
    }
  }
  if (blocked !== null) {
    camera.position.sub(state.target).setLength(blocked).add(state.target);
    cameraPulledIn = true;
  }
  // Pulled in to the walker itself (a wall right behind: in a doorway facing out, a lane between
  // walls), the camera stood inside the walker's legs -- "a super zoomed view of the jeans, and
  // inside them". So it looks from the walker's eyes instead, the way the view faces, and the
  // walker is not drawn, until the view has room again (2026-11-12).
  // (Not while the plain view swings round to your side to see past a wall: module 32 plainDodging.)
  // Under the plain views there is no going to the eyes (the owner, 2026-12-03: "don't auto switch
  // into first person or some ultra zoomed view"): where nothing round you clears, the view stands
  // over you, looking down at you from a little behind (plainOverhead).
  const pulledTo = cameraPulledIn ? (magicNear ?? blocked) : null;
  if (magic && typeof plainViewOn === "function" && plainViewOn()) {
    if (pulledTo !== null && pulledTo < PLAIN_OVERHEAD_UNDER_M && !(typeof plainDodging === "function" && plainDodging()) && plainOverhead()) return;
    walkerEyeView(null);
  } else if (typeof walkerEyeView === "function" && walkerEyeView(pulledTo)) return;
  // The ground stops it too. Not under the ground (a walker in a tunnel or a station has its
  // own bore to keep the camera in: constrainWorldCamera), and not from the air.
  cameraOnGround = false;
  if (state.dist <= ORBIT_BLOCK_REACH_M && typeof groundLiftAt === "function") {
    const floor = groundLiftAt(camera.position.x, camera.position.z);
    const under = groundLiftAt(state.target.x, state.target.z);
    if (Number.isFinite(floor) && !(state.target.y < under - 1) && camera.position.y < floor + ORBIT_GROUND_CLEAR_M) {
      camera.position.y = floor + ORBIT_GROUND_CLEAR_M;
      cameraOnGround = true;
    }
  }
  constrainWorldCamera();
  camera.lookAt(look);
  if (state.tilt > 0) camera.rotateX(Math.min(state.tilt, ORBIT_MAX_TILT));
  fitViewToAltitude();
}
//: The view indoors, as the owner's Spawn world has it (its walk.js; docs/148): a pivot at the
//: walker's shoulder, the camera on an arm behind it and a little to one side, looking exactly the
//: way the arm points -- so moving in or out along the arm never tips or turns the picture -- and a
//: wide lens (66 degrees, where the street's is 50: through 50 a room is seen as if zoomed in on).
//: Three rays along the arm (its middle and a hand's breadth each side) stop it short of the
//: nearest wall, big piece of furniture, floor or ceiling; it comes in at once and eases back out.
//: Nearer than ``hide_m`` the walker is not drawn. It never turns by itself to see round a thing.
//: ``pitch0``: the look-down it starts with when you come in; from there it is yours.
const INDOOR_CAMERA = { pivot_m: 1.42, reach_m: 3.42, shoulder_m: 0.32, side_m: 0.14, wall_gap_m: 0.18,
  ease_out: 6, hide_m: 0.92, show_m: 1.16, pitch0: 0.22, pitch: [-0.75, 1.2], ceiling_m: 2.4, floor_m: 0.16, near_m: 0.06,
  fov: 65.9, fov_tall: 77.3, lens_rate: 9, step_rate: 18, step_m: 0.18,
  // What of a room's furniture stops the view: a piece at least this wide and this deep.
  block_m: 0.4, block_ms: 250 };
let indoorBoom = INDOOR_CAMERA.reach_m, indoorCameraAt = 0, indoorPivotY = null, indoorLensOn = false, indoorIn = false;
const indoorRay = new THREE.Raycaster(), indoorRayFrom = new THREE.Vector3(), indoorRayDir = new THREE.Vector3();
//: How far along a level ray from (x, z) towards (dx, dz) (a unit vector) the first wall is.
function indoorRayClear(x, z, dx, dz, reach, segments) {
  let best = reach;
  for (const [ax, az, bx, bz] of segments) {
    const ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - x) * ez - (az - z) * ex) / den, u = ((ax - x) * dz - (az - z) * dx) / den;
    if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
  }
  return best;
}
//: The big furniture round the walker (object-catalogue.mjs): outline, foot and top. Gathered a few
//: times a second, not every frame.
const indoorThings = { list: [], at: -1e9, x: 0, z: 0 };
function indoorThingsNear(x, z, now) {
  const C = INDOOR_CAMERA, T = indoorThings;
  if (now - T.at < C.block_ms && Math.hypot(x - T.x, z - T.z) < 0.5) return T.list;
  T.at = now; T.x = x; T.z = z; T.list = [];
  const prox = typeof objectProximity !== "undefined" ? objectProximity : null;
  for (const s of prox?.solidsNear?.(x, z, C.reach_m + 1.5) || []) {
    if (!s.holder || !s.pts || Math.min(s.box[3] - s.box[0], s.box[5] - s.box[2]) < C.block_m) continue;
    s.object.updateWorldMatrix?.(true, false);
    const foot = s.object.matrixWorld ? s.object.matrixWorld.elements[13] + s.box[1] : s.low;
    T.list.push({ pts: s.pts, low: foot, high: foot + s.box[4] - s.box[1] });
  }
  return T.list;
}
//: How far along the ray (level part (dx, dz), a unit vector; ``up`` metres risen for each metre
//: along it) the first of ``things`` is met. One the ray starts inside of is not in its way.
function indoorThingClear(x, y, z, dx, dz, up, reach, things) {
  let best = reach;
  for (const t of things) {
    const n = t.pts.length / 2;
    let into = Infinity, out = -Infinity;
    for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
      const ax = t.pts[j * 2], az = t.pts[j * 2 + 1], ex = t.pts[i * 2] - ax, ez = t.pts[i * 2 + 1] - az, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const d = ((ax - x) * ez - (az - z) * ex) / den, u = ((ax - x) * dz - (az - z) * dx) / den;
      if (u < 0 || u > 1) continue;
      if (d < into) into = d; if (d > out) out = d;
    }
    if (!(into > 0) || into >= best) continue;
    // Met where the ray, over the thing's outline, is between its foot and its top.
    const y0 = y + up * into, y1 = y + up * Math.min(out, best);
    if (Math.min(y0, y1) < t.high && Math.max(y0, y1) > t.low) {
      const from = y0 >= t.low && y0 <= t.high ? into : up ? Math.max(into, ((y0 > t.high ? t.high : t.low) - y) / up) : into;
      if (from < best) best = from;
    }
  }
  return best;
}
//: The lens eased to the room's, and back to the street's once you are out.
function indoorLens(on, dt) {
  if (!on && !indoorLensOn) return;
  const C = INDOOR_CAMERA, street = typeof FIRST_PERSON_FOV !== "undefined" ? FIRST_PERSON_FOV : 50;
  const goal = on ? (camera.aspect < 1 ? C.fov_tall : C.fov) : street;
  const next = Math.abs(goal - camera.fov) < 0.15 ? goal : camera.fov + (goal - camera.fov) * (1 - Math.exp(-dt * C.lens_rate));
  indoorLensOn = on || next !== goal;
  if (next !== camera.fov) { camera.fov = next; camera.updateProjectionMatrix(); }
}
//: Out of the room: the street's lens again, eased from where it was.
var indoorLeftAt = 0;
function indoorLensLeft() {
  indoorIn = false;
  if (!indoorLensOn) { indoorLeftAt = 0; return; }
  const now = performance.now(), dt = Math.min(0.1, (now - (indoorLeftAt || now - 16)) / 1000);
  indoorLeftAt = now;
  indoorLens(false, dt);
}
//: The arm of the room view for the view turned to ``yaw``, its foot ``py`` up over the floor at
//: ``feet``: where it starts, which way it goes, and how far it is ``free`` (m).
function indoorArm(yaw, feet, py, now) {
  const C = INDOOR_CAMERA, px = avatar.position.x, pz = avatar.position.z;
  const el = Math.max(C.pitch[0], Math.min(C.pitch[1], state.pitch));
  const sy = Math.sin(yaw), cy = Math.cos(yaw), ce = Math.cos(el), se = Math.sin(el);
  // The arm: behind (the orbit's own direction) and out to the right shoulder.
  const rx = cy, rz = -sy;
  const ax = sy * ce * C.reach_m + rx * C.shoulder_m, az = cy * ce * C.reach_m + rz * C.shoulder_m;
  const flat = Math.hypot(ax, az), ux = ax / flat, uz = az / flat, up = (se * C.reach_m) / flat;
  const segments = wallSegmentsNear(px, pz).concat(wallSegmentsNear(px + ax, pz + az)), things = indoorThingsNear(px, pz, now);
  const armClear = (x0, z0) => {
    let clear = flat;
    for (const side of [0, C.side_m, -C.side_m]) {
      const ox = x0 + rx * side, oz = z0 + rz * side;
      let hit = indoorRayClear(ox, oz, ux, uz, flat + C.wall_gap_m, segments);
      hit = Math.min(hit, indoorThingClear(ox, py, oz, ux, uz, up, hit, things));
      // (In a city shop its own room's walls stop the view: a small group, cast against directly.)
      if (state.indoorRoom) {
        const k = Math.hypot(1, up);
        indoorRay.set(indoorRayFrom.set(ox, py, oz), indoorRayDir.set(ux / k, up / k, uz / k)); indoorRay.far = (flat + C.wall_gap_m) * k;
        const first = indoorRay.intersectObject(state.indoorRoom, true).find((h) => h.object.visible !== false && !h.object.userData?.noCameraBlock);
        if (first) hit = Math.min(hit, first.distance / k);
      }
      if (hit < flat + C.wall_gap_m) clear = Math.min(clear, Math.max(C.near_m, hit - C.wall_gap_m));
    }
    return clear;
  };
  let ox = px, oz = pz, clearFlat = armClear(px, pz);
  // In a doorway one side ray meets the jamb: the arm is swung from the clear middle of the opening.
  if (clearFlat < C.hide_m) {
    for (const off of [0.18, -0.18, 0.34, -0.34]) {
      if (indoorRayClear(px, pz, rx * Math.sign(off), rz * Math.sign(off), Math.abs(off) + 0.12, segments) < Math.abs(off) + 0.12) continue;
      const got = armClear(px + rx * off, pz + rz * off);
      if (got > clearFlat + 0.4) { clearFlat = got; ox = px + rx * off; oz = pz + rz * off; }
    }
  }
  // Under the ceiling, over the floor.
  if (up > 0) clearFlat = Math.min(clearFlat, Math.max(C.near_m, (feet + C.ceiling_m - py) / up));
  else if (up < 0) clearFlat = Math.min(clearFlat, Math.max(C.near_m, (feet + C.floor_m - py) / up));
  return { el, sy, cy, ce, se, ax, az, ox, oz, free: C.reach_m * (clearFlat / flat) };
}
//: How much room the view would have behind you turned to ``yaw`` (m), before it is turned there; null
//: where it is not the room view (the street's, or from your own eyes).
function indoorRoomFor(yaw) {
  if (!indoorIn || state.firstPerson || state.explore || avatar.userData?.inCar) return null;
  const feet = Number.isFinite(state.floorY) ? state.floorY : walkerGroundAt(avatar.position.x, avatar.position.z);
  return indoorArm(yaw, feet, feet + INDOOR_CAMERA.pivot_m, performance.now()).free;
}
function indoorCamera() {
  if (state.firstPerson || state.explore || avatar.userData?.inCar) return false;
  const C = INDOOR_CAMERA, now = performance.now(), dt = Math.min(0.1, (now - (indoorCameraAt || now)) / 1000);
  indoorCameraAt = now;
  const feet = Number.isFinite(state.floorY) ? state.floorY : walkerGroundAt(avatar.position.x, avatar.position.z);
  const px = avatar.position.x, pz = avatar.position.z;
  // Just come in: at the look-down of a room, the arm out as far as there is room for.
  if (!indoorIn) { indoorIn = true; indoorPivotY = null; indoorBoom = C.reach_m; if (!dragging) state.pitch = C.pitch0; }
  // (A stair's steps are eased over, never by more than step_m.)
  const wantY = feet + C.pivot_m;
  indoorPivotY = indoorPivotY === null || Math.abs(indoorPivotY - wantY) > 1.2 ? wantY : indoorPivotY + (wantY - indoorPivotY) * (1 - Math.exp(-dt * C.step_rate));
  const py = indoorPivotY = Math.max(wantY - C.step_m, Math.min(wantY + C.step_m, indoorPivotY));
  const arm = indoorArm(state.yaw, feet, py, now), { el, sy, cy, ce, se, ax, az, ox, oz } = arm, free = arm.free;
  indoorBoom = Math.min(free, indoorBoom + (free - indoorBoom) * (1 - Math.exp(-dt * C.ease_out)));
  const k = indoorBoom / C.reach_m;
  const cx = ox + ax * k, cz = oz + az * k, camY = py + se * indoorBoom;
  camera.position.set(cx, camY, cz);
  camera.lookAt(cx - sy * ce * 10, camY - se * 10, cz - cy * ce * 10);
  if (indoorBoom < C.hide_m && avatar.visible) { avatar.visible = false; walkerHiddenByCamera = true; }
  else if (walkerHiddenByCamera && indoorBoom > C.show_m) { walkerHiddenByCamera = false; avatar.visible = true; }
  // (Always the near plane of a view pulled in: a ceiling or a lamp is never far off in a room.)
  cameraPulledIn = true;
  indoorLens(true, dt);
  fitViewToAltitude();
  return true;
}
//: Pulled in closer than this to the walker, the view is from its eyes (placeCamera).
const ORBIT_MIN_WALKER_M = 1.6;
var walkerHiddenByCamera = false;
//: The plain views' last resort, nearer than this to you (m): from over your head and a little
//: behind, looking down at you -- the walker whole in the frame, never the walker's own eyes.
const PLAIN_OVERHEAD_UNDER_M = 2.2;
const PLAIN_OVERHEAD = { up_m: 3.4, back_m: 1.1 };
function plainOverhead() {
  if (typeof avatar === "undefined") return false;
  const t = state.target, bx = Math.sin(state.yaw) * PLAIN_OVERHEAD.back_m, bz = Math.cos(state.yaw) * PLAIN_OVERHEAD.back_m;
  // (Not up into a floor above: under a bay or an arcade it stands as high as there is room.)
  const over = orbitBuildingTop(t.x + bx, t.z + bz);
  let up = PLAIN_OVERHEAD.up_m;
  if (over && over.top > t.y + 1.2) up = Math.max(1.2, Math.min(up, (over.base ?? t.y + 2.6) - t.y - 0.3));
  camera.position.set(t.x + bx, t.y + up, t.z + bz);
  camera.lookAt(t.x - bx * 0.6, t.y + 0.4, t.z - bz * 0.6);
  if (walkerHiddenByCamera) { walkerHiddenByCamera = false; if (!state.firstPerson && !avatar.userData?.inCar) avatar.visible = true; }
  fitViewToAltitude();
  return true;
}
function walkerEyeView(pulledTo) {
  const walker = typeof avatar !== "undefined" && !state.explore && !(typeof ATTACH !== "undefined" && ATTACH)
    && typeof walkerGroundAt === "function" && Math.hypot(state.target.x - avatar.position.x, state.target.z - avatar.position.z) < 0.5;
  if (walker && pulledTo !== null && pulledTo < ORBIT_MIN_WALKER_M) {
    const eye = avatar.position.clone();
    eye.y = AVATAR_EYE_Y + (Number.isFinite(state.floorY) ? state.floorY : walkerGroundAt(avatar.position.x, avatar.position.z));
    // The way the orbit looked: from behind the walker, over it.
    const ahead = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    camera.position.copy(eye);
    camera.lookAt(eye.x + ahead.x * 10, eye.y - Math.tan(Math.min(0.6, state.pitch * 0.5)) * 10, eye.z + ahead.z * 10);
    if (avatar.visible) { avatar.visible = false; walkerHiddenByCamera = true; }
    fitViewToAltitude();
    return true;
  }
  // Room again: the walker is drawn as it was (unless something else has hidden it since).
  if (walkerHiddenByCamera && typeof avatar !== "undefined") {
    walkerHiddenByCamera = false;
    if (!state.firstPerson && !avatar.userData?.inCar) avatar.visible = true;
  }
  return false;
}
//: Climbing, the view sees further and the haze lifts: the far plane reaches past the Earth's
//: horizon and the fog draws back with the height, so from on high the Bay -- and then the
//: world -- is seen clear rather than fading to grey. At the street both are as they were.
function fitViewToAltitude() {
  if (META) return;   // the headset's short view and its haze (META_VIEW) are fixed
  const h = Math.max(0, camera.position.y);
  // City mode sees a few blocks: the far plane and the haze close in (module 30, CITY_AREA).
  const city = typeof cityLock !== "undefined" && cityLock ? CITY_AREA : null;
  const far = city ? city.farM : Math.max(FAR_M, Math.sqrt(2 * EARTH_RADIUS_M * h + h * h) * 1.15 + h);
  // Pulled in against a wall, the near plane comes in with the camera, so it does not cut into it.
  // (From the eyes with the body drawn -- your arms as you eat, docs/81 -- the near plane is set
  // out past the collar: state.eyeNear.)
  const near = state.firstPerson || cameraPulledIn ? (state.eyeNear || 0.12) : Math.max(0.5, Math.min(h * 0.002, 4000));
  if (Math.abs(far - camera.far) > far * 0.02 || Math.abs(near - camera.near) > near * 0.05) {
    camera.far = far; camera.near = near; camera.updateProjectionMatrix();
  }
  if (scene.fog) {
    if (city) { scene.fog.near = city.fogNear; scene.fog.far = city.fogFar; }
    else { scene.fog.near = 2400 + h * 4; scene.fog.far = FAR_M * 0.96 + h * 12; }
    // A fog on the city (sf-fog.mjs, docs/111): in it, one sees as far as it lets one. It lies
    // low -- the marine layer's top is a few hundred metres up -- so from higher the haze is the
    // sky's own again.
    const wf = globalThis.kerbsideFog;
    if (wf && Number.isFinite(wf.visibility_m) && h < 450) {
      const k = h < 250 ? 1 : 1 - (h - 250) / 200, far = wf.visibility_m + (scene.fog.far - wf.visibility_m) * (1 - k);
      scene.fog.far = Math.min(scene.fog.far, far); scene.fog.near = Math.min(scene.fog.near, far * 0.06);
    }
  }
}

var worldCameraRay = null;
function constrainWorldCamera() {
  // Orbiting a walker inside a bore must not put the eye through its roof/wall.
  const feet=typeof walkerFeetY === "function" ? walkerFeetY() : null;
  const at=typeof avatar !== "undefined" && !state.explore
    ? occupiedTunnelAt(avatar.position.x,avatar.position.z,feet) : null;
  if(at?.bore.group) {
    if(!worldCameraRay)worldCameraRay=new THREE.Raycaster();
    const origin=new THREE.Vector3(avatar.position.x,at.y+Math.min(1.7,at.clearance-.3),avatar.position.z);
    const direction=camera.position.clone().sub(origin),length=direction.length();
    if(length>.05) {
      direction.normalize();worldCameraRay.set(origin,direction);worldCameraRay.far=length;
      const solids=at.bore.group.children.filter(o=>["tunnel","tunnel_portal"].includes(o.userData.surface));
      at.bore.group.updateMatrixWorld(true);
      const hit=worldCameraRay.intersectObjects(solids,true)[0];
      if(hit)camera.position.copy(origin).addScaledVector(direction,Math.max(.05,hit.distance-.25));
    }
    const cameraBore=occupiedTunnelAt(camera.position.x,camera.position.z,at.y);
    if(cameraBore && camera.position.y>=cameraBore.floor+.15
        && camera.position.y<cameraBore.floor+cameraBore.clearance) return;
  }
  // The free/explore camera can look over roofs, but never underneath terrain.
  const cameraCut=typeof occupiedApproachAt === "function" && !state.explore
    ? occupiedApproachAt(camera.position.x,camera.position.z,feet) : null;
  if(cameraCut && camera.position.y>=cameraCut.y+.35 && camera.position.y<cameraCut.y+3.2)return;
  let surface=groundLiftAt(camera.position.x,camera.position.z);
  if(typeof NATURE!=="undefined" && NATURE && outsideTerrainGrid(camera.position.x,camera.position.z))
    surface=natureWorld?.groundAt(camera.position.x,camera.position.z) ?? surface-earthDrop(camera.position.x,camera.position.z);
  if(typeof outsideTerrainGrid === "function" && outsideTerrainGrid(camera.position.x,camera.position.z)) {
    const drawn=drawnGroundAt(camera.position.x,camera.position.z);
    if(Number.isFinite(drawn))surface=Math.max(surface,drawn);
  }
  const minimum=surface+.35;
  if(Number.isFinite(minimum))camera.position.y=Math.max(camera.position.y,minimum);
}
//: The orbit view stands this far short of a wall it would otherwise go through; and no building is
//: taller than ORBIT_TALLEST_M over what the view looks at (the line is not followed above it).
//: (0.75: the near plane is 0.5 m out and its corners further; a camera 0.45 m off a wall beside
//: it showed the wall's inside at the edge of the frame -- 2026-12-04.)
var ORBIT_WALL_GAP_M = 0.75;
var ORBIT_TALLEST_M = 340;
var ORBIT_BLOCK_REACH_M = 300;
var cameraPulledIn = false;
//: The building at (x, z) in this page's metres -- this page's own or the region's drawn over it --
//: and the height of its roof, or null.
function orbitBuildingTop(x, z) {
  const g = typeof guestUnder === "function" ? guestUnder(x, z) : null;
  if (g?.api.buildingTopAt) {
    const hit = g.api.buildingTopAt(...hostToGuest(g, x, z));
    return hit ? { way: hit.way, top: hit.top + g.oy } : null;
  }
  return buildingTopAt(x, z);
}
//: The building at (x, z) in this world's own metres, with its roof height over the ground.
function buildingTopAt(x, z) {
  let way = null;
  try { way = buildingAt(x, z); } catch { return null; }   // the footprints are not indexed yet
  if (!way) return null;
  // The roof as drawn, where it has been (a building on a slope is drawn taller than its
  // measured height from its low corner: groundRiseFor).
  return { way, top: (way._treeClipRoof ?? groundLiftAt(x, z) + (Number(way.height_m) || 10.5)) + 0.3 };
}
//: How far from ``target`` the orbit camera may stand on the line out to ``position`` before it
//: would be inside a building below its roof (less ORBIT_WALL_GAP_M, and clear of the wall to
//: either side), or null when nothing is in the way. The building the target is in (the walker
//: indoors) is not in the way: that view is the walker's own.
//: Under the plain views, how far from you your own building's footprint is let pass (a doorway's
//: recess, a stoop under a bay) before it stops the view as any wall would.
const ORBIT_HOME_RECESS_M = 1.4;
function orbitBlockedAt(target, position) {
  const dx = position.x - target.x, dy = position.y - target.y, dz = position.z - target.z;
  const length = Math.hypot(dx, dy, dz);
  if (!(length > 0.6)) return null;
  const home = orbitBuildingTop(target.x, target.z)?.way || null;
  const ux = dx / length, uy = dy / length, uz = dz / length;
  const ceiling = target.y + ORBIT_TALLEST_M;
  // (Under the plain views, out of doors, the building you stand against is a wall like any
  // other past the first step or so -- a doorway's recess is in its footprint: the view from
  // behind a walker with its back to a house front was drawn from inside the front room.)
  const strict = typeof plainViewOn === "function" && plainViewOn() && !state.indoors;
  const inWall = (x, y, z) => { const hit = orbitBuildingTop(x, z); if (!hit || !(y < hit.top)) return false;
    return hit.way !== home || (strict && Math.hypot(x - target.x, z - target.z) > ORBIT_HOME_RECESS_M); };
  const side = (s) => [target.x + ux * s, target.y + uy * s, target.z + uz * s];
  // Room to either side: a view along a wall at a slant would otherwise have it in its near plane.
  const crowded = (s) => {
    const [x, y, z] = side(s);
    return [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [0.42, 0.42], [-0.42, 0.42], [0.42, -0.42], [-0.42, -0.42]].some(([ox, oz]) => inWall(x + ox, y, z + oz));
  };
  const backOff = (stop) => {
    while (stop > 0.3 && crowded(stop)) stop -= 0.25;
    return Math.max(0.3, stop);
  };
  for (let t = 0.3; ; t += t < 40 ? 0.3 : t < 150 ? 0.8 : 2) {
    const at = Math.min(t, length), y = target.y + uy * at;
    if (y > ceiling && uy >= 0) return null;
    // Back from the wall along the line, then until the camera has room to either side.
    if (inWall(target.x + ux * at, y, target.z + uz * at)) return backOff(Math.max(0.3, at - ORBIT_WALL_GAP_M));
    if (at >= length) return crowded(length) ? backOff(length) : null;
  }
}
function setFirstPerson(on) {
  if (on && state.explore) setExplore(false);
  state.firstPerson = on;
  if (!on) state.autoFirstPerson = false;
  if (typeof avatar !== "undefined") {
    // The walker is not drawn from inside its own head.
    avatar.visible = !on && !ATTACH; // Only the host owns the visible player.
    if (on) state.target.copy(avatar.position);
  }
  const button = document.getElementById("firstperson");
  if (button) button.setAttribute("aria-pressed", on ? "true" : "false");
  // At eye height the kerb is half a metre away; the orbit camera's near plane would cut it.
  camera.near = on ? (state.eyeNear || 0.12) : 0.5;
  // Leaving the walker's eyes puts the zoom back; entering starts at 1x.
  state.zoom = 1;
  camera.fov = FIRST_PERSON_FOV;
  camera.updateProjectionMatrix();
  placeCamera();
}

let dragging = false, last = [0, 0];
canvas.addEventListener("pointerdown", (e) => {
  // Looking around while walking: the arrows held keep walking while the view is dragged round,
  // and the walk turns with the view. (A key whose release was lost is cleared on blur.)
  dragging = true;
  last = [e.clientX, e.clientY];
  canvas.setPointerCapture(e.pointerId);
  if (typeof magicCameraDragged === "function" && magicCameraOn()) magicCameraDragged();
});
canvas.addEventListener("pointermove", (e) => {
  if (!dragging || touches.size > 1) return;
  const dx = e.clientX - last[0], dy = e.clientY - last[1];
  // (Toward a wall the turn slows and stops at it: module 32 wallTurnStep.)
  state.yaw = typeof wallTurnStep === "function" && !state.firstPerson ? wallTurnStep(state.yaw, state.yaw - dx * 0.006) : state.yaw - dx * 0.006;
  if (state.firstPerson) {
    state.look = Math.max(-LOOK_LIMIT, Math.min(LOOK_LIMIT, state.look - dy * 0.004));
  } else {
    // The drag stops at the lowest pitch, and at the ground: a drag on down holds the view
    // where it is rather than tilting it up (ORBIT_MIN_PITCH), and does not wind the pitch on
    // under the ground either, so dragging back up moves the view at once.
    const v = state.pitch + dy * 0.004;
    // (In a room you may look up too: the arm comes down behind you, stopped by the floor.)
    if (state.indoors || state.indoorRoom) state.pitch = Math.max(INDOOR_CAMERA.pitch[0], Math.min(INDOOR_CAMERA.pitch[1], v));
    else if (!(cameraOnGround && v < state.pitch)) state.pitch = Math.max(orbitMinPitch(), Math.min(1.28, v));
    state.tilt = 0;
  }
  last = [e.clientX, e.clientY];
  placeCamera();
});
canvas.addEventListener("pointerup", () => { dragging = false; if (typeof MAGIC !== "undefined") MAGIC.draggedAt = performance.now(); });
canvas.addEventListener("pointercancel", () => { dragging = false; held.clear(); });
canvas.addEventListener("lostpointercapture", () => { dragging = false; });
//: How far a wheel notch zooms (about a quarter of the distance for a notch of 100), and a
//: trackpad's pinch, whose steps are a few units each, faster still; a two-finger pinch on a touch
//: screen zooms by the change in the fingers' spread, raised to TOUCH_PINCH_POWER.
const WHEEL_ZOOM_PER_UNIT = 0.0025;
const TRACKPAD_PINCH_PER_UNIT = 0.012;
const TOUCH_PINCH_POWER = 1.6;
//: Up close a notch moves less: at this distance and beyond, a notch is its full quarter; nearer,
//: its share falls with the square root of the distance, to a fifth of it at the street.
const ZOOM_FULL_SPEED_M = 400;
const ZOOM_NEAR_SENSITIVITY = 0.2;
function zoomSensitivity(dist) {
  return Math.max(ZOOM_NEAR_SENSITIVITY, Math.min(1, Math.sqrt(dist / ZOOM_FULL_SPEED_M)));
}
// Zoom by a factor on the distance (> 1 out); in the walker's eyes, by field of view, 1x to 2x.
function zoomBy(factor) {
  // (The plain views keep the distance you zoom to: module 32 plainZoom.)
  if (typeof plainViewOn === "function" && plainViewOn()) { if (!state.firstPerson) { plainZoom(factor ** (typeof zoomSensitivity === "function" ? zoomSensitivity(state.dist) : 1)); if (typeof magicViewSet === "function") magicViewSet(); } return; }
  // The headset's follow view: in as far as the walker's eyes, out no further than it starts.
  // (Guarded: the tests run this on its own.)
  if (typeof META !== "undefined" && META) {
    if (state.firstPerson) {
      if (factor > 1 && !state.indoors) { setFirstPerson(false); state.dist = META_FOLLOW_NEAREST_M; placeCamera(); }
      return;
    }
    state.dist = Math.min(metaFollowDistance(), state.dist * factor);
    if (state.dist < META_FOLLOW_NEAREST_M) { setFirstPerson(true); return; }
    placeCamera();
    return;
  }
  if (state.firstPerson) {
    state.zoom = Math.max(1, Math.min(FIRST_PERSON_MAX_ZOOM, (state.zoom || 1) / factor));
    camera.fov = FIRST_PERSON_FOV / state.zoom;
    camera.updateProjectionMatrix();
    return;
  }
  factor **= zoomSensitivity(state.dist);
  // Past the Bay each turn of the wheel covers more: a few turns from the region to the globe.
  if (state.dist > 30000) factor **= 1.9;
  state.dist = Math.max(typeof minOrbitDist === "function" ? minOrbitDist() : 8, Math.min(typeof maxOrbitDist === "function" ? maxOrbitDist() : MAX_ORBIT_DIST_M, state.dist * factor));
  placeCamera();
  if (typeof autoExploreByZoom === "function") autoExploreByZoom();
}
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  // A trackpad pinch arrives as a wheel with ctrlKey; lines and pages are scaled to pixels.
  const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1;
  if (typeof magicViewSet === "function") magicViewSet();
  zoomBy(Math.exp(e.deltaY * unit * (e.ctrlKey ? TRACKPAD_PINCH_PER_UNIT : WHEEL_ZOOM_PER_UNIT)));
}, { passive: false });
const touches = new Map();
let pinchSpread = 0;
function touchSpread() {
  const [a, b] = [...touches.values()];
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "touch") return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) { pinchSpread = touchSpread(); dragging = false; }
});
canvas.addEventListener("pointermove", (e) => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size !== 2) return;
  const spread = touchSpread();
  if (pinchSpread > 0 && spread > 0) { if (typeof magicViewSet === "function") magicViewSet(); zoomBy((pinchSpread / spread) ** TOUCH_PINCH_POWER); }
  pinchSpread = spread;
});
for (const type of ["pointerup", "pointercancel"]) {
  canvas.addEventListener(type, (e) => { touches.delete(e.pointerId); pinchSpread = 0; });
}
document.getElementById("firstperson").addEventListener("click", () => {
  setFirstPerson(!state.firstPerson);
});
document.getElementById("reset").addEventListener("click", () => {
  Object.assign(state, OVERVIEW);
  if (typeof avatar !== "undefined") {
    // Back to where you are, when the device knows and you are in this region; else the middle.
    const at = gps.target;
    avatar.position.set(at ? at.x : 0, AVATAR_STAND_Y + (at ? walkerGroundAt(at.x, at.z) : 0), at ? at.z : 0);
    state.target.copy(avatar.position);
    gps.follow = true;
    GPS_LEASH.on = true;
  }
  setFirstPerson(false);
});


// ---- the hedges on the dividers (2026-11-26) ----------------------------------------------
//
// A divider on a planted street (PLANTED_DIVIDERS: Lombard's) is a bed: HEDGE_KERB_M of the
// concrete kerb's top left either side, brown soil in the rest, and on it a hedge trimmed square,
// HEDGE_HEIGHT_M above the kerb's top -- in bushes a few metres long with a hand's width of soil
// between, short of each nose and stopped round each pole. Not too perfect: the sides bulge and
// sag a centimetre or two, each bush is a little taller or lower than the next, and sprigs of
// leaves and the odd twig stand out of the top and the sides where the shears missed them.
const HEDGE_KERB_M = 0.1524, HEDGE_HEIGHT_M = 0.61, HEDGE_SOIL_SHOW_M = 0.05, HEDGE_NOSE_GAP_M = 0.35;
const HEDGE_BUSH_M = [2.2, 4.0], HEDGE_GAP_M = [0.28, 0.5], HEDGE_POLE_CLEAR_M = 0.42, HEDGE_STEP_M = 0.5;
const hedgeStats = { beds: 0, bushes: 0, sprigs: 0, twigs: 0, metres: 0 };
//: The hedges' sides, for the walker (wallSegmentsNear): [ax, az, bx, bz] in 8 m cells.
const HEDGE_WALL_CELL_M = 8, hedgeWallGrid = new Map();
function hedgeWallsNear(x, z) {
  const out = [], c = HEDGE_WALL_CELL_M;
  for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const s of hedgeWallGrid.get(`${Math.floor(x / c) + i}:${Math.floor(z / c) + j}`) || []) out.push(s);
  return out;
}
function addHedgeWall(seg) {
  const c = HEDGE_WALL_CELL_M, k = `${Math.floor((seg[0] + seg[2]) / 2 / c)}:${Math.floor((seg[1] + seg[3]) / 2 / c)}`;
  if (!hedgeWallGrid.has(k)) hedgeWallGrid.set(k, []);
  hedgeWallGrid.get(k).push(seg);
}
//: A small seeded stream (mulberry32) for one bed: the same hedge every time.
function hedgeStream(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
//: The leaves of a clipped hedge (a canvas: dark gaps, small leaves in four greens, a few lit),
//: and the bed's soil and bark (browns, flecked). Made once.
let HEDGE_TEXTURES = null;
function hedgeTextures() {
  if (HEDGE_TEXTURES) return HEDGE_TEXTURES;
  const make = (paint) => {
    const cv = document.createElement("canvas"); cv.width = cv.height = 256;
    paint(cv.getContext("2d"), hedgeStream(0x5eed));
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  const leaves = make((g, r) => {
    g.fillStyle = "#1d3317"; g.fillRect(0, 0, 256, 256);
    const greens = ["#2f5426", "#3a6330", "#466f35", "#2a4a22", "#55803c"];
    for (let i = 0; i < 2600; i += 1) {
      const x = r() * 256, y = r() * 256, w = 2.5 + r() * 4.5, h = w * (0.45 + r() * 0.25), a = r() * Math.PI;
      g.fillStyle = r() < 0.06 ? "#6f9a4a" : greens[Math.floor(r() * greens.length)];
      // (Tiled: a leaf over an edge is drawn again over the other, so the repeat has no seam.)
      for (const ox of [0, x < 8 ? 256 : x > 248 ? -256 : 0]) for (const oy of [0, y < 8 ? 256 : y > 248 ? -256 : 0]) {
        g.beginPath(); g.ellipse(x + ox, y + oy, w, h, a, 0, Math.PI * 2); g.fill();
      }
    }
    for (let i = 0; i < 260; i += 1) { g.fillStyle = "rgba(10,20,8,0.55)"; g.beginPath(); g.arc(r() * 256, r() * 256, 1 + r() * 2.2, 0, Math.PI * 2); g.fill(); }
  });
  const soil = make((g, r) => {
    g.fillStyle = "#4b3424"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3800; i += 1) {
      const v = r();
      g.fillStyle = v < 0.45 ? "#3c2a1d" : v < 0.8 ? "#5a3f2b" : v < 0.95 ? "#6e5036" : "#7d6650";
      const x = r() * 256, y = r() * 256, w = 1 + r() * 3.5;
      g.fillRect(x, y, w, w * (0.4 + r() * 0.5));
    }
  });
  HEDGE_TEXTURES = { leaves, soil };
  return HEDGE_TEXTURES;
}
//: Along a bed's middle line ``pts`` ([[x, z]...]): the point and the way at ``s`` metres.
function bedPointAt(pts, cum, s) {
  let i = 1;
  while (i < pts.length - 1 && cum[i] < s) i += 1;
  const a = pts[i - 1], b = pts[i], L = cum[i] - cum[i - 1] || 1, k = Math.max(0, Math.min(1, (s - cum[i - 1]) / L));
  const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
  return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, ux, uz, i, k };
}
//: The dividers' beds planted (DIVIDER_BEDS of a PLANTED_DIVIDERS street): soil, the hedge in
//: bushes, its sprigs and twigs. ``poles``: what stands on the divider ({x, z} or [x, z]).
function addDividerHedges(poles = []) {
  const beds = (typeof DIVIDER_BEDS !== "undefined" ? DIVIDER_BEDS : []).filter((b) => b.street && PLANTED_DIVIDERS.test(b.street) && b.pts.length >= 3);
  if (!beds.length) return hedgeStats;
  const T = hedgeTextures();
  const poleXZ = poles.map((p) => (Array.isArray(p) ? p : [p?.x, p?.z])).filter(([x, z]) => Number.isFinite(x) && Number.isFinite(z));
  const soil = { p: [], uv: [], i: [] }, hedge = { p: [], uv: [], c: [], i: [] };
  const sprigs = [], twigs = [];
  const yAt = (bed, x, z) => { const top = pavementTopAt(x, z); return (top === undefined ? bed.top : Math.max(top, bed.top - 0.02)) + groundLiftAt(x, z); };
  for (const bed of beds) {
    const pts = bed.pts, cum = [0];
    for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    const halfAt = (s) => { const p = bedPointAt(pts, cum, s); return bed.half[p.i - 1] + (bed.half[p.i] - bed.half[p.i - 1]) * p.k; };
    const [n0, n1] = bed.noses || [halfAt(1), halfAt(total - 1)];
    if (!(total > n0 + n1 + 1.5) || Math.max(...bed.half) < HEDGE_KERB_M * 2 + 0.3) continue;
    hedgeStats.beds += 1;
    const rand = hedgeStream(Math.round(pts[0][0] * 31 + pts[0][1] * 17) ^ 0x9e37);
    // The soil: the bed inside the kerb's top, its ends round as the noses are.
    const soilHalf = (s) => Math.max(0, halfAt(s) - HEDGE_KERB_M);
    const left = [], right = [];
    const nose = (s0, r, dir) => {
      const c = bedPointAt(pts, cum, s0), rr = Math.max(0.05, r - HEDGE_KERB_M);
      for (let k = 0; k <= 8; k += 1) {
        const th = (Math.PI / 2) * (k / 8);
        const a = -dir * rr * Math.cos(th), w = rr * Math.sin(th);
        const x = c.x + c.ux * a, z = c.z + c.uz * a;
        left.push([x - c.uz * w, z + c.ux * w]); right.push([x + c.uz * w, z - c.ux * w]);
      }
    };
    nose(n0, n0, 1);
    for (let s = n0 + HEDGE_STEP_M; s < total - n1; s += HEDGE_STEP_M) {
      const c = bedPointAt(pts, cum, s), w = soilHalf(s);
      left.push([c.x - c.uz * w, c.z + c.ux * w]); right.push([c.x + c.uz * w, c.z - c.ux * w]);
    }
    { const l = [], r = []; const keepL = left.length, keepR = right.length; nose(total - n1, n1, -1); l.push(...left.splice(keepL).reverse()); r.push(...right.splice(keepR).reverse()); left.push(...l); right.push(...r); }
    // (Laid as a ladder between its two sides: the strip is long and narrow.)
    right.reverse();
    const sBase = soil.p.length / 3;
    const L = left.length, R = right.length;
    for (const [x, z] of left) { soil.p.push(x, yAt(bed, x, z) + 0.004, z); soil.uv.push(x / 1.2, z / 1.2); }
    for (const [x, z] of right) { soil.p.push(x, yAt(bed, x, z) + 0.004, z); soil.uv.push(x / 1.2, z / 1.2); }
    // Left run 0..L-1 and right run L..L+R-1 (right reversed above): pair them by along.
    const leftIdx = (k) => sBase + Math.min(L - 1, Math.round(k * (L - 1)));
    const rightIdx = (k) => sBase + L + Math.min(R - 1, Math.round((1 - k) * (R - 1)));
    const N = Math.max(L, R);
    for (let k = 0; k + 1 < N; k += 1) {
      const a = leftIdx(k / (N - 1)), b = leftIdx((k + 1) / (N - 1)), c = rightIdx((k + 1) / (N - 1)), d = rightIdx(k / (N - 1));
      if (a !== b) soil.i.push(a, b, c);
      if (c !== d) soil.i.push(a, c, d);
    }
    // The bushes: along the bed short of its noses, round each pole, in lengths with gaps.
    const s0 = n0 + HEDGE_NOSE_GAP_M, s1 = total - n1 - HEDGE_NOSE_GAP_M;
    const blocked = [];
    for (const [px, pz] of poleXZ) {
      let best = null;
      for (let i = 1; i < pts.length; i += 1) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
        const d = Math.hypot(ax + dx * t - px, az + dz * t - pz);
        if (!best || d < best.d) best = { d, s: cum[i - 1] + Math.sqrt(l2) * t };
      }
      if (best && best.d < halfAt(best.s) + 0.25) blocked.push([best.s - HEDGE_POLE_CLEAR_M, best.s + HEDGE_POLE_CLEAR_M]);
    }
    blocked.sort((a, b) => a[0] - b[0]);
    const free = [];
    let from = s0;
    for (const [b0, b1] of blocked) { if (b0 > from) free.push([from, Math.min(b0, s1)]); from = Math.max(from, b1); }
    if (from < s1) free.push([from, s1]);
    for (const [f0, f1] of free) {
      let s = f0;
      while (f1 - s > 0.6) {
        let len = HEDGE_BUSH_M[0] + rand() * (HEDGE_BUSH_M[1] - HEDGE_BUSH_M[0]);
        // (The last of a run takes what is left rather than leaving a stub of soil.)
        if (f1 - s - len < HEDGE_BUSH_M[0] * 0.6) len = f1 - s;
        bush(bed, pts, cum, s, Math.min(f1, s + len), soilHalf, rand, yAt);
        s += len + HEDGE_GAP_M[0] + rand() * (HEDGE_GAP_M[1] - HEDGE_GAP_M[0]);
      }
    }
  }
  // One bush: a trimmed block along the bed from ``a`` to ``b`` (m), its section a little
  // narrower at the top than at the foot with its top edges rounded off, its faces bulging and
  // sagging a little, and its sprigs and twigs.
  function bush(bed, pts, cum, a, b, soilHalf, rand, yAt) {
    hedgeStats.bushes += 1; hedgeStats.metres += b - a;
    const H = HEDGE_HEIGHT_M + (rand() - 0.5) * 0.05, lean = (rand() - 0.5) * 0.02;
    // The section, from the left foot round over the top to the right foot: [across (of the
    // half-width), up (of the height)], with the shade it takes (the top catches the light).
    const SEC = [[-1, 0, 0.72], [-1.0, 0.45, 0.85], [-0.97, 0.86, 0.95], [-0.88, 0.97, 1.05], [-0.6, 1.0, 1.1], [0, 1.0, 1.12], [0.6, 1.0, 1.1], [0.88, 0.97, 1.05], [0.97, 0.86, 0.95], [1.0, 0.45, 0.85], [1, 0, 0.72]];
    const stations = [];
    const n = Math.max(2, Math.ceil((b - a) / 0.35));
    for (let k = 0; k <= n; k += 1) {
      const s = a + (b - a) * (k / n), c = bedPointAt(pts, cum, s);
      const w = Math.max(0.12, soilHalf(s) - HEDGE_SOIL_SHOW_M);
      // The ends rounded in a little over their last 12 cm, as clipped.
      const end = Math.min(s - a, b - s), round = end < 0.12 ? Math.sqrt(Math.max(0, end / 0.12)) * 0.25 + 0.75 : 1;
      stations.push({ c, w: w * round, y: yAt(bed, c.x, c.z), h: H * (end < 0.12 ? 0.9 + 0.1 * end / 0.12 : 1) });
    }
    const base = hedge.p.length / 3, wobble = () => (rand() - 0.5) * 0.028;
    for (const st of stations) {
      const { c } = st, nx = -c.uz, nz = c.ux;   // the left, across the bed
      for (const [q, u, shade] of SEC) {
        const out = (Math.abs(q) > 0.5 && u > 0.05 ? wobble() : 0) + (u > 0.9 && Math.abs(q) < 0.9 ? 0 : 0);
        const across = q * st.w * (1 - 0.06 * u) + Math.sign(q) * out + lean * u;
        const up = u * st.h + (u > 0.95 ? wobble() * 0.6 : 0);
        hedge.p.push(c.x + nx * across, st.y + up, c.z + nz * across);
        hedge.c.push(shade * (0.94 + rand() * 0.1), shade * (0.95 + rand() * 0.1), shade * (0.92 + rand() * 0.08));
      }
    }
    // UVs: along the bush and round its section, a metre to a repeat.
    let along = 0;
    for (let k = 0; k < stations.length; k += 1) {
      if (k) along += Math.hypot(stations[k].c.x - stations[k - 1].c.x, stations[k].c.z - stations[k - 1].c.z);
      let round = 0;
      for (let j = 0; j < SEC.length; j += 1) {
        if (j) round += Math.hypot((SEC[j][0] - SEC[j - 1][0]) * stations[k].w, (SEC[j][1] - SEC[j - 1][1]) * stations[k].h);
        hedge.uv.push(along / 0.9, round / 0.9);
      }
    }
    const S = SEC.length;
    for (let k = 0; k + 1 < stations.length; k += 1) for (let j = 0; j + 1 < S; j += 1) {
      const p = base + k * S + j, q = p + S;
      hedge.i.push(p, p + 1, q, p + 1, q + 1, q);
    }
    // The two ends, closed: a fan from the middle of each end's section.
    for (const [k, flip] of [[0, true], [stations.length - 1, false]]) {
      const st = stations[k], mid = hedge.p.length / 3;
      hedge.p.push(st.c.x, st.y + st.h * 0.5, st.c.z); hedge.uv.push(0.5, 0.5); hedge.c.push(0.82, 0.84, 0.8);
      for (let j = 0; j + 1 < S; j += 1) { const p = base + k * S + j; if (flip) hedge.i.push(mid, p + 1, p); else hedge.i.push(mid, p, p + 1); }
    }
    // Its sides, for the walker.
    const first = stations[0], last = stations[stations.length - 1];
    for (const side of [1, -1]) for (let k = 0; k + 1 < stations.length; k += 1) {
      const p = stations[k], q = stations[k + 1];
      addHedgeWall([p.c.x - p.c.uz * p.w * side, p.c.z + p.c.ux * p.w * side, q.c.x - q.c.uz * q.w * side, q.c.z + q.c.ux * q.w * side]);
    }
    for (const st of [first, last]) addHedgeWall([st.c.x - st.c.uz * st.w, st.c.z + st.c.ux * st.w, st.c.x + st.c.uz * st.w, st.c.z - st.c.ux * st.w]);
    // Sprigs the shears missed: on the top, three or so a metre, standing up out of it; on each
    // side two, standing out of it; and a twig a metre or so, a bare stem with leaves at its end.
    const len = b - a;
    const put = (list, s, q, u, out, up, size) => {
      const st = bedPointAt(pts, cum, s), w = Math.max(0.12, soilHalf(s) - HEDGE_SOIL_SHOW_M), y = yAt(bed, st.x, st.z);
      const nx = -st.uz, nz = st.ux;
      list.push({ x: st.x + nx * (q * w + Math.sign(q) * out), y: y + u * H + up, z: st.z + nz * (q * w + Math.sign(q) * out), size, nx: nx * Math.sign(q || 1), nz: nz * Math.sign(q || 1), q, ax: st.ux, az: st.uz });
    };
    for (let k = 0, m = Math.round(len * (2.5 + rand() * 1.5)); k < m; k += 1) put(sprigs, a + rand() * len, (rand() - 0.5) * 1.6, 1, 0, 0.01 + rand() * 0.06, 0.035 + rand() * 0.04);
    for (const side of [-1, 1]) for (let k = 0, m = Math.round(len * (1.5 + rand() * 1.2)); k < m; k += 1) put(sprigs, a + rand() * len, side, 0.25 + rand() * 0.7, 0.01 + rand() * 0.05, 0, 0.03 + rand() * 0.035);
    for (let k = 0, m = Math.max(1, Math.round(len * (0.6 + rand() * 0.8))); k < m; k += 1) {
      const top = rand() < 0.35, q = top ? (rand() - 0.5) * 1.4 : (rand() < 0.5 ? -1 : 1);
      put(twigs, a + 0.2 + rand() * (len - 0.4), q, top ? 0.98 : 0.35 + rand() * 0.6, 0, 0, 0.09 + rand() * 0.14);
      const tw = twigs[twigs.length - 1];
      tw.top = top; tw.tilt = 0.25 + rand() * 0.6; tw.spin = (rand() - 0.5) * 1.2;
    }
  }
  const meshes = [];
  if (soil.i.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(soil.p, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(soil.uv, 2));
    g.setIndex(soil.i); g.computeVertexNormals();
    // (Faces up whichever way its rings ran.)
    const nrm = g.attributes.normal;
    let down = 0; for (let k = 0; k < nrm.count; k += 1) if (nrm.getY(k) < 0) down += 1;
    if (down > nrm.count / 2) { const idx = g.index.array; for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } g.computeVertexNormals(); }
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: T.soil, color: 0xffffff, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    m.userData = { surface: "median_soil", provenance: "inferred_visual" }; m.receiveShadow = true;
    meshes.push(m);
  }
  if (hedge.i.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(hedge.p, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(hedge.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(hedge.c, 3));
    g.setIndex(hedge.i); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: T.leaves, vertexColors: true, color: 0xffffff, roughness: 0.92, metalness: 0 }));
    m.userData = { surface: "hedge", provenance: "inferred_visual" }; m.castShadow = true; m.receiveShadow = true;
    meshes.push(m);
  }
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  if (sprigs.length || twigs.length) {
    // A sprig: a few leaves bunched (a squashed, lumpy ball), a shade or two off the hedge's.
    const leafy = new THREE.IcosahedronGeometry(1, 0);
    { const P = leafy.attributes.position; for (let k = 0; k < P.count; k += 1) { const f = 0.75 + 0.5 * ((Math.sin(k * 12.9898) * 43758.5453) % 1 + 1) % 1; P.setXYZ(k, P.getX(k) * f, P.getY(k) * f * 0.7, P.getZ(k) * f); } leafy.computeVertexNormals(); }
    const all = sprigs.concat(twigs.map((t) => {
      // (The leaves at a twig's end.)
      const out = t.top ? 0 : t.size * Math.sin(t.tilt), up = t.top ? t.size : t.size * Math.cos(t.tilt);
      return { x: t.x + t.nx * out + t.ax * t.spin * 0.04, y: t.y + up, z: t.z + t.nz * out + t.az * t.spin * 0.04, size: 0.028 + t.size * 0.12 };
    }));
    const leafMesh = new THREE.InstancedMesh(leafy, new THREE.MeshStandardMaterial({ map: T.leaves, color: 0xffffff, roughness: 0.9 }), all.length);
    all.forEach((p, k) => {
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(k * 1.7, k * 2.3, k * 0.9);
      dummy.scale.set(p.size * (0.8 + (k % 5) * 0.08), p.size, p.size * (0.9 + (k % 3) * 0.1)); dummy.updateMatrix();
      leafMesh.setMatrixAt(k, dummy.matrix);
      leafMesh.setColorAt(k, tint.setRGB(0.85 + (k % 7) * 0.035, 0.9 + (k % 4) * 0.04, 0.8 + (k % 6) * 0.03));
    });
    leafMesh.instanceMatrix.needsUpdate = true; if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    leafMesh.userData = { surface: "hedge_sprig", provenance: "inferred_visual" };
    meshes.push(leafMesh);
    hedgeStats.sprigs = all.length;
  }
  if (twigs.length) {
    const stem = new THREE.CylinderGeometry(0.0035, 0.0065, 1, 4).translate(0, 0.5, 0);
    const mesh = new THREE.InstancedMesh(stem, new THREE.MeshStandardMaterial({ color: 0x5b4a33, roughness: 0.95 }), twigs.length);
    const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
    twigs.forEach((t, k) => {
      const out = t.top ? 0 : Math.sin(t.tilt), rise = t.top ? 1 : Math.cos(t.tilt);
      dir.set(t.nx * out + t.ax * t.spin * 0.3, rise, t.nz * out + t.az * t.spin * 0.3).normalize();
      // (From a few centimetres inside the hedge: it grows out of it.)
      dummy.position.set(t.x - t.nx * 0.04 * (t.top ? 0 : 1), t.y - (t.top ? 0.04 : 0), t.z - t.nz * 0.04 * (t.top ? 0 : 1));
      dummy.quaternion.setFromUnitVectors(up, dir); dummy.scale.set(1, t.size + 0.04, 1); dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData = { surface: "hedge_twig", provenance: "inferred_visual" };
    meshes.push(mesh);
    hedgeStats.twigs = twigs.length;
  }
  for (const m of meshes) { m.name = `divider-hedge:${m.userData.surface}`; groups.furniture.add(m); }
  return hedgeStats;
}
window.kerbsideHedges = hedgeStats;   // (for checks: beds, bushes, metres, sprigs, twigs)
