// The rooms of the trades with no shelves (docs/city/trade-kit.mjs, docs/178): each trade in every size of room a street has
// is laid out, nothing in another thing or the way in, and all of it can be walked up to.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PIECES, canWalkKit, planShop, storeKit } from "../docs/city/store-kit.mjs";
import { loadCity } from "../server/city/http.mjs";
import { frameBehind, tradeOf } from "../tools/unreal/shop_rooms.mjs";
import { hash32 } from "../docs/city/people.mjs";
import { SHELL_PROGRAMS, TRADE_PIECES, planTrade, tradeProgramOf } from "../docs/city/trade-kit.mjs";

const TRADES = [["salon"], ["barber"], ["nail_salon"], ["spa"], ["laundry", "Best Wash In Town Launderette"], ["laundry", "Polk Street Cleaners"], ["bank"], ["clinic"], ["dentist"], ["law_office"], ["auto_parts", "San Francisco Honda"],
  ["auto_parts", "Marina Auto Body"], ["bike"], ["gym"], ["gym", "Yoga Tree"], ["bar"], ["hotel"], ["hotel", "Chelsea Motor Inn"], ["office"]];
const ROOMS = [[4, 6, 0], [5.5, 9, 1.4], [7, 12, -2], [7.6, 15, 0], [9, 7, 3], [9, 16, 2.5], [12, 16, 0], [20, 14, -7], [16.6, 18, 0], [3, 10, 0], [22, 5, 8]];
const ALL = TRADES.flatMap(([kind, name = ""]) => ROOMS.flatMap(([width, depth, doorX]) => [0, 1, 2].map((seed) => { const plan = planTrade({ width, depth, doorX, name }, kind, seed, PIECES); return { name: `${plan?.program || kind} ${width} x ${depth}, ${seed}`, plan }; })));
// The city's own: every one of these trades with a way in, in the room its building has for it.
const J = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url))), { R } = loadCity(), MADE = existsSync(new URL("../server/live/cache/district.json", import.meta.url)), cache = MADE ? J("server/live/cache/district.json") : { places: [] }, places = new Map((cache.places || cache.district.places).map((p) => [String(p.id), p]));
let real = 0;
for (const way of J("docs/city/area-ways.json").ways) {
  const p = places.get(String(way.osm_id)); if (!p?.front || !p.ring) continue;
  const t = tradeOf(R, way, p.area || 0), kind = t.shops[0]; if (t.kitchen || !(t.sells || t.shell) || !tradeProgramOf(kind, t.name)) continue;
  const F = frameBehind(p.ring, { cx: p.front.x, cz: p.front.z, nx: p.front.nx, nz: p.front.nz }), plan = F && planTrade({ width: F.width - 0.06, depth: F.depth - 0.03, doorX: F.doorX, name: t.name }, kind, hash32(String(way.osm_id), "store"), PIECES);
  if (plan) { real += 1; ALL.push({ name: `${way.osm_id} ${t.name} (${plan.program}, ${plan.width.toFixed(1)} x ${plan.depth.toFixed(1)})`, plan }); }
}
const solid = (plan) => plan.fixtures.filter((f) => !f.flat);

test("each has a counter wherever there is room for one, and more than that in a room of a shop's size", () => {
  assert.ok(!MADE || real > 300, `${real} in the city`);
  for (const { name, plan } of ALL) {
    assert.ok(plan, name);
    if (plan.width >= 3.5 && plan.depth >= 3.5 || !plan.shell) assert.ok(plan.fixtures.some((f) => f.role === "till"), `${name}: no counter`);
    if (plan.width >= 5.5 && plan.depth >= 7) assert.ok(solid(plan).length >= (plan.shell ? 3 : 4), `${name}: ${solid(plan).map((f) => f.piece)}`);
  }
});
test("nothing stands in another thing, through a wall or in the way in", () => {
  for (const { name, plan } of ALL) {
    const S = solid(plan);
    for (const [i, a] of S.entries()) {
      assert.ok(Math.abs(a.x) + a.w / 2 <= plan.width / 2 + 0.001 && a.z - a.d / 2 >= 0 && a.z + a.d / 2 <= plan.depth, `${name}: ${a.piece} through a wall`);
      assert.ok(Math.abs(a.x - plan.doorX) >= a.w / 2 + 0.54 || a.z - a.d / 2 >= 2.19, `${name}: ${a.piece} in the way in`);
      assert.ok(a.h <= 3.2, `${name}: ${a.piece} is ${a.h} high`);
      for (const b of S.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.021 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2 - 0.021, `${name}: ${a.piece} in ${b.piece}`);
    }
    for (const f of plan.fixtures.filter((q) => q.role === "stood")) { const u = plan.fixtures[f.on]; assert.ok(Math.abs(f.y - u.h) < 0.01 && Math.hypot(f.x - u.x, f.z - u.z) < 0.01, `${name}: ${f.piece} stands on nothing`); }
  }
});
test("every thing can be walked up to from the door", () => {
  for (const { name, plan } of ALL) {
    const STEP = 0.2, key = (i, j) => `${i},${j}`, seen = new Set(), start = [Math.round(plan.doorX / STEP), 2], todo = [start]; seen.add(key(...start));
    for (let q; (q = todo.pop());) for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const i = q[0] + di, j = q[1] + dj, k = key(i, j); if (!seen.has(k) && canWalkKit(plan, i * STEP, j * STEP, 0.25)) { seen.add(k); todo.push([i, j]); } }
    const spots = [...seen].map((k) => k.split(",").map((v) => v * STEP));
    for (const f of solid(plan).filter((q) => !q.staff)) assert.ok(Math.min(...spots.map(([x, z]) => Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2)))) < 0.7, `${name}: ${f.piece} cannot be walked up to`);
  }
});
test("a shop's name tells which it is, and an hotel and an office are seen, not gone into", () => {
  assert.deepEqual(TRADES.map(([k, n]) => tradeProgramOf(k, n)), ["salon", "barber", "nails", "spa", "laundry", "cleaners", "bank", "clinic", "dentist", "office", "showroom", "garage", "bikes", "gym", "studio", "bar", "hotel", "motel", "office"]);
  for (const { plan } of ALL) assert.equal(plan.shell, SHELL_PROGRAMS.has(plan.program));
  assert.equal(planShop({ width: 8, depth: 12 }, "books", "1").trade, undefined);
});
const kitFile = new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url);
test("each piece is the size the plans say", { skip: !existsSync(kitFile) }, async () => {
  const { THREE, modelLoader } = await import("../tools/dev/raster.mjs"), kit = storeKit(THREE, { loadModel: modelLoader() });
  await kit.need(Object.keys(TRADE_PIECES));
  for (const [n, P] of Object.entries(TRADE_PIECES)) kit.get(n).size.forEach((v, i) => assert.ok(Math.abs(v - P.size[i]) < 0.03, `${n}: ${kit.get(n).size.map((q) => q.toFixed(2))} for ${P.size}`));
});
