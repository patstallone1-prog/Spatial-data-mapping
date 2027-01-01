// The one menu at every counter (server/live/shop-menu.mjs), in the real city with its own economy: everything sold there, one or more
// of each, paid once, with what is in your bag; then it is gone till you come back.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { loadDistrict } from "../server/live/district.mjs";
import { HOMES_WITH_VALUABLES, shutHomes } from "../server/live/home.mjs";
import { LiveEconomy } from "../server/live/economy.mjs";
import { LivePlay } from "../server/live/play.mjs";
import { asksInUnreal } from "../server/live/serve.mjs";
import { HomePlans, homeSeats, slim } from "../server/live/seats.mjs";
import { LiveCity } from "../server/live/sim.mjs";

const { R, canon } = loadCity(), DIR = mkdtempSync(join(tmpdir(), "kerbside-asks-")), T0 = Date.UTC(2026, 11, 17, 21, 0);
//: A dining room of the exported map: its door, and where its lamps were put (tests/live_shop.test.mjs).
const DINER = { id: "272610346", door: { x: -1485.4, y: 7, z: -326.1, nx: 0.1553, nz: 0.98787, lamps: [{ x: -1485.56, z: -321.84 }, { x: -1484.27, z: -313.58 }] } };
async function city() {
  const at = { ms: T0 }, economy = new LiveEconomy({ R, canon, state: null, now: () => at.ms }), rec = {};
  const live = new LiveCity({ R, district: loadDistrict({ R, canon, cachePath: join(DIR, "d.json"), area: [37.7990, -122.4392, 37.8026, -122.4334] }), now: () => at.ms, transit: false });
  const play = (live.play = new LivePlay({ R, live, now: () => at.ms, random: () => 0.4, self: () => rec.player, world: () => rec.world, home: () => ({ x: 0, z: 0, yaw: 0, building: "1" }),
    send: async (command, args) => { at.ms += 1500; economy.setPosition(play.at.x, play.at.z); const out = await economy.command(command, args), r = out.result || {}; return { ...r, ok: Boolean(out.ok) && r.ok !== false, error: r.error || out.error }; } }));
  play.fresh = async () => { const r = await economy.read(); rec.player = r.player; rec.world = r.world; };
  play.asks.homes = new HomePlans({ dir: null, store: "http://localhost/", get: async () => ({ ok: false }) });
  const step = async (n = 1) => { for (let i = 0; i < n; i += 1) { live.step(at.ms); at.ms += 100; await null; } };
  const to = (x, z, y = 7) => { Object.assign(play.at, { x, z, y }); Object.assign(live.player, { x, z, speed: 0, y: y + 0.9 }); economy.setPosition(x, z); };
  const notes = [], notify = play.notify.bind(play); play.notify = (t) => { notes.push(t); return notify(t); };
  to(DINER.door.x - 6, DINER.door.z - 6); await economy.ensureJoined(); await play.fresh(); await play.bar.loading; await step(2);
  return { economy, at, live, play, step, to, notes, rec, asked: () => play.choices.snapshot(),
    //: Every answer there is, through "Something else" to the last of them.
    every: async () => { const all = []; for (let i = 0; i < 5; i += 1) { const o = play.choices.snapshot()?.options || []; assert.ok(o.length <= 3, o.map((q) => q.word).join()); all.push(...o.filter((q) => q.id !== "other")); if (!o.some((q) => q.id === "other")) break; await play.act({ act: "choose", id: "other" }); } return all; }, words: () => play.choices.snapshot()?.options.map((o) => o.word) };
}


const GNC = { id: "272647187", door: { x: -1710.449, y: 6.696, z: -310.189, nx: -0.152, nz: -0.988 } };
async function atDiner() {
  const c = await city(), D = DINER.door, P = c.play; c.to(D.x + D.nx, D.z + D.nz); await P.act({ act: "shop_in", ...DINER });
  const k = P.shopping.counters.get(DINER.id); c.to(k.x - D.nx * 1.4, k.z - D.nz * 1.4); await c.step(60); return { c, P, k, D };
}
const money = async (c) => { const w = await c.economy.wallet(); return w.balance + (w.cash || 0); };

test("a restaurant: everything on one list with its price, several of them, paid once, and it is over", async () => {
  const { c, P, k, D } = await atDiner(); assert.equal(c.asked(), null, "no question"); assert.ok(P.snapshot().menu?.n, c.notes.join("; "));
  const L = await P.act({ act: "menu_list" }); assert.ok(L.ok); assert.ok(L.items.length > 5); assert.ok(["fine", "board"].includes(L.look), L.look); assert.ok(L.sections.length >= 2, `${L.sections}`); assert.equal(L.items.length, P.asks.sold(P.asks.here().place).length, "all of it");
  for (const q of L.items) { assert.match(q.price, /\d/); assert.ok(L.sections[q.s], q.name); } assert.equal(L.sum.count, 0); assert.ok(L.sum.off, "nothing to pay yet");
  assert.ok(!(await P.act({ act: "menu_pay" })).ok);
  const two = L.items.filter((q) => !q.off && R.items[q.id].use).slice(0, 2); let r = await P.act({ act: "menu_set", id: two[0].id, n: 2 }); assert.equal(r.sum.count, 2); const one = r.sum.total;
  r = await P.act({ act: "menu_set", id: two[1].id, n: 1 }); assert.equal(r.sum.count, 3); r = await P.act({ act: "menu_set", id: two[1].id, n: 0 }); assert.equal(r.sum.total, one, "taken off again");
  await P.act({ act: "menu_set", id: two[1].id, n: 1 }); const had = await money(c), paid = await P.act({ act: "menu_pay" }); assert.ok(paid.ok, paid.error); assert.ok(await money(c) < had);
  assert.equal(c.rec.player.inventory[two[0].id], 2); assert.equal(c.rec.player.inventory[two[1].id], 1); assert.equal(P.snapshot().menu, null, "put away");
  P.choices.close(); await c.step(60); assert.equal(P.snapshot().menu, null, "does not come back by itself");
  // What is eaten there comes after a moment, with the key that eats it, and nothing is asked (play-eat.mjs).
  assert.equal(c.asked(), null, "nothing is asked"); assert.ok(c.notes.some((n) => /ready\. R to (eat|drink) it/.test(JSON.stringify(n))), JSON.stringify(c.notes)); const line = P.crime.robbery.prompt(); assert.match(line.id, /^eat:/); const item = line.id.slice(4), n = c.rec.player.inventory[item];
  assert.ok((await P.act({ act: "r" })).ok); assert.equal(c.rec.player.inventory[item], n, "not before it is at the mouth"); assert.ok(!/^work:/.test(P.crime.robbery.prompt()?.id || ""), "no job asked for with a full mouth"); await c.step(40); await new Promise((r) => setTimeout(r, 50)); assert.equal(c.rec.player.inventory[item] || 0, n - 1, "eaten");
  assert.ok(P.asks.snapshot().uses.some((u) => u.id === "clerk")); await P.act({ act: "use", id: "clerk" }); const again = await P.act({ act: "menu_list" }); assert.ok(again.ok); assert.ok(again.items.every((q) => q.n === 0), "afresh"); assert.equal(again.sum.count, 0);
  c.to(k.x - D.nx * 6, k.z - D.nz * 6); await c.step(3); assert.equal(P.snapshot().menu, null, "walked off"); assert.ok(!(await P.act({ act: "menu_pay" })).ok);
});
test("a shop: what is in your bag stands in it, one goes back, the rest is paid with what you add", async () => {
  const c = await city(), P = c.play, D = GNC.door; c.at.ms += 120_000; c.to(D.x + D.nx, D.z + D.nz, D.y); { const r = await P.act({ act: "shop_in", ...GNC }); assert.ok(r.ok, r.error); }
  const all = P.shopping.told().goods.map((g, i) => ({ ...g, i })).filter((g) => R.items[g.sku].price < 5000), a = all[0], b = all.find((g) => g.sku !== a.sku); for (const g of [a, b]) assert.ok((await P.act({ act: "shop_take", good: g.i })).ok); assert.equal(P.snapshot().menu, null, "not till you are at the till");
  const t = P.shopping.behindTill(); c.at.ms += 20_000; c.to(t.x + Math.sin(t.yaw) * -1.6, t.z + Math.cos(t.yaw) * -1.6, D.y); await c.step(60);
  let L = await P.act({ act: "menu_list" }); assert.ok(L.ok, c.notes.join("; ")); assert.deepEqual(L.bag.map((q) => q.id).sort(), [a.sku, b.sku].sort()); assert.equal(L.sum.count, 2); assert.ok(L.items.some((q) => q.id === a.sku), "what stands on the shelves is on the list too");
  assert.equal(P.shopping.snapshot().shop.checkout, null, "no second question about the same bag");
  L = await P.act({ act: "menu_back", id: a.sku }); assert.ok(L.ok); assert.deepEqual(L.bag.map((q) => q.id), [b.sku]);
  const add = L.items.find((q) => !q.off && q.id !== b.sku && q.id !== a.sku); await P.act({ act: "menu_set", id: add.id, n: 2 }); const r = await P.act({ act: "menu_pay" }); assert.ok(r.ok, r.error);
  assert.equal(c.rec.player.inventory[add.id], 2); assert.equal(c.rec.player.inventory[b.sku], 1); assert.equal(P.asks.snapshot().basket.n, 0); assert.equal(P.snapshot().menu, null);
});
test("not enough money: it says so and nothing is paid; with a weapon out there is no menu", async () => {
  const { c, P } = await atDiner(), L = await P.act({ act: "menu_list" }); for (const q of L.items.filter((o) => !o.off)) await P.act({ act: "menu_set", id: q.id, n: 20 });
  { const r = await P.act({ act: "menu_pay" }); assert.equal(r.ok, false); assert.match(r.error, /^Too heavy/); } await P.act({ act: "menu_clear" }); const one = L.items.find((q) => !q.off); c.rec.world.purse = () => ({ cash: 1, card: 0, plan: 0 }); await P.act({ act: "menu_set", id: one.id, n: 1 });
  const had = await money(c), r = await P.act({ act: "menu_pay" }); assert.equal(r.ok, false); assert.match(r.error, /^Not enough money/); assert.equal(await money(c), had); assert.ok(P.snapshot().menu, "still up");
  assert.equal((await P.act({ act: "menu_clear" })).sum.count, 0); P.crime.robbery.armed = () => true; await c.step(1); assert.equal(P.snapshot().menu, null);
});
test("every kind of shop that sells anything has a list, a name for each thing and a heading", async () => {
  const c = await city(), P = c.play, seen = new Set(); let n = 0;
  for (const place of c.live.roster.places.values()) for (const s of place.shops || []) if (!seen.has(s)) { seen.add(s); const items = P.menus.wares(place); if (!items.length) continue; n += 1; for (const q of items) { assert.ok(q.name && q.section && Number.isFinite(q.price) && q.most >= 0, `${s}: ${JSON.stringify(q)}`); } }
  assert.ok(n > 12, `${n} kinds`);
});
test("a job at the counter: they get back to you on your phone, then the door asks customer or employee", async () => {
  const { c, P, D } = await atDiner(), L = await P.act({ act: "menu_list" }); assert.ok(L.more.some((o) => o.id === "job" && o.word === "Ask for a job"), JSON.stringify(L.more));
  await P.act({ act: "menu_do", id: "job" }); assert.ok(c.notes.some((t) => /We'll get back to you/.test(t)), c.notes.join("; ")); assert.equal(P.snapshot().menu, null); assert.ok(!c.rec.player.job); assert.deepEqual(P.snapshot().work.at, []);
  c.at.ms += 61_000; await c.economy.command("status", {}); await P.fresh(); await c.step(20); const said = c.rec.world.inbox(c.rec.player.id).tabs.npc.flatMap((t) => t.msgs.map((m) => m.text)).join(" "); assert.match(said, /You can come in as an employee any time to work\. You will be paid .+ an hour plus tips\./);
  assert.match(P.snapshot().mail?.text || "", /you have the job/, "seen on the screen"); assert.deepEqual(P.snapshot().work.at, [DINER.id]);
  c.to(D.x - D.nx, D.z - D.nz); const door = { act: "ask_door", id: "door:1", building: DINER.id, kind: "shop", state: "opens", x: D.x, z: D.z }; P.choices.close();
  await P.act(door); assert.deepEqual(c.words(), ["Customer", "Employee"]); await P.act({ act: "choose", id: "customer" }); assert.equal(P.crime.open.id, "door:1"); assert.ok(!c.rec.player.clocked);
  await P.act(door); await P.act({ act: "choose", id: "employee" }); assert.ok(c.rec.player.clocked, c.notes.join("; ")); assert.ok(P.snapshot().kitchen?.tickets.length, "its kitchen, with a first order"); assert.equal(String(c.rec.player.job.place.id), DINER.id); assert.equal(P.crime.open.n, 2); assert.deepEqual(P.snapshot().work.at, []);
  await P.act(door); assert.equal(c.asked(), null, "at work: it just opens"); assert.equal(P.crime.open.n, 3);
});
