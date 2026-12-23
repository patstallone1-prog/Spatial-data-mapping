// City mode in four neighbourhoods (docs/124): the area and its edge, the first window, the window
// that moves with you and its size by the heap, the living city kept to its first district, and
// the server's map edge wide enough to stand anywhere in the four.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return src.slice(a, b); };
const M00 = read("src/smc/renderer/page/module/00-boot.js");
const M05 = read("src/smc/renderer/page/module/05-near-the-walker-whole-blocks.js");
const M29 = read("src/smc/renderer/page/module/29-one-world-a-region-built.js");
const M30 = read("src/smc/renderer/page/module/30-the-living-city.js");
const GRID = JSON.parse(read("docs/city-neighbourhoods.json"));

// The page's frame round Chestnut and Fillmore, flat (x east, z south).
const midLon = -122.4363, midLat = 37.8008, metersPerLon = 88_000, metersPerLat = 111_320;
const xy = (lon, lat) => [(lon - midLon) * metersPerLon, (lat - midLat) * metersPerLat];

function area({ heap = 0 } = {}) {
  const consts = cut(M00, "const KB_CITY_AREA_BBOX", "function cityLoadWanted");
  const block = cut(M30, "const CITY_AREA = {", "//: null in Explore");
  const holds = cut(M30, "//: Whether (x, z) is in City mode's area", "const cityLoading");
  const step = cut(M30, "const cityWindowState", "//: A window after the first");
  const env = { midLon, midLat, metersPerLon, metersPerLat, xy, avatar: { position: { x: 0, z: 0 } }, attaching: null, activeGuest: null,
    detailRetryAt: 0, DESKTOP_MEMORY: { aim: 3.1 * 1073741824 }, performance: { memory: { usedJSHeapSize: heap } },
    sharedAsset: (p) => p, fetch: () => Promise.reject(new Error("offline")), window: {}, cityLock: null };
  const names = Object.keys(env);
  // The grid as module 30 keeps it once fetched.
  const body = `${consts}\n${block.replace(/fetch\(sharedAsset[\s\S]*?\.catch\(\(\) => \{\}\);/, "")}\n${holds}\n${step}
    const { rows, cols } = GRID, inArea = new Set(GRID.city_area.map((n) => String.fromCharCode(65 + GRID.names.indexOf(n))));
    const held = new Uint8Array(rows * cols);
    for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) if (inArea.has(GRID.grid[r][c])) held[r * cols + c] = 1;
    cityNeighbourhoods = { ...GRID, held };
    return { CITY_AREA, KB_CITY_AREA_BBOX, cityAreaHolds, cityFirstWindow, cityWindowBox, cityWindowSide, cityWindowState, cityNeighbourhoodAt,
      setLock: (l) => { cityLock = l; } };`;
  return new Function(...names, "GRID", body)(...names.map((n) => env[n]), GRID);
}

test("the area is the four neighbourhoods: its edge is theirs, not the box's", () => {
  const A = area();
  const [s, w, n, e] = A.KB_CITY_AREA_BBOX;
  assert.ok(s < 37.788 && n > 37.809 && w < -122.447 && e > -122.411);
  A.setLock({ box: [...xy(w, n)].map((v, i) => (i ? -v : v)).concat([...xy(e, s)].map((v, i) => (i ? -v : v))) });
  const at = (lon, lat) => { const [x, y] = xy(lon, lat); return A.cityAreaHolds(x, -y); };
  assert.equal(at(-122.4363, 37.8008), true, "Chestnut and Fillmore");
  assert.equal(at(-122.4355, 37.7975), true, "Union and Fillmore");
  assert.equal(at(-122.4345, 37.7920), true, "Alta Plaza");
  assert.equal(at(-122.4187, 37.8021), true, "Lombard's crooked block");
  assert.equal(at(-122.4115, 37.7930), false, "Nob Hill, in the box's corner");
  assert.equal(at(-122.4300, 37.7700), false, "outside the box");
  const name = (lon, lat) => { const [x, y] = xy(lon, lat); return A.cityNeighbourhoodAt(x, -y); };
  assert.equal(name(-122.4355, 37.7975), "Cow Hollow");
  assert.equal(name(-122.4187, 37.8021), "Russian Hill");
});

test("the first window: the Marina's own box there, the moving window's square elsewhere", () => {
  const A = area();
  assert.deepEqual(A.cityFirstWindow(-122.4363, 37.8008), [-122.4478, 37.7983, -122.4310, 37.8082]);
  const b = A.cityFirstWindow(-122.4187, 37.7990);
  assert.ok(Math.abs((b[2] - b[0]) * metersPerLon - 760) < 1 && Math.abs((b[3] - b[1]) * metersPerLat - 760) < 1);
  // Near the area's edge it is slid in, not cut short.
  const edge = A.cityWindowBox(-122.4110, 37.8090, 380 / metersPerLon, 380 / metersPerLat);
  const [, , n, e] = A.KB_CITY_AREA_BBOX.slice(0, 2).concat([A.KB_CITY_AREA_BBOX[2], A.KB_CITY_AREA_BBOX[3]]);
  assert.ok(edge[2] <= e + 1e-9 && edge[3] <= n + 1e-9);
  assert.ok(Math.abs((edge[2] - edge[0]) * metersPerLon - 760) < 1, "the full width, slid in");
});

test("the next window is as big as the heap has room for beside the one you are in", () => {
  const GiB = 1073741824;
  let A = area({ heap: 1.5 * GiB });
  assert.equal(A.cityWindowSide(), A.CITY_AREA.windowM, "nothing measured yet: the full window");
  A.cityWindowState.perKm2 = 1.2 * GiB;    // a km² as the last window cost
  assert.equal(A.cityWindowSide(), A.CITY_AREA.windowM, "room for a full one");
  A = area({ heap: 2.8 * GiB }); A.cityWindowState.perKm2 = 1.2 * GiB;
  const side = A.cityWindowSide();
  assert.ok(side < A.CITY_AREA.windowM && side >= A.CITY_AREA.windowMinM, `${side}`);
  A = area({ heap: 3.4 * GiB }); A.cityWindowState.perKm2 = 1.2 * GiB;
  assert.equal(A.cityWindowSide(), A.CITY_AREA.windowMinM, "over the aim: the least");
});

test("windows after the first are built beside the one you are in, and swapped in when ready", () => {
  // Only the first City window drops the old one before it is built (behind the loading screen).
  assert.match(M29, /if \(stripKey === "city" && previous && !\(typeof cityLock !== "undefined" && cityLock\?\.ready\)\) \{ releaseGuest\(previous\);/);
  assert.match(M29, /if\(typeof cityLock!=="undefined" && cityLock\)\{ if\(regionStreamingReady && !ATTACH\)cityWindowStep\(now\); return; \}/);
  assert.match(M29, /if \(stripKey === "city" && previous && typeof cityWindowArrived === "function"\) cityWindowArrived\(holder\);/);
  // Past the window, the simple city: tiles are hidden under the window built, not the whole area.
  assert.match(cut(M05, "function tileHeldByCity", "function growTileFill"), /activeGuest\.stripKey === "city"/);
  assert.doesNotMatch(cut(M05, "function tileHeldByCity", "function growTileFill"), /cityLock\.box/);
});

test("the living city keeps its first district while the window moves", () => {
  const src = cut(M30, "const regionData = () => {", "const regionDataNow");
  assert.match(src, /if \(cityLock\?\.ready && cityDistrictKey\) return \{ key: cityDistrictKey \};/);
  assert.match(cut(M30, "function enterCityArea", "function cityAreaStep"), /cityDistrictKey = null/);
});

test("City starts at your spawn or Chestnut and Fillmore, not where the page's free view was", () => {
  assert.match(cut(M30, "function cityPlaceWalker", "if (state.explore)"), /\(citySpawnUsed \|\| state\.firstPerson\)\) return;/);
});

test("the server's map edge holds all four neighbourhoods", () => {
  const canon = JSON.parse(read("server/city/canon/marina.json"));
  const P = canon.projection, at = (lon, lat) => [P.x0 + (lon - P.lon0) * P.xl + (lat - P.lat0) * P.xt, P.z0 + (lon - P.lon0) * P.zl + (lat - P.lat0) * P.zt];
  const [x0, z0, x1, z1] = canon.bounds;
  for (const [lon, lat] of [[-122.4187, 37.8021], [-122.4345, 37.7880], [-122.4111, 37.8000], [-122.4470, 37.8070]]) {
    const [x, z] = at(lon, lat);
    assert.ok(x >= x0 && x <= x1 && z >= z0 && z <= z1, `${lon},${lat}`);
  }
});

test("one wrapper of three's add for every world, and a released window takes its gate off", () => {
  const M27 = read("src/smc/renderer/page/module/27-detail-by-zoom-the-city.js");
  const gate = cut(M27, "const compileGateHooks", "window.kerbsideCompileGate");
  assert.match(gate, /if \(!THREE\.Object3D\.prototype\.kerbsideAddBase\)/);
  assert.match(gate, /compileGateHooks\.push\(compileGateHook\)/);
  assert.doesNotMatch(M27, /var compileGateObjectAdd/);
  assert.match(cut(M29, "  release() {", "GROUND = null"), /hooks\.indexOf\(compileGateHook\)/);
  // Run as two worlds would: the second's gate is called, and once let go it is not.
  const proto = { add(...o) { this.kids = (this.kids || []).concat(o); return this; } };
  const THREE = { Object3D: { prototype: proto } };
  const calls = [];
  const world = (name) => new Function("THREE", "compileGated", "compileGateAdd", `${gate}\nreturn compileGateHook;`)(THREE, () => true, () => calls.push(name));
  const host = world("host"), guest = world("guest");
  const parent = Object.create(proto), child = { parent };
  proto.add.call(parent, child);
  assert.deepEqual(calls.sort(), ["guest", "host"]);
  THREE.Object3D.prototype.kerbsideAddHooks.splice(THREE.Object3D.prototype.kerbsideAddHooks.indexOf(guest), 1);
  calls.length = 0;
  proto.add.call(parent, child);
  assert.deepEqual(calls, ["host"]);
  assert.ok(host);
});

test("the neighbourhood probe measures each of the four the same way", () => {
  const probe = read("tools/dev/neighbourhood_probe.js");
  for (const name of ["Marina", "Cow Hollow", "Pacific Heights", "Russian Hill", "Marina (again)"]) assert.ok(probe.includes(`"${name}"`), name);
  assert.match(probe, /kerbsideGapAudit/);
  assert.match(probe, /kerbsideCityWindow/);
});

test("a door whose leaf was taken off its hinge leaves the shown set, not the frame", () => {
  const M24 = read("src/smc/renderer/page/module/24-nearby-what-is-round-the.js");
  assert.match(cut(M24, "function updateDoors", "const door = nearestDoor();"), /if \(!door\.leaf\?\.parent\) \{ doorsShown\.delete\(door\); continue; \}/);
});

test("someone put at their own door is not taken to be driving there", () => {
  const step = cut(M30, "function cityWalkerJumps", "//: The side of the next window");
  const state = { lon: 1 }, jump = new Function("avatar", "cityWindowState", `${step}; return cityWalkerJumps;`)({ position: { x: 0, z: 0 } }, state);
  jump(1, 1); assert.equal(state.lon, 1, "a step is a step");
  jump(26, 0); assert.equal(state.lon, null);
  for (const f of ["moveAvatarTo", "placeAvatar"]) assert.match(cut(M30, `      ${f}: (`, "avatar.position"), /cityWalkerJumps\(x, z\)/);
});
