// The app's crowd as people Unreal can wear: dressed outfits cut from its MakeHuman bodies.
//
// The page draws its people from one body a sex (store crowd/<build>/male.glb, female.glb):
// every garment, hair and hat is in that file, and the page shows each person's own (npc-figures
// .mjs, crowdLook) and colours them. Unreal needs a mesh a look, so here each outfit keeps the
// body, its face parts and one of each garment, with the page's own skin and hair pictures and a
// colour for each, and the body's Idle, Walk and Run clips (the three.js Soldier's Mixamo moves),
// with the page's step turns on the spot (TurnLeft, TurnRight: docs/city/models/moves/variants).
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
  if (was && was.build === build && was.merged && was.whole && was.turns && was.planted) {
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

//: The page's step turns (their own whole-body turn taken out: whoever wears them does the turning),
//: put on the body by its joints' names, as the page plays them on it. Returns those added.
const TURNS = ["TurnLeft", "TurnRight"];
export function addTurns(doc, moves) {
  const root = doc.getRoot(), joints = new Map(root.listNodes().map((n) => [n.getName(), n]));
  const buffer = root.listBuffers()[0] || doc.createBuffer(), copies = new Map(), added = [];
  // (As plain numbers: the page's file packs its turns into short integers.)
  const plain = (a) => { const n = a.getElementSize(), out = new Float32Array(a.getCount() * n), e = []; for (let i = 0; i < a.getCount(); i += 1) { a.getElement(i, e); out.set(e, i * n); } return out; };
  const copy = (a) => copies.get(a) || copies.set(a, doc.createAccessor().setArray(plain(a)).setType(a.getType()).setBuffer(buffer)).get(a);
  for (const name of TURNS) {
    const from = moves.getRoot().listAnimations().find((a) => a.getName() === `${name}~1`);
    if (!from) continue;
    const to = doc.createAnimation(name);
    for (const channel of from.listChannels()) {
      const joint = joints.get(channel.getTargetNode()?.getName()), sampler = channel.getSampler();
      if (!joint) continue;
      const s = doc.createAnimationSampler().setInput(copy(sampler.getInput())).setOutput(copy(sampler.getOutput())).setInterpolation(sampler.getInterpolation());
      to.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(joint).setTargetPath(channel.getTargetPath()).setSampler(s));
    }
    if (to.listChannels().length < 40) throw new Error(`${name}: only ${to.listChannels().length} of the body's joints are in the page's clip`);
    added.push(name);
  }
  return added;
}

// ---- feet on the ground ----
const quat = ([x, y, z, w], [tx, ty, tz], [sx, sy, sz]) => [
  (1 - 2 * (y * y + z * z)) * sx, (2 * (x * y + z * w)) * sx, (2 * (x * z - y * w)) * sx, 0,
  (2 * (x * y - z * w)) * sy, (1 - 2 * (x * x + z * z)) * sy, (2 * (y * z + x * w)) * sy, 0,
  (2 * (x * z + y * w)) * sz, (2 * (y * z - x * w)) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
const times = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
function sampleAt(sampler, t, turn) {
  const at = sampler.getInput().getArray(), out = sampler.getOutput(), n = at.length;
  let k = 0;
  while (k < n - 2 && at[k + 1] < t) k += 1;
  const a = out.getElement(k, []), b = out.getElement(Math.min(k + 1, n - 1), []), u = n < 2 ? 0 : Math.max(0, Math.min(1, (t - at[k]) / ((at[k + 1] - at[k]) || 1)));
  const sign = turn && a.reduce((s, x, i) => s + x * b[i], 0) < 0 ? -1 : 1, v = a.map((x, i) => x + (sign * b[i] - x) * u);
  if (!turn) return v;
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
}
//: The clips are another man's (the three.js Soldier's), and on these bodies his walk carried the
//: shoes 5 to 10 cm into the ground and his run 12: everyone in the street was in it to the ankles.
//: Each clip's hips are raised, frame by frame, until its lowest shoe is on the
//: ground; a run keeps its moment off the ground (raised as its footfalls need). Returns {clip: how deep
//: it went, how deep it goes now} in centimetres.
export function plantFeet(doc) {
  const root = doc.getRoot(), nodes = root.listNodes(), report = {};
  const above = new Map();
  for (const n of nodes) for (const c of n.listChildren()) above.set(c, n);
  const shoes = [];
  let standing = Infinity;
  for (const node of nodes) {
    const skin = node.getSkin(), mesh = node.getMesh();
    if (!skin || !mesh) continue;
    const joints = skin.listJoints(), inverse = joints.map((_, i) => skin.getInverseBindMatrices().getElement(i, []));
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute("POSITION"), J = prim.getAttribute("JOINTS_0"), W = prim.getAttribute("WEIGHTS_0");
      const used = new Set(prim.getIndices().getArray());
      for (const i of used) {
        const v = P.getElement(i, []);
        if (v[1] < 0.12) shoes.push({ v, j: J.getElement(i, []).map((k) => joints[k]), i: J.getElement(i, []).map((k) => inverse[k]), w: W.getElement(i, []) });
        standing = Math.min(standing, v[1]);
      }
    }
  }
  if (!shoes.length) throw new Error("nothing of theirs is near the ground");
  // (Where Unreal stands them: on their lowest point, or on zero where their boots hang over it --
  // AKerbsideWalker::SoleCm.)
  const ground = Math.min(0, standing), soles = shoes.filter((q) => q.v[1] < standing + 0.03);
  const low = soles.filter((_, i) => i % Math.max(1, Math.floor(soles.length / 400)) === 0);
  for (const clip of root.listAnimations()) {
    const pose = new Map();
    for (const ch of clip.listChannels()) { const n = ch.getTargetNode(); if (!n) continue; if (!pose.has(n)) pose.set(n, {}); pose.get(n)[ch.getTargetPath()] = ch.getSampler(); }
    const hips = [...pose.keys()].find((n) => /Hips$/.test(n.getName())), lift = hips && pose.get(hips).translation;
    if (!lift) continue;
    const lowest = (t) => {
      const seen = new Map();
      const world = (n) => {
        if (seen.has(n)) return seen.get(n);
        const p = pose.get(n) || {}, own = quat(p.rotation ? sampleAt(p.rotation, t, true) : n.getRotation(), p.translation ? sampleAt(p.translation, t, false) : n.getTranslation(), p.scale ? sampleAt(p.scale, t, false) : n.getScale());
        const m = above.has(n) ? times(world(above.get(n)), own) : own;
        seen.set(n, m);
        return m;
      };
      const ready = new Map();
      let y = Infinity;
      for (const { v, j, i, w } of low) {
        let at = 0;
        for (let k = 0; k < 4; k += 1) {
          if (!w[k]) continue;
          if (!ready.has(j[k])) ready.set(j[k], times(world(j[k]), i[k]));
          const m = ready.get(j[k]);
          at += w[k] * (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13]);
        }
        y = Math.min(y, at);
      }
      return y - ground;
    };
    const keys = lift.getInput().getArray(), deep = [...keys].map(lowest);
    const run = clip.getName() === "Run", least = run ? -[...deep].sort((a, b) => a - b)[Math.floor(deep.length * 0.25)] : null;
    // (Its own list: a clip's keys may be shared with another's.)
    const out = new Float32Array(lift.getOutput().getCount() * 3), e = [];
    for (let k = 0; k < keys.length; k += 1) { lift.getOutput().getElement(k, e); out.set([e[0], e[1] + (run ? Math.max(least, -deep[k]) : -deep[k]), e[2]], k * 3); }
    lift.setOutput(doc.createAccessor().setType("VEC3").setArray(out).setBuffer(root.listBuffers()[0]));
    const now = [...keys].map(lowest);
    report[clip.getName()] = [Math.round(Math.min(...deep) * 1000) / 10, Math.round(Math.min(...now) * 1000) / 10];
    if (Math.min(...now) < -0.004) throw new Error(`${clip.getName()}: a shoe is still ${report[clip.getName()][1]} cm down`);
  }
  return report;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const crowd = JSON.parse(readFileSync(resolve(crowdDir, "crowd.json"), "utf8"));
const outfits = [];
for (const sex of ["male", "female"]) {
  const body = crowd.bodies[sex];
  const moves = await io.read(resolve(dirname(fileURLToPath(import.meta.url)), `../../docs/city/models/moves/variants/${sex}.glb`));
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
    if (addTurns(doc, moves).length !== TURNS.length) throw new Error(`${sex}: the page's step turns are missing`);
    const feet = plantFeet(doc);
    await doc.transform(prune());
    const name = `${sex}_${String(n + 1).padStart(2, "0")}`;
    await io.write(resolve(outDir, `${name}.glb`), doc);
    outfits.push({ name, sex, old, tone, skin_cut: cut, feet_cm: feet, hair: Boolean(hair), chosen, height_m: body.height_m });
  }
}
writeFileSync(resolve(outDir, "outfits.json"), JSON.stringify({ build, merged: true, whole: true, turns: true, planted: true, credit: crowd.credit, clips: [...crowd.clips, ...TURNS], outfits }, null, 1));
console.log(JSON.stringify({ outfits: outfits.length }));
