// What a home can be furnished with in the game (docs/217-home-editor.md): the pieces the interior engine furnishes homes
// with, each one model of its own, standing on its base's middle in metres, its pictures no wider than PIXELS. Which, and what
// each is called, is tools/unreal/home-pieces.json, which the live city's helper reads (server/live/home-editor.mjs); the
// models go to a folder that home_pieces_setup.py brings into Unreal.
//
//   node tools/unreal/home_pieces.mjs <library.json> <home-kit.mjs> <out dir> [--plan <house.json(.gz)>,...] [--most 11] [--list]
//
// library.json: the interior library (the store's interior-library index); docs/interior-assets is read from this tree. Those of
// --plan (the homes a new player is given) are always in it. A model that is here already is not made again.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)), STORE = new URL("../../", JSON.parse(readFileSync(path.join(ROOT, "docs/city/npc-voices.json"), "utf8")).origin).href, PIXELS = 512, TRIANGLES = 24_000;
//: The kinds there are, as they are called, in the order of the list. ``of``: the library's own words for them.
export const KINDS = {
  sofa: "Sofa", armchair: "Armchair", ottoman: "Footstool", bench: "Bench", coffee_table: "Coffee table", side_table: "Side table", tv_stand: "TV stand", television: "Television", bookshelf: "Bookshelf", sideboard: "Sideboard",
  dining_table: "Dining table", dining_chair: "Chair", bar_stool: "Bar stool", bed: "Bed", nightstand: "Nightstand", dresser: "Dresser", wardrobe: "Closet", desk: "Desk", office_chair: "Desk chair", filing_cabinet: "Filing cabinet",
  rug: "Rug", floor_lamp: "Floor lamp", table_lamp: "Table lamp", ceiling_lamp: "Ceiling lamp", wall_art: "Picture", mirror: "Mirror", wall_clock: "Wall clock", table_clock: "Clock", plant: "Plant", plant_small: "Small plant", vase: "Vase", candle: "Candle", globe: "Globe", cushion: "Cushion",
  counter: "Kitchen counter", sink_counter: "Kitchen sink", cooker: "Stove", refrigerator: "Fridge", microwave: "Microwave", toaster: "Toaster", kettle: "Kettle", coffee_maker: "Coffee maker", knife_block: "Knife block", cutting_board: "Cutting board", pan: "Pan", bowl: "Bowl", plate: "Plate", mug: "Mug", bottle: "Bottle",
  toilet: "Toilet", bath_sink: "Bathroom sink", bathtub: "Bathtub", towel: "Towel", washing_machine: "Washing machine", clothes_dryer: "Dryer", laundry_basket: "Laundry basket", trash_can: "Trash can", clothes_rack: "Clothes rack", coat_rack: "Coat rack", shoe_rack: "Shoe rack", umbrella_stand: "Umbrella stand",
  piano: "Piano", guitar: "Guitar", laptop: "Laptop", computer_monitor: "Monitor", radio: "Radio", telephone: "Telephone", book: "Books", box: "Box", basket: "Basket", toy_box: "Toy box", teddy_bear: "Teddy bear", pet_bed: "Pet bed", fan: "Fan", remote: "Remote control", fire_extinguisher: "Fire extinguisher",
};
//: Another library's word for one of them.
const ALSO = { picture: "wall_art", waste_bin: "trash_can", floor_plant_pot: "plant" };
//: Of these a few are enough: nobody chooses among twelve toasters.
const FEW = new Set(["remote", "fire_extinguisher", "pan", "bowl", "plate", "mug", "bottle", "toaster", "kettle", "microwave", "coffee_maker", "knife_block", "cutting_board", "towel", "telephone", "box", "basket", "toy_box", "teddy_bear", "fan", "globe", "table_clock", "candle", "book", "computer_monitor", "umbrella_stand", "filing_cabinet", "radio"]);
//: Turned half round where its back is at its front (docs/inferred-interiors/renderer.mjs furnish does the same as it draws them).
const SEATS = new Set(["bed", "sofa", "armchair", "dining_chair", "office_chair"]);
const FREE = /^(CC0-1\.0|CC-BY-4\.0|project)$/;

//: Made for some other game or place: not in anybody's home.
const UNFIT = /ghostbuster|proton|minecraft|fnaf|neighbou?r|\borc\b|cyberpunk|grimoire|bomb|dirty|horror|blood|hangar|recaro|blissey|armou?red|public|street|church|chalice|amazon|garbage|military|electronic panel|disk expansion|zombie|apocal|broken|burn|trashed|ruin|medieval|fantasy|alien|garden bed|\bcity\b|scroll|proton|dungeon|pirate|toilet paper/i;
//: What a model is called: its kind, with what its maker's own title says of it that is worth saying.
const SAYS = ["old", "antique", "vintage", "retro", "modern", "classic", "victorian", "chesterfield", "industrial", "ornate", "painted", "rustic", "small", "large", "tall", "low", "round", "oval", "black", "white", "blue", "red", "green", "yellow", "pink", "brown", "grey", "gray", "gold", "brass", "leather", "velvet", "wooden", "wood", "oak", "walnut", "metal", "steel", "glass", "marble", "wicker", "ceramic", "digital", "acoustic", "electric", "persian", "japanese", "monstera", "cactus"];
export function called(a, role) {
  const words = `${/^(objaverse:)/.test(a.id) ? "" : a.id.replace(/[A-Z]/g, " $&")} ${String(a.attribution || "").split(" by ")[0]}`.toLowerCase().split(/[^a-z]+/), says = [...new Set(words.filter((w) => SAYS.includes(w)))].map((w) => (w === "wood" ? "wooden" : w === "grey" ? "gray" : w)).filter((w, i, l) => l.indexOf(w) === i).slice(0, 2);
  const kind = KINDS[role], whole = says.length ? `${says.join(" ")} ${/^TV/.test(kind) ? kind : kind.toLowerCase()}` : kind; return whole[0].toUpperCase() + whole.slice(1);
}
export const meshName = (id) => `home_${String(id).toLowerCase().replace(/^objaverse:/, "o").replace(/[^a-z0-9]+/g, "_").slice(0, 40)}`;

//: The chosen: everything of the plan's, then the library's best of each kind up to ``most``.
export function choose(assets, { most = 11, always = new Set(), had = new Set() } = {}) {
  const by = new Map(); for (const a of assets) { const role = ALSO[a.role] || a.role; if (!KINDS[role] || (!always.has(a.id) && UNFIT.test(`${a.id} ${a.attribution}`)) || !a.model || !FREE.test(a.license) || !a.dimensions_m?.every((v) => v > 0)) continue; if (!by.has(role)) by.set(role, new Map()); if (!by.get(role).has(a.id)) by.get(role).set(a.id, { ...a, role }); }
  const out = [], rank = (a) => (always.has(a.id) ? 0 : /^spawn_home/.test(a.id) ? 1 : 2) * 1e9 + (a.triangles || 20_000);
  for (const [role, all] of by) { const list = [...all.values()].sort((a, b) => rank(a) - rank(b)), n = FEW.has(role) ? Math.min(5, most) : most; out.push(...list.filter((a, i) => always.has(a.id) || had.has(a.id) || i < n)); }
  return out;
}

async function tools() {
  const [{ NodeIO }, { ALL_EXTENSIONS }, { MeshoptSimplifier, MeshoptDecoder }, F, { default: sharp }] = await Promise.all([import("@gltf-transform/core"), import("@gltf-transform/extensions"), import("meshoptimizer"), import("@gltf-transform/functions"), import("sharp")]);
  await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
  return { io: new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }), S: MeshoptSimplifier, F, sharp };
}
//: One piece: every part baked into one mesh, as wide, high and deep as the library says it is, on the middle of its base.
async function make({ io, S, F, sharp }, bytesOrPath, a, out) {
  const doc = typeof bytesOrPath === "string" ? await io.read(bytesOrPath) : await io.readBinary(bytesOrPath), root = doc.getRoot(), scene = root.getDefaultScene() || root.listScenes()[0];
  for (const q of root.listAnimations()) q.dispose(); for (const q of root.listSkins()) q.dispose();
  for (const s of root.listScenes()) if (s !== scene) s.dispose();
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { for (const t of p.listTargets()) p.removeTarget(t); if (p.getMode() !== 4) p.dispose(); }
  for (const e of root.listExtensionsUsed()) if (/meshopt|webp|draco|quantization/i.test(e.extensionName)) e.dispose();
  if (root.listExtensionsUsed().some((e) => /SpecularGlossiness/.test(e.extensionName))) await doc.transform(F.metalRough());
  // (What the city's own furniture is drawn with in Unreal is the picture, its colour, how rough and how metal: surfaces_setup.py look.)
  for (const m of root.listMaterials()) { const mr = m.getMetallicRoughnessTexture(); if (mr) { m.setMetallicRoughnessTexture(null); m.setMetallicFactor(0); m.setRoughnessFactor(0.7); } m.setNormalTexture(null).setOcclusionTexture(null).setEmissiveTexture(null); }
  await doc.transform(F.dequantize(), F.prune(), F.flatten());
  for (const n of root.listNodes()) if (n.getMesh()) { const m = n.getMesh().listParents().filter((q) => q.propertyType === "Node").length > 1 ? n.getMesh().clone() : n.getMesh(); if (m !== n.getMesh()) { for (const p of m.listPrimitives()) { m.removePrimitive(p); const c = p.clone(); for (const k of c.listSemantics()) c.setAttribute(k, c.getAttribute(k).clone()); if (c.getIndices()) c.setIndices(c.getIndices().clone()); m.addPrimitive(c); } n.setMesh(m); } F.transformMesh(m, n.getWorldMatrix()); n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
  await doc.transform(F.join({ keepNamed: false }), F.prune());
  const count = () => root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((t, p) => t + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0), had = count();
  if (had > TRIANGLES) await doc.transform(F.weld(), F.simplify({ simplifier: S, ratio: TRIANGLES / had, error: 0.02 }));
  const b = F.getBounds(scene), size = b.max.map((v, i) => Math.max(1e-4, v - b.min[i])), mid = [(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2], k = a.dimensions_m.map((v, i) => v / size[i]);
  let turn = 1;
  if (SEATS.has(a.role)) { let n = 0, z = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { const P = p.getAttribute("POSITION"), v = []; for (let i = 0; i < P.getCount(); i += 1) { P.getElement(i, v); if (v[1] > b.min[1] + 0.75 * size[1]) { z += v[2] - mid[2]; n += 1; } } } if (n && z / n > 0.02 * size[2]) turn = -1; }
  for (const m of root.listMeshes()) F.transformMesh(m, [k[0] * turn, 0, 0, 0, 0, k[1], 0, 0, 0, 0, k[2] * turn, 0, -mid[0] * k[0] * turn, -mid[1] * k[1], -mid[2] * k[2] * turn, 1]);
  const seen = root.listMeshes(); seen.forEach((m, i) => m.setName(i ? `${a.mesh}_${i}` : a.mesh)); root.listNodes().forEach((n) => { if (n.getMesh()) n.setName(n.getMesh().getName()); });
  await doc.transform(F.textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [PIXELS, PIXELS], quality: 86 }), F.prune());
  for (const t of root.listTextures()) if (t.getMimeType() !== "image/jpeg") t.setImage(new Uint8Array(await sharp(t.getImage()).resize(PIXELS, PIXELS, { fit: "inside", withoutEnlargement: true }).png().toBuffer())).setMimeType("image/png");
  for (const e of root.listExtensionsUsed()) if (/webp|basisu/i.test(e.extensionName)) e.dispose();
  // (One mesh in the file: what is left apart, by its node, is put in the first.)
  const first = seen[0]; for (const m of seen.slice(1)) { for (const p of m.listPrimitives()) { m.removePrimitive(p); first.addPrimitive(p); } for (const n of root.listNodes()) if (n.getMesh() === m) n.dispose(); m.dispose(); }
  await io.write(out, doc); return { triangles: Math.round(count()), turned: turn < 0 };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; }, plan = opt("--plan"), most = Number(opt("--most")) || 11, list = args.includes("--list"); if (list) args.splice(args.indexOf("--list"), 1);
  const [library, kit, out] = args; if (!out) { console.error("home_pieces.mjs <library.json> <home-kit.mjs> <out dir> [--plan house] [--most n] [--list]"); process.exit(2); }
  const { HOME_KIT } = await import(pathToFileURL(path.resolve(kit))), always = new Set();
  if (plan) for (const file of plan.split(",")) { const { asDrawn } = await import("../../server/live/home-plan.mjs"), raw = readFileSync(file); for (const s of asDrawn(JSON.parse(file.endsWith(".gz") ? gunzipSync(raw) : raw)).storeys) for (const o of s.objects) always.add(o.asset.id); }
  //: What is in the game already stays, under the name it was given (home_cards.mjs looks at each and names it by what is seen).
  const LIST = path.join(ROOT, "tools/unreal/home-pieces.json"), had = existsSync(LIST) ? JSON.parse(readFileSync(LIST, "utf8")).pieces : {};
  const all = [...JSON.parse(readFileSync(library, "utf8")).assets, ...JSON.parse(readFileSync(path.join(ROOT, "docs/interior-assets/manifest.json"), "utf8")).assets, ...HOME_KIT.map((a) => ({ ...a, license: "project", attribution: "the owner's Spawn world", source: "https://www.spawn.co/" }))];
  const chosen = choose(all, { most, always, had: new Set(Object.keys(had)) }).map((a) => ({ ...a, mesh: meshName(a.id) })), pieces = {}, left = [], T = list ? null : await tools(); mkdirSync(out, { recursive: true });
  for (const [i, a] of chosen.entries()) {
    const file = path.join(out, `${a.mesh}.glb`);
    try {
      if (!list && !existsSync(file)) {
        let from = path.join(ROOT, "docs/interior-assets", a.model); if (a.model.startsWith("/store/")) { const r = await fetch(new URL(a.model.slice(1).replace(/^store\//, ""), STORE)); if (!r.ok) throw new Error(`HTTP ${r.status}`); from = new Uint8Array(await r.arrayBuffer()); }
        const r = await make(T, from, a, file); if (i % 20 === 0) console.log(i, chosen.length, a.mesh, r.triangles);
      }
      pieces[a.id] = { kind: a.role, name: had[a.id]?.name || called(a, a.role), size: a.dimensions_m.map((v) => Math.round(v * 1000) / 1000), mesh: a.mesh, model: a.model, licence: a.license, by: a.attribution || null, source: a.source || null, ...(a.style ? { style: a.style } : {}) };
    } catch (e) { left.push(`${a.id}: ${e.message}`); }
  }
  writeFileSync(path.join(ROOT, "tools/unreal/home-pieces.json"), `${JSON.stringify({ v: 1, kinds: KINDS, pieces }).replace(/("(?:[^"\\]|\\.)*":\{"kind")/g, "\n$1")}\n`);
  console.log(JSON.stringify({ pieces: Object.keys(pieces).length, left }));
}
