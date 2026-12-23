// A thing's shape as the grip engine reads it (docs/130, docs/149): slices across its longest side
// and across its height, each the half-widths and centre of its surface there (mm) and whether the
// section is round. tools/build_grip_data.mjs reads the object lab's models through it ahead of
// time; grip-play.mjs reads what is made in the page (a bagel, a mug: dish-models.mjs) as it is
// taken up. Pure.
import { SLICES } from "./grip.mjs";

//: Points on the surface: every triangle sampled finely enough that no slice is stepped over.
export function surfacePoints(tris, step) {
  const pts = [];
  for (let i = 0; i < tris.length; i += 9) {
    const a = [tris[i], tris[i + 1], tris[i + 2]], b = [tris[i + 3], tris[i + 4], tris[i + 5]], c = [tris[i + 6], tris[i + 7], tris[i + 8]];
    const e = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]));
    const n = Math.max(1, Math.min(24, Math.ceil(e / step)));
    for (let u = 0; u <= n; u += 1) for (let v = 0; v <= n - u; v += 1) {
      const s = u / n, t = v / n, r = 1 - s - t;
      pts.push(a[0] * r + b[0] * s + c[0] * t, a[1] * r + b[1] * s + c[1] * t, a[2] * r + b[2] * s + c[2] * t);
    }
  }
  return pts;
}

//: The slices of ``pts`` across ``axis`` (0 x, 1 y, 2 z): for each of ``n`` slabs from the low end,
//: [half-width on the first other axis, half-width on the second, centre on each (all mm), round].
export function slicesOf(pts, box, axis, n) {
  const [u, v] = [0, 1, 2].filter((k) => k !== axis), lo = box.min[axis], len = box.max[axis] - lo || 1e-6;
  const S = Array.from({ length: n }, () => ({ u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity, pts: [] }));
  for (let i = 0; i < pts.length; i += 3) {
    const p = [pts[i], pts[i + 1], pts[i + 2]], k = Math.max(0, Math.min(n - 1, Math.floor(((p[axis] - lo) / len) * n)));
    const s = S[k];
    if (p[u] < s.u0) s.u0 = p[u]; if (p[u] > s.u1) s.u1 = p[u]; if (p[v] < s.v0) s.v0 = p[v]; if (p[v] > s.v1) s.v1 = p[v];
    if (s.pts.length < 6000) s.pts.push(p[u], p[v]);
  }
  return S.map((s) => {
    if (!s.pts.length) return [0, 0, 0, 0, 0];
    const hu = (s.u1 - s.u0) / 2, hv = (s.v1 - s.v0) / 2, cu = (s.u0 + s.u1) / 2, cv = (s.v0 + s.v1) / 2;
    // Round or square: how far the surface reaches into the corners of its own box.
    let corner = 0;
    for (let i = 0; i < s.pts.length; i += 2) { const a = (s.pts[i] - cu) / (hu || 1e-6), b = (s.pts[i + 1] - cv) / (hv || 1e-6); if (a * a + b * b > 1.32) corner += 1; }
    const round = corner / (s.pts.length / 2) < 0.02 ? 1 : 0;
    return [Math.round(hu * 1000), Math.round(hv * 1000), Math.round(cu * 1000), Math.round(cv * 1000), round];
  });
}

//: The profile of a surface (``tris``: nine numbers a triangle, metres): { size, min, long, l, y }.
export function profileOfTriangles(tris) {
  const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k += 1) { box.min[k] = Math.min(box.min[k], tris[i + k]); box.max[k] = Math.max(box.max[k], tris[i + k]); }
  const size = [0, 1, 2].map((k) => box.max[k] - box.min[k]);
  const long = size.indexOf(Math.max(...size));
  const pts = surfacePoints(tris, Math.max(...size) / (SLICES.long * 3));
  const out = { size: size.map((s) => Math.round(s * 1000)), min: box.min.map((s) => Math.round(s * 1000)), long, l: slicesOf(pts, box, long, SLICES.long) };
  // Across its height too, where that is not its longest side: a handle over the top shows there.
  if (long !== 1) out.y = slicesOf(pts, box, 1, SLICES.up);
  return out;
}

//: The triangles of a three.js object as it is built, in the frame of ``root`` (the object itself by
//: default): what is drawn of it, ``skip(o)`` leaving a part out.
export function trianglesOfObject(THREE, obj, root = obj, skip = null) {
  obj.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), M = new THREE.Matrix4(), v = new THREE.Vector3(), out = [];
  const walk = (o) => {
    if (o.visible === false || skip?.(o)) return;
    const P = o.isMesh ? o.geometry?.attributes?.position : null;
    if (P) {
      const I = o.geometry.index, n = I ? I.count : P.count;
      M.multiplyMatrices(inv, o.matrixWorld);
      for (let i = 0; i < n; i += 1) { v.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(M); out.push(v.x, v.y, v.z); }
    }
    for (const c of o.children) walk(c);
  };
  walk(obj);
  return out;
}
