// Finding a job and doing it, in the live city (server/live/jobs.mjs): from the list to the wages.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { DEFAULT_GROUND, readGround } from "../server/live/ground.mjs";
import { askForJob, jobsNear, myJob, workplaces } from "../server/live/jobs.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { openShops } from "../tools/unreal/shop_doors.mjs";
import { workInUnreal } from "../server/live/serve.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-jobs-")), "district.json"), BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334], T0 = Date.UTC(2026, 11, 17, 21, 0);
const ground = readGround(DEFAULT_GROUND, frameOf(canon.projection));
function city() {
  const at = { ms: T0 }, w = new CityWorld(R, { now: T0 }); w.submit("me", "join", { name: "Sam" }); const p = w.player("me");
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS, ground }), ground, now: () => at.ms, transit: false });
  const g0 = w.now, tick = () => { w.now = w.clock.after(g0, at.ms - T0); };
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => p, world: () => w, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }),
    send: async (c, a = {}) => { p.x = play.at.x; p.z = play.at.z; tick(); const place = a.place?.id ? canon.arg(canon.place(a.place.id), a.place) : a.place; return w.submit("me", c, { ...a, ...(place ? { place } : {}) }); } }));
  play.record = (id) => canon.place(id);
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; tick(); for (let k = 0; k < 6; k += 1) await null; } };
  const to = (q) => { Object.assign(play.at, { x: q.x, z: q.z }); Object.assign(live.player, { x: q.x, z: q.z }); };
  return { at, w, p, live, play, step, to, work: play.crime.work, prompt: () => play.snapshot().crime.prompt, r: () => play.act({ act: "r" }), said: () => play.notes.map((n) => n.text).join(" | ") };
}

//: Asked for, and the minute waited in which they answer on your phone (docs/city/hiring.mjs).
const answered = (c) => { c.at.ms += 61_000; c.w.step(c.w.clock.after(c.w.now, 61_000)); };

test("the list: only shops you can walk into in Unreal, the nearest first, each with its pay and none a player may not do", () => {
  const c = city(), list = jobsNear(c.play); assert.ok(list.length >= 15, `${list.length}`); assert.ok(list.some((j) => j.role === "cook"), "restaurants too");
  list.reduce((a, b) => { assert.ok(b.metres >= a.metres); return b; });
  for (const j of list) { assert.ok(j.can, j.why); assert.ok(R.jobs.player_jobs.includes(j.role), j.role); assert.ok(j.pay > 0 && j.title && j.place && !/;/.test(j.place), JSON.stringify(j)); assert.ok(Number.isFinite(j.x + j.z)); }
  assert.ok(list.some((j) => j.hiring)); assert.equal(myJob(c.play), null);
});
test("every one of them does take you on", async () => {
  const c = city(); let n = 0; for (const j of jobsNear(c.play)) { c.to(j); const asked = await askForJob(c.play, j.id); assert.ok(asked.ok && asked.applied, `${j.place}: ${asked.error || asked.said}`); assert.match(asked.said, /get back to you/); assert.equal(c.p.clocked, null); answered(c); const r = await askForJob(c.play, j.id); assert.ok(r.ok && !r.applied, `${j.place}: ${r.error || r.said}`); assert.equal(c.p.job.title, j.title); assert.equal(c.p.job.pay, j.pay); await c.work.clockOut(); n += 1; } assert.ok(n >= 15);
});
test("from the list to the wages: asked from afar, shown the way, taken on, told each task, paid, and done", async () => {
  const c = city(), P = c.play; let j = null;
  for (const q of jobsNear(P).filter((o) => !P.kitchen.has(c.live.roster.places.get(o.id)))) { const f = c.work.front(c.live.roster.places.get(q.id)); if (f?.kerb && q.metres > 30 && c.work.spots(c.live.roster.places.get(q.id)).rubbish) { j = q; break; } } assert.ok(j);
  const far = await askForJob(P, j.id); assert.ok(far.ok && far.going); assert.match(far.said, /The way is marked/);
  let s = workInUnreal(P.snapshot().work).shift; assert.equal(s.on, false); assert.match(s.task, /^Go to /); assert.ok(Math.abs(s.x - j.x * 100) < 1, "the marker is at its door"); assert.equal(s.title, j.title);
  c.to({ x: j.x, z: j.z }); await c.step(6); assert.match(P.snapshot().work.sign, /^Hiring: .* an hour\. Ask at the counter$/);
  { const a = await askForJob(P, j.id); assert.ok(a.applied, a.error); await c.step(6); assert.equal(P.snapshot().work.sign, null, "asked already"); answered(c); assert.match(c.w.inbox("me").tabs.npc.flatMap((t) => t.msgs.map((m) => m.text)).join(), /you have the job/); await c.step(6); assert.match(P.snapshot().work.sign, /^You work here: /); }
  const r = await askForJob(P, j.id); assert.ok(r.ok, r.error); assert.match(r.said, /You are at work/); assert.ok(c.p.clocked.floor); let m = myJob(P); assert.equal(m.clocked, true); assert.equal(m.place, j.place); await c.step(6); assert.equal(P.snapshot().work.sign, null);
  // The task comes by itself, and is the marker's.
  c.p.clocked.can = ["sweep"]; await c.step(50); c.w.step(c.w.now); await c.step(5); assert.equal(c.p.clocked.task?.act, "sweep"); m = myJob(P); assert.match(m.next, /Sweep the pavement: \d+ m away|Sweep the pavement: hold R/);
  s = P.snapshot().work.shift; assert.equal(s.on, true); assert.equal(s.task, "Sweep the pavement"); c.to({ x: s.x, z: s.z }); await c.step(5); assert.equal(c.prompt().word, "Sweep the pavement"); assert.ok((await c.r()).ok);
  for (let i = 0; i < 300 && c.work.on; i += 1) await c.step(1); assert.equal(c.p.clocked.tasks_total, 1, c.said());
  // Ten game minutes on, the wages.
  const worth = () => c.w.ledger.balance(c.p.account) + (c.w.purse?.(c.p).cash || 0), had = worth(); c.p.clocked.can = ["none"]; await c.step(400); c.w.step(c.w.now); assert.ok(worth() > had, "paid");
  const out = await c.work.clockOut(); assert.ok(out.ok); assert.equal(c.p.clocked, null); m = myJob(P); assert.equal(m.clocked, false); assert.match(m.next, /Go in as an employee/);
});
test("in every restaurant the counter takes you on with R, behind the door Unreal has there", async () => {
  const c = city(); let n = 0, there = 0; for (const j of jobsNear(c.play).filter((q) => q.role === "cook")) {
    const d = c.work.doorOf(c.live.roster.places.get(j.id)), L = Math.hypot(d.nx, d.nz); there += 1; c.to({ x: d.x + d.nx / L * 2.2, z: d.z + d.nz / L * 2.2 }); await c.step(6); const w = c.prompt(); if (w?.id !== "work:shift") continue; assert.match(w.word, /^Ask for work: [A-Z][a-z ]+, .[\d.]+ an hour/); assert.ok((await c.r()).applied); await c.step(6); assert.notEqual(c.prompt()?.id, "work:shift", "not asked twice"); answered(c); await c.step(6); assert.match(c.prompt().word, /^Start your shift: /); const r = await c.r(); assert.ok(r.ok, r.error); assert.equal(String(c.p.job.place.id), j.id);
    // The work there is the restaurant's own game (play-kitchen.mjs): no broom.
    assert.ok(c.play.kitchen.open, `${j.place} ${j.kind} ${j.id} ${c.play.record(j.id)?.keys} ${c.said()}`); assert.equal(c.p.clocked.game, "kitchen"); await c.work.clockOut(); n += 1; }
  assert.ok(there >= 8 && n === there, `${n} of ${there}`);
});
test("a player's own shop is not on it, and one you may not have says why", async () => {
  const c = city(), j = jobsNear(c.play)[0], had = c.w.bizAt; c.w.bizAt = (id) => (String(id) === j.id ? { id: "b" } : null); assert.ok(!jobsNear(c.play).some((q) => q.id === j.id)); assert.equal((await askForJob(c.play, j.id)).ok, false); c.w.bizAt = had;
  c.w.recordCheck = () => { throw new Error("the clerk job checks records"); }; const q = jobsNear(c.play)[0]; assert.equal(q.can, false); assert.equal(q.why, "The clerk job checks records"); c.to(q); assert.ok((await askForJob(c.play, q.id)).applied); answered(c); assert.match(c.w.inbox("me").tabs.npc.flatMap((t) => t.msgs.map((m) => m.text)).join(), /cannot take you on\. The clerk job checks records/);
});
test("with a trash bag on you, R shows the way to litter that wants picking up", async () => {
  const c = city(); c.p.inventory.trash_bag = 1; c.w.workDue = (p, act) => act === "litter"; let bin = null; for (const q of c.work.cansNear(1e5)) { c.to({ x: q.x + 9, z: q.z }); c.work.lookedAt = -Infinity; await c.step(1); if (c.prompt()) continue; bin = c.work.found.find((s) => s.act === "litter"); if (bin) break; }
  assert.ok(bin); await c.r(); assert.match(c.said(), /litter to pick up \d+ m away/); const s = c.play.snapshot().work.shift; assert.equal(s.on, false); assert.equal(s.task, "Pick up the litter"); c.to({ x: s.x, z: s.z }); await c.step(5); assert.equal(c.prompt().word, "Pick up the litter"); assert.equal(c.prompt().how, "hold"); assert.equal(c.play.snapshot().work.shift, null);
});
test("R with nothing to do says why, once", async () => {
  const c = city(); c.to({ x: 1e5, z: 1e5 }); await c.step(5); assert.equal(c.prompt(), null); await c.r(); assert.match(c.said(), /Nothing to do right here\. .* is hiring: /); const n = c.play.notes.length; await c.r(); assert.equal(c.play.notes.length, n);
  assert.ok(workplaces(c.play).length);
});
test("the doors' list keeps only the shops that open, by building", () => {
  assert.deepEqual(openShops([{ building: "a", kind: "shop", state: "opens", at: [1.234, 0, 5.678], into: [0, 1] }, { building: "b", kind: "shop", state: "no_way", at: [0, 0, 0], into: [0, 1] }, { building: "c", kind: "home", state: "opens", at: [0, 0, 0], into: [0, 1] }]), { a: [[1.23, 5.68, 0, 1]] });
});
