// The Shop's item photos: each item's own model (objects.mjs objectKit, the one the city's shelves
// use) on a plain table in soft light, drawn by the page's renderer into a picture (ctx.photo,
// module 30: no second WebGL context), once, and kept for the visit. One photo a frame at most,
// asked for by what is on the screen; an item with no model gets a drawn card instead.
//
// The photo scene's two lights are its own (never the city's: the city's light count does not
// change); its few programs compile the first time and are reused.

const SIZE = 256;

//: ``deps``: {THREE, kit (objectKit), photo (ctx.photo), R}. Returns {get(sku), want(sku, done), has(sku), size}.
export function createPhotos({ THREE, kit, photo, R }) {
  const done = new Map(), waiting = new Map(), queue = [];
  let scene = null, cam = null, busy = false;
  function stage() {
    if (scene) return;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf2f1ee);
    scene.add(new THREE.HemisphereLight(0xdfe8f2, 0x6b6157, 1.4));
    const sun = new THREE.DirectionalLight(0xfff4e2, 1.8); sun.position.set(2, 4, 3); scene.add(sun);
    cam = new THREE.PerspectiveCamera(28, 1, 0.01, 100);
  }
  async function shoot(sku) {
    if (!kit || !photo || !kit.has(sku)) return card(R, sku);
    stage();
    const g = await kit.build(sku, { tier: "near", upright: true }).catch(() => null);
    if (!g) return card(R, sku);
    scene.add(g);
    g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) || 0.1;
    cam.near = r / 100; cam.far = r * 100; cam.updateProjectionMatrix();
    cam.position.set(c.x + r * 1.25, c.y + r * 0.85, c.z + r * 1.85); cam.lookAt(c);
    let url = null;
    try { url = photo(scene, cam, SIZE); } catch (error) { console.warn("kerbside: phone photo", error); }
    scene.remove(g);   // (its geometry and materials are the kit's, shared with the shelves: kept)
    return url || card(R, sku);
  }
  function pump() {
    if (busy || !queue.length) return;
    busy = true;
    const sku = queue.shift();
    shoot(sku).then((url) => {
      done.set(sku, url);
      for (const cb of waiting.get(sku) || []) { try { cb(url); } catch (error) { console.warn(error); } }
      waiting.delete(sku);
    }).finally(() => { busy = false; if (queue.length) requestAnimationFrame(pump); });
  }
  return {
    size: SIZE,
    has: (sku) => done.has(sku),
    get: (sku) => done.get(sku) || null,
    //: The photo of ``sku``, when it is made (at once if it is made already).
    want(sku, cb) {
      if (done.has(sku)) { cb(done.get(sku)); return; }
      if (!waiting.has(sku)) { waiting.set(sku, []); queue.push(sku); }
      waiting.get(sku).push(cb);
      requestAnimationFrame(pump);
    },
    //: What is waiting nobody looks at any more (the screen moved on): dropped.
    forget(keep) { for (let i = queue.length - 1; i >= 0; i -= 1) if (!keep.has(queue[i])) { waiting.delete(queue[i]); queue.splice(i, 1); } },
  };
}

//: A drawn card for an item with no model (a service, a ticket): its first letter on its colour.
export function card(R, sku) {
  const it = R?.items?.[sku] || { name: sku };
  const hue = [...String(sku)].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) % 360, 11);
  const letter = String(it.name || sku).trim().charAt(0).toUpperCase().replace(/[<&>]/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="hsl(${hue} 30% 88%)"/><circle cx="50" cy="50" r="30" fill="hsl(${hue} 45% 48%)"/><text x="50" y="62" font-family="system-ui,sans-serif" font-size="34" font-weight="700" text-anchor="middle" fill="#fff">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
