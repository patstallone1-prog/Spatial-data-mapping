// The pistol's moves fitted to the city's bodies (tools/unreal/crime_models.mjs): the pose stands where a person stands.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// The exporter's own packages (tools/unreal/package.json): without them there is nothing to test.
const tool = fileURLToPath(new URL("../tools/unreal/crime_models.mjs", import.meta.url)), need = createRequire(tool), get = async (name) => import(pathToFileURL(need.resolve(name)).href);
let kit = null;
try { const [three, core, ext, mesh, own] = [await get("three"), await get("@gltf-transform/core"), await get("@gltf-transform/extensions"), await get("meshoptimizer"), await import(pathToFileURL(tool).href)]; kit = { THREE: three.Vector3 ? three : three.default, ...core, ...ext, ...mesh, ...own }; } catch (error) { if (!/Cannot find (package|module)/.test(String(error))) throw error; }
test("aimed: both hands out ahead at the height of the shoulders, both feet on the ground", { skip: kit ? false : "the exporter's packages are not installed" }, async () => {
  const { THREE, NodeIO, ALL_EXTENSIONS, MeshoptDecoder, PISTOL, fitTakes, poseRig, rigOf } = kit; await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }), V = fileURLToPath(new URL("../docs/city/models/moves/variants/", import.meta.url));
  const soldier = await io.read(`${V}soldier.glb`), pistol = await io.read(fileURLToPath(new URL("../unreal/assets/crime/moves/pistol.glb", import.meta.url)));
  for (const sex of ["male", "female"]) {
    const body = await io.read(`${V}${sex}.glb`), takes = new Map(fitTakes(soldier, body, pistol, Object.values(PISTOL))), rig = rigOf(body), at = (j) => rig.by.get(`mixamorig:${j}`).getWorldPosition(new THREE.Vector3());
    poseRig(rig, takes.get("Aim"), 0.1); const chest = at("Spine2"), neck = at("Neck");
    // (The city's people face +z.)
    for (const side of ["Left", "Right"]) { const h = at(`${side}Hand`); assert.ok(h.z - chest.z > 0.3, `${sex} ${side} hand ${h.z - chest.z} m ahead`); assert.ok(Math.abs(h.y - neck.y) < 0.2, `${sex} ${side} hand ${h.y - neck.y} m from the shoulders' height`); }
    for (const take of takes.values()) for (const t of [0, 0.3, 0.6]) { poseRig(rig, take, t); const foot = Math.min(at("LeftFoot").y, at("RightFoot").y); assert.ok(foot > 0.03 && foot < 0.2, `${sex} ankle at ${foot} m`); assert.ok(at("Head").y > 1.2 && at("Head").y < 1.8); }
  }
});

test("hands up: both of them over the head from first to last, in the take the bodies are given", { skip: kit ? false : "the exporter's packages are not installed" }, async () => {
  const { THREE, NodeIO, ALL_EXTENSIONS, MeshoptDecoder, poseRig, rigOf } = kit; await MeshoptDecoder.ready; const { CLIPS, readTake } = await import(pathToFileURL(tool).href);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }), V = fileURLToPath(new URL("../docs/city/models/moves/variants/", import.meta.url));
  assert.match(readFileSync(new URL("../tools/unreal/build_crowd_outfits.mjs", import.meta.url), "utf8"), new RegExp(`HandsUp: "${CLIPS.HandsUp}"`), "the outfits are built with the same one");
  for (const sex of ["male", "female"]) {
    const body = await io.read(`${V}${sex}.glb`), take = readTake(body, body.getRoot().listAnimations().find((a) => a.getName() === CLIPS.HandsUp)), rig = rigOf(body), at = (j) => rig.by.get(`mixamorig:${j}`).getWorldPosition(new THREE.Vector3()).y;
    for (const t of [0, 0.5, 1, 1.5, 1.9]) { poseRig(rig, take, t); for (const side of ["Left", "Right"]) assert.ok(at(`${side}Hand`) - at("Head") > 0.15, `${sex} ${side} hand ${at(`${side}Hand`) - at("Head")} m over the head at ${t} s`); }
  }
});
