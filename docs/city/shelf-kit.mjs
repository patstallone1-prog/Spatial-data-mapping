// A shop's shelf units, from Poly Haven's CC0 models (docs/city/models/store/models.json, made by
// tools/dev/build_store_shelves.mjs): a steel rack for the aisles, a steel-framed unit with wooden
// boards for the walls, the back and the stock room, and a wooden bookcase. They take the place
// of the shelving store-room.mjs drew from boxes -- white uprights and boards, a coloured box for
// every product -- and the products stand on their boards (shelf-stock.mjs).
//
// A unit is stretched to its fixture: ``shelfUnits`` cuts a run into units near the model's own
// width, each scaled across, up and deep (one instanced mesh a model a room: store-room.mjs);
// ``shelfLevels`` is where its boards are then, and the clear height over each.
//
// Pure (tests/city_shelf_kit.test.mjs): SHELF_MODELS, shelfModelFor, shelfUnits, shelfLevels.
// The loading: shelfKit.

//: Each model's own size (m: w across, h up, d deep) and the heights of its boards' tops
//: (models.json size_m and levels_m, measured from the model).
export const SHELF_MODELS = {
  gondola: { file: "gondola.glb", w: 0.915, h: 1.9, d: 0.6, levels: [0.43, 0.92, 1.41, 1.9] },
  "wall-shelf": { file: "wall-shelf.glb", w: 1.094, h: 2.133, d: 0.501, levels: [0.13, 0.64, 1.15, 1.65, 2.13] },
  bookcase: { file: "bookcase.glb", w: 1.374, h: 2.063, d: 0.581, levels: [0.06, 0.39, 0.67, 0.96, 1.28, 1.66, 2.06] },
};
export const STORE_DIR = "city/models/store/";

//: Which model a fixture of ``role`` is (a shop of ``program``: a bookshop's back wall is
//: bookcases); null for a fixture that is not shelving (a chiller, a rail, a table).
export function shelfModelFor(role, program = "") {
  if (role === "gondola") return "gondola";
  if (role === "bookshelf" || (role === "stocked" && program === "books")) return "bookcase";
  if (role === "shelf" || role === "stock_shelf" || role === "stocked" || role === "pegboard" || role === "dispensary") return "wall-shelf";
  return null;
}

//: A run ``len`` long, ``deep`` deep and ``h`` high as units of model ``name``: [{x, z, w, d, h,
//: sx, sy, sz}] in the fixture's frame (x along it, its front to -z) -- each unit's middle, its
//: size and the scale that brings the model to it. As many units as keep each near the model's
//: own width (a 2.4 m aisle unit is two racks); no deeper than the model stretched a quarter,
//: and then stood at the back of its fixture.
export function shelfUnits(name, len, deep, h) {
  const M = SHELF_MODELS[name];
  if (!M || !(len > 0) || !(deep > 0) || !(h > 0)) return [];
  const n = Math.max(1, Math.round(len / (M.w * 1.12))), w = len / n, d = Math.min(deep, M.d * 1.25);
  return Array.from({ length: n }, (_, i) => ({ x: -len / 2 + (i + 0.5) * w, z: (deep - d) / 2, w, d, h, sx: w / M.w, sy: h / M.h, sz: d / M.d }));
}

//: The boards of model ``name`` stood ``h`` high: [{y, clear}] -- each board's top and the clear
//: height over it (to the board above, less that board and a finger's room). The top board is
//: left out unless ``top`` (things stood on top of a unit: ``clear`` 0.4).
export function shelfLevels(name, h, { top = false } = {}) {
  const M = SHELF_MODELS[name];
  if (!M) return [];
  const k = h / M.h, ys = M.levels.map((y) => y * k), out = [];
  for (let i = 0; i < ys.length; i += 1) {
    if (i === ys.length - 1) { if (top) out.push({ y: ys[i] + 0.004, clear: 0.4 }); break; }
    out.push({ y: ys[i] + 0.004, clear: Math.max(0.05, ys[i + 1] - ys[i] - 0.06) });
  }
  return out;
}

//: The kit: ``loadModel(url)`` (a GLTFLoader's loadAsync), ``asset(path)`` the page's path to a
//: file. One kit a loader. ``models()``: {name: {geometry, material}} once every model is in,
//: null until then (and for good where one did not load: the room keeps its box shelving) -- a
//: room is built with the models or without, never changed after. ``ready``: resolves when that
//: is settled (``settled()``: whether it is). The geometry and the material are every room's: never disposed with one.
const kits = new WeakMap();
export function shelfKit(THREE, { loadModel, asset = (p) => p }) {
  if (kits.has(loadModel)) return kits.get(loadModel);
  let models = null, settled = false;
  const one = (name) => Promise.resolve().then(() => loadModel(asset(STORE_DIR + SHELF_MODELS[name].file))).then((g) => {
    const scene = g.scene || g;
    let mesh = null;
    scene.updateMatrixWorld?.(true);
    scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    if (!mesh) throw new Error(`no mesh in ${name}`);
    // Its places in metres, in the model's own frame: a meshopt-compressed model keeps them as
    // whole numbers under a node that scales them back, and an instanced mesh has no such node.
    const src = mesh.geometry, at = src.attributes.position, flat = new Float32Array(at.count * 3), v = new THREE.Vector3();
    for (let i = 0; i < at.count; i += 1) { v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld); flat[i * 3] = v.x; flat[i * 3 + 1] = v.y; flat[i * 3 + 2] = v.z; }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(flat, 3));
    for (const key of ["uv", "normal"]) if (src.attributes[key]) geometry.setAttribute(key, src.attributes[key]);
    if (src.index) geometry.setIndex(src.index);
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    // (The city's light is Lambert-like: the picture's colour, no bright reflection of the sky.)
    if (material && "envMapIntensity" in material) material.envMapIntensity = 0.5;
    if (material) { material.userData.shared = true; material.name = `store-${name}`; }
    geometry.userData.shared = true;
    return [name, { geometry, material }];
  });
  const ready = Promise.all(Object.keys(SHELF_MODELS).map(one)).then((all) => { models = Object.fromEntries(all); settled = true; return true; }).catch((error) => { settled = true; console.warn("kerbside: a shelf model did not load", error); return false; });
  const kit = { ready, models: () => models, settled: () => settled };
  kits.set(loadModel, kit);
  return kit;
}
