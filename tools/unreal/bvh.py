"""A BVH motion capture file read into numbers (plain numpy: the retarget and the contact sheets use it).

    clip = read(path)          {"names", "parents", "offsets" (J,3), "turns" (T,J,3,3) world, "at" (T,J,3), "step_s"}

Joints' turns are the world's, from the file's own rest (every channel nought). Units and axes are the
file's: CMU's (docs/177-work-button.md) are y up.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

AXES = {"X": 0, "Y": 1, "Z": 2}


def _about(axis: int, degrees: np.ndarray) -> np.ndarray:
    a = np.radians(degrees)
    c, s = np.cos(a), np.sin(a)
    out = np.zeros((len(a), 3, 3))
    i, j = (axis + 1) % 3, (axis + 2) % 3
    out[:, axis, axis] = 1
    out[:, i, i] = c
    out[:, j, j] = c
    out[:, i, j] = -s
    out[:, j, i] = s
    return out


def read(path: Path, every: int = 1) -> dict:
    head, _, body = Path(path).read_text(errors="replace").partition("MOTION")
    names, parents, offsets, channels, stack, last = [], [], [], [], [], None
    for line in head.splitlines():
        w = line.split()
        if not w:
            continue
        if w[0] in ("ROOT", "JOINT"):
            names.append(w[1])
            parents.append(stack[-1] if stack else -1)
            offsets.append([0.0, 0.0, 0.0])
            channels.append([])
            last = len(names) - 1
        elif w[0] == "End":
            last = None
        elif w[0] == "{":
            stack.append(last if last is not None else -2)
        elif w[0] == "}":
            stack.pop()
        elif w[0] == "OFFSET" and last is not None:
            offsets[last] = [float(v) for v in w[1:4]]
        elif w[0] == "CHANNELS":
            channels[last] = w[2:]
    lines = [q for q in body.splitlines() if q.strip()]
    step = float(next(q for q in lines if "Frame Time" in q).split(":")[1])
    rows = np.array([[float(v) for v in q.split()] for q in lines[2:][::every]])
    count, joints = len(rows), len(names)
    turns, at, k = np.zeros((count, joints, 3, 3)), np.zeros((count, joints, 3)), 0
    offsets = np.array(offsets)
    for j in range(joints):
        own, place = np.repeat(np.eye(3)[None], count, 0), np.repeat(offsets[j][None], count, 0)
        for c in channels[j]:
            axis = AXES[c[0]]
            if c.endswith("position"):
                place = place.copy()
                place[:, axis] = rows[:, k] + (0 if parents[j] < 0 else offsets[j][axis])
            else:
                own = own @ _about(axis, rows[:, k])
            k += 1
        p = parents[j]
        turns[:, j] = own if p < 0 else turns[:, p] @ own
        at[:, j] = place if p < 0 else at[:, p] + np.einsum("tij,tj->ti", turns[:, p], place)
    return {"names": names, "parents": parents, "offsets": offsets, "turns": turns, "at": at, "step_s": step * every}
