// Basketball as it is played (docs/180): whole games of 1 to 10 run without a page. The shots go as they
// were thrown, hands meet the ball inside what a wrist and an arm can do, nothing snaps, feet stay put,
// and a person's own keys do what they say.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import { ARMS, TRUNK, barGap } from "../docs/city/hoops/bodies.mjs";
import { makeCourt, rimDist } from "../docs/city/hoops/court.mjs";
import { profile } from "../docs/city/hoops/crowd.mjs";
import { LAYUP, POOL } from "../docs/city/hoops/decide.mjs";
import { Game } from "../docs/city/hoops/game.mjs";
import { GRIP1, WRIST, gripOf, palmOf, readMotion, wristOf } from "../docs/city/hoops/motion.mjs";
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
  // (Two and a half minutes at most: how often a side of five gets a shot off in 75 s is 1 to 15, by the seed.)
  for (let s = 0; s < 60 * 150 && (s < 60 * 75 || shots.length < 6); s += 1) {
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

test("nobody goes through anybody: chests, heads and legs keep out of each other all game, arms all but brush, and nobody stands in the ball", () => {
  for (const [n, kind, seed] of [[4, HALF, 2], [7, FULL, 5]]) {
    const g = new Game(M, makeCourt(kind), { seed }), worst = { trunk: 0, chest: 0 }; let near = 0, bad = 0, arms = 0, ball = 0; for (let i = 0; i < n; i += 1) g.add({ ...profile(`t${seed}:${i}`), x: (g.rng() - 0.5) * 8, z: (g.rng() - 0.5) * 8 });
    for (let s = 0; s < 60 * 60; s += 1) {
      g.step(1 / 60); if (s < 60) continue;
      for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) {
        const p = g.players[i], q = g.players[j]; if (Math.hypot(p.B.x - q.B.x, p.B.z - q.B.z) > 1.3) continue; near += 1; let t = 0, a = 0; const deep = (A, B, u, v) => A[2] + B[2] - barGap(u.B.wp, A[0], A[1], v.B.wp, B[0], B[1]).d;
        for (const A of TRUNK) for (const B of TRUNK) { const d = deep(A, B, p, q); t = Math.max(t, d); if (A === TRUNK[0] && B === TRUNK[0]) worst.chest = Math.max(worst.chest, d); } for (const A of ARMS) for (const B of TRUNK) a = Math.max(a, deep(A, B, p, q), deep(A, B, q, p)); worst.trunk = Math.max(worst.trunk, t); if (t > 0.05) bad += 1; if (a > 0.08) arms += 1;
      }
      const b = g.ball; if (b.by && b.how === "hand") for (const q of g.players) { if (q === b.by) continue; const P = q.B.wp, x = (P[0] + P[36]) / 2, z = (P[2] + P[38]) / 2; if (b.b.p[1] < P[37] && b.b.p[1] > P[1] && Math.hypot(b.b.p[0] - x, b.b.p[2] - z) < 0.14) ball += 1; }
    }
    const say = `${n}: of ${near} close, ${bad} into each other, ${arms} by an arm, ball ${ball}, worst ${JSON.stringify(worst)}`;
    assert.ok(near > 300, say); assert.ok(bad < near * 0.04, say); assert.ok(worst.chest < 0.2, say); assert.ok(arms < near * 0.1, say); assert.ok(ball < 40, say);
  }
});

test("the dribbling hand is over the ball, and behind it for the way it is sent, not in front", () => {
  let sent = 0, wrong = 0, under = 0;
  for (const [n, kind, seed] of [[4, HALF, 2], [6, FULL, 3]]) {
    const g = new Game(M, makeCourt(kind), { seed }); for (let i = 0; i < n; i += 1) g.add({ ...profile(`t${seed}:${i}`), x: (g.rng() - 0.5) * 8, z: (g.rng() - 0.5) * 8 });
    for (let s = 0; s < 60 * 60; s += 1) {
      const by = g.ball.by, m = by?.mode, how = g.ball.how; g.step(1 / 60); if (how !== "hand" || g.ball.how !== "bounce" || g.ball.by !== by || (m !== 1 && m !== 2)) continue;
      const o = palmOf(by.B, m), b = g.ball.b, x = b.v[0] - by.vx * 0.6, z = b.v[2] - by.vz * 0.6, v = Math.hypot(x, z); sent += 1; if (o[1] < b.p[1]) under += 1; if (v > 0.6 && ((b.p[0] - o[0]) * x + (b.p[2] - o[2]) * z) / v < -0.06) wrong += 1;
    }
  }
  assert.ok(sent > 60, `${sent}`); assert.ok(under <= sent * 0.03, `${under} of ${sent} from under`); assert.ok(wrong <= sent * 0.05, `${wrong} of ${sent} from in front`);
});

test("Space held is never thrown away: in the middle of a catch, against a defender, right under the ring, the shot goes and goes as thrown", () => {
  let shots = 0, held = 0, asThrown = 0, sideways = 0;
  for (let k = 0; k < 24; k += 1) {
    const C = makeCourt({ x: 0, z: 0, a: 0, l: 11.49, w: 11.49, s: "basketball_half" }), H = C.hoops[0], got = []; const g = new Game(M, C, { seed: k + 1, on: (e) => { if (e.kind === "score") got.push(g.t); } });
    if (k % 2) g.add({ ...profile(`q${k}`), x: 0, z: 2 }); const p = g.add({ human: true, x: Math.cos(k) * 5, z: Math.sin(k * 2) * 5 }); if (!(k % 2)) p.own(g, 3); let t0 = -1, S = null, lost = false; const up = g.shotUp.bind(g); g.shotUp = (q, s) => { up(q, s); if (q === p) S = { will: s.will, t: g.t }; };
    for (let s = 0; s < 60 * 20; s += 1) {
      const has = g.ball.by === p, b = g.ball.b.p, a = has ? Math.atan2(H.x - p.x, H.z - p.z) : Math.atan2(b[0] - p.x, b[2] - p.z); if (t0 < 0 && has && Math.hypot(H.x - p.x, H.z - p.z) < 4.4) t0 = g.t; if (t0 >= 0 && !S && !has) lost = true;
      g.step(1 / 60, { x: Math.sin(a), z: Math.cos(a), aim: a, shoot: t0 >= 0 && !S }); if (lost || (S && g.t > S.t + 2.5) || (t0 >= 0 && !S && g.t - t0 > 4)) break;
    }
    if (t0 < 0 || lost || (!S && g.t - t0 < 4)) continue; held += 1; if (!S) continue; shots += 1; if ((S.will === "in" || S.will === true || S.will?.make === true) === got.some((t) => t > S.t && t < S.t + 2.5)) asThrown += 1; else sideways += 1;
  }
  assert.ok(held >= 14, `${held} holds`); assert.equal(shots, held, `${shots} shots of ${held} holds`); assert.ok(sideways <= 1, `${sideways} of ${shots} not as thrown`); void asThrown;
});

const YOU = { human: true, team: 0, skill: { shoot: 0.62, handle: 0.66, pass: 0.76, defend: 0.6, speed: 0.6, jump: 0.6 } };
test("under the rim you hardly miss, whatever your timing and wherever you look; further out, and with a hand in your face, you miss more", () => {
  const rate = (d0, d1, foe) => {
    let made = 0; const n = 40;
    for (let k = 0; k < n; k += 1) {
      const C = makeCourt(HALF), h = C.hoops[0], g = new Game(M, C, { seed: 100 + k }), u = (k * 0.618) % 1, d = d0 + u * (d1 - d0), a = ((k * 0.37) % 1 - 0.5) * 2.4, x = h.x - h.dir * Math.cos(a) * d, z = h.z + Math.sin(a) * d, p = g.add({ ...YOU, x, z, yaw: k });
      if (foe) g.add({ ...profile(`f${k}`), team: 1, x: x + (h.x - x) * 0.6, z: z + (h.z - z) * 0.6 }); p.own(g, 3); let S = null, went = false; const up = g.shotUp.bind(g); g.shotUp = (q, s) => { up(q, s); if (q === p) S = s; }; g.on = (e) => { if (e.kind === "score") went = true; };
      const aim = Math.atan2(h.x - x, h.z - z) + ((k * 0.77) % 1 - 0.5) * 1.8, slip = ((k * 0.29) % 1 - 0.5) * 0.4;
      for (let t = 0; t < 420 && !(S && g.t - g.last.t > 2.6); t += 1) g.step(1 / 60, { x: 0, z: 0, aim, shoot: t >= 40 && !S && !(p.shot && !p.shot.gone && p.shot.at >= 0.78 + slip) });
      if (went) made += 1;
    }
    return made / n;
  };
  const rim = rate(0.3, 1.3), guarded = rate(0.3, 1.3, true), mid = rate(3.5, 4.5), far = rate(5, 6.5);
  assert.ok(rim >= 0.92, `${rim} at the rim`); assert.ok(guarded < rim && guarded > 0.6, `${guarded} guarded there`); assert.ok(mid < 0.7 && far < 0.6 && mid < rim, `${mid} from 4 m, ${far} from 6`);
});

test("standing near a loose ball you put your arms out and take no more than a step; Space goes up for it and takes it in the air; the others go for the rebound", () => {
  let caught = 0, high = 0, arms = 0, moved = 0;
  for (let k = 0; k < 40; k += 1) {
    const g = new Game(M, makeCourt(HALF), { seed: k + 1 }), p = g.add({ ...YOU, x: 0, z: 0, yaw: 0 }), a = k * 0.9, jump = k % 2 === 0, r = jump ? 0.2 + (k % 4) * 0.2 : 0.4 + (k % 5) * 0.25; let up = false, out = 0, air = false;
    g.ball.b.p = [Math.sin(a) * r, 3.6, Math.cos(a) * r]; g.release("shot", null, [0, 0.5, 0], [0, 0, 0]); g.ball.touched = true;
    for (let i = 0; i < 120 && !g.ball.by; i += 1) { const shoot = jump && !up && g.ball.b.v[1] < 0 && g.ball.b.p[1] < 3.3; if (shoot) up = true; g.step(1 / 60, { x: 0, z: 0, aim: 0, shoot }); out = Math.max(out, p.w[1], p.w[2]); if (p.air) air = true; moved = Math.max(moved, Math.hypot(p.B.x, p.B.z)); if (!jump) assert.ok(!p.air, "off the ground by themself"); }
    if (jump) { if (g.ball.by === p) caught += 1; if (g.ball.by === p && air && g.ball.b.p[1] > 1.9) high += 1; } if (out > 0.5) arms += 1;
  }
  assert.ok(caught >= 18, `${caught} of 20 jumps`); assert.ok(high >= 12, `${high} of 20 in the air`); assert.ok(arms >= 34, `${arms} of 40 with the arms out`); assert.ok(moved < 0.95, `moved ${moved.toFixed(2)} m`);
});
