// The app's crowd as people Unreal can wear: dressed outfits cut from its MakeHuman bodies.
//
// The page draws its people from one body a sex (store crowd/<build>/male.glb, female.glb):
// every garment, hair and hat is in that file, and the page shows each person's own (npc-figures
// .mjs, crowdLook) and colours them. Unreal needs a mesh a look, so here each outfit keeps the
// body, its face parts and one of each garment, with the page's own skin and hair pictures and a
// colour for each, and the body's Idle, Walk and Run clips (the three.js Soldier's Mixamo moves),
// as the page plays them on a civilian -- civilWalk, standAs),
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
import * as THREE from "three";
import { coverMask } from "../../docs/city/npc-figures.mjs";
import { DUTY } from "../../docs/city/wardrobe.mjs";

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
  if (was && was.build === build && was.merged && was.whole && was.turns && was.planted && was.civil && was.acts) {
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
//: The take both are made from: a short step with each foot, 7 cm up. (Of the page's others, one lifts a
//: knee to the waist and the turns to the right move one foot; that way is this one in a mirror.) Only
//: the stepping is kept, so a turn of half a second steps at once.
const TURN_TAKE = "TurnLeft~3";
export function addTurns(doc, moves) {
  const root = doc.getRoot(), buffer = root.listBuffers()[0] || doc.createBuffer();
  const from = moves.getRoot().listAnimations().find((a) => a.getName() === TURN_TAKE), them = moves.getRoot().listNodes();
  if (!from) return [];
  const body = new Map(them.map((n) => [n, new THREE.Object3D()])), top = new THREE.Object3D(), by = new Map(them.map((n) => [n.getName(), n]));
  const rest = () => { for (const [n, o] of body) { o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale()); } top.updateMatrixWorld(true); };
  for (const n of them) for (const c of n.listChildren()) body.get(n).add(body.get(c));
  for (const o of body.values()) if (!o.parent) top.add(o);
  const channels = from.listChannels().filter((c) => body.has(c.getTargetNode())), end = Math.max(...channels.map((c) => { const k = c.getSampler().getInput(); return k.getScalar(k.getCount() - 1); }));
  const plain = new Map(channels.map((c) => { const q = c.getSampler(), take = (a) => { const e = []; return Array.from({ length: a.getCount() }, (_, i) => [...a.getElement(i, e)]); }; return [c, { at: take(q.getInput()).map((v) => v[0]), v: take(q.getOutput()) }]; }));
  const pose = (t) => {
    rest();
    for (const [c, { at, v }] of plain) {
      let k = 0;
      while (k < at.length - 2 && at[k + 1] < t) k += 1;
      const u = at.length < 2 ? 0 : Math.max(0, Math.min(1, (t - at[k]) / (at[k + 1] - at[k]))), o = body.get(c.getTargetNode()), x = v[k], y = v[Math.min(k + 1, v.length - 1)];
      if (c.getTargetPath() === "rotation") o.quaternion.fromArray(x).normalize().slerp(new THREE.Quaternion(...y).normalize(), u);
      else (c.getTargetPath() === "translation" ? o.position : o.scale).fromArray(x.map((e, i) => e + (y[i] - e) * u));
    }
    top.updateMatrixWorld(true);
  };
  const height = (side) => body.get(by.get(`mixamorig:${side}Foot`)).matrixWorld.elements[13];
  // The stepping: from a tenth of a second before a foot leaves the ground to a tenth after.
  const times = Array.from({ length: Math.round(end * 30) + 1 }, (_, i) => i / 30), up = times.filter((t) => { pose(t); const l = height("Left"), r = height("Right"); pose(0); return Math.max(l - height("Left"), r - height("Right")) > 0.01; });
  if (!up.length) throw new Error(`${TURN_TAKE}: nobody steps`);
  const t0 = Math.max(0, up[0] - 0.1), t1 = Math.min(end, up[up.length - 1] + 0.1), n = Math.round((t1 - t0) * 30);
  const world = (o) => o.getWorldQuaternion(new THREE.Quaternion()), glass = (q) => new THREE.Quaternion(q.x, -q.y, -q.z, q.w);
  rest();
  const still = new Map(them.map((q) => [q, world(body.get(q))])), other = (q) => by.get(q.getName().replace(/Left|Right/, (s) => (s === "Left" ? "Right" : "Left"))) || q;
  const turned = channels.filter((c) => c.getTargetPath() === "rotation").map((c) => c.getTargetNode()), hips = channels.find((c) => c.getTargetPath() === "translation" && /Hips$/.test(c.getTargetNode().getName()))?.getTargetNode();
  const mine = new Map(root.listNodes().map((q) => [q.getName(), q])), keys = Float32Array.from({ length: n + 1 }, (_, i) => i / 30);
  const input = doc.createAccessor().setType("SCALAR").setArray(keys).setBuffer(buffer), added = [];
  for (const name of TURNS) {
    const out = new Map(turned.map((q) => [q, new Float32Array(keys.length * 4)])), at = new Float32Array(keys.length * 3);
    for (let i = 0; i <= n; i += 1) {
      pose(t0 + i / 30);
      const place = hips ? body.get(hips).position.clone() : null;
      if (name === "TurnRight") {
        // In a mirror: what the other side's bone turned from its rest, the other way about.
        const want = new Map(turned.map((q) => { const o = other(q); return [q, glass(world(body.get(o)).multiply(still.get(o).clone().invert())).multiply(still.get(q))]; }));
        const order = them.filter((q) => want.has(q)).sort((x, y) => depth(x) - depth(y));
        rest();
        for (const q of order) { const o = body.get(q); o.quaternion.copy(world(o.parent).invert().multiply(want.get(q))); o.updateMatrixWorld(true); }
        if (place) place.x = 2 * hips.getTranslation()[0] - place.x;
      }
      for (const q of turned) {
        const a = out.get(q), r = body.get(q).quaternion;
        if (i && r.x * a[i * 4 - 4] + r.y * a[i * 4 - 3] + r.z * a[i * 4 - 2] + r.w * a[i * 4 - 1] < 0) r.set(-r.x, -r.y, -r.z, -r.w);
        r.toArray(a, i * 4);
      }
      if (place) place.toArray(at, i * 3);
    }
    const to = doc.createAnimation(name);
    const put = (q, path, type, values) => {
      const joint = mine.get(q.getName());
      if (!joint) return;
      const s = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType(type).setArray(values).setBuffer(buffer)).setInterpolation("LINEAR");
      to.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(joint).setTargetPath(path).setSampler(s));
    };
    for (const q of turned) put(q, "rotation", "VEC4", out.get(q));
    if (hips) put(hips, "translation", "VEC3", at);
    if (to.listChannels().length < 40) throw new Error(`${name}: only ${to.listChannels().length} of the body's joints are in the page's clip`);
    added.push(name);
  }
  return added;
  function depth(q) { let d = 0; for (let o = body.get(q); o; o = o.parent) d += 1; return d; }
}

//: Standing, one of the page's own takes of somebody stood waiting in place of the file's Idle, which is
//: a soldier's: knees bent, shoulders up, the arms held off the body. (The page stands its people out
//: of it as it loads them: npc-figures.mjs poseIdle.) ``k``: which take.
export function standAs(doc, moves, k) {
  const takes = moves.getRoot().listAnimations().filter((a) => /^Idle~[0-9]+$/.test(a.getName())), from = takes[k % takes.length], root = doc.getRoot();
  if (!from) throw new Error("the page has no take of somebody standing");
  const joints = new Map(root.listNodes().map((n) => [n.getName(), n])), buffer = root.listBuffers()[0];
  const old = root.listAnimations().find((a) => a.getName() === "Idle"), at = old ? root.listAnimations().indexOf(old) : -1, to = doc.createAnimation("Idle");
  const plain = (a) => { const n = a.getElementSize(), out = new Float32Array(a.getCount() * n), e = []; for (let i = 0; i < a.getCount(); i += 1) { a.getElement(i, e); out.set(e, i * n); } return doc.createAccessor().setType(a.getType()).setArray(out).setBuffer(buffer); };
  for (const channel of from.listChannels()) {
    const joint = joints.get(channel.getTargetNode()?.getName()), sampler = channel.getSampler();
    if (!joint) continue;
    const s = doc.createAnimationSampler().setInput(plain(sampler.getInput())).setOutput(plain(sampler.getOutput())).setInterpolation(sampler.getInterpolation());
    to.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(joint).setTargetPath(channel.getTargetPath()).setSampler(s));
  }
  if (to.listChannels().length < 40) throw new Error(`Idle: only ${to.listChannels().length} of the body's joints are in the page's take`);
  if (at >= 0) old.dispose();
  return from.getName();
}

//: What else a person does, from the page's own takes (server/live/play.mjs actOf names them): the act's
//: name in Unreal, and the take. Played over the gait by UKerbsideGaitAnim, read in when first wanted.
export const ACTS = { Sit: "SeatIdle~1", Drive: "Drive~2", Talk: "Talk~2", Call: "Call~1", FoldArms: "FoldArms~1", LeanWall: "LeanWall~1", Browse: "Browse~2", Interact: "Interact~1",
  Point: "Point~1", Halt: "Halt~1", Radio: "Radio~1", Cuffing: "Cuffing~1", HandsUp: "HandsUp~2", Cuffed: "Cuffed~1", CuffedWalk: "CuffedWalk~1", WallSpread: "WallSpread~3",
  StretcherCarry: "StretcherCarry~1", StretcherLift: "StretcherLift~1", Kneel: "Kneel~2", CPR: "CPR~2", Push: "Push~1",
  Fall: "Fall~1", LieHurt: "LieHurt~1", GetUp: "GetUp~1", HitHead: "HitHead~1", HitChest: "HitChest~1", PunchCross: "PunchCross~1", PunchGuard: "PunchGuard~1" };
//: ``take`` of the page's, on this body as its clip ``name``.
export function takeAs(doc, moves, take, name) {
  const from = moves.getRoot().listAnimations().find((a) => a.getName() === take), root = doc.getRoot();
  if (!from) throw new Error(`the page has no take ${take}`);
  const joints = new Map(root.listNodes().map((n) => [n.getName(), n])), buffer = root.listBuffers()[0], to = doc.createAnimation(name), had = new Map();
  const plain = (a) => { if (had.has(a)) return had.get(a); const n = a.getElementSize(), out = new Float32Array(a.getCount() * n), e = []; for (let i = 0; i < a.getCount(); i += 1) { a.getElement(i, e); out.set(e, i * n); } const c = doc.createAccessor().setType(a.getType()).setArray(out).setBuffer(buffer); had.set(a, c); return c; };
  for (const channel of from.listChannels()) {
    const joint = joints.get(channel.getTargetNode()?.getName()), sampler = channel.getSampler();
    if (!joint || channel.getTargetPath() === "scale") continue;
    const s = doc.createAnimationSampler().setInput(plain(sampler.getInput())).setOutput(plain(sampler.getOutput())).setInterpolation(sampler.getInterpolation());
    to.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(joint).setTargetPath(channel.getTargetPath()).setSampler(s));
  }
  if (to.listChannels().length < 40) throw new Error(`${name}: only ${to.listChannels().length} of the body's joints are in the page's take`);
  return to;
}

//: The jaw as a bone. The page opens a mouth in its shader, by how much of the jaw each point of the
//: head is (_JAW) about its hinge (crowd.json jaw_pivot); Unreal's import drops the numbers. Here the
//: jaw's points hang on a bone at the hinge, its x across the face (UKerbsideGaitAnim::Mouth turns it).
//: Returns how many points it moves.
export function jawBone(doc, pivot) {
  const root = doc.getRoot(), m4 = (a) => new THREE.Matrix4().fromArray(a);
  const node = root.listNodes().find((n) => n.getSkin() && n.getMesh()?.listPrimitives().some((p) => p.getAttribute("_JAW"))), skin = node?.getSkin();
  const joints = skin?.listJoints() || [], head = joints.findIndex((j) => /Head$/.test(j.getName()));
  if (head < 0) throw new Error("the head has no jaw to hang");
  const inverse = skin.getInverseBindMatrices(), e = [], bind = m4(joints[head].getWorldMatrix()).multiply(m4(inverse.getElement(head, e)));
  const at = bind.clone().multiply(new THREE.Matrix4().makeTranslation(...pivot)), local = m4(joints[head].getWorldMatrix()).invert().multiply(at);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), k = new THREE.Vector3(); local.decompose(p, q, k);
  const jaw = doc.createNode("Jaw").setTranslation(p.toArray()).setRotation(q.toArray()).setScale(k.toArray());
  joints[head].addChild(jaw);
  const all = new Float32Array((joints.length + 1) * 16);
  for (let i = 0; i < joints.length; i += 1) all.set(inverse.getElement(i, e), i * 16);
  all.set(at.clone().invert().multiply(bind).toArray(), joints.length * 16);
  skin.addJoint(jaw).setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(all).setBuffer(root.listBuffers()[0]));
  let moved = 0;
  for (const prim of node.getMesh().listPrimitives()) {
    const share = prim.getAttribute("_JAW");
    if (!share) continue;
    const J = prim.getAttribute("JOINTS_0"), W = prim.getAttribute("WEIGHTS_0"), n = J.getCount(), js = new Uint16Array(n * 4), ws = new Float32Array(n * 4), a = [], b = [];
    for (let i = 0; i < n; i += 1) {
      J.getElement(i, a); W.getElement(i, b);
      const s = Math.max(0, Math.min(1, share.getScalar(i))), h = a.findIndex((j, c) => j === head && b[c] > 0);
      if (s > 0.004 && h >= 0) {
        let low = -1; for (let c = 0; c < 4; c += 1) if (c !== h && (low < 0 || b[c] < b[low])) low = c;
        const most = b[h]; b[h] = most * (1 - s) + b[low]; a[low] = joints.length; b[low] = most * s; moved += 1;
      }
      js.set(a, i * 4); ws.set(b, i * 4);
    }
    const put = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(root.listBuffers()[0]);
    prim.setAttribute("JOINTS_0", put("VEC4", js)).setAttribute("WEIGHTS_0", put("VEC4", ws));
  }
  if (!moved) throw new Error("nothing of the head is its jaw");
  return moved;
}

//: The walk's arms as the page swings them (npc-figures.mjs swingArms, its numbers): the file's are a
//: soldier's march, stiff from the shoulder with the elbows locked. Each is a pendulum on the stride,
//: against its own side's leg and a little after it, the elbow bent, more on the way forward.
const SWING = { arm: 0.27, forward: -0.06, lag: 0.38, out: 0.13, bend: 0.22, bendMore: 0.34, bendLag: 0.75, chest: 0.045, wrist: 0.12 };
export function civilWalk(doc) {
  const root = doc.getRoot(), walk = root.listAnimations().find((a) => a.getName() === "Walk"), body = new Map(), bones = {};
  if (!walk) throw new Error("the body has no Walk");
  for (const n of root.listNodes()) {
    const o = new THREE.Object3D();
    o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale());
    body.set(n, o);
    const key = n.getName().replace(/^mixamorig:?/i, "").toLowerCase();
    if (!bones[key]) bones[key] = n;
  }
  const top = new THREE.Object3D();
  for (const n of root.listNodes()) { for (const c of n.listChildren()) body.get(n).add(body.get(c)); }
  for (const o of body.values()) if (!o.parent) top.add(o);
  const B = (key) => { const n = bones[key]; if (!n) throw new Error(`the body has no ${key}`); return body.get(n); };
  const channels = walk.listChannels().filter((c) => body.has(c.getTargetNode())), rotated = new Map(channels.filter((c) => c.getTargetPath() === "rotation").map((c) => [c.getTargetNode(), c]));
  const length = Math.max(...channels.map((c) => { const a = c.getSampler().getInput().getArray(); return a[a.length - 1]; }));
  const sample = (t) => {
    for (const c of channels) {
      const v = sampleAt(c.getSampler(), t, c.getTargetPath() === "rotation"), o = body.get(c.getTargetNode());
      (c.getTargetPath() === "rotation" ? o.quaternion : c.getTargetPath() === "translation" ? o.position : o.scale).fromArray(v);
    }
    top.updateMatrixWorld(true);
  };
  const pos = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  const turnWorld = (o, q) => { const pw = o.parent.getWorldQuaternion(new THREE.Quaternion()); o.quaternion.premultiply(pw.clone().invert().multiply(q).multiply(pw)); o.updateMatrixWorld(true); };
  const aim = (o, from, to) => { const at = pos(o); turnWorld(o, new THREE.Quaternion().setFromUnitVectors(from.clone().sub(at).normalize(), to.clone().sub(at).normalize())); };
  const about = (x, y, z, a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), a);
  // The stride's start (the left foot furthest ahead), and the passing step, whose arms hang.
  let most = -Infinity, start = 0, least = Infinity, passing = 0;
  for (let f = 0; f < 60; f += 1) {
    const t = (f / 60) * length;
    sample(t);
    const l = pos(B("leftfoot")), r = pos(B("rightfoot")), d = Math.hypot(l.x - r.x, l.z - r.z) + Math.abs(l.y - r.y) * 2;
    if (l.z - r.z > most) { most = l.z - r.z; start = t; }
    if (d < least) { least = d; passing = t; }
  }
  sample(passing);
  const arms = ["left", "right"].flatMap((s) => ["shoulder", "arm", "forearm", "hand"].map((k) => bones[s + k])), hang = new Map(arms.map((n) => [n, body.get(n).quaternion.clone()]));
  const left = Math.sign(pos(B("leftarm")).x - pos(B("hips")).x) || 1, chest = bones.spine2 || bones.spine1, moved = [...arms, chest];
  const keys = Float32Array.from({ length: Math.max(2, Math.round(length * 30)) + 1 }, (_, i, n = Math.max(2, Math.round(length * 30))) => (i / n) * length), out = new Map(moved.map((n) => [n, new Float32Array(keys.length * 4)]));
  keys.forEach((t, i) => {
    sample(t);
    const phi = (2 * Math.PI * (t - start)) / length, swing = (side) => Math.cos(phi - SWING.lag - (side === "left" ? Math.PI : 0));
    for (const n of arms) body.get(n).quaternion.copy(hang.get(n));
    top.updateMatrixWorld(true);
    turnWorld(body.get(chest), about(0, 1, 0, SWING.chest * left * swing("right")));
    for (const side of ["left", "right"]) {
      const up = B(`${side}arm`), fore = B(`${side}forearm`), hand = B(`${side}hand`), away = side === "left" ? left : -left, c = swing(side);
      const th = SWING.arm * c + SWING.forward, ahead = Math.max(0, c);
      const d = new THREE.Vector3(away * SWING.out * (1 - 0.7 * ahead), -Math.cos(th), Math.sin(th)).normalize();
      aim(up, pos(fore), pos(up).add(d));
      const bend = SWING.bend + SWING.bendMore * (0.5 + 0.5 * Math.cos(phi - SWING.bendLag - (side === "left" ? Math.PI : 0)));
      const f = d.clone().multiplyScalar(Math.cos(bend)).add(new THREE.Vector3(0, 0, 1).sub(d.clone().multiplyScalar(d.z)).normalize().multiplyScalar(Math.sin(bend)));
      f.x -= away * 0.1 * Math.sin(bend);
      aim(fore, pos(hand), pos(fore).add(f.normalize()));
      turnWorld(hand, about(1, 0, 0, SWING.wrist * Math.sin(phi - SWING.lag - (side === "left" ? Math.PI : 0))));
    }
    for (const n of moved) {
      const q = body.get(n).quaternion, a = out.get(n);
      if (i && q.x * a[i * 4 - 4] + q.y * a[i * 4 - 3] + q.z * a[i * 4 - 2] + q.w * a[i * 4 - 1] < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      q.toArray(a, i * 4);
    }
  });
  const buffer = root.listBuffers()[0], input = doc.createAccessor().setType("SCALAR").setArray(keys).setBuffer(buffer);
  for (const n of moved) {
    const s = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType("VEC4").setArray(out.get(n)).setBuffer(buffer)).setInterpolation("LINEAR");
    walk.addSampler(s);
    if (rotated.has(n)) rotated.get(n).setSampler(s); else walk.addChannel(doc.createAnimationChannel().setTargetNode(n).setTargetPath("rotation").setSampler(s));
  }
  return moved.length;
}

//: The soldier's boots are flat where his foot bone is level; these bodies' slopes down 16 to 20
//: degrees to the toe, so in his walk and run they went about on their heels, the toes 5 to 8 cm up.
//: Each foot is pitched by that much, about the line across it. Returns the pitch, in degrees.
export function flatSoles(doc) {
  const root = doc.getRoot(), body = new Map(), named = new Map(), top = new THREE.Object3D();
  for (const n of root.listNodes()) { body.set(n, new THREE.Object3D()); const key = n.getName().replace(/^mixamorig:?/i, ""); if (!named.has(key)) named.set(key, n); }
  for (const n of root.listNodes()) for (const c of n.listChildren()) body.get(n).add(body.get(c));
  for (const o of body.values()) if (!o.parent) top.add(o);
  const rest = () => { for (const [n, o] of body) { o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale()); } top.updateMatrixWorld(true); };
  const pos = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), slope = {}, buffer = root.listBuffers()[0];
  rest();
  for (const side of ["Left", "Right"]) { const a = pos(body.get(named.get(`${side}Foot`))), b = pos(body.get(named.get(`${side}ToeBase`))); slope[side] = Math.atan2(a.y - b.y, Math.hypot(a.x - b.x, a.z - b.z)); }
  for (const clip of root.listAnimations().filter((a) => ["Walk", "Run"].includes(a.getName()))) {
    const channels = clip.listChannels().filter((c) => body.has(c.getTargetNode()));
    for (const side of ["Left", "Right"]) {
      const foot = named.get(`${side}Foot`), toe = named.get(`${side}ToeBase`), channel = channels.find((c) => c.getTargetNode() === foot && c.getTargetPath() === "rotation");
      if (!channel) throw new Error(`${clip.getName()}: ${side}Foot does not turn`);
      const from = channel.getSampler(), keys = from.getInput().getArray(), out = new Float32Array(keys.length * 4);
      keys.forEach((t, i) => {
        rest();
        for (const c of channels) {
          const turn = c.getTargetPath() === "rotation", v = sampleAt(c.getSampler(), t, turn), o = body.get(c.getTargetNode());
          (turn ? o.quaternion : c.getTargetPath() === "translation" ? o.position : o.scale).fromArray(v);
        }
        top.updateMatrixWorld(true);
        const o = body.get(foot), along = pos(body.get(toe)).sub(pos(o)).normalize(), pw = o.parent.getWorldQuaternion(new THREE.Quaternion());
        // (Across the foot, level: as it goes round with the leg.)
        const across = new THREE.Vector3(1, 0, 0).sub(along.clone().multiplyScalar(along.x)).setY(0).normalize();
        o.quaternion.premultiply(pw.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(across, slope[side])).multiply(pw)).toArray(out, i * 4);
      });
      for (let i = 1; i < keys.length; i += 1) { let d = 0; for (let k = 0; k < 4; k += 1) d += out[i * 4 + k] * out[i * 4 - 4 + k]; if (d < 0) for (let k = 0; k < 4; k += 1) out[i * 4 + k] *= -1; }
      const s = doc.createAnimationSampler().setInput(from.getInput()).setOutput(doc.createAccessor().setType("VEC4").setArray(out).setBuffer(buffer)).setInterpolation("LINEAR");
      clip.addSampler(s); channel.setSampler(s);
    }
  }
  return Object.values(slope).map((a) => Math.round(a * 573) / 10);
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
//: Uniforms (docs/city/wardrobe.mjs DUTY, and the court's): worn by those on duty, never dealt out to
//: the street (AKerbsideLiveCity::LoadAssets reads the duty off the name).
const UNIFORMS = [
  { duty: "police", top: /worksuit|female_elegantsuit/, bottom: /worksuit|female_casualsuit01/, shoes: /boots/, hat: /baseball_cap/, colours: { top: DUTY.police.top, bottom: DUTY.police.legs, shoes: DUTY.police.shoes, hat: DUTY.police.cap } },
  { duty: "paramedic", top: /worksuit|basic_tucked/, bottom: /cargo/, shoes: /boots/, hat: null, colours: { top: DUTY.paramedic.top, bottom: DUTY.paramedic.legs, shoes: DUTY.paramedic.shoes } },
  { duty: "judge", top: /elegantsuit/, bottom: /elegantsuit/, shoes: /shoes0/, hat: null, colours: { top: "#0b0b0d", bottom: "#0b0b0d", shoes: "#0d0d0d" } },
];
for (const sex of ["male", "female"]) {
  const body = crowd.bodies[sex];
  const moves = await io.read(resolve(dirname(fileURLToPath(import.meta.url)), `../../docs/city/models/moves/variants/${sex}.glb`));
  for (let n = 0; n < PER_SEX + UNIFORMS.length; n += 1) {
    const uniform = UNIFORMS[n - PER_SEX] || null;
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
    const take = (slot) => { if (bySlot[slot]?.length) { const own = uniform?.[slot] && bySlot[slot].filter((q) => uniform[slot].test(q.getName())), m = pick(r, own?.length ? own : bySlot[slot]); keep.add(m); chosen[slot] = m.getName(); return m; } return null; };
    take("eyebrows");
    let top = null, bottom = null, dress = null;
    if (!uniform && bySlot.dress && r() < 0.3) dress = take("dress");
    else { top = take("top"); bottom = take("bottom"); }
    const shoes = take("shoes");
    const hair = r() < (sex === "male" ? 0.88 : 0.97) ? take("hair") : null;
    const hat = (uniform ? uniform.hat : r() < 0.18) ? take("hat") : null;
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
      else if (uniform && uniform.colours[slot]) colour(uniform.colours[slot].slice(1));
      else if (m === top) colour(pick(r, TOP));
      else if (m === bottom) colour(pick(r, BOTTOM));
      else if (m === dress) colour(pick(r, TOP));
      else if (m === shoes) colour(pick(r, SHOES));
      else if (m === hat) colour(pick(r, HAT));
      else if (slot === "mouth") colour("5a2a2a");
    }
    const jaw = jawBone(doc, body.jaw_pivot);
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
    const stood = standAs(doc, moves, n);
    civilWalk(doc);
    flatSoles(doc);
    const feet = plantFeet(doc);
    // (After the feet are planted: a fall, or someone lying hurt, is not stood on its shoes.)
    for (const [act, take] of Object.entries(ACTS)) takeAs(doc, moves, take, act);
    await doc.transform(prune());
    const name = uniform ? `${sex}_${uniform.duty}_01` : `${sex}_${String(n + 1).padStart(2, "0")}`;
    await io.write(resolve(outDir, `${name}.glb`), doc);
    outfits.push({ name, sex, ...(uniform ? { duty: uniform.duty } : {}), jaw_points: jaw, old, tone, skin_cut: cut, feet_cm: feet, stands: stood, hair: Boolean(hair), chosen, height_m: body.height_m });
  }
}
writeFileSync(resolve(outDir, "outfits.json"), JSON.stringify({ build, merged: true, whole: true, turns: true, planted: true, civil: true, acts: true, credit: crowd.credit, clips: [...crowd.clips, ...TURNS, ...Object.keys(ACTS)], outfits }, null, 1));
console.log(JSON.stringify({ outfits: outfits.length }));
