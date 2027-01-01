// A shift on the line, one press at a time (docs/city/kitchen-line.mjs), on the city's own rules: every dish of every kind of place can
// be made with it and scores full; one burnt, one built wrong, one left to wait, and what becomes of what was made for somebody who left.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadRules } from "../docs/city/core.mjs";
import { KitchenLine, namesOf, nextProc, partsOf, plateParts, stageOf } from "../docs/city/kitchen-line.mjs";
import { recipeOf, serviceWindow, targetOf } from "../docs/city/kitchen.mjs";
import { CityWorld } from "../docs/city/world.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url)))), NOON = Date.UTC(2026, 10, 11, 20, 0);
const KINDS = Object.keys(R.kitchen.kitchens);
async function shift(kind = "american", dishes = null) {
  const at = { ms: NOON }, place = { id: `k-${kind}`, x: 0, z: 0, name: "2100 Chestnut St", keys: [`shop:${kind}`], area: 140, lon: -122.4368, lat: 37.8003, county: "county:san-francisco" }, me = { x: 0, z: 0 };
  const w = new CityWorld(R, { now: NOON, seed: "line" }); w.authoritativeJobs = true; const real0 = w.clock.real(w.now); w.submit("me", "join", { name: "Sam Lee", at: me });
  const tick = () => { w.now = w.clock.after(w.clock.game(real0), at.ms - NOON); };
  const send = async (c, a) => { tick(); return w.submit("me", c, { ...a, at: me }); };
  const role = w.gameAt(place).role; assert.ok((await send("start_work", { place, role })).ok);
  const line = new KitchenLine({ R, place, send, now: () => real0 + at.ms - NOON, real: (ms) => w.clock.real(ms) }); const sent = [];
  const order = (ids, more = {}) => { const K = w.kitchens.get(place.id), lines = ids.map((d) => (typeof d === "string" ? { dish: d, mods: [] } : d)), win = serviceWindow(R, kind, lines, K.menu, "Takeout"), L = K.lines.me; for (const l of lines) for (const c of targetOf(R, l, K.menu).build) K.pantry[c.ing] = Math.max(K.pantry[c.ing] || 0, 50); const t = { id: `t:${K.seq += 1}`, at: w.now, who: "Ann Poe", generosity: 1, lines, ...win, ...more }; t.due = w.clock.after(w.now, t.real_s * 1000); for (const o of L.tickets) (line.gone ||= new Set()).add(o.id); L.tickets = [t]; L.next_at = w.now + 1e12; sent.push(t); return t; };
  assert.ok((await line.open()).ok); const wait = async (s) => { at.ms += s * 1000; tick(); };
  const cook = async (t, { skip = [], late = {} } = {}) => { const S = line.stepsOf(t); for (const s of S) { if (skip.includes(s.n)) continue; for (let i = 0; i < 900; i += 1) { const now = line.step(t, s); if (now.state === "plate") break; if (now.state === "cooking") { await wait(0.25); continue; } if (now.state === "done" && late[s.n]) { while (line.ratio(line.partOf(t.id, s.n)) < late[s.n]) await wait(0.5); } const r = await line.press(s.n, t.id); assert.ok(r.ok, `${s.n} ${namesOf(s.def)}: ${r.error}`); await wait(0.15); } } };
  const put = async (ids, more) => { const t = order(ids, more); await line.refresh(); line.choose(t.id); return line.ticket(t.id); };
  return { at, w, line, put, wait, cook, place, p: w.player("me"), k: () => w.kitchens.get(place.id), cash: () => w.purse(w.player("me")).cash, send };
}

test("every dish of every kind of place is a handful of things to do, each at a station that is there, and nothing is lost", () => {
  for (const kind of KINDS) for (const d of R.stores.kinds[kind].items) {
    const target = targetOf(R, { dish: d }), parts = partsOf(R, target); assert.ok(parts.length >= 1 && parts.length <= 8, `${d}: ${parts.length}`);
    assert.equal(parts.flatMap((q) => q.comps).length, target.build.length, d); for (const q of parts) assert.ok(namesOf(q).length && namesOf(q).length < 48, namesOf(q));
  }
  const burger = partsOf(R, targetOf(R, { dish: "burger_fries" })); assert.deepEqual(burger.map(namesOf), ["Burger bun", "Beef patty", "Cheese", "Lettuce, tomato", "Pickles, ketchup", "Potato"].map((n, i) => (i < burger.length ? namesOf(burger[i]) : n)));
  assert.ok(burger.at(-1).comps.some((c) => c.ing === "salt"), "the salt goes on the fries"); assert.equal(stageOf(R, 1), "done"); assert.equal(stageOf(R, 1.5), "burning"); assert.equal(stageOf(R, 2), "burnt");
});
test("made as the steps say, every one of them scores nearly full in every kind of kitchen", async () => {
  for (const kind of KINDS) { const c = await shift(kind); for (const d of R.stores.kinds[kind].items) { const t = await c.put([d]); await c.cook(t); const T = c.line.told(); assert.ok(T.order.all, `${d} ${JSON.stringify(T.order.steps)} ${c.line.said?.text}`); const r = await c.line.serve(); assert.ok(r.ok, `${kind} ${d}: ${r.error}`); assert.ok(r.score >= 88, `${kind} ${d}: ${r.score} ${c.line.results[0].notes.join("; ")}`); assert.ok(r.tip > 0); } assert.equal(c.line.parts.length, 0); assert.equal(c.p.kitchen, undefined); }
});
test("burnt, out of order, and with something missing: each costs its points and says so", async () => {
  const c = await shift(), score = async (ids, o, after = null) => { const t = await c.put(ids); await c.cook(t, o); if (after) await after(t); const r = await c.line.serve(); assert.ok(r.ok, r.error); return { ...r, notes: c.line.results[0].notes.join("; ") }; };
  const right = await score(["burger_fries"]), burnt = await score(["burger_fries"], { late: { 2: 1.9 } }); assert.ok(burnt.score <= 55, `${burnt.score} ${right.score}`); assert.match(burnt.notes, /burnt/); assert.ok(burnt.tip < right.tip);
  const less = await score(["burger_fries"], { skip: [2] }); assert.match(less.notes, /Missing beef patty/); assert.ok(less.score <= 50, `${less.score}`);
  const turned = await score(["burger_fries"], { skip: [1] }, async (t) => { await c.cook(t); }); assert.match(turned.notes, /wrong order/); assert.ok(turned.score < right.score);
});
test("an ask is left out of what is to be done, and told", async () => {
  const c = await shift(), t = await c.put([{ dish: "burger_fries", mods: [{ no: "tomato" }] }]); const T = c.line.told(); assert.deepEqual(T.tickets[0].dishes[0].asks, ["No tomato"]); assert.ok(!T.order.steps.some((s) => /tomato/i.test(s.name))); await c.cook(t); assert.ok((await c.line.serve()).score >= 88);
});
test("somebody who waited too long is gone; what was made is there for the next who wants it, or goes in the bin", async () => {
  const c = await shift(), t = await c.put(["burger_fries"]); await c.cook(t, { skip: [3, 4, 5, 6] }); await c.wait(t.real_s + 1); await c.line.refresh(); assert.equal(c.line.ticket(t.id), null); assert.equal(c.line.walked, 1); assert.match(c.line.said.text, /gave up waiting/);
  assert.equal(c.line.parts.filter((q) => !q.for).length, 2); const u = await c.put(["burger_fries"]); assert.equal(c.line.step(u, c.line.stepsOf(u)[1]).state, "ready", "the patty is there already"); await c.cook(u); assert.ok((await c.line.serve()).score >= 88); assert.equal(c.line.parts.length, 0);
  const v = await c.put(["wings"]); await c.line.press(1); await c.wait(v.real_s + 30); await c.line.refresh(); await c.line.tidy(); assert.equal(c.line.parts.length, 0, "nothing burns there for ever"); assert.ok(c.k().staff.me.waste > 0);
});
test("made again after the bin, and a full station says so", async () => {
  const c = await shift(), t = await c.put(["burger_fries"]); await c.cook(t, { late: { 2: 1.9 }, skip: [3, 4, 5, 6] }); const had = c.k().staff.me?.waste || 0; assert.ok((await c.line.bin(2)).ok); assert.ok(c.k().staff.me.waste > had); assert.equal(c.line.step(t, c.line.stepsOf(t)[1]).state, "todo");
  const j = await shift("japanese"), u = await j.put(["sushi_set"]); const chop = j.line.stepsOf(u).find((s) => s.def.chain[0] === "chop"); await j.line.press(chop.n); j.w.kitchens.get(j.place.id).lines.me.tickets.push({ ...u, id: "t:other" }); await j.line.refresh(); const r = await j.line.press(chop.n, "t:other"); assert.equal(r.ok, false); assert.match(r.error, /cutting board is full/);
});
test("nobody is paid twice for a plate, and the books get each once", async () => {
  const c = await shift(), t = await c.put(["fries"]); await c.cook(t); const had = c.cash(), both = await Promise.all([c.line.serve(), c.line.serve(t.id)]); assert.equal(both.filter((r) => r.ok).length, 1); assert.equal(c.cash() - had, both.find((r) => r.ok).tip); assert.equal(c.k().staff.me.served, 1);
});
test("what the page's kitchen shares: the next process a station does, and a plate as it is scored", () => {
  const t = targetOf(R, { dish: "burger_fries" }); assert.equal(nextProc([t], [{ ing: "potato", chain: ["chop"] }], { does: ["fry"] }), "fry"); assert.equal(nextProc([t], [{ ing: "potato", chain: [] }], { does: ["fry"] }), null);
  const it = { ing: "cheese", qty: 1, chain: [], q: 1, ratios: [] }; assert.deepEqual(plateParts([it, { ...it }]).map((q) => [q.ing, q.qty, q.p]), [["cheese", 2, "-"]]); assert.ok(recipeOf(R, "burger_fries"));
});
