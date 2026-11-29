// The street trees drawn from three imported models (docs/nature/trees: Poly Haven, CC0), in
// place of the code-built street, broad and columnar kinds (module 17 treeVariant; palms and
// conifers stay code-built). Which of the three a surveyed tree is drawn as:
//
//   1. on a thin pavement (its opening two feet or less across, or a walk under 2.4 m), the
//      slender one: nothing wider fits there;
//   2. a species the survey names, the closest of the three by its form (MODEL_OF_GENUS);
//   3. anything else, the one whose grown height is nearest the tree's own (the lidar's top,
//      or else what its trunk's girth says).
//
// Each model is made by scripts/blender_city_trees.py and scripts/build_city_trees.mjs: its bark
// baked onto a low trunk (colour and normal), its leaves as cards drawn with the city's own leaf
// card (no leaf texture of its own), in two tiers, near and far.

//: The three, and what each stands for. ``grown_m``: a grown street tree's height of that form
//: (approx., SF street trees: Urban Forest Plan 2014 species list, mature heights).
export const STREET_TREES = {
  round: { model: "round", from: "jacaranda_tree", grown_m: 13, form: "a broad rounded crown on a stout trunk: plane, magnolia, fig, acacia, gum" },
  gnarled: { model: "gnarled", from: "island_tree_01", grown_m: 6, form: "a low rounded evergreen on a twisting trunk: olive, Victorian box, bottlebrush, strawberry tree" },
  slender: { model: "slender", from: "tree_small_02", grown_m: 9, form: "a narrow upright tree with a small high crown: Brisbane box, water gum, pear, ginkgo" },
};

//: The survey's genus (the first word of its species) to the model drawn for it, or to "palm" /
//: "conifer" (left to the code-built kinds).
export const MODEL_OF_GENUS = {
  round: ["Platanus", "Magnolia", "Ficus", "Acacia", "Metrosideros", "Ulmus", "Quercus", "Corymbia", "Eucalyptus", "Liquidambar", "Liriodendron",
    "Celtis", "Cinnamomum", "Schinus", "Ceratonia", "Persea", "Jacaranda", "Fraxinus", "Lyonothamnus", "Zelkova", "Tilia", "Catalpa", "Robinia"],
  gnarled: ["Pittosporum", "Olea", "Callistemon", "Arbutus", "Eriobotrya", "Prunus", "Ligustrum", "Syzygium", "Myoporum", "Pistacia", "Citrus", "Malus",
    "Laurus", "Rhamnus", "Dodonaea", "Rhaphiolepis", "Photinia", "Crataegus", "Nerium", "Ilex", "Leptospermum", "Grevillea", "Agonis", "Melaleuca", "Cercis", "Lagerstroemia"],
  slender: ["Tristaniopsis", "Lophostemon", "Pyrus", "Maytenus", "Ginkgo", "Betula", "Lagunaria", "Acer", "Carpinus", "Geijera", "Podocarpus"],
  palm: ["Cordyline", "Yucca", "Dicksonia", "Syagrus", "Trachycarpus", "Chamaerops", "Washingtonia", "Phoenix", "Archontophoenix", "Butia"],
  conifer: ["Juniperus", "Taxus", "Cupressus", "Pinus", "Afrocarpus", "Calocedrus", "Chamaecyparis", "Sequoia", "Cedrus", "Araucaria"],
};
const GENUS = new Map(Object.entries(MODEL_OF_GENUS).flatMap(([to, list]) => list.map((g) => [g, to])));

//: A thin pavement: an opening at most this across (m: two feet), or a walk narrower than this.
export const THIN = { opening_m: 0.62, walk_m: 2.4 };

//: A tree's grown height (m) from what the survey has: the lidar's top, or its trunk (``d``,
//: inches at breast height: about half a metre of tree an inch, approx., capped).
export const heightOf = (tree) => (tree.h > 0 ? tree.h : Math.max(3, Math.min(20, 2.5 + (tree.d || 10) * 0.45)));

//: Which model a surveyed tree is drawn as: "round" | "gnarled" | "slender", or "palm" /
//: "conifer" for the code-built kinds, with the reason.
export function streetTreeFor(tree) {
  if (tree.v === "palm" || tree.v === "conifer") return { model: tree.v, why: "survey kind" };
  const genus = String(tree.species || "").split(" ::")[0].trim().split(/\s+/)[0];
  const known = GENUS.get(genus);
  if (known === "palm" || known === "conifer") return { model: known, why: `genus ${genus}` };
  const plot = Array.isArray(tree.plot) ? Math.min(...tree.plot.filter((x) => x > 0)) : null;
  if ((plot !== null && Number.isFinite(plot) && plot <= THIN.opening_m) || (tree.walk_m > 0 && tree.walk_m < THIN.walk_m)) return { model: "slender", why: "thin pavement" };
  if (known) return { model: known, why: `genus ${genus}` };
  const h = heightOf(tree);
  let best = null;
  for (const [id, T] of Object.entries(STREET_TREES)) { const d = Math.abs(Math.log(h / T.grown_m)); if (!best || d < best.d) best = { d, id }; }
  return { model: best.id, why: `height ${h.toFixed(1)} m` };
}
//: The kind module 17 instances a tree as: "model:<id>" for the imported, else the survey's own.
export const kindFor = (tree, ready = null) => {
  const m = streetTreeFor(tree).model;
  return STREET_TREES[m] && (!ready || ready.has(m)) ? `model:${m}` : m === "palm" || m === "conifer" ? m : tree.v;
};

//: The height (in the code-built kinds' units) the models are drawn at, so treeScale sizes them as
//: it sizes the code-built ones: a street tree's prototype stands about this tall.
export const UNIT_HEIGHT = 1.1;

//: A geometry with its quantized attributes (the files are meshopt-compressed: positions and
//: normals in normalised integers) made float, so that moving it does not clip them to +-1.
//: Only position and normal are made floats (they are moved: applyMatrix4, and the near tier's
//: copy per tree); the texture coordinates and colours keep their own small type (normalised
//: ints, read as they are), and what is not drawn (a second set of coordinates) is left out.
//: (All of it as floats made each near tree's copy about 14 floats a corner: 4.8 MB for the 46
//: near in the Marina, 2026-11-29.)
export const FLOAT_ATTRIBUTES = ["position", "normal"], KEPT_ATTRIBUTES = ["uv", "color"];
export function floatCopy(THREE, geometry) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geometry.attributes)) {
    const n = a.count, k = a.itemSize;
    if (FLOAT_ATTRIBUTES.includes(name)) {
      // (getX.. read through an interleaved attribute too, and undo the normalising.)
      const out = new Float32Array(n * k), get = [a.getX, a.getY, a.getZ, a.getW];
      for (let i = 0; i < n; i += 1) for (let c = 0; c < k; c += 1) out[i * k + c] = get[c].call(a, i);
      g.setAttribute(name, new THREE.BufferAttribute(out, k));
    } else if (KEPT_ATTRIBUTES.includes(name)) {
      // As stored: out of an interleaved buffer into one of its own, the same type and flag.
      const src = a.isInterleavedBufferAttribute ? a.data.array : a.array;
      const stride = a.isInterleavedBufferAttribute ? a.data.stride : k, offset = a.isInterleavedBufferAttribute ? a.offset : 0;
      const out = new src.constructor(n * k);
      for (let i = 0; i < n; i += 1) for (let c = 0; c < k; c += 1) out[i * k + c] = src[i * stride + offset + c];
      g.setAttribute(name, new THREE.BufferAttribute(out, k, a.normalized));
    }
  }
  if (geometry.index) g.setIndex(geometry.index.clone());
  return g;
}
//: The loaded models: from each GLB's "near" and "far" nodes, a group of two meshes (bark, leaves)
//: as treeVariant returns, scaled to UNIT_HEIGHT. ``leafMaterial(tint)``: the city's leaf card
//: material (module 17), the cards' own colours carried as vertex colours. Returns a Map id ->
//: { near, far } of THREE.Group.
export function streetTreeGroups(THREE, gltfs, leafMaterial, dress = (m) => m) {
  const out = new Map();
  for (const [id, gltf] of gltfs) {
    const tiers = {};
    for (const tier of ["near", "far"]) {
      const node = gltf.scene.getObjectByName(tier);
      if (!node) continue;
      node.updateMatrixWorld(true);
      const meshes = [];
      node.traverse((o) => { if (o.isMesh) meshes.push(o); });
      const bark = meshes.find((m) => /bark/.test(m.name)), leaves = meshes.find((m) => /leaves/.test(m.name));
      if (!bark || !leaves) continue;
      const group = new THREE.Group();
      // (Measured in metres, as placed: the file's own numbers are quantized.)
      const geos = [bark, leaves].map((m) => floatCopy(THREE, m.geometry).applyMatrix4(m.matrixWorld));
      let top = 0;
      for (const g of geos) { g.computeBoundingBox(); top = Math.max(top, g.boundingBox.max.y); }
      const s = UNIT_HEIGHT / (top || 1);
      for (const [i, [m, kind]] of [[bark, "bark"], [leaves, "leaves"]].entries()) {
        const g = geos[i].scale(s, s, s);
        g.computeBoundingSphere();
        const material = kind === "bark" ? dress(m.material, "bark") : leafMaterial;
        const mesh = new THREE.Mesh(g, material);
        mesh.name = `tree:${id}:${tier}:${kind}`;
        group.add(mesh);
      }
      tiers[tier] = group;
    }
    if (tiers.near && tiers.far) out.set(id, tiers);
    // (The file's own geometry is let go: each tier holds its scaled copy.)
    gltf.scene.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  }
  return out;
}
