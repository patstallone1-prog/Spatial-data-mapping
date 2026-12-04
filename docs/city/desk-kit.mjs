// Desks and what is on them, from Poly Haven's CC0 models (docs/city/models/office/models.json,
// fitted by tools/materials/fit_polyhaven_models.py --set office): the metal office desk or the
// plainer wooden one, a laptop, papers, a legal pad, a notebook, a clipboard, notes and an arm lamp.
// They take the place of the slab desk with a box for a screen and a box for a keyboard in the
// service shops' back rooms (store-room.mjs) and the restaurants' manager's corners
// (restaurant-scene.mjs).
//
// No two desks the same: which desk, which things on it and where, each turned a little, all by
// the desk's own seed. Frames: x along the desk, the one who works at it on the +z side (as the
// models face: a laptop opens toward +z, the desk's knee room and drawers are on +z).
//
// Pure layout (tests/city_desk_kit.test.mjs): deskSpread. The loading: deskKit.

//: Each thing's footprint on the desk (m, across x, deep z) and height: models.json's size_m.
export const DESK_ITEMS = {
  laptop: { file: "laptop.glb", w: 0.361, d: 0.268, h: 0.301 },
  papers: { file: "papers.glb", w: 0.44, d: 0.29, h: 0.01 },
  "legal-pad": { file: "legal-pad.glb", w: 0.223, d: 0.307, h: 0.01 },
  notes: { file: "notes.glb", w: 0.287, d: 0.112, h: 0.022 },
  notebook: { file: "notebook.glb", w: 0.17, d: 0.2, h: 0.025 },
  clipboard: { file: "clipboard.glb", w: 0.228, d: 0.337, h: 0.042 },
  "desk-lamp": { file: "desk-lamp.glb", w: 0.203, d: 0.616, h: 0.893 },
};
//: The desks: their own size (fitted) and the height of their top.
export const DESKS = {
  "office-desk": { file: "office-desk.glb", w: 1.4, d: 0.7, h: 0.788 },
  "school-desk": { file: "school-desk.glb", w: 1.2, d: 0.6, h: 0.883 },
};
export const OFFICE_DIR = "city/models/office/";

function rng(seed) {
  let n = (seed >>> 0) || 7;
  return () => { n = (n * 1103515245 + 12345) >>> 0; return (n >>> 8) / 16777216; };
}

//: The things on a desk ``w`` x ``d`` (m): [{item, x, z, yaw}] in the desk's frame, the worker on
//: +z. A laptop before the worker (on any desk 0.9 m or wider), most desks a lamp at a back
//: corner, and two to four of the papers, pad, notes, notebook and clipboard where they fit
//: -- none over another, none over the edge. The same seed, the same desk.
export function deskSpread(seed, w, d) {
  const r = rng(seed), out = [], m = 0.03;
  // (Footprints are tested turned: a thing turned by yaw covers its rotated rectangle's box.)
  const box = (it, x, z, yaw) => { const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)); return { hx: (it.w * c + it.d * s) / 2, hz: (it.w * s + it.d * c) / 2, x, z }; };
  const fits = (b) => Math.abs(b.x) + b.hx <= w / 2 - m && Math.abs(b.z) + b.hz <= d / 2 - m
    && out.every((o) => Math.abs(o.box.x - b.x) > o.box.hx + b.hx + 0.02 || Math.abs(o.box.z - b.z) > o.box.hz + b.hz + 0.02);
  const put = (item, x, z, yaw) => { const b = box(DESK_ITEMS[item], x, z, yaw); if (!fits(b)) return false; out.push({ item, x, z, yaw, box: b }); return true; };
  // The lamp at a back corner (the side away from where the papers go), its arm out over the desk.
  const lampSide = r() < 0.5 ? -1 : 1;
  if (w >= 0.9 && d >= 0.55 && r() < 0.75) {
    const it = DESK_ITEMS["desk-lamp"];
    // (Its base at the back corner: the model's footprint is mostly its arm, reaching forward.)
    put("desk-lamp", lampSide * (w / 2 - it.w / 2 - m - 0.02), -d / 2 + it.d / 2 + m, (r() - 0.5) * 0.3 - lampSide * 0.25);
  }
  if (w >= 0.9) {
    const x = (r() - 0.5) * Math.max(0, w - 0.9) * 0.6 - lampSide * 0.05, yaw = (r() - 0.5) * 0.3;
    if (!put("laptop", x, d / 2 - DESK_ITEMS.laptop.d / 2 - 0.06, yaw)) put("laptop", x, 0, yaw);
  }
  const loose = ["papers", "legal-pad", "notes", "notebook", "clipboard"];
  for (let i = loose.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [loose[i], loose[j]] = [loose[j], loose[i]]; }
  const want = 2 + Math.floor(r() * 3);
  let placed = 0;
  for (const item of loose) {
    if (placed >= want) break;
    // Tried where a hand puts things down: the front corners first, then along the back.
    for (let k = 0; k < 40; k += 1) {
      const side = k % 2 ? lampSide : -lampSide, yaw = (r() - 0.5) * (k < 20 ? 0.8 : 0.3) + (item === "clipboard" && r() < 0.3 ? Math.PI / 2 : 0);
      const x = side * (w / 2 - 0.18 - r() * Math.max(0, w / 2 - 0.3)), z = k < 8 ? d / 2 - 0.2 - r() * 0.1 : (r() - 0.5) * Math.max(0, d - 0.2);
      if (put(item, x, z, yaw)) { placed += 1; break; }
    }
  }
  // Still short of two loose things: the first free place on a 5 cm grid, square to the desk.
  for (const item of loose) {
    if (placed >= 2) break;
    if (out.some((o) => o.item === item)) continue;
    scan: for (let z = d / 2 - 0.15; z > -d / 2; z -= 0.05) for (let x = -w / 2 + 0.1; x < w / 2; x += 0.05) if (put(item, x, z, 0)) { placed += 1; break scan; }
  }
  return out.map(({ item, x, z, yaw }) => ({ item, x, z, yaw }));
}

//: Which desk model for a seed: mostly the metal office desk, a plainer wooden one now and then.
export function deskModelFor(seed) { return rng(seed ^ 0x5bd1e995)() < 0.7 ? "office-desk" : "school-desk"; }

//: The kit: ``loadModel(url)`` (a GLTFLoader's loadAsync), ``asset(path)`` the page's path to a
//: file. ``dress(parent, spot)`` puts a desk's things (and, with ``spot.desk``, the desk itself,
//: sized to ``spot.w`` x ``spot.d``) at ``spot.m`` (a Matrix4 in parent's frame), on a top at
//: ``spot.h`` (or the desk model's own), the worker on +z (``spot.user`` -1: on -z). Each model
//: is loaded once and cloned; materials and geometry shared.
export function deskKit(THREE, { loadModel, asset = (p) => p }) {
  const cache = new Map();
  const load = (file) => {
    if (!cache.has(file)) cache.set(file, Promise.resolve(loadModel(asset(OFFICE_DIR + file))).then((g) => {
      const scene = g.scene || g;
      scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.userData.surface = "office"; } });
      return scene;
    }).catch(() => null));
    return cache.get(file);
  };
  function dress(parent, spot) {
    const seed = spot.seed >>> 0;
    const g = new THREE.Group(); g.name = "desk-kit";
    g.matrixAutoUpdate = false; g.matrix.copy(spot.m);
    if (spot.user === -1) g.matrix.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
    g.matrixWorldNeedsUpdate = true;
    parent.add(g);
    const deskName = spot.desk ? (DESKS[spot.desk] ? spot.desk : deskModelFor(seed)) : null;
    const top = deskName ? DESKS[deskName].h : spot.h;
    const jobs = [];
    if (deskName) {
      const D = DESKS[deskName];
      jobs.push(load(D.file).then((scene) => {
        if (!scene) return;
        const o = scene.clone(); o.scale.set(spot.w / D.w, 1, spot.d / D.d); o.name = `desk-${deskName}`; g.add(o);
      }));
    }
    for (const t of deskSpread(seed, spot.w, spot.d)) {
      jobs.push(load(DESK_ITEMS[t.item].file).then((scene) => {
        if (!scene) return;
        const o = scene.clone(); o.position.set(t.x, top, t.z); o.rotation.y = t.yaw; o.name = `desk-${t.item}`; g.add(o);
      }));
    }
    g.userData.ready = Promise.all(jobs);
    return g;
  }
  return { dress, load };
}
