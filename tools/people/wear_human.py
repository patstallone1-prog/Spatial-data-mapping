"""A new body on one of the crowd's outfits: the outfit keeps its name, joints and every clip.

``wear_human.py <outfit.glb> <slim.glb> <out.glb>``: the outfit is build_crowd_outfits.mjs's (skeleton, 33
clips, planted feet), the slim body slim_human.py's. The clips are turns of joints, one inside the next,
so they are kept as they are and the new body's joints are laid under them: each joint keeps the old
one's own turn (its limbs' small differences of direction taken up in it), and stands where the new body
has it. The hips go by the new leg's length, and each moment of each clip is then raised or lowered until
the body's lowest point is where the old body's was: on the ground standing, on the floor lying.
"""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np

KINDS = {5120: ("i1", 1), 5121: ("u1", 1), 5122: ("<i2", 2), 5123: ("<u2", 2), 5125: ("<u4", 4), 5126: ("<f4", 4)}
WIDE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
#: Limbs whose own direction in the new body is taken up in the joint: joint -> the joint it points at.
#: (Not the spine, shoulders, head or feet: those joints sit elsewhere in the two bodies, and turned to
#: match, a level shoulder would hang and a flat foot would stand on its toes.)
LIMBS = {f"{s}{a}": f"{s}{b}" for s in ("Left", "Right") for a, b in (
    ("Arm", "ForeArm"), ("ForeArm", "Hand"), ("Hand", "HandMiddle1"), ("UpLeg", "Leg"), ("Leg", "Foot"),
    *((f"Hand{f}{k}", f"Hand{f}{k + 1}") for f in ("Thumb", "Index", "Middle", "Ring", "Pinky") for k in (1, 2)))}


#: How far the head is bowed from where the clips hold it (radians).
NOD = 0.09


#: How people hold themselves, in degrees from how the body was modelled (well: head over shoulders):
#: the back and the chest forward, the neck forward, the face above level, the shoulders up, the head to one side.
POSTURES = {
    "tall": (0, 0, 0, 0, 0, 0), "easy": (1, 2, 2, -2, 2, 2), "proud": (-1, -3, -2, 2, -1, 0),
    "loose": (2, 6, 5, -4, 3, -3), "keen": (4, 3, 2, -1, 2, 1), "shy": (2, 4, 5, -7, 5, 3)}
#: What the clips had: a neck laid forward as far as flat, chin up, and shoulders by the ears (they were
#: made for a body whose rest is another). Clip -> how much further the back and the face go in it.
UPRIGHT = {"Idle": (0, 0), "Walk": (3, -2), "TurnLeft": (0, 0), "TurnRight": (0, 0), "Talk": (0, 1), "Call": (0, -9), "FoldArms": (-1, 0),
           "Browse": (2, -14), "Interact": (4, -10), "Point": (0, 0), "Halt": (0, 1), "Radio": (0, -4), "Cuffing": (6, -14), "HandsUp": (0, 1),
           "Cuffed": (4, -10), "CuffedWalk": (5, -10), "StretcherCarry": (4, -4), "Sit": (None, -2), "Drive": (None, 0), "LeanWall": (None, 0), "Run": (None, 0)}


#: The clips stood in, whose feet were half a metre apart; how far out each leg leans in a posture, and at most the
#: upper arms (degrees: a sleeve and a hip have to fit between).
ASTRIDE = {"Idle", "TurnLeft", "TurnRight", "Talk", "Call", "FoldArms", "Browse", "Interact", "Point", "Halt", "Radio", "HandsUp", "Cuffed", "StretcherCarry"}
STANCE = {"tall": 1.5, "easy": 3.0, "proud": 4.5, "loose": 3.5, "keen": 2.0, "shy": 0.5}
ARMS_OUT = 11.0

#: The joints a posture needs.
HELD = {"Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftShoulder", "RightShoulder", "LeftArm", "RightArm", "LeftForeArm", "RightForeArm"}
EASED = {side + n for side in ("Left", "Right") for n in ("Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot")}


class Glb:
    def __init__(self, path: Path):
        raw = Path(path).read_bytes()
        n = struct.unpack("<I", raw[12:16])[0]
        self.j, self.bin = json.loads(raw[20:20 + n]), raw[28 + n:]

    def read(self, index: int) -> np.ndarray:
        a = self.j["accessors"][index]
        kind, size = KINDS[a["componentType"]]
        wide, n = WIDE[a["type"]], a["count"]
        if "bufferView" not in a:
            return np.zeros((n, wide), kind)
        v = self.j["bufferViews"][a["bufferView"]]
        at, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride") or wide * size
        out = np.lib.stride_tricks.as_strided(np.frombuffer(self.bin, "u1", offset=at), (n, wide * size), (step, 1)) if n else np.zeros((0, wide * size), "u1")
        out = np.ascontiguousarray(out).view(kind).reshape(n, wide)
        if a.get("normalized"):
            top = {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}[a["componentType"]]
            out = np.maximum(out.astype("f4") / top, -1)
        return out

    def view(self, index: int) -> bytes:
        v = self.j["bufferViews"][index]
        return self.bin[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]]


def turn_of(q) -> np.ndarray:
    """Quaternions (…, 4: x y z w) to 3x3 turns."""
    q = np.asarray(q, float)
    x, y, z, w = np.moveaxis(q / np.linalg.norm(q, axis=-1, keepdims=True), -1, 0)
    return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
                     np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
                     np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], -2)


def quat_of(m) -> list[float]:
    """A 3x3 turn to a quaternion, x y z w."""
    k = np.array([[m[0, 0] - m[1, 1] - m[2, 2], 0, 0, 0], [m[1, 0] + m[0, 1], m[1, 1] - m[0, 0] - m[2, 2], 0, 0],
                  [m[2, 0] + m[0, 2], m[2, 1] + m[1, 2], m[2, 2] - m[0, 0] - m[1, 1], 0],
                  [m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], m[0, 0] + m[1, 1] + m[2, 2]]]) / 3
    q = np.linalg.eigh(k, UPLO="L")[1][:, -1]
    return [float(v) for v in (q if q[3] >= 0 else -q)]


def quats_of(m: np.ndarray) -> np.ndarray:
    """Many 3x3 turns to quaternions, each on the same side as the one before it."""
    out = np.array([quat_of(v) for v in m])
    for k in range(1, len(out)):
        if out[k] @ out[k - 1] < 0:
            out[k] = -out[k]
    return out


def about(axis: np.ndarray, angle) -> np.ndarray:
    """Turns by ``angle`` (radians, one or many) about each of many unit axes."""
    half = np.broadcast_to(np.asarray(angle, float), (len(axis),)) / 2
    return turn_of(np.c_[axis * np.sin(half)[:, None], np.cos(half)])


def upright(world: np.ndarray, rest: list[np.ndarray], number: dict[str, int], posture: str, clip: str) -> dict[int, np.ndarray]:
    """The turns that hold a clip's body up: joint -> its turns in the world, one a moment, for the joints
    that change. Each is moved by one amount for the whole clip, so that every movement in it stays."""
    back, chest, neck, face, shoulder, tilt = POSTURES[posture]
    more, further = UPRIGHT[clip]
    turns = {n: world[:, k, :3, :3] for n, k in number.items()}
    first = {n: rest[k][:3, :3] for n, k in number.items()}
    at = {n: world[:, k, :3, 3] for n, k in number.items()}

    def points(n: str, way) -> np.ndarray:                  # (where a part of the body that faced ``way`` at rest faces now)
        return turns[n] @ first[n].T @ np.array(way, float)
    ahead = points("Hips", (0, 0, 1))
    ahead[:, 1] = 0
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    across = np.cross([0, 1.0, 0], ahead)
    lean = lambda n: float(np.degrees(np.arctan2((points(n, (0, 1, 0)) * ahead).sum(1), points(n, (0, 1, 0))[:, 1]).mean()))  # noqa: E731
    out, bend = {}, 0.0
    if more is None:                                        # (a back in a chair or on a wall stays on it)
        chest = lean("Spine2")
    else:
        chest += more
        for n, to in (("Spine", (back + more) * 0.6), ("Spine1", back + more), ("Spine2", chest)):
            bend = np.radians(to - lean(n))
            out[n] = about(across, bend) @ turns[n]
    out["Neck"] = about(across, np.radians(neck + chest * 0.6 - lean("Neck"))) @ turns["Neck"]
    high = float(np.degrees(np.arcsin(np.clip(points("Head", (0, 0, 1))[:, 1], -1, 1)).mean()))
    out["Head"] = about(ahead, np.radians(tilt)) @ about(across, np.radians(high - face - further)) @ turns["Head"]
    for side, sign in (("Left", 1), ("Right", -1)):
        bone = first[side + "Shoulder"].T @ (rest[number[side + "Arm"]][:3, 3] - rest[number[side + "Shoulder"]][:3, 3])
        level = np.degrees(np.arctan2((first[side + "Shoulder"] @ bone)[1], abs((first[side + "Shoulder"] @ bone)[0])))
        d = turns[side + "Shoulder"] @ bone
        up = float(np.degrees(np.arctan2(d[:, 1], np.hypot(d[:, 0], d[:, 2])).mean()))
        arm = at[side + "ForeArm"] - at[side + "Arm"]
        hangs = float(np.clip(-(arm[:, 1] / np.linalg.norm(arm, axis=1)).mean() * 1.6, 0, 1))   # (a raised arm raises its shoulder)
        out[side + "Shoulder"] = about(ahead, sign * hangs * np.radians(level + shoulder - up)) @ about(across, bend) @ turns[side + "Shoulder"]
        out[side + "Arm"] = turns[side + "Arm"]
    return {number[n]: v for n, v in out.items()}


def at_ease(world: np.ndarray, rest: list[np.ndarray], number: dict[str, int], posture: str, clip: str) -> dict[int, np.ndarray]:
    """Feet under the body and arms by its sides: the clips stood astride with the elbows out. One turn a limb for the
    whole clip, out of the way sideways only, so that every movement in it stays; the feet stay as flat as they were."""
    turns = {n: world[:, k, :3, :3] for n, k in number.items()}
    first = {n: rest[k][:3, :3] for n, k in number.items()}
    at = {n: world[:, k, :3, 3] for n, k in number.items()}
    ahead = turns["Hips"] @ first["Hips"].T @ np.array([0, 0, 1.0])
    ahead[:, 1] = 0
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    across = np.cross([0, 1.0, 0], ahead)
    out = {}
    for side, sign in (("Left", 1), ("Right", -1)):
        def slant(a: str, b: str) -> tuple[float, float]:   # (how far out a limb leans, and how much of it hangs)
            d = at[side + b] - at[side + a]
            d /= np.linalg.norm(d, axis=1, keepdims=True)
            return float(np.degrees(np.arctan2(sign * (d * across).sum(1), -d[:, 1])).mean()), float(-d[:, 1].mean())
        if clip in ASTRIDE:
            leans, _ = slant("UpLeg", "Foot")
            turn = about(ahead, -sign * np.radians(max(0.0, leans - STANCE[posture])))
            for n in ("UpLeg", "Leg"):
                out[side + n] = turn @ turns[side + n]
            out[side + "Foot"] = turns[side + "Foot"]
        leans, hangs = slant("Arm", "ForeArm")
        if hangs > 0.85 and leans > ARMS_OUT:
            turn = about(ahead, -sign * np.radians(leans - ARMS_OUT))
            for n in ("Arm", "ForeArm", "Hand"):
                out[side + n] = turn @ turns[side + n]
    return {number[n]: v for n, v in out.items()}


def at_the_ear(world: np.ndarray, rest: list[np.ndarray], number: dict[str, int]) -> dict[int, np.ndarray]:
    """The right hand held at the ear with a phone in it (the clip that is played for a call waves)."""
    first = {n: rest[k][:3, :3] for n, k in number.items()}
    stood = {n: rest[k][:3, 3] for n, k in number.items()}
    head = world[:, number["Head"]]
    facing = head[:, :3, :3] @ first["Head"].T              # (x to their left, y up, z ahead, of the head)
    # The wrist by the jaw, the fingers up and a little back, the palm to the face.
    wrist = head[:, :3, 3] + facing @ [-0.110, -0.052, 0.056]
    fingers = facing @ (np.array([0.10, 0.90, -0.42]) / np.linalg.norm([0.10, 0.90, -0.42]))
    top = world[:, number["RightArm"], :3, 3]
    long = [np.linalg.norm(stood["RightForeArm"] - stood["RightArm"]), np.linalg.norm(stood["RightHand"] - stood["RightForeArm"])]
    way = wrist - top
    far = np.clip(np.linalg.norm(way, axis=1), abs(long[0] - long[1]) + 0.01, sum(long) - 0.005)
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    along = (long[0] ** 2 - long[1] ** 2 + far ** 2) / (2 * far)
    pole = facing @ [-0.42, -1.0, 0.30]                     # the elbow hangs, a little out and ahead
    pole -= (pole * way).sum(1, keepdims=True) * way
    pole /= np.linalg.norm(pole, axis=1, keepdims=True)
    elbow = top + way * along[:, None] + pole * np.sqrt(np.maximum(long[0] ** 2 - along ** 2, 0))[:, None]
    f0 = stood["RightHandMiddle1"] - stood["RightHand"]
    f0 /= np.linalg.norm(f0)
    s0 = stood["RightHandIndex1"] - stood["RightHandPinky1"]
    s0 = s0 - (s0 @ f0) * f0
    s0 /= np.linalg.norm(s0)
    out: dict[str, list] = {n: [] for n in number if n in ("RightArm", "RightForeArm", "RightHand") or n.startswith("RightHand")}
    for k in range(len(world)):
        upper = between(stood["RightForeArm"] - stood["RightArm"], elbow[k] - top[k]) @ first["RightArm"]
        lower = between(stood["RightHand"] - stood["RightForeArm"], wrist[k] - elbow[k])
        s1 = facing[k] @ [0.10, -0.35, -0.94]               # (the thumb's side to the back)
        s1 = s1 - (s1 @ fingers[k]) * fingers[k]
        s1 /= np.linalg.norm(s1)
        hand = np.c_[fingers[k], s1, np.cross(fingers[k], s1)] @ np.c_[f0, s0, np.cross(f0, s0)].T
        # Half of the wrist's turn is the forearm's.
        axis = (wrist[k] - elbow[k]) / np.linalg.norm(wrist[k] - elbow[k])
        q = np.array(quat_of(hand @ lower.T))
        twist = 2 * np.arctan2(q[:3] @ axis, q[3])
        twist = (twist + np.pi) % (2 * np.pi) - np.pi
        lower = about(axis[None], twist * 0.6)[0] @ lower
        out["RightArm"].append(upper)
        out["RightForeArm"].append(lower @ first["RightForeArm"])
        out["RightHand"].append(hand @ first["RightHand"])
        curl_about = -hand @ s0                             # the fingers close round it
        for n in out:
            if n in ("RightArm", "RightForeArm", "RightHand"):
                continue
            joint = int(n[-1]) if n[-1].isdigit() else 0
            bent = {"T": 0.10}.get(n[9:10], 0.34) * min(joint, 3)
            out[n].append(about(curl_about[None], bent)[0] @ hand @ first[n])
    return {number[n]: np.array(v) for n, v in out.items()}


def between(a, b) -> np.ndarray:
    """The least turn that takes direction ``a`` to ``b``."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), float(a @ b)
    if c < -0.9999:
        raise ValueError("the two bodies' limbs point opposite ways")
    s = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + s + s @ s / (1 + c)


def placed(node: dict) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], float).reshape(4, 4).T
    m = np.eye(4)
    m[:3, :3] = turn_of(node.get("rotation", [0, 0, 0, 1])) * np.array(node.get("scale", [1, 1, 1]), float)
    m[:3, 3] = node.get("translation", [0, 0, 0])
    return m


def worlds(j: dict) -> tuple[list[np.ndarray], dict[int, int]]:
    over = {c: i for i, n in enumerate(j["nodes"]) for c in n.get("children", [])}
    out: dict[int, np.ndarray] = {}

    def world(i: int) -> np.ndarray:
        if i not in out:
            out[i] = (world(over[i]) if i in over else np.eye(4)) @ placed(j["nodes"][i])
        return out[i]
    return [world(i) for i in range(len(j["nodes"]))], over


def bare(name: str) -> str:
    return name.split(":")[-1].replace("mixamorig", "")


def slerp_at(times: np.ndarray, values: np.ndarray, t: np.ndarray, turning: bool) -> np.ndarray:
    k = np.clip(np.searchsorted(times, t, "right") - 1, 0, max(0, len(times) - 2))
    n = np.minimum(k + 1, len(times) - 1)
    span = np.where(times[n] > times[k], times[n] - times[k], 1)
    u = np.clip((t - times[k]) / span, 0, 1)[:, None]
    a, b = values[k], values[n]
    if turning:
        b = np.where((a * b).sum(1, keepdims=True) < 0, -b, b)
    out = a + (b - a) * u
    return out / np.linalg.norm(out, axis=1, keepdims=True) if turning else out


def skinned_points(g: Glb, joints: dict[str, int]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Every point of a body, with its joints (numbered by ``joints``: name -> number) and weights."""
    names = [bare(g.j["nodes"][i]["name"]) for i in g.j["skins"][0]["joints"]]
    to = np.array([joints[n] for n in names])
    p, at, w = [], [], []
    for m in g.j["meshes"]:
        for prim in m["primitives"]:
            a = prim["attributes"]
            if "JOINTS_0" not in a:
                continue
            p.append(g.read(a["POSITION"]).astype(float))
            at.append(to[g.read(a["JOINTS_0"]).astype(int)])
            w.append(g.read(a["WEIGHTS_0"]).astype(float))
    return np.concatenate(p), np.concatenate(at), np.concatenate(w)


def lowest(points, at, weights, moves: np.ndarray) -> np.ndarray:
    """The height of the body's lowest point at each moment; ``moves``: (moment, joint, 3x4) from rest."""
    out = np.full(len(moves), np.inf)
    ph = np.c_[points, np.ones(len(points))]
    for f, m in enumerate(moves):
        row = m[:, 1, :]                                    # (only the height is wanted)
        out[f] = ((row[at] * ph[:, None, :]).sum(2) * weights).sum(1).min()
    return out


def capped(old: Glb, new: Glb, old_head: np.ndarray, new_head: np.ndarray):
    """The outfit's own hat on the new head: (its parts, where its rim is), or ([], None) if it wears none.

    Each part: points, normals, uvs, triangles, material. It is sized by the two heads' widths and set by
    their crowns, a little up for the hair."""
    def skull(g: Glb, joint: np.ndarray, kinds: tuple[str, ...]) -> tuple[float, float, float]:
        p = np.concatenate([g.read(q["attributes"]["POSITION"])[np.unique(g.read(q["indices"]))].astype(float) for m in g.j["meshes"] for q in m["primitives"] if g.j["materials"][q["material"]]["name"].startswith(kinds)])
        p = p[p[:, 1] > joint[1] + 0.06]
        return float(np.ptp(p[:, 0])), float(p[:, 1].max()), float((p[:, 2].max() + p[:, 2].min()) / 2)
    hats = [q for m in old.j["meshes"] for q in m["primitives"] if old.j["materials"][q["material"]]["name"].startswith("hat__")]
    if not hats:
        return [], None
    (wide, top, mid), (wide2, top2, mid2) = skull(old, old_head, ("head", "skin")), skull(new, new_head, ("human_skin",))
    k, parts = wide2 / wide * 1.07, []
    for q in hats:
        a = q["attributes"]
        p = old.read(a["POSITION"]).astype(float)
        p = np.c_[p[:, 0] * k, (p[:, 1] - top) * k + top2 + 0.006, (p[:, 2] - mid) * k + mid2]
        parts.append((p, old.read(a["NORMAL"]).astype("f4"), old.read(a["TEXCOORD_0"]).astype("f4") if "TEXCOORD_0" in a else np.zeros((len(p), 2), "f4"),
                      old.read(q["indices"])[:, 0], old.j["materials"][q["material"]]))
    return parts, min(float(p[np.unique(i)][:, 1].min()) for p, _, _, i, _ in parts)


def badge(new: Glb, stands: dict[str, np.ndarray]):
    """A police shield on the left of the chest, facing out: (points, normals, uvs, triangles)."""
    p = np.concatenate([new.read(q["attributes"]["POSITION"]) for m in new.j["meshes"] for q in m["primitives"] if new.j["materials"][q["material"]]["name"] in ("human_cloth", "human_wear")]).astype(float)
    high = stands["LeftArm"][1] - 0.075
    near = p[(np.abs(p[:, 0] - 0.085) < 0.02) & (np.abs(p[:, 1] - high) < 0.03)]
    if not len(near):
        return None
    front = near[near[:, 2].argmax()]
    rim = np.array([[-.024, .026], [0, .032], [.024, .026], [.026, 0], [.016, -.024], [0, -.036], [-.016, -.024], [-.026, 0]])
    points = np.r_[[[0, 0, .006]], np.c_[rim, np.zeros(8)]] + [0.085, high, front[2] + 0.004]
    normals = np.r_[[[0, 0, 1]], np.c_[rim * 12, np.ones(8)]]
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    return points, normals.astype("f4"), np.zeros((9, 2), "f4"), np.array([v for i in range(8) for v in (0, 1 + (i + 1) % 8, 1 + i)])


def hidden(skin: np.ndarray, normals: np.ndarray, cloth: list[tuple[np.ndarray, np.ndarray]], reach: float = 0.09, edge: float = 0.028) -> np.ndarray:
    """Which points of the skin are well under the clothes: cloth straight out from them, and no bare skin within
    ``edge``. An arm that twists comes through its own sleeve; what nobody can see need not be there."""
    from scipy.spatial import cKDTree
    grid = np.array([(a, b, 6 - a - b) for a in range(7) for b in range(7 - a)]) / 6
    over = cKDTree(np.concatenate([np.einsum("gk,tkc->tgc", grid, p[tri]).reshape(-1, 3) for p, tri in cloth]))
    covered = np.zeros(len(skin), bool)
    # (Looked for step by step along the way out: cloth within a centimetre of it there.)
    for out in np.arange(0.0, reach, 0.007):
        covered |= over.query(skin + normals * out, distance_upper_bound=0.010)[0] < 0.010
    near = cKDTree(skin).query_ball_point(skin, 0.02)
    bare = np.array([not covered[i] and np.mean(~covered[n]) >= 0.5 for i, n in enumerate(near)])
    return covered if not bare.any() else cKDTree(skin[bare]).query(skin)[0] > edge


def alive(materials: list[dict], textures: list[dict], pictures: list[tuple], slim: Path) -> None:
    """skin_life.py's pictures in place of the plain ones, and its shade-and-roughness beside them, where it has been run."""
    for m in materials:
        part = {"human_skin": "skin", "human_eyes": "eyes", "human_cloth": "cloth"}.get(m["name"])
        look = m.get("pbrMetallicRoughness", {})
        toned, life = slim.with_name(f"{slim.stem}.{part}.png"), slim.with_name(f"{slim.stem}.{part}_life.png")
        if part and toned.is_file() and "baseColorTexture" in look:
            at = textures[look["baseColorTexture"]["index"]]["source"]
            pictures[at] = (pictures[at][0], "image/png", toned.read_bytes())
        folded = slim.with_name(f"{slim.stem}.{part}_folds.png")
        if part and folded.is_file() and "normalTexture" in m:
            at = textures[m["normalTexture"]["index"]]["source"]
            pictures[at] = (pictures[at][0], "image/png", folded.read_bytes())
        if part and life.is_file():
            pictures.append((f"{part}_life", "image/png", life.read_bytes()))
            textures.append({**{k: v for k, v in textures[0].items() if k == "sampler"}, "source": len(pictures) - 1})
            use = {"index": len(textures) - 1}
            look.pop("roughnessFactor", None)
            look.update(metallicRoughnessTexture=use, metallicFactor=0)
            m["pbrMetallicRoughness"], m["occlusionTexture"] = look, dict(use)


def wear(outfit: Path, slim: Path, out: Path, posture: str = "easy", look: int = 0) -> dict:
    """``look``: 0 for the person as they are, with every clip; 2 and up for another outfit of theirs (tailor.py),
    which moves on the same clips and, past the first, wears the same pictures: neither is written again."""
    old, new = Glb(outfit), Glb(slim)
    duty = "police" if "_police_" in Path(outfit).stem else None
    j = old.j
    skin = j["skins"][0]
    order = skin["joints"]
    names = [bare(j["nodes"][i]["name"]) for i in order]
    number = {n: k for k, n in enumerate(names)}
    was, over = worlds(j)
    theirs, _ = worlds(new.j)
    stands = {bare(n["name"]): theirs[i][:3, 3] for i, n in enumerate(new.j["nodes"]) if "name" in n}
    missing = [n for n in names if n not in stands]
    if missing:
        raise ValueError(f"{Path(slim).name} has no joint {', '.join(missing)}")
    turn = [was[i][:3, :3] / np.linalg.norm(was[i][:3, :3], axis=0) for i in order]
    # Each joint's turn at rest: the old one's, with the limb's own direction in the new body.
    rest = []
    for k, n in enumerate(names):
        lean = np.eye(3)
        limb = n if n in LIMBS else n[:-1] + "2" if n[-1] == "3" and "Hand" in n else None
        if limb:
            to = LIMBS[limb]
            lean = between(was[order[number[to]]][:3, 3] - was[order[number[limb]]][:3, 3], stands[to] - stands[limb])
        if n == "Head":                                     # (the clips hold it a little high; on a face that can be read, that is staring over you)
            lean = turn_of([np.sin(-NOD / 2), 0, 0, np.cos(NOD / 2)])
        m = np.eye(4)
        m[:3, :3], m[:3, 3] = lean @ turn[k], stands[n]
        rest.append(m)
    parent = [number.get(bare(j["nodes"][over[i]].get("name", "")), -1) if i in over and over[i] in order else -1 for i in order]
    top = np.eye(4)                                         # what the hips hang on
    if order[number["Hips"]] in over:
        top = was[over[order[number["Hips"]]]]
    before = [dict(j["nodes"][i]) for i in order]
    for k, i in enumerate(order):
        m = np.linalg.inv(rest[parent[k]] if parent[k] >= 0 else top) @ rest[k]
        scale = np.linalg.norm(m[:3, :3], axis=0)
        node = j["nodes"][i]
        node.pop("matrix", None)
        node["translation"], node["rotation"] = [float(v) for v in m[:3, 3]], quat_of(m[:3, :3] / scale)
        node["scale"] = [float(v) for v in scale] if abs(scale - 1).max() > 1e-4 else [1, 1, 1]

    # The file is written afresh: what is kept of the old one, then the new body.
    blob, views, accessors = bytearray(), [], []

    def put(data: bytes, target: int | None = None) -> int:
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), **({"target": target} if target else {})})
        blob.extend(data)
        return len(views) - 1

    def number_list(a: np.ndarray, kind: str, component: int, target: int | None = None, bounds: bool = False) -> int:
        accessors.append({"bufferView": put(np.ascontiguousarray(a).tobytes(), target), "componentType": component, "count": len(a), "type": kind,
                          **({"min": [float(v) for v in np.atleast_2d(a.T).min(1)], "max": [float(v) for v in np.atleast_2d(a.T).max(1)]} if bounds else {})})
        return len(accessors) - 1

    # Clips. The turns go on as they are; the hips by the leg.
    hip = number["Hips"]
    leg = lambda at: np.linalg.norm(at("LeftUpLeg") - at("LeftLeg")) + np.linalg.norm(at("LeftLeg") - at("LeftFoot"))  # noqa: E731
    stride = leg(lambda n: stands[n]) / leg(lambda n: was[order[number[n]]][:3, 3])
    old_body, new_body = skinned_points(old, number), skinned_points(new, number)
    old_back = [np.linalg.inv(np.block([[turn[k] * np.linalg.norm(was[i][:3, :3], axis=0), was[i][:3, 3:]], [np.zeros((1, 3)), np.ones((1, 1))]])) for k, i in enumerate(order)]
    new_back = [np.linalg.inv(m) for m in rest]
    clips, moved = [], {}
    for clip in j.get("animations", []) if not look else []:
        held: dict[int, dict[str, tuple[np.ndarray, np.ndarray]]] = {}
        for ch in clip["channels"]:
            s, node = clip["samplers"][ch["sampler"]], ch["target"].get("node")
            if node in order:
                held.setdefault(order.index(node), {})[ch["target"]["path"]] = (old.read(s["input"])[:, 0].astype(float), old.read(s["output"]).astype(float))
        moments = max((v[0] for p in held.values() for v in p.values()), key=len)
        end = max(v[0][-1] for p in held.values() for v in p.values())
        if len(moments) < 2:
            moments = np.array([0.0, max(end, 1 / 30)])

        def tracks(keep_lengths: bool):
            local = np.zeros((len(moments), len(order), 4, 4))
            local[:, :, 3, 3] = 1
            for k in range(len(order)):
                p = held.get(k, {})
                q = slerp_at(*p["rotation"], moments, True) if "rotation" in p else np.tile(before[k].get("rotation", [0, 0, 0, 1]), (len(moments), 1))
                local[:, k, :3, :3] = turn_of(q)
                if keep_lengths:
                    if "scale" in p:
                        local[:, k, :3, :3] *= slerp_at(*p["scale"], moments, False)[:, None, :]
                    elif "scale" in before[k]:
                        local[:, k, :3, :3] *= np.array(before[k]["scale"])[None, None, :]
                    local[:, k, :3, 3] = slerp_at(*p["translation"], moments, False) if "translation" in p else before[k].get("translation", [0, 0, 0])
                else:
                    local[:, k, :3, 3] = j["nodes"][order[k]]["translation"]
            return local

        def body(local):
            world = np.zeros_like(local)
            for k in range(len(order)):                     # (a skin's joints may be in any order)
                chain, m = [k], None
                while parent[chain[-1]] >= 0:
                    chain.append(parent[chain[-1]])
                m = np.tile(top, (len(moments), 1, 1))
                for c in reversed(chain):
                    m = m @ local[:, c]
                world[:, k] = m
            return world

        then = tracks(True)
        old_world = body(then)
        now = tracks(False)
        there = np.linalg.inv(top)
        hips = old_world[:, hip, :3, 3]
        base = was[order[hip]][:3, 3]
        want = stands["Hips"] + (hips - base) * stride
        now[:, hip, :3, 3] = (there[:3, :3] @ want.T).T + there[:3, 3]
        new_world = body(now)
        held_up = upright(new_world, rest, number, posture, clip["name"]) if clip["name"] in UPRIGHT and HELD <= set(names) else {}

        def hold(turns: dict[int, np.ndarray]) -> None:
            for k in turns:
                over_it = turns.get(parent[k], new_world[:, parent[k], :3, :3])
                now[:, k, :3, :3] = np.swapaxes(over_it, 1, 2) @ turns[k]
        if held_up:
            hold(held_up)
            new_world = body(now)
            eased = at_ease(new_world, rest, number, posture, clip["name"]) if EASED <= set(names) else {}
            hold(eased)
            held_up.update(eased)
            new_world = body(now)
        if clip["name"] == "Call":
            phone = at_the_ear(new_world, rest, number)
            hold(phone)
            held_up.update(phone)
            new_world = body(now)
        old_low = lowest(*old_body, np.einsum("fkab,kbc->fkac", old_world, np.array(old_back)))
        low = lowest(*new_body, np.einsum("fkab,kbc->fkac", new_world, np.array(new_back)))
        lift = old_low - low
        now[:, hip, :3, 3] += (there[:3, :3] @ np.stack([np.zeros_like(lift), lift, np.zeros_like(lift)])).T
        moved[clip["name"]] = [round(float(lift.min()) * 100, 1), round(float(lift.max()) * 100, 1)]
        made = {"name": clip["name"], "samplers": [], "channels": []}
        shared: dict[bytes, int] = {}

        def beat(t: np.ndarray) -> int:
            key = t.astype("<f4").tobytes()
            if key not in shared:
                shared[key] = number_list(t.astype("<f4"), "SCALAR", 5126, bounds=True)
            return shared[key]

        def track(k: int, path: str, t: np.ndarray, v: np.ndarray) -> None:
            made["samplers"].append({"input": beat(t), "output": number_list(v.astype("<f4"), "VEC4" if path == "rotation" else "VEC3", 5126), "interpolation": "LINEAR"})
            made["channels"].append({"sampler": len(made["samplers"]) - 1, "target": {"node": order[k], "path": path}})
        for k in range(len(order)):
            p = {"rotation": (moments, quats_of(now[:, k, :3, :3]))} if k in held_up else held.get(k, {})
            t, q = p["rotation"] if "rotation" in p else (moments[[0, -1]], np.tile(before[k].get("rotation", [0, 0, 0, 1]), (2, 1)))
            track(k, "rotation", t, q)
        track(hip, "translation", moments, now[:, hip, :3, 3])
        clips.append(made)

    # The new body's parts, on the old order of joints.
    turned = np.array([number[bare(new.j["nodes"][i]["name"])] for i in new.j["skins"][0]["joints"]])
    pictures = [(im.get("name", f"p{k}"), im["mimeType"], new.view(im["bufferView"])) for k, im in enumerate(new.j.get("images", []))]
    new.j["textures"] = textures = [dict(t) for t in new.j.get("textures", [])]
    alive(new.j["materials"], textures, pictures, Path(slim))
    if look > 2:
        pictures, textures = [], []
        new.j["textures"] = textures
        for m in new.j["materials"]:
            for key in ("normalTexture", "occlusionTexture", "emissiveTexture", "extensions"):
                m.pop(key, None)
            m["pbrMetallicRoughness"] = {k: v for k, v in m.get("pbrMetallicRoughness", {}).items() if "Texture" not in k}
    images = [{"mimeType": kind, "name": name, "bufferView": put(data)} for name, kind, data in pictures]
    parts = []
    caps, rim = capped(old, new, was[order[number["Head"]]][:3, 3], stands["Head"]) if duty == "police" else ([], None)
    named = lambda prim: new.j["materials"][prim["material"]]["name"]  # noqa: E731
    # (Those who play basketball lift and turn their arms as nobody else in the city does.)
    worn = [(new.read(p["attributes"]["POSITION"]).astype(float), new.read(p["indices"])[:, 0].astype(int).reshape(-1, 3))
            for m in new.j["meshes"] for p in m["primitives"] if named(p) in ("human_wear", "human_cloth")] if Path(out).stem.endswith("_hoops") else []
    for m in new.j["meshes"]:
        for prim in m["primitives"]:
            a = prim["attributes"]
            w = new.read(a["WEIGHTS_0"]).astype("<f4")
            w /= np.maximum(w.sum(1, keepdims=True), 1e-6)
            at = turned[new.read(a["JOINTS_0"]).astype(int)].astype("<u2")
            at[w == 0] = 0
            ids = new.read(prim["indices"])[:, 0].astype("<u4")
            if rim is not None and new.j["materials"][prim["material"]]["name"] == "human_hair":
                # (Hair the cap is over is gone from under it; a bun or a tail behind it stays.)
                spots = new.read(a["POSITION"]).astype(float)
                under = (spots[:, 1] > rim + 0.012) & (spots[:, 2] > stands["Head"][2] - 0.095)
                ids = ids.reshape(-1, 3)[~under[ids.reshape(-1, 3)].all(1)].ravel()
            if worn and named(prim) == "human_skin":
                gone = hidden(new.read(a["POSITION"]).astype(float), new.read(a["NORMAL"]).astype(float), worn)
                ids = ids.reshape(-1, 3)[~gone[ids.reshape(-1, 3)].all(1)].ravel()
            into = {"POSITION": number_list(new.read(a["POSITION"]).astype("<f4"), "VEC3", 5126, 34962, True),
                    "NORMAL": number_list(new.read(a["NORMAL"]).astype("<f4"), "VEC3", 5126, 34962),
                    "TEXCOORD_0": number_list(new.read(a["TEXCOORD_0"]).astype("<f4"), "VEC2", 5126, 34962),
                    "JOINTS_0": number_list(at, "VEC4", 5123, 34962), "WEIGHTS_0": number_list(w, "VEC4", 5126, 34962)}
            if "COLOR_0" in a:
                c = new.read(a["COLOR_0"]).astype("<f4")
                into["COLOR_0"] = number_list(c, f"VEC{c.shape[1]}", 5126, 34962)
            for more in ("TEXCOORD_1", "TEXCOORD_2"):
                if more in a:
                    into[more] = number_list(new.read(a[more]).astype("<f4"), "VEC2", 5126, 34962)
            accessors.append({"bufferView": put(ids.tobytes(), 34963), "componentType": 5125, "count": len(ids), "type": "SCALAR"})
            drawn = len(accessors) - 1
            # (The player's shapes, player_glb.py: a shape goes on as it is, the body's points being where they were.)
            shapes = [{k: number_list(new.read(v).astype("<f4"), "VEC3", 5126, 34962, k == "POSITION") for k, v in t.items()} for t in prim.get("targets", [])]
            parts.append({"attributes": into, "indices": drawn, "material": prim["material"], **({"targets": shapes} if shapes else {})})
    extra = [(*c, "Head") for c in caps]
    shield = badge(new, stands) if duty == "police" else None
    if shield:
        extra.append((*shield, {"name": "shoes__badge", "pbrMetallicRoughness": {"baseColorFactor": [0.62, 0.4, 0.09, 1], "metallicFactor": 0, "roughnessFactor": 0.4}}, "Spine2"))
    materials = list(new.j["materials"])
    for p, normals, uvs, tris, material, joint in extra:
        at, w = np.zeros((len(p), 4), "<u2"), np.zeros((len(p), 4), "<f4")
        at[:, 0], w[:, 0] = number[joint], 1
        plain = {k: v for k, v in material.items() if k in ("name", "doubleSided", "pbrMetallicRoughness")}
        plain["pbrMetallicRoughness"] = {k: v for k, v in plain.get("pbrMetallicRoughness", {}).items() if "Texture" not in k}
        materials.append(plain)
        into = {"POSITION": number_list(p.astype("<f4"), "VEC3", 5126, 34962, True), "NORMAL": number_list(normals.astype("<f4"), "VEC3", 5126, 34962),
                "TEXCOORD_0": number_list(uvs.astype("<f4"), "VEC2", 5126, 34962), "JOINTS_0": number_list(at, "VEC4", 5123, 34962), "WEIGHTS_0": number_list(w, "VEC4", 5126, 34962)}
        accessors.append({"bufferView": put(tris.astype("<u4").tobytes(), 34963), "componentType": 5125, "count": len(tris), "type": "SCALAR"})
        parts.append({"attributes": into, "indices": len(accessors) - 1, "material": len(materials) - 1})
    back = number_list(np.array([m.T for m in new_back]).reshape(-1, 16).astype("<f4"), "MAT4", 5126)
    keep = {"joints": order, "inverseBindMatrices": back, **({"skeleton": skin["skeleton"]} if "skeleton" in skin else {})}
    wearer = next(i for i, n in enumerate(j["nodes"]) if "mesh" in n and "skin" in n)
    for n in j["nodes"]:
        for gone in ("mesh", "skin", "weights"):
            n.pop(gone, None)
    j["nodes"][wearer].update(mesh=0, skin=0)
    made = {"asset": {"version": "2.0", "generator": "Kerbside wear_human.py", **({"copyright": new.j["asset"]["copyright"]} if "copyright" in new.j["asset"] else {})},
            "scene": j.get("scene", 0), "scenes": j["scenes"], "nodes": j["nodes"], "skins": [keep], "meshes": [{"name": "body", "primitives": parts, **{k: v for k, v in new.j["meshes"][0].items() if k in ("extras", "weights")}}],
            "materials": materials, "textures": new.j.get("textures", []), "samplers": new.j.get("samplers", []), "images": images,
            **({"animations": clips} if clips else {}), "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
            **({"extensionsUsed": new.j["extensionsUsed"]} if "extensionsUsed" in new.j else {})}
    for empty in ("textures", "samplers", "images"):
        if not made[empty]:
            made.pop(empty)
    text = json.dumps(made, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob.extend(b"\0" * (-len(blob) % 4))
    Path(out).write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(text) + len(blob), len(text), 0x4E4F534A) + text + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    tris = sum(accessors[p["indices"]]["count"] // 3 for p in parts)
    return {"triangles": tris, "points": sum(accessors[p["attributes"]["POSITION"]]["count"] for p in parts), "bytes": Path(out).stat().st_size, "stride": round(float(stride), 3), "moved_cm": moved}


if __name__ == "__main__":
    print(json.dumps(wear(*map(Path, sys.argv[1:4]), *sys.argv[4:5], *map(int, sys.argv[5:6]))))
