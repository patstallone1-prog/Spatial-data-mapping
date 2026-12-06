// Street probes for tools/dev/kb_page.mjs (City mode): a pinned camera, pictures from above and
// from the side, what is drawn at a spot, where the kerb is painted, and a spot's triangles.
//   node tools/dev/kb_page.mjs --mode city --wait 3 --js tools/dev/street_probe/probe.js \
//     --eval "await window.__top(-1478,-545,14)" --shot out.png --eval "window.__sum(-1478,-545,12)"
// Page plan coordinates (x east, z south). Pictures from above have north up.
try { window.kerbsideCity?.()?.time?.hold?.(window.__probeHour ?? 12.5); } catch {}
const K = window.kerbside, ag = K.activeGuest, g = typeof ag === "function" ? ag() : ag;
const THREE = await import("/vendor/three-0.160.0/three.module.min.js");
const H = (x, z) => [x * g.sx + g.ox, z + g.oz];
const toPage = (v) => [(v.x - g.ox) / g.sx, v.y, v.z - g.oz];
const r = K.renderer;
if (!r.__wrapped) { const orig = r.render.bind(r); r.__wrapped = true; r.render = (sc, c) => { const C = window.__cam; if (c === K.camera && C) { c.position.set(...C.eye); c.lookAt(new THREE.Vector3(...C.at)); c.updateMatrixWorld(); } return orig(sc, c); }; }
const y0 = K.avatar.position.y, wait = (ms) => new Promise((res) => setTimeout(res, ms));
window.__here0 = toPage(K.avatar.position).map((v) => +v.toFixed(1));
window.__hour = (h) => { try { window.kerbsideCity?.()?.time?.hold?.(h); } catch {} return h; };
// From directly above, h metres up.
window.__top = async (x, z, h = 30, ms = 9000) => { const [wx, wz] = H(x, z); K.avatar.position.set(wx + 3, y0, wz + 3); await wait(ms); const gy = K.walkerGroundAt?.(wx, wz, y0 + 5) ?? y0;
  window.__cam = { eye: [wx, gy + h, wz + 0.001], at: [wx, gy, wz] }; await wait(2500); return [x, z]; };
// Looking at (x, z) from (x + ex, z + ez), h metres up.
window.__obl = async (x, z, ex, ez, h, ms = 4000, ah = 0) => { const [wx, wz] = H(x, z); K.avatar.position.set(wx + 3, y0, wz + 3); await wait(ms); const gy = K.walkerGroundAt?.(wx, wz, y0 + 5) ?? y0;
  window.__cam = { eye: [wx + ex, gy + h, wz + ez], at: [wx, gy + ah, wz] }; await wait(2500); return [x, z]; };
const each = (fn) => K.scene.traverse((m) => {
  if (!m.isMesh || m.isInstancedMesh || !m.visible || !m.geometry?.attributes?.position) return;
  for (let p = m; p; p = p.parent) if (!p.visible) return;
  fn(m);
});
const tris = (m, cx, cz, R, fn) => {
  const pos = m.geometry.attributes.position, idx = m.geometry.index, n = idx ? idx.count : pos.count;
  if (n > 3e6) return;
  m.updateMatrixWorld(); const M = m.matrixWorld;
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  const s = m.geometry.boundingSphere.clone().applyMatrix4(M), sp = toPage(s.center);
  if (Math.hypot(sp[0] - cx, sp[2] - cz) > R + s.radius * 1.2) return;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i + 2 < n; i += 3) {
    a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(M); b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(M); c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(M);
    const A = toPage(a), B = toPage(b), C = toPage(c);
    if (Math.abs((A[0] + B[0] + C[0]) / 3 - cx) > R || Math.abs((A[2] + B[2] + C[2]) / 3 - cz) > R) continue;
    fn(A, B, C);
  }
};
const keyOf = (m) => { const mat = Array.isArray(m.material) ? m.material[0] : m.material;
  return `${m.userData?.surface || m.name || "?"}|${mat?.color?.getHexString?.() || ""}|${mat?.userData?.nearSurface || globalThis.__kerbsideNearSurface?.kindOf?.(mat) || ""}|${m.userData?.basis || ""}${m.userData?.crossingRamp ? "|ramp" : ""}`; };
// What is drawn within R of a spot: triangles, plan area, heights.
window.__sum = (cx, cz, R) => { const out = {};
  each((m) => { let t = 0, area = 0, lo = 1e9, hi = -1e9;
    tris(m, cx, cz, R, (A, B, C) => { t += 1; area += Math.abs((B[0] - A[0]) * (C[2] - A[2]) - (C[0] - A[0]) * (B[2] - A[2])) / 2; lo = Math.min(lo, A[1], B[1], C[1]); hi = Math.max(hi, A[1], B[1], C[1]); });
    if (!t) return; const e = out[keyOf(m)] ||= { t: 0, m2: 0, y: [1e9, -1e9] };
    e.t += t; e.m2 = +(e.m2 + area).toFixed(1); e.y = [+Math.min(e.y[0], lo).toFixed(2), +Math.max(e.y[1], hi).toFixed(2)]; });
  return out; };
// A spot's triangles by surface (page coordinates, cm), for tools/dev/street_probe/plot.py.
window.__dump = (cx, cz, R, only = /^(walk|kerb|median|road|tactile|crossing|waterworks:gutter|plaza|inferred|parking|setback|front)/) => { const out = {};
  each((m) => { const key = keyOf(m); if (!only.test(key)) return; const list = [];
    tris(m, cx, cz, R, (A, B, C) => { if (list.length < 40000) list.push([...A, ...B, ...C].map((v) => Math.round(v * 100) / 100)); });
    if (list.length) (out[key] ||= []).push(...list); });
  return out; };
// A few places where the kerb is painted, by colour.
window.__paint = () => { const found = {}, v = new THREE.Vector3();
  K.scene.traverse((m) => {
    if (!m.isMesh || !m.geometry?.attributes?.color || !/kerb/.test(m.userData?.surface || m.name || "")) return;
    const col = m.geometry.attributes.color, pos = m.geometry.attributes.position; m.updateMatrixWorld();
    for (let i = 0; i < col.count; i += 5) {
      const R0 = col.getX(i), G0 = col.getY(i), B0 = col.getZ(i), mx = Math.max(R0, G0, B0) || 1, rr = R0 / mx, gg = G0 / mx, bb = B0 / mx;
      const name = rr > 0.9 && gg < 0.4 ? "red" : rr > 0.9 && gg > 0.6 && bb < 0.4 ? "yellow" : gg > 0.9 && rr < 0.5 ? "green" : bb > 0.9 && rr < 0.5 ? "blue" : null;
      if (!name) continue;
      const P = toPage(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
      if ((found[name] ||= []).length < 400) found[name].push(P.map((x) => +x.toFixed(1)));
    }
  });
  // (Spread out: every 60th.)
  for (const k of Object.keys(found)) found[k] = found[k].filter((_, i) => i % 60 === 0);
  return found; };
// Where an instanced mesh's first instances stand (by its name), in page coordinates.
window.__named = (name, n = 8) => { const out = [], m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  K.scene.traverse((m) => { if (m.name !== name || !m.isInstancedMesh) return; m.updateMatrixWorld();
    for (let i = 0; i < m.count && out.length < n; i += Math.max(1, Math.floor(m.count / n))) { m.getMatrixAt(i, m4); v.setFromMatrixPosition(m4).applyMatrix4(m.matrixWorld); out.push(toPage(v).map((x) => +x.toFixed(1))); } });
  return out; };
return window.__here0;
