// What an officer hears, sees, makes of it, and does when you are out of sight (docs/city/police-senses.mjs, docs/172).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { carNoise, couldBe, hears, hidesNear, huntOf, huntStep, knows, lineClear, mindOf, mindStep, sees, sharesOf, stepNoise, turned, yawTo } from "../docs/city/police-senses.mjs";

const R = JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url), "utf8")), W = R.law.senses, eye = { id: "o", x: 0, z: 0, yaw: 0 };   // (looks to -z)
const wall = (ax, az, bx, bz) => (az > -5) !== (bz > -5) && Math.min(ax, bx) < 20 && Math.max(ax, bx) > -20;

test("a) hearing: louder the faster, less with distance and through a building, and only about where", () => {
  const reach = [0.6, 1.3, 3, 5.3].map((v) => stepNoise(R, v).reach); assert.ok(reach.every((r, i) => !i || r > reach[i - 1]), `${reach}`); assert.equal(stepNoise(R, 0), null);
  assert.deepEqual([0.6, 1.6, 4.02, 5.36].map((v) => stepNoise(R, v).kind), ["creep", "walk", "walk", "run"]);   // (the walker's own paces: KerbsideWorldActors.h)
  const S = W.noise.sounds; assert.ok(S.shot > S.glass && S.glass > S.crash_small && S.crash_small > reach[1]); assert.ok(carNoise(R, 20).reach > carNoise(R, 2).reach && carNoise(R, 10, 1).kind === "tyres");
  const at = (d, o = {}) => hears(R, eye, { x: d, z: 0, reach: 20, kind: "run" }, { seed: 3, ...o });
  assert.ok(at(3).loud > at(12).loud); assert.equal(at(21), null); assert.equal(at(12, { walls: true }), null); assert.ok(at(3, { walls: true }).loud < at(3).loud);
  assert.deepEqual(at(12), at(12), "the same each time"); let far = 0, near = 0; for (let k = 0; k < 200; k += 1) { const a = at(18, { seed: k }), b = at(3, { seed: k }); far += Math.hypot(a.x - 18, a.z) / 200; near += Math.hypot(b.x - 3, b.z) / 200; }
  assert.ok(far > 2 && far < 6 && near < 0.8, `off by ${far.toFixed(1)} m at 18 m, ${near.toFixed(2)} m at 3 m`);
});
test("b) sight: a sharp middle and weak edges, shorter at night but under a lamp, and nothing through walls or vans", () => {
  const at = (deg, d, o = {}, w = {}) => sees(R, eye, { x: -Math.sin(deg * Math.PI / 180) * d, z: -Math.cos(deg * Math.PI / 180) * d, speed: 1.3, ...o }, w);
  assert.ok(at(0, 15) > at(70, 15) && at(70, 15) > 0); assert.equal(at(130, 15), 0, "behind"); assert.ok(at(170, 1.5) > 0, "right beside him"); assert.ok(at(0, 10) > at(0, 40)); assert.equal(at(0, 70), 0);
  assert.ok(at(0, 12, {}, { light: "lamp" }) > at(0, 12, {}, { light: "dark" })); assert.equal(at(0, 25, {}, { light: "dark" }), 0); assert.ok(at(0, 25, {}, { light: "lamp" }) > 0); assert.equal(at(0, 5, {}, { clear: false }), 0);
  const plain = at(20, 30); assert.ok(at(20, 30, { crowd: 4 }) < plain && at(20, 30, { crouched: true }) < plain && at(20, 30, { speed: 0 }) < plain && at(20, 30, { speed: 5 }) > plain);
  const van = { x: 0, z: -6, yaw: 0, length: 6, width: 2 }, b = { x: 0, z: -12 };
  assert.ok(lineClear(eye, b)); assert.ok(!lineClear(eye, b, { tall: [van] })); assert.ok(lineClear(eye, { x: 6, z: -8 }, { tall: [van] })); assert.ok(!lineClear(eye, { x: 0, z: -8 }, { building: wall })); assert.ok(lineClear({ x: 5, z: -6 }, { x: 5, z: -12 }, { tall: [van] }));
  const rep = { clothes: "red", build: "m" }; assert.equal(knows(R, rep, { clothes: "red", build: "m" }), 1); assert.ok(knows(R, rep, { clothes: "blue", build: "m" }) < 0.5); assert.equal(knows(R, null, {}), 0);
});
// One officer on his spot, you along a way: what he feels, step by step.
function watch({ you, known = 0, kind = null, at_s = 1, seconds = 12, light = "day", me = { ...eye }, turns = false }) {
  const M = mindOf(), said = []; let top = 0, did = null;
  for (let t = 0; t < seconds; t += 0.1) {
    const p = you(t), s = sees(R, me, p, { light }), feet = stepNoise(R, p.speed), heard = [];
    if (feet) { const h = hears(R, me, { ...p, ...feet }, { seed: Math.floor(t) }); if (h) heard.push(h); }
    if (kind && Math.abs(t - at_s) < 0.05) { const h = hears(R, me, { ...p, kind, reach: W.noise.sounds[kind] }, { seed: 9 }); if (h) heard.push(h); }
    did = mindStep(R, M, 0.1, { heard, seen: s, you: s ? p : null, known, me }); top = Math.max(top, M.s); if (said.at(-1) !== did.level) said.push(did.level);
    if (turns && did.turn !== null) me.yaw += Math.max(-0.3, Math.min(0.3, turned(me.yaw, did.turn))); if (turns && did.go) { const L = Math.hypot(did.go.x - me.x, did.go.z - me.z) || 1; me.x += (did.go.x - me.x) / L * 0.14; me.z += (did.go.z - me.z) / L * 0.14; }
  }
  return { M, said, top, did, me };
}
const past = (v, side = 3) => (t) => ({ x: side, z: 12 - v * t, speed: v });
test("c) walking calmly past an officer with no report of you is nothing, however long and however near", () => {
  for (const side of [1, 3, 8]) { for (const v of [1.3, 4.02]) { const r = watch({ you: past(v, side), seconds: 40 }); assert.equal(r.top, 0, `${v} m/s, ${side} m off`); assert.deepEqual(r.said, ["calm"]); } }
  assert.equal(watch({ you: () => ({ x: 0.5, z: -2, speed: 0 }), seconds: 300 }).top, 0);
});
test("c) run past: he looks round, and that is all; something dropped behind him: he looks, and comes over; broken glass the same, and then it was nothing", () => {
  const run = watch({ you: past(5.2), seconds: 20 }); assert.ok(run.said.includes("curious") && !run.said.includes("suspicious") && !run.said.includes("certain"), `${run.said}`);
  const still = (t) => ({ x: 0, z: 6, speed: 0 }), drop = watch({ you: still, kind: "crash_small", seconds: 3, turns: true }); assert.ok(drop.said[1] === "curious", `${drop.said}`); assert.ok(Math.abs(turned(drop.me.yaw, Math.PI)) < 0.6, "turned round to it");
  const glass = watch({ you: still, kind: "glass", seconds: 40, turns: true }); assert.ok(glass.said.includes("suspicious") && !glass.said.includes("certain"), `${glass.said}`); assert.ok(glass.me.z > 2, "went over"); assert.equal(glass.said.at(-1), "calm");
  assert.ok(watch({ you: still, kind: "shot", seconds: 40, turns: true }).top < 1, "a sound alone never makes him certain");
});
test("c) reported: in front of him he is certain in a moment or two, further, in the dark or in other clothes later or never", () => {
  const when = (o) => { let at = null; const M = mindOf(); for (let t = 0; t < 30 && at === null; t += 0.1) { const p = { x: 0, z: -o.d, speed: 1.3 }, s = sees(R, eye, p, { light: o.light || "day" }); mindStep(R, M, 0.1, { seen: s, you: s ? p : null, known: o.known ?? 1, me: eye }); if (M.level === "certain") at = t; } return at; };
  const near = when({ d: 8 }), far = when({ d: 45 }), other = when({ d: 20, known: W.knows.other_clothes }); assert.ok(near > 0.8 && near < 2, `${near}`); assert.ok(far > near * 1.4, `${far}`); assert.ok(other > when({ d: 20 }) * 2.5, `${other}`); assert.equal(when({ d: 20, light: "dark" }), null);
});
test("d) out of sight: to where you were, on the way you went, looks to the sides and behind, the hides near, then corner by corner", () => {
  const last = { x: 0, z: -20, yaw: 0, speed: 5 }, van = { x: 6, z: -26, yaw: 0, length: 6, width: 2 }, clear = (a, b) => lineClear(a, b, { tall: [van] }), hides = hidesNear(R, last, { clear, open: (x, z) => Math.abs(x) < 15, doors: [{ x: -4, z: -22 }], tall: [van] });
  assert.ok(hides.length >= 2 && hides.length <= W.hunt.hides && hides[0].door && hides.some((p) => p.x > 6), JSON.stringify(hides));
  const H = huntOf(R, last, { hides, corners: [{ x: 0, z: -80 }, { x: 60, z: -80 }] }), me = { x: 0, z: 0, yaw: 0 }, did = [], yaws = new Set(); let t = 0;
  for (; t < 200; t += 0.1) { const q = huntStep(R, H, 0.1, me, { clear }); if (!q) break; if (did.at(-1) !== q.do) did.push(q.do); if (q.do === "look") yaws.add(Math.round(turned(0, q.turn) * 10)); if (q.go) { const L = Math.hypot(q.go.x - me.x, q.go.z - me.z) || 1, v = Math.min(L, (q.run ? 4.7 : 1.6) * 0.1); me.yaw = yawTo(me, q.go); me.x += (q.go.x - me.x) / L * v; me.z += (q.go.z - me.z) / L * v; } }
  assert.deepEqual(did, ["run", "look", "check", "sweep"]); assert.equal(yaws.size, 4, "on the way you went, left, right and behind"); assert.ok(t > 15 && t < 200, `${t}`);
});

const W2 = 17, nodes = [], edges = [], id = (i, j) => i * W2 + j; for (let i = 0; i < W2; i += 1) for (let j = 0; j < W2; j += 1) { nodes.push({ x: (i - 8) * 100, z: (j - 8) * 100, drive: true }); edges.push([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [i + a, j + b]).filter(([a, b]) => a >= 0 && b >= 0 && a < W2 && b < W2).map(([a, b]) => ({ to: id(a, b), length: 100, drive: true, walk: true }))); }
const streets = { nodes, edges, nearest: (x, z) => id(Math.round(x / 100) + 8, Math.round(z / 100) + 8) };
test("e) where you could be spreads with time, along the streets", () => {
  const last = { x: 0, z: 0, yaw: 0 }, n = [5, 30, 60, 120].map((t) => couldBe(R, streets, last, t).size); assert.ok(n.every((v, i) => !i || v > n[i - 1]), `${n}`); for (const [i, d] of couldBe(R, streets, last, 30)) assert.ok(Math.abs(Math.abs(nodes[i].x) + Math.abs(nodes[i].z) - d) < 1e-6); assert.ok(couldBe(R, streets, { ...last, driving: true }, 20).size > couldBe(R, streets, last, 20).size);
});
test("e) shares: one behind, one ahead that is there before you, two at the ways out, the rest where nobody has looked", () => {
  const last = { x: 0, z: 0, yaw: 0 }, units = ["behind", "ahead", "beside", "closing", "closing", "closing"].map((part, k) => ({ id: `u${k}`, part, x: 60 * k - 150, z: k === 1 ? -350 : 120 })), q = sharesOf(R, streets, last, 15, units, new Map(), 100), doing = units.map((u) => q.get(u.id).do);
  assert.deepEqual(doing, ["last place", "head off", "exit", "exit", "sweep", "sweep"]); assert.ok(q.get("u1").z < -90 && Math.abs(q.get("u1").x) < 150, "on your likely way"); const v = R.law.senses.area.foot_ms * 15; for (const u of ["u2", "u3"]) assert.ok(Math.abs(q.get(u).x) + Math.abs(q.get(u).z) > v, "outside where you can have got to");
  const at = [...q.values()]; for (let i = 0; i < at.length; i += 1) for (let j = i + 1; j < at.length; j += 1) assert.ok(at[i].node !== at[j].node || at[i].node === null);
  const looked = new Map([[q.get("u4").node, 99]]); assert.notEqual(sharesOf(R, streets, last, 15, units, looked, 100).get("u4").node, q.get("u4").node, "looked at already: somewhere else");
});

test("the paces the rules know are the walker's own", () => {
  const h = readFileSync(new URL("../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideWorldActors.h", import.meta.url), "utf8"), ms = (k) => Number(h.match(new RegExp(`${k} = ([0-9.]+)f`))[1]) / 100;
  assert.equal(stepNoise(R, ms("WalkCmPerSecond")).kind, "walk"); assert.equal(stepNoise(R, ms("SprintCmPerSecond")).kind, "run");
  assert.ok(stepNoise(R, ms("WalkCmPerSecond")).reach <= 5.1);
});

test("b) whoever is driving sees less than the same one pulled up", () => {
  const you = { x: 4, z: -30, speed: 0 }, car = (v) => sees(R, { ...eye, car: true, v }, you); assert.ok(car(10) > 0 && car(10) < car(0)); assert.equal(car(0), sees(R, eye, you));
});

test("c) noticed can be read: he turns head and body to you, walks up facing you with no look still going on, and stands facing you", async () => {
  const { scene, SCENES } = await import("../scripts/officer_senses.mjs"), r = await scene({ ...SCENES["drop something behind him"], seconds: 20 }), me = SCENES["drop something behind him"].start;
  const off = (q) => { const w = Math.atan2(-(me.x - q.x), -(me.z - q.z)); return Math.abs(Math.atan2(Math.sin(w - q.yaw), Math.cos(w - q.yaw))); };
  const go = r.rows.filter((q) => q.moving && q.doing === "go"); assert.ok(go.length > 10, "he comes over");
  for (const q of go) { assert.equal(q.look, "", `walks with a look on at ${q.t.toFixed(1)}`); assert.ok(off(q) < 0.45, `walks up ${off(q).toFixed(2)} rad off you at ${q.t.toFixed(1)}`); }
  assert.ok(r.rows.some((q) => q.t < go[0].t && off(q) < 0.3), "round to you before the first step");
  const there = r.rows.filter((q) => q.t > go.at(-1).t + 0.6 && q.doing === "check"); assert.ok(there.length > 20); for (const q of there) assert.ok(off(q) < 0.4 && !q.look, `has you before him and looks elsewhere at ${q.t.toFixed(1)}`);
});
test("d) looking round begins with the way you were last seen to go, then the sides and behind", () => {
  const H = huntOf(R, { x: 0, z: 0, yaw: 0.7, speed: 0 }), turns = []; let q; for (let t = 0; t < 12 && (q = huntStep(R, H, 0.1, { x: 0, z: 0, yaw: 2 })); t += 0.1) if (q.do === "look" && turns.at(-1) !== q.turn) turns.push(q.turn);
  assert.deepEqual(turns.map((v) => Number((v - 0.7).toFixed(2))), [0, 1.57, -1.57, 3.14]);
});
