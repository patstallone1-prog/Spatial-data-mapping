"""Motion capture of any of the free libraries, read into the one form tools/basketball/mocap.py has:
each joint's world rotation from the T-pose, the hips in metres, y up, the floor at 0.

    load(path)                  CMU (.bvh with a T-pose first), ACCAD (.bvh without), Kimodo (.npz)
    load("take:HitHead~1")      one of the page's own (takes_from first)
    load_pair(a, b)             two people captured together, in one room and one measure

ACCAD's files have no T-pose. Theirs is found: the back, the head, the collar bones and the feet from the
actor's own standing take; each limb from the way its bone lies in it and the axis its hinge turns on.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation as Rot

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "basketball"))
import mocap  # noqa: E402
from mocap import AIM, I, J, OFF, fk, flat_feet, read_bvh, swing  # noqa: E402

#: The floor of CMU's own measure: its units are inches over 0.45.
CMU_M = 0.0254 / 0.45
ACCAD_MAP = {"Spine": "ToSpine", "Spine1": "Spine", "Spine2": "Spine1"}
#: The way a hinge turns in the T-pose as it bends: elbows forward, knees back.
HINGE = {"LeftArm": (0, -1, 0), "RightArm": (0, 1, 0), "LeftUpLeg": (1, 0, 0), "RightUpLeg": (1, 0, 0)}
CHILD = {"LeftArm": "LeftForeArm", "RightArm": "RightForeArm", "LeftUpLeg": "LeftLeg", "RightUpLeg": "RightLeg"}
_stand: dict[str, dict] = {}


def frame(along, about):
    """The rotation whose x is ``along`` and whose z is as near ``about`` as it can be."""
    x = np.asarray(along, float) / np.linalg.norm(along)
    z = np.asarray(about, float) - x * (np.asarray(about, float) @ x)
    z /= np.linalg.norm(z)
    return np.stack([x, np.cross(z, x), z], 1)


def heading(R):
    """Which way each rotation faces (radians about y; 0 is +z)."""
    f = R @ np.array([0, 0, 1.0])
    return np.arctan2(f[..., 0], f[..., 2])


def _accad_rest(path: Path) -> dict:
    """The T-pose of an ACCAD actor: {joint: its rotation there}, from their standing and bending takes."""
    who = path.name.split("_")[0]
    if who in _stand:
        return _stand[who]
    here = path.parent
    stand = next(p for p in sorted(here.glob(f"{who}_A*Stand.bvh")))
    G, P, _ = read_bvh(stand)
    k = len(G["Hips"]) // 2
    across = P["LeftUpLeg"][k] - P["RightUpLeg"][k]
    face = np.arctan2(-across[2], across[0])      # (the left hip is to +x of one who faces +z)
    back = Rot.from_euler("y", -face).as_matrix()
    rest = {n: back @ G[ACCAD_MAP.get(n, n)][k] for n in J}
    # Hinges: the axis of the forearm's (the shin's) own turn where it is well bent, over every take there is of them.
    axis = {n: [] for n in CHILD}
    bone = {}
    for f in sorted(here.glob(f"{who}_*.bvh"))[::6] + [path]:
        g, p, _ = read_bvh(f)
        for up, low in CHILD.items():
            local = np.einsum("tba,tbc->tac", g[up], g[low])
            v = Rot.from_matrix(local).as_rotvec()
            bent = np.linalg.norm(v, axis=1) > 0.7
            axis[up] += list(v[bent] / np.linalg.norm(v[bent], axis=1, keepdims=True))
            bone[up] = g[up][0].T @ (p[low][0] - p[up][0])
            end = {"LeftForeArm": "LeftHand", "RightForeArm": "RightHand", "LeftLeg": "LeftFoot", "RightLeg": "RightFoot"}[low]
            bone[low] = g[low][0].T @ (p[end][0] - p[low][0])
    for up, low in CHILD.items():
        h = np.median(np.array(axis[up]), 0)
        for n in (up, low):
            to = OFF[I[AIM[n]]]
            rest[n] = frame(to, HINGE[up]) @ frame(bone[n], h).T
    # A hand lies on from its forearm; the toes with the foot.
    for s in ("Left", "Right"):
        rest[f"{s}Hand"] = rest[f"{s}ForeArm"]
        rest[f"{s}ToeBase"] = rest[f"{s}ToeBase"]
    _stand[who] = rest
    return rest


def load_accad(path: Path) -> dict:
    G, P, fps = read_bvh(path)
    rest = _accad_rest(path)
    R = np.stack([np.einsum("tab,cb->tac", G[ACCAD_MAP.get(n, n)], rest[n]) for n in J], 1)
    leg = np.linalg.norm(P["LeftLeg"][0] - P["LeftUpLeg"][0]) + np.linalg.norm(P["LeftFoot"][0] - P["LeftLeg"][0])
    s = 0.86 / leg
    return flat_feet({"fps": fps, "hips": P["Hips"] * s, "R": R, "ball": None, "curl": None, "scale": s, "name": path.stem})


def load_kimodo(path: Path) -> dict:
    import clips
    return clips.kimodo(path)


def load(path) -> dict:
    if str(path).startswith("take:"):
        return load_take(str(path)[5:])
    path = Path(path)
    if path.suffix == ".npz":
        return load_kimodo(path)
    if path.suffix == ".pt":
        return mocap.load_ballplay(path)
    return load_accad(path) if path.name.split("_")[0] in ("Male1", "Male2", "Female1") else mocap.load_cmu(path)


def load_pair(a, b) -> tuple[dict, dict]:
    """Two captured in one room: both in metres by the capture's own measure, on one floor, so that where a hand
    held the other's arm it still does as near as a person of another build can hold it."""
    out = []
    for p in (a, b):
        c = mocap.load_cmu(Path(p))
        c["hips"] = np.stack([c["hips"][:, 0] / c["scale"] * CMU_M, c["hips"][:, 1], c["hips"][:, 2] / c["scale"] * CMU_M], 1)
        out.append(c)
    n = min(len(c["hips"]) for c in out)
    for c in out:
        c["hips"], c["R"] = c["hips"][:n], c["R"][:n]
    return out[0], out[1]


_takes: dict | None = None


def takes_from(path) -> None:
    """The page's own takes (tools/unreal/dump_takes.mjs), from now on ``load("take:<name>")``."""
    global _takes
    import json
    _takes = json.loads(Path(path).read_text())


def load_take(name: str) -> dict:
    t, b = _takes["takes"][name], _takes["bodies"]["male"]
    R = Rot.from_quat(np.array(t["turns"]).reshape(-1, 4)).as_matrix().reshape(len(t["turns"]), 22, 3, 3)
    off = np.array(b["offsets"])
    leg = np.linalg.norm(off[I["LeftLeg"]]) + np.linalg.norm(off[I["LeftFoot"]])
    hips = np.array(t["hips"]) * (0.86 / leg)
    hips[:, 1] += mocap.ANKLE_H - b["ankle"] * 0.86 / leg
    return {"fps": float(_takes["fps"]), "hips": hips, "R": R, "ball": None, "curl": None, "scale": 0.86 / leg, "name": name}
