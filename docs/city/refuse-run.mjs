// The rubbish run, seen (the page's half of refuse.mjs): on a street's collection day each
// building's three carts stand out at the kerb from the evening before; in the morning the truck
// comes along the street, stopping at each building with its back level with a gap in the parked
// cars. At each stop its loader gets out of the cab, walks back along the truck, through the gap
// and along the pavement to the carts, and wheels them one at a time out to the back of the truck,
// hooks each on the tipper, which lifts it and turns it over the hopper -- the rubbish falls in,
// the packer blade sweeps it forward -- and sets it down; wheels it back to its place, lid shut,
// and climbs back into the cab; and the truck goes on to the next. Where nobody is near, none of it
// is drawn, and the run's carts are emptied by the schedule (refuse.mjs). Seen emptied here, the
// world is told (``bin_collected``), so what was in the cart has gone with the truck for everyone.
//
// Times: the run is the schedule's -- a stop every so many of the game's minutes -- and each stop's
// work is done at the pace it is done in real seconds (REFUSE.stop_s, cart_s, drive_s). The
// truck's place is a function of the time (the same in every browser), held back here only while
// something stands in its way.
//
// The page makes one (view.mjs) and hands it what it needs: the ground, the kerbs, the doors, the
// parked cars, the time; it draws the trucks and the carts and gives the crowd the loaders.

import { REFUSE, CART_COLOUR, CART_SIZE, cartsOf, cartsOut, localDay, runTimes, runsOf, runsOn } from "./refuse.mjs";
import { cartParts, labelCanvas, BIN_COLOURS, STREAM_LABEL } from "./bin-models.mjs";
import { hash32 } from "./people.mjs";

//: The truck (m): length, width; its rear face, the hook and where the loader stands behind a cart
//: on the tipper (along its length from its middle, + toward the back); the cab door (along, out).
export const TRUCK = { len: 9.6, wide: 2.5, rear: 4.75, hook: 5.08, behind: 5.9, door: -3.35, door_out: 1.85, sill: 1.12, kerb_off: 4.25, kerb_off_clear: 3.7 };
//: How far from the walker a run is drawn (m), and the most trucks at once.
export const RUN_SEEN_M = 230, TRUCKS_MOST = 3;
//: The loader's pace walking and wheeling a cart (m/s), and the tip's parts (s): hooked and lifted,
//: over and shaken, down.
const WALK_MS = 1.45, WHEEL_MS = 1.15, TIP = { up: 1.6, shake: 1.2, down: 1.4 }, CAB_S = 1.6, CART_AHEAD = 0.8;
const MIN = 60_000;

export function refuseRun({ THREE, group, groundAt, kerbAt, places, doorOf, parked, traffic, gameNow, send = null, dims = {} }) {
  const root = new THREE.Group(); root.name = "city-refuse"; group.add(root);
  const std = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.08, ...more });
  const MAT = {
    cab: std(0xeceeee), body: std(0x2e5a3c), trim: std(0xb9bec2, { metalness: 0.4, roughness: 0.4 }), frame: std(0x24272a), tyre: std(0x161616, { roughness: 0.9 }),
    hub: std(0x9aa0a6, { metalness: 0.5, roughness: 0.35 }), glass: std(0x1a2329, { roughness: 0.12, metalness: 0.3 }), dark: new THREE.MeshBasicMaterial({ color: 0x0b0c0d }),
    amber: new THREE.MeshBasicMaterial({ color: 0xffa41a, toneMapped: false }), amberOff: std(0x7a5a20), red: new THREE.MeshBasicMaterial({ color: 0xc8241c }), steel: std(0x6d7378, { metalness: 0.55, roughness: 0.4 }),
    rubbish: std(0x2a2a26, { roughness: 0.95 }), cart: std(0xffffff, { roughness: 0.55 }), cartDark: std(0x1b1c1e, { roughness: 0.7 }),
  };

  // ---- the truck, made of its parts (a rear loader: cab, body, hopper, tipper) -----------------------
  // Local frame: forward is -z, right +x, the ground y 0 (the yaw as the city's: forward (-sin, -cos)).
  function box(w, h, d, x, y, z, m) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; }
  function wheel(x, z, wide, m = MAT.tyre) {
    const g = new THREE.Group();
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, wide, 18), m); t.rotation.z = Math.PI / 2; t.castShadow = true; g.add(t);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, wide + 0.02, 12), MAT.hub); h.rotation.z = Math.PI / 2; g.add(h);
    g.position.set(x, 0.52, z); return g;
  }
  function truckModel() {
    const g = new THREE.Group(); g.name = "refuse-truck";
    const T = TRUCK;
    // Cab: the low-entry cab of a city truck, its glass, its lamps.
    g.add(box(2.5, 2.35, 2.25, 0, 1.75, -3.65, MAT.cab));
    g.add(box(2.36, 0.95, 0.04, 0, 2.3, -4.79, MAT.glass));                          // windscreen
    for (const s of [-1, 1]) g.add(box(0.04, 0.8, 1.1, s * 1.255, 2.28, -3.55, MAT.glass));   // side windows
    g.add(box(2.55, 0.32, 0.25, 0, 0.62, -4.86, MAT.frame));                          // bumper
    for (const s of [-1, 1]) { g.add(box(0.32, 0.16, 0.05, s * 0.95, 1.05, -4.8, MAT.trim)); g.add(box(0.06, 0.06, 0.5, s * 1.38, 2.55, -4.3, MAT.frame)); g.add(box(0.06, 0.42, 0.22, s * 1.42, 2.3, -4.55, MAT.frame)); }
    const beacons = [box(0.26, 0.14, 0.18, -0.6, 2.98, -3.2, MAT.amberOff), box(0.26, 0.14, 0.18, 0.6, 2.98, -3.2, MAT.amberOff)];
    g.add(...beacons);
    // The frame under it all, the body, its ribs.
    g.add(box(1.0, 0.3, 8.9, 0, 0.72, 0.1, MAT.frame));
    g.add(box(2.5, 2.5, 5.05, 0, 2.2, 0.05, MAT.body));
    for (let k = 0; k < 6; k += 1) for (const s of [-1, 1]) g.add(box(0.05, 2.45, 0.09, s * 1.272, 2.2, -2.2 + k * 0.92, MAT.body));
    g.add(box(2.52, 0.12, 5.05, 0, 0.98, 0.05, MAT.trim));                              // rub rail
    // The hopper at the back: the tailgate's hood over the mouth, the sill, the mouth's cheeks.
    g.add(box(2.5, 1.35, 2.0, 0, 2.72, 3.55, MAT.body));
    g.add(box(2.5, 0.5, 2.15, 0, 0.98, 3.65, MAT.frame));                               // the hopper's floor and sill
    for (const s of [-1, 1]) g.add(box(0.3, 0.85, 1.95, s * 1.1, 1.62, 3.68, MAT.body));
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.85), MAT.dark); mouth.position.set(0, 1.62, 3.1); g.add(mouth);
    const mouthFloor = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.5), MAT.dark); mouthFloor.position.set(0, 1.24, 3.85); mouthFloor.rotation.x = -Math.PI / 2; g.add(mouthFloor);
    g.add(box(2.5, 0.14, 0.2, 0, 1.24, 4.66, MAT.steel));                               // the lip the carts tip over
    // The packer blade, hung from the hood: swung back and down through the mouth after each tip.
    const blade = new THREE.Group(); blade.position.set(0, 2.08, 3.25);
    blade.add(box(1.8, 0.75, 0.06, 0, -0.38, 0, MAT.steel)); g.add(blade);
    // The tipper's arms on the sill, the steps and the grab bars at the back corners.
    for (const s of [-1, 1]) {
      g.add(box(0.12, 0.42, 0.14, s * 0.32, 0.96, 4.82, MAT.steel));
      g.add(box(0.46, 0.06, 0.3, s * 0.98, 0.48, 4.82, MAT.steel));
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), MAT.steel); bar.position.set(s * 1.2, 1.9, 4.72); g.add(bar);
      g.add(box(0.22, 0.14, 0.05, s * 1.05, 1.2, 4.77, MAT.red));
    }
    // Wheels: the steering axle and the tandem behind.
    for (const s of [-1, 1]) { g.add(wheel(s * 1.06, -3.65, 0.34)); g.add(wheel(s * 0.98, 1.45, 0.58)); g.add(wheel(s * 0.98, 2.78, 0.58)); }
    // The loader's door (the kerb side, the right): hinged at its front edge.
    const door = new THREE.Group(); door.position.set(1.262, 0, -4.4);
    const leaf = box(0.06, 1.95, 1.05, 0, 1.75, 0.525, MAT.cab); door.add(leaf); door.add(box(0.07, 0.72, 0.8, 0, 2.3, 0.5, MAT.glass));
    g.add(door);
    g.traverse((o) => { if (o.isMesh) o.userData.sharedModel = false; });
    return { g, beacons, blade, door };
  }

  // ---- the carts: one instanced draw a part, coloured a cart ------------------------------------------
  const CART_MOST = 360;
  // The carts as they look (bin-models.mjs): a tapered moulded body with its rim, a lid with its
  // lip and hinge, the handle, the lift bar and the axle, two tyred wheels, the stream's label.
  const cartGeo = cartParts(THREE);
  const mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; root.add(m); return m; };
  const CI = { body: mk(cartGeo.body, MAT.cart, CART_MOST), lid: mk(cartGeo.lid, MAT.cart, CART_MOST), handle: mk(cartGeo.frame, MAT.cartDark, CART_MOST),
    wheel: mk(cartGeo.wheel, std(BIN_COLOURS.tyre, { roughness: 0.85 }), CART_MOST * 2) };
  for (const [k, m] of Object.entries(CI)) { m.name = `refuse-cart-${k}`; m.userData.surface = "furniture:wheeled_bin"; }
  //: The labels, one instanced plane a stream (each its own printed picture).
  const LABEL = {}, labelN = {};
  for (const stream of Object.keys(STREAM_LABEL)) {
    const canvas = labelCanvas(stream);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      map: canvas && THREE.CanvasTexture ? new THREE.CanvasTexture(canvas) : null, opacity: canvas ? 1 : 0 });
    if (mat.map && THREE.SRGBColorSpace) mat.map.colorSpace = THREE.SRGBColorSpace;
    LABEL[stream] = mk(cartGeo.label, mat, CART_MOST);
    LABEL[stream].castShadow = false;
    LABEL[stream].name = `refuse-cart-label-${stream}`;
  }
  const streamOfColour = new Map(Object.entries(CART_COLOUR).map(([k, v]) => [v, k]));
  const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  const AX = new THREE.Vector3(1, 0, 0);

  // ---- where things are ---------------------------------------------------------------------------
  //: A building's carts at its kerb: the kerb point in front of its door, the carts a step back from
  //: the kerb face side by side along it ({x, z, yaw, stream, gal, k}), and the kerb ({x, z, nx, nz,
  //: ax, az}: n into the pavement). Cached by place.
  const kerbCache = new Map();
  function kerbOf(pl) {
    if (kerbCache.has(pl.id)) return kerbCache.get(pl.id);
    const D = doorOf(pl) || pl.front || null;
    let out = null;
    if (D) {
      const ox = D.x - (D.nx || 0) * 1.2, oz = D.z - (D.nz || 0) * 1.2;
      const k = kerbAt(ox, oz, -(D.nx || 0), -(D.nz || 0), 14) || kerbAt(ox, oz, null, null, 14);
      if (k && Math.hypot(k.x - ox, k.z - oz) < 14) {
        // (n into the pavement: from the road toward the door.)
        let nx = k.nx, nz = k.nz;
        if ((ox - k.x) * nx + (oz - k.z) * nz < 0) { nx = -nx; nz = -nz; }
        const ax = -nz, az = nx;
        const carts = cartsOf(pl).map((c, i, all) => {
          const s = (i - (all.length - 1) / 2) * 0.78, at = { x: k.x + nx * 0.62 + ax * s, z: k.z + nz * 0.62 + az * s };
          // Handles to the building, the front to the street.
          return { ...c, k: i, x: at.x, z: at.z, yaw: Math.atan2(nx, nz) };
        });
        out = { place: pl, k: { x: k.x, z: k.z, nx, nz, ax, az }, carts };
      }
    }
    if (kerbCache.size > 3000) kerbCache.delete(kerbCache.keys().next().value);
    kerbCache.set(pl.id, out);
    return out;
  }
  const byId = new Map();
  const placeOf = (id) => { if (!byId.size) for (const p of places()) byId.set(p.id, p); return byId.get(id); };

  //: Along the kerb from ``a`` (m, + the way the truck goes): the gap in the parked cars nearest
  //: ``at`` wide enough to wheel a cart through.
  function gapNear(K, along0, cars) {
    const fx = K.nz, fz = -K.nx;   // the way the truck goes: the kerb at its right
    const blocks = [];
    for (const c of cars) {
      const dx = c.x - K.x, dz = c.z - K.z, off = -(dx * K.nx + dz * K.nz);   // out into the road from the kerb
      if (off < -0.5 || off > 3.4) continue;
      const a = dx * fx + dz * fz;
      if (Math.abs(a - along0) > 18) continue;
      const len = (dims[c.model] || [1.8, 1.5, 4.6])[2];
      blocks.push([a - len / 2 - 0.55, a + len / 2 + 0.55]);
    }
    for (let k = 0; k < 50; k += 1) {
      const a = along0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
      if (!blocks.some(([lo, hi]) => a > lo && a < hi)) return { along: a, cars: blocks.length };
    }
    return { along: along0, cars: blocks.length };
  }
  //: A point ``along`` the kerb (+ the truck's way) and ``off`` out from it into the road.
  const onKerb = (K, along, off) => ({ x: K.x + K.nz * along - K.nx * off, z: K.z - K.nx * along - K.nz * off });

  // ---- the runs on now ------------------------------------------------------------------------------
  const trucks = new Map();   // run key -> truck
  //: The runs going now near ``at``: those today, between their start and a little after their end,
  //: with a member within RUN_SEEN_M.
  function runsNow(at, gms) {
    const L = localDay(gms), out = [];
    for (const r of runsOf(places()).list) {
      if (!runsOn(r, L.weekday)) continue;
      const T = runTimes(r);
      if (L.minute < T.start - 2 || L.minute > T.end + 4) continue;
      let near = false;
      for (const id of r.members) { const p = placeOf(id); if (p && Math.abs(p.x - at.x) < RUN_SEEN_M && Math.abs(p.z - at.z) < RUN_SEEN_M) { near = true; break; } }
      if (near) out.push({ r, start: L.start + T.start * MIN });
    }
    return out;
  }
  //: The run's stops in the order the truck takes them (the kerb at its right), each with its
  //: building's carts and kerb; the way it drives (points in the lane by each stop, and before and
  //: after). Null where the kerbs are not known.
  function layRun(r) {
    const stops = r.members.map((id) => placeOf(id)).filter(Boolean).map(kerbOf).filter(Boolean);
    if (!stops.length) return null;
    const K0 = stops[0].k, fx = K0.nz, fz = -K0.nx;
    for (const s of stops) s.a = (s.k.x - K0.x) * fx + (s.k.z - K0.z) * fz;
    stops.sort((a, b) => a.a - b.a);
    return { key: r.key, stops, fx, fz };
  }
  //: Each stop's work worked out when the truck comes to it: the gap it stops by, where it stands,
  //: the loader's way there and back for each cart, and when each part of it is (s from stopping).
  function planStop(run, i, cars) {
    const s = run.stops[i], K = s.k;
    const along0 = s.carts.reduce((n, c) => n + ((c.x - K.x) * K.nz + (c.z - K.z) * -K.nx), 0) / Math.max(1, s.carts.length);
    const gap = gapNear(K, along0, cars);
    const off = gap.cars ? TRUCK.kerb_off : TRUCK.kerb_off_clear;
    // The truck's back a little past the gap; its middle half its length on.
    const rearAlong = gap.along + 1.1, mid = onKerb(K, rearAlong + TRUCK.len / 2 - (TRUCK.len / 2 - TRUCK.rear), off);
    const yaw = Math.atan2(-run.fx, -run.fz);
    const at = (along, o) => onKerb(K, along, o);
    const hook = at(rearAlong - (TRUCK.hook - TRUCK.rear), off), behind = at(rearAlong - (TRUCK.behind - TRUCK.rear), off);
    const doorP = at(rearAlong + TRUCK.rear - TRUCK.door, off - TRUCK.door_out);
    const sideWalk = off - TRUCK.wide / 2 - 0.42;   // between the truck and the parked cars
    const gapLane = at(gap.along, sideWalk), gapKerb = at(gap.along, -0.55);
    const steps = [];
    let t = 0;
    const walk = (pts, speed, extra) => { let d = 0; for (let k = 1; k < pts.length; k += 1) d += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z); const dur = d / speed; steps.push({ t0: t, t1: t + dur, pts, d, ...extra }); t += dur; };
    steps.push({ t0: 0, t1: CAB_S, kind: "out", at: doorP }); t = CAB_S;
    let here = doorP;
    // (Wheeling, the cart goes CART_AHEAD in front of them: they stand that far behind where it is to be.)
    const unit = (a, b, or) => { const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); return d > 0.2 ? { x: dx / d, z: dz / d } : or; };
    const toRoad = { x: -K.nx, z: -K.nz }, fwd = { x: run.fx, z: run.fz };
    const approach = at(rearAlong - 2.6, off);
    for (const c of s.carts) {
      const cartKerb = { x: c.x, z: c.z }, out0 = unit(cartKerb, gapKerb, toRoad);
      const start = { x: c.x - out0.x * CART_AHEAD, z: c.z - out0.z * CART_AHEAD };
      walk([here, at(rearAlong + 0.3, sideWalk), gapLane, gapKerb, start], WALK_MS, { kind: "walk" });
      // Wheeled out: through the gap, back along behind the truck and up to its tipper, the cart
      // ahead of them all the way (so it comes to the hook square to the truck).
      walk([start, gapKerb, gapLane, approach, behind], WHEEL_MS, { kind: "wheel", cart: c.k, there: true });
      steps.push({ t0: t, t1: t + TIP.up + TIP.shake + TIP.down, kind: "tip", cart: c.k, at: behind, hook }); t += TIP.up + TIP.shake + TIP.down;
      // Turned round with it, and back to its place the way it came.
      steps.push({ t0: t, t1: t + 1.1, kind: "turn", cart: c.k, at: behind, from: Math.atan2(-fwd.x, -fwd.z), to: Math.atan2(fwd.x, fwd.z) }); t += 1.1;
      const in0 = unit(gapKerb, cartKerb, { x: K.nx, z: K.nz }), end = { x: c.x - in0.x * CART_AHEAD, z: c.z - in0.z * CART_AHEAD };
      walk([behind, approach, gapLane, gapKerb, end], WHEEL_MS, { kind: "wheel", cart: c.k, there: false });
      here = end;
    }
    walk([here, gapKerb, gapLane, at(rearAlong + 0.3, sideWalk), doorP], WALK_MS, { kind: "walk" });
    steps.push({ t0: t, t1: t + CAB_S, kind: "in", at: doorP }); t += CAB_S;
    return { i, place: s.place, mid, yaw, off, rearAlong, steps, work_s: t, carts: s.carts, k: K };
  }
  //: Where the truck stands at stop ``i`` (for the drive to it, before it is planned): level with
  //: its carts, in the lane.
  function standAt(run, i) {
    const s = run.stops[Math.max(0, Math.min(run.stops.length - 1, i))], K = s.k;
    const along0 = s.carts.reduce((n, c) => n + ((c.x - K.x) * K.nz + (c.z - K.z) * -K.nx), 0) / Math.max(1, s.carts.length);
    return onKerb(K, along0 + 1.1 + TRUCK.rear, TRUCK.kerb_off);
  }

  // ---- each frame ----------------------------------------------------------------------------------
  const stopReal = () => REFUSE.stop_s + REFUSE.cart_s * 3 + REFUSE.drive_s;   // s a stop, by the schedule
  const people = [];
  let lastLay = 0, cartsNow = [];
  //: ``at`` the walker (or the car); ``dt`` s.
  function step(at, dt) {
    if (!at) return;
    const gms = gameNow(), realNow = performance.now();
    const cars = (parked?.() || []);
    // The runs going now: a truck each (the nearest few).
    const want = runsNow(at, gms).slice(0, TRUCKS_MOST);
    const keep = new Set(want.map((w) => w.r.key));
    for (const [key, tr] of trucks) if (!keep.has(key) && !tr.forced) { tr.model.g.removeFromParent(); trucks.delete(key); }
    for (const w of want) {
      let tr = trucks.get(w.r.key);
      if (!tr) {
        const run = layRun(w.r);
        if (!run) continue;
        const model = truckModel(); root.add(model.g);
        tr = { id: `refuse:${w.r.key}`, run, model, start: w.start, lag: 0, plans: new Map(), emptied: new Set(), x: 0, z: 0, yaw: 0, moving: false, speed: 0, model_kind: "refuse_truck",
          loader: { id: `loader:${hash32(w.r.key) % 99991}`, visible: false, x: 0, z: 0, yaw: 0, moving: false, speed: 0, move: null, moveWalks: false, activity: "on the rubbish round", role: "refuse_worker", through: true,
            person: { id: `loader:${hash32(w.r.key, "p") % 99991}`, name: "Refuse loader", role: "refuse_worker", age: 24 + (hash32(w.r.key, "age") % 30), pace: 1.4 } } };
        trucks.set(w.r.key, tr);
      }
    }
    // (Every truck on the street driven, the one a check started too -- its run need not be on now.)
    for (const tr of trucks.values()) driveTruck(tr, gms, cars, dt, realNow);
    // The carts out at the kerb near you (relaid a few times a second; the ones in the loader's
    // hands every frame).
    if (realNow - lastLay > 700) { lastLay = realNow; cartsNow = cartsNear(at, gms); }
    drawCarts();
    people.length = 0;
    for (const tr of trucks.values()) if (tr.loader.visible) people.push(tr.loader);
  }
  function cartsNear(at, gms) {
    const out = [], L = localDay(gms), all = places(), forcedIds = new Set();
    for (const tr of trucks.values()) if (tr.forced) for (const s of tr.run.stops) forcedIds.add(s.place.id);
    for (const pl of all) {
      if (Math.abs(pl.x - at.x) > 90 || Math.abs(pl.z - at.z) > 90) continue;
      if (!forcedIds.has(pl.id) && !cartsOut(all, pl.id, gms, undefined, L)) continue;
      const K = kerbOf(pl);
      if (!K) continue;
      for (const c of K.carts) out.push({ pl, c, x: c.x, z: c.z, yaw: c.yaw });
      if (out.length > CART_MOST - 3) break;
    }
    return out;
  }
  //: The truck where its run has it now: driving to a stop (eased in and out), or stood at one
  //: with its loader at work; then off along the street.
  function driveTruck(tr, gms, cars, dt, realNow) {
    const run = tr.run, n = run.stops.length, per = stopReal();
    // Real seconds since the run began (the game's minutes back to real ones), less any hold-up.
    // (Never before it began: a truck is put on the street a little ahead of its run, waiting at the
    // first stop's approach until then -- 2026-12-03, a negative time asked for stop -1.)
    let e = Math.max(0, (gms - tr.start) / 1000 / REFUSE.game_per_real - tr.lag);
    const i = Math.floor(e / per), u = e - i * per;
    const yaw = Math.atan2(-run.fx, -run.fz);
    let x, z, moving = false, speed = 0;
    if (i >= n) {
      // Done: off along the street (the last stop's work runs into this time).
      const last = tr.plans.get(n - 1) || planStop(run, n - 1, cars);
      tr.plans.set(n - 1, last);
      const off = (i - n) * per + u - Math.max(0, last.work_s - (per - REFUSE.drive_s));
      const d = Math.max(0, off) * 6;
      x = last.mid.x + run.fx * d; z = last.mid.z + run.fz * d; moving = off > 0; speed = moving ? 6 : 0;
      loaderAt(tr, last, off < 0 ? per - REFUSE.drive_s + off : 1e9);
      if (d > 140) tr.model.g.visible = false;
    } else if (u < REFUSE.drive_s) {
      // Driving to stop i: from the last stop (or from back along the street) to this one.
      const from = i > 0 ? (tr.plans.get(i - 1)?.mid || standAt(run, i - 1)) : { x: standAt(run, 0).x - run.fx * 40, z: standAt(run, 0).z - run.fz * 40 };
      let plan = tr.plans.get(i);
      if (!plan) { plan = planStop(run, i, cars); tr.plans.set(i, plan); if (tr.plans.size > 4) tr.plans.delete(tr.plans.keys().next().value); }
      const f = u / REFUSE.drive_s, ease = f * f * (3 - 2 * f);
      x = from.x + (plan.mid.x - from.x) * ease; z = from.z + (plan.mid.z - from.z) * ease;
      const dist = Math.hypot(plan.mid.x - from.x, plan.mid.z - from.z);
      speed = (dist * 6 * f * (1 - f)) / REFUSE.drive_s; moving = speed > 0.15;
      // Something in its way in the lane ahead: it waits (here only) until it has gone.
      if (moving && blocked(tr, x, z, yaw)) { tr.lag += dt; }
      // (The last stop's loader is back in the cab.)
      const prev = tr.plans.get(i - 1);
      loaderAt(tr, prev || plan, prev ? 1e9 : -1);
    } else {
      const plan = tr.plans.get(i) || planStop(run, i, cars);
      tr.plans.set(i, plan);
      x = plan.mid.x; z = plan.mid.z;
      // The work at the stop, fitted to the stop's time: done at its own pace when it fits, hurried
      // (to no more than half again as fast) when it does not.
      const budget = per - REFUSE.drive_s, k = Math.max(1, plan.work_s / budget), w = (u - REFUSE.drive_s) * Math.min(1.5, k);
      loaderAt(tr, plan, w);
      // Emptied: the world told once for each cart seen tipped.
      for (const st of plan.steps) if (st.kind === "tip" && w > st.t0 + TIP.up && !tr.emptied.has(`${i}:${st.cart}`)) {
        tr.emptied.add(`${i}:${st.cart}`);
        if (st.cart === plan.carts.length - 1 && send) send("bin_collected", { place: plan.place.id }).catch?.(() => {});
      }
    }
    Object.assign(tr, { x, z, yaw, moving, speed });
    const g = tr.model.g;
    g.position.set(x, groundAt(x, z), z); g.rotation.y = yaw;
    // The beacons going while it works the street.
    const on = Math.floor(realNow / 400) % 2;
    tr.model.beacons[0].material = on ? MAT.amber : MAT.amberOff; tr.model.beacons[1].material = on ? MAT.amberOff : MAT.amber;
  }
  function blocked(tr, x, z, yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (const o of traffic?.() || []) {
      if (o === tr || o.id === tr.id) continue;
      const dx = o.x - x, dz = o.z - z;
      if (Math.abs(dx) > 16 || Math.abs(dz) > 16) continue;
      const fwd = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
      if (fwd > TRUCK.len / 2 && fwd < TRUCK.len / 2 + 5 && lat < 1.8) return true;
    }
    return false;
  }
  //: The loader ``w`` seconds into stop ``plan``'s work (-1: in the cab; past the end: in the cab).
  //: Their place, their move; the cart they have, the cab door and the tipper as it is.
  function loaderAt(tr, plan, w) {
    const L = tr.loader, model = tr.model;
    L.visible = false; L.moving = false; L.speed = 0; L.move = null; L.moveWalks = false;
    model.door.rotation.y = 0; model.blade.rotation.x = 0;
    tr.held = null;
    if (!plan || w < 0 || w >= plan.work_s) return;
    const st = plan.steps.find((s) => w >= s.t0 && w < s.t1) || plan.steps[plan.steps.length - 1];
    const f = Math.max(0, Math.min(1, (w - st.t0) / Math.max(1e-3, st.t1 - st.t0)));
    L.visible = true;
    if (st.kind === "out" || st.kind === "in") {
      // The door swung open; the loader stepping down from the cab (or up into it).
      const open = st.kind === "out" ? Math.min(1, f * 2.5) : Math.min(1, (1 - f) * 2.5);
      model.door.rotation.y = 1.15 * open;
      L.visible = st.kind === "out" ? f > 0.35 : f < 0.65;
      L.x = st.at.x; L.z = st.at.z; L.yaw = plan.yaw - Math.PI / 2; L.activity = st.kind === "out" ? "getting out of the truck" : "climbing back into the truck";
      return;
    }
    if (st.kind === "tip") {
      L.x = st.at.x; L.z = st.at.z; L.yaw = plan.yaw; L.move = "Interact"; L.moveKey = `${tr.id}:${plan.i}:${st.cart}:tip`;
      L.activity = "emptying a cart into the truck";
      const tt = w - st.t0;
      tr.held = { cart: st.cart, plan, tip: tt };
      // The packer blade sweeps the load in once the cart is down.
      const after = tt - TIP.up - TIP.shake;
      model.blade.rotation.x = after > 0 ? -Math.sin(Math.min(1, after / TIP.down) * Math.PI) * 1.1 : 0;
      return;
    }
    if (st.kind === "turn") {
      // Round with the cart, it swinging round in front of them.
      let dy = st.to - st.from; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const yaw = st.from + dy * (f * f * (3 - 2 * f));
      L.x = st.at.x; L.z = st.at.z; L.yaw = yaw; L.move = "StretcherCarry"; L.moveKey = `${tr.id}:wheel`; L.moveWalks = true; L.moving = true; L.speed = 0.5; L.activity = "wheeling the cart back";
      tr.held = { cart: st.cart, plan, wheel: { x: st.at.x - Math.sin(yaw) * CART_AHEAD, z: st.at.z - Math.cos(yaw) * CART_AHEAD, yaw } };
      return;
    }
    // Walking or wheeling along the way.
    const pos = along(st.pts, f * st.d);
    L.x = pos.x; L.z = pos.z; L.yaw = pos.yaw; L.moving = true; L.speed = st.kind === "wheel" ? WHEEL_MS : WALK_MS;
    if (st.kind === "wheel") {
      L.move = "StretcherCarry"; L.moveKey = `${tr.id}:wheel`; L.moveWalks = true; L.activity = st.there ? "wheeling a cart to the truck" : "wheeling the cart back";
      // The cart tipped back on its wheels, ahead of them.
      tr.held = { cart: st.cart, plan, wheel: { x: pos.x - Math.sin(pos.yaw) * CART_AHEAD, z: pos.z - Math.cos(pos.yaw) * CART_AHEAD, yaw: pos.yaw } };
    } else L.activity = "on the rubbish round";
  }
  //: The point ``d`` m along ``pts``, and the way it is going there.
  function along(pts, d) {
    for (let k = 1; k < pts.length; k += 1) {
      const a = pts[k - 1], b = pts[k], L = Math.hypot(b.x - a.x, b.z - a.z);
      if (d <= L || k === pts.length - 1) { const f = L > 1e-6 ? Math.min(1, d / L) : 1; return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, yaw: L > 1e-6 ? Math.atan2(-(b.x - a.x), -(b.z - a.z)) : 0 }; }
      d -= L;
    }
    return { x: pts[0].x, z: pts[0].z, yaw: 0 };
  }

  // ---- the carts drawn --------------------------------------------------------------------------------
  //: One cart's parts at transform ``M`` (its bottom middle; the cart's front -z), its lid open
  //: ``lid`` rad.
  function putCart(n, Mc, gal, colour, lid) {
    const sz = CART_SIZE[gal] || CART_SIZE[64];
    M2.copy(Mc).multiply(M.compose(V.set(0, 0, 0), Q.identity(), S.set(sz.w, sz.h, sz.d)));
    CI.body.setMatrixAt(n, M2); CI.body.setColorAt(n, C.setHex(colour));
    E.set(lid, 0, 0); Q.setFromEuler(E);
    // (Hinged at the back of the rim, which is CART_RINGS' top: 0.945 of the height.)
    M2.copy(Mc).multiply(M.compose(V.set(0, sz.h * 0.945, sz.d * 0.5), Q, S.set(sz.w, 1, sz.d)));
    CI.lid.setMatrixAt(n, M2); CI.lid.setColorAt(n, C.setHex(colour));
    // The frame (handle, hinge, axle, lift bar) and the label move with the body.
    M2.copy(Mc).multiply(M.compose(V.set(0, 0, 0), Q.identity(), S.set(sz.w, sz.h, sz.d)));
    CI.handle.setMatrixAt(n, M2);
    const stream = streamOfColour.get(colour);
    if (stream && LABEL[stream]) { LABEL[stream].setMatrixAt(labelN[stream], M2); labelN[stream] += 1; }
    for (const s of [-1, 1]) { M2.copy(Mc).multiply(M.compose(V.set(s * (sz.w * 0.46), 0.105, sz.d * 0.42), Q.identity(), S.set(1, 1, 1))); CI.wheel.setMatrixAt(n * 2 + (s > 0 ? 1 : 0), M2); }
  }
  const falling = [];   // rubbish falling from a tipped cart: {mesh, t0, x, y, z, vx, vy, vz}
  function drawCarts() {
    let n = 0;
    for (const k of Object.keys(LABEL)) labelN[k] = 0;
    const held = new Map();
    for (const tr of trucks.values()) if (tr.held) held.set(`${tr.held.plan.place.id}:${tr.held.cart}`, tr.held);
    const drawn = new Set();
    // The ones in hand, or on the tipper.
    for (const tr of trucks.values()) {
      const h = tr.held;
      if (!h) continue;
      const c = h.plan.carts[h.cart], colour = CART_COLOUR[c.stream];
      drawn.add(`${h.plan.place.id}:${h.cart}`);
      if (h.wheel) {
        // Tipped back toward the loader on its wheels (about 35 degrees), the handle in their hands:
        // turned about its axle, which stays on the ground.
        const sz = CART_SIZE[c.gal] || CART_SIZE[64], back = sz.d * 0.42;
        const ax = h.wheel.x + Math.sin(h.wheel.yaw) * back, az = h.wheel.z + Math.cos(h.wheel.yaw) * back;
        E.set(0, h.wheel.yaw, 0, "YXZ"); Q.setFromEuler(E);
        M.compose(V.set(ax, groundAt(ax, az) + 0.105, az), Q, S.set(1, 1, 1));
        M.multiply(M2.makeRotationAxis(AX, 0.6)).multiply(M2.makeTranslation(0, -0.105, -back));
        putCart(n++, M, c.gal, colour, 0);
      } else if (h.tip !== undefined) {
        const t = h.tip, up = Math.min(1, t / TIP.up), down = Math.max(0, (t - TIP.up - TIP.shake) / TIP.down);
        const turn = (up - down) * 2.35 + (t > TIP.up && t < TIP.up + TIP.shake ? Math.sin((t - TIP.up) * 22) * 0.05 : 0);
        // Turned over the lip about the truck's crosswise axis: the cart's front (toward the truck)
        // is hooked at the sill; it goes up and over.
        const yaw = h.plan.yaw, hk = h.plan.steps.find((s) => s.kind === "tip" && s.cart === h.cart)?.hook || { x: tr.x, z: tr.z };
        const gy = groundAt(hk.x, hk.z), sz = CART_SIZE[c.gal] || CART_SIZE[64];
        // Its front to the truck (its yaw the truck's); hooked at the front's middle height, the
        // hook lifted to the sill and the cart turned up and over it.
        E.set(0, yaw, 0, "YXZ"); Q.setFromEuler(E);
        const pivotY = gy + sz.h * 0.55 + (TRUCK.sill + 0.18 - sz.h * 0.55) * (up - down);
        M.compose(V.set(hk.x, pivotY, hk.z), Q, S.set(1, 1, 1));
        M.multiply(M2.makeRotationAxis(AX, -turn));
        M.multiply(M2.makeTranslation(0, -sz.h * 0.55, sz.d * 0.5));
        // (The lid falls open as it turns over.)
        putCart(n++, M, c.gal, colour, Math.min(1.9, turn * 1.1));
        // The rubbish out of it, at the top of the turn.
        if (t > TIP.up * 0.85 && t < TIP.up + 0.25 && !h.poured) { h.poured = true; pour(hk, gy, yaw); }
      }
    }
    for (const q of cartsNow) {
      if (n >= CART_MOST) break;
      if (drawn.has(`${q.pl.id}:${q.c.k}`)) continue;
      E.set(0, q.yaw, 0, "YXZ"); Q.setFromEuler(E);
      M.compose(V.set(q.x, groundAt(q.x, q.z), q.z), Q, S.set(1, 1, 1));
      putCart(n++, M, q.c.gal, CART_COLOUR[q.c.stream], 0);
    }
    for (const m of [CI.body, CI.lid, CI.handle]) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    CI.wheel.count = n * 2; CI.wheel.instanceMatrix.needsUpdate = true;
    for (const [k, m] of Object.entries(LABEL)) { m.count = labelN[k]; m.instanceMatrix.needsUpdate = true; }
    void held;
    // The rubbish falling into the hopper.
    const now = performance.now();
    for (let k = falling.length - 1; k >= 0; k -= 1) {
      const p = falling[k], s = (now - p.t0) / 1000;
      if (s > 0.9) { p.mesh.visible = false; falling.splice(k, 1); pool.push(p.mesh); continue; }
      p.mesh.position.set(p.x + p.vx * s, p.y + p.vy * s - 4.9 * s * s, p.z + p.vz * s);
      p.mesh.rotation.set(s * 5, s * 3, 0);
    }
  }
  const pool = [];
  const bagGeo = new THREE.IcosahedronGeometry(0.14, 0);
  function pour(hk, gy, yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (let k = 0; k < 7; k += 1) {
      const mesh = pool.pop() || (() => { const m = new THREE.Mesh(bagGeo, MAT.rubbish); m.castShadow = true; root.add(m); return m; })();
      mesh.visible = true;
      const r = (hash32(hk.x, hk.z, k) % 1000) / 1000;
      mesh.scale.setScalar(0.6 + r * 0.9);
      // From the cart's mouth, over the lip, forward into the hopper.
      falling.push({ mesh, t0: performance.now() + k * 40, x: hk.x + fx * 0.2 + (r - 0.5) * 0.4, y: gy + 2.0, z: hk.z + fz * 0.2 + (r - 0.5) * 0.3, vx: fx * (1.4 + r), vy: 0.6, vz: fz * (1.4 + r) });
    }
  }

  return {
    step,
    //: The loaders on foot, for the crowd (in their hi-vis: wardrobe.mjs DUTY.refuse_worker).
    people: () => people,
    //: The trucks on the street now, for the traffic to see (and go round).
    vehicles: () => [...trucks.values()].filter((t) => t.model.g.visible).map((t) => ({ id: t.id, x: t.x, z: t.z, yaw: t.yaw, speed: t.speed, moving: t.moving, model: "refuse_truck", length: TRUCK.len, width: TRUCK.wide })),
    //: The carts drawn now, for throwing things into ({place, stream, x, z, out}).
    cartsNear: (x, z, r = 2.5) => cartsNow.filter((q) => Math.hypot(q.x - x, q.z - z) < r).map((q) => ({ place: q.pl.id, stream: q.c.stream, x: q.x, z: q.z, out: true })),
    materials: Object.values(MAT),
    report: () => ({ trucks: [...trucks.values()].map((t) => ({ key: t.run.key, at: [Math.round(t.x), Math.round(t.z)], x: t.x, z: t.z, y: groundAt(t.x, t.z), yaw: t.yaw, visible: t.model.g.visible, loaderAt: t.loader.visible ? [+t.loader.x.toFixed(2), +t.loader.z.toFixed(2)] : null, move: t.loader.move, moving: t.moving, loader: t.loader.visible ? t.loader.activity : null, held: t.held ? (t.held.wheel ? "wheel" : "tip") : null, emptied: t.emptied.size, stops: t.run.stops.length, lag: +t.lag.toFixed(1) })), carts: cartsNow.length, falling: falling.length }),
    //: For checks from outside: a run started ``ago`` real seconds before now near (x, z) (its
    //: time moved, here only), so a truck is seen at work without waiting for the morning.
    startNear(x, z, ago = 0) {
      const gms = gameNow();
      const r = runsOf(places()).list.filter((q) => q.kind === "homes" && q.members.length >= 3).map((q) => ({ q, d: Math.min(...q.members.map((id) => { const p = placeOf(id); return p ? Math.hypot(p.x - x, p.z - z) : 1e9; })) })).sort((a, b) => a.d - b.d)[0]?.q;
      if (!r) return null;
      const run = layRun(r);
      if (!run) return null;
      for (const [key, tr] of trucks) { tr.model.g.removeFromParent(); trucks.delete(key); }
      const model = truckModel(); root.add(model.g);
      const tr = { id: `refuse:${r.key}`, run, model, start: gms - ago * 1000 * REFUSE.game_per_real, lag: 0, plans: new Map(), emptied: new Set(), x: 0, z: 0, yaw: 0, forced: true,
        loader: { id: `loader:${hash32(r.key) % 99991}`, visible: false, x: 0, z: 0, yaw: 0, moving: false, speed: 0, move: null, moveWalks: false, activity: "on the rubbish round", role: "refuse_worker", through: true,
          person: { id: `loader:${hash32(r.key, "p") % 99991}`, name: "Refuse loader", role: "refuse_worker", age: 31, pace: 1.4 } } };
      trucks.set(r.key, tr);
      lastLay = 0;
      return { key: r.key, stops: run.stops.length, first: run.stops[0].place.name };
    },
  };
}
