"""The captured basketball made into the one file the game plays: docs/city/models/hoops/motion.{json,bin}.

    clips.py [--mocap .mocap] [--out docs/city/models/hoops]

Every clip is cut, at 30 fps, to a ``root`` (the hips' way over the ground, smoothed, and their
heading) with the body measured from it, so the game can move the root itself. Beside the pose a frame
has: which feet are planted, who holds the ball (0 nobody, 1 right hand, 2 left, 3 both), where the
ball is, a tag saying what searches may use it, and how far through a dribble it is.

Dribbles in the clips that had no ball tracked (CMU): the hand lets go at its fastest way down (the
pushes below, read off the captures and looked at one by one), and the bounce brings the ball back to
the palm where the two meet. BallPlay-M, whose ball was tracked, does exactly that.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks
from scipy.spatial.transform import Rotation as Rot

sys.path.insert(0, str(Path(__file__).parent))
import mocap as M

FPS, BALL_R, G, BOUNCE = 30, .12, 9.81, .80
#: The ball's middle from the wrist, in the right hand's own frame, as BallPlay-M's hands have it.
GRIP = np.array([-.105, -.130, .045])
NONE, FREE, GUARD, HOLD, DRIB_R, DRIB_L, X_RL, X_LR = range(8)

# ---- what is taken from each capture ------------------------------------------------------------------
#: Dribbling: (clip, from s, to s, pushes [(s, hand)...]).
DRIBBLES = [
    ("06_02", 1.3, 6.0, "R", None), ("06_03", 0.9, 4.4, "R", None), ("06_04", 0.4, 3.2, "L", None), ("06_05", 0, 3.2, "R", None),
    ("06_06", 0.4, 3.3, "R", None), ("06_07", 0.9, 4.8, "R", None), ("06_08", 0.4, 2.8, "R", None), ("06_09", 0.2, 2.5, "R", None),
    ("06_10", 0.4, 9.0, "R", None), ("06_11", 0, 9.4, "R", None),
    ("06_12", 0.1, 10.2, "R", [(1.98, "L")]),
    ("06_13", 0.2, 40.5, "RL", None),
    ("102_01", 0.4, 2.3, "", [(.78, "R"), (1.38, "R"), (1.95, "R")]), ("102_02", 0, 1.4, "", [(.08, "R"), (.75, "R")]),
    ("102_03", 0, 1.3, "", [(.37, "R"), (.93, "R")]), ("102_04", .05, 1.4, "", [(.45, "L"), (1.13, "L")]),
    ("102_05", 0, .9, "", [(.23, "R")]), ("102_06", 0, 1.2, "", [(.18, "R"), (.87, "R")]), ("102_07", 0, .9, "", [(.03, "R"), (.75, "R")]),
    ("102_11", 0, 1.43, "", [(.35, "R"), (.98, "L")]), ("102_12", .1, 1.4, "", [(.48, "R"), (1.15, "L")]),
    ("102_14", .1, 1.6, "", [(.50, "R"), (1.25, "L")]), ("102_15", .3, 1.5, "", [(.68, "L")]),
    ("102_18", .6, 1.9, "", [(.78, "R"), (1.43, "R")]), ("102_19", .5, 1.9, "", [(.78, "L"), (1.48, "L")]),
    ("102_20", 3.5, 5.0, "", [(3.77, "R"), (4.42, "R")]), ("102_21", 2.95, 4.3, "", [(3.17, "L"), (3.82, "L")]),
    ("102_30", .1, 1.8, "", [(.43, "R"), (.97, "R"), (1.50, "R")]), ("102_31", 0, 1.9, "", [(.03, "R"), (.62, "R"), (1.25, "R"), (1.78, "R")]),
    ("102_32", .45, 2.5, "", [(.78, "R"), (1.50, "R"), (2.10, "R")]), ("102_33", .5, 1.8, "", [(.85, "R"), (1.43, "R")]),
]
FREES = [("16_08", None), ("16_11", None), ("16_13", None), ("16_15", None), ("16_17", None), ("16_19", None), ("16_33", None), ("16_35", None), ("16_36", None),
         ("16_37", None), ("16_39", None), ("16_41", None), ("16_43", None), ("16_48", None), ("16_50", None), ("16_51", None), ("16_53", None), ("16_55", None), ("16_57", None),
         ("127_03", None), ("127_04", None), ("127_05", None), ("127_09", None), ("127_11", None), ("127_13", None), ("127_14", None), ("127_15", None), ("127_16", None),
         ("127_17", None), ("127_19", None), ("09_12", None), ("102_10", None), ("102_16", (0, 1.7)), ("102_17", (0, 1.5))]
GUARDS = [("102_22", (.5, 2.0)), ("102_23", (.7, 3.0)), ("102_24", (.1, 2.7)), ("102_25", (.1, 2.5)), ("102_26", (.1, 3.7)), ("102_27", (.15, 1.4)), ("102_28", (.1, 5.9)), ("78_30", (.1, 5.9))]
HOLDS = [("102_29", (.4, 6.5)), ("102_20", (.1, 1.5)), ("102_21", (.1, 1.4))]
#: One-off moves with the ball. ``rel``: the moment it leaves the hand; ``both``: from when until when it is
#: in two hands; ``push``: a last dribble inside the clip (s, hand).
ACTIONS = {
    "pullup_a": ("124_05", 2.10, 4.15, dict(kind="jumper", push=(2.28, "R"), both=(2.86, 3.34), rel=3.40)),
    "setshot_a": ("124_03", 2.95, 5.10, dict(kind="jumper", push=(3.05, "R"), both=(3.52, 4.10), rel=4.17)),
    "freethrow_a": ("124_04", 3.05, 5.30, dict(kind="freethrow", both=(0, 4.30), rel=4.36)),
    "pullup_b": ("06_14", 1.00, 3.15, dict(kind="jumper", both=(1.20, 2.26), rel=2.31)),
    "pullup_c": ("06_15", 1.20, 3.40, dict(kind="jumper", both=(1.45, 2.74), rel=2.79)),
    "fake_a": ("102_20", 1.30, 3.35, dict(kind="fake", both=(0, 9), rel=None)),
    "fake_b": ("102_21", 1.20, 2.80, dict(kind="fake", both=(0, 9), rel=None)),
    "layup_a": ("124_06", 1.85, 4.15, dict(kind="layup", push=(2.25, "R"), both=(2.86, 3.22), rel=3.42)),
    # (15_12 passes as it goes: two from the chest, two from over the head, two-handed, with nobody to catch them.)
    "pass_b": ("15_12", 18.45, 19.80, dict(kind="pass", both=(0, 18.99), rel=19.02, two=True)),
    "pass_c": ("15_12", 16.80, 18.05, dict(kind="pass", both=(0, 17.29), rel=17.32, two=True)),
    "overhead_a": ("15_12", 21.15, 22.60, dict(kind="overhead", both=(0, 21.80), rel=21.83, two=True)),
    "overhead_b": ("15_12", 23.60, 25.20, dict(kind="overhead", both=(0, 24.21), rel=24.24, two=True)),
}
#: Up for it (CMU 14, "jump up to grab, reach for"): (clip, off the ground at, down at). Which arms go up is read off it.
LEAPS = [("14_08", 1.97, 2.30), ("14_08", 13.97, 14.27), ("14_08", 20.35, 20.80), ("14_07", 7.53, 7.85), ("14_07", 13.37, 13.67), ("14_09", 7.85, 8.17), ("14_09", 8.48, 8.83),
         ("14_09", 13.05, 13.42), ("14_09", 18.77, 19.15), ("14_09", 19.42, 19.83), ("14_09", 21.12, 21.53), ("14_09", 21.85, 22.27), ("14_09", 25.47, 25.80)]
#: A step and an arm out (CMU 144, "reach", "spin reach", "blocks"): (clip, hand, when it is furthest out). At a face's height
#: it is a hand in a shooter's face; lower, a swipe at the ball. Played faster than they were reached (player.mjs).
REACHES = [("144_15", "L", (1.25, 3.25, 5.58, 7.57, 9.48, 11.73, 13.92, 16.08, 18.33)), ("144_22", "L", (2.10, 4.90, 6.50, 8.03, 9.47, 15.30, 16.88, 18.62)),
           ("144_24", "R", (3.10, 7.05, 12.53, 15.88, 25.95, 27.37, 34.30, 35.92)), ("144_28", "R", (1.12, 3.02, 5.02, 7.10, 11.52, 14.03, 16.05)), ("144_26", "R", (7.65, 22.27, 23.93))]
#: One hand up over the head with both feet down (blocks, and a policeman's "stop"): what goes up in a shooter's face.
HANDS_UP = [("144_07", "L", (1.30, 2.90, 17.23)), ("144_26", "R", (1.30, 2.73, 15.87, 17.37, 18.97)), ("13_26", "R", (6.77, 14.20)), ("13_27", "R", (4.77, 16.27))]
CALLS = {"call_a": ("141_16", 0.0, 2.15)}
BP_ACTIONS = {
    "jumper_a": ("shot_style1/005_014pickle_shot_001", "jumper", None), "jumper_b": ("shot_style2/006_014pickle_shot_003", "jumper", None),
    "jumper_c": ("shot_style3/007_014pickle_shot_005", "jumper", None),
    "layup_b": ("layup/031_015pickle_layup_001_001", "layup", None), "layup_c": ("turnlayup/034_015pickle_layup_013_008", "layup", None),
    "layup_d": ("turnlayup/034_023pickle_layup_007_019", "layup", None), "hook_a": ("turnhook/023pickle_layup_7", "hook", (.70, None)),
    "pass_a": ("pass/004_016pickle_pass_001", "pass", None),
}
#: Of what Kimodo made (kimodo_takes.py), what was good enough when looked at: its jump shots, layups and hooks
#: were not (a shot thrown one-handed like a stone), so every shot in the game is a capture. Since 30 December 2026 so is
#: every pass, swipe, block, rebound and call: only the cheer after a basket is still one of these.
KIMODO = {
    "cheer_a": ("Celebrate~1", .2, 2.1, dict(kind="cheer")),
    "cheer_b": ("Celebrate~2", .0, 1.5, dict(kind="cheer")), "groan_a": ("Dejected~1", .7, 2.5, dict(kind="groan")),
}


def turn_y(a):
    c, s, o, i = np.cos(a), np.sin(a), np.zeros(len(a)), np.ones(len(a))
    return np.stack([c, o, s, o, i, o, -s, o, c], -1).reshape(-1, 3, 3)


def hand_world(c, P, s):
    i, e = M.I[s + "Hand"], (-1 if s == "Left" else 1)
    return P[:, i] + np.einsum("tij,j->ti", c["R"][:, i], GRIP * [e, 1, 1])


def cut(c, t0, t1):
    """The clip from ``t0`` to ``t1`` seconds at FPS (the captures are 60)."""
    f = c["fps"]
    n = len(c["hips"])
    a, b = max(0, int(round(t0 * f))), min(n, int(round((t1 if t1 else n / f) * f)) + 1)
    s = max(1, int(round(f / FPS)))
    o = {k: (c[k][a:b][::s] if isinstance(c.get(k), np.ndarray) and len(c[k]) == n else c.get(k)) for k in ("hips", "R", "ball", "curl")}
    o.update(name=c["name"], fps=FPS, t0=a / f)
    return o


def rooted(c):
    """Root, body from the root, planted feet."""
    hips, R = c["hips"], c["R"]
    f = R[:, 0] @ np.array([0, 0, 1.])
    yaw = np.unwrap(np.arctan2(f[:, 0], f[:, 2]))
    w = 5.0
    yaw = gaussian_filter1d(yaw, w, mode="nearest")
    xz = np.stack([gaussian_filter1d(hips[:, k], w, mode="nearest") for k in (0, 2)], -1)
    # (A smoothed line falls short at its ends; there the hips' own place is kept.)
    Y = turn_y(yaw)
    root = np.stack([xz[:, 0], xz[:, 1], yaw], -1)
    rel = hips - np.stack([xz[:, 0], np.zeros(len(xz)), xz[:, 1]], -1)
    body = np.einsum("tji,tj->ti", Y, rel)
    loc = np.empty_like(R)
    loc[:, 0] = np.einsum("tji,tjk->tik", Y, R[:, 0])
    for j in range(1, len(M.J)):
        loc[:, j] = np.einsum("tji,tjk->tik", R[:, M.PARENT[j]], R[:, j])
    q = Rot.from_matrix(loc.reshape(-1, 3, 3)).as_quat().reshape(len(R), len(M.J), 4)
    for t in range(1, len(q)):
        flip = (q[t] * q[t - 1]).sum(-1) < 0
        q[t][flip] *= -1
    P = M.fk(hips, R)
    feet = np.zeros((len(R), 2), bool)
    for k, s in enumerate(("Left", "Right")):
        p = P[:, M.I[s + "ToeBase"]]
        v = np.linalg.norm(np.gradient(gaussian_filter1d(p, 1, axis=0), 1 / FPS, axis=0), axis=-1)
        on = (v < .55) & (p[:, 1] < .075)
        # (A single frame either way is noise.)
        for t in range(1, len(on) - 1):
            if on[t - 1] == on[t + 1]:
                on[t] = on[t - 1]
        feet[:, k] = on
    c.update(root=root, body=body, q=q, P=P, feet=feet)
    return c


def bounce_speed(T, y0, y1):
    """How hard a ball at ``y0`` is pushed down to be at ``y1`` ``T`` seconds later, one bounce between:
    (the push, its speed as it gets there), or None."""
    def at(v):
        vi = np.sqrt(v * v + 2 * G * max(0, y0 - BALL_R))
        s = T - (vi - v) / G
        return (BALL_R + BOUNCE * vi * s - .5 * G * s * s, BOUNCE * vi - G * s) if s > 0 else (-9, 0)
    lo, hi = .5, 14.
    if at(hi)[0] < y1:
        return None
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if at(mid)[0] < y1 else (lo, mid)
    return hi, at(hi)[1]


def catch_after(tr, y0, hand_y, until, rising=2.2):
    """When the bounce of a ball let go at frame ``tr`` is met by the hand (its height by frame): the
    first moment a ball could be there still rising at no more than ``rising``, as BallPlay-M's are."""
    x = np.arange(len(hand_y))
    for t in np.arange(tr + .16 * FPS, until, .25):
        got = bounce_speed((t - tr) / FPS, y0, np.interp(t, x, hand_y))
        if got and got[1] <= rising:
            return float(t)
    return None


def dribble(c, pushes, first_hold=.35, last_hold=.30):
    """Events, ball, holder, phase and tags of a dribbled clip from its pushes [(frame, hand)]."""
    n = len(c["hips"])
    H = {h: hand_world(c, c["P"], s) for h, s in (("R", "Right"), ("L", "Left"))}
    ev = []
    for k, (tr, h) in enumerate(pushes):
        nxt = pushes[k + 1] if k + 1 < len(pushes) else None
        if nxt and nxt[0] - tr > 1.35 * FPS:
            nxt = None
        hc = nxt[1] if nxt else h
        lim = nxt[0] - 3 if nxt else tr + .62 * FPS
        tc = catch_after(tr, np.interp(tr, np.arange(n), H[h][:, 1]), H[hc][:, 1], lim) or lim
        ev.append([float(tr), float(tc), h, hc, bool(nxt)])
    tag, phase, held, ball = np.zeros(n, int), np.full(n, -1.), np.zeros(n, int), np.full((n, 3), np.nan)
    D, X, B = {"R": DRIB_R, "L": DRIB_L}, {"RL": X_RL, "LR": X_LR}, {"R": 1, "L": 2}
    for k, (tr, tc, h, hc, linked) in enumerate(ev):
        start = ev[k - 1][1] if k and ev[k - 1][4] else tr - first_hold * FPS
        for t in range(max(0, int(np.ceil(start))), min(n, int(np.ceil(tr)))):
            tag[t], phase[t], held[t] = D[h], .5 * (t - start) / (tr - start), B[h]
        for t in range(max(0, int(np.ceil(tr))), min(n, int(np.ceil(tc)))):
            tag[t], phase[t] = (D[h] if h == hc else X[h + hc]), .5 + .5 * (t - tr) / (tc - tr)
        if not linked:
            for t in range(int(np.ceil(tc)), min(n, int(tc + last_hold * FPS))):
                tag[t], phase[t], held[t] = D[hc], .5 * (t - tc) / (.42 * FPS), B[hc]
    for t in range(n):
        if held[t]:
            ball[t] = H["R" if held[t] == 1 else "L"][t]
    c.update(tag=tag, phase=phase, held=held, ballw=ball, events=[[a, b, 1 if h == "R" else 2, 1 if hc == "R" else 2] for a, b, h, hc, _ in ev])
    return c


def tracked(c):
    """Holder and dribbles from a tracked ball."""
    n, b = len(c["hips"]), c["ball"]
    d = {}
    for h, s in ((1, "Right"), (2, "Left")):
        i, e = M.I[s + "Hand"], (1 if s == "Left" else -1)
        d[h] = np.linalg.norm(b - (c["P"][:, i] + np.einsum("tij,j->ti", c["R"][:, i], np.array([.09 * e, -.03, 0]))), axis=1)
    held = np.where(d[1] < .165, 1, 0) + np.where(d[2] < .165, 2, 0)
    for t in range(1, n - 1):
        if held[t - 1] == held[t + 1]:
            held[t] = held[t - 1]
    ev, t = [], 1
    while t < n:
        if held[t] == 0 and held[t - 1] in (1, 2, 3):
            e = t
            while e < n and held[e] == 0:
                e += 1
            if e < n and b[t:e, 1].min() < .25 and (e - t) < .8 * FPS:
                ev.append([float(t - .5), float(e - .5), int(held[t - 1]) if held[t - 1] < 3 else 1, int(held[e]) if held[e] < 3 else 1])
            t = e
        t += 1
    c.update(held=held, events=ev, ballw=np.where((held > 0)[:, None], b, np.nan))
    return c


def tag_tracked(c):
    n, tag, phase = len(c["hips"]), np.zeros(len(c["hips"]), int), np.full(len(c["hips"]), -1.)
    ev = c["events"]
    for k, (tr, tc, h, hc) in enumerate(ev):
        start = ev[k - 1][1] if k else max(0, tr - .5 * FPS)
        for t in range(int(np.ceil(start)), min(n, int(np.ceil(tr)))):
            if c["held"][t] == h:
                tag[t], phase[t] = DRIB_R if h == 1 else DRIB_L, .5 * (t - start) / (tr - start)
        for t in range(int(np.ceil(tr)), min(n, int(np.ceil(tc)))):
            tag[t], phase[t] = (DRIB_R if h == 1 else DRIB_L) if h == hc else (X_RL if h == 1 else X_LR), .5 + .5 * (t - tr) / (tc - tr)
        if k == len(ev) - 1:
            for t in range(int(np.ceil(tc)), min(n, int(tc + .3 * FPS))):
                if c["held"][t] == hc:
                    tag[t], phase[t] = DRIB_R if hc == 1 else DRIB_L, .5 * (t - tc) / (.42 * FPS)
    c.update(tag=tag, phase=phase)
    return c


def auto_pushes(c, hands):
    out = []
    for h in hands:
        y = hand_world(c, c["P"], "Right" if h == "R" else "Left")[:, 1]
        vy = np.gradient(gaussian_filter1d(y, .6), 1 / FPS)
        for t in find_peaks(-vy, height=1.6, distance=int(.35 * FPS))[0]:
            if y[t] < 1.2:
                out.append((float(t), h, -vy[t]))
    out.sort()
    keep = []
    for p in out:
        if keep and p[0] - keep[-1][0] < .4 * FPS:
            if p[2] > keep[-1][2]:
                keep[-1] = p
            continue
        keep.append(p)
    return [(t, h) for t, h, _ in keep]


def air(c):
    """Take-off and landing (frames): the longest spell with neither foot planted and the hips up."""
    toe = np.minimum(c["P"][:, M.I["LeftToeBase"], 1], c["P"][:, M.I["RightToeBase"], 1])
    up, best, t = toe > .07, None, 0
    while t < len(up):
        if up[t]:
            e = t
            while e < len(up) and up[e]:
                e += 1
            if best is None or e - t > best[1] - best[0]:
                best = (t, e)
            t = e
        t += 1
    return [float(best[0]) - .5, float(best[1]) - .5] if best and best[1] - best[0] >= 5 else None


def plain(c, tag):
    n = len(c["hips"])
    c.update(tag=np.full(n, tag), phase=np.full(n, -1.), held=np.full(n, 3 if tag == HOLD else 0), events=[], ballw=np.full((n, 3), np.nan))
    if tag == HOLD:
        c["ballw"] = between(c)
    return c


def between(c):
    """The ball in two hands that had none tracked: between the palms, its own width kept to."""
    pts = []
    for s, e in (("Right", -1), ("Left", 1)):
        i = M.I[s + "Hand"]
        pts.append(c["P"][:, i] + np.einsum("tij,j->ti", c["R"][:, i], np.array([.10 * e, -.05, .02])))
    return (pts[0] + pts[1]) / 2


def kimodo(path):
    d = np.load(path)
    soma = json.loads((Path(__file__).resolve().parents[1] / "avatars/soma77_tpose.json").read_text())
    idx = {n: i for i, n in enumerate(soma["names"])}
    S = {"Hips": "Hips", "Spine": "Spine1", "Spine1": "Spine2", "Spine2": "Chest", "Neck": "Neck1", "Head": "Head"}
    for s in ("Left", "Right"):
        S.update({f"{s}UpLeg": f"{s}Leg", f"{s}Leg": f"{s}Shin", f"{s}Foot": f"{s}Foot", f"{s}ToeBase": f"{s}ToeBase", f"{s}Shoulder": f"{s}Shoulder", f"{s}Arm": f"{s}Arm", f"{s}ForeArm": f"{s}ForeArm", f"{s}Hand": f"{s}Hand"})
    R = np.stack([d["global_rot_mats"][:, idx[S[j]]] for j in M.J], 1).astype(float)
    hips = d["posed_joints"][:, idx["Hips"]].astype(float)
    off = np.array(soma["offsets_m"])
    s = .86 / (np.linalg.norm(off[idx["LeftShin"]]) + np.linalg.norm(off[idx["LeftFoot"]]))
    c = M.flat_feet({"fps": 30., "hips": hips * s, "R": R, "ball": None, "curl": None, "name": Path(path).stem})
    return c


def palm(c, s):
    """The middle of a palm, frame by frame."""
    return c["P"][:, M.I[s + "Hand"]] + np.einsum("tij,j->ti", c["R"][:, M.I[s + "Hand"]], np.array([.09 if s == "Left" else -.09, -.03, 0]))


def where(c, p, t):
    """Where a palm is at frame ``t`` from the body: (how far out, which way (radians off the body's front), how high)."""
    d = p[t, [0, 2]] - c["root"][t, :2]
    return float(np.hypot(*d)), float(np.angle(np.exp(1j * (np.arctan2(d[0], d[1]) - c["root"][t, 2])))), float(p[t, 1])


def leaves(c, rel, kind, hand=1):
    """Which way the target lies as the ball leaves, against the way the body faces (radians). A layup
    goes on the way it was going; a shot between the way the shooting arm and the shoulders point (which
    is where the ball itself went in the captures that have one)."""
    r, P, I, way = int(rel), c["P"], M.I, lambda v: np.array([v[0], v[2]]) / max(1e-6, np.hypot(v[0], v[2]))
    if kind == "layup":
        d = c["root"][r, :2] - c["root"][max(0, r - 12), :2]
    else:
        s = "Left" if hand == 2 else "Right"
        across = P[r, I["LeftArm"]] - P[r, I["RightArm"]]
        d = .6 * way(P[r, I[s + "Hand"]] - P[r, I[s + "Arm"]]) + .4 * way(np.array([-across[2], 0, across[0]]))
    return float(np.angle(np.exp(1j * (np.arctan2(d[0], d[1]) - c["root"][r, 2]))))


def build(mocap: Path, out: Path, only=None):
    cmu, bp, clips = {}, {}, []

    def C(name):
        if name not in cmu:
            cmu[name] = M.load(mocap / "cmu" / f"{name}.bvh")
        return cmu[name]

    def add(name, c, **meta):
        clips.append((name, c, meta))

    for name, t0, t1, auto, marks in DRIBBLES:
        c = rooted(cut(C(name), t0, t1))
        p = [((t - c["t0"]) * FPS, h) for t, h in (marks or [])]
        if auto:
            mine = [q for q in auto_pushes(c, auto) if all(abs(q[0] - m[0]) > .4 * FPS for m in p)]
            p = sorted(p + mine)
        add(f"d{name}", dribble(c, p), kind="dribble", mm=1)
    for tag, table, kind in ((FREE, FREES, "free"), (GUARD, GUARDS, "guard"), (HOLD, HOLDS, "hold")):
        for name, span in table:
            add(f"{kind[0]}{name}", plain(rooted(cut(C(name), *(span or (0, None)))), tag), kind=kind, mm=1)
    for name, (src, t0, t1, m) in ACTIONS.items():
        c = rooted(cut(C(src), t0, t1))
        fr = lambda t: (t - c["t0"]) * FPS
        dribble(c, [(fr(m["push"][0]), m["push"][1])]) if m.get("push") else plain(c, NONE)
        n = len(c["hips"])
        a, b = m["both"]
        two = between(c)
        for t in range(n):
            if fr(a) <= t < fr(b):
                c["held"][t], c["ballw"][t] = 3, two[t]
            elif m["rel"] and fr(b) <= t < fr(m["rel"]):
                # (Off the guide hand: from between the hands to the shooting hand alone.)
                k = (t - fr(b)) / max(1, fr(m["rel"]) - fr(b))
                c["held"][t], c["ballw"][t] = 1, two[t] * (1 - k) + hand_world(c, c["P"], "Right")[t] * k
            elif t >= fr(a):
                c["held"][t], c["ballw"][t] = 0, np.nan
        if m.get("push"):
            c["events"][0][1] = fr(a)
            c["phase"][:] = -1
        c["tag"][:] = NONE
        k = int(round(fr(m["rel"]))) if m["rel"] else 0
        way = where(c, (palm(c, "Left") + palm(c, "Right")) / 2, k)[1] if m.get("two") else leaves(c, fr(m["rel"]), m["kind"]) if m["rel"] else None
        add(name, c, kind=m["kind"], rel=fr(m["rel"]) if m["rel"] else None, gather=max(0., fr(a)), hand=1, air=air(c), aim=way)
    root = mocap / "ballplay"
    for name, (src, kind, span) in BP_ACTIONS.items():
        c = tracked(rooted(cut(M.load(root / f"{src}.pt"), *(span or (0, None)))))
        c.update(tag=np.zeros(len(c["hips"]), int), phase=np.full(len(c["hips"]), -1.))
        last = max(t for t in range(len(c["held"])) if c["held"][t])
        hand = 1 if kind not in ("layup", "hook") else int(c["held"][last]) if c["held"][last] < 3 else 1   # (each jumper is right-handed)
        g = last
        while g and c["held"][g - 1]:
            g -= 1
        add(name, c, kind=kind, rel=last + .5, gather=float(g), hand=hand, air=air(c), aim=leaves(c, last, kind, hand))
    for kind, folder, most in (("catch", "catch", 12), ("rebound", "rebound", 27), ("pick", "pick_40", 38)):
        for p in sorted((root / folder).glob("*.pt"))[:most]:
            c = tracked(rooted(cut(M.load(p), 0, None)))
            on = np.nonzero(c["held"])[0]
            if not len(on):
                continue
            g = float(on[0])
            c.update(tag=np.zeros(len(c["hips"]), int), phase=np.full(len(c["hips"]), -1.), events=[])
            k = sum(1 for x in clips if x[2]["kind"] == kind)
            add(f"{kind}_{k}", c, kind=kind, rel=None, gather=g, hand=int(c["held"][int(g)]), air=air(c))
    for p in sorted(root.glob("*run/*.pt")) + sorted((root / "back").glob("*.pt")) + sorted((root / "rturn2lhand").glob("*.pt")) + sorted(root.glob("lleg*/*.pt")) + sorted((root / "legturn").glob("*.pt")):
        add("b" + p.stem.replace("pickle_", "_"), tag_tracked(tracked(rooted(cut(M.load(p), 0, None)))), kind="dribble", mm=1)
    was = {}
    for src, t0, t1 in LEAPS:
        c = plain(rooted(cut(C(src), max(t0 - .62, was.get(src, -9) - .12), t1 + .55)), NONE)
        was[src] = t1
        u, w = int((t0 - c["t0"]) * FPS), int(np.ceil((t1 - c["t0"]) * FPS))
        y = {s: palm(c, s)[:, 1] for s in ("Right", "Left")}
        top = {s: float(v[u:w].max()) for s, v in y.items()}
        arms = 3 if abs(top["Right"] - top["Left"]) < .14 else 1 if top["Right"] > top["Left"] else 2
        line = (y["Right"] + y["Left"]) / 2 if arms == 3 else y["Right" if arms == 1 else "Left"]
        k = u + int(np.argmax(line[u:w]))
        far, way, high = where(c, (palm(c, "Right") + palm(c, "Left")) / 2 if arms == 3 else palm(c, "Right" if arms == 1 else "Left"), k)
        add(f"leap_{sum(1 for x in clips if x[2]['kind'] == 'leap')}", c, kind="leap", hand=arms, reach=float(k), out=far, way=way, high=high, air=air(c) or [float(u), float(w)])
    for src, h, times in REACHES + HANDS_UP:
        for t in times:
            c = plain(rooted(cut(C(src), t - .75, t + .75)), NONE)
            k = int(round((t - c["t0"]) * FPS))
            far, way, high = where(c, palm(c, "Left" if h == "L" else "Right"), k)
            kind = "face" if high > 1.65 else "grab" if high > 1.5 else "steal"
            add(f"{kind}_{sum(1 for x in clips if x[2]['kind'] == kind)}", c, kind=kind, hand=1 if h == "R" else 2, reach=float(k), out=far, way=way, high=high)
    for name, (src, t0, t1) in CALLS.items():
        add(name, plain(rooted(cut(C(src), t0, t1)), NONE), kind="call", hand=1)
    for name, (src, t0, t1, m) in KIMODO.items():
        path = mocap / "kimodo" / f"{src}.npz"
        if not path.exists():
            print("not here:", path)
            continue
        c = plain(rooted(cut(kimodo(path), t0, t1)), NONE)
        fr = lambda t: (t - t0) * FPS
        if m.get("both"):
            two = between(c)
            for t in range(len(c["hips"])):
                if t < fr(m["rel"]):
                    c["held"][t], c["ballw"][t] = 3, two[t]
        add(name, c, kind=m["kind"], rel=fr(m["rel"]) if m.get("rel") else None, gather=0. if m.get("both") else None, hand=m.get("hand"), reach=fr(m["reach"]) if m.get("reach") else None, air=air(c),
            aim=0. if m.get("rel") else None)
    return clips


def write(clips, out: Path):
    out.mkdir(parents=True, exist_ok=True)
    meta, at = [], 0
    A = {k: [] for k in ("root", "body", "q", "ball", "phase", "tag", "held", "feet")}
    for name, c, m in clips:
        n = len(c["hips"])
        Y = turn_y(c["root"][:, 2])
        rel = c["ballw"] - np.stack([c["root"][:, 0], np.zeros(n), c["root"][:, 1]], -1)
        A["root"].append(c["root"].astype("<f4"))
        A["body"].append(c["body"].astype("<f4"))
        A["q"].append(np.round(c["q"] * 32767).astype("<i2"))
        A["ball"].append(np.nan_to_num(np.einsum("tji,tj->ti", Y, rel), nan=-99).astype("<f4"))
        A["phase"].append(c["phase"].astype("<f4"))
        A["tag"].append(c["tag"].astype("u1"))
        A["held"].append(c["held"].astype("u1"))
        A["feet"].append((c["feet"][:, 0] + 2 * c["feet"][:, 1]).astype("u1"))
        meta.append({"name": name, "start": at, "n": n, **{k: (round(v, 2) if isinstance(v, float) else [round(x, 2) for x in v] if isinstance(v, list) else v) for k, v in m.items() if v is not None},
                     "events": [[round(e[0], 2), round(e[1], 2), e[2], e[3]] for e in c["events"]]})
        at += n
    raw, layout, off = [], {}, 0
    for k, v in A.items():
        b = np.concatenate(v).tobytes()
        b += b"\0" * (-len(b) % 4)
        layout[k] = [off, len(b)]
        raw.append(b)
        off += len(b)
    (out / "motion.bin").write_bytes(b"".join(raw))
    (out / "motion.json").write_text(json.dumps({"fps": FPS, "frames": at, "joints": M.J, "parent": M.PARENT, "offsets": M.OFF.round(4).tolist(), "layout": layout, "clips": meta,
        "sources": ["CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), funded in part by NSF EIA-0196217", "BallPlay-M, SkillMimic (github.com/wyhuai/SkillMimic), Apache-2.0, Copyright 2024 Yinhuai Wang", "NVIDIA Kimodo (outputs)"]}, separators=(",", ":")))
    return at, off


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--mocap", type=Path, default=Path(".mocap"))
    p.add_argument("--out", type=Path, default=Path("docs/city/models/hoops"))
    a = p.parse_args()
    got = build(a.mocap, a.out)
    n, size = write(got, a.out)
    kinds = {}
    for _, c, m in got:
        k = kinds.setdefault(m["kind"], [0, 0])
        k[0] += 1
        k[1] += len(c["hips"])
    print(f"{len(got)} clips, {n} frames ({n / FPS:.0f} s), {size / 1e6:.2f} MB", {k: (v[0], f"{v[1] / FPS:.0f}s") for k, v in kinds.items()})
