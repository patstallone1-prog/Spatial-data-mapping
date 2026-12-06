// A small world to try the people's engine in (npc-engine.mjs), with nothing of the page in it.
//
// The ground is squares of a kind (pavement, roadway, crosswalk, doorway ...) put down as
// rectangles; the streets are the city's own graph (people.mjs Streets) over ways drawn where
// people walk, so a way round is found by the same search the city uses; the people are bodies
// that walk their way as the engine tells them (hold, pace, a side, a place to go and stand) and
// cannot pass through one another, a wall or a car; the cars run their lanes and stop for
// anyone in front of them.
//
// Everything is counted as it happens: where anyone stood still and on what ground, who walked
// into whom, who got where they were going and when, who was stuck and for how long, which ways
// were changed and changed back. Seeded and stepped at a fixed tenth of a second: the same seed
// gives the same run, to the last decimal (``trace``).
//
// Pure (tests/city_npc_engine.test.mjs, tests/city_npc_stress.test.mjs).

import { Streets, hash32, rng } from "./people.mjs";
import { KIND, NPC, createEngine, isNoStop, isRoadlike } from "./npc-engine.mjs";

export class SimWorld {
  constructor({ x0 = -60, z0 = -60, x1 = 60, z1 = 60, base = KIND.BLOCKED } = {}) {
    this.x0 = x0; this.z0 = z0; this.cell = 0.5;
    this.nx = Math.ceil((x1 - x0) / this.cell); this.nz = Math.ceil((z1 - z0) / this.cell);
    this.grid = new Uint8Array(this.nx * this.nz).fill(base);
    this.ways = []; this.places = new Map(); this.version = 0;
  }
  //: A rectangle of ground of one kind (its corners in metres, either order).
  rect(kind, xa, za, xb, zb) {
    const c = this.cell, x0 = Math.min(xa, xb), x1 = Math.max(xa, xb), z0 = Math.min(za, zb), z1 = Math.max(za, zb);
    for (let iz = Math.max(0, Math.round((z0 - this.z0) / c)); iz < Math.min(this.nz, Math.round((z1 - this.z0) / c)); iz += 1) {
      for (let ix = Math.max(0, Math.round((x0 - this.x0) / c)); ix < Math.min(this.nx, Math.round((x1 - this.x0) / c)); ix += 1) this.grid[iz * this.nx + ix] = kind;
    }
    this.version += 1;
    return this;
  }
  kindAt(x, z) {
    const ix = Math.floor((x - this.x0) / this.cell), iz = Math.floor((z - this.z0) / this.cell);
    return ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz ? KIND.BLOCKED : this.grid[iz * this.nx + ix];
  }
  //: A way people walk: its points (shared with the ways it meets, so the graph joins there).
  way(pts, kind = "path") { this.ways.push({ id: `w${this.ways.length}`, kind, pts }); return this; }
  place(id, spec) { this.places.set(id, { id, inside: 0, capacity: Infinity, open: true, ...spec }); return this.places.get(id); }
}

//: A polyline with how far along each point is: ``at(d)`` the point d metres along, or null
//: off either end.
function lineOf(pts) {
  const s = [0];
  for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const length = s[s.length - 1];
  let k = 0;
  return {
    pts, s, length,
    at(d) {
      if (d < -1e-9 || d > length + 1e-9) return null;
      if (d < 0) d = 0; else if (d > length) d = length;
      if (s[k] > d) k = 0;
      while (k < s.length - 2 && s[k + 1] < d) k += 1;
      const span = s[k + 1] - s[k] || 1, f = (d - s[k]) / span;
      return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f];
    },
  };
}

export const SIM = Object.freeze({ dt: 0.1, look_m: 0.7, side_ms: 1.2, accel: 3, brake: 5, arrive_m: 0.6, stop_ms: 0.05, stop_s: 1.0, bump_gap_s: 2 });

export class Sim {
  constructor(world, { seed = "sim", engine = {}, context = null } = {}) {
    this.world = world; this.seed = seed; this.t = 0; this.steps = 0;
    this.streets = new Streets(world.ways, { snap: 0.2, cell: 30 });
    this.agents = []; this.byId = new Map(); this.vehicles = []; this.done = []; this.ties = new Map();
    this.ctx = context;
    this.engine = createEngine({
      seed, classify: (x, z) => world.kindAt(x, z),
      reroute: (a, q) => this.reroute(a, q),
      alternatives: (a) => a.alternatives || [],
      setDestination: (a, alt) => this.setDestination(a, alt),
      occupancy: (dest) => { const p = world.places.get(dest.id); return p ? { inside: p.inside, capacity: p.capacity, open: p.open } : null; },
      tie: (a, b) => this.ties.get(a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`) || 0,
      context: () => this.ctx,
      ...engine,
    });
    this.m = { stops: 0, stop_road: 0, stop_crosswalk: 0, stop_invalid: 0, stop_kinds: {}, bumps: 0, wall_hits: 0, vehicle_hits: 0, replans: 0, replans_same: 0, replans_back: 0, searches_none: 0,
      deadlock_episodes: 0, long_waits: 0, agent_s: 0, moving_s: 0, substituted: 0, orbits: 0, side_swings: 0 };
    this.trace = 2166136261 >>> 0;
    this.worldVersion = world.version;
  }
  //: The way on foot from a point to a point, round whatever ``avoid`` says to: the points and
  //: the graph's nodes along it, or null.
  routeFrom(x, z, to, avoid = null, near = null) {
    const S = this.streets;
    // From a point part-way along a stretch, either end of it may be the way to start; the same
    // for where they are going.
    const starts = near && near.length ? near : this.endsNear(x, z), ends = this.endsNear(to[0], to[1]);
    let best = null, bestCost = Infinity, bestEnd = null;
    for (const a of starts) for (const b of ends) {
      if (a === null || a === undefined || b === null || b === undefined) continue;
      const found = a === b ? { ids: [a], pts: [[S.nodes[a].x, S.nodes[a].z]], length: 0 } : S.search(a, b, "walk", avoid && avoid.size ? { avoid } : {});
      if (!found) continue;
      let cost = Math.hypot(S.nodes[a].x - x, S.nodes[a].z - z) + found.length + Math.hypot(S.nodes[b].x - to[0], S.nodes[b].z - to[1]);
      if (avoid) for (let i = 0; i + 1 < found.ids.length; i += 1) cost += avoid.get(`${found.ids[i]}>${found.ids[i + 1]}`) || 0;
      if (cost < bestCost - 1e-9) { bestCost = cost; best = found; bestEnd = b; }
    }
    if (!best || bestCost === Infinity) return null;
    void bestEnd;
    const pts = [[x, z], ...best.pts];
    const end = best.pts[best.pts.length - 1];
    if (Math.hypot(end[0] - to[0], end[1] - to[1]) > 0.05) pts.push([to[0], to[1]]);
    // (Points on top of one another dropped: a way's heading is its points' own.)
    const clean = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.05);
    if (clean.length < 2) clean.push([to[0], to[1] + 1e-3]);
    return { line: lineOf(clean), ids: best.ids, cost: bestCost };
  }
  //: The ends of the stretch of way nearest a point (one node when the point is at it).
  endsNear(x, z) {
    const S = this.streets;
    let bd = Infinity, pair = null;
    for (let i = 0; i < S.edges.length; i += 1) for (const e of S.edges[i]) {
      if (e.to < i) continue;
      const p = S.nodes[i], n = S.nodes[e.to], d = segDist(x, z, p.x, p.z, n.x, n.z);
      if (d < bd - 1e-9) { bd = d; pair = [i, e.to]; }
    }
    if (!pair || bd > 30) return [];
    const [i, j] = pair, p = S.nodes[i], n = S.nodes[j];
    if (Math.hypot(p.x - x, p.z - z) < 0.3) return [i];
    if (Math.hypot(n.x - x, n.z - z) < 0.3) return [j];
    return [i, j];
  }
  //: Someone with somewhere to be. ``feasible``: whether the scenario means them to be able to
  //: get there (false: the impossible cases, kept apart in the counts).
  addAgent({ id, from, to, pace = 1.35, due = null, group = null, dest = null, alternatives = null, leaving = false, start = 0, feasible = true, tired = 0, mayCrossRoad = false, home = null, tags = null }) {
    const a = { id, x: from[0], z: from[1], hx: 0, hz: -1, speed: 0, pace, r: NPC.body_m, due, group, dest, alternatives, leaving, tired, mayCrossRoad, start, feasible, home: home || from, tags,
      to, d: 0, side: 0, sideCmd: 0, line: null, ids: [], avoid: new Map(), sigs: [], arrived: null, failed: null, active: false,
      still: 0, stopKind: -1, noProgress: 0, bestRemaining: Infinity, deadlocked: false, longWait: false, lastBump: -Infinity, replans: 0, waitedFor: 0, blockedTemp: false, origin: [from[0], from[1]], gaveUp: false };
    a.ahead = (m) => (a.line ? a.line.at(a.d + m) : null);
    Object.defineProperty(a, "remaining", { get() { return a.line ? Math.max(0, a.line.length - a.d) : 0; } });
    this.agents.push(a); this.byId.set(id, a);
    this.agents.sort((p, q) => (String(p.id) < String(q.id) ? -1 : String(p.id) > String(q.id) ? 1 : 0));
    return a;
  }
  //: A car on a straight lane (``yaw``: the page's, forward = (-sin, -cos)); ``speed`` 0: parked.
  addVehicle({ id, x, z, yaw = 0, speed = 0, len = 4.5, wid = 1.9, until = Infinity, from = 0, wrap = 60 }) {
    const v = { id, x, z, yaw, speed: 0, cruise: speed, len, wid, stillFor: speed ? 0 : 1e6, yielding: false, until, from, x0: x, z0: z, wrap, gone: false };
    this.vehicles.push(v);
    return v;
  }
  know(a, b, bond = 0.9) { this.ties.set(a < b ? `${a}|${b}` : `${b}|${a}`, bond); }
  //: A way's name, to tell one from another: the nodes it goes by and how long it is from there.
  sig(ids, line = null) { return line ? `${ids.join(">")}|${Math.round(line.length - Math.hypot(line.pts[1][0] - line.pts[0][0], line.pts[1][1] - line.pts[0][1]))}` : ids.join(">"); }
  install(a, found) {
    a.line = found.line; a.ids = found.ids; a.d = 0; a.sig = this.sig(found.ids, found.line); a.bestRemaining = Infinity; a.noProgress = 0;
  }
  //: The engine asks for another way round a point: "changed", "same" or "none".
  reroute(a, q) {
    const S = this.streets;
    if (!a.line) return "none";
    // The stretch of the streets nearest the point: that is what is to be gone round.
    let bi = -1, edge = null, bd = Infinity;
    for (let i = 0; i < S.edges.length; i += 1) for (const e of S.edges[i]) {
      if (e.to < i) continue;
      const p = S.nodes[i], n = S.nodes[e.to], d = segDist(q.x, q.z, p.x, p.z, n.x, n.z);
      if (d < bd - 1e-9) { bd = d; edge = [i, e.to]; }
    }
    if (edge && bd < 3) bi = 0;
    const avoid = new Map(a.avoid);
    if (bi >= 0) { const cost = q.hard ? Infinity : q.cost || 60; avoid.set(`${edge[0]}>${edge[1]}`, cost); avoid.set(`${edge[1]}>${edge[0]}`, cost); }
    // From where they stand: by either end of the stretch they are on.
    let near = this.endsNear(a.x, a.z);
    // (Not out through the stretch that is shut.)
    near = near.filter((id) => id !== null && id !== undefined);
    const from = near.filter((id) => bi < 0 || !q.hard || !this.through(a, id, q));
    const found = this.routeFrom(a.x, a.z, a.to, avoid, from.length ? from : near);
    if (!found) { this.m.searches_none += 1; if (q.hard) a.avoid = avoid; return "none"; }
    // (The same way as they are on: by its points from here on, not only its nodes.)
    const sig = this.sig(found.ids, found.line), remaining = a.ids.slice(a.ids.indexOf(found.ids[0]) >= 0 ? a.ids.indexOf(found.ids[0]) : 0);
    const next = found.line.pts[1], on = a.line.at(Math.min(a.line.length, a.d + Math.min(2, Math.hypot(next[0] - a.x, next[1] - a.z))));
    const sameWay = Math.hypot(found.line.length - a.remaining) < 0.5 && on && segDist(on[0], on[1], a.x, a.z, next[0], next[1]) < 0.3;
    if (sameWay || sig === a.sig || (found.ids.length > 1 && sig === this.sig(remaining))) { if (q.hard) a.avoid = avoid; return "same"; }
    // A soft change (a jam ahead) only where the other way is not much longer than staying.
    if (!q.hard && found.cost > a.remaining + (q.cost || 60)) return "same";
    a.avoid = avoid;
    this.m.replans += 1; a.replans += 1;
    // A way once left is not taken again this trip (the streets' own rule here, as the engine's is
    // never to ask twice about one thing): there is no going back and forth between two ways.
    if (a.sigs.some((old) => old.sig === sig)) { if (q.hard) a.avoid = avoid; return "same"; }
    a.sigs.push({ sig: a.sig, t: this.t });
    this.install(a, found);
    return "changed";
  }
  //: Whether leaving by node ``id`` would take them through the point being gone round.
  through(a, id, q) {
    const n = this.streets.nodes[id];
    return segDist(q.x, q.z, a.x, a.z, n.x, n.z) < 0.4;
  }
  setDestination(a, alt) {
    const found = this.routeFrom(a.x, a.z, [alt.x, alt.z], a.avoid);
    if (!found) return false;
    a.to = [alt.x, alt.z]; a.dest = alt.door ? alt : alt.id !== undefined && this.world.places.has(alt.id) ? { id: alt.id, x: alt.x, z: alt.z, door: alt.door || { x: alt.x, z: alt.z } } : null;
    a.subbed = true; this.m.substituted += 1;
    this.install(a, found);
    return true;
  }
  hash(v) { this.trace = Math.imul(this.trace ^ (Math.round(v * 1000) | 0), 16777619) >>> 0; }

  step() {
    const dt = SIM.dt, W = this.world, M = this.m;
    this.t = Math.round((this.t + dt) * 1000) / 1000; this.steps += 1;
    if (this.worldVersion !== W.version) { this.worldVersion = W.version; this.engine.map.forget(); }
    // Who is out now.
    const live = [];
    for (const a of this.agents) {
      if (a.arrived !== null || a.failed !== null) continue;
      if (!a.active) {
        if (this.t < a.start) continue;
        // (Not put down on top of someone: they wait their moment at the door.)
        if (this.agents.some((o) => o.active && o.arrived === null && o.failed === null && Math.hypot(o.x - a.x, o.z - a.z) < a.r + o.r + 0.1)) { a.start = this.t + 0.5; continue; }
        // (Coming out of a building: they wait inside, which is not this world's, until nobody is
        // in the doorway coming in.)
        if (a.leaving && this.agents.some((o) => o.active && o.arrived === null && o.failed === null && !o.leaving && W.kindAt(o.x, o.z) === KIND.DOORWAY && Math.hypot(o.x - a.x, o.z - a.z) < 3)) { a.start = this.t + 0.5; continue; }
        const found = this.routeFrom(a.x, a.z, a.to);
        if (!found) { a.failed = this.t; a.failWhy = "no_route_at_start"; continue; }
        this.install(a, found); a.active = true; a.t0 = this.t;
        const p1 = a.line.at(Math.min(1, a.line.length)) || a.line.pts[1];
        const d = Math.hypot(p1[0] - a.x, p1[1] - a.z) || 1; a.hx = (p1[0] - a.x) / d; a.hz = (p1[1] - a.z) / d;
        if (a.leaving && a.dest) { const p = W.places.get(a.dest.id); if (p) p.inside = Math.max(0, p.inside - 1); a.dest = null; }
      }
      live.push(a);
    }
    // The cars: on along their lanes, stopping for anyone in front.
    for (const v of this.vehicles) {
      if (v.gone) continue;
      if (this.t > v.until) { v.gone = true; continue; }
      if (this.t < v.from || !v.cruise) { v.speed = 0; v.stillFor += dt; continue; }
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), stopIn = v.speed * v.speed / (2 * 3) + 3 + v.len / 2;
      let blocked = false;
      for (const a of live) {
        const dx = a.x - v.x, dz = a.z - v.z, along = dx * fx + dz * fz, across = Math.abs(dx * fz - dz * fx);
        if (along > 0 && along < stopIn && across < v.wid / 2 + 0.7) { blocked = true; break; }
      }
      v.yielding = blocked;
      v.speed = blocked ? Math.max(0, v.speed - 6 * dt) : Math.min(v.cruise, v.speed + 2 * dt);
      v.stillFor = v.speed < 0.05 ? v.stillFor + dt : 0;
      v.x += fx * v.speed * dt; v.z += fz * v.speed * dt;
      if (Math.hypot(v.x - v.x0, v.z - v.z0) > v.wrap) { v.x = v.x0; v.z = v.z0; }
    }
    const cars = this.vehicles.filter((v) => !v.gone);
    this.engine.step(this.t, dt, live, cars);
    // Everyone moves as they are told, as far as they can.
    for (const a of live) {
      const c = this.engine.command(a.id);
      let want = c.hold || c.brake ? 0 : a.pace * c.pace, dx = a.hx, dz = a.hz, far = Infinity;
      if (c.goto) {
        const gx = c.goto.x - a.x, gz = c.goto.z - a.z; far = Math.hypot(gx, gz);
        if (far < 0.08) want = 0; else { dx = gx / far; dz = gz / far; want = Math.min(want, far / dt, a.pace); }
      } else if (want > 0) {
        // Along their way, the side they were told eased in.
        a.sideCmd += clamp(c.side - a.sideCmd, -SIM.side_ms * dt, SIM.side_ms * dt);
        // (Well off their line -- back from a place they stood aside in: square back onto it
        // first, then on along it; never a diagonal across whatever the line went round.)
        const off = Math.abs(a.side - a.sideCmd), look = SIM.look_m * clamp(1 - (off - 0.3) / 0.7, 0, 1);
        const p = a.line.at(Math.min(a.line.length, a.d + look)), p0 = a.line.at(Math.min(a.line.length, a.d + 0.05)), p1 = a.line.at(Math.min(a.line.length, a.d + SIM.look_m + 0.3)) || p;
        let tx = p1[0] - p0[0], tz = p1[1] - p0[1]; const tl = Math.hypot(tx, tz);
        if (tl > 1e-6) { tx /= tl; tz /= tl; } else { tx = a.hx; tz = a.hz; }
        // (Towards the end of the way the side is given up: they arrive at the place itself.)
        const fade = clamp((a.line.length - a.d) / 2, 0, 1);
        const gx = p[0] - tz * a.sideCmd * fade - a.x, gz = p[1] + tx * a.sideCmd * fade - a.z, g = Math.hypot(gx, gz);
        if (g > 1e-6) { dx = gx / g; dz = gz / g; }
      }
      a.speed += clamp(want - a.speed, -SIM.brake * dt, SIM.accel * dt);
      if (c.goto && far < Infinity) a.speed = Math.min(a.speed, far / dt);
      let nx = a.x + dx * a.speed * dt, nz = a.z + dz * a.speed * dt, moved = a.speed * dt;
      // Braked for someone in front, with a side to take: the step to that side is still theirs.
      if (c.brake && !c.hold && !c.goto && a.line && Math.abs(c.side - a.side) > 0.05) {
        const p0 = a.line.at(Math.max(0, a.d - 0.2)), p1 = a.line.at(Math.min(a.line.length, a.d + 0.2));
        const tx = p1[0] - p0[0], tz = p1[1] - p0[1], tl = Math.hypot(tx, tz) || 1, step = Math.sign(c.side - a.side) * Math.min(0.6 * dt, Math.abs(c.side - a.side));
        a.sideCmd = a.side + step;
        nx += (-tz / tl) * step; nz += (tx / tl) * step; moved += Math.abs(step);
        if (a.speed < 0.2) { dx = a.hx; dz = a.hz; }
      }
      // A wall: not through it.
      if (moved > 0 && W.kindAt(nx, nz) === KIND.BLOCKED) {
        if (a.speed > 0.3 && this.t - (a.lastWall ?? -Infinity) > SIM.bump_gap_s) { a.lastWall = this.t; M.wall_hits += 1; (M.wall_log ||= []).push({ id: a.id, t: this.t, why: c.why, state: c.state, x: +a.x.toFixed(2), z: +a.z.toFixed(2), goto: c.goto ? [+c.goto.x.toFixed(2), +c.goto.z.toFixed(2)] : null }); }
        nx = a.x; nz = a.z; a.speed = 0; moved = 0;
      }
      // A body, a car: not through them either. Walked into one while told to go: a bump.
      if (moved > 0) {
        let hit = null;
        for (const o of live) {
          if (o === a) continue;
          const d = Math.hypot(o.x - nx, o.z - nz);
          // (Bodies give a little: shoulders turned, two can be as near as their cores.)
          if (d < 2 * NPC.core_m - 0.01 && d < Math.hypot(o.x - a.x, o.z - a.z)) { hit = o; break; }
        }
        let car = null;
        if (!hit) for (const v of cars) {
          const vx = nx - v.x, vz = nz - v.z, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
          if (Math.abs(vx * fx + vz * fz) < v.len / 2 + a.r && Math.abs(vx * fz - vz * fx) < v.wid / 2 + a.r) {
            const ox = a.x - v.x, oz = a.z - v.z;
            if (!(Math.abs(ox * fx + oz * fz) < v.len / 2 + a.r && Math.abs(ox * fz - oz * fx) < v.wid / 2 + a.r)) { car = v; break; }
          }
        }
        if (hit || car) {
          if (a.speed > 0.3 && this.t - a.lastBump > SIM.bump_gap_s) { a.lastBump = this.t; if (hit) M.bumps += 1; else M.vehicle_hits += car.speed > 0.5 ? 1 : 0; }
          nx = a.x; nz = a.z; a.speed = 0; moved = 0;
          // Up against a standing car with a side to take: along it, sideways, as anyone would.
          if (car && !(car.speed > 0.5) && !c.goto && !c.hold && a.line && Math.abs(c.side - a.side) > 0.05) {
            const p0 = a.line.at(Math.max(0, a.d - 0.2)), p1 = a.line.at(Math.min(a.line.length, a.d + 0.2));
            const tx = p1[0] - p0[0], tz = p1[1] - p0[1], tl = Math.hypot(tx, tz) || 1, step = Math.sign(c.side - a.side) * Math.min(0.8 * dt, Math.abs(c.side - a.side));
            const sx = a.x + (-tz / tl) * step, sz = a.z + (tx / tl) * step;
            if (W.kindAt(sx, sz) !== KIND.BLOCKED && !live.some((o) => o !== a && Math.hypot(o.x - sx, o.z - sz) < 2 * NPC.core_m)) { nx = sx; nz = sz; moved = Math.abs(step); a.sideCmd = a.side + step; }
          }
        }
      }
      if (moved > 1e-6) { a.hx = dx; a.hz = dz; }
      a.x = nx; a.z = nz;
      // Where along their way that is.
      if (a.line) {
        let best = a.d, bd = Infinity;
        for (let q = Math.max(0, a.d - 2.5); q <= Math.min(a.line.length, a.d + 2.5); q += 0.1) {
          const p = a.line.at(q), d = (p[0] - a.x) ** 2 + (p[1] - a.z) ** 2;
          if (d < bd - 1e-9) { bd = d; best = q; }
        }
        a.d = best;
        // How far right of their way's line they are (what the engine is told).
        const on = a.line.at(best), nx2 = a.line.at(Math.min(a.line.length, best + 0.3)), pv = a.line.at(Math.max(0, best - 0.3));
        const ux = nx2[0] - pv[0], uz = nx2[1] - pv[1], ul = Math.hypot(ux, uz) || 1;
        a.side = ((a.x - on[0]) * -uz + (a.z - on[1]) * ux) / ul;
      }
      // Going round in a circle: a full turn of heading made while walking, without having got
      // two metres from where the turn began. Swinging: the side asked of them turned back within
      // two seconds while they walked (a small turn back: a new step well over is not a swing).
      {
        const T = a.turn ||= { x: a.x, z: a.z, sum: 0, hx: a.hx, hz: a.hz, side: c.side, dir: 0, at: -Infinity };
        if (Math.hypot(a.x - T.x, a.z - T.z) > 2) { T.x = a.x; T.z = a.z; T.sum = 0; }
        // (At a walk: a shuffle of a few centimetres in a crowd is not a walk round anything.)
        if (moved > 1e-4 && a.speed > 0.4) { T.sum += Math.abs(Math.atan2(T.hx * a.hz - T.hz * a.hx, T.hx * a.hx + T.hz * a.hz)); T.hx = a.hx; T.hz = a.hz; }
        else if (a.speed <= 0.4) { T.hx = a.hx; T.hz = a.hz; }
        if (T.sum > 2 * Math.PI) { M.orbits += 1; (M.orbit_log ||= []).push({ id: a.id, t: this.t, why: c.why, state: c.state, x: +a.x.toFixed(1), z: +a.z.toFixed(1) }); T.sum = 0; T.x = a.x; T.z = a.z; }
        const ds = c.side - T.side, dir = ds > 1e-3 ? 1 : ds < -1e-3 ? -1 : 0;
        if (dir) { if (T.dir && dir !== T.dir) { if (this.t - T.at < 2 && a.speed > 0.3) M.side_swings += 1; T.at = this.t; } T.dir = dir; if (T.at === -Infinity) T.at = this.t; }
        T.side = c.side;
      }
      // Counting.
      M.agent_s += dt; if (a.speed > 0.3) M.moving_s += dt;
      const kind = W.kindAt(a.x, a.z);
      if (a.speed < SIM.stop_ms) {
        a.still += dt;
        if (a.still >= SIM.stop_s && a.stopKind < 0) {
          // Stood still a second: a stop, on whatever ground this is.
          a.stopKind = kind; M.stops += 1;
          M.stop_kinds[kind] = (M.stop_kinds[kind] || 0) + 1;
          if (kind === KIND.ROAD || kind === KIND.BIKE) M.stop_road += 1;
          if (kind === KIND.CROSSWALK) M.stop_crosswalk += 1;
          if (isNoStop(kind)) { M.stop_invalid += 1; (M.invalid_log ||= []).push({ id: a.id, t: this.t, kind, why: c.why, state: c.state, x: +a.x.toFixed(2), z: +a.z.toFixed(2) }); }
        }
      } else { a.still = 0; a.stopKind = -1; }
      // Getting nowhere: not a metre and a half from where they were, for longer than the
      // recovery threshold. Standing somewhere it is right to stand, by the engine's own choice,
      // with another try coming: a long wait. Anything else: a deadlock.
      const rem = a.remaining;
      if (a.anchor === undefined || Math.hypot(a.x - a.anchor[0], a.z - a.anchor[1]) > 1.5) { a.anchor = [a.x, a.z]; a.noProgress = 0; a.deadlocked = false; a.longWait = false; }
      else {
        a.noProgress += dt;
        if (a.longWait && c.state === "queued" && a.noProgress >= 120) a.longWait = false;      // (a queue that never moves is not a queue)
        if (a.noProgress > NPC.deadlock_s && !a.deadlocked && !a.longWait) {
          const chosen = (c.state === "queued" && a.noProgress < 120) || c.state === "wait" || c.state === "queue" || c.state === "abort" || c.state === "talk" || c.state === "sit" || c.state === "watch" || c.state === "yield";
          if (chosen && !isNoStop(kind)) { a.longWait = true; M.long_waits += 1; }
          else { a.deadlocked = true; M.deadlock_episodes += 1; (M.deadlock_log ||= []).push({ id: a.id, t: this.t, state: c.state, why: c.why, kind, x: +a.x.toFixed(2), z: +a.z.toFixed(2) }); }
        }
      }
      if (c.abort && !a.gaveUp) { a.gaveUp = true; a.gaveUpAt = this.t; }
      // There.
      const end = a.line.pts[a.line.pts.length - 1];
      if (rem < SIM.arrive_m && Math.hypot(end[0] - a.x, end[1] - a.z) < SIM.arrive_m + 0.3 && !c.goto) {
        a.arrived = this.t;
        if (a.dest && W.places.has(a.dest.id)) W.places.get(a.dest.id).inside += 1;
      }
      this.hash(a.x); this.hash(a.z);
    }
    return this;
  }
  run(seconds, until = null) {
    const n = Math.round(seconds / SIM.dt);
    for (let i = 0; i < n; i += 1) { this.step(); if (until && until(this)) break; }
    return this;
  }
  get allDone() { return this.agents.every((a) => a.arrived !== null || a.failed !== null); }
  //: What happened: trips (those meant to be possible apart from those not), the stops and
  //: where, the bumps, the stuck, the ways changed.
  metrics() {
    const M = this.m, A = this.agents;
    const feasible = A.filter((a) => a.feasible), impossible = A.filter((a) => !a.feasible);
    const done = (list) => list.filter((a) => a.arrived !== null).length;
    return {
      trips: A.length, feasible: feasible.length, completed: done(feasible), impossible: impossible.length,
      impossible_handled: impossible.filter((a) => a.arrived !== null || a.gaveUp || a.subbed || this.engine.command(a.id)?.state === "wait").length,
      impossible_arrived: done(impossible),
      stops: M.stops, stop_road: M.stop_road, stop_crosswalk: M.stop_crosswalk, stop_invalid: M.stop_invalid, stop_kinds: M.stop_kinds,
      bumps: M.bumps, wall_hits: M.wall_hits, vehicle_hits: M.vehicle_hits,
      replans: M.replans, replans_back: M.replans_back, searches_none: M.searches_none, substituted: M.substituted,
      deadlocks: M.deadlock_episodes, long_waits: M.long_waits, orbits: M.orbits, side_swings: M.side_swings, orbit_log: (M.orbit_log || []).slice(0, 5),
      agent_minutes: M.agent_s / 60, moving_minutes: M.moving_s / 60, seconds: this.t, trace: this.trace,
      unfinished: feasible.filter((a) => a.arrived === null).map((a) => ({ id: a.id, x: +a.x.toFixed(1), z: +a.z.toFixed(1), state: this.engine.command(a.id)?.state, why: this.engine.command(a.id)?.why, failed: a.failWhy || null })).slice(0, 6),
      wall_log: (M.wall_log || []).slice(0, 6), invalid_log: (M.invalid_log || []).slice(0, 6), deadlock_log: (M.deadlock_log || []).slice(0, 6),
    };
  }
}

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
export { hash32, isRoadlike, rng };
