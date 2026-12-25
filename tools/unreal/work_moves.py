"""The work button's captured moves (docs/177-work-button.md): sweeping, washing a window, painting,
hammering, fishing, lifting a box, from Carnegie Mellon's motion capture (mocap.cs.cmu.edu, free for
any use), put on the Soldier's joints as the page's other takes are. crime_models.mjs ``work`` puts
them on each of the city's bodies.

    Blender --background --python tools/unreal/work_moves.py -- <folder of CMU .bvh> <Soldier.glb> <out dir>

Nothing is posed here: each clip is a stretch of a take, kept on the spot; one that goes round is cut
where its end runs best on into its beginning, and the seam blended over a fifth of a second.
"""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bvh  # noqa: E402

#: name: (take, from s, to s, goes round, least length of the round s)
CLIPS = {
    "Sweep": ("79_55", 1.5, 4.5, True, 1.4),
    "WashWindow": ("79_44", 2.3, 6.2, True, 2.0),
    "PaintWall": ("79_43", 1.5, 6.6, True, 2.2),
    "Hammer": ("62_08", 1.9, 5.4, True, 1.0),
    "Cast": ("79_35", 1.4, 3.7, False, 0),
    "HoldRod": ("79_35", 4.0, 5.4, True, 0.8),
    "Reel": ("79_34", 2.9, 5.1, True, 0.8),
    "LiftBox": ("26_10", 0.5, 3.8, False, 0),
    "HoldBox": ("26_10", 3.8, 5.0, True, 0.6),
}
#: CMU's joints by the names the bodies have.
JOINTS = {"Hips": "Hips", "LowerBack": "Spine", "Spine": "Spine1", "Spine1": "Spine2", "Neck": "Neck", "Head": "Head"}
for S in ("Left", "Right"):
    JOINTS.update({f"{S}{j}": f"{S}{j}" for j in ("Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase")})
#: Which of them point somewhere in the T-pose that a body can be swung to (the rest stand as they are).
LIMBS = {f"{S}{a}": f"{S}{b}" for S in ("Left", "Right") for a, b in (("Arm", "ForeArm"), ("ForeArm", "Hand"), ("UpLeg", "Leg"), ("Leg", "Foot"))}
SEAM = 6


def turn_between(a: np.ndarray, b: np.ndarray, share: float) -> np.ndarray:
    """From ``a`` part of the way to ``b`` (rotation matrices), by the shortest way."""
    r = a.T @ b
    angle = np.arccos(np.clip((np.trace(r) - 1) / 2, -1, 1))
    if angle < 1e-6:
        return a
    k = (r - r.T) / (2 * np.sin(angle))
    t = angle * share
    return a @ (np.eye(3) + np.sin(t) * k + (1 - np.cos(t)) * k @ k)


def stretch(take: dict, start: float, end: float, loops: bool, least: float) -> tuple[np.ndarray, np.ndarray]:
    """The frames kept, as (turns from the T-pose, hips): on the spot, and going round where asked."""
    step, rest = take["step_s"], take["turns"][0]
    a, b = round(start / step), min(len(take["at"]) - 1, round(end / step))
    turns = np.einsum("tjab,jcb->tjac", take["turns"][a:b + 1], rest)
    hips = take["at"][a:b + 1, 0].copy()
    if loops:
        at = take["at"][a:b + 1] - take["at"][a:b + 1, :1]
        best, n, few = None, len(at), max(SEAM + 2, round(least / step))
        for i in range(0, n - few):
            for j in range(i + few, n - SEAM):
                off = np.linalg.norm(at[i:i + SEAM] - at[j:j + SEAM], axis=2).mean()
                if best is None or off < best[0]:
                    best = (off, i, j)
        off, i, j = best
        lead_t, lead_h = turns[j:j + SEAM], hips[j:j + SEAM]
        turns, hips = turns[i:j].copy(), hips[i:j].copy()
        for f in range(SEAM):
            share = (f + 1) / (SEAM + 1)
            for q in range(turns.shape[1]):
                turns[f, q] = turn_between(lead_t[f, q], turns[f, q], share)
            hips[f] = lead_h[f] * (1 - share) + hips[f] * share
        print(f"   round of {len(turns) * step:.2f} s, seam {off:.2f} in")
    # (On the spot: where they stand, from the middle of where they stood.)
    for axis in (0, 2):
        hips[:, axis] -= hips[:, axis].mean() if loops else hips[0, axis]
    return turns, hips


def main():
    import bpy

    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "avatars"))
    import build_kimodo_moves as kimodo

    folder, soldier, out = (Path(a) for a in sys.argv[sys.argv.index("--") + 1:][:3])
    arm = kimodo.import_target(soldier)
    C = kimodo.to_blender(kimodo.forward(arm))
    takes, made, dirs, height = {}, [], None, None
    for name, (file, start, end, loops, least) in CLIPS.items():
        if file not in takes:
            takes[file] = bvh.read(folder / f"{file}.bvh", 4)
        take = takes[file]
        ix, at = {n: k for k, n in enumerate(take["names"])}, take["at"][0]
        ahead = np.cross(at[ix["LeftArm"]] - at[ix["RightArm"]], [0, 1, 0])
        if ahead[2] < 0:
            raise RuntimeError(f"{file}: stands the other way round in its T-pose")
        dirs = {JOINTS[a]: ((at[ix[b]] - at[ix[a]]) / np.linalg.norm(at[ix[b]] - at[ix[a]])).tolist() for a, b in LIMBS.items()}
        height = at[ix["Hips"]][1] - min(at[ix["LeftToeBase"]][1], at[ix["RightToeBase"]][1])
        ref, hips_loc = kimodo.reference(arm, dirs, C)
        print("KERBSIDE MOVE", name, file)
        turns, hips = stretch(take, start, end, loops, least)
        # (Turned to face the way the body does: the hips' own heading at the clip's start.)
        fwd = turns[: max(1, len(turns) // 2), 0] @ np.array([0.0, 0.0, 1.0])
        yaw = np.arctan2(fwd[:, 0].mean(), fwd[:, 2].mean())
        c, s = np.cos(-yaw), np.sin(-yaw)
        face = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        turns = np.einsum("ab,tjbc->tjac", face, turns)
        hips = hips @ face.T
        lift = at[ix["Hips"]][1] - height
        hips[:, 1] -= lift
        keep = [k for k, n in enumerate(take["names"]) if n in JOINTS]
        action, _ = kimodo.bake(arm, {"G": turns[:, keep], "hips": hips, "bones": [JOINTS[take["names"][k]] for k in keep]}, ref, hips_loc, C, height, name)
        made.append(action)
    for action in made:
        arm.animation_data.nla_tracks.new().strips.new(action.name, 0, action)
    for action in made:
        action.name = action.name.removeprefix("kimodo ")
    out.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out / "work.glb"), export_format="GLB", export_animations=True, export_animation_mode="ACTIONS",
                              export_force_sampling=True, export_materials="NONE", export_morph=False, export_def_bones=False)
    print("KERBSIDE WORK MOVES", len(made), (out / "work.glb").stat().st_size)


if __name__ == "__main__":
    main()
