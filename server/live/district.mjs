// The living city's district for the Unreal sidecar (docs/146-unreal-live-city.md): City mode's
// whole area -- its streets, paths and buildings (docs/city/area-ways.json) in the page's own
// frame (the server's canon projection: server/city/canon/marina.json) -- made into the same
// places the page makes (docs/city/view.mjs buildDistrict: people.mjs placeFromBuilding, each
// building's front from its outline), and kept in a cache file beside the sidecar so the next
// start reads it instead of working it out again.
//
// Nothing here is a second city: the ways are handed to people.mjs Streets and the places to
// fleet.mjs Roster exactly as the page hands them over (sim.mjs). How wide each street is drawn and
// where it is parked on come from the ground saved out of the page (ground.mjs), where there is
// one; the page's doors, which the sidecar has not, are left out.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Streets, placeFromBuilding } from "../../docs/city/people.mjs";
import { mapHalf, narrowTurningLanes } from "../../docs/turning-lanes.mjs";
import { inSquares, roundSquares } from "./squares.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "../..");
//: The cache's schema: a change to what is kept, or how a place is made, is a new number.
export const CACHE_SCHEMA = "kerbside.live_district/2";
export const DEFAULT_CACHE = resolve(HERE, "cache/district.json");
export const AREA_WAYS = resolve(ROOT, "docs/city/area-ways.json");
//: Nothing under 8 m2 is a place to go into (view.mjs MIN_PLACE_M2).
const MIN_PLACE_M2 = 8;
//: The page's region name for the host world (module 30 regionDataNow): the roster's seed, so the
//: sidecar's people are the page's people -- the same names, homes and days.
export const REGION = "sf-corridor";

//: The page's boxes ([south, west, north, east], module 00): City mode's whole area and the Marina's.
export const AREAS = Object.freeze({ city: [37.7869, -122.4475, 37.8095, -122.4104], marina: [37.7983, -122.4478, 37.8082, -122.4310] });

//: The page's frame from the canon's projection: (lon, lat) -> [x, z] metres and back.
export function frameOf(projection) {
  const P = projection, det = P.xl * P.zt - P.xt * P.zl;
  const I = { ll: P.zt / det, lt: -P.xt / det, tl: -P.zl / det, tt: P.xl / det };
  const fromLonLat = (lon, lat) => [P.x0 + (lon - P.lon0) * P.xl + (lat - P.lat0) * P.xt, P.z0 + (lon - P.lon0) * P.zl + (lat - P.lat0) * P.zt];
  const toLonLat = (x, z) => { const dx = x - P.x0, dz = z - P.z0; return [P.lon0 + I.ll * dx + I.lt * dz, P.lat0 + I.tl * dx + I.tt * dz]; };
  // The page's own (module 01 xy): x = (lon - midLon) * metres a degree east, z = -(lat - midLat) * 111320.
  const midLon = P.lon0 - P.x0 / P.xl, midLat = P.lat0 - P.z0 / P.zt;
  return { fromLonLat, toLonLat, mid_lon: midLon, mid_lat: midLat };
}

//: A street's bike lanes on each side (view.mjs bikeSides).
const BIKE_KIND = { lane: "lane", track: "track", shoulder: "lane", shared_lane: "shared", share_busway: "shared", opposite_lane: "lane" };
export function bikeSides(way) {
  const k = (v) => BIKE_KIND[v] || null, one = way.osm_oneway === "yes" || way.osm_oneway === "-1";
  const right = k(way.cycleway_right) || k(way.cycleway_both) || k(way.cycleway);
  const left = k(way.cycleway_left) || k(way.cycleway_both) || (one ? null : k(way.cycleway));
  return right || left ? { right, left } : null;
}

//: A building's front from its outline and the pavement point it is reached from (view.mjs frontOf).
export function frontOf(ring, cx, cz, node) {
  if (!ring || !node) return null;
  let best = null;
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 2.5) continue;
    const t = Math.max(0, Math.min(1, ((node.x - ax) * (bx - ax) + (node.z - az) * (bz - az)) / (len * len)));
    const px = ax + (bx - ax) * t, pz = az + (bz - az) * t, d = Math.hypot(node.x - px, node.z - pz);
    if (!best || d < best.d) best = { d, ax, az, bx, bz, len };
  }
  if (!best) return null;
  const mx = (best.ax + best.bx) / 2, mz = (best.az + best.bz) / 2;
  let nx = -(best.bz - best.az) / best.len, nz = (best.bx - best.ax) / best.len;
  if ((cx - mx) * nx + (cz - mz) * nz < 0) { nx = -nx; nz = -nz; }
  let depth = 0;
  for (const [x, z] of ring) depth = Math.max(depth, (x - mx) * nx + (z - mz) * nz);
  return { x: mx, z: mz, nx, nz, half: best.len / 2, depth: Math.max(3, depth) };
}

const cm = (v) => Math.round(v * 100) / 100;
const xyOf = (F, pts) => pts.map(([lon, lat]) => { const [x, z] = F.fromLonLat(lon, lat); return [cm(x), cm(z)]; });

//: The ways and buildings of the area in the page's frame, as view.mjs buildDistrict reads them.
export function readArea(area, F, { R, storeyM = 3.2 } = {}) {
  const ways = [], buildings = [], widths = new Map();
  // (A turning lane's width as the page puts it right: docs/184.)
  narrowTurningLanes(Object.values(area.ways || {}).filter((w) => w.kind !== "building"), { at: (w) => xyOf(F, w.points), half: (w) => mapHalf(w), set: (w, width) => widths.set(w, width) });
  for (const way of Object.values(area.ways || {})) {
    const pts = way.points;
    if (way.kind === "building" && way.centroid) {
      const [x, z] = F.fromLonLat(way.centroid[0], way.centroid[1]);
      const ring = Array.isArray(pts) && pts.length > 2 ? xyOf(F, pts) : null;
      let a = 0;
      if (ring) for (let i = 0; i < ring.length; i += 1) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; a += ax * bz - bx * az; }
      const areaM2 = Math.abs(a) / 2;
      if (areaM2 < MIN_PLACE_M2) continue;
      buildings.push({ id: String(way.osm_id), x: cm(x), z: cm(z), archetype: way.archetype, shops: way.shops || [], name: way.name || way.address?.formatted || null,
        address: way.address?.formatted || null, tenants: (way.shops || []).filter((s) => s.n).map((s) => ({ t: s.t, n: s.n.trim() })),
        floors: Math.max(1, Math.round((way.height_m || 6) / (R?.real_estate?.storey_m || storeyM))), area: areaM2, lon: way.centroid[0], lat: way.centroid[1],
        height_m: way.height_m || null, tag: way.tags?.building || null, ring });
      continue;
    }
    if (!Array.isArray(pts) || pts.length < 2) continue;
    if (way.kind === "street" && way.tunnel_kind !== "underground") {
      ways.push({ kind: "street", pts: xyOf(F, pts), lanes: way.lanes_fit || way.lanes || 2, name: way.name || null,
        oneway: way.osm_oneway === "yes" ? 1 : way.osm_oneway === "-1" ? -1 : 0, road_m: widths.get(way) ?? way.road_m, service: way.service, busway: way.busway, id: way.osm_id,
        parking_sides: way.parking_sides, bike: bikeSides(way), lane_blocks: null, halves: null });
    } else if (["sidewalk", "path", "crossing", "footway"].includes(way.kind)) {
      ways.push({ kind: "path", pts: xyOf(F, pts) });
    }
  }
  return { ways, buildings };
}

//: The places, as the page makes them from the buildings (placeFromBuilding, with each one's front
//: and door from its outline). Keys are kept as arrays here (JSON) and made Sets by ``revive``.
export function makePlaces(buildings, streets, R, county = null) {
  const places = [];
  for (const b of buildings) {
    const node = b.ring ? streets.nearest(b.x, b.z, "walk", 120) : null;
    if (node !== null && node !== undefined) b.inside = frontOf(b.ring, b.x, b.z, streets.nodes[node]);
    b.door = b.inside ? { x: b.inside.x, z: b.inside.z, nx: b.inside.nx, nz: b.inside.nz, from: "front" } : null;
    const pl = placeFromBuilding(b, streets, R);
    if (!pl) continue;
    pl.tenants = b.tenants; pl.address = b.address; pl.front = b.inside || null; pl.ring = b.ring || null; pl.county = county; pl.height_m = b.height_m;
    places.push(pl);
  }
  return places;
}

//: A place out of the cache: its keys a Set again (fleet.mjs reads ``keys.has``).
export const revive = (pl) => ({ ...pl, keys: new Set(pl.keys) });
const freeze = (pl) => ({ ...pl, keys: [...pl.keys] });

function digest(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 16);
}

//: Only what is within ``box`` (page metres {x0, z0, x1, z1}): the ways with a point in it, the
//: places in it. (The Marina alone, or the tests' few blocks.)
export function clipTo({ ways, places }, box) {
  if (!box) return { ways, places };
  const inside = (x, z) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1;
  return { ways: ways.filter((w) => w.pts.some(([x, z]) => inside(x, z))), places: places.filter((p) => inside(p.x, p.z)) };
}
//: What is built in Unreal: the places in its squares (squares.mjs), and the Marina's box as before (a home, a car or a case kept in a
//: save is somewhere in it); every street of the box round them all, for the traffic comes from beyond.
export function clipToBuilt({ ways, places }, F) {
  const m = boxOf("marina", F), kept = (p) => inSquares(p.x, p.z) || (p.x >= m.x0 && p.x <= m.x1 && p.z >= m.z0 && p.z <= m.z1), all = roundSquares();
  const box = { x0: Math.min(all.x0, m.x0), z0: Math.min(all.z0, m.z0), x1: Math.max(all.x1, m.x1), z1: Math.max(all.z1, m.z1) };
  return { ways: clipTo({ ways, places: [] }, box).ways, places: places.filter(kept) };
}
//: A [south, west, north, east] box (or an AREAS name) in page metres.
export function boxOf(area, F) {
  const bbox = typeof area === "string" ? AREAS[area] : area;
  if (!bbox) return null;
  const [s, w, n, e] = bbox, [x0, z1] = F.fromLonLat(w, s), [x1, z0] = F.fromLonLat(e, n);
  return { x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) };
}

//: The ways with what the page drew of them (ground.mjs ``streets``: view.mjs buildDistrict's
//: halves, lane_blocks, parking_sides, lanes). Not kept in the cache, which is the map's alone.
export function asDrawn(ways, ground) {
  if (!ground?.streets?.size) return ways;
  return ways.map((w) => {
    const d = w.kind === "street" ? ground.streets.get(String(w.id)) : null;
    return d ? { ...w, lanes: d.lanes || w.lanes, parking_sides: d.parking_sides ?? w.parking_sides, lane_blocks: d.lane_blocks || null, halves: d.halves?.length === w.pts.length ? d.halves : null } : w;
  });
}

//: The district: from the cache when it was made from the same area and canon, else built (and
//: the cache written). ``area``: null (City mode's whole area, as the page), "marina", "built" (what is in Unreal's map), or a
//: [south, west, north, east] box -- the places and streets cut to it after loading (the cache is
//: always the whole area's). {ways, places, streets, frame, source, from: "cache" | "built", ms}.
export function loadDistrict({ R, canon, cachePath = DEFAULT_CACHE, areaPath = AREA_WAYS, area = null, write = true, ground = null, log = () => {} } = {}) {
  const t0 = performance.now();
  const F = frameOf(canon.projection);
  const source = `${digest(areaPath)}:${JSON.stringify(canon.projection)}`;
  let cached = null;
  if (cachePath && existsSync(cachePath)) {
    try {
      const doc = JSON.parse(readFileSync(cachePath, "utf8"));
      if (doc.schema === CACHE_SCHEMA && doc.source === source) cached = doc;
    } catch { cached = null; }
  }
  const built = area === "built", box = area && !built ? boxOf(area, F) : null, cutTo = (all) => (built ? clipToBuilt(all, F) : clipTo(all, box));
  if (cached) {
    const cut = cutTo({ ways: cached.ways, places: cached.places });
    const ways = asDrawn(cut.ways, ground), streets = new Streets(ways, { onRoad: ground?.onRoad || null });
    const out = { ways, places: cut.places.map(revive), streets, frame: F, source, from: "cache", ms: 0, box };
    out.ms = Math.round(performance.now() - t0);
    log(`live district from the cache: ${out.places.length} places, ${out.ways.length} ways in ${out.ms} ms`);
    return out;
  }
  const { ways, buildings } = readArea(JSON.parse(readFileSync(areaPath, "utf8")), F, { R });
  const streets = new Streets(ways);
  const places = makePlaces(buildings, streets, R, canon.county ?? null);
  if (write && cachePath) {
    // (Where nothing can be written, inside an app: worked out again next time, not a city that will not start.)
    try {
      mkdirSync(dirname(cachePath), { recursive: true });
      writeFileSync(cachePath, JSON.stringify({ schema: CACHE_SCHEMA, source, made: new Date().toISOString(), ways, places: places.map(freeze) }));
    } catch (error) { write = false; log(`live district not kept: ${error.code || error.message}`); }
  }
  let out = { ways, places, streets, frame: F, source, from: "built", ms: 0, box };
  if (area || ground) { const cut = cutTo({ ways, places }), drawn = asDrawn(cut.ways, ground); out = { ...out, ways: drawn, places: cut.places, streets: new Streets(drawn, { onRoad: ground?.onRoad || null }) }; }
  out.ms = Math.round(performance.now() - t0);
  log(`live district built: ${places.length} places, ${ways.length} ways in ${out.ms} ms${write && cachePath ? ` (cached: ${(statSync(cachePath).size / 1e6).toFixed(1)} MB)` : ""}`);
  return out;
}
