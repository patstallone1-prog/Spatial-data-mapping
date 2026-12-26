// Every restaurant and café of the Marina as the Unreal city furnishes it (docs/city/dining-kit.mjs,
// docs/175): tables with their chairs, food on plates, nothing in another thing, in the air or in the way.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { loadCity } from "../server/city/http.mjs";
import { hash32 } from "../docs/city/people.mjs";
import { hasKitchen } from "../docs/city/kitchen.mjs";
import { planRestaurant, restaurantService } from "../docs/city/restaurant-room.mjs";
import { COUNTER_TOP, DINING_PIECES, dishParts, planDining } from "../docs/city/dining-kit.mjs";
import { frameBehind, roomKit, shopRoom, tradeOf } from "../tools/unreal/shop_rooms.mjs";

const J = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url))), { R } = loadCity(), O = J("docs/city/objects.json");
const BOX = [37.7983, -122.4478, 37.8082, -122.431], MADE = existsSync(new URL("../server/live/cache/district.json", import.meta.url)), cache = MADE ? J("server/live/cache/district.json") : { places: [] }, places = new Map((cache.places || cache.district.places).map((p) => [String(p.id), p]));
const room = (name, kind, width, depth, doorX, seed) => { const plan = planRestaurant({ width, depth, doorX }, restaurantService(R, kind)); return { name: `${name} (${kind} ${width.toFixed(1)} x ${depth.toFixed(1)})`, kind, width, depth, plan, things: planDining(plan, kind, O, R, seed) }; };
const MARINA = J("docs/city/area-ways.json").ways.flatMap((way) => {
  const p = places.get(String(way.osm_id)), [lon, lat] = way.centroid || [];
  if (way.kind !== "building" || !p?.front || !p.ring || lat < BOX[0] || lon < BOX[1] || lat > BOX[2] || lon > BOX[3]) return [];
  const t = tradeOf(R, way, p.area || 0), F = t.kitchen && frameBehind(p.ring, { cx: p.front.x, cz: p.front.z, nx: p.front.nx, nz: p.front.nz });
  return F && F.width >= 2.4 && F.depth >= 2.4 ? [room(t.name, t.kitchen, F.width - 0.06, F.depth - 0.03, F.doorX, hash32(String(way.osm_id), "store"))] : [];
});
const KINDS = Object.keys(R.stores.kinds).filter((k) => hasKitchen(R, k));
const TRIAL = KINDS.flatMap((kind) => [[5, 9, 0], [7, 12, -2], [9, 14, 3], [14, 18, 0]].map(([w, d, x], i) => room("trial", kind, w, d, x, hash32(`${kind}${i}`, "store"))));
const ALL = [...MARINA, ...TRIAL];
//: A thing's ground plan: half its width and depth as it stands (all are turned by quarters).
const half = (t) => { const [w, , d] = DINING_PIECES[t.piece].size, q = Math.abs(Math.sin(t.yaw)) > 0.5; return [(q ? d : w) / 2 * (t.sx && !q ? t.sx : 1), (q ? w : d) / 2]; };

test("the tables are back, each with its chairs, and food is on some of them", { skip: !MADE && "no district made yet (server/live/cache)" }, () => {
  assert.ok(MARINA.length > 30, `${MARINA.length} restaurants`);
  let chairs = 0, places = 0;
  for (const { name, plan, things } of MARINA) {
    const seated = plan.fixtures.filter((f) => ["table", "booth", "banquette", "ledge"].includes(f.role));
    assert.equal(things.filter((t) => t.role === "table").length, seated.length, name);
    for (const t of things.filter((q) => q.role === "table")) assert.ok(things.some((q) => q.role === "chair" && q.table === t.table), `${name}: a table with no chair`);
    chairs += things.filter((t) => t.role === "chair").length; places += seated.reduce((n, f) => n + f.places, 0);
  }
  assert.ok(chairs > places * 0.95, `${chairs} chairs for ${places} places`);
  const roomy = MARINA.filter((s) => s.width > 5 && s.depth > 8);
  assert.ok(roomy.filter((s) => s.things.filter((t) => t.role === "table").length >= 2).length > roomy.length * 0.9);
  const laid = MARINA.filter((s) => s.things.some((t) => t.role === "food"));
  assert.ok(laid.length > MARINA.length * 0.85, `${laid.length} of ${MARINA.length} have food out`);
});
test("no table, chair, counter or cake stand is in another, through a wall or in the way in", () => {
  for (const { name, width, depth, plan, things } of ALL) {
    const S = things.filter((t) => ["table", "chair", "case"].includes(t.role)).map((t) => ({ t, h: half(t) }));
    for (const f of plan.fixtures) if (!["table", "booth", "banquette", "ledge"].includes(f.role)) S.push({ t: { piece: f.role, x: f.x, z: f.z, fixed: true }, h: [f.w / 2, f.d / 2] });
    for (const [i, a] of S.entries()) {
      if (a.t.fixed) continue;
      assert.ok(Math.abs(a.t.x) + a.h[0] <= width / 2 + 0.01 && a.t.z - a.h[1] >= -0.01 && a.t.z + a.h[1] <= depth, `${name}: ${a.t.piece} through a wall`);
      assert.ok(a.t.z - a.h[1] > 1.5 || Math.abs(a.t.x - plan.aisle) - a.h[0] > 0.4, `${name}: ${a.t.piece} in the way in`);
      for (const [j, b] of S.entries()) {
        // (A chair is pushed in under its own table: its seat's edge, not its back.)
        if (j <= i && !b.t.fixed || i === j || a.t.table !== undefined && a.t.table === b.t.table && (a.t.role === "table" || b.t.role === "table")) continue;
        assert.ok(Math.abs(a.t.x - b.t.x) >= a.h[0] + b.h[0] - 0.03 || Math.abs(a.t.z - b.t.z) >= a.h[1] + b.h[1] - 0.03, `${name}: ${a.t.piece} in ${b.t.piece} ${JSON.stringify([a.t, b.t])}`);
      }
    }
  }
});
test("every plate is wholly on a table or the counter, at its top, and no two are in one place", () => {
  for (const { name, plan, things } of ALL) {
    const plates = things.filter((t, i) => t.role === "food" && things[i - 1]?.sku !== t.sku || t.role === "food" && [0.75, 0.8, COUNTER_TOP].includes(t.y));
    for (const [i, p] of plates.entries()) {
      const r = Math.max(...[0, 2].map((k) => O.assets[p.piece.slice(2)].dims[k])) * p.k / 2, t = things.find((q) => q.role === "table" && q.table === p.table), f = plan.fixtures[p.table];
      if (t) {
        const P = DINING_PIECES[t.piece];
        assert.equal(p.y, P.top, `${name}: ${p.sku} at ${p.y}`);
        if (t.piece === "round-top") assert.ok(Math.hypot(p.x - t.x, p.z - t.z) + r <= 0.4, `${name}: ${p.sku} over the edge`);
        else assert.ok(Math.abs(p.x - t.x) + r <= P.size[0] / 2 && Math.abs(p.z - t.z) + r <= P.size[2] / 2, `${name}: ${p.sku} over the edge ${p.x - t.x} ${p.z - t.z} ${r}`);
      } else assert.ok(f.role === "counter" && p.y === COUNTER_TOP && Math.abs(p.x - f.x) + r <= f.w / 2 && Math.abs(p.z - f.z) + r <= f.d / 2, `${name}: ${p.sku} on nothing`);
      for (const q of plates.slice(i + 1)) { const s = Math.max(...[0, 2].map((k) => O.assets[q.piece.slice(2)].dims[k])) * q.k / 2; assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= (r + s) * 0.98, `${name}: ${p.sku} in ${q.sku}`); }
    }
  }
});
test("what is served stands on a plate, in a bowl or in a glass", () => {
  for (const kind of KINDS) for (const sku of R.stores.kinds[kind].items || []) {
    const parts = dishParts(O, R, sku);
    if (parts) assert.match(parts[0].asset, /plate|bowl|cup|glass|mug|frappe|beer|soda|water|tea|juice|salad|pancakes|dim-sum|pudding|ice-cream/, sku);
  }
});
test("the models are the sizes the plans say, and a restaurant's room has them all", { skip: !existsSync(new URL("../tools/unreal/node_modules/three/build/three.module.js", import.meta.url)) }, async () => {
  const { THREE, modelLoader } = await import("../tools/dev/raster.mjs"), kit = roomKit(THREE, R, O, { loadModel: modelLoader() });
  await kit.all();
  for (const [n, P] of Object.entries(DINING_PIECES)) if (P.size) kit.get(n).size.forEach((v, i) => assert.ok(Math.abs(v - P.size[i]) < 0.02, `${n}: ${v} for ${P.size[i]}`));
  const doc = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) }) }, ring = [[0, 0], [8, 0], [8, 15], [0, 15]], door = { cx: 4, cz: 0, nx: 0, nz: 1, width: 1 };
  for (const kind of ["cafe", "restaurant", "pizza"]) {
    const got = shopRoom(THREE, R, { way: { osm_id: 9, archetype: "retail", shops: [{ t: kind, n: "Table" }] }, ring, door, y: 0, doc, kit });
    assert.ok(got?.dining?.some((q) => q.role === "food"), kind);
    assert.deepEqual(got.group.children.find((o) => o.name === "dining-kit").userData.missing, []);
  }
});
