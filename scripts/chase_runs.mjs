// How chases go, over many of them: someone who runs, who drives, who hides, who only shuffles about
// where they are, and who will not put a weapon down, on the Marina's own streets and between its own
// buildings, with the police as the game has them (docs/city/police.mjs, chase.mjs). For each: how long it
// lasted and how it ended.
//   node scripts/chase_runs.mjs [seeds] [severity] [kinds...]      (CHASE_SEED0: the first seed)
import { pathToFileURL } from "node:url";
import { createChase } from "../docs/city/chase.mjs";
import { alongRoute, rng } from "../docs/city/people.mjs";
import { createPolice } from "../docs/city/police.mjs";
import { loadCity } from "../server/city/http.mjs";
import { THREE } from "../server/live/boxes.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LiveCity } from "../server/live/sim.mjs";

//: (CHASE_SPRINT: how fast you really get along, m/s: 4.4 to 5 is what it came to in Unreal. CHASE_STEPS: a step's least and most, s: ".1,.3" is a busy machine.)
const PACE = Number(process.env.CHASE_SPRINT || 5.36), EVEN = (process.env.CHASE_STEPS || "0.1,0.1").split(",").map(Number), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
//: You tire as you do in the game (rules.json vitals.stamina, server/live/tiring.mjs): a sprint while they see you or are near, a walk when
//: they are not; run out, the slower share of a walk. CHASE_FROM: what you begin on, of 100. CHASE_MOST: how long a chase is followed, s.
const FROM = Number(process.env.CHASE_FROM || 0), MOST = Number(process.env.CHASE_MOST || 620);
//: Somewhere out of sight within reach of ``me``: walked to round the buildings, seen from the fewest points of the streets about. {way: [{x, z}...]} | null
export function hidingPlace(T, me, reach = 36) {
  const G = 1.5, key = (i, j) => `${i},${j}`, from = new Map([[key(0, 0), null]]), todo = [[0, 0, 0]], spots = []; let n = 0;
  while (todo.length) { const [i, j, d] = todo.shift(); if ((n += 1) % 7 === 0) spots.push([i, j, d]);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = key(i + a, j + b), x = me.x + (i + a) * G, z = me.z + (j + b) * G; if (from.has(k) || d + G > reach || [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].some(([p, q]) => T.wall(x + p, z + q))) continue; from.set(k, key(i, j)); todo.push([i + a, j + b, d + G]); } }
  const eyes = []; T.streets.nodes.forEach((q, i) => { if (Math.hypot(q.x - me.x, q.z - me.z) > 110) return; for (const e of T.streets.edges[i]) { const o = T.streets.nodes[e.to], m = Math.max(1, Math.round(e.length / 14)); if (e.to > i) for (let k = 0; k <= m; k += 1) { const p = { x: q.x + (o.x - q.x) * k / m, z: q.z + (o.z - q.z) * k / m }; if (Math.hypot(p.x - me.x, p.z - me.z) < 75) eyes.push(p); } } });
  let best = null, bs = Infinity; for (const [i, j, d] of spots) { const p = { x: me.x + i * G, z: me.z + j * G }, s = eyes.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 60 && !T.sight(e.x, e.z, p.x, p.z)).length + d * 0.04; if (s < bs) { bs = s; best = key(i, j); } }
  if (!best) return null; const way = []; for (let k = best; k; k = from.get(k)) { const [i, j] = k.split(",").map(Number); way.unshift({ x: me.x + i * G, z: me.z + j * G }); } return { way, seenFrom: Math.round(bs) };
}
export function town(cachePath = undefined, area = undefined) {
  const { R, canon } = loadCity(), live = new LiveCity({ R, district: loadDistrict({ R, canon, ...(cachePath ? { cachePath } : {}), ...(area ? { area } : {}) }), now: () => Date.UTC(2026, 11, 17, 21, 0), transit: false });
  const wall = (x, z) => Boolean(live.city.footprintAt(x, z));
  const sight = (ax, az, bx, bz) => { const n = Math.min(40, Math.ceil(Math.hypot(bx - ax, bz - az) / 2.5)); for (let i = 1; i < n; i += 1) if (wall(ax + (bx - ax) * i / n, az + (bz - az) * i / n)) return true; return false; };
  return { R, streets: live.streets, wall, sight, stepAway: (r, x, z, k) => { for (const a of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1]) { const c = Math.cos(a), s = Math.sin(a), w = { x: x * c - z * s, z: x * s + z * c }; if (wall(r.x + w.x * 0.7, r.z + w.z * 0.7)) continue; r.x += w.x * k; r.z += w.z * k; return w; } return { x, z }; } };
}

//: One chase: {kind, minutes, ending: "got away" | "held down" | "pulled over" | "shot" | "still going", most (cars), first_s}.
export async function chase(T, kind, seed, severity = 5) {
  const SPRINT = T.sprint || PACE, STEPS = T.steps || EVEN, { R, streets } = T, r = rng("chase-runs", kind, seed), said = [], home = { x: 0, z: 0, yaw: 0, label: "home" };
  const nodes = [...streets.reach].filter((i) => { const n = streets.nodes[i]; return Math.hypot(n.x - T.at.x, n.z - T.at.z) < T.at.r; }), node = () => nodes[Math.floor(r() * nodes.length)];
  let cur = node(), end = null, t = 0; const n0 = streets.nodes[cur], you = { x: n0.x + 2, z: n0.z + 2, yaw: r() * 6.28 }, car = { active: kind === "drives", x: n0.x, z: n0.z, yaw: 0, speed: 0 };
  const patrols = []; for (let k = 0; patrols.length < 4 && k < 400; k += 1) { const i = Math.floor(r() * streets.nodes.length), n = streets.nodes[i]; const d = Math.hypot(n.x - n0.x, n.z - n0.z); if (streets.reach.has(i) && d > 180 && d < 520) patrols.push({ id: `p${k}`, x: n.x, z: n.z, yaw: r() * 6 }); }
  const police = createPolice({ THREE, R, group: new THREE.Group(), notify: (s) => said.push(s), send: async () => ({ ok: true, fines: [], named: [] }), me: () => you, car, fmt: String, speedLimitAt: () => 11.2, streets: () => streets, alongRoute, lane: () => 0,
    patrolCars: () => patrols, stationAt: () => ({ x: n0.x + 300, z: n0.z + 330 }), arrestCut: (b, h, done) => { end ||= car.active ? "pulled over" : "held down"; done(); }, exitCar: () => { end ||= "pulled over"; }, entering: () => false, placeAvatar: (x, y, z) => { you.x = x; you.z = z; }, avatarVisible() {}, faceYaw() {}, hasMove: () => false, playMove: () => null, stopMove() {},
    sightBlocked: T.sight, incident() {}, wallNear: () => null, kerbNear: () => null, groundAt: () => 0, homeAt: () => home, chase: createChase(R), armed: () => kind === "armed", pace: () => 0, fired: () => { end ||= "shot"; }, away: () => { end ||= "got away"; }, stepAway: T.stepAway });
  police.wanted({ offence: "o1", crime: "robbery", severity }, { x: you.x, z: you.z, driving: car.active });
  const heads = { sweep: 0, exit: 0, "head off": 0, "last place": 0 }; let think = 0, way = {}, nxt = null, most = 0, first = null, slow = 0, been = new Map(), away = 0, hide = null, wind = FROM || R.vitals.start.stamina; const V = R.vitals.stamina, WALK = R.law.chase.your_walk_ms;
  const eyes = () => police.units().filter((u) => u.phase !== "leaving").flatMap((u) => (u.officer ? [{ ...u.officer, foot: true }] : [{ x: u.x, z: u.z }]));
  const seen = () => police.chase.found && police.chase.unseen_s < 0.3;
  //: How far you have got in the last second and a half, so as to know whether you were on the move when it ended.
  const steps = []; let on = 0, still = 0;
  //: (Now and then something stops you short: a pole, a parked car, a corner. T.snags or CHASE_SNAGS: the longest, s.)
  let snagged = -1, nextSnag = 6; const SNAG = T.snags ?? Number(process.env.CHASE_SNAGS || 0);
  while (!end && t < MOST) {
    const DT = STEPS[0] + (STEPS[1] - STEPS[0]) * r();
    if (SNAG && t > nextSnag) { snagged = t + SNAG * (0.4 + 0.6 * r()); nextSnag = snagged + 5 + r() * 12; }
    const E = eyes(); if (first === null && police.chase.found) first = t;
    // (At rest till they are about; then off. Whoever means to hide goes as soon as the game says they have been reported.)
    const flee = kind !== "shuffles" && (police.chase.found || (kind === "hides" && police.chase.on));
    if (kind === "drives") {
      if (nxt === null) { const pick = streets.edges[cur].filter((e) => e.drive && streets.reach.has(e.to)); if (!pick.length) { cur = streets.nearest(car.x, car.z, "drive", 200); car.speed = 0; /* (no way on: stood there, and it said it was going) */ } else { let best = -1e9; for (const e of pick) { const n = streets.nodes[e.to], away = Math.min(...E.map((q) => dist(q, n)), 160), s = away + (been.get(e.to) || 0) * -25 + r() * 30 + (e.to === way.from ? -60 : 0); if (s > best) { best = s; nxt = e.to; } } been.set(nxt, (been.get(nxt) || 0) + 1); } }
      if (nxt !== null) { const n = streets.nodes[nxt], d = dist(car, n), yaw = Math.atan2(-(n.x - car.x), -(n.z - car.z)), turn = Math.abs(Math.atan2(Math.sin(yaw - car.yaw), Math.cos(yaw - car.yaw)));
        const cop = (yw, m) => E.some((q) => { if (q.foot) return false; const a = -(q.x - car.x) * Math.sin(yw) - (q.z - car.z) * Math.cos(yw), b = (q.x - car.x) * Math.cos(yw) - (q.z - car.z) * Math.sin(yw); return a > 0.5 && a < m && Math.abs(b) < 2.6; });
        // (Turned round in the street in five seconds, a three-point turn, and not with one of them within three lengths behind.)
        // (A police car across the road ahead is a wall: braked for, turned round before, and with another behind there is no way out. One in four tries the gap beside it.)
        const block = cop(yaw, 6 + car.speed * 0.9), back = cop(yaw + Math.PI, 14), gap = block && Math.floor(t / 4 + seed) % 4 === 0;
        const top = !flee ? 9 : block && !gap ? 0 : gap ? 5 : turn > 0.5 ? 8 : 21; car.speed = Math.max(0, car.speed + Math.max(-9 * DT, Math.min(4 * DT, top - car.speed))); if (block && !gap && car.speed < 1 && !back && (slow += DT) > 5) { slow = 0; const k = cur; cur = nxt; nxt = k; car.speed = 1; }
        const st = Math.min(d, car.speed * DT); car.x += ((n.x - car.x) / (d || 1)) * st; car.z += ((n.z - car.z) / (d || 1)) * st; car.yaw += Math.max(-2.5 * DT, Math.min(2.5 * DT, Math.atan2(Math.sin(yaw - car.yaw), Math.cos(yaw - car.yaw)))); if (d - st < 0.5) { way.from = cur; cur = nxt; nxt = null; } }
      you.x = car.x; you.z = car.z; you.yaw = car.yaw;
    } else if (kind === "shuffles") { you.x += Math.sin(t * 2) * 0.05; you.z += Math.cos(t * 2) * 0.05; }
    else if (flee && kind === "hides" && !police.locked && !seen() && (away += DT) > 8 + seed % 6) {
      hide ||= hidingPlace(T, you) || { way: [] }; const to = hide.way[0], pace = hide.way.length ? (wind < V.low ? WALK * V.slow_factor : WALK) : 0; if (to) { const d = dist(you, to), st = Math.min(d, pace * DT); if (d > 0.01) { you.yaw = Math.atan2(-(to.x - you.x), -(to.z - you.z)); you.x += (to.x - you.x) / d * st; you.z += (to.z - you.z) / d * st; } if (d - st < 0.2) hide.way.shift(); }
      nxt = null; cur = streets.nearest(you.x, you.z, "walk", 200) ?? cur;
    } else if (flee && !police.locked) {
      if (seen()) { away = 0; hide = null; }
      const hot = seen() || E.some((e) => dist(e, you) < 45), PACE_NOW = wind < V.low ? WALK * V.slow_factor : hot ? SPRINT : WALK; if (PACE_NOW === SPRINT) wind -= V.sprint_per_second * DT;
      // (By the streets and paths, looking a couple of corners on: never for one that they would be at first.)
      if ((think -= DT) <= 0 || nxt === null) {
        think = 0.8; const from = [[cur, dist(you, streets.nodes[cur]), null]]; if (nxt !== null) from.push([nxt, dist(you, streets.nodes[nxt]), null]);
        const far = new Map(), todo = from.map(([n, d]) => [n, d, n]); let best = -1e9, pick = nxt ?? cur;
        while (todo.length) { todo.sort((a, b) => a[1] - b[1]); const [n, d, first] = todo.shift(); if (far.has(n) || d > 170) continue; far.set(n, d); const q = streets.nodes[n]; let room = 90; for (const e of E) room = Math.min(room, dist(e, q) / (e.foot ? 1 : 2) - d * (e.foot ? 0.9 : 0.6)); if (room < 3 && d > 0.5) continue;
          const v = room + d * 0.35 + r() * 6 + (kind === "hides" && E.every((e) => dist(e, q) > 70 || T.sight(e.x, e.z, q.x, q.z)) ? 40 : 0); if (v > best && d > 1) { best = v; pick = first; } for (const e of streets.edges[n]) if (e.walk && !far.has(e.to)) todo.push([e.to, d + e.length, first === cur && dist(you, streets.nodes[cur]) < 0.6 ? e.to : first]); }
        if (nxt !== null && pick === cur && dist(you, streets.nodes[cur]) >= 0.6) { const k = cur; cur = nxt; nxt = k; } else if (pick !== cur) nxt = pick; else nxt ??= streets.edges[cur].find((e) => e.walk)?.to ?? cur;
      }
      const n = streets.nodes[nxt], d = dist(you, n), st = Math.min(d, snagged > t ? 0 : PACE_NOW * DT); if (d > 0.01) { you.yaw = Math.atan2(-(n.x - you.x), -(n.z - you.z)); you.x += ((n.x - you.x) / d) * st; you.z += ((n.z - you.z) / d) * st; }
      if (d - st < 0.4) { cur = nxt; nxt = null; }
    }
    if (T.log && Math.round(t * 10) % 10 === 0) { const v = dist(you, T.was || you); T.was = { ...you }; T.log.push(`${t.toFixed(0)}s v ${v.toFixed(1)} seen ${seen()} cars ${police.vehicles().length} ` + police.units().map((u) => u.officer ? `O${dist(u.officer, you).toFixed(0)}` : `c${dist(u, you).toFixed(0)}`).join(" ")); }
    for (const m of police.minds()) if (m.share && !m.sees) heads[m.share] += DT;
    if (T.watch) T.watch({ t, you, seen: seen(), hide, away, wind, police, cur });
    steps.push([t, you.x, you.z]); while (steps[0][0] < t - 1.5) steps.shift(); on = Math.hypot(you.x - steps[0][1], you.z - steps[0][2]) / Math.max(0.1, t - steps[0][0]); if (!police.locked) still = on;
    for (let left = DT; left > 1e-3; left -= 0.1) { police.frame(Math.min(left, 0.1)); await null; } t += DT; most = Math.max(most, police.vehicles().length); if (!police.chase.on && !end && !police.locked && t > 5 && !said.includes("You got away.")) { for (let k = 0; k < 400 && !end; k += 1) { police.frame(0.1); await null; } end ||= "over"; }
  }
  return { kind, seed, minutes: t / 60, from_seen: first === null ? null : (t - first) / 60, ending: end || "still going", most, going: still, heads, wind };
}
export async function runs(T, kind, seeds, severity) { const out = []; const S0 = Number(process.env.CHASE_SEED0 || 0); for (let s = S0; s < S0 + seeds; s += 1) out.push(await chase(T, kind, s, severity)); return out; }
export function told(list) {
  const m = list.map((q) => q.minutes).sort((a, b) => a - b), f = list.map((q) => q.from_seen ?? 0).sort((a, b) => a - b), q = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1), n = {}; for (const e of list) n[e.ending] = (n[e.ending] || 0) + 1;
  const early = list.filter((e) => e.minutes < 3 && e.ending !== "shot"), going = early.filter((e) => e.going > (e.kind === "drives" ? 0.7 : 2.5));
  return `${list[0].kind.padEnd(9)} minutes: shortest ${q(m, 0)}, quarter ${q(m, 0.25)}, middle ${q(m, 0.5)}, longest ${q(m, 1)}; from first seen: middle ${q(f, 0.5)}; ${Object.entries(n).map(([k, v]) => `${k} ${v}`).join(", ")}${early.length ? `; under three minutes ${early.length}, on the move when taken ${going.length}` : ""}`;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const T = town(); T.at = { x: -1500, z: -300, r: 420 }; const seeds = Number(process.argv[2] || 50), severity = Number(process.argv[3] || 5), kinds = process.argv.slice(4);
  for (const kind of kinds.length ? kinds : ["runs", "drives", "hides", "shuffles", "armed"]) { const l = await runs(T, kind, seeds, severity); console.log(told(l)); if (process.env.CHASE_EACH) for (const e of l.filter((q) => q.minutes < 3).slice(0, Number(process.env.CHASE_EACH))) console.log("   ", e.seed, e.minutes.toFixed(2), e.ending, `going ${e.going.toFixed(1)} m/s`); }
}
