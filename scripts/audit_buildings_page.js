// Party 5's measuring pass over the Marina's buildings, as the page builds them (run through
// tools/dev/kb_page.mjs --js). It returns one JSON object:
//   buildings: every Marina building's openings as laid -- its walls, windows, doors, garages --
//              for scripts/audit_buildings.mjs to measure;
//   rooms:     the rooms built round a walker stood at each shop in turn, each room's drawn
//              points that fall outside its own building's footprint;
//   shots:     pictures (data URLs) of the named places, from the street and from above.
// Window globals read: kerbside (host), kerbside.activeGuest (the Marina), kerbsideCity().
// Options come in through window.KB_AUDIT (set with --eval before this step): {shops: N, shots: [...]}.
// A page run holds the machine's page lock for at most 8 minutes (BRIEF.md): by default this only
// dumps (shops: 0); the rooms of shops are measured in Node from the dump (scripts/audit_buildings.mjs).
const opt = Object.assign({ shops: 0, dwellMs: 1200, shots: [], dump: true, parts: ["buildings", "garages", "places", "shots"], budgetMs: 70000 }, window.KB_AUDIT || {});
// (Each part is timed and stopped at the budget, so one slow part cannot hold the page lock:
// run the parts as separate steps, KB_AUDIT.parts naming one each time.)
const started = Date.now(), want = new Set(opt.parts), timing = {};
const late = () => Date.now() - started > opt.budgetMs;
const host = window.kerbside, g = host.activeGuest, G = g.window.kerbside, THREE = host.THREE;
const AREA = [-122.4478, 37.7983, -122.4310, 37.8082];
const inArea = (p) => p && p[0] >= AREA[0] && p[0] <= AREA[2] && p[1] >= AREA[1] && p[1] <= AREA[3];
const r3 = (v) => Math.round(v * 1000) / 1000;
const toHost = (x, y, z) => [x * g.sx + g.ox, y + g.oy, z + g.oz];
const toGuest = (x, z) => [(x - g.ox) / g.sx, z - g.oz];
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
const entries = [...G.footprintById.values()].filter((e) => inArea(e.way.centroid || e.way.points?.[0]) && e.way.kind === "building");
const out = { at: new Date().toISOString(), guest: { ox: g.ox, oy: g.oy, oz: g.oz, sx: g.sx }, counts: {}, buildings: [], rooms: [], shots: {}, errors: [] };
out.counts.entries = entries.length;
out.timing = timing;
if (want.has("garages")) {
  out.garageDoors = g.window.kerbsideGarageDoors?.() || null;
  out.wallTints = g.window.kerbsideWallTints?.() || null;
}
// ---- every building's openings, as laid ----
let done = 0;
if (opt.dump && want.has("buildings")) for (const e of entries) {
  if (late()) { out.errors.push(`buildings: budget reached after ${done}`); break; }
  if (++done % 250 === 0) { console.log(`audit: ${done} buildings, ${Date.now() - started} ms`); await kb.sleep(0); }
  const id = String(e.way.osm_id), spec = G.HOME_RENDER.get(id);
  const row = { id, ring: e.local.map(([x, z]) => [r3(x), r3(z)]), shops: (e.way.shops || []).map((s) => s.n || s.t), height: e.way.height_m,
    interior: e.generatedInteriorRef ? { file: e.generatedInteriorRef.file, kind: e.generatedInteriorRef.kind || null, origin: e.generatedInteriorRef.origin_lon_lat } : null,
    doors: (e.doors || []).map((d) => ({ edge: d.edge, t0: r3(d.t0), t1: r3(d.t1), w: r3(d.width), source: d.source, atGrade: Boolean(d.atGrade), photo: Boolean(d.photoEntry) })),
    garages: (e.way.garages || []).map((q) => { const [ax, ay] = G.xy(q.a[0], q.a[1]), [bx, by] = G.xy(q.b[0], q.b[1]);
      return { a: [r3(ax), r3(-ay)], b: [r3(bx), r3(-by)], t: r3(q.t), w: r3(q.w || 2.6), h: Number.isFinite(q.h) ? r3(q.h) : null, photo: Boolean(q.photo), certainty: q.certainty || null }; }) };
  if (spec) {
    try {
      const layout = G.homeWindowLayout(e, spec);
      if (layout) {
        row.layout = { bottom: r3(layout.bottom), top: r3(layout.top), floor: r3(layout.floor),
          edges: layout.edges.map((w) => ({ edge: w.edge, length: r3(w.length), windows: w.windows.map((o) => [r3(o.u), r3(o.v), r3(o.w), r3(o.h), o.grade === "image_on_prior_geometry" ? 1 : 0]) })) };
      }
    } catch (error) { out.errors.push(`${id} layout: ${error.message}`); }
  }
  out.buildings.push(row);
}
timing.buildings = Date.now() - started;
// ---- the garage doors drawn, from the merged meshes (their quads) ----
if (want.has("garages")) {
  const quads = [];
  g.window.kerbside.scene?.traverse?.((o) => {});
  host.scene.traverse((o) => {
    if (!o.isMesh || o.userData?.surface !== "garage" || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position, v = new THREE.Vector3();
    o.updateWorldMatrix(true, false);
    for (let i = 0; i + 3 < pos.count; i += 4) {
      const pts = [];
      for (let k = 0; k < 4; k++) { v.fromBufferAttribute(pos, i + k).applyMatrix4(o.matrixWorld); const [gx, gz] = toGuest(v.x, v.z); pts.push([r3(gx), r3(v.y - g.oy), r3(gz)]); }
      quads.push(pts);
    }
  });
  out.garageQuads = quads;
}
// ---- the rooms round each shop ----
const city = window.kerbsideCity?.();
timing.garages = Date.now() - started;
const places = want.has("places") || want.has("shots") ? (city?.fleetNow?.()?.roster?.list || city?.fleetNow?.()?.places || []).filter((p) => p.shops?.length) : [];
out.counts.shopPlaces = places.length;
if (want.has("places")) out.places = places.map((p) => ({ id: String(p.id), name: p.name, shops: p.shops, x: r3(p.x), z: r3(p.z), front: p.front, door: p.door && { x: r3(p.door.x), z: r3(p.door.z), from: p.door.from },
  ring: p.ring?.map(([x, z]) => [r3(x), r3(z)]), kitchen: city.view?.()?.kitchenKind?.(p) || null }));
function roomsNear(id, ring) {
  const found = [];
  host.scene.traverse((o) => {
    if (!o.isGroup || !(o.name === "city-shop-seen" || o.name === "city-shop-room" || o.name === `interior:${id}` || /^interior:/.test(o.name) || o.name.startsWith("generated-interior"))) return;
    found.push(o);
  });
  return found;
}
function measureRoom(o, ring) {
  const v = new THREE.Vector3(); let n = 0, outside = 0, far = 0, worst = 0;
  o.updateWorldMatrix(true, true);
  o.traverse((m) => {
    if (!m.isMesh || !m.geometry?.attributes?.position || m.visible === false) return;
    const pos = m.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 400));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const [x, z] = toGuest(v.x, v.z);
      n++;
      if (!pointInRing(x, z, ring)) { const d = distToRing(x, z, ring); if (d > 0.1) outside++; if (d > 0.5) far++; worst = Math.max(worst, d); }
    }
  });
  return { name: o.name, points: n, outside, far, worst: r3(worst) };
}
const avatar = host.avatar;
const targets = places.slice(0, opt.shops);
for (const p of targets) {
  const ring = p.ring;
  if (!ring) continue;
  const f = p.front || { x: p.x, z: p.z, nx: 0, nz: 1 };
  // Stood on the pavement 3 m out from the front's middle.
  const [hx, , hz] = toHost(f.x - f.nx * 3, 0, f.z - f.nz * 3);
  avatar.position.x = hx; avatar.position.z = hz;
  await kb.sleep(opt.dwellMs);
  const rooms = [];
  for (const o of roomsNear(p.id, ring)) {
    // Only this building's room: its own interior group, or a shop room whose middle is nearest here.
    const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), [cx, cz] = toGuest(c.x, c.z);
    if (Math.hypot(cx - p.x, cz - p.z) > 30) continue;
    const m = measureRoom(o, ring);
    m.centreInside = pointInRing(cx, cz, ring);
    rooms.push(m);
  }
  out.rooms.push({ id: String(p.id), name: p.name, shops: p.shops, rooms });
}
// ---- pictures ----
async function shoot(name, eye, at, fov = 55) {
  const cam = host.camera, old = { fov: cam.fov, p: cam.position.clone(), q: cam.quaternion.clone() };
  cam.fov = fov; cam.updateProjectionMatrix();
  cam.position.set(...eye); cam.lookAt(...at); cam.updateMatrixWorld(true);
  host.renderer.render(host.scene, cam);
  out.shots[name] = host.renderer.domElement.toDataURL("image/png");
  cam.fov = old.fov; cam.updateProjectionMatrix(); cam.position.copy(old.p); cam.quaternion.copy(old.q);
}
timing.places = Date.now() - started;
for (const s of want.has("shots") ? opt.shots : []) {
  if (late()) { out.errors.push(`shots: budget reached before ${s.name}`); break; }
  try {
    const p = places.find((q) => String(q.id) === String(s.id));
    const e = G.footprintById.get(String(s.id));
    if (!e) { out.errors.push(`shot ${s.name}: no building ${s.id}`); continue; }
    const xs = e.local.map((q) => q[0]), zs = e.local.map((q) => q[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const f = p?.front || { x: cx, z: cz, nx: 0, nz: 1 };
    const ground = G.terrainHeightAt ? G.terrainHeightAt(f.x, f.z) : 0;
    const [ax, , az] = toHost(f.x - f.nx * (s.back || 3), 0, f.z - f.nz * (s.back || 3));
    avatar.position.x = ax; avatar.position.z = az;
    await kb.sleep(s.wait || 5000);
    const eyeG = [f.x - f.nx * (s.out || 11), ground + (s.up || 1.7), f.z - f.nz * (s.out || 11)];
    await shoot(`${s.name}-street`, toHost(...eyeG), toHost(f.x + f.nx * 3, ground + 1.5, f.z + f.nz * 3));
    await shoot(`${s.name}-above`, toHost(cx - f.nx * 6, ground + 32, cz - f.nz * 6), toHost(cx, ground, cz), 50);
    if (s.inside) await shoot(`${s.name}-inside`, toHost(f.x + f.nx * 1.2, ground + 1.6, f.z + f.nz * 1.2), toHost(f.x + f.nx * 8, ground + 1.3, f.z + f.nz * 8), 70);
    out.rooms.push({ id: String(s.id), name: s.name, shot: true, rooms: roomsNear(s.id, e.local).map((o) => measureRoom(o, e.local)) });
  } catch (error) { out.errors.push(`shot ${s.name}: ${error.message}`); }
}
timing.shots = Date.now() - started;
return out;
