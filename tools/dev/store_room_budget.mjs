// What a shop's room costs to draw: its draw calls (one per mesh or instanced mesh) and its
// triangles, counted in node from the room's plan -- the fixtures as store-room.mjs builds them
// (with three itself), and the stock as view.mjs's buildRoom/stockRoom put it there (the same
// shelf-stock.mjs calls; each product at its model's "low" tier, its meshes counted from the GLB).
//
//   node tools/dev/store_room_budget.mjs [kind width depth]...     (default: a pharmacy and a
//                                                                   hardware store, 8 x 12 m)
//
// Not counted: the room's shell, its sign and its two lamps (the same before and after), people.
// ``legacy`` in a row: the room has no shelf slots, so it is counted as buildRoom draws such a
// room -- a counter across it (3 meshes). ``back_rows``: three boards across the back with a run of
// each modelled ware at its NEAR tier, as buildRoom drew them wherever the trade keeps shelves at
// the back until 2026-12-13 (now only in a room with no shelf slots); which, is read from view.mjs.
import { readFileSync } from "node:fs";
import * as THREE from "../../docs/vendor/three-0.160.0/three.module.min.js";
import { loadRules } from "../../docs/city/core.mjs";
import { aisleMap } from "../../docs/city/aisles.mjs";
import { bindingOf } from "../../docs/city/objects.mjs";
import { itemSize, sectionsFor, stockShelves, stockTriangles } from "../../docs/city/shelf-stock.mjs";
import * as room from "../../docs/city/store-room.mjs";

const at = (p) => new URL(`../../docs/${p}`, import.meta.url);
const R = loadRules(JSON.parse(readFileSync(at("city/rules.json")))), O = JSON.parse(readFileSync(at("city/objects.json")));
const { aisleOf, displayOf } = aisleMap(R);
const VIEW = readFileSync(at("city/view.mjs"), "utf8"), ROWS_ALWAYS = /if \(!F\.store \|\| F\.store\.rearShelves\) \[0\.45/.test(VIEW), HOOKS_ONCE = /drawHooks\(g, pegs\)/.test(VIEW);

//: An asset's tier as the kit draws it: its triangles and how many meshes (draws) it is.
const tiers = new Map();
function tierOf(asset, want) {
  const key = `${asset}:${want}`;
  if (tiers.has(key)) return tiers.get(key);
  const a = O.assets[asset], buf = readFileSync(at(`city/models/objects/${a.file}`)), json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
  const names = want === "low" ? ["low", "far", "near"] : ["near"], node = names.map((n) => json.nodes.find((x) => x.name === n)).find(Boolean) || json.nodes[0];
  let meshes = 0;
  const walk = (n) => { if (n.mesh !== undefined) meshes += json.meshes[n.mesh].primitives.length; for (const c of n.children || []) walk(json.nodes[c]); };
  walk(node);
  const t = a.tiers.find((x) => x.node === node.name) || a.tiers[0];
  tiers.set(key, { triangles: t.triangles, meshes: Math.max(1, meshes) });
  return tiers.get(key);
}
function skuCost(sku, want) {
  const b = bindingOf(O, sku);
  if (!b) return null;
  const parts = b.recipe ? [b.recipe.base, ...b.recipe.parts].filter(Boolean).map((p) => p.asset) : [b.asset];
  return parts.map((p) => tierOf(p, want)).reduce((t, c) => ({ triangles: t.triangles + c.triangles, meshes: t.meshes + c.meshes }), { triangles: 0, meshes: 0 });
}

//: The shelf models stood in for by a mesh of their own triangle count (models.json), where the
//: room's code takes them.
let shelfModels = null;
try {
  const man = JSON.parse(readFileSync(at("city/models/store/models.json"))).models;
  const fake = (url) => { const row = Object.values(man).find((m) => url.endsWith(m.file)), g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(row.triangles * 3), 1)); const s = new THREE.Group(); s.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial())); return Promise.resolve({ scene: s }); };
  shelfModels = { loadModel: fake, asset: (p) => p };
} catch { /* (before there were any) */ }

export async function roomBudget(kind, width, depth, { doorX = 0, seed = 5 } = {}) {
  const plan = room.planStore({ width, depth, doorX }, kind);
  const sells = (R.stores.kinds[kind]?.items || []).filter((id, i, all) => all.indexOf(id) === i && R.items[id] && !R.items[id].service && !R.items[id].parcel);
  const sizeOf = (id) => itemSize(O, R, id);
  const placed = plan.shelves?.length ? stockShelves(plan, sectionsFor(plan, sells, aisleOf, (id) => Boolean(sizeOf(id)), { objects: O, sizeOf, seed }), sizeOf, (id) => displayOf[id], { trisOf: (id) => stockTriangles(O, id), seed }) : new Map();
  if (shelfModels && room.storeFixtures.shelvesLoaded) await room.storeFixtures.shelvesLoaded(THREE, shelfModels);
  const fx = room.storeFixtures(THREE, plan, { seed, deskModels: true, shelfModels, stock: placed.size > 0 });
  const out = { kind, program: plan.program, room: `${width} x ${depth} m`, fixtures: { draws: 0, triangles: 0 }, stock: { draws: 0, triangles: 0, skus: 0, instances: 0 }, legacy: !plan.shelves?.length };
  fx.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
    out.fixtures.draws += 1; out.fixtures.triangles += t;
    if (/^store-shelves/.test(o.name)) { out.shelf_models = (out.shelf_models || 0) + 1; out.shelf_units = (out.shelf_units || 0) + o.count; }
  });
  const add = (draws, triangles) => { out.stock.draws += draws; out.stock.triangles += triangles; };
  if (!out.legacy) {
    let hooks = 0, pegged = 0;
    for (const [id, list] of placed) {
      const c = skuCost(id, "low");
      add(c.meshes, c.triangles * list.length); out.stock.skus += 1; out.stock.instances += list.length;
      const n = list.filter((q) => q.hook).length; if (n) { hooks += n; pegged += 1; }
    }
    // (The hooks pegged goods hang from: a six-sided rod, 24 triangles; one mesh a room where
    // stockRoom draws them together, else one a product.)
    if (hooks) add(HOOKS_ONCE ? 1 : pegged, hooks * 24);
  } else add(3, 36);
  {
    if (plan.rearShelves && (out.legacy || ROWS_ALWAYS)) {
      out.back_rows = true;
      const modelled = sells.filter((id) => bindingOf(O, id) && (R.items[id].length_m || 0) <= 0.6);
      for (let row = 0; row < 3; row += 1) {
        add(1, 12);
        const n = Math.max(4, Math.floor((width - 0.8) / 0.32)), mine = modelled.filter((_, i) => i % 3 === row);
        if (!mine.length) { add(1, n * 12); continue; }
        const per = Math.max(1, Math.floor(n / mine.length));
        for (const id of mine.slice(0, n)) { const c = skuCost(id, "near"); add(c.meshes, c.triangles * per); out.stock.skus += 1; out.stock.instances += per; }
      }
    }
  }
  out.total = { draws: out.fixtures.draws + out.stock.draws, triangles: Math.round(out.fixtures.triangles + out.stock.triangles) };
  out.fixtures.triangles = Math.round(out.fixtures.triangles); out.stock.triangles = Math.round(out.stock.triangles);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), cases = [];
  for (let i = 0; i + 2 < a.length; i += 3) cases.push([a[i], Number(a[i + 1]), Number(a[i + 2])]);
  for (const [kind, w, d] of cases.length ? cases : [["pharmacy", 8, 12], ["hardware", 8, 12]]) console.log(JSON.stringify(await roomBudget(kind, w, d)));
}
