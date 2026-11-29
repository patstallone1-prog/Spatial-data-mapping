"""Kimodo's variations (tools/avatars/kimodo_prep.py's clips) retargeted onto the game's own
skeletons: one GLB per body in ``docs/city/models/moves/variants``, beside the captured moves (which
this leaves alone). Run inside Blender (no add-ons needed):

    ~/Applications/Blender.app/Contents/MacOS/Blender -b --python tools/avatars/build_kimodo_moves.py -- \
        --clips <prep dir> --target male=docs/city/models/moves/male.glb \
        --target female=docs/city/models/moves/female.glb --target soldier=docs/city/models/moves/soldier.glb \
        --out docs/city/models/moves/variants

The target is the body's moves GLB (its skeleton and one triangle): the clips bind to the figure
the page already has by bone name, as the captured moves do.

The retarget is the one build_moves.py does, with the source given as numbers rather than a rig:
every target bone is first swung to point where its SOMA bone points in Kimodo's standard T-pose,
and every frame each bone is turned by the same world rotation that took the SOMA bone from that
T-pose to the frame (Kimodo's global rotations are exactly that: its T-pose is the identity). The
hips travel, scaled by the two hips' heights. The pose bones' keys are worked out directly (each
bone's basis from its parent's posed matrix) and written to the curves in one go.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bmesh  # noqa: F401  (Blender)
import bpy
import mathutils
import numpy as np

PREFIX = "mixamorig:"


def args():
    p = argparse.ArgumentParser()
    p.add_argument("--clips", type=Path, required=True)
    p.add_argument("--target", action="append", required=True, help="name=path.glb")
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--only", nargs="*", default=None, help="clip names (Move~k) or moves")
    p.add_argument("--takes", type=int, default=None, help="at most this many takes of each move (k <= takes)")
    p.add_argument("--prefix", default="", help="before each body's file name (crowd-: the crowd's own, smaller file)")
    p.add_argument("--manifest", default="variants.json", help="the manifest's name ('' for none)")
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def import_target(path: Path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.context.scene.render.fps_base = 1
    bpy.ops.import_scene.gltf(filepath=str(path))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    arm.animation_data_create()
    arm.animation_data.action = None
    for track in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(track)
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()
    return arm


def forward(arm):
    pb = arm.pose.bones
    foot, toe = pb[f"{PREFIX}LeftFoot"], pb[f"{PREFIX}LeftToeBase"]
    v = (arm.matrix_world @ toe.tail) - (arm.matrix_world @ foot.head)
    v.z = 0
    return v.normalized()


def to_blender(facing: mathutils.Vector) -> mathutils.Matrix:
    """SOMA (y up, facing +z) to Blender world (z up), turned to face where the target faces."""
    C = mathutils.Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))   # (x, y, z) -> (x, -z, y): +z ahead -> -y
    if mathutils.Vector((0, -1, 0)).dot(facing) < 0:
        C = mathutils.Matrix.Rotation(math.pi, 3, "Z") @ C
    return C


def reference(arm, dirs: dict, C: mathutils.Matrix):
    """The target swung into Kimodo's T-pose: each mapped bone pointed along its SOMA bone. Returns
    each bone's world rotation (quaternion) and the hips' world place, in that pose."""
    names = [b.name for b in arm.data.bones]   # (parents before children)
    ref = {}
    for n in names:
        short = n.removeprefix(PREFIX)
        pb = arm.pose.bones[n]
        world = arm.matrix_world @ pb.matrix
        if short in dirs:
            want = (C @ mathutils.Vector(dirs[short])).normalized()
            have = (world.to_3x3() @ mathutils.Vector((0, 1, 0))).normalized()
            swing = have.rotation_difference(want)
            new = mathutils.Matrix.LocRotScale(world.to_translation(), swing @ world.to_quaternion(), world.to_scale())
            pb.matrix = arm.matrix_world.inverted() @ new
            bpy.context.view_layer.update()
        ref[n] = (arm.matrix_world @ pb.matrix).to_quaternion()
    hips_loc = (arm.matrix_world @ arm.pose.bones[f"{PREFIX}Hips"].matrix).to_translation()
    for pb in arm.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    bpy.context.view_layer.update()
    return ref, hips_loc


def bake(arm, clip: dict, ref: dict, hips_loc, C: mathutils.Matrix, src_hips_h: float, name: str):
    """One clip as an action: the rotation of every bone and the hips' place, every frame."""
    G, hips, bones = clip["G"], clip["hips"], [str(b) for b in clip["bones"]]
    T = G.shape[0]
    Cq = C.to_quaternion()
    A = arm.matrix_world
    A_rot = A.to_quaternion()
    A_inv = A.inverted()
    ratio = hips_loc.z / src_hips_h   # (target hips over the ground, metres, against Kimodo's)
    data_bones = arm.data.bones
    order = [b.name for b in data_bones]
    src_index = {PREFIX + b: i for i, b in enumerate(bones)}
    rest = {b.name: b.matrix_local.copy() for b in data_bones}
    rest_rel = {b.name: (rest[b.parent.name].inverted() @ rest[b.name]).to_quaternion() if b.parent else rest[b.name].to_quaternion() for b in data_bones}
    parent = {b.name: (b.parent.name if b.parent else None) for b in data_bones}
    hips_name = PREFIX + "Hips"
    keys_q = {n: np.zeros((T, 4)) for n in order}
    keys_l = np.zeros((T, 3))
    for t in range(T):
        arm_rot = {}
        for n in order:
            if n in src_index:
                g = mathutils.Matrix(G[t, src_index[n]].tolist()).to_quaternion()
                world = (Cq @ g @ Cq.inverted()) @ ref[n]
                want = A_rot.inverted() @ world
            else:
                want = None
            p = parent[n]
            base = (arm_rot[p] @ rest_rel[n]) if p else rest_rel[n]
            if want is None:
                arm_rot[n] = base
                q = mathutils.Quaternion()
            else:
                q = base.inverted() @ want
                arm_rot[n] = want
            prev = keys_q[n][t - 1] if t else None
            v = np.array([q.w, q.x, q.y, q.z])
            if prev is not None and np.dot(prev, v) < 0:
                v = -v
            keys_q[n][t] = v
        # The hips' place: from Kimodo's (its standing height at the T-pose's), scaled to this body.
        d = C @ mathutils.Vector((float(hips[t, 0]), float(hips[t, 1]) - src_hips_h, float(hips[t, 2])))
        world_loc = hips_loc + d * ratio
        arm_loc = A_inv @ world_loc
        r = rest[hips_name]
        if parent[hips_name]:
            raise RuntimeError("Hips has a parent: not handled")
        local = r.to_3x3().inverted() @ (arm_loc - r.to_translation())
        keys_l[t] = (local.x, local.y, local.z)
    action = bpy.data.actions.new(f"kimodo {name}")
    arm.animation_data.action = action
    frames = np.arange(T, dtype=np.float64)

    def curve(path, index, values, group):
        fc = action.fcurves.new(data_path=path, index=index, action_group=group)
        fc.keyframe_points.add(T)
        fc.keyframe_points.foreach_set("co", np.stack([frames, values], -1).ravel())
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
        fc.update()

    for n in order:
        if n not in src_index and n != hips_name:
            continue
        for i in range(4):
            curve(f'pose.bones["{n}"].rotation_quaternion', i, keys_q[n][:, i], n)
    for i in range(3):
        curve(f'pose.bones["{hips_name}"].location', i, keys_l[:, i], hips_name)
    arm.animation_data.action = None
    return action, ratio


def build(target_name: str, target: Path, clips_dir: Path, prep: dict, out: Path, only=None, takes=None, prefix="") -> dict:
    arm = import_target(target)
    facing = forward(arm)
    C = to_blender(facing)
    ref, hips_loc = reference(arm, prep["tpose_dirs"], C)
    made, report = [], {}
    for clip_name, info in prep["clips"].items():
        if only and clip_name not in only and info["move"] not in only:
            continue
        if takes and info["k"] > takes:
            continue
        clip = dict(np.load(clips_dir / f"{clip_name}.npz"))
        action, ratio = bake(arm, clip, ref, hips_loc, C, prep["tpose_hips_m"], clip_name)
        made.append(action)
        scale = arm.matrix_world.to_scale().z or 1
        r = info["reach"]
        report[clip_name] = {"move": info["move"], "k": info["k"], "loops": info["kind"] == "loop", "blend": info["blend"],
                             "frames": info["frames"], "duration_s": info["duration_s"],
                             "reach": {"hand": r["hand"], "at_s": r["at_s"], "ahead_m": round(r["ahead_m"] * ratio, 3), "up_m": round(r["up_m"] * ratio, 3)}}
        del scale
    for action in made:
        arm.animation_data.nla_tracks.new().strips.new(action.name, 0, action)
    for a in made:
        a.name = a.name.removeprefix("kimodo ")
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"{prefix}{target_name}.glb"
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_animations=True,
                              export_animation_mode="ACTIONS", export_force_sampling=True,
                              export_materials="NONE", export_morph=False, export_def_bones=False)
    return {"file": path.name, "bytes": path.stat().st_size, "clips": report}


def main():
    a = args()
    prep = json.loads((a.clips / "prep.json").read_text())
    manifest = {"schema": "kerbside.move-variants/1",
                "source": "NVIDIA Kimodo (Kimodo-SOMA-RP-v1, NVIDIA Open Model License; trained on Bones Rigplay optical motion capture), generated per tools/avatars/kimodo_moves.py, retargeted by tools/avatars/build_kimodo_moves.py",
                "fps": 30, "targets": {}}
    for spec in a.target:
        name, path = spec.split("=", 1)
        manifest["targets"][name] = build(name, Path(path), a.clips, prep, a.out, a.only, a.takes, a.prefix)
    if a.manifest:
        (a.out / a.manifest).write_text(json.dumps(manifest, indent=1) + "\n")
    print(json.dumps({k: v["bytes"] for k, v in manifest["targets"].items()}))


if __name__ == "__main__":
    main()
