// Every shop of the city's area laid out as the Unreal export lays it out (tools/unreal/shop_rooms.mjs), without Unreal:
// which kinds there are, how big, what stands in each, and what is wrong with the plan. No drawing.
//
//   node tools/dev/store_audit.mjs [marina|city] [out.json]
import { readFileSync, writeFileSync } from "node:fs";
import { loadRules } from "../../docs/city/core.mjs";
import { kitProgramOf, planShop } from "../../docs/city/store-kit.mjs";
import { storeProgramOf } from "../../docs/city/store-room.mjs";
import { planRestaurant, restaurantService } from "../../docs/city/restaurant-room.mjs";
import { frameBehind, tradeOf } from "../unreal/shop_rooms.mjs";

const at = (p) => new URL(`../../${p}`, import.meta.url);
const R = loadRules(JSON.parse(readFileSync(at("docs/city/rules.json"))));
const area = JSON.parse(readFileSync(at("docs/city/area-ways.json"))), box = { marina: [37.7983, -122.4478, 37.8082, -122.4310] }[process.argv[2] || "marina"];
const cache = JSON.parse(readFileSync(at("server/live/cache/district.json")));
const places = new Map((cache.places || cache.district?.places || []).map((p) => [String(p.id ?? p.osm_id ?? p.building), p]));
const rows = [];
for (const way of Object.values(area.ways)) {
  if (way.kind !== "building" || !way.centroid) continue;
  const [lon, lat] = way.centroid;
  if (box && (lat < box[0] || lon < box[1] || lat > box[2] || lon > box[3])) continue;
  const p = places.get(String(way.osm_id));
  const trade = tradeOf(R, way, p?.area || 0);
  if (!trade.sells) continue;
  const row = { id: way.osm_id, name: trade.name, tenants: (way.shops || []).map((s) => `${s.n} (${s.t})`), kinds: trade.shops, kitchen: trade.kitchen, lat, lon };
  rows.push(row);
  const door = p?.front && { cx: p.front.x, cz: p.front.z, nx: p.front.nx, nz: p.front.nz };
  const F = p?.ring && door ? frameBehind(p.ring, door) : null;
  if (!F || F.width < 2.4 || F.depth < 2.4) { row.program = trade.kitchen ? `restaurant:${trade.kitchen}` : kitProgramOf(trade.shops[0] || "shop") || storeProgramOf(trade.shops[0] || "shop"); row.problem = "no room fits behind the door"; continue; }
  const W = F.width - 0.06, D = F.depth - 0.03;
  row.width = +W.toFixed(1); row.depth = +D.toFixed(1);
  const plan = trade.kitchen ? planRestaurant({ width: W, depth: D, doorX: F.doorX }, restaurantService(R, trade.kitchen)) : planShop({ width: W, depth: D, doorX: F.doorX, name: trade.name }, trade.shops[0] || "shop");
  row.program = trade.kitchen ? `restaurant:${trade.kitchen}` : plan.program || (plan.grocery ? "supermarket" : "shop");
  row.fixtures = {};
  for (const f of plan.fixtures) row.fixtures[f.role] = (row.fixtures[f.role] || 0) + 1;
  row.filled = +(plan.fixtures.reduce((s, f) => s + (f.w || 0) * (f.d || 0), 0) / (W * D)).toFixed(2);
}
const by = {};
for (const r of rows) {
  const b = by[r.program] ||= { shops: 0, no_room: 0, tenants_unseen: 0, filled: [], roles: {}, kinds: {}, names: [] };
  b.shops += 1; b.no_room += r.problem ? 1 : 0; b.tenants_unseen += Math.max(0, r.tenants.length - 1);
  if (r.filled !== undefined) b.filled.push(r.filled);
  for (const [k, n] of Object.entries(r.fixtures || {})) b.roles[k] = (b.roles[k] || 0) + n;
  for (const k of r.kinds) b.kinds[k] = (b.kinds[k] || 0) + 1;
  if (b.names.length < 6 && r.name) b.names.push(r.name);
}
for (const b of Object.values(by)) { b.filled.sort((x, y) => x - y); b.filled = [b.filled[0], b.filled[b.filled.length >> 1], b.filled.at(-1)]; }
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ rows, by }, null, 1));
for (const [k, b] of Object.entries(by).sort((x, y) => y[1].shops - x[1].shops)) console.log(k, JSON.stringify(b));
console.log(rows.length, "buildings that sell;", rows.reduce((s, r) => s + r.tenants.length, 0), "tenants");
