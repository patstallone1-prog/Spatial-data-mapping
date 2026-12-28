// Run inside the page (kb_page.mjs --js): the web's own simple city, landscape and bridges round what
// Unreal has built, handed to far_city.mjs mesh by mesh as the page drew them. Nothing is modelled here.
// globalThis.__farCity = { port, tiles: [[ix, iz], ...], tileM }, set by --init.
const K = window.kerbside, T = K.THREE, { port, tiles, tileM } = globalThis.__farCity, out = { tiles: 0, meshes: 0, triangles: 0, missing: [], names: {} };
const rectOf = (t) => { const [x0, y0] = K.xy(t.bbox[0], t.bbox[1]), [x1, y1] = K.xy(t.bbox[2], t.bbox[3]); return [x0, -y1, x1, -y0]; };
const away = (r) => Math.min(...tiles.map(([i, j]) => Math.hypot(Math.max(0, i * tileM - r[2], r[0] - (i + 1) * tileM), Math.max(0, j * tileM - r[3], r[1] - (j + 1) * tileM))));
//: A tile is taken in finer pieces while it is nearer than this to anything built (m, by its depth).
const FINER = [Infinity, Infinity, Infinity, 9000, 9000, 4000, 1600, 450];
const wanted = [];
(function go(id) { const t = K.TILES.get(id); if (!t) return; if (t.children.length && away(rectOf(t)) < FINER[t.depth]) t.children.forEach(go); else if (Object.keys(t.assets).length) wanted.push(t); })("0/0/0");
// Asked for as the page asks: an eye over each, looking down, until the page has built it. (From high up and through a long
// lens: near the ground the page takes nothing finer than plain shapes, far_city run of 2026-12-27.)
const eye = new T.PerspectiveCamera(3, 1, 1, 60000), began = performance.now(), took = () => Math.round((performance.now() - began) / 1000);
const tell = (o) => fetch(`http://127.0.0.1:${port}/log`, { method: "POST", mode: "no-cors", body: JSON.stringify(o) }).catch(() => {});
await tell({ wanted: wanted.length });
for (let pass = 0; pass < 3 && wanted.some((t) => !t.group); pass += 1) {
  for (const [n, t] of wanted.entries()) {
    if (t.group) continue;
    const r = rectOf(t), x = (r[0] + r[2]) / 2, z = (r[1] + r[3]) / 2;
    eye.position.set(x, 1500, z); eye.up.set(0, 0, -1); eye.lookAt(x, 0, z); eye.updateMatrixWorld(true); eye.updateProjectionMatrix();
    for (let i = 0; i < 25 && !t.group; i += 1) { K.updateTileTree(performance.now(), eye); await kb.sleep(100); }
    if (n % 10 === 0) await tell({ at: took(), pass, asked: n + 1, built: wanted.filter((q) => q.group).length });
    if (n === 8 && !wanted.some((q) => q.group)) throw new Error("not one tile was built: the page is not asked as it wants to be");
    if (took() > 1200) throw new Error("the tiles took too long");
  }
}
//: One texture's mean colour, linear: what it is from far off.
const means = new Map();
const meanOf = (map) => { if (!map?.image) return [1, 1, 1]; if (means.has(map)) return means.get(map); let m = [1, 1, 1]; try { const c = document.createElement("canvas"); c.width = c.height = 1; const g = c.getContext("2d"); g.drawImage(map.image, 0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; m = [0, 1, 2].map((k) => { const s = d[k] / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); } catch {} means.set(map, m); return m; };
async function send(o, kind, id) {
  const g = o.geometry, p = g?.attributes?.position; if (!p) return;
  const mat = [].concat(o.material)[0], n = p.count, count = o.isInstancedMesh ? o.count : 1, ix = g.index, tri = (ix ? ix.count : n) / 3;
  const base = (mat.color || new T.Color(1, 1, 1)).toArray(), mean = kind === "building" ? [1, 1, 1] : meanOf(mat.map), vc = mat.vertexColors || kind === "land" ? g.attributes.color : null, uv = kind === "building" ? g.attributes.uv : null;
  o.updateWorldMatrix(true, false);
  const M = new T.Matrix4(), v = new T.Vector3(), c = new T.Color(), step = Math.max(1, Math.floor(400000 / n));
  for (let from = 0; from < count; from += step) {
    const many = Math.min(step, count - from), P = new Float32Array(many * n * 3), C = new Float32Array(many * n * 3), U = uv ? new Float32Array(many * n * 2) : null, I = new Uint32Array(many * tri * 3);
    for (let k = 0; k < many; k += 1) {
      if (o.isInstancedMesh) { o.getMatrixAt(from + k, M); M.premultiply(o.matrixWorld); if (o.instanceColor) o.getColorAt(from + k, c); else c.setRGB(1, 1, 1); } else { M.copy(o.matrixWorld); c.setRGB(1, 1, 1); }
      const ic = c.toArray();
      for (let i = 0; i < n; i += 1) { const a = (k * n + i) * 3; v.fromBufferAttribute(p, i).applyMatrix4(M); P[a] = v.x; P[a + 1] = v.y; P[a + 2] = v.z; for (let q = 0; q < 3; q += 1) C[a + q] = base[q] * mean[q] * ic[q] * (vc ? vc.getComponent(i, q) : 1); if (U) { U[(k * n + i) * 2] = uv.getX(i); U[(k * n + i) * 2 + 1] = uv.getY(i); } }
      const flip = M.determinant() < 0;
      for (let i = 0; i < tri * 3; i += 1) { const j = flip ? i - (i % 3) + (2 - (i % 3)) : i; I[k * tri * 3 + i] = k * n + (ix ? ix.getX(j) : j); }
    }
    const head = new TextEncoder().encode(JSON.stringify({ kind, id, vertices: many * n, indices: I.length, uv: Boolean(U) })), pad = (4 - (head.length % 4)) % 4;
    await fetch(`http://127.0.0.1:${port}/mesh`, { method: "POST", mode: "no-cors", body: new Blob([new Uint32Array([head.length, pad]), head, new Uint8Array(pad), P, C, ...(U ? [U] : []), I]) });
    out.meshes += 1; out.triangles += I.length / 3; out.names[kind] = (out.names[kind] || 0) + I.length / 3;
  }
}
for (const t of wanted) {
  if (!t.group) { out.missing.push(t.id); continue; }
  out.tiles += 1; const near = away(rectOf(t));
  const kindOf = new Map(["massing", "building", "road", "walk", "lawn", "paint", "yellow", "tactile"].map((k, i) => [t.materials[i], k]));
  for (const o of t.group.children) { const kind = kindOf.get(o.material) || "other"; if (["paint", "yellow", "tactile"].includes(kind) && near > 250) continue; await send(o, kind, t.id); }
}
const facade = wanted.find((t) => t.group && t.materials[1].map)?.materials[1].map?.image;   // (the houses' windows, the page's own picture)
if (facade?.toDataURL) await fetch(`http://127.0.0.1:${port}/facade`, { method: "POST", mode: "no-cors", body: facade.toDataURL("image/png") });
const land = [], bridges = [];
K.scene.traverse((o) => { if (o.isMesh && o.userData?.surface === "nature_terrain" && o.userData.natureCoarse) land.push(o); if (o.name === "bridges") o.traverse((b) => { if (b.isMesh) bridges.push(b); }); });
for (const o of land) await send(o, "land", "land"); for (const o of bridges) await send(o, "bridge", "bridges");
out.land = land.length; out.bridges = bridges.length; out.wanted = wanted.length;
await fetch(`http://127.0.0.1:${port}/done`, { method: "POST", mode: "no-cors", body: JSON.stringify(out) }); return out;
