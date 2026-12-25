// The work button's acts and what comes of them (docs/city/work-acts.mjs, docs/177).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACT, ACTS, actsFor, boardsFor, chance, inWords, missing, taskFor } from "../docs/city/work-acts.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { loadCity } from "../server/city/http.mjs";

const { R } = loadCity(), SHOP = { id: "s1", x: 0, z: 0, name: "Shop", keys: ["shop:hardware"], shops: ["hardware"], use: "retail" };
const world = () => { const w = new CityWorld(R, { now: 1_800_000_000_000 }); w.submit("p1", "join", { name: "Sam" }); const p = w.player("p1"); p.x = 0; p.z = 0; return { w, p, go: (c, a) => w.submit("p1", c, a), later: (s) => { w.now = w.clock.after(w.now, s * 1000); } }; };
//: On a shift with ``act`` as its task.
const shift = (act, role = "clerk") => { const k = world(); k.p.job = { role, title: "Shop assistant", pay: R.money(20), place: { ...SHOP }, employer: "business:s1" }; k.w.ledger.open("business:s1", "business"); const c = k.go("clock_in", {}); assert.ok(c.ok, c.error); Object.assign(k.p.clocked, { floor: true, task: { id: "t1", act, label: ACT[act].label, x: 0, z: 0, seconds: 4, tip: [0, 0] } }); return k; };
const units = (k, act, n, target = "s1") => { let r; for (let i = 0; i < n; i += 1) { k.later(ACT[act].unit_s + 0.1); r = k.go("work", { act, do: "unit", target, place: SHOP }); assert.ok(r.ok, r.error); } return r; };

test("the table: every row has a way to be played or says why it has no button, and only real tools", () => {
  assert.equal(ACTS.length, 23); assert.deepEqual(ACTS.map((a) => a.n), [...ACTS.keys()].map((i) => i + 1));
  for (const a of ACTS) { assert.ok(a.play ? ["hold", "beat", "aim", "carry"].includes(a.play) : a.why, a.id); if (a.built) for (const any of a.needs) for (const i of any) assert.ok(R.items[i], `${a.id} needs ${i}`); }
});
test("every trade is handed acts that are built, never the same twice running where there is another", () => {
  assert.equal(R.work_tasks.by_role, undefined);
  for (const role of Object.keys(R.jobs.roles)) { const list = actsFor(role); assert.ok(list.length && list.every((a) => a.built), role); if (list.length > 1) for (let k = 0; k < 20; k += 1) assert.notEqual(taskFor(role, k / 20, null, list[0].id).act, list[0].id); }
  assert.equal(taskFor("clerk", 0.4, []), null); assert.equal(taskFor("clerk", 0.4, ["sweep"]).act, "sweep");
});
test("a shift's next task is one of its acts, at the place it is told of", () => {
  const k = shift("sweep"); k.p.clocked.task = null; k.p.clocked.can = ["unload"]; k.p.clocked.spots = { unload: { x: 4, z: 5 } }; k.p.clocked.next_task = 0; k.w.nextTask(k.p);
  assert.equal(k.p.clocked.task.act, "unload"); assert.equal(k.p.clocked.task.x, 4); assert.equal(k.p.clocked.task.label, "Bring in the delivery");
});
test("a tool: said when it is missing, lent on a shift", () => {
  const k = world(); assert.equal(missing(R, k.p, ACT.board), "a hammer, lumber and a box of nails"); k.p.inventory.hammer = 1; assert.equal(missing(R, k.p, ACT.board), "lumber and a box of nails"); assert.equal(missing(R, k.p, ACT.stock), null);
  const heap = { act: "litter", do: "begin", target: "heap:s1" }; assert.match(k.go("work", heap).error, /need a trash bag/); k.p.inventory.trash_bag = 1; assert.ok(k.go("work", heap).ok); assert.ok(!k.p.inventory.trash_bag, "the bag is used");
  const s = shift("sweep"), r = s.go("work", { act: "sweep", do: "begin", target: "s1", place: SHOP }); assert.ok(r.ok, r.error); assert.equal(r.lent, true);
});
test("sweeping on a shift: each piece takes its time, and at the end the task is done and paid by the hour", () => {
  const k = shift("sweep"), had = k.w.ledger.balance(k.p.account); k.go("work", { act: "sweep", do: "begin", target: "s1", place: SHOP });
  assert.match(k.go("work", { act: "sweep", do: "unit", target: "s1", place: SHOP }).error, /not finished/);
  const r = units(k, "sweep", 6); assert.equal(r.finished, true); assert.equal(r.task.done, 1); assert.equal(k.p.clocked.task, null); assert.equal(k.w.ledger.balance(k.p.account), had, "wages, not a fee");
  assert.equal(k.w.workDue(k.p, "sweep", "s1"), false, "swept");
  k.w.now += 11 * 60_000; k.w.payWork(k.p); assert.ok(k.w.ledger.balance(k.p.account) + k.w.purse(k.p).cash > had);
});
test("off a shift nobody asks you to sweep, and what is no task is not begun", () => { const k = world(); k.p.inventory.broom = 1; assert.match(k.go("work", { act: "sweep", do: "begin", target: "s1", place: SHOP }).error, /done already/); assert.equal(k.go("work", { act: "fish", do: "begin", target: "x" }).ok, false); });
test("the shelf: what the customers took is put back one by one, and nothing that was not gone", () => {
  const k = shift("stock"), at = { act: "stock", place: SHOP, target: "s1" }; k.w.shelfRecord(SHOP).faced = { hammer: 9 };
  const r = k.go("work", { ...at, do: "ready", item: "hammer", n: 6 }); assert.ok(r.ok, r.error); assert.equal(r.more, 6); assert.equal(k.w.onShelf(SHOP, "hammer"), 3);
  assert.equal(k.go("work", { ...at, do: "ready", item: "nails", n: 6 }).item, "hammer", "once");
  assert.equal(k.go("work", { ...at, do: "begin" }).units, 6); units(k, "stock", 4); assert.equal(k.w.onShelf(SHOP, "hammer"), 7); assert.equal(units(k, "stock", 2).finished, true); assert.equal(k.w.onShelf(SHOP, "hammer"), 9);
});
test("boards: over the whole pane, paid for unless you broke it, and it is boarded for everybody", () => {
  const pane = { id: "p1_1_1", x: 0, y: 1.4, z: 0, w: 1, h: 1.4, nx: 0, nz: 1, sill: 0.7, gap: null, floor: 0 };
  for (const by of ["p1", "somebody"]) {
    const k = world(); k.w.panes = new Map([[pane.id, { id: pane.id, pane, by, kind: "home", state: "broken", at: k.w.now, tore_j: 0, ragged: 0.3, hole: { u0: -0.2, u1: 0.2, v0: -0.2, v1: 0.2 }, hits: [], unseen: null }]]); Object.assign(k.p.inventory, { hammer: 1, lumber: 1, nails: 1 });
    const b = k.go("work", { act: "board", do: "begin", target: pane.id }); assert.ok(b.ok, b.error); assert.equal(b.units, 3 * boardsFor(1.4)); assert.ok(!k.p.inventory.lumber); assert.equal(k.p.inventory.hammer, 1);
    const r = units(k, "board", b.units, pane.id); assert.equal(r.state, "boarded"); assert.equal(k.w.panes.get(pane.id).state, "boarded"); assert.equal(r.paid, by === "p1" ? undefined : R.money(40)); assert.ok(r.emitted.some((e) => e.kind === "glass" && e.state === "boarded"));
  }
});
test("hands that are working are paid, and are not sent home for it", () => { const k = shift("sweep"); k.p.clocked.idle = 9; k.p.clocked.hands_at = k.w.now; k.later(60); assert.equal(k.w.handsBusy(k.p), true); assert.equal(k.w.idledOut(k.p), false); k.later(400); assert.equal(k.w.idledOut(k.p), true); });
test("kept with the world", () => { const k = shift("sweep"); k.go("work", { act: "sweep", do: "begin", target: "s1", place: SHOP }); units(k, "sweep", 6); const w = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(k.w.toJSON()))); assert.equal(w.worked.size, 1); assert.ok(chance("a", "b") >= 0 && chance("a", "b") < 1); });
test("an id is never what is read: an act by its label, a trade by its title", () => {
  for (const a of ACTS) { assert.equal(inWords(a.id), a.label); assert.match(a.label, /^[A-Z][^_]*$/); assert.notEqual(a.label, a.id); assert.equal(inWords(a.label), a.label); }
  for (const r of Object.values(R.jobs.roles)) assert.match(r.title, /^[A-Z][^_]*$/);
  assert.equal(inWords("street_cleaner"), "Street cleaner"); assert.equal(inWords("Take the box in"), "Take the box in"); assert.equal(inWords(null), null);
});
