// Which upright surfaces of the city are drawn with a wall's relief and weather (WALL_RELIEF, docs/183)
// and which are flat colour: square metres by surface, within 300 m of a place in the Marina. Then what
// a frame costs with the relief and the near grass and without either. For kb_page.mjs --js; look.js after
// it stands the camera at one of the walls found.
const K = window.kerbside, W = globalThis.__kerbsideWallRelief, NS = globalThis.__kerbsideNearSurface, cam = K.camera;
window.kerbsideEnvironment?.setTime?.("2026-06-21T14:30:00-07:00");
const [x, y] = K.xy(-122.4352, 37.8012); K.goTo({ x, z: -y }, { travel: true }); await kb.sleep(9000);
const A = K.avatar.position, seen = {}, bare = {};
const point = (p, i, e) => { const a = p.getX(i), b = p.getY(i), c = p.getZ(i); return [e[0] * a + e[4] * b + e[8] * c + e[12], e[1] * a + e[5] * b + e[9] * c + e[13], e[2] * a + e[6] * b + e[10] * c + e[14]]; };
const what = (m) => { const d = m.map?.userData; return `[${d?.flat ? "plain" : d?.material ? d.material.photoLabel || d.material.name : m.map ? "picture" : "colour"}${m.userData?.kbIndoor ? " indoor" : ""} r${m.roughness.toFixed(2)} m${m.metalness.toFixed(2)}]`; };
const name = (o, m) => { for (let at = o; at; at = at.parent) { const s = at.userData?.surface || at.userData?.kind || at.name; if (s) return `${s}${m.name ? `/${m.name}` : ""}${what(m)}`; } return m.name || "?"; };
K.scene.traverse((o) => {
  if (!o.isMesh || !o.visible || Array.isArray(o.material) || o.isInstancedMesh || o.isSkinnedMesh || !o.material?.isMeshStandardMaterial || o.material.transparent) return;
  const spec = W.of(o.material), g = o.geometry, p = g.attributes.position, ix = g.index; if (!p) return;
  const n = ix ? ix.count : p.count, step = 3 * Math.max(1, Math.floor(n / 90000)), e = o.matrixWorld.elements;
  for (let t = 0; t + 2 < n; t += step) {
    const a = point(p, ix ? ix.getX(t) : t, e); if (Math.hypot(a[0] - A.x, a[2] - A.z) > 300) continue;
    const b = point(p, ix ? ix.getX(t + 1) : t + 1, e), c = point(p, ix ? ix.getX(t + 2) : t + 2, e);
    const u = b.map((q, k) => q - a[k]), w = c.map((q, k) => q - a[k]), N = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...N);
    if (!(L > 1.2)) continue;
    const up = Math.abs(N[1] / L), area = L / 2 * (step / 3), at = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3), d = Math.hypot(at[0] - A.x, at[2] - A.z);
    if (spec?.roof ? up < 0.4 || up > 0.98 : up > 0.1) continue;
    const key = spec ? (spec.roof ? "roof " : "") + spec.pattern : `${name(o, o.material)}${NS?.kindOf?.(o.material) ? ` near:${NS.kindOf(o.material)}` : ""}`;
    const s = (spec ? seen : bare)[key] ||= { m2: 0, some: [], score: -1e9 }; s.m2 += area;
    const score = Math.min(area, 60) - d * 0.25 - Math.abs(at[1] - A.y - 3) * 2; if (s.some.length < 24 || score > s.score) { s.some.push({ at, no: N.map((q) => q / L), score }); if (s.some.length > 24) { s.some.sort((p, q) => q.score - p.score); s.some.length = 24; s.score = s.some[23].score; } }
  }
});
window.__walls = { ...bare, ...seen };
const gl = K.renderer.getContext(), px = new Uint8Array(4), cost = {}; let grass = null; K.scene.traverse((o) => { if (o.name === "inferred-grass-strands") grass = o; });
window.kerbsideHoldFrame(true);
const time = () => { const t0 = performance.now(); for (let i = 0; i < 6; i += 1) { K.renderer.render(K.scene, cam); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t0) / 6; };
const on = W.on.value.x; time();
for (let round = 0; round < 3; round += 1) for (const [label, r, g] of [["all", on, true], ["no relief", 0, true], ["no grass", on, false]]) { W.on.value.x = r; if (grass) grass.visible = g; (cost[label] ||= []).push(+time().toFixed(1)); }
W.on.value.x = on; if (grass) grass.visible = true;
const list = (o) => Object.fromEntries(Object.entries(o).filter(([, s]) => s.m2 > 20).sort((a, b) => b[1].m2 - a[1].m2).slice(0, 45).map(([k, s]) => [k, Math.round(s.m2)]));
return { cost, relief: list(seen), flat: list(bare), shaders: window.kerbsideShaderCheck?.(), memory: K.renderer.info.memory, heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576) };
