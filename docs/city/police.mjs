// The police on the street (2026-11-24): who calls them, the car that comes, the chase, the stop.
//
// law.mjs decides what is a crime and how it is caught; this is what you see of it.
//
//   A witness       -- a bystander as their temperament has it, weighed by how bad it was; the one
//                      you hurt, once you have gone -- takes out their phone (the "phone" clip) and
//                      talks. Ten seconds and it is through; come at them first and it is not.
//   The car         is the nearest of the city's patrols where it is on its round, else one out of
//                      the station: by the streets, siren wailing and lights going, faster than
//                      the traffic. Not there the moment it is called.
//   At the scene    it looks for you. In sight, on foot: the officer gets out and runs you down.
//                      Driving: it follows. Pull over and you are cited -- or, for something you
//                      can be arrested for, taken out of the car, handcuffed, walked to the patrol
//                      car's back door and put in, and driven off; once it is out of sight you are
//                      home, booked and released with a court date. Drive on and the officer, close
//                      enough, reads your plate. Get far enough away and they lose you.
//
// createPolice(api) is the view's (view.mjs passes what it needs); the decisions are law.mjs's.
import { callPlan, callStep, crimeOf, pickUnit, pursuitStep, sirenSpeed, stopOutcome } from "./law.mjs";
import { armedStep, caughtStep, cutAt, mayFire, partsFor, placeFor, roamTo, runPace } from "./chase.mjs";
import { policeSees, seesIt } from "./enforcement.mjs";
import { WAY, along, deepest, goOn, round, wayFrom } from "./way-through.mjs";

//: The car called to an arrest, pulled up at the kerb: looked for within ``reach_m`` of you, its
//: centre ``off_m`` out into the road from the kerb line (half a car's width and a hand), and its
//: rear door ``door_ahead_m`` behind the centre (the arrest's WAIT_DOOR) level with you.
export const KERB = { reach_m: 18, off_m: 1.15, door_ahead_m: -1.45 };
//: kerb {x, z, nx, nz} (n out of the road), you {x, z} -> {x, z, yaw}: the car's frame as
//: createPolice has it (ahead (-sin yaw, -cos yaw), its right side (cos yaw, -sin yaw)), the right
//: side towards the kerb.
export function carFromKerb(k, you) {
  const n = Math.hypot(k.nx, k.nz) || 1, nx = k.nx / n, nz = k.nz / n;
  const yaw = Math.atan2(-nz, nx), ax = -Math.sin(yaw), az = -Math.cos(yaw);
  // Along the kerb to level with you, then the rear door there.
  const along = (you.x - k.x) * ax + (you.z - k.z) * az - KERB.door_ahead_m;
  return { x: k.x - nx * KERB.off_m + ax * along, z: k.z - nz * KERB.off_m + az * along, yaw };
}
const OFFICERS = ["Ramirez", "Chen", "O'Brien", "Nguyen", "Okafor", "Kowalski", "Delgado", "Park", "Sullivan", "Haddad"];
const FIRST = ["Maria", "David", "Kevin", "Linh", "Grace", "Tom", "Ana", "Joon", "Erin", "Sami"];

//: Where along a polyline ``pts`` ([[x, z], ...], with cumulative lengths ``s``) distance ``d``
//: is: {x, z, yaw}.
export function alongTrail(pts, s, d) {
  if (pts.length < 2) return { x: pts[0][0], z: pts[0][1], yaw: 0 };
  d = Math.max(0, Math.min(s[s.length - 1], d));
  let i = 1;
  while (i < s.length - 1 && s[i] < d) i += 1;
  const a = pts[i - 1], b = pts[i], L = s[i] - s[i - 1] || 1, k = (d - s[i - 1]) / L;
  return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, yaw: Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) };
}
//: The light bar's flash at time ``t`` (s): [red, blue] 0..1 -- a double flash each side, the
//: sides taking turns (the "wig-wag" pattern of a modern bar), 1.6 times a second.
export function barFlash(t) {
  const u = (t * 1.6) % 1, pulse = (x) => (x % 0.25 < 0.09 ? 1 : 0);
  return u < 0.5 ? [pulse(u), 0] : [0, pulse(u - 0.5)];
}

//: An officer (or their car) looking this way: ahead of them, to either side, or right beside them. Never behind.
const NOTICE_MS = 2500;
const looksAt = (u, at) => { const dx = at.x - u.x, dz = at.z - u.z, L = Math.hypot(dx, dz); return L < 10 || (-Math.sin(u.yaw || 0) * dx - Math.cos(u.yaw || 0) * dz) / L > -0.17; };

export function createPolice(api) {
  const { THREE, R, group, notify, send, me, car, speedLimitAt, streets, alongRoute, lane, patrolCars, stationAt, exitCar, entering, placeAvatar, avatarVisible, homeAt, groundAt, fmt, faceYaw } = api;
  const L = R.law, D = L.dispatch, Q = L.pursuit, A = L.arrest;
  //: ``api.street()``: every vehicle in the street but these, and who is on foot in it. Given it, each car
  //: drives through them as a driver does (way-through.mjs); without it, down its lane as before.
  const guided = Boolean(api.street), onWay = (r, d, l) => (r.lead ? along(r, d, l, alongRoute) : alongRoute(r, d, l));
  const about = (u) => round(u, [...api.street(), ...[...units.values()].filter((q) => q !== u && inStreet(q)).map((q) => ({ id: q.id, x: q.x, z: q.z, yaw: q.yaw, model: "patrol", speed: q.v }))], api.dims);
  const inStreet = (u) => u.from !== "foot" && !(u.wait > 0);
  //: A step along its way (or ``poseAt``) at ``want`` m/s at most, through what is there.
  const onward = (u, dt, want, poseAt = (d) => onWay(u.route, d, lane), ends = u.route?.length ?? Infinity) => { u.model = "patrol"; return goOn(u, dt, { poseAt, want, near: about(u), dims: api.dims, ends, onRoad: api.onRoad }); };
  const nodeBy = (q, reach = 180) => streets()?.nearest(q.x, q.z, "drive", reach);
  function setOff(u, goal) { const w = wayFrom(streets(), u, goal, { lane }); if (w) { u.route = w; u.d = 0; u.aside = 0; u.goAside = 0; u.planned = 0; u.goal = goal; u.backs = 0; } return w; }
  //: Whether a building stands between two points (the page's line of sight): who saw what.
  const blocked = (ax, az, bx, bz) => Boolean(api.sightBlocked?.(ax, az, bx, bz));
  const crimes = [];          // offences waiting on a witness: {id, offence, kind, x, z, t0, victim, plate, considered, callers}
  const units = new Map();    // cars sent: id -> unit
  const hidden = new Set();   // the city's own patrol cars taken off their round while they answer
  let arrest = null, cuffs = null, pose = null;
  //: Several cars, each with a part (chase.mjs createChase, docs/171 section 7), where the page gives
  //: one; without it, a car a crime as before.
  const chase = api.chase || null, gun = { t: null };
  let pinned = null;
  const busy = () => new Set([...units.values()].map((u) => u.fromId));
  //: How long (ms) a caller points you out once their call is through.
  const POINT_MS = 2600;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const focus = () => (car.active ? car : me());
  const nameFor = (seed) => { let h = 0; for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `${FIRST[h % FIRST.length]} ${OFFICERS[(h >>> 5) % OFFICERS.length]}`; };

  // ---- what they saw, and who calls ---------------------------------------------------------
  //: An offence of yours just done (the world's record: {id, crime, severity}), where it was.
  //: ``victim``: the one it was done to ({id, name}: they may call); ``plate``: the car's; a patrol
  //: car near sees it itself.
  function crime(o, at, { victim = null, plate = null, alarm = false, unseenVictim = false } = {}) {
    if (!o?.id) return;
    const c = { id: o.id, offence: o.id, kind: o.crime, severity: o.severity, x: at.x, z: at.z, t0: performance.now(), victim, plate, alarm, considered: new Set(), callers: new Map(), reported: false, told: false };
    crimes.push(c);
    if (crimes.length > 8) crimes.shift();
    // A victim in a car (the other driver in a crash) calls from it: not drawn, but timed the same.
    if (victim && unseenVictim) { const plan = callPlan(R, c.kind, { role: "victim", seed: `${c.id}:victim` }); if (plan.calls) c.callers.set(`victim:${victim.id}`, { plan, unseen: true, name: victim.name, role: "victim" }); }
    // An officer who saw it: near, and in plain sight -- not round the corner of a block.
    const near = [...units.values(), ...patrolCars()].map((u) => ({ id: u.id, x: u.x, z: u.z, unit: units.has(u.id) })).find((u) => policeSees(R, u, at, { blocked }));
    // (In a chase of several: the officer must be looking that way, and it takes them a moment. chase.mjs)
    if (near && !chase) seenByPolice(c, near);
    else if (chase) { const u = [...units.values(), ...patrolCars(), ...onFoot()].find((q) => policeSees(R, q, at, { blocked }) && looksAt(q, at)); if (u) { c.eye = { id: u.id, at: performance.now() + NOTICE_MS }; } }
  }
  //: Seen by an officer: it is theirs at once -- reported, and after you from where they are.
  //: The city's officers walking their beat, near you (the sidecar tells of them).
  function onFoot() { return api.beat?.() || []; }
  function seenByPolice(c, u) {
    c.reported = true;
    // (Said once they have seen it, not while they may yet: chase.mjs.)
    if (chase) notify(u.foot ? `Officer ${u.name} saw that.` : "A police car saw that.");
    send("report_crime", { offence: c.offence, by: { kind: "police", name: u.foot ? u.name : nameFor(u.id) } }).catch(() => {});
    // (One on their beat radios it in: the cars come, if it was grave enough for any.)
    if (u.foot) { if (chase?.begin(c.severity, c)) sendOut(c); return; }
    const unit = units.get(u.id) || startUnit({ id: u.id, x: u.x, z: u.z, from: units.has(u.id) ? "unit" : "patrol" }, c, null);
    if (chase?.begin(c.severity, c)) sendOut(c);
    if (unit) { unit.offences.add(c.offence); unit.kinds.set(c.offence, c.kind); if (unit.phase === "coming" || unit.phase === "search" || unit.phase === "leaving") beginPursuit(unit); }
  }
  //: Speeding seen by a patrol car (enforcement.mjs witnessOf, the world's speed_camera): after you.
  function speeding(o, seen) {
    const c = { id: o.id, offence: o.id, kind: "speeding", severity: 1, x: focus().x, z: focus().z, t0: performance.now(), considered: new Set(), callers: new Map(), reported: true };
    const unit = units.get(seen.id) || startUnit({ id: seen.id, x: seen.x, z: seen.z, from: "patrol" }, c, null);
    if (unit) { unit.offences.add(o.id); unit.kinds.set(o.id, "speeding"); if (unit.phase !== "pursuit" && unit.phase !== "stop" && unit.phase !== "arrest") { beginPursuit(unit); notify("Lights and a siren behind you: a patrol car. Pull over (stop) -- or don't."); } }
  }
  //: The people near you, a frame on (the view's crowd loop): those who saw something of yours
  //: decide whether to call (law.mjs callPlan, by who they are and how bad it was), and a caller
  //: is drawn getting their phone out and talking. ``entry``: their frame's entry (moved, posed).
  //: People in an officer's way step aside (they walked straight through them: docs/71):
  //: id -> {dx, dz, k, until}, the step eased in and, once the officer is by, back.
  const yielding = new Map();
  function giveWay(id, entry, dt) {
    let y = yielding.get(id);
    for (const u of units.values()) {
      const o = u.officer;
      if (!o || !o.moving) continue;
      // (yaw = atan2(-dx, -dz) of the way they go: ahead is (-sin, -cos).)
      const fx = -Math.sin(o.yaw), fz = -Math.cos(o.yaw), rx = entry.x - o.x, rz = entry.z - o.z;
      const ahead = rx * fx + rz * fz, side = rx * fz - rz * fx;
      if (ahead > -0.3 && ahead < 2.6 && Math.abs(side) < 0.95) {
        const sgn = side >= 0 ? 1 : -1, push = 1.0 - Math.abs(side);
        y = { dx: fz * sgn * push, dz: -fx * sgn * push, k: y?.k || 0, until: performance.now() + 1200, ox: o.x, oz: o.z };
        yielding.set(id, y);
      }
    }
    if (!y) return false;
    const out = performance.now() < y.until;
    y.k += ((out ? 1 : 0) - y.k) * Math.min(1, dt * (out ? 7 : 2));
    if (!out && y.k < 0.03) { yielding.delete(id); return false; }
    entry.x += y.dx * y.k; entry.z += y.dz * y.k;
    if (out) { entry.activity = "stepping out of the officer's way"; entry.yaw = Math.atan2(-(y.ox - entry.x), -(y.oz - entry.z)); }
    return true;
  }
  function personFrame(id, entry, mindOf, dt, down = false, phone = null) {
    if (units.size && !down) giveWay(id, entry, dt);
    if (!crimes.length) return false;
    let mind = null;
    const you = focus();
    let posed = false;
    for (const c of crimes) {
      if (c.reported) continue;
      if (!c.considered.has(id) && Math.hypot(entry.x - c.x, entry.z - c.z) < R.enforcement.witness.person.range_m && performance.now() - c.t0 < 30_000) {
        c.considered.add(id);
        const role = c.victim && String(c.victim.id) === String(id) ? "victim" : "bystander";
        // Only one who saw it may call it in (enforcement.mjs seesIt: looking that way or near
        // enough to hear, no building between, not indoors): everyone within 24 m could, behind
        // a wall or facing away.
        const saw = role === "victim" || seesIt(R, { x: entry.x, z: entry.z, yaw: entry.yaw, indoors: entry.indoors, down }, c, { blocked });
        if (saw && c.callers.size < 3) {
          mind ||= typeof mindOf === "function" ? mindOf() : mindOf;
          const plan = callPlan(R, c.kind, { role, temperament: mind, alarm: c.alarm, fought: role === "victim", seed: `${c.id}:${id}`, phone: role === "victim" && c.victim?.phone != null ? c.victim.phone : phone });
          if (plan.calls) c.callers.set(id, { plan, name: entry.person?.name || "someone", role });
        }
      }
      const k = c.callers.get(id);
      if (k && down) k.down = true;
      if (!k || down) continue;
      k.drawn = performance.now();
      const d = Math.hypot(entry.x - you.x, entry.z - you.z), was = k.plan.state;
      callStep(R, k.plan, dt, { attacker_m: d });
      if (k.plan.state === "phone" || k.plan.state === "talking") {
        k.at ||= { x: entry.x, z: entry.z };
        // (Nobody rings at arm's length from whoever they are ringing about: a few steps off first. Stood there, no call ever began.)
        if (api.stepAway && k.plan.state === "phone" && d < 7) {
          const L = d || 1, s = api.stepAway(k.at, (entry.x - you.x) / L, (entry.z - you.z) / L, 2.6 * dt);
          Object.assign(entry, { x: k.at.x, z: k.at.z, yaw: Math.atan2(-s.x, -s.z), moving: true, speed: 2.6, activity: "getting away to call" }); posed = true; continue;
        }
        entry.x = k.at.x; entry.z = k.at.z; entry.moving = false; entry.gesture = { kind: "phone", f: 0.5 };
        entry.activity = k.plan.state === "talking" ? "calling 911" : "getting their phone out";
        entry.yaw = Math.atan2(-(you.x - entry.x), -(you.z - entry.z));
        posed = true;
        if (was !== k.plan.state && k.plan.state === "phone" && d < 60 && !c.told) { c.told = true; notify(k.role === "victim" ? `${k.name} has their phone out: they're calling the police.` : "Someone who saw it has their phone out."); }
        if (was === "talking" && k.plan.state === "phone" && d < 4) notify("You came at them: the call is cut off. They'll try again.");
      }
      if (k.plan.state === "reported") {
        if (!c.reported) k.pointUntil = performance.now() + POINT_MS;
        report(c, k);
      }
      // Through to 911, they point you out (Kimodo's Point) for a moment, if you are in sight.
      if (!down && k.pointUntil > performance.now() && Math.hypot(entry.x - you.x, entry.z - you.z) < 40) {
        entry.moving = false; entry.gesture = { kind: "point", f: 1 }; entry.yaw = Math.atan2(-(you.x - entry.x), -(you.z - entry.z));
        entry.activity = "pointing you out"; posed = true;
      }
    }
    return posed;
  }
  //: Callers no one draws (a driver in their car, or whoever you have left behind with their phone
  //: out: running off does not end their call): timed the same, from where it happened.
  function stepUnseen(dt) {
    const you = focus();
    for (const c of crimes) if (c.eye && !c.reported && performance.now() > c.eye.at) { const u = [...units.values(), ...patrolCars(), ...onFoot()].find((q) => q.id === c.eye.id); c.eye = null; if (u) seenByPolice(c, { id: u.id, x: u.x, z: u.z, foot: Boolean(u.foot), name: u.name }); }
    for (const c of crimes) for (const k of c.callers.values()) if ((k.unseen || (chase && !k.down && (k.role === "victim" || k.plan.state !== "waiting") && performance.now() - k.drawn > 1500)) && !c.reported) {
      callStep(R, k.plan, dt, { attacker_m: Math.hypot(you.x - c.x, you.z - c.z) });
      if (k.plan.state === "reported") report(c, k);
    }
  }
  async function report(c, k) {
    if (c.reported) return;
    c.reported = true;
    const fled = Math.hypot(focus().x - c.x, focus().z - c.z) > 40;
    const r = await send("report_crime", { offence: c.offence, by: { kind: k.role === "victim" ? "victim" : "witness", name: k.name }, call_s: k.plan.talked_s, plate: c.plate || null, fled });
    if (!r.ok) return;
    if (r.mailed) { notify(`${k.role === "victim" ? "The other driver" : "A witness"} gave 911 your plate: a ${fmt(r.mailed)} notice is in the post.`); return; }
    if (r.dispatch && chase) {
      // (Said once: a second call while they are after you already only makes it longer.)
      const already = chase.state.on;
      if (chase.begin(c.severity, c)) { if (!already) notify("You have been reported to the police."); sendOut(c); }
      // (Too small a thing for a car: what they know of you comes by post.)
      else send("police_lost", { offences: [c.offence] }).catch(() => {});
      return;
    }
    if (r.dispatch) dispatch(c);
  }

  // ---- the car that comes -------------------------------------------------------------------
  function routeBetween(a, b) {
    const s = streets();
    if (!s) return null;
    const na = s.nearest(a.x, a.z, "drive", 220), nb = s.nearest(b.x, b.z, "drive", 180);
    if (na === null || na === undefined || nb === null || nb === undefined) return null;
    if (na === nb) return null;
    return s.route(na, nb, "drive");
  }
  function startUnit(from, c, route) {
    if (units.has(from.id)) return units.get(from.id);
    const u = { id: from.id === "patrol:station" ? `patrol:unit:${c.id}` : from.id, fromId: from.id, from: from.from, name: nameFor(from.id), phase: "coming", route, d: 0, v: 0,
      x: from.x, z: from.z, yaw: from.yaw || 0, siren: true, offences: new Set([c.offence]), kinds: new Map([[c.offence, c.kind]]), crime: c, t: 0, officer: null, P: null, trail: null, plateRead: false };
    units.set(u.id, u);
    if (from.from === "patrol") {
      hidden.add(from.id);
      // (On its way from where it is, not from the corner nearest it: two called in together both began at the one corner.)
      if (guided) { if (chase?.state.on) u.route = null; else setOff(u, nodeBy(c)) || (u.route = route); }
      else if (chase && route) { let at = 0, gap = Infinity; for (let d = 0; d <= Math.min(route.length, 160); d += 4) { const g = dist(alongRoute(route, d, lane), u); if (g < gap) { gap = g; at = d; } } if (gap <= 12) u.d = at; }
    }
    return u;
  }
  //: A call through: the nearest patrol from where it is, by the streets to the scene.
  function dispatch(c) {
    for (const u of units.values()) if (u.crime === c || u.offences.has(c.offence)) return u;
    const at = { x: c.x, z: c.z };
    const pick = pickUnit(patrolCars(), at, stationAt(), busy());
    if (!pick) return null;
    const route = routeBetween(pick, at);
    if (!route) return null;
    const u = startUnit({ id: pick.id, x: pick.x, z: pick.z, from: pick.from }, c, route);
    notify(`A patrol car is on its way, siren on (${Math.round(route.length / 10) * 10} m off).`);
    return u;
  }
  //: As many cars as the chase wants, the nearest patrols first, then out of the station one behind another.
  function sendOut(c) {
    const at = { x: c.x, z: c.z };
    for (const u of units.values()) if (u.phase === "leaving" && !u.lost) { u.phase = "coming"; u.siren = true; u.route = null; }
    for (let k = 0; k < 8 && inChase().length < chase.due(); k += 1) {
      const pick = pickUnit(patrolCars(), at, stationAt(), busy());
      if (!pick) return;
      const route = routeBetween(pick, at), own = pick.from === "station", behind = [...units.values()].filter((u) => u.from === "station").length;
      if (!route && own) return;
      const u = startUnit({ ...pick, id: own ? `patrol:unit:${c.id}:${(chase.state.sent = (chase.state.sent || 0) + 1)}` : pick.id }, c, route);
      u.wait = own ? behind * 3 : 0;
      if (guided && own) { const p = alongRoute(route, 0.01, lane); u.x = p.x; u.z = p.z; u.yaw = p.yaw; u.wait = Math.max(0.1, u.wait); }
    }
    for (const u of inChase()) { u.offences.add(c.offence); u.kinds.set(c.offence, c.kind); }
  }
  const inChase = () => [...units.values()].filter((u) => u.phase !== "leaving" && u.phase !== "stop" && u.from !== "foot");
  function beginPursuit(u) {
    const you = focus();
    u.phase = "pursuit"; u.P = { t: 0, plate_s: 0, far_s: 0, still_s: 0, plate: u.plateRead }; u.siren = true;
    u.trail = { pts: [[u.x, u.z], [you.x, you.z]], s: [0, Math.hypot(you.x - u.x, you.z - u.z)] };
    if (car.active && !(guided && chase?.state.on)) { u.d = 0; u.route = null; u.aside = 0; }   // (on foot it drives on by the way it is on)
  }
  //: A way to you taken up from where the car already is. A way starts at the corner nearest it, so
  //: taken up from its start every 2.5 s the car went back to that corner each time, and on a long
  //: block never came: you stood there and it "lost" you. One that does not pass by the car waits
  //: till the car is at the end of the way it is on.
  const JOIN = { step_m: 4, near_m: 12 };
  function reroute(u, you, ended) {
    if (guided) {
      const goal = nodeBy(you); if (goal === null || goal === undefined) return;
      // (The same corner still, and not at the end of the way there: on as it is. Shut in time after time: round another way.)
      if (u.route && goal === u.goal && !ended && !(u.backs > 5)) return;
      if (u.route && goal === u.goal && ended && dist(u, streets().nodes?.[goal] || you) < 25) return;
      setOff(u, goal); return;
    }
    const next = routeBetween(u, you);
    if (!u.route) { u.route = next; u.d = 0; return; }
    if (!next) return;
    let at = 0, gap = Infinity;
    for (let d = 0; d <= next.length; d += JOIN.step_m) { const g = dist(alongRoute(next, d, lane), u); if (g < gap) { gap = g; at = d; } }
    if (gap <= JOIN.near_m || ended) { u.route = next; u.d = gap <= JOIN.near_m ? at : 0; }
  }
  function addTrail(u, p) {
    const T = u.trail, last = T.pts[T.pts.length - 1], step = Math.hypot(p.x - last[0], p.z - last[1]);
    if (step < 1.5) return;
    T.pts.push([p.x, p.z]); T.s.push(T.s[T.s.length - 1] + step);
    // (What is well behind the car is let go: the trail stays short however long the chase.)
    if (T.pts.length > 400) { const cut = 100, s0 = T.s[cut]; T.pts.splice(0, cut); T.s.splice(0, cut); for (let i = 0; i < T.s.length; i += 1) T.s[i] -= s0; u.d = Math.max(0, u.d - s0); }
  }
  //: A way off from where the car is, 300-500 m by the streets (null where there is none).
  function routeAway(u) {
    for (let k = 0; k < 8; k += 1) {
      const ang = k * 0.8 + u.t, to = { x: u.x + Math.cos(ang) * 420, z: u.z + Math.sin(ang) * 420 }, r = guided ? wayFrom(streets(), u, nodeBy(to), { lane }) : routeBetween(u, to);
      if (r && r.length >= 120) return r;
    }
    return null;
  }
  function leave(u) {
    u.phase = "leaving"; u.siren = false; u.officer = null;
    const route = routeAway(u);
    if (!route) { done(u); return; }
    u.route = route; u.d = 0; u.goal = null; u.aside = 0; u.goAside = 0; u.planned = 0; u.v = guided ? u.v : Math.max(u.v, 3);
  }
  function done(u) { units.delete(u.id); hidden.delete(u.fromId); dropDoors(u); }

  //: Each car a frame on: by the route (coming, leaving), along your trail (a chase), stopped.
  function stepUnit(u, dt) {
    u.t += dt;
    const you = focus();
    if (chase?.state.on && ["coming", "search", "pursuit"].includes(u.phase)) { chaseUnit(u, dt); return; }
    if (u.phase === "coming" || u.phase === "leaving") {
      const R0 = u.route, left = R0.length - u.d;
      const limit = speedLimitAt(u.x, u.z);
      const want = Math.min(u.phase === "coming" ? sirenSpeed(R, limit) : limit, Math.max(2, left / 1.4));
      if (guided) { onward(u, dt, want); if (u.backs > 5) { const w = u.phase === "leaving" ? routeAway(u) : null; if (w) { u.route = w; u.d = 0; u.aside = 0; } u.backs = 0; } } else {
      u.v += Math.max(-8 * dt, Math.min(4 * dt, want - u.v));
      u.d = Math.min(R0.length, u.d + Math.max(0, u.v) * dt);
      const p = alongRoute(R0, u.d, lane);
      u.x = p.x; u.z = p.z; u.yaw = p.yaw; }
      const sees = dist(u, you) < D.sees_m;
      if (u.phase === "coming" && sees && u.crime && !u.lost) { beginPursuit(u); return; }
      if (left <= 0.5) {
        if (u.phase === "leaving") { done(u); return; }
        u.phase = "search"; u.v = 0; u.t = 0;
        if (dist(u, you) < 120) notify("The patrol car has pulled up where it happened.");
      }
    } else if (u.phase === "search") {
      // (Still where it happened, you are pointed out: the car stops at a corner, and on a long block
      // you were out of its sight there, stood in the middle of the street.)
      const there = u.crime && dist(u, you) < D.search_m && dist(you, u.crime) < D.sees_m / 2;
      if (dist(u, you) < D.sees_m || there) { beginPursuit(u); return; }
      if (u.t > D.search_s) lost(u);
    } else if (u.phase === "pursuit") pursue(u, dt);
    else if (u.phase === "stop") stopped(u, dt);
  }
  //: One of several, by its part: the one behind keeps to your trail; the rest go by the streets to the
  //: next one over, to a crossing ahead, or in on you. Out of sight, all go round where you were last
  //: seen -- or, not found yet, to where it was reported and then round that.
  function chaseUnit(u, dt) {
    const S = chase.state, you = focus(), driving = car.active, known = S.found && S.unseen_s < 3;
    // (Out of the station one behind another, each when there is room for it in the street.)
    if (u.wait > 0) { u.wait -= dt; if (guided && u.wait <= 0 && deepest({ id: u.id, model: "patrol" }, u, about(u), api.dims, 1.5).worst > 0) u.wait = 0.5; return; }
    if (pinned?.u === u) { u.v = 0; return; }
    if (known && u.phase !== "pursuit") beginPursuit(u);
    if (u.officer) { onFootAfter(u, dt, known); return; }
    // (The car stops first, and the door has to open: nobody is in front of you all at once.)
    if (known && !driving && (u.opening !== undefined ? dist(u, you) < R.law.chase.give_up_m : mayGetOut(u, you))) {
      u.opening ??= 0; u.v = Math.max(0, u.v - 9 * dt);
      if (u.v > 0 && u.route && guided) onward(u, dt, 0); else if (u.v > 0 && u.route) { u.d = Math.min(u.route.length, u.d + u.v * dt); const p = alongRoute(u.route, u.d, lane); u.x = p.x; u.z = p.z; u.yaw = p.yaw; } else u.v = 0;
      if (u.v === 0 && (u.opening += dt) > R.law.chase.door_s) { u.opening = undefined; getOut(u); }
      return;
    }
    u.opening = undefined;
    if (known && driving && u.part === "behind" && (!guided || onYourTail(u, you))) { pursue(u, dt); return; }
    if (!known && u.phase === "pursuit") { u.phase = "search"; u.siren = true; u.trail = null; u.turn = 0; u.route = null; }
    if (u.onTrail) { u.onTrail = false; u.trail = null; u.route = null; }
    let to;
    const cutting = known && driving && u.part !== "behind" && Math.abs(car.speed) >= 5;
    if (cutting && u.cut && S.t < u.cut.till) to = u.cut;
    else if (cutting && (to = cutAt(R, streets(), u.part, { x: you.x, z: you.z, yaw: you.yaw, speed: car.speed, driving }, u))) u.cut = { ...to, till: S.t + 3 };
    else if (known) to = placeFor(u.part, { x: you.x, z: you.z, yaw: driving ? you.yaw : S.way ?? you.yaw, speed: driving ? car.speed : S.pace || 0, driving }, u.place, S.t < R.law.chase.least_s);
    else if (!S.found && !u.reached) { to = S.about; if (dist(u, S.about) < 45 || (u.route && u.route.length - u.d < 3)) { u.reached = true; u.route = null; } }
    else { if (!u.route || u.route.length - u.d < 6) u.turn = (u.turn || 0) + 1; to = roamTo(R, S.seen || S.about, u.place, u.turn || 0); to = api.mainRoad?.(to.x, to.z) || to; }
    drive(u, to, dt);
    // (Got ahead of you in your car, it stands across the road.)
    const cut = known && driving && u.part !== "behind" && u.route && u.route.length - u.d < 9 && dist(u, you) < 110;
    if (guided) { if (cut && u.v < 2) { const a = Math.min(1.15, (u.across || 0) + 0.9 * dt), yaw = onWay(u.route, u.d, lane).yaw + a, near = about(u); if (deepest(u, { x: u.x, z: u.z, yaw }, near, api.dims).worst <= WAY.touch_m) { u.across = a; } if (u.across) u.yaw = onWay(u.route, u.d, lane).yaw + u.across; } else u.across = 0; return; }
    u.across = (u.across || 0) + ((cut ? 1.15 : 0) - (u.across || 0)) * Math.min(1, dt * 1.6); if (u.across > 0.01) u.yaw += u.across;
  }
  //: Whether it may take to your trail: behind you with you in front of it and nothing between, not turned about on the spot.
  function onYourTail(u, you) {
    if (u.trail && u.onTrail) return true;
    const dx = you.x - u.x, dz = you.z - u.z, L = Math.hypot(dx, dz) || 1, ahead = (-Math.sin(u.yaw) * dx - Math.cos(u.yaw) * dz) / L;
    if (L > 45 || ahead < 0.85 || blocked(u.x, u.z, you.x, you.z)) return false;
    beginPursuit(u); u.onTrail = true; u.d = 0; u.aside = 0; u.goAside = 0; u.planned = 0; return true;
  }
  //: Whether this car's officer gets out now: near you, on foot, so many already are, one after another.
  function mayGetOut(u, you) {
    const C = R.law.chase, S = chase.state, out = [...units.values()].filter((q) => (q.officer || q.opening !== undefined) && q !== u && q.phase !== "leaving").length;
    return dist(u, you) < C.out_at_m && out < C.on_foot && (!out || S.t - (S.out_t ?? -1e9) > C.out_every_s) && S.t >= (u.rested || 0);
  }
  function getOut(u) {
    chase.state.out_t = chase.state.t; u.v = 0; u.hand = {};
    u.officer = { x: u.x + Math.cos(u.yaw) * 1.1, z: u.z - Math.sin(u.yaw) * 1.1, yaw: u.yaw, moving: true, run: true, ran: 0, back: false };
    notify(`"Police! Stop right there!" An officer is out of the car and after you.`);
  }
  //: An officer out of the car and after you: straight at you where nothing is between, else the way you
  //: went (the last of it they can see to), never through a wall. Out of sight, on to where you were last
  //: seen, a look about, and back to the car, which comes for them.
  function onFootAfter(u, dt, known) {
    const C = R.law.chase, S = chase.state, o = u.officer, you = focus(), driving = car.active, clear = (q) => !blocked(o.x, o.z, q.x, q.z);
    const gap = dist(o, you), sees = known && !driving && clear(you);
    // (Left behind, or run out: back to the car. Come within a few steps of them again and they are after you.)
    if (driving || ((gap > C.give_up_m || o.ran > C.tire_s && gap > 7) && !o.back)) o.back = true;
    else if (o.back && sees && gap < 7) { o.back = false; o.ran = Math.min(o.ran, C.tire_s * 0.7); }
    if (o.back) {
      o.gesture = null; o.look = 0; drive(u, o, dt);
      if (dist(o, u) < 3.2) { u.officer = null; u.rested = S.t + C.rest_s; return; }
      // (To the car, which comes as near as the streets go. Nobody is taken away while you can see them.)
      if (dist(o, u) < 60 || u.v < 0.5) goOnFoot(o, u, 3.2, dt); else { o.moving = false; o.run = false; }
      if ((o.waits = (o.waits || 0) + dt) > 14 && (dist(o, you) > D.sees_m || !clear(you))) { u.officer = null; u.rested = S.t + C.rest_s; }
      return;
    }
    u.v = 0; o.waits = 0;
    if (!sees) {
      o.gesture = null; (u.hand ||= {}).on = 0;
      // The way you went, as they last knew it: the furthest of it they can see to.
      const T = S.trail || [];
      if (!o.to || dist(o, o.to) < 0.8 || (o.think = (o.think || 0) - dt) <= 0) { o.think = 0.5; o.to = null; for (let k = T.length - 1; k >= Math.max(0, T.length - 60) && !o.to; k -= 1) if (T[k].t >= (o.past || -1) && clear(T[k])) { o.to = T[k]; o.past = T[k].t; } o.to ||= S.seen; }
      if (o.to && dist(o, o.to) > 0.8) { o.ran += dt; goOnFoot(o, o.to, runPace(R, o.ran, chase.state.runs), dt); }
      else { o.moving = false; o.run = false; o.yaw += dt * 0.9; if ((o.look = (o.look || 0) + dt) > C.look_s) { o.look = 0; o.back = true; } }
      return;
    }
    o.to = null; o.look = 0; o.past = S.t;
    // (Someone armed is closed in on and held under aim from a few metres, not run into.)
    const short = S.covering ? C.near_m - 2 : 0;
    if (S.aiming || (S.covering && gap < C.near_m)) { o.yaw = Math.atan2(-(you.x - o.x), -(you.z - o.z)); o.moving = false; o.run = false; o.gesture = { kind: "aim", f: 1 }; return; }
    o.gesture = null;
    if (gap > short + 0.6) { o.ran += dt; goOnFoot(o, you, runPace(R, o.ran, S.runs), dt, gap - short); } else { o.moving = false; o.run = false; o.ran = 0; }
    const c = pinned || arrest ? null : caughtStep(R, (u.hand ||= {}), dt, { gap_m: dist(o, you), pace: S.pace, early: S.t < C.least_s, past: S.t - C.least_s });
    if (c === "shout" && !(S.t < (S.shouted || 0))) { S.shouted = S.t + 6; notify(`Officer ${u.name}: "Down on the ground! Now!"`); }
    if (c === "held") { pinned = { u, at: { x: you.x, z: you.z, yaw: you.yaw || 0 } }; notify(`Officer ${u.name} has you on the ground.`); }
  }
  function goOnFoot(o, to, pace, dt, most = Infinity) {
    const d = dist(o, to) || 1;
    // (At a run they come round, they do not turn on the spot: a step aside is worth something.)
    const want = Math.atan2(-(to.x - o.x), -(to.z - o.z)), off = Math.atan2(Math.sin(want - (o.way ?? want)), Math.cos(want - (o.way ?? want))), fast = pace > 2.5 ? R.law.chase.turn_rad_s * dt : 9;
    o.way = (o.way ?? want) + Math.max(-fast, Math.min(fast, off)); const slow = Math.abs(off) > 0.5 ? Math.max(0.25, Math.cos(Math.min(1.5, Math.abs(off)))) : 1;
    const st = Math.min(pace * slow * dt, d, most), way = { x: -Math.sin(o.way), z: -Math.cos(o.way) }, w = api.stepAway ? api.stepAway(o, way.x, way.z, st) || way : way;
    if (!api.stepAway) { o.x += way.x * st; o.z += way.z * st; }
    o.yaw = Math.atan2(-w.x, -w.z); o.moving = st > 1e-4; o.run = pace > 2.5;
  }
  //: How you are going, and the way you went while they knew it (a point a metre and a half).
  function followed(dt, known) {
    const S = chase.state, you = focus();
    // (Over the last second, not from one step to the next: on a busy machine where you are comes in jumps, and step by
    // step that was a sprint, a stop and a sprint: every runner was taken in his first minute, 2026-12-25.)
    const T0 = (S.steps ||= []); T0.push([S.t, you.x, you.z]); while (T0.length > 2 && T0[1][0] <= S.t - 1) T0.shift();
    const [t0, x0, z0] = T0[0], gone = S.t - t0;
    if (gone > 0.25) { let m = 0; for (let k = 1; k < T0.length; k += 1) m += Math.hypot(T0[k][1] - T0[k - 1][1], T0[k][2] - T0[k - 1][2]); const v = Math.min(40, m / gone); S.pace = v;   // (the ground covered: back and forth between two of them is running too)
      if (v > 3 && v < 9 && !car.active) S.runs = (S.runs || v) + (v - (S.runs || v)) * Math.min(1, dt / 2.5); if (Math.hypot(you.x - x0, you.z - z0) > gone) S.way = Math.atan2(-(you.x - x0), -(you.z - z0)); }
    if (!known) return;
    const T = (S.trail ||= []), l = T[T.length - 1]; if (!l || dist(l, you) > 1.5) { T.push({ x: you.x, z: you.z, t: S.t }); if (T.length > 400) T.splice(0, 100); }
  }
  //: By the streets to ``to``, its siren on, round whoever is in the way.
  function drive(u, to, dt) {
    u.reroute = (u.reroute || 0) - dt;
    const ended = Boolean(u.route) && u.route.length - u.d < 6;
    if (u.reroute <= 0 || !u.route || ended) { u.reroute = 2.5; reroute(u, to, ended); }
    if (!u.route) { u.v = 0; return; }
    const left = u.route.length - u.d, way = guided ? null : api.inTheWay?.(u) || null;
    // (Something ahead: out round it, or, where there is no room, down to its pace.)
    u.aside = (u.aside || 0) + ((way ? way.side : 0) - (u.aside || 0)) * Math.min(1, dt * 2.2);
    // (After someone in a car: as fast as it goes, and round the corners as a car can.)
    const flat = chase.state.found && chase.state.unseen_s < 3 && car.active, a = flat ? onWay(u.route, u.d + 2, 0) : null, b = flat ? onWay(u.route, Math.min(u.route.length, u.d + 16), 0) : null, turn = flat ? Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))) : 0;
    const most = flat ? (turn > 0.25 ? Math.max(7, Math.sqrt(R.law.chase.corner_ms2 * 14 / turn)) : R.law.chase.car_ms) : sirenSpeed(R, speedLimitAt(u.x, u.z));
    if (guided) { onward(u, dt, Math.min(most, Math.max(0, left / 1.4))); return; }
    // (Another of them just ahead, going the same way: behind it, not in it.)
    let behind = Infinity;
    if (chase) for (const q of units.values()) { if (q === u || q.wait > 0 || Math.cos(q.yaw - u.yaw) < 0.5) continue; const dx = q.x - u.x, dz = q.z - u.z, on = -dx * Math.sin(u.yaw) - dz * Math.cos(u.yaw), off = Math.abs(dx * Math.cos(u.yaw) - dz * Math.sin(u.yaw)); if (off < 2 && on < 14 && (on > 0.5 || (on > -0.5 && q.id < u.id))) behind = Math.min(behind, Math.max(0, on - 6.5) * 1.5); }
    const want = Math.min(most, Math.max(0, left / 1.4), way?.pace ?? Infinity, behind);
    u.v += Math.max(-9 * dt, Math.min(5 * dt, want - u.v));
    u.d = Math.min(u.route.length, u.d + Math.max(0, u.v) * dt);
    const p = alongRoute(u.route, u.d, lane);
    u.x = p.x + Math.cos(p.yaw) * u.aside; u.z = p.z - Math.sin(p.yaw) * u.aside; u.yaw = p.yaw;
  }
  //: The chase a frame on: who sees you, who does what, whether they shoot, whether you are away.
  function chaseFrame(dt) {
    const S = chase.state, you = focus(), all = inChase();
    if (!S.on) return;
    followed(dt, S.found && S.unseen_s < 3);
    if (arrest || pinned) { if (arrest) endChase(false); return; }
    const eye = (u) => u.officer || u, sees = all.filter((u) => !(u.wait > 0) && dist(eye(u), you) < (car.active ? D.sees_m * (S.found ? 1.7 : 1) : S.found ? R.law.chase.sees_foot_m : D.sees_m) && (S.found || looksAt(eye(u), you)) && !blocked(eye(u).x, eye(u).z, you.x, you.z)).sort((a, b) => dist(eye(a), you) - dist(eye(b), you));
    if (sees.length && !S.found) notify("They have seen you.");
    const parts = partsFor(all.length); [...all].sort((a, b) => (b.part === "behind" ? 1 : 0) - (a.part === "behind" ? 1 : 0) || dist(a, you) - dist(b, you)).forEach((u, k) => { u.part = parts[k]; u.place = k; });
    if (all.length < chase.due() && all.length && (S.refill = (S.refill || 0) + dt) > 2) { S.refill = 0; sendOut({ ...all[0].crime, x: S.about.x, z: S.about.z }); }
    const armed = Boolean(api.armed?.());
    // (Whoever may fire is an officer out of the car, never the car: one 24 m off with nobody out of it did.)
    const now = { armed, severity: S.severity, attacked: S.attacked }, by = sees.find((u) => u.officer) || null;
    const did = armedStep(R, gun, dt, { ...now, sees: Boolean(by) && !car.active, gap_m: by ? dist(by.officer, you) : Infinity });
    S.covering = !car.active && mayFire(R, now);
    S.aiming = gun.t !== null && gun.t !== undefined;
    if (did === "call") notify(`Officer ${by.name}: "Put it down! Down on the ground!"`);
    if (did === "warn") { notify(`Officer ${by.name}: "Drop it!"`); api.warned?.(by); }
    if (did === "fire") { api.fired?.(by); endChase(false); return; }
    if (chase.step(dt, { sees: sees.length ? you : null, there: all.some((u) => u.reached || dist(u, S.about) < 45) }) === "away") {
      const offences = [...new Set(all.flatMap((u) => [...u.offences]))];
      endChase(true); notify("You got away."); api.away?.();
      if (offences.length) send("police_lost", { offences }).then((r) => {
        if (!r.ok || !r.named?.length) return;
        const door = r.named.filter((n) => n.door), sent = r.named.find((n) => !n.door);
        if (door.length) api.door?.(door); else notify(sent.item ? "Your weapon was traced to you: a summons will follow." : "The police have your description: a summons will follow.");
      });
    }
  }
  function endChase(all) { chase.end(); gun.t = null; gun.called = false; for (const u of units.values()) if (u !== arrest && u !== pinned?.u && (all || u.phase !== "stop")) { u.lost = true; leave(u); } }
  //: Held down on the ground, an officer over you, till it is three seconds: then the arrested shot.
  function pinnedFrame(dt) {
    if (!pinned) return;
    const { u, at } = pinned, o = u.officer;
    if (!o) { pinned = null; return; }
    placeAvatar(at.x, groundAt(at.x, at.z), at.z, at.yaw);
    if (caughtStep(R, u.hand, dt, { gap_m: 0 }) === "pinned") { pinned = null; pose = null; u.phase = "stop"; u.stop = { outcome: "arrest", step: "cuff", t: 0 }; arrest = u; endChase(false); book(u); cutAway(u); return; }
    o.x = at.x + Math.cos(at.yaw) * 0.55; o.z = at.z - Math.sin(at.yaw) * 0.55; o.yaw = Math.atan2(-(at.x - o.x), -(at.z - o.z)); o.moving = false; o.run = false; o.work = "treat"; o.gesture = null;
    pose = { kind: "pinned", f: 1 };
  }
  //: Your hands up of your own accord: whoever is near takes it.
  function surrender() {
    if (!chase?.state.on || arrest || pinned || car.active) return false;
    const you = me(), u = inChase().filter((q) => dist(q.officer || q, you) < 45).sort((a, b) => dist(a.officer || a, you) - dist(b.officer || b, you))[0];
    if (!u) return false;
    startStop(u, true); return true;
  }
  function pursue(u, dt) {
    const you = focus(), driving = car.active;
    addTrail(u, you);
    const T = u.trail, end = T.s[T.s.length - 1], gap = end - u.d;
    if (driving && u.officer) { u.officer = null; }
    if (!driving && !u.officer) {
      // You on foot: the car by the streets to the nearest of them to you, then the officer out.
      u.reroute = (u.reroute || 0) - dt;
      const ended = Boolean(u.route) && u.route.length - u.d < 6;
      if (u.reroute <= 0 || !u.route || ended) { u.reroute = 2.5; reroute(u, you, ended); }
      const left = u.route ? u.route.length - u.d : 0;
      if (u.route && left > 1 && guided) onward(u, dt, Math.min(sirenSpeed(R, speedLimitAt(u.x, u.z)), left / 1.4));
      else if (u.route && left > 1) {
        u.v += Math.max(-9 * dt, Math.min(5 * dt, Math.min(sirenSpeed(R, speedLimitAt(u.x, u.z)), left / 1.4) - u.v));
        u.d = Math.min(u.route.length, u.d + Math.max(0, u.v) * dt);
        const p = alongRoute(u.route, u.d, lane); u.x = p.x; u.z = p.z; u.yaw = p.yaw;
      }
      if (dist(u, you) < 30 || !u.route || left < 6) { u.officer = { x: u.x + Math.cos(u.yaw) * 1.1, z: u.z - Math.sin(u.yaw) * 1.1, yaw: u.yaw, moving: true, run: true }; u.v = 0; notify(`"Police! Stop right there!" An officer is out of the car and after you.`); }
    } else if (driving) {
      // Behind you at a car's length or two: faster than you when far, never into you.
      const yourV = driving ? Math.abs(car.speed) : 1.5;
      const want = Math.max(0, Math.min(chase?.state.on ? cornerPace(u, T) : D.siren_ms[1] + 4, yourV + 3 + (gap - 9) * 0.45));
      if (guided) onward(u, dt, want, (d) => alongTrail(T.pts, T.s, d), Math.max(u.d, end - (chase?.state.on && chase.state.t < R.law.chase.least_s && Math.abs(car.speed) < 5 ? 15 : 8)));
      else {
      u.v += Math.max(-9 * dt, Math.min(5 * dt, want - u.v));
      // (Not up against you in the first three minutes: you can still back out.)
      u.d = Math.max(u.d, Math.min(end - (chase?.state.on && chase.state.t < R.law.chase.least_s && Math.abs(car.speed) < 5 ? 15 : 8), u.d + Math.max(0, u.v) * dt));
      const p = alongTrail(T.pts, T.s, u.d);
      u.x = p.x; u.z = p.z; u.yaw = p.yaw; }
    }
    let gapNow = dist(u, you);
    if (u.officer && !driving) {
      const o = u.officer, d = dist(o, you), st = Math.min(d, Q.officer_run_ms * dt);
      o.x += ((you.x - o.x) / (d || 1)) * st; o.z += ((you.z - o.z) / (d || 1)) * st; o.yaw = Math.atan2(-(you.x - o.x), -(you.z - o.z)); o.moving = true; o.run = true;
      gapNow = dist(o, you);
    }
    const ev = pursuitStep(R, u.P, dt, { gap_m: gapNow, driving, speed: driving ? Math.abs(car.speed) : 2, sees: gapNow < D.sees_m * 1.6, ...(chase?.state.on && chase.state.t < R.law.chase.least_s ? { pull_over_s: R.law.chase.pull_over_early_s } : {}) });
    if (ev === "plate" && !u.plateRead) {
      u.plateRead = true;
      send("plate_read", { offences: [...u.offences], officer: { name: u.name } }).then((r) => {
        if (r.ok) notify(`Officer ${u.name} read your plate as you drove off: ${r.fines.map((f) => `${f.kind.replace(/_/g, " ")} ${fmt(f.amount)}`).join(", ")} -- and a summons to court for evading.`);
      });
    } else if (ev === "pulled_over") startStop(u);
    else if (ev === "caught") startStop(u, true);
    else if (ev === "lost" && !chase?.state.on) lost(u);
  }
  //: No quicker round a corner of your trail than a car can go, and no quicker than it is.
  function cornerPace(u, T) {
    const C = R.law.chase, a = alongTrail(T.pts, T.s, u.d + 2), b = alongTrail(T.pts, T.s, u.d + 14), turn = Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)));
    return Math.min(C.car_ms, turn > 0.25 ? Math.max(7, Math.sqrt(C.corner_ms2 * 12 / turn)) : C.car_ms);
  }
  function lost(u) {
    if (u.lost) return;
    u.lost = true;
    send("police_lost", { offences: [...u.offences] }).then((r) => {
      if (r.ok && r.named?.length) notify("They lost you -- but the one you hurt gave the police your description: a summons will follow.");
      else if (r.ok) notify("The patrol car has lost you.");
    });
    leave(u);
  }

  // ---- stopped: a citation, or the arrest ---------------------------------------------------
  function startStop(u, onFoot = false) {
    u.phase = "stop"; u.v = 0; u.t = 0;
    const outcome = stopOutcome(R, [...u.offences].map((id) => ({ crime: u.kinds.get(id) || "speeding" })), { resisting: u.plateRead || u.resisting });
    u.stop = { outcome, step: onFoot ? (outcome === "arrest" ? "hands" : "talk") : "out", t: 0 };
    if (!u.officer) u.officer = { x: u.x, z: u.z, yaw: u.yaw, moving: false };
    u.officer.run = false;
    if (outcome === "arrest") { arrest = u; notify(`Officer ${u.name}: "Hands where I can see them!"`); }
    else notify(`Officer ${u.name} walks up. "License and registration."`);
  }
  //: Where the officer stands to you: at your driver's door in the car, beside you on foot.
  const doorOf = (yaw, at, side = 1) => ({ x: at.x - Math.cos(yaw) * 1.5 * side, z: at.z + Math.sin(yaw) * 1.5 * side });
  function walkTo(o, to, speed, dt) { const d = dist(o, to); if (d < 0.05) { o.moving = false; return true; } const st = Math.min(d, speed * dt); o.x += ((to.x - o.x) / d) * st; o.z += ((to.z - o.z) / d) * st; o.yaw = Math.atan2(-(to.x - o.x), -(to.z - o.z)); o.moving = st > 1e-4; return d - st < 0.05; }
  function stopped(u, dt) {
    const S = u.stop, o = u.officer, you = me();
    S.t += dt;
    // Driving off from the stop: the chase again, and running from it is a crime of its own.
    if ((S.step === "out" || S.step === "talk") && car.active && Math.abs(car.speed) > 2.5) {
      u.resisting = true; u.phase = "pursuit"; u.stop = null; if (arrest === u) arrest = null;
      u.officer = null; beginPursuit(u); notify("You pulled away from the stop: they're after you.");
      return;
    }
    if (S.step === "out") {
      const at = car.active ? car : you, door = car.active ? doorOf(car.yaw, car) : { x: you.x + 0.9, z: you.z };
      if (walkTo(o, door, Q.officer_walk_ms, dt)) {
        if (S.outcome === "cite") { S.step = "talk"; S.t = 0; }
        else if (car.active) { if (S.t > 2 && !S.asked) { S.asked = true; notify(`"Step out of the vehicle."`); exitCar(); } }
        else if (!entering()) { S.step = "hands"; S.t = 0; }
        o.yaw = Math.atan2(-(at.x - o.x), -(at.z - o.z));
      }
      return;
    }
    if (S.step === "talk") {
      o.moving = false; o.yaw = Math.atan2(-(you.x - o.x), -(you.z - o.z));
      // (Calling your licence in on the shoulder radio while they write it up: Kimodo's Radio.)
      o.gesture = S.t > 0.6 && S.t < 3.2 ? { kind: "radio", f: 1, key: `${u.id}:radio` } : null;
      if (S.t > 1 && !S.sent) {
        S.sent = true;
        send("police_stop", { offences: [...u.offences], outcome: "cite", officer: { name: u.name } }).then((r) => {
          notify(r.ok ? `Officer ${u.name} writes you up: ${r.fines.map((f) => `${f.kind.replace(/_/g, " ")} ${fmt(f.amount)}`).join(", ")}. "Drive safely."` : r.error);
        });
      }
      if (S.t > 5) { S.step = "back"; S.t = 0; }
      return;
    }
    if (S.step === "back") { if (walkTo(o, { x: u.x, z: u.z }, Q.officer_walk_ms, dt)) { u.officer = null; leave(u); } return; }
    arrested(u, dt);
  }
  //: The arrest, step by step. The officer walks you to the nearest wall (or the side of the
  //: patrol car where there is none near) and stands you facing it, your hands on it, a hand on
  //: your back (wall); the cuffs on behind your back (cuff); the two of you walked to the car's
  //: back door, the hand still on your back (escort); the door opened (door); you sat in
  //: (seat); the door shut and the hand taken off (close); the officer round the back of the car
  //: to the driver's door (around), in (drive_in), and the car off with you in it (away) -- and,
  //: once it is out of sight, home (respawn).
  //: (The car's frame: ``ahead`` along its nose, ``side`` +1 its left -- the driver's, as doorOf
  //: has it -- and -1 its right, the kerb side, where the one arrested is put in behind the
  //: front passenger; a point in it is carAt(u, side_m, ahead_m).)
  const carAhead = (u) => ({ x: -Math.sin(u.yaw), z: -Math.cos(u.yaw) });
  const carSide = (u) => ({ x: -Math.cos(u.yaw), z: Math.sin(u.yaw) });
  const carAt = (u, side, ahead) => { const a = carAhead(u), l = carSide(u); return { x: u.x + l.x * side + a.x * ahead, z: u.z + l.z * side + a.z * ahead }; };
  const yawTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
  //: Where you are put in the back: standing at the open door, then sat on the seat.
  const AT_DOOR = { side: -1.08, ahead: -0.5 }, IN_SEAT = { side: -0.42, ahead: -0.5 }, WAIT_DOOR = { side: -1.25, ahead: -1.45 };
  //: Where the officer stands to hold the back door (by its open end), and to get in at the front.
  const HOLD_DOOR = { side: -1.75, ahead: -0.15 }, DRIVER_DOOR = { side: 1.5, ahead: 0.35 }, DRIVER_SEAT = { side: 0.4, ahead: 0.3 };
  const STALL_S = 1.2;
  function arrested(u, dt) {
    const S = u.stop, o = u.officer, you = me();
    const behind = (yaw, at, m, aside = 0) => ({ x: at.x + Math.sin(yaw) * m - Math.cos(yaw) * aside, z: at.z + Math.cos(yaw) * m + Math.sin(yaw) * aside });
    const walkYou = (to, speed) => {
      const d = dist(you, to), st = Math.min(d, speed * dt), yaw = yawTo(you, to);
      const nx = you.x + ((to.x - you.x) / (d || 1)) * st, nz = you.z + ((to.z - you.z) / (d || 1)) * st;
      placeAvatar(nx, groundAt(nx, nz), nz, yaw);
      // (Cuffed, walked with the hands behind the back: CuffedWalk, docs/85, where the body has it.)
      if (st > 1e-4 && !S.walking) {
        const name = S.cuffed && api.hasMove?.("CuffedWalk") ? "CuffedWalk" : "Walk";
        if (api.playMove?.(name, { loop: true, speed: 0.8, fade: 0.2 })) { S.walking = name; S.held = null; }
      }
      // (animateAvatar turns the figure to atan2(dx, dz): this keeps it at ``yaw``, as placed --
      // sin(-yaw), cos(-yaw) turned it to -yaw, side-on or backwards on any slant of the street.)
      api.animateWalk?.(st, Math.sin(yaw), Math.cos(yaw));
      return { d: d - st, yaw, x: nx, z: nz, st };
    };
    const stopWalking = () => { if (S.walking) { api.stopMove?.(S.walking); S.walking = false; } hold(S.cuffed ? "Cuffed" : null); };
    //: A held stance captured for it (docs/85: the palms on the wall, standing cuffed), looped while
    //: it lasts; the posed one where the body has none. True where the clip has the body.
    const hold = (name) => {
      if (!name || !api.hasMove?.(name)) { if (S.held) { api.stopMove?.(S.held); S.held = null; } return false; }
      if (S.held !== name && !S.walking) S.held = api.playMove?.(name, { loop: true, fade: 0.3 }) ? name : null;
      return S.held === name;
    };
    //: Arrived: within ``near`` m, or no nearer for STALL_S (the walker kept off the car's body or
    //: a kerb by the page's own collision), so that no step of it can hang.
    const arrived = (d, near = 0.08) => {
      if (d < near) return true;
      if (!S.best || d < S.best.d - 0.03) S.best = { d, t: S.t };
      return S.t - S.best.t > STALL_S && d < 1.2;
    };
    const watched = (x, z) => { if (!S.seen || performance.now() - S.seen > 5000) { S.seen = performance.now(); api.incident?.("arrest", x, z); } };
    if (S.step === "hands") {
      // "Hands where I can see them!": the officer squared up to you, a hand out to stop you
      // (Halt); your hands up (HandsUp, docs/85 -- the posed arms where the body has no take).
      o.moving = false; o.work = null; o.yaw = yawTo(o, you); o.gesture = { kind: "halt", f: Math.min(1, S.t / 0.3), key: `${u.id}:halt` };
      pose = { kind: "hands_up", f: Math.min(1, S.t / 0.45), mocap: hold("HandsUp") };
      watched(you.x, you.z);
      if (S.t > 1.8) { hold(null); o.gesture = null; S.step = "grab"; S.t = 0; }
      return;
    }
    if (S.step === "grab") {
      // Where to: a wall near (the officer's choice), else the car's side.
      if (!S.spot) {
        const w = api.wallNear?.(you.x, you.z, A.wall_m ?? 6);
        if (w) { S.spot = { x: w.x + w.nx * 0.62, z: w.z + w.nz * 0.62 }; S.yaw = Math.atan2(w.nx, w.nz); S.at = "wall"; }
        else {
          const s0 = Math.sign((you.x - u.x) * carSide(u).x + (you.z - u.z) * carSide(u).z) || 1;
          S.spot = carAt(u, s0 * 1.6, 0.6); S.yaw = yawTo(S.spot, carAt(u, 0, 0.6)); S.at = "car";
        }
      }
      const step = dist(you, S.spot) > 0.06 ? walkYou(S.spot, 1.1) : { d: 0, yaw: S.yaw, x: you.x, z: you.z, st: 0 };
      // Walked there with the officer's hand on your back, a step behind you.
      const back = behind(step.yaw, step, 0.55, 0.22);
      walkTo(o, back, Q.officer_walk_ms * 1.6, dt);
      o.yaw = yawTo(o, step); o.work = "escort"; o.gesture = null;
      pose = { kind: "cuffed", f: 0 };
      watched(step.x, step.z);
      if (arrived(step.d) || S.t > 9) { stopWalking(); S.step = "wall"; S.t = 0; S.best = null; }
    } else if (S.step === "wall") {
      faceYaw?.(S.yaw);
      pose = { kind: "hands_wall", f: Math.min(1, S.t / 0.6), mocap: hold("WallSpread") };
      walkTo(o, behind(S.yaw, you, 0.5, 0.18), Q.officer_walk_ms, dt);
      o.yaw = S.yaw; o.work = "escort"; o.gesture = null;
      watched(you.x, you.z);
      if (S.t > 1.7) { S.step = "cuff"; S.t = 0; book(u); }
    } else if (S.step === "cuff") {
      faceYaw?.(S.yaw);
      o.moving = false; o.work = null; o.gesture = { kind: "cuffing", f: Math.min(1, S.t / 0.5) };
      pose = { kind: "cuffed", f: Math.min(1, S.t / 0.9) };
      if (S.t > 0.9) { cuffsOn(true); S.cuffed = true; pose.mocap = hold("Cuffed"); }
      else if (S.held) hold(null);
      // The cuffs on: the rest is cut (the owner, 12-06) -- the frame held blue, ARRESTED, and you
      // are let out where you came in (cutAway). The escort and the ride stay for the page that
      // has no one to tell it (no ``arrestCut``). Held for the booking, 6 s at most.
      if (api.arrestCut && S.t > 1.5 && (u.booked || S.t > 6)) { cutAway(u); return; }
      if (S.t > 2.8 && !api.arrestCut) {
        S.step = "escort"; S.t = 0; S.door = carAt(u, WAIT_DOOR.side, WAIT_DOOR.ahead);
        // Round the car, not through it: by its corners where you stand on its other side.
        const l = carSide(u), a = carAhead(u), side = (you.x - u.x) * l.x + (you.z - u.z) * l.z, ahead = (you.x - u.x) * a.x + (you.z - u.z) * a.z;
        const end = ahead >= 0 ? 2.9 : -2.9;
        S.route = side < -1.1 ? [S.door] : [...(side > 1.0 ? [carAt(u, 1.5, end)] : []), carAt(u, -1.5, end), S.door];
      }
    } else if (S.step === "escort") {
      while (S.route.length > 1 && dist(you, S.route[0]) < 0.2) S.route.shift();
      const step = walkYou(S.route[0], 1.05);
      if (S.route.length > 1) step.d += dist(S.route[0], S.route[S.route.length - 1]);
      watched(step.x, step.z);
      const at = behind(step.yaw, step, 0.52, 0.3);
      o.x = at.x; o.z = at.z; o.yaw = step.yaw; o.moving = step.st > 1e-4; o.work = "escort"; o.gesture = null;
      pose = { kind: "cuffed", f: 1, mocap: S.walking === "CuffedWalk" || hold("Cuffed") };
      if (arrived(step.d) || S.t > 20) { stopWalking(); S.step = "door"; S.t = 0; S.best = null; }
    } else if (S.step === "door") {
      // The officer's hand off your back to the door handle, and the door swung open; you wait
      // just behind it.
      faceYaw?.(yawTo(you, carAt(u, AT_DOOR.side, AT_DOOR.ahead)));
      pose = { kind: "cuffed", f: 1, mocap: hold("Cuffed") };
      const hold = carAt(u, HOLD_DOOR.side, HOLD_DOOR.ahead);
      const there = walkTo(o, hold, Q.officer_walk_ms, dt) || S.t > 3;
      o.work = "door"; o.gesture = null;
      if (there) { S.open ??= S.t; o.yaw = yawTo(o, carAt(u, -0.9, -0.2)); }
      const k = S.open === undefined ? 0 : Math.min(1, (S.t - S.open) / 0.8);
      carDoor(u, "rear", k * k * (3 - 2 * k));
      if (k >= 1) { S.step = "seat"; S.t = 0; }
    } else if (S.step === "seat") {
      // In: a step to the opening, turned with the back to the seat, sat down into it -- lowered
      // as the body goes in, the officer's hand on you -- and only then out of sight inside.
      const SIT = A.seat_s ?? 1.7, door = carAt(u, AT_DOOR.side, AT_DOOR.ahead), seat = carAt(u, IN_SEAT.side, IN_SEAT.ahead);
      carDoor(u, "rear", 1);
      o.work = "escort"; o.gesture = null; o.moving = false;
      o.yaw = yawTo(o, door);
      if (!S.atDoor) {
        const step = walkYou(door, 0.9);
        pose = { kind: "cuffed", f: 1, mocap: S.walking === "CuffedWalk" || hold("Cuffed") };
        if (arrived(step.d, 0.06) || S.t > 4) { stopWalking(); S.atDoor = true; S.t0 = S.t; S.best = null; }
        return;
      }
      const t = S.t - S.t0;
      // (Ducked in, the head bowed, the hands behind: PoliceCarEnter, docs/85, fitted to the time
      // the seat takes; SitDown where the body has none.)
      if (!S.sitting) {
        S.sitting = true; hold(null);
        const len = api.hasMove?.("PoliceCarEnter") ? api.moveDuration?.("PoliceCarEnter") : null;
        S.mocap = Boolean(len ? api.playMove?.("PoliceCarEnter", { fade: 0.2, out: 0.1, speed: Math.max(0.6, Math.min(1.8, len / SIT)) }) : api.playMove?.("SitDown", { fade: 0.2, out: 0.1 }));
        S.inMove = Boolean(len && S.mocap);
      }
      const k = Math.max(0, Math.min(1, (t - 0.35) / (SIT - 0.5))), e = k * k * (3 - 2 * k);
      const x = door.x + (seat.x - door.x) * e, z = door.z + (seat.z - door.z) * e;
      placeAvatar(x, groundAt(x, z), z, null);
      faceYaw?.(yawTo(seat, door));   // facing out of the door: the back to the seat
      pose = S.mocap ? { kind: "cuffed", f: 1, mocap: S.inMove } : { kind: "seated_cuffed", f: Math.min(1, t / 1.2) };
      if (t > SIT) { S.step = "close"; S.t = 0; }
    } else if (S.step === "close") {
      // The hand off, the door shut on you.
      o.work = "door"; o.gesture = null;
      const k = Math.min(1, S.t / 0.6);
      carDoor(u, "rear", 1 - k * k);
      if (k >= 1) {
        carDoor(u, "rear", 0);
        S.step = "around"; S.t = 0; S.scene = { x: you.x, z: you.z };
        avatarVisible(false); cuffsOn(false); notify("Put in the back of the patrol car.");
        S.route = [carAt(u, -1.6, -3.1), carAt(u, 1.6, -3.1), carAt(u, DRIVER_DOOR.side, DRIVER_DOOR.ahead)];
      }
    } else if (S.step === "around") {
      // Round the back of the car to the driver's door.
      o.work = null; o.gesture = null;
      if (S.route.length && walkTo(o, S.route[0], Q.officer_walk_ms * 1.2, dt)) S.route.shift();
      if (!S.route.length || S.t > 12) { S.step = "drive_in"; S.t = 0; o.moving = false; Object.assign(o, carAt(u, DRIVER_DOOR.side, DRIVER_DOOR.ahead)); }
    } else if (S.step === "drive_in") {
      // The driver's door opened, the officer in, the door shut.
      const k = Math.min(1, S.t / 0.5);
      carDoor(u, "driver", S.t < 1.5 ? k * k * (3 - 2 * k) : Math.max(0, 1 - (S.t - 1.5) / 0.45));
      if (o) {
        o.work = S.t < 0.5 ? "door" : null; o.gesture = null;
        if (S.t > 0.5) {
          const seat = carAt(u, DRIVER_SEAT.side, DRIVER_SEAT.ahead), m = Math.min(1, (S.t - 0.5) / 0.8);
          const from = carAt(u, DRIVER_DOOR.side, DRIVER_DOOR.ahead);
          o.x = from.x + (seat.x - from.x) * m; o.z = from.z + (seat.z - from.z) * m; o.yaw = u.yaw; o.moving = m < 1;
          if (m >= 1) u.officer = null;
        } else o.yaw = yawTo(o, carAt(u, 0.9, 0.35));
      }
      if (S.t > 2) { carDoor(u, "driver", 0); dropDoors(u); S.step = "away"; S.t = 0; u.officer = null; }
    } else if (S.step === "away") {
      if (!S.leaving) { S.leaving = true; u.siren = false; u.leaveRoute = routeAway(u); u.d = 0; u.v = 0; }
      if (u.leaveRoute) {
        const R0 = u.leaveRoute; u.v = Math.min(u.v + 3 * dt, speedLimitAt(u.x, u.z)); u.d = Math.min(R0.length, u.d + u.v * dt);
        const p = onWay(R0, u.d, lane); u.x = p.x; u.z = p.z; u.yaw = p.yaw;
      }
      // The car with you in it, out of sight: home.
      if (S.t > 2 && (dist(u, S.scene) > A.out_of_sight_m || S.t > A.out_of_sight_s)) respawn(u);
    }
  }
  //: The patrol car's doors, drawn over the car while one is open (its model has none to open):
  //: the leaf swung out on its front hinge, and the dark of the inside where it was. ``which``:
  //: "rear" (the back door, on the kerb side) or "driver"; ``open`` 0 shut .. 1 open (70 degrees).
  const DOORS = { rear: { side: -1, hinge: 0.02, len: 0.92 }, driver: { side: 1, hinge: 1.12, len: 1.05 } };
  const doorMeshes = new Map();
  let doorMats = null;
  function carDoor(u, which, open) {
    const key = `${u.id}:${which}`, D = DOORS[which];
    let m = doorMeshes.get(key);
    if (!m) {
      doorMats ||= { body: new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.35, metalness: 0.4 }),
        glass: new THREE.MeshStandardMaterial({ color: 0x1b2328, roughness: 0.1, metalness: 0.6 }),
        dark: new THREE.MeshBasicMaterial({ color: 0x0b0c0e, side: THREE.DoubleSide }) };
      const leaf = new THREE.Group();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(D.len, 0.6, 0.05), doorMats.body);
      panel.position.set(D.len / 2, 0.66, 0);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(D.len * 0.82, 0.34, 0.03), doorMats.glass);
      pane.position.set(D.len * 0.47, 1.14, 0);
      leaf.add(panel, pane);
      const gap = new THREE.Mesh(new THREE.PlaneGeometry(D.len, 0.92), doorMats.dark);
      m = { leaf, gap };
      for (const x of [panel, pane, gap]) { x.castShadow = false; x.receiveShadow = false; }
      group.add(leaf, gap);
      doorMeshes.set(key, m);
    }
    const hinge = carAt(u, D.side * 0.91, D.hinge), y = groundAt(hinge.x, hinge.z);
    const a = 1.22 * Math.max(0, Math.min(1, open)), back = carAhead(u), out = carSide(u);
    // The leaf runs back from the hinge when shut, swung out about it as it opens.
    const dx = -back.x * Math.cos(a) + out.x * D.side * Math.sin(a), dz = -back.z * Math.cos(a) + out.z * D.side * Math.sin(a);
    m.leaf.position.set(hinge.x, y, hinge.z);
    m.leaf.rotation.set(0, Math.atan2(-dz, dx), 0);
    m.leaf.visible = open > 0.01;
    const mid = carAt(u, D.side * 0.915, D.hinge - D.len / 2);
    m.gap.position.set(mid.x, y + 0.82, mid.z);
    m.gap.rotation.set(0, Math.atan2(out.x * D.side, out.z * D.side), 0);
    m.gap.visible = open > 0.01;
  }
  function dropDoors(u) {
    for (const [key, m] of doorMeshes) {
      if (!key.startsWith(`${u.id}:`)) continue;
      group.remove(m.leaf, m.gap);
      m.leaf.traverse((x) => x.geometry?.dispose()); m.gap.geometry.dispose();
      doorMeshes.delete(key);
    }
  }
  //: Booked: the world's arrest (law.mjs cmd_police_stop) as the cuffs go on.
  function book(u) {
    send("police_stop", { offences: [...u.offences], outcome: "arrest", resisting: u.plateRead || u.resisting, officer: { name: u.name } }).then((r) => {
      u.booked = r.ok ? r : { fines: [], total: 0, court: null, error: r.error };
    });
  }
  //: Cut at the cuffs: the page holds the frame on them (api.arrestCut) and, when it is ready,
  //: has you put back where you came in -- out of the cuffs, the officer and the car gone.
  function cutAway(u) {
    const S = u.stop;
    S.step = "cut";
    const home = homeAt();
    const finish = () => {
      pose = null; arrest = null; cuffsOn(false);
      if (S.held) { api.stopMove?.(S.held); S.held = null; }
      if (S.walking) { api.stopMove?.(S.walking); S.walking = false; }
      api.stopMove?.();
      placeAvatar(home.x, groundAt(home.x, home.z), home.z, home.yaw || 0);
      avatarVisible(true);
      done(u);
    };
    api.arrestCut(u.booked || { fines: [], total: 0, court: null }, home, finish);
  }
  function respawn(u) {
    const r = u.booked || {};
    const home = homeAt();
    pose = null; arrest = null;
    api.stopMove?.();
    placeAvatar(home.x, groundAt(home.x, home.z), home.z, home.yaw || 0);
    avatarVisible(true);
    done(u);
    const when = r.court ? new Date(r.court).toLocaleString("en-US", { timeZone: R.clock?.zone || "America/Los_Angeles", weekday: "short", hour: "numeric", minute: "2-digit" }) : null;
    notify(`Booked at Northern Station and released ${home.label || "home"}. On your record: arrested${r.fines?.length ? ` for ${r.fines.map((f) => f.kind.replace(/_/g, " ")).join(", ")} (${fmt(r.total)} in fines)` : ""}.${when ? ` Your court date: ${when}, at the Superior Court -- the summons is in your messages.` : ""}`);
  }
  //: Struck an officer (or done in front of one), at arm's length: arrested there and then.
  function arrestNow(offence, officerAt) {
    const c = { id: offence.id, offence: offence.id, kind: offence.crime, severity: offence.severity, x: officerAt.x, z: officerAt.z, t0: performance.now(), considered: new Set(), callers: new Map(), reported: true };
    const u = startUnit({ id: `patrol:foot:${offence.id}`, x: officerAt.x, z: officerAt.z, from: "foot" }, c, null);
    u.officer = { x: officerAt.x, z: officerAt.z, yaw: 0, moving: false, gesture: null };
    // (No car of their own here: the one they call takes you, pulled up beside you.)
    const you = me(), at = pulledUp(you);
    u.x = at.x; u.z = at.z; u.yaw = at.yaw; u.from = "called";
    startStop(u, true);
  }
  //: Where the car called to an arrest stands: at the kerb nearest you, its right side (the back
  //: door you are put in by) to the kerb and that door level with you -- not 4 m off on a
  //: diagonal, where it stood on the pavement nose into a shop front and the walk to its back
  //: door ran into the wall (the escort timed out after 20 s).
  function pulledUp(you) {
    const k = api.kerbNear?.(you.x, you.z, KERB.reach_m) || null;
    if (!k || !Number.isFinite(k.nx)) return { x: you.x + 4, z: you.z + 4, yaw: 0 };
    const at = carFromKerb(k, you); if (!guided) return at;
    // (Room for it first: at the kerb there, further along, or out beside the parked cars.)
    const near = round({ id: "new", ...at }, api.street(), api.dims), ax = -Math.sin(at.yaw), az = -Math.cos(at.yaw), rx = Math.cos(at.yaw), rz = -Math.sin(at.yaw);
    for (const over of [0, -2.2]) for (const on of [0, 3, -3, 6, -6, 9, -9, 13, -13]) { const q = { x: at.x + ax * on + rx * over, z: at.z + az * on + rz * over, yaw: at.yaw }; if (deepest({ model: "patrol" }, q, near, api.dims, 0.2).worst <= 0) return q; }
    return at;
  }

  // ---- drawn ----------------------------------------------------------------------------------
  //: The cars answering, for the street's wheels (drawn as the city's patrol cars are).
  function vehicles() {
    const out = [];
    for (const u of units.values()) if (guided ? inStreet(u) : u.from !== "foot") out.push({ id: u.id, model: "patrol", x: u.x, z: u.z, yaw: u.yaw, speed: u.v, moving: u.v > 0.2, shade: 0, siren: u.siren, reversing: Boolean(u.reversing), braking: u.phase === "stop" || Boolean(u.free < 12) });
    return out;
  }
  //: The officers on foot, for the crowd (in uniform: role police).
  function people() {
    const out = [];
    for (const u of units.values()) {
      const o = u.officer;
      if (!o) continue;
      out.push({ id: `officer:${u.id}`, x: o.x, z: o.z, yaw: o.yaw, moving: Boolean(o.moving), speed: o.run ? Q.officer_run_ms : Q.officer_walk_ms, activity: o.run ? "running after you" : u.stop?.step === "talk" ? "talking with you" : "on duty",
        gesture: o.gesture || null, work: o.work || null,
        // (Hands on you at an arrest: not pushed off you by the crowd's keeping apart.)
        through: Boolean(u.stop && arrest === u && u.stop.step !== "out"), person: { id: `officer:${u.fromId}`, name: `Officer ${u.name}`, role: "police", age: 34, pace: 1.4 }, role: "police" });
    }
    return out;
  }
  // The light bar: a black bar on the roof with a red lamp on the left, a blue on the right, and
  // a glow round each when it flashes (an additive sprite: no light of its own, so no shader
  // recompiles -- freeze-investigation).
  const bars = [];
  function barMesh() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.09, 0.26), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5 }));
    const lamp = (c) => new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.22), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.55 }));
    const red = lamp(0xff1a1a), blue = lamp(0x1a4dff);
    red.position.set(-0.32, 0.075, 0); blue.position.set(0.32, 0.075, 0);
    const glowTex = (() => { const cv = globalThis.document.createElement("canvas"); cv.width = cv.height = 64; const x = cv.getContext("2d"); const gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv); })();
    const glow = (c) => new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    const gr = glow(0xff2a2a), gb = glow(0x2a5aff);
    gr.position.set(-0.34, 0.1, 0); gb.position.set(0.34, 0.1, 0); gr.scale.setScalar(2.2); gb.scale.setScalar(2.2);
    for (const m of [base, red, blue]) { m.castShadow = false; m.receiveShadow = false; }
    g.add(base, red, blue, gr, gb);
    g.userData = { red, blue, gr, gb };
    group.add(g);
    return g;
  }
  //: Each patrol car in ``list`` (the street's wheels) with its bar on its roof; flashing on the
  //: ones with their siren on.
  function drawBars(list, roofOf) {
    let n = 0;
    const t = performance.now() / 1000;
    for (const v of list) {
      if (v.model !== "patrol") continue;
      const g = bars[n] || (bars[n] = barMesh());
      n += 1;
      g.visible = true;
      const y = groundAt(v.x, v.z) + roofOf("patrol");
      g.position.set(v.x, y, v.z); g.rotation.set(0, v.yaw || 0, 0);
      const [r, b] = v.siren ? barFlash(t + (v.id.length % 7) * 0.11) : [0, 0], U = g.userData;
      U.red.material.opacity = 0.35 + 0.65 * r; U.blue.material.opacity = 0.35 + 0.65 * b;
      U.red.material.color.setRGB(0.35 + 0.65 * r, 0.03, 0.03); U.blue.material.color.setRGB(0.03, 0.12, 0.35 + 0.65 * b);
      U.gr.material.opacity = r * 0.9; U.gb.material.opacity = b * 0.9;
      if (n >= 12) break;
    }
    for (let i = n; i < bars.length; i += 1) bars[i].visible = false;
  }
  // The cuffs: two steel rings and their chain, between your wrists, while you wear them.
  function cuffsOn(on) {
    if (on && !cuffs) {
      cuffs = new THREE.Group();
      const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.25 });
      const ring = () => new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 6, 14), steel);
      const a = ring(), b = ring(), link = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.07, 5), steel);
      a.position.x = -0.05; b.position.x = 0.05; link.rotation.z = Math.PI / 2;
      cuffs.add(a, b, link); cuffs.userData.rings = [a, b];
      group.add(cuffs);
    }
    if (cuffs) cuffs.visible = on;
  }
  //: The cuffs between the hands (world positions, from the avatar's hand bones).
  function placeCuffs(r, l) {
    if (!cuffs?.visible || !r || !l) return;
    cuffs.position.set((r.x + l.x) / 2, (r.y + l.y) / 2, (r.z + l.z) / 2);
    cuffs.lookAt(r.x, r.y, r.z); cuffs.rotateY(Math.PI / 2);
  }

  //: A frame: the callers no one draws, each car, the lights.
  function frame(dt) {
    stepUnseen(dt);
    if (chase) { chaseFrame(dt); pinnedFrame(dt); }
    for (const u of [...units.values()]) { try { stepUnit(u, dt); } catch (error) { console.warn("kerbside: a patrol car stopped", error); done(u); } }
    const now = performance.now();
    while (crimes.length && now - crimes[0].t0 > 180_000) crimes.shift();
  }
  return {
    crime, speeding, personFrame, frame, vehicles, people, drawBars, placeCuffs, arrestNow, dispatch,
    //: A light bar put in ``into`` (view.mjs draws it out of sight once, so its shaders are ready).
    rehearse: (into) => into.add(barMesh()),
    hidden: (id) => hidden.has(id),
    //: Looked for at ``at`` for something already known to be yours (a weapon traced: their door).
    wanted(o, at) { const c = { id: o.offence, offence: o.offence, kind: o.crime, severity: o.severity, x: at.x, z: at.z, t0: performance.now(), considered: new Set(), callers: new Map(), reported: true }; if (chase?.begin(c.severity, c)) sendOut(c); },
    surrender, get chase() { return chase?.state || null; }, chaseLeft: () => chase?.left() ?? null,
    get locked() { return Boolean(pinned) || Boolean(arrest && arrest.stop && arrest.stop.step !== "out"); },
    get pose() { return pose; },
    get active() { return units.size > 0; },
    near: (at, m = 45) => [...units.values()].some((u) => Math.hypot(u.x - at.x, u.z - at.z) < m),
    units: () => [...units.values()].map((u) => ({ id: u.id, phase: u.phase, x: u.x, z: u.z, v: u.v, siren: u.siren, officer: u.officer ? { ...u.officer } : null, stop: u.stop ? { ...u.stop } : null, offences: [...u.offences], plateRead: u.plateRead })),
    crimes: () => crimes.map((c) => ({ id: c.id, kind: c.kind, reported: c.reported, callers: [...c.callers.entries()].map(([id, k]) => ({ id, role: k.role, state: k.plan.state, talked_s: k.plan.talked_s })) })),
  };
}
