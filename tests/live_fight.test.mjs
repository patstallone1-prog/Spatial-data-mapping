// A fight in Unreal as the helper has it (server/live/play-fight.mjs, docs/199-fight.md).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CHILD, fighterOf } from "../docs/city/fighters.mjs";
import { instinct } from "../docs/city/hit-reaction.mjs";
import { temperamentOf } from "../docs/city/temperament.mjs";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-fight-")), "district.json"), T0 = Date.UTC(2026, 11, 17, 19, 0);
const BOOK = JSON.parse(readFileSync(new URL("../server/live/moves.json", import.meta.url), "utf8"));
function city({ answer = () => ({}) } = {}) {
  const at = { ms: T0 }, sent = [], self = { id: "me", hands: null, inventory: {}, account: "a", vitals: { strength: 50, health: 100, stamina: 80 } };
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: [37.7990, -122.4392, 37.8026, -122.4334] }), now: () => at.ms, transit: false });
  const P = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => self, home: () => ({ x: 0, z: 0, yaw: 0 }),
    send: async (c, a) => { sent.push([c, a]); return { ok: true, ...(c === "strike_person" ? { injury: { type: "sore jaw", severity: 1 }, response: "hit back", down: false } : c === "hit_back" ? { hurt: 4 } : {}), ...answer(c, a) }; } }));
  live.step(at.ms); return { P, live, at, sent };
}
const man = (id, more = {}) => ({ id, x: 0, z: -1.2, yaw: 0, person: { id, name: "Sam Hill", role: "clerk", sex: "m", age: 34, height: 1.76, hh: "h1", ...more } });
//: Somebody of a kind, looked for among many.
const find = (more, ok) => { for (let i = 0; i < 4000; i += 1) { const q = man(`npc:${i}`, more); if (ok(fighterOf(q.person))) return q; } throw new Error("nobody like that"); };

test("the large and rough come back at you more than others, the old seldom, children never", () => {
  const share = { "large rough men": [0, 0], "other men": [0, 0], women: [0, 0], old: [0, 0], children: [0, 0] };
  for (let i = 0; i < 6000; i += 1) {
    const sex = i % 2 ? "m" : "f", age = [9, 24, 33, 45, 74][i % 5], p = { id: `npc:${i}:x`, sex, age, height: age < 12 ? 1.35 : (sex === "m" ? 1.68 : 1.55) + ((i * 7919) % 100) / 100 * 0.2, role: "clerk" }, f = fighterOf(p), t = temperamentOf({ id: p.id, age, base: { role: p.role } });
    const act = instinct(t, { reaction: { kind: "flinch" }, strength: f.strength, forward: f.forward, attacker: 50, severity: 1, witnesses: 2, seed: p.id }).act;
    const k = age < CHILD ? "children" : age > 70 ? "old" : sex === "f" ? "women" : f.large > 0.5 && f.rough > 0.5 ? "large rough men" : "other men"; share[k][0] += act === "fight"; share[k][1] += 1;
  }
  const s = Object.fromEntries(Object.entries(share).map(([k, [a, b]]) => [k, a / b])); console.log("# share who fight back:", Object.entries(s).map(([k, v]) => `${k} ${(100 * v).toFixed(0)} %`).join(", "));
  assert.ok(s["large rough men"] > 0.6, `${s["large rough men"]}`); assert.ok(s["other men"] > 0.2 && s["other men"] < 0.6); assert.ok(s.women > 0.08 && s.women < s["other men"]); assert.ok(s.old < 0.12); assert.equal(s.children, 0);
});
test("a blow that lands is told to the world with who they are, and they come at you", async () => {
  const c = city(), q = find({}, (f) => f.throws >= 3 && f.rough > 0.7); c.P.people = [q]; Object.assign(c.P.at, { x: 0, z: 0, yaw: 0 });
  const r = await c.P.act({ act: "blow", who: q.id, end: "hit", zone: "head", x: 0.1, z: -1.3 }); assert.equal(r.response, "hit back");
  const [, a] = c.sent.find(([k]) => k === "strike_person"); assert.equal(a.npc.strength, fighterOf(q.person).strength); assert.equal(a.npc.x, 0.1);
  assert.deepEqual(c.P.fight.snapshot().foes.map((f) => f.id), [q.id]); assert.ok(!c.sent.some(([k]) => k === "hit_back"), "theirs is not struck before it is thrown");
  await c.P.act({ act: "blow", who: q.id, by: "them", end: "hit", zone: "head" }); assert.ok(c.sent.some(([k]) => k === "hit_back"));
  const n = c.sent.length; await c.P.act({ act: "blow", who: q.id, by: "them", end: "block" }); assert.equal(c.sent.length, n, "one you stop costs nothing");
});
test("a blow blocked or slipped hurts nobody, and is still answered", async () => {
  const c = city(), q = find({ height: 1.88 }, (f) => f.large > 0.8 && f.rough > 0.8); c.P.people = [q]; Object.assign(c.P.at, { x: 0, z: 0 });
  for (const end of ["block", "dodge"]) await c.P.act({ act: "blow", who: q.id, end }); assert.ok(!c.sent.some(([k]) => k === "strike_person")); assert.equal(c.P.fight.foes.size, 1);
});
test("it ends: they have thrown all they had, or have had enough, or lost you", async () => {
  let c = city(), q = find({}, (f) => f.throws === 2); c.P.people = [q]; Object.assign(c.P.at, { x: 0, z: 0 }); c.P.fight.start(q, { blows: 2, does: "fight" });
  for (let i = 0; i < 2; i += 1) await c.P.act({ act: "blow", who: q.id, by: "them", end: "hit" }); assert.equal(c.P.fight.foes.size, 0); assert.equal(c.P.reacting.get(q.id).kind, "back");
  c = city(); c.P.people = [q]; c.P.fight.start(q, { blows: 2, does: "fight", throws: 9 }); for (let i = 0; i < 9 && c.P.fight.foes.size; i += 1) await c.P.act({ act: "blow", who: q.id, end: "hit" }); assert.equal(c.P.fight.foes.size, 0, "beaten often enough they give up"); assert.match(c.P.reacting.get(q.id).kind, /flee|call/);
  c = city(); c.P.people = [q]; c.P.fight.start(q, { does: "fight" }); Object.assign(c.P.at, { x: 40, z: 0 }); for (let i = 0; i < 40; i += 1) c.P.fight.step(0.1); assert.equal(c.P.fight.foes.size, 0, "you are gone");
});
test("children are not struck, and nobody by has to be", async () => {
  const c = city(), q = man("npc:kid", { age: 10, height: 1.4 }); c.P.people = [q]; const r = await c.P.act({ act: "blow", who: q.id, end: "hit" }); assert.ok(r.missed); assert.equal(c.sent.length, 0); assert.equal(c.P.fight.start(q), false);
  Object.assign(c.P.at, { x: 0, z: 0 }); assert.ok(c.P.fight.snapshot().near.find((n) => n.id === q.id)?.child, "Unreal is told they are a child");
});
test("a friend of theirs sometimes steps in", async () => {
  const c = city(), q = man("npc:7"), big = find({ height: 1.9 }, (f) => f.large > 0.9 && f.rough > 0.9), slight = find({ sex: "f", height: 1.55 }, (f) => f.large === 0 && f.rough < 0.25); let in1 = 0, in2 = 0;
  for (let i = 0; i < 60; i += 1) { for (const [o, add] of [[big, () => (in1 += 1)], [slight, () => (in2 += 1)]]) { c.P.fight.foes.clear(); c.P.reacting.clear(); const s = { ...q, id: `npc:s${i}` }; o.x = 1; o.z = -2; c.P.people = [s, o]; c.P.fight.friends(s); if (c.P.fight.foes.has(o.id)) add(); } }
  assert.ok(in1 > 35, `${in1} of 60`); assert.ok(in2 < 15, `${in2} of 60`);
});
test("every blow in the book has a hit, a hard one, a fall, and a way out of it, and lands within reach", () => {
  const blows = Object.entries(BOOK.moves).filter(([, m]) => m.group === "blow"); assert.ok(blows.length >= 18);
  for (const [id, m] of blows) { const P = BOOK.pairs.filter((p) => p.a === id), ends = new Set(P.map((p) => p.end)); assert.ok(ends.has("hit") && ends.has("hard") && ends.has("fall") && (ends.has("block") || ends.has("dodge")), id); for (const p of P) { assert.ok(p.apart > 0.6 && p.apart < 2.1, `${id} ${p.b} ${p.apart}`); assert.ok(BOOK.moves[p.b]); } assert.ok(m.hit.t > 0.15 && m.hit.t < 0.85, `${id} lands at ${m.hit.t}`); }
});
