// The camera at a wall audit.js found: kb_page.mjs --js audit.js --eval "window.__at='plank-bevel'" --js look.js --shot a.png
const K = window.kerbside, s = window.__walls?.[window.__at]?.best; if (!s) return `none: ${window.__at}`;
const A = K.avatar.position, roof = String(window.__at).startsWith("roof"), eye = K.camera.clone(); window.kerbsideHoldFrame(true);
// (A wall has two faces: the one with more open air before it is the street's.)
let side = Math.sign(s.no[1]) || 1;
if (!roof) {
  const T = await import(new URL("./vendor/three-0.160.0/three.module.min.js", location.href)), open = [1, -1].map((k) => {
    const d = new T.Vector3(s.no[0] * k, 0.02, s.no[2] * k).normalize(), hits = new T.Raycaster(new T.Vector3(s.at[0] + d.x * 0.25, s.at[1], s.at[2] + d.z * 0.25), d, 0, 60); hits.camera = K.camera;
    let near = 60; K.scene.traverseVisible((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.geometry?.boundingSphere && o.geometry.attributes.position?.count) try { const h = hits.intersectObject(o, false)[0]; if (h && h.distance < near) near = h.distance; } catch { /* not one a ray can meet */ } });
    return near; });
  side = open[0] >= open[1] ? 1 : -1;
}
const n = s.no.map((q) => q * side), back = window.__back || (roof ? 7 : 3.6);
eye.position.set(s.at[0] + n[0] * back - n[2] * back * 0.5, s.at[1] + (roof ? n[1] * back : 0.2), s.at[2] + n[2] * back + n[0] * back * 0.5); eye.lookAt(...s.at); eye.updateMatrixWorld(true);
K.renderer.render(K.scene, eye); K.renderer.render(K.scene, eye);
// (The canvas keeps no buffer: the picture is taken in the same turn and laid over the page.)
const img = document.getElementById("kb-shot") || document.body.appendChild(Object.assign(document.createElement("img"), { id: "kb-shot" }));
img.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999"; img.src = K.renderer.domElement.toDataURL("image/jpeg", 0.92); await img.decode();
return s.at.map((q) => +q.toFixed(1));
