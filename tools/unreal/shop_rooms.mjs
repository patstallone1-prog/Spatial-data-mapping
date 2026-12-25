// The city's own shop rooms for the export (docs/147-unreal-parity.md, "Going indoors"): a shop with
// no fitted interior has, on the page, the room its trade is laid out in when you come up to it
// (docs/city/view.mjs buildRoom, drawn by the living city). The exporter runs no living city, so
// the same plans (store-room.mjs planStore, restaurant-room.mjs planRestaurant) and the same
// fixtures (storeFixtures, restaurantScene) are laid out here from the building itself.
//
// A store is furnished with models (store-kit.mjs: the owner's shop pieces, Poly Haven's shelving), its
// walls' shelves stocked as those models are. Not here: the shop's own goods on its open racks, laid
// there when you go in (server/live/shop-room.mjs, from the same plan), and whatever a player's own
// business changes.
import { groceryScale, shopKinds, storesAt, tenantKinds, useOf } from "../../docs/city/core.mjs";
import { hash32 } from "../../docs/city/people.mjs";
import { hasKitchen } from "../../docs/city/kitchen.mjs";
import { planRestaurant, restaurantService } from "../../docs/city/restaurant-room.mjs";
import { restaurantLook, restaurantScene } from "../../docs/city/restaurant-scene.mjs";
import { furnishStore, planShop } from "../../docs/city/store-kit.mjs";
import { DINING_PIECES, dishPieces, furnishDining, planDining } from "../../docs/city/dining-kit.mjs";
import { TRADE_LOOK, isShell, tradeProgramOf } from "../../docs/city/trade-kit.mjs";
import { TRADE_SIGNS } from "../../docs/city/trade-pieces.mjs";
import { storeKit } from "../../docs/city/store-kit.mjs";
import { fitRoomRect, planStore, storeFixtures } from "../../docs/city/store-room.mjs";

const USES = { restaurant: "restaurant", retail: "retail", office: "office", gas_station: "gas_station", hotel: "hotel", civic: "civic" };

//: What a building sells: its tenants' kinds (people.mjs placeFromBuilding), and the kind of
//: kitchen it has, if any (kitchen.mjs kitchenKind).
//: ``at``: whose door the room is behind (tenantAtDoor), where it is known.
export function tradeOf(R, way, area = 0, at = null) {
  const kinds = [];
  for (const s of way.shops || []) for (const kind of shopKinds(R, s.t, s.n)) if (kind && !kinds.includes(kind)) kinds.push(kind);
  const use = USES[way.archetype] || "residential";
  if (!kinds.length && use !== "residential") kinds.push(...tenantKinds(R, way.name));
  const shops = groceryScale(kinds, { area, name: way.name }, (way.shops || []).map((s) => s.n));
  const keys = [`use:${useOf(R, use, shops)}`, ...shops.map((t) => `shop:${t}`)], own = new Set(keys.slice(1));
  const cooks = storesAt(R, keys).map((s) => s.kind).filter((k) => hasKitchen(R, k));
  const kitchen = cooks.find((k) => (R.stores.kinds[k].at || []).some((a) => own.has(a))) || cooks[0] || null;
  // Several may share the building and its one room: it is named for the one whose door it is behind, if
  // that is what the room is laid out for, else for the first who is.
  const named = (way.shops || []).filter((s) => s.n?.trim()), does = (s) => shopKinds(R, s.t, s.n).some((k) => (kitchen ? storesAt(R, [`shop:${k}`]).some((st) => st.kind === kitchen) : k === shops[0]));
  const name = (named.find((s) => s.n.trim() === at && does(s)) || named.find(does) || named[0])?.n.trim() || way.name || "";
  // (An hotel or an office is furnished and seen into, and its door stays shut: trade-kit.mjs.)
  const shell = !kitchen && isShell({ shops, use, name });
  return { shops: shell && !shops.length ? [use] : shops, kitchen, name, shell, sells: Boolean(shops.length || kitchen) };
}

//: The tenant whose part of the front a door is in, by name, or null. ``front``: the building's own in
//: docs/storefront-exteriors.json ({facades: [{edge, a, b, u0, u1, name}]}); ``ring``: [[x, z]] from the same points.
export function tenantAtDoor(front, ring, door) {
  for (const f of front?.facades || []) {
    const A = ring[f.edge], B = ring[(f.edge + 1) % ring.length]; if (!A || !B || !f.name) continue;
    const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz), was = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]); if (len < 0.5 || Math.abs(len - was) > 0.5) continue;
    const u = ((door.cx - A[0]) * dx + (door.cz - A[1]) * dz) / len, off = Math.abs((door.cx - A[0]) * dz - (door.cz - A[1]) * dx) / len;
    if (off < 1 && u >= f.u0 && u < f.u1) return f.name.trim();
  }
  return null;
}

//: How far in from its door a room may begin (m): a door in a bay's face or a porch's, the house's own
//: wall further in on both sides of it. Every 0.25 m is tried.
const ENTRY_MOST_M = 1.5;
//: The room behind a door: {x, z, nx, nz, width, depth, doorX, entry}, its front the wall the door is in
//: and as wide and deep as fits inside the building (view.mjs frontOf, shopFrame). ``ring``:
//: [[x, z]] in the page's metres; ``door``: {cx, cz, nx, nz} with n pointing in. ``entry``: how far in
//: the room begins, where the wall beside the door stands further in (a bay): the way through is a
//: passage the door's width. (A room had to begin at the door: behind a bay's door there was none.)
export function frameBehind(ring, door, { widest = 22, deepest = 20 } = {}) {
  const { nx, nz } = door, lx = nz, lz = -nx;
  const local = ring.map(([x, z]) => [(x - door.cx) * lx + (z - door.cz) * lz, (x - door.cx) * nx + (z - door.cz) * nz]);
  const across = local.map((p) => p[0]), wide = Math.min(widest, 2 * Math.max(...across.map(Math.abs)));
  let fit = null, entry = 0;
  for (let s = 0; s <= ENTRY_MOST_M + 1e-9; s += 0.25) {
    const got = fitRoomRect(s ? local.map(([x, z]) => [x, z - s]) : local, { width: wide, depth: deepest, doorX: 0 });
    // (Further in only for a room half as big again.)
    if (got && (!fit || got.width * got.depth > fit.width * fit.depth * 1.5)) { fit = got; entry = s; }
  }
  if (!fit) return null;
  const x = door.cx + nx * entry, z = door.cz + nz * entry;
  return { x: x + lx * fit.centre, z: z + lz * fit.centre, nx, nz, width: fit.width, depth: fit.depth, doorX: -fit.centre, entry };
}

//: A shop's room as a group standing where it is, its floor at ``y``: its floor, walls and ceiling
//: (surface "interior": what holds a walker), its fixtures (furniture). Null where nothing
//: is sold, or no room fits behind the door. ``lights``: where it is lit from. ``kit``: store-kit.mjs's
//: models, all in (``kit.all()``): a shop is furnished with those (without it, as the page draws it).
export function shopRoom(THREE, R, { way, ring, door, y, area = 0, doc = null, kit = null, front = null }) {
  const trade = tradeOf(R, way, area, tenantAtDoor(front, ring, door));
  if (!trade.sells && !(trade.shell && kit)) return null;
  const F = frameBehind(ring, door);
  if (!F || F.width < 2.4 || F.depth < 2.4) return null;
  const seed = hash32(String(way.osm_id), "store"), g = new THREE.Group();
  g.name = "city-shop-room"; g.position.set(F.x, y, F.z); g.rotation.y = Math.atan2(F.nx, F.nz);
  const W = Math.max(0.5, F.width - 0.06), whole = Math.max(0.5, F.depth - 0.03), H = 3.2, space = { width: W, depth: whole, doorX: F.doorX, name: trade.name }, kind = trade.shops[0] || "shop";
  // (Laid out first: a trade's room may end short of the building's own back, trade-kit.mjs.)
  let fixtures = null, dining = null, plan = trade.kitchen ? null : kit ? planShop(space, kind, way.osm_id) : planStore(space, kind);
  const D = plan?.trade ? plan.depth : whole;
  const plane = (name, color, w, h, place) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide }));
    mesh.name = name; mesh.userData.surface = "interior"; place(mesh); g.add(mesh);
  };
  const look = kit && !trade.kitchen && TRADE_LOOK[tradeProgramOf(trade.shops[0], trade.name)], under = look && kit.get(look[0])?.[0], WALL = look ? look[1] : null;
  plane("shop-floor", 0x8a6f55, W, D, (m) => { m.rotation.x = -Math.PI / 2; m.position.set(0, 0, D / 2); });
  plane("shop-ceiling", 0xf4f2ee, W, D, (m) => { m.rotation.x = Math.PI / 2; m.position.set(0, H, D / 2); });
  plane("shop-back", WALL ?? 0xe4ddd1, W, H, (m) => { m.rotation.y = Math.PI; m.position.set(0, H / 2, D); });
  for (const side of [-1, 1]) plane("shop-side", WALL ?? 0xd3cbbd, D, H, (m) => { m.rotation.y = -side * Math.PI / 2; m.position.set(side * W / 2, H / 2, D / 2); });
  // A trade's own floor (its picture, at its own repeat: a stretch of it is two metres across).
  if (under) { const m = g.getObjectByName("shop-floor"), P = m.geometry.attributes.uv, U = under.geometry.attributes.uv, span = Math.max(...U.array) - Math.min(...U.array); for (let i = 0; i < P.count; i += 1) P.setXY(i, P.getX(i) * W / 2 * span, P.getY(i) * D / 2 * span); const c = under.geometry.attributes.color, mat = under.material.clone(); mat.vertexColors = false; if (c) mat.color = new THREE.Color(c.getX(0), c.getY(0), c.getZ(0)); mat.side = THREE.DoubleSide; m.material = mat; }
  // The way in from a door in a bay: its floor, its sides and its ceiling, as far as the room.
  if (F.entry) {
    const w = Math.max(1, door.width || 1) + 0.3, d = F.entry + 0.03, x = F.doorX;
    plane("shop-floor", 0x8a6f55, w, d, (m) => { m.rotation.x = -Math.PI / 2; m.position.set(x, 0, -F.entry / 2); });
    plane("shop-ceiling", 0xf4f2ee, w, d, (m) => { m.rotation.x = Math.PI / 2; m.position.set(x, 2.6, -F.entry / 2); });
    for (const side of [-1, 1]) plane("shop-side", 0xd3cbbd, d, 2.6, (m) => { m.rotation.y = -side * Math.PI / 2; m.position.set(x + side * w / 2, 1.3, -F.entry / 2); });
  }
  if (trade.kitchen) {
    const service = restaurantService(R, trade.kitchen); plan = planRestaurant({ width: W, depth: D, doorX: F.doorX }, service);
    fixtures = restaurantScene(THREE, plan, { doc, name: trade.name, finish: restaurantLook(trade.name, trade.kitchen, service.style, seed), shellEnabled: false, dining: kit?.O ? (["cafe", "bakery"].includes(trade.kitchen) ? "cafe" : true) : false });
    // (Its tables, chairs and the food on them: models, dining-kit.mjs.)
    if (kit?.O) {
      dining = planDining(plan, trade.kitchen, kit.O, R, seed);
      const lot = furnishDining(THREE, dining, kit);
      if (lot.userData.missing.length) console.warn("a restaurant's pieces are not in:", trade.name, lot.userData.missing.join(", "));
      g.add(lot);
    }
  } else {
    if (plan.kit) {
      const lot = furnishStore(THREE, plan, kit);
      if (lot.userData.missing.length) console.warn("a shop's pieces are not in:", trade.name, lot.userData.missing.join(", "));
      g.add(lot);
      if (doc && trade.name) nameBoards(THREE, plan, g, trade.name, doc);
    } else fixtures = storeFixtures(THREE, plan, { seed, stock: true, wear: true });
  }
  // (The page draws them unlit, shaded by hand; here they are lit as everything else is.)
  const lit = new Map();
  fixtures?.traverse((o) => {
    if (!o.isMesh) return;
    const was = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!lit.has(was)) lit.set(was, new THREE.MeshStandardMaterial({ color: was.color?.clone?.() ?? 0xffffff, map: was.map || null, roughness: 0.75, side: was.side, transparent: was.transparent, opacity: was.opacity }));
    o.material = lit.get(was);
    o.userData = { ...o.userData, surface: "furnishing:shop" };
  });
  if (fixtures) g.add(fixtures);
  g.updateMatrixWorld(true);
  const at = (u, v) => [+(F.x + F.nx * u + F.nz * v).toFixed(2), +(y + H - 0.4).toFixed(2), +(F.z + F.nz * u - F.nx * v).toFixed(2)];
  // (Where the building's whole depth puts them, as server/live/shop-room.mjs lampsOf looks for them; none behind a back wall.)
  const n = Math.max(1, Math.round(whole / 7));
  return { group: g, frame: F, trade, plan, dining, lights: Array.from({ length: n }, (_, i) => whole * (i + 0.5) / n).filter((u) => u < D - 0.3).map((u) => at(u, 0)) };
}

//: The shop's own name on the boards its pieces have for one (trade-pieces.mjs TRADE_SIGNS): gold on dark, one picture for them all.
function nameBoards(THREE, plan, g, name, doc) {
  let made = null;
  for (const f of plan.fixtures) for (const b of (f.piece && TRADE_SIGNS[f.piece]) || []) {
    if (!made) {
      const c = doc.createElement("canvas"), x = (c.width = 1024, c.height = 200, c.getContext("2d")); if (!x?.measureText) return;
      x.fillStyle = "#16242c"; x.fillRect(0, 0, 1024, 200); x.strokeStyle = "#c9a158"; x.lineWidth = 5; x.strokeRect(12, 12, 1000, 176); x.fillStyle = "#ecd9ab"; x.textAlign = "center"; x.textBaseline = "middle";
      let px = 104; const font = () => (x.font = `600 ${px}px Georgia, serif`); font(); while (px > 30 && x.measureText(name).width > 930) { px -= 4; font(); }
      x.fillText(name, 512, 104);
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; made = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
    }
    // (The models are turned about as they are loaded: store-kit.mjs ``face``.)
    const w = Math.min(b.size[0], b.size[1] * 5.12), m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 5.12), made), c = Math.cos(f.yaw), s = Math.sin(f.yaw), u = -b.at[0], v = -b.at[2] - 0.006;
    m.name = "shop-name"; m.userData.surface = "furnishing:shop"; m.position.set(f.x + u * c + v * s, b.at[1], f.z - u * s + v * c); m.rotation.y = f.yaw + Math.PI; g.add(m);
  }
}

//: Every model the shops and the restaurants are furnished with, to be waited for (``await kit.all()``)
//: before the first shopRoom. ``O``: docs/city/objects.json, for the dishes.
export function roomKit(THREE, R, O, { loadModel, asset }) {
  const kinds = Object.keys(R.stores.kinds).filter((k) => hasKitchen(R, k));
  return Object.assign(storeKit(THREE, { loadModel, asset, more: { ...DINING_PIECES, ...dishPieces(O, R, kinds) } }), { O });
}
