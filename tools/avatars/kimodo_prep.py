"""Make Kimodo's raw takes (kimodo_batch.py) into clips the game can play: each one-off trimmed to
its action, each loop cut to a seamless loop, everything put back on the spot, facing forward --
then written as each Mixamo bone's world turn per frame for tools/avatars/build_kimodo_moves.py.

    python tools/avatars/kimodo_prep.py <raw dir> <out dir>

One-offs (``kind`` once): the frames where the body is busy (its joints moving against the hips
faster than 15 % of the take's busiest) plus 0.15 s before and 0.3 s after. Kimodo's takes start
from standing, so the clip starts there too and fades in over the walk or idle.

Loops: the take is made of small loops of the same prompt (``segments``) stitched by Kimodo; the
loop kept is the stretch whose last frame best runs on into its first (joint positions about the
hips, and their speeds), of a length near the move's (``dur``). A step cycle (``gait``) starts and
ends on the left heel coming down, a whole number of strides, so two variations blend in step.
The seam is closed by easing the last 8 frames into the ones that lead into the first.

On the spot: a move that is not meant to travel keeps its sway but not its drift (the hips' start
and end on the ground made the same); a travelling loop (a walk, a jog) has its forward speed taken
out, as the game moves the body itself, and any steady turn taken out, so it walks straight. Every
clip is turned so it starts facing +z (Kimodo's forward).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kimodo_moves import FPS, MOVES, REJECTED

SOMA = json.loads((Path(__file__).resolve().parent / "soma77_tpose.json").read_text())
NAMES = SOMA["names"]
J = {n: i for i, n in enumerate(NAMES)}
PARENTS = np.array(SOMA["parents"])
RELAXED = {n: np.array(r) for n, r in SOMA.get("relaxed_hands", {}).items()}
OFFSETS = np.array(SOMA["offsets_m"])

#: SOMA joint -> Mixamo bone (the game's skeletons), and the joint each bone points at (its tail).
TO_MIXAMO = {"Hips": "Hips", "Spine1": "Spine", "Spine2": "Spine1", "Chest": "Spine2", "Neck1": "Neck", "Head": "Head"}
TAIL = {"Hips": "Spine1", "Spine1": "Spine2", "Spine2": "Chest", "Chest": "Neck1", "Neck1": "Head", "Head": "HeadEnd"}
for S in ("Left", "Right"):
    TO_MIXAMO.update({f"{S}Shoulder": f"{S}Shoulder", f"{S}Arm": f"{S}Arm", f"{S}ForeArm": f"{S}ForeArm", f"{S}Hand": f"{S}Hand",
                      f"{S}Leg": f"{S}UpLeg", f"{S}Shin": f"{S}Leg", f"{S}Foot": f"{S}Foot", f"{S}ToeBase": f"{S}ToeBase"})
    TAIL.update({f"{S}Shoulder": f"{S}Arm", f"{S}Arm": f"{S}ForeArm", f"{S}ForeArm": f"{S}Hand", f"{S}Hand": f"{S}HandMiddle1",
                 f"{S}Leg": f"{S}Shin", f"{S}Shin": f"{S}Foot", f"{S}Foot": f"{S}ToeBase", f"{S}ToeBase": f"{S}ToeEnd"})
    for f in ("Index", "Middle", "Ring", "Pinky"):
        for k in (1, 2, 3):
            TO_MIXAMO[f"{S}Hand{f}{k}"] = f"{S}Hand{f}{k}"
            TAIL[f"{S}Hand{f}{k}"] = f"{S}Hand{f}{k + 1}"
    for k in (1, 2, 3):
        TO_MIXAMO[f"{S}HandThumb{k}"] = f"{S}HandThumb{k}"
        TAIL[f"{S}HandThumb{k}"] = f"{S}HandThumb{k + 1}" if k < 3 else f"{S}HandThumbEnd"


# ---- rotations ----------------------------------------------------------------------------------

def mat_to_quat(R):
    """(..., 3, 3) -> (..., 4) w, x, y, z."""
    m = R
    t = np.trace(m, axis1=-2, axis2=-1)
    q = np.zeros(m.shape[:-2] + (4,))
    w = np.sqrt(np.maximum(0, 1 + t)) / 2
    x = np.sqrt(np.maximum(0, 1 + m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2])) / 2
    y = np.sqrt(np.maximum(0, 1 - m[..., 0, 0] + m[..., 1, 1] - m[..., 2, 2])) / 2
    z = np.sqrt(np.maximum(0, 1 - m[..., 0, 0] - m[..., 1, 1] + m[..., 2, 2])) / 2
    x = np.copysign(x, m[..., 2, 1] - m[..., 1, 2])
    y = np.copysign(y, m[..., 0, 2] - m[..., 2, 0])
    z = np.copysign(z, m[..., 1, 0] - m[..., 0, 1])
    q[..., 0], q[..., 1], q[..., 2], q[..., 3] = w, x, y, z
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def quat_to_mat(q):
    w, x, y, z = q[..., 0], q[..., 1], q[..., 2], q[..., 3]
    R = np.empty(q.shape[:-1] + (3, 3))
    R[..., 0, 0] = 1 - 2 * (y * y + z * z); R[..., 0, 1] = 2 * (x * y - z * w); R[..., 0, 2] = 2 * (x * z + y * w)
    R[..., 1, 0] = 2 * (x * y + z * w); R[..., 1, 1] = 1 - 2 * (x * x + z * z); R[..., 1, 2] = 2 * (y * z - x * w)
    R[..., 2, 0] = 2 * (x * z - y * w); R[..., 2, 1] = 2 * (y * z + x * w); R[..., 2, 2] = 1 - 2 * (x * x + y * y)
    return R


def slerp(a, b, w):
    """Per row: a, b (..., 4); w (...,) or scalar."""
    w = np.asarray(w)[..., None] if np.ndim(w) else w
    d = (a * b).sum(-1, keepdims=True)
    b = np.where(d < 0, -b, b)
    d = np.abs(d)
    out = a * (1 - w) + b * w   # (nlerp: the angles here are small)
    return out / np.linalg.norm(out, axis=-1, keepdims=True)


def rot_y(theta):
    c, s = np.cos(theta), np.sin(theta)
    R = np.zeros(np.shape(theta) + (3, 3))
    R[..., 0, 0] = c; R[..., 0, 2] = s; R[..., 1, 1] = 1; R[..., 2, 0] = -s; R[..., 2, 2] = c
    return R


def fk(local, hips):
    T = local.shape[0]
    G = np.zeros_like(local)
    P = np.zeros((T, len(NAMES), 3))
    for j, p in enumerate(PARENTS):
        if p < 0:
            G[:, j] = local[:, j]
            P[:, j] = hips
        else:
            G[:, j] = G[:, p] @ local[:, j]
            P[:, j] = P[:, p] + np.einsum("tij,j->ti", G[:, p], OFFSETS[j])
    return G, P


def heading_angle(P):
    """Facing angle about +y (0 = +z), from the hips' left-right line."""
    lr = P[:, J["LeftLeg"]] - P[:, J["RightLeg"]]
    return np.unwrap(np.arctan2(-lr[:, 2], lr[:, 0]))   # atan2(f_x, f_z), the front f = (-lr_z, lr_x)


def turn_whole(local, hips, theta):
    """Turn the body about the vertical through the origin by ``theta`` (per frame) -- the root's
    rotation and the hips' place on the ground."""
    R = rot_y(theta)
    local = local.copy()
    local[:, 0] = R @ local[:, 0]
    hips = np.einsum("tij,tj->ti", R, hips)
    return local, hips


# ---- trimming and loops ---------------------------------------------------------------------------

def busy(P):
    """How busy the body is per frame: the joints' speeds against the hips, plus the hips'."""
    rel = P - P[:, :1]
    v = np.linalg.norm(np.diff(rel, axis=0), axis=-1).mean(-1) + 0.5 * np.linalg.norm(np.diff(P[:, 0], axis=0), axis=-1)
    v = np.concatenate([v[:1], v]) * FPS
    k = np.ones(5) / 5
    return np.convolve(v, k, mode="same")


def trim_once(P, spec):
    b = busy(P)
    on = np.where(b > 0.15 * b.max())[0]
    if len(on) == 0:
        return 0, len(P)
    a = max(0, on[0] - int(0.15 * FPS))
    z = min(len(P), on[-1] + int(0.3 * FPS) + 1)
    # (Never longer than half again the move's length, unless the action itself is.)
    return a, z


def pose_features(P, theta):
    """Joint positions about the hips, turned to face +z: (T, J*3)."""
    rel = P - P[:, :1]
    R = rot_y(-theta)
    return np.einsum("tij,tkj->tki", R, rel).reshape(len(P), -1)


def left_strikes(P, contacts):
    """Frames where the left heel comes down: from Kimodo's foot contacts, else (on stairs, where
    the heel is seldom flagged) where the left foot is lowest against the hips."""
    if contacts is not None and contacts.shape[1] >= 1:
        c = contacts[:, 0].astype(bool)
        out = [i for i in range(1, len(c)) if c[i] and not c[i - 1]]
        if len(out) >= 2:
            return out
    y = P[:, J["LeftFoot"], 1] - P[:, 0, 1]
    y = np.convolve(y, np.ones(3) / 3, mode="same")
    return [i for i in range(2, len(y) - 2) if y[i] <= y[i - 1] and y[i] < y[i + 1] and y[i] < np.percentile(y, 25)]


def cut_loop(P, theta, spec, contacts):
    """(start, end): the loop is frames start..end-1, and frame ``end`` would be ``start`` again."""
    F = pose_features(P, theta)
    V = np.gradient(F, axis=0)
    T = len(P)
    want = int(round(spec["dur"] * FPS))
    lo, hi = max(int(want * 0.6), 12), min(int(want * 1.8), T - 10)
    best = None
    if spec["blend"] == "gait":
        s = left_strikes(P, contacts)
        pairs = [(a, b) for a in s for b in s if b > a and lo <= b - a <= hi and a >= 8]
    else:
        pairs = [(a, a + L) for a in range(8, T // 2) for L in range(lo, hi + 1) if a + L < T]
    for a, b in pairs:
        e = np.abs(F[b] - F[a]).mean() + 0.3 * np.abs(V[b] - V[a]).mean() + 0.002 * abs((b - a) - want) / max(want, 1)
        if best is None or e < best[0]:
            best = (e, a, b)
    if best is None:
        return 8, min(T, 8 + want), float("nan")
    return best[1], best[2], float(best[0])


def close_seam(local, hips, a, b, k=8):
    """Ease the last ``k`` frames of the loop a..b-1 into the frames that lead into ``a``."""
    q = mat_to_quat(local)
    out_q, out_h = q[a:b].copy(), hips[a:b].copy()
    n = b - a
    k = min(k, n // 3, a)
    for i in range(k):
        w = (i + 1) / (k + 1)
        w = w * w * (3 - 2 * w)
        f = n - k + i
        out_q[f] = slerp(out_q[f], q[a - k + i], w)
        out_h[f, 1] = out_h[f, 1] * (1 - w) + hips[a - k + i, 1] * w
    return quat_to_mat(out_q), out_h


#: Each joint's mirror image (Left <-> Right).
MIRROR = np.array([J.get(n.replace("Left", "\0").replace("Right", "Left").replace("\0", "Right"), i) for i, n in enumerate(NAMES)])


def mirror(local, hips):
    """The take reflected left for right (x -> -x): a jab with the wrong hand made the right one.
    A rotation reflected is M R M (M = diag(-1, 1, 1)); the joints change sides."""
    M = np.diag([-1.0, 1.0, 1.0])
    out = M @ local[:, MIRROR] @ M
    h = hips.copy()
    h[:, 0] = -h[:, 0]
    return out, h


def prepare(raw: dict, spec: dict, flip: bool = False) -> dict:
    local = raw["local_rot_mats"].astype(np.float64)
    hips = raw["posed_joints"][:, 0].astype(np.float64)
    if flip:
        local, hips = mirror(local, hips)
    # The fingers as Kimodo has them, exactly: it moves the body and holds the hands relaxed (its
    # 30-joint body expanded with one hand pose), so they are put back to that one pose -- a still
    # channel, which the thinning keeps as a single key, the same in every clip.
    for name, R in RELAXED.items():
        local[:, J[name]] = R
    contacts = raw["foot_contacts"] if "foot_contacts" in raw else None
    G, P = fk(local, hips)
    theta = heading_angle(P)
    # Facing +z at the start.
    local, hips = turn_whole(local, hips, np.full(len(hips), -theta[0]))
    G, P = fk(local, hips)
    theta = heading_angle(P)
    loop = spec["kind"] == "loop"
    if loop:
        a, b, err = cut_loop(P, theta, spec, contacts)
        # (A loop comes round at the height it set off: a flight of stairs climbed in place, a
        # settling into a seat, are not carried on round after round.)
        k = (np.arange(len(hips)) - a) / max(b - a, 1)
        hips = hips.copy()
        hips[:, 1] -= (hips[b, 1] - hips[a, 1]) * k
        local, hips = close_seam(local, hips, a, b)
        contacts = contacts[a:b] if contacts is not None else None
        theta = theta[a:b]
    else:
        a, b = trim_once(P, spec)
        err = None
        local, hips = local[a:b], hips[a:b]
        theta = theta[a:b]
        if spec.get("spin"):
            # (A step turn: the page turns the walker at its own rate; the clip keeps the feet
            # stepping round and the shoulders leading, its whole-body turn taken out.)
            local, hips = turn_whole(local, hips - hips[:1] * [1, 0, 1], -(theta - theta[0]))
            theta = np.full_like(theta, theta[0])
    n = len(hips)
    t = np.arange(n) / max(n - 1, 1)
    # Out with the steady turn (a loop that comes round facing where it set off) and the drift.
    if loop:
        trend = theta[0] + (theta[-1] - theta[0]) * t
        local, hips = turn_whole(local, hips - hips[:1] * [1, 0, 1], -(trend - theta[0]))
    ground = hips[:, [0, 2]]
    if spec.get("travel") and loop:
        # The game moves the body: take out the average speed, keep the sway about it.
        ground = ground - ground[:1] - (ground[-1:] - ground[:1]) * t[:, None] * (n / max(n - 1, 1))
        ground = ground - ground.mean(0)
    elif spec.get("travel") and not spec.get("carried"):
        ground = ground - ground[:1]   # (a one-off that travels keeps its path: Knockback, Fall)
    else:
        ground = ground - ground[:1] - (ground[-1:] - ground[:1]) * t[:, None]
        if loop:
            ground = ground - ground.mean(0)
    hips = np.stack([ground[:, 0], hips[:, 1], ground[:, 1]], -1)
    if spec.get("carried") == "arc":
        # (Carried over by the page's own arc -- climb-play's vault: the clip keeps its dip at the
        # take-off and the legs swung over, not the rise, which the arc gives.)
        hips[:, 1] = np.minimum(hips[:, 1], hips[0, 1])
    if spec.get("ground"):
        # (A flight climbed or come down is caught part way up: the lowest step of the cycle put on
        # the ground, as the captured stairs have it -- the game lifts the walker step by step.)
        _, P0 = fk(local, hips)
        low = P0[:, [J["LeftFoot"], J["RightFoot"]], 1].min()
        hips[:, 1] -= low - FOOT_Y
    if spec.get("lying"):
        # (Afloat where the captured stroke is, not on the ground Kimodo swam on.)
        h = float(OFFSETS[0][1])
        hips[:, 1] += spec["lying"]["up"] * h - hips[:, 1].mean()
        hips[:, 2] += spec["lying"]["ahead"] * h
    G, P = fk(local, hips)
    keep = [j for j in NAMES if j in TO_MIXAMO]
    # Where a hand reaches furthest ahead of the hips (the moment a punch or a reach lands), as
    # moves.json has it for the captured moves: {hand, at_s, ahead_m, up_m} (the source's metres).
    best = None
    for side in ([spec["hand"].title()] if spec.get("hand") else ["Left", "Right"]):
        rel = P[:, J[f"{side}Hand"]] - P[:, 0]
        i = int(np.argmax(rel[:, 2]))
        if best is None or rel[i, 2] > best[2]:
            best = (side.lower(), i / FPS, float(rel[i, 2]), float(rel[i, 1]))
    reach = {"hand": best[0], "at_s": round(best[1], 3), "ahead_m": round(best[2], 3), "up_m": round(best[3], 3)}
    return {"G": G[:, [J[j] for j in keep]].astype(np.float32), "hips": hips.astype(np.float32),
            "bones": np.array([TO_MIXAMO[j] for j in keep]), "loop_error": np.float32(err if err is not None else -1),
            "frames": n, "P": P.astype(np.float32), "reach": reach}


#: The ankle's height over the ground standing in the T-pose (m).
FOOT_Y = float(fk(np.tile(np.eye(3), (1, len(NAMES), 1, 1)), np.array([[0.0, OFFSETS[0][1], 0.0]]))[1][0, J["LeftFoot"], 1])


def lying_down(P) -> bool:
    """Whether the body lies flat (hips to head within 30 degrees of level) most of the take."""
    up = P[:, J["Head"]] - P[:, 0]
    tilt = np.degrees(np.arccos(np.clip(up[:, 1] / np.linalg.norm(up, axis=1), -1, 1)))
    return float(np.median(tilt)) > 60


def posture(P) -> dict:
    """The head's height at the start, the middle (median), the end and lowest, and how far the body
    leans (degrees): a take that misread its prompt (sat on the floor, never bent to the ground,
    stood up from a car seat) stands apart from its siblings in these."""
    head = P[:, J["Head"], 1]
    up = P[:, J["Head"]] - P[:, 0]
    lean = np.degrees(np.arccos(np.clip(up[:, 1] / np.linalg.norm(up, axis=1), -1, 1)))
    return {"start": float(head[0]), "middle": float(np.median(head)), "end": float(head[-1]), "lowest": float(head.min()), "lean": float(np.median(lean))}


def odd_ones_out(shapes: dict, metres: float = 0.35, degrees: float = 35) -> dict:
    """Takes whose posture is far from the median of their move's (three takes or more): to be looked
    at on docs/city/variants-sheet.html and asked again (kimodo_batch.py --only Move~k)."""
    by_move: dict = {}
    for clip_name, (move, f) in shapes.items():
        by_move.setdefault(move, []).append((clip_name, f))
    out = {}
    for rows in by_move.values():
        if len(rows) < 3:
            continue
        med = {key: float(np.median([f[key] for _, f in rows])) for key in rows[0][1]}
        for clip_name, f in rows:
            off = [key for key in f if abs(f[key] - med[key]) > (degrees if key == "lean" else metres)]
            if off:
                out[clip_name] = ", ".join(f"{key} {f[key]:.2f} (others {med[key]:.2f})" for key in off)
    return out


def tpose_dirs() -> dict:
    """Each Mixamo bone's direction (head to tail) in the SOMA T-pose: (x, y, z), y up, +z ahead."""
    _, P = fk(np.tile(np.eye(3), (1, len(NAMES), 1, 1)), np.array([[0.0, OFFSETS[0][1], 0.0]]))
    return {TO_MIXAMO[j]: (P[0, J[TAIL[j]]] - P[0, J[j]]).tolist() for j in TO_MIXAMO}, float(P[0, 0, 1])


def main():
    raw_dir, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    out_dir.mkdir(parents=True, exist_ok=True)
    dirs, hips_h = tpose_dirs()
    report = {"fps": FPS, "tpose_dirs": dirs, "tpose_hips_m": hips_h, "clips": {}}
    shapes: dict = {}
    for meta_path in sorted(raw_dir.glob("*~*.json")):
        meta = json.loads(meta_path.read_text())
        name, k = meta["move"], meta["k"]
        spec = MOVES[name]
        raw = dict(np.load(meta_path.with_suffix(".npz")))
        # (A take that did it with the other hand, and nothing else wrong: mirrored.)
        problems = list(meta.get("problems", []))
        if f"{name}~{k}" in REJECTED:
            problems.append(f"looked at: {REJECTED[f'{name}~{k}']}")
        if spec.get("lying"):
            # (Swum lying down on the spot: right. Upright, it walked or waded instead.)
            problems = [p for p in problems if p != "did not go forward"]
            if not lying_down(raw["posed_joints"]):
                problems.append("not lying down")
        flip = bool(problems) and all(p.startswith("used the ") for p in problems)
        if flip:
            problems = []
        if problems:
            print(f"left out {name}~{k}: {problems}")
            continue
        clip = prepare(raw, spec, flip)
        shapes[f"{name}~{k}"] = (name, posture(clip["P"]))
        np.savez_compressed(out_dir / f"{name}~{k}.npz", G=clip["G"], hips=clip["hips"], bones=clip["bones"])
        report["clips"][f"{name}~{k}"] = {"move": name, "k": k, "kind": spec["kind"], "blend": spec["blend"],
                                          "frames": clip["frames"], "duration_s": round((clip["frames"] - (0 if spec["kind"] == "loop" else 1)) / FPS, 3),
                                          "loop_error": round(float(clip["loop_error"]), 4), "mirrored": flip, "reach": clip["reach"],
                                          "prompt": meta["prompt"], "seed": meta["seed"]}
    report["check"] = odd_ones_out(shapes)
    for clip_name, why in report["check"].items():
        print(f"look at {clip_name}: {why}")
    (out_dir / "prep.json").write_text(json.dumps(report, indent=1))
    print(json.dumps({"clips": len(report["clips"]), "mirrored": sum(1 for c in report["clips"].values() if c["mirrored"])}))


if __name__ == "__main__":
    main()
