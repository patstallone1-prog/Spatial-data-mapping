// Basketball's rules (docs/180): the ball's physics, the shot bar and its odds, which move an intent
// becomes, and who comes to a court and when. Pure functions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BALL_R, RIM_Y, makeBall, runBall } from "../docs/city/hoops/ball.mjs";
import { envOf, makeCourt, rimDist } from "../docs/city/hoops/court.mjs";
import { comers, daylight, present, profile } from "../docs/city/hoops/crowd.mjs";
import { LAYUP, POOL, chooseShot } from "../docs/city/hoops/decide.mjs";
import { seeded } from "../docs/city/hoops/game.mjs";
import { barColour, barFor, hardness, oddsOf, slipOf, throwFor, zoneOf } from "../docs/city/hoops/shot.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { daySchedule, workplacesByRole } from "../docs/city/people.mjs";
import { dayPlan } from "../docs/city/routines.mjs";

const C = makeCourt({ x: 0, z: 0, a: 0, l: 26, w: 15, s: "basketball" }), E = envOf(C), H = C.hoops[0];

test("a dropped ball bounces as a basketball does, never sinks into the ground and comes to rest", () => {
  const b = makeBall(0, 1.8, 0); let low = 9, top = 0, down = false;
  for (let i = 0; i < 240; i += 1) { runBall(b, E, 1 / 60); low = Math.min(low, b.p[1]); if (b.v[1] > 0) down = true; if (down && i < 70) top = Math.max(top, b.p[1]); }
  assert.ok(low > BALL_R - 0.02, `sank to ${low}`); assert.ok(top > 0.9 && top < 1.45, `first bounce to ${top} m from 1.8 m`);
  for (let i = 0; i < 1200; i += 1) runBall(b, E, 1 / 60);
  assert.ok(Math.hypot(...b.v) < 0.02 && Math.abs(b.p[1] - BALL_R) < 0.02);
});

test("a ball onto the rim is turned away by it; one down the middle goes through and is counted once", () => {
  for (const [off, goes] of [[0, true], [0.23, false]]) {
    const b = makeBall(H.x + off, RIM_Y + 1, H.z), heard = []; b.v = [0, 0, 0];
    for (let i = 0; i < 120; i += 1) runBall(b, E, 1 / 60, (kind) => heard.push(kind));
    assert.equal(heard.filter((k) => k === "score").length, goes ? 1 : 0, `${off}: ${heard}`); if (!goes) assert.ok(heard.includes("rim"));
  }
});

test("a throw goes where it was decided to: in when made, out when missed, by the ball's own flight", () => {
  const rng = seeded(4);
  for (const [act, d, y] of [["layup", 0.9, 2.5], ["close", 1.7, 2.3], ["floater", 3.2, 2.4], ["jumper", 4.5, 2.3], ["jumper", 7, 2.25]]) for (const make of [true, false]) for (let i = 0; i < 14; i += 1) {
    const a = (rng() - 0.5) * 2.2, from = [H.x - H.dir * Math.cos(a) * d, y, Math.sin(a) * d], T = throwFor(from, H, 0, E, { make, early: make ? 0 : (rng() - 0.5) * 0.4, act, rng });
    assert.equal(T.will, make, `${act} ${d} m ${make ? "make" : "miss"}`);
  }
});

test("the bar goes red, yellow, green, yellow, red, and faster for a harder shot; the odds fall away from the green", () => {
  const easy = hardness({ act: "layup", d: 1 }), hard = hardness({ act: "jumper", d: 7.2, speed: 3, gap: 0.7, contest: 0.9 }), A = barFor(easy, 0.6), B = barFor(hard, 0.6);
  assert.ok(hard > easy && B.secs < A.secs && B.green < A.green, "harder: quicker, and a thinner green");
  for (const Q of [A, B]) {
    const seen = []; for (let at = 0; at <= 1; at += 0.004) { const z = zoneOf(Q, at); if (seen.at(-1) !== z) seen.push(z); } assert.deepEqual(seen, ["red", "yellow", "green", "yellow", "red"]);
    assert.equal(barColour(Q, Q.mid), 2); let was = 2; for (let e = 0; e < 0.45; e += 0.01) { const o = oddsOf(Q, Q.mid + e, 0.4, 0.6); assert.ok(o <= was + 1e-9 && o >= 0 && o <= 1); was = o; }
  }
  const rate = (skill, q) => { const Z = barFor(q, skill), r = seeded(9); let s = 0; for (let i = 0; i < 1500; i += 1) s += oddsOf(Z, Z.mid + slipOf(Z, q, skill, r), q, skill); return s / 1500; };
  const open = hardness({ act: "jumper", d: 4.5 }), shut = hardness({ act: "jumper", d: 4.5, gap: 0.7, contest: 0.9 });
  assert.ok(rate(0.9, open) > rate(0.5, open) + 0.04, "a better shooter makes more"); assert.ok(rate(0.5, open) > rate(0.5, shut) + 0.12, "a hand in the face costs");
});

test("what an intent becomes, everywhere on the court: no lay-up from far off or standing still, no jump shot on a drive to the rim, and never a dunk", () => {
  let n = 0; const seen = new Set();
  for (let x = -12.6; x <= 12.6; x += 0.45) for (let z = -7.2; z <= 7.2; z += 0.45) for (const speed of [0, 1, 2.4, 3.6, 5]) for (let k = 0; k < (speed ? 8 : 1); k += 1) for (const guard of [null, 0.9, 2]) {
    const a = (k * Math.PI) / 4, b = Math.atan2(H.x - x, H.z - z), p = { x, z, vx: Math.sin(b + a) * speed, vz: Math.cos(b + a) * speed, has: true, dribbling: speed > 0, layups: { layup_a: { run: 2 }, layup_b: { run: 2 } } }, others = guard ? [{ x: x + Math.sin(b) * guard, z: z + Math.cos(b) * guard }] : [];
    const S = chooseShot(p, H, others), d = rimDist(H, x, z), at = `${x.toFixed(1)},${z.toFixed(1)} ${speed} m/s ${k * 45}° ${S.act} (${S.why})`; n += 1; if (!S.act) { assert.ok(S.why, at); continue; } seen.add(S.act);
    assert.ok(!/dunk/i.test(S.act) && S.pool.length && S.pool.every((c) => !/dunk/i.test(c)), at); assert.equal(S.pool, POOL[S.act]);
    const lay = S.act === "layup"; if (lay) assert.ok(d <= LAYUP.far && speed > LAYUP.speed && k !== 4, at); if (/layup/.test(S.act)) assert.ok(d <= LAYUP.far, at);
    if (d > LAYUP.far) assert.ok(!/layup|floater|close/.test(S.act), at);
    if (k === 0 && speed >= 2.4 && d < 3.8 && d > LAYUP.near && (H.board.x0 - x) * H.dir > 0) assert.ok(["layup", "floater"].includes(S.act), at);
    if (!speed && d > 3.2) assert.ok(["jumper", "pullup", "setshot", "freethrow", "fade"].includes(S.act), at);
  }
  assert.ok(n > 50000); for (const a of ["layup", "floater", "close", "pullup"]) assert.ok(seen.has(a), a);
  assert.equal(chooseShot({ x: 0, z: 0, vx: 0, vz: 0, has: false }, H).act, null);
});

test("who comes to a court: 0 to 10, odd numbers and one alone among them, more where more live, nobody at night or in the rain", () => {
  const counts = new Map(); let busy = 0, quiet = 0;
  for (let d = 0; d < 120; d += 1) for (const homes of [4200, 250]) {
    const list = comers({ id: "court:basketball:t", s: "basketball" }, { key: `d${d}`, weekend: d % 7 > 4 }, homes), light = { rise: 6.5, set: 19.5, lit: false };
    for (let h = 7; h < 20; h += 1) { const k = present(list, h + 0.5, { light }).length; assert.ok(k >= 0 && k <= 10); counts.set(k, (counts.get(k) || 0) + 1); if (homes > 1000) busy += k; else quiet += k; }
    assert.equal(present(list, 2.5, { light }).length, 0); assert.ok(present(list, 15, { light, rain: 1 }).length <= present(list, 15, { light }).length);
  }
  for (const k of [0, 1, 2, 3, 5]) assert.ok(counts.get(k) > 0, `never ${k}`); assert.ok(busy > quiet * 2, `${busy} against ${quiet}`);
});

test("the players are mostly young and mostly men, of different heights and skills", () => {
  const P = Array.from({ length: 600 }, (_, i) => profile(`p${i}`)), ages = P.map((p) => p.age).sort((a, b) => a - b), men = P.filter((p) => !p.female).length / P.length;
  assert.ok(men > 0.75 && men < 0.95, `${men}`); assert.ok(ages[300] >= 17 && ages[300] <= 27, `median ${ages[300]}`);
  for (const k of ["shoot", "handle", "pass", "defend"]) { const v = P.map((p) => p.skill[k]); assert.ok(Math.max(...v) - Math.min(...v) > 0.45, k); }
});

test("daylight in San Francisco: short in December, long in June", () => {
  const w = daylight(new Date("2026-12-21T20:00:00Z")), s = daylight(new Date("2026-06-21T20:00:00Z"));
  assert.ok(Math.abs(w.set - 16.9) < 0.3 && Math.abs(w.rise - 7.35) < 0.3 && Math.abs(s.set - 20.58) < 0.3 && Math.abs(s.rise - 5.8) < 0.3);
});

test("the city's residents play tennis at the courts and leave the basketball courts to their own people", () => {
  const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)))), places = [], went = { basketball: 0, tennis: 0 };
  for (let i = 0; i < 12; i += 1) places.push({ id: `home${i}`, x: i * 40, z: 0, use: "residential", shops: [], keys: new Set(["use:residential"]) });
  for (const [s, x] of [["basketball", 10], ["basketball_half", 60], ["tennis", 300]]) places.push({ id: `court:${s}`, x, z: 60, use: /^b/.test(s) ? "court" : "park", shops: [], keys: new Set([`sport:${s}`, ...(/^b/.test(s) ? [] : ["use:park"])]), court: { s } });
  const work = workplacesByRole(R, places);
  for (let i = 0; i < 160; i += 1) for (let day = 0; day < 4; day += 1) {
    const p = { id: `r${i}`, age: 20 + (i % 40), home: `home${i % 12}`, role: Object.keys(R.jobs.roles)[i % 9], shift: 0, work: null, outgoing: 1.5 };
    for (const plan of [daySchedule(R, p, 700 + day, (day + 5) % 7, places, work), dayPlan(R, p, 700 + day, (day + 5) % 7, places)]) for (const a of Array.isArray(plan) ? plan : plan?.acts || plan?.plan || []) { const m = /^court:(basketball|tennis)/.exec(a.place || ""); if (m) went[m[1]] += 1; }
  }
  assert.equal(went.basketball, 0); assert.ok(went.tennis > 0, "somebody plays tennis");
});

test("the baskets as drawn are where the ball meets them, and the court's pictures are there with whose they are", async () => {
  const THREE = await import("../docs/vendor/three-0.160.0/three.module.min.js").catch(() => import("three")), { hoopGeometry } = await import("../docs/city/hoops/hardware.mjs"), fs_ = await import("node:fs");
  const g = hoopGeometry(THREE), P = g.attributes.position, C = makeCourt({ x: 0, z: 0, a: 0, l: 26, w: 15, s: "basketball" }), h = C.hoops[1]; let ring = 9, out = 0, front = 9, wide = 0, top = 0, post = 0;
  for (let i = 0; i < P.count; i += 1) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), r = Math.hypot(x, z); if (Math.abs(y - h.y) < 0.012 && r < 0.3) { ring = Math.min(ring, r); out = Math.max(out, r); }
    if (y > h.y + 0.5 && Math.abs(z) > 0.6) { front = Math.min(front, x); wide = Math.max(wide, Math.abs(z)); top = Math.max(top, y); } if (y < 1.5) post = Math.max(post, x);
  }
  assert.ok(Math.abs(ring - 0.2286) < 0.004, `ring ${ring}`); assert.ok(out < 0.26); assert.ok(Math.abs(h.x + front - h.board.x0) < 0.03, `board ${front}`); assert.ok(Math.abs(wide - 0.9) < 0.01 && Math.abs(top - h.board.y1) < 0.02); assert.ok(Math.abs(h.x + post - h.pole.x) < 0.35);
  assert.ok(g.index.count / 3 < 9000, `${g.index.count / 3} triangles`);
  const at = new URL("../docs/textures/court/", import.meta.url), S = JSON.parse(fs_.readFileSync(new URL("sources.json", at))); for (const s of Object.values(S.scans)) assert.ok(s.license === "CC0-1.0" && s.authors && s.page.includes("polyhaven"));
  for (const f of ["ground-color", "ground-normal", "wear", "ball-color", "ball-normal", "steel"]) assert.ok(fs_.existsSync(new URL(`${f}.jpg`, at)), f);
});
