import * as THREE from "https://esm.sh/three@0.160.0";
//: Which vertex buffers are on the GPU: every one notes itself here when it is sent (three calls
//: a buffer's onUploadCallback then; this is the one they all share until given their own). A
//: buffer that is there and does not change need not also be kept whole in the page's memory
//: (module 28, the sweep of static geometry). One set for the page and every window built in it.
const UPLOADED_BUFFERS = (globalThis.__kerbsideUploadedBuffers ??= new WeakSet());
if (!globalThis.__kerbsideUploadNoted) {
  globalThis.__kerbsideUploadNoted = true;
  THREE.BufferAttribute.prototype.onUploadCallback = function () { UPLOADED_BUFFERS.add(this); };
}
//: The renderer keeps a logarithmic depth buffer (below): its shaders write each fragment's depth
//: themselves, and a depth written that way takes no notice of the GL polygon offset -- so every
//: layer lifted over the one under it by polygonOffset alone (the crossings' paint, the lane
//: markings, the kerb ramps, the bus-zone paint: thirty-odd of them) was in the same plane as
//: the road after all, and which of the two showed swapped about as the view moved: the colours
//: that "glitch as you move" (2026-11-10). A material with a negative polygonOffsetUnits now has
//: the same pull toward the eye in its written depth (LOGDEPTH_OFFSET, a share of the log depth
//: per unit), so it stays on top wherever it is drawn. Once per page (attached regions share it).
const LOGDEPTH_OFFSET_PER_UNIT = 2.5e-7;
if (!THREE.Material.prototype.__logDepthOffset) {
  const chunk = THREE.ShaderChunk.logdepthbuf_fragment;
  if (chunk.includes("gl_FragDepthEXT =")) {
    THREE.ShaderChunk.logdepthbuf_fragment = chunk.replace(/(gl_FragDepthEXT = [^;]+;)/,
      "$1\n\t#ifdef LOGDEPTH_OFFSET\n\tgl_FragDepthEXT -= LOGDEPTH_OFFSET;\n\t#endif");
  }
  // ``defines`` read through the material's polygon offset: its own defines, and the offset's
  // when it has one. Kept per (defines, units), so the program cache sees one object each time.
  Object.defineProperty(THREE.Material.prototype, "defines", {
    configurable: true,
    get() {
      const own = this.__defines;
      const units = this.polygonOffset ? this.polygonOffsetUnits || 0 : 0;
      if (!(units < 0)) return own;
      const memo = this.__definesWithOffset;
      if (memo && memo.own === own && memo.units === units) return memo.value;
      const value = { ...(own || {}), LOGDEPTH_OFFSET: (-units * LOGDEPTH_OFFSET_PER_UNIT).toExponential(3) };
      this.__definesWithOffset = { own, units, value };
      return value;
    },
    set(value) { this.__defines = value; },
  });
  THREE.Material.prototype.__logDepthOffset = true;
}
//: Muni's red: the roof of every shelter and of every station canopy. Up here because the
//: stops are built from a fetch that can land while the module is still running.
const STOP_ROOF_RED = 0xb4282e;
// Where the payload, the official geometry, the detail shards and the facade photographs
// are served from. Empty means beside this page (GitHub Pages); tools/build_pages.py sets it
// to an object-storage origin when the assets are published there instead, so the page in
// git stays small and the data lives where a city's worth of it can.
// One world, many regions: this same code runs again, in the same page, for every region the
// walker goes to (attachRegion, below). Run that way -- "attached" -- it is handed the page's
// renderer and its region's asset folder, builds its region's world into a group the page places
// in its own scene, and draws nothing, listens to nothing and shows nothing of its own; its
// document and window are stand-ins the page gives it (see guestSource).
const ATTACH = globalThis.__kerbsideGuest || null;
//: The headset version (docs/meta.html; docs/meta-xr.mjs): first person only, always noon, a
//: short view, and only the few blocks round you built and held, inside a memory budget.
const META = !ATTACH && document.querySelector('meta[name="kerbside-mode"]')?.content === "meta";
//: Built for the headset: the page in headset mode, or a square it is building. The ground is cut
//: coarser, only the fences in the square are made, and the grass has no blades -- a Quest 3
//: draws about a million triangles a frame at its frame rate; a square built for a desktop
//: is three.
const HEADSET = META || Boolean(ATTACH?.headset);
//: The headset's materials: one plain lit surface each (Lambert), its colour the colour its
//: picture averaged to. A house's walls, the streets and the pavements were each a photograph
//: or a painted texture with its relief and its gloss, lit by the sky's reflection -- more than
//: the headset could draw. A cut-out (a leaf, a decal with see-through parts) keeps its
//: picture: without it a leaf is a square. (A cut-out by its picture's own alpha: a tile is
//: transparent only to fade in.) Changed where it stands, so whatever holds a material -- a
//: fade, a door, a clip into the detail window -- holds the same one.
const HEADSET_AVERAGES = new WeakMap();
//: A picture whose least opaque sample is below this has see-through parts, and is kept.
const HEADSET_CUTOUT_ALPHA = 0.97;
function headsetAverage(texture) {
  // { colour, alpha (the least opaque sample) }, or null while it cannot be read.
  if (HEADSET_AVERAGES.has(texture)) return HEADSET_AVERAGES.get(texture);
  let found = null;
  try {
    const image = texture.image, space = texture.colorSpace === THREE.SRGBColorSpace ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
    let r = 0, g = 0, b = 0, alpha = 1, n = 0;
    if (image?.data && image.width) {
      const d = image.data, unit = d instanceof Uint8Array || d instanceof Uint8ClampedArray ? 255 : 1;
      const stride = (d.length / (image.width * image.height)) | 0 || 4;
      const step = Math.max(1, Math.floor(image.width * image.height / 4096)) * stride;
      for (let i = 0; i + 2 < d.length; i += step) {
        r += d[i]; g += d[i + 1]; b += d[i + 2]; n += 1;
        if (stride >= 4) alpha = Math.min(alpha, d[i + 3] / unit);
      }
      if (n) found = { colour: new THREE.Color().setRGB(r / n / unit, g / n / unit, b / n / unit, space), alpha };
    } else if (image && (image.naturalWidth || image.width)) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 8;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0, 8, 8);
      const d = context.getImageData(0, 0, 8, 8).data;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; alpha = Math.min(alpha, d[i + 3] / 255); n += 1; }
      found = { colour: new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, space), alpha };
    }
  } catch (error) { found = null; }   // not loaded yet, or not readable: tried again next pass
  if (found) HEADSET_AVERAGES.set(texture, found);
  return found;
}
const HEADSET_DROPPED_MAPS = ["normalMap", "roughnessMap", "metalnessMap", "aoMap", "bumpMap", "displacementMap",
  "lightMap", "envMap", "emissiveMap"];
const headsetStats = { materials: 0, flattened: 0 };
function headsetSimplify(object) {
  object.traverse((o) => {
    for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) {
      const fresh = m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial;
      if (!fresh && !m.userData.headsetPlain) continue;
      let changed = fresh;
      // (A picture loaded later -- the bark's grain -- is flattened when the next pass finds it.)
      if (m.map && !(m.alphaTest > 0) && !m.alphaMap) {
        const picture = headsetAverage(m.map);
        if (picture && picture.alpha >= HEADSET_CUTOUT_ALPHA) {
          m.color.multiply(picture.colour); m.map = null; changed = true; headsetStats.flattened += 1;
        } else if (!picture && HEADSET_PENDING) {
          // Not loaded yet: drawn plain until it is (headsetSettlePictures), rather than drawn
          // in full until a pass finds it -- the house that came up textured and then went flat.
          HEADSET_PENDING.set(m, m.map); m.map = null; changed = true;
        }
      }
      for (const key of HEADSET_DROPPED_MAPS) if (m[key]) { m[key] = null; changed = true; }
      if (!changed) continue;
      if (fresh) {
        // The page's own Standard material, drawn with three's Lambert program: the same
        // colour, opacity, sides, depth and stencil, and the same shader additions.
        m.type = "MeshLambertMaterial";
        m.isMeshStandardMaterial = false;
        m.isMeshLambertMaterial = true;
        m.userData.headsetPlain = true;
        headsetStats.materials += 1;
      }
      m.needsUpdate = true;
    }
  });
}
//: Materials whose picture had not loaded when they were made plain, with the picture: once it
//: has, an opaque one gives its colour and a see-through one (a leaf, a decal) goes back on.
//: One list for the page and every square it builds (kept on three's Object3D, which they
//: share), settled by the page's frame.
const HEADSET_PENDING = HEADSET ? (THREE.Object3D.prototype.kerbsideHeadsetPending ??= new Map()) : null;
function headsetSettlePictures() {
  for (const [m, map] of HEADSET_PENDING || []) {
    const picture = headsetAverage(map);
    if (!picture) continue;
    HEADSET_PENDING.delete(m);
    if (picture.alpha >= HEADSET_CUTOUT_ALPHA) { m.color.multiply(picture.colour); headsetStats.flattened += 1; }
    else m.map = map;
    m.needsUpdate = true;
  }
}
//: Made plain as it is put in the scene, not on the next pass: drawn once in full, a material
//: was a second shader program and an uploaded picture for nothing, and it showed -- the world
//: came up in full and then went plain, a house at a time. (Once, on three's own Object3D,
//: which the squares built for the headset share.)
if (HEADSET && !THREE.Object3D.prototype.kerbsideHeadsetAdd) {
  const add = THREE.Object3D.prototype.add;
  THREE.Object3D.prototype.add = function headsetAdd(...objects) {
    const result = add.apply(this, objects);
    for (const object of objects) if (object?.isObject3D) headsetSimplify(object);
    return result;
  };
  THREE.Object3D.prototype.kerbsideHeadsetAdd = true;
}
//: With no sky reflection on a plain surface, the shade side of a street was nearly black: the
//: headset's own fill light makes up the light the reflection gave.
const HEADSET_FILL = { colour: 0xe8eef5, intensity: 1.3 };

const WORLD_BUILD_STARTED=performance.now();
//: The region drawn in full besides this page's own, once the walker has gone there; whether this
//: page's own world is still drawn; and the built regions, from the page's region index.
let activeGuest = null;
let hostWorldActive = true;
let regionStreamingReady = false;
let attaching = null, attachWanted = null, detailRetryAt=0, detailCheckAt=0, detailPreviousFocus=null, detailPreviousAt=0;
const REGION_INDEX = { list: [], root: "", host: null };
const ASSET_BASE = ATTACH ? ATTACH.assets
  : (document.querySelector('meta[name="kerbside-assets"]') || {}).content || "";
//: Where each data file is kept: an immutable, content-named copy in the object store
//: (tools/publish_chunks.py writes the map), or -- for anything not in the map, or with no map --
//: the site itself. The page and its code stay on the site; the city's data does not have to.
//: A file in the object store is named by its content (tools/publish_chunks.py): it never changes,
//: so the browser's copy is used as it is, without asking the store again whether it is still
//: current -- a round trip for every tile and every file of a square, each time it is built.
//: Everything else (the site's own files, which a deploy replaces) is still revalidated.
const IMMUTABLE_CHUNK = /\/chunks\/[0-9a-f]{24}\.[a-z0-9]+$/;
const fetch = (input, init) => {
  const direct = (to) => (IMMUTABLE_CHUNK.test(String(to?.url ?? to)) ? globalThis.fetch(to, { ...init, cache: "force-cache" }) : globalThis.fetch(to, init));
  // A region's file asked for before that region's names are in (a manifest read ahead of its
  // window): the names first, then the file from where they say it is.
  if (typeof input === "string" && typeof storeReadable === "function" && storeReadable()) {
    let region = null;
    try { const url = new URL(input, location.href); if (url.origin === location.origin) region = regionOfPath(url.pathname); } catch { /* not a URL of ours */ }
    if (region && !ASSET_SHARDS.files.has(region)) return loadAssetShard(region).then(() => direct(viaStore(input)));
  }
  return direct(input);
};
//: Where each data file is in the store: the asset map, read a region at a time.
//:
//: The whole map (docs/asset-map.json) is 444,000 names, 47 MB of JSON and about 85 MB of heap
//: once parsed, and every one of its names is some region's. The page fetched and parsed all of
//: it before it drew anything, to look up the few thousand names of the one region it was
//: building. The deploy now splits it (smc.renderer.pages.write_asset_shards) into a small index
//: and a file a region; the index is read at the start, a region's names when that region is
//: first needed (a window built for it reads them before it runs; anything else asking for a
//: region's file through ``fetch`` waits for them there). Shared by every window of the page.
const ASSET_SHARDS = (globalThis.__kerbsideAssetShards ??= { index: null, files: new Map(), loading: new Map() });
ASSET_SHARDS.index ??= await globalThis.fetch("/asset-map/index.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const ASSET_MAP = ASSET_SHARDS.index;
const REGION_FILE = /^regions\/([^/]+)\/(.+)$/;
//: A region's names (null when it has none in the store): fetched once, kept for the page.
function loadAssetShard(region) {
  const S = ASSET_SHARDS;
  if (!S.index || !region || S.files.has(region)) return Promise.resolve(S.files.get(region) || null);
  if (!(S.index.regions || []).includes(region)) { S.files.set(region, null); return Promise.resolve(null); }
  let wait = S.loading.get(region);
  if (!wait) {
    wait = globalThis.fetch(`/asset-map/${region}.json?v=${encodeURIComponent(S.index.version || "")}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((doc) => { S.files.set(region, doc?.files || null); S.loading.delete(region); return S.files.get(region); });
    S.loading.set(region, wait);
  }
  return wait;
}
const regionOfPath = (path) => REGION_FILE.exec(String(path || "").replace(/^\/+/, ""))?.[1] || null;
//: Whether this page may read the store directly (only the site's own origin: previews and
//: local servers keep reading the site's own copies).
function storeReadable() {
  if (!ASSET_MAP?.base) return false;
  const origins = ASSET_MAP.origins;
  return !(origins && !origins.includes("*") && !origins.includes(location.origin));
}
// The region this window is built for (a guest window's assets, or a regional page's own): its names first.
if (storeReadable() && ASSET_BASE) await loadAssetShard(regionOfPath(new URL(`${ASSET_BASE.replace(/\/+$/, "")}/-`, location.href).pathname));
function viaStore(href) {
  if (!ASSET_MAP?.base) return href;
  const origins = ASSET_MAP.origins;
  if (origins && !origins.includes("*") && !origins.includes(location.origin)) return href;
  const url = new URL(href, location.href);
  if (url.origin !== location.origin) return href;
  const path = url.pathname.replace(/^\/+/, ""), m = /^regions\/([^/]+)\/(.+)$/.exec(path);
  // A region's names from that region's file once it is read; anything the index itself
  // carries (a name outside the regions, or a release given whole as the map) from the index.
  const object = (m && typeof ASSET_SHARDS !== "undefined" ? ASSET_SHARDS.files.get(m[1])?.[m[2]] : undefined) ?? ASSET_MAP.files?.[path];
  return object ? `${ASSET_MAP.base.replace(/\/+$/, "")}/${object}` : href;
}
const asset = (name) => viaStore(ASSET_BASE ? `${ASSET_BASE.replace(/\/+$/, "")}/${name}` : name);
const sharedAsset = (name) => viaStore(new URL(name, new URL(
  document.querySelector('meta[name="kerbside-regions"]')?.content || "regions.json", location.href)).href);
//: This device's account (docs/kerbside-account.mjs): who is editing, and whether verified.
let accountModule = null;
const accountLibrary = () => (accountModule ??= import(sharedAsset("kerbside-account.mjs?rev=__KERBSIDE_ACCOUNT_HASH__")));
// ---- the home screen ---------------------------------------------------------------------------
//
// The app opens on its home screen (docs/home-lobby.mjs) while the world loads behind it: your
// avatar, your party, and Explore world. A link that already says where to go -- a place (?at=),
// an invitation (?room=), a walk on from another region -- goes straight in.
let homeModule = null;
//: The walker's model: the home screen shows it on its platform before the world is built.
const WALKER_MODEL_URL = "https://threejs.org/examples/models/gltf/Soldier.glb";
const homeLibrary = () => (homeModule ??= import(sharedAsset("home-lobby.mjs?rev=__HOME_LOBBY_HASH__")));
//: The avatar creator's figures (docs/avatar-builder.mjs): MakeHuman bodies and parts kept in
//: the store under avatars/, shared by the home screen's creator and the walker.
let avatarBuilderModule = null;
const avatarBuilder = () => (avatarBuilderModule ??= import(sharedAsset("avatar-builder.mjs?rev=__AVATAR_BUILDER_HASH__"))
  .then((m) => m.createAvatarBuilder({ THREE, GLTFLoader, base: new URL("avatars", storeInteriorBase() || new URL("/store/", location.href)).href }))
  .catch((error) => { avatarBuilderModule = null; throw error; }));
let worldIsReady = null, pageIsReady = null;
//: Settled with the first frame drawn and the page's own code all run (the first frame can come
//: before the module has reached its end): what the home screen's buttons wait for.
const WORLD_READY = Promise.all([new Promise((resolve) => { worldIsReady = resolve; }),
                                 new Promise((resolve) => { pageIsReady = resolve; })]);
//: Loaded through, not merely drawn: resolved once everything round the spawn is fetched, built
//: and held still for a moment (the check is at the end of the page). The home screen, opened
//: well before that, waits on it.
let worldLoaded = null, worldLoadedNow = false;
const WORLD_LOADED = new Promise((resolve) => { worldLoaded = resolve; });
//: The loading screen's bar, 0..1, never back. Up to the first frame (0.8 of it) the build's own
//: progress line, read against its stages as long as each took on an app boot (2026-11-03: 31 s
//: to the first frame -- the fetch 9 s, the streets 4, standing them and the ground cover on the
//: hill 14, the paint 4), creeping on through a stage that gives no figure; then the share of
//: what was still coming in round the spawn. Declared here, before the home screen opens: read
//: from state declared at the page's end it threw until the build got there, and the bar sat
//: still for the whole build and then jumped.
const BOOT_STAGES = [[/^Loading/, 0, 0.23, 9], [/^Building the streets/, 0.23, 0.33, 4],
  [/^Standing the/, 0.33, 0.70, 14], [/^(Setting|Painting)/, 0.70, 0.80, 4]];
const bootLoad = { shown: 0, stage: 0, since: performance.now(), figure: 0, peak: 0, readyAt: 0, at: performance.now(), cityStage: -1, citySince: 0, cityFigure: 0 };
//: City mode loads more after the first frame than before it: the whole area is built (half a
//: minute), what it stands on settles, and its people and traffic come out. Each is a stretch of
//: the bar of its own -- [from, to, seconds expected] -- and the page's first build is the first
//: two fifths. (The bar ran to 99% at the first frame once and sat there for the rest.)
//: The last stretch is three of its own (2026-12-14, the owner: "the loader was stuck on 99% for a
//: long time"): one stretch of 20 s for all of it ran to 99% and stood there while the people
//: came out, the houses round you were finished and the first view was drawn. Now each is a
//: part of the bar: [from, to, seconds expected, what is waited for].
//: (The area's 44 s was the Marina's: the four neighbourhoods took 68 s on the M-series Mac,
//: headless, 2026-12-14 -- and the bar stood at 67% for half a minute.)
const CITY_LOAD_STAGES = [[0.40, 0.72, 65], [0.72, 0.78, 5], [0.78, 0.90, 12], [0.90, 0.97, 10], [0.97, 1, 3]];
//: How long each stage took here the last few times (seconds, eased), so the bar keeps this
//: machine's pace: a stage's clock is the one measured, not the one guessed.
const LOAD_TIMES_KEY = "kerbside:city-load-times";
const loadTimes = (() => { try { return JSON.parse(localStorage.getItem(LOAD_TIMES_KEY) || "null") || []; } catch { return []; } })();
function noteLoadTime(stage, seconds) {
  if (!(stage >= 0) || !(seconds > 0.2) || seconds > 600) return;
  loadTimes[stage] = loadTimes[stage] ? loadTimes[stage] * 0.6 + seconds * 0.4 : seconds;
  try { localStorage.setItem(LOAD_TIMES_KEY, JSON.stringify(loadTimes.map((x) => (x ? Math.round(x * 10) / 10 : 0)))); } catch { /* private window */ }
}
function cityLoadStage(waiting, built) {
  if (!built) return 0;
  if (waiting.some((item) => /people|traffic|walkers|vehicles/.test(item))) return 2;
  if (waiting.some((item) => /houses round you/.test(item))) return 3;
  if (!waiting.length || waiting.every((item) => /first view/.test(item))) return 4;
  return 1;
}
//: City mode's area [south, west, north, east]: the Marina, Cow Hollow, Pacific Heights and
//: Russian Hill (docs/city-neighbourhoods.json city_area_bbox, held to the corridor region's own
//: west and north edges). Here, ahead of every part that asks (module 30 CITY_AREA, module 23).
const KB_CITY_AREA_BBOX = [37.7869, -122.4475, 37.8095, -122.4104];
//: The Marina's own box, City mode's first area (Greenwich to the water, Lyon to Laguna).
const KB_MARINA_BBOX = [37.7983, -122.4478, 37.8082, -122.4310];
const CITY_BOOT_SHARE = 0.40 / 0.80;
function cityLoadWanted() {
  if (typeof META !== "undefined" && (META || ATTACH)) return false;
  // (City mode unless Explore was chosen on the switch: module 30 CHOSEN_MODE_KEY.)
  try { return localStorage.getItem("kerbside:mode-chosen") !== "explore"; } catch { return true; }
}
function loadFraction() {
  if (worldLoadedNow) return 1;
  const now = performance.now();
  const ease = (seconds, expected) => 1 - Math.exp(-seconds / Math.max(1, expected));
  const city = cityLoadWanted();
  let target;
  if (!worldReadyNow) {
    const line = document.getElementById("progress")?.textContent?.trim() || "";
    const found = BOOT_STAGES.findIndex(([re]) => re.test(line));
    if (found > bootLoad.stage) { bootLoad.stage = found; bootLoad.since = now; bootLoad.figure = 0; }
    if (found === bootLoad.stage) bootLoad.figure = Math.max(bootLoad.figure, Number(line.match(/(\d+)\s*%/)?.[1] || 0) / 100);
    const [, from, to, expected] = BOOT_STAGES[bootLoad.stage];
    const within = Math.max(bootLoad.figure, 0.95 * ease((now - bootLoad.since) / 1000, expected));
    target = (from + (to - from) * Math.min(1, within)) * (city ? CITY_BOOT_SHARE : 1);
  } else if (city) {
    const waiting = worldLoadWaiting();
    const built = typeof cityLock !== "undefined" && cityLock?.ready;
    const stage = cityLoadStage(waiting, built);
    if (stage > bootLoad.cityStage) {
      if (bootLoad.cityStage >= 0) noteLoadTime(bootLoad.cityStage, (now - bootLoad.citySince) / 1000);
      bootLoad.cityStage = stage; bootLoad.citySince = now; bootLoad.cityFigure = 0;
    }
    // By the clock: steadily to 80% of the stretch over the time it took here last (or is
    // expected to), then creeping on through the rest of it, never quite to its end. (The
    // build's own figure is of whichever part it is on, and ran to 78% in its first seconds:
    // the bar leapt and then stood for half a minute.)
    const [from, to, guess] = CITY_LOAD_STAGES[bootLoad.cityStage];
    const expected = Math.max(1, loadTimes[bootLoad.cityStage] || guess);
    const t = (now - bootLoad.citySince) / 1000;
    const within = t < expected ? 0.8 * t / expected : 0.8 + 0.19 * ease(t - expected, expected);
    target = from + (to - from) * Math.min(0.99, within);
  } else {
    bootLoad.readyAt ||= now;
    const left = worldLoadWaiting().reduce((n, item) => n + (Number(item.match(/\((\d+)/)?.[1]) || 1), 0);
    bootLoad.peak = Math.max(bootLoad.peak, left);
    const within = Math.max(1 - left / Math.max(1, bootLoad.peak), 0.9 * ease((now - bootLoad.readyAt) / 1000, 6));
    target = 0.8 + 0.2 * Math.min(0.99, within);
  }
  // A stage that comes early, or a figure that leaps, is taken at a pace: never more than 15% a second.
  const rise = 0.15 * Math.max(0, now - bootLoad.at) / 1000;
  bootLoad.at = now;
  return bootLoad.shown = Math.max(bootLoad.shown, Math.min(target, bootLoad.shown + rise));
}
window.kerbsideLoadFraction = loadFraction;
const HOME_SKIPPED = META || ATTACH || (() => {
  try {
    const query = new URLSearchParams(location.search);
    return query.get("home") === "0" || query.has("at") || query.has("room") || query.has("inspect")
      || Boolean(sessionStorage.getItem("kerbside:region-arrival")) || Boolean(sessionStorage.getItem("kerbside:meta-resume"));
  } catch { return false; }
})();
//: Contributor tools (the survey layers, the region's numbers, capture) are off unless turned on.
const CONTRIBUTOR_KEY = "kerbside:contributor";
let contributorMode = (() => { try { return localStorage.getItem(CONTRIBUTOR_KEY) === "1"; } catch { return false; } })();
document.body.classList.toggle("contributor", contributorMode);
if (!HOME_SKIPPED) Promise.all([homeLibrary(), accountLibrary().catch(() => null)])
  .then(([home, account]) => home.openHome({ ...homeContext(), account }))
  .catch((error) => console.warn("Home screen failed to load", error));
const worldStreaming = await import(sharedAsset("world-streaming.mjs?rev=__WORLD_STREAMING_HASH__"));
// The frame's jobs, timed and given turns (docs/frame-work.mjs). (An attached region's page has a
// loop of its own, and so its own jobs and turns.)
//: Planter boxes and garden beds at house fronts (module 25c, docs/165).
const planterKit = await import(sharedAsset("city/planter-kit.mjs?rev=__CITY_HASH__")).catch(() => null);
const FRAME_JOBS = (await import(sharedAsset("frame-work.mjs"))).createFrameWork();
//: How wide a turning lane is (docs/turning-lanes.mjs): on its way while the page goes on, wanted in module 08.
const TURNING_LANES = import(sharedAsset("turning-lanes.mjs")).catch(() => null);
//: A furniture model's parts joined by how they look (docs/joined-model.mjs); as it came, without it.
const joinedModel = (await import(sharedAsset("joined-model.mjs")).catch(() => null))?.joinedModel || ((_, root) => root);
// What the buildings hide from the camera (docs/sight.mjs, docs/158): the page's alone, since the
// page's camera draws the attached region too. ``?sight=0`` draws everything, as before.
const SIGHT_LIBRARY = ATTACH || META || /[?&]sight=0\b/.test(globalThis.location?.search || "") || globalThis.__kerbsideNoFrames
  ? null : await import(sharedAsset("sight.mjs"));
// Nothing drawn waits for its shader (docs/first-draw.mjs, docs/157): the page's alone, its renderer
// drawing the attached region too. ``?wait=1`` waits, as before.
const FIRST_DRAW_LIBRARY = ATTACH || META || /[?&]wait=1\b/.test(globalThis.location?.search || "") || globalThis.__kerbsideNoFrames
  ? null : await import(sharedAsset("first-draw.mjs"));
//: How much of the world is held, and how wide a square is built in full round the walker. A
//: desktop or laptop (not a phone or a tablet, and 8 GB or more where the browser says) builds an
//: 800 m square, keeps 384 MiB of cells so a rebuild reuses what the last one fetched, and keeps
//: 320 MiB of the simple city resident; a small device keeps the 700 m square and 48 MiB it had.
//: Wider is not better: a 900 m square took 17.5 s to build round Pacific Heights, a 700 m one
//: 7 s, and a walker who arrives before the build is on the simple city all that while. An
//: arrival after a jump is built small (220 m) so the block underfoot comes first.
const metaLibrary = META ? await import(sharedAsset("meta-xr.mjs?rev=__META_XR_HASH__")) : null;
const STREAM = META ? { ...metaLibrary.META_STREAM } : (!deviceIsSmall() && !(navigator.deviceMemory && navigator.deviceMemory < 8))
  // The square is the size the app's first build is (LIGHT_RADII_M[2]): a wider one here had the
  // streaming throw the first world away and build it all again 50 m wider the moment it was
  // drawn -- half a minute's work and a ten-second freeze, with nobody having moved.
  // The lead no more than the square less `keep`: a walker who stops is still inside the
  // keep line from every side, and is not built round again for standing still.
  ? { radius: 350, arrival: 220, keep: 270, lead: 80, cellBytes: 384 * 1048576, cellConcurrency: 8, tileBytes: 320 * 1048576 }
  : { ...worldStreaming.DETAIL_SMALL, cellBytes: 48 * 1048576, cellConcurrency: 4, tileBytes: 48 * 1048576 };
const worldCellCache = ATTACH?.cellCache
  || new worldStreaming.CellCache({ maxBytes: STREAM.cellBytes, concurrency: STREAM.cellConcurrency });
window.kerbsideStreaming = () => worldCellCache.snapshot();
// One shared landscape for host and attached regions; failure retains the older backdrop.
const natureLibrary = ATTACH ? null : await import(sharedAsset("nature-runtime.mjs?rev=__NATURE_RUNTIME_HASH__"))
  .catch(error => { console.warn("kerbside: landscape runtime unavailable", error); return null; });
const vegetationLibrary = await import(sharedAsset("vegetation-geometry.mjs"))
  .catch(error => { console.warn("kerbside: tree wall clipping unavailable",error);return null; });
//: The near forest floor's scanned plants, leaves and grass (docs/forest-floor.mjs), and the
//: globe the view zooms out to (docs/globe.mjs). Without either the landscape stands as it was.
const forestFloorLibrary = natureLibrary ? await import(sharedAsset("forest-floor.mjs?rev=__FOREST_FLOOR_HASH__"))
  .catch(error => { console.warn("kerbside: forest floor unavailable", error); return null; }) : null;
const globeLibrary = natureLibrary ? await import(sharedAsset("globe.mjs?rev=__GLOBE_HASH__"))
  .catch(error => { console.warn("kerbside: globe unavailable", error); return null; }) : null;
var globe = null;
// No hop animation on a long move (it was docs/teleport-map.mjs: the camera pulled up into black,
// a map played the hop, and the camera came back down). A click goes there at once; the new
// place streams in round you.
const NATURE = natureLibrary ? await natureLibrary.loadNatureAtlas(sharedAsset)
  .catch(error => { console.warn("kerbside: landscape evidence unavailable", error); return null; }) : null;
var natureWorld = null;
const grassLibrary = await import(sharedAsset("grass-strands.mjs?rev=__GRASS_STRANDS_HASH__"))
  .catch(error=>{console.warn("kerbside: grass strands unavailable; retaining textured turf",error);return null;});
var grassStrands = null;
var grassSurfaceAt = null;
//: Whether a place is under a wood (its floor grows less grass), and how full a phone's grass is.
var grassWoods = null;
const PHONE_GRASS = globalThis.matchMedia?.("(pointer: coarse)")?.matches ? .45 : 1;
//: Where grass grows on this page's ground: off every path, wall, road, building and water.
var grassSampleAt = null;
//: Wind in the trees and shrubs, grass parted underfoot (docs/foliage-motion.mjs): one for this
//: page's own plants, in its own coordinates, and one for the landscape's.
const foliageLibrary = await import(sharedAsset("foliage-motion.mjs?rev=__FOLIAGE_MOTION_HASH__"))
  .catch(error=>{console.warn("kerbside: foliage motion unavailable; plants stand still",error);return null;});
const foliageMotion = foliageLibrary?.createFoliageMotion(THREE) || null;
//: Fallen leaves as leaves (docs/leaf-litter.mjs): each one lying under its tree, shifted by the
//: wind and by the walker's feet, stopped by walls and fences (module 17: leafLitterStep).
const leafLibrary = HEADSET ? null : await import(sharedAsset("leaf-litter.mjs?rev=__LEAF_LITTER_HASH__"))
  .catch(error=>{console.warn("kerbside: the fallen leaves are unavailable",error);return null;});
//: Street paint reconciled before it is laid, and the city's record of it (docs/street-paint.mjs,
//: docs/street-paint.json). Without the module each pass lays its own paint, as before.
const paintLibrary = await import(sharedAsset("street-paint.mjs?rev=__STREET_PAINT_HASH__"))
  .catch(error=>{console.warn("kerbside: street paint plan unavailable; each pass paints by itself",error);return null;});
//: What each drawn thing is made of, how it breaks and how the walker passes it
//: (docs/object-catalogue.mjs over docs/object-catalogue.json). Without it only the buildings,
//: tunnels and the forest's logs stop the walker, as before.
const objectCatalogueReady = ATTACH ? Promise.resolve(null) : Promise.all([
  import(sharedAsset("object-catalogue.mjs?rev=__OBJECT_CATALOGUE_HASH__")),
  fetch(sharedAsset("object-catalogue.json?rev=__OBJECT_CATALOGUE_DATA_HASH__"))
    .then((r) => r.ok ? r.json() : Promise.reject(new Error(`object catalogue: ${r.status}`))),
]).then(([library, data]) => ({ library, catalogue: library.createCatalogue(data) }))
  .catch((error) => { console.warn("kerbside: object catalogue unavailable; only buildings and logs stop the walker", error); return null; });
const natureMotion = foliageLibrary && !ATTACH ? foliageLibrary.createFoliageMotion(THREE) : null;
import { GLTFLoader } from "https://esm.sh/three@0.160.0/examples/jsm/loaders/GLTFLoader.js";
// The decoder for meshopt-compressed models (EXT_meshopt_compression): the living city's vehicles
// (docs/city/models/fleet, scripts/build_city_fleet.mjs) are a tenth of their size with it.
import { MeshoptDecoder } from "https://esm.sh/three@0.160.0/examples/jsm/libs/meshopt_decoder.module.js";

// Curb returns and bulb-outs are part of the base street geometry, not merely a comparison
// overlay.  Load the compact official sidecar before laying out crossings; a network failure
// still leaves the renderer's local-road-width fallback available.
const EMPTY_DETAIL_MANIFEST = { shards: [], offline_assets: [] };
const EMPTY_WORLD_OBJECTS = { objects: [] };
const VISUAL_SUPPORT_URL = ATTACH ? ATTACH.visualSupport || ""
  : (document.querySelector('meta[name="kerbside-visual-support"]') || {}).content || "";
// ---- the lighter build, for a device that cannot hold the whole region -------------------------
//
// Built whole, the corridor is twelve square kilometres of kerbs, footways, buildings and ground:
// about three gigabytes while it builds and two after. A phone or a small laptop cannot hold
// that; the browser kills the page and loads it again, and it builds again, and is killed again
// -- the page "loading, showing its first frame, failing and reloading". Nothing here depends on
// the computer it was made on; it is the size.
//
// So a page on such a device builds the square round the walker in full, and the city's tile
// tree -- the simple, streamed model of every region -- draws the rest; going further than the
// square builds the square round the new place. It fetches only the 500 m cells of each large
// file that the square touches (tools/build_window_cells.py): parsing the whole files first was
// a gigabyte and a half on its own. A page that dies while it loads (a mark is left in storage as
// it starts and taken away once it has drawn and held for half a minute) loads lighter next
// time, a step at a time, whatever the device said about itself -- for a day, not for good. A
// computer that once ran short (swap full, the tab discarded while it built) is not small; held
// for good, one bad hour kept a Mac on the smallest square for every visit after.
const LOAD_MARK_KEY = "kerbside:loading";
//: The size chosen in the settings: kept until it is chosen again.
const LIGHT_KEY = "kerbside:world";
//: The size a load that died stepped down to, and when: held for RECOVERY_HOLD_MS.
const RECOVERY_KEY = "kerbside:world-recovery";
const RECOVERY_HOLD_MS = 24 * 60 * 60 * 1000;
//: The key that held both, a choice and a step down, with no way to tell them apart.
const RETIRED_LIGHT_KEY = "kerbside:light";
//: Half the side of the square built in full, by level: 0 is the whole region.
const LIGHT_RADII_M = [0, 650, 350, 220];
let runtimeCacheRecovery = Promise.resolve();
function clearLegacyRuntimeCaches() {
  if (typeof caches === "undefined") return Promise.resolve();
  // Only obsolete downloadable world responses. Captures in IndexedDB, preferences and
  // unrelated application caches are not recovery targets; the current shell remains usable.
  return caches.keys().then(keys => Promise.all(keys.filter(key => /^kerbside-[0-9a-f]{16}$/.test(key))
    .map(key => caches.delete(key)))).catch(() => {});
}
function validLightLevel(value, fallback = 0) {
  const n = Number(value);
  return value !== null && value !== "" && Number.isFinite(n)
    ? Math.max(0, Math.min(LIGHT_RADII_M.length - 1, Math.floor(n))) : fallback;
}
//: Under 8 GB of memory (Chrome reports it), or a phone or a tablet.
function deviceIsSmall() {
  return (typeof navigator !== "undefined")
    && ((navigator.deviceMemory && navigator.deviceMemory < 8)
        || /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent || "")
        || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent || "")));
}
const LIGHT_LEVEL = (() => {
  if (ATTACH) return ATTACH.detailWindow ? 1 : 0;
  // A choice made in the settings stands; otherwise the device's own say. Either way a load
  // that died takes the next one a step lighter, and the step holds for a day.
  let level = document.querySelector('meta[name="kerbside-app-mode"]') ? 2 : (deviceIsSmall() ? 1 : 0);
  try {
    localStorage.removeItem(RETIRED_LIGHT_KEY);
    const chosen = localStorage.getItem(LIGHT_KEY);
    level = validLightLevel(chosen, level);
    const held = JSON.parse(localStorage.getItem(RECOVERY_KEY) || "null");
    const age = held && Date.now() - held.at;
    if (held && Number.isFinite(age) && age >= 0 && age < RECOVERY_HOLD_MS) level = Math.max(level, validLightLevel(held.level));
    else if (held) localStorage.removeItem(RECOVERY_KEY);
  } catch (error) { /* preferences may be unavailable */ }
  // Retire a legacy persisted whole-city choice in installed apps: returning
  // visitors must get bounded streaming too, not another multi-GB reload loop.
  // Explicit ?full remains available to geometry exports and full-world audits.
  if (document.querySelector('meta[name="kerbside-app-mode"]') && level === 0) level = 2;
  const query = new URLSearchParams(location.search);
  if (query.has("full")) level = 0;
  if (query.has("light")) level = validLightLevel(query.get("light"), 1);
  try {
    // Session storage is per tab, so another open map does not look like a crashed load.
    const mark = JSON.parse(sessionStorage.getItem(LOAD_MARK_KEY) || "null");
    const age = mark && Date.now() - mark.at;
    if (mark && Number.isFinite(age) && age >= 0 && age < 15 * 60 * 1000) {
      level = Math.min(LIGHT_RADII_M.length - 1, Math.max(level, validLightLevel(mark.level)) + 1);
      try { localStorage.setItem(RECOVERY_KEY, JSON.stringify({ at: Date.now(), level })); } catch (error) { /* this tab still recovers */ }
      runtimeCacheRecovery = clearLegacyRuntimeCaches();
    }
  } catch (error) { /* without storage, the device's own say is all there is */ }
  return level;
})();
await runtimeCacheRecovery; // recovery completes before a single world response is requested
if (!ATTACH) {
  try { sessionStorage.setItem(LOAD_MARK_KEY, JSON.stringify({ at: Date.now(), level: LIGHT_LEVEL })); }
  catch (error) { /* no mark: a crash goes unnoticed, and the device's own say stands */ }
}
// A deliberate reload, normal close or region handover is not a renderer crash.
function clearLoadMark() {
  if (ATTACH) return;
  try { sessionStorage.removeItem(LOAD_MARK_KEY); } catch (error) { /* storage may be unavailable */ }
}
if (!ATTACH) addEventListener("pagehide", clearLoadMark);
//: Called once the page has drawn and held: the load survived.
let loadSurvivalScheduled = false;
function markLoadSurvived() {
  if (ATTACH || loadSurvivalScheduled || !window.kerbsideReady?.streets || !window.kerbsideReady?.ground) return;
  loadSurvivalScheduled = true;
  setTimeout(() => { if (!window.kerbsideBoot?.error) clearLoadMark(); }, 30000);
}
//: City mode's own area (module 30 CITY_AREA) is built behind the loading screen as a window of its
//: own, and this page's first square let go for it (releaseHostWorld): nobody ever sees that square.
//: It was built all the same, 700 m of streets in full, a third of the way to being let in. So in
//: City mode it is a street corner, enough for the page to start on. Explore, chosen, starts at its full size;
//: gone to from City before the area is up, its first look asks for a full square as it always does.
const CITY_START_RADIUS_M = 110;
function cityStartsSmall() {
  return !ATTACH && LIGHT_LEVEL > 0 && globalThis.__kerbsideCitySmallStart !== false && cityLoadWanted();
}
//: The square: round the place asked for (?at=lon,lat), or where a hand-over arrives, or the
//: middle of the region; kept inside the region's box.
function windowSpec(bbox) {
  if (!bbox) return null;
  let lon = (bbox.west + bbox.east) / 2, lat = (bbox.south + bbox.north) / 2;
  try {
    const at = new URLSearchParams(location.search).get("at");
    const arrival = JSON.parse(sessionStorage.getItem("kerbside:region-arrival") || "null");
    if (at && at.split(",").length === 2 && at.split(",").every((v) => Number.isFinite(Number(v)))) [lon, lat] = at.split(",").map(Number);
    else if (arrival && arrival.path === location.pathname && Number.isFinite(arrival.lon)) [lon, lat] = [arrival.lon, arrival.lat];
  } catch (error) { /* the middle of the region */ }
  if (ATTACH?.detailWindow) ({lon, lat} = ATTACH.detailWindow);
  const radius = ATTACH?.detailWindow?.radius || (META ? STREAM.radius : cityStartsSmall() ? (Number(globalThis.__kerbsideCityStartRadius) || CITY_START_RADIUS_M) : LIGHT_RADII_M[LIGHT_LEVEL]);
  const kLon = 111320 * Math.cos(lat * Math.PI / 180), kLat = 111320;
  const clip = (b) => [Math.max(bbox.west, b[0]), Math.max(bbox.south, b[1]), Math.min(bbox.east, b[2]), Math.min(bbox.north, b[3])];
  const core = clip([lon - radius / kLon, lat - radius / kLat, lon + radius / kLon, lat + radius / kLat]);
  // With directions, the strip along the way (routeStrip, [west, south, east, north] each),
  // inside the region, beside the square round the walker.
  const strip = (ATTACH?.detailWindow?.strip || []).map(clip).filter((b) => b[2] > b[0] && b[3] > b[1]);
  const boxes = [core, ...strip];
  const box = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])),
               Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
  return { lon, lat, radius, box, core, boxes };
}
function makeWindow(spec) {
  if (!spec) return null;
  const { box } = spec;
  const boxes = spec.boxes || [box];
  const inside = (x, y) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]
    && boxes.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
  // Anything with a position: a [lon, lat] pair, or an object or list holding them anywhere.
  const near = (value, depth = 0) => {
    if (depth > 5 || value === null || typeof value !== "object") return false;
    if (Array.isArray(value)) {
      if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") return inside(value[0], value[1]);
      if (value.some((v) => near(v, depth + 1))) return true;
      // A segment can cross the window with BOTH ends outside; a polygon can
      // enclose it without any vertex inside. Preserve this contextual geometry.
      const points=value.filter(v=>Array.isArray(v)&&v.length>=2&&typeof v[0]==="number"&&typeof v[1]==="number");
      if(points.length<2)return false;
      const w=Math.min(...points.map(p=>p[0])),e=Math.max(...points.map(p=>p[0])),
        s=Math.min(...points.map(p=>p[1])),n=Math.max(...points.map(p=>p[1]));
      return boxes.some(b=>w<=b[2] && e>=b[0] && s<=b[3] && n>=b[1]);
    }
    if (typeof value.lon === "number" && typeof value.lat === "number") return inside(value.lon, value.lat);
    for (const key of ["centroid", "p", "points", "c", "anchor", "lines", "position"]) {
      if (key in value && near(value[key], depth + 1)) return true;
    }
    return false;
  };
  return { ...spec, boxes, core: spec.core || box, inside, near };
}
//: The cells of a file the square touches, put back together as the file was; the whole file
//: where it has no cells. ``full`` fetches it whole.
async function fetchWindowed(url, full) {
  if (!LIGHT_SPEC) return full();
  url = ATTACH ? ATTACH.resolve(url) : new URL(url,location.href).href;
  const folder = url.replace(/([^/]+)\.json$/, "cells/$1/");
  try {
    const manifest = await worldCellCache.load(`${folder}manifest.json`,100);
    if (!manifest) throw Error(`Missing cell manifest: ${folder}`);
    const doc = await worldCellCache.load(`${folder}base.json`,100);
    // The square's cells nearest first, then the strip's, each once.
    const keys = [...new Set((LIGHT_SPEC.boxes || [LIGHT_SPEC.box]).flatMap((b) =>
      worldStreaming.windowCells(manifest,b,LIGHT_SPEC.lon,LIGHT_SPEC.lat)))];
    const gathered = new Map(manifest.paths.map((path) => [path, new Map()]));
    // Closest cells first, with bounded shared fetch/parse concurrency.
    const cells = await Promise.all(keys.map((key,i)=>worldCellCache.load(`${folder}${key}.json`,90-i)));
    for (const cell of cells) {
      for (const [path, rows] of Object.entries(cell)) {
        const into = gathered.get(path);
        if (into) for (const [index, item] of rows) into.set(index, item);
      }
    }
    for (const [path, items] of gathered) {
      const list = [...items.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item);
      const [head, tail] = path.split(".");
      if (tail) doc[head][tail] = list; else doc[head] = list;
    }
    // Expand source readiness up to a kilometre beyond the current square, nearest
    // first. Do not queue more decoded data than the shared LRU can retain.
    const b=LIGHT_SPEC.core || LIGHT_SPEC.box,padLon=1000/(111320*Math.cos(LIGHT_SPEC.lat*Math.PI/180)),padLat=1000/111320;
    const halo=worldStreaming.windowCells(manifest,[b[0]-padLon,b[1]-padLat,b[2]+padLon,b[3]+padLat],LIGHT_SPEC.lon,LIGHT_SPEC.lat);
    let warmBytes=0;
    const room=Math.max(0,48*1048576-worldCellCache.snapshot().residentBytes);
    for(const key of halo)if(!keys.includes(key)) {
      const bytes=(manifest.cells[key] || 0)*4;if(warmBytes+bytes>room)continue;
      warmBytes+=bytes;worldCellCache.load(`${folder}${key}.json`,-20).catch(()=>{});
    }
    return doc;
  } catch (error) {
    // Only genuinely unindexed sidecars may use the whole-file path. A transient
    // failed cell must not silently allocate a whole city and kill the installed app.
    if (String(error.message).includes("cell HTTP 404") && String(error.message).includes("manifest.json")) return full();
    throw error;
  }
}
//: The payload's and the ground's own URLs, which the app's pages point at their own copies.
const PAYLOAD_URL = asset("sf-corridor-3d.json");
const GROUND_URL = asset("sf-corridor-ground.json");
//: Where the square is, read from the payload's cells before anything is fetched.
const LIGHT_SPEC = LIGHT_LEVEL ? await fetch(PAYLOAD_URL.replace(/([^/]+)\.json$/, "cells/$1/manifest.json"), { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : null)).then((m) => windowSpec(m && m.bbox)).catch(() => null) : null;
const [DATA, OFFICIAL_GEOMETRY, DETAIL_MANIFEST, TERRAIN, PERIMETER, VISUAL_SUPPORT, WORLD_OBJECTS, STORE_NAMES, PARK_EVIDENCE, ELECTRICAL_SPANS, INVENTORY_CROSSINGS, BUILDING_SHAPES, ORTHO_ISLANDS, ORTHO_ROOFS, LIDAR_ROOF_SHAPES, HERO_PLACES, MEASURED_ROOFS] = await Promise.all([
  fetchWindowed(PAYLOAD_URL, () => fetch(PAYLOAD_URL, { cache: "no-cache" }).then((r) => {
    if (!r.ok) throw new Error(`payload ${r.status}`);
    return r.json();
  })),
  fetchWindowed(asset("sf-corridor-official.json"), () => fetch(asset("sf-corridor-official.json"), { cache: "no-cache" })
    .then((r) => r.ok ? r.json() : { curb_lines: [], curb_ramps: [] }))
    .catch(() => ({ curb_lines: [], curb_ramps: [] })),
  fetch(asset("sf-corridor-detail-manifest.json"), { cache: "no-cache" })
    .then((r) => r.ok ? r.json() : EMPTY_DETAIL_MANIFEST)
    .catch(() => EMPTY_DETAIL_MANIFEST),
  // The ground: a grid of lidar heights (scripts/build_terrain.py). Without it the model is
  // flat, which it was for its first year; with it Russian Hill is a hill.
  fetch(asset("sf-corridor-terrain.json"), { cache: "no-cache" })
    .then((r) => r.ok ? r.json() : null)
    .then(async (meta) => {
      if (!meta) return null;
      const bytes = await fetch(asset("sf-corridor-terrain.bin"), { cache: "no-cache" })
        .then((r) => r.ok ? r.arrayBuffer() : null);
      if (!bytes) return null;
      return { meta, data: new Int16Array(bytes) };
    })
    .catch(() => null),
  // The country round the map, five miles out from every region and all the country between
  // them: land or water on a 40 m grid from the map's coastline, and the bridges that leave
  // the regions (scripts/build_perimeter.py). One file for every page, in a frame of its own;
  // each row is run lengths, land first, alternating. Without it the page ends at its box in
  // a plate and a disc.
  // An attached region leaves the country round it to the page that holds it.
  (ATTACH ? Promise.resolve(null) : fetch(asset("sf-corridor-perimeter.json"), { cache: "no-cache" })
    .then((r) => r.ok ? r.json() : null))
    .then((p) => {
      if (!p || !p.runs) return null;
      const f = p.frame;
      const cells = new Uint8Array(f.rows * f.cols);
      for (let r = 0; r < f.rows; r += 1) {
        let c = 0;
        const runs = p.runs[r];
        for (let i = 0; i + 1 < runs.length; i += 2) {
          if (runs[i + 1]) cells.fill(runs[i + 1], r * f.cols + c, r * f.cols + c + runs[i]);
          c += runs[i];
        }
      }
      return { frame: f, cells, bridges: p.bridges || [], counts: p.counts, source: p.source, regions: p.regions || [] };
    })
    .catch(() => null),
  VISUAL_SUPPORT_URL ? fetch(VISUAL_SUPPORT_URL, { cache: "no-cache" })
    .then((r) => r.ok ? r.arrayBuffer() : null)
    .then((bytes) => bytes ? new Uint8Array(bytes) : null)
    .catch(() => null) : Promise.resolve(null),
  // Reconstructed visual objects are optional; canonical geometry remains separate.
  fetchWindowed(asset("sf-corridor-world-objects.json"), () => fetch(asset("sf-corridor-world-objects.json"), { cache: "no-cache" })
    .then((r) => r.ok ? r.json() : EMPTY_WORLD_OBJECTS))
    .catch(() => EMPTY_WORLD_OBJECTS),
  fetch(ATTACH ? ATTACH.resolve("sf-corridor-storefront-names.json")
    : new URL("sf-corridor-storefront-names.json", location.href), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  fetch(asset("sf-corridor-parks.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  // Pole-to-pole spans reconstructed from PG&E's network, the poles and photographs
  // (scripts/build_electrical_spans.py). Only photograph-confirmed spans are in it.
  fetch(asset("sf-corridor-electrical.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  // The crosswalks SFMTA's inventory records at junctions OpenStreetMap maps no crossing at
  // (tools/build_inventory_crossings.py): the app's own, beside the payload, so the website's
  // payload is not changed. A page without the file draws the payload's crossings alone.
  fetch(asset("app-inventory-crossings.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  // Building parts, roofs and courtyards from OpenStreetMap (scripts/fetch_building_shapes.py).
  fetch(asset("sf-corridor-building-shapes.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  // Kerb islands and roofs read off the aerial photographs (scripts/build_ortho_islands.py,
  // scripts/build_ortho_roofs.py).
  fetch(asset("sf-corridor-islands.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  fetch(asset("sf-corridor-roofs.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  // Roof shapes read off the lidar (scripts/measure_roof_shapes.py): the hipped roofs only.
  fetch(asset("sf-corridor-roof-shapes.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  // Hero buildings and the houses they take the place of (tools/spawn-kit/place_heroes.py).
  fetch(sharedAsset("heroes.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
  // The slopes of pitched roofs as the laser measured them (tools/build_measured_roofs.py).
  fetch(asset("sf-corridor-measured-roofs.json"), { cache: "no-cache" })
    .then(r => r.ok ? r.json() : null).catch(() => null),
]);
if (INVENTORY_CROSSINGS?.schema === "kerbside.inventory_crossings/1" && Array.isArray(DATA?.ways)) {
  for (const crossing of INVENTORY_CROSSINGS.crossings || []) {
    if (crossing.kind === "crossing" && Array.isArray(crossing.points) && crossing.points.length >= 2) DATA.ways.push(crossing);
  }
}
//: What was read off the 0.25 m aerial photographs at the places the sources are least sure of
//: (docs/aerial-review.json; how each was read is in docs/78-streets-and-aerial-review.md), laid
//: over the data under strict rules -- a photograph settles what no record says and what was only
//: inferred, and never overrules a record:
//:  * a crossing's COLOUR (school yellow) is the photograph's: no source carries it;
//:  * a crossing mapped as two plain lines that the photograph shows as a ladder of bars becomes
//:    continental -- unless the city's inventory is what says otherwise;
//:  * a crossing the city's inventory confirms and the photograph shows, but which is longer than
//:    a crossing is trusted to be, is confirmed and drawn;
//:  * an island known ONLY from a photograph's outline, which the photograph shows cars driving
//:    over, is not drawn; a surveyed island is never dropped this way;
//:  * where the photograph disagrees with the city's inventory, the inventory stands and the
//:    disagreement is only recorded (``conflicts`` in the file).
//: Returns what it changed, for kerbsideAerialReview().
function kbApplyAerialReview(data, islands, review) {
  const report = { crossings: { colour: 0, continental: 0, confirmed: 0, held: 0 }, islands: { dropped: 0, held: 0 }, missing: [] };
  if (!review || review.schema !== "kerbside.aerial_review/1") return report;
  const byId = new Map();
  for (const way of data?.ways || []) if (way.kind === "crossing" && way.osm_id != null) byId.set(String(way.osm_id), way);
  const cityInventory = (way) => way.continental_source === "sfmta_inventory" || way.marking_provenance === "sfmta_inventory";
  for (const row of review.crossings || []) {
    for (const id of row.ways || []) {
      const way = byId.get(String(id));
      if (!way) { report.missing.push(String(id)); continue; }
      if (row.colour === "yellow") { way.crossing_colour = "yellow"; report.crossings.colour += 1; }
      if (row.marking === "continental" && crossingReviewKind(way) !== "continental") {
        // The city's own record of a plain or unmarked crossing is not a photograph's to change.
        if (cityInventory(way) && way.continental === false) { report.crossings.held += 1; continue; }
        way.crossing_markings = "zebra"; way.resolved_crossing_marking = "continental"; way.marking_provenance = "aerial_review";
        report.crossings.continental += 1;
      }
      if (row.confirmed) {
        // Confirmed only where a record already says there is a marked crossing here.
        if (crossingReviewKind(way) === "unmarked") { report.crossings.held += 1; continue; }
        way.aerial_confirmed = true; report.crossings.confirmed += 1;
      }
    }
  }
  for (const row of review.islands || []) {
    if (row.verdict !== "absent" || !Array.isArray(row.at)) continue;
    const reach = row.within_m || 8, k = Math.cos(row.at[1] * Math.PI / 180);
    for (const island of islands?.islands || []) {
      if (!Array.isArray(island.p) || !island.p.length) continue;
      const lon = island.p.reduce((sum, q) => sum + q[0], 0) / island.p.length, lat = island.p.reduce((sum, q) => sum + q[1], 0) / island.p.length;
      if (Math.hypot((lon - row.at[0]) * 111320 * k, (lat - row.at[1]) * 110574) > reach) continue;
      // Only an outline that itself came from a photograph: the survey's kerbs stand.
      if (island.basis !== "aerial") { report.islands.held += 1; continue; }
      island.rejected_by = "aerial_review"; report.islands.dropped += 1;
    }
  }
  return report;
}
//: How a crossing is recorded before a review touches it: "continental", "lines" or "unmarked".
function crossingReviewKind(way) {
  const markings = String(way.crossing_markings || "").toLowerCase(), resolved = String(way.resolved_crossing_marking || "").toLowerCase();
  if (["no", "none", "unmarked"].includes(markings) || resolved === "unmarked") return "unmarked";
  if (["lines", "parallel", "transverse", "crossing_edges"].includes(markings) && !(way.continental && way.continental_source !== "default_continental")) return "lines";
  return "continental";
}
const AERIAL_REVIEW = await fetch(sharedAsset("aerial-review.json"), { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const kbAerialReviewReport = kbApplyAerialReview(DATA, ORTHO_ISLANDS, AERIAL_REVIEW);
window.kerbsideAerialReview = () => ({ ...kbAerialReviewReport, conflicts: (AERIAL_REVIEW?.conflicts || []).length });
// What OpenStreetMap says about a building's shape that its outline cannot: parts with their
// own heights and starting heights, roof shapes, courtyards -- and the buildings mapped as
// multipolygons, whose outer ways carry no building tag and so never reached the payload.
// A shape applies only to the outline it was taken against (its point count and first point).
function applyBuildingShapes(data, shapes) {
  if (shapes?.schema !== "kerbside.building_shapes/1" || !Array.isArray(data?.ways)
      || !["west","east","north","south"].every(k=>shapes.bbox?.[k]===data.bbox?.[k])) return 0;
  for (const extra of shapes.extra || []) {
    if (extra?.kind === "building" && Array.isArray(extra.points) && extra.points.length >= 4) data.ways.push(extra);
  }
  let applied = 0;
  for (const feature of data.ways) {
    if (feature.kind !== "building") continue;
    const entry = shapes.buildings?.[String(feature.osm_id)];
    if (!entry || entry.guard?.n !== feature.points?.length
        || !entry.guard.first?.every((v, j) => v === feature.points[0][j])) continue;
    feature.shape = entry;
    applied += 1;
  }
  return applied;
}
applyBuildingShapes(DATA, BUILDING_SHAPES);
//: A garage at the foot of a tower was given the tower's height (the laser's middle reading over both): the one between the
//: Fontana towers stood as a third slab, 55 m tall. A garage as tall as a tower that touches it is its podium, two storeys.
const PODIUM_M = 7, PODIUM_FROM_M = 30;
function settlePodiums(data) {
  const near = (a, b) => a.some((p) => b.some((q) => Math.abs(p[0] - q[0]) < 5e-5 && Math.abs(p[1] - q[1]) < 4e-5));
  const tall = (data?.ways || []).filter((w) => w.kind === "building" && w.height_m > PODIUM_FROM_M && w.points?.length);
  let n = 0;
  for (const w of tall) if (w.tags?.building === "parking" && !w.tags["building:levels"]
    && tall.some((t) => t !== w && t.tags?.building !== "parking" && Math.abs(t.height_m - w.height_m) < 2 && near(t.points, w.points))) { w.height_m = PODIUM_M; w.height_source = "podium_of_its_tower"; n += 1; }
  return n;
}
settlePodiums(DATA);
//: The hero buildings that stand in this page's world (docs/heroes.json, module 25d), their
//: generated houses and private drives taken out of it: a hero stands here if one of the houses it
//: takes the place of does, or, where it takes none (a flight of terraces), if its point is in the box.
function takeHeroPlaces(data, places) {
  if (places?.schema !== "kerbside.heroes/1" || !Array.isArray(data?.ways)) return [];
  const houses = new Set(data.ways.filter((w) => w.kind === "building").map((w) => String(w.osm_id))), b = data.bbox || {};
  const here = places.heroes.filter((h) => (h.replaces.length ? h.replaces.some((id) => houses.has(id))
    : h.at[0] > b.west && h.at[0] < b.east && h.at[1] > b.south && h.at[1] < b.north));
  const gone = new Set(here.flatMap((h) => h.replaces)), drives = new Set(here.flatMap((h) => h.drives || []));
  // A terraced landmark brings its own floors, steps and garden walls: the city's mapped ones are not laid over them.
  const paved = here.filter((h) => h.terraced).flatMap((h) => h.rings);
  const inside = (ring, [x, y]) => { let is = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) { const [a, b] = ring[i], [p, q] = ring[j]; if ((b > y) !== (q > y) && x < ((p - a) * (y - b)) / (q - b) + a) is = !is; } return is; };
  data.heroOwns = (points) => paved.some((ring) => points.filter((p) => inside(ring, p)).length * 2 > points.length);
  data.ways = data.ways.filter((w) => !(w.kind === "building" && gone.has(String(w.osm_id))) && !(w.kind === "street" && drives.has(String(w.osm_id)))
    && !((w.kind === "path" || w.kind === "wall") && paved.length && data.heroOwns(w.points || [])));
  return here;
}
const HERO_BUILDINGS = takeHeroPlaces(DATA, HERO_PLACES);
//: The hill was measured with the real landmark on it, and came up through the model's yards and walls: let down under it
//: (tools/spawn-kit/hero_ground.mjs) before anything is laid on the ground. Only on the grid it was reckoned for.
function settleHeroGround(terrain, places, heroes) {
  const f = terrain?.meta?.frame, g = places?.ground_frame;
  if (!f || !g || !["x0", "y0", "step_m", "cols", "rows"].every((k) => f[k] === g[k])) return 0;
  let moved = 0;
  for (const hero of heroes) for (const [c, r, cm] of hero.ground || []) {
    const i = r * f.cols + c;
    if (terrain.data[i] !== f.nodata && cm < terrain.data[i]) { terrain.data[i] = cm; moved += 1; }
  }
  // Then what the landmark leaves in the open: no old hill in spikes between its floors, no lumps round its foot (evenGround).
  for (const hero of heroes) for (const [c, r, cm] of hero.even || []) {
    const i = r * f.cols + c;
    if (terrain.data[i] !== f.nodata) { terrain.data[i] = cm; moved += 1; }
  }
  return moved;
}
settleHeroGround(TERRAIN, HERO_PLACES, HERO_BUILDINGS);
//: A roof the lidar says is hipped, on an outline OpenStreetMap gives no shape: drawn on the
//: smallest rectangle round the outline (the footprints it is read on are within 8% of one).
//: Tested against roofs labelled from the photographs: right 64-76% of the time, the rest roofs
//: with crossing ridges, never a flat roof (scripts/measure_roof_shapes.py).
function applyLidarRoofShapes(data, shapes) {
  if (shapes?.schema !== "kerbside.roof_shapes/1" || !Array.isArray(data?.ways)
      || !["west","east","north","south"].every(k=>shapes.bbox?.[k]===data.bbox?.[k])) return 0;
  let applied = 0;
  for (const feature of data.ways) {
    if (feature.kind !== "building" || feature.shape) continue;
    const entry = shapes.buildings?.[String(feature.osm_id)];
    if (!entry || entry.guard?.n !== feature.points?.length
        || !entry.guard.first?.every((v, j) => v === feature.points[0][j])) continue;
    feature.shape = { parts: [{ outer: entry.outer, roof: entry.roof, roof_height_m: entry.roof_height_m }], source: "lidar" };
    applied += 1;
  }
  return applied;
}
{ const hipped = applyLidarRoofShapes(DATA, LIDAR_ROOF_SHAPES); if (hipped) console.info(`kerbside: ${hipped} hipped roofs from the lidar`); }
// Evidence annotations are not a replacement world. An exact-footprint guard prevents a
// stale sidecar from applying a restroom style to a newer/changed canonical building.
function applyParkEvidence(data, evidence) {
  if (evidence?.schema !== "kerbside.park_evidence/1" || evidence.geometry_modified !== false) return [];
  const structures = [], objects = evidence.objects || [];
  const byBuilding = new Map();
  for (const object of objects) {
    if (object.render === "canonical_building_style") {
      const key = String(object.canonical_building_id);
      if (!byBuilding.has(key)) byBuilding.set(key, []);
      byBuilding.get(key).push(object);
    } else if (object.render === "inventory_structure" && object.semantic_confidence > 0
        && object.p?.some(p => p[0]>=data.bbox.west && p[0]<=data.bbox.east
          && p[1]>=data.bbox.south && p[1]<=data.bbox.north)) {
      structures.push({ kind: "building", osm_id: object.id, points: object.p,
        height_m: object.height_m, height_source: object.height_basis, covered: true,
        parkFacility: object, name: object.name, archetype: "park_facility" });
    }
  }
  for (const feature of data.ways) {
    const claims = byBuilding.get(String(feature.osm_id)) || [];
    const claim = claims.find(c => c.canonical_points?.length === feature.points?.length
      && c.canonical_points.every((p,i)=>p.every((v,j)=>v === feature.points[i][j]))
      && c.canonical_height_m === (feature.height_m ?? null));
    if (claim) feature.parkFacility = claim;
    const path = evidence.paths?.[String(feature.osm_id)];
    if (["path", "sidewalk"].includes(feature.kind) && path
        && path.points?.length === feature.points?.length
        && path.points.every((p,i)=>p.every((v,j)=>v === feature.points[i][j]))) {
      feature.path_surface = path.resolved;
      feature.path_runs = path.runs;
      feature.path_width_m = path.width_m;
      feature.park_id = path.park_id;
    }
  }
  return structures;
}
const PARK_STRUCTURES = applyParkEvidence(DATA, PARK_EVIDENCE);
function applyStorefrontNames(data, inventory) {
  const bbox = data.bbox;
  if (inventory?.schema !== "kerbside.storefront_names/1" || inventory.geometry_modified !== false
      || !["west","east","north","south"].every(k=>inventory.bbox?.[k]===bbox?.[k])) return 0;
  let applied=0;
  for (const feature of data.ways) {
    if (feature.kind !== "building") continue;
    const entry=inventory.buildings?.[String(feature.osm_id)];
    if (!entry || entry.height_m !== (feature.height_m ?? null)
        || !Array.isArray(entry.points) || entry.points.length !== feature.points?.length
        || !entry.points.every((p,i)=>Array.isArray(p) && p.length===2
          && p.every((v,j)=>Number.isFinite(v) && v===feature.points[i][j]))) continue;
    const names=(entry.shops || []).filter(s=>s && typeof s.n === "string"
      && s.n.trim() && s.n.length<=200 && typeof s.t === "string");
    if (!names.length) continue;
    // A tenant point does not establish a ground-floor shopfront or its sign position.
    // Keep names searchable/on the address card without inventing new facade geometry.
    feature.tenant_names=names;
    applied+=1;
  }
  return applied;
}
applyStorefrontNames(DATA, STORE_NAMES);
//: The ground truth: the world as mapped, drawn with nobody's edits over it (Settings, "Ground
//: truth only", or ?truth=1). The data is never written with edits; they are drawn over it
//: (tools/record_ground_truth.py keeps a copy of the data as it was built).
const GROUND_TRUTH_KEY = "kerbside:ground-truth";
const GROUND_TRUTH = (() => {
  if (new URLSearchParams(location.search).has("truth")) return true;
  try { return localStorage.getItem(GROUND_TRUTH_KEY) === "1"; } catch { return false; }
})();
if (GROUND_TRUTH) console.info("kerbside: ground truth only: the mapped world, without anyone's edits");
//: What people drew on their own fronts (docs/exterior-editor.mjs): the edits published for
//: everyone (scripts/merge_exterior_edits.py), and over them this browser's own.
const EXTERIOR_EDITS_KEY = "kerbside:exterior-edits:v1";
// The canonical edits -- what verified editors saved, for everyone -- asked for beside the
// published file, so a building's own windows give way to them as it is built.
const [PUBLISHED_EXTERIOR_EDITS, CANONICAL_EXTERIOR_EDITS] = GROUND_TRUTH ? [null, {}] : await Promise.all([
  fetch(asset("sf-corridor-exterior-edits.json"), { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  // A region drawn beside the page has the page's own (it fetched them): a verified edit shows there too.
  META ? {} : ATTACH ? (ATTACH.canonicalEdits || {}) : accountLibrary().then((m) => m.canonicalEdits()).catch(() => ({})),
]);
//: The newer of two edits of one building (by when each was saved).
const newerEdit = (a, b) => (!a ? b || null : !b ? a : String(b.updated || "") > String(a.updated || "") ? b : a);
const publishedExteriorEdit = (id) => newerEdit(PUBLISHED_EXTERIOR_EDITS?.edits?.[id], CANONICAL_EXTERIOR_EDITS?.[id]);
function localExteriorEdits() {
  try { return JSON.parse(localStorage.getItem(EXTERIOR_EDITS_KEY) || "{}") || {}; } catch { return {}; }
}
const EXTERIOR_EDITS = new Map();
{
  const published = PUBLISHED_EXTERIOR_EDITS?.schema === "kerbside.exterior_edits/1" ? PUBLISHED_EXTERIOR_EDITS.edits || {} : {};
  const local = META || GROUND_TRUTH ? {} : localExteriorEdits();
  for (const id of new Set([...Object.keys(published), ...Object.keys(CANONICAL_EXTERIOR_EDITS || {}), ...Object.keys(local)])) {
    EXTERIOR_EDITS.set(id, newerEdit(publishedExteriorEdit(id), local[id]));
  }
}
const MATERIAL_ASSIGNMENTS = await fetch(asset("sf-corridor-materials.json"), { cache: "no-cache" })
  .then((r) => r.ok ? r.json() : { assigned: {} })
  .catch(() => ({ assigned: {} }));
// Image-derived visual fits are optional and reviewed, never canonical replacements. They come in
// immutable tiles (tools/tile_frontage_fits.py): the small manifest is revalidated, and only the
// tiles over this page's area are fetched -- each named by its content's hash, so cached for good.
// The whole city's fits in one file was 67 MB fetched by every page before it drew a building.
const FRONTAGE_FITS = await loadFrontageFits();
// Researched storefront exteriors (smc.exteriors; docs/30-storefront-exterior-inference.md),
// published by scripts/publish_store_exteriors.py the way the frontage fits are: a small shared
// manifest names each world's plans by its area, and only those over this page's are fetched.
// The worlds themselves are not rewritten (their bytes are what names and fits are bound to).
// The renderer and its chain marks have fixed names beside the manifest, and a plan file must be
// a storefront-exteriors.json on this site, so a manifest can never point the page at other code;
// with no manifest, or none over this area, nothing more loads and the map draws as before.
const STOREFRONT_PLAN_PATH=/^(?:(?:regions|app-regions)\/[a-z0-9-]+\/)?storefront-exteriors\.json$/;
async function loadStoreExteriorBundle() {
  const index=await fetch(sharedAsset("storefront-exteriors.manifest.json"),{cache:"no-cache"})
    .then(r=>r.ok?r.json():null).catch(()=>null);
  if(index?.schema!=="kerbside.storefront_exterior_tiles/1" || !Array.isArray(index.tiles))return null;
  const b=LIGHT_SPEC ? {west:LIGHT_SPEC.box[0],south:LIGHT_SPEC.box[1],east:LIGHT_SPEC.box[2],north:LIGHT_SPEC.box[3]} : DATA.bbox;
  const wanted=index.tiles.filter(t=>typeof t?.path==="string" && STOREFRONT_PLAN_PATH.test(t.path)
    && Array.isArray(t.bbox) && (!b || (t.bbox[0]<=b.east && t.bbox[2]>=b.west && t.bbox[1]<=b.north && t.bbox[3]>=b.south)));
  if(!wanted.length)return null;
  try {
    const [plans, module, assets] = await Promise.all([
      Promise.all(wanted.map(t=>fetch(sharedAsset(`${t.path}?v=${encodeURIComponent(t.sha256 || "")}`))
        .then(r=>r.ok?r.json():null).catch(()=>null))),
      import(sharedAsset(`storefront-renderer.mjs?v=${encodeURIComponent(index.renderer_sha256 || "")}`)),
      fetch(sharedAsset("storefront-assets/manifest.json")).then(r=>r.ok?r.json():null),
    ]);
    // Worlds overlap (the Mission is inside the corridor): each keeps its own plans, and a
    // building takes the first that fits the shell it is drawn with.
    const collections=plans.filter(c=>c?.schema==="kerbside.storefront_exteriors/1" && c.buildings);
    if(!collections.length || !assets)return null;
    const base=new URL(sharedAsset("storefront-assets/"),location.href).href;
    const renderer=await module.createExteriorRenderer(THREE,assets,base);
    // Which fronts stand side by side along a street, from every plan loaded: a front's colour
    // and its piers depend on its neighbours', and must not depend on what is drawn first.
    renderer.setCollections?.(collections);
    return {collections,renderer,bound:module.boundExterior};
  } catch(error) {
    console.warn("Storefront exteriors unavailable; retaining original renderer",error);
    return null;
  }
}
//: A house whose pitched roof was measured: its walls end at the eaves, and the slopes lie on them
//: (module 12 measuredRoofGeometry). Not one whose front was fitted to a photograph at the height it
//: has (one read since, for this roof's eaves, is: build_photo_fronts.py), nor one OpenStreetMap draws in parts; a hip read off the laser before gives way to it.
function applyMeasuredRoofs(data, roofs) {
  if (roofs?.schema !== "kerbside.measured_roofs/1" || !Array.isArray(data?.ways)
      || !["west","east","north","south"].every(k=>roofs.bbox?.[k]===data.bbox?.[k])) return 0;
  let applied = 0;
  for (const feature of data.ways) {
    const entry = feature.kind === "building" ? roofs.buildings?.[String(feature.osm_id)] : null;
    if (!entry || (feature.shape && feature.shape.source !== "lidar") || entry.guard?.n !== feature.points?.length
        || !entry.guard.first?.every((v, j) => v === feature.points[0][j])
        || (frontageFitFor(feature) && Math.abs(frontageFitFor(feature).height_m - entry.eave_m) > 0.05)) continue;
    delete feature.shape;
    feature.measuredRoof = entry;
    feature.height_m = entry.eave_m;
    applied += 1;
  }
  return applied;
}
{ const pitched = applyMeasuredRoofs(DATA, MEASURED_ROOFS); if (pitched) console.info(`kerbside: ${pitched} pitched roofs as measured`); }
const STORE_EXTERIOR_RUNTIME = await loadStoreExteriorBundle();
//: A plan made by rule for a building of shops the bundle has none for: on its street wall, a bay
//: a named business. Not where a person or a photograph has said what the front is, nor where a
//: garage is cut into that wall.
let storeFallbackCount=0, storeOpenedCount=0;
const storeFallbackSample=[];
function storeFallbackPlan(feature) {
  const renderer=STORE_EXTERIOR_RUNTIME.renderer, height=Number(feature.height_m);
  if (!renderer.fallbackPlan || typeof hasStorefront!=="function" || feature.kind!=="building" || !hasStorefront(feature)
      || frontageFitFor(feature) || !(height>=2.6) || !(feature.points?.length>=4) || feature.shape) return null;
  const wall=storefrontWall(feature);
  if (!wall || wall.span<STOREFRONT_MIN_WALL_M || garagesOnWall(feature,wall).length) return null;
  const origin=feature.points[0], [ox,oy]=xy(origin[0],origin[1]);
  const ring=feature.points.map(p=>{const [x,y]=xy(p[0],p[1]);return [x-ox,y-oy];});
  if (Math.hypot(ring[0][0]-ring.at(-1)[0],ring[0][1]-ring.at(-1)[1])>.001) return null;
  let edge=-1;
  for (let i=0;i+1<ring.length;i+=1) {
    const mx=(ring[i][0]+ring[i+1][0])/2+ox, my=(ring[i][1]+ring[i+1][1])/2+oy;
    if (Math.hypot(mx-wall.x,-my-wall.z)<.05) { edge=i; break; }
  }
  if (edge<0) return null;
  return renderer.fallbackPlan({id:String(feature.osm_id),ring,canonical_points:feature.points,origin_lon_lat:[origin[0],origin[1]],
    height_m:height,edge,archetype:feature.archetype,tenants:(feature.shops || []).map(s=>({name:s?.n?.trim() || null,category:s?.t || null}))});
}
//: The researched exterior for this building, or null: none in the bundle, a front a person
//: drew (theirs wins), or a shell it no longer fits (buildingMesh turns it off).
const storeExteriorBound=new WeakMap(), storeExteriorDrawn=new WeakMap();
function storeExteriorFor(feature) {
  if(feature._storeExteriorDisabled || feature.exteriorEdit || !STORE_EXTERIOR_RUNTIME)return null;
  // Asked of a building by every detail pass it has; the shell it is matched against does not
  // change while the feature lives, so the match is made once.
  if(!storeExteriorBound.has(feature)) {
    let plan=null;
    for(const collection of STORE_EXTERIOR_RUNTIME.collections) {
      if((plan=STORE_EXTERIOR_RUNTIME.bound(feature,collection)))break;
    }
    if (plan) {
      const shops=[...(feature.shops || []),...(feature.tenant_names || [])].filter(s=>s.n?.trim());
      const address=feature.address?.formatted;
      plan={...plan,facades:plan.facades.map(face=>{
        const match=shops.find(s=>s.t===face.category) || (shops.length===1 ? shops[0] : null);
        if (!match || face.brand || (face.name && face.name!==address && !/^\d+\s/.test(face.name))) return face;
        return {...face,name:match.n,signs:face.signs.map(s=>s.source_record || s.asset ? s : {...s,text:match.n})};
      })};
      // A business the map names here that the plan has no front for: one by rule on the street
      // wall still open (storefront-renderer.mjs openFronts) -- the Apple Store on Chestnut stood
      // behind bare wall.
      const renderer=STORE_EXTERIOR_RUNTIME.renderer;
      if (renderer.openFronts) {
        const opened=renderer.openFronts(plan,shops.map(s=>({name:s.n.trim(),category:s.t || null})),feature.archetype);
        if (opened!==plan) { storeOpenedCount+=opened.opened_fronts || 0; plan=opened; }
      }
    }
    // A shop building the bundle has no plan for gets one made by rule (fallbackPlan): the same
    // body as every other front, in place of the painted picture of a shop front.
    if (!plan && (plan=storeFallbackPlan(feature))) { storeFallbackCount+=1; if (storeFallbackSample.length<12) storeFallbackSample.push({id:plan.id,at:feature.centroid || feature.points[0],normal:plan.facades[0].normal,names:plan.facades.map(f=>f.name)}); }
    // The plan with its body (storefront-renderer.mjs composePlan): the same doors and measured
    // openings, its unmeasured windows on the body's sill and head lines, so the rooms behind,
    // the inside faces and the drawing all see one front.
    if (plan && STORE_EXTERIOR_RUNTIME.renderer.compose) plan=STORE_EXTERIOR_RUNTIME.renderer.compose(plan);
    storeExteriorBound.set(feature,plan);
  }
  return storeExteriorBound.get(feature);
}
window.kerbsideStorefrontExteriors=()=>({enabled:Boolean(STORE_EXTERIOR_RUNTIME),
  buildings:(STORE_EXTERIOR_RUNTIME?.collections || []).reduce((n,c)=>n+Object.keys(c.buildings).length,0),
  madeByRule:storeFallbackCount,madeByRuleSample:storeFallbackSample,openedFronts:storeOpenedCount,
  missingAssets:STORE_EXTERIOR_RUNTIME?.renderer?.missingAssets || [],canonicalGeometryModified:false});
const MUNICIPAL_CONTEXT = await (async()=>{
  const index=await fetch(sharedAsset("municipal-context.manifest.json"),{cache:"no-cache"}).then(r=>r.ok?r.json():null).catch(()=>null);
  const b=DATA.bbox, found=index?.regions?.find(r=>r.bbox[0]<b.north && r.bbox[2]>b.south && r.bbox[1]<b.east && r.bbox[3]>b.west);
  if(!found)return null;
  const context=await fetch(sharedAsset(found.path)).then(r=>r.ok?r.json():null).catch(()=>null);
  return context?.schema==="kerbside.municipal_context/1" ? context : null;
})();
const municipalUsage={sidewalks:0,curbColourRecords:0,referenceRecords:MUNICIPAL_CONTEXT?.references?.length || 0};
window.kerbsideMunicipal=()=>({...municipalUsage,sources:MUNICIPAL_CONTEXT?.sources || [],measuredGeometryChanged:false});
async function loadFrontageFits() {
  const empty = { schema: "kerbside.facade_fits/1", buildings: {} };
  const manifest = await fetch(sharedAsset("sf-corridor-frontage-fits.manifest.json"), { cache: "no-cache" })
    .then((r) => r.ok ? r.json() : null).catch(() => null);
  if (!manifest || !Array.isArray(manifest.tiles)) return empty;
  const b = LIGHT_SPEC ? {west:LIGHT_SPEC.box[0],south:LIGHT_SPEC.box[1],east:LIGHT_SPEC.box[2],north:LIGHT_SPEC.box[3]} : DATA.bbox;
  const wanted = manifest.tiles.filter((t) => !b || (t.bbox[0] <= b.east && t.bbox[2] >= b.west
    && t.bbox[1] <= b.north && t.bbox[3] >= b.south));
  const url = (path) => manifest.base ? `${manifest.base.replace(/\/+$/, "")}/${path}` : sharedAsset(path);
  const parts = await Promise.all(wanted.map((t) => fetch(url(t.path))
    .then((r) => r.ok ? r.json() : null).catch(() => null)));
  for (const part of parts) Object.assign(empty.buildings, part?.buildings || {});
  return empty;
}
function frontageNormalFor(fit) {
  if(![fit?.a,fit?.b].every(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite)))return null;
  const [ax,ay]=xy(...fit.a),[bx,by]=xy(...fit.b),L=Math.hypot(bx-ax,by-ay);
  if(L<.2)return null;
  const tx=(bx-ax)/L,tz=(ay-by)/L;
  const ring=fit.canonical_footprint;
  let expected=null;
  if(Array.isArray(ring) && ring.length>=3) {
    if(!ring.every(p=>Array.isArray(p) && p.length>=2 && p.slice(0,2).every(Number.isFinite)))return null;
    const local=ring.map(p=>{const [x,y]=xy(...p);return [x,-y];});
    const signed=local.reduce((sum,p,i)=>{const q=local[(i+1)%local.length];return sum+p[0]*q[1]-q[0]*p[1];},0);
    if(!Number.isFinite(signed) || Math.abs(signed)<.01)return null;
    let bestOverlap=0;
    for(let i=0;i<local.length;i++) {
      const p=local[i],q=local[(i+1)%local.length],dx=q[0]-p[0],dz=q[1]-p[1],length=Math.hypot(dx,dz);
      if(length<.03 || Math.abs((dx*tx+dz*tz)/length)<.96)continue;
      const off=Math.max(Math.abs((p[0]-ax)*-tz+(p[1]+ay)*tx),Math.abs((q[0]-ax)*-tz+(q[1]+ay)*tx));
      if(off>.06)continue;
      const limits=[(p[0]-ax)*tx+(p[1]+ay)*tz,(q[0]-ax)*tx+(q[1]+ay)*tz];
      const overlap=Math.min(L,Math.max(...limits))-Math.max(0,Math.min(...limits));
      if(overlap<=bestOverlap)continue;
      bestOverlap=overlap;
      expected=signed>0 ? [dz/length,-dx/length] : [-dz/length,dx/length];
    }
    if(!expected)return null; // registered plane has no bound canonical front edge
  }
  const n=fit.front_normal_enu;
  if(n!==undefined) {
    if(!Array.isArray(n) || n.length!==2 || !n.every(Number.isFinite)
       || Math.abs(Math.hypot(...n)-1)>.001)return null;
    const scene=[n[0],-n[1]];
    if(Math.abs(scene[0]*tx+scene[1]*tz)>.01
       || (expected && scene[0]*expected[0]+scene[1]*expected[1]<.99))return null;
    return scene;
  }
  // Legacy fits may recover orientation from their exact bound footprint, never
  // from an unconditional left-hand normal or arbitrary endpoint order.
  return expected;
}
function frontageFitFor(feature) {
  // A fit the reconstructor accepted (match_frontage_facades.py, auto_review), or one a person
  // reviewed: either is drawn.
  if (FRONTAGE_FITS.schema !== "kerbside.facade_fits/1") return null;
  const fit = FRONTAGE_FITS.buildings?.[String(feature.osm_id)];
  if (!fit || !["reviewed_inferred_visual_parameters", "auto_accepted_visual_parameters"].includes(fit.review_status)
      || fit.canonical_geometry_modified || fit.conflicts?.length
      || (fit.openings || []).some(o=>o.kind === "garage_candidate" && o.recess?.render_steps)
      || !Array.isArray(fit.canonical_footprint) || !Array.isArray(feature.points)
      || JSON.stringify(fit.canonical_footprint) !== JSON.stringify(feature.points)
      || !Number.isFinite(fit.height_m) || !Number.isFinite(Number(feature.height_m))
      || Math.abs(Number(feature.height_m) - fit.height_m) > 0.05) return null;
  return fit;
}
function houseCertainty(feature) {
  const fit = frontageFitFor(feature);
  const appearance = (MATERIAL_ASSIGNMENTS.assigned || {})[String(feature.osm_id)];
  return {
    level: fit?.certainty?.tier || "low",
    aiReviewRequired: fit?.certainty?.ai_review_required ?? true,
    front: fit ? "reviewed photo-derived visual layout (not surveyed)" : "inferred facade layout",
    appearance: fit ? "reviewed image appearance" : appearance ? "photo-classified appearance" : "procedural appearance",
    height: feature.height_source || "unknown height source",
    unseenSides: "inferred", metricAccuracy: fit?.inch_accuracy_verified ? "independently verified" : "not inch-verified",
  };
}
document.getElementById("obs").textContent = DATA.summary.observations.toLocaleString();
document.getElementById("eligible").textContent = DATA.summary.eligible.toLocaleString();
document.getElementById("seq").textContent = DATA.summary.sequences.toLocaleString();
document.getElementById("cells").textContent = DATA.summary.coverage_cells.toLocaleString();
document.getElementById("surfaces").textContent = (DATA.summary.cv_depth.surface_rows || 0).toLocaleString();
document.getElementById("measured").textContent = (DATA.summary.cv_depth.measured_curb_height_count || 0).toLocaleString();
const detailBytes = (DETAIL_MANIFEST.shards || []).reduce((sum, shard) => sum + (shard.bytes || 0), 0);
document.getElementById("detailnote").textContent = DETAIL_MANIFEST.shards.length
  ? `Full source detail — ${(detailBytes / 1e6).toFixed(1)} MB in two lossless archive shards; the nearby half loads automatically when you inspect a feature.`
  : "Full source detail is unavailable in this build; render geometry remains complete.";


const canvas = document.getElementById("scene");
if (!ATTACH) {
  // The browser takes the context back under memory pressure and usually returns it (the
  // renderer rebuilds what it drew): only one not back in ten seconds stops the map.
  let contextLostTimer = 0;
  canvas.addEventListener("webglcontextlost", () => {
    window.kerbsideBoot.contextLost = true;
    clearTimeout(contextLostTimer);
    contextLostTimer = setTimeout(() => {
      window.kerbsideBoot.error = "The graphics context was interrupted. Please retry the map.";
      window.kerbsideBoot.errorKind = "graphics";
    }, 10000);
  });
  canvas.addEventListener("webglcontextrestored", () => {
    clearTimeout(contextLostTimer);
    window.kerbsideBoot.contextLost = false;
    globalThis.__kerbsideWallRelief?.restore?.();
    if (window.kerbsideBoot.errorKind === "graphics") {
      window.kerbsideBoot.error = null; window.kerbsideBoot.errorKind = null;
    }
  });
}
// A logarithmic depth buffer, because this scene spans five orders of magnitude: a 126 mm kerb
// has to stay distinct from the road it sits on while a two-kilometre corridor is on screen. With
// the ordinary buffer, precision falls with the square of distance -- at a thousand metres it is
// about 0.6 m, and street markings separated by two centimetres flickered in and out as the
// depth test picked a different winner each frame.
const renderer = ATTACH ? ATTACH.renderer : new THREE.WebGLRenderer({
  // In the headset the view ends a couple of hundred metres off, where the ordinary buffer is
  // fine-grained enough, and the logarithmic one costs a headset's GPU its early depth test.
  canvas, antialias: true, alpha: false, logarithmicDepthBuffer: !META,
});
// Each new shader was checked for errors by reading its program log at once, which waits for
// the driver to finish compiling it: a whole-second stall the first time a house's windows,
// a sign or a tree kind came into view. The shaders are the library's own; the check is off.
if (renderer.debug) renderer.debug.checkShaderErrors = false;
// compileAsync (r160) polls each material's program until the driver has it ready. A material
// disposed while it waits (a tile rebuilt, a car gone) has no program any more, and the poll threw
// "reading 'isReady'" from a timer: the promise never settled, so whatever waited on it (the
// compile gate, module 27) waited for good (2026-12-01). A material with no program counts as done.
if (!ATTACH && renderer.compileAsync) {
  renderer.compileAsync = function compileAsyncSafe(object, camera, scene = null) {
    const pending = this.compile(object, camera, scene);
    const props = this.properties;
    return new Promise((resolve) => {
      const check = () => {
        pending.forEach((material) => {
          const program = props.get(material).currentProgram;
          if (!program || program.isReady()) pending.delete(material);
        });
        if (pending.size) setTimeout(check, 10); else resolve(object);
      };
      setTimeout(check, 10);
    });
  };
}
//: An instanced mesh with no instances (a fleet's taxi signs with no taxi out, an event's props
//: between events) was still issued by three.js r160 -- program, uniforms and an empty instanced
//: draw, in the view and again in every shadow pass: a dozen empty draws a frame each (docs/111).
//: While the renderer draws, such a mesh reads as hidden; at every other time `visible` is what
//: the page set, so nothing that reads it to decide its own updates is changed by this.
if (!ATTACH && !THREE.InstancedMesh.prototype.__emptySkip) {
  const proto = THREE.InstancedMesh.prototype;
  let drawing = 0;
  Object.defineProperty(proto, "__emptySkip", { value: true });
  Object.defineProperty(proto, "visible", {
    configurable: true,
    get() { return this._shown !== false && !(drawing && this.count === 0); },
    set(v) { this._shown = v; },
  });
  const render = renderer.render;
  renderer.render = function renderSkippingEmpty(scene, cam) {
    drawing++;
    try { return render.call(this, scene, cam); } finally { drawing--; }
  };
}
