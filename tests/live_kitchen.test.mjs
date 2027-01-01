// The restaurant game in the live city, as Unreal plays it (server/live/play-kitchen.mjs): from the door to the wages.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { serviceWindow, targetOf } from "../docs/city/kitchen.mjs";
import { loadCity } from "../server/city/http.mjs";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";
import { DEFAULT_GROUND, readGround } from "../server/live/ground.mjs";
import { askForJob, jobsNear } from "../server/live/jobs.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), DIR = mkdtempSync(join(tmpdir(), "kerbside-kitchen-")), BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334], T0 = Date.UTC(2027, 0, 4, 21, 0);
const ground = readGround(DEFAULT_GROUND, frameOf(canon.projection)), district = loadDistrict({ R, canon, cachePath: join(DIR, "district.json"), area: BLOCKS, ground });
//: The city with its saved world in ``state`` (the same folder again: the game begun again), as serve.mjs puts them together.
async function city(state, at = { ms: T0 }) {
  const eco = new LiveEconomy({ R, canon, state, now: () => at.ms }), live = new LiveCity({ R, district, ground, now: () => at.ms, transit: false }); let world = null, me = null;
  const fresh = async () => { ({ world, player: me } = await eco.read()); };
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => me, world: () => world, fresh, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }),
    send: async (c, a = {}) => { eco.setPosition(play.at.x, play.at.z); const r = await eco.command(c, a); return r.result ? { ...r.result, emitted: r.emitted } : { ok: false, error: r.error }; } }));
  play.fresh = fresh; play.record = (id) => canon.place(id); eco.setPosition(play.at.x, play.at.z); await eco.ensureJoined(); await fresh();
  const settle = async () => { for (let k = 0; k < 12; k += 1) await new Promise((r) => setImmediate(r)); };
  const step = async (n = 1, ms = 250) => { for (let i = 0; i < n; i += 1) { at.ms += ms; await fresh(); live.step(at.ms); await settle(); } };
  const to = (q) => { Object.assign(play.at, { x: q.x, z: q.z }); Object.assign(live.player, { x: q.x, z: q.z }); eco.setPosition(q.x, q.z); };
  return { at, eco, live, play, step, to, K: play.kitchen, me: () => me, w: () => world, act: (act, more) => play.act({ act, ...more }), snap: () => play.snapshot().kitchen, said: () => play.notes.map((n) => n.text).join(" | "), cash: () => world.purse(me).cash, worth: () => world.ledger.balance(me.account) + world.purse(me).cash,
    wages: () => world.ledger.entries?.filter?.((e) => e.kind === "wage").length };
}
const hired = async (c, pick = (j) => j.role === "cook") => {
  const j = jobsNear(c.play, 80).find((q) => q.can && pick(q)); assert.ok(j, "a kitchen near"); c.to(j); const a = await askForJob(c.play, j.id); assert.ok(a.applied, a.error); await c.step(8, 10_000); return j;
};
//: The chosen order done step by step as it says; ``burn`` a step to be left on, ``skip`` steps left out.
async function cook(c, { burn = null, skip = [] } = {}) {
  for (let i = 0; i < 700; i += 1) {
    const S = c.snap(), o = S?.order; assert.ok(o, c.said()); const todo = o.steps.filter((s) => s.state !== "plate" && !skip.includes(s.n)); if (!todo.length) return o;
    const s = todo.find((q) => (burn === q.n ? q.state === "burnt" : ["done", "burning"].includes(q.state))) || todo.find((q) => !["cooking", "done", "burning"].includes(q.state) && (q.n === todo[0].n || !o.dishes[q.dish].ordered)) ;
    if (s) await c.act("kitchen_press", { n: s.n }); await c.step(1, 200);
  }
  assert.fail(`never done: ${JSON.stringify(c.snap().order.steps)}`);
}

test("a whole shift: in at the door to work, one right, one burnt, one wrong, one too late; tips and pay once; then out", async () => {
  const c = await city(null), j = await hired(c), P = c.play; assert.match(j.title, /cook/i);
  const q = await c.act("ask_door", { id: "d", building: j.id, kind: "shop", state: "opens", x: j.x, z: j.z }); assert.ok(q.ok, q.error); assert.deepEqual(P.snapshot().choice.options.map((o) => o.word), ["Customer", "Employee"]);
  assert.ok((await c.act("choose", { id: "employee" })).ok, c.said()); let S = c.snap(); assert.ok(S, "the kitchen is up"); assert.equal(S.first.length, 4); assert.equal(c.me().clocked.game, "kitchen"); assert.equal(c.me().clocked.portal, true); assert.equal(P.snapshot().choice, null);
  await c.act("kitchen_read"); assert.deepEqual(c.snap().first, []); await c.step(2); assert.ok(c.snap().tickets.length >= 1, "somebody has ordered");
  const had = c.worth(); await cook(c); const right = await c.act("kitchen_serve"); assert.ok(right.ok, right.error); assert.ok(right.kitchen.result.score >= 85, JSON.stringify(right.kitchen.result)); assert.ok(right.kitchen.result.tip > 0); assert.equal(c.K.up.line.tips, right.kitchen.result.tip);
  const next = async () => { for (let i = 0; i < 400 && !c.snap().order; i += 1) await c.step(1, 500); assert.ok(c.snap().order); };
  const heatStep = () => c.snap().order.steps.find((s) => s.ways.some(([w]) => /Grill|fry|Boil|Sauté|Bake|Steam|Wok|Toast/.test(w)));
  for (let i = 0; ; i += 1) { await next(); if (heatStep() || i > 12) break; await cook(c); await c.act("kitchen_serve"); }
  const b = heatStep(); await cook(c, { burn: b.n }); const burnt = await c.act("kitchen_serve"); assert.ok(burnt.ok); assert.ok(burnt.kitchen.result.score < 80, JSON.stringify(burnt.kitchen.result)); assert.match(burnt.kitchen.result.notes.join(), /burnt/i);
  for (let i = 0; ; i += 1) { await next(); if (c.snap().order.steps.length > 1 || i > 12) break; await cook(c); await c.act("kitchen_serve"); }
  await cook(c, { skip: [1] }); const wrong = await c.act("kitchen_serve"); if (wrong.ok) assert.match(wrong.kitchen.result.notes.join(), /Missing/); else assert.match(wrong.error, /plate/);
  // Nobody is served for a good while: they go.
  for (let i = 0; i < 300 && !c.snap().walked; i += 1) { if (i % 40 === 0) await c.act("kitchen_press", { n: 1 }); await c.step(1, 1000); } assert.ok(c.snap().walked >= 1); assert.match(c.K.up.line.said.text, /gave up waiting/);
  // To the end of it: asked once, and out.
  assert.equal(c.snap().ask, null); await c.act("kitchen_end"); assert.equal(c.snap().ask, "End your shift?"); await c.act("kitchen_stay"); assert.equal(c.snap().ask, null);
  const tips = c.K.up.line.tips; await c.act("kitchen_end", {}); await c.act("kitchen_end", { sure: true }); assert.equal(c.snap(), null); assert.equal(c.me().clocked, null); assert.match(c.said(), /Your shift is over\. Paid .* and .* in tips\./);
  const got = c.worth() - had; assert.ok(got > tips, `${got} ${tips}`); await c.step(5); assert.equal(c.worth() - had, got, "nothing more comes after");
});
test("quit in the middle: begun again, the shift is closed and paid for the time at work, not the night between; nothing is held against you", async () => {
  const state = mkdtempSync(join(DIR, "save-")), at = { ms: T0 }, c = await city(state, at), j = await hired(c), pl = c.live.roster.places.get(j.id);
  assert.ok((await c.play.crime.work.clockIn({ role: j.role, place: pl })).ok); await c.step(2); await cook(c); assert.ok((await c.act("kitchen_serve")).ok); await c.step(1); const pay = c.me().job.pay, rec = c.w().kitchens.get(String(j.id)).staff[c.me().id]; assert.equal(rec.served, 1); await c.act("kitchen_press", { n: 1 });
  const began = c.me().clocked.since, before = c.worth(), secs = (c.w().clock.real(c.w().now) - c.w().clock.real(began)) / 1000; at.ms += 7 * 3600_000;
  const d = await city(state, at); assert.equal(d.snap(), null); await d.step(4); assert.equal(d.me().clocked, null); assert.match(d.said(), /You left in the middle of it\. Your shift is over/);
  const K = c.w().clock, hour = (K.game(T0 + 3600_000) - K.game(T0)) / 3600_000, most = pay * (secs + 125) * hour / 3600 + R.money(R.careers.milestones[0].pay) /* the first hour's own bonus */, got = d.worth() - before; assert.ok(got > 0 && got <= most, `${got}, and at most ${Math.round(most)}`); const k = d.w().kitchens.get(String(j.id)); assert.equal(k.staff[d.me().id].walkouts || 0, 0, "nobody walked out on you"); assert.equal(k.staff[d.me().id].served, 1);
  const pl2 = d.live.roster.places.get(j.id); d.to(j); if (!d.w().workShut(d.play.record(j.id))) { const r = await d.play.crime.work.clockIn({ role: j.role, place: pl2 }); assert.ok(r.ok, r.error); assert.deepEqual(d.snap().first, [], "told once"); }
});
test("somebody taken on as a server before there was a kitchen works it under the same title; a job with no kitchen stays an ordinary shift", async () => {
  const c = await city(null), j = await hired(c), pl = c.live.roster.places.get(j.id); const r = await c.play.crime.work.clockIn({ role: "server", place: pl }); assert.ok(r.ok, r.error); assert.equal(c.me().job.role, "server"); assert.ok(c.snap()); assert.equal(c.me().clocked.portal, true); await c.step(40, 1000); assert.equal(c.me().clocked.task, null, "no broom in between"); await c.play.crime.work.clockOut(); assert.equal(c.snap(), null);
  const s = await hired(c, (q) => !["cook", "server", "barista", "baker"].includes(q.role)), o = await c.play.crime.work.clockIn({ role: s.role, place: c.live.roster.places.get(s.id) }); assert.ok(o.ok, o.error); assert.equal(c.snap(), null); assert.equal(c.me().clocked.floor, true);
});
test("who sells clothes in a house with a restaurant in it is not sent to the stove; a deli takes you on as its cook", async () => {
  const c = await city(null), all = jobsNear(c.play, 300).map((q) => ({ q, pl: c.live.roster.places.get(q.id) })), both = all.filter((o) => c.K.has(o.pl) && o.q.role === "clerk"); assert.ok(both.length, "there is such a house"); for (const o of both) assert.equal(c.K.cooks(o.q.role, o.pl), false, o.q.place);
  const deli = all.filter((o) => o.pl.shops[0] === "deli" && c.K.has(o.pl)); for (const o of deli) assert.equal(o.q.role, "cook", o.q.place); c.to(both[0].q); await c.step(8, 10_000); const r = await c.play.crime.work.clockIn({ role: "clerk", place: both[0].pl }); assert.ok(r.ok, r.error); assert.equal(c.snap(), null); assert.equal(c.me().clocked.floor, true);
});
test("taken by the police at the stove: the shift ends and is paid, and you are theirs", async () => {
  const c = await city(null), j = await hired(c); assert.ok((await c.play.crime.work.clockIn({ role: j.role, place: c.live.roster.places.get(j.id) })).ok); await c.step(2); await cook(c); await c.act("kitchen_serve");
  c.play.hold = "arrest"; c.K.step(); await c.K.ending; await c.step(1); assert.equal(c.snap(), null); assert.equal(c.me().clocked, null);
});
