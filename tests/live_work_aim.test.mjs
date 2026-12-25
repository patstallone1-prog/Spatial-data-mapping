// The work done by pointing (server/live/work-aim.mjs, docs/177): a window, the pavement, a car, a young tree.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CityWorld } from "../docs/city/world.mjs";
import { ACT } from "../docs/city/work-acts.mjs";
import { loadCity } from "../server/city/http.mjs";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { DEFAULT_GROUND, readGround } from "../server/live/ground.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { workInUnreal } from "../server/live/serve.mjs";
import { LiveCity } from "../server/live/sim.mjs";
import { doneOf, worst } from "../server/live/work-films.mjs";
import { carSite, washable } from "../server/live/work-aim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-aim-")), "district.json"), BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334], T0 = Date.UTC(2026, 11, 17, 21, 0), ground = readGround(DEFAULT_GROUND, frameOf(canon.projection));
function city(area = BLOCKS) {
  const at = { ms: T0 }, w = new CityWorld(R, { now: T0 }); w.submit("me", "join", { name: "Sam" }); const p = w.player("me"), live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: area === BLOCKS ? CACHE : `${CACHE}.wide`, area, ground }), ground, now: () => at.ms, transit: false }), g0 = w.now, tick = () => { w.now = w.clock.after(g0, at.ms - T0); };
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => p, world: () => w, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }), send: async (c, a = {}) => { p.x = play.at.x; p.z = play.at.z; tick(); return w.submit("me", c, { ...a, ...(a.place?.id ? { place: canon.arg(canon.place(a.place.id), a.place) } : {}) }); } }));
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; tick(); for (let k = 0; k < 6; k += 1) await null; } }, to = (q) => { Object.assign(play.at, { x: q.x, z: q.z, yaw: 0 }); Object.assign(live.player, { x: q.x, z: q.z, yaw: 0 }); };
  return { at, w, p, live, play, step, to, work: play.crime.work, prompt: () => play.snapshot().crime.prompt, r: () => play.act({ act: "r" }), said: () => play.notes.map((n) => n.text).join(" | ") };
}
//: A shift at a shop that has such work outside it.
async function onShift(c, act) {
  await c.step(1);
  for (const pl of c.live.roster.places.values()) {
    if (!pl.shops?.length || !c.work.trade(pl)) continue; const f = c.work.front(pl); if (!f || f.kerb === null || !c.work.spots(pl)[act]) continue;
    c.to(c.work.at(f, f.walk, 0)); const r = await c.play.send("start_work", { place: { id: String(pl.id), x: pl.x, z: pl.z }, role: c.work.trade(pl), floor: true, spots: c.work.spots(pl), can: [act] }); if (!r.ok) continue;
    c.p.clocked.task = null; c.p.clocked.next_task = 0; c.w.nextTask(c.p); await c.step(6); const s = c.work.found.find((q) => q.act === act); if (s) return s; await c.play.send("clock_out", {});
  }
  return null;
}
//: Pointed always at the worst of what is left. Returns the seconds it took.
async function rub(c, site, most = 900) { let n = 0; for (; n < most && c.work.on; n += 1) { await c.play.act({ act: "work_aim", ...Object.fromEntries(worst(site.films[0]).map((q, i) => ["uv"[i], q])) }); await c.step(1); } return n / 10; }

// (Drafted, and not offered in the game until they have been seen there: tried here as if they were.)
for (const act of ["windows", "wash_car"]) ACT[act].built = true;

test("a shop's window: dirty before, wiped where you point, clean and gone after, and the shift's task done", async () => {
  const c = city(), s = await onShift(c, "windows"); assert.ok(s, "a window to clean"); const f = s.films[0]; const pane = c.play.crime.glass.panes.near(s.to.x, s.to.z, 0.1)[0]; assert.ok(f.corner.y + f.H - (pane.y - pane.h / 2 - pane.sill) < 2.06, "as high as an arm reaches"); assert.ok(f.H <= 2.3 && f.H >= 0.8);
  c.to(s.spot); await c.step(5); assert.equal(c.prompt().word, "Clean the window"); const before = workInUnreal(c.play.snapshot().work); assert.ok(before.films.some((q) => q.kind === "dirt" && q.on === "glass"), "seen before you begin"); assert.ok(before.things.some((q) => q.model === "k_survival_bucket"));
  assert.ok((await c.r()).ok); await c.step(3); const on = workInUnreal(c.play.snapshot().work).on; assert.equal(on.clip, "WashWindow"); assert.equal(on.hand, "imp_sponges"); assert.equal(on.aim, f.id); assert.equal(c.prompt()?.word, undefined, "no words for R while you hold it"); await c.step(20); assert.equal(c.work.on.done, 0, "nothing for only standing there");
  const took = await rub(c, s); assert.equal(c.work.on, null); assert.ok(took > 4 && took < 40, `${took} s`); assert.equal(c.p.clocked.tasks_total, 1); await c.step(6); assert.ok(!c.play.snapshot().work.films.some((q) => q.id === f.id), "clean");
});
test("let go and it waits; walk off and it is dropped", async () => {
  const c = city(), s = await onShift(c, "windows"); c.to(s.spot); await c.step(5); await c.r(); for (let k = 0; k < 10; k += 1) { await c.play.act({ act: "work_aim", u: 0.5, v: 0.5 }); await c.step(1); }
  await c.play.act({ act: "work_hold", on: false }); const had = doneOf(s.films[0]); assert.equal((await c.play.act({ act: "work_aim", u: 0.2, v: 0.2 })).ok, false); assert.equal(doneOf(s.films[0]), had); assert.equal(c.prompt().word, "Clean the window"); c.to({ x: s.spot.x + 6, z: s.spot.z }); await c.step(2); assert.equal(c.work.on, null);
});
test("the pavement hosed: the dirt goes, the wet stays a while and dries", { skip: !ACT.hose.built && "not offered yet" }, async () => {
  const c = city(), s = await onShift(c, "hose"); assert.ok(s, "a pavement"); for (const q of s.things) assert.equal(c.work.indoors(q.x, q.z), false); assert.ok(Math.hypot(s.things[0].x - s.spot.x, s.things[0].z - s.spot.z) < 15, "within the hose's length");
  const f = workInUnreal(c.play.snapshot().work).films.find((q) => q.on === "ground"); assert.ok(f.u[0] * f.v[1] - f.u[1] * f.v[0] > 0, "it faces up"); assert.equal(f.z, null);
  c.to(s.spot); await c.step(5); await c.r(); await c.step(2); const on = c.play.snapshot().work.on; assert.equal(on.jet, "hose"); assert.equal(on.rope, s.things[0].id); assert.equal(on.hand, null); await rub(c, s); assert.equal(c.work.on, null); assert.equal(c.p.clocked.tasks_total, 1);
  c.p.clocked.task = null; c.p.clocked.next_task = Infinity; await c.step(6); const wet = () => c.play.snapshot().work.films.filter((q) => q.kind === "wet"); assert.equal(wet().length, 1); await c.step(620); assert.equal(wet().length, 0, "dry");
});
test("a young tree from the city's survey, watered with your own can, once a day", { skip: !ACT.water.built && "not offered yet" }, async () => {
  const c = city(); await c.step(1); let s = null; for (const pl of c.live.roster.places.values()) { if (!pl.door) continue; const f = c.work.front(pl); if (!f || f.kerb === null) continue; c.to(c.work.at(f, f.walk, 0)); await c.step(5); s = c.work.found.find((q) => q.act === "water"); if (s) break; } assert.ok(s, "a young tree");
  c.to(s.spot); await c.step(5); assert.equal(c.prompt().word, "Water the young tree"); assert.equal(c.prompt().needs, "needs a watering can"); c.p.inventory.watering_can = 1; await c.step(1); await c.r(); await c.step(1); assert.equal(c.play.snapshot().work.on?.hand, "watering_can", c.said()); await rub(c, s); assert.equal(c.work.on, null); await c.step(6); assert.equal(c.w.workDue(c.p, "water", s.target), false);
});
test("a dirty parked car: its owner pays, by name, and not twice", async () => {
  const c = city([37.7965, -122.4500, 37.8065, -122.4300]); await c.step(20); Object.assign(c.p.inventory, { sponges: 1, bucket: 1 }); let s = null; for (const v of [...c.live.vehicles].filter((q) => q.parked)) { c.to({ x: v.x + 3, z: v.z }); await c.step(5); s = c.work.found.find((q) => q.act === "wash_car"); if (s) break; } assert.ok(s, "a dirty car");
  assert.notEqual(c.work.road(s.spot.x, s.spot.z), true); c.to(s.spot); await c.step(5); assert.equal(c.prompt().word, "Wash the car"); const had = c.w.ledger.balance(c.p.account); await c.r(); await c.step(2); await rub(c, s); assert.equal(c.work.on, null);
  assert.ok(c.said().includes(`${s.who.name} pays you ₡15.00 for washing their car.`), c.said()); assert.equal(c.w.ledger.balance(c.p.account) - had, R.money(15)); assert.ok(JSON.stringify(c.w.ledger).includes(`${s.who.name}, for washing their car`), "and the bank says from whom");
  await c.step(6); assert.ok(!c.work.found.some((q) => q.target === s.target)); c.at.ms += c.w.clock.real(c.w.clock.after(0, 0) + 24 * 3600e3) - c.w.clock.real(0); await c.step(1); assert.equal(c.w.workDue(c.p, "wash_car", s.target), false, "nor the day after");
  assert.equal(c.w.submit("me", "work", { act: "wash_car", do: "begin", target: "car:none" }).ok, false, "nobody's car pays nothing");
});
test("whose car it may be", () => {
  const people = new Map([["a", { name: "Ana Diaz", role: "clerk" }], ["b", { name: "Officer Lee", role: "police" }]]), car = (o = {}, v = {}) => ({ id: "veh:a", model: "sedan", parked: true, vehicle: { owner: "a", ...v }, ...o });
  assert.deepEqual(washable(car(), people), { id: "a", name: "Ana Diaz" });
  for (const [why, v] of [["moving", car({ parked: false })], ["a patrol car", car({ model: "patrol" })], ["an officer's", car({}, { owner: "b" })], ["a cab", car({}, { cab: true })], ["a visitor's", car({}, { visitor: true })], ["a bicycle", car({ model: "bike" })], ["nobody's", car({}, { owner: null })]]) assert.equal(washable(v, people), null, why);
  assert.equal(washable(car(), people, () => true), null, "one you took");
});
test("a car's film lies on its side and faces out", () => {
  for (const yaw of [0, 1, 2.5, -2]) { const s = carSite("c", { id: 1, model: "sedan", shade: 0.3, x: 5, z: 9, yaw }, () => true), f = s.films[0], out = [s.spot.x - 5, s.spot.z - 9], n = [f.u[2] * f.v[1], -f.u[0] * f.v[1]]; assert.ok(n[0] * out[0] + n[1] * out[1] > 0, `yaw ${yaw}`); }
});
