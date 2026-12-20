// ---- the soil of a bare tree pit, heaped and lumpy, and the pebbles kicked out of it ----------
//: A tree pit with no grate is soil, not a painted square: it is heaped toward the trunk, lumpy
//: with clods and hollows, darker down in them, and the grit and gravel in it is kicked out over
//: the paving round it. Near the walker each bare opening (module 18, footway pits) gets its
//: heaped soil over the flat one and a scatter of pebbles -- in the soil, round its lip and a
//: little way onto the squares -- in cells, so only those near are drawn (DETAIL_RANGE_M).
//: Everything is placed by the pit's own place in the world, the same on every visit.
const PIT_SOIL = {
  // The heap: from the lip (level with the flat pit) to its crown at the trunk, and the clods.
  grid: 8, lip: 0.78, crown_m: 0.065, base_m: 0.014, clod_m: 0.022, hollow_dark: 0.5,
  // Pebbles: how many in the soil, round the lip, and out on the paving (to ``spill_m`` past it);
  // their size (m, radius) and their colours (the city's chert and basalt, sandstone, a pale one).
  pebbles: { soil: 24, lip: 10, spill: 10, spill_m: 0.6, r_m: [0.005, 0.016],
    colours: [[0.4, 0.38, 0.35], [0.28, 0.27, 0.26], [0.5, 0.43, 0.35], [0.46, 0.33, 0.28], [0.58, 0.56, 0.52], [0.34, 0.29, 0.23]] },
  cell_m: 60,
};
const BARE_PITS = [];
let pitSoilMap = null;
//: A hash of a point in the world, 0..1 (cm grid), with a salt.
function pitHash(x, z, salt) {
  return (hashString(`pit:${Math.round(x * 100)}:${Math.round(z * 100)}:${salt}`) % 100000) / 100000;
}
//: A value noise over the world (period ``m``), 0..1, from pitHash at its corners.
function pitNoise(x, z, m, salt) {
  const gx = x / m, gz = z / m, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const h = (a, b) => (hashString(`pn:${ix + a}:${iz + b}:${salt}`) % 100000) / 100000;
  return (h(0, 0) * (1 - sx) + h(1, 0) * sx) * (1 - sz) + (h(0, 1) * (1 - sx) + h(1, 1) * sx) * sz;
}
//: The heap of one pit: its corners [[x, z] x4] (in order round it) at height ``y``.
function pitSoilHeap(corners, y, out) {
  const N = PIT_SOIL.grid, base = out.positions.length / 3;
  const [c0, c1, c2, c3] = corners;
  for (let j = 0; j <= N; j += 1) for (let i = 0; i <= N; i += 1) {
    const u = i / N, v = j / N;
    const x = (c0[0] * (1 - u) + c1[0] * u) * (1 - v) + (c3[0] * (1 - u) + c2[0] * u) * v;
    const z = (c0[1] * (1 - u) + c1[1] * u) * (1 - v) + (c3[1] * (1 - u) + c2[1] * u) * v;
    const du = (u - 0.5) * 2, dv = (v - 0.5) * 2, edge = Math.max(Math.abs(du), Math.abs(dv)), r = Math.hypot(du, dv) / Math.SQRT2;
    // Held at the lip; heaped to the crown at the trunk; clods and hollows over it all.
    const inside = 1 - Math.min(1, Math.max(0, (edge - PIT_SOIL.lip) / (1 - PIT_SOIL.lip)));
    const heap = PIT_SOIL.base_m + PIT_SOIL.crown_m * Math.pow(1 - Math.min(1, r * 1.25), 1.6);
    const clod = (pitNoise(x, z, 0.09, 1) - 0.5) * 2 * PIT_SOIL.clod_m + (pitHash(x, z, 2) - 0.5) * PIT_SOIL.clod_m * 0.6;
    const h = inside * Math.max(0, heap + clod);
    out.positions.push(x, y + h, z);
    out.uvs.push(u, v);
    // Darker down in a hollow and at the lip (damp), lighter on a dry crown.
    const lift = Math.min(1, h / (PIT_SOIL.base_m + PIT_SOIL.crown_m));
    const tone = 1 - PIT_SOIL.hollow_dark * (1 - lift) * (0.6 + 0.4 * pitNoise(x, z, 0.21, 3)) + 0.12 * (pitHash(x, z, 4) - 0.5);
    out.colours.push(tone, tone * 0.98, tone * 0.95);
  }
  for (let j = 0; j < N; j += 1) for (let i = 0; i < N; i += 1) {
    const a = base + j * (N + 1) + i, b = a + 1, c = a + N + 2, d = a + N + 1;
    out.indices.push(a, c, b, a, d, c);
  }
}
//: The pebbles of one pit: in its soil, along its lip and out onto the paving round it.
function pitPebbles(corners, y, out) {
  const P = PIT_SOIL.pebbles, [c0, c1, , c3] = corners;
  const cx = (corners[0][0] + corners[2][0]) / 2, cz = (corners[0][1] + corners[2][1]) / 2;
  const ux = (c1[0] - c0[0]) / 2, uz = (c1[1] - c0[1]) / 2, vx = (c3[0] - c0[0]) / 2, vz = (c3[1] - c0[1]) / 2;
  const half = Math.hypot(ux, uz), halfV = Math.hypot(vx, vz);
  const at = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
  const lay = (x, z, lift, k) => {
    const r = P.r_m[0] + (P.r_m[1] - P.r_m[0]) * Math.pow(pitHash(x, z, 10 + k), 2.2);
    const colour = P.colours[Math.floor(pitHash(x, z, 20 + k) * P.colours.length)];
    const tone = 0.85 + 0.3 * pitHash(x, z, 30 + k);
    out.push({ x, y: y + lift + r * 0.35, z, r, yaw: pitHash(x, z, 40 + k) * Math.PI * 2, tilt: pitHash(x, z, 50 + k) * 0.6,
      flat: 0.45 + 0.4 * pitHash(x, z, 60 + k), colour: colour.map((c) => c * tone) });
  };
  for (let k = 0; k < P.soil; k += 1) {
    const u = (pitHash(cx, cz, 100 + k) - 0.5) * 1.7, v = (pitHash(cx, cz, 200 + k) - 0.5) * 1.7;
    const [x, z] = at(u, v);
    lay(x, z, PIT_SOIL.base_m + PIT_SOIL.crown_m * 0.3 * (1 - Math.min(1, Math.hypot(u, v))), k);
  }
  // Round the lip: on the cut edge of the squares, a few to a side.
  for (let k = 0; k < P.lip; k += 1) {
    const side = Math.floor(pitHash(cx, cz, 300 + k) * 4), t = (pitHash(cx, cz, 400 + k) - 0.5) * 2;
    const out1 = 1 + (pitHash(cx, cz, 500 + k) - 0.3) * 0.12;
    const [u, v] = side === 0 ? [t, -out1] : side === 1 ? [out1, t] : side === 2 ? [t, out1] : [-out1, t];
    const [x, z] = at(u, v);
    lay(x, z, 0, 1000 + k);
  }
  // Out on the paving: fewer the further, never into the road or a building.
  for (let k = 0; k < P.spill; k += 1) {
    const side = Math.floor(pitHash(cx, cz, 600 + k) * 4), t = (pitHash(cx, cz, 700 + k) - 0.5) * 2.4;
    const far = 1 + Math.pow(pitHash(cx, cz, 800 + k), 1.8) * P.spill_m / Math.max(0.2, side % 2 ? half : halfV);
    const [u, v] = side === 0 ? [t, -far] : side === 1 ? [far, t] : side === 2 ? [t, far] : [-far, t];
    const [x, z] = at(u, v);
    if (pavementSurfaceAt(x, z) === null || insideCarriageway(x, z, 0) || buildingAt(x, z)) continue;
    const top = pavementTopAt(x, z);
    lay(x, z, (top === undefined ? y : top) - y, 2000 + k);
  }
}
//: The heaps and pebbles of every bare pit in BARE_PITS, in cells; their counts in
//: window.kerbsidePitSoil().
const pitSoilStats = { pits: 0, pebbles: 0, cells: 0 };
function addPitSoil(pits) {
  if (!pits.length || (typeof HEADSET !== "undefined" && HEADSET)) return;
  pitSoilMap ||= soilTexture();
  const cells = new Map();
  for (const pit of pits) {
    const key = `${Math.floor(pit.x / PIT_SOIL.cell_m)}:${Math.floor(pit.z / PIT_SOIL.cell_m)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(pit);
  }
  const soil = new THREE.MeshStandardMaterial({ map: pitSoilMap, vertexColors: true, color: 0xffffff, roughness: 1.0, metalness: 0.0,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const stone = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0, flatShading: true });
  const pebble = new THREE.IcosahedronGeometry(1, 0);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  for (const list of cells.values()) {
    const heap = { positions: [], uvs: [], colours: [], indices: [] }, stones = [];
    for (const pit of list) { pitSoilHeap(pit.corners, pit.y, heap); pitPebbles(pit.corners, pit.y, stones); }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(heap.positions, 3));
    geom.setAttribute("uv", new THREE.Float32BufferAttribute(heap.uvs, 2));
    geom.setAttribute("color", new THREE.Float32BufferAttribute(heap.colours, 3));
    geom.setIndex(heap.indices);
    geom.computeVertexNormals();
    const mound = new THREE.Mesh(geom, soil);
    // (Heights as the flat pit's, before the ground is stood on the hill: lifted with it, module 18.)
    mound.userData = { surface: "tree_pit_soil" };
    mound.receiveShadow = true;
    groups.ground.add(mound);
    if (stones.length) {
      const mesh = new THREE.InstancedMesh(pebble, stone, stones.length);
      stones.forEach((st, i) => {
        q.setFromEuler(e.set(st.tilt, st.yaw, st.tilt * 0.5));
        m.compose(p.set(st.x, st.y, st.z), q, s.set(st.r * (1.1 + st.flat * 0.4), st.r * st.flat, st.r));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, c.setRGB(...st.colour));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      mesh.userData = { surface: "pebbles", noSolid: true };
      groups.ground.add(mesh);
    }
    pitSoilStats.pits += list.length;
    pitSoilStats.pebbles += stones.length;
    pitSoilStats.cells += 1;
  }
  try { cullForced = true; } catch { /* the cull indexes them when it is defined */ }
}
if (typeof window !== "undefined") window.kerbsidePitSoil = () => ({ ...pitSoilStats });
