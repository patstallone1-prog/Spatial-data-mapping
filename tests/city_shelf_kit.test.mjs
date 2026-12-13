// A shop's shelf units (docs/city/shelf-kit.mjs): Poly Haven's CC0 steel rack, steel-and-board
// unit and bookcase in place of white box shelving, one instanced mesh a model a room, and real
// products on their boards in place of a coloured box each -- within the room's old draw calls.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "../docs/vendor/three-0.160.0/three.module.min.js";

import { aisleMap } from "../docs/city/aisles.mjs";
import { loadRules } from "../docs/city/core.mjs";
import { SHELF_MODELS, STORE_DIR, shelfKit, shelfLevels, shelfModelFor, shelfUnits } from "../docs/city/shelf-kit.mjs";
import { itemSize, sectionsFor, shortRange, stockShelves, stockTriangles } from "../docs/city/shelf-stock.mjs";
import { STORE_STOCK, planStore, storeFixtures } from "../docs/city/store-room.mjs";
import { roomBudget } from "../tools/dev/store_room_budget.mjs";

const at = (p) => new URL(`../docs/${p}`, import.meta.url);
const MAN = JSON.parse(readFileSync(at("city/models/store/models.json"))).models;
const R = loadRules(JSON.parse(readFileSync(at("city/rules.json")))), O = JSON.parse(readFileSync(at("city/objects.json")));
const { aisleOf, displayOf } = aisleMap(R);
const sellsOf = (kind) => R.stores.kinds[kind].items.filter((id) => R.items[id] && !R.items[id].service && !R.items[id].parcel);
const sizeOf = (id) => itemSize(O, R, id);
const stockOf = (plan, kind, seed = 3) => stockShelves(plan, sectionsFor(plan, sellsOf(kind), aisleOf, (id) => Boolean(sizeOf(id)), { objects: O, sizeOf, seed }), sizeOf, (id) => displayOf[id]);
//: A loader that answers with a mesh (as the page's GLTFLoader would), and says what it was asked for.
const loader = (urls = []) => ({ loadModel: async (url) => { urls.push(url); const s = new THREE.Group(); s.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial())); return { scene: s }; }, asset: (p) => `/${p}` });

test("three small CC0 shelf models: one material, one small picture, meshopt, the sizes the layout uses", () => {
  assert.deepEqual(Object.keys(MAN).sort(), Object.keys(SHELF_MODELS).sort());
  for (const [name, m] of Object.entries(SHELF_MODELS)) {
    const row = MAN[name], file = at(`${STORE_DIR}${m.file}`);
    assert.equal(row.license, "CC0-1.0");
    assert.match(row.page, /^https:\/\/polyhaven\.com\/a\//);
    assert.equal(row.file, m.file);
    assert.deepEqual(row.size_m, [m.w, m.h, m.d], `${name}: the size`);
    assert.deepEqual(row.levels_m, m.levels, `${name}: the boards`);
    assert.ok(row.triangles <= 1500 && row.texture_px <= 512, `${name}: ${row.triangles} triangles`);
    assert.ok(statSync(file).size <= 150_000 && statSync(file).size === row.bytes, `${name}: ${statSync(file).size} bytes`);
    const buf = readFileSync(file), json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
    assert.equal(json.materials.length, 1);
    assert.deepEqual(json.images.map((i) => i.mimeType), ["image/webp"]);
    assert.ok(json.extensionsUsed.includes("EXT_meshopt_compression"));
    assert.equal(json.meshes.length, 1); assert.equal(json.meshes[0].primitives.length, 1);
    assert.ok(m.levels.every((y, i) => i === 0 || y > m.levels[i - 1] + 0.2) && Math.abs(m.levels.at(-1) - m.h) < 0.02, `${name}: boards up to its top`);
  }
});

test("which model a fixture is, cut into units near the model's width, its boards at the stretched heights", () => {
  assert.equal(shelfModelFor("gondola"), "gondola");
  assert.equal(shelfModelFor("shelf"), "wall-shelf");
  assert.equal(shelfModelFor("pegboard"), "wall-shelf");
  assert.equal(shelfModelFor("stocked", "hardware"), "wall-shelf");
  assert.equal(shelfModelFor("bookshelf"), "bookcase");
  assert.equal(shelfModelFor("stocked", "books"), "bookcase", "a bookshop's back wall is bookcases");
  for (const role of ["chiller", "rail", "display_table", "till", "backbar"]) assert.equal(shelfModelFor(role), null, role);
  const aisle = shelfUnits("gondola", 2.4, 0.9, 1.5);
  assert.equal(aisle.length, 2, "a 2.4 m aisle unit is two racks");
  for (const u of aisle) {
    assert.ok(Math.abs(u.w - 1.2) < 1e-9 && Math.abs(u.sx * SHELF_MODELS.gondola.w - 1.2) < 1e-9 && Math.abs(u.sy * SHELF_MODELS.gondola.h - 1.5) < 1e-9);
    assert.ok(u.sx > 0.75 && u.sx < 1.4 && u.sz <= 1.25 + 1e-9, "not stretched out of shape");
  }
  assert.ok(Math.abs(aisle[0].x + 0.6) < 1e-9 && Math.abs(aisle[1].x - 0.6) < 1e-9);
  assert.equal(shelfUnits("wall-shelf", 1.0, 0.45, 2.0).length, 1);
  assert.equal(shelfUnits("wall-shelf", 7.4, 0.45, 2.0).length, 6, "a run across the back");
  // Deeper than the model stretches: stood at the back of its fixture.
  const deep = shelfUnits("wall-shelf", 2.4, 0.9, 2.2)[0];
  assert.ok(deep.d < 0.9 && Math.abs(deep.z - (0.9 - deep.d) / 2) < 1e-9);
  const lv = shelfLevels("gondola", 1.5), all = shelfLevels("gondola", 1.5, { top: true });
  assert.equal(lv.length, SHELF_MODELS.gondola.levels.length - 1); assert.equal(all.length, lv.length + 1);
  assert.ok(Math.abs(all.at(-1).y - 1.5) < 0.01, "the top board at the unit's height");
  for (const [i, L] of lv.entries()) assert.ok(L.clear > 0.2 && L.y + L.clear < all[i + 1].y, "clear of the board above");
});

test("every trade's shelving has shelf slots on its units' boards, inside the room, and tables their two sides", () => {
  for (const [kind, w, d] of [["pharmacy", 8, 12], ["hardware", 8, 12], ["books", 6, 10], ["general", 6, 10], ["electronics", 6, 10], ["convenience", 6, 10], ["bank", 8, 10]]) {
    const p = planStore({ width: w, depth: d, doorX: 0 }, kind);
    assert.ok(p.shelves?.length, `${kind}: slots`);
    assert.equal(Boolean(p.stock), !["grocery", "corner"].includes(p.program), `${kind}: a short range unless a grocer`);
    for (const sh of p.shelves) {
      const f = p.fixtures[sh.fixture];
      assert.ok(Math.abs(sh.x - f.x) <= f.w / 2 + 1e-6 && Math.abs(sh.z - f.z) <= f.d / 2 + 1e-6, `${kind} ${f.role}: on its fixture`);
      assert.ok(sh.len > 0.3 && sh.deep > 0.1 && sh.h > 0.2 && sh.y > 0.1 && sh.y < 2, `${kind} ${f.role}: ${JSON.stringify(sh)}`);
      assert.notEqual(f.role, "stock_shelf", "the stock room's shelves are left bare");
      const model = shelfModelFor(f.role, p.program);
      if (model) assert.ok(shelfLevels(model, f.role === "gondola" ? 1.5 : f.role === "dispensary" ? 2.2 : 2.0, { top: true }).some((L) => Math.abs(L.y - sh.y) < 1e-9), `${kind} ${f.role}: on a board of the model`);
    }
    // An aisle unit is stocked from both sides: each face's goods at its own edge, facing out.
    for (const [i, f] of p.fixtures.entries()) if (f.role === "gondola") {
      const mine = p.shelves.filter((s) => s.fixture === i), out = (s) => (s.x - f.x) * -Math.sin(s.yaw) + (s.z - f.z) * -Math.cos(s.yaw);
      assert.equal(new Set(mine.map((s) => s.yaw)).size, 2, `${kind}: both faces`);
      for (const s of mine) assert.ok(out(s) > 0.1, "each face's goods on its own side, looking out of the unit");
    }
    if (p.fixtures.some((f) => f.role === "display_table") && p.stock) assert.ok(p.shelves.some((s) => s.section === "table"));
  }
});

test("a short range of the trade's own wares with lean models: few draw calls, a capped count, faced on every section", () => {
  for (const [kind, want] of [["pharmacy", ["bandage", "pain_relief", "cold_medicine"]], ["hardware", ["nails", "screws", "light_bulbs", "batteries"]], ["books", ["book", "magazine"]]]) {
    const p = planStore({ width: 8, depth: 12, doorX: 0 }, kind), sells = sellsOf(kind);
    const range = shortRange(p, sells, (id) => Boolean(sizeOf(id)), { objects: O, sizeOf });
    assert.ok(range.length >= 2 && range.length <= STORE_STOCK.skus, `${kind}: ${range.length} products`);
    for (const id of want) assert.ok(range.includes(id), `${kind} shows ${id}: ${range}`);
    for (const id of range) {
      assert.ok(sells.includes(id) && O.items[id]?.asset, `${kind}: ${id} is its own, with a model`);
      assert.ok(stockTriangles(O, id) <= STORE_STOCK.triangles, `${kind}: ${id} is lean`);
      assert.ok(p.shelves.some((sh) => sizeOf(id)[1] <= sh.h + 0.03), `${kind}: ${id} stands on a shelf`);
    }
    const placed = stockOf(p, kind), total = [...placed.values()].reduce((n, l) => n + l.length, 0);
    assert.ok(placed.size <= STORE_STOCK.skus && total > 40 && total <= STORE_STOCK.cap, `${kind}: ${placed.size} products, ${total} placed`);
    // Every stocked section has goods, each standing on its slot's board, inside the room.
    const boards = new Set(p.shelves.map((s) => s.y.toFixed(4)));
    for (const list of placed.values()) for (const q of list) assert.ok(Math.abs(q.x) < 4 && q.z > 0 && q.z < 12 && (q.hook || [...boards].some((y) => q.y >= Number(y) - 1e-3 && q.y < Number(y) + 0.45)), JSON.stringify(q));
    for (const sec of new Set(p.shelves.map((s) => s.section))) {
      const mine = p.shelves.filter((s) => s.section === sec);
      assert.ok([...placed.values()].flat().some((q) => mine.some((s) => Math.hypot(q.x - s.x, q.z - s.z) < s.len / 2 + s.deep)), `${kind}: goods on the ${sec} shelves`);
    }
  }
  // The same shop, the same range; a hammer (500 triangles at its lowest) and a made-up dish are not shelf stock.
  const p = planStore({ width: 8, depth: 12, doorX: 0 }, "hardware");
  assert.deepEqual([...stockOf(p, "hardware", 9).keys()].sort(), [...stockOf(p, "hardware", 9).keys()].sort());
  assert.ok(stockTriangles(O, "hammer") > STORE_STOCK.triangles && stockTriangles(O, "burger_fries") === Infinity && stockTriangles(O, "no_such_thing") === Infinity);
  // A grocer's and a corner store's range is not cut short.
  const corner = planStore({ width: 6, depth: 10, doorX: 0 }, "convenience");
  assert.equal(corner.stock, undefined);
  assert.ok(stockOf(corner, "convenience").size > STORE_STOCK.skus);
});

test("the shelving is one instanced mesh a model once the kit has them; boxes until then; no coloured stand-ins where real stock goes", async () => {
  const plan = planStore({ width: 8, depth: 12, doorX: 0 }, "pharmacy"), urls = [], ctx = loader(urls);
  const count = (g) => { let boxes = 0, meshes = 0; g.traverse((o) => { if (o.isInstancedMesh) { meshes += 1; if (!/^store-shelves/.test(o.name)) boxes += o.count; } }); return { boxes, meshes }; };
  assert.equal(storeFixtures.shelvesSettled(THREE, ctx), false, "asked for, not in yet");
  const early = storeFixtures(THREE, plan, { seed: 5, shelfModels: ctx, stock: true });
  assert.equal(early.userData.shelfModels, false);
  assert.ok(!early.children.some((c) => /^store-shelves/.test(c.name)), "built before the models: box shelving, and it stays so");
  assert.equal(await storeFixtures.shelvesLoaded(THREE, ctx), true);
  assert.equal(storeFixtures.shelvesSettled(THREE, ctx), true);
  assert.deepEqual(urls.sort(), Object.values(SHELF_MODELS).map((m) => `/${STORE_DIR}${m.file}`).sort(), "each model fetched once");
  assert.equal(shelfKit(THREE, ctx), shelfKit(THREE, ctx), "one kit a loader");
  const fx = storeFixtures(THREE, plan, { seed: 5, shelfModels: ctx, stock: true });
  assert.equal(fx.userData.shelfModels, true);
  const shelves = fx.children.filter((c) => /^store-shelves/.test(c.name));
  assert.deepEqual(shelves.map((c) => c.name).sort(), ["store-shelves:gondola", "store-shelves:wall-shelf"]);
  const kit = shelfKit(THREE, ctx).models();
  for (const m of shelves) {
    assert.ok(m.isInstancedMesh && m.userData.shared, "the model is every room's: a room's disposal keeps it");
    const name = m.name.split(":")[1];
    assert.equal(m.geometry, kit[name].geometry); assert.equal(m.material, kit[name].material);
    assert.ok(m.geometry.attributes.position.array instanceof Float32Array && m.geometry.userData.shared);
    const want = plan.fixtures.reduce((n, f) => n + (shelfModelFor(f.role, plan.program) === name ? shelfUnits(name, Math.max(f.w, f.d), Math.min(f.w, f.d), 2).length : 0), 0);
    assert.equal(m.count, want, `${name}: a unit for every stretch of every fixture`);
  }
  // A wall unit stands on the floor at its fixture, stretched to it.
  const wall = shelves.find((m) => m.name.endsWith("wall-shelf")), f0 = plan.fixtures.find((f) => f.role === "shelf"), M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
  let found = false;
  for (let i = 0; i < wall.count; i += 1) { wall.getMatrixAt(i, M); M.decompose(P, Q, S); if (Math.hypot(P.x - f0.x, P.z - f0.z) < 0.05) { found = true; assert.ok(Math.abs(P.y) < 1e-9 && Math.abs(S.y * SHELF_MODELS["wall-shelf"].h - 2) < 1e-6 && Math.abs(S.x * SHELF_MODELS["wall-shelf"].w - f0.d) < 1e-6); } }
  assert.ok(found);
  // The models take the place of the box shelving and, with real stock, of every coloured box.
  const standIns = count(storeFixtures(THREE, plan, { seed: 5, stock: false })), boxed = count(early), modelled = count(fx);
  assert.ok(modelled.boxes < boxed.boxes && boxed.boxes < standIns.boxes / 3, `${modelled.boxes} < ${boxed.boxes} < ${standIns.boxes} / 3 boxes`);
  assert.ok(modelled.meshes <= count(storeFixtures(THREE, plan, { seed: 5, stock: false })).meshes - 6, "fewer draw calls than the box shelving with its eight colours of goods");
  // A shop with nothing modelled to show keeps tidy stand-ins, on the models' boards.
  assert.ok(count(storeFixtures(THREE, plan, { seed: 5, shelfModels: ctx, stock: false })).boxes > modelled.boxes + 100);
  // A compressed model's places are whole numbers under a node that scales them back: the kit
  // hands out the geometry in metres (an instanced mesh has no such node).
  const packed = { loadModel: async () => { const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Int16Array([-32767, -32767, -32767, 32767, 32767, 32767, 32767, -32767, 0]), 3, true)); geo.setIndex([0, 1, 2]); const node = new THREE.Group(); node.scale.setScalar(1.05); node.position.set(0, 1.05, 0); node.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial())); const s = new THREE.Group(); s.add(node); return { scene: s }; }, asset: (p) => p };
  await storeFixtures.shelvesLoaded(THREE, packed);
  const box = shelfKit(THREE, packed).models().gondola.geometry.boundingBox;
  assert.ok(Math.abs(box.min.y) < 1e-4 && Math.abs(box.max.y - 2.1) < 1e-4 && Math.abs(box.max.x - 1.05) < 1e-4, JSON.stringify(box));
  // A loader that fails: settled all the same, and the room keeps its boxes.
  const bad = { loadModel: async () => { throw new Error("offline"); }, asset: (p) => p }, warn = console.warn; console.warn = () => {};
  try { assert.equal(await storeFixtures.shelvesLoaded(THREE, bad), false); } finally { console.warn = warn; }
  assert.equal(storeFixtures.shelvesSettled(THREE, bad), true);
  assert.equal(storeFixtures(THREE, plan, { seed: 5, shelfModels: bad }).userData.shelfModels, false);
});

test("the budget: a pharmacy's and a hardware store's room within the draw calls they had (tools/dev/store_room_budget.mjs)", async () => {
  // Before (2026-12-13, the box shelving): pharmacy 8 x 12 m 19 draws, 7,188 triangles (no real
  // stock); hardware 8 x 12 m 52 draws, 93,245 triangles (its back wall at the models' near tier).
  const pharmacy = await roomBudget("pharmacy", 8, 12), hardware = await roomBudget("hardware", 8, 12);
  assert.equal(pharmacy.shelf_models, 2); assert.equal(hardware.shelf_models, 2);
  assert.ok(pharmacy.total.draws <= 19 + 2, `pharmacy: ${pharmacy.total.draws} draws`);
  assert.ok(hardware.total.draws <= 52 + 2 && hardware.total.draws <= 24, `hardware: ${hardware.total.draws} draws`);
  assert.ok(pharmacy.stock.skus <= 8 && pharmacy.stock.instances <= STORE_STOCK.cap && hardware.stock.instances <= STORE_STOCK.cap);
  // (Real products cost triangles a coloured box did not: held to a few hundred lean models.)
  assert.ok(pharmacy.total.triangles <= 65_000, `pharmacy: ${pharmacy.total.triangles} triangles`);
  assert.ok(hardware.total.triangles <= 93_245 * 0.6, `hardware: ${hardware.total.triangles} triangles`);
  assert.ok(!pharmacy.back_rows && !hardware.back_rows, "no second, near-tier stock across the back");
});

test("the tool that made the models names its sources and writes each of the kit's files (tools/dev/build_store_shelves.mjs)", () => {
  const tool = readFileSync(new URL("../tools/dev/build_store_shelves.mjs", import.meta.url), "utf8");
  const made = JSON.parse(readFileSync(new URL("../docs/city/models/store/models.json", import.meta.url), "utf8"));
  assert.match(tool, /docs\/city\/models\/store/);
  for (const name of ["gondola", "wall-shelf", "bookcase"]) assert.ok(tool.includes(name), `the tool writes ${name}`);
  assert.match(JSON.stringify(made), /CC0/);
});
