"""The library of captured moves, cut, measured and packed (docs/199-fight.md).

    python tools/moves/build.py <library folder> <takes.json>        (takes.json: tools/unreal/dump_takes.mjs)

Reads ``src/`` there and writes beside it:

    moves.json   every move in numbers: how long, when and where it lands, how far apart two people stand, whose it is
    moves.bin    the same with the motion itself, for Unreal (tools/unreal/moves_setup.py, KerbsideMoves.h)
    INDEX.md     the same for reading

and into the repository ``server/live/moves.json`` (the numbers the rules use) and ``tools/moves/INDEX.md``.

What is stored of a pose is each joint's turn from the captures' T-pose, so any of the city's bodies can wear it; the way
the body goes over the ground is kept apart from it (``root``), so that whoever wears it is moved exactly as far as their
feet say. Lengths are in legs: a longer-legged body steps further. All else is in metres for a body 1.75 m tall.
"""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial.transform import Rotation as Rot
from scipy.spatial.transform import Slerp

sys.path.insert(0, str(Path(__file__).parent))
import canon as C  # noqa: E402
import takes as T  # noqa: E402
from canon import I, J  # noqa: E402

FPS = 30
TALL = 1.75
ROOT = Path(__file__).resolve().parents[2]
UP = np.array([0.0, 1.0, 0.0])
#: Where on a body a blow goes: (joint, from it in its own turn: left, up, ahead), metres.
AT = {"head": ("Head", (0, 0.05, 0.115)), "side": ("Head", (0.075, 0.03, 0.05)), "chin": ("Head", (0, -0.015, 0.095)),
      "chest": ("Spine2", (0, 0.03, 0.135)), "belly": ("Spine1", (0, -0.03, 0.125)), "ribs": ("Spine1", (0.135, 0.02, 0.06)),
      "nape": ("Head", (0, 0.04, -0.09)), "back": ("Spine2", (0, 0.02, -0.125))}
#: And what strikes: the knuckles, the ball of the foot, the shin.
TIP = {"LeftHand": (0.088, 0, 0), "RightHand": (-0.088, 0, 0), "LeftFoot": (0, -0.045, 0.13), "RightFoot": (0, -0.045, 0.13)}


class Body:
    """The page's man (docs/city/models/moves): what everything is measured on."""

    def __init__(self, said: dict):
        off = np.array(said["offsets"])
        self.k = TALL / (said["head"] + 0.215)
        self.off, self.ankle = off * self.k, said["ankle"] * self.k
        self.leg = np.linalg.norm(self.off[I["LeftLeg"]]) + np.linalg.norm(self.off[I["LeftFoot"]])

    def stand(self, hips: np.ndarray, R: np.ndarray) -> np.ndarray:
        P = np.zeros((len(hips), len(J), 3))
        P[:, 0] = (hips - [0, C.mocap.ANKLE_H, 0]) * (self.leg / 0.86) + [0, self.ankle, 0]
        for j in range(1, len(J)):
            p = C.mocap.PARENT[j]
            P[:, j] = P[:, p] + np.einsum("tij,j->ti", R[:, p], self.off[j])
        return P


def turn_y(a: float) -> np.ndarray:
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def cut(c: dict, t0: float, t1: float, rate: float = 1.0) -> dict:
    """The stretch from ``t0`` to ``t1`` (s), thirty pictures a second, ``rate`` times as fast."""
    n = max(2, int(round((t1 - t0) / rate * FPS)) + 1)
    at = np.clip(t0 + np.arange(n) * rate / FPS, 0, (len(c["hips"]) - 1) / c["fps"]) * c["fps"]
    x = np.arange(len(c["hips"]))
    hips = np.stack([np.interp(at, x, c["hips"][:, k]) for k in range(3)], 1)
    R = np.stack([Slerp(x, Rot.from_matrix(c["R"][:, j]))(at).as_matrix() for j in range(len(J))], 1)
    return {"fps": FPS, "hips": hips, "R": R, "name": c["name"]}


def speed(p: np.ndarray, fps: float) -> np.ndarray:
    return np.linalg.norm(np.gradient(gaussian_filter1d(p, 1.0, axis=0), 1 / fps, axis=0), axis=1)


def tip(P, R, limb, more=0.0):
    return P[:, I[limb]] + np.einsum("tij,j->ti", R[:, I[limb]], np.array(TIP[limb]) * (1 + more / np.linalg.norm(TIP[limb])))


def round_of(c: dict, body: Body, least: float) -> dict:
    """The best whole round in a stretch: where its end runs on into its beginning, the seam blended."""
    P = body.stand(c["hips"], c["R"])
    rel = P - P[:, :1] * [1, 0, 1]
    n, few, seam = len(rel), int(least * FPS), 6
    best = None
    for i in range(0, max(1, n - few - seam)):
        for j in range(i + few, n - seam):
            off = np.linalg.norm(rel[i:i + seam] - rel[j:j + seam], axis=2).mean()
            if best is None or off < best[0]:
                best = (off, i, j)
    if best is None:
        return c
    _, i, j = best
    hips, R = c["hips"][i:j].copy(), c["R"][i:j].copy()
    for f in range(seam):
        k = (f + 1) / (seam + 1)
        for q in range(len(J)):
            R[f, q] = Slerp([0, 1], Rot.from_matrix(np.stack([c["R"][j + f, q], c["R"][i + f, q]])))([k]).as_matrix()[0]
        hips[f] = c["hips"][j + f] * (1 - k) + c["hips"][i + f] * k
    return {**c, "hips": hips, "R": R}


def rooted(c: dict, face: float, body: Body, *, still=False, rises=False, turns=None, carried=False, flight=False) -> dict:
    """The body's way over the ground taken out of its pose: ``root`` (x to its left, up, ahead: in legs; and its turn,
    radians), from where it stands at first, facing ``face``. ``still``: it is not to go anywhere."""
    B = turn_y(-face)
    R = np.einsum("ab,tjbc->tjac", B, c["R"])
    hips = (c["hips"] - c["hips"][0] * [1, 0, 1]) @ B.T
    n = len(hips)
    root = np.zeros((n, 4))
    if carried:
        # Somebody else has the body (a climb: KerbsideClimb.cpp): the lower foot stays at its feet, the hips over it.
        P = body.stand(hips, R)
        low = gaussian_filter1d(np.minimum(P[:, I["LeftFoot"], 1], P[:, I["RightFoot"], 1]), 0.1 * FPS, mode="nearest")
        hips[:, 1] -= (low - body.ankle) / body.leg * 0.86
        for k in (0, 2):
            hips[:, k] -= gaussian_filter1d(hips[:, k], 0.15 * FPS, mode="nearest")
    elif flight:
        # (A jump: how high and how far they are is the game's to say. What stands or hangs lowest of their feet is at theirs, the hips over them.)
        P = body.stand(hips, R)
        toe = body.ankle + body.off[I["LeftToeBase"]][1]
        low = np.min([np.minimum(P[:, I[q + "Foot"], 1] - body.ankle, P[:, I[q + "ToeBase"], 1] - toe) for q in ("Left", "Right")], 0)
        hips[:, 1] -= np.maximum(0, gaussian_filter1d(low, 0.02 * FPS, mode="nearest")) / body.leg * 0.86
        way = gaussian_filter1d(hips, 0.15 * FPS, axis=0, mode="nearest") if np.hypot(*(hips[-1] - hips[0])[[0, 2]]) > 0.5 else hips.mean(0)
        hips[:, [0, 2]] -= (way if way.ndim == 2 else np.tile(way, (n, 1)))[:, [0, 2]]
    elif still:
        hips[:, [0, 2]] -= hips[:, [0, 2]].mean(0)
    else:
        for k in (0, 2):
            s = gaussian_filter1d(hips[:, k], 0.12 * FPS, mode="nearest")
            root[:, k] = s - s[0]
        yaw = np.unwrap(C.heading(R[:, 0]))
        end = yaw[-min(6, n):].mean() - yaw[:min(6, n)].mean()
        if turns if turns is not None else abs(np.degrees(end)) > 40:
            s = gaussian_filter1d(yaw, 0.2 * FPS, mode="nearest")
            root[:, 3] = s - s[0]
        if rises:
            P = body.stand(hips, R)
            low = np.minimum(P[:, I["LeftFoot"], 1], P[:, I["RightFoot"], 1])
            a, b = low[:4].mean(), low[-4:].mean()
            h = gaussian_filter1d(hips[:, 1], 0.1 * FPS, mode="nearest")
            share = np.clip((h - h[0]) / (h[-1] - h[0]), 0, 1) if abs(b - a) > 0.12 and abs(h[-1] - h[0]) > 0.05 else np.zeros(n)
            root[:, 1] = share * (b - a) / body.leg * 0.86
            hips[:, 1] -= (a - body.ankle) / body.leg * 0.86
    hips[:, [0, 2]] -= root[:, [0, 2]]
    hips[:, 1] -= root[:, 1]
    # (Its own turn taken out of the pose, about where it stands.)
    for t in range(n):
        if root[t, 3]:
            Q = turn_y(-root[t, 3])
            R[t], hips[t] = np.einsum("ab,jbc->jac", Q, R[t]), Q @ hips[t]
    return {"fps": FPS, "hips": hips, "R": R, "root": root, "name": c["name"]}


def placed(m: dict, body: Body) -> tuple[np.ndarray, np.ndarray]:
    """Where every joint of a rooted move is, and its turns, from where the body stood at first (m)."""
    P = body.stand(m["hips"], m["R"])
    R = m["R"].copy()
    s = body.leg / 0.86
    for t, (x, y, z, a) in enumerate(m["root"]):
        Q = turn_y(a)
        P[t] = P[t] @ Q.T + np.array([x, y, z]) * s
        R[t] = np.einsum("ab,jbc->jac", Q, R[t])
    return P, R


def mirrored(c: dict) -> dict:
    """The same done with the other side: left and right changed over."""
    other = [I[n.replace("Left", "#").replace("Right", "Left").replace("#", "Right")] for n in J]
    M = np.diag([-1.0, 1.0, 1.0])
    return {**c, "hips": c["hips"] * [-1, 1, 1], "R": np.einsum("ab,tjbc,cd->tjad", M, c["R"][:, other], M)}


def spliced(c: dict, a: float, b: float) -> dict:
    """What is between ``a`` and ``b`` (s) left out, the two ends run into each other over a sixth of a second."""
    f = c["fps"]
    i, j, n = int(a * f), int(b * f), max(2, int(f / 6))
    hips, R = np.concatenate([c["hips"][:i], c["hips"][j:]]), np.concatenate([c["R"][:i], c["R"][j:]])
    for q in range(n):
        k = (q + 1) / (n + 1)
        x, y = i - n + q, min(j - n + q, len(c["hips"]) - 1)
        hips[x] = c["hips"][x] * (1 - k) + c["hips"][y] * k
        for m in range(len(J)):
            R[x, m] = Slerp([0, 1], Rot.from_matrix(np.stack([c["R"][x, m], c["R"][y, m]])))([k]).as_matrix()[0]
    return {**c, "hips": hips, "R": R}


def planted(c: dict, body: Body, slow=0.4, least=0.17) -> dict:
    """The feet kept where they were put: a foot that stands creeps a few centimetres in a generated take. Each stretch in which it
    goes slower than ``slow`` (m/s) is held to one place, and what that moves it by is let go of over the steps between."""
    P, R = body.stand(c["hips"], c["R"]), c["R"].copy()
    n, t = len(P), np.arange(len(P))
    for s in ("Left", "Right"):
        a, b, e = I[s + "UpLeg"], I[s + "Leg"], I[s + "Foot"]
        x = P[:, e][:, [0, 2]]
        still = np.linalg.norm(np.gradient(gaussian_filter1d(x, 0.05 * c["fps"], axis=0), 1 / c["fps"], axis=0), axis=1) < slow
        knots, want = [], []
        i = 0
        while i < n:
            j = i
            while j < n and still[j] == still[i]:
                j += 1
            if still[i] and j - i >= least * c["fps"]:
                knots += list(range(i, j))
                want += list(np.median(x[i:j], 0) - x[i:j])
            i = j
        if not knots:
            continue
        off = np.stack([np.interp(t, knots, np.array(want)[:, k]) for k in (0, 1)], 1)
        off = gaussian_filter1d(off, 0.03 * c["fps"], axis=0, mode="nearest")
        for k in range(n):
            A, B, E = P[k, a], P[k, b], P[k, e]
            to = E + [off[k, 0], 0, off[k, 1]]
            l1, l2 = np.linalg.norm(B - A), np.linalg.norm(E - B)
            way = to - A
            far = np.clip(np.linalg.norm(way), abs(l1 - l2) + 0.01, l1 + l2 - 0.001)
            way /= np.linalg.norm(way)
            pole = (B - A) - way * ((B - A) @ way)
            if np.linalg.norm(pole) < 1e-4:
                pole = R[k, a] @ [0, 0, 1] - way * ((R[k, a] @ [0, 0, 1]) @ way)
            pole /= np.linalg.norm(pole)
            cos = np.clip((l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), -1, 1)
            knee, end = A + way * l1 * cos + pole * l1 * np.sqrt(1 - cos * cos), A + way * far
            for j, u, v in ((a, B - A, knee - A), (b, E - B, end - knee)):
                u, v = u / np.linalg.norm(u), v / np.linalg.norm(v)
                w = np.cross(u, v)
                m = np.linalg.norm(w)
                if m > 1e-9:
                    R[k, j] = Rot.from_rotvec(w / m * np.arctan2(m, u @ v)).as_matrix() @ R[k, j]
    return {**c, "R": R}


def climbing(c: dict, face: float, body: Body, first: str) -> dict:
    """One stride up or down captured steps, made to go round on a slope that is not there: the way ahead and the way up are taken
    out evenly, so that a foot on its step goes back and down along the slope as it would on a moving stair. Whoever wears it is
    on a line through the middles of the real treads, and the game sets each foot on its own (KerbsideStairs.h)."""
    Q = turn_y(-face)
    R = np.einsum("ab,tjbc->tjac", Q, c["R"])
    hips = (c["hips"] - c["hips"][0] * [1, 0, 1]) @ Q.T
    n = len(hips)
    k = np.linspace(0, 1, n)
    P = body.stand(hips, R)
    foot = I[first]
    goes = P[-1, foot] - P[0, foot]                     # (it stands at the start and, a stride on, at the end)
    hips = hips - np.outer(k, goes) / body.leg * 0.86
    # Closed: what is left between the last picture and the first, given back over the last third.
    share = np.clip((k - 0.66) / 0.34, 0, 1)
    share = share * share * (3 - 2 * share)
    gap = hips[0] - hips[-1]
    hips = hips + np.outer(share, gap)
    for j in range(R.shape[1]):
        v = (Rot.from_matrix(R[0, j]) * Rot.from_matrix(R[-1, j]).inv()).as_rotvec()
        R[:, j] = (Rot.from_rotvec(np.outer(share, v)) * Rot.from_matrix(R[:, j])).as_matrix()
    # The line at its feet: a sole half way through its stand is on it.
    P = body.stand(hips, R)
    at = [P[np.argmin(np.abs(P[:, I[f]] - P[:, 0])[:, 2] + 9 * (P[:, I[f], 1] > np.median(P[:, I[f], 1]))), I[f], 1] for f in ("LeftFoot", "RightFoot")]
    hips[:, 1] -= (np.mean(at) - body.ankle) / body.leg * 0.86
    hips[:, [0, 2]] -= hips[:, [0, 2]].mean(0)
    return {**c, "hips": hips, "R": R, "goes": goes}


def rounded(v, n=3):
    return [round(float(x), n) for x in np.ravel(v)]


def one(name: str, m: dict, src: Path, body: Body) -> tuple[dict, dict | None]:
    raw = C.load(m["src"] if m["src"].startswith("take:") else src / m["src"])
    if m.get("mirror"):
        raw = mirrored(raw)
    P = body.stand(raw["hips"], raw["R"])
    f, rate, end = raw["fps"], m.get("rate", 1.0), len(raw["hips"]) / raw["fps"]
    said = {"id": name, "what": m["what"], "group": m["group"], "people": 1}
    face = C.heading(raw["R"][:, 0])
    hit = None
    if m["group"] == "blow":
        x, v = tip(P, raw["R"], m["limb"], m.get("tool", 0)), None
        v = speed(x - P[:, 0], f)
        hit = m["hit"]
        k = int(hit * f)
        a = k if "t" not in m else 0
        while a > 0 and k - a < 0.62 * f and not (v[a] < 0.55 and k - a > 0.1 * f):
            a -= 1
        b = k + int(0.3 * f)
        while b < len(v) - 1 and b - k < 0.95 * f and v[b] > 0.4:
            b += 1
        span = (max(0, a / f - 0.1), min(end, b / f + 0.12))
        span = m.get("t") or span
        # (The one struck stands where the blow goes.)
        o = P[int(span[0] * f), 0]
        g = x[k] - o
        face0 = np.arctan2(g[0], g[2])
    elif m["group"] == "block":
        x = P[:, I[m["limb"].replace("ForeArm", "Hand")]] - P[:, I["Spine2"]]
        rest = np.median(x[: max(3, int(0.3 * f))], 0)
        far = np.linalg.norm(x - rest, axis=1)
        hit = m.get("hit") or int(np.argmax(far > far.max() * 0.93)) / f
        span = (max(0, hit - 0.42), min(end, hit + 0.95))
        face0 = float(np.arctan2(*(raw["R"][int(span[0] * f), I["Head"]] @ [0, 0, 1])[[0, 2]]))
    elif m["group"] == "dodge" and "t" not in m:
        h = P[:, 13] - P[:, [I["LeftFoot"], I["RightFoot"]]].mean(1)
        far = np.linalg.norm(h - h[: max(3, int(0.3 * f))].mean(0), axis=1)
        hit = int(np.argmax(far > far.max() * 0.9)) / f
        span = (max(0, hit - 0.45), min(end, hit + 0.95))
        face0 = float(np.arctan2(*(raw["R"][int(span[0] * f), I["Head"]] @ [0, 0, 1])[[0, 2]]))
    else:
        span = m.get("t") or (0.0, end)
        if m.get("tail"):
            # (Its last part: from full pace backwards to standing.)
            v = speed(P[:, 0], f)
            stop = len(v) - 1
            while stop > 0 and v[stop] < 0.25:
                stop -= 1
            span = (max(0, stop / f - m["tail"]), min(end, stop / f + 0.35))
        if m.get("best"):
            span = (span[0] + 0.5, min(span[1], span[0] + 9))
        k0 = int(span[0] * f)
        face0 = float(face[k0])
        if m["group"] == "guard" and name not in ("GuardUp", "GuardDown") or name == "LeapBack":
            # (Side on to the other: they face where they look.)
            face0 = float(np.arctan2(*(raw["R"][k0, I["Head"]] @ [0, 0, 1])[[0, 2]]))
        if m["group"] == "seat" and not m.get("turns") and m["part"] != "up":
            # (Faced as they sit: that is the way the seat looks.)
            face0 = float(face[min(len(face), int(span[1] * f)) - 1])
        if m["group"] == "up":
            face0 = float(face[min(len(face), int(span[1] * f)) - 1])
        if m["group"] in ("climb",):
            g = P[min(len(P) - 1, int(span[1] * f)), 0] - P[k0, 0]
            if np.hypot(g[0], g[2]) > 0.3:
                face0 = float(np.arctan2(g[0], g[2]))
                if name == "ClimbDown":
                    face0 += np.pi
    file = m["src"]
    said |= {"file": file, "stretch_s": rounded(span, 2), "rate": rate, **T.whose(m["src"])}
    if m.get("file_only"):
        return said | {"seconds": round(end, 2), "packed": False}, None
    if m.get("over"):
        yaw = np.unwrap(C.heading(raw["R"][:, 0]))
        a, b = yaw[int(span[0] * f)], yaw[int(span[1] * f) - 1]
        k = np.clip(gaussian_filter1d((yaw - a) / (b - a), 0.2 * f, mode="nearest"), 0, 1)
        raw = {**raw, "hips": raw["hips"] + np.outer(1 - k * k * (3 - 2 * k), [np.sin(a), 0, np.cos(a)]) * m["over"]}
    if m.get("skip"):
        raw, span = spliced(raw, *m["skip"]), (span[0], span[1] - (m["skip"][1] - m["skip"][0]))
    if m["group"] == "seat":
        raw = planted(raw, body)
    c = cut(raw, *span, rate)
    if m.get("back"):
        c = {**c, "hips": c["hips"][::-1].copy(), "R": c["R"][::-1].copy()}
        face0 = float(C.heading(c["R"][0, 0]))
    if m.get("sway"):
        c = {**c, "hips": np.concatenate([c["hips"], c["hips"][-2:0:-1]]), "R": np.concatenate([c["R"], c["R"][-2:0:-1]])}
    elif m.get("root") == "slope":
        P = body.stand(c["hips"], c["R"])
        first = m.get("first", "LeftFoot")
        g = P[-1, I[first]] - P[0, I[first]]
        c = climbing(c, float(np.arctan2(g[0], g[2])), body, first)
        said["stride"] = {"rise": round(float(c["goes"][1]), 3), "ahead": round(float(c["goes"][2]), 3)}
        # When each foot is on its step, in shares of the stride: still on the slope going by under it.
        Q, n = body.stand(c["hips"], c["R"]), len(c["hips"]) - 1
        said["stands"] = {}
        for foot in ("LeftFoot", "RightFoot"):
            w = np.concatenate([Q[:-1, I[foot]] + np.outer(np.arange(n) / n + k, c["goes"]) for k in range(3)])
            on = (np.linalg.norm(np.gradient(w, axis=0), axis=1) * FPS < 0.55)[n:2 * n]
            on = on | (np.roll(on, 1) & np.roll(on, -1)) | (np.roll(on, 2) & np.roll(on, -2))
            a = max(range(n), key=lambda i: next((k for k in range(n) if not on[(i + k) % n]), n))
            long = next((k for k in range(n) if not on[(a + k) % n]), n)
            said["stands"][foot] = [round(a / n, 2), round((a + long) % n / n, 2)]
        r = {"fps": FPS, "hips": c["hips"], "R": c["R"], "root": np.zeros((len(c["hips"]), 4)), "name": c["name"]}
        return said | {"seconds": round((len(c["hips"]) - 1) / FPS, 3), "frames": len(c["hips"]), "packed": True, "loop": True, "goes": [0.0, 0.0, 0.0, 0.0]}, r
    elif m.get("loop"):
        c = round_of(c, body, m.get("best", 1.0))
    if m["group"] == "blow":
        # (Faced so that the blow goes straight ahead on the very picture it lands on.)
        Q = body.stand(c["hips"], c["R"])
        k = min(len(Q) - 1, int(round((hit - span[0]) / rate * FPS)))
        g = tip(Q, c["R"], m["limb"], m.get("tool", 0))[k] - Q[0, 0]
        face0 = float(np.arctan2(g[0], g[2]))
    r = rooted(c, face0, body, still=m.get("root") == "still", carried=m.get("root") == "carried", flight=m.get("root") == "flight", rises=m["group"] == "climb", turns=m.get("turns", False) if m["group"] == "seat" else False if m["group"] in ("blow", "block", "dodge", "fall", "up") else None)
    if m.get("send"):
        u = np.clip((np.arange(len(r["root"])) / FPS - 0.12) / 0.5, 0, 1)
        r["root"][:, 2] -= m["send"] * u * (2 - u)
    P, R = placed(r, body)
    n = len(P)
    said |= {"seconds": round((n - 1) / FPS, 3), "frames": n, "packed": True}
    said["goes"] = rounded([*(r["root"][-1, :3] * body.leg / 0.86), np.degrees(r["root"][-1, 3])], 2)
    if hit is not None:
        k = min(n - 1, int(round((hit - span[0]) / rate * FPS)))
        said["hit"] = {"t": round(k / FPS, 3)}
        if m["group"] == "blow":
            x = tip(P, R, m["limb"], m.get("tool", 0))
            said["hit"] |= {"limb": m["limb"], "zone": m["zone"], "at": rounded(x[k]), "speed": round(float(speed(x, FPS)[max(0, k - 2):k + 1].max()), 1)}
        elif m["group"] == "block":
            s = "Left" if "Left" in m["limb"] else "Right"
            said["hit"] |= {"limb": m["limb"], "zone": m["zone"], "at": rounded((P[k, I[s + "ForeArm"]] * 0.45 + P[k, I[s + "Hand"]] * 0.55) + [0, 0, 0.045])}
        else:
            said["hit"] |= {"zone": m["zone"], "head": rounded(P[k, 13])}
    if m["group"] in ("hit", "fall", "guard", "dodge", "block", "police"):
        # Where a blow would find them as this begins: what a pair is laid out by.
        said["take"] = {}
        for z, (j, off) in AT.items():
            for side in ((1, -1) if off[0] else (1,)):
                key = z if not off[0] else z + ("L" if side > 0 else "R")
                said["take"][key] = rounded(P[0, I[j]] + R[0, I[j]] @ np.array([off[0] * side, off[1], off[2]]))
    if m["group"] in ("fall", "up"):
        # Which way the head lies from the hips, degrees to the left of ahead: how one that lies is joined to one that gets up.
        k = n - 1 if m["group"] == "fall" else 0
        g = P[k, I["Neck"]] - P[k, 0]
        said["lies"] = round(float(np.degrees(np.arctan2(g[0], g[2]))), 1)
        said["on"] = "back" if (R[k, I["Spine2"]] @ [0, 0, 1])[1] > 0.35 else "face" if (R[k, I["Spine2"]] @ [0, 0, 1])[1] < -0.35 else "side"
    if m.get("jump"):
        said["jump"] = [round((t - span[0]) / rate, 3) for t in m["jump"]]
    if m.get("mouth"):
        # Where the lips are, and when what is in the right hand is there (its middle four centimetres past the palm's).
        lips = P[:, 13] + np.einsum("tij,j->ti", R[:, 13], [0, -0.03, 0.10])
        held = P[:, I["RightHand"]] + np.einsum("tij,j->ti", R[:, I["RightHand"]], [-0.08, 0, 0])
        d = np.linalg.norm(held - lips, axis=1)
        near = np.flatnonzero(d < d.min() + 0.03)
        said["mouth"] = {"t": round(float(d.argmin()) / FPS, 2), "from": round(float(near[0]) / FPS, 2), "to": round(float(near[-1]) / FPS, 2), "off_m": round(float(d.min()), 3)}
    if m["group"] == "cook":
        # Where the wrists are while it lasts (to their left, up, ahead): what a cook is stood by, so that the hands are over the board or the pan.
        said["hands"] = {h: {"mid": rounded(np.median(P[:, I[h]], 0)), "low": round(float(P[:, I[h], 1].min()), 3), "far": round(float(P[:, I[h], 2].max()), 3)} for h in ("LeftHand", "RightHand")}
    if m["group"] in ("hit", "fall"):
        v = speed(P[:, 13], FPS)
        said["starts"] = round(next((i for i in range(n) if v[i] > 0.4), 0) / FPS, 3)
    for k in ("both", "tool", "early", "hold", "loop", "zone", "goes_to"):
        if k in m:
            said[k] = m[k]
    if m["group"] == "hit" and "goes" in m:
        said["way"] = m["goes"]
    return said, r


def grip_of(PA, PB, k: int) -> dict | None:
    """Which of A's hands holds which part of B at frame ``k``: the nearest, along the arm."""
    best = None
    for s in ("Left", "Right"):
        h = PA[k, I[s + "Hand"]]
        for t in ("Left", "Right"):
            for up, low in ((t + "Arm", t + "ForeArm"), (t + "ForeArm", t + "Hand")):
                a, b = PB[k, I[up]], PB[k, I[low]]
                u = float(np.clip((h - a) @ (b - a) / ((b - a) @ (b - a)), 0.05, 0.95))
                d = np.linalg.norm(h - (a + (b - a) * u))
                if best is None or d < best[0]:
                    best = (d, {"hand": s + "Hand", "on": up, "along": round(u, 2), "apart_m": round(float(d), 3)})
    return best[1]


def pair(name: str, m: dict, src: Path, body: Body) -> list[tuple[dict, dict | None]]:
    a, b = C.load_pair(src / m["src"][0], src / m["src"][1])
    end = (len(a["hips"]) - 1) / a["fps"]
    span = m.get("t") or (0.0, end)
    ca, cb = cut(a, *span), cut(b, *span)
    fa = float(C.heading(ca["R"][0, 0]))
    fb = float(C.heading(cb["R"][0, 0]))
    ra, rb = rooted(ca, fa, body), rooted(cb, fb, body)
    # (Where they stand is the room's own measure; how far each goes is their legs'.)
    gap = turn_y(-fa) @ ((cb["hips"][0] - ca["hips"][0]) * [1, 0, 1])
    PA, RA = placed(ra, body)
    PB, RB = placed(rb, body)
    Q = turn_y(fb - fa)
    PB = PB @ Q.T + gap
    n, out = len(PA), []
    base = {"what": m["what"], "group": m["group"], "people": 2, "file": list(m["src"]), "stretch_s": rounded(span, 2), "rate": 1.0, **T.whose(m["src"]),
            "seconds": round((n - 1) / FPS, 3), "frames": n, "packed": True}
    meet = {"at": rounded(gap[[0, 2]]), "yaw": round(float(np.degrees((fb - fa + np.pi) % (2 * np.pi) - np.pi)), 1)}
    if "hold_at" in m:
        k = min(n - 1, int(round((m["hold_at"] - span[0]) * FPS))) if m["hold_at"] >= span[0] else 0
        near = min(range(max(0, k - 8), min(n, k + 9)), key=lambda i: grip_of(PA, PB, i)["apart_m"])
        meet["grip"] = {"t": round(near / FPS, 3), **grip_of(PA, PB, near)}
    for who, r in (("A", ra), ("B", rb)):
        out.append(({"id": f"{name}.{who}", "with": f"{name}.{'B' if who == 'A' else 'A'}", **base, "goes": rounded([*(r["root"][-1, :3] * body.leg / 0.86), np.degrees(r["root"][-1, 3])], 2), "meet": meet}, r))
    return out


#: What a blow brings, by where it is thrown: the light ones, and those that put somebody down.
ANSWER = {
    "head": {"hit": ["HitHeadBack", "HitHeadLeft", "HitHeadRight"], "hard": ["ReelBack", "Reel"], "fall": ["FallBack", "FallBackTurn"], "block": ["BlockHigh?", "Block?"], "dodge": ["DodgeLeft", "DodgeRight", "DuckLeft", "DuckRight", "LeapBack"]},
    "side": {"hit": ["HitHead>", "HitSide?"], "hard": ["Reel", "ReelBack"], "fall": ["FallBackTurn", "FallBack"], "block": ["Block?", "BlockHigh?"], "dodge": ["DuckLeft", "DuckRight", "LeapBack"]},
    "chin": {"hit": ["HitUppercut", "HitHeadBack"], "hard": ["HitUppercut", "ReelBack", "Reel"], "fall": ["FallBack"], "block": ["Block?"], "dodge": ["LeapBack"]},
    "ribs": {"hit": ["HitBellyRight", "HitBelly2"], "hard": ["HitBelly"], "fall": ["FallDown"], "block": ["BlockLow?"], "dodge": ["LeapBack"]},
    "belly": {"hit": ["HitBelly", "HitBelly2"], "hard": ["HitBelly"], "fall": ["FallDown"], "block": ["BlockLow?"], "dodge": ["LeapBack"]},
    "chest": {"hit": ["HitBelly2"], "hard": ["ReelBack"], "fall": ["FallBack"], "block": ["BlockLow?"], "dodge": ["LeapBack"]},
}


def answers(said: dict[str, dict]) -> list[dict]:
    """Each blow with each thing it can bring: how far apart they stand, how far aside, and when the other's part begins."""
    out = []
    for a in said.values():
        if a["group"] != "blow":
            continue
        limb, zone, at = a["hit"]["limb"], a["hit"]["zone"], a["hit"]["at"]
        left = limb.startswith("Left")
        kinds = {k: list(v) for k, v in ANSWER[zone].items()}
        if "PushKick" in a["id"]:
            kinds["hit"], kinds["hard"] = ["Shoved"], ["ShovedBack"]
        if a["id"].startswith("Shove"):
            kinds = {"hit": ["Shoved", "ShovedStep"], "hard": ["ShovedBack"], "fall": ["FallBack"], "dodge": ["LeapBack"], "block": ["BlockLeft", "BlockRight"]}
        if a["id"] not in ("UppercutLeft", "UppercutRight"):
            # From behind: they face the way A does.
            b = said["HitFromBehind"]
            to = b["take"]["nape" if zone in ("head", "side") else "back"]
            out.append({"a": a["id"], "b": b["id"], "end": "behind", "zone": zone, "turn": 0, "apart": round(at[2] - to[2], 3), "aside": round(at[0] - to[0], 3), "high": round(to[1] - at[1], 3), "b_at": round(a["hit"]["t"] - b["starts"] + 0.02, 3)})
        for end, names in kinds.items():
            for want in names:
                # (?: the arm on the side the blow comes from. >: knocked the way it goes.)
                b = said[want.replace("?", "Right" if left else "Left").replace(">", "Right" if not left else "Left")]
                if end == "block":
                    to, start = b["hit"]["at"], a["hit"]["t"] - b["hit"]["t"]
                    if abs(to[1] - at[1]) > 0.42 and not a["id"].startswith("Shove"):
                        continue
                elif end == "dodge":
                    to = b["take"]["head" if zone in ("head", "side", "chin") else zone if zone in b["take"] else zone + "L"]
                    start = a["hit"]["t"] - (b.get("hit") or {"t": 0.3})["t"]
                else:
                    # (From their left as they stand comes what A swings from A's right.)
                    key = zone if zone in b["take"] else zone + ("R" if left else "L")
                    to, start = b["take"][key], a["hit"]["t"] - b["starts"] + 0.02
                out.append({"a": a["id"], "b": b["id"], "end": end, "zone": zone, "apart": round(at[2] + to[2], 3), "aside": round(at[0] + to[0], 3), "high": round(to[1] - at[1], 3), "b_at": round(start, 3)})
    return out


def write_bin(path: Path, said: list[dict], motion: dict[str, dict], pairs: list[dict]) -> None:
    """KBMV, version, how long the JSON is, the JSON (its moves with where their frames begin), then the frames: hips and
    root as floats (3 + 4), then 22 turns of four 16-bit parts."""
    blob, at, book = bytearray(), 0, []
    for m in said:
        r = motion.get(m["id"])
        if r is None:
            continue
        n = len(r["hips"])
        q = Rot.from_matrix(r["R"].reshape(-1, 3, 3)).as_quat().reshape(n, len(J), 4)
        for t in range(1, n):
            q[t][np.einsum("ja,ja->j", q[t], q[t - 1]) < 0] *= -1
        for t in range(n):
            blob += struct.pack("<7f", *(r["hips"][t] / 0.86), *(r["root"][t, :3] / 0.86), r["root"][t, 3])
            blob += np.round(q[t] * 32767).astype("<i2").tobytes()
        book.append({k: v for k, v in m.items() if k not in ("what", "source", "licence", "file", "stretch_s", "rate", "packed")} | {"from": at})
        at += n
    head = json.dumps({"fps": FPS, "tall": TALL, "joints": list(J), "ankle": round(C.mocap.ANKLE_H / 0.86, 5), "moves": book, "pairs": pairs, "girth": json.loads(Path(__file__).with_name("girth.json").read_text())["people"], "under": json.loads(Path(__file__).with_name("girth.json").read_text()).get("under", {}), "credits": T.CREDITS}, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    path.write_bytes(b"KBMV" + struct.pack("<III", 1, len(head), at) + head + blob)


def index_md(said: list[dict], pairs: list[dict]) -> str:
    L = ["# Captured moves", "", f"{len(said)} moves, made by `tools/moves/build.py` from `tools/moves/takes.py` (do not edit). In Unreal a move is asked for by its id: "
         "`Walker->PlayAct(TEXT(\"ClimbUp\"))`, once, or `HoldAct` for one that goes round; for two people, `UKerbsideMoves`. Metres are for a body 1.75 m tall; `goes` is how far it takes the body: "
         "to its left, up, ahead, and its turn in degrees (left is positive).", "",
         "\"In Unreal\": in the pack `moves.bin`, which `tools/unreal/moves_setup.py` brings in once for every body; `file only`: not in the pack (the basketball court plays its own copies: tools/basketball/clips.py).", ""]
    names = {"stairs": "On stairs", "blow": "Blows", "guard": "Guard and small steps", "block": "Blocks", "dodge": "Dodges", "hit": "Being hit", "fall": "Going down", "up": "Getting up", "climb": "Climbing, over and down", "seat": "On to every kind of seat, on it, and up (KerbsideSeat)", "eat": "Eating and drinking", "jump": "A jump, from standing and out of a run (KerbsideJump)", "sit": "Sitting, standing, speaking", "ball": "Basketball",
             "cook": "At a kitchen's worktop", "police": "Police", "grab": "Two: grabbing and pulling", "takedown": "Two: held and brought under", "help": "Two: helping", "bump": "Two: bumping into", "stepin": "Two: stepping between", "quarrel": "Two: quarrelling", "meet": "Two: meeting"}
    for g, title in names.items():
        rows = [m for m in said if m["group"] == g and not m["id"].endswith(".B")]
        if not rows:
            continue
        L += [f"## {title}", "", "| id | what it shows | people | seconds | moment | reach, or how they stand | goes | in Unreal | file, stretch |", "|---|---|---|---|---|---|---|---|---|"]
        for m in rows:
            h, meet = m.get("hit"), m.get("meet")
            if m.get("mouth"):
                h, meet = None, None
            when = f"at the mouth {m['mouth']['from']:.2f}-{m['mouth']['to']:.2f} s" if m.get("mouth") else f"lands {h['t']:.2f} s" if h and g == "blow" else f"at its height {h['t']:.2f} s" if h else f"hold from {meet['grip']['t']:.2f} s" if meet and "grip" in meet else "goes round" if m.get("loop") else ""
            where = f"{h['at'][2]:.2f} m ahead, {h['at'][1]:.2f} m up, {h['limb']}" if h and "at" in h else f"B {meet['at'][1]:.2f} m ahead, {meet['at'][0]:+.2f} m to A's left, turned {meet['yaw']:.0f}°" if meet else ""
            goes = " / ".join(f"{v:g}" for v in m["goes"]) if m.get("goes") and any(abs(v) > 0.05 for v in m["goes"]) else "stays"
            f = m["file"] if isinstance(m["file"], str) else " + ".join(m["file"])
            L.append(f"| `{m['id'].removesuffix('.A')}` | {m['what']} | {m['people']} | {m['seconds']:.2f} | {when} | {where} | {goes if m.get('packed') else ''} | {'yes' if m.get('packed') else 'file only'} | {f}, {m['stretch_s'][0]:g}-{m['stretch_s'][1]:g} s |")
        L.append("")
    kinds = {}
    for p in pairs:
        kinds.setdefault(p["end"], set()).add((p["a"], p["b"]))
    L += ["## A blow and what it brings", "", f"{len(pairs)} pairs in `moves.json` (`pairs`): " + ", ".join(f"{len(v)} {k}" for k, v in kinds.items()) + ". No free recording of one person hitting another allows use in a game, so these are two recordings each, "
          "laid out by measuring: how far apart the two stand so that the fist (or the foot) meets the face, the ribs or the raised arm on its landing picture, and when the other's part begins.", "",
          "## Whose they are", "", "| where from | terms |", "|---|---|"] + sorted({f"| {m['source']} | {m['licence']} |" for m in said}) + ["", "The words that must stand in the game's credits:", ""] + [f"- {c}" for c in T.CREDITS]
    L += ["", "Looked at and left out: LaFAN1, Bandai Namco, InterHuman, ExPI, Hi4D, CHI3D (no commercial use, or no changed copies), HDM05 (share alike), Mixamo's own files (may not be passed on), and every site that wants an account.", ""]
    return "\n".join(L)


def main() -> None:
    lib, dumped = Path(sys.argv[1]), Path(sys.argv[2])
    C.takes_from(dumped)
    body, src = Body(C._takes["bodies"]["male"]), lib / "src"
    said, motion = [], {}
    for name, m in T.MOVES.items():
        try:
            s, r = one(name, m, src, body)
        except FileNotFoundError as e:
            print("missing", name, e.filename)
            continue
        said.append(s)
        if r:
            motion[name] = r
    for name, m in T.TOGETHER.items():
        for s, r in pair(name, m, src, body):
            said.append(s)
            motion[s["id"]] = r
    pairs = answers({s["id"]: s for s in said})
    # An officer behind somebody, at their wrists.
    (PA, _), (PB, _) = placed(motion["CuffOn"], body), placed(motion["HandsBehind"], body)
    hands = lambda P: P[min(len(P) - 1, 24), [I["LeftHand"], I["RightHand"]]].mean(0)  # noqa: E731
    a, b = hands(PA), hands(PB)
    pairs.append({"a": "CuffOn", "b": "HandsBehind", "end": "cuff", "turn": 0, "apart": round(float(a[2] - b[2]) + 0.05, 3), "aside": round(float(a[0] - b[0]), 3), "high": round(float(b[1] - a[1]), 3), "b_at": 0.0})
    whole = {"fps": FPS, "tall": TALL, "moves": said, "pairs": pairs, "credits": T.CREDITS}
    (lib / "moves.json").write_text(json.dumps(whole, indent=1))
    write_bin(lib / "moves.bin", said, motion, pairs)
    text = index_md(said, pairs)
    (lib / "INDEX.md").write_text(text)
    (Path(__file__).parent / "INDEX.md").write_text(text)
    few = {"tall": TALL, "moves": {s["id"]: {k: s[k] for k in ("group", "seconds", "hit", "goes", "with", "meet", "early", "loop", "hold", "hands") if k in s} for s in said if s.get("packed")}, "pairs": pairs}
    (ROOT / "server/live/moves.json").write_text(json.dumps(few, separators=(",", ":")) + "\n")
    print(len(said), "moves,", len(motion), "packed,", len(pairs), "pairs,", (lib / "moves.bin").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
