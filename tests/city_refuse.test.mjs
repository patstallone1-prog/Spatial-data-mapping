// refuse.mjs: every building's carts, the runs that empty them, what is in them (the world's
// record), and the street sweeping.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRules } from "../docs/city/core.mjs";
import { CityWorld } from "../docs/city/world.mjs";
import { STREAMS, SWEEP, addressOf, cartsOf, cartsOut, lastEmptied, lastRun, lineAt, localDay, passOf, passStarts, passesNear, pointOnLine, runTimes, runsOf, runsOn, stopGameMin, streamOf, streetLines, sweepAt, sweepOf, sweptAt } from "../docs/city/refuse.mjs";
import { Streets } from "../docs/city/people.mjs";

const R = loadRules(JSON.parse(readFileSync(new URL("../docs/city/rules.json", import.meta.url))));
const C = JSON.parse(readFileSync(new URL("../server/city/canon/marina.json", import.meta.url)));
const PLACES = C.places;
const MIN = 60_000, DAY = 86_400_000;

test("addresses: the house number and the street made plain", () => {
  assert.deepEqual(addressOf({ name: "2375;2377;2379;2385 Chestnut Street, San Francisco, CA" }), { num: 2375, street: "chestnut st" });
  assert.deepEqual(addressOf({ name: "3216 Fillmore St, San Francisco, CA" }), { num: 3216, street: "fillmore st" });
  assert.equal(addressOf({ name: "Safeway" }), null);
});

test("every lived-in building and business has its three carts on a run, in house-number order", () => {
  const { list, of } = runsOf(PLACES);
  const withCarts = PLACES.filter((p) => cartsOf(p).length);
  assert.ok(withCarts.length > 2000);
  for (const p of withCarts) assert.ok(of.get(p.id)?.length, `${p.name} on a run`);
  for (const r of list) {
    const nums = r.members.map((id) => addressOf(PLACES.find((p) => p.id === id))?.num ?? 0);
    assert.deepEqual(nums, [...nums].sort((a, b) => a - b), r.key);
    const T = runTimes(r);
    if (r.kind === "homes") { assert.ok(r.day >= 1 && r.day <= 5); assert.ok(T.start >= 360 && T.end < 24 * 60, `${r.key} ${T.start}-${T.end}`); }
    else assert.ok(T.start >= 270 && T.start < 420);
  }
  // A restaurant's carts are the big ones; three streams each.
  const rest = PLACES.find((p) => p.use === "restaurant");
  assert.deepEqual(cartsOf(rest).map((c) => c.stream), STREAMS);
  assert.ok(cartsOf(rest).some((c) => c.gal === 96));
  assert.ok(stopGameMin(3) > 10 && stopGameMin(3) < 40);
});

test("homes' carts are out from the evening before to the evening of their day, and emptied at their stop", () => {
  const { list } = runsOf(PLACES);
  const r = list.find((x) => x.kind === "homes" && x.members.length > 4);
  const id = r.members[2];
  // A week of game time from a Monday noon.
  let t = Date.UTC(2026, 10, 30, 20, 0);   // (Mon Nov 30 2026, 12:00 in San Francisco)
  assert.equal(localDay(t).weekday, 1);
  let outHours = 0, emptiedDays = new Set();
  for (let h = 0; h < 24 * 7; h += 1, t += 3_600_000) {
    if (cartsOut(PLACES, id, t)) outHours += 1;
    const e = lastEmptied(PLACES, id, t);
    if (e) emptiedDays.add(Math.floor(e / DAY));
    const L = localDay(t);
    if (runsOn(r, L.weekday) && L.minute > runTimes(r).stops[2] + 1 && L.minute < 20 * 60) assert.ok(t - e < DAY / 2, "emptied today after its stop");
  }
  assert.ok(outHours >= 24 && outHours <= 28, `out ${outHours} h a week`);
  // The last run's end is after its stop.
  const L = lastRun(PLACES, id, t);
  assert.ok(L && L.end > L.at);
});

test("what is thrown away is in the cart until its run has been; the kitchen's waste goes to compost", () => {
  const w = new CityWorld(R, { now: Date.UTC(2026, 10, 30, 20, 0), seed: "bins" });
  w.knowPlaces(PLACES);
  const home = PLACES.find((p) => p.use === "residential" && runsOf(PLACES).of.get(p.id)?.length);
  w.submit("ana", "join", { name: "Ana", at: { x: home.x, z: home.z, lon: home.lon, lat: home.lat } });
  const p = w.players.get("ana");
  p.home = { place: home.id };
  const sku = Object.keys(R.items).find((id) => R.items[id].kind === "food" || /food|meal|snack/.test(R.items[id].category || "")) || Object.keys(R.items)[0];
  p.inventory[sku] = 2;
  const r = w.submit("ana", "bin_throw", { bin: { place: home.id, x: home.x, z: home.z }, item: sku, qty: 1 });
  assert.equal(r.ok, true, r.error);
  assert.equal(p.inventory[sku], 1);
  const stream = r.result?.stream ?? r.stream;
  let st = w.submit("ana", "bin_state", { bin: { place: home.id, stream } });
  assert.equal((st.result ?? st).in.length, 1);
  // Someone else's cart is not yours to fill (unless it is out at the kerb).
  const other = PLACES.find((q) => q.use === "residential" && q.id !== home.id);
  const no = w.submit("ana", "bin_throw", { bin: { place: other.id, x: home.x, z: home.z }, item: sku, qty: 1 });
  assert.equal(no.ok, false);
  // A week on: the run has been, the cart is empty, the thing's record gone with the truck.
  w.now += 8 * DAY;
  st = w.submit("ana", "bin_state", { bin: { place: home.id, stream } });
  assert.equal((st.result ?? st).in.length, 0);
  assert.ok((st.result ?? st).collected > 0);
  // The truck can say it emptied a cart only while its run is on.
  const early = w.submit("ana", "bin_collected", { place: home.id });
  const L = localDay(w.now), runs = runsOf(PLACES).of.get(home.id);
  const on = runs.some(({ run }) => runsOn(run, L.weekday) && L.minute >= runTimes(run).start - 5 && L.minute <= runTimes(run).end + 30);
  assert.equal(early.ok, on);
  // A public litter bin on the street: anyone's, landfill, emptied every morning.
  p.inventory[sku] = 1;
  const can = { can: `${Math.round(p.x)},${Math.round(p.z)}`, x: p.x + 0.5, z: p.z };
  const c1 = w.submit("ana", "bin_throw", { bin: can, item: sku, qty: 1 });
  assert.equal(c1.ok, true, c1.error);
  assert.equal((c1.result ?? c1).stream, "landfill");
  assert.equal((w.submit("ana", "bin_state", { bin: can }).result ?? {}).in?.length ?? w.submit("ana", "bin_state", { bin: can }).in.length, 1);
  w.now += DAY;
  const cs = w.submit("ana", "bin_state", { bin: can });
  assert.equal((cs.result ?? cs).in.length, 0, "emptied in the morning");
  // Saved and loaded, the bins are kept.
  const again = CityWorld.fromJSON(R, JSON.parse(JSON.stringify(w.toJSON())));
  assert.ok(again.bins.size >= 1);
});

test("what goes in which cart", () => {
  assert.equal(streamOf({ items: { x: { kind: "food" } } }, "x"), "compost");
  assert.equal(streamOf({ items: { y: { material_of: "glass" } } }, "y"), "recycling");
  assert.equal(streamOf({ items: { z: { material_of: "plastic" } } }, "z"), "landfill");
});

test("street sweeping: each side once or twice a month, two hours, on its weekday", () => {
  const keys = ["chestnut st|23|a", "chestnut st|23|b", "lombard st|20|a", "fillmore st|32|b"];
  for (const k of keys) {
    const S = sweepOf(k);
    assert.ok(S.weekday >= 1 && S.weekday <= 5 && S.to - S.from === 120 && S.weeks.length >= 1);
    // Over two months: swept in its window on the weeks it is, and "last swept" never ahead of now.
    let t = Date.UTC(2026, 10, 1, 8), windows = 0;
    for (let h = 0; h < 24 * 61; h += 1, t += 3_600_000) {
      const s = sweepAt(k, t);
      if (s.now) windows += 1;
      assert.ok(s.last <= t);
    }
    assert.ok(windows >= 2 * S.weeks.length && windows <= 2 * 2 * S.weeks.length + 2, `${k}: ${windows} hours swept`);
  }
});

test("the sweepers' streets: a street's line through its junctions, a stretch of a side swept on its day, the brush reaching each point in turn", () => {
  // A grid of named streets 110 m apart: "Ave n" north-south, "St n" east-west (St 2 one way, west).
  const ways = [], N = 8, STEP = 110, along = Array.from({ length: N + 1 }, (_, j) => j * STEP);
  for (let i = 0; i <= N; i += 1) {
    ways.push({ kind: "street", name: `Ave ${i}`, pts: along.map((v) => [i * STEP, v]), lanes: 2, oneway: 0, road_m: 12 });
    ways.push({ kind: "street", name: `St ${i}`, pts: along.map((v) => [v, i * STEP]), lanes: 2, oneway: i === 2 ? -1 : 0, road_m: 12 });
  }
  const S = new Streets(ways), { lines } = streetLines(S);
  // One line a street, the whole way across, run west to east / south to north.
  assert.equal(lines.length, 2 * (N + 1));
  const st3 = lines.find((l) => l.name === "St 3"), ave4 = lines.find((l) => l.name === "Ave 4"), st2 = lines.find((l) => l.name === "St 2");
  assert.ok(Math.abs(st3.len - N * STEP) < 1 && st3.pts[0].x < st3.pts[st3.pts.length - 1].x);
  assert.ok(ave4.pts[0].z > ave4.pts[ave4.pts.length - 1].z, "north is -z");
  assert.equal(st2.oneway, -1);
  // A point beside St 3 is on its line, on the side it is.
  const w = lineAt(S, 300, 3 * STEP + 5);
  assert.equal(w.line, st3); assert.ok(Math.abs(w.u - 300) < 1e-6); assert.equal(w.side, 1);
  assert.equal(lineAt(S, 300, 3 * STEP - 5).side, -1);
  // The pass: the kerb on the sweeper's right on a two-way street; a one-way street's way on both.
  const a = passOf(st3, 300, 1), b = passOf(st3, 300, -1);
  assert.equal(a.dir, 1); assert.equal(b.dir, -1);
  assert.equal(passOf(st2, 300, 1).dir, -1); assert.equal(passOf(st2, 300, -1).dir, -1);
  assert.notEqual(a.key, b.key);
  assert.ok(a.at >= a.S.from && a.at + a.dur <= a.S.to + 1, `${a.at} ${a.dur} in ${a.S.from}-${a.S.to}`);
  // Over two months: swept on its days, in its window, the brush passing each point in order.
  let t = Date.UTC(2026, 10, 2, 8), sweeps = 0, prev = 0;
  for (let h = 0; h < 24 * 61 * 4; h += 1, t += 900_000) {
    const s = sweptAt(S, 300, 3 * STEP + 5, t);
    assert.ok(s.last <= t);
    if (s.last !== prev && s.last) { sweeps += 1; prev = s.last; }
  }
  assert.ok(sweeps >= 2 && sweeps <= 10, `${sweeps} sweeps`);
  // While its pass is on: the points it has gone by swept just now, those ahead not yet; and the
  // pass is found near them, its sweeper where the brush is.
  const t0 = passStarts(a, Date.UTC(2027, 0, 30))[0];
  const mid = t0 + (a.dur / 2) * 60_000;
  const on = passesNear(S, 300, 3 * STEP, 400, mid).find((p) => p.key === a.key);
  assert.ok(on, "the pass is on");
  const at = pointOnLine(st3, on.u);
  // (Points in the middle of a block behind it and ahead of it: clear of the cross streets' gutters.)
  const mids = Array.from({ length: N }, (_, k) => k * STEP + STEP / 2);
  const bx = mids.filter((x) => (x - at.x) * on.dir < -3).sort((p, q) => Math.abs(p - at.x) - Math.abs(q - at.x))[0];
  const ax = mids.filter((x) => (x - at.x) * on.dir > 3).sort((p, q) => Math.abs(p - at.x) - Math.abs(q - at.x))[0];
  const behind = sweptAt(S, bx, at.z + 5, mid), ahead = sweptAt(S, ax, at.z + 5, mid);
  assert.ok(mid - behind.last < 30 * 60_000, "just swept behind it");
  assert.ok(mid - ahead.last > 86_400_000, "not yet ahead of it");
  assert.ok(Math.abs(on.u - at.x) < 1e-6 && SWEEP.mps > 1);
});
