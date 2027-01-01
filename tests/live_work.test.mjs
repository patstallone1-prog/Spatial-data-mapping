// The work button as the sidecar runs it (server/live/play-work.mjs, docs/177), in the Marina's own streets and shops.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";
import { frameOf, loadDistrict } from "../server/live/district.mjs";
import { DEFAULT_GROUND, readGround } from "../server/live/ground.mjs";
import { workplaces } from "../server/live/jobs.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { workInUnreal } from "../server/live/serve.mjs";
import { ACT } from "../docs/city/work-acts.mjs";
import { roomBehind } from "../server/live/shop-room.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), CACHE = join(mkdtempSync(join(tmpdir(), "kerbside-work-")), "district.json"), BLOCKS = [37.7990, -122.4392, 37.8026, -122.4334], T0 = Date.UTC(2026, 11, 17, 21, 0);
const ground = readGround(DEFAULT_GROUND, frameOf(canon.projection));
function city() {
  const at = { ms: T0 }, w = new CityWorld(R, { now: T0 }), sent = []; w.submit("me", "join", { name: "Sam" }); const p = w.player("me");
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: CACHE, area: BLOCKS, ground }), ground, now: () => at.ms, transit: false });
  // (The world runs on the game's clock and the sidecar on the real one: a real second here is a real second there.)
  const g0 = w.now, r0 = at.ms, tick = () => { w.now = w.clock.after(g0, at.ms - r0); };
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => p, world: () => w, home: () => ({ x: live.player.x, z: live.player.z, yaw: 0 }),
    send: async (c, a = {}) => { p.x = play.at.x; p.z = play.at.z; tick(); const place = a.place?.id ? canon.arg(canon.place(a.place.id), a.place) : a.place; const r = w.submit("me", c, { ...a, ...(place ? { place } : {}) }); sent.push([c, a, r]); return r; } }));
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; tick(); for (let k = 0; k < 6; k += 1) await null; } };
  const to = (q, yaw = 0) => { Object.assign(play.at, { x: q.x, z: q.z, yaw }); Object.assign(live.player, { x: q.x, z: q.z, yaw }); };
  return { at, w, p, live, play, sent, step, to, work: play.crime.work, prompt: () => play.snapshot().crime.prompt, r: () => play.act({ act: "r" }), said: () => play.notes.map((n) => n.text).join(" | ") };
}
//: The door Unreal has there (shop-doors.json), or the building's own guess of it.
const doorOf = (c, pl) => workplaces(c.play).find((q) => q.place === pl)?.doors[0] || pl.door;
//: A shop with shelves you can walk into, and in it.
async function inShop(c, want = 1, fits = () => true) {
  let n = 0;
  for (const pl of c.live.roster.places.values()) {
    if (!pl.shops?.length || !pl.door || !fits(pl) || !c.work.trade(pl) || c.w.workShut?.(pl)) continue; const d = doorOf(c, pl), f = c.work.front(pl); if (!f || f.kerb === null || !roomBehind(R, pl, { ...d, y: 0 })) continue;
    c.to({ x: d.x + d.nx * 1.4, z: d.z + d.nz * 1.4 }); const r = await c.play.act({ act: "shop_in", id: pl.id, door: { x: d.x, y: 0, z: d.z, nx: d.nx, nz: d.nz } }); if (!r.ok || r.goods < 40) { await c.play.act({ act: "shop_out" }); continue; }
    if ((n += 1) >= want) return pl;
  }
  return null;
}
async function atWork(c, act) {
  // (A clothes shop has no shelf to fill from a carton: its goods hang.)
  const pl = await inShop(c, 1, (q) => act !== "stock" || !q.shops.includes("clothing")); assert.ok(pl, "no shop to work in"); const b = c.play.shopping.behindTill(); c.to(b); await c.step(2);
  const w = c.prompt(); assert.equal(w?.id, "work:shift", JSON.stringify(w)); assert.match(w.word, /^Ask for work: .*₡[\d.]+ an hour/); assert.ok((await c.r()).applied); c.w.step(c.w.clock.after(c.w.now, 61_000)); await c.step(6); const r = await c.r(); assert.ok(r.ok, r.error); assert.ok(c.p.clocked.floor);
  c.p.clocked.can = [act]; c.p.clocked.task = null; c.p.clocked.next_task = 0; c.w.nextTask(c.p); assert.equal(c.p.clocked.task.act, act); await c.step(14); return pl;
}
test("the shelf task is offered only where there is a shelf to fill", async () => {
  const c = city(), clothes = await inShop(c, 1, (q) => q.shops[0] === "clothing"); assert.ok(clothes, "a clothes shop to go into");
  assert.ok(c.play.shopping.now.goods.length > 10); const at = c.work.spots(clothes); assert.equal(at.stock, undefined, "its goods hang"); assert.ok(at.sweep && at.counter, "there is other work");
  c.to(c.play.shopping.behindTill()); await c.step(2); assert.ok((await c.r()).applied); c.w.step(c.w.clock.after(c.w.now, 61_000)); await c.step(6); const r = await c.r(); assert.ok(r.ok, r.error); assert.ok(!c.p.clocked.can.includes("stock"), c.p.clocked.can.join());
  const task = c.p.clocked.task; for (let i = 0; i < 12; i += 1) { c.p.clocked.task = null; c.p.clocked.next_task = 0; c.w.nextTask(c.p); assert.notEqual(c.p.clocked.task?.act, "stock"); } c.p.clocked.task = task;
  const d = city(), shelves = await inShop(d, 1, (q) => !q.shops.includes("clothing")); assert.ok(d.work.spots(shelves).stock, "a shop with shelves");
});
const hold = async (c, most = 400) => { for (let i = 0; i < most && c.work.on; i += 1) await c.step(1); };

test("the whole of a shift's shelf: a carton by a gap, held, and the goods stand there again", async () => {
  const c = city(), pl = await atWork(c, "stock"), t = c.p.clocked.task; assert.ok(t.item, c.said()); const S = c.play.shopping.now, gone = S.gone.size; assert.ok(gone >= 1);
  const site = c.work.found.find((s) => s.act === "stock"); assert.ok(site, "a place to stand"); c.to(site.spot); await c.step(1); assert.equal(c.prompt().word, "Fill the shelf"); assert.equal(c.play.snapshot().work.things[0].model, "ph_cardboard_box_01");
  const had = c.w.onShelf({ id: pl.id }, t.item); assert.ok((await c.r()).ok); await c.step(20); const s = c.play.snapshot().work; assert.equal(s.on.act, "stock"); assert.ok(s.on.done >= 1 && s.on.held, JSON.stringify(s.on)); assert.ok(s.on.each);
  await c.play.act({ act: "work_hold", on: false }); await c.step(20); const paused = c.work.on.done; await c.step(20); assert.equal(c.work.on.done, paused, "let go: it waits"); assert.equal(c.prompt().word, "Fill the shelf"); await c.r(); await hold(c);
  assert.equal(c.work.on, null); assert.equal(c.w.onShelf({ id: pl.id }, t.item), had + t.n); assert.equal(S.gone.size, gone - t.n); assert.match(c.said(), /The shelf is full/); assert.notEqual(c.p.clocked.task?.id, t.id); assert.equal(c.p.clocked.tasks_total, 1);
});
test("swept into a heap, the heap into a bag, and the bag to the kerb or a can", async () => {
  const c = city(); await atWork(c, "sweep"); const site = c.work.found.find((s) => s.act === "sweep"); assert.ok(site); await c.play.act({ act: "shop_out" }); c.to(site.spot); await c.step(5);
  for (const t of site.things) { assert.equal(c.work.road(t.x, t.z), false); assert.equal(c.work.indoors(t.x, t.z), false); }
  assert.equal(c.prompt().word, "Sweep the pavement"); await c.r(); await c.step(18); const w = workInUnreal(c.play.snapshot().work); assert.equal(w.on.clip, "Sweep"); assert.equal(w.on.hand, "push_broom"); assert.ok(w.things.some((t) => t.n === 1), "one pushed"); await hold(c);
  c.p.clocked.task = null; c.p.clocked.next_task = Infinity; await c.step(5); const heap = c.work.found.find((s) => s.heap); assert.ok(heap); c.to(heap.spot); await c.step(1); assert.equal(c.prompt().word, "Pick up the litter"); assert.equal(c.prompt().needs, undefined, "lent on the shift"); const b = await c.r(); assert.ok(b.ok, b.error); await hold(c);
  assert.equal(c.work.load.model, "imp_trash_bag"); const f = c.work.front(heap.place); c.to(c.work.at(f, f.kerb - 0.6, 3)); await c.step(1); assert.equal(c.prompt().word, "Leave the bag at the kerb"); await c.r(); await c.step(5); assert.equal(c.work.load, null); assert.ok(c.play.snapshot().work.things.some((t) => t.model === "imp_trash_bag"));
});
test("litter by a mapped can: a bag of your own, and into the can with it", async () => {
  const c = city(); await c.step(2); const due = c.w.workDue; c.w.workDue = function (p, act, id) { return this.worked?.has(`${act}:${id}`) ? due.call(this, p, act, id) : true; }; let can = null, site = null; for (const q of c.work.cansNear(1e5)) { if (site || !c.w.workDue(c.p, "litter", q.id)) continue; c.to(q); site = c.work.look().find((s) => s.act === "litter" && s.target === q.id) || null; can = q; } assert.ok(site, "a can with litter by it"); await c.step(5); c.to(site.spot); await c.step(1);
  assert.equal(c.prompt().needs, "needs a trash bag: order it on your phone"); assert.equal((await c.r()).ok, false); assert.equal(c.said(), "", "said once, on the prompt"); c.p.inventory.trash_bag = 1; assert.equal(c.prompt().needs, undefined); await c.r(); await hold(c); assert.ok(c.work.load); c.to(can); await c.step(1); assert.equal(c.prompt().word, "Put the bag in the litter can"); await c.r(); assert.equal(c.work.load, null); await c.step(6); assert.ok(!c.work.found.some((s) => s.target === can.id), "clean now");
});
test("the rubbish out to the kerb", async () => {
  const c = city(); const pl = await atWork(c, "rubbish"), site = c.work.found.find((s) => s.act === "rubbish"); assert.ok(site); c.to(site.spot); await c.step(1); assert.equal(c.prompt().word, "Take out the rubbish"); await c.r(); assert.ok(c.work.load); await c.play.act({ act: "shop_out" }); const f = c.work.front(pl); await c.step(12); c.to(c.work.at(f, f.kerb - 0.6, -2)); await c.step(1); assert.equal(c.prompt().word, "Leave the bag at the kerb"); await c.r(); assert.equal(c.p.clocked.tasks_total, 1); assert.match(c.said(), /rubbish is out/);
});
test("a delivery: the van at the kerb, three boxes in, and it drives off out of sight", async () => {
  const c = city(); const pl = await atWork(c, "unload"), W = c.work, van = W.van; assert.ok(van, "a van"); assert.equal(W.road(van.x, van.z), true); assert.ok(c.play.shownVehicles.some((v) => v.id === van.id)); assert.equal(c.live.snapshot(c.at.ms).vehicles.find((v) => v.id === van.id)?.model, "promaster", "drawn as a van"); const site = W.found.find((s) => s.act === "unload"), door = doorOf(c, pl), S = c.play.shopping.now;
  for (let k = 0; k < 3; k += 1) { c.play.shopping.now = null; c.to(site.spot); await c.step(5); assert.equal(c.prompt()?.word, "Bring in the delivery", `box ${k}`); await c.r(); assert.equal(site.things.length, 2 - k); assert.equal(W.load.big, true); assert.ok(Number.isFinite(workInUnreal(c.play.snapshot().work).load.face), "turned to it"); if (site.things[0]) assert.ok(Math.hypot(site.things[0].x - site.spot.x, site.things[0].z - site.spot.z) > 0.4, "beside the boxes, not on them"); c.play.shopping.now = S; c.to({ x: door.x + door.nx * 1.5, z: door.z + door.nz * 1.5 }); await c.step(12); assert.equal(c.prompt()?.word, "Set the box down"); const r = await c.r(); assert.ok(r.ok, r.error); }
  assert.equal(c.p.clocked.tasks_total, 1); assert.equal(W.left.length, 3); await c.step(3); assert.equal(W.van, null, "gone while you are inside");
});
test("boarding up: tapped in time, a board every few blows, and nothing for a wild one", async () => {
  const c = city(); await c.step(1); const pane = [...c.play.crime.glass.panes.near(c.play.at.x, c.play.at.z, 900)].find((q) => q.y - q.h / 2 - q.floor < 1.4 && q.h > 0.9 && q.h < 2.2); assert.ok(pane); c.to({ x: pane.x + pane.nx * 1.2, z: pane.z + pane.nz * 1.2 });
  for (let k = 0; k < 6 && c.play.crime.glass.of(pane.id)?.state !== "broken"; k += 1) await c.play.crime.glass.struck(pane, { item: "brick", joules: 400, u: 0, v: 0 }); assert.equal(c.play.crime.glass.of(pane.id)?.state, "broken");
  c.to({ x: pane.x + pane.nx * 1.2, z: pane.z + pane.nz * 1.2 }); await c.step(1); assert.equal(c.work.prompt()?.needs, "needs a hammer, lumber and a box of nails"); Object.assign(c.p.inventory, { hammer: 1, lumber: 1, nails: 1 }); const r = await c.work.doIt(c.work.prompt()); assert.ok(r.ok, r.error);
  let n = 0; await c.step(8); assert.equal((await c.play.act({ act: "work_beat", off: 400 })).hit, false); for (; c.work.on && n < 60; n += 1) { await c.step(8); await c.play.act({ act: "work_beat", off: 40 }); if (c.work.on?.done === 3) assert.equal(c.play.snapshot().work.boards.n, 1); }
  assert.equal(c.w.panes.get(pane.id).state, "boarded"); assert.equal(c.play.crime.glass.of(pane.id).state, "boarded"); assert.ok(!/pays you/.test(c.said()), "you broke it yourself");
});
test("put away with you: an arrest or a card ends it", async () => { const c = city(); await atWork(c, "sweep"); const s = c.work.found.find((q) => q.act === "sweep"); await c.play.act({ act: "shop_out" }); c.to(s.spot); await c.step(5); await c.r(); c.play.card("x", "X", [], [{ id: "ok", word: "OK" }]); await c.step(2); assert.equal(c.work.on, null); });
test("the end of a shift, at the till", async () => { const c = city(); await atWork(c, "sweep"); c.p.clocked.task = null; c.p.clocked.next_task = Infinity; await c.step(1); assert.equal(c.prompt().word, "End your shift"); const r = await c.r(); assert.ok(r.ok, r.error); assert.equal(c.p.clocked, null); assert.match(c.said(), /shift is over/); });

test("a talk is taken leave of when work begins, and none opens till it is done", async () => {
  const c = city(); await atWork(c, "sweep"); const site = c.work.found.find((s) => s.act === "sweep"); await c.play.act({ act: "shop_out" }); c.to(site.spot); await c.step(5);
  const B = c.play.bar, one = { id: "home:1:0", x: site.spot.x + 0.8, z: site.spot.z, yaw: 0, person: { id: "home:1:0", name: "Ana Diaz", sex: "female", age: 30, role: "clerk" } };
  if (!B.ready) for (let i = 0; i < 40 && !B.ready; i += 1) await new Promise((r) => setTimeout(r, 25)); assert.ok(B.ready, "the script is in"); const had = c.play.talks.entries.bind(c.play.talks); c.play.talks.entries = () => [...had(), one];
  assert.ok(B.start(one)); B.state.until = -1; await c.step(1); /* (the bar goes by the real clock: what they say first is taken as said) */ assert.ok(c.play.snapshot().hints.length, "words to pick"); assert.equal(B.talkingTo, one.id);
  assert.ok((await c.r()).ok); assert.ok(c.work.on); assert.equal(c.play.snapshot().hints.length, 0, "no words over the work"); await c.step(75); assert.equal(B.talkingTo, null, "over");
  if (c.work.on || c.work.load) assert.deepEqual(c.play.speakTo(one.id), { ok: false, error: "your hands are busy" });
  c.work.on = null; assert.ok(c.play.speakTo(one.id).ok, "and after it you can talk again");
});
test("you work a metre or more out from the front, and look at what you do", async () => {
  const c = city(); let n = 0; for (const pl of c.live.roster.places.values()) { if (!pl.shops?.length || !pl.door) continue; const f = c.work.front(pl); if (!f || f.kerb === null || f.kerb - f.wall < 1.4) continue; n += 1; assert.ok(f.walk - f.wall >= 0.999, `${pl.id}: ${f.walk - f.wall}`); assert.ok(f.walk < f.kerb); } assert.ok(n > 3, `${n} fronts`);
});
test("the van finds room by a busy street: cars go by beside it, and where one is parked it stands further along", async () => {
  const c = city(), pl = await inShop(c), W = c.work, f = W.front(pl), task = (n) => ({ task: { id: `t${n}` }, place: pl }), near = W.at(f, f.kerb + 1.15, 0);
  const put = (...v) => { c.play.shownVehicles = v.map((q, k) => ({ id: `v${k}`, model: "sonata", speed: 0, ...q })); }, along = (v) => Math.round((v.x - f.x) * f.ax + (v.z - f.z) * f.az) + 0;
  put(...[-12, -6, 0, 6, 12].map((s) => W.at(f, f.kerb + 4.1, s))); assert.ok(W.delivery(task(1)), "a queue in the lane beside it"); assert.equal(along(W.van), 0);
  put(near); assert.ok(W.delivery(task(2)), "a car parked by the door"); assert.ok(Math.abs(along(W.van)) >= 6, `${along(W.van)}`);
  put(...Array.from({ length: 15 }, (_, k) => W.at(f, f.kerb + 1.15, (k - 7) * 5))); assert.equal(W.delivery(task(3)), null, "no room at all");
  c.p.clocked = { floor: true }; assert.deepEqual(W.goal({ act: "unload", label: "Bring in the delivery", x: 1, z: 1 }), { task: "A delivery is on its way" }); c.p.clocked = null;
});
test("a shelf is chosen for each task given, though it has the last one's name", async () => {
  const c = city(); await atWork(c, "stock"); const id = c.p.clocked.task.id; assert.ok(c.p.clocked.task.item);
  c.at.ms += 2000; c.p.clocked.task = null; c.p.clocked.next_task = 0; await c.step(1); c.w.nextTask(c.p); assert.equal(c.p.clocked.task.id, id); c.p.clocked.task.since += 5; delete c.p.clocked.task.item; await c.step(14); assert.ok(c.p.clocked.task.item, c.said()); assert.ok(c.work.found.some((s) => s.act === "stock"));
});
test("you stand before what you sweep and pick up, not on it", async () => {
  const c = city(); await atWork(c, "sweep"); const s = c.work.found.find((q) => q.act === "sweep"), d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z); assert.ok(d(s.spot, s.to) > 0.55); assert.ok(d(s.spot, s.heapAt) > d(s.to, s.heapAt), "it is pushed away from you");
  await c.play.act({ act: "shop_out" }); c.to(s.spot); await c.step(5); await c.r(); await hold(c); const heap = c.work.found.find((q) => q.heap) || [...c.work.sites.values()].find((q) => q.heap); assert.ok(heap); for (const t of heap.things) { assert.ok(d(t, heap.spot) > 0.2, "not under your feet"); assert.ok(d(t, heap.to) < 0.2); }
});
test("of two pieces of work in reach, the nearest you have the tools for is offered", async () => {
  const c = city(); await c.step(1); const at = c.play.at, W = c.work, site = (id, act, d) => ({ id, act, target: id, spot: { x: at.x + d, z: at.z }, things: [] }); W.window = () => null;
  W.found = [site("a", "litter", 0.4), site("b", "board", 1.2)]; Object.assign(c.p.inventory, { hammer: 1, lumber: 1, nails: 1 }); assert.equal(W.prompt().site.id, "b", "no bag for the nearer one");
  c.p.inventory.trash_bag = 1; assert.equal(W.prompt().site.id, "a", "a bag: the nearer"); for (const k of ["hammer", "lumber", "nails", "trash_bag"]) delete c.p.inventory[k]; assert.equal(W.prompt().site.id, "a"); assert.equal(W.prompt().id, "work:needs");
  W.window = () => ({ id: "w", pane: { x: at.x + 1.5, z: at.z } }); Object.assign(c.p.inventory, { hammer: 1, lumber: 1, nails: 1 }); assert.equal(W.prompt().site.act, "board", "nor does a heap of litter hide a broken window");
});
test("a passer-by begins no talk while work is under way or in reach; you still can", async () => {
  const c = city(), P = c.play, B = P.bar; await c.step(2); const one = { id: "home:1:0", x: P.at.x + 1, z: P.at.z, yaw: 0, person: { id: "home:1:0", name: "Ana Diaz", sex: "female", age: 30, role: "clerk" } };
  if (!B.ready) for (let i = 0; i < 40 && !B.ready; i += 1) await new Promise((r) => setTimeout(r, 25)); const had = P.talks.entries.bind(P.talks); P.talks.entries = () => [...had(), one]; const wait = async (n) => { for (let i = 0; i < n && !B.talkingTo; i += 1) { one.x = P.at.x - Math.sin(P.at.yaw || 0); one.z = P.at.z - Math.cos(P.at.yaw || 0); await c.step(1); await new Promise((r) => setTimeout(r, 20)); } return B.talkingTo; };
  // (Only someone you have just turned or gone up to begins at all: city_talk_go_up.)
  const turnTo = () => { const yaw = (P.at.yaw || 0) + 1; c.live.player.yaw = yaw; P.at.yaw = yaw; };
  const look = c.work.look.bind(c.work), near = { id: "x", act: "board", target: "x", spot: { x: P.at.x, z: P.at.z }, things: [] }; c.work.look = () => [...look(), near]; Object.assign(c.p.inventory, { hammer: 1, lumber: 1, nails: 1 });
  await c.step(6); assert.equal(c.work.taken(), true); turnTo(); assert.equal(await wait(150), null, "left to it"); assert.ok(P.speakTo(one.id).ok); assert.equal(B.talkingTo, one.id); await c.step(3); assert.equal(B.talkingTo, one.id, "yours goes on"); B.end();
  c.work.look = look; await c.step(6); assert.equal(c.work.taken(), false);
  const two = { ...one, id: "home:2:0", person: { ...one.person, id: "home:2:0", name: "Bo Reyes" } }; P.talks.entries = () => [...had(), two]; turnTo(); const until = Date.now() + 6000; for (; Date.now() < until && !B.talkingTo;) { two.x = P.at.x - Math.sin(P.at.yaw || 0); two.z = P.at.z - Math.cos(P.at.yaw || 0); await c.step(1); await new Promise((r) => setTimeout(r, 20)); } assert.equal(B.talkingTo, two.id, "with nothing to do, they do begin");
});
test("what has not been seen in the game is not offered in it", () => { for (const act of ["water", "wash_car", "hose"]) assert.equal(ACT[act].built, false, act); });
test("the line in the corner says every task in plain words, whatever gives it one", () => {
  const c = city(), W = c.work, plain = (t) => { assert.match(t, /^[A-Z][^_]*$/); assert.equal(Object.hasOwn(ACT, t), false, t); }; c.p.job = { role: "clerk", title: "Shop assistant", place: { id: "x" } }; c.p.clocked = { task: null, floor: true, can: [] };
  for (const a of Object.values(ACT)) for (const task of [{ act: a.id, label: a.label }, { act: a.id, label: a.id }]) { c.p.clocked.task = task; const s = c.play.snapshot().work.shift; plain(s.task); plain(s.title); }
  const goal = W.goal; for (const id of [...Object.keys(ACT), "street_cleaner"]) { W.goal = () => ({ task: id, x: 0, z: 0 }); const s = c.play.snapshot().work.shift; plain(s.task); assert.equal(s.x, 0); } W.goal = goal;
});
