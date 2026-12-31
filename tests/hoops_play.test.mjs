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

test("Q held is never thrown away: in the middle of a catch, against a defender, right under the ring, the shot goes and goes as thrown", () => {
  let shots = 0, held = 0, asThrown = 0, sideways = 0;
  for (let k = 0; k < 24; k += 1) {
    const C = makeCourt({ x: 0, z: 0, a: 0, l: 11.49, w: 11.49, s: "basketball_half" }), H = C.hoops[0], got = []; const g = new Game(M, C, { seed: k + 1, on: (e) => { if (e.kind === "score") got.push(g.t); } });
    if (k % 2) g.add({ ...profile(`q${k}`), x: 0, z: 2 }); const p = g.add({ human: true, x: Math.cos(k) * 5, z: Math.sin(k * 2) * 5 }); if (!(k % 2)) p.own(g, 3); let t0 = -1, S = null, lost = false; const up = g.shotUp.bind(g); g.shotUp = (q, s) => { up(q, s); if (q === p) S = { will: s.will, t: g.t }; };
    for (let s = 0; s < 60 * 20; s += 1) {
      const has = g.ball.by === p, b = g.ball.b.p, a = has ? Math.atan2(H.x - p.x, H.z - p.z) : Math.atan2(b[0] - p.x, b[2] - p.z); if (t0 < 0 && has && Math.hypot(H.x - p.x, H.z - p.z) < 4.4) t0 = g.t; if (t0 >= 0 && !S && !has) lost = true;
      g.clear = false;   // (won off the other: that it has to go back out first is looked at further down)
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
    for (let i = 0; i < 120 && !g.ball.by; i += 1) { const go = jump && !up && g.ball.b.v[1] < 0 && g.ball.b.p[1] < 3.3; if (go) up = true; g.step(1 / 60, { x: 0, z: 0, aim: 0, jump: go }); out = Math.max(out, p.w[1], p.w[2]); if (p.air) air = true; moved = Math.max(moved, Math.hypot(p.B.x, p.B.z)); if (!jump) assert.ok(!p.air, "off the ground by themself"); }
    if (jump) { if (g.ball.by === p) caught += 1; if (g.ball.by === p && air && g.ball.b.p[1] > 1.9) high += 1; } if (out > 0.5) arms += 1;
  }
  assert.ok(caught >= 18, `${caught} of 20 jumps`); assert.ok(high >= 12, `${high} of 20 in the air`); assert.ok(arms >= 34, `${arms} of 40 with the arms out`); assert.ok(moved < 0.95, `moved ${moved.toFixed(2)} m`);
});

// ---- the owner's play test of 30 December 2026 ------------------------------------------------------------------
const still = { x: 0, z: 0, aim: 0 };
test("asked for the ball, a team mate gives it to you: nearly every time inside three seconds, and you catch it", () => {
  let asked = 0, passed = 0, caught = 0;
  for (const [n, kind] of [[3, HALF], [5, HALF], [9, FULL]]) for (let s = 1; s <= 6; s += 1) {
    const g = new Game(M, makeCourt(kind), { seed: s * 7 }); for (let i = 0; i < n; i += 1) g.add({ ...profile(`c${s}:${i}`), team: (i + 1) % 2, x: (g.rng() - 0.5) * 8, z: (g.rng() - 0.5) * 8 }); const me = g.add({ ...YOU, x: 1, z: 2 }); let t0 = -1, tp = -1, next = 2;
    for (let f = 0; f < 60 * 30; f += 1) {
      const by = g.ball.by, I = { ...still, aim: by && by !== me ? Math.atan2(by.x - me.x, by.z - me.z) : 0 }; if (me.has(g)) { const m = g.mates(me)[0]; I.pass = true; I.aim = Math.atan2(m.x - me.x, m.z - me.z); }
      if (t0 < 0 && tp < 0 && g.t > next && by && by !== me && by.team === 0 && !by.shot && g.t - (by.caught || 0) > 0.4) { t0 = g.t; asked += 1; I.pass = true; }
      g.step(1 / 60, I); const b = g.ball; if (t0 >= 0 && b.how === "pass" && b.to === me) { passed += 1; t0 = -1; tp = g.t; } else if (t0 >= 0 && (g.t - t0 > 3 || (b.by && b.by.team))) { t0 = -1; next = g.t + 3; }
      if (tp >= 0 && (me.has(g) || g.t - tp > 2.5)) { if (me.has(g)) caught += 1; tp = -1; next = g.t + 3; }
    }
  }
  assert.ok(asked >= 40, `${asked}`); assert.ok(passed >= asked * 0.85, `${passed} passes for ${asked} asked`); assert.ok(caught >= passed * 0.8, `${caught} caught of ${passed}`);
});
test("nobody passes to a call from the other side, and with nobody of yours on the ball asking does nothing", () => {
  const g = new Game(M, makeCourt(HALF), { seed: 3 }), foe = g.add({ ...profile("q"), team: 1, x: 2, z: 2 }), me = g.add({ ...YOU, x: 0, z: 0 }); foe.own(g, 3); assert.equal(g.call(me), false); assert.ok(!foe.asked && !me.act);
});
test("Q shoots and Space does not take it from you; without the ball Space jumps and Q does nothing; Q held as the ball comes is a shot as it is caught", () => {
  const start = (own) => { const g = new Game(M, makeCourt(HALF), { seed: 4 }), p = g.add({ ...YOU, x: 1, z: 2 }); if (own) p.own(g, 3); return [g, p]; };
  for (const key of ["shoot", "jump"]) { const [g, p] = start(true); let up = false; for (let i = 0; i < 150 && !up; i += 1) { g.step(1 / 60, { ...still, [key]: i > 20 && !(p.shot?.at >= 0.78) }); up = g.ball.how === "shot"; } assert.ok(up, `${key} shoots`); }
  { const [g, p] = start(false); for (let i = 0; i < 30; i += 1) g.step(1 / 60, { ...still, shoot: true }); assert.ok(!p.act, "Q with no ball"); g.step(1 / 60, { ...still, jump: true }); assert.equal(p.act?.kind, "contest"); assert.ok(p.act.c.name.startsWith("leap")); }
  { const [g, p] = start(false), h = g.hoopOf(p); p.B.yaw = p.yaw = Math.atan2(h.x - p.x, h.z - p.z); const a = p.yaw; let up = false; for (let i = 0; i < 40; i += 1) g.step(1 / 60, { ...still, aim: a, shoot: true }); p.own(g, 3); for (let i = 0; i < 150 && !up; i += 1) { g.step(1 / 60, { ...still, aim: a, shoot: !(p.shot?.at >= 0.78) }); up = g.ball.how === "shot"; } assert.ok(up, "held before it came"); }
});
test("whatever you jump for, the arms go up over your head by themselves, toward the ball, in a captured jump", () => {
  let worst = 9, turned = 0, high = 0, jumps = 0;
  for (let k = 0; k < 30; k += 1) {
    const g = new Game(M, makeCourt(HALF), { seed: k + 1 }), p = g.add({ ...YOU, x: 0, z: 0, yaw: k }), a = k * 0.7, r = 0.6 + (k % 5) * 0.8; g.ball.b.p = [Math.sin(a) * r, k % 3 ? 1.6 : 3.4, Math.cos(a) * r]; g.release("loose", null, [0, k % 3 ? 3 : 0, 0], [0, 0, 0]); let top = 0, bear = 9;
    for (let i = 0; i < 70; i += 1) { g.step(1 / 60, { ...still, aim: p.yaw, jump: i === 2 }); const P = p.B.wp; if (p.act?.kind === "contest" && !p.has(g) && Math.abs(p.B.at - p.act.key) < 1) { top = Math.max(P[SIDE_R], P[SIDE_L]) - P[HEAD]; const q = g.ball.b.p; bear = Math.abs(Math.atan2(Math.sin(Math.atan2(q[0] - p.B.x, q[2] - p.B.z) - p.B.yaw), Math.cos(Math.atan2(q[0] - p.B.x, q[2] - p.B.z) - p.B.yaw))); if (Math.hypot(q[0] - p.B.x, q[2] - p.B.z) < 0.5) bear = 0; } }
    if (top) { jumps += 1; if (top > 0.25) high += 1; worst = Math.min(worst, top); if (bear < 0.9) turned += 1; }
  }
  // (A ball in front of the face is reached forward for, so a wrist is lower there; the fingers are 0.19 m further up.)
  assert.ok(worst > 0.1, `a wrist ${worst.toFixed(2)} m over the head at the top`); assert.ok(high >= jumps * 0.8, `${high} of ${jumps} well over it`); assert.ok(jumps >= 20 && turned >= jumps * 0.8, `${turned} of ${jumps} turned to it`);
});
const SIDE_R = 21 * 3 + 1, SIDE_L = 17 * 3 + 1, HEAD = 13 * 3 + 1;
//: One of the other side shooting ``d`` m in front of you; ``press(left)``: whether you press Space, by the seconds to its letting go.
function facing(k, d, press) {
  const C = makeCourt(HALF), h = C.hoops[0], g = new Game(M, C, { seed: 40 + k, on: (e) => { if (e.kind === "block") blocked = true; } }), a = ((k * 0.37) % 1 - 0.5) * 1.6, x = h.x - h.dir * Math.cos(a) * 5, z = h.z + Math.sin(a) * 5, b = Math.atan2(h.x - x, h.z - z); let blocked = false, hand = false, S = null, was = false;
  const s = g.add({ ...profile(`s${k}`), team: 1, x, z, yaw: b }), p = g.add({ ...YOU, x: x + Math.sin(b) * d, z: z + Math.cos(b) * d, yaw: b + Math.PI }), up = g.shotUp.bind(g); s.leaving = null; g.shotUp = (q, v) => { up(q, v); S = v; }; s.own(g, 3); s.used = true; s.shoot(g, { slip: 0 });
  for (let i = 0; i < 150 && !(S && g.t - g.last.t > 0.6); i += 1) { const left = s.act?.kind === "shot" ? (s.act.key - s.B.at) / 30 / s.act.rate : 9, j = !was && Boolean(press?.(left)); if (j) was = true; g.step(1 / 60, { ...still, aim: b + Math.PI, jump: j }); if (p.act?.kind === "face") hand = true; }
  return { S, blocked, hand, p };
}
test("somebody shooting near you gets your hand in their face without a key, and it costs them; from further off it does not", () => {
  let near = 0, far = 0, on = 0, n = 0; for (let k = 0; k < 20; k += 1) { const A = facing(k, 1.2), B = facing(k, 3.4); if (!A.S || !B.S) continue; n += 1; if (A.hand) near += 1; if (B.hand) far += 1; if (A.S.contest > 0.15) on += 1; }
  assert.ok(n >= 16, `${n} shots`); assert.ok(near >= n * 0.85, `${near} of ${n} with a hand up`); assert.equal(far, 0); assert.ok(on >= n * 0.7, `${on} of ${n} the worse for it`);
});
test("Space as they let go blocks some of them, and hardly any too early or too late", () => {
  const rate = (at) => { let b = 0, n = 0; for (let k = 0; k < 30; k += 1) { const R = facing(k, 1.05, (left) => left < at); if (!R.S) { continue; } n += 1; if (R.blocked) b += 1; } return b / Math.max(1, n); };
  const good = Math.max(rate(0.45), rate(0.35)), late = rate(0.03); assert.ok(good >= 0.2, `${good} blocked`); assert.ok(good <= 0.85, `${good}`); assert.ok(late < good, `${late} late`);
});
test("X beside somebody dribbling takes the ball now and then, and always reaches for it", () => {
  let tries = 0, won = 0, near = 0;
  for (let k = 0; k < 60; k += 1) {
    const g = new Game(M, makeCourt(HALF), { seed: 70 + k, on: (e) => { if (e.kind === "steal") won += 1; } }), o = g.add({ ...profile(`d${k}`), team: 1, x: 0, z: 0, yaw: Math.PI / 2 }), r = 1 + (k % 5) * 0.12, p = g.add({ ...YOU, x: r, z: 0, yaw: -Math.PI / 2 }); g.ball.b.p = [0.3, 0.95, 0.25]; o.own(g, 1); let hit = false;
    for (let i = 0; i < 110; i += 1) { const by = g.ball.by === o, dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz), change = !hit && i > 4 && by && d < 1.7 && !o.shot; if (change) hit = true; g.step(1 / 60, { x: d > 1 ? dx / d : 0, z: d > 1 ? dz / d : 0, aim: Math.atan2(dx, dz), change }); if (change && p.act?.kind === "steal") { tries += 1; near += p.act.c.name.startsWith("steal") ? 1 : 0; } }
  }
  assert.ok(tries >= 25, `${tries} tries`); assert.equal(near, tries); assert.ok(won >= tries * 0.12 && won <= tries * 0.65, `${won} won of ${tries}`);
});
test("a left hander's shot is a right hander's in the mirror, and nothing but a cheer is not a capture", () => {
  for (const c of M.clips) if (c.mirrored) { const o = M.byName.get(c.name.slice(0, -2)); for (const k of ["aim", "way"]) if (o[k] !== undefined) assert.equal(c[k], -o[k], `${c.name} ${k}`); }
  for (const n of ["leap", "face", "steal"]) assert.ok(M.clips.filter((c) => c.kind === n && !c.mirrored).length >= 10, n);
  const made = fs.readFileSync(new URL("../tools/basketball/clips.py", import.meta.url), "utf8"), kimodo = /KIMODO = \{([\s\S]*?)\n\}/.exec(made)[1]; assert.deepEqual([...kimodo.matchAll(/"([a-z_]+)": \(/g)].map((m) => m[1]), ["cheer_a", "cheer_b", "groan_a"]);
});

// ---- half a court, and the ball taken back (docs/180 section 7) ------------------------------------------------------
const COURT = { x: 0, z: 0, a: 0, l: 24.35, w: 12.95, s: "basketball" }, STILL = { x: 0, z: 0, aim: 0 };
const playing = (n, seed, kind = COURT, you = null, on = null) => { const g = new Game(M, makeCourt(kind), { seed, on }); if (you) g.add({ ...YOU, ...you }); for (let i = g.players.length; i < n; i += 1) g.add({ ...profile(`c${seed}:${i}`), x: (g.rng() - 0.5) * 8, z: (g.rng() - 0.5) * 8 }); return g; };

test("fewer than 3 on 3 play at one basket, 3 on 3 and more at both where there are two, and by yourself it is the one you stand by", () => {
  for (const k of [0, 1]) {
    const g = playing(1, 3, COURT, { x: 0, z: 1 }), h = g.court.hoops[k], p = g.me; p.x = p.B.x = h.x - h.dir * 4; p.own(g, 3); let S = null; const up = g.shotUp.bind(g); g.shotUp = (q, s) => { up(q, s); S = s; };
    for (let i = 0; i < 360 && !S; i += 1) g.step(1 / 60, { ...STILL, aim: Math.atan2(h.x - p.x, h.z - p.z), shoot: i > 30 && i < 90 }); assert.equal(S?.h, h, `the shot from beside basket ${k} went at the other one`); assert.ok(S.d < 6, `${S.d}`);
  }
  const used = (g) => new Set(g.players.map((p) => g.hoopOf(p))).size;
  for (const n of [2, 3, 4, 5]) assert.equal(used(playing(n, n)), 1, `${n} at one basket`); for (const n of [6, 7, 10]) { assert.equal(used(playing(n, n)), 2, `${n} at both`); assert.equal(used(playing(n, n, HALF)), 1, `${n} where there is one`); }
});

test("1 on 1 and 2 on 2: a ball you win has to go back behind the line before you can shoot, and the screen says so", () => {
  for (const kind of [COURT, HALF, { x: 0, z: 0, a: 0, l: 10.45, w: 7.7, s: "basketball_hoop" }]) for (const n of [2, 4]) for (const why of ["steal", "rebound", "their basket"]) {
    const g = playing(n, 4, kind, { x: 0, z: 0 }), p = g.me, h = g.hoopOf(p), say = `${kind.s} ${n} ${why}`; let shots = 0; const up = g.shotUp.bind(g); g.shotUp = (q, s) => { up(q, s); if (q === p) { shots += 1; assert.ok(!g.clear, `${say}: a shot counted that was not cleared`); } };
    // (The others stand off, so that only the rule is looked at.)
    g.players = g.players.filter((q) => q === p || q.team !== p.team || n > 2); for (const q of g.players) if (q !== p) { q.leaving = [h.x + h.dir * 1.2, 0]; } const step = g.step.bind(g); g.step = (dt, I) => { for (const q of g.players) if (q !== p) { q.x = q.B.x = h.x + h.dir * 1.2; q.z = q.B.z = q.team ? 3 : -3; } step(dt, I); };
    p.x = p.B.x = h.x - h.dir * 1.8; p.z = p.B.z = 0; g.poss = why === "their basket" ? p.team : 1 - p.team; if (why === "their basket") g.scored = { t: g.t, team: 1 - p.team, n: 1 }; p.own(g, 3); g.got(p);
    for (let i = 0; i < 60; i += 1) g.step(1 / 60, { ...STILL, aim: Math.atan2(h.x - p.x, h.z - p.z), shoot: i > 10 && i < 40 }); assert.equal(shots, 0, `${say}: shot from under the basket`); assert.ok(g.clear, say); assert.equal(g.tip(), 6, say);
    let t = 0; for (; t < 60 * 8 && g.clear; t += 1) g.step(1 / 60, { x: -h.dir, z: 0, aim: Math.atan2(-h.dir, 0) }); assert.ok(!g.clear, `${say}: never cleared`); assert.ok(rimDist(h, p.x, p.z) >= g.court.arc - 0.01, `${say}: cleared ${rimDist(h, p.x, p.z)} m out`); assert.equal(g.tip(), g.ball.by === p ? 1 : g.tip());
    for (let i = 0; i < 60 * 4 && !shots; i += 1) g.step(1 / 60, { ...STILL, aim: Math.atan2(h.x - p.x, h.z - p.z), shoot: i > 20 && i < 90 }); assert.equal(shots, 1, `${say}: no shot after it was cleared`);
  }
});

test("a pass to a team mate behind the line clears it; one's own rebound need not go back; 3 on 3 on a whole court need not either", () => {
  const g = playing(4, 9, COURT, { x: 0, z: 0 }), p = g.me, h = g.hoopOf(p), m = g.mates(p)[0]; m.x = m.B.x = h.x - h.dir * (g.court.arc + 0.8); m.z = m.B.z = 0; g.poss = 1 - p.team; p.x = p.B.x = h.x - h.dir * 2; p.own(g, 3); g.got(p); assert.ok(g.clear); g.clearing(); assert.ok(g.clear, "it is not yet out");
  g.ball.by = m; g.got(m); assert.ok(g.clear, "passed among themselves it is still to be cleared"); g.clearing(); assert.ok(!g.clear, "the mate has it behind the line");
  g.got(p); g.clearing(); assert.ok(!g.clear, "their own ball again, inside"); for (const n of [6, 10]) { const big = playing(n, 6); big.poss = 0; const q = big.players.find((o) => o.team === 1); q.own(big, 3); big.got(q); big.clearing(); assert.ok(!big.clear && !big.mustClear(q), `${n}`); }
});

test("two to five by themselves, and six where there is one basket: no shot before the ball was taken back, and it is taken back without dawdling", () => {
  const took = []; let changes = 0, shots = 0;
  for (const n of [2, 3, 4, 5, 6]) for (const seed of [1, 2]) {
    const g = playing(n, n * 10 + seed, n > 5 ? HALF : COURT); let need = 0, stuck = 0; const got = g.got.bind(g), up = g.shotUp.bind(g); g.got = (p) => { got(p); if (g.clear) { changes += need ? 0 : 1; need ||= g.t; } }; g.shotUp = (p, s) => { up(p, s); shots += 1; assert.ok(!need, `${n}: shot with the ball still to be cleared`); };
    for (let i = 0; i < 60 * 90; i += 1) { g.step(1 / 60); stuck = g.mustClear(g.ball.by) ? stuck + 1 / 60 : 0; assert.ok(stuck < 14, `${n}, seed ${seed}: ${stuck.toFixed(1)} s with it`); if (need && !g.clear) { took.push(g.t - need); need = 0; } }
  }
  took.sort((a, b) => a - b); const say = `${changes} changes, ${shots} shots, cleared in ${took[took.length >> 1]?.toFixed(1)} s, nine in ten in ${took[Math.floor(took.length * 0.9)]?.toFixed(1)}`; assert.ok(took.length > 60 && shots > 60, say); assert.ok(took[took.length >> 1] < 4 && took[Math.floor(took.length * 0.9)] < 9, say); console.log(say);
});
