// The street sweepers at work (refuse.mjs has when: each side of a street, a stretch at a time,
// once or twice a month, in its two-hour window). A mechanical broom sweeper -- cab forward, the
// hopper behind, a gutter broom spinning at the kerb and the main broom under it -- drives along
// the gutter at a broom's pace, the kerb on its right (a one-way street's way on both sides),
// swings out round a car left parked and back in, and waits behind a car or a person in its way.
// As it goes the litter in the gutter behind it is gone (street-litter.mjs is told, and draws
// each point of the gutter by when it was last swept).

import { REFUSE, SWEEP, lineAt, passOf, passStarts, passesNear, pointOnLine, sweptAt } from "./refuse.mjs";

const MIN = 60_000, DAY = 86_400_000;
//: The sweeper's body (m): local frame forward -z, right +x, the ground y 0.
export const SWEEPER = { len: 6.2, wide: 2.4, high: 3.0, wheel_r: 0.45, look_m: 260, kerb_step_m: 8 };

export function sweeperRun({ THREE, group, groundAt, kerbAt, streets, parked, traffic, people = () => [], gameNow, litter = () => {}, zone }) {
  const root = new THREE.Group(); root.name = "city-sweepers"; group.add(root);
  const std = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.08, ...more });
  const MAT = {
    body: std(0xf1f2ef), stripe: std(0x1f5ba7), frame: std(0x24272a), tyre: std(0x161616, { roughness: 0.9 }), hub: std(0x9aa0a6, { metalness: 0.5, roughness: 0.35 }),
    glass: std(0x1a2329, { roughness: 0.12, metalness: 0.3 }), bristle: std(0x3a3430, { roughness: 0.95 }), wire: std(0x8d8f8c, { metalness: 0.4, roughness: 0.5 }),
    amber: new THREE.MeshBasicMaterial({ color: 0xffa41a, toneMapped: false }), amberOff: std(0x7a5a20), red: new THREE.MeshBasicMaterial({ color: 0xc8241c }),
  };
  function box(w, h, d, x, y, z, m) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; }
  function wheel(x, z) {
    const g = new THREE.Group(), W = SWEEPER.wheel_r;
    const t = new THREE.Mesh(new THREE.CylinderGeometry(W, W, 0.32, 18), MAT.tyre); t.rotation.z = Math.PI / 2; t.castShadow = true; g.add(t);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.5, W * 0.5, 0.34, 10), MAT.hub); h.rotation.z = Math.PI / 2; g.add(h);
    g.position.set(x, W, z); return g;
  }
  //: A gutter broom: a disc of bristles on its arm, spun about its upright axis; down on the
  //: kerb's side, raised on the other.
  function broom(s) {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.6, 0.1, 22), MAT.bristle); disc.position.y = 0.05; g.add(disc);
    // (Its bristles splayed out at the edge, so it is seen to turn.)
    for (let k = 0; k < 10; k += 1) { const a = (k / 10) * Math.PI * 2, b = box(0.05, 0.05, 0.16, Math.sin(a) * 0.56, 0.03, Math.cos(a) * 0.56, MAT.wire); b.rotation.y = a; g.add(b); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.2, 10), MAT.frame); hub.position.y = 0.18; g.add(hub);
    const arm = new THREE.Group(); arm.add(box(0.12, 0.12, 0.85, 0, 0.32, 0.36, MAT.frame)); arm.rotation.x = 0.35;
    const holder = new THREE.Group(); holder.add(g); holder.add(arm);
    holder.position.set(s * 1.02, 0, -2.55);
    return { holder, disc: g };
  }
  function model() {
    const g = new THREE.Group(); g.name = "street-sweeper";
    // The frame, the cab forward with its glass, the hopper behind with its stripe.
    g.add(box(2.2, 0.35, 5.7, 0, 0.75, 0.15, MAT.frame));
    g.add(box(2.3, 1.85, 1.7, 0, 1.85, -2.2, MAT.body));
    g.add(box(2.12, 0.95, 0.04, 0, 2.2, -3.06, MAT.glass));
    for (const s of [-1, 1]) g.add(box(0.04, 0.8, 1.1, s * 1.155, 2.2, -2.15, MAT.glass));
    g.add(box(2.35, 0.3, 0.22, 0, 0.78, -3.12, MAT.frame));
    for (const s of [-1, 1]) g.add(box(0.3, 0.14, 0.05, s * 0.85, 1.12, -3.07, MAT.hub));
    g.add(box(2.38, 1.95, 3.6, 0, 1.97, 1.0, MAT.body));
    g.add(box(2.4, 0.22, 3.62, 0, 1.45, 1.0, MAT.stripe));
    g.add(box(2.2, 0.12, 3.4, 0, 3.0, 1.0, MAT.frame));
    // The dump door at the back and its lamps.
    g.add(box(2.2, 1.6, 0.06, 0, 1.95, 2.83, MAT.frame));
    for (const s of [-1, 1]) g.add(box(0.22, 0.3, 0.05, s * 0.95, 1.15, 2.84, MAT.red));
    const beacons = [box(0.24, 0.14, 0.18, -0.55, 2.86, -2.5, MAT.amberOff), box(0.24, 0.14, 0.18, 0.55, 2.86, -2.5, MAT.amberOff)];
    g.add(...beacons);
    const wheels = [wheel(-1.05, -1.75), wheel(1.05, -1.75), wheel(-1.05, 2.05), wheel(1.05, 2.05)];
    g.add(...wheels);
    // The main broom under the middle, across the sweeper, rolling.
    const main = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 1.7, 14), MAT.bristle); main.rotation.z = Math.PI / 2; main.position.set(0, 0.33, 0.25); g.add(main);
    const brooms = { 1: broom(1), "-1": broom(-1) };
    g.add(brooms[1].holder, brooms[-1].holder);
    g.traverse((o) => { if (o.isMesh) { o.userData.surface = "vehicle:street_sweeper"; } });
    root.add(g);
    return { g, beacons, wheels, main, brooms };
  }

  const sweepers = new Map();   // pass key -> sweeper
  const forced = new Map();     // pass key -> {P, t0} (startNear's)
  let scanAt = -Infinity, litterAt = 0;
  const near = { x: 0, z: 0 };

  //: The kerb's distance from the street's middle on the sweeper's side, every few metres along
  //: its stretch (the kerb as drawn: a bulb-out at a corner, a street wider here than there),
  //: smoothed; the street's own half-width where no kerb is found (across a junction).
  function kerbProfile(P) {
    const L = P.line, lo = Math.min(P.from, P.to), hi = Math.max(P.from, P.to), step = SWEEPER.kerb_step_m;
    const n = Math.max(2, Math.ceil((hi - lo) / step) + 1), raw = new Array(n).fill(null);
    for (let k = 0; k < n; k += 1) {
      const u = lo + k * step, p = pointOnLine(L, u), rx = -p.az * P.side, rz = p.ax * P.side, guess = L.half;
      const k1 = kerbAt?.(p.x + rx * Math.max(1, guess - 0.4), p.z + rz * Math.max(1, guess - 0.4), p.ax, p.az, 5);
      if (!k1) continue;
      const d = (k1.x - p.x) * rx + (k1.z - p.z) * rz, along = Math.abs((k1.x - p.x) * p.ax + (k1.z - p.z) * p.az);
      // (This street's kerb on this side, along the street: not the cross street's round a corner.)
      if (d > 2 && d < guess + 6 && along < 3 && Math.abs((k1.nx || 0) * rx + (k1.nz || 0) * rz) > 0.75) raw[k] = d;
    }
    const got = raw.filter((v) => v !== null), fallback = got.length ? got.sort((a, b) => a - b)[Math.floor(got.length / 2)] : L.half;
    // Gaps (a junction, a driveway's dropped kerb) filled from either side; then a median of three.
    const fill = raw.map((v, k) => {
      if (v !== null) return v;
      let a = null, b = null;
      for (let j = k - 1; j >= 0 && a === null; j -= 1) a = raw[j] === null ? null : [j, raw[j]];
      for (let j = k + 1; j < n && b === null; j += 1) b = raw[j] === null ? null : [j, raw[j]];
      if (a && b) return a[1] + ((b[1] - a[1]) * (k - a[0])) / (b[0] - a[0]);
      return a ? a[1] : b ? b[1] : fallback;
    });
    const off = fill.map((v, k) => [fill[Math.max(0, k - 1)], v, fill[Math.min(n - 1, k + 1)]].sort((a, b) => a - b)[1]);
    return { lo, step, off };
  }
  const kerbOff = (sw, u) => {
    const { lo, step, off } = sw.kerb, f = Math.max(0, Math.min(off.length - 1, (u - lo) / step)), i = Math.floor(f), j = Math.min(off.length - 1, i + 1);
    return off[i] + (off[j] - off[i]) * (f - i);
  };
  //: How far out it swings at ``u`` round the cars left parked at its kerb (each held at its
  //: length and a little either side, eased in and out over a few metres).
  function swing(sw, u) {
    let s = 0;
    for (const c of sw.cars) {
      const d = Math.abs(u - c.u), inner = c.half + 1.6, outer = c.half + 7;
      const f = d <= inner ? 1 : d >= outer ? 0 : 0.5 + 0.5 * Math.cos(((d - inner) / (outer - inner)) * Math.PI);
      s = Math.max(s, f * c.out);
    }
    return s;
  }
  function placeAt(sw, u) {
    const p = pointOnLine(sw.P.line, u), rx = -p.az * sw.P.side, rz = p.ax * sw.P.side;
    const lat = kerbOff(sw, u) - SWEEP.gutter_m - swing(sw, u);
    return { x: p.x + rx * lat, z: p.z + rz * lat, lat };
  }
  //: The cars parked at its kerb along the stretch ahead (looked at every second).
  function carsAt(sw) {
    const out = [], P = sw.P;
    for (const c of parked?.() || []) {
      if (Math.abs(c.x - sw.x) > 80 || Math.abs(c.z - sw.z) > 80) continue;
      const w = lineAt(streets(), c.x, c.z, 14);
      if (!w || w.line !== P.line || w.side !== P.side) continue;
      const k = kerbOff(sw, w.u);
      // (At the kerb: between it and a car's width and a bit out.)
      if (w.off < k - 3.4 || w.off > k + 0.5) continue;
      const width = c.width || 1.85;
      out.push({ u: w.u, half: (c.length || 4.6) / 2, out: Math.min(SWEEP.swing_m + 0.6, Math.max(0, (k - w.off) + width / 2 + 0.55 + 1.2 - SWEEP.gutter_m)) });
    }
    return out;
  }
  //: Whether a car or a person is in its way, just ahead of it.
  function blocked(sw) {
    const fx = -Math.sin(sw.yaw), fz = -Math.cos(sw.yaw), half = SWEEPER.len / 2;
    for (const o of traffic?.() || []) {
      if (o.parked || o.state === "parked") continue;
      const dx = o.x - sw.x, dz = o.z - sw.z;
      if (Math.abs(dx) > 16 || Math.abs(dz) > 16) continue;
      const fwd = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
      if (fwd > half && fwd < half + 4.5 + (o.length || 4.6) / 2 && lat < 2.1) return true;
    }
    for (const o of people?.() || []) {
      if (o.x === undefined) continue;
      const dx = o.x - sw.x, dz = o.z - sw.z;
      if (Math.abs(dx) > 10 || Math.abs(dz) > 10) continue;
      const fwd = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
      if (fwd > half - 0.5 && fwd < half + 3 && lat < 1.7) return true;
    }
    return false;
  }
  function make(P, t0, isForced = false) {
    const sw = { id: `sweeper:${P.key}`, P, t0, lag: 0, x: 0, z: 0, yaw: 0, speed: 0, moving: false, cars: [], carsAt: -Infinity, forced: isForced, rolled: 0, u: P.from, done: false };
    sw.kerb = kerbProfile(P);
    sw.model = model();
    return sw;
  }
  function drop(key) {
    const sw = sweepers.get(key);
    if (!sw) return;
    sw.model.g.removeFromParent();
    sw.model.g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    sweepers.delete(key);
  }

  function step(at, dt) {
    const S = streets?.();
    if (!S || !at) return;
    const gms = gameNow(), realNow = performance.now();
    near.x = at.x; near.z = at.z;
    // Which passes are on near here (once a second).
    if (realNow - scanAt > 1000) {
      scanAt = realNow;
      const want = new Map();
      for (const p of passesNear(S, at.x, at.z, SWEEPER.look_m, gms, zone)) want.set(p.key, { P: p, t0: p.t0 });
      for (const [k, f] of forced) want.set(k, f);
      for (const [k, w] of want) if (!sweepers.has(k)) sweepers.set(k, make(w.P, w.t0, forced.has(k)));
      for (const k of [...sweepers.keys()]) if (!want.has(k) || sweepers.get(k).done) { drop(k); forced.delete(k); }
    }
    for (const sw of sweepers.values()) {
      const P = sw.P, dir = Math.sign(P.to - P.from) || 1, total = Math.abs(P.to - P.from);
      // How far it has gone: its pace from the start of its pass, less the time it has waited.
      const gone = Math.max(0, ((gms - sw.t0) / MIN) / P.minPerM - sw.lag * SWEEP.mps);
      if (gone >= total) { sw.done = true; sw.model.g.visible = false; continue; }
      if (realNow - sw.carsAt > 1000) { sw.carsAt = realNow; sw.cars = carsAt(sw); }
      const u = P.from + dir * gone, a = placeAt(sw, u), b = placeAt(sw, u + dir * 1.5), c = placeAt(sw, u - dir * 1.5);
      const moved = Math.hypot(a.x - sw.x, a.z - sw.z);
      sw.x = a.x; sw.z = a.z; sw.u = u;
      sw.yaw = Math.atan2(-(b.x - c.x), -(b.z - c.z));
      sw.moving = true; sw.speed = SWEEP.mps;
      if (blocked(sw)) { sw.lag += dt; sw.moving = false; sw.speed = 0; }
      const far = Math.hypot(sw.x - at.x, sw.z - at.z) > SWEEPER.look_m;
      sw.model.g.visible = !far;
      if (far) continue;
      const gy = groundAt(sw.x, sw.z);
      sw.model.g.position.set(sw.x, Number.isFinite(gy) ? gy : 0, sw.z);
      sw.model.g.rotation.y = sw.yaw;
      // Its wheels rolled the way it went; its brooms turning while it works (the kerb's down).
      if (moved < 3) sw.rolled += moved;
      for (const w of sw.model.wheels) w.rotation.x = -sw.rolled / SWEEPER.wheel_r;
      const side = String(P.dir > 0 ? P.side : -P.side) === "1" ? 1 : -1;
      // (The kerb is on its right driving the line's way on the line's right, or against it on its left.)
      const kerbSide = dir > 0 ? (P.side > 0 ? 1 : -1) : (P.side > 0 ? -1 : 1);
      for (const s of [1, -1]) {
        const B = sw.model.brooms[s], down = s === kerbSide && !sw.done;
        B.holder.position.y = down ? 0 : 0.42;
        if (down && sw.moving) B.disc.rotation.y += dt * 7 * -s;
      }
      void side;
      if (sw.moving) sw.model.main.rotation.x += dt * 9;
      const on = Math.floor(realNow / 450) % 2;
      sw.model.beacons[0].material = on ? MAT.amber : MAT.amberOff; sw.model.beacons[1].material = on ? MAT.amberOff : MAT.amber;
    }
    // The litter behind it gone (twice a second, the gutter near any sweeper in sight).
    if (realNow - litterAt > 500) {
      litterAt = realNow;
      for (const sw of sweepers.values()) if (!sw.done && sw.model.g.visible && Math.hypot(sw.x - at.x, sw.z - at.z) < 90) litter(sw.x, sw.z, 10);
    }
  }
  //: When the gutter at (x, z) was last swept, in days (null off the named streets): the
  //: schedule's, or a pass forced near here (startNear) that has been by.
  function sweptDays(x, z) {
    const S = streets?.();
    if (!S) return null;
    const gms = gameNow();
    for (const sw of sweepers.values()) {
      if (!sw.forced) continue;
      const w = lineAt(S, x, z);
      if (!w || w.line !== sw.P.line || w.side !== sw.P.side) continue;
      const dir = Math.sign(sw.P.to - sw.P.from) || 1;
      if ((w.u - sw.u) * dir < -1) return 0;
    }
    const s = sweptAt(S, x, z, gms, zone);
    if (!s) return null;
    return s.last ? (gms - s.last) / DAY : 42;
  }

  return {
    step,
    sweptDays,
    vehicles: () => [...sweepers.values()].filter((s) => s.model.g.visible && !s.done).map((s) => ({ id: s.id, x: s.x, z: s.z, yaw: s.yaw, speed: s.speed, moving: s.moving, model: "street_sweeper", length: SWEEPER.len, width: SWEEPER.wide })),
    materials: Object.values(MAT),
    report: () => ({ sweepers: [...sweepers.values()].map((s) => ({ key: s.P.key, street: s.P.line.name, side: s.P.side, dir: Math.sign(s.P.to - s.P.from), x: +s.x.toFixed(2), z: +s.z.toFixed(2), yaw: +s.yaw.toFixed(3), u: +s.u.toFixed(1), lat: +placeAt(s, s.u).lat.toFixed(2), kerb: +kerbOff(s, s.u).toFixed(2), cars: s.cars.length, swing: +swing(s, s.u).toFixed(2), moving: s.moving, lag: +s.lag.toFixed(1), visible: s.model.g.visible, forced: s.forced, done: s.done })) }),
    //: For checks from outside: the pass of the street side nearest (x, z) begun so its sweeper
    //: is ``before`` m short of the point now (its time moved, here only).
    startNear(x, z, before = 40) {
      const S = streets?.();
      const w = S && lineAt(S, x, z);
      if (!w) return null;
      const P = passOf(w.line, w.u, w.side), gone = Math.max(0, Math.abs(w.u - P.from) - before);
      const t0 = gameNow() - gone * P.minPerM * MIN;
      forced.set(P.key, { P, t0 });
      scanAt = -Infinity;
      return { key: P.key, street: w.line.name, side: w.side, dir: Math.sign(P.to - P.from), starts: passStarts(P, gameNow(), zone).length, game_per_real: REFUSE.game_per_real };
    },
  };
}
