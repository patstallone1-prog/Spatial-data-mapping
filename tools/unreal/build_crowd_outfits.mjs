// The app's crowd as people Unreal can wear: dressed outfits cut from its MakeHuman bodies.
//
// The page draws its people from one body a sex (store crowd/<build>/male.glb, female.glb):
// every garment, hair and hat is in that file, and the page shows each person's own (npc-figures
// .mjs, crowdLook) and colours them. Unreal needs a mesh a look, so here each outfit keeps the
// body, its face parts and one of each garment, with the page's own skin and hair pictures and a
// colour for each, and the body's Idle, Walk and Run clips (the three.js Soldier's Mixamo moves).
//
//   node tools/unreal/build_crowd_outfits.mjs <crowd dir | --store> <out dir> [--per-sex 12]
//
// <crowd dir> holds crowd.json, male.glb, female.glb, male/tex, female/tex and skins (the store's
// crowd/<build>/ as it is); --store fetches the build the app shows now (the store's
// crowd/current.json, its origin from docs/asset-map/index.json) into <out dir>/src first, and does
// nothing when the outfits there are already that build's. Writes <out dir>/<sex>_<nn>.glb and
// outfits.json.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { coverMask } from "../../docs/city/npc-figures.mjs";

let [crowdDir, outDir] = process.argv.slice(2);
const flag = (name, d) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : d; };
const PER_SEX = Number(flag("--per-sex", 12));
if (!crowdDir || !outDir) { console.error("usage: node build_crowd_outfits.mjs <crowd dir> <out dir> [--per-sex 12]"); process.exit(2); }
mkdirSync(outDir, { recursive: true });
let build = null;
if (crowdDir === "--store") {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const origin = JSON.parse(readFileSync(resolve(repo, "docs/asset-map/index.json"), "utf8")).origin;
  const at = `${origin.replace(/\/$/, "")}/crowd/`;
  const current = await (await fetch(`${at}current.json`, { cache: "no-store" })).json();
  build = current.build;
  if (!/^[0-9a-f]{6,64}$/.test(build || "")) throw new Error(`crowd/current.json names no build (${build})`);
  const done = resolve(outDir, "outfits.json");
  const was = existsSync(done) ? JSON.parse(readFileSync(done, "utf8")) : null;
  if (was && was.build === build && was.merged && was.whole) {
    console.log(JSON.stringify({ build, kept: true }));
    process.exit(0);
  }
  crowdDir = resolve(outDir, "src", build);
  for (const file of current.files) {
    if (file.includes("..") || file.startsWith("/")) throw new Error(`unsafe crowd file name ${file}`);
    const path = resolve(crowdDir, file);
    if (existsSync(path)) continue;
    const r = await fetch(`${at}${build}/${file}`);
    if (!r.ok) throw new Error(`crowd ${file}: ${r.status}`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, new Uint8Array(await r.arrayBuffer()));
  }
}

// A small seeded random, so the same build gives the same people.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const pick = (r, list) => list[Math.floor(r() * list.length)];
const lin = (hex) => [0, 2, 4].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });

//: Skin tones over the page's skin pictures (they are pale; a tone multiplies them), hair
//: colours, and clothes the colours people wear in the street.
const SKIN = ["f3d6c0", "e8b996", "d39c7a", "b07a55", "8d5a3b", "6b4128", "4a2c1c"];
const HAIR = ["1c1410", "2e1f16", "4a3020", "6b4a2b", "a07a4a", "c9a46b", "8a8a86", "d8d4cc"];
const TOP = ["1f2a44", "f2f0ea", "3c4b3a", "7a1f24", "2d6a8a", "c9b37e", "5a5a5e", "e3c9a8", "16181c", "8a4b8c", "c75b2a", "4f7a5a"];
const BOTTOM = ["22252c", "2f3d57", "4b4a45", "6e5b43", "1a1a1a", "8c8478", "3f4a3a", "5b2e2e"];
const SHOES = ["161616", "3b2a1e", "efefea", "5c4a3a", "2a2f3a"];
const HAT = ["1d2a3f", "7a1f24", "2b2b2b", "c9b37e"];

//: How far skin beside covered skin is drawn in (npc-figures.mjs VERTEX_POSITION's 12 mm).
const TUCK_M = 0.012;
//: The skin under what a person wears, cut away: each point of the body names the parts over it
//: (_COVER0.._COVER3, 12 bits each: npc-figures.mjs coverMask), and the page hides it in its shader.
//: Unreal's import drops those numbers, so toes came through shoes and the body through its clothes.
//: Triangles wholly under a part go; a covered point of one that stays is drawn in. Returns how many went.
export function cutCovered(prim, mask) {
  const words = mask.map((_, k) => prim.getAttribute(`_COVER${k}`));
  const position = prim.getAttribute("POSITION"), normal = prim.getAttribute("NORMAL"), indices = prim.getIndices();
  if (!words[0] || !indices) return 0;
  const over = Array.from({ length: position.getCount() }, (_, i) => mask.some((m, k) => words[k] && (Math.round(words[k].getScalar(i)) & m) !== 0));
  const kept = [], drawn = new Set();
  const all = indices.getArray();
  for (let i = 0; i < all.length; i += 3) {
    const tri = [all[i], all[i + 1], all[i + 2]];
    if (tri.every((v) => over[v])) continue;
    kept.push(...tri);
    for (const v of tri) if (over[v]) drawn.add(v);
  }
  // (Its own copy: the parts share the body's points in the file.)
  const moved = position.clone(), p = [], n = [];
  for (const v of drawn) {
    position.getElement(v, p); normal.getElement(v, n);
    moved.setElement(v, p.map((x, k) => x - n[k] * TUCK_M));
  }
  prim.setAttribute("POSITION", moved);
  prim.setIndices(indices.clone().setArray(new Uint32Array(kept)));
  return (all.length - kept.length) / 3;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const crowd = JSON.parse(readFileSync(resolve(crowdDir, "crowd.json"), "utf8"));
const outfits = [];
for (const sex of ["male", "female"]) {
  const body = crowd.bodies[sex];
  for (let n = 0; n < PER_SEX; n += 1) {
    const r = rng(0x9e3779b1 ^ (n * 7919 + (sex === "male" ? 1 : 2)));
    const doc = await io.read(resolve(crowdDir, body.file));
    const root = doc.getRoot();
    const bySlot = {};
    for (const m of root.listMaterials()) {
      const [slot] = m.getName().includes("__") ? m.getName().split("__") : [m.getName()];
      (bySlot[slot] ||= []).push(m);
    }
    // One of each: a dress or a top and bottom; shoes; hair (a few bald); a hat now and then; a
    // beard on some men.
    const keep = new Set([...(bySlot.skin || []), ...(bySlot.head || []), ...(bySlot.eyes || []), ...(bySlot.mouth || [])]);
    const chosen = {};
    const take = (slot) => { if (bySlot[slot]?.length) { const m = pick(r, bySlot[slot]); keep.add(m); chosen[slot] = m.getName(); return m; } return null; };
    take("eyebrows");
    let top = null, bottom = null, dress = null;
    if (bySlot.dress && r() < 0.3) dress = take("dress");
    else { top = take("top"); bottom = take("bottom"); }
    const shoes = take("shoes");
    const hair = r() < (sex === "male" ? 0.88 : 0.97) ? take("hair") : null;
    const hat = r() < 0.18 ? take("hat") : null;
    if (sex === "male" && r() < 0.25) take("facial_hair");
    // Each part not worn goes, with what only it used.
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      if (mesh.listPrimitives().every((p) => !keep.has(p.getMaterial()))) { node.setMesh(null); }
    }
    // Colours: the skin's tone over the page's skin picture, the hair's over its own picture.
    const tone = pick(r, SKIN), hairColour = pick(r, HAIR);
    const old = r() < 0.22;
    const texture = (rel, mime) => doc.createTexture(rel).setImage(new Uint8Array(readFileSync(resolve(crowdDir, rel)))).setMimeType(mime);
    const skinPic = texture(body.skins[old ? 1 : 0] || body.skins[0], "image/jpeg");
    for (const m of root.listMaterials()) {
      if (!keep.has(m)) continue;
      const name = m.getName();
      const slot = name.split("__")[0];
      const colour = (hex) => m.setBaseColorFactor([...lin(hex), 1]);
      m.setMetallicFactor(0).setRoughnessFactor(slot === "eyes" ? 0.2 : 0.85);
      if (slot === "skin" || slot === "head") { m.setBaseColorTexture(skinPic); colour(tone); }
      else if (["hair", "eyebrows", "facial_hair", "eyes"].includes(slot)) {
        const rel = `${sex}/tex/${name}.png`;
        try { m.setBaseColorTexture(texture(rel, "image/png")); m.setAlphaMode("MASK").setAlphaCutoff(0.4).setDoubleSided(true); } catch { /* (no picture: colour alone) */ }
        if (slot !== "eyes") colour(old && slot !== "eyebrows" ? "b8b4ac" : hairColour);
      }
      else if (m === top) colour(pick(r, TOP));
      else if (m === bottom) colour(pick(r, BOTTOM));
      else if (m === dress) colour(pick(r, TOP));
      else if (m === shoes) colour(pick(r, SHOES));
      else if (m === hat) colour(pick(r, HAT));
      else if (slot === "mouth") colour("5a2a2a");
    }
    // Skin under what they wear goes, as the page hides it.
    const names = new Set([...keep].map((m) => m.getName()));
    const mask = coverMask(body.parts.map((part, index) => ({ index, id: part.id })).filter((part) => names.has(part.id)), body.parts);
    let cut = 0;
    for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) if (prim.getMaterial()?.getName() === "skin") cut += cutCovered(prim, mask);
    if (!cut) throw new Error(`${sex} ${n + 1}: no skin lies under what they wear; the body has no cover`);
    // One mesh a person: every part worn moved into the body's mesh (they share its skin and its
    // morphs), so Unreal imports one skeletal mesh with a material a part, not a mesh a part.
    const worn = root.listNodes().filter((node) => node.getMesh() && node.getSkin());
    const bodyNode = worn.find((node) => node.getMesh().listPrimitives().some((p) => p.getMaterial()?.getName() === "skin")) || worn[0];
    if (bodyNode) {
      const into = bodyNode.getMesh();
      for (const node of worn) {
        if (node === bodyNode || node.getSkin() !== bodyNode.getSkin()) continue;
        const mesh = node.getMesh();
        for (const prim of mesh.listPrimitives()) { mesh.removePrimitive(prim); into.addPrimitive(prim); }
        node.setMesh(null);
      }
      into.setName(`${sex}_body`);
      // The page's body shapes (heavier, older) are not drawn in Unreal, and a shape that leaves a
      // part as it was is written as a list of zeros with no data: legal, but Unreal's importer
      // then drops the whole part -- heads, hair and shoes went missing.
      for (const prim of into.listPrimitives()) for (const target of prim.listTargets()) prim.removeTarget(target);
      into.setWeights([]).setExtras({});
      bodyNode.setWeights([]);
    }
    await doc.transform(prune());
    const name = `${sex}_${String(n + 1).padStart(2, "0")}`;
    await io.write(resolve(outDir, `${name}.glb`), doc);
    outfits.push({ name, sex, old, tone, skin_cut: cut, hair: Boolean(hair), chosen, height_m: body.height_m });
  }
}
writeFileSync(resolve(outDir, "outfits.json"), JSON.stringify({ build, merged: true, whole: true, credit: crowd.credit, clips: crowd.clips, outfits }, null, 1));
console.log(JSON.stringify({ outfits: outfits.length }));
