#!/usr/bin/env node
// What crime needs of the project's own models and captured moves, as Unreal can read them (docs/174).
//
//   node tools/unreal/crime_models.mjs items <out dir>                       a GLB a thing held or thrown
//   node tools/unreal/crime_models.mjs looks <out dir> <bodies dir> [...]    the police's looks round, the same way
//   node tools/unreal/crime_models.mjs clips <out dir> <bodies dir> [...]    <name>.glb: that person's joints with the moves below
//   node tools/unreal/crime_models.mjs work <out dir> <bodies dir> [...]     the same with the work button's moves
//
// items: the page's models (docs/city/objects.json) are packed for the web, three sizes in a file: the
// nearest is taken, unpacked, turned to stand as the page stands it, its pictures as PNG.
// clips: the page's takes (docs/city/models/moves/variants: Quaternius and Mixamo motion capture) put
// on each body's joints by name, each sex's own fitted takes, the hips by the length of its legs; with one small part
// of the body, so that Unreal takes it for a body. crime_setup.py brings them in on that person's own
// skeleton. The bodies are never written to the repository: the out dir is outside it.
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, flatten, join, prune, transformMesh } from "@gltf-transform/functions";
import * as THREE from "three";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const ITEMS = ["brick", "hammer", "crowbar", "sledgehammer", "pocket_knife", "glass_bottle"];
//: The clip's name in Unreal, and the page's take.
//: (The pistol's own are Quaternius's, CC0: tools/unreal/pistol_moves.py.)
export const PISTOL = { Aim: "Aim", Shoot: "Shoot", Reload: "Reload", PistolReady: "PistolReady" };
export const CLIPS = { Vault: "Vault~1", Throw: "Throw~1", PickUpFloor: "PickUpFloor~1", SwingHeld: "SwingHeld~1", HandOver: "HandOver~1", CrouchDown: "Crouch~1", Stumble: "Stumble~1", OpenDoor: "OpenDoor~1",
  // (Both hands over the head. The bodies came with HandsUp~2, which keeps them at the waist.)
  HandsUp: "HandsUp~1" };
//: The work button's (docs/177): the page's own takes, and Carnegie Mellon's (tools/unreal/work_moves.py).
export const WORK_PAGE = { CarryBox: "WalkCarry~1", SetDown: "SetDown~1", ReachUp: "ReachHigh~1", PutOnShelf: "PickUp~1" };
export const WORK_CMU = Object.fromEntries(["Sweep", "WashWindow", "PaintWall", "Hammer", "Cast", "HoldRod", "Reel", "LiftBox", "HoldBox"].map((n) => [n, n]));

//: What an officer does who has heard something: over the left shoulder, over the right, and to both sides (docs/172).
export const LOOKS = { LookLeft: "LookAround~1", LookRight: "LookAround~2", LookAround: "LookAround~3" };

const HIPS = /Hips$/;
//: A take as plain lists: [{joint, path, times, values, rest}].
export function readTake(doc, take) {
  const plain = (a) => { const n = a.getElementSize(), v = new Float32Array(a.getCount() * n), e = []; for (let i = 0; i < a.getCount(); i += 1) { a.getElement(i, e); v.set(e.slice(0, n), i * n); } return v; };
  return take.listChannels().filter((c) => c.getTargetNode() && c.getTargetPath() !== "scale").map((c) => ({ joint: c.getTargetNode().getName(), path: c.getTargetPath(), times: plain(c.getSampler().getInput()), values: plain(c.getSampler().getOutput()), rest: c.getTargetNode().getTranslation() }));
}
//: A skeleton to be posed: its joints by name.
export function rigOf(doc) {
  const top = new THREE.Object3D(), by = new Map(), add = (n, up) => { const o = new THREE.Object3D(); o.name = n.getName(); o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale()); up.add(o); by.set(o.name, o); n.listChildren().forEach((c) => add(c, o)); };
  doc.getRoot().listScenes()[0].listChildren().forEach((n) => add(n, top)); top.updateMatrixWorld(true); return { top, by };
}
export function poseRig(rig, take, t) {
  for (const c of take) {
    const o = rig.by.get(c.joint); if (!o) continue; let i = 0; while (i < c.times.length - 1 && c.times[i + 1] <= t + 1e-6) i += 1; const k = Math.min(c.times.length - 1, i + 1), u = k > i ? Math.min(1, Math.max(0, (t - c.times[i]) / (c.times[k] - c.times[i]))) : 0;
    if (c.path === "rotation") { o.quaternion.fromArray(c.values, i * 4).normalize(); if (u) o.quaternion.slerp(new THREE.Quaternion().fromArray(c.values, k * 4).normalize(), u); }
    else { o.position.fromArray(c.values, i * 3); if (u) o.position.lerp(new THREE.Vector3().fromArray(c.values, k * 3), u); }
  }
  rig.top.updateMatrixWorld(true);
}
//: The Soldier faces the other way from the city's people.
const ROUND = new THREE.Quaternion(0, 1, 0, 0), SAME = ["Throw~1", "HandOver~1", "Halt~1", "Point~1"], OFF_MOST = 4;
//: Takes on the Soldier fitted to the page's body: each joint's turn from his to theirs is always the
//: same, and is read off the takes both have (and must agree between them, or nothing is made).
export function fitTakes(soldierDoc, bodyDoc, fromDoc, names) {
  const his = rigOf(soldierDoc), theirs = rigOf(bodyDoc), K = new Map(), q = (o) => o.getWorldQuaternion(new THREE.Quaternion()), named = (doc, n) => readTake(doc, doc.getRoot().listAnimations().find((a) => a.getName() === n));
  const hisRest = his.by.get("mixamorig:Hips").getWorldPosition(new THREE.Vector3()), rest = theirs.by.get("mixamorig:Hips").getWorldPosition(new THREE.Vector3()), k = rest.y / hisRest.y;
  for (const n of SAME) { const a = named(soldierDoc, n), b = named(bodyDoc, n); for (const t of [0, 0.4, 0.9]) { poseRig(his, a, t); poseRig(theirs, b, t); for (const [j, o] of theirs.by) { const s = his.by.get(j); if (!s || !j.startsWith("mixamorig")) continue; const turn = q(s).premultiply(ROUND).invert().multiply(q(o)); if (!K.has(j)) K.set(j, turn); else if (K.get(j).angleTo(turn) * 57.3 > OFF_MOST) throw new Error(`${j} is not always the same turn from the Soldier's`); } } }
  const order = []; theirs.top.traverse((o) => { if (K.has(o.name)) order.push(o); });
  const out = [];
  for (const n of names) {
    const take = named(fromDoc, n), end = Math.max(...take.map((c) => c.times[c.times.length - 1])), count = Math.max(2, Math.round(end * 30) + 1), times = Float32Array.from({ length: count }, (_, i) => i * end / (count - 1)), turns = new Map(order.map((o) => [o.name, new Float32Array(count * 4)])), at = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      poseRig(his, take, times[i]);
      for (const o of order) { const a = turns.get(o.name); o.quaternion.copy(q(o.parent).invert().multiply(ROUND.clone().multiply(q(his.by.get(o.name))).multiply(K.get(o.name)))); if (i && o.quaternion.x * a[i * 4 - 4] + o.quaternion.y * a[i * 4 - 3] + o.quaternion.z * a[i * 4 - 2] + o.quaternion.w * a[i * 4 - 1] < 0) o.quaternion.set(-o.quaternion.x, -o.quaternion.y, -o.quaternion.z, -o.quaternion.w); o.quaternion.toArray(a, i * 4); o.updateMatrixWorld(true); }
      his.by.get("mixamorig:Hips").getWorldPosition(new THREE.Vector3()).sub(hisRest).applyQuaternion(ROUND).multiplyScalar(k).add(rest).toArray(at, i * 3);
    }
    const hips = theirs.by.get("mixamorig:Hips");
    out.push([n, [...[...turns].map(([joint, values]) => ({ joint, path: "rotation", times, values, rest: [0, 1, 0] })), { joint: hips.name, path: "translation", times, values: at, rest: rest.toArray() }]]);
  }
  return out;
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const [what, out, ...dirs] = process.argv.slice(2);
const RUN = Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (RUN && (!["items", "clips", "looks", "work"].includes(what) || !out)) { console.error("crime_models.mjs items|clips|looks|work <out dir> [bodies dir ...]"); process.exit(2); }
if (RUN) mkdirSync(out, { recursive: true });

if (RUN && what === "items") {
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
  const page = async (name) => io.read(path.join(ROOT, `docs/city/models/moves/variants/${name}.glb`)), soldier = await page("soldier"), work = what === "work", pistol = await io.read(path.join(ROOT, work ? "unreal/assets/work/moves/work.glb" : "unreal/assets/crime/moves/pistol.glb")), done = new Set();
  // Each sex has the page's takes fitted already; the pistol's are the Soldier's, and are fitted here.
  const fitted = {}; for (const sex of ["male", "female"]) { const doc = await page(sex); fitted[sex] = { doc, takes: new Map([...doc.getRoot().listAnimations().map((a) => [a.getName(), readTake(doc, a)]), ...fitTakes(soldier, doc, pistol, Object.values(work ? WORK_CMU : PISTOL))]) }; }
  const all = what === "looks" ? LOOKS : work ? { ...WORK_PAGE, ...WORK_CMU } : { ...CLIPS, ...PISTOL }, whose = what === "looks" ? /_police_/ : /./;
  for (const dir of dirs) for (const f of existsSync(dir) ? readdirSync(dir).filter((n) => /^(fe)?male_([a-z]+_)?\d\d\.glb$/.test(n)) : []) {
    if (done.has(f) || !whose.test(f)) continue; done.add(f);
    const doc = await io.read(path.join(dir, f)), root = doc.getRoot(), buffer = root.listBuffers()[0];
    for (const a of root.listAnimations()) a.dispose();
    // The least of its parts kept, with no picture: only the joints are wanted.
    const skinned = root.listNodes().filter((n) => n.getMesh() && n.getSkin()), parts = skinned.flatMap((n) => n.getMesh().listPrimitives().map((p) => ({ n, p, c: p.getAttribute("POSITION").getCount() }))).sort((a, b) => a.c - b.c), keep = parts[0];
    for (const n of root.listNodes()) if (n.getMesh() && n !== keep.n) n.setMesh(null);
    for (const p of keep.n.getMesh().listPrimitives()) if (p !== keep.p) keep.n.getMesh().removePrimitive(p);
    keep.p.setMaterial(null); for (const t of keep.p.listTargets()) keep.p.removeTarget(t);
    const joints = new Map(root.listNodes().map((n) => [n.getName(), n])), short = [], mine = fitted[f.startsWith("female") ? "female" : "male"];
    for (const [name, take] of Object.entries(all)) {
      const from = mine.takes.get(take); if (!from) throw new Error(`the page has no take ${take}`);
      const to = doc.createAnimation(name), put = (joint, path, type, times, values) => { const q = doc.createAnimationSampler().setInput(doc.createAccessor().setType("SCALAR").setArray(times).setBuffer(buffer)).setOutput(doc.createAccessor().setType(type).setArray(values).setBuffer(buffer)).setInterpolation("LINEAR"); to.addSampler(q).addChannel(doc.createAnimationChannel().setTargetNode(joint).setTargetPath(path).setSampler(q)); };
      // Turns of joints, laid on this body's own; of places only the hips', by the length of its legs.
      for (const c of from) {
        const joint = joints.get(c.joint); if (!joint) continue;
        if (c.path === "rotation") put(joint, "rotation", "VEC4", c.times, c.values);
        else if (HIPS.test(c.joint)) { const k = joint.getTranslation()[1] / c.rest[1]; if (!(k > 0.7 && k < 1.3)) throw new Error(`${f}: hips ${k} times the page's`); put(joint, "translation", "VEC3", c.times, c.values.map((x) => x * k)); }
      }
      if (to.listChannels().length < 40) short.push(`${name} ${to.listChannels().length}`);
    }
    if (short.length) throw new Error(`${f}: joints missing from ${short.join(", ")}`);
    await doc.transform(prune({ keepLeaves: true })); await io.write(path.join(out, f), doc);
  }
  console.log(done.size, "people,", Object.keys(all).length, "moves each");
}
