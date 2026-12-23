// The room trim looked at in the real page (docs/154): shops, a restaurant and homes, each doorway
// from both sides, corners close up, the ways through walked, and what each interior costs.
//   node tools/dev/kb_page.mjs --mode city --timeout 1100 --settle 5 --js tools/dev/room-trim/page_check.js
// ``spots`` in the answer are the cameras used: give them as window.kbTrimSpots (--init) to take the
// same pictures and counts in a page built from other code.
const K = window.kerbside, c = window.kerbsideCity(), P = K.avatar.position, V3 = P.constructor, out = [], spots = []; document.querySelector("#city-side button")?.click();
const hold = async (key, ms) => { const e = (t) => window.dispatchEvent(new KeyboardEvent(t, { key, code: key, bubbles: true, cancelable: true })); e("keydown"); await kb.sleep(ms); e("keyup"); };
const look = (r, ...q) => { r.pics.push(c.physics.picture(...q)); const i = K.renderer.info.render; r.draws.push([i.calls, i.triangles]); r.at.push(q.map((n) => +n.toFixed(3))); };
const surfaces = (name) => { const list = []; K.scene.traverse((o) => { if (o.isMesh && o.userData?.surface === name) { let v = true; for (let p = o; p; p = p.parent) v = v && p.visible; if (v) list.push(o); } }); return list; };
const middle = (o) => { o.geometry.computeBoundingSphere(); return o.localToWorld(o.geometry.boundingSphere.center.clone()); };
const travel = async (f, wait) => { K.goTo({ x: f.x - f.nx * 1.6, z: f.z - f.nz * 1.6 }, { travel: true }); await kb.sleep(wait); };
// An interior: its meshes and triangles, by what they are.
const cost = (o) => { let g = o; while (g.parent && g.parent.name !== "interiors") g = g.parent; const r = { meshes: 0, tris: 0, trim: [0, 0], room: [0, 0], unlitAsRoom: 0 }; g.traverse((q) => { if (!q.isMesh) return; const n = Math.round((q.geometry.index ? q.geometry.index.count : q.geometry.attributes.position.count) / 3 * (q.isInstancedMesh ? q.count : 1)); r.meshes += 1; r.tris += n; if (q.userData?.surface === "room_trim") { r.trim[0] += 1; r.trim[1] += n; } if (![].concat(q.material).some((m) => m?.userData?.kbIndoor)) r.unlitAsRoom += 1; }); return r; };
const doorway = async (r, h, walk = true) => {
  const nx = -h.uz, nz = h.ux, y = h.floor;
  look(r, h.x + nx * 1.7, y + 1.5, h.z + nz * 1.7, h.x, y + 1.25, h.z, 80); look(r, h.x - nx * 1.7, y + 1.5, h.z - nz * 1.7, h.x, y + 1.25, h.z, 80);
  // The foot of the casing, near to, and again from three millimetres aside: what fights for a pixel changes.
  const j = [h.x + h.ux * 0.45, h.z + h.uz * 0.45]; for (const d of [0, 0.003]) look(r, j[0] + nx * 0.9 + d, y + 0.7 + d, j[1] + nz * 0.9, j[0], y + 0.15, j[1], 50);
  if (!walk) return;
  P.set(h.x + nx * 0.8, y + 0.02, h.z + nz * 0.8); K.state.yaw = Math.atan2(nx, nz); K.avatar.rotation.y = Math.atan2(-nx, -nz); await kb.sleep(500);
  const at = () => +((P.x - h.x) * nx + (P.z - h.z) * nz).toFixed(2), s0 = at(); await hold("ArrowUp", 900); await kb.sleep(200); (r.walks ||= []).push([s0, at(), +(P.y - y).toFixed(2)]);
};
if (window.kbTrimSpots) {
  for (const s of window.kbTrimSpots) { K.goTo({ x: s.x, z: s.z }, { travel: true }); await kb.sleep(9000); if (s.fitted) { c.physics.enterFitted(s.fitted); await kb.sleep(9000); } if (s.room) { c.physics.enterRoom(s.room); await kb.sleep(8000); } const r = { name: s.name, pics: [], draws: [], at: [] }; for (const q of s.at) look(r, ...q); out.push(r); }
  return { out };
}
const note = (r, f, extra) => { spots.push({ name: r.name, x: +(f.x - f.nx * 1.6).toFixed(2), z: +(f.z - f.nz * 1.6).toFixed(2), ...extra, at: r.at }); out.push(r); };
const headsNear = (x, z, reach) => surfaces("over_doorway").map((o) => { const w = o.getWorldPosition(new V3()), u = new V3(1, 0, 0).transformDirection(o.matrixWorld); return { o, x: w.x, z: w.z, floor: w.y - o.geometry.parameters.height / 2 - 2.1, ux: u.x, uz: u.z, d: Math.hypot(w.x - x, w.z - z) }; }).filter((h) => h.d < reach).sort((a, b) => a.d - b.d);
// Homes and shops with their own rooms: the nearest interior to their front, two of its doorways.
const own = async (test, n = 1) => {
  for (const pl of c.district.places.filter((p) => (p.front || p.door) && test(p)).slice(0, 40)) {
    if (n < 1) break; const f = pl.front || pl.door; await travel(f, 6000); const fitted = c.physics.enterFitted(pl.id) ? pl.id : null; await kb.sleep(fitted ? 8000 : 4000);
    const H = headsNear(P.x, P.z, 14); if (H.length < 2) continue; n -= 1;
    const r = { name: pl.name, id: pl.id, fitted, pics: [], draws: [], at: [], heads: H.length, cost: cost(H[0].o) }; for (const h of H.slice(0, 2)) await doorway(r, h);
    const t = surfaces("room_trim").find((o) => { const m = middle(o); return Math.hypot(m.x - H[0].x, m.z - H[0].z) < 14; }); r.look = t && [t.userData.shape, t.userData.tone];
    note(r, f, fitted ? { fitted } : {});
  }
};
await own((p) => /^2031 Chestnut/.test(p.name || "")); await own((p) => /^\d+ (Francisco|Bay|North Point|Beach|Cervantes|Jefferson|Capra|Avila|Mallorca|Alhambra|Toledo|Casa)/.test(p.name || ""), 2);
// The city's own shop rooms and a restaurant: the room from its door, a back corner, the stock room's way.
for (const kinds of [["grocery", "supermarket"], ["clothing", "books", "hardware"], ["restaurant", "italian", "american"]]) for (const pl of c.district.places.filter((p) => p.front && kinds.includes((p.shops || [])[0])).slice(0, 2)) {
  const f = pl.front; await travel(f, 5000); const ok = c.physics.enterRoom(pl.id); await kb.sleep(8000);
  const T = surfaces("room_trim").map((o) => [o, middle(o)]).filter(([, m]) => Math.hypot(m.x - P.x, m.z - P.z) < 25).sort((a, b) => Math.hypot(a[1].x - P.x, a[1].z - P.z) - Math.hypot(b[1].x - P.x, b[1].z - P.z))[0]?.[0];
  const r = { name: pl.name, kind: pl.shops[0], ok, pics: [], draws: [], at: [], trim: T ? [T.userData.shape, T.userData.tone, T.geometry.index.count / 3] : null }; if (!ok || !T) { out.push(r); continue; }
  T.geometry.computeBoundingBox(); const b = T.geometry.boundingBox, w = (x, y, z) => T.localToWorld(new V3(x, y, z)), see = (p, q, fov) => { const a = w(...p), d = w(...q); look(r, a.x, a.y, a.z, d.x, d.y, d.z, fov); }, mx = (b.min.x + b.max.x) / 2;
  see([mx, 1.6, b.min.z + 1.2], [mx, 1.3, b.max.z], 75); see([b.max.x - 1.6, 1.5, b.max.z - 1.6], [b.max.x, 2.6, b.max.z], 70); see([b.min.x + 1.2, 1.2, b.max.z - 1.2], [b.min.x, 0.2, b.max.z], 60);
  const q = T.geometry.attributes.position; let n = 0, sx = 0, z0 = 1e9, z1 = -1e9; for (let i = 0; i < q.count; i += 1) if (q.getY(i) > 2.02 && q.getY(i) < 2.2) { n += 1; sx += q.getX(i); z0 = Math.min(z0, q.getZ(i)); z1 = Math.max(z1, q.getZ(i)); }
  if (n && z1 - z0 < 0.4) { const m = w(sx / n, 0, (z0 + z1) / 2), u = new V3(1, 0, 0).transformDirection(T.matrixWorld); await doorway(r, { x: m.x, z: m.z, floor: m.y, ux: u.x, uz: u.z }); }
  note(r, f, { room: pl.id });
}
return { out, spots, shader: window.kerbsideShaderCheck?.() };
