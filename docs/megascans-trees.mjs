// The street trees drawn from Quixel's Megascans trees (docs/189-megascans-trees.md). A surveyed
// tree is drawn as the nearest thing Quixel has to its own species: the same species where there is
// one, else its genus or family, else a tree with the same leaf and habit. It keeps its real name:
// labelOf gives the species as the city recorded it beside the Quixel tree and form it is drawn as.
//
// A kit is one Quixel tree cut into several forms (tools/quixel_trees): saplings to grown trees,
// each with its natural crown and a slim one for a narrow sidewalk. formFor picks the form nearest
// the tree's own height, then the crown that fits where it stands, and it is scaled to stand exactly
// as tall as the tree does.
//
// Two drawings of a form. Far: about 700 triangles, all kits' in one file, loaded before the ground
// is built. Near: 4,000 to 14,000 with real limbs and every spray, fetched a kit at a time the first
// time one of its trees is near.
//
// The files hold Quixel scans (Fab Standard License: allowed inside a game, not handed out), and this
// repository is public, so they are in the store and not here. Where the store has none, load()
// gives null and the page draws the trees of street-trees.mjs.

//: The build the page reads: a folder of the store, named by a hash of what is in it.
export const MEGASCANS_TREES = "trees/9be4dac3977a";
//: What a kind of tree drawn this way is called: "quixel:<kit>:<form>".
export const PREFIX = "quixel:";

//: [kit, tint (red, green, blue: how its leaves differ from the kit's own green), genera].
//: ``why``: what makes it the closest.
const ROWS = [
  ["maple", [1.08, 1.06, 0.9], "same family of leaf: lobed, broad", "Platanus Acer Liquidambar Liriodendron Catalpa Chitalpa Paulownia Morus Aesculus Chiranthodendron Brachychiton Cussonia patanus platanus Parrotia"],
  ["loquat", [0.86, 0.92, 0.8], "large leathery evergreen leaves (the same genus for Eriobotrya)", "Eriobotrya Magnolia Michelia Rhaphiolepis Photinia Arbutus Persea Citrus Laurus Umbellularia Heteromeles Elaeocarpus Nerium Banksia Psidium Cupaniopsis Schefflera Ilex"],
  ["beech", [0.86, 0.96, 0.82], "small smooth oval leaves, a dense crown on smooth grey bark", "Ficus Lophostemon lophostemon Metrosideros Syzygium Corymbia Cinnamomum Fagus Hymenosporum Nyssa Cornus Quillaja Ceiba Sapium"],
  ["spindle", [1.0, 1.02, 0.9], "the same family for Maytenus; small opposite leaves", "Maytenus Pittosporum Ligustrum Rhamnus Myoporum Azara Cotoneaster Pyracantha Viburnum Syringa Lagerstroemia Punica Euonymus Ceanothus Acca Chionanthus"],
  ["willow", [0.95, 0.99, 0.95], "narrow leaves on fine twigs", "Olea Callistemon Eucalyptus Agonis Melaleuca Leptospermum Tristaniopsis Tristania Acacia Geijera Podocarpus Afrocarpus Dodonaea Salix Grevillea Hakea Leucodendron Myrica Arctostaphylos"],
  ["cherry", [1.0, 1.0, 0.9], "the same genus or family", "Prunus Pyrus Malus Crataegus Crateagus Cotinus"],
  ["rowan", [1.04, 1.03, 0.86], "leaves in leaflets along a stalk", "Fraxinus Jacaranda Schinus Pistacia Ceratonia Robinia Lyonothamnus Sophora Styphnolobium Koelreuteria Sorbus Gleditsia Cassia Albizia Juglans Rhus Ailanthus Sambucus"],
  ["aspen", [1.1, 1.08, 0.78], "small round leaves on long stalks, an upright crown", "Ginkgo Populus Lagunaria Cercis"],
  ["birch", [1.0, 1.02, 0.9], "small toothed leaves on fine hanging twigs", "Betula Ulmus Zelkova Celtis"],
  ["alder", [1.0, 1.0, 0.92], "round toothed leaves", "Alnus Tilia Corylus Carpinus"],
  ["oak", [0.95, 0.97, 0.88], "the same genus", "Quercus"],
  ["pine", [0.94, 1.0, 0.94], "a conifer", "Pinus Cupressus Cupressocyparis Juniperus Taxus Calocedrus Chamaecyparis Sequoia Sequoiadendron Metasequoia Cedrus Araucaria Thuja Picea Pseudotsuga Cryptomeria Casuarina Casurina"],
  ["palmfan", [1, 1, 1], "a fan palm", "Washingtonia Trachycarpus Chamaerops Brahea Livistona Palm"],
  ["palmfeather", [1, 1, 1], "a feather palm", "Phoenix Jubaea Butia Syagrus Arecastrum Archontophoenix Howea Dypsis Rhopalostylis Dicksonia Musa"],
  ["cabbage", [1, 1, 1], "sword leaves in tufts", "Cordyline Yucca Dracaena Aloe"],
];
//: Species drawn otherwise than their genus: [name as the survey has it, what changes].
const SPECIES = [
  [/^Prunus (cerasifera|blireiana)/i, { tint: [1.95, 0.62, 1.35], why: "the same genus, in its purple leaf" }],
  [/^Agonis flexuosa 'After Dark'/i, { tint: [1.5, 0.66, 1.0] }],
  [/^Pyrus calleryana/i, { slim: true }],
  [/^Magnolia grandiflora 'Little Gem'/i, { slim: true }],
  [/^Olea/i, { tint: [1.05, 1.06, 1.14] }],
  [/^Eucalyptus/i, { tint: [1.04, 1.04, 1.02] }],
  [/^Acacia/i, { tint: [0.95, 0.94, 0.84] }],
  [/^Acer palmatum/i, { tint: [1.2, 0.95, 0.72] }],
  [/^Ulmus/i, { tint: [1.0, 1.05, 0.88] }],
  [/^(Juniperus|Taxus|Thuja|Calocedrus|Chamaecyparis|Cupressus sempervirens)/i, { slim: true, tint: [0.85, 0.96, 0.9] }],
  [/^(Phoenix|Jubaea)/i, { only: /^date/ }],
  [/^(Butia|Syagrus|Arecastrum|Archontophoenix|Howea|Dypsis|Rhopalostylis|Dicksonia|Musa)/i, { only: /^queen/ }],
];
export const KIT_OF_GENUS = new Map(ROWS.flatMap(([kit, tint, why, list]) => list.split(" ").map((g) => [g, { kit, tint, why }])));
export const KITS = ROWS.map(([kit]) => kit);

//: The survey's two names: "Platanus x hispanica :: Sycamore, London Plane".
export function namesOf(tree) {
  const [science = "", common = ""] = String(tree.species || "").split("::").map((s) => s.trim());
  return { science, common };
}
//: A number from 0 to 1 that is the tree's own, whatever order the trees come in.
export function ownNumber(tree, salt = 0) {
  let h = 2166136261 ^ salt;
  for (const c of `${tree.id ?? ""}|${(+tree.p?.[0] || 0).toFixed(6)}|${(+tree.p?.[1] || 0).toFixed(6)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
//: The kits a tree of no known species is drawn from: a street tree's usual run.
const ANY = ["beech", "spindle", "loquat", "willow", "cherry", "maple"];

//: The kit closest to a tree: { kit, tint, why, slim, only }.
export function kitFor(tree) {
  const { science } = namesOf(tree), genus = science.split(/\s+/)[0];
  const known = KIT_OF_GENUS.get(genus);
  if (known) return Object.assign({ slim: tree.v === "columnar", only: null }, known, SPECIES.find(([name]) => name.test(science))?.[1]);
  if (tree.v === "palm") return { kit: "palmfan", tint: [1, 1, 1], why: "recorded as a palm", slim: false, only: null };
  if (tree.v === "conifer") return { kit: "pine", tint: [0.94, 1, 0.94], why: "recorded as a conifer", slim: false, only: null };
  return { kit: ANY[Math.floor(ownNumber(tree, 7) * ANY.length)], tint: [1, 1, 1], why: "species not recorded", slim: tree.v === "columnar", only: null };
}

//: A drawn tree stands UNIT_HEIGHT tall in its own units and is scaled from there (module 17
//: treeScale); with no measured height, by its trunk: these are that function's figures.
export const UNIT_HEIGHT = 1.1;
export const drawnHeight = (tree) => (tree.h > 0 ? Math.min(60, tree.h) : UNIT_HEIGHT * Math.max(2.2, Math.min(7.4, (tree.d || 12) * 0.34)));
//: A thin sidewalk: an opening two feet or less across, or a walk narrower than this (m).
export const THIN = { opening_m: 0.62, walk_m: 2.4 };
export function thinWalk(tree) {
  const plot = Array.isArray(tree.plot) ? Math.min(...tree.plot.filter((x) => x > 0)) : Infinity;
  return plot <= THIN.opening_m || (tree.walk_m > 0 && tree.walk_m < THIN.walk_m);
}
//: Forms whose own height is within this ratio of the nearest one's fit are all candidates, and a
//: tree takes one by its own number: neighbours of a kind are not all the same tree.
const NEAR_ENOUGH = Math.log(1.45);

//: The form a tree is drawn as: { form, scale (metres a metre of the form), why }.
//: ``forms``: trees.json's of the kit. ``clear(radius)``: whether a crown of that radius stands
//: clear of the houses there (module 18 asks its map of walls).
export function formFor(tree, forms, { slim = false, only = null, clear = null } = {}) {
  const h = drawnHeight(tree), all = Object.entries(forms).filter(([id]) => !only || only.test(id)).map(([id, f]) => {
    const scale = h / f.height_m;
    return { id, base: id.replace(/-(natural|slim)$/, ""), slim: /-slim$/.test(id), scale, width: f.width_m * scale, off: Math.abs(Math.log(scale)) };
  });
  const best = Math.min(...all.map((f) => f.off));
  const bases = [...new Set(all.filter((f) => f.off <= best + NEAR_ENOUGH / 2 && f.off <= Math.max(best, NEAR_ENOUGH)).map((f) => f.base))].sort();
  const base = bases[Math.floor(ownNumber(tree) * bases.length)];
  const natural = all.find((f) => f.base === base && !f.slim), thin = all.find((f) => f.base === base && f.slim);
  const pick = (f, why) => ({ form: f.id, scale: f.scale, width: f.width, why });
  if (!natural || !thin) return pick(natural || thin, "the one crown of its height");
  if (thinWalk(tree)) return pick(thin, "narrow sidewalk");
  if (slim) return pick(thin, "a narrow tree by nature");
  if (tree.crown_m > 0) return Math.abs(Math.log(tree.crown_m / thin.width)) < Math.abs(Math.log(tree.crown_m / natural.width)) ? pick(thin, "its measured crown") : pick(natural, "its measured crown");
  if (clear && !clear(natural.width / 2)) return pick(thin, "a house beside it");
  return pick(natural, "room for its crown");
}

//: What module 17 calls the tree's kind ("quixel:maple:a-slim"), or null without the kit.
export function kindFor(tree, set, place = {}) {
  const k = kitFor(tree), forms = set?.index?.kits?.[k.kit]?.forms;
  return forms ? `${PREFIX}${k.kit}:${formFor(tree, forms, { ...k, ...place }).form}` : null;
}
export function partsOf(kind) {
  const [, kit, form] = String(kind).split(":");
  return { kit, form };
}
//: The label a drawn tree keeps: the real species, and the Quixel tree it is drawn as.
export function labelOf(tree, kind, set) {
  const { kit, form } = partsOf(kind), K = set.index.kits[kit], { science, common } = namesOf(tree);
  return { id: tree.id ?? null, species: science || "not recorded", common, quixel: K.quixel, quixel_species: K.quixel_species, form, why: kitFor(tree).why,
    ...(K.leaves ? { leaves: K.leaves } : {}), ...(K.built ? { built: K.built } : {}), height_m: +drawnHeight(tree).toFixed(1), height_from: tree.h > 0 ? "measured" : "trunk" };
}
//: The colour its leaves are multiplied by: the species' tint, and a little of its own.
export function tintOf(tree) {
  const a = 0.9 + 0.2 * ownNumber(tree, 3), b = (ownNumber(tree, 5) - 0.5) * 0.12, [r, g, l] = kitFor(tree).tint;
  return [r * a * (1 + b), g * a, l * a * (1 - b)];
}

//: Which way a leaf card faces is its crown's (its corners' normals point out of the crown), seen
//: from either side: without this the back of a card is lit from behind, and a crown is half black.
//: A card seen along its own plane is not drawn: its picture is squeezed there to a long bright spike.
export const EDGE_ON = 0.2;   // the sine of the angle to its plane under which a card is left out
export function crownLit(THREE, material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  const chunk = `if (abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))) < ${EDGE_ON.toFixed(2)}) discard;
${THREE.ShaderChunk.normal_fragment_begin.replace(/normal\s*\*=\s*faceDirection;/, "")}`;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", chunk);
  };
  material.customProgramCacheKey = () => `${key}|crown-lit-2`;
  return material;
}

//: One build of the trees, shared by every part of the city drawn (as the leaf cards are).
const SETS = new Map();
//: ``open({ base, loader, floatCopy, small })``: { index, far(kind), near(kind), pictures(kit) }, or
//: null where ``base`` has no such build. ``loader``: a GLTFLoader with the Meshopt decoder.
//: ``small``: the pictures at half size (phones).
export function open(THREE, options) {
  const at = new URL(`${MEGASCANS_TREES}/`, options.base).href;
  if (!SETS.has(at)) SETS.set(at, load(THREE, at, options));
  return SETS.get(at);
}
async function load(THREE, at, { loader, floatCopy, small = false, fetcher = fetch }) {
  const answer = await fetcher(`${at}trees.json`);
  if (!answer.ok) return null;
  const index = await answer.json();
  const unit = (kit, form) => UNIT_HEIGHT / index.kits[kit].forms[form].height_m;
  //: A file's parts by name, in unit trees, made when first asked for and kept.
  const parts = (gltf) => {
    const meshes = new Map(), made = new Map();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => { if (o.isMesh) meshes.set(o.name, o); });
    return (name, scale) => {
      if (!made.has(name)) {
        const o = meshes.get(name);
        if (!o) return null;
        const g = floatCopy(THREE, o.geometry).applyMatrix4(o.matrixWorld).scale(scale, scale, scale);
        g.computeBoundingSphere(); g.computeBoundingBox();
        made.set(name, g); meshes.delete(name); o.geometry.dispose();
      }
      return made.get(name);
    };
  };
  const pair = (get, name, scale) => { const bark = get(`${name}__bark`, scale), leaves = get(`${name}__leaves`, scale); return bark && leaves ? { bark, leaves } : null; };
  const far = parts(await loader.loadAsync(`${at}far.glb`));
  const near = new Map(), pictures = new Map(), stats = { near: [], pictures: [] };
  return {
    at, index, stats,
    far(kind) { const { kit, form } = partsOf(kind); return pair(far, `${kit}__${form}`, unit(kit, form)); },
    //: The near drawing; null until its kit's file has come (asked for here), false if it cannot.
    near(kind) {
      const { kit, form } = partsOf(kind);
      if (!near.has(kit)) {
        near.set(kit, null);
        loader.loadAsync(`${at}${kit}.glb`).then((g) => { near.set(kit, parts(g)); stats.near.push(kit); },
          (error) => { near.set(kit, false); console.warn(`kerbside: the near ${kit} did not load`, error); });
      }
      const get = near.get(kit);
      return get ? pair(get, form, unit(kit, form)) : get;
    },
    //: A kit's four pictures. Blank until they come, then filled in where they are used.
    pictures(kit) {
      if (!pictures.has(kit)) {
        const got = {};
        for (const [slot, file, colour, wrap] of [["leaf", "leaf", true, false], ["leafNormal", "leaf-n", false, false], ["bark", "bark", true, true], ["barkNormal", "bark-n", false, true]]) {
          const blank = document.createElement("canvas"); blank.width = blank.height = 1;
          const t = got[slot] = new THREE.Texture(blank);
          t.flipY = false; t.anisotropy = slot === "leaf" ? 4 : 2; t.userData.shared = true; t.name = `quixel:${kit}:${slot}`;
          if (colour) t.colorSpace = THREE.SRGBColorSpace;
          if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.needsUpdate = true;
          fetcher(`${at}${kit}-${file}.webp`).then(async (r) => {
            if (!r.ok) throw Error(`HTTP ${r.status}`);
            const blob = await r.blob(), how = { premultiplyAlpha: "none", colorSpaceConversion: "none" };
            let image = await createImageBitmap(blob, how);
            if (small) { const half = Math.max(64, image.width / 2); image.close(); image = await createImageBitmap(blob, { ...how, resizeWidth: half, resizeHeight: half, resizeQuality: "high" }); }
            t.dispose(); t.image = image; t.needsUpdate = true; stats.pictures.push(`${kit}:${slot}`);
          }).catch((error) => console.warn(`kerbside: a picture of the ${kit} did not load`, error));
        }
        pictures.set(kit, got);
      }
      return pictures.get(kit);
    },
  };
}
