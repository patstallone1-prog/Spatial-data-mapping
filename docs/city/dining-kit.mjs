// A restaurant's dining room furnished with models (docs/175): the tables and chairs of its plan
// (restaurant-room.mjs) as the project's own scanned and modelled ones, one kind of chair and one of
// table a place, food on its plates at some of the tables and at the counter, a lamp over each table.
// The dishes are the menu's, composed as docs/city/objects.json has them. The page still draws its
// lighter room (restaurant-scene.mjs); this is the Unreal city's (tools/unreal/shop_rooms.mjs).
import { bindingOf, itemScale } from "./objects.mjs";
import { tableParts } from "./restaurant-room.mjs";

const HOME = "interior-assets/spawn/home/", SPAWN = "interior-assets/spawn/";
//: As store-kit.mjs PIECES: files, sizes, a table's ``top``; ``face: 1`` a front to +z.
export const DINING_PIECES = {
  "round-top": { file: "interior-assets/round_wooden_table_02/round_wooden_table_02.gltf", size: [0.8, 0.75, 0.8], top: 0.75 },
  "wood-table": { file: "interior-assets/wooden_table_02/wooden_table_02.gltf", size: [1.13, 0.8, 0.71], top: 0.8 },
  "chair-dining": { file: "interior-assets/dining_chair_02/dining_chair_02.gltf", size: [0.43, 0.97, 0.58], face: 1 },
  "chair-painted": { file: "interior-assets/painted_wooden_chair_01/painted_wooden_chair_01.gltf", size: [0.43, 0.96, 0.54], face: 1 },
  ...Object.fromEntries([0, 1, 2, 3].map((n) => [`chair-${n}`, { file: `${HOME}chair-${n}.glb`, size: [0.62, 0.92, 0.56], face: 1 }])),
  ...Object.fromEntries([1, 3, 12].map((n) => [`bakery-case-${n}`, { file: `${SPAWN}bakery-case-${n}.glb`, size: [1.64, n === 1 ? 1.32 : 1.34, 0.56] }])),
  ...Object.fromEntries([1, 3, 6, 12].map((n) => [`cafe-till-${n}`, { file: `${SPAWN}till-${n}.glb`, size: [2.24, { 1: 1.66, 3: 1.65, 6: 1.55, 12: 1.66 }[n], 0.78] }])),
  "pendant-0": { file: `${HOME}pendant-0.glb` }, "pendant-1": { file: `${HOME}pendant-1.glb` },
};
//: The chairs a place of each tier may have.
const CHAIRS = { counter: ["chair-painted"], casual: ["chair-0", "chair-1", "chair-2", "chair-3", "chair-painted"], dining: ["chair-dining", "chair-0", "chair-3"] };
//: What a dish with no plate of its own is served on.
const PLATE = "ware-plate", PLATE_TOP = 0.004;
//: How much of a table's edge a place needs, and how far in from the edge its plate lies.
export const PLACE_M = 0.21, SERVED = 0.6, DISH_M = 0.26, CEILING_M = 3.2;

//: The object models (objects.json) every dish of ``R``'s kitchens is made of, as pieces.
export function dishPieces(O, R, kinds) {
  const ids = new Set([PLATE]);
  for (const kind of kinds) for (const sku of R.stores.kinds[kind]?.items || []) for (const p of dishParts(O, R, sku) || []) ids.add(p.asset);
  return Object.fromEntries([...ids].map((id) => [`o:${id}`, { file: `city/models/objects/${O.assets[id].file}`, node: "near" }]));
}

//: Item ``sku`` as served: [{ asset, x, y, z, yaw, k, tint }], its plate under it where it has none of
//: its own, no wider than DISH_M. Null when it has no model, or is not eaten or drunk at a table.
export function dishParts(O, R, sku) {
  const b = bindingOf(O, sku), item = R.items[sku], drink = ["cup", "glass"].includes(item?.vessel);
  if (!b || item?.kind !== "prepared_food" || item.vessel === "bag") return null;
  const longest = (id) => Math.max(...O.assets[id].dims), out = [];
  if (b.recipe) {
    const r = b.recipe, s = Math.min(itemScale(O, R, sku, b), r.base ? DISH_M / r.base.len : 1);
    if (!r.base || r.parts.some((p) => p.lie || p.tilt)) return null;
    const k0 = r.base.len / longest(r.base.asset), h = O.assets[r.base.asset].dims[1] * k0;
    out.push({ asset: r.base.asset, x: 0, y: 0, z: 0, yaw: 0, k: k0 * s });
    for (const p of r.parts) out.push({ asset: p.asset, x: (p.x || 0) * s, y: (h * (r.on ?? 0.55) + (p.y || 0)) * s, z: (p.z || 0) * s, yaw: p.yaw || 0, k: p.len / longest(p.asset) * s, tint: p.tint });
    return out;
  }
  const len = longest(b.asset), want = Math.min(len * itemScale(O, R, sku, b), drink ? 0.2 : 0.2);
  // (A dish that stands on a plate or in a bowl of its own needs none under it.)
  const own = drink || /bowl|plate|salad|pancakes|dim-sum/.test(b.asset);
  if (!own) out.push({ asset: PLATE, x: 0, y: 0, z: 0, yaw: 0, k: Math.min(1, DISH_M / longest(PLATE)) });
  out.push({ asset: b.asset, x: 0, y: own ? 0 : PLATE_TOP, z: 0, yaw: 0, k: want / len, tint: b.tint });
  return out;
}
//: Not one person's plate: a whole cake.
const WHOLE = new Set(["cake"]);
const isDrink = (R, sku) => ["cup", "glass"].includes(R.items[sku]?.vessel);

//: What stands in the dining room of ``plan`` (planRestaurant's), kind ``kind``: [{ piece, x, y, z, yaw,
//: k, tint, role, table }], the same for the same ``seed``. ``role``: table, chair, lamp, case, till, food.
export function planDining(plan, kind, O, R, seed = 0) {
  const tier = plan.service.style, out = [], roll = (n) => { let h = Math.imul(seed ^ (n * 2654435761), 1597334677) >>> 0; h ^= h >>> 15; return (Math.imul(h, 2246822519) >>> 0) / 4294967296; };
  const chairs = CHAIRS[tier] || CHAIRS.casual, chair = chairs[Math.floor(roll(1) * chairs.length)], lamp = `pendant-${roll(2) < 0.5 ? 0 : 1}`;
  const menu = (R.stores.kinds[kind]?.items || []).filter((s) => dishParts(O, R, s)), dishes = menu.filter((s) => !isDrink(R, s) && !WHOLE.has(s)), drinks = menu.filter((s) => isDrink(R, s));
  const lay = (sku, x, y, z, yaw, table) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const p of dishParts(O, R, sku)) out.push({ role: "food", sku, table, piece: `o:${p.asset}`, x: x + p.x * c + p.z * s, y: y + p.y, z: z - p.x * s + p.z * c, yaw: yaw + p.yaw, k: p.k, tint: p.tint });
  };
  const cafe = kind === "cafe" || kind === "bakery";
  // A chair goes where it clears every other table and chair and the room's fixtures (the plan's corner
  // tables are measured without theirs): one that does not is left out, and its place with it.
  const size = (piece, yaw) => { const [w, , d] = DINING_PIECES[piece].size; return Math.abs(Math.sin(yaw)) > 0.5 ? [d / 2, w / 2] : [w / 2, d / 2]; }, DINES = ["table", "booth", "banquette", "ledge"];
  const clear = (c, i) => {
    const [w, d] = size(chair, c.yaw), free = (x, z, a, b) => Math.abs(c.x - x) >= w + a - 0.02 || Math.abs(c.z - z) >= d + b - 0.02;
    return plan.fixtures.every((f, j) => j === i || (DINES.includes(f.role) ? free(f.x, f.z, ...size(f.places === 4 ? "wood-table" : "round-top", 0)) : free(f.x, f.z, f.w / 2, f.d / 2)))
      && out.every((t) => t.role !== "chair" || free(t.x, t.z, ...size(chair, t.yaw)));
  };
  plan.fixtures.forEach((f, i) => {
    if (DINES.includes(f.role)) {
      // (A ledge at the wall is a small table there with a chair at each end of it.)
      const four = f.places === 4, ledge = f.role === "ledge", piece = four ? "wood-table" : "round-top", top = DINING_PIECES[piece].top;
      const at = ledge ? [-1, 1].map((s) => ({ x: f.x, z: f.z + s * 0.5, yaw: s > 0 ? 0 : Math.PI })) : [...tableParts(f).chairs, ...tableParts(f).bench].map((c) => ({ ...c, x: f.places === 4 ? f.x + Math.sign(c.x - f.x) * 0.33 : c.x }));
      out.push({ role: "table", piece, x: f.x, y: 0, z: f.z, yaw: 0, table: i });
      const served = dishes.length + drinks.length > 0 && roll(100 + i) < SERVED;
      at.forEach((c, n) => {
        if (!clear(c, i)) return;
        out.push({ role: "chair", piece: chair, x: c.x, y: 0, z: c.z, yaw: c.yaw, table: i });
        if (!served) return;
        // The plate in front of the sitter; the glass past it, to their right.
        const ax = -Math.sin(c.yaw), az = -Math.cos(c.yaw), px = f.corner ? f.x - ax * PLACE_M : c.x, pz = f.corner ? f.z - az * PLACE_M : f.z - az * PLACE_M;
        const eats = dishes.length && (!drinks.length || roll(1000 + i * 8 + n) < 0.85);
        if (eats) lay(dishes[Math.floor(roll(2000 + i * 8 + n) * dishes.length)], px, top, pz, c.yaw, i);
        else lay(drinks[Math.floor(roll(3000 + i * 8 + n) * drinks.length)], px, top, pz, c.yaw, i);
      });
      if (tier !== "counter") out.push({ role: "lamp", piece: lamp, x: f.x, y: CEILING_M, z: f.z, yaw: 0, table: i, hang: true });
      return;
    }
    if (f.role !== "counter") return;
    if (cafe && f.w >= 1.6 && !f.stations?.length) {
      const pick = [1, 3, 6, 12][Math.floor(roll(3) * 4)], w = Math.min(f.w, 2.24);
      out.push({ role: "till", piece: `cafe-till-${pick}`, x: f.x, y: 0, z: f.z, yaw: 0, sx: w / 2.24, table: i });
      return;
    }
    // Plates that wait to be taken out, along the kitchen's side of the counter, clear of its tills.
    if (!dishes.length || f.stations?.length) return;
    const tills = Array.from({ length: f.tills || 1 }, (_, t) => f.w * 0.26 - t * 1.1);
    let n = 0;
    for (let x = -f.w / 2 + DISH_M / 2 + 0.03; x < f.w / 2 - DISH_M / 2 && n < 4; x += 0.05) {
      if (tills.some((t) => Math.abs(x - t) < 0.2 + DISH_M / 2 + 0.02) || Math.abs(x + 0.28) < 0.1 + DISH_M / 2 + 0.01) continue;
      lay(dishes[Math.floor(roll(4000 + n) * dishes.length)], f.x + x, COUNTER_TOP, f.z + 0.12, 0, i); n += 1; x += DISH_M;
    }
  });
  // A café's cakes and bread out on their stand, along a side wall where there is a clear yard round it.
  if (cafe) {
    const xs = plan.ring.map((p) => p[0]), lo = Math.min(...xs), hi = Math.max(...xs), need = 0.9;
    search: for (let z = plan.counterZ - 1.1; z > 1.1; z -= 0.1) for (const side of [-1, 1]) {
      const x = side < 0 ? lo + 0.33 : hi - 0.33;
      if (Math.abs(x - plan.aisle) < 1.2 || plan.ring.length > 5) continue;
      if (plan.fixtures.some((f) => Math.abs(f.x - x) < f.w / 2 + 0.28 + need && Math.abs(f.z - z) < f.d / 2 + 0.82 + 0.12)) continue;
      if (out.some((t) => t.role === "chair" && Math.abs(t.x - x) < 0.31 + 0.28 + need && Math.abs(t.z - z) < 0.31 + 0.82 + 0.1)) continue;
      out.push({ role: "case", piece: `bakery-case-${[1, 3, 12][Math.floor(roll(5) * 3)]}`, x, y: 0, z, yaw: side * Math.PI / 2 });
      break search;
    }
  }
  return out;
}
//: The counter's top, as restaurant-scene.mjs draws it.
export const COUNTER_TOP = 1.0075;

//: ``things`` (planDining's) as a group: an instanced mesh a part. ``kit``: store-kit.mjs storeKit with
//: these pieces in; what is not in is named in ``userData.missing``.
export function furnishDining(THREE, things, kit) {
  const g = new THREE.Group(), lots = new Map(), missing = new Set(), up = new THREE.Vector3(0, 1, 0); g.name = "dining-kit";
  for (const t of things) {
    const parts = kit.get(t.piece);
    if (!parts) { missing.add(t.piece); continue; }
    const k = t.k || 1, m = new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.hang ? t.y - parts.size[1] : t.y, t.z), new THREE.Quaternion().setFromAxisAngle(up, t.yaw || 0), new THREE.Vector3(k * (t.sx || 1), k, k));
    const key = `${t.piece}|${t.tint || ""}`; (lots.get(key) || lots.set(key, []).get(key)).push(m);
  }
  for (const [key, list] of lots) {
    const [piece, tint] = key.split("|");
    kit.get(piece).forEach(({ geometry, material }, i) => {
      const m = tint ? material.clone() : material;
      if (tint) m.color.set(tint);
      const mesh = new THREE.InstancedMesh(geometry, m, list.length);
      list.forEach((q, j) => mesh.setMatrixAt(j, q));
      mesh.name = `dining:${piece}:${i}`; mesh.frustumCulled = false; mesh.userData.surface = "furnishing:shop"; g.add(mesh);
    });
  }
  g.userData.missing = [...missing];
  return g;
}
