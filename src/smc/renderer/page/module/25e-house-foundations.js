// ---- the foundation a house stands on (docs/199, with ?grades=1) ----------------------------
//
// A house's floor is level with the ground at its own front (entryFloorY), and the pavement beside it runs down
// the hill: the wall went straight into the slope. With the streets shaped, a home's walls along a street stand on a
// concrete foundation, level on top and stepped down with the hill, open at every door, garage and stair
// (docs/house-foundation.mjs). A door reached by a stoop keeps it: the floor is the one its stair was planned to.
// Inferred: nothing records a foundation.
var HOUSE_FOUNDATIONS_DONE = typeof STREET_GRADES === "undefined" || !STREET_GRADES, HOUSE_FOUNDATION_STATS = null;
function pumpHouseFoundations() {
  if (HOUSE_FOUNDATIONS_DONE || typeof HOME_OPENINGS_SETTLED === "undefined" || !HOME_OPENINGS_SETTLED || !INTERIORS_SETTLED) return;
  startHouseFoundations();
}
function startHouseFoundations() {
  HOUSE_FOUNDATIONS_DONE = true;
  return import(sharedAsset("house-foundation.mjs")).then(buildHouseFoundations).then(() => HOUSE_FOUNDATION_STATS).catch((error) => { console.warn("kerbside: no foundations", error); return null; });
}
//: (No frame is ever drawn in an export, and the pump hangs on them: tools/unreal/export_tiles.mjs asks here.)
window.kerbsideBuildFoundations = () => (HOUSE_FOUNDATIONS_DONE ? Promise.resolve(HOUSE_FOUNDATION_STATS) : startHouseFoundations());
function buildHouseFoundations({ planFoundation, FOUNDATION: F }) {
  const stats = HOUSE_FOUNDATION_STATS = { houses: 0, courses: 0, metres: 0, stepped: 0 }, cells = new Map(), colour = new THREE.Color();
  const street = STREET_GRADES.ground, onStreet = (x, z) => (street.at(x, z)?.q ?? 0) > 0.05;
  const quad = (k, P, n) => {
    const base = k.p.length / 3;
    for (const [x, y, z] of P) { k.p.push(x, y, z); k.n.push(...n); k.uv.push(Math.abs(n[1]) > 0.5 ? x : x * -n[2] + z * n[0], Math.abs(n[1]) > 0.5 ? z : y); k.c.push(colour.r, colour.g, colour.b); }
    const [A, B, C] = P, e = B.map((v, i) => v - A[i]), h = C.map((v, i) => v - A[i]);
    const facing = (e[1] * h[2] - e[2] * h[1]) * n[0] + (e[2] * h[0] - e[0] * h[2]) * n[1] + (e[0] * h[1] - e[1] * h[0]) * n[2];
    k.i.push(...(facing > 0 ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2]));
  };
  for (const id of HOME_RENDER.keys()) {
    const entry = footprintById.get(id), ring = entry?.local;
    if (!ring || entry.way._structure || entry.way._hasDesignedFront || hasStorefront(entry.way)) continue;
    let area = 0;
    for (let i = 0; i + 1 < ring.length; i += 1) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    const floor = entryFloorY(entry), seed = planterHash(`${id}:foundation`);
    let any = false;
    for (let edge = 0; edge + 1 < ring.length; edge += 1) {
      const a = ring[edge], b = ring[edge + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < F.least_m) continue;
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = area > 0 ? uz : -uz, nz = area > 0 ? -ux : ux;   // out of the house
      if (!onStreet((a[0] + b[0]) / 2 + nx, (a[1] + b[1]) / 2 + nz)) continue;
      const gaps = garageSpansOnEdge(entry, edge).map(([u, w]) => [u - w / 2 - GARAGE_SURROUND.jamb_w - 0.03, u + w / 2 + GARAGE_SURROUND.jamb_w + 0.03]);
      for (const d of entry.doors || []) {
        const u = (d.cx - a[0]) * ux + (d.cz - a[1]) * uz, off = Math.abs((d.cx - a[0]) * nx + (d.cz - a[1]) * nz);
        // (A stair in front of the house takes its own breadth; a recess, its side walls'.)
        const half = d.frontStair ? (d.frontStair.side ? (d.frontStair.flightRun || 0) + 1.2 : Math.max(d.width, d.frontStair.width || 0) / 2 + 0.05) : d.width / 2 + 0.36;
        if (off < 3 && u > -half && u < L + half) gaps.push([u - half, u + half]);
      }
      const out = F.proud_m + 0.04, courses = planFoundation({ length: L, floor, gaps, groundAt: (u) => {
        const x = a[0] + ux * u, z = a[1] + uz * u, q = Math.max(0.05, Math.min(L - 0.05, u));
        return buildingAt(a[0] + ux * q + nx * 0.3, a[1] + uz * q + nz * 0.3) ? NaN : groundLiftAt(x + nx * out, z + nz * out);
      } }, F);
      if (!courses.length) continue;
      any = true; stats.courses += courses.length; if (courses.length > 1) stats.stepped += 1;
      const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], key = `${Math.floor(mx / 80)}:${Math.floor(mz / 80)}`;
      if (!cells.has(key)) cells.set(key, { p: [], n: [], uv: [], c: [], i: [] });
      const k = cells.get(key);
      colour.setHSL(0.095, 0.05 + 0.04 * seed, 0.5 + 0.12 * planterHash(`${id}:tone`));
      for (const { u0, u1, top, bottom } of courses) {
        stats.metres += u1 - u0;
        // (Round a corner of the house the two walls' courses meet.)
        const s = u0 < 0.01 ? -F.proud_m : u0, e = u1 > L - 0.01 ? L + F.proud_m : u1, at = (u, o, y) => [a[0] + ux * u + nx * o, y, a[1] + uz * u + nz * o];
        quad(k, [at(s, F.proud_m, bottom), at(e, F.proud_m, bottom), at(e, F.proud_m, top), at(s, F.proud_m, top)], [nx, 0, nz]);
        quad(k, [at(s, -0.02, top), at(e, -0.02, top), at(e, F.proud_m, top), at(s, F.proud_m, top)], [0, 1, 0]);
        for (const [u, w] of [[s, -1], [e, 1]]) quad(k, [at(u, -0.02, bottom), at(u, F.proud_m, bottom), at(u, F.proud_m, top), at(u, -0.02, top)], [ux * w, 0, uz * w]);
      }
    }
    if (any) stats.houses += 1;
  }
  stats.metres = Math.round(stats.metres);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, map: planterGrain("concrete") });
  for (const k of cells.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(k.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(k.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(k.uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(k.c, 3)); g.setIndex(k.i);
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = mesh.castShadow = true;
    mesh.userData = { surface: "house_foundation", liftedOntoGround: true, noSolid: true, grade: "inferred_not_measured" };
    groups.furniture.add(mesh);
  }
  try { cullForced = true; } catch { /* the cull indexes them when it is defined */ }
}
window.kerbsideFoundations = () => HOUSE_FOUNDATION_STATS;
