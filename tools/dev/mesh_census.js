// What the page is drawing, by the layer it hangs in and what it is: meshes, triangles, shared
// geometries (tools/dev/kb_page.mjs --js). For finding what a branch added to a frame.
const K = window.kerbside, by = new Map(), tops = new Map();
const tri = (o) => { const g = o.geometry, n = g?.index ? g.index.count : g?.attributes?.position?.count || 0; return Math.min(n, g?.drawRange?.count ?? n) / 3 * (o.isInstancedMesh ? o.count : 1); };
const label = (o) => { const u = o.userData || {}; const own = String(u.surface || u.kind || u.model || o.name || ""); const up = []; for (let p = o.parent; p && p.parent; p = p.parent) up.push(p.userData?.kbName || p.name || p.userData?.kind || ""); return [up.filter(Boolean).pop() || "-", own.replace(/[-_:]?\d[\d.-]*/g, "#").slice(0, 34) || o.material?.name || o.material?.type || "?"]; };
K.scene.traverseVisible((o) => {
  if (!o.isMesh && !o.isLine && !o.isPoints && !o.isSprite) return;
  const [top, own] = label(o), t = tri(o);
  for (const [m, k] of [[tops, top], [by, `${top} | ${own}`]]) { const r = m.get(k) || { n: 0, t: 0 }; r.n += 1; r.t += t; m.set(k, r); }
});
// The rooms: by house, how far off, and what each mesh belongs to.
const houses = [], within = new Map(), eye = K.camera.position;
const rooms = K.scene.getObjectByName("interiors") || { children: [] };
for (const house of rooms.children) {
  if (!house.visible) continue;
  let n = 0, t = 0, small = 0; const at = eye.clone().set(0, 0, 0); let first = true;
  house.updateWorldMatrix(true, true);
  house.traverseVisible((o) => {
    if (!o.isMesh) return;
    n += 1; t += tri(o); if (first) { at.setFromMatrixPosition(o.matrixWorld); first = false; }
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const r = o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis(); if (r < 0.2) small += 1;
    let p = o; while (p && p !== house && !p.userData?.surface) p = p.parent;
    const k = `${p?.userData?.surface || "?"} ${o.userData.sharedInteriorAsset ? "model" : "built"} ${r < 0.2 ? "small" : ""}`; const w = within.get(k) || { n: 0, t: 0 }; w.n += 1; w.t += tri(o); within.set(k, w);
  });
  houses.push(`${house.name || "house"} ${Math.round(at.distanceTo(eye))}m ${n} meshes ${(t / 1000).toFixed(0)}k small ${small}`);
}
const list = (m, most) => [...m].sort((a, b) => b[1].n - a[1].n).slice(0, most).map(([k, r]) => `${r.n} ${(r.t / 1000).toFixed(0)}k ${k}`);
return { tops: list(tops, 25), by: list(by, 70), houses, within: list(within, 60) };
