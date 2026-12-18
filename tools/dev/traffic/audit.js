// The City traffic audit (2026-12-09/10, the owner: "a test of pedestrians, bikes and cars in a
// controlled part of the city ... collisions, early turns that go through sidewalk or objects,
// stalls"). Run inside tools/dev/kb_page.mjs in City mode:
//   node tools/dev/kb_page.mjs --mode city --timeout 1100 --settle 10 --eval "window.__auditSeconds=300" --js tools/dev/traffic/audit.js
// A 400 m box round Chestnut and Fillmore (the Marina); every 250 ms each car, bike and person in
// it is checked. Counts are episodes (a pair or a thing staying in a bad state is one), the agents
// in them, and the seconds spent so; the first few of each kind are described in examples.
const DURATION_S = Number(window.__auditSeconds || 300), HALF = 200, DT = 250;
const c = window.kerbsideCity(), K = window.kerbside;
const G0 = typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest;
const vis = () => c.visible();
const city = c.fleetNow();
const { VEHICLE_DIMS } = await import(new URL("city/vehicles.mjs", document.baseURI).href).catch(() => ({ VEHICLE_DIMS: {} }));
const dims = (m) => m === "bike" ? [0.6, 1.1, 1.8] : (VEHICLE_DIMS[m] || [1.85, 1.5, 4.6]);
// The intersection of two named streets, else where you stand.
const ways = [...(c.district.allWays?.values?.() || [])];
const named = (re) => ways.filter((w) => re.test(String(w.name || w.tags?.name || "")));
const pts = (w) => (w.pts || w.p || w.points || w.coords || []).map((q) => Array.isArray(q) ? q : [q.x, q.z]);
let centre = null;
if (K.xy) { const [x, y] = K.xy(-122.43614, 37.80074); centre = { x, z: -y, d: 0 }; }
else {
  const A = named(/^Chestnut/i).flatMap(pts), B = named(/^Fillmore/i).flatMap(pts);
  let best = 1e9;
  for (const a of A) for (const b of B) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < best) { best = d; centre = { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, d }; } }
}
const me0 = K.avatar?.position;
if (!centre || centre.d > 30) centre = { x: me0.x, z: me0.z, d: -1 };
// Stand at the middle of the box and let the streets fill.
if (centre.d >= 0) { K.goTo({ x: centre.x + 6, z: centre.z + 6 }, { travel: true }); await kb.sleep(25000); }
// (The region drawn now: the one round you is built again a few minutes in, and the first one's
// tests answer "no" everywhere once it is let go -- docs/137a.)
const guestNow = () => (typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest);
const roadAt = (x, z) => { const G = guestNow(), api = G?.api || {}; return api.insideCarriageway ? Boolean(api.insideCarriageway((x - G.ox) / G.sx, z - G.oz, 0)) : null; };
const building = (x, z) => Boolean(city?.footprintAt?.(x, z));
const inBox = (o) => Math.abs(o.x - centre.x) <= HALF && Math.abs(o.z - centre.z) <= HALF;
const fwd = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)], side = (yaw) => [-Math.cos(yaw), Math.sin(yaw)];
const box = (v, shrink = 0) => { const [w, , l] = dims(v.model), f = fwd(v.yaw || 0), s = side(v.yaw || 0), hw = w / 2 - shrink, hl = l / 2 - shrink;
  return { c: [v.x, v.z], f, s, hw, hl, corners: [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [v.x + f[0] * hl * a + s[0] * hw * b, v.z + f[1] * hl * a + s[1] * hw * b]) }; };
const inside = (B, x, z) => { const dx = x - B.c[0], dz = z - B.c[1]; return Math.abs(dx * B.f[0] + dz * B.f[1]) <= B.hl && Math.abs(dx * B.s[0] + dz * B.s[1]) <= B.hw; };
const overlap = (A, B) => { for (const ax of [A.f, A.s, B.f, B.s]) { const pr = (P) => P.corners.map(([x, z]) => x * ax[0] + z * ax[1]); const a = pr(A), b = pr(B); if (Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a)) return false; } return true; };
// Episode counters.
const live = new Map(), counts = {}, ids = {}, dur = {};
// Where a vehicle is on its own route (for the off-road rows): the piece it is on, how near the
// corner at either end and how sharp that corner is, the street's class and half width, and how
// far the vehicle stands from the piece's centre line (+ right of travel).
const whereOn = (o) => {
  const R = o?.routeRef, d = o?.routeD;
  if (!R || !Number.isFinite(d)) return o?.routeRef === undefined ? "no route" : null;
  let i = 0; while (i < R.s.length - 2 && R.s[i + 1] <= d) i += 1;
  const P = R.pts, a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
  const lat = -(o.x - a[0]) * uz + (o.z - a[1]) * ux;
  const angAt = (v) => { if (v <= 0 || v >= P.length - 1) return null; const ax = P[v][0] - P[v - 1][0], az = P[v][1] - P[v - 1][1], bx = P[v + 1][0] - P[v][0], bz = P[v + 1][1] - P[v][1]; return Math.round(Math.atan2(ax * bz - az * bx, ax * bx + az * bz) * 57.3); };
  return { seg: i, of: P.length - 1, cls: R.classes?.[i], half: R.halves?.[i], lanes: R.lanes?.[i], lat: Math.round(-lat * 10) / 10,
    fromV: Math.round((d - R.s[i]) * 10) / 10, toV: Math.round((R.s[i + 1] - d) * 10) / 10, angIn: angAt(i), angOut: angAt(i + 1), len: Math.round(R.length), ends: Math.round(o.ends ?? -1) };
};
const examples = {}, describe = (o) => o && { where: o.model ? whereOn(o) : undefined, yaw: o.yaw === undefined ? undefined : Math.round(o.yaw * 100) / 100, id: o.id, model: o.model, x: Math.round(o.x * 10) / 10, z: Math.round(o.z * 10) / 10, moving: o.moving, braking: o.braking, parked: o.parked, activity: o.activity, mode: o.mode, indoors: o.indoors, kerbWait: o.kerbWait, speed: o.speed };
const mark = (kind, key, on, who = [], objs = []) => {
  const k = `${kind}|${key}`, was = live.get(k);
  if (on && !was && (examples[kind] ||= []).length < (window.__auditExamples || 12)) examples[kind].push({ t: Math.round((performance.now() - t0) / 1000), at: objs.map(describe) });
  if (on && !was) { live.set(k, 1); counts[kind] = (counts[kind] || 0) + 1; (ids[kind] ||= new Set()); for (const w of who) ids[kind].add(w); }
  else if (on) live.set(k, was + 1);
  else if (was) live.delete(k);
  if (on) dur[kind] = (dur[kind] || 0) + DT / 1000;
};
const last = new Map(), stillSince = new Map(), maxIn = { cars: 0, bikes: 0, people: 0, buses: 0 }, seen = { cars: new Set(), bikes: new Set(), people: new Set() };
const stops = []; let samples = 0, frames0 = performance.now();
const parkedSeen = { street: new Set(), off: new Set() }, parkedSamples = { street: 0, off: 0 };
// The same hour for every run (the fleet keeps real time otherwise: two runs an hour apart are
// two different cities): window.__auditHour, held (kerbsideCity().time.hold), then 20 s to settle.
if (window.__auditHour != null && c.time?.hold) { c.time.hold(Number(window.__auditHour)); await kb.sleep(20000); }
const t0 = performance.now();
let rafN = 0; const raf = () => { rafN += 1; if (performance.now() - t0 < DURATION_S * 1000) requestAnimationFrame(raf); }; requestAnimationFrame(raf);
// Within 9 m of a car park's stall.
const lotCells = new Map();
for (const q of city?.lots || []) { const k = `${Math.floor(q.x / 9)}:${Math.floor(q.z / 9)}`; (lotCells.get(k) || lotCells.set(k, []).get(k)).push(q); }
const inLot = (x, z) => { const i = Math.floor(x / 9), j = Math.floor(z / 9); for (let a = i - 1; a <= i + 1; a += 1) for (let b = j - 1; b <= j + 1; b += 1) for (const q of lotCells.get(`${a}:${b}`) || []) if (Math.hypot(q.x - x, q.z - z) < 9) return true; return false; };
const bikesAnywhere = new Set(), models = {}, keysOf = {}, roadStill = new Map(), stallInfo = new Map();
while (performance.now() - t0 < DURATION_S * 1000) {
  const V0 = vis(), now = performance.now();
  // (The bicycles are drawn apart from the cars: kerbsideCity().bikesNow(), each {id, x, z, yaw, v};
// one nobody is riding is parked -- locked to a rack, or stood by its door.)
  // (The people as drawn -- the crowd, officers, crews -- when the page says: kerbsideCity().drawnPeople();
  // those on a bicycle are counted as the bicycle.)
  const drawnP = c.drawnPeople?.();
  const V = { people: (drawnP || V0.people).filter((p) => !p.ride), vehicles: [...V0.vehicles, ...(c.bikesNow?.() || []).filter((b) => Number.isFinite(b.x)).map((b) => ({ id: b.id, model: "bike", x: b.x, z: b.z, yaw: b.yaw, moving: (b.v || 0) > 0.2, speed: b.v || 0, parked: Boolean(b.lock) || !b.person, resident: b.resident, routeRef: b.routeRef, routeD: b.routeD, ends: b.ends }))] };
  const cars = V.vehicles.filter((v) => !v.parked && Number.isFinite(v.x) && inBox(v) && v.model !== "bike");
  const bikes = V.vehicles.filter((v) => !v.parked && Number.isFinite(v.x) && inBox(v) && v.model === "bike");
  const people = V.people.filter((p) => Number.isFinite(p.x) && inBox(p) && !p.indoors && !p.ghost);
  maxIn.cars = Math.max(maxIn.cars, cars.length); maxIn.bikes = Math.max(maxIn.bikes, bikes.length); maxIn.people = Math.max(maxIn.people, people.length);
  maxIn.buses = Math.max(maxIn.buses, cars.filter((v) => v.model === "bus").length);
  for (const v of V.vehicles) if (v.model === "bike") bikesAnywhere.add(v.id);
  for (const v of V.vehicles) if (inBox(v)) { models[v.model] = (models[v.model] || 0) + (seen.cars.has(v.id) || seen.bikes.has(v.id) ? 0 : 1); if (!keysOf.v) keysOf.v = Object.keys(v); }
  if (!keysOf.p && V.people[0]) keysOf.p = Object.keys(V.people[0]);
  for (const v of cars) seen.cars.add(v.id); for (const v of bikes) seen.bikes.add(v.id); for (const p of people) seen.people.add(p.id);
  const movers = [...cars, ...bikes];
  const boxes = new Map(movers.map((v) => [v.id, box(v, 0.08)]));
  // speeds
  const speed = new Map();
  for (const v of [...movers, ...people]) { const l = last.get(v.id); speed.set(v.id, l ? Math.hypot(v.x - l.x, v.z - l.z) / ((now - l.t) / 1000) : null); last.set(v.id, { x: v.x, z: v.z, t: now }); }
  // vehicle pairs
  for (let i = 0; i < movers.length; i += 1) for (let j = i + 1; j < movers.length; j += 1) {
    const a = movers[i], b = movers[j];
    if (Math.hypot(a.x - b.x, a.z - b.z) > 16) { continue; }
    const hit = overlap(boxes.get(a.id), boxes.get(b.id));
    const kind = a.model === "bike" && b.model === "bike" ? "bike_bike" : a.model === "bike" || b.model === "bike" ? "car_bike" : "car_car";
    mark(kind, [a.id, b.id].sort().join("~"), hit, [a.id, b.id], [a, b]);
  }
  // people against vehicles, buildings, roadway, each other
  for (const p of people) {
    for (const v of movers) {
      if (Math.abs(p.x - v.x) > 8 || Math.abs(p.z - v.z) > 8) continue;
      const B = boxes.get(v.id);
      mark(v.model === "bike" ? "bike_ped" : "car_ped", `${v.id}~${p.id}`, inside(B, p.x, p.z), [p.id, v.id], [p, v]);
    }
    mark("ped_in_building", p.id, building(p.x, p.z), [p.id], [p]);
    const r = roadAt(p.x, p.z), sp = speed.get(p.id);
    const onRoad = r === true && sp !== null && sp < 0.15;
    mark("ped_standing_in_roadway", p.id, onRoad, [p.id], [p]);
    if (onRoad) { const e = roadStill.get(p.id) || { n: 0, x: Math.round(p.x), z: Math.round(p.z), act: {} }; e.n += 1; const a = String(p.activity || p.state || p.doing || "-"); e.act[a] = (e.act[a] || 0) + 1; roadStill.set(p.id, e); }
  }
  for (let i = 0; i < people.length; i += 1) for (let j = i + 1; j < people.length; j += 1) {
    const a = people[i], b = people[j];
    if (Math.abs(a.x - b.x) > 0.45 || Math.abs(a.z - b.z) > 0.45) continue;
    mark("ped_ped", [a.id, b.id].sort().join("~"), Math.hypot(a.x - b.x, a.z - b.z) < 0.35, [a.id, b.id], [a, b]);
  }
  // Parked cars in the box: at the kerb (on the street as drawn) or off it (a lot, a drive, a garage).
  for (const v of V.vehicles) {
    if (!v.parked || v.moving || v.model === "bike" || !Number.isFinite(v.x) || !inBox(v)) continue;
    const k = roadAt(v.x, v.z) === true ? "street" : "off";
    parkedSeen[k].add(v.id); parkedSamples[k] += 1;
  }
  // vehicles off the road / through buildings / early turns over the kerb; stalls
  for (const v of movers) {
    const B = boxes.get(v.id), sp = speed.get(v.id);
    const centreRoad = roadAt(v.x, v.z), inner = box(v, 0.3).corners;
    const cornersOff = inner.filter(([x, z]) => roadAt(x, z) === false).length;
    const label = v.model === "bike" ? "bike" : "car";
    // (Off the carriageway in a car park -- among its stalls, City.lots -- is where a car goes to
    // park, not a car off the road: counted on its own.)
    // (Within 12 m of either end of its own trip -- out of or into its garage, drive or stall --
    // off the carriageway is where it is going: counted on its own too.)
    const lot = (centreRoad === false || inner.some(([x, z]) => building(x, z))) && (inLot(v.x, v.z) || (v.ends ?? 99) < 12);
    mark(`${label}_at_its_spot`, v.id, lot && (sp ?? 0) > 0.5, [v.id], [v]);
    mark(`${label}_centre_off_road`, v.id, centreRoad === false && !lot && (sp ?? 0) > 0.5, [v.id], [v]);
    mark(`${label}_corner_over_kerb`, v.id, centreRoad === true && cornersOff > 0 && !inLot(v.x, v.z) && (sp ?? 0) > 1.0, [v.id], [v]);
    mark(`${label}_in_building`, v.id, !lot && (inner.some(([x, z]) => building(x, z)) || building(v.x, v.z)), [v.id], [v]);
    if (sp !== null && sp < 0.2) { if (!stillSince.has(v.id)) stillSince.set(v.id, now); const extra = {}; for (const k of Object.keys(v)) if (!["x", "z", "yaw", "id", "model"].includes(k) && (typeof v[k] !== "object" || v[k] === null)) extra[k] = v[k]; stallInfo.set(v.id, { model: v.model, x: Math.round(v.x), z: Math.round(v.z), road: centreRoad, ...extra }); }
    else if (stillSince.has(v.id)) { stops.push({ id: v.id, model: v.model, s: (now - stillSince.get(v.id)) / 1000 }); stillSince.delete(v.id); }
  }
  for (const p of people) {
    const sp = speed.get(p.id), key = `p:${p.id}`;
    if (sp !== null && sp < 0.05 && !p.indoors) { if (!stillSince.has(key)) stillSince.set(key, now); }
    else if (stillSince.has(key)) { stops.push({ id: key, model: "person", s: (now - stillSince.get(key)) / 1000 }); stillSince.delete(key); }
  }
  samples += 1;
  await kb.sleep(DT);
}
const end = performance.now();
const fleetBikes = (() => { try { let n = 0; for (const v of (city?.roster?.vehicles || city?.vehicles)?.values?.() || []) if (v.model === "bike") n += 1; return n; } catch { return null; } })();
for (const [k, t] of stillSince) stops.push({ id: k, model: k.startsWith("p:") ? "person" : "vehicle", s: (end - t) / 1000, open: true });
const hist = (list) => ({ n: list.length, over30: list.filter((s) => s.s > 30).length, over60: list.filter((s) => s.s > 60).length, over120: list.filter((s) => s.s > 120).length, max: Math.round(Math.max(0, ...list.map((s) => s.s))) });
return {
  parked: { street: parkedSeen.street.size, off: parkedSeen.off.size, streetSamples: parkedSamples.street, offSamples: parkedSamples.off },
  centre: { x: Math.round(centre.x), z: Math.round(centre.z), found: centre.d >= 0 }, box_m: HALF * 2, seconds: Math.round((end - t0) / 1000), samples,
  apiHas: { insideCarriageway: Boolean(guestNow()?.api?.insideCarriageway), footprintAt: Boolean(city?.footprintAt) },
  maxIn, distinct: { cars: seen.cars.size, bikes: seen.bikes.size, people: seen.people.size },
  episodes: counts, agents: Object.fromEntries(Object.entries(ids).map(([k, s]) => [k, s.size])), seconds_in_state: Object.fromEntries(Object.entries(dur).map(([k, v]) => [k, Math.round(v)])),
  stalls: { cars: hist(stops.filter((s) => s.model !== "person" && s.model !== "bike")), bikes: hist(stops.filter((s) => s.model === "bike")), people: hist(stops.filter((s) => s.model === "person")) },
  hour: window.__auditHour ?? null, peopleAsDrawn: Boolean(c.drawnPeople), fixes1211: globalThis.__kerbsideFixes1211 !== false, fixes1212: globalThis.__kerbsideFixes1212 !== false, parkWalk: c.parkWalk?.() || null,
  turnBoxes: (() => {
    const t = c.turnBoxes?.(true);
    if (!t) return null;
    const hist = { "0-0.3": 0, "0.3-0.6": 0, "0.6-1.5": 0, "1.5-3": 0, "3+": 0 };
    let unbannedOver = 0;
    for (const b of t.boxes) { if (b.clear) continue; const o = b.over || 0; hist[o < 0.3 ? "0-0.3" : o < 0.6 ? "0.3-0.6" : o < 1.5 ? "0.6-1.5" : o < 3 ? "1.5-3" : "3+"] += 1; if (!b.banned && o > 0.6) unbannedOver += 1; }
    return { done: t.done, stats: t.stats, banned: t.banned.length, overHist: hist, unbannedOver, joins: c.routeNet?.().streets?.joins || null };
  })(), fixes1210: globalThis.__kerbsideFixes1210 !== false,
  examples, fleetBikes, bikesSeenAnywhere: bikesAnywhere.size,
  // (What the last pass set right, and where a city frame's time went: solid.mjs, docs/117.)
  solid: c.solid?.() ?? null,
  frameFps: Math.round(rafN / ((end - t0) / 1000) * 10) / 10, models, keysOf,
  longestStalls: stops.filter((s) => s.model !== "person").sort((a, b) => b.s - a.s).slice(0, 12).map((s) => ({ s: Math.round(s.s), open: Boolean(s.open), ...(stallInfo.get(s.id) || {}) })),
  roadStanders: [...roadStill].sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([id, e]) => ({ id, seconds: Math.round(e.n * DT / 1000), x: e.x, z: e.z, act: e.act })),
  sampleRate: Math.round(samples / ((end - t0) / 1000) * 10) / 10,
};
