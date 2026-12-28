// What holds the page's memory: every array the scene can reach, by owner, on the page's side and
// the card's. Run by kb_page.mjs --js. Reads the packed buffers' own notes (recoverable-geometry.mjs)
// and never their arrays: to read one is to unpack it.
const K = window.kerbside, scene = K.scene, r = K.renderer;
const seen = new Set(), images = new Set(), rows = new Map(), kinds = {}, worst = [];
const sum = { js: 0, gpu: 0, packed: 0, wholeOnCard: 0, wholeNotSent: 0, instances: 0, geometries: 0, hiddenGpu: 0, tex: 0, texJs: 0 };
const size = (T) => T?.BYTES_PER_ELEMENT || 4;
const add = (map, k, js, gpu, tex = 0) => { const v = map.get(k) || { js: 0, gpu: 0, tex: 0, n: 0 }; v.js += js; v.gpu += gpu; v.tex += tex; v.n += 1; map.set(k, v); };
const props = r.properties;
const buffer = (a) => {   // [held on the page, on the card (as long as the array)]
  if (!a) return [0, 0];
  const h = a.isInterleavedBufferAttribute ? a.data : a;
  if (!h || seen.has(h)) return [0, 0];
  seen.add(h);
  const T = h.recoverableType;
  if (T) { const held = h.recoverableHeld, n = h.recoverableLength * size(T); if (held < n) sum.packed += held; return [held, n]; }
  const n = h.array?.byteLength || 0;
  return [n, n];
};
const texBytes = (t) => {
  if (!t || seen.has(t.source || t)) return [0, 0];
  seen.add(t.source || t);
  const im = t.image; if (!im) return [0, 0];
  const w = im.width || im.videoWidth || 0, h = im.height || 0, d = im.depth || 1;
  if (t.isCompressedTexture) { const n = (t.mipmaps || []).reduce((s, m) => s + (m.data?.byteLength || 0), 0); return [n, n]; }
  const px = w * h * d * (im.data ? (im.data.BYTES_PER_ELEMENT * im.data.length) / Math.max(1, w * h * d) : 4), gpu = px * (t.generateMipmaps ? 1.333 : 1);
  const js = im.data ? im.data.byteLength : (typeof ImageBitmap !== "undefined" && im instanceof ImageBitmap) || im instanceof HTMLCanvasElement ? w * h * 4 : 0;
  return [js, gpu];
};
const ownerOf = (o) => {
  const path = []; for (let p = o; p && p !== scene; p = p.parent) path.unshift(p.name || p.userData?.surface || p.userData?.layer || "");
  const names = path.filter(Boolean);
  return names.slice(0, 2).join(" / ").replace(/[0-9a-f]{12,}|-?\d+_-?\d+|\d{4,}/g, "#").slice(0, 60) || "(no name)";
};
const top = new Map(), surfaces = new Map(), texOwners = new Map();
const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
scene.traverse((o) => {
  const g = o.geometry; let js = 0, gpu = 0;
  if (g && !seen.has(g)) {
    seen.add(g); sum.geometries += 1;
    for (const [name, a] of [...Object.entries(g.attributes || {}), ["index", g.index]]) {
      const [j, c] = buffer(a); js += j; gpu += c;
      const k = name; kinds[k] ||= [0, 0]; kinds[k][0] += j; kinds[k][1] += c;
    }
    for (const list of Object.values(g.morphAttributes || {})) for (const a of list) { const [j, c] = buffer(a); js += j; gpu += c; (kinds.morph ||= [0, 0])[0] += j; kinds.morph[1] += c; }
  }
  if (o.isInstancedMesh) { for (const a of [o.instanceMatrix, o.instanceColor]) { const [j, c] = buffer(a); js += j; gpu += c; sum.instances += j; } }
  if (js || gpu) {
    sum.js += js; sum.gpu += gpu; if (!shown(o)) sum.hiddenGpu += gpu;
    add(top, ownerOf(o), js, gpu); add(surfaces, String(o.userData?.surface || o.userData?.part || o.name || "?").replace(/[0-9a-f]{12,}|\d{4,}/g, "#").slice(0, 44), js, gpu);
    if (js > 3e6) worst.push([Math.round(js / 1048576), ownerOf(o), String(o.userData?.surface || o.name || "").slice(0, 40)]);
  }
  for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) {
    if (seen.has(m)) continue; seen.add(m);
    const all = [...Object.values(m), ...Object.values(m.uniforms || {}).map((u) => u?.value)];
    for (const t of all) if (t?.isTexture) { const [j, c] = texBytes(t); sum.texJs += j; sum.tex += c; if (c) add(texOwners, `${ownerOf(o)} ${t.image?.width || 0}`, j, 0, c); }
  }
});
const mb = (n) => Math.round(n / 1048576);
const list = (map, by, n = 40) => [...map.entries()].sort((a, b) => b[1][by] - a[1][by]).slice(0, n).map(([k, v]) => `${k}: page ${mb(v.js)} card ${mb(v.gpu + v.tex)} MB, ${v.n}`);
let packLeft = null; try { packLeft = (await import(performance.getEntriesByType("resource").find((e) => /recoverable-geometry\.mjs/.test(e.name)).name)).packingLeft?.() ?? null; } catch {}
const heap = performance.memory?.usedJSHeapSize || 0;
let agent = null; try { agent = await Promise.race([performance.measureUserAgentSpecificMemory?.(), kb.sleep(20000)]); } catch {}
return { heapMB: mb(heap), totalMB: mb(performance.memory?.totalJSHeapSize || 0), sceneMB: Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, k === "geometries" ? v : mb(v)])),
  kinds: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1][0] - a[1][0]).slice(0, 24).map(([k, v]) => [k, v.map(mb)])),
  owners: list(top, "js"), surfaces: list(surfaces, "js", 50), onCard: list(top, "gpu", 25), textures: list(texOwners, "tex", 30),
  worst: worst.sort((a, b) => b[0] - a[0]).slice(0, 40), packing: window.kerbsideStaticGeometry?.(), packLeft, cells: window.kerbsideStreaming?.(), agent: agent && mb(agent.bytes || 0) };
