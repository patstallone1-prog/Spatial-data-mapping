// The words over the street and their arrow say what the drawn line does (server/live/way-words.mjs; docs/198). On 30 December
// they said "Turn sharp left now" for a home ahead on the right: the bend from the few metres that get you onto the way.
import assert from "node:assert/strict";
import { test } from "node:test";
import { guidePlan } from "../docs/city/phone/guide-plan.mjs";
import { DEFAULT_CACHE } from "../server/live/district.mjs";
import { LiveSidecar } from "../server/live/serve.mjs";
import { cornersOf, nextOf, wrap } from "../server/live/way-words.mjs";

const EAST = -Math.PI / 2, NORTH = 0, SOUTH = Math.PI, WEST = Math.PI / 2, planOf = (pts, names) => { const p = guidePlan(pts, names || []); return [p, cornersOf(p)]; };

test("what gets you onto the way is no turn; which way it goes is told from the way you face", () => {
  // Eight metres back and down to the street, then east along it, then south.
  const [p, c] = planOf([[0, 0], [-4, 8], [60, 8], [60, 90]], [null, "Chestnut Street", "Fillmore Street"]), say = (yaw, more) => nextOf(p, c, { along: 0, yaw, ...more });
  const e = say(EAST); assert.equal(e.turn, null); assert.equal(e.next.dir, "right"); assert.equal(e.next.onto, "Fillmore Street"); assert.ok(e.toNext > 60);
  assert.equal(say(NORTH).turn, "right"); assert.equal(say(SOUTH).turn, "left"); assert.equal(say(WEST).turn, "round");
});
test("a corner is said by its side ahead of you, until you have turned; a crossing's jog is none", () => {
  const [p, c] = planOf([[0, 0], [100, 0], [100, 6], [106, 6], [106, 100]], [null, null, null, "Bay Street"]); assert.equal(c.length, 1); assert.equal(c[0].dir, "right"); assert.equal(c[0].sharp, false);
  const at = (along, yaw, faced = true, piece = 1) => nextOf(p, c, { along, yaw, faced, piece });
  assert.deepEqual([at(50, EAST).next.dir, Math.round(at(50, EAST).toNext)], ["right", 50]); assert.equal(at(95, EAST).turn, "right"); assert.equal(at(108, EAST, false).turn, "right", "past it and not turned yet"); assert.equal(at(108, SOUTH, false).turn, null);
  assert.equal(planOf([[0, 0], [50, 0], [50, 7], [110, 7]])[1].length, 0, "goes on as it came");
  assert.equal(planOf([[0, 0], [90, 0], [90, 8]])[1].length, 0, "to the door");
});

// ---- the real city: random starts, facings and goals, the words against the line Unreal draws ----------------------------------
const dirOf = (L, d, span = 14) => { const at = (q) => { let s = 0; for (let i = 1; i < L.length; i += 1) { const l = Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]); if (s + l >= q && l > 0) { const t = Math.max(0, q - s) / l; return [L[i - 1][0] + (L[i][0] - L[i - 1][0]) * t, L[i - 1][1] + (L[i][1] - L[i - 1][1]) * t]; } s += l; } return L[L.length - 1]; }, a = at(d), b = at(d + span); return Math.hypot(b[0] - a[0], b[1] - a[1]) > 3 ? Math.atan2(b[1] - a[1], b[0] - a[0]) : null; };
const long = (L) => L.reduce((n, p, i) => n + (i ? Math.hypot(p[0] - L[i - 1][0], p[1] - L[i - 1][1]) : 0), 0), deg = (a) => Math.round((a * 180) / Math.PI);
//: What is wrong with ``way`` (its words and its arrow) for the line ``L`` from you on and the way you face; null when they agree.
function wrong(way, L, yaw) {
  const face = Math.atan2(-Math.cos(yaw), -Math.sin(yaw)), all = long(L), rel = (d) => { const h = dirOf(L, d); return h === null ? null : deg(wrap(h - face)); }, near = []; for (let d = 0; d <= 34; d += 2) { const q = rel(d); if (q !== null) near.push(q); }
  const m = /^Turn (sharp )?(left|right)( onto .+?)? (now|in (\d+) m)$/.exec(way.words);
  if (way.words === "Turn round") return way.turn !== "back" ? "arrow" : near.some((q) => Math.abs(q) > 125) ? null : `round, and the line goes ${near}`;
  const u = /^Turn round in (\d+) m$/.exec(way.words);
  if (u) { const N = Number(u[1]); if ((N < 58 && way.turn !== "back") || (N > 62 && way.turn !== "on")) return `arrow ${way.turn}`; for (let d = Math.max(0, N - 14); d <= N + 34; d += 2) { const a = dirOf(L, Math.max(0, N - 26), 12), b = dirOf(L, d, 12); if (a !== null && b !== null && Math.abs(deg(wrap(b - a))) > 135) return null; if (N <= 26 && b !== null && Math.abs(deg(wrap(b - face))) > 135) return null; } return `it does not go back at ${N}`; }
  if (m) {
    const sign = m[2] === "right" ? 1 : -1, N = Number(m[5] || 0); if (N < 58 && way.turn !== m[2]) return `arrow ${way.turn}`; if (N > 62 && way.turn !== "on") return `arrow ${way.turn} far off`;
    const seen = near.some((q) => q * sign > 25 && Math.abs(q) < 155); if (N <= 20 && seen) return null; if (m[4] === "now") return `near, and from you the line goes ${near}`;
    for (let d = N - 14; d <= N + 34; d += 2) { const a = dirOf(L, Math.max(0, Math.min(N, d) - 14), 12), b = dirOf(L, d + 2, 12); /* (a curve has its way round later) */ if (a !== null && b !== null && deg(wrap(b - a)) * sign > 22) return null; } return `no such bend at ${N}`;
  }
  const g = /^Go on ([\d.]+) (m|km)$/.exec(way.words); if (!g) return /^Off the route/.test(way.words) ? null : `what is "${way.words}"`;
  if (way.turn !== "on") return `arrow ${way.turn}`;
  if (all > 24 && !near.some((q) => Math.abs(q) < 75)) return `on, and the line goes ${near}`;
  // Nothing big before it is up: a bend that stays one (a jog goes on as it came), past what gets you onto the way.
  const N = Math.min(400, Number(g[1]) * (g[2] === "km" ? 1000 : 1)); for (let d = 34; d < Math.min(N, all) - 30; d += 4) { if (d < 50 && Math.abs(rel(d + 14)) < 45) continue; /* (you face the way it goes on already) */ const a = dirOf(L, d - 14, 12), b = dirOf(L, d + 14, 12), c = dirOf(L, d - 26, 12), e = dirOf(L, Math.min(d + 26, all - 12), 12), f = dirOf(L, d - 38, 12), g2 = dirOf(L, Math.min(d + 38, all - 12), 12); if ([a, b, c, e].every((q) => q !== null) && Math.abs(deg(wrap(b - a))) > 60 && Math.abs(deg(wrap(e - c))) > 60 && (d < 38 || Math.abs(deg(wrap(g2 - f))) > 45)) return `on, past a bend of ${deg(wrap(b - a))} at ${d}`; }
  return null;
}
test("in the real city the words and the arrow are the drawn line's, at the start and all the way along it", () => {
  let ms = Date.UTC(2026, 11, 17, 21), seed = 12345; const s = new LiveSidecar({ cachePath: DEFAULT_CACHE, state: null, area: "marina", log: () => {}, now: () => ms }), rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  s.state = null; s.load(); s.hoops?.stop?.(); s.hoops = null; s.step(); const play = s.city.play, S = play.live.streets; play.now = () => ms;
  const inside = S.nodes.filter((n) => n && n.x > -2500 && n.x < 200 && n.z > -900 && n.z < 400), pick = () => inside[Math.floor(rnd() * inside.length)];
  const put = (x, z, yaw, car) => { Object.assign(play.at, { x, z, yaw }); Object.assign(play.car, { active: car, x, z, yaw, speed: car ? 8 : 0 }); ms += 200; };
  const drawn = () => { const t = play.corner.told({ have: play.corner.n }), n = play.corner.snapshot().from, at = play.focus(), pts = []; for (let i = n * 2; i < t.route.length; i += 2) pts.push([t.route[i] / 10, t.route[i + 1] / 10]); return [[at.x, at.z], ...pts]; };
  const bad = [], kinds = {}; let said = 0, tried = 0;
  const look = (what) => { const way = play.guide.told(); if (!way) return false; const L = drawn(), at = play.focus(), why = wrong(way, L, at.yaw); said += 1; const k = way.words.replace(/ onto .*? (now|in)/, " $1").replace(/[\d.]+ k?m/, "N"); kinds[k] = (kinds[k] || 0) + 1; if (why) bad.push(`${what}: "${way.words}" [${way.turn}] ${why}; at ${at.x.toFixed(1)},${at.z.toFixed(1)} facing ${deg(at.yaw)}; ${L.slice(0, 4).concat(L.slice(-4)).map((p) => p.map(Math.round).join(",")).join(" ")}`); return true; };
  // The one that was seen: on Chestnut at Fillmore, facing east, for the home ahead on the right.
  put(-1477.19, -353.2, EAST, false); const home = { x: -1444, z: -330 }; play.guide.start({ id: "home", name: "Home", x: home.x, z: home.z, kind: "home" }); const seen = play.guide.told(); console.log(`# seen: "${seen.words}" [${seen.turn}] ${seen.left}; home ${home.x.toFixed(1)},${home.z.toFixed(1)}; ${JSON.stringify(drawn())}`); assert.match(seen.words, /^Turn right onto Fillmore St in (15|20|25) m$/); assert.equal(seen.turn, "right"); look("seen");
  for (let i = 0; i < 900; i += 1) {
    const a = pick(), b = pick(), car = i % 3 === 0, r = car ? 3 : 14, x = a.x + (rnd() - 0.5) * 2 * r, z = a.z + (rnd() - 0.5) * 2 * r; if (Math.hypot(a.x - b.x, a.z - b.z) < 40) continue; tried += 1;
    put(x, z, (rnd() - 0.5) * 2 * Math.PI, car); play.guide.start({ id: `t${i}`, name: "There", x: b.x + (rnd() - 0.5) * 30, z: b.z + (rnd() - 0.5) * 30, kind: "place" }); if (!look(`${i} start`)) continue;
    if (i % 6) continue;
    // Along it, facing where one goes.
    for (let n = 0; n < 220; n += 1) { const L = drawn(), h = dirOf(L, 0, 5); if (h === null || long(L) < 8) break; const at = play.focus(), d = car ? 5 : 3; put(at.x + Math.cos(h) * d, at.z + Math.sin(h) * d, Math.atan2(-Math.cos(h), -Math.sin(h)), car); if (!look(`${i} step ${n}`)) break; }
  }
  play.guide.stop(); s.close?.(); console.log(`# ${tried} ways, ${said} words, ${bad.length} wrong; ${JSON.stringify(kinds)}`); for (const b of bad.slice(0, 40)) console.log(`# ${b}`);
  assert.equal(bad.length, 0, `${bad.length} of ${said}`);
});
