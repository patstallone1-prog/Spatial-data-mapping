// One officer on their beat and what they make of you, step by step, with the game's own police (docs/city/police.mjs,
// police-senses.mjs): you walk past, run past, drop something behind them, go round a corner, hide, are found or lost.
//   node scripts/officer_senses.mjs [--quiet]
import { pathToFileURL } from "node:url";
import { createChase } from "../docs/city/chase.mjs";
import { createPolice } from "../docs/city/police.mjs";
import { loadCity } from "../server/city/http.mjs";
import { THREE } from "../server/live/boxes.mjs";

const { R } = loadCity(), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
//: Streets 100 m apart, a block of buildings in each square of them (15 m from the street's middle).
const W = 9, id = (i, j) => i * W + j, nodes = [], edges = [], at = (v) => Math.max(0, Math.min(W - 1, Math.round(v / 100) + 4));
for (let i = 0; i < W; i += 1) for (let j = 0; j < W; j += 1) { nodes.push({ x: (i - 4) * 100, z: (j - 4) * 100, drive: true, walk: true }); edges.push([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [i + a, j + b]).filter(([a, b]) => a >= 0 && b >= 0 && a < W && b < W).map(([a, b]) => ({ to: id(a, b), length: 100, drive: true, walk: true }))); }
const streets = { nodes, edges, nearest: (x, z) => id(at(x), at(z)), route: (m, n) => (m === n ? null : { a: nodes[m], b: nodes[n], length: Math.abs(nodes[m].x - nodes[n].x) + Math.abs(nodes[m].z - nodes[n].z) }) };
const alongRoute = (r, d) => { const f = Math.abs(r.b.x - r.a.x); if (d < f) { const s = Math.sign(r.b.x - r.a.x); return { x: r.a.x + s * d, z: r.a.z, yaw: -s * Math.PI / 2 }; } const s = Math.sign(r.b.z - r.a.z) || 1; return { x: r.b.x, z: r.a.z + s * Math.min(d - f, Math.abs(r.b.z - r.a.z)), yaw: s < 0 ? 0 : Math.PI }; };
const off = (v) => Math.abs(((v % 100) + 150) % 100 - 50), wall = (x, z) => off(x) > 15 && off(z) > 15;
const blocked = (ax, az, bx, bz) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5); for (let i = 1; i < n; i += 1) if (wall(ax + (bx - ax) * i / n, az + (bz - az) * i / n)) return true; return false; };

//: ``reported``: they are looking for you. ``you(t, me, cop)``: moves you; what it gives back is a noise ("crash_small"), or null.
export async function scene({ you: move, start, reported = false, seconds = 20, cop: c0 = { x: 0, z: 0, yaw: 0 }, tall = [], cars = [] }) {
  const me = { ...start, yaw: 0 }, cop = { id: "b1", name: "Ana Park", foot: true, ...c0 }, said = [], noises = [], rows = []; let clock = 0, held = null, n = 0, caught = false;
  const police = createPolice({ THREE, R, group: new THREE.Group(), notify: (s) => said.push(s), send: async () => ({ ok: true, fines: [], named: [] }), me: () => me, car: { active: false, speed: 0 }, fmt: String, speedLimitAt: () => 11, streets: () => streets, alongRoute, lane: () => 0, patrolCars: () => cars, stationAt: () => ({ x: 0, z: 400 }), arrestCut: (b, h, done) => { caught = true; done(); }, exitCar() {}, entering: () => false, placeAvatar() {}, avatarVisible() {}, faceYaw() {}, hasMove: () => false, playMove: () => null, stopMove() {},
    sightBlocked: blocked, incident() {}, wallNear: () => null, kerbNear: () => null, groundAt: () => 0, homeAt: () => ({ x: 0, z: 0, yaw: 0 }), chase: createChase(R), beat: () => (police.hidden("b1") ? [] : [cop]), noises: () => noises.splice(0), tall: () => tall, open: (x, z) => !wall(x, z), release: (i, o) => { held = null; Object.assign(cop, { x: o.x, z: o.z, yaw: o.yaw }); },
    stepAway: (r, x, z, k) => { for (const a of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) { const c = Math.cos(a), s = Math.sin(a), w = { x: x * c - z * s, z: x * s + z * c }; if (wall(r.x + w.x * 0.7, r.z + w.z * 0.7)) continue; r.x += w.x * k; r.z += w.z * k; return w; } return { x, z }; } });
  if (reported) police.wanted({ offence: "o1", crime: "robbery", severity: 5 }, { x: reported.x ?? me.x, z: reported.z ?? me.z });
  for (; clock < seconds && !caught; clock += 0.1) {
    const now = () => police.people().find((q) => q.id === "officer:b1") || cop, k = police.locked ? null : move(clock, me, now()); if (k) noises.push({ kind: k.kind || k, x: k.x ?? me.x, z: k.z ?? me.z, n: `n${n += 1}` });
    const entry = { x: cop.x, z: cop.z, yaw: cop.yaw }; if (!police.hidden("b1") && police.personFrame("b1", entry, {}, 0.1)) Object.assign(cop, { x: entry.x, z: entry.z, yaw: entry.yaw, gesture: entry.gesture, moving: entry.moving }); else Object.assign(cop, { gesture: null, moving: false });
    police.frame(0.1); await null; const m = police.minds().find((q) => q.id === "b1"), o = now();
    rows.push({ t: clock, level: m?.level || "calm", s: m?.s || 0, why: m?.why || "", sees: Boolean(m?.sees), doing: m?.doing || "", x: o.x, z: o.z, yaw: o.yaw, look: /^look/.test(o.gesture?.kind || "") ? o.gesture.kind.replace("_", " to the ") : "", moving: Boolean(o.moving), gap: dist(o, me), chase: Boolean(police.chase?.on) });
  }
  return { rows, said, caught, police };
}
const walk = (v, x = 3) => (t, me) => { me.x = x; me.z = 14 - v * t; return null; };
export const SCENES = {
  "walk past him, nobody has reported you": { start: { x: 3, z: 14 }, you: walk(4.02), seconds: 24 },
  "run past him": { start: { x: 3, z: 14 }, you: walk(5.36), seconds: 14 },
  "drop something behind him": { start: { x: 1, z: 7 }, you: (t) => (Math.abs(t - 1) < 0.05 || Math.abs(t - 3) < 0.05 ? "crash_small" : null), seconds: 30 },
  "reported: run off round two corners, and away": { start: { x: 2, z: -62 }, reported: true, seconds: 100, you: (t, me, cop) => { if (!me.off && dist(me, cop) > 46) { me.z += 0.13; return null; } me.off = true; if (me.z > -98 && me.x < 50) me.z -= 0.52; else if (me.x < 98) me.x += 0.52; else if (me.z < 60) me.z += 0.52; return null; } },
  "reported: he sees you, and you stand still behind a van": { start: { x: 6, z: -30 }, reported: true, seconds: 90, tall: [{ x: 9, z: -50, yaw: 0, width: 2.1, length: 6 }], you: (t, me, cop) => { if (!me.off && t < 4) return null; me.off = true; const to = me.z > -54 && me.x < 10.5 ? { x: 11, z: -46 } : { x: 11, z: -50 }, L = dist(me, to); if (L > 0.3) { me.x += (to.x - me.x) / L * Math.min(L, 0.52); me.z += (to.z - me.z) / L * Math.min(L, 0.52); } return null; } },
};
if (import.meta.url === pathToFileURL(process.argv[1]).href) for (const [name, S] of Object.entries(SCENES)) {
  const r = await scene(S); console.log(`\n${name}`); let was = "";
  for (const q of r.rows) { const doing = q.sees ? (q.moving ? "after you" : "has you") : q.doing || (q.moving ? "walks" : "stands"), key = `${q.level} ${doing} ${q.look}`; if (key === was) continue; was = key; console.log(`  ${q.t.toFixed(1).padStart(5)} s  ${q.level.padEnd(10)} ${q.s.toFixed(2)}  ${doing}${q.look ? `, ${q.look}` : ""}${q.why ? ` (${q.why})` : ""}, faces ${Math.round(((q.yaw * 180 / Math.PI) % 360 + 360) % 360)}, you ${q.gap.toFixed(0)} m off`); }
  console.log(`  ${r.caught ? "arrested" : r.rows.at(-1).chase ? "still looking" : "no chase"}: ${r.said.join(" | ") || "nothing said"}`);
}
