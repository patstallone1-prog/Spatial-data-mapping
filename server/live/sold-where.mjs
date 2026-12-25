// Which shops of a district have which goods standing on their shelves, laid out as ShopRoom lays them when you walk in.
// For the tests and for looking things up: {sku: [{id, name, shops, x, z, n}]}. Reads the city, changes nothing.
import { roomBehind } from "./shop-room.mjs";
export function soldWhere(R, places, room) {
  const out = {};
  for (const p of places) {
    if (!p.shops?.length || !p.door) continue; const d = { x: p.door.x, y: 0, z: p.door.z, nx: p.door.nx, nz: p.door.nz }, r = roomBehind(R, p, d); if (!r) continue;
    const keys = [...new Set([...(p.keys || []), ...p.shops.map((s) => `shop:${s}`)])], n = {}; for (const g of room.lay(p, r, keys).goods) n[g.sku] = (n[g.sku] || 0) + 1;
    for (const [sku, k] of Object.entries(n)) (out[sku] ||= []).push({ id: String(p.id), name: p.name, shops: p.shops, x: d.x, z: d.z, n: k });
  }
  return out;
}
