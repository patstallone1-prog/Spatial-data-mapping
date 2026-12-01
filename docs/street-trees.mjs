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
//: Our own trunk and limbs, in place of the models' bark (2026-11-30): the imported bark was
//: decimated to a few hundred faces and its limbs came out as slivers a few centimetres across
//: at the size a street tree is drawn, which flickered in and out as broken lines. These are
//: round tubes, thick enough to hold on screen, fitted to each model's own crown: a flared
//: trunk up into the crown's underside, a few main limbs out and up into its mass, a side
//: limb off each, every tip ending inside the leaves. In the unit tree (UNIT_HEIGHT tall):
//: ``trunk``: the trunk's radius at its foot as a share of the tree's height; ``limbs``: main
//: limbs; ``fork``: how far up the crown (bottom 0, top 1) the trunk forks; ``twist``: how far
//: the trunk wanders (the gnarled one's twisting trunk); ``leader``: a central stem on up
//: through the crown; ``least``: the thinnest a limb is drawn, as a share of the height (about
//: 6 cm on a 9 m tree: no line thinner than a pixel or two close to).
export const OWN_BARK = {
  round:   { trunk: 0.024, limbs: 5, fork: 0.12, twist: 0.0,  leader: false, spread: 0.62, least: 0.0065 },
  gnarled: { trunk: 0.032, limbs: 4, fork: 0.08, twist: 0.05, leader: false, spread: 0.58, least: 0.0080 },
  slender: { trunk: 0.020, limbs: 3, fork: 0.18, twist: 0.0,  leader: true,  spread: 0.45, least: 0.0065 },
};
//: The crown a model's leaves fill (unit tree): its foot (y a seventh of the way up its cards),
//: its top, its middle across, and its reach (three quarters of the cards are within it).
export function crownOf(positions) {
  const n = positions.length / 3, ys = [], cx = [0, 0];
  for (let i = 0; i < n; i += 1) { ys.push(positions[i * 3 + 1]); cx[0] += positions[i * 3]; cx[1] += positions[i * 3 + 2]; }
  if (!n) return null;
  ys.sort((a, b) => a - b);
  const mx = cx[0] / n, mz = cx[1] / n, rs = [];
  for (let i = 0; i < n; i += 1) rs.push(Math.hypot(positions[i * 3] - mx, positions[i * 3 + 2] - mz));
  rs.sort((a, b) => a - b);
  return { foot: ys[Math.floor(n * 0.14)], top: ys[n - 1], x: mx, z: mz, reach: rs[Math.floor(n * 0.75)] };
}
//: The trunk and limbs as chains of points with a radius at each ([x, y, z] in the unit tree).
//: Seeded by the model, so a model's near and far tiers have the same tree.
export function ownBarkChains(id, crown, height = UNIT_HEIGHT) {
  const o = OWN_BARK[id] || OWN_BARK.round;
  let seed = [...id].reduce((n, c) => n * 31 + c.charCodeAt(0), 7);
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const least = height * o.least, r0 = Math.max(least * 2.5, height * o.trunk);
  const span = Math.max(0.05 * height, crown.top - crown.foot);
  const forkY = Math.max(0.16 * height, crown.foot + span * o.fork);
  const fork = [crown.x * 0.7, forkY, crown.z * 0.7], rf = Math.max(least * 1.6, r0 * 0.72);
  const chains = [];
  // The trunk: sunk a little and flared at its foot, wandering a little if it twists.
  const trunk = [], tr = [], steps = 6;
  for (let k = 0; k <= steps; k += 1) {
    const t = k / steps, wob = o.twist * height * Math.sin(t * Math.PI * 1.6 + 0.7) * Math.sin(t * Math.PI);
    trunk.push([fork[0] * t + wob, -0.02 * height + (forkY + 0.02 * height) * t, fork[2] * t + wob * 0.6]);
    tr.push(t === 0 ? r0 * 1.3 : k === 1 ? r0 * 1.08 : r0 + (rf - r0) * t);
  }
  // On past the fork a little, so the limbs leave a trunk and not the open end of one.
  trunk.push([fork[0], forkY + rf * 1.5, fork[2]]); tr.push(rf * 0.8);
  chains.push({ points: trunk, radii: tr, sides: 10 });
  const clampR = (r) => Math.max(least, r);
  for (let l = 0; l < o.limbs; l += 1) {
    const a = (l / o.limbs) * Math.PI * 2 + rnd() * 0.7;
    const out = crown.reach * o.spread * (0.85 + rnd() * 0.3);
    const up = crown.foot + span * (0.42 + rnd() * 0.22);
    const mid = [crown.x + Math.cos(a) * out * 0.55, crown.foot + span * (0.18 + rnd() * 0.1), crown.z + Math.sin(a) * out * 0.55];
    const tip = [crown.x + Math.cos(a) * out, up, crown.z + Math.sin(a) * out];
    const rl = rf * (0.62 + rnd() * 0.1);
    chains.push({ points: [[fork[0], forkY - rf, fork[2]], mid, tip], radii: [rl, clampR(rl * 0.62), clampR(rl * 0.3)], sides: 7 });
    // A side limb off the middle, up into the crown beside it.
    const b = a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.4);
    const side = [crown.x + Math.cos(b) * out * 0.7, crown.foot + span * (0.55 + rnd() * 0.2), crown.z + Math.sin(b) * out * 0.7];
    chains.push({ points: [mid, side], radii: [clampR(rl * 0.45), clampR(rl * 0.2)], sides: 5 });
  }
  if (o.leader) chains.push({ points: [[fork[0], forkY, fork[2]], [crown.x, crown.foot + span * 0.5, crown.z], [crown.x, crown.foot + span * 0.82, crown.z]],
    radii: [rf * 0.8, clampR(rf * 0.5), clampR(rf * 0.22)], sides: 7 });
  return chains;
}
//: The chains drawn as one bark geometry (``barkTube``: vegetation-geometry.mjs). ``metres``: the
//: unit tree to metres for the model's grown size, for the bark's tile.
export function ownBarkGeometry(THREE, chains, barkTube, metres) {
  const out = { position: [], normal: [], uv: [] };
  for (const c of chains) barkTube(out, c.points, c.radii, [metres, metres], { sides: c.sides, size: [1, 1] });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out.position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(out.normal, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(out.uv, 2));
  return g;
}
//: The loaded models: from each GLB's "near" and "far" nodes, a group of two meshes (bark, leaves)
//: as treeVariant returns, scaled to UNIT_HEIGHT. ``leafMaterial(tint)``: the city's leaf card
//: material (module 17), the cards' own colours carried as vertex colours. Returns a Map id ->
//: { near, far } of THREE.Group.
//: ``own`` ({ barkTube, material }): draw our own trunk and limbs (OWN_BARK) in the given bark
//: material instead of the model's bark.
export function streetTreeGroups(THREE, gltfs, leafMaterial, dress = (m) => m, own = null) {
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
      for (const g of geos) g.scale(s, s, s);
      if (own?.barkTube) {
        const crown = crownOf(geos[1].getAttribute("position").array);
        if (crown) {
          geos[0].dispose();
          geos[0] = ownBarkGeometry(THREE, ownBarkChains(id, crown), own.barkTube, (STREET_TREES[id]?.grown_m || 10) / UNIT_HEIGHT);
        }
      }
      for (const [i, [m, kind]] of [[bark, "bark"], [leaves, "leaves"]].entries()) {
        const g = geos[i];
        g.computeBoundingSphere();
        const material = kind === "bark" ? dress(own?.barkTube && own.material ? own.material : m.material, "bark") : leafMaterial;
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
