// The goods the live city lays in a store (server/live/shop-room.mjs), as one group in the room's own
// frame: for tools/dev/draw_store.mjs. The clothes are read from the folder KERBSIDE_HUNG names.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, modelLoader } from "./raster.mjs";
import { bindingOf, itemScale } from "../../docs/city/objects.mjs";
import { placeFromBuilding } from "../../docs/city/people.mjs";
import { ShopRoom, modelled, roomBehind } from "../../server/live/shop-room.mjs";

const load = modelLoader(), have = new Map(), HUNG = process.env.KERBSIDE_HUNG || "/Volumes/HP P700 1/Kerbside/crime-shopping-1224/shop-assets/garments/hung";
export function goodsOf(R, way, cached, door) {
  const shops = placeFromBuilding({ ...cached, id: way.osm_id, archetype: way.archetype, shops: way.shops, name: way.name }, { nearest: () => 0 }, R), place = { ...cached, ...shops, id: String(way.osm_id), ring: cached.ring };
  const room = roomBehind(R, place, door), shop = new ShopRoom({ R, play: {}, place: () => place, wears: (id) => modelled().has(id) });
  return room ? { ...shop.lay({ ...place }, { ...room, F: { x: 0, z: 0, nx: 0, nz: 1 }, floor: 0 }, [...new Set([...place.keys])]), room, O: shop.O } : null;
}
export async function goodsGroup(THREE, R, way, cached) {
  const f = cached.front, got = goodsOf(R, way, cached, { x: f.x, y: 0, z: f.z, nx: f.nx, nz: f.nz }), g = new THREE.Group();
  if (!got) { console.log("  no goods: no store of its own there"); return g; }
  const by = {};
  for (const q of got.goods) {
    const b = bindingOf(got.O, q.sku), file = q.how === "shelf" ? resolve(ROOT, `docs/city/models/objects/${b.asset}.glb`) : `${HUNG}/${q.sku}.glb`;
    by[q.how] = (by[q.how] || 0) + 1;
    if (!have.has(file)) have.set(file, existsSync(file) ? (await load(file)).scene : null);
    const s = have.get(file); if (!s) continue;
    let low = null; s.traverse((o) => { if (o.name === "low") low = o; }); low ||= s;
    const o = low.clone(); o.visible = true; const k = q.how === "shelf" ? itemScale(got.O, R, q.sku, b) : 1, h = new THREE.Group(); h.add(o); h.scale.setScalar(k); h.position.set(q.x, q.y, q.z); h.rotation.y = q.yaw; g.add(h);
  }
  console.log("  goods", JSON.stringify(by), "of", new Set(got.goods.map((q) => q.sku)).size, "kinds");
  return g;
}
