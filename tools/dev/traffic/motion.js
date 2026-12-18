// How the city's cars, bicycles and walkers MOVE, frame by frame (2026-12-12, the owner: cars
// "stopping bumper to bumper ... shaking violently and even briefly disappearing"; walkers "gliding
// going backwards and drifting into the road as well as spinning"). audit.js counts where things
// are every 250 ms; this looks at every drawn frame, for what only shows between frames:
//   cars     the room left behind the car ahead in a standing queue; shaking (a car stepped back and
//            forth); cars that vanish and come back; cars put somewhere in one frame (a jump);
//   walkers  steps backwards or sideways to the way they face; moving with no step (a glide);
//            turning one way and back again (a pivot); walking in a roadway off any crossing.
// Run inside tools/dev/kb_page.mjs in City mode:
//   node tools/dev/kb_page.mjs --mode city --timeout 1100 --settle 10 \
//     --eval "(window.__auditSeconds=180, window.__auditHour=17.5)" --js tools/dev/traffic/motion.js
const DURATION_S = Number(window.__auditSeconds || 180), HALF = Number(window.__auditHalf || 150);
const c = window.kerbsideCity(), K = window.kerbside;
const { VEHICLE_DIMS } = await import(new URL("city/vehicles.mjs", document.baseURI).href).catch(() => ({ VEHICLE_DIMS: {} }));
const lenOf = (m) => (m === "bike" ? 1.8 : (VEHICLE_DIMS[m] || [1.85, 1.5, 4.6])[2]);
let centre = null;
if (K.xy) { const [x, y] = K.xy(-122.43614, 37.80074); centre = { x, z: -y }; }
if (window.__auditAt) centre = { x: window.__auditAt[0], z: window.__auditAt[1] };
const me0 = K.avatar?.position;
if (!centre) centre = { x: me0.x, z: me0.z };
else { K.goTo({ x: centre.x + 6, z: centre.z + 6 }, { travel: true }); await kb.sleep(25000); }
if (window.__auditHour != null && c.time?.hold) { c.time.hold(Number(window.__auditHour)); await kb.sleep(20000); }
// (Asked of the region drawn now: the region round you is built again as you go -- another window,
// its own grids -- and the first one's answers are "no" everywhere once it is let go. 2026-12-18.)
const guestNow = () => (typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest);
const roadAt = (x, z) => { const G = guestNow(), api = G?.api; return api?.insideCarriageway ? Boolean(api.insideCarriageway((x - G.ox) / G.sx, z - G.oz, 0)) : false; };
// The mapped crossings, by square.
const crossCells = new Map();
for (const pts of c.district.streets?.crosswalks || []) for (let i = 0; i + 1 < pts.length; i += 1) {
  const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
  for (let ix = Math.floor((Math.min(ax, bx) - 3) / 8); ix <= Math.floor((Math.max(ax, bx) + 3) / 8); ix += 1) for (let iz = Math.floor((Math.min(az, bz) - 3) / 8); iz <= Math.floor((Math.max(az, bz) + 3) / 8); iz += 1) {
    const k = `${ix}:${iz}`; (crossCells.get(k) || crossCells.set(k, []).get(k)).push(ax, az, bx, bz);
  }
}
const segD = (x, z, ax, az, bx, bz) => { const ux = bx - ax, uz = bz - az, L = ux * ux + uz * uz, t = L ? Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / L)) : 0; return Math.hypot(x - ax - ux * t, z - az - uz * t); };
const onCrossing = (x, z, r = 3) => { const l = crossCells.get(`${Math.floor(x / 8)}:${Math.floor(z / 8)}`); if (l) for (let i = 0; i < l.length; i += 4) if (segD(x, z, l[i], l[i + 1], l[i + 2], l[i + 3]) < r) return true; return false; };
const inBox = (o) => Math.abs(o.x - centre.x) <= HALF && Math.abs(o.z - centre.z) <= HALF;
const wrap = (a) => ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
const r1 = (n) => Math.round(n * 10) / 10, r2 = (n) => Math.round(n * 100) / 100;

const cars = new Map(), folk = new Map();
const out = {
  cars: { car_s: 0, queue_pairs: 0, queue_gap_hist: { "under 0.5": 0, "0.5-1.5": 0, "1.5-2.2": 0, "2.2-4": 0, "over 4": 0 }, queue_gap_min: null, parked_room: { overlap: 0, "under 0.2": 0, "0.2-0.5": 0, "over 0.5": 0 }, shake_s: 0, shake_cars: 0, reversals: 0, yaw_flips: 0, vanish_near: 0, jumps: 0, by_reason: {} },
  bikes: { bike_s: 0, shake_s: 0, reversals: 0, off_road_s: 0, vanish_near: 0 },
  people: {}, examples: { astray: [], brush: [], shake: [], queue: [], vanish: [], jump: [], backward: [], glide: [], pivot: [], road: [] },
};
const tierOf = (t) => (t === 0 ? "full" : t === 1 ? "mid" : "low");
const P = (t) => (out.people[t] ||= { person_s: 0, moving_s: 0, backward_s: 0, sideways_s: 0, glide_s: 0, pivots: 0, turned_rad: 0, walked_m: 0, road_off_crossing_s: 0, road_walkers: 0, still_road_s: 0, road_s: 0, road_astray_s: 0, rail_s: 0, astray: {}, by: {} });
const ex = (kind, o) => { if (out.examples[kind].length < 10) out.examples[kind].push(o); };
const queues = new Map();
let frames = 0, last = performance.now();
const t0 = last;
const vanished = new Map();
while (performance.now() - t0 < DURATION_S * 1000) {
  await new Promise((r) => requestAnimationFrame(r));
  const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000); last = now; frames += 1;
  if (dt <= 0) continue;
  const me = K.avatar?.position || centre;
  const V = c.visible();
  const list = [];
  for (const v of V.vehicles) if (Number.isFinite(v.x) && !v.parked && !v.wrecked && inBox(v) && v.model !== "bike") list.push(v);
  const bikes = (c.bikesNow?.() || []).filter((b) => Number.isFinite(b.x) && b.person && !b.lock && inBox(b));
  const seenNow = new Set();
  const track = (v, bike) => {
    seenNow.add(v.id);
    const sp = bike ? v.v || 0 : v.speed || 0;
    let s = cars.get(v.id);
    const back = vanished.get(v.id);
    if (back) {
      vanished.delete(v.id);
      const gone = (now - back.t) / 1000, moved = Math.hypot(v.x - back.x, v.z - back.z);
      if (gone < 4 && back.near < 110) { (bike ? out.bikes : out.cars).vanish_near += 1; ex("vanish", { id: v.id, bike, gone_s: r2(gone), moved_m: r1(moved), from_you_m: Math.round(back.near), reason: back.reason, tier: back.tier }); }
    }
    if (!s) { cars.set(v.id, s = { x: v.x, z: v.z, yaw: v.yaw, dir: 0, flips: [], yawDir: 0, shaking: 0, counted: false }); return; }
    const dx = v.x - s.x, dz = v.z - s.z, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), along = dx * fx + dz * fz, m = Math.hypot(dx, dz);
    const T = bike ? out.bikes : out.cars;
    if (bike) T.bike_s += dt; else T.car_s += dt;
    // A jump: further in a frame than 25 m/s would take it.
    if (!bike && m > 25 * dt + 1.5) { T.jumps += 1; if (Math.hypot(v.x - me.x, v.z - me.z) < 112) T.jumps_close = (T.jumps_close || 0) + 1; ex("jump", { id: v.id, m: r1(m), along: r1(along), from_you_m: Math.round(Math.hypot(v.x - me.x, v.z - me.z)), reason: v.reason, held: r2(v._held || 0), sim: Boolean(v.sim), lost: Boolean(v.lostJump), dt: r2(dt) }); }
    // Shaking: stepped forward and back (or side to side) by more than a centimetre, turn about.
    const dir = Math.abs(along) > 0.012 ? Math.sign(along) : 0;
    if (dir && s.dir && dir !== s.dir && !v.reversing) { s.flips.push(now); (s.along ||= []).push(now); T.reversals += 1; s.alongFlips = (s.alongFlips || 0) + 1; if (along < 0) s.backMost = Math.max(s.backMost || 0, -along); }
    if (dir) s.dir = dir;
    const dyaw = wrap(v.yaw - s.yaw), yd = Math.abs(dyaw) > 0.012 ? Math.sign(dyaw) : 0;
    if (yd && s.yawDir && yd !== s.yawDir) { s.flips.push(now); if (!bike) T.yaw_flips += 1; s.yawFlips = (s.yawFlips || 0) + 1; }
    if (yd) s.yawDir = yd;
    while (s.flips.length && now - s.flips[0] > 1000) s.flips.shift();
    while (s.along?.length && now - s.along[0] > 1000) s.along.shift();
    // (Shaking: stepped back and forth three times and more in a second. A wobble: only its facing.)
    if ((s.along?.length || 0) < 3 && s.flips.length >= 3 && !bike) T.wobble_s = (T.wobble_s || 0) + dt;
    if ((s.along?.length || 0) >= 3) {
      T.shake_s += dt;
      if (!s.counted) { s.counted = true; if (!bike) { T.shake_cars += 1; T.by_reason[v.reason || "-"] = (T.by_reason[v.reason || "-"] || 0) + 1; } ex("shake", { id: v.id, bike, reason: v.reason, speed: r1(sp), from_you_m: Math.round(Math.hypot(v.x - me.x, v.z - me.z)), x: Math.round(v.x), z: Math.round(v.z), held: r2(v._held || 0), tier: v.detail, along_flips: s.alongFlips || 0, yaw_flips: s.yawFlips || 0, back_most_m: r2(s.backMost || 0), sim: Boolean(v.sim), off_sim: v.sim ? r2(Math.hypot(v.x - v.simX, v.z - v.simZ)) : null, half: v.half, cls: v.cls }); }
    }
    if (bike && !roadAt(v.x, v.z) && sp > 0.5 && (v.ends ?? 99) > 12) T.off_road_s += dt;
    s.x = v.x; s.z = v.z; s.yaw = v.yaw; s.reason = v.reason; s.tier = v.detail;
  };
  // The room between a car under way and the parked cars it passes (their sides).
  if (frames % 10 === 0) {
    const parked = V.vehicles.filter((v) => v.parked && v.model !== "bike" && Number.isFinite(v.x) && inBox(v));
    for (const a of list) {
      if (!((a.speed || 0) > 2)) continue;
      const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), wa = (VEHICLE_DIMS[a.model] || [1.85])[0];
      for (const b of parked) {
        const dx = b.x - a.x, dz = b.z - a.z;
        if (Math.abs(dx) > 5 || Math.abs(dz) > 5 || Math.abs(Math.cos(b.yaw - a.yaw)) < 0.9) continue;
        const fwd = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
        if (Math.abs(fwd) > 1.5) continue;
        const room = lat - (wa + (VEHICLE_DIMS[b.model] || [1.85])[0]) / 2, h = out.cars.parked_room;
        h[room < 0 ? "overlap" : room < 0.2 ? "under 0.2" : room < 0.5 ? "0.2-0.5" : "over 0.5"] += 1;
        if (room < 0.2 && out.examples.brush.length < 8) out.examples.brush.push({ room: r2(room), half: a.half, cls: a.cls, id: a.id, parked: b.id, x: Math.round(a.x), z: Math.round(a.z) });
      }
    }
  }
  for (const v of list) track(v, false);
  for (const b of bikes) track(b, true);
  for (const [id, s] of cars) if (!seenNow.has(id)) { vanished.set(id, { t: now, x: s.x, z: s.z, near: Math.hypot(s.x - me.x, s.z - me.z), reason: s.reason, tier: s.tier }); cars.delete(id); }
  if (vanished.size > 500) for (const [id, q] of vanished) if (now - q.t > 5000) vanished.delete(id);
  // Standing queues: each stopped car and the stopped car ahead of it in its lane.
  if (frames % 6 === 0) {
    const live = new Set();
    for (const a of list) {
      if ((a.speed || 0) > 0.25) continue;
      const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
      let best = null, bg = Infinity;
      for (const b of list) {
        if (b === a || (b.speed || 0) > 0.25 || Math.cos(b.yaw - a.yaw) < 0.9) continue;
        const dx = b.x - a.x, dz = b.z - a.z, fwd = dx * fx + dz * fz;
        if (fwd <= 0 || fwd > 16 || Math.abs(dx * fz - dz * fx) > 1.3) continue;
        const gap = fwd - (lenOf(a.model) + lenOf(b.model)) / 2;
        if (gap < bg) { bg = gap; best = b; }
      }
      if (!best) continue;
      const key = `${a.id}>${best.id}`; live.add(key);
      const q = queues.get(key) || { since: now, gap: bg, counted: false, a, b: best };
      q.gap = bg; queues.set(key, q);
      if (!q.counted && now - q.since > 1500) {
        q.counted = true; out.cars.queue_pairs += 1;
        const h = out.cars.queue_gap_hist; h[bg < 0.5 ? "under 0.5" : bg < 1.5 ? "0.5-1.5" : bg < 2.2 ? "1.5-2.2" : bg < 4 ? "2.2-4" : "over 4"] += 1;
        out.cars.queue_gap_min = out.cars.queue_gap_min === null ? r2(bg) : Math.min(out.cars.queue_gap_min, r2(bg));
        if (bg < 1.5) ex("queue", { gap: r2(bg), behind: a.id, reason: a.reason, ahead: best.id, ahead_reason: best.reason, ahead_model: best.model, held: r2(a._held || 0), x: Math.round(a.x), z: Math.round(a.z) });
      }
    }
    for (const k of queues.keys()) if (!live.has(k)) queues.delete(k);
  }
  // The walkers as drawn.
  for (const e of c.drawnPeople?.() || V.people) {
    if (!Number.isFinite(e.x) || e.indoors || e.through || e.ride || e.down || e.fall || e.ghost || e.inCar || !inBox(e)) continue;
    let s = folk.get(e.id);
    if (!s || now - s.t > 700) { folk.set(e.id, { x: e.x, z: e.z, yaw: e.yaw || 0, t: now, yawDir: 0, turned: 0, turnAt: now, roadCounted: false }); continue; }
    // (On a court a player shuffles and backpedals by the game's own rules: counted apart.)
    const span = (now - s.t) / 1000, T = P(/^playing |^waiting to play/.test(e.activity || "") ? "court" : tierOf(e.detail));
    const dx = e.x - s.x, dz = e.z - s.z, m = Math.hypot(dx, dz), sp = m / span;
    T.person_s += span;
    if (sp > 0.25 && sp < 8) {
      T.moving_s += span; T.walked_m += m;
      const cos = (dx * -Math.sin(e.yaw || 0) + dz * -Math.cos(e.yaw || 0)) / m;
      if (cos < -0.3) { T.backward_s += span; const k = `backward|${e.rail ? "rail" : "free"}|${e.activity}`; T.by[k] = r2((T.by[k] || 0) + span); ex("backward", { id: e.id, rail: Boolean(e.rail), tier: e.detail, activity: e.activity, speed: r2(sp), cos: r2(cos), moving: e.moving }); }
      else if (cos < 0.5) T.sideways_s += span;
      if (e.moving === false && !e.gesture) { T.glide_s += span; const k = `glide|${e.rail ? "rail" : "free"}|${e.activity}`; T.by[k] = r2((T.by[k] || 0) + span); ex("glide", { id: e.id, rail: Boolean(e.rail), tier: e.detail, activity: e.activity, speed: r2(sp), walkingOff: Boolean(e.walkingOff), kerbWait: Boolean(e.kerbWait) }); }
      // (On the roadway: on a mapped crossing, on one of their own way's crossings -- a corner with
      // no paint is a lawful crossing too -- or neither: that last is the drift into the road.)
      const road = roadAt(e.x, e.z), ownCross = road && e.walk?.pave?.crossings?.some((cr) => e.walk.d > cr.s0 - 1.2 && e.walk.d < cr.s1 + 1.2);
      if (road) T.road_s += span;
      if (road && !ownCross && !onCrossing(e.x, e.z)) {
        T.road_astray_s += span;
        // (Why: near one of their own crossings' ends, no pavement within reach either side, or neither.)
        const cr = e.walk?.pave?.crossings, nearCross = cr?.some((q) => e.walk.d > q.s0 - 5 && e.walk.d < q.s1 + 5);
        const fx = -Math.sin(e.yaw || 0), fz = -Math.cos(e.yaw || 0);
        let pavement = false; for (let k = 1; k <= 9 && !pavement; k += 1) for (const sg of [1, -1]) if (!roadAt(e.x + fz * -sg * k * 0.3, e.z + fx * sg * k * 0.3)) { pavement = true; break; }
        const kind = !e.walk?.pave ? "no_way" : nearCross ? "crossing_mouth" : !pavement ? "no_pavement" : "avoidable";
        T.astray[kind] = r2((T.astray[kind] || 0) + span);
        if (kind === "avoidable" || kind === "no_way") ex("astray", { id: e.id, rail: Boolean(e.rail), activity: e.activity, x: r1(e.x), z: r1(e.z), d: e.walk ? r1(e.walk.d) : null, cross: cr ? cr.map((q) => [Math.round(q.s0), Math.round(q.s1)]).slice(0, 6) : null });
      }
      if (e.rail) T.rail_s += span;
      if (road && !onCrossing(e.x, e.z)) { T.road_off_crossing_s += span; if (!s.roadCounted) { s.roadCounted = true; T.road_walkers += 1; ex("road", { id: e.id, tier: e.detail, activity: e.activity, x: Math.round(e.x), z: Math.round(e.z) }); } }
    } else if (sp <= 0.25 && roadAt(e.x, e.z)) { T.still_road_s += span; const k = `still_road|${e.rail ? "rail" : "free"}|${e.activity}`; T.by[k] = r2((T.by[k] || 0) + span); }
    // Pivots: turned more than 25 degrees one way, then more than 25 back, within two seconds.
    const dyaw = wrap((e.yaw || 0) - s.yaw);
    T.turned_rad += Math.abs(dyaw);
    const yd = Math.abs(dyaw) > 0.004 ? Math.sign(dyaw) : 0;
    if (yd && yd !== s.yawDir) {
      if (Math.abs(s.turned) > 0.44 && s.lastBig && now - s.lastBig.t < 2000 && s.lastBig.dir !== Math.sign(s.turned)) { T.pivots += 1; const k = `pivot|${e.rail ? "rail" : "free"}|${e.activity}`; T.by[k] = (T.by[k] || 0) + 1; ex("pivot", { id: e.id, rail: Boolean(e.rail), moving: e.moving, speed: r2(e.speed || 0), tier: e.detail, activity: e.activity, rad: r2(s.turned) }); }
      if (Math.abs(s.turned) > 0.44) s.lastBig = { t: now, dir: Math.sign(s.turned) };
      s.turned = 0; s.yawDir = yd;
    }
    s.turned += dyaw;
    s.x = e.x; s.z = e.z; s.yaw = e.yaw || 0; s.t = now;
  }
  if (folk.size > 3000) for (const [id, s] of folk) if (now - s.t > 3000) folk.delete(id);
}
const secs = (performance.now() - t0) / 1000;
for (const T of [out.cars, out.bikes]) for (const k of Object.keys(T)) if (typeof T[k] === "number") T[k] = r1(T[k]);
for (const T of Object.values(out.people)) { T.by = Object.fromEntries(Object.entries(T.by).sort((a, b) => b[1] - a[1]).slice(0, 22)); T.rad_per_m = T.walked_m ? r2(T.turned_rad / T.walked_m) : null; for (const k of Object.keys(T)) if (typeof T[k] === "number") T[k] = r1(T[k]); }
return { seconds: Math.round(secs), fps: r1(frames / secs), centre: { x: Math.round(centre.x), z: Math.round(centre.z) }, hour: window.__auditHour ?? null, ...out, solid: c.solid?.() ?? null, drivers: c.district.drivers?.tally || null, npc: c.npcEngine?.()?.page || null };
