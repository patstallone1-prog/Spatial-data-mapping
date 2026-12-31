// Every shop of the Marina as the Unreal city furnishes it (docs/city/store-kit.mjs, docs/175): nothing
// stands in another thing or in the air, every way through is wide enough, and one can walk to all of it.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { placeOf } from "../docs/city/clothes.mjs";
import { auditStock, itemSize } from "../docs/city/shelf-stock.mjs";
import { KIT_AISLE_M, PIECES, canWalkKit, kitProgramOf, planKitStore, storeKit } from "../docs/city/store-kit.mjs";
import { frameBehind, tradeOf } from "../tools/unreal/shop_rooms.mjs";
import { hash32 } from "../docs/city/people.mjs";
import { ShopRoom, modelled } from "../server/live/shop-room.mjs";

const J = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url))), { R } = loadCity(), O = J("docs/city/objects.json");
const BOX = [37.7983, -122.4478, 37.8082, -122.431], MADE = existsSync(new URL("../server/live/cache/district.json", import.meta.url)), cache = MADE ? J("server/live/cache/district.json") : { places: [] }, places = new Map((cache.places || cache.district.places).map((p) => [String(p.id), p]));
const SHOPS = J("docs/city/area-ways.json").ways.flatMap((way) => {
  const p = places.get(String(way.osm_id)), [lon, lat] = way.centroid || [];
  if (way.kind !== "building" || !p?.front || !p.ring || lat < BOX[0] || lon < BOX[1] || lat > BOX[2] || lon > BOX[3]) return [];
  const t = tradeOf(R, way, p.area || 0), F = t.sells && !t.kitchen && frameBehind(p.ring, { cx: p.front.x, cz: p.front.z, nx: p.front.nx, nz: p.front.nz });
  const plan = F && planKitStore({ width: F.width - 0.06, depth: F.depth - 0.03, doorX: F.doorX }, t.shops[0] || "shop", hash32(String(way.osm_id), "store"));
  return plan ? [{ name: `${t.name} (${plan.program}, ${plan.width.toFixed(1)} x ${plan.depth.toFixed(1)})`, id: String(way.osm_id), kind: t.shops[0] || "shop", plan }] : [];
});
//: Rooms of every trade in the sizes and with the doors a town has, besides the Marina's own.
const TRIAL = Object.keys(R.stores.kinds).filter((k) => kitProgramOf(k) && R.stores.kinds[k].at.includes(`shop:${k}`)).flatMap((kind) => [[4, 6, 0], [5.5, 9, 1.4], [7, 12, -2], [9, 7, 3], [12, 16, 0], [20, 14, -7], [3, 10, 0], [22, 5, 8]].map(([width, depth, doorX], i) => ({ name: `${kind} ${width} x ${depth}`, id: `${kind}${i}`, kind, plan: planKitStore({ width, depth, doorX }, kind, hash32(`${kind}${i}`, "store")) }))).filter((s) => s.plan);
const ALL = [...SHOPS, ...TRIAL], solid = (plan) => plan.fixtures.filter((f) => !f.flat);

test("the Marina's shops of these trades all have a layout, a counter and something on their walls", () => {
  // (54 since the businesses of other houses, offices and mailboxes went out: docs/207.)
  assert.ok(!MADE || SHOPS.length > 50, `${SHOPS.length} shops`);
  for (const { name, plan } of SHOPS) {
    assert.ok(plan.fixtures.some((f) => f.role === "till"), `${name}: no counter`);
    assert.ok(solid(plan).length >= 4, `${name}: ${solid(plan).length} things`);
  }
});
test("nothing stands in another thing, outside the room or in the way in", () => {
  for (const { name, plan } of ALL) {
    const S = solid(plan);
    for (const [i, a] of S.entries()) {
      assert.ok(Math.abs(a.x) + a.w / 2 <= plan.width / 2 && a.z - a.d / 2 >= 0 && a.z + a.d / 2 <= plan.depth, `${name}: ${a.piece} through a wall`);
      assert.ok(Math.abs(a.x - plan.doorX) >= a.w / 2 + 0.54 || a.z - a.d / 2 >= 2.19, `${name}: ${a.piece} in the way in`);
      for (const b of S.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.021 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2 - 0.021, `${name}: ${a.piece} in ${b.piece}`);
    }
  }
});
test("what is stood on something stands on it: its height, wholly over it, none in another", () => {
  for (const { name, plan } of ALL) {
    const by = new Map();
    for (const f of plan.fixtures.filter((q) => q.role === "stood")) {
      const u = plan.fixtures[f.on], c = Math.cos(u.yaw), s = Math.sin(u.yaw), dx = f.x - u.x, dz = f.z - u.z, a = dx * c - dz * s, b = dx * s + dz * c, [w, h, d] = PIECES[f.piece].size;
      assert.ok(Number.isFinite(f.y) && f.y > 0.05, `${name}: ${f.piece} at ${f.y}`);
      if (u.top) assert.ok(Math.abs(f.y - u.top) < 0.01 || f.piece === "carton" && Math.abs(f.y - u.top - h) < 0.01, `${name}: ${f.piece} at ${f.y} on ${u.piece} ${u.top}`);
      assert.ok(Math.abs(a) + w / 2 <= u.len / 2 + 0.01 && Math.abs(b) + d / 2 <= u.deep / 2 + 0.03, `${name}: ${f.piece} over the edge of ${u.piece}: ${(Math.abs(a) + w / 2 - u.len / 2).toFixed(2)}, ${(Math.abs(b) + d / 2 - u.deep / 2).toFixed(2)}`);
      for (const q of by.get(f.on) || []) assert.ok(q.y >= f.y + h - 0.01 || f.y >= q.y + q.h - 0.01 || Math.hypot(q.x - f.x, 0) + Math.hypot(q.z - f.z, 0) >= Math.min(w, d) - 0.01, `${name}: two ${f.piece} in one place`);
      (by.get(f.on) || by.set(f.on, []).get(f.on)).push({ ...f, h });
    }
  }
});
test("the aisles are 1.2 m, and every thing can be walked up to from the door", () => {
  for (const { name, plan } of ALL) {
    const S = solid(plan);
    if (plan.program !== "showroom") for (const a of S.filter((f) => f.island)) for (const b of S) {
      if (a === b || Math.abs(a.z - b.z) >= (a.d + b.d) / 2 - 0.05) continue;
      const gap = Math.abs(a.x - b.x) - (a.w + b.w) / 2;
      assert.ok(gap >= KIT_AISLE_M - 0.02 || b.front && gap > 0.44, `${name}: ${gap.toFixed(2)} m between ${a.piece} and ${b.piece}`);
    }
    // (A body 0.5 m across, on a 0.2 m grid, from just inside the door.)
    const STEP = 0.2, key = (i, j) => `${i},${j}`, seen = new Set(), start = [Math.round(plan.doorX / STEP), 2], todo = [start]; seen.add(key(...start));
    for (let q; (q = todo.pop());) for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const i = q[0] + di, j = q[1] + dj, k = key(i, j); if (!seen.has(k) && canWalkKit(plan, i * STEP, j * STEP, 0.25)) { seen.add(k); todo.push([i, j]); } }
    const spots = [...seen].map((k) => k.split(",").map((v) => v * STEP));
    for (const f of S.filter((q) => !q.staff)) {
      const near = Math.min(...spots.map(([x, z]) => Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2))));
      assert.ok(near < (plan.program === "showroom" ? 1.8 : plan.width < 5 ? 1 : 0.7), `${name}: ${f.role} ${f.piece} is ${near.toFixed(1)} m from where one can walk`);
    }
  }
});
test("the shops' own goods stand on their boards, every board has some, and none is in the air", () => {
  let boards = 0, full = 0;
  for (const s of ALL) {
    const shop = new ShopRoom({ R, play: {}, place: () => null, wears: (id) => modelled().has(id) }), sizeOf = (id) => (placeOf(id) ? null : itemSize(O, R, id));
    let placed = null;
    const { goods } = shop.lay({ id: s.id, shops: [s.kind], keys: [`shop:${s.kind}`] }, { F: { x: 0, z: 0, nx: 0, nz: 1 }, plan: s.plan, floor: 0 }, [`shop:${s.kind}`], (p) => { placed = p; });
    if (placed && s.plan.shelves.length) {
      assert.deepEqual(auditStock(s.plan, placed, sizeOf).slice(0, 3).map((q) => `${q.id}: ${q.why}`), [], s.name);
      const used = new Set([...placed.values()].flat().map((q) => q.s)); boards += s.plan.shelves.length; full += used.size;
    }
    for (const g of goods.filter((q) => q.how === "hung")) assert.ok(s.plan.fixtures.some((f) => f.bar && Math.abs(g.y - f.bar - 0.01) < 1e-3 && Math.abs(g.x - f.x) <= f.w / 2 && Math.abs(g.z - f.z) <= f.d / 2), `${s.name}: ${g.sku} hangs from nothing`);
    for (const g of goods.filter((q) => q.how === "stood")) assert.ok(s.plan.fixtures.some((f) => [f.top, ...(f.boards || [])].some((y) => Math.abs(g.y - y) < 2e-3) && Math.abs(g.x - f.x) <= f.w / 2 && Math.abs(g.z - f.z) <= f.d / 2), `${s.name}: ${g.sku} stands on nothing`);
  }
  assert.ok(full / boards > 0.9, `${full} of ${boards} boards have something on them`);
});
const kitFile = new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url);
test("each piece is the size the plans say, its front the right way", { skip: !existsSync(kitFile) }, async () => {
  const { THREE, modelLoader } = await import("../tools/dev/raster.mjs"), kit = storeKit(THREE, { loadModel: modelLoader() });
  await kit.all();
  for (const [n, P] of Object.entries(PIECES)) kit.get(n).size.forEach((v, i) => assert.ok(Math.abs(v - P.size[i]) < 0.02, `${n}: ${v} for ${P.size[i]}`));
});
