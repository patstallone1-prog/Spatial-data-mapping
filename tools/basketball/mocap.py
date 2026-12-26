"""Read the captured basketball (fetch_mocap.py) into one canonical form.

A clip is: ``fps``; ``hips`` (T,3) metres, y up; ``R`` (T,J,3,3), each joint's world rotation measured
from the canonical T-pose (y up, facing +z, arms out along x, palms down, soles flat); ``ball``
(T,3) or None; ``curl`` (T,2), how far the fingers are closed, or None. Because every rotation is
"from the T-pose", any body with the same joints can wear it: its own T-pose turned by R.
"""
from __future__ import annotations

import zipfile
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation as Rot

J = ["Hips", "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
     "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
     "RightShoulder", "RightArm", "RightForeArm", "RightHand"]
PARENT = [-1, 0, 1, 2, 3, 0, 5, 6, 7, 0, 9, 10, 11, 12, 11, 14, 15, 16, 11, 18, 19, 20]
I = {n: i for i, n in enumerate(J)}
# The canonical person: 1.80 m, offsets in the T-pose (metres).
OFF = np.array([[0, 0, 0], [.095, -.05, 0], [0, -.43, 0], [0, -.43, 0], [0, -.065, .15],
                [-.095, -.05, 0], [0, -.43, 0], [0, -.43, 0], [0, -.065, .15],
                [0, .09, 0], [0, .11, 0], [0, .13, 0], [0, .19, 0], [0, .09, .015],
                [.06, .14, 0], [.125, 0, 0], [.275, 0, 0], [.255, 0, 0],
                [-.06, .14, 0], [-.125, 0, 0], [-.275, 0, 0], [-.255, 0, 0]], float)
ANKLE_H = .09
AIM = {"LeftUpLeg": "LeftLeg", "LeftLeg": "LeftFoot", "RightUpLeg": "RightLeg", "RightLeg": "RightFoot",
       "LeftArm": "LeftForeArm", "LeftForeArm": "LeftHand", "RightArm": "RightForeArm", "RightForeArm": "RightHand"}


def fk(hips, R):
    P = np.zeros((len(hips), len(J), 3))
    P[:, 0] = hips
    for j in range(1, len(J)):
        P[:, j] = P[:, PARENT[j]] + np.einsum("tij,j->ti", R[:, PARENT[j]], OFF[j])
    return P


def swing(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    if c > 1 - 1e-9:
        return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


# ---- CMU (BVH) ----------------------------------------------------------------------------------------
CMU_MAP = {"Spine": "LowerBack", "Spine1": "Spine", "Spine2": "Spine1", "Neck": "Neck1"}


def read_bvh(path: Path):
    names, parents, offs, chans, stack = [], [], [], [], []
    lines = path.read_text(errors="replace").splitlines()
    k, cur = 0, -1
    while not lines[k].startswith("MOTION"):
        w = lines[k].split()
        if w and w[0] in ("ROOT", "JOINT"):
            names.append(w[1])
            parents.append(stack[-1] if stack else -1)
            offs.append(None)
            chans.append([])
            cur = len(names) - 1
        elif w and w[0] == "End":
            cur = -1
        elif w and w[0] == "{":
            stack.append(cur)
        elif w and w[0] == "}":
            stack.pop()
        elif w and w[0] == "OFFSET" and stack[-1] >= 0 and offs[stack[-1]] is None:
            offs[stack[-1]] = [float(x) for x in w[1:4]]
        elif w and w[0] == "CHANNELS":
            chans[stack[-1]] = w[2:]
        k += 1
    n, dt = int(lines[k + 1].split()[1]), float(lines[k + 2].split()[2])
    D = np.array([[float(x) for x in row.split()] for row in lines[k + 3:k + 3 + n]])
    G, P, c = {}, {}, 0
    for j, nm in enumerate(names):
        pos, rot, axes, vals = np.tile(np.array(offs[j], float), (n, 1)), np.tile(np.eye(3), (n, 1, 1)), "", []
        for h in chans[j]:
            if h.endswith("position"):
                pos[:, "XYZ".index(h[0])] = D[:, c]
            else:
                axes += h[0]
                vals.append(D[:, c])
            c += 1
        if axes:
            rot = Rot.from_euler(axes, np.stack(vals, -1), degrees=True).as_matrix()   # (capitals: intrinsic)
        if parents[j] < 0:
            G[nm], P[nm] = rot, pos
        else:
            p = names[parents[j]]
            G[nm] = G[p] @ rot
            P[nm] = P[p] + np.einsum("tij,tj->ti", G[p], pos)
    return G, P, 1 / dt


def load_cmu(path: Path, fps=60):
    G, P, f = read_bvh(path)
    step = max(1, round(f / fps))
    src = {n: CMU_MAP.get(n, n) for n in J}
    R = np.stack([G[src[n]] for n in J], 1)
    T = R[0].copy()                                      # (frame 0 of this conversion is a T-pose)
    pos = {n: P[src[n]] for n in J}
    out = np.einsum("tjab,jcb->tjac", R, T)
    for a, b in AIM.items():                             # (limbs that were not quite on their axes in it)
        out[:, I[a]] = out[:, I[a]] @ swing(OFF[I[b]], pos[b][0] - pos[a][0])
    leg = np.linalg.norm(pos["LeftLeg"][0] - pos["LeftUpLeg"][0]) + np.linalg.norm(pos["LeftFoot"][0] - pos["LeftLeg"][0])
    s = .86 / leg
    return flat_feet({"fps": f / step, "hips": (P["Hips"] * s)[1:][::step], "R": out[1:][::step], "ball": None, "curl": None, "scale": s, "name": path.stem})


# ---- BallPlay-M (SMPL-X joint order of its MuJoCo body) --------------------------------------------------
FINGERS = [(f, k) for f in ("Index", "Middle", "Pinky", "Ring", "Thumb") for k in (1, 2, 3)]
SM = ["Pelvis", "L_Hip", "L_Knee", "L_Ankle", "L_Toe", "R_Hip", "R_Knee", "R_Ankle", "R_Toe", "Torso", "Spine", "Spine2", "Chest", "Neck", "Head",
      "L_Thorax", "L_Shoulder", "L_Elbow", "L_Wrist"] + [f"L_{f}{k}" for f, k in FINGERS] + \
     ["R_Thorax", "R_Shoulder", "R_Elbow", "R_Wrist"] + [f"R_{f}{k}" for f, k in FINGERS]
SM_PARENT = {"L_Hip": "Pelvis", "L_Knee": "L_Hip", "L_Ankle": "L_Knee", "L_Toe": "L_Ankle", "R_Hip": "Pelvis", "R_Knee": "R_Hip", "R_Ankle": "R_Knee",
             "R_Toe": "R_Ankle", "Torso": "Pelvis", "Spine": "Torso", "Spine2": "Spine", "Chest": "Spine2", "Neck": "Chest", "Head": "Neck",
             "L_Thorax": "Chest", "L_Shoulder": "L_Thorax", "L_Elbow": "L_Shoulder", "L_Wrist": "L_Elbow",
             "R_Thorax": "Chest", "R_Shoulder": "R_Thorax", "R_Elbow": "R_Shoulder", "R_Wrist": "R_Elbow"}
SM_MAP = dict(zip(J, ["Pelvis", "L_Hip", "L_Knee", "L_Ankle", "L_Toe", "R_Hip", "R_Knee", "R_Ankle", "R_Toe", "Torso", "Spine2", "Chest", "Neck", "Head",
                      "L_Thorax", "L_Shoulder", "L_Elbow", "L_Wrist", "R_Thorax", "R_Shoulder", "R_Elbow", "R_Wrist"]))


def read_pt(path: Path):
    """The one float tensor in a torch zip, read as bytes (nothing in the file is unpickled or run)."""
    z = zipfile.ZipFile(path)
    a = np.frombuffer(z.read(next(n for n in z.namelist() if n.endswith("data/0"))), "<f4")
    if a.size % 337:
        raise ValueError(f"{path}: {a.size} floats are not rows of 337")
    return a.reshape(-1, 337).astype(float)


def load_ballplay(path: Path):
    a = read_pt(path)
    n = len(a)
    dof, body = a[:, 9:165].reshape(n, 52, 3), a[:, 165:324].reshape(n, 53, 3)
    G = {"Pelvis": Rot.from_rotvec(a[:, 3:6]).as_matrix()}
    for i, nm in enumerate(SM[1:]):
        p = SM_PARENT.get(nm) or (nm[:-1] + str(int(nm[-1]) - 1) if nm[-1] != "1" else nm[0] + "_Wrist")
        G[nm] = G[p] @ Rot.from_rotvec(dof[:, i]).as_matrix()
    C = np.array([[0, 1, 0], [0, 0, 1], [1, 0, 0]], float)   # (its world is z up)
    R = np.stack([np.einsum("ab,tbc->tac", C, G[SM_MAP[k]]) for k in J], 1)
    curl = np.stack([np.mean([np.linalg.norm(dof[:, SM.index(f"{s}_{f}{k}") - 1], axis=-1) for f in ("Index", "Middle", "Ring", "Pinky") for k in (1, 2, 3)], 0) for s in "LR"], -1)
    s = .86 / .8262
    return flat_feet({"fps": 60., "hips": a[:, :3] @ C.T * s, "R": R, "ball": a[:, 324:327] @ C.T * s, "curl": curl, "scale": s,
                      "src": body @ C.T * s, "contact": a[:, 336], "name": path.stem})


# ---- both -------------------------------------------------------------------------------------------------
def flat_feet(c):
    """A planted foot is flat. Each capture's marker model tilts the foot its own way, so the tilt a foot has
    when it stands still on the floor is taken out of the whole clip; and the floor is put at 0."""
    R, hips, dt = c["R"], c["hips"], 1 / c["fps"]
    for s in ("Left", "Right"):
        P = fk(hips, R)
        f, t = I[s + "Foot"], I[s + "ToeBase"]
        v = np.linalg.norm(np.gradient(P[:, f], dt, axis=0), axis=-1)
        still = (v < .25) & (P[:, f, 1] - np.percentile(P[:, f, 1], 3) < .04)
        if still.sum() < 8:
            still = v <= np.percentile(v, 10)
        fwd = R[still][:, f] @ np.array([0, 0, 1.])
        pitch = np.median(np.arcsin(np.clip(fwd[:, 1], -1, 1)))
        q = Rot.from_euler("x", pitch).as_matrix()
        for j in (f, t):
            R[:, j] = R[:, j] @ q
        c.setdefault("foot_tilt", []).append(round(float(np.degrees(pitch)), 1))
    P = fk(hips, R)
    sole = np.minimum(P[:, I["LeftFoot"], 1], P[:, I["RightFoot"], 1]) - ANKLE_H
    sole = np.minimum(sole, np.minimum(P[:, I["LeftToeBase"], 1], P[:, I["RightToeBase"], 1]) - .025)
    c["floor"] = floor = float(np.percentile(sole, 6))
    c["hips"] = hips - [0, floor, 0]
    if c["ball"] is not None:
        c["ball"] = c["ball"] - [0, floor, 0]
    return c


def load(path):
    path = Path(path)
    return load_cmu(path) if path.suffix == ".bvh" else load_ballplay(path)
