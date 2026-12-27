// The camera at a wall audit.js found: kb_page.mjs --js audit.js --eval "window.__at='plank-bevel'" --js look.js --shot a.png
const K = window.kerbside, some = window.__walls?.[window.__at]?.some; if (!some?.length) return `none: ${window.__at}`;
const roof = String(window.__at).startsWith("roof"), eye = K.camera.clone(), back = window.__back || (roof ? 7 : 3.6); window.kerbsideHoldFrame(true);
const T = await import(new URL("./vendor/three-0.160.0/three.module.min.js", location.href)), things = [];
K.scene.traverseVisible((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.material?.transparent && o.geometry?.attributes.position?.count) { o.geometry.boundingSphere || o.geometry.computeBoundingSphere(); things.push(o); } });
const free = (from, to, far) => { const d = new T.Vector3(...to).sub(from), L = far || d.length(), ray = new T.Raycaster(from, d.normalize(), 0.05, L); ray.camera = K.camera; let near = L; for (const o of things) try { const h = ray.intersectObject(o, false)[0]; if (h && h.distance < near) near = h.distance; } catch { /* not one a ray can meet */ } return near; };
// (A wall has two faces and may stand inside another house: the eye must see this one first, under open sky.)
let s = null, t0 = performance.now(); some.sort((p, q) => q.score - p.score);
for (const c of some) {
  for (const side of roof ? [Math.sign(c.no[1]) || 1] : [1, -1]) {
    const n = c.no.map((q) => q * side), at = new T.Vector3(c.at[0] + n[0] * back - n[2] * back * 0.5, c.at[1] + (roof ? n[1] * back : 0.2), c.at[2] + n[2] * back + n[0] * back * 0.5), L = at.distanceTo(new T.Vector3(...c.at));
    if (Math.abs(free(at, c.at) - L) < 0.12 && free(at, [at.x, at.y + 1, at.z], 80) >= 80) { s = { at: c.at, eye: at }; break; }
  }
  if (s || performance.now() - t0 > 20000) break;
}
if (!s) return `none seen from outside: ${window.__at}`;
eye.position.copy(s.eye); eye.lookAt(...s.at); eye.updateMatrixWorld(true);
K.renderer.render(K.scene, eye); K.renderer.render(K.scene, eye);
// (The canvas keeps no buffer: the picture is taken in the same turn and laid over the page.)
const img = document.getElementById("kb-shot") || document.body.appendChild(Object.assign(document.createElement("img"), { id: "kb-shot" }));
img.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999"; img.src = K.renderer.domElement.toDataURL("image/jpeg", 0.92); await img.decode();
return s.at.map((q) => +q.toFixed(1));
