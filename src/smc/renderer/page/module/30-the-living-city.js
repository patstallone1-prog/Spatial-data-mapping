// ---- the living city: people, traffic, money and law (docs/city/) ------------------------------
//
// Kerbside V2 in the page: the district's thousand people keeping their own days on its streets,
// its traffic, and you with a wallet, a room, a job, a car and the bills that follow -- tolls at
// the bridges' gantries, carpool and express lanes, speed cameras, parking, taxes -- on one set of
// books held by your party's host (docs/multiplayer.mjs carries it). docs/city/view.mjs does all
// of it; this part hands it what it needs of the page, as the multiplayer part does. Not on the
// headset or in a region drawn inside another's page.

//: Whether (x, z) is water by the map: in a region drawn inside this page, that region's own water
//: map (none there, and nothing is called water); here, this page's, and past its grid the Bay's
//: outline.
function waterMaskAt(x, z) {
  const guest = typeof guestUnder === "function" ? guestUnder(x, z) : null;
  if (guest?.ready) {
    if (!guest.api.mappedWaterAt) return null;
    const [gx, gz] = hostToGuest(guest, x, z);
    return guest.api.mappedWaterAt(gx, gz);
  }
  let wet = typeof mappedWaterAt === "function" ? mappedWaterAt(x, z) : null;
  if (wet === null && typeof perimeterWaterAt === "function" && outsideTerrainGrid(x, z)) wet = perimeterWaterAt(x, z);
  return wet;
}
//: A body of water the map closes in at (x, z) -- a pond, a lake, a fountain's basin -- in this
//: page's own world: {inland, basin}.
function cityInlandAt(x, z) {
  if (typeof INLAND_MASK === "undefined" || !INLAND_MASK || !TERRAIN_FRAME) return { inland: false, basin: false };
  const f = TERRAIN_FRAME, [east, north] = pageToTerrain(x, z, f);
  const c = Math.floor((east - f.x0) / f.step_m), r = Math.floor((north - f.y0) / f.step_m);
  if (r < 0 || c < 0 || r >= f.rows || c >= f.cols || !INLAND_MASK[r * f.cols + c]) return { inland: false, basin: false };
  const body = INLAND_WATER.find((w) => w.body.cells.includes(r * f.cols + c));
  return { inland: true, basin: Boolean(body && body.body.cells.length <= INLAND_WATER_BASIN_CELLS) };
}
//: The water at (x, z), if any, and which water it is: a fountain's basin or a pond the map
//: closes in, the Bay, the ocean, an estuary -- told apart by where it is (docs/city/rules.json).
function cityWaterAt(x, z) {
  if (typeof livingCity === "undefined" || !livingCity?.rules || waterMaskAt(x, z) !== true) return null;
  const guest = typeof guestUnder === "function" ? guestUnder(x, z) : null;
  const inland = guest?.ready ? (guest.api.cityInlandAt ? guest.api.cityInlandAt(...hostToGuest(guest, x, z)) : { inland: false, basin: false }) : cityInlandAt(x, z);
  const lon = midLon + x / metersPerLon, lat = midLat - z / metersPerLat;
  const cls = livingCity.classifyWater({ lon, lat, ...inland });
  return livingCity.water(cls, { lon, lat });
}
//: Whether the walker would stand on open water at (x, z): on the water's surface, not a deck,
//: a pier or a floor over it. Nobody walks on water.
function walkerOnWater(x, z, feet) {
  if (waterMaskAt(x, z) !== true) return false;
  return walkerGroundInfo(x, z, feet).kind === "terrain";
}

var livingCity = null;
//: Whether this page starts the living city at all (not the headset, not ?city=0): the loading
//: screen waits for its people and traffic only then.
var livingCityWanted = false;
// ---- City mode's own area: four neighbourhoods, a window of them built round you -------------
//
// City mode is played in the Marina, Cow Hollow, Pacific Heights and Russian Hill (docs/124): from
// the water to Bush Street, from Lyon to Taylor. Switched to, the first window is built in full
// behind a loading screen -- the Marina's own box when you start there (Chestnut, Union and
// Lombard, the Marina Green and the Palace of Fine Arts), the moving window's square elsewhere --
// and the memory watch does not build it again smaller. Walking on, the window moves with you:
// the next is built while the one you are in stays drawn (cityWindowStep), and swapped in when it
// is ready, as Explore's is. Two Marina-sized windows are not held at once (2.7 GB the one,
// measured 2026-12-13, against the tab's ~4.1 GB), so the ones after the first are smaller. The
// view (held near the street, CITY_MAX_ORBIT_M) sees a few blocks; past the window it is the
// simple city. The walker and the car stop at the four neighbourhoods' edge. Explore streams the
// map as before.
const CITY_AREA = {
  name: "the Marina, Cow Hollow, Pacific Heights and Russian Hill",
  // [south, west, north, east] (module 00).
  bbox: KB_CITY_AREA_BBOX,
  // The first window, when you start in the Marina: its box as it was (1.6 km²).
  marina: KB_MARINA_BBOX,
  // Where you start if you were elsewhere: Chestnut and Fillmore.
  start: [-122.4363, 37.8008],
  // The view's reach: the far plane and the haze.
  farM: 1600, fogNear: 450, fogFar: 1500,
  // The world's cells kept while the area is held: enough for the window that moves with you to
  // find most of its cells again.
  cellBytes: 96 * 1048576,
  // The first window anywhere else (m, east-west by north-south): the moving window's size. A
  // Marina-sized box in Russian Hill took 405 s to build headless and held 4.48 GiB (the Marina's:
  // 167 s, about 3.3 GiB), its blocks that much denser in buildings and trees.
  firstWindowM: [760, 760],
  // The window that moves with you after the first (m on a side): two are held while one is
  // swapped for the next.
  windowM: 760,
  // The next window is asked for when you come within this of the edge of the one you are in (m),
  // and sooner by as far as you go while one is built.
  keepM: 170,
  // The least a window's side is cut to (m) when the heap has no room for a full one: a dense
  // neighbourhood costs more a km² than the Marina (Russian Hill's blocks about 2.4 times).
  windowMinM: 450,
};
//: Which neighbourhood (x, z) is in (docs/city-neighbourhoods.json, from the city's own street
//: list): "Marina", "Cow Hollow", "Pacific Heights", "Russian Hill", another's name, or null.
let cityNeighbourhoods = null;
fetch(sharedAsset("city-neighbourhoods.json")).then((r) => (r.ok ? r.json() : null)).then((grid) => {
  if (!grid?.grid) return;
  // Each cell the area holds, and those within two cells of one (a border street's far kerb).
  const { rows, cols } = grid, area = new Set(grid.city_area.map((n) => String.fromCharCode(65 + grid.names.indexOf(n))));
  const own = new Uint8Array(rows * cols);
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) own[r * cols + c] = area.has(grid.grid[r][c]) || grid.grid[r][c] === "." ? 1 : 0;
  const held = new Uint8Array(rows * cols);
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
    if (!own[r * cols + c]) continue;
    for (let dr = -2; dr <= 2; dr += 1) for (let dc = -2; dc <= 2; dc += 1) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && cc >= 0 && rr < rows && cc < cols) held[rr * cols + cc] = 1;
    }
  }
  cityNeighbourhoods = { ...grid, held };
}).catch(() => {});
function cityGridCell(x, z) {
  const g = cityNeighbourhoods;
  if (!g) return -1;
  const lon = midLon + x / metersPerLon, lat = midLat - z / metersPerLat;
  const c = Math.floor((lon - g.west) * g.metres_per_lon / g.cell_m), r = Math.floor((lat - g.south) * 111320 / g.cell_m);
  return r < 0 || c < 0 || r >= g.rows || c >= g.cols ? -2 : r * g.cols + c;
}
function cityNeighbourhoodAt(x, z) {
  const i = cityGridCell(x, z), g = cityNeighbourhoods;
  if (i < 0) return null;
  const ch = g.grid[Math.floor(i / g.cols)][i % g.cols];
  return ch === "." ? null : g.names[ch.charCodeAt(0) - 65];
}
window.kerbsideNeighbourhoodAt = (x, z) => cityNeighbourhoodAt(x ?? avatar.position.x, z ?? avatar.position.z);
//: null in Explore; in City: {ready, requested, placed}.
//: What a cover's surface is underfoot: turf, soil, sand, concrete, or null where it is not known
//: (and nothing is taken from it by hand).
function kbGroundKindOf(surface) {
  const s = String(surface || "");
  // (Whole names: "park" is a lawn and "parking_lot" is not.)
  if (/^(yard|park|grass|inferred:grass|park:(dog_area|garden|picnic[a-z_:]*))$/.test(s)) return "turf";
  if (/^(median_soil|hedge|tree_pit(\|.*)?)$/.test(s)) return "soil";
  if (/^beach$/.test(s)) return "sand";
  if (/^(plaza|front_walk|service_yard|neutral_ground|court|court_line|parking_lot|parking_bays|inferred:(paving|asphalt|service)|park:(play_surface|skatepark_surface|playground[a-z_:]*)|median|transit_island|kerb|walk|walk_narrow|walk_underlay)$/.test(s)) return "concrete";
  return null;
}
//: The attached region, where it and not this page's own world holds building ``id`` (in City
//: mode the Marina is one); null where this page's world answers for it.
function cityShopGuest(id) {
  const g = typeof activeGuest !== "undefined" && activeGuest?.ready && activeGuest.api.cityShop ? activeGuest : null;
  if (!g || !g.api.cityShop.has(id)) return null;
  return !hostWorldActive || typeof footprintById === "undefined" || !footprintById.has(String(id)) ? g : null;
}
//: The room every player in City mode shares (multiplayer.mjs: a code of 4 to 12 letters).
const CITY_ROOM = "KERBSIDECITY";
var cityLock = null;
//: The living city running behind the loading screen, once the area is built and until the world
//: is loaded through: its people and traffic come out and get moving before anyone is let in.
function cityWarming() {
  return Boolean(cityLock?.ready) && appMode === "city" && !worldLoadedNow && document.body.classList.contains("home-open");
}
function cityAreaBoxXZ() {
  const [s, w, n, e] = CITY_AREA.bbox, [x0, y0] = xy(w, s), [x1, y1] = xy(e, n);
  return [x0, -y1, x1, -y0];
}
//: Whether (x, z) is in City mode's area (always, in Explore): inside its box and in one of its
//: four neighbourhoods (or a street's width past one) -- not Nob Hill or North Beach, which the
//: box takes a corner of.
function cityAreaHolds(x, z) {
  if (!cityLock) return true;
  const [x0, z0, x1, z1] = cityLock.box;
  if (!(x >= x0 && x <= x1 && z >= z0 && z <= z1)) return false;
  const i = cityGridCell(x, z);
  return i < 0 || Boolean(cityNeighbourhoods.held[i]);
}
//: A [west, south, east, north] box in this page's [x0, z0, x1, z1].
function cityBoxXZ([w, s, e, n]) {
  const [x0, y0] = xy(w, s), [x1, y1] = xy(e, n);
  return [x0, -y1, x1, -y0];
}
//: The first window: the Marina's box when (lon, lat) is in it, else CITY_AREA.firstWindowM round
//: (lon, lat) inside the area ([west, south, east, north]).
function cityFirstWindow(lon, lat) {
  const [ms, mw, mn, me] = CITY_AREA.marina;
  if (lon >= mw && lon <= me && lat >= ms && lat <= mn) return [mw, ms, me, mn];
  const [ew, ns] = CITY_AREA.firstWindowM;
  return cityWindowBox(lon, lat, ew / 2 / metersPerLon, ns / 2 / metersPerLat);
}
//: A box of half-widths (dLon, dLat) round (lon, lat), slid (not cut) to lie inside the area.
function cityWindowBox(lon, lat, dLon, dLat) {
  const [s, w, n, e] = CITY_AREA.bbox;
  const cx = Math.max(w + dLon, Math.min(e - dLon, lon)), cy = Math.max(s + dLat, Math.min(n - dLat, lat));
  return [Math.max(w, cx - dLon), Math.max(s, cy - dLat), Math.min(e, cx + dLon), Math.min(n, cy + dLat)];
}
const cityLoading = document.createElement("div");
cityLoading.id = "city-loading";
cityLoading.hidden = true;
cityLoading.setAttribute("role", "status");
cityLoading.style.cssText = "position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;"
  // (Nothing shows through it: behind it the area stands as plain grey forms until its houses,
  // doors and windows are in -- the owner, 2026-12-13: "a grey geometric shot which should not
  // be user visible".)
  + "background:rgb(17,24,39);color:#fff;font:600 18px/1.4 system-ui,sans-serif;text-align:center;padding:24px";
cityLoading.innerHTML = `<div id="city-loading-title">Loading the city…</div><div id="city-loading-step" style="font-weight:400;font-size:13px;opacity:.8"></div>`;
document.body.appendChild(cityLoading);
const cityLoadingCss = document.createElement("style");
cityLoadingCss.textContent = "#city-loading[hidden]{display:none!important}";
document.head.appendChild(cityLoadingCss);
//: Into City mode: the walker into the area, the area built once, the streaming held.
function enterCityArea() {
  if (META || ATTACH) return;
  cityLock = { ready: false, requested: 0, placed: false, box: cityAreaBoxXZ(), windows: 0 };
  cityDistrictKey = null;
  loadCityAreaWays();
  cityLoading.hidden = false;
  cityAreaStep();
}
function leaveCityArea() {
  const held = Boolean(cityLock);
  cityLock = null;
  cityDistrictKey = null;
  if (held) worldCellCache.maxBytes = typeof desktopMemory !== "undefined" ? desktopMemory.cellBytes : STREAM.cellBytes;
  cityLoading.hidden = true;
  fitViewToAltitude();
}
//: Watched a few times a second until the area is up: asked for once the streets can be built,
//: asked again after a failure, shown when it is ready.
function cityAreaStep() {
  if (!cityLock || cityLock.ready) return;
  const step = document.getElementById("city-loading-step");
  const built = activeGuest?.ready && activeGuest.stripKey === "city";
  if (built) {
    cityLock.ready = true;
    cityLock.windows = 1;
    // What a km² of it costs, taken as the whole heap over the first window's area: more than it
    // is (the page's own share is in it), so the first window moved to is sized on the safe side.
    {
      const b = (activeGuest.windowBoxes && activeGuest.windowBoxes[1]) || activeGuest.windowBox;
      const km2 = b ? (b[2] - b[0]) * metersPerLon * (b[3] - b[1]) * metersPerLat / 1e6 : 0;
      if (km2 > 0.05 && performance.memory?.usedJSHeapSize) cityWindowState.perKm2 = performance.memory.usedJSHeapSize / km2;
    }
    cityLoading.hidden = true;
    // Nothing more is streamed while the area is held: the cells it was built from go down to a
    // little, and the simple city's tiles under it (hidden there) are let go.
    worldCellCache.maxBytes = CITY_AREA.cellBytes;
    worldCellCache.evict();
    evictTilesHeldByCity();
    if (!cityLock.placed || citySpawnPoint()) cityPlaceWalker();
    citySpawnUsed = true;
    if (typeof settleOnSidewalk === "function") settleOnSidewalk();
    // The first view of you: out of any building, facing open ground (module 32, docs/134).
    if (typeof openingShot === "function") try { openingShot("area"); } catch (error) { console.warn("kerbside: opening shot", error); }
    // The area is built as its own region: its paved covers come off its roadways now that they are all in.
    try { activeGuest.window?.kerbside?.recutGroundOffRoads?.(); } catch (error) { console.warn(error); }
    console.info(`kerbside: ${cityNeighbourhoodAt(avatar.position.x, avatar.position.z) || "the city"} loaded for City mode in ${activeGuest.buildSeconds?.toFixed(1)} s`);
    requestFrame();
    return;
  }
  if (step) step.textContent = attaching?.progress?.textContent || (regionStreamingReady ? "Fetching the streets" : "Starting the map");
  const now = performance.now();
  if (regionStreamingReady && !attaching && now >= detailRetryAt && now - cityLock.requested > 3000) {
    // The walker into the area first, so the build and the view are where you will be.
    if (!cityLock.placed && (!cityAreaHolds(avatar.position.x, avatar.position.z) || !(citySpawnUsed || state.firstPerson))) cityPlaceWalker();
    // Built round where the walker is: the Marina's box there, a box its size elsewhere.
    const lon = midLon + avatar.position.x / metersPerLon, lat = midLat - avatar.position.z / metersPerLat;
    const box = cityFirstWindow(lon, lat), region = regionAt((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
    const title = document.getElementById("city-loading-title");
    if (title) title.textContent = `Loading ${cityNeighbourhoodAt(avatar.position.x, avatar.position.z) || "the city"}…`;
    if (region) {
      cityLock.requested = now;
      attachRegion(region, { lon: (box[0] + box[2]) / 2, lat: (box[1] + box[3]) / 2 }, STREAM.arrival, true, { strip: [box], stripKey: "city" });
    }
  }
  setTimeout(cityAreaStep, 250);
}
//: Walking on in City mode: the next window, asked for while the one you are in is still drawn
//: (module 29 checkDetailExpansion calls this in its place). Asked when you come within
//: CITY_AREA.keepM of the window's edge -- sooner by as far as you would go while it is built --
//: and only of an edge with more of the area past it; built round where you will be, led along
//: the way you are going, and slid to lie inside the area.
const cityWindowState = { at: 0, lon: null, lat: null, t: 0, margin: null, asked: 0, last: null, heapAsked: 0, km2: 0, perKm2: 0, side: null };
//: The walker about to be put at (x, z), not walking there (home, a hospital, a courthouse): no way of
//: going to be read from it. Put 26 m off to their own door as the city opened, they were taken to be
//: driving, and a second window was built ahead of them with the first hardly up (2026-12-22).
function cityWalkerJumps(x, z) {
  if (Math.hypot(x - avatar.position.x, z - avatar.position.z) > 5) cityWindowState.lon = null;
}
//: The side of the next window (m): the full CITY_AREA.windowM, or less where the heap has not
//: room for a window of what the last one cost a km² beside the one you are in (two are held while
//: one is swapped for the next), down to windowMinM.
function cityWindowSide() {
  const heap = performance.memory?.usedJSHeapSize || 0, per = cityWindowState.perKm2;
  if (!heap || !per) return CITY_AREA.windowM;
  const room = DESKTOP_MEMORY.aim - heap, km2 = Math.max(0, room) / per;
  return Math.round(Math.max(CITY_AREA.windowMinM, Math.min(CITY_AREA.windowM, Math.sqrt(km2) * 1000)));
}
//: For checks from outside: the window round you, how near its edge you are, what was asked.
window.kerbsideCityWindow = () => ({ windows: cityLock?.windows ?? 0, ready: Boolean(cityLock?.ready), attaching: Boolean(attaching),
  box: activeGuest?.stripKey === "city" ? ((activeGuest.windowBoxes && activeGuest.windowBoxes[1]) || activeGuest.windowBox) : null,
  margin: cityWindowState.margin, asked: cityWindowState.asked, last: cityWindowState.last, built: activeGuest?.buildSeconds ?? null,
  side: cityWindowState.side, perKm2MB: Math.round(cityWindowState.perKm2 / 1048576),
  neighbourhood: cityNeighbourhoodAt(avatar.position.x, avatar.position.z) });
function cityWindowStep(now) {
  if (!cityLock?.ready || attaching || now < detailRetryAt || now - cityWindowState.at < 1000) return;
  const g = activeGuest;
  if (!g?.ready || g.stripKey !== "city") return;
  cityWindowState.at = now;
  const p = avatar.position, lon = midLon + p.x / metersPerLon, lat = midLat - p.z / metersPerLat;
  const seconds = cityWindowState.t ? (now - cityWindowState.t) / 1000 : 0;
  let dx = 0, dz = 0, speed = 0;
  if (cityWindowState.lon !== null && seconds > 0) {
    dx = (lon - cityWindowState.lon) * metersPerLon; dz = (lat - cityWindowState.lat) * metersPerLat;
    speed = Math.hypot(dx, dz) / seconds;
    if (speed > 60) speed = 0;   // a jump, not a heading
  }
  cityWindowState.lon = lon; cityWindowState.lat = lat; cityWindowState.t = now;
  const win = (g.windowBoxes && g.windowBoxes[1]) || g.windowBox;
  if (!win) return;
  const [s, w, n, e] = CITY_AREA.bbox, edgeSlack = 1e-5;
  const margins = [];
  if (win[0] > w + edgeSlack) margins.push((lon - win[0]) * metersPerLon);
  if (win[2] < e - edgeSlack) margins.push((win[2] - lon) * metersPerLon);
  if (win[1] > s + edgeSlack) margins.push((lat - win[1]) * metersPerLat);
  if (win[3] < n - edgeSlack) margins.push((win[3] - lat) * metersPerLat);
  const margin = margins.length ? Math.min(...margins) : Infinity;
  cityWindowState.margin = Math.round(margin);
  const ahead = speed * ((g.buildSeconds || 40) + 2);
  if (margin >= CITY_AREA.keepM + ahead) return;
  // Led along the way you are going, by as far as you go while it builds (up to a third of it).
  const side = cityWindowSide(), half = side / 2, lead = Math.min(half * 0.66, ahead), len = Math.hypot(dx, dz) || 1;
  const cLon = lon + (speed ? dx / len * lead : 0) / metersPerLon, cLat = lat + (speed ? dz / len * lead : 0) / metersPerLat;
  const box = cityWindowBox(cLon, cLat, half / metersPerLon, half / metersPerLat);
  // Already round you and no further on: nothing to build.
  if (Math.abs((box[0] + box[2]) / 2 - (win[0] + win[2]) / 2) * metersPerLon < 40
    && Math.abs((box[1] + box[3]) / 2 - (win[1] + win[3]) / 2) * metersPerLat < 40) return;
  const region = regionAt((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
  if (!region) return;
  cityWindowState.asked += 1; cityWindowState.last = box.map((v) => +v.toFixed(5)); cityWindowState.side = side;
  cityWindowState.heapAsked = performance.memory?.usedJSHeapSize || 0;
  cityWindowState.km2 = (box[2] - box[0]) * metersPerLon * (box[3] - box[1]) * metersPerLat / 1e6;
  attachRegion(region, { lon: Math.max(box[0], Math.min(box[2], lon)), lat: Math.max(box[1], Math.min(box[3], lat)) },
    STREAM.arrival, true, { strip: [box], stripKey: "city" });
}
//: A window after the first, swapped in (module 29 attachRegion): its paved covers come off its
//: roadways, and the cells and tiles it was built from let go, as the first's were.
function cityWindowArrived(holder) {
  if (!cityLock?.ready) return;
  cityLock.windows += 1;
  // What it cost a km²: the heap with both held, less what it was when it was asked for.
  const heap = performance.memory?.usedJSHeapSize || 0;
  if (heap && cityWindowState.heapAsked && cityWindowState.km2 > 0.05) {
    const per = Math.max(0, heap - cityWindowState.heapAsked) / cityWindowState.km2;
    cityWindowState.perKm2 = cityWindowState.perKm2 ? Math.max(per, 0.5 * cityWindowState.perKm2 + 0.5 * per) : per;
  }
  worldCellCache.maxBytes = CITY_AREA.cellBytes;
  worldCellCache.evict();
  evictTilesHeldByCity();
  try { holder.window?.kerbside?.recutGroundOffRoads?.(); } catch (error) { console.warn(error); }
  // The living city's streets there as wide as this window draws them (the district is not built again).
  try { const n = livingCity?.refineStreets?.(); if (n) console.info(`kerbside: ${n} street pieces measured from the new window's kerbs`); } catch (error) { console.warn(error); }
  console.info(`kerbside: City window ${cityLock.windows} (${cityNeighbourhoodAt(avatar.position.x, avatar.position.z) || "the city"}) in ${holder.buildSeconds?.toFixed(1)} s`);
}
//: The living city's district, as first built in City mode: kept while the area is held. A new
//: window is not a new district -- the people are the first window's (docs/124 plans them for the
//: rest); built again, every car would be taken off the streets and put back.
let cityDistrictKey = null;
//: The whole area's streets and buildings for the living city (tools/build_city_area_ways.py),
//: fetched on the way into City mode and laid under the first window's own ways: the district is
//: built once for all four neighbourhoods -- their people, their places, one street graph, so a
//: trip from the Marina to Polk is one trip -- and never built again under the people in it
//: (docs/127). A later window only measures its streets' widths from its drawn kerbs.
let cityAreaWays = null, cityAreaWaysState = "none";
const narrowAreaTurningLanes = (ways, lib) => lib?.narrowTurningLanes(ways.filter((w) => w.kind !== "building"), {
  at: (w) => w.points.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; }), half: lib.mapHalf, set: (w, width) => { w.road_m = width; } }) || [];
function loadCityAreaWays() {
  if (cityAreaWaysState === "loading" || cityAreaWaysState === "ready") return;
  cityAreaWaysState = "loading";
  fetch(sharedAsset("city/area-ways.json?rev=__CITY_HASH__")).then((r) => (r.ok ? r.json() : null)).then(async (json) => {
    if (!Array.isArray(json?.ways)) { cityAreaWaysState = "failed"; return; }
    for (const w of json.ways) w._area = true;
    // (Its turning lanes as wide as the page draws them, too: docs/184. These never pass module 08.)
    narrowAreaTurningLanes(json.ways, await TURNING_LANES);
    cityAreaWays = json.ways; cityAreaWaysState = "ready";
  }).catch(() => { cityAreaWaysState = "failed"; });
}
//: The first window's ways with the rest of the area's under them: a building or street the window
//: drew keeps the window's copy (its drawn widths, its doors); the window's drawn widths are asked
//: of its own ways only.
function withCityAreaWays(data) {
  if (!cityAreaWays || !data?.ways || globalThis.__kerbsideCityArea === false || new URLSearchParams(location.search).get("cityarea") === "0") return data;
  const have = new Set();
  for (const w of data.ways) if (w.osm_id !== undefined && (w.kind === "building" || w.kind === "street")) have.add(`${w.kind}:${w.osm_id}`);
  const extra = cityAreaWays.filter((w) => w.osm_id === undefined || !have.has(`${w.kind}:${w.osm_id}`));
  const halves = data.halves;
  return { ...data, key: `${data.key}+area`, ways: [...data.ways, ...extra], area: extra.length,
    halves: halves ? (way) => (way._area ? null : halves(way)) : null };
}
//: Where City mode starts you: outside your home, else the spawn point you set (startSpawn), when that is
//: in the area -- once a page load, so back to the home screen and in again leaves you where you
//: were. (The spawn was lost here once: the page's first view is the free one, which sends the
//: view and not the walker, so the walker was still "elsewhere" and went to Chestnut & Fillmore.)
let citySpawnUsed = false;
function citySpawnPoint() {
  if (citySpawnUsed || typeof startSpawn !== "function") return null;
  const spawn = startSpawn();
  if (!spawn) return null;
  const [x, y] = xy(spawn.lon, spawn.lat);
  return cityAreaHolds(x, -y) ? { x, z: -y, yaw: spawn.yaw } : null;
}
function cityPlaceWalker() {
  if (!cityLock) return;
  cityLock.placed = true;
  const spawn = citySpawnPoint();
  // Already in it: walking there (Explore's walker, or back in City), not the page's first free
  // view -- that one stands over the corridor's middle, which is Russian Hill now that the area
  // reaches it, and City mode began there and not at Chestnut and Fillmore (2026-12-13).
  if (!spawn && cityAreaHolds(avatar.position.x, avatar.position.z) && (citySpawnUsed || state.firstPerson)) return;
  const [sx, sy] = xy(CITY_AREA.start[0], CITY_AREA.start[1]);
  const x = spawn ? spawn.x : sx, z = spawn ? spawn.z : -sy;
  const at = (typeof walkerExteriorAt === "function" && walkerExteriorAt(x, z)) || { x, z };
  if (state.explore) setExplore(false);
  avatar.position.set(at.x, AVATAR_STAND_Y + walkerGroundAt(at.x, at.z), at.z);
  if (spawn && Number.isFinite(spawn.yaw)) state.yaw = spawn.yaw;
  state.target.copy(avatar.position);
  state.dist = Math.min(state.dist, ARRIVAL_DIST);
  placeCamera();
}
//: A target's pixels read without waiting for the GPU: copied into a buffer of its own, and handed
//: to ``done`` once the GPU has finished drawing them (a fence, looked at once a frame). Read at
//: once instead, the page sat until everything already sent to the GPU was drawn: 160-300 ms,
//: every time the profile card's face was drawn again (2026-12-01).
function readTargetLater(target, size, done) {
  const gl = renderer.getContext();
  if (typeof WebGL2RenderingContext === "undefined" || !(gl instanceof WebGL2RenderingContext)) {
    const px = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, px);
    done(px);
    return;
  }
  const buffer = gl.createBuffer(), before = renderer.getRenderTarget();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, size * size * 4, gl.STREAM_READ);
  renderer.setRenderTarget(target);
  gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, 0);
  renderer.setRenderTarget(before);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  const look = () => {
    if (gl.isContextLost()) return;
    if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) { setTimeout(look, 16); return; }
    gl.deleteSync(fence);
    const px = new Uint8Array(size * size * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(buffer);
    done(px);
  };
  setTimeout(look, 16);
}
//: The walker's head, drawn into a small picture (a data URL) for the profile card. Drawn into its
//: own target, so the frame on screen is not touched; null with no avatar in sight. The picture
//: comes a frame or two later, to ``done`` (readTargetLater); without ``done`` it is read at once.
//: Only you are in it (a layer of its own, with the scene's lights): drawn whole, whatever stood
//: behind your head -- a bus's glass, a passer-by -- had its shaders built for this picture there
//: and then, 100-250 ms each (2026-12-01). (Your own are built the first time, once: compiled
//: ahead with compileAsync they were not the ones the picture then drew with.)
let portraitTarget = null, portraitCamera = null, portraitCanvas = null;
const portraitAt = new THREE.Vector3(), PORTRAIT_LAYER = 28;
function portraitLayer(on) {
  const lights = [];
  scene.traverse((o) => { if (o.isLight) lights.push(o); });
  avatar.traverse((o) => { if (on) o.layers.enable(PORTRAIT_LAYER); else o.layers.disable(PORTRAIT_LAYER); });
  for (const l of lights) if (on) l.layers.enable(PORTRAIT_LAYER); else l.layers.disable(PORTRAIT_LAYER);
}
function cityPortrait(size = 96, done = null) {
  if (!avatar.visible || !avatar.parent || ATTACH) return null;
  if (!portraitTarget || portraitTarget.width !== size) {
    portraitTarget?.dispose();
    portraitTarget = new THREE.WebGLRenderTarget(size, size);
    if (THREE.SRGBColorSpace) portraitTarget.texture.colorSpace = THREE.SRGBColorSpace;
    portraitCamera = new THREE.PerspectiveCamera(30, 1, 0.05, 4);
    portraitCamera.layers.set(PORTRAIT_LAYER);
    portraitCanvas = document.createElement("canvas"); portraitCanvas.width = portraitCanvas.height = size;
  }
  // (The figure drawn: the hidden Soldier has a head of the same name, and was found first.)
  const shown = avatar.getObjectByName?.("imported-realistic-demo-character") || avatar;
  const head = shown.getObjectByName?.("mixamorigHead") || shown.getObjectByName?.("Head") || shown.getObjectByName?.("head");
  avatar.updateMatrixWorld(true);
  if (head) head.getWorldPosition(portraitAt);
  else { avatar.getWorldPosition(portraitAt); portraitAt.y += 1.55 * (avatar.scale.y || 1); }
  portraitAt.y += 0.06;
  const yaw = avatar.rotation.y, d = 0.62;
  portraitCamera.position.set(portraitAt.x + Math.sin(yaw) * d, portraitAt.y + 0.04, portraitAt.z + Math.cos(yaw) * d);
  portraitCamera.lookAt(portraitAt);
  const before = renderer.getRenderTarget();
  portraitLayer(true);
  try {
    // (Your face as it is: not the outline the camera draws of you through a wall -- module 32.)
    const outlines = (avatar.userData.magicGhosts || []).filter((o) => o.visible);
    for (const o of outlines) o.visible = false;
    renderer.setRenderTarget(portraitTarget);
    try { renderer.clear(); renderer.render(scene, portraitCamera); }
    finally { renderer.setRenderTarget(before); for (const o of outlines) o.visible = true; }
  } finally { portraitLayer(false); }
  const picture = (px) => {
    const g = portraitCanvas.getContext("2d"), img = g.createImageData(size, size);
    // The target is read bottom row first: turned the right way up.
    for (let y = 0; y < size; y += 1) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    g.putImageData(img, 0, 0);
    return portraitCanvas.toDataURL("image/jpeg", 0.85);
  };
  if (done) { readTargetLater(portraitTarget, size, (px) => done(picture(px))); return null; }
  const px = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(portraitTarget, 0, 0, size, size, px);
  return picture(px);
}
//: Any small scene drawn into a picture (a data URL) with the page's renderer: the phone's shop
//: photos. One target, kept and reused; the frame on screen is not touched.
let photoTarget = null, photoCanvas = null;
function cityPhoto(photoScene, camera, size = 256) {
  if (!photoTarget || photoTarget.width !== size) {
    photoTarget?.dispose();
    photoTarget = new THREE.WebGLRenderTarget(size, size);
    if (THREE.SRGBColorSpace) photoTarget.texture.colorSpace = THREE.SRGBColorSpace;
    photoCanvas = document.createElement("canvas"); photoCanvas.width = photoCanvas.height = size;
  }
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(photoTarget);
  renderer.clear();
  renderer.render(photoScene, camera);
  renderer.setRenderTarget(before);
  const px = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(photoTarget, 0, 0, size, size, px);
  const g = photoCanvas.getContext("2d"), img = g.createImageData(size, size);
  for (let y = 0; y < size; y += 1) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
  g.putImageData(img, 0, 0);
  return photoCanvas.toDataURL("image/jpeg", 0.88);
}
//: The mode: "explore" (the map, search, directions, the free view) or "city" (the game: your
//: body, wallet, job, car, the shops, and the keys that act on them), switched on the map
//: controls' top line, beside the title.
//: City mode is where the page opens (the owner, 2026-12-14: "a reversion to loading in explore
//: mode rather than city mode by default"); Explore only where you chose it on the switch, which
//: is remembered on this device (CHOSEN_MODE_KEY). The old key was written on every load, so it
//: held "explore" on every device that had ever opened in Explore: it is no longer read.
//: The living city's people and traffic are City mode's alone: none are out in Explore.
const CHOSEN_MODE_KEY = "kerbside:mode-chosen";
var appMode = (() => { try { return localStorage.getItem(CHOSEN_MODE_KEY) === "explore" ? "explore" : "city"; } catch { return "city"; } })();
function setAppMode(mode, chosen = false) {
  appMode = mode === "city" ? "city" : "explore";
  try { if (chosen) localStorage.setItem(CHOSEN_MODE_KEY, appMode); } catch { /* private window */ }
  document.body.dataset.mode = appMode;
  // The city's sky runs on the game's clock and its compass only reads; Explore's is live.
  if (typeof compassForMode === "function") compassForMode(appMode);
  // The pins are the map's: in the game the number keys choose from the bar, and the pins hide.
  if (typeof pinGroup !== "undefined") pinGroup.visible = appMode !== "city";
  const sw = document.getElementById("mode-switch");
  if (sw) { sw.dataset.mode = appMode; for (const b of sw.querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.mode === appMode)); }
  const fold = document.getElementById("fold");
  if (fold) fold.textContent = appMode === "city" ? "☰ City" : "☰ Map";
  // The city is walked: the free view is put away. The map's controls stay the map's (search,
  // directions); you are the card at the top right, which opens your window.
  if (appMode === "city" && state.explore) setExplore(false);
  // City mode's area is built once and held; Explore streams again.
  if (appMode === "city" && !cityLock) enterCityArea();
  if (appMode !== "city" && cityLock) leaveCityArea();
  if (appMode !== "city") livingCity?.closePanel?.();
  requestFrame();
}
{
  const button = document.getElementById("city-open");
  const sw = document.getElementById("mode-switch");
  if (META || ATTACH) { button?.remove(); sw?.remove(); }
  else {
    sw.hidden = false;
    for (const b of sw.querySelectorAll("button")) b.addEventListener("click", () => setAppMode(b.dataset.mode, true));
    setAppMode(appMode);
    //: The region the walker is in, as the city needs it: its streets and buildings.
    //: Which streets these are: a lighter build holds only the square round where it was built,
    //: and walking on builds the same region round the walker again -- the same name, other
    //: streets. Keyed by the name alone, the city kept the first square's streets and put its
    //: people there, and the streets where you were stood empty (2026-11-08).
    const streetsKey = (name, ways) => `${name}:${ways.length}:${ways[0]?.osm_id ?? ""}:${ways[ways.length - 1]?.osm_id ?? ""}`;
    const regionData = () => {
      if (cityLock?.ready && cityDistrictKey) return { key: cityDistrictKey };
      // (Not while the first window is still building: a district from part of it would be built
      // again over the whole area, and its cars taken off the street as it was.)
      if (cityLock && !cityLock.ready) return null;
      let data = regionDataNow();
      if (cityLock?.ready && data) {
        // (The whole area's ways first: built from the window alone the district would have to be
        // built again for the next one. Waited for while it loads; without it, the window's.)
        if (cityAreaWaysState === "loading" || cityAreaWaysState === "none") return null;
        data = withCityAreaWays(data);
        cityDistrictKey = data.key;
      }
      return data;
    };
    const regionDataNow = () => {
      const p = avatar.position;
      const guest = guestUnder(p.x, p.z);
      if (guest?.ready && guest.api.cityWays) {
        const ways = guest.api.cityWays() || [];
        return { key: streetsKey(guest.region?.name || "guest", ways), region: guest.region?.name || "guest", ways, county: guest.region?.city || null,
          courts: guest.api.cityCourts?.() || [], halves: guest.api.cityDrawnHalves || null };
      }
      if (!hostWorldActive || !(DATA.ways || []).length) return null;
      return { key: streetsKey(REGION_INDEX.host?.name || "host", DATA.ways), region: REGION_INDEX.host?.name || "host", ways: DATA.ways, county: REGION_INDEX.host?.city || null,
        courts: PARK_EVIDENCE?.court_layout?.courts || [], halves: typeof drawnHalvesOf === "function" ? drawnHalvesOf : null };
    };
    const onRoad = (x, z) => {
      const guest = guestUnder(x, z);
      if (guest?.ready) {
        const [gx, gz] = hostToGuest(guest, x, z);
        return guest.api.insideCarriageway ? guest.api.insideCarriageway(gx, gz, 0) || structuresAt(x, z).length > 0 : true;
      }
      if (outsideTerrainGrid(x, z)) return true;
      return insideCarriageway(x, z, 0) || structuresAt(x, z).length > 0;
    };
    //: How fast the walk clip goes over the ground at its own rate (m/s): its feet hold at this.
    const WALK_CLIP_MS = 1.45, DOOR_STEP_WAY = new THREE.Vector3();
    const context = {
      THREE, root, asset: sharedAsset, avatar, standY: AVATAR_STAND_Y, button,
      // The view's camera: the crowd is drawn where it can be seen.
      camera: () => camera,
      //: A picture from somewhere else than the view's camera, for checks from outside (the
      //: headless harness): drawn once from (px, py, pz) looking at (tx, ty, tz), as a JPEG data URL.
      pictureFrom: (px, py, pz, tx, ty, tz, fov = 50) => {
        const eye = camera.clone(); eye.fov = fov; eye.near = 0.1; eye.updateProjectionMatrix();
        eye.position.set(px, py, pz); eye.lookAt(tx, ty, tz); eye.updateMatrixWorld(true);
        renderer.render(scene, eye);
        return renderer.domElement.toDataURL("image/jpeg", 0.82);
      },
      // (Not in Explore: the map's mode has no people or traffic -- the owner, 2026-12-14.)
      enabled: () => appMode === "city" && !state.explore && !homeScreenUp(),
      //: Behind the loading screen, once the area is built: the city runs (unseen) so its people
      //: and traffic are out and moving before anyone is let in.
      warming: () => cityWarming(),
      // The game's keys, bars and buttons: in City mode only.
      cityMode: () => appMode === "city",
      // The city's own room (docs/city/view.mjs cityRoom): everyone online in City mode is in it.
      joinCityRoom: (name) => { if (appMode === "city" && !multiplayer.session && typeof multiplayer.join === "function") multiplayer.join(CITY_ROOM, name).catch((error) => console.warn("kerbside: the city's room could not be joined", error)); },
      toLonLat: (x, z) => [x / metersPerLon + midLon, -z / metersPerLat + midLat],
      fromLonLat: (lon, lat) => { const [x, y] = xy(lon, lat); return [x, -y]; },
      // (Perfected from the picture of the drawn ground where it is street ground: module 27.)
      groundAt: (x, z) => (typeof kbSnappedGroundAt === "function" ? kbSnappedGroundAt(x, z) : walkerGroundAt(x, z)),
      //: What the ground at (x, z) is made of, for a spade (docs/city/view.mjs underfoot): the
      //: landscape's soil out past the regions, the carriageway's asphalt, the laid pavement's
      //: concrete; null for open ground in the city (a lawn, a bed, a verge).
      // (Asked of the ground rule, which answers for the attached region too: this had asked this
      // page's own roadway and pavement only, so in City mode every spot in the Marina was
      // "open ground" and a handful of grass came off a painted bike lane. Now: a roadway is
      // asphalt, a pavement, a floor, a stair or a deck concrete, a lawn or a park turf, a bed
      // soil, a beach sand; paving of any other kind concrete; and where nothing is known, null.)
      groundKind: (x, z) => {
        if (typeof outsideTerrainGrid === "function" && outsideTerrainGrid(x, z)) return "soil_loam";
        const info = walkerGroundInfo(x, z);
        if (info.kind === "road") return "asphalt";
        if (info.kind !== "terrain") return "concrete";
        return kbGroundKindOf(info.surface);
      },
      regionData, onRoad,
      //: How far the nearest of SFMTA's meters is (module 06 parkingMeterNear): null where unknown.
      meterNear: (x, z, reach) => (typeof parkingMeterNear === "function" ? parkingMeterNear(x, z, reach) : null),
      //: The kerb islands as drawn (docs/98), in this page's x/z: the guest region's shapes moved
      //: into this page's frame, or this page's own. The lanes keep clear of them.
      islands: () => {
        const g = window.kerbside?.activeGuest;
        // (With the bands of stalls down the middle of a street, which the lanes keep off as they do
        // an island: the left lane ran through the cars parked there -- docs/135c.)
        if (g?.ready && g.api?.islandShapes) return [...g.api.islandShapes(), ...(g.api.parkingBands?.() || [])].map((r) => r.map(([x, z]) => [g.ox + x * g.sx, g.oz + z]));
        const own = typeof KB_ISLAND_RINGS_LAID !== "undefined" ? KB_ISLAND_RINGS_LAID : [];
        return typeof CENTRE_PARKING_STRIPS !== "undefined" ? [...own, ...[...CENTRE_PARKING_STRIPS.values()].flatMap((c) => c.bands)] : own;
      },
      //: Whether (x, z) is roadway as drawn -- a carriageway, not a deck or the open country
      //: (onRoad counts those as road, for the car): null where the world is not built in full.
      roadAt: (x, z) => {
        const guest = guestUnder(x, z);
        // (The guest's own frame worked out here: a pair spread into the call was garbage made for
        // every person stepping aside, every frame -- 70 MB a second, 2026-11-20.)
        if (guest?.ready) return guest.api.insideCarriageway ? Boolean(guest.api.insideCarriageway((x - guest.ox) / guest.sx, z - guest.oz, 0)) : false;
        // (In City mode, past the window built round you, nothing is drawn: not known, not "no".)
        if (cityLock) return null;
        return hostWorldActive && typeof insideCarriageway === "function" ? Boolean(insideCarriageway(x, z, 0)) : false;
      },
      // The kerb as drawn near (x, z) -- {x, z, nx, nz (out of the road), ax, az} -- and whether a
      // car may stand at it (driveways and painted kerb): where the world is built in full.
      kerbAt: (x, z, ax = null, az = null, reach = 6) => {
        const g = guestUnder(x, z);
        if (g?.ready) {
          if (!g.api.kerbAt) return null;
          const k = g.api.kerbAt(...hostToGuest(g, x, z), reach, ax === null ? null : ax / g.sx, az);
          if (!k) return null;
          const s = g.sx, nl = Math.hypot(k.nx * s, k.nz) || 1, al = Math.hypot(k.ax * s, k.az) || 1;
          return { x: g.ox + k.x * s, z: g.oz + k.z, nx: k.nx * s / nl, nz: k.nz / nl, ax: k.ax * s / al, az: k.az / al };
        }
        if (!hostWorldActive || typeof nearestKerbAt !== "function") return null;
        const k = nearestKerbAt(x, z, reach, ax, az);
        return k ? { x: k.x, z: k.z, nx: k.nx, nz: k.nz, ax: k.ax, az: k.az } : null;
      },
      //: The drawn city's navigation map's makings (docs/city/drawn-nav.mjs, docs/137a), in this
      //: page's x/z, read once as the district is built: each street drawn with the paint's lane
      //: layout for it (module 09 laneMarkingProfile, offsets left of the way), the painted lines,
      //: the bike lanes' bands, the stop bars and the crossings as laid, and the ground's tests.
      //: Null where no region is drawn under the walker.
      drawnNav: () => {
        const g = window.kerbside?.activeGuest;
        if (!g?.ready || !g.api?.cityWays || !g.api.cityLaneLayout) return null;
        const W = g.window, H = W?.kerbsideIslandHooks?.();
        if (!H) return null;
        const sx = g.sx < 0 ? -1 : 1, X = (x, z) => [g.ox + x * g.sx, g.oz + z];
        const t0 = performance.now(), ways = [];
        for (const way of g.api.cityWays() || []) {
          if (way.kind !== "street" || way.tunnel_kind === "underground" || !Array.isArray(way.points) || way.points.length < 2) continue;
          let layout = null;
          try { layout = g.api.cityLaneLayout(way); } catch { layout = null; }
          const P = layout?.profile;
          if (!P || !(P.road > 0)) continue;
          // (A mirrored frame swaps the way's left and right.)
          const prof = sx > 0 ? { ...P } : { ...P, left: -P.right, right: -P.left, forward: P.backward, backward: P.forward };
          const sign = typeof H.onewaySign === "function" ? H.onewaySign(way) : way.osm_oneway === "yes" ? 1 : way.osm_oneway === "-1" ? -1 : 0;
          ways.push({ id: way.osm_id ?? null, pts: way.points.map(([lon, lat]) => { const [x, y] = g.api.cityXY(lon, lat); return X(x, -y); }), profile: prof, oneway: sign });
        }
        const lines = (H.paintedLines || []).map((r) => { const xz = new Float32Array(r.xz.length); for (let i = 0; i < r.xz.length; i += 2) { const [x, z] = X(r.xz[i], r.xz[i + 1]); xz[i] = x; xz[i + 1] = z; } return { kind: r.key, xz }; });
        const bikeBands = (H.bikeBands || []).map((b) => { const [x, z] = X(b.x, b.z); return { x, z, ux: b.ux * g.sx, uz: b.uz, along: b.along, across: b.across }; });
        const barsOf = (legends) => (legends || []).filter((c) => c.kind === "bar" && Array.isArray(c.corners) && c.corners.length === 4).map((c) => {
          const [p0, p1, p2, p3] = c.corners, [ax, az] = X((p0[0] + p3[0]) / 2, (p0[1] + p3[1]) / 2), [bx, bz] = X((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2);
          return { x: (ax + bx) / 2, z: (az + bz) / 2, ax, az, bx, bz };
        });
        const bars = barsOf(H.legends);
        const crossings = (H.crossings || []).map((p) => { const [x, z] = X(p.x, p.z); return { x, z, ux: Math.cos(p.bearing) * g.sx, uz: Math.sin(p.bearing), length: p.length, width: p.width || 3.7 }; });
        // (The ground's tests asked of the region drawn now: the region round you is built again as
        // you go -- another window, its own grids -- and the first one's answered "no" everywhere
        // once it was let go. Its hooks kept by window: the hooks object is made afresh each ask.)
        let hooksWin = null, hooks = null;
        const now = () => {
          const cur = window.kerbside?.activeGuest;
          if (!cur?.ready) return null;
          if (cur.window !== hooksWin) { hooksWin = cur.window; hooks = hooksWin?.kerbsideIslandHooks?.() || null; }
          return hooks ? { g: cur, H: hooks } : null;
        };
        const ask = (x, z, fn) => { const n = now(); if (!n) return null; return fn(n.H, (x - n.g.ox) / n.g.sx, z - n.g.oz); };
        return {
          ways, lines, bikeBands, bars, crossings, read_ms: Math.round(performance.now() - t0),
          // (The stop bars are laid after the district is built -- the paint plan settles last:
          // asked for again until there are some.)
          later: () => { const n = now(); return { bars: n ? barsOf(n.g.window?.kerbsideIslandHooks?.()?.legends) : [] }; },
          roadAt: (x, z) => ask(x, z, (h, gx, gz) => (h.insideCarriageway ? Boolean(h.insideCarriageway(gx, gz, 0)) : null)),
          walkAt: (x, z) => ask(x, z, (h, gx, gz) => typeof h.pavementTopAt === "function" && h.pavementTopAt(gx, gz) !== undefined),
          junctionAt: (x, z) => ask(x, z, (h, gx, gz) => Boolean((typeof h.insideJunctionBox === "function" && h.insideJunctionBox(gx, gz)) || (typeof h.insideIntersection === "function" && h.insideIntersection(gx, gz)))),
        };
      },
      kerbParking: (x, z, ax, az, halfLen, kind) => {
        const g = guestUnder(x, z);
        if (g?.ready) return g.api.kerbParking ? g.api.kerbParking(...hostToGuest(g, x, z), ax, az, halfLen, kind) : null;
        return hostWorldActive && typeof kerbParking === "function" ? kerbParking(x, z, ax, az, halfLen, kind) : null;
      },
      // City mode's area: the walker and the car stop at its edge; tasks outside it are not offered.
      inArea: (x, z) => cityAreaHolds(x, z),
      areaName: () => (cityLock ? CITY_AREA.name : null),
      // Its box, [x0, z0, x1, z1]: the living city keeps track of everyone in it (detail.mjs).
      areaBox: () => (cityLock ? cityLock.box : null),
      moveWalker: (mx, mz) => moveWalker(mx, mz),
      //: Whether a thing pushed from (ax, az) to (bx, bz) would be put into a wall (the walker's
      //: own walls: a room's partitions, a building's shell).
      wallsStop: (ax, az, bx, bz) => {
        const pt = { x: bx, z: bz }, segments = wallSegmentsNear(bx, bz);
        if (segments.length) pushOutOfWalls(pt, segments);
        return Math.hypot(pt.x - bx, pt.z - bz) > 0.02 || (!Number.isFinite(state.floorY) && walkerStepIntoBuilding(ax, az, bx, bz));
      },
      //: The walls near (x, z) as [ax, az, bx, bz] runs (a room's partitions, a building's
      //: shell, a hedge's sides): the fixed walls of the moving-body ring (physics-ring.mjs).
      wallSegments: (x, z) => (typeof wallSegmentsNear === "function" ? wallSegmentsNear(x, z) : []),
      //: The floor the walker stands on (a fitted interior's, a deck's), or null out of doors.
      floorY: () => (Number.isFinite(state.floorY) ? state.floorY : null),
      //: Whether something solid at body height (a fence, a pole, a trunk, a bench) is within
      //: ``r`` of (x, z): for the car, whose body is wider than the walker it is moved as.
      solidAt: (x, z, r) => Boolean(typeof objectProximity !== "undefined" && objectProximity && objectProximity.blocked(x, z, r)),
      //: Whether a building stands between (ax, az) and (bx, bz): a line of sight, for who saw
      //: what (enforcement.mjs seesIt) -- the attached region's buildings where one is drawn.
      sightBlocked: (ax, az, bx, bz) => {
        const guest = typeof guestUnder === "function" && activeGuest ? guestUnder(bx, bz) : null;
        if (guest?.ready && guest.api.firstBuildingCollision) {
          const [gax, gaz] = hostToGuest(guest, ax, az), [gbx, gbz] = hostToGuest(guest, bx, bz);
          const hit = guest.api.firstBuildingCollision(gax, gaz, gbx, gbz);
          return hit !== null && hit !== undefined;
        }
        const hit = typeof firstBuildingCollision === "function" ? firstBuildingCollision(ax, az, bx, bz) : null;
        return hit !== null && hit !== undefined;
      },
      // The walker's legs for a move the city made (walking over to pick a thing up, a shop's
      // floor): ``distance`` metres the way (dx, dz), at a walk -- 0 stands it still. Without
      // it a walker moved by the city glided along in its standing pose.
      //: Motion-captured moves (module 22 playWalkerMove): play one, let it go, whether there is
      //: one, and where its hand reaches furthest (moves.json: {hand, at_s, ahead_m, up_m}).
      playMove: (name, options) => (typeof playWalkerMove === "function" ? playWalkerMove(name, options) : null),
      stopMove: (name) => { if (typeof stopWalkerMove === "function") stopWalkerMove(name); },
      //: The nearest wall to (x, z) within ``r`` m -- a building's, a station's, a hedge's -- as
      //: the point on it and the way out of it toward (x, z): {x, z, nx, nz}, or null.
      wallNear: (x, z, r = 5) => {
        if (typeof wallSegmentsNear !== "function") return null;
        let best = null;
        for (const [ax, az, bx, bz] of wallSegmentsNear(x, z)) {
          const sx = bx - ax, sz = bz - az, L2 = sx * sx + sz * sz;
          if (L2 < 0.04) continue;
          const t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / L2));
          const px = ax + sx * t, pz = az + sz * t, d = Math.hypot(x - px, z - pz);
          if (d > r || d < 1e-3 || (best && d >= best.d)) continue;
          // (Square to the wall where the foot of the perpendicular is on it; at a corner, out
          // from the corner.)
          const L = Math.sqrt(L2);
          let nx = -sz / L, nz = sx / L;
          if ((x - px) * nx + (z - pz) * nz < 0) { nx = -nx; nz = -nz; }
          if (t <= 0 || t >= 1) { nx = (x - px) / d; nz = (z - pz) / d; }
          best = { x: px, z: pz, nx, nz, d };
        }
        return best;
      },
      //: The move playing slowed to ``speed`` for ``ms`` and then back: a blow's moment of impact.
      holdMove: (speed, ms) => {
        const m = typeof WALKER_MOVES !== "undefined" ? WALKER_MOVES.active : null;
        if (!m || !(ms > 0)) return;
        const was = m.action.timeScale;
        m.action.timeScale = was * speed;
        m.end += ms * (1 - speed);
        setTimeout(() => { if (WALKER_MOVES.active === m) m.action.timeScale = was; }, ms);
      },
      hasMove: (name) => Boolean(typeof avatarActions !== "undefined" && typeof WALKER_MOVES !== "undefined" && walkerHasMove(name)),
      moveActive: () => (typeof WALKER_MOVES !== "undefined" ? WALKER_MOVES.active?.name || null : null),
      //: (Seconds into the clip of ``name`` playing: a take's reach time is on the clip's clock.)
      moveClock: (name) => (typeof WALKER_MOVES !== "undefined" ? walkerMoveClock(name) : null),
      //: (Where the fist of the take of ``name`` playing lands, in the walker's frame: walkerTakeAim.)
      moveAim: (name) => (typeof WALKER_MOVES !== "undefined" ? walkerMoveAim(name) : null),
      //: (The take of it playing: its clip's name.)
      moveTake: () => (typeof WALKER_MOVES !== "undefined" ? WALKER_MOVES.active?.action?.getClip().name || null : null),
      moveDuration: (name) => {
        if (typeof avatarActions === "undefined") return null;
        if (avatarActions[name]) return avatarActions[name].getClip().duration;
        const take = typeof WALKER_MOVES !== "undefined" ? walkerVariantTable()?.[name]?.takes[0] : null;
        return take ? take.duration : null;
      },
      //: (The take playing's own reach where it is a variation of ``name``: its hand lands then.)
      moveReach: (name) => (typeof WALKER_MOVES !== "undefined" && ((WALKER_MOVES.active?.name === name && WALKER_MOVES.active.reach)
        || WALKER_MOVES.reach?.targets?.[walkerMovesBody()]?.moves?.[name]?.reach)) || null,
      //: Whether the walker is free to fidget while standing (City: nothing else has the body --
      //: not seated, held, arrested, at work, in a car or a shop).
      walkerCalm: (calm) => { if (typeof WALKER_MOVES !== "undefined") WALKER_MOVES.calm = Boolean(calm); },
      animateWalk: (distance, dx = 0, dz = 0) => {
        const moving = distance > 1e-4 && dx * dx + dz * dz > 1e-9;
        avatar.userData.pace = 0.6; avatar.userData.onStairs = false; avatar.userData.grade = 0;
        // The height stays where the city put it (a shop's floor is not the ground under it).
        const y = avatar.position.y;
        animateAvatar(moving ? distance : 0, new THREE.Vector3(dx, 0, dz), moving);
        avatar.position.y = y;
      },
      moveAvatarTo: (x, z, keepHeight = false) => {
        cityWalkerJumps(x, z);
        avatar.position.x = x; avatar.position.z = z;
        if (!keepHeight) avatar.position.y = AVATAR_STAND_Y + walkerGroundAt(x, z, walkerFeetY());
        else avatar.position.y = AVATAR_STAND_Y + walkerGroundAt(x, z);
        state.target.copy(avatar.position); placeCamera();
      },
      //: Whether your character is a man or a woman (the voice they speak in: docs/163).
      avatarSex: () => (typeof walkerFigure !== "undefined" && walkerFigure?.body === "female" ? "female" : "male"),
      avatarVisible: (on) => { avatar.visible = on; avatar.userData.inCar = !on; },
      //: The walker's figure, for the clothes tried on and bought in the city's shops
      //: (docs/city/try-on.mjs): the creator's builder, the look kept on this device, a look drawn
      //: without being kept (what is being tried on), and one drawn and kept (what was bought).
      wardrobe: {
        avatars: avatarBuilder, look: () => walkerLook,
        show: (look) => showWalkerFigure(look),
        keep: (look) => { applyWalkerLook(look); homeLibrary().then((home) => home.saveLook(look)).catch(() => {}); },
      },
      getYaw: () => state.yaw,
      //: The way the walker's body faces, in the view's terms (forward is (-sin, -cos) of it, as
      //: for getYaw): what is "in front of you" is in front of the body, wherever the view looks.
      bodyYaw: () => avatar.rotation.y + Math.PI,
      //: The orbit camera kept within ``m`` of the walker (sat in a room: inside its walls).
      limitCameraDist: (m) => { if (state.dist > m) state.dist = m; },
      //: The eyes' near plane while the body is drawn from them (null: as usual).
      setEyeNear: (m) => { state.eyeNear = m || null; if (typeof fitViewToAltitude === "function") fitViewToAltitude(); },
      //: One frame of the arrows' steering (module 26 walkSteer): the body turned as a person
      //: turns, and {way, pace, stepTurn} or null standing -- for walks the city keeps (a shop's floor).
      steer: (dt, speed) => walkSteer(dt, speed),
      // The walker turned to face (x, z): reaching for a thing, throwing.
      faceTo: (x, z) => { const dx = x - avatar.position.x, dz = z - avatar.position.z; if (dx * dx + dz * dz > 1e-6) avatar.rotation.y = Math.atan2(dx, dz); },
      //: The room the indoor view would have turned to ``yaw`` (m); null outside (module 21).
      viewRoom: (yaw) => (typeof indoorRoomFor === "function" ? indoorRoomFor(yaw) : null),
      //: The view swung round behind the car as it turns, not snapped.
      followYaw: (yaw, dt) => {
        let d = yaw - state.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        // (Under the camera rig its anchor does the following: module 32.)
        // (Not while you hold the view turned: it is yours to look any way; magicViewKept.)
        if (!(typeof cameraRigOn === "function" && cameraRigOn()) && !dragging && !(typeof magicViewKept === "function" && magicViewKept())) { const next = state.yaw + d * Math.min(1, dt * 3 * (typeof plainViewRound === "function" ? Math.max(1, plainViewRound() / 3) : 1)); state.yaw = typeof wallTurnStep === "function" ? wallTurnStep(state.yaw, next) : next; }
        state.target.copy(avatar.position); placeCamera();
      },
      waterAt: (x, z) => cityWaterAt(x, z),
      // Where a bird can sit up off the street near (x, z): the street lights' arms and pole tops,
      // this page's and the attached region's, {key, x, y, z, room} in this page's metres.
      perches: (x, z, reach) => {
        const out = hostWorldActive && typeof streetPerchesNear === "function" ? streetPerchesNear(x, z, reach) : [];
        const g = guestUnder(x, z);
        if (g?.ready && g.api.perchesNear) {
          const [gx, gz] = hostToGuest(g, x, z);
          for (const q of g.api.perchesNear(gx, gz, reach)) out.push({ key: `g:${q.key}`, x: g.ox + q.x * g.sx, y: q.y + (g.oy || 0), z: g.oz + q.z, room: q.room });
        }
        return out;
      },
      // The traffic signals' heads drawn here and in the region attached, {x, z, yaw} in this
      // page's metres (yaw: the way the lenses face), lit by ``stateOf(head)``: "red", "amber",
      // "green" or null.
      lightSignals: (stateOf) => {
        let lit = hostWorldActive && typeof setSignalLights === "function" ? setSignalLights(stateOf) : 0;
        const g = activeGuest?.ready ? activeGuest : null;
        if (g?.api.setSignalLights) {
          lit += g.api.setSignalLights((head) => {
            const fx = Math.sin(head.yaw) * g.sx, fz = Math.cos(head.yaw);
            return stateOf({ x: g.ox + head.x * g.sx, z: g.oz + head.z, yaw: Math.atan2(fx, fz), key: head });
          });
        }
        return lit;
      },
      // The garage doors (module 31) -- this page's, or those of the region attached where (x, z)
      // is, in its own metres: the nearest (of a building), and opening it.
      garages: {
        near(x, z, reach = 4, building = null) {
          const g = guestUnder(x, z), G = g?.ready ? g.api.garages : hostWorldActive ? garageDoors : null;
          if (!G) return null;
          const [gx, gz] = g?.ready ? hostToGuest(g, x, z) : [x, z];
          const d = G.near(gx, gz, reach, building);
          if (!d) return null;
          // (``open`` here is the action; whether it stands open is ``isOpen()``.)
          return { ...d, ...(g?.ready ? { x: g.ox + d.x * g.sx, z: g.oz + d.z } : {}),
            open: (seconds) => G.open(d.key, seconds), close: () => G.close(d.key), toggle: () => G.toggle(d.key), isOpen: () => G.isOpen(d.key) };
        },
        moving: () => (typeof garageDoors !== "undefined" ? garageDoors.moving() : 0) + (activeGuest?.ready && activeGuest.api.garages ? activeGuest.api.garages.moving() : 0),
        tick(dt) {
          if (typeof garageDoors !== "undefined") garageDoors.tick(dt);
          if (activeGuest?.ready && activeGuest.api.garages && activeGuest.api.garages !== garageDoors) activeGuest.api.garages.tick(dt);
        },
      },
      // The traffic's car models (the imported fleet, meshopt-compressed, and the Kenney Car Kit)
      // and crash debris.
      loadModel: (url) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url),
      // The near ring's Unreal characters: Epic content, read from the store, not the repo (docs/51).
      npcStore: new URL("npc/", storeInteriorBase() || new URL("/store/", location.href)).href,
      // The landscape's own trees round (x, z) (out past the regions: the Presidio's forest), and
      // felling them.
      natureTrees: (x, z, reach) => (typeof natureWorld !== "undefined" && natureWorld?.treesNear ? natureWorld.treesNear(x, z, reach) : []),
      fellTree: (ids) => (typeof natureWorld !== "undefined" ? natureWorld?.fell?.(ids) : null),
      // The object catalogue's view of what is round the walker: what a blow can land on.
      objects: () => (typeof objectProximity !== "undefined" ? objectProximity : null),
      // The stop flags the region has up (module 20 addStopFlags): the city's stops use them.
      // This page's and the attached region's, in this page's metres. (It had been this page's
      // alone: in City mode the Marina is the attached region, none of its flags were seen, and
      // the city stood a second pole of its own at every stop there.)
      stopFlags: () => {
        const out = hostWorldActive && typeof drawnStopFlags !== "undefined" ? drawnStopFlags.slice() : [];
        const g = activeGuest?.ready ? activeGuest : null;
        for (const f of g?.api.stopFlags?.() || []) out.push({ ...f, x: g.ox + f.x * g.sx, z: g.oz + f.z });
        return out;
      },
      //: Where a stop's pole stands for a stop at (x, z): the pavement's edge by the nearest kerb
      //: (module 19 stopFlagGroundNear), in whichever world draws the ground there; null where
      //: there is no pavement for it within reach.
      stopFlagSpot: (x, z) => {
        const g = activeGuest?.ready ? activeGuest : null;
        if (g?.api.stopFlagSpot) {
          const s = g.api.stopFlagSpot((x - g.ox) / g.sx, z - g.oz);
          if (s) return { x: g.ox + s.x * g.sx, z: g.oz + s.z };
          if (!hostWorldActive) return null;
        }
        const s = typeof stopFlagGroundNear === "function" ? stopFlagGroundNear(x, z) : null;
        return s ? { x: s.x, z: s.z } : null;
      },
      // This device's account (kerbside-account.mjs): the money the backend has put in it.
      account: () => accountLibrary(),
      // The bicycle racks drawn round (x, z) -- this page's and the attached region's, in this
      // page's metres -- and their places for a bicycle (module 21 placeCityBikeRacks).
      bikeRacks: () => {
        const out = hostWorldActive && typeof cityBikeRacks !== "undefined" ? cityBikeRacks.slice() : [];
        const g = activeGuest?.ready ? activeGuest : null;
        const P = g ? (x, z) => ({ x: g.ox + x * g.sx, z: g.oz + z }) : null;
        const Y = g ? (yaw) => Math.atan2(Math.sin(yaw) * g.sx, Math.cos(yaw)) : null;
        for (const r of g?.api.bikeRacks?.() || []) out.push({ ...r, ...P(r.x, r.z), yaw: Y(r.yaw),
          slots: r.slots.map((s) => ({ ...s, ...P(s.x, s.z), yaw: Y(s.yaw), lock: { ...s.lock, ...P(s.lock.x, s.lock.z), yaw: Y(s.lock.yaw) } })) });
        return out;
      },
      // The stalls painted in the car parks round here -- this page's and the attached region's,
      // in this page's metres (module 14 cityParkingStalls) -- for the city's cars to park in.
      parkingStalls: () => {
        const out = hostWorldActive && typeof cityParkingStalls === "function" ? cityParkingStalls() : [];
        const g = activeGuest?.ready ? activeGuest : null;
        for (const q of g?.api.cityParkingStalls?.() || []) {
          // (A street stall's lane direction moved into this page's frame too: docs/135c.)
          const street = q.street ? (() => { const tx = q.street.tx * g.sx, tz = q.street.tz, l = Math.hypot(tx, tz) || 1; return { ...q.street, tx: tx / l, tz: tz / l }; })() : undefined;
          out.push({ ...q, id: `g:${q.id}`, x: g.ox + q.x * g.sx, z: g.oz + q.z, yaw: Math.atan2(Math.sin(q.yaw) * g.sx, Math.cos(q.yaw)), ...(street ? { street } : {}),
            ...(q.out ? { out: { ...q.out, x: g.ox + q.out.x * g.sx, z: g.oz + q.out.z, ox: q.out.ox * g.sx } } : {}) });
        }
        return out;
      },
      catalogueUrl: sharedAsset("object-catalogue.json"),
      transitUrl: sharedAsset("transit-stops.json"),
      // Inside a shop: the walker's eyes at (x, y, z), looking along ``yaw``; and back out.
      firstPerson: (on) => setFirstPerson(on),
      // A shop's room the view stays behind you in (module 21 indoorCamera), stopped by its walls.
      indoorView: (room) => { state.indoorRoom = room || null; },
      isFirstPerson: () => Boolean(state.firstPerson),
      // ``yaw``: the way the walker is to face (its rotation: atan2 of the way it walks). The view
      // is put behind it looking the same way (the view's yaw is half a turn from the body's).
      placeAvatar: (x, y, z, yaw = null) => {
        cityWalkerJumps(x, z);
        avatar.position.set(x, y + AVATAR_STAND_Y, z);
        if (yaw !== null) { avatar.rotation.y = yaw; state.yaw = yaw + Math.PI; }
        state.target.copy(avatar.position); placeCamera();
      },
      setPitch: (pitch) => { state.pitch = pitch; placeCamera(); },
      setFloor: (y) => { state.floorY = y; placeCamera(); },
      //: A city shop's floor (building ``id`` at height ``y``; null on leaving): the ground inside
      //: its walls above that floor is not drawn, in whichever world holds the building.
      floorCut: (id, y) => {
        const g = id !== null && id !== undefined ? cityShopGuest(id) : (typeof activeGuest !== "undefined" && activeGuest?.ready ? activeGuest : null);
        if (g?.api?.cityShop?.floorCut) g.api.cityShop.floorCut(id, y);
        else if (typeof kbShopFloorCut === "function") kbShopFloorCut(id, y);
      },
      goTo: (x, z) => goTo({ x, z }, { travel: true }),
      // The walker's face for the top bar's profile card: the scene drawn once, small, from a
      // camera a little in front of the head (its near objects only: the far plane is 4 m),
      // into a picture.
      portrait: (size = 96, done = null) => cityPortrait(size, done),
      // A picture of a scene of the caller's own (the phone's item photos: city/phone/photos.mjs)
      // drawn by the page's one renderer into its own target: no second WebGL context.
      photo: (photoScene, camera, size = 256) => cityPhoto(photoScene, camera, size),
      // The walker's right hand, for what is held in it (the model's bone, where it has one).
      // (The figure drawn: the Soldier kept hidden beside it has a hand of the same name, found first,
      // and what you held was carried by a hand nobody sees.)
      hand: () => { const f = avatar.getObjectByName?.("imported-realistic-demo-character") || avatar;
        return f.getObjectByName?.("mixamorigRightHand") || f.getObjectByName?.("RightHand") || f.getObjectByName?.("hand_r") || f.getObjectByName?.("Hand_R") || null; },
      // Beds within reach: the furniture of the rooms built round you (Z lies down only at one).
      bedsNear: (x, z, reach = 2.5) => {
        const out = [], v = new THREE.Vector3();
        if (typeof interiorsBuilt === "undefined") return out;
        for (const entry of interiorsBuilt) {
          if (!entry.interior?.group || x < entry.minX - reach || x > entry.maxX + reach || z < entry.minZ - reach || z > entry.maxZ + reach) continue;
          entry.interior.group.traverse((o) => {
            const s = o.userData?.surface || "", role = o.userData?.role || "";
            if (s !== "furnishing:bed" && role !== "bed") return;
            o.getWorldPosition(v);
            const d = Math.hypot(v.x - x, v.z - z);
            if (d <= reach) out.push({ x: v.x, z: v.z, d, building: String(entry.way.osm_id) });
          });
        }
        return out.sort((a, b) => a.d - b.d);
      },
      setHomeInteriorAccess: data => setHomeInteriorAccess(data),
      editHome: homeId => openHomeInteriorLab(homeId),
      // A building's doors (the ones the walker uses: Enter), as {x, z, nx, nz} with n pointing in.
      // (Each of these is asked of the world that holds the building: this page's, or the
      // attached region's -- in City mode the Marina -- through its cityShop, in this page's
      // metres. Module 29 kbFittedShopEntry and the functions after it.)
      enterFittedShop: id => {
        const g = cityShopGuest(id);
        if (g) {
          const done = g.api.cityShop.enter(id, ...hostToGuest(g, avatar.position.x, avatar.position.z));
          if (!done) return false;
          if (done.at) placeWalkerAtDoor({ x: g.ox + done.at.x * g.sx, z: g.oz + done.at.z, yaw: done.at.yaw * Math.sign(g.sx) });
          return true;
        }
        const done = kbEnterFittedShop(id, avatar.position.x, avatar.position.z);
        if (!done) return false;
        if (done.at) placeWalkerAtDoor(done.at);
        return true;
      },
      // A shop's fitted interior built to be seen through its windows from the street (the city's
      // shops round the walker, view.mjs previewShops): true where it has one.
      showFittedShop: id => { const g = cityShopGuest(id); return g ? g.api.cityShop.show(id) : kbShowFittedShop(id); },
      // (The stand-in room behind a shop's glass gives way to its real one, and comes back when that goes.)
      shopBackdrop: (id, on) => { const g = cityShopGuest(id); if (g) g.api.cityShop.backdrop?.(id, on); else kbShopBackdrop(id, on); },
      // The building whose fitted interior the walker is in (module 24's enteredEntry), by id.
      insideFitted: () => (typeof enteredEntry !== "undefined" && enteredEntry?.way ? String(enteredEntry.way.osm_id) : null)
        || (activeGuest?.ready && activeGuest.api.cityShop ? activeGuest.api.cityShop.inside() : null),
      restaurantFront: id => {
        const g = cityShopGuest(id);
        if (!g) return kbShopWindows(id);
        const front = g.api.cityShop.windows(id);
        return front && { windows: front.windows.map((w) => ({ ...w, x: g.ox + w.x * g.sx, z: g.oz + w.z })) };
      },
      doorsOf: (id) => {
        const g = cityShopGuest(id);
        if (!g) return kbShopDoors(id);
        return g.api.cityShop.doors(id).map((d) => { const nx = d.nx * g.sx, len = Math.hypot(nx, d.nz) || 1; return { x: g.ox + d.x * g.sx, z: g.oz + d.z, nx: nx / len, nz: d.nz / len }; });
      },
      //: The door to walk through at building ``id``, or the nearest within ``reach`` m (docs/153).
      doorPassage: (id, reach = 14) => {
        const at = avatar.position, g = id !== null && id !== undefined ? cityShopGuest(id) : activeGuest?.ready && !hostWorldActive ? activeGuest : null;
        if (g) return g.api.doorPassage ? kbHostPassage(g, g.api.doorPassage(id, ...hostToGuest(g, at.x, at.z), reach)) : null;
        return doorPassage(id, at.x, at.z, reach);
      },
      //: In or out by the nearest door without the walk (it was stopped on the way up).
      doorWithoutWalk: () => enterOrLeave(false),
      //: The walker's legs for a step whose facing is not its way: ``speed`` m/s (back: under 0) with
      //: the body turned to ``h`` (atan2 of the way it faces); ``turning``: stepping round on the spot.
      doorStep: (speed, h, turning = 0) => {
        const ud = avatar.userData, moving = Math.abs(speed) > 0.05 || turning !== 0, y = avatar.position.y;
        avatar.rotation.y = h;
        ud.pace = 0.6; ud.onStairs = false; ud.grade = 0; ud.stepTurn = turning !== 0;
        if (typeof WALKER_MOVES !== "undefined") WALKER_MOVES.gaitAt = performance.now();   // (no setting-off take for a step or two)
        if (typeof walkerTurnMove === "function") walkerTurnMove(turning);
        ud.walkPhase += speed / 12;
        animateAvatar(0, DOOR_STEP_WAY, moving);
        if (moving && avatarActiveAction && !turning) avatarActiveAction.timeScale = speed / WALK_CLIP_MS;
        ud.stepTurn = false;
        // (On a shop's own floor the height is the room's; from the eyes the view goes with the body.)
        if (Number.isFinite(state.floorY)) avatar.position.y = y;
        if (state.firstPerson) { state.target.copy(avatar.position); placeCamera(); }
      },
      heldKeys: () => held, firstPersonHeadset: () => HEADSET,
      // Someone going in or out at (x, z): the door there swings open, and shut behind them.
      nudgeDoor: (x, z) => {
        if (typeof doorsNear === "undefined") return;
        const door = doorsNear(x, z, 1.4)[0];
        if (!door || door.open) return;
        const stamp = performance.now();
        door.open = true; door.npcShut = stamp;
        setTimeout(() => { if (door.npcShut === stamp) { door.open = false; door.npcShut = null; } }, 2600);
      },
      notify: (text) => console.info(`kerbside city: ${text}`),
      log: (text) => console.info(text),
    };
    const start = () => import(sharedAsset("city/view.mjs?rev=__CITY_HASH__")).then(async (lib) => {
      const city = await lib.startCity(context);
      const core = await import(sharedAsset("city/core.mjs?rev=__CITY_HASH__"));
      livingCity = Object.assign(city, { classifyWater: (at) => core.waterClass(city.rules, at) });
      if (multiplayer.session) livingCity.joinParty(multiplayer.session);
      multiplayer.listen?.(() => {
        if (multiplayer.session && livingCity) livingCity.joinParty(multiplayer.session);
        else livingCity?.leaveParty();
      });
      window.kerbsideCity = () => livingCity;
      requestFrame();
      return livingCity;
    }).catch((error) => { livingCityWanted = false; console.warn("kerbside: the living city did not start", error); });
    // Started once the world is up, so it costs the first build nothing.
    // ?city=0 leaves it out (for measuring what it costs).
    if (new URLSearchParams(location.search).get("city") !== "0") { livingCityWanted = true; WORLD_READY.then(() => setTimeout(start, 1500)); }
  }
}

// ---- How sure the Marina's junctions and islands are (docs/74, docs/marina-confidence.json) ----
//
// Every Marina intersection and kerb island has a confidence that it is drawn as it stands, and
// one for the ground within 25 m of it, from the city's records, the survey, the aerial
// photographs, the lidar and OpenStreetMap agreeing (smc.facts.marina_confidence). Read on
// demand: kerbsideConfidence() resolves to the file; kerbsideConfidenceOverlay(true) rings each
// place on the ground, its own score inside (green high, amber medium, red low) and its
// surroundings' outside.
let marinaConfidence = null;
let marinaConfidenceOverlay = null;
function loadMarinaConfidence() {
  marinaConfidence ||= fetch(sharedAsset("marina-confidence.json"), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return marinaConfidence;
}
window.kerbsideConfidence = () => loadMarinaConfidence();
const CONFIDENCE_COLOURS = { high: 0x2fbf5a, medium: 0xf0b429, low: 0xe5484d };
window.kerbsideConfidenceOverlay = async (on = true) => {
  if (marinaConfidenceOverlay) { scene.remove(marinaConfidenceOverlay); marinaConfidenceOverlay = null; }
  if (!on) return 0;
  const data = await loadMarinaConfidence();
  if (!data) return 0;
  const group = new THREE.Group();
  group.name = "confidence-overlay";
  const ring = (inner, outer, colour) => new THREE.Mesh(new THREE.RingGeometry(inner, outer, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.85, depthTest: false }));
  const place = (item, size) => {
    const [x, y] = xy(item.lon, item.lat), z = -y;
    const top = pavementTopAt(x, z);
    const ground = (top === undefined ? ROAD_TOP_M : top) + groundLiftAt(x, z) + 0.25;
    const own = ring(size * 0.55, size, CONFIDENCE_COLOURS[item.band] || 0xffffff);
    const area = ring(size * 1.15, size * 1.45, CONFIDENCE_COLOURS[item.area_band] || 0xffffff);
    for (const m of [own, area]) { m.position.set(x, ground, z); m.renderOrder = 999; group.add(m); }
  };
  for (const j of data.intersections || []) place(j, 3.0);
  for (const i of data.islands || []) place(i, 1.6);
  scene.add(group);
  marinaConfidenceOverlay = group;
  return group.children.length / 2;
};
