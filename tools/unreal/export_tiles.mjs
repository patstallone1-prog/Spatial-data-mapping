// Export the corridor the page builds as glTF tiles for Unreal.
//
// The page's own JavaScript builds every street, kerb, pavement, building, tree and post from
// the payload; nothing here re-implements that. The shipped page module is run in Node with
// the real three.js (npm, the same 0.160 the page loads) for geometry and a stub in place of
// the parts of the browser it cannot have -- the WebGL renderer, canvas textures, the DOM --
// then the scene is walked, every mesh baked into world space, cut into TILE_M tiles by
// triangle, merged per tile and material, and written as one .glb per tile with a manifest.
//
// Textures are exported: the page paints them into canvases at run time, and here the canvases
// are real (@napi-rs/canvas), so a wall's windows, a shop's sign, a fence's pickets and the
// pavement's picture are drawn as the browser draws them and go into the tile with their
// material (pictures, below). Each material also keeps its colour and its *surface name* (road,
// walk, kerb, building, ...), which is what Unreal's collision, physics and ground layers key on.
//
//   node tools/unreal/export_tiles.mjs [--tile 250] [--out build/unreal] [--only x,y]
//   node tools/unreal/export_tiles.mjs --water-only <export dir>   (adds water.json to an export)
//   node tools/unreal/export_tiles.mjs --city-ground "-9:-4;-6:-2" --out <scratch>
//        (the road, kerbs and stalls between those tiles, for the live city: server/live/ground)
//        (then kerbs_as_drawn.py over the same tiles' .glb files: corners built out over the road)
//
// Run from the repository root after the page has been built:
//   node tools/unreal/export_tiles.mjs                       the corridor
//   node tools/unreal/export_tiles.mjs --region sf-sunset    one built region

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { cellsOf } from "./cells.mjs";
import { LAWN, SOFT, lawnSods } from "./grass_sods.mjs";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as THREE_REAL from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader as RealGLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptSimplifier } from "meshoptimizer";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { createCanvas, loadImage, Image as CanvasImage, ImageData as CanvasImageData } from "@napi-rs/canvas";
import { triangleRange, usableTriangle, exactIndex, deduplicateFaces, alignAttributes } from "./geometry.mjs";
import { SurfaceStats, baseName, depthOrder, surfaceRoles, groundGrid, trianglesWhere, coveredAt, otherLevelAt, facesUp,
         bakedColours, GEOMETRY_SUFFIX, NON_WRITER_SHARE, GROUND_ARCHETYPES, FLUSH_ARCHETYPES, PAINT_ARCHETYPE } from "./ground_layers.mjs";
import { DEFAULT_GROUND, REASONS, packGround, sampleGround } from "../../server/live/ground.mjs";
import { strokesFrom, linesFrom } from "./street_lines.mjs";
import { spotFor, treeRecord, treeFacts, placeKey, heldAt, lanesFromWays, LAMP_LUMENS } from "./world_points.mjs";
import { shoreRuns, waterBodies } from "./water_outlines.mjs";
import { dryDeck, seabed } from "./seabed.mjs";
import { archetypeOf } from "./ground_layers.mjs";
import { closeSeams, seamAttributes } from "./pavement_seams.mjs";
import { pavePits } from "./pavement_pits.mjs";
import { writeGroundShapes } from "./ground_shapes.mjs";
import { liftCrown } from "./tree_crowns.mjs";
import { cutByFrames, CUT, gridOf, ownersOf, placeIn } from "./pavement_squares.mjs";
import { windowAudit, windowSources } from "./window_audit.mjs";
import { roomSolids } from "./room_solids.mjs";
import { createCatalogue } from "../../docs/object-catalogue.mjs";
import { cutDoorway, INNER_WAY, WALL, doorRow, doorState, frontLeaves, holdsYou, intoLeaf, splitLeaf, woodKey } from "./doors.mjs";
import { cutGround, housesToClear, squaresOver } from "./house_ground.mjs";
import { CITY_TILES, cutAtCityEdge, edgeHouses } from "./city_edge.mjs";
import { DOOR_CLEAR_M, GARAGE } from "../../docs/garage-openings.mjs";
import { checkDoors, openWays, settle } from "./check_doors.mjs";
import { loadRules } from "../../docs/city/core.mjs";
import { roomKit, shopRoom, tradeOf } from "./shop_rooms.mjs";
import { roomBudget } from "./room_budget.mjs";
import { sayWhere } from "./where.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
// (--name value or --name=value: the second was once passed over, and one tile asked for became
// the whole city, 35 GB of it, 2026-12-22.)
const args = process.argv.slice(2).flatMap((a) => (/^--[a-z-]+=/.test(a) ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a]));
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const TILE_M = Number(flag("--tile", 250));
const OUT = resolve(ROOT, flag("--out", "build/unreal"));
const ONLY = flag("--only", null);
// --rooms-only x:z;...: of the tiles written, those whose buildings get their rooms (all of them).
const ROOMS_AT = flag("--rooms-only", ONLY);
// --resume: the tiles an earlier run of the same export wrote (manifest.partial.json, kept after
// each tile) are kept, not built again -- a long export that ran out of memory carries on.
const RESUME = process.argv.includes("--resume");
// Which world to export. The corridor's page and payload sit in docs/; a region's sit in
// docs/regions/<name>/. Both are the same renderer reading the same shapes, so the exporter
// needs nothing but the directory they live in -- it was hard-wired to docs/ and so only the
// corridor could ever be exported, which is why seven of the eight built worlds had no tiles.
const REGION = flag("--region", null);
const GROUND_ONLY = process.argv.includes("--ground-only");
//: What --ground-only writes besides the catalogue's ground and paint, and what it only reads.
const GROUND_TOO = /^(waterworks:(storm_drain|sewer_lid)|fence:court)/, GROUND_READS = /^(building|house_shell|hero:|garage)/;
//: --until <minutes>: no tile is begun after that long, and at most --most-mb of them are written.
const UNTIL_MIN = Number(flag("--until", 1e9)), MOST_MB = Number(flag("--most-mb", 1e9));
const WORLD = REGION ? `docs/app-regions/${REGION}` : "docs";
const PAGE = process.env.KERBSIDE_PAGE || "app-model.html";
const GROUPS = ["streets", "mapped3d", "ground", "furniture"];

// ---- the browser the page expects, minus the drawing ------------------------------------
function stub(name = "stub") {
  const f = function () {};
  return new Proxy(f, {
    get(t, p) {
      if (p === Symbol.toPrimitive) return () => 0;
      if (p === Symbol.iterator) return function* () {};
      if (p === "then") return undefined;
      if (p === "length") return 0;
      return stub(String(p));
    },
    apply() { return stub(); }, construct() { return stub(); }, set() { return true; }, has() { return true; },
  });
}
class FakeCanvas {
  constructor() { this.width = 64; this.height = 64; this.style = {}; }
  getContext() { return stub("ctx"); }
  toDataURL() { return ""; }
  addEventListener() {}
  setPointerCapture() {}
  getBoundingClientRect() { return { width: 1280, height: 800, left: 0, top: 0 }; }
}
// ---- pictures: the page's canvases drawn for real ----------------------------------------
//: A canvas the page paints (a wall's windows, a shop's sign, a fence's pickets, the pavement):
//: a real one, with what a page's canvas also has. ``toBlob`` is how GLTFExporter takes its
//: picture for the tile.
function pictureCanvas(width = 300, height = 150) {
  const c = createCanvas(Math.max(1, width | 0), Math.max(1, height | 0));
  // (The library's canvas has a data() method; GLTFExporter takes anything with ``data`` for a
  // raw pixel array and copied nothing -- every picture came out black or white.)
  Object.defineProperty(c, "data", { value: undefined, writable: true });
  c.style = {};
  c.addEventListener = () => {}; c.removeEventListener = () => {};
  c.getBoundingClientRect = () => ({ width: c.width, height: c.height, left: 0, top: 0 });
  c.toBlob = (done, type = "image/png", quality = 0.86) => {
    const jpeg = type === "image/jpeg";
    done(new Blob([jpeg ? c.toBuffer("image/jpeg", Math.round(quality * 100)) : c.toBuffer("image/png")], { type: jpeg ? "image/jpeg" : "image/png" }));
  };
  return c;
}
//: The largest side a picture keeps in a tile (and a loaded file is shrunk to): a wall's picture
//: repeats across it.
const PICTURE_MAX_PX = Number(process.env.KERBSIDE_PICTURE_PX || 1024);
//: A picture the page drew itself keeps up to this: the street signs' atlas is 2048, and at half
//: that a street's name was a smear a few pixels high.
const DRAWN_MAX_PX = Math.max(PICTURE_MAX_PX, 2048);
//: A loaded picture no bigger than PICTURE_MAX_PX on its longer side: a canvas of it.
function shrunk(image, max = PICTURE_MAX_PX) {
  const scale = Math.min(1, max / Math.max(image.width || 1, image.height || 1));
  const c = pictureCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  c.getContext("2d").drawImage(image, 0, 0, c.width, c.height);
  return c;
}
//: Bytes of a picture the page asks for: a file under the world's directory (the page's own
//: URLs are relative to it) or the public store's (store/...), read through its cache.
async function pictureBytes(url) {
  const text = String(url);
  if (text.startsWith("data:")) return Buffer.from(text.slice(text.indexOf(",") + 1), "base64");
  const path = decodeURIComponent(new URL(text, "http://localhost/").pathname).replace(/^\/+/, "");
  if (path.startsWith("store/")) return storeFile(path.slice("store/".length));
  for (const base of [WORLD, "docs"]) {
    try { return readFileSync(resolve(ROOT, base, path)); } catch { /* the next */ }
  }
  return null;
}
//: Every picture the page asked for, so the scene is cut only once they are all in.
const pictureLoads = [];
const pictureStats = { loaded: 0, missing: 0 };
function loadPicture(url) {
  const p = pictureBytes(url).then((bytes) => (bytes ? loadImage(bytes) : null))
    .then((image) => { if (!image) { pictureStats.missing += 1; return null; } pictureStats.loaded += 1; return shrunk(image); })
    .catch(() => { pictureStats.missing += 1; return null; });
  pictureLoads.push(p);
  return p;
}
//: ``new Image()`` as the page uses it: a src set, an onload when it is in. Drawn by the page
//: onto its own canvases, so it is the canvas library's own image.
class PageImage extends CanvasImage {
  set src(value) {
    const p = pictureBytes(value).then((bytes) => {
      if (!bytes) { pictureStats.missing += 1; this.onerror?.(new Error("no picture")); return; }
      Reflect.set(CanvasImage.prototype, "src", bytes, this);
      pictureStats.loaded += 1;
    }).catch((e) => { pictureStats.missing += 1; this.onerror?.(e); });
    pictureLoads.push(p);
  }
  get src() { return ""; }
  addEventListener(kind, done) { if (kind === "load") this.onload = done; else if (kind === "error") this.onerror = done; }
  decode() { return Promise.resolve(); }
}
class NoRenderer {
  constructor() { this.domElement = new FakeCanvas(); this.info = { render: {} }; this.capabilities = { getMaxAnisotropy: () => 1 }; this.shadowMap = {}; this.properties = { get: () => ({}) }; }
  setPixelRatio() {} setSize() {} render() {} dispose() {} setClearColor() {} getContext() { return stub(); }
}
//: A picture not read: one pixel, so what reads its size (the nature runtime's terrain) still can.
const blankPicture = () => { const t = new THREE_REAL.Texture(); t.image = { width: 1, height: 1, data: new Uint8Array(4) }; return t; };
//: A model's own picture (a bench's wood, a sofa's fabric, a leaf), shrunk to MODEL_PICTURE_PX:
//: read whole, a district's furniture held gigabytes of image bytes.
const MODEL_PICTURE_PX = Number(process.env.KERBSIDE_MODEL_PICTURE_PX || 512);
function modelPictures(url) {
  return (parser) => {
    parser.loadTexture = async (index) => {
      const json = parser.json, def = json.textures[index];
      const source = def.source ?? def.extensions?.EXT_texture_webp?.source ?? def.extensions?.KHR_texture_basisu?.source;
      const image = json.images?.[source];
      if (!image) return blankPicture();
      try {
        let bytes;
        if (image.bufferView !== undefined) bytes = Buffer.from(await parser.getDependency("bufferView", image.bufferView));
        else if (String(image.uri).startsWith("data:")) bytes = Buffer.from(image.uri.slice(image.uri.indexOf(",") + 1), "base64");
        else bytes = await pictureBytes(new URL(image.uri, new URL(String(url), "http://localhost/")).href);
        if (!bytes) return blankPicture();
        const texture = new THREE_REAL.Texture(shrunk(await loadImage(bytes), MODEL_PICTURE_PX));
        texture.flipY = false;
        const sampler = json.samplers?.[def.sampler] || {};
        const WRAP = { 33071: THREE_REAL.ClampToEdgeWrapping, 33648: THREE_REAL.MirroredRepeatWrapping, 10497: THREE_REAL.RepeatWrapping };
        texture.wrapS = WRAP[sampler.wrapS] ?? THREE_REAL.RepeatWrapping;
        texture.wrapT = WRAP[sampler.wrapT] ?? THREE_REAL.RepeatWrapping;
        texture.needsUpdate = true;
        return texture;
      } catch { return blankPicture(); }
    };
    return { name: "kerbside_small_pictures" };
  };
}
//: (The street's models too, city/models/street and the owner's Spawn ones in city/models/spawn:
//: without them the tiles had the page's stand-in boxes where it draws a bench, a litter can, a
//: meter or a shelter, and nothing at all where it draws only a model -- hydrants, post boxes,
//: fountains, bollards, phone boxes, news racks, tree grates.)
const ROOM_MODEL = /\/(interior-assets|interiors|interior-lab|inferred-interiors|inferred-restaurants|nature|city\/models\/street|city\/models\/spawn|city\/models\/heroes|city\/models\/plants)\//;
//: A model read for real. (Its pictures read small (modelPictures); a WebP one is read by the same, as
//: three's own reader of it would refuse the whole model.)
const readModel = (url) => new RealGLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .register(modelPictures(url))
  .register(() => ({ name: "EXT_texture_webp" }))
  .loadAsync(String(url));
class NoTexture extends THREE_REAL.Texture { constructor() { super(); this.image = null; } }
const THREE = {
  ...THREE_REAL,
  WebGLRenderer: NoRenderer,
  PMREMGenerator: class { fromScene() { return { texture: new NoTexture() }; } fromEquirectangular() { return { texture: new NoTexture() }; } dispose() {} },
  // The page's painted pictures, and the files it loads (photographed fronts, ads), drawn and
  // read for real: they go into the tiles (pictures).
  TextureLoader: class {
    setCrossOrigin() { return this; } setPath() { return this; }
    load(url, done) {
      const texture = new THREE_REAL.Texture();
      loadPicture(url).then((image) => { if (!image) return; texture.image = image; texture.needsUpdate = true; done?.(texture); });
      return texture;
    }
    loadAsync(url) { return new Promise((ok) => this.load(url, ok)); }
  },
  ImageLoader: class {
    setCrossOrigin() { return this; } setPath() { return this; }
    load(url, done, progress, fail) { loadPicture(url).then((image) => (image ? done?.(image) : fail?.(new Error("no picture")))); return null; }
    loadAsync(url) { return loadPicture(url); }
  },
  //: The rooms' furniture (the interior library and the store's dressed rooms) and the street
  //: trees' models (nature/) are loaded for real: the export carries the rooms and trees the site
  //: shows. Every other model (cars, people, avatars) never
  //: arrives, as before -- nothing that moves belongs in a tile.
  GLTFLoader: class {
    setCrossOrigin() { return this; } setPath() { return this; } setMeshoptDecoder() { return this; } setDRACOLoader() { return this; }
    load(url, done, progress, fail) { this.loadAsync(url).then(done, fail || (() => {})); }
    loadAsync(url) {
      if (!ROOM_MODEL.test(String(url))) return new Promise(() => {});
      return readModel(url);
    }
  },
};
globalThis.__THREE = THREE;
// (The meshopt decoder is the real one: the street trees' models are compressed with it, and
// without it every imported tree fell back to the code-built stand-in.)
globalThis.__kerbsideRemote = new Proxy({}, { get: (t, p) => (p === "MeshoptDecoder" ? MeshoptDecoder : stub(String(p))) });
globalThis.document = {
  getElementById: () => stub("element"), querySelector: () => null, querySelectorAll: () => [],
  createElement: (tag) => (tag === "canvas" ? pictureCanvas() : tag === "img" ? new PageImage() : stub("element")),
  body: stub(), head: stub(), documentElement: stub(), addEventListener() {}, hidden: false, visibilityState: "visible",
};
globalThis.window = globalThis;
globalThis.devicePixelRatio = 1; globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
globalThis.location = { search: "", hash: "", href: "http://localhost/" };
// (Three's GLTFLoader reads a model's images through self.URL, as a browser's window is self.)
globalThis.self ??= globalThis;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", hardwareConcurrency: 4 }, configurable: true });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.requestAnimationFrame = () => 0; globalThis.cancelAnimationFrame = () => {};
// Nothing is drawn here: no timer is to stand in for the frames withheld above (requestFrame).
globalThis.__kerbsideNoFrames = true;
// --street-grades: the streets shaped as streets are, the squares along their own kerbs, houses on foundations (docs/199). Off unless
// asked for, and said in the manifest: a square with it and one without do not meet at their line.
const STREET_GRADES = process.argv.includes("--street-grades");
if (STREET_GRADES) globalThis.__kerbsideStreetGrades = true;
// --old-corners: the ground as it was before the kerb corners were laid as one outline (docs/184), to count against.
const OLD_CORNERS = process.argv.includes("--old-corners");
if (OLD_CORNERS) globalThis.__kerbsideStreetCorners = false;
// --street-roads <file>: the page's own roads as the corners are planned from, written, and nothing else (eleven minutes in):
// the flat test ground's roads.json, true all over the city (tools/dev/trial_roads.mjs --page <file>).
if (flag("--street-roads", null)) globalThis.__kerbsideStreetRoads = (got) => { writeFileSync(resolve(ROOT, flag("--street-roads")), JSON.stringify(got)); console.log(`street roads: ${got.roads.length} roads, ${got.nodes.length} nodes, ${got.bulbs.length} kerb extensions`); process.exit(0); };
// --street-plans <file>: every junction's corners worked out and written, and nothing else (tools/build_street_plans.mjs).
if (flag("--street-plans", null)) { const rows = []; globalThis.__kerbsideStreetPlans = (at, row) => { if (at) { rows.push(row); if (rows.length % 200 === 0) console.log(`${rows.length} junctions`); return; } writeFileSync(resolve(ROOT, flag("--street-plans")), JSON.stringify(rows)); console.log(`street plans: ${rows.length} junctions, ${rows.reduce((n, r) => n + r.plans.length, 0)} pieces`); process.exit(0); }; }
// The kerb corners and the strips to the lots (module 19) only for the tiles asked for and 60 m about them: made for every
// junction of the region they took half an hour and more memory than there was (2026-12-26).
if (ONLY) {
  const wanted = ONLY.split(";").map((t) => t.split(/[:,]/).map(Number));
  if (!flag("--street-plans", null)) globalThis.__kerbsideStreetCornersAt = (x, z) => wanted.some(([i, j]) => x > i * TILE_M - 60 && x < (i + 1) * TILE_M + 60 && z > j * TILE_M - 60 && z < (j + 1) * TILE_M + 60);
}
//: The owner's Spawn furniture in its far form (docs/inferred-interiors/home-kit-swap.mjs): the
//: near beds are 2 MB each, and a tile's houses of them took the heap past 8 GB (2026-12-21).
globalThis.__kerbsideRoomFarModels = true;
//: The page's Megascans trees (docs/189-megascans-trees.md) are pictures only a browser decodes. Unreal has
//: Quixel's own (quixel_trees.py): each tree goes out with what its form is chosen by, as the page chooses it.
globalThis.__kerbsideMegascansTrees = false;
const TREE_PLAN = new Map();
globalThis.__kerbsideTreePlan = (trees, at, clear) => {
  for (const tree of trees) { const [x, z] = at(tree); TREE_PLAN.set(placeKey(x, z), treeFacts(tree, clear && ((r) => clear(x, z, r)))); }
  console.log(`trees as the survey has them: ${TREE_PLAN.size}`);
};
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.Image = PageImage;
globalThis.ImageData = CanvasImageData;
globalThis.OffscreenCanvas = class { constructor(w, h) { return pictureCanvas(w, h); } };
globalThis.ResizeObserver = class { observe() {} };
// GLTFExporter reads its own Blob back through a FileReader; Node has Blob but no reader.
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((buffer) => { this.result = buffer; this.onloadend && this.onloadend(); }); }
  readAsDataURL(blob) { blob.arrayBuffer().then((buffer) => { this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString("base64")}`; this.onloadend && this.onloadend(); }); }
};
// A promise the page drops (a room that will not build, a model that will not load) is logged,
// as the browser logs it, and the export goes on.
let unhandled = 0;
process.on("unhandledRejection", (e) => { unhandled += 1; if (unhandled <= 5) console.warn("unhandled in the page:", String(e?.stack || e).split("\n").slice(0, 3).join(" | ")); });
globalThis.__kerbsideImport = (url) => {
  const path = decodeURIComponent(new URL(String(url), "http://localhost/").pathname).replace(/^\/+/, "");
  return import(pathToFileURL(resolve(ROOT, "docs", path)).href);
};
//: The public store the site serves at /store/ (vercel.json's rewrite): the page reads the dressed
//: interiors of every Marina home and shop from it (module 23, STORE_INTERIOR_RUNS), and the
//: export must hold the rooms the site shows. Read through, kept under build/store-cache.
const STORE_ORIGIN = process.env.KERBSIDE_STORE_ORIGIN
  || (() => { try { return JSON.parse(readFileSync(resolve(ROOT, "docs/asset-map/index.json"), "utf8")).origin; } catch { return null; } })();
const STORE_CACHE = resolve(ROOT, "build/store-cache");
const realFetch = globalThis.fetch;
const storeStats = { read: 0, cached: 0, missing: 0 };
async function storeFile(key) {
  const local = resolve(STORE_CACHE, key.replace(/\.\.+/g, "_"));
  try { const bytes = readFileSync(local); storeStats.cached += 1; return bytes; } catch { /* not yet */ }
  if (!STORE_ORIGIN || process.argv.includes("--no-store")) return null;
  const r = await realFetch(`${STORE_ORIGIN.replace(/\/+$/, "")}/${key}`).catch(() => null);
  if (!r?.ok) { storeStats.missing += 1; return null; }
  const bytes = Buffer.from(await r.arrayBuffer());
  mkdirSync(dirname(local), { recursive: true }); writeFileSync(local, bytes);
  storeStats.read += 1;
  return bytes;
}
const answer = (bytes) => ({ ok: true, status: 200, json: async () => JSON.parse(bytes.toString("utf8")),
  arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  text: async () => bytes.toString("utf8"), blob: async () => new Blob([bytes]) });
globalThis.fetch = async (url) => {
  // A path the page asks for as "/x.json", "x.json?v=1" or a URL object is a file of its world.
  const name = decodeURIComponent(new URL(String(url?.url ?? url), "http://localhost/").pathname).replace(/^\/+/, "");
  if (name.startsWith("store/")) {
    const bytes = await storeFile(name.slice("store/".length));
    return bytes ? answer(bytes) : { ok: false, status: 404, json: async () => null, arrayBuffer: async () => null };
  }
  try {
    let bytes;
    // (A region's world need not hold the shops' models: they are every world's.)
    try { bytes = readFileSync(resolve(ROOT, WORLD, name)); } catch (e) { if (!/^(interior-assets|city\/models)\//.test(name)) throw e; bytes = readFileSync(resolve(ROOT, "docs", name)); }
    return { ok: true, status: 200, json: async () => JSON.parse(bytes.toString("utf8")),
             arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
             text: async () => bytes.toString("utf8") };
  } catch (e) { return { ok: false, status: 404, json: async () => { throw e; }, arrayBuffer: async () => null }; }
};

//: Which plants sway in Unreal: trees (trunks and leaves) and shrubs. Litter and deadwood lie.
function plantMotion(surface) {
  const s = String(surface);
  if (s.startsWith("tree:") || s.startsWith("foliage:")) return "tree";
  if (s.startsWith("understorey:")) return "shrub";
  return null;
}
const material_of = (o) => (Array.isArray(o.material) ? o.material[0] : o.material);

// ---- the page, as a module ---------------------------------------------------------------
//: The page this export is of, as it was when it was read: a page built again while the tiles are
//: being written (an hour and more) is another page, and the manifest once named that one.
let PAGE_SHA = null;
function pageModule() {
  PAGE_SHA = createHash("sha256").update(readFileSync(resolve(ROOT, WORLD, PAGE))).digest("hex");
  const html = readFileSync(resolve(ROOT, WORLD, PAGE), "utf8");
  const start = html.indexOf('<script type="module">') + '<script type="module">'.length;
  let js = html.slice(start, html.indexOf("</script>", start));
  // Imports are hoisted in the browser, so the page may use GLTFLoader above its import line
  // (after a top-level await): the stand-ins go first, not where the imports stood.
  js = js.replace(/^import \* as THREE from "[^"]+";/m, "");
  js = js.replace(/^import \{ GLTFLoader \} from "[^"]+";/m, "");
  js = "const THREE = globalThis.__THREE;\nconst GLTFLoader = globalThis.__THREE.GLTFLoader;\n" + js;
  // Anything else the page imports from the web (the meshopt decoder) is a stand-in: Node's
  // loader takes files only, and nothing here decodes a compressed asset.
  js = js.replace(/^import \{([^}]+)\} from "https?:\/\/[^"]+";/gm, "const {$1} = globalThis.__kerbsideRemote;");
  // The page loads its shared modules (streaming, nature, grass, foliage) by dynamic import from
  // its own site; Node's loader takes files only, so each is read from docs/ where it is built.
  // (And any other module it imports by URL -- the rooms' empty-shell and adapter modules.)
  js = js.replace(/(?<![\w.$])import\((?!["'])/g, "globalThis.__kerbsideImport(");
  // (The page's own tests of its ground, for --city-ground: it hands them to a region's page only.)
  js += `
// (Whether a layer that loads by itself is in, or given up on: settleFurniture.)
globalThis.__kerbsideLayerIn = (layer) => lazyLayersSettled.has(layer);
// (How far the shaped streets moved a house's floor, --street-grades: floors written down before them move with it.)
globalThis.__kerbsideFloorMoved = (e) => {
  if (typeof STREET_GRADES === "undefined" || !STREET_GRADES) return 0;
  const was = e.floorY, grades = STREET_GRADES, read = () => { delete e.floorY; return entryFloorY(e); }, now = read();
  const fronts = HOUSE_FRONTS.get(e.way) || [], kept = fronts.map((p) => p[2]);   // (read again by module 01 where the walk now comes to them)
  let then = now; try { STREET_GRADES = null; for (const p of fronts) p[2] = terrainHeightAt(p[0], p[1]); then = read(); } finally { STREET_GRADES = grades; fronts.forEach((p, i) => { p[2] = kept[i]; }); if (was === undefined) delete e.floorY; else e.floorY = was; }
  return Number.isFinite(now - then) ? now - then : 0;
};
globalThis.__kerbsideCityGround = {
  onRoad: (x, z) => insideCarriageway(x, z, 0),
  kerbAt: (x, z, reach) => nearestKerbAt(x, z, reach),
  parking: (x, z, ax, az) => (typeof kerbParking === "function" ? kerbParking(x, z, ax, az, 0, null) : null),
  stalls: () => (typeof cityParkingStalls === "function" ? cityParkingStalls() : []),
  // (What module 30's ctx.drawnNav hands the page's own city, in this page's own frame, and how wide
  // each street is drawn: view.mjs buildDistrict.)
  drawn: () => {
    const H = window.kerbsideIslandHooks(), ways = [], streets = [];
    for (const way of DATA.ways || []) {
      if (way.kind !== "street" || way.tunnel_kind === "underground" || !Array.isArray(way.points) || way.points.length < 2) continue;
      let halves = null; try { halves = drawnHalvesOf(way); } catch { halves = null; }
      streets.push({ id: way.osm_id ?? null, lanes: way.lanes_fit || way.lanes || 2, parking_sides: way.parking_sides ?? null, lane_blocks: way._laneBlocks || null,
        halves: Array.isArray(halves) && halves.length === way.points.length && halves.every((v) => v > 0) ? halves : null });
      let profile = null; try { profile = laneMarkingProfile(way, renderedRoadWidth(way)); } catch { profile = null; }
      if (profile && profile.road > 0) ways.push({ id: way.osm_id ?? null, pts: way.points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; }), profile: { ...profile }, oneway: H.onewaySign(way) });
    }
    const bars = (H.legends || []).filter((c) => c.kind === "bar" && Array.isArray(c.corners) && c.corners.length === 4).map(({ corners: [p0, p1, p2, p3] }) => {
      const ax = (p0[0] + p3[0]) / 2, az = (p0[1] + p3[1]) / 2, bx = (p1[0] + p2[0]) / 2, bz = (p1[1] + p2[1]) / 2;
      return { x: (ax + bx) / 2, z: (az + bz) / 2, ax, az, bx, bz };
    });
    return { ways, streets, bars, lines: H.paintedLines.map((r) => ({ kind: r.key, xz: r.xz })),
      bikeBands: H.bikeBands.map((b) => ({ x: b.x, z: b.z, ux: b.ux, uz: b.uz, along: b.along, across: b.across })),
      crossings: H.crossings.map((p) => ({ x: p.x, z: p.z, ux: Math.cos(p.bearing), uz: Math.sin(p.bearing), length: p.length, width: p.width || 3.7 })),
      islands: [...H.laid, ...(typeof CENTRE_PARKING_STRIPS !== "undefined" ? [...CENTRE_PARKING_STRIPS.values()].flatMap((c) => c.bands) : [])],
      walkAt: (x, z) => pavementTopAt(x, z) !== undefined, junctionAt: (x, z) => Boolean(H.insideJunctionBox(x, z) || H.insideIntersection(x, z)) };
  },
  // (Every street corner, for --ground-shapes: the two legs that meet at it, the kerb as drawn along
  // each from where their kerb lines meet, and what stands there.)
  corners: () => {
    const r2 = (v) => Math.round(v * 1000) / 1000, out = [], done = new Set();
    for (const leg of cornerLegs) for (const side of [1, -1]) {
      if (leg.way._junctionInternal) continue;
      const B = cornerNeighbourAny(leg, side), pair = B && [leg.id + ":" + side, B.id + ":" + -side].sort().join("|");
      if (!B || done.has(pair)) continue;
      done.add(pair);
      const frame = cornerFrame(leg, B, side); if (!frame) continue;
      const inA = legInner(leg, side), inB = legInner(B, -side), [tK, uK] = frame.meet(inA, inB);
      if (!(Math.abs(tK) < 60 && Math.abs(uK) < 60)) continue;
      const line = (at, inner, l) => { const list = []; for (let d = 0; d <= 16; d += 0.5) { const [x, y] = at(d, inner), k = nearestKerbAt(x, -y, 2.5, l.dx, -l.dy); list.push(k ? [r2(k.x), r2(k.z), r2(k.nx), r2(k.nz)] : null); } return list; };
      const [kx, ky] = frame.alongA(tK, inA), leaf = (l, s, inner, t) => ({ id: l.id, name: l.way.name || null, cls: l.way.highway || l.way.cls || null, dx: r2(l.dx), dz: r2(-l.dy), inner: r2(inner), walk: r2(l.walk), length: r2(l.length), at: r2(t),
        laid: (() => { const p = pavementCornerLaid.get(l.id + ":" + s); return p ? { cut: r2(p.cut || 0), width: r2(p.width || 0) } : null; })() });
      out.push({ x: r2(kx), z: r2(-ky), turn: r2(Math.acos(Math.max(-1, Math.min(1, leg.dx * B.dx + leg.dy * B.dy))) * 180 / Math.PI), side, a: leaf(leg, side, inA, tK), b: leaf(B, -side, inB, uK),
        kerbA: line((d, i) => frame.alongA(tK + d, i), inA, leg), kerbB: line((d, i) => frame.alongB(uK + d, i), inB, B),
        square: pavementCornerPieces.has(leg.id + ":" + side), island: typeof surveyedIslandAt === "function" && Boolean(surveyedIslandAt(kx, -ky)), road: insideStreetCarriageway(kx, -ky, 0.3) });
    }
    const ring = (l) => l.map((p) => p.map(r2)), crossings = window.kerbsideIslandHooks().crossings;
    return { schema: "kerbside.corners/1", corners: out, ramps: KERB_RULES.ramps.map((r) => ({ shape: ring(r.shape), level: ring(r.level), kerb: r.kerb.map(r2), out: r.out.map(r2), pads: r.pads.length, corner: Boolean(r.corner) })),
      pads: tactilePadFrames.map((p) => ({ corners: ring(p.corners), island: Boolean(p.island) })), drops: KERB_RULES.drops.map((d) => [d.x, d.z, d.ox, d.oz, d.half, d.depth].map(r2)),
      crossings: crossings.map((p) => ({ x: r2(p.x), z: r2(p.z), bearing: r2(p.bearing), length: r2(p.length), width: r2(p.width || 3.7) })),
      drains: (window.kerbsideDrainsNear?.(0, 0, 1e5) || []).filter((d) => d.kind === "drain").map((d) => ({ id: d.id, x: r2(d.x), z: r2(d.z), form: d.form, from: d.from?.map(r2) ?? null, kerb: d.kerb?.map(r2) ?? null })),
      laid: ((p) => (p ? { laid: p.laid, junctions: p.junctions, refused: p.refused, at: p.at, ms: p.ms, triangles: p.triangles, error: p.error,
        plans: p.plans.map((q) => ({ K: q.K.map(r2), radius: r2(q.radius), length: r2(q.length), turns: q.turns.map((t) => [t.x, t.z, t.r].map(r2)), path: q.path.map((w) => w.p.map(r2)) })) } : null))(window.kerbsideStreetCorners?.()),
      waterworks: window.kerbsideWaterworks?.() ?? null };
  },
};
`;
  mkdirSync(OUT, { recursive: true });
  const path = resolve(OUT, "page.mjs");
  writeFileSync(path, js);
  return path;
}

//: Shells and rooms for the buildings whose middle is in the tiles asked for (all, without --only):
//: the page's own buildHomeShell and buildInterior (generated plans, fitted plans, plain rooms; a
//: shop keeps its shell, as on the street), waited for until every generated layout has arrived.
//: The floors of the houses with rooms as last exported whole (house-floors.json), by tile, with the page's records.
//: --floors-here (with --ground-only): the floors of the squares asked for, where house-floors.json has none: their
//: rooms laid out as a whole export lays them, each floor read, and all of it taken down again, nothing of it drawn.
//: (With --street-grades always: those written down are of the ground before.)
//: Written beside the tiles as doors/tile_<ix>_<iz>.json, which house_floors.py reads.
const FLOORS_HERE = {};
async function floorsHere(k, tiles) {
  const R = globalThis.kerbsideRoomBuild, plan = await buildShells(k, tiles);
  if (!plan.byTile) throw new Error(`no floors: ${plan.stats.skipped}`);
  await roomsByTile(R, plan, () => {});
  mkdirSync(resolve(OUT, "doors"), { recursive: true });
  for (const [tile, list] of plan.byTile) {
    const rooms = {};
    for (const e of list) {
      const id = String(e.way.osm_id), F = e.exportRooms;
      if (Number.isFinite(F?.floor)) { FLOORS_HERE[id] = +Number(F.floor).toFixed(3); rooms[id] = { floor: FLOORS_HERE[id], lights: F.lights || [] }; }
      delete e.exportRooms;
      // (The house's own block back: the ground under a house is known by it, and no pit is paved there.)
      if (e.homeShell) R.removeHomeShell(e);
    }
    writeFileSync(resolve(OUT, "doors", `tile_${tile.replace(":", "_")}.json`), JSON.stringify({ schema: "kerbside.doors/1", units: "glTF metres: x east, z south, y up", leaves: {}, rooms, doors: [] }));
    console.log(`floors here ${tile}: ${Object.keys(rooms).length} of ${list.length} buildings`);
  }
  if (!Object.keys(FLOORS_HERE).length) throw new Error("no floor was found in the squares asked for");
}
function floorsByTile(k) {
  const floors = { ...JSON.parse(readFileSync(new URL("./house-floors.json", import.meta.url), "utf8")).floors, ...FLOORS_HERE }, byTile = new Map();
  let found = 0;
  for (const e of k.footprintById.values()) {
    const floor = floors[String(e.way.osm_id)];
    if (floor === undefined) continue;
    found += 1; const moved = STREET_GRADES && FLOORS_HERE[String(e.way.osm_id)] === undefined ? globalThis.__kerbsideFloorMoved(e) : 0;
    for (const key of squaresOver(e, TILE_M)) { if (!byTile.has(key)) byTile.set(key, []); byTile.get(key).push({ e, floor: floor + moved }); }
  }
  if (STREET_GRADES) { const by = [...byTile.values()].flat().map(({ e }) => globalThis.__kerbsideFloorMoved(e)).sort((a, b) => a - b), at = (f) => by[Math.floor((by.length - 1) * f)]?.toFixed(3); console.log(`house floors moved with the streets: least ${at(0)}, 5 of a hundred ${at(0.05)}, middle ${at(0.5)}, 95 ${at(0.95)}, most ${at(1)} m`); }
  console.log(`house floors: ${found} of ${Object.keys(floors).length} houses found`);
  if (!found && GROUND_ONLY) throw new Error("no house's floor is known: the ground would run through every room");
  return byTile;
}
async function buildShells(k, only) {
  const R = globalThis.kerbsideRoomBuild;
  if (!R) return { stats: { skipped: "this page has no room builder" } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 600 && !R.ready(); i += 1) await sleep(500);
  if (!R.ready()) return { stats: { skipped: "the interiors never loaded" } };
  // (The store's dressed interiors are listed a moment after the page's own: let them land.)
  for (let i = 0, last = -1; i < 60; i += 1) {
    const n = [...k.footprintById.values()].filter((e) => e.generatedInteriorRef).length;
    if (n === last && i >= 6) break;
    last = n; await sleep(1000);
  }
  const key = (x, z) => `${Math.floor(x / TILE_M)}:${Math.floor(z / TILE_M)}`;
  const byTile = new Map();
  for (const e of k.footprintById.values()) {
    const t = key((e.minX + e.maxX) / 2, (e.minZ + e.maxZ) / 2);
    if (only && !only.has(t)) continue;
    if (!byTile.has(t)) byTile.set(t, []);
    byTile.get(t).push(e);
  }
  // rooms: a laid-out interior (generated: the engine's or the store's dressed one; fitted: the
  // page's own plan); plain: a shell's own floor and ceiling, what a house shows without one;
  // no_door: a Marina home left empty because no entrance is mapped (the page cannot lay out its
  // empty shell without one -- in the browser too).
  const stats = { buildings: 0, homes: 0, shells: 0, shops: 0, shops_with_rooms: 0, homes_with_rooms: 0, rooms: 0, generated: 0,
                  fitted: 0, plain: 0, no_door: 0, failed: 0, still_pending: 0, with_ref: 0, pieces_left_out: 0, backdrops_kept: 0, backdrops_left_out: 0, room_triangles: ROOM_TRIANGLES, seconds: 0 };
  // Every door drawn first (the page draws only those near the walker): a house's shell cuts
  // the opening only for a door that is drawn, and the door, its stoop and its stair are the
  // house's front (module 24, kerbsideDoors).
  // (Before that, each door where it stays: moved once it hangs, its opening was left behind, a bath in front of it.)
  for (const list of byTile.values()) for (const e of list) if (R.isHome(e)) stats.doors_settled = (stats.doors_settled || 0) + (R.settleDoors?.(e) || 0);
  stats.doors_drawn = globalThis.kerbsideDoors?.showAll((x, z) => !only || only.has(key(x, z))) ?? 0;
  const t0 = performance.now();
  for (const list of byTile.values()) for (const e of list) {
    stats.buildings += 1;
    if (e.generatedInteriorRef) stats.with_ref += 1;
    // A shop's stand-in room is held out of the street's cut: roomsByTile cuts it back in only for
    // a shop whose real room is not laid out (the page hides it where the room is shown).
    const back = R.shopBackdrop?.(e);
    if (back) { back.userData.exportSkip = true; e.exportBackdrop = back; }
    try { if (R.isHome(e)) { stats.homes += 1; R.buildHomeShell(e); if (e.homeShell) stats.shells += 1; } }
    catch (error) { stats.failed += 1; if (stats.failed < 3) console.warn("shell failed", e.way?.osm_id, String(error?.stack || error).split("\n").slice(0, 4).join(" | ")); }
  }
  stats.seconds = Math.round((performance.now() - t0) / 1000);
  // (Not for the downloaded world, which hangs none: they stay in its tiles, as its lane lines do.)
  const hung = process.env.KERBSIDE_DOORS !== "0" && process.env.KERBSIDE_STREET_SPLINES !== "0";
  if (hung) for (const list of byTile.values()) for (const e of list) e.doorsHung = true;
  return { stats, byTile, doors: hung ? takeDoors(k, byTile) : new Map() };
}

//: A mesh's triangles as two geometries on the same vertices: those of ``ranges`` (a leaf's), and
//: the rest.
function partGeometry(geometry, ranges) {
  const n = geometry.getAttribute("position").count, corners = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: n }, (_, i) => i);
  const split = splitLeaf(ranges, corners), pick = (starts) => {
    const g = new THREE_REAL.BufferGeometry();
    for (const [name, a] of Object.entries(geometry.attributes)) g.setAttribute(name, a);
    g.setIndex(starts.flatMap((t) => [corners[t], corners[t + 1], corners[t + 2]]));
    g.userData = { ...geometry.userData };
    return g;
  };
  return { leaf: pick(split.leaf), rest: pick(split.rest) };
}

//: Every door of the buildings asked for (doors.mjs), its leaves taken out of what is cut into the
//: tiles: a made door's own mesh, or the parts of a designed shop front that are its drawn door
//: (docs/storefront-renderer.mjs doorLeaves), and an entry's gate. Its casing, its steps and its
//: recess stay the house's. Returns building -> [{door, kind, leaves: [{key, at, u, w, meshes}]}].
function takeDoors(k, byTile) {
  const fronts = [], at = new THREE_REAL.Vector3(), all = new Map();
  k.scene.traverse((o) => {
    if (!o.userData?.doorLeaves?.length) return;
    o.updateWorldMatrix(true, false); at.setFromMatrixPosition(o.matrixWorld);
    fronts.push({ x: at.x, y: at.y, z: at.z, leaves: o.userData.doorLeaves });
  });
  const taken = new Set(), out = (o) => { o.userData.exportSkip = true; return o; };
  for (const list of byTile.values()) for (const e of list) {
    const id = String(e.way.osm_id), file = id.replace(/[^A-Za-z0-9]/g, "_"), rows = [], commercial = globalThis.kerbsideRoomBuild.commercial(e);
    for (const [i, d] of (e.doors || []).entries()) {
      if (!d.mesh || !d.leaf) continue;
      const u = [d.ux, d.uz], hung = d.mesh.position;
      let leaves = [];
      if (d.leaf.visible) {
        const key = woodKey(d.leaf.userData) || `door_${file}_${i}`;
        leaves = [{ key, at: [hung.x, hung.y, hung.z], u, w: d.width, scale: d.width, meshes: [out(d.leaf)] }];
      } else {
        leaves = frontLeaves(d, fronts).filter((l) => !taken.has(l.leaf)).map(({ leaf, at: hinge }, j) => {
          taken.add(leaf);
          return { key: `front_${file}_${i}_${j}`, at: hinge, u: leaf.along, w: leaf.w, scale: 1, sliding: leaf.sliding, meshes: leaf.parts.map(([mesh, from, n]) => {
            const parts = partGeometry(mesh.geometry, [[from, n]]);
            // (What is left of the front keeps its vertices, so the next leaf's places in it hold.)
            mesh.geometry = parts.rest;
            const piece = new THREE_REAL.Mesh(parts.leaf, mesh.material);
            piece.matrix.copy(mesh.matrixWorld); piece.matrixWorld.copy(mesh.matrixWorld); piece.matrixAutoUpdate = false;
            piece.userData = { surface: mesh.userData.surface || "inferred_storefront" };
            return piece;
          }) };
        });
      }
      if (leaves.length) rows.push({ door: d, kind: commercial ? "shop" : "home", leaves });
      if (d.gate?.hinge) rows.push({ door: d, kind: "gate", leaves: [{ key: `gate_${file}_${i}`, at: d.gate.hinge.position.toArray(), u, w: d.gate.width, scale: 1, meshes: meshesOf(out(d.gate.hinge)) }] });
    }
    if (rows.length) all.set(id, rows);
  }
  return all;
}
const meshesOf = (o) => { const list = []; o.updateWorldMatrix(true, true); o.traverse((m) => { if (m.isMesh) list.push(m); }); return list; };

//: A building's rooms are seen through its windows: its floors, walls and largest furniture, up to
//: ROOM_TRIANGLES (a district's every scanned basket and mug would be most of a tile, and of the
//: app's download). The smallest pieces are left out first: room_budget.mjs. A shop has no such limit.
//: Whether a piece of a building's rooms is one a walker stands on or is stopped by (doors.mjs).
function holdsUp(o, root) {
  let name = null;
  for (let p = o; p && p !== root.parent; p = p.parent) {
    const s = p.userData?.surface;
    if (s && !holdsYou(s)) return false;
    name ||= s;
  }
  const m = material_of(o);
  return !m?.transparent && !(m?.alphaTest > 0) && holdsYou(name || "interior", m?.emissiveIntensity > 0 && m?.emissive?.getHex?.() > 0);
}
//: What stands in a building's rooms as boxes (room_solids.mjs), from what is really exported of it: its rooms' ``group`` and
//: its shell's walls. ``hung``: its doors. The catalogue says what is furniture one is stopped by, as on the page.
let STOPS = null, CASING = null;
//: Whether a cut wall gets a casing: one that stands at least this far in from the street door (m).
const TRIM_FROM_M = 0.7, trimmed = (way, door) => (way.at[0] - door.cx) * door.nx + (way.at[2] - door.cz) * door.nz >= TRIM_FROM_M;
//: The casing of a doorway cut through a room's wall: two jambs and a head, over both faces of the wall.
function casingOf({ at, into, width, height, deep }) {
  const g = new THREE_REAL.Group(), t = INNER_WAY.casing, d = deep + 0.04; CASING ||= new THREE_REAL.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.7 });
  g.userData.surface = "room_structure"; g.position.set(...at); g.rotation.y = Math.atan2(into[0], into[1]);
  for (const [w, h, x, y] of [[t, height + t, -(width + t) / 2, (height + t) / 2], [t, height + t, (width + t) / 2, (height + t) / 2], [width, t, 0, height + t / 2]]) { const m = new THREE_REAL.Mesh(new THREE_REAL.BoxGeometry(w, h, d), CASING); m.position.set(x, y, 0); m.userData.surface = "room_structure"; g.add(m); }
  g.updateMatrix();
  return g;
}
function solidsOf(e, group, hung) {
  const C = STOPS ||= createCatalogue(JSON.parse(readFileSync(resolve(ROOT, "docs/object-catalogue.json"), "utf8")));
  const structure = [], furniture = [], v = new THREE_REAL.Vector3(), at = new THREE_REAL.Matrix4();
  for (const root of [group, e.homeShell?.group]) root?.traverse((o) => {
    if (!o.isMesh || !o.geometry?.getAttribute("position")) return;
    let piece = null, skip = false;
    for (let p = o; p && p !== root.parent; p = p.parent) { if (p.userData?.exportSkip) skip = true; const n = p.userData?.surface; if (typeof n === "string" && n.startsWith("furnishing:")) piece ||= n; }
    if (skip) return;
    const kind = piece && C.archetype(piece), into = piece ? (kind?.collision.source === "mesh" && kind.collision.blocks.includes("character") ? furniture : null) : holdsUp(o, root) ? structure : null;
    if (!into) return;
    o.updateWorldMatrix(true, false);
    const pos = o.geometry.getAttribute("position"), index = o.geometry.index, n = index ? index.count : pos.count;
    for (let i = 0, copies = o.isInstancedMesh ? o.count : 1; i < copies; i += 1) {
      if (o.isInstancedMesh) { o.getMatrixAt(i, at); at.premultiply(o.matrixWorld); } else at.copy(o.matrixWorld);
      for (let k = 0; k + 2 < n; k += 3) for (let c = 0; c < 3; c += 1) { v.fromBufferAttribute(pos, index ? index.getX(k + c) : k + c).applyMatrix4(at); into.push(v.x, v.y, v.z); }
    }
  });
  const doors = (hung || []).filter((h) => h.kind !== "gate" && !h.door.atGrade).map(({ door }) => ({ x: door.cx, z: door.cz, y: e.exportRooms.floor, nx: door.nx, nz: door.nz }));
  // A wall across the way in from the street is cut to a doorway, with a casing round it (check_doors.mjs openWays).
  let open = structure; e.exportWays = [];
  for (const { door, kind, leaves } of hung || []) {
    if (kind === "gate" || door.atGrade || !leaves?.length) continue;
    const got = openWays(open, doorRow({ id: "", building: "", kind, state: "opens", door, floorY: e.exportRooms.floor, leaves })); open = got.tris;
    for (const way of got.ways) { e.exportWays.push(way);
    // (Right behind the leaf it is the street door's own reveal: trim there stood in the doorway as two bare strips.)
    if (!trimmed(way, door)) continue;
    const casing = casingOf(way); group.updateWorldMatrix(true, false); casing.applyMatrix4(group.matrixWorld.clone().invert()); group.add(casing); }
  }
  const got = roomSolids({ structure: open, furniture, doors, ring: e.local || null });
  return got.boxes.length ? { yaw: got.yaw, boxes: got.boxes, ...(got.cleared ? { cleared: got.cleared } : {}) } : null;
}
await MeshoptSimplifier.ready;
const ROOM_TRIANGLES = Number(process.env.KERBSIDE_ROOM_TRIANGLES || 12000);
//: The city's own room for a shop the page fits none to: behind its door at the pavement, its
//: floor at the door's sill. Null for a building that sells nothing, or has no such door.
function cityShopRoom(e, hung) {
  if (!hung || !e.local) return null;
  const doors = (e.doors || []).filter((d) => !d.atGrade && d.mesh);
  if (!doors.length) return null;
  cityRules();
  const ring = e.local.map(([x, z]) => [x, z]);
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; area += ax * bz - bx * az; }
  for (const door of doors) {
    const floor = door.mesh.position.y;
    const room = shopRoom(THREE_REAL, CITY_RULES, { way: e.way, ring, door, y: floor, area: Math.abs(area) / 2, doc: globalThis.document, kit: CITY_KIT, front: cityFronts()[e.way.osm_id] });
    if (room) return { ...room, floor };
  }
  return null;
}
let CITY_RULES = null, CITY_KIT = null, CITY_FRONTS = null;
//: The designed fronts, by building: whose door a shared room is behind.
function cityFronts() { return CITY_FRONTS ||= JSON.parse(readFileSync(resolve(ROOT, "docs/storefront-exteriors.json"), "utf8")).buildings || {}; }
function cityRules() { return CITY_RULES ||= loadRules(JSON.parse(readFileSync(resolve(ROOT, "docs/city/rules.json"), "utf8"))); }

//: What a mesh has once it is written.
const GONE = new THREE_REAL.BufferGeometry(); GONE.setAttribute("position", new THREE_REAL.BufferAttribute(new Float32Array(0), 3));

//: Each tile's rooms in turn: built, cut (``cut`` the exporter's own pass, for a shell or a room),
//: and taken down again, so a district's furnished rooms are never all held at once.
async function roomsByTile(R, plan, cut, written = async () => {}, { WAIT_S = 240 } = {}) {
  const { stats, byTile } = plan;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const t0 = performance.now();
  // (The shops' and restaurants' models, once for them all: shop_rooms.mjs roomKit.)
  if (!CITY_KIT) { const kit = roomKit(THREE_REAL, cityRules(), JSON.parse(readFileSync(resolve(ROOT, "docs/city/objects.json"), "utf8")), { loadModel: readModel, asset: (p) => `http://localhost/${p}` }); await kit.all(); CITY_KIT = kit; }
  for (const [tile, list] of [...byTile.entries()].sort()) {
    for (const e of list) {
      try { R.buildInterior(e); }
      catch (error) { stats.failed += 1; if (stats.failed < 4) console.warn("room failed", e.way?.osm_id, String(error?.stack || error).split("\n").slice(0, 4).join(" | ")); }
    }
    for (let t = 0; t < WAIT_S && list.some((e) => e.generatedInteriorPending); t += 1) await sleep(1000);
    // (And its models in, each thing set down on what is under it: docs/148.)
    await Promise.race([Promise.allSettled(list.map((e) => e.interior?.ready)), sleep(WAIT_S * 1000)]);
    let here = 0;
    for (const e of list) {
      const shop = R.commercial(e), home = R.isHome(e);
      if (shop) stats.shops += 1;
      if (e.generatedInteriorPending) stats.still_pending += 1;
      if (e.emptyMarinaFailed) stats.no_door += 1;
      if (e.homeShell) {
        R.syncPlainRooms(e);
        const plain = e.homeShell.plain;
        // The plain floor and ceiling stand in for rooms only where there are none.
        if (plain) { plain.userData.exportSkip = Boolean(e.interior && e.interior.group?.visible !== false); if (!plain.userData.exportSkip) stats.plain += 1; }
        cut(e.homeShell.group, "shell", tile);
      }
      // A shop with no fitted interior has the city's room for its trade (shop_rooms.mjs).
      const city = e.interior?.group ? null : cityShopRoom(e, plan.doors.has(String(e.way.osm_id)));
      if (city) {
        stats.rooms += 1; here += 1; stats.shops_with_rooms += 1; stats.city_shops = (stats.city_shops || 0) + 1;
        e.exportRooms = { floor: city.floor, lights: city.lights };
        R.clearOfGarages?.(e, city.group);
        e.exportSolids = solidsOf(e, city.group, plan.doors.get(String(e.way.osm_id)));
        cut(city.group, "room", tile);
      }
      if (e.exportBackdrop) {
        if (e.interior?.group || city) stats.backdrops_left_out += 1;
        else { e.exportBackdrop.userData.exportSkip = false; cut(e.exportBackdrop, null, tile); stats.backdrops_kept += 1; }
      }
      if (e.interior?.group) {
        stats.rooms += 1; here += 1;
        // (A shop keeps all it is furnished with; a home its beds, tables and seats: room_budget.mjs.)
        stats.pieces_left_out += roomBudget(THREE_REAL, e.interior.group, { budget: ROOM_TRIANGLES, simplify: MeshoptSimplifier, holds: (o) => holdsUp(o, e.interior.group), everything: shop });
        if (shop) stats.shops_with_rooms += 1; else if (home) stats.homes_with_rooms += 1;
        if (e.generatedInteriorRef && !e.generatedInteriorFailed) stats.generated += 1; else stats.fitted += 1;
        e.exportRooms = { floor: e.interior.floorY ?? e.floorY, lights: (e.interior.lights || []).filter(Boolean).map((l) => Array.from(l, (v) => +v.toFixed(2))) };
        // (Now every model is in: none of it through a garage's door.)
        stats.pieces_off_garages = (stats.pieces_off_garages || 0) + (R.clearOfGarages?.(e, e.interior.group) || 0);
        e.exportSolids = solidsOf(e, e.interior.group, plan.doors.get(String(e.way.osm_id)));
        cut(e.interior.group, "room", tile);
      }
    }
    for (const e of list) if (e.interior) { try { R.removeInterior(e); } catch { /* (already gone) */ } }
    await written(tile);
    // (Its shells are written too: their walls go, the next tile has its own.)
    for (const e of list) e.homeShell?.group?.traverse((o) => { if (o.isMesh && o.geometry) { o.geometry.dispose(); o.geometry = GONE; } });
    const held = process.memoryUsage();
    console.log(`  rooms ${tile}: ${list.length} buildings, ${here} with rooms; heap ${(held.heapUsed / 1e9).toFixed(1)} GB, ${(held.rss / 1e9).toFixed(1)} GB held`);
  }
  stats.seconds += Math.round((performance.now() - t0) / 1000);
  return stats;
}

//: Wait for the page's furniture layer: until the ground is ready and the furniture group has not
//: changed for QUIET_MS (it builds in pieces) and the page says the layer is in, or LIMIT_MS. Logs what
//: it found. (Quiet alone was not enough: with a file slow to come the group stood still at 4,548 of its
//: 10,294 objects, and twelve tiles of ground were cut with no stop bars, lane words or bus zones.)
async function settleFurniture(k, { QUIET_MS = 20000, LIMIT_MS = 1200000, STEP_MS = 1000, wait } = {}) {
  const sleep = wait || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const count = () => { let n = 0; k.groups.furniture?.traverse(() => { n += 1; }); return n; };
  if (!k.groups.furniture?.visible) { console.log("street furniture: layer off, not waited for"); return 0; }
  let last = -1, quiet = 0, need = QUIET_MS;
  for (let t = 0; t < LIMIT_MS; t += STEP_MS) {
    const now = count();
    const ready = globalThis.kerbsideReady?.ground && globalThis.__kerbsideLayerIn?.("furniture") !== false;
    // An empty group may only not have started yet: give it longer before calling it settled.
    need = now > 1 ? QUIET_MS : QUIET_MS * 6;
    if (ready && now === last) { quiet += STEP_MS; if (quiet >= need) break; } else quiet = 0;
    last = now;
    await sleep(STEP_MS);
  }
  console.log(`street furniture: ${last} objects${quiet >= need ? "" : " (still changing at the limit)"}`);
  if (quiet < need && GROUND_ONLY) throw new Error("the street furniture, and the road paint that comes with it, never came in");
  return last;
}

//: Unreal's water bodies over the tiles (water_outlines.mjs), written as water.json beside the
//: manifest; the manifest's "water" names it. Null when the page has no water hook (older page).
function writeWater(dir, tiles, manifest) {
  const sample = globalThis.kerbsideWaterSample;
  if (!sample || !tiles.length) return null;
  // --water-over x:z;x:z: traced over the box those tiles span instead (tiles added to a city whose
  // others were exported before: one sea for all of it, tools/unreal/merge_exports.py --water-of).
  const over = flag("--water-over", null)?.split(";").map((t) => t.split(":").map(Number));
  const bounds = over ? [Math.min(...over.map((t) => t[0])) * TILE_M, Math.min(...over.map((t) => t[1])) * TILE_M,
                         (Math.max(...over.map((t) => t[0])) + 1) * TILE_M, (Math.max(...over.map((t) => t[1])) + 1) * TILE_M]
    : [Math.min(...tiles.map((t) => t.x0)), Math.min(...tiles.map((t) => t.z0)),
       Math.max(...tiles.map((t) => t.x1)), Math.max(...tiles.map((t) => t.z1))];
  const bodies = waterBodies({ isSea: sample.isSea, isLow: sample.isLow, inland: sample.inland(), seaY: sample.seaY }, bounds, { step: 2, grow: 2 });
  // What stands at the sea's edge (a stone wall, or sand), where the page can say (shoreRuns).
  const shore = sample.groundY ? shoreRuns({ isSea: sample.isSea, isLow: sample.isLow, seaY: sample.seaY,
    groundY: sample.groundY, sandAt: sample.sandAt }, bounds, { step: 2 }) : [];
  const text = JSON.stringify({ schema: "kerbside.water/1", units: "glTF metres: x east, z south, y up",
    sea_y: sample.seaY, bounds, bodies, shore });
  writeFileSync(resolve(dir, "water.json"), text);
  manifest.water = { file: "water.json", bodies: bodies.length, oceans: bodies.filter((b) => b.kind === "ocean").length,
                     shore: shore.length,
                     sha256: createHash("sha256").update(text).digest("hex") };
  console.log(`shore: ${shore.filter((r) => r.kind === "wall").length} walls, ${shore.filter((r) => r.kind === "sand").length} sand`);
  console.log(`water: ${bodies.length} bodies (${bodies.map((b) => `${b.kind} ${b.area_m2} m2 at ${b.surface_y} m`).join(", ")})`);
  return manifest.water;
}

async function main() {
  const t0 = performance.now();
  globalThis.__kerbsideWindowsHeld = true;      // (built below, for the tiles asked for)
  await import(pathToFileURL(pageModule()).href);
  const k = globalThis.kerbside;
  if (!k || !k.DATA || !k.DATA.ways || k.DATA.ways.length < 1000) throw new Error("the page built no world");
  // (The page leaves the streets as surveyed, with a warning, where their shape could not be worked out: no square is to be written as graded then.)
  if (STREET_GRADES) { const g = (globalThis.kerbsideStreetGrades || globalThis.window?.kerbsideStreetGrades)?.(); if (!g) throw new Error("--street-grades: this page has not shaped its streets"); console.log(`street grades: ${JSON.stringify(g)}`); }
  // --water-only <export>: the page's water for an export already made, without cutting it again.
  const waterOnly = flag("--water-only", null), cityGround = flag("--city-ground", null);
  if (waterOnly) {
    const dir = resolve(ROOT, waterOnly), path = resolve(dir, "manifest.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    if (!writeWater(dir, manifest.tiles, manifest)) throw new Error("this page has no kerbsideWaterSample hook");
    writeFileSync(path, JSON.stringify(manifest, null, 1));
    console.log(`wrote ${resolve(dir, "water.json")}`);
    return;
  }
  // --ground-only: the ground, its paint, its drains and lids alone, as tiles patch_tiles.py takes; the
  // houses are read (no pit is paved under one) and not written. With --ground-shapes, both.
  // (Told at once, before the hour the rest takes, when the street corners were not laid: exit 3, and no second try.)
  if (!OLD_CORNERS && (GROUND_ONLY || flag("--ground-shapes", null))) {
    const c = globalThis.kerbsideStreetCorners?.() || globalThis.window?.kerbsideStreetCorners?.();
    console.log(`street corners: ${JSON.stringify(c && { ...c, at: undefined, plans: c.plans.length })}`);
    if (!c || c.error || !(c.laid > c.junctions * 0.5)) { console.error("the street corners were not laid"); process.exit(3); }
  }
  // The ground layer and the furniture load after the first frame; give them a moment.
  for (let i = 0; i < 100 && !(k.groups.ground.children.length > 3); i += 1) await new Promise((r) => setTimeout(r, 100));
  // --city-ground <x:z;...>: the roadway, kerbs and stalls over those tiles for the live city
  // (server/live/ground.mjs), and nothing else.
  if (cityGround) {
    const G = globalThis.__kerbsideCityGround;
    // (The kerbs' driveways and paint, and the car parks, are drawn a moment after the ground.)
    await settleFurniture(k);
    // (Several blocks in one run, "a;b|c;d": the page takes two hours to build on a cloud machine and a block seven minutes. Each goes
    // to --out as ground-<corner>_<corner>.json.gz; one alone, as ever, over the live city's own file.)
    const blocks = cityGround.split("|"), page = createHash("sha256").update(readFileSync(resolve(ROOT, WORLD, PAGE))).digest("hex").slice(0, 16);
    for (const block of blocks) {
      const at = block.split(";").map((t) => t.split(":").map(Number)), from = performance.now(), b = k.DATA.bbox;
      const lo = [Math.min(...at.map((t) => t[0])), Math.min(...at.map((t) => t[1]))], hi = [Math.max(...at.map((t) => t[0])), Math.max(...at.map((t) => t[1]))];
      const g = sampleGround({ box: [lo[0] * TILE_M, lo[1] * TILE_M, (hi[0] + 1) * TILE_M, (hi[1] + 1) * TILE_M], ...G, stalls: G.stalls(), drawn: G.drawn() });
      const file = blocks.length > 1 ? resolve(OUT, `ground-${lo[0]}_${lo[1]}_${hi[0]}_${hi[1]}.json.gz`) : DEFAULT_GROUND;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, packGround(g, { page, frame: { mid_lon: (b.west + b.east) / 2, mid_lat: (b.south + b.north) / 2 } }));
      const no = {};
      for (const q of g.kerbs) if (q.why) no[REASONS[q.why]] = (no[REASONS[q.why]] || 0) + 1;
      const V = g.drawn;
      console.log(`as painted: ${V.ways.length} streets (${V.streets.filter((q) => q.halves).length} with their widths), ${V.lines.length} lines, ${V.bars.length} stop bars, ${V.crossings.length} crossings, ${V.bikeBands.length} bike-lane bands, ${V.islands.length} islands`);
      console.log(`city ground: ${(g.road.reduce((n, v) => n + v, 0) / 4 / 1e4).toFixed(1)} ha of road, ${g.kerbs.length} kerb points (${JSON.stringify(no)}), ${g.stalls.length} stalls in ${Math.round((performance.now() - from) / 1000)} s; wrote ${file}`);
    }
    return;
  }
  // --ground-shapes <dir>: the ground's own shapes, for counting faults in it (ground_shapes.mjs).
  const shapesInto = flag("--ground-shapes", null);
  if (shapesInto) {
    await settleFurniture(k);
    const at = [...GROUPS.map((name) => k.groups[name]).filter(Boolean)];
    k.scene.traverse((o) => { if (o.userData?.surface === "terrain") at.push(o); });
    const got = writeGroundShapes({ THREE, roots: at, dir: resolve(ROOT, shapesInto), tileM: TILE_M, only: ONLY ? new Set(ONLY.split(";")) : null, corners: globalThis.__kerbsideCityGround.corners,
      surfaceOf: (o) => (o.userData?.exportSkip ? null : o.userData?.surface || o.parent?.userData?.surface) });
    // (And every walk's line as the squares were laid along it: recut_squares.mjs, tools/dev/street_grades/walks.mjs.)
    const walks = globalThis.__kerbsideNearSurface?.walkGrid;
    if (walks?.lines) writeFileSync(resolve(ROOT, shapesInto, "walks.json"), JSON.stringify({ lines: walks.lines.map(({ key, c, left, right, street, under }) => ({ key, c, left, right, street, under })), grid_ways: walks.grid_ways }));
    console.log(`ground shapes: ${JSON.stringify(got)} in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
    if (!GROUND_ONLY) return;
  }
  // The hero buildings (module 25d) stand near only round a walker: all of them, near, here.
  // (Not waited for for ever: a model this loader does not know never answers, and an export stood
  // still on that for forty minutes.)
  const heroes = await Promise.race([globalThis.kerbsideHeroes?.showAll(), new Promise((_, no) => { setTimeout(() => no(new Error("the hero buildings' models never came")), 300000).unref(); })]);
  if (heroes) console.log(`hero buildings: ${heroes.near} of ${heroes.listed} stand, ${heroes.missing} models missing`);
  // The street furniture (lamps, benches, shelters, poles) is a lazy layer the page builds once
  // the ground is down: wait until it has stopped growing (or ten minutes), or it is not exported.
  await settleFurniture(k);
  // Every house's windowed shell and every building's rooms, as the street builds them near the
  // walker (--no-rooms: the massing only, as before 2026-12-19).
  // (The shells first, so the blocks they stand in for are hidden before anything is cut; each
  // tile's rooms after, one tile at a time: roomsByTile.)
  const roomPlan = GROUND_ONLY || process.argv.includes("--no-rooms") ? null : await buildShells(k, ROOMS_AT ? new Set(ROOMS_AT.split(";")) : null);
  // (Every door is where it stays: the fences off their ways out once more, module 23.)
  (globalThis.kerbsideOpenFencesAtDoors || globalThis.window?.kerbsideOpenFencesAtDoors)?.();
  // (And with every door known, the foundations between them: module 25e.)
  if (STREET_GRADES && !GROUND_ONLY) console.log(`foundations: ${JSON.stringify(await (globalThis.kerbsideBuildFoundations || globalThis.window?.kerbsideBuildFoundations)?.() ?? "none")}`);
  if (GROUND_ONLY && ONLY && (STREET_GRADES || process.argv.includes("--floors-here"))) await floorsHere(k, new Set(ONLY.split(";")));
  const houseFloors = GROUND_ONLY || roomPlan ? floorsByTile(k) : null;
  let roomStats = roomPlan ? roomPlan.stats : { skipped: GROUND_ONLY ? "--ground-only" : "--no-rooms" };
  try { const b = globalThis.kerbsideIslandBuild?.(); if (b) console.log(`islands: ${b.islands.length}, abreast ${JSON.stringify(b.abreast)}`); } catch { /* (an older page) */ }
  try { const c = globalThis.kerbsideLitterCans?.(); if (c) console.log(`litter cans: ${JSON.stringify(c)}`); } catch { /* (an older page) */ }
  // The windows of every building that is not a house (the page's module 25b): built now, their
  // doors known, with their frames, casings, heads and sills in the round -- the page has those only
  // near the walker. --windows-only: where each building's windows come from, and nothing cut.
  const wallWindows = GROUND_ONLY ? null : globalThis.kerbsideWallWindows;
  const windowsWanted = ONLY ? new Set(ONLY.split(";")) : null;
  const nearWanted = windowsWanted && ((x, z) => [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => windowsWanted.has(`${Math.floor((x + i * 60) / TILE_M)}:${Math.floor((z + j * 60) / TILE_M)}`))));
  if (wallWindows) console.log(`windows built: ${JSON.stringify(wallWindows.build(nearWanted))}`);
  if (wallWindows) {
    const tileOf = (x, z) => `${Math.floor(x / TILE_M)}:${Math.floor(z / TILE_M)}`, mouldings = {};      // (triangles in the round, by tile)
    const rows = [...wallWindows.sources()].filter((r) => !windowsWanted || windowsWanted.has(tileOf(r.x, r.z))), from = windowSources(rows);
    for (const trim of wallWindows.trim(nearWanted || undefined)) {
      trim.geometry.computeBoundingBox(); const b = trim.geometry.boundingBox, tile = tileOf((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2);
      mouldings[tile] = (mouldings[tile] || 0) + trim.geometry.getIndex().count / 3; trim.geometry.dispose();
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(resolve(OUT, "windows.json"), JSON.stringify({ ...from, built: wallWindows.stats, mouldings, rows }));
    console.log(`where the windows are from: ${JSON.stringify(from)}`);
  }
  if (process.argv.includes("--windows-only")) return;
  // The advertising is asked for the first time a face is drawn (module 19), and nothing is drawn
  // here: every shelter's and billboard's face came to Unreal a blank cream sheet.
  console.log(`advertising faces asked for: ${askPictures(k.scene)}`);
  // Every picture the page asked for is in before anything is cut (a load can ask for another).
  for (let seen = -1; seen !== pictureLoads.length;) {
    seen = pictureLoads.length; await Promise.all(pictureLoads);
    await new Promise((r) => setTimeout(r, 200));     // (what waits on a picture draws with it, and may ask again)
  }
  // (Let them go: the list held every picture for the whole export.)
  pictureLoads.length = 0;
  console.log(`page built in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${k.DATA.ways.length} ways; pictures ${JSON.stringify(pictureStats)}`);

  // Mesh coordinates belong to the viewer bbox frame, NOT necessarily the lidar grid.
  const bounds = k.DATA.bbox;
  const midLat = (bounds.south + bounds.north) / 2;
  const frame = { mid_lon: (bounds.west + bounds.east) / 2, mid_lat: midLat,
    metres_per_lat: 111320, metres_per_lon: 111320 * Math.cos(midLat * Math.PI / 180),
    vertical_datum: k.TERRAIN?.meta?.vertical_datum || "source terrain datum; verify sidecar", ...(STREET_GRADES ? { street_grades: true } : {}) };
  const tiles = new Map();   // "ix:iz" -> Map(materialKey -> {geometries, material, surface})
  const tileKey = (x, z) => `${Math.floor(x / TILE_M)}:${Math.floor(z / TILE_M)}`;
  // (A house over the city's outer line goes whole into the square that has most of it.)
  const edgeHouse = REGION ? null : edgeHouses([...(k.footprintById?.values() || [])].map((e) => e.local), TILE_M), ofHouse = new Map();
  const onHouse = (surface) => { let h = ofHouse.get(surface); if (h === undefined) ofHouse.set(surface, h = /^building\./.test(archetypeOf(surface, catalogue) || "")); return h; };
  const only = ONLY ? new Set(ONLY.split(";")) : null;

  // The tiles an earlier run wrote (--resume): their triangles are counted, so every surface keeps
  // its place in the depth order, and not held -- cutting all twelve again to write five was what
  // ran the second run out of memory too.
  const done = new Set();
  if (RESUME && existsSync(resolve(OUT, "manifest.partial.json"))) {
    const before = JSON.parse(readFileSync(resolve(OUT, "manifest.partial.json"), "utf8"));
    if (before.frame && Boolean(before.frame.street_grades) !== STREET_GRADES) throw new Error("--resume: the tiles there were written with the streets the other way (--street-grades)");
    for (const t of before.tiles || []) if (existsSync(resolve(OUT, t.file))) done.add(`${t.ix}:${t.iz}`);
  }
  const m4 = new THREE.Matrix4();
  let meshes = 0, triangles = 0, degenerateDropped = 0, coloursUnread = 0, crownsLifted = 0, cityEdgeCuts = 0;
  // Each surface's depth order and how much of it faces up: which surfaces Unreal draws
  // through its ground virtual texture (ground_layers.mjs).
  const stats = new SurfaceStats();
  //: ``into``: the one tile every triangle goes to (a building's rooms: its own tile, written
  //: as soon as they are cut, so none of it may land in a tile already written).
  //: ``inside``: a room's interior, written to the tile's rooms file (rooms/), which the app loads
  //: only near you; a house's shell stays in the tile, so the street stands at any distance.
  function add(geometry, matrixWorld, material, surface, renderOrder = 0, into = null, inside = false) {
    if (GROUND_ONLY && !wantedGround(surface)) return;
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    // Plain floats first: a model packed with meshopt keeps its positions and UVs as normalised
    // integers, and their raw values (0..65535) were copied as they stood -- every imported
    // tree's leaf picture stretched 65,535 times across its card.
    for (const name of Object.keys(g.attributes)) {
      const a = g.getAttribute(name);
      if (a.isInterleavedBufferAttribute || a.normalized || !(a.array instanceof Float32Array)) {
        const get = [(i) => a.getX(i), (i) => a.getY(i), (i) => a.getZ(i), (i) => a.getW(i)];
        const out = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i += 1) for (let c = 0; c < a.itemSize; c += 1) out[i * a.itemSize + c] = get[c](i);
        g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
      }
    }
    g.applyMatrix4(matrixWorld);
    if (material?.userData?.wire === "chainlink") { material = wireLook(material); wireUv(g); }
    // What the page draws from under the road (a gutter's pan, a grate in its dish: its shader
    // gives them the road's own depth) lies flush on it here: Unreal has no such shader, and the
    // asphalt covered all but the pan's outer edge -- a thin white line with a black band inside.
    if (material?.userData?.sunken) {
      const sink = g.getAttribute("kbSink"), p = g.getAttribute("position");
      for (let i = 0; i < p.count; i += 1) p.setY(i, p.getY(i) + (sink ? sink.getX(i) : 0) + (material.userData.sink || 0) + SUNKEN_LIFT_M);
    }
    // Positions, uvs and vertex colours only. Normals are left to the importer (tick
    // "recompute normals"): shipping them was a third of every tile.
    // -- but for what the page shades round (a pole, a hydrant, a sofa, a car): flat normals drew
    // every one of those as facets.
    const round = !plantMotion(surface) && !groundLike(surface) && roundShaded(g, material, matrixWorld);
    for (const name of Object.keys(g.attributes)) if (!["position", "uv", "color", "uv1", "uv2", round ? "normal" : ""].includes(name)) g.deleteAttribute(name);
    // A colour the page's material does not read is not the surface's (an instance's own is).
    if (g.getAttribute("color") && material && !material.vertexColors && !geometry.userData?.tinted) { g.deleteAttribute("color"); coloursUnread += 1; }
    // Every plant in a bucket carries the sway channels, or none can be merged with it: a tree
    // cut at a wall is baked whole in the page and stands still (weight 0).
    if (plantMotion(surface) && !g.getAttribute("uv1")) {
      const n = g.getAttribute("position").count;
      g.setAttribute("uv1", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      g.setAttribute("uv2", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    // A sidewalk's squares (the page's shader cuts them, module 02 scoredColor): its triangles cut where
    // the squares' way changes, before its tile is chosen (pavement_squares.mjs).
    const squares = squaresOf(material), drawn = groundLike(surface) && only && !into ? edged(g, triangleRange(geometry, g.getAttribute("position").count)) : triangleRange(geometry, g.getAttribute("position").count);
    if (squares) cutSquares(g, drawn, squares, only && !into ? (x, z) => [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]].some(([dx, dz]) => only.has(tileKey(x + dx, z + dz))) : null);
    const pos = g.getAttribute("position");
    const [start, end] = squares ? [0, pos.count] : drawn;
    // Cut by triangle centroid into tiles; a room's into cells of the tile too, so Unreal can
    // leave out the rooms of the next street (a tile's rooms were one mesh a surface, 250 m wide).
    const byTile = new Map();
    for (let t = start; t < end; t += 3) {
      const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
      const cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
      if (!Number.isFinite(cx) || !Number.isFinite(cz)) throw new Error("Nonfinite world coordinates; export rejected");
      let key = into || tileKey(cx, cz);
      if (!into && edgeHouse && !CITY_TILES.has(key) && onHouse(surface)) key = edgeHouse(cx, cz) || key;
      if (only && !into && !only.has(key)) continue;
      if (!usableTriangle(pos, t)) { degenerateDropped += 1; continue; }
      const place = inside ? `${key}@${Math.floor(cx / ROOM_CELL_M)}_${Math.floor(cz / ROOM_CELL_M)}` : key;
      let list = byTile.get(place);
      if (!list) byTile.set(place, list = []);
      list.push(t);
    }
    stats.note(surface, depthOrder(material, renderOrder), pos.array, [...byTile.values()].flat());
    let colour = material && material.color ? material.color.getHex() : 0x808080;
    // A room's opaque things carry their colour per vertex, so all of a cell's that share a finish
    // are one mesh in Unreal (a tile's rooms were four hundred: one a chair kind, a door colour).
    const gathered = inside && !material?.transparent && !(material?.alphaTest > 0);
    if (gathered) {
      tinted(g, material?.color || new THREE.Color(0x808080));
      colour = 0xffffff;
      surface = inside === "holds" ? "room_structure" : "interior";
    }
    // Its picture goes with it (a bucket a picture), its repeat and offset baked into the uvs.
    let map = pictureOf(material);
    // (A pitched roof's has its courses painted in it, for the page's far view; near, page and Unreal
    // both draw them from the relief, over the picture's mean: docs/183.)
    if (map && globalThis.__kerbsideWallRelief?.of?.(material)?.roof && map === material.map) {
      colour = new THREE.Color(colour).multiply(pictureMean(map)).getHex();
      map = null;
    }
    if (map) bakePictureUv(g, map);
    // Its uvs become where each point is in the squares' grid, for Unreal's material to cut the same squares.
    if (squares) squaresUv(g, squares);
    // What it is made of (the page's shader lays a photograph and its relief over it): part of
    // the material's name in the tile, its numbers once in the manifest (surfaces_setup.py).
    const skin = skinOf(material);
    if (skin) skinTriangles.set(skin, (skinTriangles.get(skin) || 0) + [...byTile.values()].reduce((sum, list) => sum + list.length, 0));
    const made = finishOf(material);
    const finish = gathered ? `|r${made.roughness.toFixed(1)}|m${made.metalness.toFixed(1)}` : material?.metalnessMap || material?.roughnessMap ? `|finish:${material.uuid}` : "";
    const baseKey = `${surface}|${colour.toString(16)}|${material && material.transparent ? "t" : "o"}${inside ? "|inside" : ""}${map ? `|${map.uuid}` : ""}${squares ? "|squares" : ""}${skin ? `|skin:${skin}` : ""}${round ? "|round" : ""}${finish}`;
    for (const [place, list] of byTile) {
      const [key, cell] = place.split("@");
      if (done.has(key)) continue;
      const matKey = cell ? `${baseKey}|cell:${cell}` : baseKey;
      const part = new THREE.BufferGeometry();
      for (const name of Object.keys(g.attributes)) {
        const src = g.getAttribute(name);
        const arr = new Float32Array(list.length * 3 * src.itemSize);
        let o = 0;
        for (const t of list) for (let v = 0; v < 3; v += 1) for (let c = 0; c < src.itemSize; c += 1) arr[o++] = src.array[(t + v) * src.itemSize + c];
        part.setAttribute(name, new THREE.BufferAttribute(arr, src.itemSize));
      }
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, tile = new Map());
      let bucket = tile.get(matKey);
      if (!bucket) tile.set(matKey, bucket = { geometries: [], surface, colour, material, inside, map, skin });
      bucket.geometries.push(part);
      triangles += list.length;
    }
    g.dispose();
    meshes += 1;
  }

  //: Ground cut where the city's squares stop (city_edge.mjs), in place: the triangles to draw, [start, end].
  function edged(g, [start, end]) {
    const names = ["position", ...Object.keys(g.attributes).filter((n) => n !== "position")], read = names.map((n) => g.getAttribute(n));
    const cut = cutAtCityEdge((i) => read.flatMap((a) => Array.from({ length: a.itemSize }, (_, c) => a.getComponent(i, c))), start, end, TILE_M, undefined, read[0].array);
    if (!cut) return [start, end];
    const over = new Set(cut.over), count = end - start - over.size * 3 + cut.pieces.length;
    let first = 0;
    for (const [k, a] of read.entries()) {
      const size = a.itemSize, arr = new Float32Array(count * size);
      let o = 0;
      for (let t = start; t < end; t += 3) if (!over.has(t)) for (let i = t; i < t + 3; i += 1) for (let c = 0; c < size; c += 1) arr[o++] = a.getComponent(i, c);
      for (const p of cut.pieces) for (let c = 0; c < size; c += 1) arr[o++] = p[first + c];
      g.setAttribute(names[k], new THREE.BufferAttribute(arr, size)); first += size;
    }
    cityEdgeCuts += 1;
    return [0, count];
  }

  //: The native foliage material's inputs, per vertex (unreal/Content/README.md, Foliage):
  //: UV1 = (how far up its plant this vertex is, 0 root to 1 top; the plant's height in
  //: metres) and UV2 = (a phase of its own, 0-1; the kind: 1 tree, 2 shrub). Unreal sways a
  //: vertex by the square of its height fraction times its plant's height, as the page does.
  //: ``geometry``'s vertex colours times ``colour`` (white where it had none), in place.
  function tinted(geometry, colour, material = null) {
    const n = geometry.getAttribute("position").count, had = material && !material.vertexColors ? null : geometry.getAttribute("color");
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) {
      out[i * 3] = (had ? had.getX(i) : 1) * colour.r; out[i * 3 + 1] = (had ? had.getY(i) : 1) * colour.g; out[i * 3 + 2] = (had ? had.getZ(i) : 1) * colour.b;
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(out, 3));
    geometry.userData = { ...geometry.userData, tinted: true };
    return geometry;
  }
  function swayCopy(flat, world, kind) {
    const pos = flat.getAttribute("position"), n = pos.count;
    if (!flat.boundingBox) flat.computeBoundingBox();
    const top = Math.max(1e-3, flat.boundingBox.max.y);
    const scaleY = new THREE.Vector3().setFromMatrixColumn(world, 1).length();
    const at = new THREE.Vector3().setFromMatrixPosition(world);
    const phase = ((Math.sin(at.x * 12.9898 + at.z * 78.233) * 43758.5453) % 1 + 1) % 1;
    const uv1 = new Float32Array(n * 2), uv2 = new Float32Array(n * 2);
    for (let i = 0; i < n; i += 1) {
      uv1[i * 2] = Math.max(0, Math.min(1, pos.getY(i) / top)); uv1[i * 2 + 1] = top * scaleY;
      uv2[i * 2] = phase; uv2[i * 2 + 1] = kind === "tree" ? 1 : 2;
    }
    const copy = flat.clone();
    copy.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
    copy.setAttribute("uv2", new THREE.BufferAttribute(uv2, 2));
    return copy;
  }

  //: A tile's grass for Unreal: the page's own sods over its park and yard ground (grass_sods.mjs).
  function tileSods(key, buckets) {
    const meshes = [];
    for (const bucket of buckets.values()) {
      const surface = String(bucket.surface).split("|")[0];
      if (SOFT(surface) && !LAWN.has(surface)) continue;
      for (const g of bucket.geometries) {
        const pos = g.getAttribute("position"), positions = new Float64Array(pos.count * 3);
        for (let k = 0; k < pos.count; k += 1) { positions[k * 3] = pos.getX(k); positions[k * 3 + 1] = pos.getY(k); positions[k * 3 + 2] = pos.getZ(k); }
        meshes.push({ surface, positions });
      }
    }
    return lawnSods(meshes, (extras.get(key)?.trees || []).map((t) => ({ x: t[0], z: t[2] })));
  }

  // Lamps, trees and spots per tile (world_points.mjs): the places Unreal lights, plants and
  // sends people to.
  const catalogue = JSON.parse(readFileSync(resolve(ROOT, "docs/object-catalogue.json"), "utf8"));
  const extras = new Map();
  const extra = (x, z) => {
    const key = tileKey(x, z);
    if (only && !only.has(key)) return null;
    let e = extras.get(key);
    if (!e) extras.set(key, e = { lamps: [], trees: [], spots: [], signals: [] });
    return e;
  };
  const point = new THREE.Vector3();
  const groundKinds = new Map(), wantedGround = (surface) => {
    let w = groundKinds.get(surface);
    if (w === undefined) { const a = archetypeOf(surface, catalogue); groundKinds.set(surface, w = GROUND_ARCHETYPES.has(a) || FLUSH_ARCHETYPES.has(a) || a === PAINT_ARCHETYPE || GROUND_TOO.test(surface) || GROUND_READS.test(surface)); }
    return w;
  };
  const roots = GROUPS.map((name) => k.groups[name]).filter(Boolean);
  // The houses' doors, stoops, stairs and gates (buildShells drew them all).
  const doorRoot = globalThis.kerbsideDoors?.group;
  if (doorRoot) roots.push(doorRoot);
  k.scene.traverse((o) => { if (o.userData && o.userData.surface === "terrain") roots.push(o); });
  // The shells and the rooms are not cut with the rest: roomsByTile cuts each, its surfaces named
  // on the group that holds each piece (a piece of furniture's meshes are its model's).
  const roomGroups = [globalThis.kerbsideRoomBuild?.homeShellGroup, globalThis.kerbsideRoomBuild?.interiorGroup].filter(Boolean);
  const surfaceUp = (o, root) => { for (let p = o; p && p !== root.parent; p = p.parent) if (p.userData?.surface) return p.userData.surface; return null; };
  const isShown = (o, root) => { for (let p = o; p && p !== root.parent; p = p.parent) if (!p.visible) return false; return true; };
  const skipUp = (o, root) => { for (let p = o; p && p !== root.parent; p = p.parent) if (p.userData?.exportSkip) return true; return false; };
  //: One group's meshes into the tiles; ``room`` is "shell" or "room" for a house's shell or its rooms.
  const cutRoot = (root, room = null, into = null) => {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      // Browser distance culling toggles `visible` at runtime.  An export is a persistent
      // world tile, not a screenshot from the startup camera: omitting culled meshes erased
      // kerbs (and other fine surfaces) from tiles away from that camera.
      // A night glow (the page's lamp heads and globes) is where a light shines from.
      if (o.isPoints && o.material?.blending === THREE.AdditiveBlending && o.geometry?.getAttribute("position")) {
        const pos = o.geometry.getAttribute("position"), colour = o.material.color?.getHex?.() ?? 0xffd9a0;
        for (let i = 0; i < pos.count; i += 1) {
          point.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          extra(point.x, point.z)?.lamps.push([+point.x.toFixed(2), +point.y.toFixed(2), +point.z.toFixed(2), colour, LAMP_LUMENS]);
        }
        return;
      }
      // Overhead wires are lines in the page; a line is nothing in Unreal, and the black steel
      // frames where two streets' trolley wires cross hung in the air by themselves.
      if (o.isLineSegments && /_wire$/.test(o.userData?.surface || "") && !skipUp(o, root)) {
        const wires = wireGeometry(o, only && ((x, z) => only.has(tileKey(x, z)) && !done.has(tileKey(x, z))));
        if (wires) { add(wires, new THREE.Matrix4(), new THREE.MeshStandardMaterial({ color: o.material.color?.getHex?.() ?? 0x2c302f, roughness: 0.55, metalness: 0.4 }), o.userData.surface, 0, into); wires.dispose(); }
        return;
      }
      if (!o.isMesh || !o.geometry) return;
      if (skipUp(o, root)) return;
      // (A door's dark opening and its portal are hidden until it is opened: not the door.)
      if (root === doorRoot && !isShown(o, root)) return;
      // (The damp line to a storm drain: a third of a shade over the strip in the page, a hard black band in it here.)
      if (o.name === "waterworks-gutter-flow") return;
      // A stand-in a street model has replaced is not the object (09b modelInstead), and a street
      // model's far version is the same object again, for distance: the near model is the one.
      if (o.userData?.modelInstead) return;
      if (o.userData?.detailFrom > 0 && String(o.userData?.model || "").startsWith("street:")) return;
      // Every surface has a name the page gave it; what has none is named for the layer it is
      // in and the geometry it is, so nothing arrives in Unreal as "unlabelled".
      const layer = room ? "rooms" : GROUPS.find((g) => k.groups[g] === root) || "scene";
      // (A shell's merged walls and panes carry no name of their own: glass is a window, the rest
      // the house's shell; a room's unnamed pieces are its interior.)
      const roomFallback = room ? (material_of(o)?.transparent ? "window" : room === "shell" ? "house_shell" : "interior") : null;
      const given = o.userData.surface || o.userData.kind || (room ? surfaceUp(o, root) || roomFallback : o.parent?.userData?.surface)
        || `${layer}:${(o.geometry.type || "mesh").replace(/Geometry$/, "").toLowerCase()}`;
      const surface = turfPad(given, material_of(o)) ? "park" : given;
      // (The water is Unreal's own; a beach is ground like any other -- sand to the water's edge.)
      if (surface === "water") return;
      // A tree's leaf cards are their own surface, so Unreal can give them the masked, two-sided
      // leaf material; its trunk and limbs keep the tree's.
      const indoors = room === "room" ? (holdsUp(o, root) ? "holds" : true) : false;
      const leaf = String(surface).startsWith("tree:") && material_of(o)?.alphaTest > 0;
      const named = leaf ? String(surface).replace(/^tree:/, "foliage:") : surface;
      if (o.isInstancedMesh) {
        // The shared geometry made flat once, not once per instance; and with --only, an
        // instance whose place is nowhere near the tiles asked for is not cut at all (a region
        // has tens of thousands of poles, meters and signs).
        const flat = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
        const at = new THREE.Vector3();
        const near = (x, z) => [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].some(([dx, dz]) => only.has(tileKey(x + dx, z + dz)));
        const trunk = String(named).startsWith("tree:"), spot = spotFor(named, catalogue);
        const lens = /^furniture:signal_lens:([012])$/.exec(String(named))?.[1];
        if (trunk && !o.geometry.boundingBox) o.geometry.computeBoundingBox();
        for (let i = 0; i < o.count; i += 1) {
          o.getMatrixAt(i, m4);
          const world = m4.clone().premultiply(o.matrixWorld);
          if (only) {
            at.setFromMatrixPosition(world);
            if (!near(at.x, at.z)) continue;
          }
          if (trunk || spot) at.setFromMatrixPosition(world);
          if (lens !== undefined) { const row = signalRecord(world.elements, Number(lens)); extra(world.elements[12], world.elements[14])?.signals.push(row); }
          if (trunk) { const facts = heldAt(TREE_PLAN, at.x, at.z); extra(at.x, at.z)?.trees.push([...treeRecord(world.elements, o.geometry.boundingBox, String(named).slice(5)), facts && { ...facts, ground_y: +at.y.toFixed(3) }]); }
          if (spot) {
            const e = world.elements, yaw = Math.atan2(-e[2], e[0]) * 180 / Math.PI;
            extra(at.x, at.z)?.spots.push([+at.x.toFixed(2), +at.y.toFixed(2), +at.z.toFixed(2), +yaw.toFixed(1), spot.archetype, spot.uses.join("+")]);
          }
          if (GROUND_ONLY && !wantedGround(named)) continue;
          const kind = plantMotion(named);
          // Each instance's own colour (a tree's green, a car's paint) into its vertex colours:
          // flattened without it, every tree's leaves were white.
          let tint = null;
          if (o.instanceColor) { tint = new THREE.Color(); o.getColorAt(i, tint); }
          if (kind || tint) {
            let copy = kind ? swayCopy(flat, world, kind) : flat.clone();
            if (tint) tinted(copy, tint, material_of(o));
            // (A street tree's crown over its walk: tree_crowns.mjs.)
            const crown = o.userData?.crown;
            if (crown?.over?.[i]) {
              const at = copy.getAttribute("position"), scale = new THREE.Vector3().setFromMatrixColumn(world, 1).length();
              const up = liftCrown(Array.from({ length: at.count }, (_, k) => at.getY(k)), crown, scale);
              if (up) {
                const own = at.array.slice(); up.forEach((y, k) => { own[k * at.itemSize + 1] = y; });
                copy.setAttribute("position", new THREE.BufferAttribute(own, at.itemSize)); crownsLifted += 1;
              }
            }
            add(copy, world, material_of(o), named, o.renderOrder, into, indoors);
            copy.dispose();
          } else add(flat, world, material_of(o), named, o.renderOrder, into, indoors);
        }
        if (flat !== o.geometry) flat.dispose();
        return;
      }
      const ground = named === "terrain" ? seabed(o.geometry, o.matrixWorld.elements[13]) : dryDeck(o.geometry, named, o.matrixWorld.elements[13]);
      add(ground, o.matrixWorld, material_of(o), named, o.renderOrder, into, indoors);
      if (ground !== o.geometry) ground.dispose();
    });
  };
  // (What has been cut is in the tiles: the page's own copy of it goes, or a district's rooms no longer fit beside it
  // -- 32 GB were not enough for one tile's on 29 December. The doors stay: the rooms ask where they are.)
  const cutAway = new THREE.BufferGeometry(); cutAway.setAttribute("position", new THREE.BufferAttribute(new Float32Array(0), 3));
  const letGo = (root) => root?.traverse((o) => { if (o.isMesh && o.geometry) o.geometry = cutAway; });
  const full = () => { const m = process.memoryUsage(); return `${(m.rss / 1e9).toFixed(1)} GB held, ${(m.arrayBuffers / 1e9).toFixed(1)} of it arrays`; };
  console.log(`before the cut: ${full()}`);
  for (const root of roots) if (!roomGroups.includes(root)) { cutRoot(root); if (only && root !== doorRoot) letGo(root); }
  console.log(`after the cut: ${full()}`);
  if (wallWindows) for (const trim of wallWindows.trim(nearWanted || undefined)) { cutRoot(trim); trim.geometry.dispose(); }
  console.log(`crowns lifted over the walk: ${crownsLifted} (each of a tree's parts counted)`);
  try { mkdirSync(OUT, { recursive: true }); writeFileSync(resolve(OUT, "tree-lines.json"), JSON.stringify(globalThis.kerbsideTreeLines?.() || null)); } catch (error) { console.warn("the trees' lines were not written", error); }
  console.log(`${meshes} meshes cut into ${tiles.size} tiles, ${triangles} triangles; ${degenerateDropped} zero-area placeholders excluded`);
  // Ground and paint, from the object catalogue, in the page's depth order.
  const roles = surfaceRoles(stats, catalogue);
  const layered = Object.entries(roles).filter(([, r]) => r.layer);
  const heights = layered.map(([, r]) => r.height_m).filter(Boolean);
  const groundLayers = { contract: "rvt-v1", catalogue_version: catalogue.version, up: 0.9, stack_m: 1.0,
    height_m: heights.length ? [Math.min(...heights.map((h) => h[0])), Math.max(...heights.map((h) => h[1]))] : null,
    surfaces: roles, stacked_ground_triangles: 0, paint_rvt_triangles: 0, paint_geometry_triangles: 0 };
  console.log(`ground layers: ${layered.filter(([, r]) => r.layer === "ground").map(([s, r]) => `${s}@${r.priority}`).join(", ")}`);
  console.log(`paint layers: ${layered.filter(([, r]) => r.layer === "paint").map(([s, r]) => `${s}@${r.priority}`).join(", ")}`);

  const exporter = new GLTFExporter();
  // Each picture's name (kx_<its pixels' hash>) on its texture and image: three's exporter
  // writes none, and Unreal names the texture it imports by it (setup_world share_pictures).
  exporter.register((writer) => ({
    writeTexture(map, def) {
      if (!map.name) return;
      def.name = map.name;
      const image = writer.json.images?.[def.source];
      if (image) image.name = map.name;
    },
  }));
  const manifest = { schema_version: 2, geometry_contract: "active-nondegenerate-v1", region: REGION || "sf-corridor", tile_m: TILE_M, frame,
                     ground_layers: groundLayers, rooms: roomStats,
                     renderer_sha256: PAGE_SHA,
                     units: "metres, y up (glTF); the importer turns it z up",
                     degenerate_dropped: degenerateDropped, duplicate_faces_dropped: 0, tiles: [], surfaces: {} };
  mkdirSync(resolve(OUT, "tiles"), { recursive: true });
  mkdirSync(resolve(OUT, "grass"), { recursive: true });
  mkdirSync(resolve(OUT, "extras"), { recursive: true });
  // The lanes people, bikes and cars move along, for Unreal's ZoneGraph (crowd_setup.py).
  { const lanes = lanesFromWays(k.DATA.ways, frame);
    const text = JSON.stringify({ schema: "kerbside.lanes/1", units: "glTF metres: x east, z south; heights from the ground in Unreal", lanes });
    writeFileSync(resolve(OUT, "lanes.json"), text);
    manifest.lanes = { file: "lanes.json", count: lanes.length, sha256: createHash("sha256").update(text).digest("hex") }; }
  //: One tile written, and let go: a district's tiles are never all held at once.
  let wroteNow = 0;
  const written = new Set();
  const partial = resolve(OUT, "manifest.partial.json");
  if (RESUME && existsSync(partial)) {
    const before = JSON.parse(readFileSync(partial, "utf8"));
    // (The surfaces the kept tiles counted, rooms' "inside:" ones among them: the import checks
    // every slot against them.)
    for (const [name, n] of Object.entries(before.surfaces || {})) manifest.surfaces[name] = Math.max(manifest.surfaces[name] || 0, n);
    for (const [id, spec] of Object.entries(before.skins || {})) skins[id] ||= spec;
    for (const t of before.tiles || []) {
      if (!existsSync(resolve(OUT, t.file))) continue;
      const key = `${t.ix}:${t.iz}`;
      if (only && !only.has(key)) continue;
      manifest.tiles.push(t); written.add(key); tiles.delete(key);
      roomPlan?.byTile?.delete(key);
    }
    console.log(`resume: ${written.size} tiles kept from the last run`);
  }
  const windows = windowAudit();
  //: One bucket's parts as the one mesh it is written as.
  function drawnBucket(key, matKey, bucket) {
    const flat = mergeGeometries(alignAttributes(bucket.geometries), false);
    if (!flat) throw new Error(`tile ${key} ${matKey}: parts would not merge`);
    // Indexed, with shared vertices found again: the page's merged surfaces repeat every
    // vertex per triangle, and a tile of them is three times the size it needs to be.
    const merged = exactIndex(flat);
    manifest.duplicate_faces_dropped += deduplicateFaces(merged);
    flat.dispose();
    // Window glass stays see-through (alpha blend), so the rooms behind it are seen; every other
    // surface is opaque, as before.
    // (A shop's glass too: exported opaque, every furnished shop was hidden behind its front.)
    // (Its sign is not glass: its picture cuts it out. Sent see-through, Nanite could not draw it.)
    const glass = Boolean(bucket.material?.transparent) && (archetypeOf(bucket.surface, catalogue) === "building.window" || (/storefront|glass/.test(bucket.surface) && !/sign/.test(bucket.surface)));
    const material = new THREE.MeshStandardMaterial({
      // Ground and RVT paint carry their colour per vertex (layerTile): the material is white.
      color: bucket.baked ? 0xffffff : bucket.colour, ...finishOf(bucket.material),
      vertexColors: Boolean(merged.getAttribute("color")), transparent: Boolean(glass), opacity: glass ? Math.max(0.15, Math.min(0.6, bucket.material.opacity ?? 0.35)) : 1,
      side: THREE.DoubleSide,
      // Its picture, and a cut-out's edge (a picket fence's gaps, a leaf): alphaTest kept.
      map: bucket.map && merged.getAttribute("uv") ? exportedPicture(bucket.map, bucket.material, glass) : null,
      alphaTest: bucket.material?.alphaTest || (!glass && bucket.map && cutsPicture(bucket.material, bucket.map) ? 0.5 : 0),
    });
    material.name = skinnedName(bucket.surface, bucket.skin);
    windows.note(bucket.surface, bucket.material, merged.index.count / 3, bucket.surface === "window" && !glass);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `${bucket.surface}`;
    mesh.userData = { surface: bucket.surface, material_key: matKey };
    return { merged, mesh };
  }
  //: A leaf's own file (doors/leaf_<key>.glb), written the first time a door of it is met: a made
  //: door's by every door of its kind and finish, a shop's by its own.
  const leafFiles = new Map();
  async function writeLeaf({ key, at, u, scale, meshes: parts }) {
    if (leafFiles.has(key)) return leafFiles.get(key);
    const frame = new THREE.Matrix4().fromArray(intoLeaf(at, u, scale)), into = `leaf:${key}`;
    for (const o of parts) add(o.geometry, frame.clone().multiply(o.matrixWorld), material_of(o), o.userData.surface || "door:wood", 0, into);
    const scene = new THREE.Scene(), surfaces = {}, buckets = tiles.get(into);
    tiles.delete(into);
    if (!buckets) { leafFiles.set(key, null); return null; }
    let triangles = 0;
    for (const [matKey, bucket] of buckets) {
      const { merged, mesh } = drawnBucket(into, matKey, bucket);
      const n = merged.index.count / 3;
      surfaces[bucket.surface] = (surfaces[bucket.surface] || 0) + n; triangles += n;
      scene.add(mesh);
    }
    const glb = Buffer.from(await exporter.parseAsync(scene, { binary: true, onlyVisible: true, includeCustomExtensions: false, maxTextureSize: DRAWN_MAX_PX }));
    // (Its hash in its name: two exports' leaves of one kind are the same to a hair, not to a byte.)
    const sha256 = createHash("sha256").update(glb).digest("hex"), file = `doors/leaf_${key}_${sha256.slice(0, 8)}.glb`;
    writeFileSync(resolve(OUT, file), glb);
    const entry = { file, triangles, surfaces, bytes: glb.byteLength, sha256 };
    leafFiles.set(key, entry);
    return entry;
  }
  //: A tile's doors (doors.mjs): each where it hangs, how it swings, and what is behind it.
  //: The doorways a tile's walls are cut to: every door with rooms behind it.
  function doorwaysOf(key) {
    const out = [], box = new THREE.Box3();
    for (const e of roomPlan?.byTile?.get(key) || []) if (e.exportRooms) for (const { door, kind, leaves } of roomPlan.doors.get(String(e.way.osm_id)) || []) {
      if (kind === "gate" || door.atGrade) continue;
      const row = doorRow({ id: "", building: "", kind, state: "", door, floorY: 0, leaves });
      box.makeEmpty(); for (const l of leaves) for (const m of l.meshes) box.union(new THREE.Box3().setFromObject(m));
      if (box.max.y - row.at[1] > 1.5) out.push({ at: row.at, into: row.into, width: row.width, height: Math.min(3.2, box.max.y - row.at[1]) });
    }
    return out;
  }
  //: A bucket's triangles through ``cut`` (data, stride, its geometry's box) -> the new ones or null,
  //: each vertex's own numbers (its picture's place, its colour) kept in step.
  function recut(bucket, cut) {
    let n = 0;
    bucket.geometries = bucket.geometries.map((g) => {
      const names = Object.keys(g.attributes), wide = names.map((name) => g.getAttribute(name).itemSize), p = g.getAttribute("position");
      if (names[0] !== "position" || g.index) return g;
      g.computeBoundingBox();
      const stride = wide.reduce((a, w) => a + w, 0);
      const got = cut(() => {
        const data = new Float64Array(p.count * stride);
        let from = 0;
        names.forEach((name, j) => { const a = g.getAttribute(name).array; for (let i = 0; i < p.count; i += 1) for (let c = 0; c < wide[j]; c += 1) data[i * stride + from + c] = a[i * wide[j] + c]; from += wide[j]; });
        return data;
      }, stride, g.boundingBox);
      if (!got) return g;
      n += 1;
      const out = new THREE.BufferGeometry(), count = got.length / stride;
      let from = 0;
      names.forEach((name, j) => {
        const was = g.getAttribute(name), array = new was.array.constructor(count * wide[j]);
        for (let i = 0; i < count; i += 1) for (let c = 0; c < wide[j]; c += 1) array[i * wide[j] + c] = got[i * stride + from + c];
        out.setAttribute(name, new THREE.BufferAttribute(array, wide[j], was.normalized)); from += wide[j];
      });
      out.userData = g.userData;
      return out;
    }).filter((g) => g.getAttribute("position").count);
    return n;
  }
  //: The doorways cut out of a bucket's walls (doors.mjs cutDoorway).
  function cutWalls(bucket, doorways, thick = undefined) {
    recut(bucket, (read, stride, b) => {
      const near = doorways.filter(({ at }) => at[0] > b.min.x - 2 && at[0] < b.max.x + 2 && at[2] > b.min.z - 2 && at[2] < b.max.z + 2 && at[1] < b.max.y && at[1] + 3 > b.min.y);
      if (!near.length) return null;
      let data = read(), cut = false;
      for (const d of near) { const got = cutDoorway(data, stride, d, { thick }); if (got) { data = got; cut = true; doorsCut += 1; } }
      return cut ? data : null;
    });
  }
  //: The ground taken out of the tile's houses with rooms (house_ground.mjs): over their floors.
  function clearFloors(key, buckets) {
    // (--ground-only builds no rooms: their floors are the ones a whole export wrote down, house_floors.py.
    // Without them the walk and the yard ran on through every shop and home, over its floor, 2026-12-28.)
    // (A house over the line to the next square is cleared in both; its rooms are the one's its middle is in.)
    const built = (roomPlan?.byTile?.get(key) || []).map((e) => ({ e, floor: e.exportRooms?.floor })), own = new Set(built.map((r) => r.e));
    const rows = [...built, ...(houseFloors?.get(key) || []).filter((r) => !own.has(r.e))];
    const houses = housesToClear(rows.map(({ e, floor }) => ({ floor, ring: e.local, garages: (e.way.garages || []).map((g) => g._frame) })), GARAGE.recess_m + DOOR_CLEAR_M);
    groundLayers.houses_cleared = (groundLayers.houses_cleared || 0) + houses.length;
    let n = 0;
    if (houses.length) for (const [matKey, bucket] of buckets) {
      if (bucket.inside || !GROUND_INDOORS.test(bucket.surface)) continue;
      n += recut(bucket, (read, stride, b) => {
        const near = houses.filter((h) => h.box[0] < b.max.x && h.box[2] > b.min.x && h.box[1] < b.max.z && h.box[3] > b.min.z && h.floor - 0.05 < b.max.y);
        return near.length ? cutGround(read(), stride, near) : null;
      });
      if (!bucket.geometries.length) buckets.delete(matKey);
    }
    return n;
  }
  let doorsCut = 0;
  async function writeDoors(key, glb, roomsGlb) {
    const list = roomPlan?.byTile?.get(key) || [], doors = [], leaves = {}, rooms = {}, solids = {};
    mkdirSync(resolve(OUT, "doors"), { recursive: true });
    for (const e of list) {
      const id = String(e.way.osm_id), R = e.exportRooms;
      if (R) rooms[id] = { floor: +Number(R.floor).toFixed(3), lights: R.lights };
      if (R && e.exportSolids) solids[id] = e.exportSolids;
      delete e.exportSolids;
      for (const [i, { door, kind, leaves: hung }] of (roomPlan.doors.get(id) || []).entries()) {
        const drawn = [];
        for (const l of hung) { const file = await writeLeaf(l); if (file) { leaves[l.key] = file; drawn.push(l); } }
        if (!drawn.length) continue;
        const state = kind === "gate" ? "opens" : doorState({ atGrade: door.atGrade, rooms: Boolean(R), cut: true, shell: kind === "shop" && tradeOf(cityRules(), e.way).shell });
        doors.push(doorRow({ id: `${id}/${i}`, building: id, kind, state, door, floorY: R?.floor ?? drawn[0].at[1], leaves: drawn }));
      }
    }
    if (!doors.length) return null;
    // Whether a walker the size of Unreal's gets in at each (check_doors.mjs): one that does not --
    // rooms laid across it, a stair with no floor at its head -- stays shut, and says so.
    const states = settle(checkDoors({ rooms, doors }, glb, roomsGlb, catalogue));
    const text = JSON.stringify({ schema: "kerbside.doors/1", units: "glTF metres: x east, z south, y up; yaw degrees, x towards z",
      basis: "the page's own doors (module 24): a leaf's frame has its hinge at nought, x along it; scale is along the leaf",
      solids: "what stands in the rooms: boxes [x, y, z, wide, high, deep] about their middle, turned by yaw (radians, x towards z)", leaves, rooms, doors, stands: solids });
    const file = `doors/tile_${key.replace(":", "_")}.json`;
    writeFileSync(resolve(OUT, file), text);
    return { file, leaves: Object.values(leaves).map((l) => l.file), count: doors.length, states, sha256: createHash("sha256").update(text).digest("hex") };
  }
  async function writeTile(key) {
    const buckets = tiles.get(key);
    if (!buckets || written.has(key)) return;
    written.add(key);
    const scene = new THREE.Scene(), insideScene = new THREE.Scene();
    const [ix, iz] = key.split(":").map(Number);
    let tileTris = 0, insideTris = 0;
    const cleared = clearFloors(key, buckets);
    const grass = tileSods(key, buckets);
    pavePavementPits(key, buckets, roles, groundLayers);
    closePavementSeams(key, buckets, roles, groundLayers);
    if (GROUND_ONLY) for (const [matKey, bucket] of [...buckets]) if (GROUND_READS.test(bucket.surface)) { for (const g of bucket.geometries) g.dispose(); buckets.delete(matKey); }
    const rvtNonWriters = layerTile(buckets, roles, groundLayers);
    const lines = takeLines(buckets);
    const surfaces = {};
    let spawn = null;
    const doorways = doorwaysOf(key), ways = (roomPlan?.byTile?.get(key) || []).flatMap((e) => { const w = e.exportWays || []; delete e.exportWays; return w; });
    if (ways.length) console.log(`  ${ways.length} inside walls across a front door cut to a doorway`);
    for (const [matKey, bucket] of buckets) {
      if (doorways.length && !bucket.inside && WALL.test(bucket.surface)) cutWalls(bucket, doorways);
      if (ways.length && bucket.inside && bucket.surface === "room_structure") cutWalls(bucket, ways, INNER_WAY.thick / 2 + 0.02);
      const { merged, mesh } = drawnBucket(key, matKey, bucket);
      if (bucket.inside) insideScene.add(mesh); else scene.add(...cellsOf(mesh));
      if (bucket.inside) { insideTris += merged.index.count / 3; manifest.surfaces[`inside:${bucket.surface}`] = (manifest.surfaces[`inside:${bucket.surface}`] || 0) + merged.index.count / 3; continue; }
      if (!spawn && bucket.surface === "road") {
        const positions = merged.getAttribute("position");
        const ids = [merged.index.getX(0), merged.index.getX(1), merged.index.getX(2)];
        spawn = ["x", "y", "z"].map((_, axis) => ids.reduce((sum, id) => sum + positions.array[id * 3 + axis], 0) / 3);
      }
      const n = merged.index.count / 3;
      tileTris += n;
      surfaces[bucket.surface] = (surfaces[bucket.surface] || 0) + n;
      manifest.surfaces[bucket.surface] = (manifest.surfaces[bucket.surface] || 0) + n;
    }
    const glb = await exporter.parseAsync(scene, { binary: true, onlyVisible: true, includeCustomExtensions: false, maxTextureSize: DRAWN_MAX_PX });
    const name = `tile_${ix}_${iz}.glb`;
    writeFileSync(resolve(OUT, "tiles", name), Buffer.from(glb));
    let roomsEntry = null, roomsFile = null;
    if (insideScene.children.length) {
      const roomsGlb = await exporter.parseAsync(insideScene, { binary: true, onlyVisible: true, includeCustomExtensions: false, maxTextureSize: DRAWN_MAX_PX });
      const file = `rooms/${name}`;
      mkdirSync(resolve(OUT, "rooms"), { recursive: true });
      roomsFile = Buffer.from(roomsGlb);
      writeFileSync(resolve(OUT, file), roomsFile);
      roomsEntry = { file, triangles: insideTris, bytes: roomsGlb.byteLength, sha256: createHash("sha256").update(Buffer.from(roomsGlb)).digest("hex") };
    }
    const x0 = ix * TILE_M, z0 = iz * TILE_M;
    const lonlat = frame ? [[frame.mid_lon + x0 / frame.metres_per_lon, frame.mid_lat - z0 / frame.metres_per_lat],
                            [frame.mid_lon + (x0 + TILE_M) / frame.metres_per_lon, frame.mid_lat - (z0 + TILE_M) / frame.metres_per_lat]] : null;
    let grassEntry = null;
    if (grass.count) {
      const file = `grass/${name.replace(/\.glb$/, ".sods")}`;
      writeFileSync(resolve(OUT, file), grass.data);
      grassEntry = { file, count: grass.count, sha256: createHash("sha256").update(grass.data).digest("hex"),
        basis: "inferred lawn cover on park/yard ground, off hard surfaces; not surveyed plants" };
    }
    let linesEntry = null;
    if (lines.length) {
      const text = JSON.stringify({ schema: "kerbside.street_lines/1", units: "glTF metres, y up; width metres; colour linear",
        basis: "the page's painted lines, ended at stop lines and cut out of junctions; gaps: the points after which a broken line lays no paint", lines });
      const file = `lines/${name.replace(/\.glb$/, ".json")}`;
      mkdirSync(resolve(OUT, "lines"), { recursive: true });
      writeFileSync(resolve(OUT, file), text);
      linesEntry = { file, count: lines.length, strokes: lines.reduce((n, l) => n + l.gaps.length + 1, 0), sha256: createHash("sha256").update(text).digest("hex") };
    }
    const doorsEntry = await writeDoors(key, Buffer.from(glb), roomsFile);
    let extrasEntry = null;
    const found = extras.get(key);
    if (found && (found.lamps.length || found.trees.length || found.spots.length || found.signals.length)) {
      const text = JSON.stringify({ schema: "kerbside.tile_extras/1", units: "glTF metres, y up; yaw degrees about up",
        lamps: "x, y, z, colour, lumens", trees: "x, base y, z, yaw, height, crown radius, kind, the survey's facts", spots: "x, y, z, yaw, archetype, uses",
        signals: "x, y, z, yaw (radians: the lens faces (sin yaw, cos yaw) in x, z), lens (0 red, 1 amber, 2 green)", ...found });
      const file = `extras/${name.replace(/\.glb$/, ".json")}`;
      writeFileSync(resolve(OUT, file), text);
      extrasEntry = { file, lamps: found.lamps.length, trees: found.trees.length, spots: found.spots.length, signals: found.signals.length,
                      sha256: createHash("sha256").update(text).digest("hex") };
    }
    manifest.tiles.push({ file: `tiles/${name}`, ix, iz, extras: extrasEntry, x0, z0, x1: x0 + TILE_M, z1: z0 + TILE_M, corners_lonlat: lonlat,
                          triangles: tileTris, surfaces, rvt_non_writers: rvtNonWriters, bytes: glb.byteLength, spawn_gltf_m: spawn, grass: grassEntry, lines: linesEntry, rooms: roomsEntry, doors: doorsEntry,
                          sha256: createHash("sha256").update(Buffer.from(glb)).digest("hex") });
    if (doorsEntry) console.log(`  doors ${key}: ${JSON.stringify(doorsEntry.states)}, ${doorsCut} walls cut to a doorway, ground cut out of the houses in ${cleared} pieces`);
    console.log(`  ${name}: ${tileTris} triangles, ${(glb.byteLength / 1e6).toFixed(1)} MB${roomsEntry ? `; rooms ${insideTris} triangles, ${(roomsEntry.bytes / 1e6).toFixed(1)} MB` : ""}`);
    tiles.delete(key);
    for (const b of buckets.values()) for (const g of b.geometries) g.dispose();
    // (All of the manifest so far, so the tiles written can be tried in Unreal while the rest go on.)
    writeFileSync(partial, JSON.stringify({ ...manifest, skins }));
    await Promise.all(pictureLoads.splice(0));
    // (KERBSIDE_TILES_A_RUN: so many tiles, then out with 75, to be run again with --resume. What a run
    // holds grows with every tile, to 22 GB by the third, and the Mac's disk filled with its swap.)
    wroteNow += 1;
    if (process.env.KERBSIDE_TILES_A_RUN && wroteNow >= +process.env.KERBSIDE_TILES_A_RUN && tiles.size) { console.log(`${wroteNow} tiles this run, ${tiles.size} to go`); process.exit(75); }
  }
  // Each tile's rooms (roomsByTile), the tile written as soon as they are in; then every tile with
  // no buildings of its own.
  if (roomPlan?.byTile) roomStats = await roomsByTile(globalThis.kerbsideRoomBuild, roomPlan, cutRoot, writeTile);
  manifest.rooms = roomStats;
  // What the surfaces are made of (skinOf), and how much of the world each covers.
  manifest.skins = Object.fromEntries(Object.entries(skins).sort().map(([id, spec]) => [id, { ...spec, triangles: skinTriangles.get(id) || 0 }]));
  console.log(`skins: ${Object.keys(skins).length}; colours the page does not read: ${coloursUnread} meshes; ground cut at the city's edge: ${cityEdgeCuts} meshes`);
  console.log(`rooms: ${JSON.stringify(roomStats)}; store files ${JSON.stringify(storeStats)}`);
  let mb = 0, tried = 0;
  for (const key of [...tiles.keys()].sort()) {
    const min = (performance.now() - t0) / 60000;
    if (min > UNTIL_MIN || mb > MOST_MB) { console.log(`stopped at ${min.toFixed(0)} minutes and ${mb.toFixed(0)} MB: ${tiles.size} tiles not written`); break; }
    await writeTile(key);
    const t = manifest.tiles.find((q) => `${q.ix}:${q.iz}` === key);
    mb += (t?.bytes || 0) / 1e6; tried += 1;
    // (The first two are the check of the rest: when neither has a road, walk and kerb the ground is not in.
    // One alone may be a piece of shore.)
    if (GROUND_ONLY && tried === 2 && manifest.tiles.every((q) => !["road", "walk", "kerb"].every((n) => q.surfaces[n] > 100))) { console.error(`the first two tiles are not whole: ${JSON.stringify(manifest.tiles.map((q) => q.surfaces))}`); process.exit(3); }
  }
  // Where the sea and ponds are, for Unreal's water bodies (the page's own water is left out).
  writeWater(OUT, manifest.tiles, manifest);
  manifest.tiles.sort((a, b) => a.file.localeCompare(b.file));
  writeFileSync(resolve(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
  // No window may be only a picture on a wall (docs/152).
  const paintedOn = windows.failures();
  if (paintedOn.length) throw new Error(`windows painted on walls:\n  ${paintedOn.join("\n  ")}`);
  console.log(`no window is painted on a wall: ${windows.count.glass} triangles of glass, ${windows.count.frames} of frames and mouldings`);
  console.log(`wrote ${manifest.tiles.length} tiles to ${OUT} in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

//: One tile's ground and paint, made ready for Unreal's ground RVT (ground_layers.mjs): ground
//: and RVT paint take their colour per vertex (RGBA, linear), ground marks where it is stacked
//: (alpha 0), and paint that is stacked or does not face up moves to "<surface>:geometry",
//: which is drawn as the mesh it always was.
const SUNKEN_LIFT_M = 0.006;
//: A line's segments as thin wires: three-sided, WIRE_M across, open at the ends.
const WIRE_M = 0.026;
export function wireGeometry(lines, wanted = null) {
  const from = lines.geometry.getAttribute("position"), index = lines.geometry.index, n = index ? index.count : from.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), way = new THREE.Vector3(), side = new THREE.Vector3(), over = new THREE.Vector3(), out = [];
  for (let i = 0; i + 1 < n; i += 2) {
    a.fromBufferAttribute(from, index ? index.getX(i) : i).applyMatrix4(lines.matrixWorld);
    b.fromBufferAttribute(from, index ? index.getX(i + 1) : i + 1).applyMatrix4(lines.matrixWorld);
    if (!(a.distanceTo(b) > 0.01) || (wanted && !wanted((a.x + b.x) / 2, (a.z + b.z) / 2))) continue;
    way.subVectors(b, a).normalize();
    side.set(-way.z, 0, way.x);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize(); over.crossVectors(side, way).normalize();
    const ring = [0, 1, 2].map((k) => { const t = k * Math.PI * 2 / 3; return [side, over].map((v, j) => v.clone().multiplyScalar((j ? Math.sin(t) : Math.cos(t)) * WIRE_M / 2)).reduce((p, q) => p.add(q)); });
    for (let k = 0; k < 3; k += 1) {
      const p = ring[k], q = ring[(k + 1) % 3];
      for (const [end, r] of [[a, p], [b, q], [b, p], [a, p], [a, q], [b, q]]) out.push(end.x + r.x, end.y + r.y, end.z + r.z);
    }
  }
  if (!out.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(out), 3));
  return g;
}

//: The low concrete left showing beside a walk, paved at the walk's height (pavement_pits.mjs):
//: one more part of the walk's own bucket, its squares cut as the walk's are.
const PIT_LOW = /^walk(_fill)?_underlay$/, PIT_HOUSE = /^(building|house_shell|hero:|garage)/;
function pavePavementPits(key, buckets, roles, totals) {
  const [ix, iz] = key.split(":").map(Number), box = [ix * TILE_M, iz * TILE_M, (ix + 1) * TILE_M, (iz + 1) * TILE_M];
  const lists = { low: [], walks: [], other: [], houses: [] };
  let into = null, most = 0;
  for (const b of buckets.values()) {
    if (b.inside) continue;
    const surface = baseName(b.surface), ground = roles[b.surface]?.layer === "ground";
    const kind = PIT_HOUSE.test(surface) ? "houses" : !ground ? null : PIT_LOW.test(surface) ? "low" : /^walk(_narrow)?$/.test(surface) ? "walks" : "other";
    if (!kind || (kind === "other" && /^(terrain|tile|perimeter|nature_terrain|road_edge_underlay|island_underlay)/.test(surface))) continue;
    let n = 0;
    for (const g of b.geometries) {
      if (g.index) throw new Error(`tile ${key}: ${b.surface} is indexed; its pits cannot be read`);
      lists[kind].push(g.getAttribute("position").array); n += g.getAttribute("position").count;
    }
    if (kind === "walks" && surface === "walk" && squaresOf(b.material) && n > most) { most = n; into = b; }
  }
  if (!into || !lists.low.length) return;
  const triangulate = (outer, holes) => THREE_REAL.ShapeUtils.triangulateShape(outer.map((p) => new THREE_REAL.Vector2(...p)), holes.map((l) => l.map((p) => new THREE_REAL.Vector2(...p))));
  const got = pavePits({ ...lists, box, triangulate });
  if (!got.pits) return;
  const g = new THREE_REAL.BufferGeometry(), like = into.geometries[0], count = got.position.length / 3;
  g.setAttribute("position", new THREE_REAL.BufferAttribute(got.position, 3));
  cutSquares(g, [0, count], squaresOf(into.material));
  g.computeVertexNormals();
  squaresUv(g, squaresOf(into.material));
  for (const name of Object.keys(g.attributes)) if (!like.getAttribute(name)) g.deleteAttribute(name);
  for (const [name, a] of Object.entries(like.attributes)) if (!g.getAttribute(name)) g.setAttribute(name, new THREE_REAL.BufferAttribute(new Float32Array(g.getAttribute("position").count * a.itemSize).fill(name === "color" ? 1 : 0), a.itemSize));
  into.geometries.push(g);
  totals.pavement_pits = (totals.pavement_pits || 0) + got.pits;
  totals.pavement_pits_m2 = Math.round(((totals.pavement_pits_m2 || 0) + got.m2) * 100) / 100;
  console.log(`tile ${key}: ${got.pits} pits in the pavement paved, ${got.m2.toFixed(0)} m2; the largest ${JSON.stringify(got.patches.sort((p, q) => q.m2 - p.m2).slice(0, 3))}`);
}

//: What a seam in the pavement shows (pavement_seams.mjs): the road under it, the low layers. Any
//: other ground there was laid on purpose.
const SEAM_SHOWS = /^(road|terrain|tile|perimeter|nature_terrain)|underlay|gutter/;
function closePavementSeams(key, buckets, roles, totals) {
  const [ix, iz] = key.split(":").map(Number), box = [ix * TILE_M, iz * TILE_M, (ix + 1) * TILE_M, (iz + 1) * TILE_M];
  const walks = [], laid = [];
  for (const b of buckets.values()) {
    if (b.inside || roles[b.surface]?.layer !== "ground") continue;
    const surface = baseName(b.surface), walk = /^walk(_narrow)?$/.test(surface);
    if (!walk && SEAM_SHOWS.test(surface)) continue;
    for (const g of b.geometries) {
      if (g.index) throw new Error(`tile ${key}: ${b.surface} is indexed; its seams cannot be read`);
      if (walk) walks.push({ position: g.getAttribute("position").array, g, bucket: b }); else laid.push(g.getAttribute("position").array);
    }
  }
  if (!walks.length) return;
  const got = closeSeams({ walks, laid, box }), byPart = new Map();
  for (const piece of got.pieces) { if (!byPart.has(piece.part)) byPart.set(piece.part, []); byPart.get(piece.part).push(piece); }
  for (const [n, pieces] of byPart) {
    const { g, bucket } = walks[n], from = Object.fromEntries(Object.entries(g.attributes).map(([name, a]) => [name, a]));
    const made = seamAttributes(pieces, from), piece = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(from)) piece.setAttribute(name, new THREE.BufferAttribute(new a.array.constructor(made[name]), a.itemSize, a.normalized));
    bucket.geometries.push(piece);
  }
  totals.pavement_seams = (totals.pavement_seams || 0) + got.gaps;
  totals.pavement_seams_m2 = Math.round(((totals.pavement_seams_m2 || 0) + got.m2) * 100) / 100;
}

function layerTile(buckets, roles, totals) {
  const role = (surface) => roles[surface]?.layer || null;
  const groundBuckets = [...buckets.values()].filter((b) => role(b.surface) === "ground");
  const parts = (list) => list.flatMap((b) => b.geometries.map((g) => ({ position: g.getAttribute("position").array, terrain: roles[b.surface].terrain })));
  const grid = groundGrid(parts(groundBuckets));
  // Ground under something (a freeway, a hill over a tunnel) is covered: it draws its own colour
  // (alpha 0). A surface mostly covered here (a tunnel) writes nothing into the RVT in this tile.
  const covered = new Map(), share = new Map();
  for (const b of groundBuckets) for (const g of b.geometries) {
    const c = trianglesWhere(grid, g.getAttribute("position").array, coveredAt);
    covered.set(g, c);
    const s = share.get(b.surface) || [0, 0];
    s[0] += c.reduce((n, v) => n + v, 0); s[1] += c.length;
    share.set(b.surface, s);
  }
  const nonWriters = [...share].filter(([, [n, of]]) => of && n / of >= NON_WRITER_SHARE).map(([s]) => s).sort();
  // Every painted line in the tile: only another's paint, over or under, is in a paint's way. (The
  // ground is not: each pixel of it takes paint at its own height only, ground_setup GROUND_HLSL.
  // Judged by the ground, a crossing's end by a kerb was cut off along its triangles and drawn as
  // a mesh of its own over the road: a torn white edge, 2026-12-22.)
  const paints = groundGrid(parts([...buckets.values()].filter((b) => role(b.surface) === "paint")));
  const moved = new Map();
  for (const [matKey, bucket] of [...buckets]) {
    const layer = role(bucket.surface);
    if (!layer) continue;
    const material = bucket.material;
    const rgb = material?.color ? [material.color.r, material.color.g, material.color.b] : [0.5, 0.5, 0.5];
    const usesColour = Boolean(material?.vertexColors);
    const opacity = material?.transparent ? Math.max(0, Math.min(1, material.opacity ?? 1)) : 1;
    const kept = [];
    for (const g of bucket.geometries) {
      const p = g.getAttribute("position").array;
      if (layer === "ground") {
        const c = covered.get(g);
        totals.stacked_ground_triangles += c.reduce((n, v) => n + v, 0);
        bake(g, usesColour, rgb, (t) => (c[t] ? 0 : 1));
        kept.push(g);
        continue;
      }
      // Paint goes into the RVT where it faces up; where another level's paint lies over it as
      // well (a street under a bridge, both painted) the lower one stays the mesh it was.
      const over = trianglesWhere(grid, p, coveredAt), level = trianglesWhere(paints, p, otherLevelAt);
      const rvt = new Uint8Array(over.length);
      for (let t = 0; t < rvt.length; t += 1) rvt[t] = !(over[t] && level[t]) && facesUp(p, t * 9) ? 1 : 0;
      const keep = pick(g, rvt, 1), drop = pick(g, rvt, 0);
      if (drop) {
        const surface = `${bucket.surface}${GEOMETRY_SUFFIX}`;
        const key = `${surface}|${matKey.split("|").slice(1).join("|")}`;
        let target = moved.get(key);
        if (!target) moved.set(key, target = { geometries: [], surface, colour: bucket.colour, material, map: bucket.map, skin: bucket.skin });
        target.geometries.push(drop);
        totals.paint_geometry_triangles += drop.getAttribute("position").count / 3;
        if (!roles[surface]) roles[surface] = { ...roles[bucket.surface], layer: null, priority: null };
      }
      if (keep) {
        bake(keep, usesColour, rgb, () => opacity);
        kept.push(keep);
        totals.paint_rvt_triangles += keep.getAttribute("position").count / 3;
      }
      g.dispose();
    }
    bucket.geometries = kept;
    bucket.baked = true;
    if (!kept.length) buckets.delete(matKey);
  }
  for (const [key, bucket] of moved) buckets.set(key, bucket);
  return nonWriters;
}

//: The painted lines out of a tile's RVT paint, as lines (street_lines.mjs); what is not a line
//: stays in its bucket. Off with KERBSIDE_STREET_SPLINES=0.
function takeLines(buckets) {
  if (process.env.KERBSIDE_STREET_SPLINES === "0") return [];
  const lines = [];
  for (const [matKey, bucket] of [...buckets]) {
    if (bucket.surface !== "marking" || !bucket.baked || bucket.map) continue;
    const kept = [];
    for (const g of bucket.geometries) {
      const colour = g.getAttribute("color");
      const { strokes, rest } = strokesFrom(g.getAttribute("position").array, colour && (colour.normalized ? Float32Array.from(colour.array, (v) => v / 65535) : colour.array), colour?.itemSize);
      lines.push(...linesFrom(strokes));
      const left = pick(g, rest, 1);
      if (left) kept.push(left);
      g.dispose();
    }
    bucket.geometries = kept;
    if (!kept.length) buckets.delete(matKey);
  }
  return lines;
}

/** The pad under a field of play in a park, filed with the courts but laid in the park's own grass: a
 *  lawn. As a court it took the courts' paving, and since it lies a few centimetres from the park, now
 *  over it and now under, it broke up through the lawn in shards of another green. */
export const turfPad = (surface, material, grass = globalThis.__kerbsideGrass) =>
  surface === "court" && !!material?.map && !!grass && [...grass.values()].includes(material.map);

//: A traffic light's lens from its instance (module 20 addTrafficSignalHeads): where it is, the way it
//: faces (its own z, in radians) and which it is. Unreal lights it by the city's phases.
export function signalRecord(e, lens) {
  return [+e[12].toFixed(3), +e[13].toFixed(3), +e[14].toFixed(3), +Math.atan2(e[8], e[10]).toFixed(4), lens];
}
//: What the page does the first time it draws a thing (mesh.onBeforeRender: its poster fetched), done
//: for everything that waits on it. Returns how many.
export function askPictures(scene) {
  let n = 0;
  scene.traverse((o) => {
    if (!o.isMesh || !Object.hasOwn(o, "onBeforeRender")) return;
    try { o.onBeforeRender(); n += 1; } catch { /* (it wants a renderer: not a picture's) */ }
  });
  return n;
}
//: How rough and how metal a material is. A model that keeps them in a picture has factors of 1 and
//: 1 (a post box, a litter bin, a tree grate, a bench, a fountain), and the picture is not sent: each
//: was rough bare metal in Unreal, nearly black. The picture's own mean over it, then, which is the
//: thing itself where it is a palette of flat colours. (glTF: green is roughness, blue metal.)
const finishes = new Map();
export function finishOf(material, fallback = { roughness: 0.9, metalness: 0 }) {
  const rough = material?.roughness ?? fallback.roughness, metal = material?.metalness ?? fallback.metalness;
  if (!material?.metalnessMap && !material?.roughnessMap) return { roughness: rough, metalness: metal };
  if (!finishes.has(material.uuid)) {
    const mean = (map, channel) => {
      const image = map?.image;
      if (!image || !(image.width > 0)) return null;
      try {
        const data = typeof image.getContext === "function" ? image.getContext("2d").getImageData(0, 0, image.width, image.height).data : image.data;
        let sum = 0; const n = data.length / 4;
        for (let i = 0; i < n; i += 1) sum += data[i * 4 + channel];
        return n ? sum / n / 255 : null;
      } catch { return null; }
    };
    const r = mean(material.roughnessMap, 1), m = mean(material.metalnessMap, 2);
    finishes.set(material.uuid, { roughness: Math.max(0.05, rough * (r ?? 0.7)), metalness: metal * (m ?? 0.3) });
  }
  return finishes.get(material.uuid);
}
//: Chain link is wires the page's shader works out from where a point is (module 17
//: chainlinkMaterial): sent as it stood, every such fence was a solid sheet. A picture of the same
//: wires then, WIRE_REPEAT diamonds a side of WIRE_TILE_M, cut out, laid by the same place in the
//: world. (A little thicker than the wire's 4.8 mm: a mask keeps only whole pixels.)
const WIRE_REPEAT = 8, WIRE_TILE_M = WIRE_REPEAT / 14.142, WIRE_PX = 512, WIRE_SHOWN_M = 0.0065;
const wireLooks = new Map();
function wireLook(material) {
  if (!wireLooks.has(material.uuid)) {
    const canvas = createCanvas(WIRE_PX, WIRE_PX), ctx = canvas.getContext("2d"), step = WIRE_PX / WIRE_REPEAT;
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = WIRE_SHOWN_M / WIRE_TILE_M * WIRE_PX;
    // (Where the page's wires are: at the halves of its spacing.)
    for (let i = -WIRE_REPEAT; i < WIRE_REPEAT * 2; i += 1) for (const lean of [1, -1]) {
      const from = (i + 0.5) * step;
      ctx.beginPath(); ctx.moveTo(from - lean * 8, -8); ctx.lineTo(from + lean * (WIRE_PX + 8), WIRE_PX + 8); ctx.stroke();
    }
    const map = new THREE_REAL.Texture(canvas);
    map.wrapS = map.wrapT = THREE_REAL.RepeatWrapping; map.colorSpace = THREE_REAL.SRGBColorSpace;
    const look = material.clone(); look.userData = { ...material.userData };
    look.map = map; look.alphaTest = 0.5; look.transparent = false;
    wireLooks.set(material.uuid, look);
  }
  return wireLooks.get(material.uuid);
}
export function wireUv(g) {
  const p = g.getAttribute("position"), uv = new Float32Array(p.count * 2);
  for (let t = 0; t + 2 < p.count; t += 3) {
    const ux = p.getX(t + 1) - p.getX(t), uy = p.getY(t + 1) - p.getY(t), uz = p.getZ(t + 1) - p.getZ(t);
    const vx = p.getX(t + 2) - p.getX(t), vy = p.getY(t + 2) - p.getY(t), vz = p.getZ(t + 2) - p.getZ(t);
    let nx = uy * vz - uz * vy, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, nz) || 1; nx /= len; nz /= len;
    for (let k = t; k < t + 3; k += 1) { uv[k * 2] = (p.getX(k) * nz - p.getZ(k) * nx) / WIRE_TILE_M; uv[k * 2 + 1] = p.getY(k) / WIRE_TILE_M; }
    // (Near nought, which is where Unreal's meshes keep a uv finest: a whole number of tiles off.)
    const du = Math.floor(uv[t * 2]), dv = Math.floor(uv[t * 2 + 1]);
    for (let k = t; k < t + 3; k += 1) { uv[k * 2] -= du; uv[k * 2 + 1] -= dv; }
  }
  g.setAttribute("uv", new THREE_REAL.BufferAttribute(uv, 2));
}
//: The picture a material shows, when it has one that was drawn or read (a 1-px stand-in, an
//: empty texture or a picture never read is none).
function pictureOf(material) {
  const map = material?.map, image = map?.image;
  if (!image || !(image.width > 1) || !(image.height > 1)) return null;
  if (typeof image.getContext !== "function" && !(image instanceof CanvasImage) && !image.data) return null;
  return map;
}
//: A picture's one average colour (linear), as a THREE.Color.
const pictureMeans = new Map();
export function pictureMean(map) {
  if (!pictureMeans.has(map.uuid)) {
    const image = map.image, out = new THREE_REAL.Color(1, 1, 1);
    const data = typeof image.getContext === "function" ? image.getContext("2d").getImageData(0, 0, image.width, image.height).data : image.data;
    if (data?.length) {
      const sum = [0, 0, 0], n = data.length / 4, linear = Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c += 1) sum[c] += map.colorSpace === THREE_REAL.SRGBColorSpace ? linear[data[i + c]] : data[i + c] / 255;
      out.setRGB(sum[0] / n, sum[1] / n, sum[2] / n, THREE_REAL.LinearSRGBColorSpace);
    }
    pictureMeans.set(map.uuid, out);
  }
  return pictureMeans.get(map.uuid);
}
//: The side of the squares a tile's rooms are cut into (m): four to a tile's side.
const ROOM_CELL_M = 62.5;
const GROUND_LIKE = /^(road|walk|kerb|curb|crossing|marking|terrain|park|lawn|yard|parking_lot|driveway|median|plaza|tree_pit|beach|sand|inferred:|tactile|bus_zone|bike|waterworks)/;
//: What of it runs on through a house (its own steps and landing do not).
const GROUND_INDOORS = /^(?!inferred:stairs)(road|walk|kerb|curb|terrain|park|lawn|yard|front_walk|neutral_ground|service_yard|driveway|median|plaza|tree_pit|beach|sand|inferred:|footprint|island|tile$|perimeter)/;
const groundLike = (surface) => GROUND_LIKE.test(String(surface));
//: Whether the page shades a mesh round: its normals lean from its faces' own by more than a few
//: degrees at a good share of the corners looked at. (Not one laid down mirrored: its winding
//: turns with it, and its normals would then face in.)
export function roundShaded(g, material, matrix) {
  const normal = g.getAttribute("normal"), pos = g.getAttribute("position");
  if (!normal || material?.flatShading || (matrix && matrix.determinant() < 0)) return false;
  const faces = Math.floor(pos.count / 3), step = Math.max(1, Math.floor(faces / 200)) * 3;
  let looked = 0, leaning = 0;
  for (let t = 0; t + 2 < pos.count; t += step) {
    const ux = pos.getX(t + 1) - pos.getX(t), uy = pos.getY(t + 1) - pos.getY(t), uz = pos.getZ(t + 1) - pos.getZ(t);
    const vx = pos.getX(t + 2) - pos.getX(t), vy = pos.getY(t + 2) - pos.getY(t), vz = pos.getZ(t + 2) - pos.getZ(t);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz);
    if (!(len > 1e-12)) continue;
    for (let v = 0; v < 3; v += 1) {
      const mx = normal.getX(t + v), my = normal.getY(t + v), mz = normal.getZ(t + v), m = Math.hypot(mx, my, mz);
      if (!(m > 1e-6)) return false;
      const dot = (nx * mx + ny * my + nz * mz) / (len * m);
      if (dot < 0) return false;                // (faces wound the other way: as flat, both sides)
      looked += 1;
      if (dot < 0.9986) leaning += 1;           // three degrees
    }
  }
  return looked > 0 && leaning / looked > 0.25;
}
//: What a surface is made of, as the page's own shader has it (module 02): the photograph of its
//: kind (NEAR_SURFACE) and, on a building's wall, the pattern it is built in (WALL_RELIEF) --
//: which glTF has no place for, so every wall, fence, pole and footing reached Unreal as flat
//: colour. ``skins``: the numbers of each, by an id of eight hex digits; null where the page
//: lays nothing over it.
export const skins = {};
const skinTriangles = new Map();
const NEAR_FIELDS = ["tile_m", "mean", "relief", "photo", "detail", "scored"];
function skinOf(material) {
  const NS = globalThis.__kerbsideNearSurface, WR = globalThis.__kerbsideWallRelief;
  const kind = NS?.kindOf?.(material) || null, relief = WR?.of?.(material) || null;
  if (!kind && !relief) return null;
  const spec = { near: null, relief: null };
  if (kind) spec.near = { kind, ...Object.fromEntries(NEAR_FIELDS.filter((f) => NS.kinds[kind][f] !== undefined).map((f) => [f, NS.kinds[kind][f]])) };
  if (relief) spec.relief = relief;
  const id = createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 8);
  skins[id] ||= spec;
  return id;
}
//: A tile material's name: its surface, and its skin after "__kb" (letters and digits only, which
//: Unreal keeps in a slot's name; "x" ends it, so a counter Unreal appends is not read into it).
export const skinnedName = (surface, skin) => (skin ? `${surface}__kb${skin}x` : surface);
//: A sidewalk the page cuts into squares: its square's size (m), when the material is one.
function squaresOf(material) {
  const NS = globalThis.__kerbsideNearSurface, kind = NS?.kindOf?.(material);
  const near = kind && NS.kinds[kind];
  return near?.scored === "walk" ? { slab_m: near.slab_m || 0.9144 } : null;
}
//: The uvs Unreal's ground material reads a sidewalk's squares from (ground_setup SQUARES_HLSL):
//: ``uv`` a point's place along the squares' grid and across it within a block of SQUARES_BLOCK
//: squares, ``uv1`` which block (whole numbers, one for a triangle), out of SQUARES_WRAP squares,
//: after which their shades repeat. In two because Nanite keeps 14 bits of a uv: as one number past
//: two thousand a corner was out by up to an eighth of a square, and every joint ran crooked. The
//: grid is the page's own (NEAR_SURFACE.walkGrid: the nearest walk's way and origin in 6 m cells, and
//: the triangles laid where two ways meet); where no walk is near, the world's axes, as the page's own
//: fallback is a mesh's uvs. ``g.userData.frames``: the frame each triangle was cut to (cutSquares).
export const SQUARES_BLOCK = 32, SQUARES_WRAP = 1024;
function squaresUv(g, { slab_m }) {
  const pos = g.getAttribute("position"), frames = g.userData?.frames || [];
  const uv = new Float32Array(pos.count * 2), block = new Float32Array(pos.count * 2);
  // (Wrapped a triangle at a time, by its first corner: wrapped a point at a time, a triangle
  // across the line would stretch over a thousand squares.)
  const which = (a) => Math.floor(a / SQUARES_BLOCK), blocks = SQUARES_WRAP / SQUARES_BLOCK, wrapped = (k) => ((k % blocks) + blocks) % blocks;
  let bx = 0, bz = 0;
  for (let i = 0; i < pos.count; i += 1) {
    const [gx, gz] = placeIn(frames[(i / 3) | 0], pos.getX(i), pos.getZ(i), slab_m);
    if (i % 3 === 0) { bx = which(gx); bz = which(gz); }
    uv[i * 2] = gx - bx * SQUARES_BLOCK; uv[i * 2 + 1] = gz - bz * SQUARES_BLOCK;
    block[i * 2] = wrapped(bx); block[i * 2 + 1] = wrapped(bz);
  }
  g.setAttribute("uv", new THREE_REAL.BufferAttribute(uv, 2));
  g.setAttribute("uv1", new THREE_REAL.BufferAttribute(block, 2));
}
//: A pavement's geometry cut by its squares' frames, in place: only triangles ``start`` to ``end``, and of
//: those the ones ``near`` a tile being cut.
const squaresCut = { triangles: 0, cut: 0, made: 0, of: null, owner: null };
function cutSquares(g, [start, end], { slab_m }, near = null) {
  const pos = g.getAttribute("position"), keep = [], names = Object.keys(g.attributes), walkGrid = globalThis.__kerbsideNearSurface?.walkGrid, grid = gridOf(walkGrid);
  if (grid && squaresCut.of !== grid.frame) {
    squaresCut.of = grid.frame; squaresCut.owner = ownersOf(walkGrid, grid);
    console.log(squaresCut.owner ? "squares: each walk's own, told exactly" : "squares: whose they are told by the page's cells only");
  }
  for (let t = start; t < end; t += 3) if (!near || !Number.isFinite(pos.getX(t)) || near(pos.getX(t), pos.getZ(t))) keep.push(t);
  const kept = Object.fromEntries(names.map((name) => {
    const { array, itemSize } = g.getAttribute(name), out = new Float32Array(keep.length * 3 * itemSize);
    keep.forEach((t, k) => out.set(array.subarray(t * itemSize, (t + 3) * itemSize), k * 3 * itemSize));
    return [name, { array: out, itemSize }];
  }));
  const got = grid ? cutByFrames(kept, grid, slab_m, CUT, squaresCut.owner) : { attributes: Object.fromEntries(names.map((n) => [n, kept[n].array])), frames: [], cut: 0, count: keep.length * 3 };
  for (const name of names) g.setAttribute(name, new THREE_REAL.BufferAttribute(Float32Array.from(got.attributes[name]), kept[name].itemSize));
  g.userData = { ...g.userData, frames: got.frames };
  squaresCut.triangles += keep.length; squaresCut.cut += got.cut; squaresCut.made += got.count / 3;
}
//: The picture's repeat, offset and turn (texture.matrix) put into the uvs, so the tile's
//: material shows it with none (Unreal's glTF materials read no texture transform).
function bakePictureUv(g, map) {
  const uv = g.getAttribute("uv");
  if (!uv) return;
  if (map.matrixAutoUpdate) map.updateMatrix();
  const e = map.matrix.elements;
  if (e[0] === 1 && e[1] === 0 && e[3] === 0 && e[4] === 1 && e[6] === 0 && e[7] === 0) return;
  for (let i = 0; i < uv.count; i += 1) {
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, e[0] * u + e[3] * v + e[6], e[1] * u + e[4] * v + e[7]);
  }
}
//: A picture's name by what it shows (its pixels), so the same picture in tiles exported by
//: different runs is one texture in Unreal (setup_world shares it).
function pictureHash(image) {
  const hash = createHash("sha1").update(`${image.width}x${image.height}`);
  try {
    const canvas = typeof image.getContext === "function" ? image : shrunk(image, Math.max(image.width, image.height));
    hash.update(canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data);
  } catch { hash.update(String(Math.random())); }
  return hash.digest("hex").slice(0, 16);
}
//: Whether a picture's own alpha is part of what the page draws: cut by alphaTest, or blended
//: (``transparent``) with see-through pixels in it. A picture blended but not cut went out as a
//: JPEG, its gaps filled in: an arrow or a word on the road became the box it is drawn in.
const seeThrough = new Map();
function cutsPicture(material, map) {
  if (material?.alphaTest > 0) return true;
  if (!material?.transparent || !map?.image) return false;
  if (!seeThrough.has(map.uuid)) {
    const image = map.image;
    let found = false;
    try {
      const data = typeof image.getContext === "function" ? image.getContext("2d").getImageData(0, 0, image.width, image.height).data : image.data;
      for (let i = 3; data && i < data.length && !found; i += 4) found = data[i] < 128;
    } catch { /* (a picture that cannot be read back: as it is) */ }
    seeThrough.set(map.uuid, found);
  }
  return seeThrough.get(map.uuid);
}
//: The picture as a tile carries it: no transform left (bakePictureUv), wrapped as the page
//: wraps it; JPEG where nothing shows through, PNG where its alpha cuts the shape out.
const exportedPictures = new Map();
function exportedPicture(map, material, glass) {
  const cut = cutsPicture(material, map) || Boolean(glass);
  const key = `${map.uuid}|${cut}`;
  if (!exportedPictures.has(key)) {
    const t = new THREE_REAL.Texture(map.image);
    t.wrapS = map.wrapS; t.wrapT = map.wrapT; t.flipY = map.flipY;
    t.colorSpace = THREE_REAL.SRGBColorSpace;
    t.name = `kx_${pictureHash(map.image)}`;
    t.userData = { mimeType: cut ? "image/png" : "image/jpeg" };
    exportedPictures.set(key, t);
    // KERBSIDE_DUMP_PICTURES=<dir>: each picture as a file too, to look at.
    if (process.env.KERBSIDE_DUMP_PICTURES && typeof map.image.toBuffer === "function") {
      mkdirSync(process.env.KERBSIDE_DUMP_PICTURES, { recursive: true });
      writeFileSync(resolve(process.env.KERBSIDE_DUMP_PICTURES, `${String(material?.name || "m").replace(/[^a-z0-9]+/gi, "_")}_${t.name}.png`), map.image.toBuffer("image/png"));
    }
  }
  return exportedPictures.get(key);
}

function bake(g, usesColour, rgb, alphaFor) {
  const n = g.getAttribute("position").count;
  const colour = usesColour ? g.getAttribute("color") : null;
  // 16-bit normalised, RGBA: half the bytes of floats, finer than the 8 bits Unreal keeps.
  const rgba = bakedColours(n, colour, rgb, alphaFor), packed = new Uint16Array(rgba.length);
  for (let i = 0; i < rgba.length; i += 1) packed[i] = Math.round(Math.max(0, Math.min(1, rgba[i])) * 65535);
  g.setAttribute("color", new THREE.BufferAttribute(packed, 4, true));
}

//: The triangles of a non-indexed geometry whose mask is `want`, as a geometry; null if none.
function pick(g, mask, want) {
  const ids = [];
  for (let t = 0; t < mask.length; t += 1) if (mask[t] === want) ids.push(t);
  if (!ids.length) return null;
  if (ids.length === mask.length) return g.clone();
  const part = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const src = g.getAttribute(name), size = src.itemSize;
    const arr = new src.array.constructor(ids.length * 3 * size);
    let o = 0;
    for (const t of ids) for (let i = t * 3 * size; i < (t + 1) * 3 * size; i += 1) arr[o++] = src.array[i];
    part.setAttribute(name, new THREE.BufferAttribute(arr, size, src.normalized));
  }
  return part;
}

// The page leaves its streaming and sky timers running; the tiles are written, so stop here.
// (--ground-only: an error is an answer, not a run cut short: 3, so that nothing builds the page again for the same.)
sayWhere(60);
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(GROUND_ONLY ? 3 : 1); });
