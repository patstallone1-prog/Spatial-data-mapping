// Party 5's sample check in the Marina (docs/84-buildings.md): a handful of buildings of each kind,
// not a census. Run as a kb_page step (the body of an async function; `kb.sleep` is there):
//
//   node tools/dev/kb_page.mjs --mode city --max 480 --js scripts/check_buildings_page.js
//
// For each sample it stands the walker on the pavement in front, waits for the rooms, and returns:
//   interior: the stored layout mounted (its file), the share of its drawn points outside the
//             footprint, and the window cuts in its lining (interior_window_reveal meshes);
//   cityRoom: a city-drawn shop room's points outside the footprint;
//   garage:   for a house whose garage the wall fit changed, the drawn door against the opening
//             kept (cm) and the windows over it;
//   shots:    data URLs from the pavement and from inside the front door.
// And, over the whole Marina: touching buildings drawn within delta E 10 of each other.
const opt = Object.assign({
  samples: [
    { id: "272616984", name: "noahs-bagels" },
    { id: "272616974", name: "isa-restaurant" },
    { id: "272616959", name: "city-shop-books" },
    { id: "272610346", name: "city-shop-2027-chestnut" },
  ],
  garage: true, tints: true, wait: 4500, shots: true,
}, window.KB_CHECK || {});
const host = window.kerbside, g = host.activeGuest, G = g.window.kerbside, THREE = host.THREE;
const toHost = (x, y, z) => [x * g.sx + g.ox, y + g.oy, z + g.oz];
const toGuest = (x, z) => [(x - g.ox) / g.sx, z - g.oz];
const r2 = (v) => Math.round(v * 100) / 100;
function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-9) + xi) inside = !inside;
  }
  return inside;
}
function distToRing(x, z, ring) {
  let best = Infinity;
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[i + 1], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return best;
}
function outsideShare(o, ring) {
  const v = new THREE.Vector3(); let n = 0, out = 0, worst = 0, reveals = 0;
  o.updateWorldMatrix(true, true);
  o.traverse((m) => {
    if (m.userData?.surface === "interior_window_reveal") reveals += 1;
    if (!m.isMesh || !m.geometry?.attributes?.position || m.visible === false) return;
    const pos = m.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 300));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const [x, z] = toGuest(v.x, v.z); n += 1;
      if (!pointInRing(x, z, ring)) { const d = distToRing(x, z, ring); if (d > 0.15) out += 1; worst = Math.max(worst, d); }
    }
  });
  return { points: n, outside: out, share: n ? r2(out / n) : null, worstM: r2(worst), windowCuts: reveals };
}
async function shoot(eye, at, fov = 60) {
  const cam = host.camera, old = { fov: cam.fov, p: cam.position.clone(), q: cam.quaternion.clone() };
  cam.fov = fov; cam.updateProjectionMatrix(); cam.position.set(...eye); cam.lookAt(...at); cam.updateMatrixWorld(true);
  host.renderer.render(host.scene, cam);
  const url = host.renderer.domElement.toDataURL("image/jpeg", 0.85);
  cam.fov = old.fov; cam.updateProjectionMatrix(); cam.position.copy(old.p); cam.quaternion.copy(old.q);
  return url;
}
const city = window.kerbsideCity?.();
const places = city?.fleetNow?.()?.roster?.list || [];
const out = { at: new Date().toISOString(), samples: [], garage: null, tints: null, errors: [] };
async function visit(id, name) {
  const e = G.footprintById.get(String(id)), p = places.find((q) => String(q.id) === String(id));
  if (!e) { out.errors.push(`${name}: no building ${id}`); return null; }
  const xs = e.local.map((q) => q[0]), zs = e.local.map((q) => q[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const f = p?.front || { x: cx, z: cz, nx: 0, nz: 1 };
  const ground = G.terrainHeightAt ? G.terrainHeightAt(f.x, f.z) : 0;
  const [ax, , az] = toHost(f.x - f.nx * 3, 0, f.z - f.nz * 3);
  host.avatar.position.x = ax; host.avatar.position.z = az;
  await kb.sleep(opt.wait);
  const row = { id: String(id), name, interior: null, cityRoom: null, shots: {} };
  if (e.interior?.group) row.interior = { file: e.generatedInteriorRef?.file || null, failed: Boolean(e.generatedInteriorFailed), ...outsideShare(e.interior.group, e.local) };
  else if (e.generatedInteriorFailed) row.interior = { file: e.generatedInteriorRef?.file || null, failed: true };
  // Whether the region's own window has a stored layout for this building, and whether the page's
  // own footprints (the ones module 30's showFittedShop asks) know the building at all.
  row.storedRef = Boolean(e.generatedInteriorRef && !e.generatedInteriorFailed);
  row.hostHasEntry = typeof footprintById !== "undefined" && footprintById.has(String(id));
  // The city room standing in this building: the one whose centre is inside its footprint (a
  // neighbour's room 10 m away is not this shop's), else the nearest within 25 m, marked as such.
  let pick = null;
  host.scene.traverse((m) => {
    if (m.name !== "city-shop-seen" && m.name !== "city-shop-room") return;
    const b = new THREE.Box3().setFromObject(m), c = b.getCenter(new THREE.Vector3()), [gx, gz] = toGuest(c.x, c.z);
    const d = Math.hypot(gx - cx, gz - cz), inside = pointInRing(gx, gz, e.local);
    if ((inside && !pick?.inside) || (inside === Boolean(pick?.inside) && d < (pick?.d ?? 25))) pick = { m, d, inside };
  });
  if (pick) row.cityRoom = { centreInside: pick.inside, centreM: r2(pick.d), ...outsideShare(pick.m, e.local) };
  if (opt.shots) {
    row.shots.front = await shoot(toHost(f.x - f.nx * 10, ground + 1.7, f.z - f.nz * 10), toHost(f.x + f.nx * 3, ground + 1.4, f.z + f.nz * 3));
    row.shots.inside = await shoot(toHost(f.x + f.nx * 1.0, ground + 1.6, f.z + f.nz * 1.0), toHost(f.x + f.nx * 8, ground + 1.2, f.z + f.nz * 8), 75);
  }
  return row;
}
for (const s of opt.samples) {
  try { const row = await visit(s.id, s.name); if (row) out.samples.push(row); } catch (error) { out.errors.push(`${s.name}: ${error.message}`); }
}
// ---- a house whose garage the wall fit moved or narrowed ----
if (opt.garage) try {
  const me = toGuest(host.avatar.position.x, host.avatar.position.z);
  let best = null;
  for (const e of G.footprintById.values()) for (const q of e.way.garages || []) {
    if (!q.fittedFrom) continue;
    const c = e.local[0], d = Math.hypot(c[0] - me[0], c[1] - me[1]);
    if (!best || d < best.d) best = { e, q, d };
  }
  out.fittedGarages = [...G.footprintById.values()].reduce((n, e) => n + (e.way.garages || []).filter((q) => q.fittedFrom).length, 0);
  if (best) {
    const { e, q } = best, [ax, ay] = G.xy(q.a[0], q.a[1]), [bx, by] = G.xy(q.b[0], q.b[1]);
    const a = [ax, -ay], b = [bx, -by], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    const gx = a[0] + ux * q.t * L, gz = a[1] + uz * q.t * L, nx = -uz, nz = ux;
    const outward = pointInRing(gx + nx * 0.5, gz + nz * 0.5, e.local) ? -1 : 1;
    const [hx, , hz] = toHost(gx + nx * outward * 3, 0, gz + nz * outward * 3);
    host.avatar.position.x = hx; host.avatar.position.z = hz;
    await kb.sleep(opt.wait);
    // The drawn door: the garage quad nearest the opening's middle.
    let quad = null;
    host.scene.traverse((o) => {
      if (!o.isMesh || o.userData?.surface !== "garage" || !o.geometry?.attributes?.position) return;
      const pos = o.geometry.attributes.position, v = new THREE.Vector3(); o.updateWorldMatrix(true, false);
      for (let i = 0; i + 3 < pos.count; i += 4) {
        const pts = []; for (let k = 0; k < 4; k++) { v.fromBufferAttribute(pos, i + k).applyMatrix4(o.matrixWorld); const [x, z] = toGuest(v.x, v.z); pts.push([x, v.y, z]); }
        const mx = pts.reduce((s, p) => s + p[0], 0) / 4, mz = pts.reduce((s, p) => s + p[2], 0) / 4, d = Math.hypot(mx - gx, mz - gz);
        if (d < 3 && (!quad || d < quad.d)) quad = { pts, d };
      }
    });
    const row = { id: String(e.way.osm_id), fittedFrom: q.fittedFrom, kept: { t: r2(q.t), w: r2(q.w) }, wall: r2(L) };
    if (quad) {
      const along = quad.pts.map((p) => (p[0] - a[0]) * ux + (p[2] - a[1]) * uz), u = q.t * L;
      row.misfitCm = Math.round(100 * Math.max(Math.abs(Math.min(...along) - (u - q.w / 2)), Math.abs(Math.max(...along) - (u + q.w / 2))));
    } else row.misfitCm = null;
    const spec = G.HOME_RENDER.get(String(e.way.osm_id)), layout = spec ? G.homeWindowLayout(e, spec) : null;
    const edge = e.local.findIndex((p, i) => i + 1 < e.local.length && Math.hypot(p[0] - a[0], p[1] - a[1]) < 0.3);
    const wall = layout?.edges.find((w) => w.edge === edge);
    row.windowsOverGarage = (wall?.windows || []).filter((w) => w.u < q.t * L + q.w / 2 && w.u + w.w > q.t * L - q.w / 2 && w.v < layout.floor + (q.h || 2.7)).length;
    if (opt.shots) row.shot = await shoot(toHost(gx + nx * outward * 9, 1.7, gz + nz * outward * 9), toHost(gx, 1.2, gz));
    out.garage = row;
  }
} catch (error) { out.errors.push(`garage: ${error.message}`); }
// ---- touching buildings drawn alike, over the whole Marina ----
if (opt.tints) try {
  const tints = g.window.kerbsideWallTints?.() || {}, CELL = 30, grid = new Map();
  const AREA = [-122.4478, 37.7983, -122.4310, 37.8082];
  const entries = [...G.footprintById.values()].filter((e) => { const c = e.way.centroid || e.way.points?.[0]; return c && c[0] >= AREA[0] && c[0] <= AREA[2] && c[1] >= AREA[1] && c[1] <= AREA[3] && tints[String(e.way.osm_id)]; });
  for (const e of entries) for (let x = Math.floor(e.minX / CELL); x <= Math.floor(e.maxX / CELL); x++) for (let z = Math.floor(e.minZ / CELL); z <= Math.floor(e.maxZ / CELL); z++) { const k = `${x}:${z}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(e); }
  const lab = (hex) => { const c = new THREE.Color(hex), X = 0.4124 * c.r + 0.3576 * c.g + 0.1805 * c.b, Y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, Z = 0.0193 * c.r + 0.1192 * c.g + 0.9505 * c.b, f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116); const fx = f(X / 0.95047), fy = f(Y), fz = f(Z / 1.08883); return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]; };
  let pairs = 0, alike = 0, alikeSameMaterial = 0; const seen = new Set();
  for (const e of entries) for (let i = 0; i + 1 < e.local.length; i++) {
    const [ax, az] = e.local[i], [bx, bz] = e.local[i + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 3) continue;
    let nx = -(bz - az) / L, nz = (bx - ax) / L; const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (pointInRing(mx + nx * 0.3, mz + nz * 0.3, e.local)) { nx = -nx; nz = -nz; }
    const px = mx + nx * 0.15, pz = mz + nz * 0.15;
    for (const o of grid.get(`${Math.floor(px / CELL)}:${Math.floor(pz / CELL)}`) || []) {
      if (o === e || !pointInRing(px, pz, o.local)) continue;
      const key = [e.way.osm_id, o.way.osm_id].sort().join("|"); if (seen.has(key)) continue; seen.add(key);
      const A = tints[String(e.way.osm_id)], B = tints[String(o.way.osm_id)], la = lab(A[1] ?? A[0]), lb = lab(B[1] ?? B[0]);
      pairs += 1; const d = Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
      if (d < 10) { alike += 1; if (A[2] === B[2]) alikeSameMaterial += 1; }
    }
  }
  out.tints = { buildings: entries.length, touchingPairs: pairs, alikeUnderDeltaE10: alike, alikeSameMaterial };
} catch (error) { out.errors.push(`tints: ${error.message}`); }
return out;
