// A store's room as the Unreal export makes it, drawn without Unreal: from its door, from its back and
// from above with the ceiling off.
//
//   node tools/dev/draw_store.mjs out.jpg <building id | part of a name> ... [--goods] [--px 900]
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { ROOT, THREE, draw, modelLoader, sheet } from "./raster.mjs";
import { loadRules } from "../../docs/city/core.mjs";
import { roomKit, shopRoom } from "../unreal/shop_rooms.mjs";

const DOC = { createElement: () => createRequire(resolve(ROOT, "tools/unreal/package.json"))("@napi-rs/canvas").createCanvas(2, 2) };
const args = process.argv.slice(2), goods = args.includes("--goods"), px = args.includes("--px") ? +args[args.indexOf("--px") + 1] : 760;
const [out, ...want] = args.filter((a, i) => a !== "--goods" && a !== "--px" && args[i - 1] !== "--px"), J = (p) => JSON.parse(readFileSync(resolve(ROOT, p)));
const R = loadRules(J("docs/city/rules.json")), ways = Object.values(J("docs/city/area-ways.json").ways), cache = J("server/live/cache/district.json"), places = new Map((cache.places || cache.district?.places || []).map((p) => [String(p.id ?? p.osm_id ?? p.building), p]));
const kit = roomKit(THREE, R, J("docs/city/objects.json"), { loadModel: modelLoader() }); await kit.all();
const pictures = [];
for (const w of want) {
  const way = ways.find((x) => String(x.osm_id) === w) || ways.find((x) => places.get(String(x.osm_id))?.front && (x.shops || []).some((s) => s.n?.toLowerCase().includes(w.toLowerCase()))), p = way && places.get(String(way.osm_id));
  if (!p?.front) { console.warn(w, "not found"); continue; }
  const door = { cx: p.front.x, cz: p.front.z, nx: p.front.nx, nz: p.front.nz }, room = shopRoom(THREE, R, { way, ring: p.ring, door, y: 0, area: p.area || 0, kit, doc: DOC });
  if (!room) { console.warn(w, "no room"); continue; }
  const g = room.group, F = room.frame, W = F.width, D = room.plan?.depth || F.depth; g.position.set(0, 0, 0); g.rotation.set(0, 0, 0);
  if (goods) { const { goodsGroup } = await import("./store_goods.mjs"); g.add(await goodsGroup(THREE, R, way, p, room)); }
  const n = `${way.shops?.[0]?.n || way.name} (${room.trade.kitchen || room.trade.shops[0]}) ${W.toFixed(1)}x${D.toFixed(1)}`, h = Math.round(px * 0.62), inside = (x, y, z, o) => !/ceiling/.test(o.name);
  let tris = 0; g.traverse((o) => { if (o.isMesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 * (o.count ?? 1); });
  console.log(n, Math.round(tris), "triangles");
  pictures.push([`${n}: from the door`, draw(g, { eye: [F.doorX, 1.65, 0.1], at: [F.doorX * 0.4, 1.15, Math.min(D, 7)], w: px, h, fov: 82, back: [120, 130, 140] })]);
  pictures.push(["from the back", draw(g, { eye: [-W / 2 + W * 0.7, 1.8, D - 1.3], at: [0, 1, D * 0.3], w: px, h, fov: 82, back: [120, 130, 140] })]);
  // (A restaurant: the nearest table with food on it, close by, in place of the view from the back.)
  const dish = room.dining?.find((q) => q.role === "food" && q.y < 0.9), T = dish && room.dining.find((q) => q.role === "table" && q.table === dish.table);
  if (T) pictures[pictures.length - 1] = ["a table laid", draw(g, { eye: [T.x + (T.x > 0 ? -1.25 : 1.25), 1.6, T.z + 0.9], at: [T.x, 0.75, T.z], w: px, h, fov: 60, back: [120, 130, 140] })];
  pictures.push(["from above", draw(g, { eye: [0, 30, D / 2 + 0.01], at: [0, 0, D / 2], wide: Math.max(W, D / 0.62) + 0.6, w: px, h, cut: (x, y, z, o) => inside(x, y, z, o) && y < 2.9 })]);
}
writeFileSync(out, sheet(pictures, 3));
