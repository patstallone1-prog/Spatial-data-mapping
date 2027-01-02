"""player_fit.py <girth|gaps|holes> [sex…]: does the player look like a person, and can anybody look into their clothes?

Poses ready/<sex>_player_01.glb and what is worn with it as the game does (the same joints, shapes and masks), and tells
 girth  the unclothed body's own measures (cm), beside those of a usual person of that height;
 gaps   how far each top stands off the skin (cm: the middle one, and the one that 9 of 10 are under), part by part, in several moves;
 holes  every top with every bottom and every pair of shoes, from cameras round, above, below and behind, in some twenty moves:
        how many pixels look through skin that was cut away under clothes, to the inside of the cloth or to the street behind.
"""
from __future__ import annotations

import ctypes
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from player_glb import HIDES, P, smooth_normals
from scipy.ndimage import maximum_filter, minimum_filter
from scipy.spatial import ConvexHull, cKDTree
from wear_human import Glb, bare, slerp_at, turn_of

READY = P / "ready"
TOPS = {"female": ("Tee", "LongSleeve", "Sweater", "Hoodie"), "male": ("Tee", "LongSleeve", "Sweater", "Hoodie", "Jacket")}
#: The masks of the skin, as the game's material reads them: (which of a point's, which pieces).
MASKS = (("Tee",), ("LongSleeve", "Sweater", "Hoodie", "Jacket"), ("Jeans",), ("Shorts",), ("Skirt",), ("HighTops", "Runners", "Boots"), ("SummerDress",))
#: How much deeper the skin lies under a skirt or a dress, and under all else (m), as player_setup.py's DEEPER_HLSL has it.
DEEPER = (0.025, 0.005)
MOVES = (("Idle", .3), ("Walk", .1), ("Walk", .6), ("Run", .2), ("Run", .7), ("Sit", .5), ("Drive", .5), ("HandsUp", .5), ("ReachUp", .5), ("Vault", .35), ("Vault", .6), ("CrouchDown", .7),
         ("PickUpFloor", .5), ("CarryBox", .5), ("WallSpread", .5), ("Kneel", .5), ("FoldArms", .5), ("Call", .5), ("PunchCross", .5), ("Throw", .5), ("Cuffed", .5), ("LieHurt", .5))
#: The masks of a top and of trousers were added up until 1.3.0; now the larger counts.
ADDED = "--added" in sys.argv


class Worn:
    """A GLB of ready/: its points, their joints and shapes."""
    def __init__(self, path: Path, clips: list[Path] = ()):
        g = self.g = Glb(path)
        self.nodes = g.j["nodes"]
        self.over = {c: i for i, n in enumerate(self.nodes) for c in n.get("children", [])}
        self.names = [bare(n.get("name", "")) for n in self.nodes]
        skin = g.j["skins"][0]
        self.joints = skin["joints"]
        self.back = g.read(skin["inverseBindMatrices"]).astype(float).reshape(-1, 4, 4).transpose(0, 2, 1)
        self.parts = []
        for n in self.nodes:
            if "mesh" not in n:
                continue
            m = g.j["meshes"][n["mesh"]]
            called = m.get("extras", {}).get("targetNames", [])
            for q in m["primitives"]:
                a = q["attributes"]
                read = lambda k, a=a: g.read(a[k]).astype(float) if k in a else None  # noqa: E731
                self.parts.append({"name": g.j["materials"][q["material"]]["name"], "p": read("POSITION"), "n": read("NORMAL"), "ids": g.read(a["JOINTS_0"]).astype(int), "w": read("WEIGHTS_0"),
                                   "tri": g.read(q["indices"])[:, 0].astype(int).reshape(-1, 3), "masks": np.c_[read("COLOR_0"), read("TEXCOORD_1"), read("TEXCOORD_2")[:, :1]] if "TEXCOORD_2" in a else None,
                                   "lining": read("COLOR_0")[:, 2] if "COLOR_0" in a else np.zeros(len(read("POSITION"))), "shapes": {k: g.read(t["POSITION"]).astype(float) for k, t in zip(called, q.get("targets", []), strict=False)}})
        self.clips = {}
        for h in [g, *(Glb(c) for c in clips if c.is_file())]:
            at = [bare(n.get("name", "")) for n in h.j["nodes"]]
            for a in h.j.get("animations", []):
                self.clips[a["name"]] = h, a, at      # (what was made for the player goes before the crowd's)

    def bones(self, clip: str | None, share: float) -> dict[str, np.ndarray]:
        """Each joint's own turn and place in the moment ``share`` of a clip."""
        out = {}
        if clip is None:
            return out
        h, a, at = self.clips[clip]
        for c in a["channels"]:
            s = a["samplers"][c["sampler"]]
            t, v = h.read(s["input"])[:, 0].astype(float), h.read(s["output"]).astype(float)
            out.setdefault(at[c["target"]["node"]], {})[c["target"]["path"]] = slerp_at(t, v, np.array([share * t[-1]]), c["target"]["path"] == "rotation")[0]
        return out

    def skinning(self, moves: dict) -> dict[str, np.ndarray]:
        world = {}

        def place(i: int) -> np.ndarray:
            if i not in world:
                n, m = {**self.nodes[i], **moves.get(self.names[i], {})}, np.eye(4)
                if "matrix" in n:
                    m = np.array(n["matrix"], float).reshape(4, 4).T
                else:
                    m[:3, :3] = turn_of(n.get("rotation", (0, 0, 0, 1))) * np.array(n.get("scale", (1, 1, 1)))
                    m[:3, 3] = n.get("translation", (0, 0, 0))
                world[i] = place(self.over[i]) @ m if i in self.over else m
            return world[i]
        return {self.names[j]: place(j) @ b for j, b in zip(self.joints, self.back, strict=True)}


def posed(w: Worn, part: dict, by: dict[str, np.ndarray] | None, shapes: dict[str, float]) -> np.ndarray:
    p = part["p"] + sum((part["shapes"][k] * v for k, v in shapes.items() if k in part["shapes"]), np.zeros(3))
    if by is None:
        return p
    m = np.stack([by[w.names[j]] for j in w.joints])
    return np.einsum("vk,vkab,vb->va", part["w"], m[part["ids"]], np.c_[p, np.ones(len(p))])[:, :3]


def body_of(sex: str) -> Worn:
    return Worn(READY / f"{sex}_player_01.glb", [READY / k / f"{sex}_player_01.glb" for k in ("clips", "work")])


def skin_of(b: Worn) -> tuple[list[dict], np.ndarray]:
    parts = [q for q in b.parts if q["name"] in ("human_skin", "human_body")]
    return parts, np.concatenate([q["p"] for q in parts])


def regions(b: Worn) -> np.ndarray:
    """What each point of the skin is part of."""
    parts, p = skin_of(b)
    bone = np.concatenate([np.array([b.names[j] for j in b.joints])[np.take_along_axis(q["ids"], q["w"].argmax(1)[:, None], 1)[:, 0]] for q in parts])
    n = np.concatenate([q["n"] for q in parts])
    top = p[:, 1].max()
    out = np.full(len(p), "", object)
    arm = np.array([x.endswith("Arm") and not x.endswith("ForeArm") for x in bone])
    trunk = np.array([x.startswith(("Spine", "Hips", "LeftShoulder", "RightShoulder", "Neck")) for x in bone])
    joint = abs(b.skinning({})["LeftArm"] @ np.linalg.inv(b.back[[b.names[j] for j in b.joints].index("LeftArm")]))[0, 3]
    x = np.abs(p[:, 0])
    out[arm] = "upper arm"
    out[[x.endswith("ForeArm") for x in bone]] = "forearm"
    out[(arm | trunk) & (x > joint - 0.07) & (x < joint + 0.05) & (p[:, 1] > top - 0.34)] = "shoulder"
    out[trunk & (out == "") & (n[:, 2] > 0.3) & (p[:, 1] < top - 0.34) & (p[:, 1] > top - 0.50)] = "chest"
    out[trunk & (out == "") & (n[:, 2] > 0.3) & (p[:, 1] < top - 0.53) & (p[:, 1] > top - 0.72)] = "belly"
    out[trunk & (out == "") & (n[:, 2] < -0.3) & (p[:, 1] < top - 0.34) & (p[:, 1] > top - 0.66)] = "back"
    return out


def dense(p: np.ndarray, tri: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Points all over a surface, and the corner each is nearest to."""
    grid = np.array([(a, b, 3 - a - b) for a in range(4) for b in range(4 - a)]) / 3
    return np.einsum("gk,tkc->tgc", grid, p[tri]).reshape(-1, 3), tri[:, grid.argmax(1)].reshape(-1)


def gaps(sex: str, tops=None) -> dict:
    b = body_of(sex)
    parts, _ = skin_of(b)
    what, out = regions(b), {}
    for top in tops or TOPS[sex]:
        c = Worn(READY / f"{sex}__{top}.glb")
        for clip, share in ((None, 0), ("Idle", .3), ("Walk", .1), ("Sit", .5), ("HandsUp", .5), ("WallSpread", .5)):
            by = b.skinning(b.bones(clip, share)) if clip else None
            at, near, first = [], [], 0
            for q in parts:
                v, k = dense(posed(b, q, by, {}), q["tri"])
                at.append(v)
                near.append(k + first)
                first += len(q["p"])
            tree, near = cKDTree(np.concatenate(at)), np.concatenate(near)
            for q in c.parts:
                d, i = tree.query(posed(c, q, by, {}))
                for r in ("upper arm", "forearm", "shoulder", "chest", "belly", "back"):
                    k = what[near[i]] == r
                    if k.sum() > 20:
                        out[top, clip or "as made", r] = tuple(np.round(np.percentile(d[k], (50, 90)) * 100, 1))
    return out


USUAL = {"female": {"neck": 32, "shoulders across": 42, "chest": 89, "waist": 72, "hips": 96, "upper arm": 27, "forearm": 24, "wrist": 15.5, "thigh": 56, "calf": 36, "head high": 22},
         "male": {"neck": 38, "shoulders across": 47, "chest": 98, "waist": 83, "hips": 98, "upper arm": 31, "forearm": 27, "wrist": 17, "thigh": 56, "calf": 37, "head high": 23.5}}


def girth(sex: str, shapes: dict[str, float] = {}) -> dict:  # noqa: B006
    """What a tailor would measure (cm), arms and legs as the body was made."""
    b = body_of(sex)
    parts, _ = skin_of(b)
    p, tri = [], []
    for q in parts:
        tri.append(q["tri"] + sum(len(x) for x in p))
        p.append(posed(b, q, None, shapes))
    p, tri = np.concatenate(p), np.concatenate(tri)
    bone = np.concatenate([np.array([b.names[j] for j in b.joints])[np.take_along_axis(q["ids"], q["w"].argmax(1)[:, None], 1)[:, 0]] for q in parts])
    at = {n: np.linalg.inv(m)[:3, 3] for n, m in zip([b.names[j] for j in b.joints], b.back, strict=True)}

    def round_(mid, way, keep) -> float:
        way = way / np.linalg.norm(way)
        t = tri[keep[tri].all(1)]
        h = (p - mid) @ way
        cut = []
        for i, j in ((0, 1), (1, 2), (2, 0)):
            a, c = t[:, i], t[:, j]
            k = h[a] * h[c] < 0
            s = (h[a[k]] / (h[a[k]] - h[c[k]]))[:, None]
            cut.append(p[a[k]] * (1 - s) + p[c[k]] * s)
        cut = np.concatenate(cut)
        u = np.cross(way, (0.3, 0.2, 1.0))
        u /= np.linalg.norm(u)
        q = np.c_[cut @ u, cut @ np.cross(way, u)]
        return ConvexHull(q).area * 100

    trunk = ~np.array([("Arm" in x or "Hand" in x) for x in bone])
    top = p[:, 1].max()
    limb = lambda s: np.array([x.startswith(s) for x in bone])  # noqa: E731
    along = lambda a, c, s: (at[a] + (at[c] - at[a]) * s, at[c] - at[a])  # noqa: E731
    up = np.array([0, 1.0, 0])
    level = {y: round_(np.array([0, y, 0]), up, trunk) for y in np.arange(at["LeftUpLeg"][1] - 0.06, at["LeftArm"][1] - 0.04, 0.01)}
    hips = max(v for y, v in level.items() if y < at["LeftUpLeg"][1] + 0.06)
    waist = min((v, y) for y, v in level.items() if at["LeftUpLeg"][1] + 0.08 < y < at["LeftArm"][1] - 0.2)
    arm = limb(("LeftArm", "LeftForeArm", "LeftHand", "LeftShoulder"))
    leg = limb(("LeftUpLeg", "LeftLeg", "LeftFoot", "Hips"))
    return {k: round(float(v), 1) for k, v in {
        "tall": top * 100, "neck": round_(*along("Neck", "Head", 0.6), limb(("Neck", "Head", "Spine"))), "shoulders across": np.ptp(p[(p[:, 1] > at["LeftArm"][1] - 0.06) & (np.abs(p[:, 0]) < abs(at["LeftArm"][0]) + 0.06)][:, 0]) * 100,
        "arm joints apart": abs(at["LeftArm"][0] - at["RightArm"][0]) * 100, "chest": max(v for y, v in level.items() if y > at["LeftArm"][1] - 0.2), "waist": waist[0], "hips": hips,
        "upper arm": max(round_(*along("LeftArm", "LeftForeArm", s), arm) for s in (.45, .55, .65)), "elbow": round_(*along("LeftArm", "LeftForeArm", 1.0), arm), "forearm": max(round_(*along("LeftForeArm", "LeftHand", s), arm) for s in (.15, .25, .35)), "wrist": round_(*along("LeftForeArm", "LeftHand", .93), arm),
        "thigh": round_(*along("LeftUpLeg", "LeftLeg", .25), leg), "calf": max(round_(*along("LeftLeg", "LeftFoot", s), leg) for s in (.25, .35)), "head high": (top - p[(np.abs(p[:, 0]) < 0.01) & (p[:, 1] > top - 0.26) & (p[:, 2] > at["Head"][2] + 0.05)][:, 1].min()) * 100}.items()}

DRAW = r"""
#include <math.h>
/* Nearest surface at each pixel. way: +1 only what faces the eye, 0 both. cut: what of each point is let go of (over half: not drawn). */
void draw(int w, int h, const float *p, const float *cut, int count, const int *tri, int way, float *depth, signed char *face, int *which) {
  for (int k = 0; k < count; k++) {
    const float *a = p + 3 * tri[3 * k], *b = p + 3 * tri[3 * k + 1], *c = p + 3 * tri[3 * k + 2];
    float ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - a[0], vy = c[1] - a[1], det = ux * vy - uy * vx;
    if (fabsf(det) < 1e-9f || a[2] < .05f || b[2] < .05f || c[2] < .05f) continue;
    int f = det < 0 ? 1 : -1;      /* (rows run down) */
    if (way && f != way) continue;
    float lx = fminf(a[0], fminf(b[0], c[0])), hx = fmaxf(a[0], fmaxf(b[0], c[0])), ly = fminf(a[1], fminf(b[1], c[1])), hy = fmaxf(a[1], fmaxf(b[1], c[1]));
    int x0 = fmaxf(0, ceilf(lx)), x1 = fminf(w - 1, floorf(hx)), y0 = fmaxf(0, ceilf(ly)), y1 = fminf(h - 1, floorf(hy));
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
      float u = ((x - a[0]) * vy - (y - a[1]) * vx) / det, v = ((y - a[1]) * ux - (x - a[0]) * uy) / det;
      if (u < -1e-5f || v < -1e-5f || u + v > 1.00001f) continue;
      float t = 1 - u - v, z = t * a[2] + u * b[2] + v * c[2];
      if (z >= depth[y * w + x]) continue;
      if (cut && t * cut[tri[3 * k]] + u * cut[tri[3 * k + 1]] + v * cut[tri[3 * k + 2]] > .5f) continue;
      depth[y * w + x] = z; face[y * w + x] = f; if (which) which[y * w + x] = tri[3 * k];
    }
  }
}
"""
WIDE, HIGH, FAR = 460, 620, 1e9
_drawn = None


def draw(p: np.ndarray, tri: np.ndarray, way: int, cut: np.ndarray | None = None):
    """(how far, which side, which point) of the nearest of a surface at each pixel; ``p`` as :func:`seen` has it."""
    global _drawn
    if _drawn is None:
        d = Path(tempfile.mkdtemp())
        (d / "draw.c").write_text(DRAW)
        subprocess.run(["cc", "-O3", "-ffast-math", "-shared", "-fPIC", "-o", str(d / "draw.so"), str(d / "draw.c"), "-lm"], check=True)
        _drawn = ctypes.CDLL(str(d / "draw.so")).draw
    far, face, which = np.full((HIGH, WIDE), FAR, "f4"), np.zeros((HIGH, WIDE), "i1"), np.full((HIGH, WIDE), -1, "i4")
    c = lambda a, t: np.ascontiguousarray(a, t)  # noqa: E731
    p, tri = c(p, "f4"), c(tri, "i4")
    cut = None if cut is None else c(cut, "f4")
    at = lambda a: None if a is None else a.ctypes.data_as(ctypes.c_void_p)  # noqa: E731
    _drawn(WIDE, HIGH, at(p), at(cut), len(tri), at(tri), way, at(far), at(face), at(which))
    return far, face, which


#: Where one looks from: (round, up) in degrees.
EYES = [(a, e) for e in (-55, -25, 5, 35, 65) for a in range(0, 360, 45)] + [(0, 88), (0, -88)]


def seen(p: np.ndarray, mid: np.ndarray, tall: float, eye: tuple[float, float], away: float = 2.4) -> np.ndarray:
    """Points as a camera ``away`` m from ``mid`` has them: pixel across, pixel down, metres from it."""
    a, e = np.radians(eye)
    look = -np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)])
    right = np.cross(look, (0, 1, 0))
    right /= np.linalg.norm(right)
    q = p - (mid - look * away)
    z = q @ look
    f = HIGH / tall * (away - 0.25)
    return np.c_[WIDE / 2 + q @ right * f / z, HIGH / 2 - q @ np.cross(right, look) * f / z, z]


def combinations(sex: str) -> list[tuple[str, ...]]:
    have = lambda n: (READY / f"{sex}__{n}.glb").is_file()  # noqa: E731
    bottoms = [b for b in ("Jeans", "Shorts", "Skirt") if have(b)]
    shoes = [s for s in ("HighTops", "Runners", "Boots") if have(s)]
    return [(t, b, s) for t in TOPS[sex] for b in bottoms for s in shoes] + [("SummerDress", s) for s in shoes if have("SummerDress")]


class Wardrobe:
    def __init__(self, sex: str):
        self.sex, self.body = sex, body_of(sex)
        parts, _ = skin_of(self.body)
        self.skin, first = [], 0
        for q in parts:
            self.skin.append((q, first))
            first += len(q["p"])
        self.tri = np.concatenate([q["tri"] + n for q, n in self.skin])
        self.masks = np.concatenate([q["masks"] for q in parts])
        self.at = np.concatenate([q["p"] for q in parts])
        self.pieces = {n: Worn(READY / f"{sex}__{n}.glb") for n in {x for c in combinations(sex) for x in c}}

    def cut(self, worn: tuple[str, ...]) -> np.ndarray:
        """What is let go of. (Under a skirt or a dress nothing is: the game paints it as close shorts.)"""
        of = [self.masks[:, k] for k, of in enumerate(MASKS) if k not in (4, 6) and any(w in of for w in worn)]
        return np.sum(of, 0) if ADDED else np.max(of, 0)

    def under(self, worn: tuple[str, ...], hung: bool) -> np.ndarray:
        """How far inside what is worn each point of the skin is (1: 12 cm): what hangs, or all else."""
        masks = [self.masks[:, k] for k, of in enumerate(MASKS) if set(of) & set(worn) and (of[0] in ("Skirt", "SummerDress")) == hung]
        return np.max(masks, axis=0) if masks else np.zeros(len(self.masks))

    def drawn_in(self, p: np.ndarray, worn: tuple[str, ...]) -> np.ndarray:
        """Under clothes the skin lies deeper (the game's material does it), or it came through them in patches; most under what hangs, where it is drawn as close shorts."""
        one = np.unique(np.round(self.at / 1e-4).astype(int), axis=0, return_inverse=True)[1].ravel()
        n = smooth_normals(p, self.tri, one)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        return p - n * np.maximum(DEEPER[0] * np.clip(self.under(worn, True) * 2, 0, 1), DEEPER[1] * np.clip(self.under(worn, False) * 4, 0, 1))[:, None]

    def stand(self, clip: str | None, share: float, shapes: dict[str, float]):
        by = self.body.skinning(self.body.bones(clip, share)) if clip else None
        p = np.concatenate([posed(self.body, q, by, shapes) for q, _ in self.skin])
        cloth = {}
        for n, c in self.pieces.items():
            at, tri, first = [], [], 0
            for q in c.parts:
                at.append(posed(c, q, by, shapes))
                tri.append(q["tri"] + first)
                first += len(q["p"])
            cloth[n] = np.concatenate(at), np.concatenate(tri)
        return p, cloth

    def laid(self, n: str, p: np.ndarray, tri: np.ndarray):
        """A piece drawn: how far, which side (a hood's lining, seen from behind, is its outside), which point."""
        far, face, who = draw(p, tri, 0)
        lining = np.concatenate([q["lining"] for q in self.pieces[n].parts]) > 0.5
        return far, np.where(lining[who], 1, face).astype("i1"), who


def views(w: Wardrobe, clip, share, shapes, combos=None, eyes=EYES, frame=None, through=False):
    """For every way of looking and everything worn: (eye, worn, what one sees: 0 nothing 1 cloth 2 its inside 3 skin 4 a hole 5 skin come through 7 cloth turned inside out, which point of the skin it is or was)."""
    p, cloth = w.stand(clip, share, shapes)
    lo, hi = p.min(0), p.max(0)
    mid, tall = frame or ((lo + hi) / 2, max(1.25, np.linalg.norm(hi - lo) * 1.04))
    combos = combos or combinations(w.sex)
    cuts = {c: w.cut(c) for c in combos}
    lies = {c: w.drawn_in(p, c) for c in combos}
    inside = {c: np.maximum(w.under(c, True), w.under(c, False)) > 0 for c in combos}       # (a hand that lies on a hip has not come through anything)
    normal = smooth_normals(p, w.tri, np.unique(np.round(w.at / 1e-4).astype(int), axis=0, return_inverse=True)[1].ravel())
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)
    skin_ = cKDTree(p)
    out_of = {n: normal[skin_.query(v)[1]] for n, (v, t) in cloth.items() if any(n in c for c in combos)}
    for eye in eyes:
        a, e = np.radians(eye)
        here = np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)])
        on = {n: w.laid(n, seen(v, mid, tall, eye), t) for n, (v, t) in cloth.items() if any(n in c for c in combos)}
        for c in combos:
            s = seen(lies[c], mid, tall, eye)
            whole, _, who = draw(s, w.tri, 1)
            far, face, over = np.full((HIGH, WIDE), FAR, "f4"), np.zeros((HIGH, WIDE), "i1"), np.zeros((HIGH, WIDE), bool)
            for n in c:
                k = on[n][0] < far
                far[k], face[k] = on[n][0][k], on[n][1][k]
                over[k] = (out_of[n] @ here)[on[n][2][k]] > 0.3
            kept, _, its = draw(s, w.tri, 1, cuts[c])
            out = np.where(far < FAR, np.where(face > 0, 1, 2), 0)
            out[(out == 2) & over] = 7                      # (its inside, though one looks at the side away from the body)
            skin = kept < far
            out[skin] = 3
            out[skin & (face > 0) & (far - kept < 0.012) & inside[c][its]] = 5
            gone = (whole < np.minimum(kept, far) - 1e-4) & ((out == 2) | (out == 7) | (out == 0) | (out == 3) & (kept - whole > 0.02))
            beside = gone & (out == 0)
            if beside.any():                                # (the street beside a knee that would stick out of the trousers is no hole: only inside the outline)
                worn = out > 0
                gone &= ~beside | minimum_filter(maximum_filter(worn, 17), 17)
            out[gone] = 4
            if through:                                     # (6: where the skin would come through if it were not cut)
                out[(whole < far) & (far - whole < 0.012) & (face > 0) & (out == 1)] = 6
            yield eye, c, out, who


def holes(sex: str, shapes: dict[str, float] = {}, moves=MOVES, combos=None) -> dict:  # noqa: B006
    """{what is worn: {move: pixels that are a hole, skin through cloth, an inside, cloth turned inside out}}"""
    w, out = Wardrobe(sex), {}
    for clip, share in moves:
        for _, c, im, _ in views(w, clip, share, shapes, combos):
            k = out.setdefault(c, {}).setdefault(f"{clip} {share}", np.zeros(4, int))
            k += [(im == 4).sum(), (im == 5).sum(), (im == 2).sum(), (im == 7).sum()]
    return out


#: The sliders as far as they go: (weight, muscle, curves). Thin and weak go less far than heavy and strong (KerbsidePerson.cpp does the same).
LEAN = {"Weight": 0.4, "Muscle": 0.5, "Curves": 1.0}
ENDS = [{k: v * (LEAN[k] if v < 0 else 1) for k, v in zip(LEAN, e, strict=True)} for e in ((1, 0, 0), (-1, -1, 0), (1, 1, 1), (-1, -1, -1), (0, 1, -1), (0, 0, 1))]


def reopen(sex: str, moves=MOVES, all_shapes=({}, *ENDS)) -> int:
    """low/<sex>.open.npz: every point of the skin somebody could look at through an opening though it was cut away. The next build leaves it,
    unless it came through the cloth more often than it was missed."""
    w, file = Wardrobe(sex), P / f"low/{sex}.open.npz"
    kinds = tuple(HIDES)
    old = np.load(file) if file.is_file() else {}
    found = {k: np.array(old[k], int) if k in old and len(old[k]) == len(w.masks) else np.zeros(len(w.masks), int) for k in kinds}
    columns, count = {"Tee": 0, "Long": 1, "Jeans": 2, "Shorts": 3, "Shoes": 5}, 0
    every = combinations(sex)
    few = [c for c in every if c[-1] == every[0][-1] or c[0] == every[0][0]]                 # (each top with each bottom, each bottom with each shoe)
    for n, shapes in enumerate(all_shapes):
        for m, (clip, share) in enumerate(moves):
            if n and (m + n) % 3:                                                           # (a third of the moves at each end of the sliders)
                continue
            for _, c, im, who in views(w, clip, share, shapes, few, EYES if n == 0 else EYES[n % 2::2], through=True):
                at, missed = np.unique(who[im == 4], return_counts=True)
                sore, often = np.unique(who[(im == 5) | (im == 6)], return_counts=True)
                count += int((im == 4).sum())
                for kind, k in columns.items():
                    if any(x in HIDES[kind] for x in c):
                        m = w.masks[at, k] > 0.3
                        found[kind][at[m]] += missed[m]
                        m = w.masks[sore, k] > 0.02
                        found[kind][sore[m]] -= often[m]
    np.savez_compressed(file, **found)
    return count


DYES = {"Jeans": (70, 88, 130), "Shorts": (150, 130, 100), "Skirt": (110, 60, 70), "HighTops": (200, 200, 200), "Runners": (200, 200, 200), "Boots": (90, 65, 45)}


def picture(sex: str, worn: tuple[str, ...], stands, shapes: dict[str, float] = {}, close: tuple[str, float] | None = None) -> np.ndarray:  # noqa: B006
    """The person as the count sees them, lit: cloth, its inside dark, holes red, skin come through yellow. Nothing worn: the bare body."""
    w, rows = Wardrobe(sex), []
    for clip, share, eyes in stands:
        p, cloth = w.stand(clip, share, shapes)
        lo, hi = p.min(0), p.max(0)
        mid, tall = (lo + hi) / 2, max(1.25, np.linalg.norm(hi - lo) * 1.04)
        if close:                                       # (a joint, and how many metres round it)
            by = w.body.skinning(w.body.bones(clip, share) if clip else {})[close[0]]
            at = [w.body.names[j] for j in w.body.joints].index(close[0])
            mid, tall = (by @ np.linalg.inv(w.body.back[at]))[:3, 3], close[1]
        row = []
        for eye in eyes:
            far, im = np.full((HIGH, WIDE), FAR), np.full((HIGH, WIDE, 3), 238.0)
            parts = [(w.drawn_in(p, worn), w.tri, 1, w.cut(worn) if worn else None, (222, 172, 142))] + [(*cloth[n], n, None, DYES.get(n, (212, 208, 198))) for n in worn]
            for v, tri, way, cut, dye in parts:
                one = np.unique(np.round(v / 1e-4).astype(int), axis=0, return_inverse=True)[1].ravel()
                n = smooth_normals(v, tri, one)
                n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
                d, face, who = draw(seen(v, mid, tall, eye), tri, way, cut) if way == 1 else w.laid(way, seen(v, mid, tall, eye), tri)
                k = d < far
                a = np.radians(eye[0] + 40)
                light = np.where(face[k] > 0, 1, -1) * (n[who[k]] @ (np.array([np.sin(a), 0.9, np.cos(a)]) / 1.345))
                im[k] = np.array(dye) * (np.where(face[k] > 0, 1, 0.75) * (0.45 + 0.6 * np.clip(light, 0, 1)))[:, None]
                far[k] = d[k]
            if worn:
                _, _, out, _ = next(views(w, clip, share, shapes, [worn], [eye], (mid, tall)))
                im[out == 4], im[out == 5] = (255, 0, 0), (255, 210, 0)
            row.append(im[:, 60:400])
        rows.append(np.concatenate(row, 1))
    return np.concatenate(rows).clip(0, 255).astype("u1")


if __name__ == "__main__":
    what, sexes = sys.argv[1], [s for s in sys.argv[2:] if s in TOPS] or ["female", "male"]
    for sex in sexes:
        if what == "girth":
            m = girth(sex)
            print(sex, *(f"{k} {v}" + (f" (usual {USUAL[sex][k]})" if k in USUAL[sex] else "") for k, v in m.items()), sep="\n  ")
        if what == "gaps":
            g = gaps(sex)
            for top in TOPS[sex]:
                print(sex, top)
                for r in ("upper arm", "forearm", "shoulder", "chest", "belly", "back"):
                    print(f"  {r:10s}", *(f"{k[1]} {v[0]}/{v[1]}" for k, v in g.items() if k[0] == top and k[2] == r), sep="  ")
        if what == "open":
            print(sex, "pixels that looked into something empty", reopen(sex), flush=True)
        if what == "holes":
            h = holes(sex)
            for c, by in h.items():
                t = sum(by.values())
                worst = sorted(by.items(), key=lambda k: -k[1][0])[:3]
                print(sex, "+".join(c), "holes", t[0], "skin through", t[1], "insides", t[2], "turned", t[3], " worst", *(f"{k} {v[0]}" for k, v in worst if v[0]))
            print(sex, "ALL", sum(sum(by.values()) for by in h.values()).tolist(), flush=True)
