#!/usr/bin/env node
// What crime needs of the project's own models and captured moves, as Unreal can read them (docs/174).
//
//   node tools/unreal/crime_models.mjs items <out dir>                       a GLB a thing held or thrown
//   node tools/unreal/crime_models.mjs clips <out dir> <bodies dir> [...]    <name>.glb: that person's joints with the moves below
//
// items: the page's models (docs/city/objects.json) are packed for the web, three sizes in a file: the
// nearest is taken, unpacked, turned to stand as the page stands it, its pictures as PNG.
// clips: the page's takes (docs/city/models/moves/variants: Quaternius and Mixamo motion capture) put
// on each body's joints by name, as build_crowd_outfits.mjs puts the others there; with one small part
// of the body, so that Unreal takes it for a body. crime_setup.py brings them in on that person's own
// skeleton. The bodies are never written to the repository: the out dir is outside it.
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, flatten, join, prune, transformMesh } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const ITEMS = ["brick", "hammer", "crowbar", "sledgehammer", "pocket_knife", "glass_bottle"];
//: The clip's name in Unreal, and the page's take.
//: (The pistol's own are Quaternius's, CC0: tools/unreal/pistol_moves.py.)
export const PISTOL = { Aim: "Aim", Shoot: "Shoot", Reload: "Reload", PistolReady: "PistolReady" };
export const CLIPS = { Vault: "Vault~1", Throw: "Throw~1", PickUpFloor: "PickUpFloor~1", SwingHeld: "SwingHeld~1", HandOver: "HandOver~1", CrouchDown: "Crouch~1", Stumble: "Stumble~1", OpenDoor: "OpenDoor~1" };

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const [what, out, ...dirs] = process.argv.slice(2);
if (!["items", "clips"].includes(what) || !out) { console.error("crime_models.mjs items|clips <out dir> [bodies dir ...]"); process.exit(2); }
mkdirSync(out, { recursive: true });

if (what === "items") {
  const book = JSON.parse(readFileSync(path.join(ROOT, "docs/city/objects.json"), "utf8"));
  for (const item of ITEMS) {
    const asset = book.assets[book.items[item].asset], doc = await io.read(path.join(ROOT, "docs/city/models/objects", asset.file)), root = doc.getRoot(), scene = root.listScenes()[0];
    for (const n of scene.listChildren()) if (n.getName() !== asset.tiers[0].node) { n.traverse((q) => q.setMesh(null)); scene.removeChild(n); n.dispose(); }
    for (const e of root.listExtensionsUsed()) if (/meshopt|webp/i.test(e.extensionName)) e.dispose();
    for (const t of root.listTextures()) t.setImage(new Uint8Array(await sharp(t.getImage()).png().toBuffer())).setMimeType("image/png");
    await doc.transform(dequantize(), prune(), flatten(), join({ keepNamed: false }), prune());
    for (const n of root.listNodes()) if (n.getMesh()) { transformMesh(n.getMesh(), n.getWorldMatrix()); n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let tris = 0;
    for (const n of root.listNodes()) { n.setName(item); const m = n.getMesh(); if (!m) continue; m.setName(item); const W = n.getWorldMatrix(); for (const p of m.listPrimitives()) { const a = p.getAttribute("POSITION"), v = []; tris += (p.getIndices()?.getCount() ?? a.getCount()) / 3; for (let i = 0; i < a.getCount(); i += 1) { a.getElement(i, v); for (let k = 0; k < 3; k += 1) { const x = W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k]; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); } } } }
    await io.write(path.join(out, `${item}.glb`), doc);
    console.log(item, asset.license, asset.source, "size", hi.map((x, k) => Math.round((x - lo[k]) * 1000) / 1000).join(" x "), "wanted", asset.dims.join(" x "), tris, "triangles", root.listNodes().length, "nodes");
  }
} else {
  const moves = await io.read(path.join(ROOT, "docs/city/models/moves/variants/soldier.glb")), pistol = await io.read(path.join(ROOT, "unreal/assets/crime/moves/pistol.glb")), takes = new Map([...moves.getRoot().listAnimations(), ...pistol.getRoot().listAnimations()].map((a) => [a.getName(), a])), all = { ...CLIPS, ...PISTOL }, done = new Set();
  for (const dir of dirs) for (const f of existsSync(dir) ? readdirSync(dir).filter((n) => /^(fe)?male_([a-z]+_)?\d\d\.glb$/.test(n)) : []) {
    if (done.has(f)) continue; done.add(f);
    const doc = await io.read(path.join(dir, f)), root = doc.getRoot(), buffer = root.listBuffers()[0];
    for (const a of root.listAnimations()) a.dispose();
    // The least of its parts kept, with no picture: only the joints are wanted.
    const skinned = root.listNodes().filter((n) => n.getMesh() && n.getSkin()), parts = skinned.flatMap((n) => n.getMesh().listPrimitives().map((p) => ({ n, p, c: p.getAttribute("POSITION").getCount() }))).sort((a, b) => a.c - b.c), keep = parts[0];
    for (const n of root.listNodes()) if (n.getMesh() && n !== keep.n) n.setMesh(null);
    for (const p of keep.n.getMesh().listPrimitives()) if (p !== keep.p) keep.n.getMesh().removePrimitive(p);
    keep.p.setMaterial(null); for (const t of keep.p.listTargets()) keep.p.removeTarget(t);
    const joints = new Map(root.listNodes().map((n) => [n.getName(), n])), short = [];
    for (const [name, take] of Object.entries(all)) {
      const from = takes.get(take); if (!from) throw new Error(`the page has no take ${take}`);
      const to = doc.createAnimation(name), had = new Map(), plain = (a) => { if (!had.has(a)) { const n = a.getElementSize(), v = new Float32Array(a.getCount() * n), e = []; for (let i = 0; i < a.getCount(); i += 1) { a.getElement(i, e); v.set(e, i * n); } had.set(a, doc.createAccessor().setType(a.getType()).setArray(v).setBuffer(buffer)); } return had.get(a); };
      for (const c of from.listChannels()) {
        const joint = joints.get(c.getTargetNode()?.getName()), s = c.getSampler(); if (!joint || c.getTargetPath() === "scale") continue;
        const q = doc.createAnimationSampler().setInput(plain(s.getInput())).setOutput(plain(s.getOutput())).setInterpolation(s.getInterpolation());
        to.addSampler(q).addChannel(doc.createAnimationChannel().setTargetNode(joint).setTargetPath(c.getTargetPath()).setSampler(q));
      }
      if (to.listChannels().length < 40) short.push(`${name} ${to.listChannels().length}`);
    }
    if (short.length) throw new Error(`${f}: joints missing from ${short.join(", ")}`);
    await doc.transform(prune({ keepLeaves: true })); await io.write(path.join(out, f), doc);
  }
  console.log(done.size, "people,", Object.keys(all).length, "moves each");
}
