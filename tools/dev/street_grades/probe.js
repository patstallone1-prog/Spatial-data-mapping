// What tools/dev/street_grades/look.mjs runs in the page: a pinned camera for photographs and walks, and
// measurements of the streets as drawn (their triangles, not the rule they were laid by).
// Page plan coordinates: x east, z south, metres.
const K = window.kerbside, THREE = await import("/vendor/three-0.160.0/three.module.min.js");
const r = K.renderer, wait = (ms) => new Promise((res) => setTimeout(res, ms));
// No second square built beside this one while it is looked at: that is twice the memory (module 29 checkDetailExpansion).
// (look.mjs holds that back from before the page runs.)
const kept = () => { const guest = typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest; if (guest || !K.TERRAIN?.data) throw new Error("the square looked at was let go: these pictures are of something else"); };
// (Kerbs, paint and small things are left out by how far off the view is, module 27: the pinned camera is always near.
//  Not setFirstPerson: on foot the page lets this square go for a streamed one.)
const near = () => { if (K.state) K.state.dist = 40; };
K.state?.target?.set(window.__mid[0], K.groundLiftAt(...window.__mid), window.__mid[1]);
near();
const noon = new Date(); noon.setHours(window.__probeHour ?? 12, 30, 0, 0);
// (What comes in after the streets -- poles, paint, fine shadows -- is all in once nothing has been added for 8 s.)
for (let still = 0, last = -1, t = 0; still < 8 && t < 60; t += 1) { await wait(1000); let n = 0; K.scene.traverse(() => { n += 1; }); still = n === last ? still + 1 : 0; last = n; }
K.setSkyTime?.(noon);
if (!r.__sgWrapped) {
  const orig = r.render.bind(r), hide = (o) => { if (o) o.visible = false; }; r.__sgWrapped = true;
  r.render = (sc, c) => { const C = window.__cam; if (c === K.camera && C) { hide(K.avatar); c.position.set(...C.eye); c.fov = C.fov || 55; c.near = 0.15; c.updateProjectionMatrix(); c.lookAt(new THREE.Vector3(...C.at)); c.updateMatrixWorld(); } return orig(sc, c); };
}
const ground = (x, z) => K.groundLiftAt(x, z);
//: From (x, z) at h over the ground, looking at (tx, tz) at th over the ground there.
window.__look = async (x, z, h, tx, tz, th = 0, fov = 55, ms = 1800) => {
  kept();
  const [mx, mz] = window.__mid, inside = (v, m) => Math.max(m - 90, Math.min(m + 90, v)); window.__stand = [inside(tx + 1, mx), inside(tz + 1, mz)];
  K.avatar.position.set(window.__stand[0], ground(...window.__stand), window.__stand[1]); if (K.state?.target) K.state.target.set(tx, ground(tx, tz), tz);
  window.__cam = { eye: [x, ground(x, z) + h, z], at: [tx, ground(tx, tz) + th, tz], fov };
  near(); await wait(ms); kept(); return true;
};
const surfaceOf = (m) => m.userData?.surface || m.name || "";
const shown = (m) => { for (let p = m; p; p = p.parent) if (!p.visible) return false; return true; };
//: The triangles of a kind within R of a place, each vertex with its normal: fn(A, B, C) of [x, y, z, nx, ny, nz].
const tris = (cx, cz, R, only, fn) => K.scene.traverse((m) => {
  if (!m.isMesh || m.isInstancedMesh || !m.geometry?.attributes?.position || !only.test(surfaceOf(m)) || !shown(m)) return;
  const pos = m.geometry.attributes.position, nor = m.geometry.attributes.normal, idx = m.geometry.index, n = idx ? idx.count : pos.count;
  m.updateMatrixWorld(); const M = m.matrixWorld, v = new THREE.Vector3();
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  const s = m.geometry.boundingSphere.clone().applyMatrix4(M);
  if (Math.hypot(s.center.x - cx, s.center.z - cz) > R * 1.5 + s.radius) return;
  const at = (i) => { v.fromBufferAttribute(pos, i).applyMatrix4(M); return [v.x, v.y, v.z, nor ? nor.getX(i) : 0, nor ? nor.getY(i) : 1, nor ? nor.getZ(i) : 0]; };
  for (let i = 0; i + 2 < n; i += 3) {
    const A = at(idx ? idx.getX(i) : i), B = at(idx ? idx.getX(i + 1) : i + 1), C = at(idx ? idx.getX(i + 2) : i + 2);
    if (Math.abs((A[0] + B[0] + C[0]) / 3 - cx) > R || Math.abs((A[2] + B[2] + C[2]) / 3 - cz) > R) continue;
    fn(A, B, C, surfaceOf(m));
  }
});
//: The highest thing drawn of a kind at each asked place: [[x, z]...] -> [{ y, n: [nx, ny, nz] } | null].
window.__tops = (points, only = "^(road|walk|walk_narrow|kerb)$") => {
  const re = new RegExp(only), out = points.map(() => null), cell = 1, grid = new Map();
  points.forEach(([x, z], i) => { const k = Math.floor(x / cell) * 1048576 + Math.floor(z / cell); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  const x0 = xs.reduce((a, b) => Math.min(a, b)), x1 = xs.reduce((a, b) => Math.max(a, b)), z0 = zs.reduce((a, b) => Math.min(a, b)), z1 = zs.reduce((a, b) => Math.max(a, b));
  tris((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2 + 4, re, (A, B, C, s) => {
    const d = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2]);
    if (Math.abs(d) < 1e-9) return;
    for (let gx = Math.floor(Math.min(A[0], B[0], C[0]) / cell); gx <= Math.floor(Math.max(A[0], B[0], C[0]) / cell); gx += 1) for (let gz = Math.floor(Math.min(A[2], B[2], C[2]) / cell); gz <= Math.floor(Math.max(A[2], B[2], C[2]) / cell); gz += 1)
      for (const i of grid.get(gx * 1048576 + gz) || []) {
        const [x, z] = points[i], u = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / d, v = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / d, w = 1 - u - v;
        if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
        const y = u * A[1] + v * B[1] + w * C[1];
        if (!out[i] || y > out[i].y) out[i] = { y: +y.toFixed(4), s, n: [3, 4, 5].map((k) => +(u * A[k] + v * B[k] + w * C[k]).toFixed(3)) };
      }
  });
  return out;
};
//: A cut across the street from (ax, az) to (bx, bz), every ``step`` m: what is drawn on top, its height and facing.
window.__cut = (ax, az, bx, bz, step = 0.25) => { kept(); const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / step), P = Array.from({ length: n + 1 }, (_, i) => [ax + (bx - ax) * i / n, az + (bz - az) * i / n]);
  return window.__tops(P).map((t, i) => (t ? [+(i * L / n).toFixed(2), +(t.y).toFixed(3), t.s, ...t.n] : [+(i * L / n).toFixed(2), null])); };
//: What the page says of its grades, where the flag is on.
window.__grades = () => (typeof window.kerbsideStreetGrades === "function" ? window.kerbsideStreetGrades() : null);
return { ready: window.kerbsideReady, grades: Boolean(window.__grades()) };
