// The room trim looked at in the real page (docs/154): two shops, two homes and the city's own rooms,
// four ways round, each doorway from both sides, walked through, and what each interior costs.
//   node tools/dev/kb_page.mjs --mode city --timeout 1100 --settle 5 --js tools/dev/room-trim/page_check.js
const K = window.kerbside, c = window.kerbsideCity(), P = K.avatar.position; document.querySelector("#city-side button")?.click();
const hold = async (key, ms) => { const e = (t) => window.dispatchEvent(new KeyboardEvent(t, { key, code: key, bubbles: true, cancelable: true })); e("keydown"); await kb.sleep(ms); e("keyup"); };
const V3 = P.constructor, out = [], pic = (...q) => c.physics.picture(...q);
const visit = async (re, id) => {
  const pl = c.district.places.find((p) => id ? String(p.id) === id : re.test(p.name || "")); if (!pl) return { re: String(re), none: true };
  const f = pl.front || pl.door; K.goTo({ x: f.x - f.nx * 1.6, z: f.z - f.nz * 1.6 }, { travel: true }); await kb.sleep(6000);
  const ok = c.physics.enterFitted(pl.id); await kb.sleep(12000);
  const r = { name: pl.name, id: pl.id, ok, at: [P.x, P.y, P.z].map((n) => +n.toFixed(2)), pics: [] }, heads = [], trim = [];
  K.scene.traverse((o) => { const s = o.userData?.surface; if (s === "over_doorway" || s === "room_trim") { const w = o.getWorldPosition(new V3()); if (s === "room_trim") { o.geometry.computeBoundingSphere(); const b = o.geometry.boundingSphere.center.clone(); o.localToWorld(b); if (Math.hypot(b.x - P.x, b.z - P.z) < 25) trim.push([o.userData.shape, o.userData.tone, o.geometry.index.count / 3, JSON.stringify(o.userData.count), o.material.name]); } else { const u = new V3(1, 0, 0).transformDirection(o.matrixWorld); heads.push({ x: w.x, y: w.y - o.geometry.parameters.height / 2, z: w.z, ux: u.x, uz: u.z, w: o.geometry.parameters.width }); } } });
  r.trim = trim; const H = heads.filter((h) => Math.abs(h.y - P.y - 2.1) < 0.6 && Math.hypot(h.x - P.x, h.z - P.z) < 22).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)); r.heads = [heads.length, H.length];
  for (let s = 0; s < 4; s += 1) { const a = s * Math.PI / 2 + Math.atan2(f.nx, f.nz); r.pics.push(pic(P.x, P.y + 1.6, P.z, P.x + Math.sin(a) * 3, P.y + 1.45, P.z + Math.cos(a) * 3, 75)); }
  // What the rooms cost: every mesh of the interior the walker is in.
  { let g = null; K.scene.traverse((o) => { if (/^interior:/.test(o.name) || o.userData?.surface === "interior") { let has = false; o.traverse((q) => { if (q.userData?.surface === "room_trim") { const b = q.geometry.boundingSphere?.center.clone(); if (b) { q.localToWorld(b); if (Math.hypot(b.x - P.x, b.z - P.z) < 14) has = true; } } }); if (has) g = o; } });
    if (g) { let m = 0, t = 0; const by = {}; g.traverse((o) => { if (!o.isMesh) return; const n = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); m += 1; t += n; const k = o.userData?.surface || "-"; (by[k] ||= [0, 0]); by[k][0] += 1; by[k][1] += Math.round(n); if (/door/.test(k)) (r.doorish ||= []).push(k); }); r.cost = { name: g.name, m, t: Math.round(t), by }; } }
  // The same view from 3 mm aside: what fights for a pixel changes, what is there does not.
  if (H[0]) { const h = H[0], nx = -h.uz, nz = h.ux; r.shift = pic(h.x + nx * 1.7 + 0.003, P.y + 1.503, h.z + nz * 1.7, h.x + 0.003, P.y + 1.253, h.z, 80); }
  r.walks = [];
  for (const h of H.slice(0, 3)) {
    const nx = -h.uz, nz = h.ux, y = P.y; r.pics.push(pic(h.x + nx * 1.7, y + 1.5, h.z + nz * 1.7, h.x, y + 1.25, h.z, 80), pic(h.x - nx * 1.7, y + 1.5, h.z - nz * 1.7, h.x, y + 1.25, h.z, 80));
    // Through it on foot, from 0.7 m one side.
    P.x = h.x + nx * 0.7; P.z = h.z + nz * 0.7; K.state.yaw = Math.atan2(nx, nz); K.avatar.rotation.y = Math.atan2(-nx, -nz); await kb.sleep(400);
    const s0 = (P.x - h.x) * nx + (P.z - h.z) * nz; await hold("ArrowUp", 900); await kb.sleep(200); r.walks.push([+s0.toFixed(2), +((P.x - h.x) * nx + (P.z - h.z) * nz).toFixed(2), document.querySelector("#door-hint")?.textContent || ""]);
  }
  return r;
};
const addr = c.district.places.filter((p) => /^\d+ (Francisco|Bay|North Point|Beach|Cervantes|Jefferson|Capra|Avila|Mallorca|Alhambra|Toledo|Casa)/.test(p.name || ""));
out.push(await visit(/^2031 Chestnut/), await visit(/^2112 Lombard/));
for (const k of [0.2, 0.6]) if (addr.length) out.push(await visit(null, String(addr[Math.floor(addr.length * k)].id)));
out.push({ addr: addr.length, kinds: [...new Set(c.district.places.map((p) => p.kind || (p.shops || [])[0]))].slice(0, 40) });
// The city's own rooms: a supermarket or shop, and a restaurant.
for (const [n, test] of [["shop", (p) => (p.shops || [])[0] === "supermarket"], ["shop2", (p) => ["clothes", "hardware", "chemist", "pharmacy"].includes((p.shops || [])[0])], ["food", (p) => ["restaurant", "cafe"].includes((p.shops || [])[0])]]) {
  const pl = c.district.places.filter((p) => p.front).find(test); if (!pl) { out.push({ n, none: true }); continue; }
  const f = pl.front; K.goTo({ x: f.x - f.nx * 1.6, z: f.z - f.nz * 1.6 }, { travel: true }); await kb.sleep(5000);
  const ok = c.physics.enterRoom(pl.id); await kb.sleep(8000); const r = { n, name: pl.name, ok, room: c.physics.room?.(), pics: [] };
  for (let s = 0; s < 4; s += 1) { const a = s * Math.PI / 2 + Math.atan2(f.nx, f.nz); r.pics.push(pic(P.x, P.y + 1.6, P.z, P.x + Math.sin(a) * 3, P.y + 1.3, P.z + Math.cos(a) * 3, 75)); }
  out.push(r);
}
const shader = window.kerbsideShaderCheck?.();
return { out, shader };
