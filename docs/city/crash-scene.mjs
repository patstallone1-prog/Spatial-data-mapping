// A crash on the street, cleared up as one is (crash.mjs has the numbers and the shapes): the
// wrecks stand where they stopped and the hurt lie where they fell, the traffic goes round and
// other drivers take another street; an ambulance comes for the hurt -- its crew out with a
// stretcher, the casualty lifted on and carried in -- and a tow truck for each wreck -- backed up
// to it, hooked, its end lifted and drawn up -- and each drives off with what it came for.
// When the last has gone the books are told (world.mjs clearCrash): the hurt in hospital, each
// of the city's cars as new and stood at the nearest mechanic's. Walk or drive away while it is
// still there and it is cleared the same way at once, unseen.
//
// The page's (view.mjs makes one): what it needs of the page is handed in. A scene is made by
// what the frame sees -- a wreck that stands, someone down who is to be carried -- so one left
// from an earlier visit is picked up again.

import { CRASH, clearedUnseen, towAt, workAt } from "./crash.mjs";
import { AMBULANCE_BODY, CREW, crewAt, crewScript, frameOf } from "./ambulance-crew.mjs";
import { DRIVE_LANE, alongRoute, hash32 } from "./people.mjs";
import { AMBULANCE_LAYOUT } from "./vehicles.mjs";
import { along, deepest, goOn, round, wayFrom } from "./way-through.mjs";

//: How near a scene a wreck or a casualty must be to belong to it, how fast a response drives,
//: how short of the scene it stops, and how far it drives off before it is gone (m, m/s).
export const SCENE = { join_m: 32, speed_ms: 13, leave_ms: 9, short_m: 11, crew_reach_m: 30, off_m: 260, leave_most_s: 75, crew: 2, beacon_hz: 1.6 };

export function crashScenes({ THREE, group, groundAt, streets, traffic, focus, unseenAt, notify, clear, mechanicNear, dims, shut, street = null, onRoad = null }) {
  //: ``street()``: every vehicle in the street and who is on foot in it: what comes drives through them as a
  //: driver does (way-through.mjs). Without it, down its lane behind what is just ahead, as before.
  const scenes = [];
  const root = new THREE.Group(); root.name = "city-crash-scenes"; group.add(root);
  const mat = (color, more = {}) => new THREE.MeshLambertMaterial({ color, ...more });
  // The gear, made once: the stretcher, the warning lamps, and the back doors. (The crew are the
  // crowd's people in the paramedics' uniform -- people() -- not shapes of their own.)
  const LAY = AMBULANCE_LAYOUT, BACK = LAY.back;
  const GEO = {
    bed: new THREE.BoxGeometry(0.56, 0.06, 1.9),
    legs: new THREE.BoxGeometry(0.5, 1, 0.04),
    lamp: new THREE.BoxGeometry(0.5, 0.12, 0.22),
    // A corner lamp of the box (a lens on its top edge) and the cab's light bar's halves.
    corner: new THREE.BoxGeometry(0.2, 0.09, 0.07),
    bar: new THREE.BoxGeometry(0.5, 0.08, 0.2),
    // The back doors (a pair, hinged at the box's back corners, as the model's own) and the dark
    // of the inside behind them, sized to the imported ambulance (vehicles.mjs AMBULANCE_LAYOUT).
    door: new THREE.BoxGeometry(1, BACK.door_h, 0.05).translate(0.5, BACK.sill + BACK.door_h / 2, 0),
    hold: new THREE.PlaneGeometry(1, BACK.door_h).translate(0, BACK.sill + BACK.door_h / 2, 0),
    // A cab door (the model's own cannot open): its panel and its window, running back from the
    // hinge along +x, and the dark of the cab behind it while it is open.
    cabPanel: new THREE.BoxGeometry(AMBULANCE_BODY.cab.len, 0.74, 0.05).translate(AMBULANCE_BODY.cab.len / 2, 0.93, 0),
    cabPane: new THREE.BoxGeometry(AMBULANCE_BODY.cab.len * 0.86, 0.5, 0.03).translate(AMBULANCE_BODY.cab.len * 0.47, 1.56, 0),
    cabGap: new THREE.PlaneGeometry(AMBULANCE_BODY.cab.len, 1.25).translate(0, 1.2, 0),
  };
  const MAT = {
    bed: mat(0xe9e6df), frame: mat(0x8a8f96), steel: mat(0x33383e),
    red: new THREE.MeshBasicMaterial({ color: 0xff2a1e, toneMapped: false }), amber: new THREE.MeshBasicMaterial({ color: 0xffa51e, toneMapped: false }), dark: mat(0x40181a),
    white: new THREE.MeshBasicMaterial({ color: 0xfff6ea, toneMapped: false }), unlit: mat(0x6b6f74),
    door: mat(0xf1f0ea), inside: new THREE.MeshBasicMaterial({ color: 0x16191c, side: THREE.DoubleSide }), pane: mat(0x1b2328),
  };

  // ---- the scene ---------------------------------------------------------------------------------
  const near = (x, z) => scenes.find((s) => !s.cleared && Math.hypot(s.x - x, s.z - z) < SCENE.join_m);
  function sceneAt(x, z, now) {
    let s = near(x, z);
    if (!s) {
      s = { id: `scene:${Math.round(now)}:${scenes.length}`, x, z, t0: now, wrecks: new Map(), casualties: new Map(), ambulance: null, trucks: [], cleared: false, unseen: 0, called: false, lastShut: -1e9, seen: now };
      scenes.push(s);
    }
    return s;
  }
  //: A wreck the frame has found standing (``v``: {id, x, z, yaw, model}), or someone down who is
  //: to be carried (``q``: {id, x, z, yaw}): theirs is the scene near them, or a new one.
  function wreck(v, now) {
    const s = sceneAt(v.x, v.z, now), w = s.wrecks.get(v.id);
    // (Still sliding to where it stands after the blow: followed there until a truck has it.)
    if (w) { w.seen = now; if (!w.truck && !w.pose) { w.x = v.x; w.z = v.z; w.yaw = v.yaw || 0; } return s; }
    s.wrecks.set(v.id, { id: v.id, x: v.x, z: v.z, yaw: v.yaw || 0, model: v.model, seen: now, truck: null, gone: false });
    return s;
  }
  function casualty(q, now) {
    const s = sceneAt(q.x, q.z, now), c = s.casualties.get(q.id);
    if (c) { c.seen = now; return s; }
    s.casualties.set(q.id, { id: q.id, x: q.x, z: q.z, yaw: q.yaw || 0, axis: q.axis ?? q.yaw ?? 0, seen: now, loaded: false });
    return s;
  }

  // ---- the vehicles that come ------------------------------------------------------------------
  //: A way in for a response vehicle: from a few blocks off (``from``: [nearest, furthest] m) to
  //: the street by the scene. Null where the streets give none.
  function wayIn(s, from, tag, face = null) {
    const S = streets();
    if (!S) return null;
    const b = S.nearest(s.x, s.z, "drive", 140);
    if (b === null || b === undefined) return null;
    // The block the scene is on: the way in is to whichever end of it takes the way past the
    // scene itself (a way to the nearest corner stopped a block short of a crash in mid-block).
    const ends = [b];
    let nearEdge = null;
    for (const e of S.edges[b] || []) { const p = S.nodes[b], q = S.nodes[e.to], d = distTo(s.x, s.z, p.x, p.z, q.x, q.z).d; if (!nearEdge || d < nearEdge.d) nearEdge = { d, to: e.to }; }
    if (nearEdge) ends.push(nearEdge.to);
    let best = null;
    for (let k = 0; k < 14; k += 1) {
      const ang = (hash32(s.id, tag, "from", k) % 6283) / 1000, r = from[0] + (hash32(s.id, tag, "far", k) % Math.max(1, from[1] - from[0]));
      const a = S.nearest(s.x + Math.cos(ang) * r, s.z + Math.sin(ang) * r, "drive", 140);
      if (a === null || a === undefined || ends.includes(a)) continue;
      for (const end of ends) {
        const route = S.route(a, end, "drive");
        if (!route || route.length < 120 || route.length > 1200) continue;
        const by = passes(route, s.x, s.z);
        // Along the street the way the wreck faces (``face``), so it comes up behind it in its own
        // lane -- from the other way it is across the road from it, in whatever queue is there.
        // (Then nearest the scene; of those as near, the shortest way.)
        by.d += face && by.ux * face[0] + by.uz * face[1] < 0.3 ? 40 : 0;
        if (!best || by.d < best.by.d - 3 || (by.d < best.by.d + 3 && route.length < best.route.length)) best = { route, by };
      }
    }
    if (!best) return null;
    best.route.stopAt = best.by.s;
    return best.route;
  }
  //: How near a way passes (x, z), and how far along it that is.
  function passes(route, x, z) {
    let best = { d: Infinity, s: route.length };
    for (let i = 0; i + 1 < route.pts.length; i += 1) {
      const p = route.pts[i], q = route.pts[i + 1], hit = distTo(x, z, p[0], p[1], q[0], q[1]);
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      if (hit.d < best.d) best = { d: hit.d, s: route.s[i] + hit.t * (route.s[i + 1] - route.s[i]), ux: (q[0] - p[0]) / len, uz: (q[1] - p[1]) / len };
    }
    return best;
  }
  const distTo = (x, z, ax, az, bx, bz) => { const ux = bx - ax, uz = bz - az, L2 = ux * ux + uz * uz || 1, t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / L2)); return { d: Math.hypot(x - ax - ux * t, z - az - uz * t), t }; };
  //: ... and a way off again: on from where it stands to a street a few blocks away.
  function wayOff(v, tag) {
    const S = streets();
    if (!S) return null;
    const a = S.nearest(v.x, v.z, "drive", 120);
    if (a === null || a === undefined) return null;
    if (street) {
      for (let k = 0; k < 10; k += 1) { const ang = (hash32(v.id, tag, "off", k) % 6283) / 1000, w = wayFrom(S, v, S.nearest(v.x + Math.cos(ang) * 380, v.z + Math.sin(ang) * 380, "drive", 160), { lane: DRIVE_LANE }); if (w && w.length > 150) { Object.assign(v, { aside: 0, goAside: 0, planned: 0, backs: 0 }); return w; } }
      return null;
    }
    for (let k = 0; k < 10; k += 1) {
      const ang = (hash32(v.id, tag, "off", k) % 6283) / 1000, b = S.nearest(v.x + Math.cos(ang) * 380, v.z + Math.sin(ang) * 380, "drive", 160);
      if (b === null || b === undefined || b === a) continue;
      const route = S.route(a, b, "drive");
      if (route && route.length > 150) return route;
    }
    return null;
  }
  function responder(s, model, from, tag, now, face = null) {
    const route = wayIn(s, from, tag, face);
    if (!route) return null;
    return { id: `${tag}:${s.id}`, model, shade: 0.5, route, d: 0, v: SCENE.speed_ms * 0.6, phase: "coming", x: 0, z: 0, yaw: 0, at: 0, since: now, gear: null, moving: true, speed: 0, response: true, to: { x: s.x, z: s.z } };
  }
  //: A response vehicle driven along its way: at its speed, behind whatever is in its lane, and
  //: stopped ``short`` of the way's end when it is coming. True when it has got there.
  function drive(v, dt, top, short) {
    if (street) return driveThrough(v, dt, top, short);
    // (Held up behind a queue it pulls out over the middle line and goes by: ``shift``.)
    const lane = (...a) => DRIVE_LANE(...a) - (v.shift || 0);
    const R0 = v.route, here = alongRoute(R0, v.d, lane);
    // (Coming, it stops ``short`` of where its way passes the scene; leaving, it goes to the end.)
    const left = (short ? Math.min(R0.length, (R0.stopAt ?? R0.length) - short) : R0.length) - v.d;
    let want = Math.max(short ? 0 : 2, Math.min(top, left / 1.5));
    // Stood behind the traffic a while (which may itself be stood for it): out round it, its
    // lights going, and back in when it is by.
    v.stood = v.v < 0.5 && left > 4 ? (v.stood || 0) + dt : 0;
    if (v.stood > 3 || v.through) v.pass = 9;
    v.pass = Math.max(0, (v.pass || 0) - dt);
    v.shift = (v.shift || 0) + Math.max(-2 * dt, Math.min(2 * dt, (v.pass > 0 ? 3.1 : 0) - (v.shift || 0)));
    const fx = -Math.sin(here.yaw), fz = -Math.cos(here.yaw);
    for (const o of traffic()) {
      if (o.id === v.id || o.id === v.towing) continue;
      const dx = o.x - here.x, dz = o.z - here.z;
      if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
      const fwd = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
      // (Not behind the wrecks it has come for: it pulls up to them.)
      if (fwd > 0 && fwd < 24 && lat < 1.7 && !o.wrecked && !o.response && !v.through) want = Math.min(want, Math.max(0, (fwd - 7) / 1.5));
    }
    v.v += Math.max(-8 * dt, Math.min(3 * dt, want - v.v));
    v.d = Math.min(R0.length, v.d + Math.max(0, v.v) * dt);
    const p = alongRoute(R0, v.d, lane);
    v.x = p.x; v.z = p.z; v.yaw = p.yaw; v.speed = Math.abs(v.v); v.moving = v.speed > 0.2; v.braking = want < v.v - 0.1;
    return left <= 0.6;
  }

  function driveThrough(v, dt, top, short) {
    const w = v.route, poseAt = (d) => (w.lead ? along(w, d, DRIVE_LANE) : alongRoute(w, d, DRIVE_LANE)), ends = short ? Math.max(0, Math.min(w.length, (w.stopAt ?? w.length) - short)) : w.length;
    const list = street(), towed = v.towing;
    if (!v.out) {
      // (In from the corner it comes by, when there is room for it there.)
      const p = poseAt(v.d); Object.assign(v, { x: p.x, z: p.z, yaw: p.yaw });
      if (deepest(v, p, round(v, list, dims), dims, 1.5).worst > 0) {
        // (A queue stood on that corner: a second there, then the next place along its way that you do not see and that
        // is well short of the scene; round again from the corner. It waited there for good, and nobody came: 12-25.)
        v.v = 0; v.waitIn = (v.waitIn || 0) + dt;
        if (v.waitIn > 1) { v.waitIn = 0; const next = v.d + 8, q = next < Math.min(90, ends - 90) ? poseAt(next) : null; v.d = q && (!unseenAt || unseenAt(q.x, q.z)) ? next : 0; }
        return false;
      }
      v.out = true;
    }
    const left = ends - v.d, was = v.v;
    // (Shut in by a street that stands full, where you do not see it: past it, to the next free place on its way that you do not
    // see either. It stood behind the queue for minutes while somebody lay there: 12-25. In your sight it waits; held up past its
    // time -- ``through``, 90 s -- the cars let it by, as they did.)
    v.stuck = v.v < 0.6 && left > 6 ? (v.stuck || 0) + dt : v.v > 2 ? 0 : v.stuck || 0;
    if (short && v.stuck > 5 && unseenAt?.(v.x, v.z)) {
      v.stuck = 3;
      for (let d = v.d + 8; d < ends - 12; d += 4) {
        const p = poseAt(d); if (!unseenAt(p.x, p.z)) break;
        const u = { ...v, x: p.x, z: p.z, yaw: p.yaw }; if (deepest(u, p, round(u, list, dims), dims, 1).worst > 0) continue;
        Object.assign(v, { x: p.x, z: p.z, yaw: p.yaw, d, aside: 0, goAside: 0, slant: 0, planned: 0, backing: 0, backs: 0, stuck: 0 }); break;
      }
    }
    goOn(v, dt, { poseAt, want: Math.max(short ? 0 : 2, Math.min(top, (ends - v.d) / 1.5)), near: v.through ? [] : round(v, list.filter((o) => o.id !== towed), dims), dims, ends, onRoad, accel: 3 });
    // (Shut in for long: on by another way, or from where it stands to the same place.)
    if ((v.backs || 0) > 6) { v.backs = 0; const S = streets(), end = w.route?.ids?.at(-1) ?? w.ids?.at(-1); const n = end >= 0 ? wayFrom(S, v, end, { lane: DRIVE_LANE }) : null; if (n) { if (short) { const by = passes(n.route, v.to?.x ?? v.x, v.to?.z ?? v.z); n.stopAt = by.s - n.lead.at + n.lead.len; } v.route = n; v.d = 0; v.aside = 0; v.goAside = 0; v.planned = 0; } }
    v.speed = v.reversing ? 1.2 : Math.abs(v.v); v.moving = v.speed > 0.2; v.braking = v.v < was - 0.05;
    return ends - v.d <= 0.6;
  }

  // ---- the gear, drawn --------------------------------------------------------------------------
  function ambulanceGear() {
    const g = new THREE.Group();
    const stretcher = new THREE.Group(); stretcher.add(new THREE.Mesh(GEO.bed, MAT.bed));
    const legs = [new THREE.Mesh(GEO.legs, MAT.frame), new THREE.Mesh(GEO.legs, MAT.frame)]; legs[0].position.z = -0.7; legs[1].position.z = 0.7; stretcher.add(...legs); g.add(stretcher);
    // The warning lamps where the model's are: lit in turn while it answers a call.
    const lamps = LAY.lamps.map((l) => { const m = new THREE.Mesh(l.ahead > 1 ? GEO.bar : GEO.corner, MAT.unlit); m.userData.lamp = l; g.add(m); return m; });
    const doors = [new THREE.Mesh(GEO.door, MAT.door), new THREE.Mesh(GEO.door, MAT.door)], hold = new THREE.Mesh(GEO.hold, MAT.inside);
    g.add(...doors, hold);
    // The cab's doors, the driver's (left) and the other's, drawn only while open.
    const cabs = [0, 1].map(() => { const leaf = new THREE.Group(); leaf.add(new THREE.Mesh(GEO.cabPanel, MAT.door), new THREE.Mesh(GEO.cabPane, MAT.pane)); const gap = new THREE.Mesh(GEO.cabGap, MAT.inside); leaf.visible = gap.visible = false; g.add(leaf, gap); return { leaf, gap }; });
    root.add(g);
    // The crew: two of the crowd (people()), where they are this frame.
    const crew = Array.from({ length: SCENE.crew }, (_, k) => ({ k, x: 0, z: 0, yaw: 0, visible: false, moving: false, work: null, lean: 0 }));
    return { g, crew, stretcher, legs, lamps, doors, hold, cabs };
  }
  //: The tow truck's beacons. (Its body is the imported pickup's, vehicles.mjs BODY_MIX; the boom,
  //: post, cable and hook made of boxes here were taken off, 2026-11-27: the wreck's end is drawn
  //: up onto its wheel lift, behind its tail.)
  function truckGear() {
    const g = new THREE.Group();
    const lamps = [new THREE.Mesh(GEO.lamp, MAT.amber), new THREE.Mesh(GEO.lamp, MAT.amber)];
    g.add(...lamps);
    root.add(g);
    return { g, lamps };
  }
  const drop = (gear) => { if (gear) gear.g.removeFromParent(); };
  const beacon = (lamps, on, off, now, phase = 0) => { const k = Math.floor(now / 1000 * SCENE.beacon_hz * 2 + phase) % 2; lamps[0].material = k ? on : off; lamps[1].material = k ? off : on; };
  //: The point ``back`` metres behind a vehicle's middle and ``side`` to its right, on the ground.
  const behind = (v, back, side = 0) => { const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw); return { x: v.x - fx * back - fz * side, z: v.z - fz * back + fx * side }; };

  //: The ambulance's back doors at ``open`` (0 shut .. 1 open, swung out past square to each side),
  //: hinged at the back corners, and the dark of the inside showing behind them.
  function backDoors(a, G, D, y, open) {
    const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), rx = -fz, rz = fx;   // forward, and to the right
    const half = BACK.half_w, w = half, angle = open * 1.75;
    G.doors.forEach((d, k) => {
      const s0 = k ? 1 : -1, hinge = behind(a, BACK.face + 0.03, s0 * half);
      // Shut, the leaf runs from its corner in toward the middle; open, out round behind it.
      const dx = -s0 * rx * Math.cos(angle) - fx * Math.sin(angle), dz = -s0 * rz * Math.cos(angle) - fz * Math.sin(angle);
      d.position.set(hinge.x, y, hinge.z);
      d.rotation.set(0, Math.atan2(-dz, dx), 0);
      d.scale.set(w, 1, 1);
      d.visible = open > 0.01;
    });
    const back = behind(a, BACK.face + 0.02);
    G.hold.position.set(back.x, y, back.z);
    G.hold.rotation.set(0, Math.atan2(-fx, -fz), 0);
    G.hold.scale.set(half * 2, 1, 1);
    G.hold.visible = open > 0.02;
  }
  //: A cab door at ``open`` (0 shut .. 1 open, 70 degrees): the leaf swung out on its front hinge,
  //: and the dark of the cab where it was. ``k``: 0 the driver's (left), 1 the other's.
  function cabDoor(a, G, k, y, open) {
    const F = frameOf(a), C = AMBULANCE_BODY.cab, side = k ? 1 : -1, m = G.cabs[k], ang = 1.22 * Math.max(0, Math.min(1, open));
    const hinge = F.world(C.hinge, side * C.side), rx = -F.fz, rz = F.fx;
    const dx = -F.fx * Math.cos(ang) + rx * side * Math.sin(ang), dz = -F.fz * Math.cos(ang) + rz * side * Math.sin(ang);
    m.leaf.position.set(hinge.x, y, hinge.z); m.leaf.rotation.set(0, Math.atan2(-dz, dx), 0);
    const mid = F.world(C.hinge - C.len / 2, side * (C.side - 0.005));
    m.gap.position.set(mid.x, y, mid.z); m.gap.rotation.set(0, Math.atan2(rx * side, rz * side), 0);
    m.leaf.visible = m.gap.visible = open > 0.01;
  }
  //: After it pulls up the crew's whole call is worked out once (ambulance-crew.mjs crewScript):
  //: out of their doors, round the body to the back, the stretcher out and round to the casualty,
  //: them on it, back round and in, the back shut, each to their own door and in. Then it goes.
  function stepAmbulance(s, dt, now) {
    const a = s.ambulance;
    a.gear ||= ambulanceGear();
    const G = a.gear, list = [...s.casualties.values()];
    // (Held up past its time, it goes on through -- lights and siren, the traffic out of its way --
    // rather than stopping where it is and its crew wheeling the stretcher a block: 2026-12-01.)
    if (a.phase === "coming" && now - a.since > 90_000 && !a.through) {
      const far = list.every((c) => Math.hypot(c.x - a.x, c.z - a.z) > SCENE.crew_reach_m);
      if (far && list.length) a.through = true;
    }
    if (a.phase === "coming" && (drive(a, dt, SCENE.speed_ms, SCENE.short_m) || (now - a.since > 90_000 && !a.through) || now - a.since > 180_000)) {
      a.phase = "working"; a.at = now; a.v = 0; a.moving = false; a.speed = 0;
      a.script = crewScript(a, list.filter((c) => !c.loaded).map((c) => ({ id: c.id, x: c.x, z: c.z, yaw: c.axis ?? c.yaw ?? 0 })));
      if (s.near) notify("The ambulance has pulled up: its crew are getting out.");
    }
    const tw = a.script && (a.phase === "working" || a.phase === "closing") ? (now - a.at) / 1000 : null;
    const S = tw !== null ? crewAt(a.script, tw) : null;
    if (S) {
      for (const L of a.script.loads) { const c = s.casualties.get(L.id); if (c) { c.pose = S.casualties[L.id] || null; if (tw >= L.inside) c.loaded = true; } }
      // The last one in and the back shutting: the books are told (to hospital), the crew to their seats.
      if (a.phase === "working" && S.phase !== "working") {
        for (const c of list) if (a.script.loads.some((L) => L.id === c.id)) c.loaded = true;
        const ids = a.script.loads.map((L) => L.id);
        if (ids.length) clear({ people: ids });
        a.phase = "closing"; a.closing = now;
      }
      if (S.phase === "done") {
        a.phase = "leaving"; a.left = now; a.route = wayOff(a, "amb") || a.route; a.d = 0; a.v = 1;
        if (!a.route) a.phase = "gone";
        const n = a.script.loads.length;
        if (s.near && n) notify(n > 1 ? `The ambulance takes ${n} to hospital.` : "The ambulance takes them to hospital.");
      }
    } else if (a.phase === "leaving") { if (drive(a, dt, SCENE.leave_ms + 3, 0) || (a.d > SCENE.off_m && unseenAt(a.x, a.z)) || now - a.left > SCENE.leave_most_s * 1000) a.phase = "gone"; }
    const y = groundAt(a.x, a.z);
    // The crew, the stretcher and the doors as the script has them now (nobody out while it drives).
    G.crew.forEach((m, k) => {
      const c = S?.crew[k];
      m.visible = Boolean(c?.visible); m.work = null; m.move = null; m.moveWalks = false; m.moving = false;
      if (!m.visible) return;
      m.x = c.x; m.z = c.z; m.yaw = c.yaw; m.moving = c.moving; m.work = c.work;
      if (c.move) { m.move = c.move; m.moveKey = `${a.id}:${k}:${c.move}`; m.moveWalks = c.moveWalks; }
    });
    const st = S?.stretcher;
    G.stretcher.visible = Boolean(st?.visible);
    if (st?.visible) {
      G.stretcher.position.set(st.x, groundAt(st.x, st.z) + st.lift, st.z); G.stretcher.rotation.y = st.yaw;
      // (The legs folded up under it as it runs in on its rails.)
      const legH = Math.max(0.1, st.lift * (0.15 + 0.85 * st.legs));
      for (const leg of G.legs) { leg.scale.y = legH; leg.position.y = -legH / 2; }
    }
    backDoors(a, G, null, y, S ? S.back : 0);
    for (let k = 0; k < 2; k += 1) cabDoor(a, G, k, y, S ? S.cab[k] : 0);
    // The warning lamps, where the model's are, flashing in turn while it answers the call (and the
    // corner lamps steady red while it stands at the scene with its doors open).
    const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), on = a.phase !== "leaving" && a.phase !== "gone";
    const tick = Math.floor(now / 1000 * SCENE.beacon_hz * 2);
    G.lamps.forEach((m, k) => {
      const l = m.userData.lamp;
      m.position.set(a.x + fx * l.ahead - fz * l.side, y + l.y, a.z + fz * l.ahead + fx * l.side);
      m.rotation.y = a.yaw;
      const lit = on && (tick + k) % 2 === 0;
      m.material = lit ? (l.colour === "white" ? MAT.white : MAT.red) : MAT.unlit;
    });
    if (a.phase === "gone") { drop(a.gear); a.gear = null; }
  }
  //: Where a scene holds the traffic: the ambulance stood at it with its crew out (from pulling up
  //: until it drives off), every driver coming up to it waits short of it; and anyone lying hurt
  //: in the road is driven past slowly, wide of them, or waited for. [{x, z, r, kind}].
  function holds() {
    const out = [];
    for (const s of scenes) {
      if (s.cleared) continue;
      const a = s.ambulance;
      if (a && (a.phase === "working" || a.phase === "closing")) {
        // (Round the ambulance and as far as the casualty it has come for.)
        let r = 7.5;
        for (const c of s.casualties.values()) r = Math.max(r, Math.hypot(c.x - a.x, c.z - a.z) + 3.5);
        out.push({ x: a.x, z: a.z, r: Math.min(r, 22), kind: "ambulance", id: a.id });
      }
      for (const c of s.casualties.values()) if (!c.loaded) out.push({ x: c.pose?.x ?? c.x, z: c.pose?.z ?? c.z, r: 1.3, kind: "hurt", id: c.id });
    }
    return out;
  }

  function stepTruck(s, t, dt, now) {
    const D = dims.tow_truck || dims.pickup || [2, 1.9, 5.9], w = s.wrecks.get(t.wreck);
    t.gear ||= truckGear();
    const G = t.gear, WD = (w && dims[w.model]) || dims.sedan;
    if (t.phase === "coming") {
      // (It stops with its back to the wreck: a little past it, so the cable runs straight.)
      const there = drive(t, dt, SCENE.speed_ms, -(D[2] / 2 + WD[2] / 2 + (street ? 5 : 2.5)));
      // (Never hooked from down the street: one that cannot get there goes, and another is sent.)
      if (street && !there && now - t.since > 240_000 && unseenAt(t.x, t.z)) { t.phase = "gone"; if (w) w.truck = null; }
      else if (there || (!street && now - t.since > 90_000)) { t.phase = "working"; t.at = now; t.v = 0; t.moving = false; t.speed = 0; if (s.near) notify("A tow truck has pulled up."); }
    } else if (t.phase === "working") {
      const k = workAt((now - t.at) / 1000, 1, CRASH.hook_s);
      t.tow = towAt(k.k);
      if (k.done) { t.phase = "leaving"; t.left = now; t.route = wayOff(t, "tow") || t.route; t.d = 0; t.v = 1; t.towing = t.wreck; if (s.near) notify("The tow truck takes it to the mechanic's."); }
    } else if (t.phase === "leaving") {
      if (drive(t, dt, SCENE.leave_ms, 0) || (t.d > SCENE.off_m && unseenAt(t.x, t.z)) || !t.route || now - t.left > SCENE.leave_most_s * 1000) {
        t.phase = "gone";
        if (w && !w.gone) { w.gone = true; clear({ vehicles: [w.id], shop: mechanicNear(w) }); }
      }
    }
    // The wreck's near end hooked onto the wheel lift at the truck's tail, lifted, and drawn up.
    const y = groundAt(t.x, t.z), tow = t.phase === "coming" ? towAt(0) : t.phase === "working" ? t.tow || towAt(0) : towAt(1);
    if (w && t.phase !== "coming" && !w.gone) {
      // The wreck's end nearest the truck is the one hooked: lifted, and the car drawn up behind.
      // (Whichever end of it is towards the truck: one facing the other way is towed backwards.)
      const gap = D[2] / 2 + WD[2] / 2 + 0.9, to = behind(t, gap);
      w.rev ??= Math.abs(shortTurn(w.yaw, t.yaw)) > Math.PI / 2;
      const end = w.rev ? -1 : 1, yawTo = t.yaw + (w.rev ? Math.PI : 0), k = tow.draw;
      w.pose = tow.hooked ? { x: w.x + (to.x - w.x) * k, z: w.z + (to.z - w.z) * k, yaw: w.yaw + shortTurn(w.yaw, yawTo) * k, pitch: end * 0.16 * tow.lift, lift: 0.34 * tow.lift } : null;
    }
    G.lamps.forEach((l, k) => { l.position.set(t.x + (k ? 0.4 : -0.4) * Math.cos(t.yaw) - Math.sin(t.yaw) * 0.2, y + D[1] + 0.06, t.z - (k ? 0.4 : -0.4) * Math.sin(t.yaw) - Math.cos(t.yaw) * 0.2); l.rotation.y = t.yaw; });
    beacon(G.lamps, MAT.amber, MAT.steel, now, 1);
    if (t.phase === "gone") { drop(t.gear); t.gear = null; }
  }
  const shortTurn = (from, to) => ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

  // ---- each frame -------------------------------------------------------------------------------
  function step(dt, now, tsec) {
    const you = focus();
    for (const s of scenes) {
      if (s.cleared) continue;
      const far = Math.hypot(s.x - you.x, s.z - you.z), age = (now - s.t0) / 1000;
      s.near = far < 70;
      s.unseen = far > CRASH.leave_m && unseenAt(s.x, s.z) ? s.unseen + dt : 0;
      // Left behind: cleared at once, as it would have been.
      if (clearedUnseen({ far, unseen: s.unseen, age })) { finish(s, true); continue; }
      // What the books no longer have standing (cleared some other way) is gone from it.
      for (const [id, w] of s.wrecks) if (!w.gone && now - w.seen > 4000 && !w.truck) s.wrecks.delete(id);
      for (const [id, c] of s.casualties) if (!c.loaded && now - c.seen > 4000) s.casualties.delete(id);
      const wrecks = [...s.wrecks.values()].filter((w) => !w.gone), hurt = [...s.casualties.values()].filter((c) => !c.loaded);
      if (!s.called && age > CRASH.call_s && (wrecks.length || hurt.length)) { s.called = true; if (s.near) notify(hurt.length ? "Someone has rung for an ambulance." : "Someone has rung for a tow truck."); }
      if (s.called) {
        const facing = (w) => (w ? [-Math.sin(w.yaw), -Math.cos(w.yaw)] : null);
        if (hurt.length && !s.ambulance) s.ambulance = responder(s, "ambulance", CRASH.ambulance_from_m, `amb${s.rounds = (s.rounds || 0) + 1}`, now, facing(wrecks[0])) || { phase: "none", at: now };
        // (No way in for one: the hurt are taken as if it had come, after the time it would take.)
        if (s.ambulance?.phase === "none" && now - s.ambulance.at > 40_000) { clear({ people: hurt.map((c) => c.id) }); for (const c of hurt) c.loaded = true; s.ambulance = null; }
        // A truck a wreck: the first once the hurt are being seen to, the next a little after.
        const waiting = wrecks.filter((w) => !w.truck);
        const busy = s.ambulance && s.ambulance.phase === "coming";
        if (waiting.length && !busy && now - (s.lastTruck || 0) > 9000) {
          const w = waiting[0], t = responder({ ...s, x: w.x, z: w.z }, "tow_truck", CRASH.tow_from_m, `tow${s.trucks.length}`, now, facing(w));
          s.lastTruck = now;
          if (t) { t.wreck = w.id; w.truck = t.id; s.trucks.push(t); }
          else if (age > 60) { w.gone = true; clear({ vehicles: [w.id], shop: mechanicNear(w) }); }
        }
      }
      if (s.ambulance && s.ambulance.phase !== "none") { stepAmbulance(s, dt, now); if (s.ambulance.phase === "gone") s.ambulance = null; }
      for (const t of s.trucks) if (t.phase !== "gone") stepTruck(s, t, dt, now);
      // The block it is on, known shut while a wreck stands in it.
      if (wrecks.length && tsec - s.lastShut > CRASH.shut_every_s) { s.lastShut = tsec; shut(s.x, s.z, tsec + CRASH.shut_for_s); }
      const live = s.trucks.some((t) => t.phase !== "gone") || s.ambulance;
      if (!wrecks.length && !hurt.length && !live && age > 3) finish(s, false);
    }
    for (let i = scenes.length - 1; i >= 0; i -= 1) if (scenes[i].cleared && now - scenes[i].clearedAt > 5000) scenes.splice(i, 1);
  }
  //: A scene over. ``unseen``: nobody watched it cleared -- everything still in it goes at once.
  function finish(s, unseen) {
    if (unseen) {
      const vehicles = [...s.wrecks.values()].filter((w) => !w.gone), people = [...s.casualties.values()].filter((c) => !c.loaded).map((c) => c.id);
      // (Each car to the mechanic nearest where it stood.)
      for (const w of vehicles) clear({ vehicles: [w.id], shop: mechanicNear(w) });
      if (people.length) clear({ people });
    }
    drop(s.ambulance?.gear); for (const t of s.trucks) drop(t.gear);
    s.cleared = true; s.clearedAt = performance.now(); s.ambulance = null; s.trucks = [];
  }

  return {
    wreck, casualty, step, holds,
    //: Every material the scenes draw with (view.mjs readies their shaders while the city warms up).
    materials: Object.values(MAT),
    //: The ambulance crews on foot, for the crowd (in the paramedics' uniform: wardrobe.mjs DUTY).
    people() {
      const out = [];
      for (const s of scenes) {
        const a = s.ambulance;
        if (s.cleared || !a?.gear) continue;
        for (const m of a.gear.crew) if (m.visible) out.push({ id: `medic:${a.id}:${m.k}`, x: m.x, z: m.z, yaw: m.yaw, moving: m.moving, speed: m.moving ? (m.work === "carry" ? CREW.wheel_ms : CREW.walk_ms) : 0, work: m.work, move: m.move, moveKey: m.moveKey, moveWalks: m.moveWalks,
          activity: m.work === "treat" ? "seeing to the casualty" : m.work === "carry" ? "wheeling the stretcher" : m.work === "door" ? "at the ambulance's door" : "on a call", through: true, role: "paramedic",
          person: { id: `medic:${m.k}:${hash32(a.id, "crew", m.k) % 9973}`, name: m.k ? "Paramedic" : "EMT", role: "paramedic", age: 28 + (hash32(a.id, m.k) % 20), pace: 1.35 } });
      }
      return out;
    },
    //: The response vehicles on the street now, for the page to draw and the traffic to see.
    vehicles() { const out = [], shown = (v) => v.phase !== "gone" && (!street || v.out); for (const s of scenes) { if (s.cleared) continue; if (s.ambulance && s.ambulance.route && shown(s.ambulance)) out.push(s.ambulance); for (const t of s.trucks) if (shown(t)) out.push(t); } return out; },
    //: A wreck's place while a truck has it (drawn up behind the truck, its end lifted), or null.
    wreckPose(id) { for (const s of scenes) { const w = s.wrecks.get(id); if (w) { if (w.gone) return { hidden: true }; if (!w.pose) return null; const t = s.trucks.find((x) => x.wreck === id); if (t && t.phase === "leaving") { const D = dims.tow_truck || dims.pickup, WD = dims[w.model] || dims.sedan, to = behind(t, D[2] / 2 + WD[2] / 2 + 0.9); return { x: to.x, z: to.z, yaw: t.yaw + (w.rev ? Math.PI : 0), pitch: (w.rev ? -1 : 1) * 0.16, lift: 0.34 }; } return w.pose; } } return null; },
    //: A casualty's place while the crew has them (on the stretcher; ``hidden`` once inside), or null.
    casualtyPose(id) { for (const s of scenes) { const c = s.casualties.get(id); if (c) return c.loaded ? { hidden: true } : c.pose || null; } return null; },
    has: (id) => scenes.some((s) => !s.cleared && (s.wrecks.has(id) || s.casualties.has(id))),
    report: () => scenes.map((s) => ({ id: s.id, at: [Math.round(s.x), Math.round(s.z)], age: Math.round((performance.now() - s.t0) / 1000), wrecks: [...s.wrecks.values()].map((w) => ({ id: w.id, truck: w.truck, gone: w.gone })), casualties: [...s.casualties.values()].map((c) => ({ id: c.id, loaded: c.loaded })), ambulance: s.ambulance?.phase || null, ambAt: s.ambulance ? [+s.ambulance.x.toFixed(2), +s.ambulance.z.toFixed(2), +s.ambulance.yaw.toFixed(3)] : null, trucks: s.trucks.map((t) => t.phase), called: s.called, cleared: s.cleared })),
    clearAll() { for (const s of scenes) if (!s.cleared) finish(s, true); },
  };
}
