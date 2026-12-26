// Basketball as it is played (docs/180): whole games of 1 to 10 run without a page. The shots go as they
// were thrown, hands meet the ball inside what a wrist and an arm can do, nothing snaps, feet stay put,
// and a person's own keys do what they say.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import { makeCourt, rimDist } from "../docs/city/hoops/court.mjs";
import { profile } from "../docs/city/hoops/crowd.mjs";
import { LAYUP, POOL } from "../docs/city/hoops/decide.mjs";
import { Game } from "../docs/city/hoops/game.mjs";
import { GRIP1, WRIST, gripOf, readMotion, wristOf } from "../docs/city/hoops/motion.mjs";
import { Player } from "../docs/city/hoops/player.mjs";

const at = new URL("../docs/city/models/hoops/", import.meta.url), meta = JSON.parse(fs.readFileSync(new URL("motion.json", at))), bin = fs.readFileSync(new URL("motion.bin", at));
const M = readMotion(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const FULL = { x: 0, z: 0, a: 0, l: 26, w: 15, s: "basketball" }, HALF = { x: 0, z: 0, a: 0, l: 14, w: 15, s: "basketball_half" };

test("the captures hold no dunk, and every move an action may play is there", () => {
  assert.ok(M.clips.length > 150); assert.ok(!M.clips.some((c) => /dunk/i.test(c.name))); for (const pool of Object.values(POOL)) for (const n of pool) assert.ok(M.byName.has(n), n);
});

for (const [n, kind, seed] of [[1, HALF, 3], [3, HALF, 8], [4, HALF, 2], [7, FULL, 5], [10, FULL, 6]]) test(`${n} playing: shots go as thrown, from where that shot belongs, and nobody's body does what a body cannot`, () => {
  const g = new Game(M, makeCourt(kind), { seed, on: (e) => { if (e.kind === "score" && cur) cur.in = true; } }), shots = []; let cur = null, fastest = 0, slide = 0, planted = 0;
  const up = g.shotUp.bind(g); g.shotUp = (p, S) => { up(p, S); cur = { act: S.act, d: S.d, will: S.will, clip: p.act.c.name, in: false }; shots.push(cur); };
  for (let i = 0; i < n; i += 1) g.add({ ...profile(`t${seed}:${i}`), x: (g.rng() - 0.5) * 8, z: (g.rng() - 0.5) * 8 });
  const was = new Map(), X = g.env.box;
  for (let s = 0; s < 60 * 75; s += 1) {
    g.step(1 / 60);
    for (const p of g.players) {
      const P = p.B.wp, W = was.get(p); assert.ok(Number.isFinite(P[0] + P[63]), "a place for every bone"); assert.ok(p.x > X.x0 - 0.6 && p.x < X.x1 + 0.6 && p.z > X.z0 - 0.6 && p.z < X.z1 + 0.6, "on the court");
      if (W) { for (let i = 0; i < 22; i += 1) fastest = Math.max(fastest, Math.hypot(P[i * 3] - W[i * 3], P[i * 3 + 1] - W[i * 3 + 1], P[i * 3 + 2] - W[i * 3 + 2]) * 60); for (const k of [0, 1]) if (p.B.lock[k].on) { const i = k ? 8 : 4; slide += Math.hypot(P[i * 3] - W[i * 3], P[i * 3 + 2] - W[i * 3 + 2]) * 60; planted += 1; } }
      was.set(p, Float64Array.from(P));
    }
  }
  const settled = shots.slice(0, -1);   // (the last may still be up)
  assert.ok(settled.length >= (n > 6 ? 4 : 3), `${settled.length} shots`); const wrong = settled.filter((s) => s.in !== s.will); assert.ok(wrong.length <= Math.ceil(settled.length * 0.06), JSON.stringify(wrong));
  for (const s of shots) { assert.ok(POOL[s.act].includes(s.clip.replace(/~m$/, "")), `${s.act} played ${s.clip}`); if (s.act === "layup") assert.ok(s.d <= LAYUP.far); assert.ok(s.d < 10.2, `${s.act} from ${s.d} m`); if (/jumper|pullup|setshot/.test(s.act)) assert.ok(s.d > 1.2, `${s.act} from ${s.d}`); }
  assert.ok(fastest < 24, `a joint at ${fastest.toFixed(1)} m/s`); assert.ok(slide / Math.max(1, planted) < 0.3, `planted feet slide ${(slide / planted).toFixed(2)} m/s`);
});

test("a dribble in every direction: the hand is at the ball when it is touched, within what a wrist does, and it is not lost", () => {
  const g = new Game(M, makeCourt(FULL), { seed: 5 }), p = g.add({ human: true, x: 0, z: 0, skill: { handle: 0.6 } }), gaps = [], own = Player.prototype.meet; let lost = 0, flex = 0;
  Player.prototype.meet = function meet(G, h) { const b = G.ball.b.p, at_ = gripOf(this.B, h, GRIP1); gaps.push(Math.hypot(b[0] - at_[0], b[1] - at_[1], b[2] - at_[2])); own.call(this, G, h); if (G.ball.how === "loose") lost += 1; };
  try {
    p.own(g, 3);
    for (let s = 0; s < 60 * 60; s += 1) {
      const k = Math.floor(s / 102), a = k * 2.4, m = k % 4 === 3 ? 0 : 1, I = { x: Math.sin(a) * m, z: Math.cos(a) * m, aim: k * 0.9, sprint: k % 3 === 1 }; if (Math.abs(p.x) > 9) I.x = -Math.sign(p.x); if (Math.abs(p.z) > 6) I.z = -Math.sign(p.z);
      if (!g.ball.by && g.t - g.ball.t > 0.5) p.own(g, 3); p.used = false; g.step(1 / 60, I); if (g.ball.by === p) for (const h of [1, 2]) { const w = wristOf(p.B, h); flex = Math.max(flex, Math.abs(Array.isArray(w) ? w[0] : w.flex ?? 0)); }
    }
  } finally { Player.prototype.meet = own; }
  gaps.sort((a, b) => a - b); assert.ok(gaps.length > 50, `${gaps.length} touches`); assert.ok(lost <= Math.ceil(gaps.length * 0.02), `${lost} lost of ${gaps.length}`);
  assert.ok(gaps[Math.floor(gaps.length * 0.5)] < 0.1 && gaps[Math.floor(gaps.length * 0.9)] < 0.22, `gap ${gaps[Math.floor(gaps.length * 0.9)]}`); assert.ok(flex <= WRIST.flex + 0.35, `a wrist bent ${flex}`);
});

test("your keys: running at the rim and shooting is a lay-up; standing out by the arc and shooting is a jump shot; leaving rolls the ball back toward the middle", () => {
  for (const [drive, want] of [[true, /^layup$/], [false, /^(jumper|setshot|pullup)$/]]) {
    const C = makeCourt(HALF), h = C.hoops[0], g = new Game(M, C, { seed: 2 }), p = g.add({ human: true, x: drive ? 2 : 0.6, z: drive ? 0 : 2 }); p.own(g, 3); let S = null; const up = g.shotUp.bind(g); g.shotUp = (q, s) => { up(q, s); S = { act: s.act, d: rimDist(h, g.ball.b.p[0], g.ball.b.p[2]) }; }; let shoot = false;
    for (let s = 0; s < 60 * 6 && !S; s += 1) { const a = Math.atan2(h.x - p.x, h.z - p.z), d = Math.hypot(h.x - p.x, h.z - p.z); if (drive ? d < 4.4 : s > 40) shoot = true; g.step(1 / 60, { x: drive ? Math.sin(a) : 0, z: drive ? Math.cos(a) : 0, aim: a, sprint: drive, shoot: shoot && !(p.shot && p.shot.at >= 0.78) }); }
    assert.ok(S && want.test(S.act), `${drive ? "driving" : "standing"}: ${S?.act}`); if (drive) assert.ok(S.d < 1, `let go ${S.d.toFixed(2)} m from the rim`);
  }
  const g = new Game(M, makeCourt(FULL), { seed: 3 }), p = g.add({ human: true, x: 8, z: 5 }); p.own(g, 3); g.step(1 / 60, { x: 0, z: 0, aim: 0 }); g.remove(p); const from = Math.hypot(g.ball.b.p[0], g.ball.b.p[2]); for (let i = 0; i < 240; i += 1) g.step(1 / 60, null); const to = Math.hypot(g.ball.b.p[0], g.ball.b.p[2]); assert.ok(!g.ball.by && to < from - 0.8 && g.ball.b.p[1] < 1, `${from.toFixed(1)} to ${to.toFixed(1)} m from the middle`);
});
