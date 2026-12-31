#!/usr/bin/env node
// The takes the page already has (docs/city/models/moves/variants: docs/85) as turns from the captures' T-pose, so that
// tools/moves/build.py can measure and pack them with the rest; and the two bodies they are fitted to.
//
//   node tools/unreal/dump_takes.mjs <out.json> <take> [take ...]
//
// The T-pose is the one basketball stands its figures in (docs/city/hoops/wear.mjs).
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import * as THREE from "three";
import { MeshoptDecoder } from "meshoptimizer";
import { J } from "../../docs/city/hoops/motion.mjs";
import { Wear } from "../../docs/city/hoops/wear.mjs";
import { poseRig, readTake, rigOf } from "./crime_models.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), FPS = 30, [out, ...want] = process.argv.slice(2);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }), said = { fps: FPS, joints: Object.keys(J), bodies: {}, takes: {} };
for (const sex of ["male", "female"]) {
  const doc = await io.read(path.join(ROOT, `docs/city/models/moves/variants/${sex}.glb`)), rig = rigOf(doc), list = [...rig.by.values()].filter((o) => o.name.startsWith("mixamorig")), at = new Map(list.map((o, i) => [o, i]));
  const wear = new Wear(list.map((o) => ({ name: o.name.replace(/^mixamorig[:_]?/, ""), parent: at.has(o.parent) ? at.get(o.parent) : -1, m: [...o.matrixWorld.elements] })));
  const head = list.find((o) => /Head$/.test(o.name)).getWorldPosition(new THREE.Vector3()).y, by = new Map(wear.joint.map((j, i) => [j, i]));
  said.bodies[sex] = { offsets: wear.offsets, ankle: wear.ankle, head, hips: wear.pos[by.get(0)] };
  if (sex !== "male") continue;
  const q = new THREE.Quaternion(), r = new THREE.Quaternion(), p = new THREE.Vector3();
  for (const name of want) {
    const a = doc.getRoot().listAnimations().find((x) => x.getName() === name); if (!a) { console.error("no take", name); continue; }
    const take = readTake(doc, a), end = Math.max(...take.map((c) => c.times[c.times.length - 1])), n = Math.max(2, Math.round(end * FPS) + 1), turns = [], hips = [];
    for (let i = 0; i < n; i += 1) {
      poseRig(rig, take, Math.min(end, i / FPS)); const row = [];
      for (let j = 0; j < said.joints.length; j += 1) { const b = by.get(j); list[b].getWorldQuaternion(q); r.set(...wear.ref[b]).invert(); q.multiply(r); row.push([q.x, q.y, q.z, q.w].map((v) => Math.round(v * 1e5) / 1e5)); }
      turns.push(row); list[by.get(0)].getWorldPosition(p); hips.push([p.x, p.y, p.z].map((v) => Math.round(v * 1e4) / 1e4));
    }
    said.takes[name] = { turns, hips };
  }
}
writeFileSync(out, JSON.stringify(said)); console.log(Object.keys(said.takes).length, "takes", said.bodies.male.head, said.bodies.male.ankle, said.bodies.female.head);
