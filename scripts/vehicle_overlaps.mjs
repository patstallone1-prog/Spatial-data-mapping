// Cars in each other's place, counted: the Marina's streets run in node as the sidecar runs them, some
// minutes of the game's own time, you walking about them, with a chase or without, and every pair of
// vehicles whose outlines go more than 0.3 m into each other written down: what each was, what each was
// doing, how long, and whether they stood so. The traffic's pace beside it, so that a fix is not a jam.
//   node --max-old-space-size=700 scripts/vehicle_overlaps.mjs [minutes] [seeds] [quiet|chase|crash|drive ...]
// KERBSIDE_EACH=20: the longest pairs; KERBSIDE_SEED=4: the first seed; KERBSIDE_OUT=<file>: each run written down there as
// it ends, and ``told <file>`` adds them all up. Only the vehicles are run, over the middle of the Marina, so that a run is
// small and short (KERBSIDE_PEOPLE=1: with those on foot; they are most of the memory).
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { alongRoute, rng } from "../docs/city/people.mjs";
import { VEHICLE_DIMS } from "../docs/city/vehicles.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict, frameOf } from "../server/live/district.mjs";
import { DEFAULT_GROUND, readGround } from "../server/live/ground.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";
import { TRAFFIC } from "../docs/city/fleet.mjs";
import { WATCH } from "../docs/city/watch.mjs";
// KERBSIDE_TRAFFIC='{"long_s":0}': a run with other numbers of the traffic rules, to see what one of them does.
if (process.env.KERBSIDE_TRAFFIC) Object.assign(TRAFFIC, JSON.parse(process.env.KERBSIDE_TRAFFIC));
if (process.env.KERBSIDE_WATCH) Object.assign(WATCH, JSON.parse(process.env.KERBSIDE_WATCH));

export const DEEP_M = 0.3;
//: How far two outlines go into each other (m; <= 0: apart), by the least way out of the other.
export function into(a, b) {
  const box = (v) => { const [w, , l] = VEHICLE_DIMS[v.model] || VEHICLE_DIMS.sedan; return { x: v.x, z: v.z, h: l / 2, w: w / 2, fx: -Math.sin(v.yaw || 0), fz: -Math.cos(v.yaw || 0) }; };
  const A = box(a), B = box(b), dx = B.x - A.x, dz = B.z - A.z; let least = Infinity;
  for (const [ux, uz] of [[A.fx, A.fz], [-A.fz, A.fx], [B.fx, B.fz], [-B.fz, B.fx]]) {
    const r = (q) => q.h * Math.abs(q.fx * ux + q.fz * uz) + q.w * Math.abs(-q.fz * ux + q.fx * uz), gap = r(A) + r(B) - Math.abs(dx * ux + dz * uz);
    if (gap < least) least = gap; if (least <= 0) return least;
  }
  return least;
}
//: What a vehicle of the street's is and is doing, in a word or two.
export function doing(v, play, focus) {
  const far = Math.hypot(v.x - focus.x, v.z - focus.z) > 240 ? " far" : "";
  const u = play.police.units().find((q) => q.id === v.id);
  if (u) return `police ${u.phase}${far}`;
  if (v.model === "tow_truck" || v.model === "ambulance") return `${v.model} ${v.phase || ""}${far}`;
  if (v.wrecked) return "wreck";
  if (v.parked) return `parked${far}`;
  return `${v.model === "bus" ? "bus" : "traffic"}${v.sim ? "" : v.model === "bus" ? "" : " by timetable"}${v.reversing ? " reversing" : ""}${far}`;
}

//: (Only what Unreal is told of: sim.mjs snapshot's nearest 140.)
//: The middle (or another share) of a list.
const middle = (l, k = 0.5) => { const q = [...l].sort((a, b) => a - b); return q[Math.min(q.length - 1, Math.floor(q.length * k))] || 0; };
//: One run: {pairs: [{a, b, s, deep, stood}], mean_ms, wait_s, cars}. ``how``: quiet | chase (robbery at 20 s; you run) | drive (the same in a car) | crash (a wreck every two minutes).
export async function overlaps({ minutes = 10, seed = 0, how = "quiet", area = [37.7965, -122.4455, 37.8060, -122.4305], people = Boolean(process.env.KERBSIDE_PEOPLE), cachePath, step_s = 0.1, onPair = null } = {}) {
  const { R, canon } = loadCity(), F = frameOf(canon.projection), ground = readGround(DEFAULT_GROUND, F), r = rng("overlaps", how, seed);
  const T0 = Date.UTC(2026, 11, 17, 17, 0) + seed * 1000 * 60 * 7, at = { ms: T0 }, real = performance.now, clock = () => at.ms - T0 + 1e6;
  Object.defineProperty(performance, "now", { value: clock, configurable: true, writable: true });
  try {
    const live = new LiveCity({ R, district: loadDistrict({ R, canon, area, ground, ...(cachePath ? { cachePath } : {}) }), now: () => at.ms, ground });
    const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: r, self: () => null, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }), send: async () => ({ ok: true, fines: [], named: [], dispatch: true }) }));
    if (!people) { live.framePeople = () => []; const begin = live.city.scanBegin; live.city.scanBegin = function (...a) { begin.apply(this, a); this._scan.P = []; }; }
    const cost = [], law = [], hits = [], moved = new Map(), flow = [0, 0, 0, 0, 0, 0, 0];
    { const D = live.drivers, was = D.step; D.step = function (...a) { const t0 = process.hrtime.bigint(), o = was.apply(this, a); law.push(Number(process.hrtime.bigint() - t0) / 1e6); for (const h of o.hits || []) if (!h.player) { hits.push({ t: at.ms - T0, ...h }); } return o; }; }
    const S = live.streets, inCity = (q) => q.x > -1935 && q.x < -1310 && q.z > -590 && q.z < -310,   // (the tiles that are built, 60 m in from their edge, and as far as is told of in from the edge of ``area``, where every car that leaves it stands on one point)
      mid = { x: -1620, z: -450 }, nodes = [...S.reach].filter((i) => inCity(S.nodes[i]) && Math.hypot(S.nodes[i].x - mid.x, S.nodes[i].z - mid.z) < 420);
    let cur = nodes[Math.floor(r() * nodes.length)], nxt = null, from = null; const you = { x: S.nodes[cur].x, z: S.nodes[cur].z, yaw: 0 }, driving = how === "drive";
    const open = new Map(), pairs = [], stood = new Map(), longest = new Map(); let dist = 0, time = 0, wait = 0, cars = 0, steps = 0, waits = [], chased = 0;
    for (let k = 0; k < minutes * 60 / step_s; k += 1) {
      const t = k * step_s;
      // You: by the streets from corner to corner, at a walk, at a run when they are after you, or in a car.
      const on = play.police.chase?.on, pace = driving ? (on ? 14 : 9) : on ? 5 : 1.4;
      if (nxt === null) { const E = S.edges[cur].filter((e) => (driving ? e.drive : e.walk) && S.nodes[e.to] && inCity(S.nodes[e.to])), F2 = E.filter((e) => e.to !== from); const pick = (F2.length ? F2 : E)[Math.floor(r() * (F2.length || E.length))]; nxt = pick ? pick.to : nodes[Math.floor(r() * nodes.length)]; }
      const n = S.nodes[nxt], d = Math.hypot(n.x - you.x, n.z - you.z), st = Math.min(d, pace * step_s);
      if (!play.police.locked && d > 1e-6) { you.yaw = Math.atan2(-(n.x - you.x), -(n.z - you.z)); you.x += (n.x - you.x) / d * st; you.z += (n.z - you.z) / d * st; }
      if (d - st < 0.05) { from = cur; cur = nxt; nxt = null; }
      // (On the pavement: walked down the middle of the road, the street stood behind you for the whole run.)
      const e = S.edges[cur]?.find((q) => q.to === nxt), lane = driving ? 1.8 : (e?.half ?? 6) + 1.6; if (driving) play.car.vehicle = "mine";
      live.setPlayer({ x: you.x + Math.cos(you.yaw) * lane, z: you.z - Math.sin(you.yaw) * lane, yaw: you.yaw, y: 0.9, speed: pace, driving });
      if ((how === "chase" || driving) && !on && t > 20 && (k % Math.round(30 / step_s) === 0)) play.police.wanted({ offence: `o${k}`, crime: "robbery", severity: 6 }, { x: you.x, z: you.z });
      if (how === "crash" && k % Math.round(120 / step_s) === Math.round(20 / step_s)) { const v = live.vehicles.filter((q) => q.sim && q.model !== "bike" && Math.hypot(q.x - you.x, q.z - you.z) > 25 && Math.hypot(q.x - you.x, q.z - you.z) < 120)[0]; if (v) play.wrecks.set(v.id, { x: v.x, z: v.z, yaw: v.yaw }); }
      const c0 = process.hrtime.bigint(), snap = live.step(at.ms), told = new Set(snap.vehicles.map((v) => v.id)); cost.push(Number(process.hrtime.bigint() - c0) / 1e6); await null; await null; chased += play.police.chase?.on ? step_s : 0;
      const focus = live.player, V = [...play.shownVehicles, ...live.buses.map((b) => ({ ...b, model: "bus" }))].filter((v) => v.model !== "bike" && told.has(v.id));
      if (t > 5) {
        const cell = new Map(); for (const v of V) { const c = `${Math.floor(v.x / 12)},${Math.floor(v.z / 12)}`; (cell.get(c) || cell.set(c, []).get(c)).push(v); }
        const now = new Set();
        for (const v of V) for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const q of cell.get(`${Math.floor(v.x / 12) + i},${Math.floor(v.z / 12) + j}`) || []) {
          if (!(String(v.id) < String(q.id))) continue; const deep = into(v, q); if (deep <= DEEP_M) continue;
          const key = `${v.id}|${q.id}`; now.add(key); let e = open.get(key);
          if (!e) { e = { ids: [v.id, q.id], from: t, s: 0, deep: 0, still: 0, what: [doing(v, play, focus), doing(q, play, focus)].sort().join(" + "), at: { x: v.x, z: v.z }, m: Math.hypot(v.x - focus.x, v.z - focus.z), first: [v, q].map((o) => ({ ...o, vehicle: undefined, gear: undefined, route: undefined, why: ((st) => st && `${st.reason || ""}${st.blockedBy ? ` by ${st.blockedBy}` : ""} d ${st.d.toFixed(1)}${st.pull ? ` ${st.pull.phase}` : ""}${st.hit ? " hit" : ""}`)(live.drivers.stateOf(o.id)) })) }; open.set(key, e); onPair?.(e, live, play); }
          e.s += step_s; e.deep = Math.max(e.deep, deep); if (!(Math.abs(v.speed || 0) > 0.2) && !(Math.abs(q.speed || 0) > 0.2)) e.still += step_s;
        }
        for (const [key, e] of open) if (!now.has(key)) { open.delete(key); pairs.push(e); }
        for (const v of live.vehicles) if (v.sim) { if (Math.hypot(v.x - focus.x, v.z - focus.z) < 150) { flow[5] += Math.abs(v.speed || 0) * step_s; flow[6] += step_s; } dist += Math.abs(v.speed || 0) * step_s; time += step_s; const w = (Math.abs(v.speed || 0) < 0.3 ? (stood.get(v.id) || 0) + step_s : 0); stood.set(v.id, w); if (w > wait) wait = w; if (w > 60) { const l = longest.get(v.id) || longest.set(v.id, { id: v.id, s: 0, why: {} }).get(v.id), st = live.drivers.stateOf(v.id), y = st?.reason || "?"; if (w >= l.s) Object.assign(l, { s: w, to: t, x: v.x, z: v.z, model: v.model, on: st?.blockedBy || st?.waitsOn || st?.leader || null }); l.why[y] = (l.why[y] || 0) + step_s; } if (w > 0 && Math.abs(w - 60) < step_s / 2) waits.push(v.id); }
        cars += live.vehicles.filter((v) => v.sim).length; steps += 1;
        // (The pace of all there is to be seen under way within 240 m, driven or by the timetable, by the ground each covered: with the
        // driven alone, a change that lets the rules have those that stand looks like slower traffic.)
        for (const v of live.vehicles) { const q = moved.get(v.id); if (!v.parked && !v.wrecked && v.model !== "bike" && Math.hypot(v.x - focus.x, v.z - focus.z) < 240) { if (q && q.k === k - 1) { const m = Math.hypot(v.x - q.x, v.z - q.z); if (m < 3) { flow[0] += m; flow[1] += step_s; if (Math.hypot(v.x - focus.x, v.z - focus.z) < 150) { flow[3] += m; flow[4] += step_s; } } else flow[2] += 1; } moved.set(v.id, { x: v.x, z: v.z, k }); } }
      }
      at.ms += step_s * 1000;
    }
    for (const e of open.values()) pairs.push(e);
    return { how, seed, longest: [...longest.values()].sort((a, b) => b.s - a.s).slice(0, 12), pairs, mean_ms: dist / Math.max(1, time), wait_s: wait, over_a_minute: waits.length, seen_ms: flow[0] / Math.max(1, flow[1]), hops: flow[2], near_ms: flow[5] / Math.max(1, flow[6]), near_cars: flow[6] / Math.max(1, steps * step_s), step_ms: middle(cost), step_95: middle(cost, 0.95), drive_ms: middle(law), drive_95: middle(law, 0.95), heap_mb: process.memoryUsage().heapUsed / 1e6, hits, knots: live.knots?.count || null, cars: cars / Math.max(1, steps), chased };
  } finally { Object.defineProperty(performance, "now", { value: real, configurable: true, writable: true }); }
}
export function told(runs) {
  const by = new Map(); for (const e of runs.flatMap((q) => q.pairs)) { const b = by.get(e.what) || by.set(e.what, { n: 0, long: 0, still: 0, s: 0, most: 0 }).get(e.what); b.n += 1; b.s += e.s; b.long += e.s > 0.5; b.still += e.still > 0.3; b.most = Math.max(b.most, e.s); }
  const all = runs.flatMap((q) => q.pairs), out = [`${runs[0].how}: ${runs.length} runs, ${all.length} pairs, over half a second ${all.filter((e) => e.s > 0.5).length}, standing ${all.filter((e) => e.still > 0.3).length}; ${runs.reduce((s, q) => s + q.cars, 0) / runs.length | 0} cars driven, mean ${(runs.reduce((s, q) => s + q.mean_ms, 0) / runs.length).toFixed(2)} m/s, longest wait ${Math.max(...runs.map((q) => q.wait_s)).toFixed(0)} s, waits of a minute ${runs.reduce((s, q) => s + q.over_a_minute, 0)}${runs[0].chased ? `, chased ${runs.map((q) => q.chased.toFixed(0)).join("/")} s` : ""}`];
  if (runs[0].step_ms) { const mean = (k) => runs.reduce((t, q) => t + q[k], 0) / runs.length; out.push(`  a step ${mean("step_ms").toFixed(1)} ms (95 in 100 under ${mean("step_95").toFixed(1)}), the drivers' part ${mean("drive_ms").toFixed(1)} (${mean("drive_95").toFixed(1)}), heap ${mean("heap_mb").toFixed(0)} MB; crashes of their own ${runs.reduce((t, q) => t + q.hits.length, 0)}`); }
  // (A bus and a car nose to nose: server/live/knots.mjs.)
  { const n = runs.map((q) => q.knots).filter(Boolean), sum = (k) => n.reduce((t, q) => t + q[k], 0); if (n.length) out.push(`  bus and car nose to nose ${sum("knots")}: the car backed up ${sum("backed")}, the bus let through it ${sum("through")}`); }
  // (Who waited longest, where, and what for: the seconds under each reason since it had stood a minute.)
  for (const l of runs.flatMap((q) => q.longest || []).sort((a, b) => b.s - a.s).slice(0, 8)) out.push(`  waited ${l.s.toFixed(0)} s to ${l.to.toFixed(0)}: ${l.id} ${l.model} at ${l.x.toFixed(0)},${l.z.toFixed(0)}, ${Object.entries(l.why).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", ")}; for ${l.on}`);
  for (const [k, b] of [...by].sort((x, y) => y[1].s - x[1].s)) out.push(`  ${String(b.n).padStart(5)} ${k.padEnd(52)} over 0.5 s ${String(b.long).padStart(4)}  standing ${String(b.still).padStart(4)}  longest ${b.most.toFixed(1)} s`);
  return out.join("\n");
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "told") { const all = readFileSync(process.argv[3], "utf8").trim().split("\n").map((l) => JSON.parse(l)); for (const how of new Set(all.map((q) => q.how))) console.log(told(all.filter((q) => q.how === how))); process.exit(0); }
  const first = Number(process.env.KERBSIDE_SEED || 0), out = process.env.KERBSIDE_OUT;
  const minutes = Number(process.argv[2] || 10), seeds = Number(process.argv[3] || 3), hows = process.argv.slice(4), each = Number(process.env.KERBSIDE_EACH || 0);
  for (const how of hows.length ? hows : ["quiet", "chase", "crash"]) {
    const runs = []; for (let s = first; s < first + seeds; s += 1) { const q = await overlaps({ minutes, seed: s, how }); runs.push(q); if (out) appendFileSync(out, `${JSON.stringify({ ...q, minutes, pairs: q.pairs.map(({ first: _, ...e }) => e) })}\n`); }
    console.log(told(runs));
    if (each) for (const e of runs.flatMap((q) => q.pairs.map((p) => ({ ...p, seed: q.seed }))).sort((a, b) => b.s - a.s).slice(0, each)) console.log("   ", `seed ${e.seed} ${e.from.toFixed(1)}s`, `${e.s.toFixed(1)}s`, `still ${e.still.toFixed(1)}`, `${e.deep.toFixed(2)} m deep`, e.what, e.ids.join(" "), e.first.map((v) => `${v.model} ${v.x.toFixed(1)},${v.z.toFixed(1)} yaw ${(v.yaw || 0).toFixed(2)} v ${(v.speed || 0).toFixed(1)} ${v.why || ""}`).join(" | "), `${e.m.toFixed(0)} m off`);
  }
  process.exit(0);
}
