"""player_glb.py <female|male> [piece…]: the player's body and everything they can wear, each with the sliders it follows.

Takes player_body.py's and player_wear.py's meshes and Humanoit's hair, brows and beards, and the samples of player_shapes.mjs,
and writes ready/<sex>_player_01.glb (on the city's joints, with the 33 movements) and ready/<sex>__<piece>.glb (the same joints).
A slider's shape on the skin is Humanoit's own; what is worn goes with the skin nearest to it that moves with the same joints, so
nothing comes apart at a slider's end. Where a body's joints move with a slider they are brought back to the base's:
one skeleton, so every captured move fits every player.
"""
from __future__ import annotations

import copy
import functools
import io
import json
import os
import struct
import sys
import tempfile
from pathlib import Path

import numpy as np
import player_tailor as tailor
from PIL import Image
from scipy.spatial import cKDTree
from wear_human import Glb, bare, turn_of, wear

P = Path(os.environ.get("KERBSIDE_PLAYER", "/Volumes/HP P700 1/Kerbside/playtest-0101/person"))
CROWD = Path(os.environ.get("KERBSIDE_CROWD_OUTFITS", str(Path.home() / "Projects/Applications/kerbside-ground-weather-1220/build/unreal-crowd")))
BOOK = json.loads((Path(__file__).parent / "player.json").read_text())
#: What of the skin each kind of clothes hides, in the order the skin's points say it: colour r g b a, then the second uvs and the third.
HIDES = {"Tee": ("Tee",), "Long": ("LongSleeve", "Sweater", "Hoodie", "Jacket"), "Jeans": ("Jeans",), "Shorts": ("Shorts",), "Skirt": ("Skirt",), "Shoes": ("HighTops", "Runners", "Boots"), "Dress": ("SummerDress",)}
SHAPES = [*BOOK["shapes"], "Blink", "Ease", "Build"]
#: These two are nobody's slider: they go into the points.
BAKED = ("Ease", "Build")
#: How much of a smile a face has at rest: without one Humanoit's mouth hangs at its corners, and everybody looks cross. (It goes into the points, it is no shape.)
EASE = 0.4
LEAST = 0.00015     # (m: a shape smaller than this on a piece is left out of it)


def moved(g: Glb, node: str, name: str) -> np.ndarray:
    """What one of Humanoit's own movements of the face does to a part (its file keeps only the points that move)."""
    m = next(g.j["meshes"][n["mesh"]] for n in g.j["nodes"] if n.get("name") == node)
    q = m["primitives"][0]
    at = q["targets"][m["extras"]["targetNames"].index(name)]["POSITION"]
    a = g.j["accessors"][at]
    out = g.read(at).astype(float)
    if "sparse" in a:
        s = a["sparse"]
        kind = {5121: "u1", 5123: "<u2", 5125: "<u4"}[s["indices"]["componentType"]]
        ids = np.frombuffer(g.view(s["indices"]["bufferView"]), kind, s["count"], s["indices"].get("byteOffset", 0)).astype(int)
        out[ids] = np.frombuffer(g.view(s["values"]["bufferView"]), "<f4", s["count"] * 3, s["values"].get("byteOffset", 0)).reshape(-1, 3)
    return out


def joints_of(listed: list[dict]) -> dict[str, np.ndarray]:
    out: dict[int, np.ndarray] = {}

    def world(i: int) -> np.ndarray:
        if i not in out:
            n = listed[i]
            m = np.eye(4)
            m[:3, :3], m[:3, 3] = turn_of(n["r"]) * np.array(n["s"]), n["t"]
            out[i] = (world(n["over"]) if n["over"] >= 0 else np.eye(4)) @ m
        return out[i]
    return {bare(n["name"]): world(i) for i, n in enumerate(listed) if n["joint"]}


def smooth_normals(p: np.ndarray, tri: np.ndarray, same: np.ndarray) -> np.ndarray:
    """Normals across the seams of the picture (``same``: which point each point really is)."""
    n = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
    s = np.zeros((same.max() + 1, 3))
    for c in range(3):
        np.add.at(s, same[tri[:, c]], n)
    s /= np.maximum(np.linalg.norm(s, axis=1, keepdims=True), 1e-20)
    return s[same]


class Body:
    """Humanoit's whole body, and what each slider does to each of its points."""
    def __init__(self, sex: str):
        g = Glb(P / f"raw/{sex}.glb")
        self.parts = {}
        for n in g.j["nodes"]:
            if "mesh" in n:
                q = g.j["meshes"][n["mesh"]]["primitives"][0]
                skin = g.j["skins"][n["skin"]] if "skin" in n else None
                names = [bare(g.j["nodes"][i]["name"]) for i in skin["joints"]] if skin else None
                self.parts[n["name"]] = (g.read(q["indices"])[:, 0].astype(int).reshape(-1, 3), g.read(q["attributes"]["JOINTS_0"]).astype(int) if skin else None, g.read(q["attributes"]["WEIGHTS_0"]).astype(float) if skin else None, names)
        load = lambda n, e="p": (json.loads((P / f"raw/{sex}-shapes/{n}.{e}.json").read_text()), np.fromfile(P / f"raw/{sex}-shapes/{n}.{e}.bin", "<f4").reshape(-1, 3).astype(float))  # noqa: E731
        told, base = load("Base")
        self.at, self.base = told["parts"], base
        self.joints = joints_of(told["joints"])
        tri, self.ids, self.weights, self.names = self.parts["Fitted body"]
        s, c = self.at["Fitted body"]
        self.p, self.tri = base[s:s + c], tri
        self.same = np.unique(np.round(self.p * 2e5).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
        self.n = smooth_normals(self.p, tri, self.same)
        self.moves, self.turns, self.raw = {}, {}, {}
        self.limb = np.array([self.group(n) for n in self.names])
        for name in BOOK["shapes"]:
            # (A slider is a line: of its two ends the one that was not cut short, the base being nearer the other.)
            ends = [load(name, e) for e in "pn"]
            size = [np.abs(v - base).max() for _, v in ends]
            j, v = ends[int(size[1] > size[0])]
            theirs = joints_of(j["joints"])
            d = v - base
            if max(np.abs(theirs[k] - self.joints[k]).max() for k in theirs) > 1e-4:
                back = np.stack([self.joints[k] @ np.linalg.inv(theirs[k]) for k in self.names])
                q = np.c_[v[s:s + c], np.ones(c)]
                d[s:s + c] = np.einsum("vk,vkab,vb->va", self.weights, back[self.ids][:, :, :3], q) - self.p
                head = self.joints["Head"] @ np.linalg.inv(theirs["Head"])
                for part, (a, b) in told["parts"].items():
                    if part != "Fitted body":
                        d[a:a + b] = np.c_[v[a:a + b], np.ones(b)] @ head[:3].T - base[a:a + b]
            if size[1] > size[0]:
                d = -d
            # (A face goes further than Humanoit's own slider does: at its ends two people still looked like brothers.)
            if name != "Aged" and any(k.startswith("face.") for k in BOOK["shapes"][name]):
                d = d * BOOK["reach"]
            self.raw[name] = d
            self.moves[name] = d[s:s + c]
            self.turns[name] = smooth_normals(self.p + self.moves[name], tri, self.same) - self.n
        # The lids' blink, one shape of both eyes; and how far each point goes with the jaw, and where that turns.
        f = Glb(P / f"raw/{sex}.face.glb")
        both = np.zeros_like(base)
        for part, (a, b) in self.at.items():
            both[a:a + b] = moved(f, part, "eyeBlinkLeft") + moved(f, part, "eyeBlinkRight")
        self.raw["Blink"], self.moves["Blink"] = both, both[s:s + c]
        self.turns["Blink"] = smooth_normals(self.p + self.moves["Blink"], tri, self.same) - self.n
        ease = np.zeros_like(base)
        for part, (a, b) in self.at.items():
            ease[a:a + b] = (moved(f, part, "mouthSmileLeft") + moved(f, part, "mouthSmileRight")) * EASE + (moved(f, part, "browInnerUp")) * 0.06
        self.raw["Ease"], self.moves["Ease"] = ease, ease[s:s + c]
        self.turns["Ease"] = smooth_normals(self.p + self.moves["Ease"], tri, self.same) - self.n
        slim = np.zeros_like(base)
        slim[s:s + c] = tailor.build(self, sex)
        self.raw["Build"], self.moves["Build"] = slim, slim[s:s + c]
        self.turns["Build"] = smooth_normals(self.p + self.moves["Build"], tri, self.same) - self.n
        d = moved(f, "Fitted body", "jawOpen")
        m = np.linalg.norm(d, axis=1)
        full = m.max()
        k = m > full * 0.8
        y, z = self.p[k][:, 1], self.p[k][:, 2]
        rows = np.r_[np.c_[-z, np.ones(k.sum()), np.zeros(k.sum())], np.c_[y, np.zeros(k.sum()), -np.ones(k.sum())]]
        t, tz, ty = np.linalg.lstsq(rows, np.r_[d[k][:, 1], d[k][:, 2]], rcond=None)[0]
        self.hinge = np.array([0, ty / t, tz / t])

        def share(p, d):
            m = np.linalg.norm(d, axis=1)
            w = np.clip(m / np.maximum(np.hypot(p[:, 1] - self.hinge[1], p[:, 2] - self.hinge[2]) * abs(t), 1e-4), 0, 1)
            return np.where(m < full * 0.02, 0, w)
        self.jaw = share(self.p, d)
        a, b = self.at["Teeth"]
        self.teeth, self.teeth_jaw = base[a:a + b], share(base[a:a + b], moved(f, "Teeth", "jawOpen"))
        self.tree = cKDTree(self.p)

    @staticmethod
    def group(n: str) -> int:
        """What moves together, roughly: the trunk, each arm, each leg, the head."""
        side = 1 if n.startswith("Left") else 2 if n.startswith("Right") else 0
        return 0 if not side and n != "Head" else 5 if n == "Head" else side if "Arm" in n or "Hand" in n else 0 if "Shoulder" in n else side + 2

    def built(self) -> Body:
        """The same body in its slimmer build: what clothes are fitted to."""
        b = copy.copy(self)
        b.first = self
        b.p = self.p + self.moves["Build"]
        b.n = smooth_normals(b.p, self.tri, self.same)
        b.n /= np.maximum(np.linalg.norm(b.n, axis=1, keepdims=True), 1e-12)
        b.tree = cKDTree(b.p)
        main = np.array(self.names)[np.take_along_axis(self.ids, self.weights.argmax(1)[:, None], 1)[:, 0]]
        b.hand = np.char.find(main.astype(str), "Hand") >= 0
        return b

    def nearest(self, p: np.ndarray, n: np.ndarray | None):
        """(points, shares) of the skin each of ``p`` is: itself where it is one of them, else the few round it that face its way."""
        d, i = self.tree.query(p, 12)
        w = 1 / np.maximum(d, 1e-7) ** 2
        if n is not None:
            w *= np.clip(np.einsum("vkc,vc->vk", self.n[i], n) - 0.1, 1e-6, None)
        w[:, 6:] *= np.where(d[:, :6].max(1, keepdims=True) > 0.006, 1, 1e-3)
        exact = d[:, 0] < 2e-5
        w[exact] = np.where(d[exact] < 2e-5, np.maximum(w[exact], 1e-9) * (np.einsum("vkc,vc->vk", self.n[i[exact]], n[exact]) > 0.5 if n is not None else 1) + 1e-12, 0)
        return i, w / w.sum(1, keepdims=True)

    def round(self, p: np.ndarray, ids: np.ndarray, weights: np.ndarray, names: list[str], many: int = 48):
        """(points, shares) of the skin under something worn at ``p``: those near that move with the same joints."""
        d, i = self.tree.query(p, many)
        mine = np.zeros((len(p), 6))
        limb = np.array([self.group(n) for n in names])
        for k in range(ids.shape[1]):
            np.add.at(mine, (np.arange(len(p)), limb[ids[:, k]]), weights[:, k])
        theirs = np.zeros((len(self.p), 6))
        for k in range(4):
            np.add.at(theirs, (np.arange(len(self.p)), self.limb[self.ids[:, k]]), self.weights[:, k])
        w = np.exp(-((d - d[:, :1]) / (0.006 + d[:, :1] * 0.8)) ** 2) * (np.einsum("vkg,vg->vk", theirs[i], mine) + 1e-4)
        return i, w / w.sum(1, keepdims=True)


def shapes_at(body: Body, i: np.ndarray, w: np.ndarray, turn: bool, only: set[str] | None = None) -> dict[str, tuple[np.ndarray, np.ndarray]]:
    out = {}
    for name in SHAPES:
        if only is not None and name not in only:
            continue
        d = np.einsum("vk,vkc->vc", w, body.moves[name][i])
        if np.abs(d).max() < LEAST:
            continue
        out[name] = (d, np.einsum("vk,vkc->vc", w, body.turns[name][i]) if turn else np.zeros_like(d))
    return out


#: Humanoit's shoulders are an athlete's: 34 cm between a woman's arms, where 31 is usual, and a head looked small on them. Each arm is this much further in (m).
NARROW = {"female": 0.016, "male": 0.013}
ARM = ("Arm", "ForeArm", "Hand")


class Maker:
    """A GLB with one skin and parts that have shapes."""
    def __init__(self, like: Glb, hinge: np.ndarray | None = None):
        self.j = {k: like.j[k] for k in ("asset", "scene", "scenes")} | {"nodes": [dict(n) for n in like.j["nodes"]], "meshes": [], "materials": [], "accessors": [], "bufferViews": [], "buffers": []}
        self.blob = bytearray()
        skin = like.j["skins"][0]
        order, back = list(skin["joints"]), like.read(skin["inverseBindMatrices"]).astype("<f4")
        self.names = [bare(like.j["nodes"][i]["name"]) for i in order]
        from wear_human import worlds
        world = worlds(like.j)[0]
        # (joint by joint: how far what moves with it goes in)
        self.inward = np.zeros((len(order) + 1, 3))
        for side in ("Left", "Right"):
            by = np.array([-np.sign(world[order[self.names.index(f"{side}Arm")]][0, 3]) * Maker.by, 0, 0])
            for k, n in enumerate(self.names):
                if n.startswith(side) and n[len(side):].startswith(ARM):
                    self.inward[k] = by
                    m = back[k].reshape(4, 4).T
                    m[:3, 3] -= m[:3, :3] @ by
                    back[k] = m.T.reshape(16)
                elif n == f"{side}Shoulder":
                    self.inward[k] = by * 0.45
                    up = world[order[k]][:3, :3]
            node = self.j["nodes"][order[self.names.index(f"{side}Arm")]]
            node["translation"] = (np.array(node["translation"], float) + np.linalg.inv(up) @ by).tolist()
        if hinge is not None:            # (Humanoit's bodies have no joint for the jaw: a movement of the face does it)
            head = order[self.names.index("Head")]
            at = np.linalg.inv(world[head]) @ np.r_[hinge, 1]
            self.j["nodes"].append({"name": "Jaw", "translation": at[:3].tolist()})
            self.j["nodes"][head]["children"] = [*self.j["nodes"][head].get("children", []), len(self.j["nodes"]) - 1]
            order.append(len(self.j["nodes"]) - 1)
            m = np.eye(4)
            m[:3, 3] = -hinge
            back = np.r_[back, m.T.reshape(1, 16).astype("<f4")]
            self.names.append("Jaw")
        self.j["skins"] = [{"joints": order, "inverseBindMatrices": self.put(back, "MAT4", 5126)}]
        for n in self.j["nodes"]:
            for k in ("mesh", "skin", "weights"):
                n.pop(k, None)
        self.prims, self.shapes, self.hinge = [], [], hinge

    by = 0.0        # NARROW, for the sex that is made

    def put(self, a: np.ndarray, kind: str, component: int, bounds: bool = False) -> int:
        while len(self.blob) % 4:
            self.blob.append(0)
        self.j["bufferViews"].append({"buffer": 0, "byteOffset": len(self.blob), "byteLength": a.nbytes})
        self.blob.extend(np.ascontiguousarray(a).tobytes())
        self.j["accessors"].append({"bufferView": len(self.j["bufferViews"]) - 1, "componentType": component, "count": len(a), "type": kind,
                                    **({"min": a.min(0).astype(float).tolist(), "max": a.max(0).astype(float).tolist()} if bounds else {})})
        return len(self.j["accessors"]) - 1

    def part(self, material: str, p, n, uv, tri, ids, weights, shapes, colour=None, more=(), two_sided=False):
        shapes = dict(shapes)
        for name in BAKED:
            if (baked := shapes.pop(name, None)) is not None:
                p, n = p + baked[0], n + baked[1]
        n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        order = np.argsort(-weights, axis=1)[:, :4]
        ids, weights = np.take_along_axis(ids, order, 1), np.take_along_axis(weights, order, 1)
        weights = weights / np.maximum(weights.sum(1, keepdims=True), 1e-9)
        ids = np.where(weights > 0, ids, 0)
        p = p + np.einsum("vk,vkc->vc", weights, self.inward[ids])
        a = {"POSITION": self.put(p.astype("<f4"), "VEC3", 5126, True), "NORMAL": self.put(n.astype("<f4"), "VEC3", 5126), "TEXCOORD_0": self.put(uv.astype("<f4"), "VEC2", 5126),
             "JOINTS_0": self.put(ids.astype("<u2"), "VEC4", 5123), "WEIGHTS_0": self.put(weights.astype("<f4"), "VEC4", 5126)}
        for k, extra in enumerate(more):
            a[f"TEXCOORD_{k + 1}"] = self.put(extra.astype("<f4"), "VEC2", 5126)
        if colour is not None:
            a["COLOR_0"] = self.put(colour.astype("<f4"), f"VEC{colour.shape[1]}", 5126)
        self.j["materials"].append({"name": material, "doubleSided": two_sided, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.7}})
        self.prims.append({"attributes": a, "indices": self.put(tri.reshape(-1, 1).astype("<u4"), "SCALAR", 5125), "material": len(self.j["materials"]) - 1})
        self.shapes.append((len(p), shapes))

    def save(self, path: Path) -> None:
        names = [n for n in SHAPES if any(n in s for _, s in self.shapes)]
        for prim, (count, shapes) in zip(self.prims, self.shapes, strict=True):
            prim["targets"] = []
            for n in names:
                d, t = shapes.get(n, (np.zeros((count, 3)),) * 2)
                prim["targets"].append({"POSITION": self.put(d.astype("<f4"), "VEC3", 5126, True), "NORMAL": self.put(t.astype("<f4"), "VEC3", 5126)})
            if not names:
                prim.pop("targets")
        self.j["meshes"] = [{"name": "body", "primitives": self.prims, **({"extras": {"targetNames": names}, "weights": [0] * len(names)} if names else {})}]
        self.j["nodes"].append({"name": "body", "mesh": 0, "skin": 0})
        self.j["scenes"][0]["nodes"] = [*self.j["scenes"][0]["nodes"], len(self.j["nodes"]) - 1]
        self.j["buffers"] = [{"byteLength": len(self.blob)}]
        text = json.dumps(self.j, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        self.blob.extend(b"\0" * (-len(self.blob) % 4))
        path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(text) + len(self.blob), len(text), 0x4E4F534A) + text + struct.pack("<II", len(self.blob), 0x004E4942) + bytes(self.blob))


def pieces_of(g: Glb):
    """Each part of a GLB: (node's name, material's name, its primitive, the names of its joints, its own place in the world)."""
    from wear_human import worlds
    world, _ = worlds(g.j)
    for i, n in enumerate(g.j["nodes"]):
        if "mesh" in n:
            names = [bare(g.j["nodes"][k]["name"]) for k in g.j["skins"][n["skin"]]["joints"]] if "skin" in n else None
            for q in g.j["meshes"][n["mesh"]]["primitives"]:
                yield n["name"], g.j["materials"][q["material"]]["name"] if "material" in q else "", q, names, np.eye(4) if names else world[i]


def on_order(names: list[str], order: list[str]) -> np.ndarray:
    return np.array([order.index(n) if n in order else 0 for n in names])


def covered(body: Body, p: np.ndarray, n: np.ndarray, cloth: list[tuple[np.ndarray, np.ndarray]], edge: float = 0.06) -> np.ndarray:
    """How sure each point of the skin is under this cloth, 0 to 1 (half: where the skin is let go of), well inside its hems."""
    grid = np.array([(a, b, 5 - a - b) for a in range(6) for b in range(6 - a)]) / 5
    over = cKDTree(np.concatenate([np.einsum("gk,tkc->tgc", grid, q[t]).reshape(-1, 3) for q, t in cloth]))
    hit = np.zeros(len(p), bool)
    for out in np.arange(0.0, 0.10, 0.006):
        hit |= over.query(p + n * out, distance_upper_bound=0.0085)[0] < 0.0085
    near = cKDTree(p).query_ball_point(p, 0.016)
    bare_ = np.array([not hit[i] and np.mean(~hit[k]) >= 0.5 for i, k in enumerate(near)])
    if not bare_.any():
        return np.ones(len(p))
    # (Bare is a head, an arm, what is below a hem; a few points by themselves are an armpit the cloth is folded in.)
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    at = np.flatnonzero(bare_)
    far, by = cKDTree(p[at]).query(p[at], 12)
    _, of = connected_components(coo_matrix((np.ones((far < 0.045).sum()), (np.repeat(np.arange(len(at)), 12).reshape(-1, 12)[far < 0.045], by[far < 0.045])), (len(at), len(at))), directed=False)
    many, high = np.bincount(of), np.bincount(of, p[at][:, 1]) / np.bincount(of)
    bare_[at[(many[of] < len(p) * 0.02) & (high[of] < body.p[:, 1].max() - 0.36)]] = False
    return np.clip(cKDTree(p[bare_]).query(p)[0] / (2 * edge), 0, 1)


#: What hangs round both legs: its points go with the leg below them, not with the hips, or it stays behind when one sits down.
HANGS = ("Skirt", "SummerDress")


def eased(body: Body, name: str, names: list[str], p: np.ndarray, tri: np.ndarray, ids: np.ndarray, weights: np.ndarray):
    """(joints, shares) of a garment, evened out over its cloth: a seam under the arm tore where one point went with the arm and the next with the chest."""
    from scipy.sparse import coo_matrix
    full = np.zeros((len(p), len(names)))
    for k in range(ids.shape[1]):
        np.add.at(full, (np.arange(len(p)), ids[:, k]), weights[:, k])
    full /= np.maximum(full.sum(1, keepdims=True), 1e-9)
    if name in HANGS:
        ease = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))  # noqa: E731
        leg = [names.index(f"{s}UpLeg") for s in ("Left", "Right")]
        hip, sign = body.joints["LeftUpLeg"][1, 3], np.sign(body.joints["LeftUpLeg"][0, 3])
        down, left = ease((hip + 0.05 - p[:, 1]) / 0.13) * 0.92, ease((p[:, 0] * sign + 0.09) / 0.18)
        want = np.zeros_like(full)
        want[:, names.index("Hips")], want[:, leg[0]], want[:, leg[1]] = 1 - down, down * left, down * (1 - left)
        by = ease((hip + 0.10 - p[:, 1]) / 0.06)[:, None]
        full = full * (1 - by) + want * by
    _, one = np.unique(np.round(p / 0.0004).astype(int), axis=0, return_inverse=True)
    one = one.ravel()
    n, t = one.max() + 1, one[tri]
    a, b = np.concatenate([t[:, 0], t[:, 1], t[:, 2]]), np.concatenate([t[:, 1], t[:, 2], t[:, 0]])
    near = coo_matrix((np.ones(2 * len(a)), (np.r_[a, b], np.r_[b, a])), (n, n)).tocsr()
    near.data[:] = 1
    share = np.maximum(np.asarray(near.sum(1)), 1)
    w = np.zeros((n, len(names)))
    w[one] = full
    for _ in range(14):
        w = 0.4 * w + 0.6 * (near @ w) / share
    order = np.argsort(-w, axis=1)[:, :4]
    return order[one], np.take_along_axis(w, order, 1)[one]


def even_light(file: Path) -> None:
    """What the bake found black only because another layer lies on it takes the light of what is round it. In the finer steps of picture
    quality this is all the light a place gets in the shade: where a shirt's cloth came through its rib by a hair, it was pitch black. (The first bake is kept beside it: .baked)"""
    from skin_life import soft
    first = file.with_suffix(".baked")
    if not first.is_file():
        first.write_bytes(file.read_bytes())
    im = np.asarray(Image.open(first).convert("RGBA"), np.float32) / 255
    ao = im[:, :, 0]
    good = (ao > 0.45).astype(np.float32)
    fill = np.ones_like(ao) * 0.9
    for r in (64, 24, 8):                                   # (the nearest that is known, last)
        w = soft(good, r)
        fill = np.where(w > 0.02, soft(ao * good, r) / np.maximum(w, 1e-6), fill)
    im = im.copy()
    im[:, :, 0] = np.clip(np.where(good > 0, ao, np.maximum(fill, 0.7)), 0, 1)
    Image.fromarray((im * 255 + 0.5).astype(np.uint8)).save(file)


def longer(body: Body, p: np.ndarray, by: float) -> np.ndarray:
    """A top that ended above the waistband, drawn down over it: lower along the body, as far off it as it was."""
    low = p[:, 1].min()
    down = np.clip((low + 0.28 - p[:, 1]) / 0.28, 0, 1)
    down = down * (np.abs(p[:, 0]) < 0.24)                  # (not the sleeves)
    tree = cKDTree(body.p)
    off = tree.query(p)[0]
    at = p - np.c_[np.zeros(len(p)), by * down, np.zeros(len(p))]
    far, i = tree.query(at, 8)
    near = 1 / np.maximum(far, 1e-3)
    under, out = (np.einsum("vk,vkc->vc", near / near.sum(1)[:, None], a[i]) for a in (body.p, body.n))
    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)
    want = np.maximum(off, 0.011)
    gap = np.einsum("vc,vc->v", at - under, out)
    return at + out * (np.maximum(want - gap, 0) * np.minimum(down * 4, 1))[:, None]


#: What is one piece of cloth, and may have no slits. (Trousers are sewn of a hundred pieces that lie over each other, a dress of its flounces.)
WHOLE = ("Tee", "LongSleeve", "Sweater", "Hoodie")


@functools.cache
def garment(sex: str, name: str, body: Body, order: tuple[str, ...]) -> list[dict]:
    """A piece as it is worn: Humanoit's, taken in to the body (``Body.built``), on the skin's own joints."""
    f = P / f"low/{sex}-{name}.glb"
    if not f.is_file():
        return []
    skin, g, made, cm = tailor.Skin(body), Glb(f), [], 0.01
    top, band = body.p[:, 1].max(), 1.09 if sex == "male" else 1.04
    for _, _, q, theirs, _ in pieces_of(g):
        a = q["attributes"]
        p, n = g.read(a["POSITION"]).astype(float), g.read(a["NORMAL"]).astype(float)
        ids, w0 = g.read(a["JOINTS_0"]).astype(int), g.read(a["WEIGHTS_0"]).astype(float)
        tri = g.read(q["indices"])[:, 0].astype(int).reshape(-1, 3)
        c = g.read(a["COLOR_0"]).astype(float) if "COLOR_0" in a else np.tile([1.0, 0, 0, 1], (len(p), 1))
        uv = g.read(a["TEXCOORD_0"]).astype(float)
        if name in WHOLE:
            p, of, tri = tailor.mended(p, tri)
            n, ids, w0, c, uv = (v[of] for v in (n, ids, w0, c, uv))
        vest = np.zeros(len(p), bool)
        if name == "Jacket":                # (its own cloth first, and the vest under it second)
            c = c[:, [1, 0, 2, 3]]
            vest = c[:, 1] > 0.5
        was = p
        i, w = body.first.round(p, ids, w0, theirs)
        p = p + np.einsum("vk,vkc->vc", w, body.moves["Build"][i])
        if name == "LongSleeve":
            p = longer(body, p, 0.085 if sex == "male" else 0.11)
        elif name == "Jacket":
            p = np.where(vest[:, None], longer(body, p, 0.10), p)
        elif name == "Tee":                 # (it ended at the waistband, and opened at every step)
            p = longer(body, p, 0.05 if sex == "male" else 0.025)
        limbs = tailor.shares(body, theirs, ids, w0)
        keep = np.zeros(len(p))
        if name in tailor.LIES:
            least, most = (np.full(len(p), v * cm) for v in tailor.LIES[name])
            if name == "Jacket":
                least[vest], most[vest] = (v * cm for v in tailor.LIES["Vest"])
            arms = np.clip(limbs[:, 1] + limbs[:, 2], 0, 1)
            most = np.maximum(most * (1 - 0.3 * arms), least)       # (sleeves closer than the rest, or the arm that comes out of one looked thin)
            if name == "LongSleeve":                # (room in the fold before the arm: with the arm hanging the chest came through it)
                least = least + 0.5 * cm * tailor.smooth((np.minimum(limbs[:, 0], arms) - 0.01) / 0.12)
                most = np.maximum(most, least + 0.15 * cm)
            by, layers = np.ones(len(p)), np.full(len(p), tailor.FOLDS.get(name, 1.0))
            if name in ("Hoodie", "Jacket"):        # (a hood and a collar stand as they were made)
                keep = tailor.smooth((p[:, 1] - (top - 0.34)) / 0.04) * tailor.smooth((0.15 - np.abs(p[:, 0])) / 0.04) * ~vest
                by = 1 - keep
            if name in ("Jeans", "Shorts"):         # (close at the waist, loose down the leg)
                at = tailor.smooth((band - 0.15 - p[:, 1]) / 0.16)
                least, most = (b * cm * (1 - at) + v * at for b, v in zip(tailor.BAND, (least, most), strict=True))
                by = tailor.smooth((p[:, 1] - 0.28) / 0.16)     # (and as wide as it was made where it goes over a shoe)
                layers = layers * (0.35 + 0.65 * at)            # (belt loops lie flat, and behind the band is close: bent over, it came through a sweater)
                close = (1 - at) * tailor.smooth((p[:, 1] - (band - 0.10)) / 0.04) * tailor.smooth((-0.02 - p[:, 2]) / 0.03)
                least, most = least * (1 - close) + 0.003 * close, most * (1 - close) + 0.0055 * close
            if name == "LongSleeve" or vest.any():  # (and a close top goes into the waistband)
                rim = tailor.rim([q["p"] for b in ("Jeans", "Shorts") for q in garment(sex, b, body, order)], p, band)
                into = tailor.smooth((rim + 0.008 - p[:, 1]) / 0.024) * (limbs[:, 1] + limbs[:, 2] < 0.5) * (vest if vest.any() else 1)
                least, most = (v * (1 - into) + w * cm * into for v, w in zip((least, most), tailor.INTO, strict=True))
                layers = layers * (1 - into)
            if name == "LongSleeve":                # (its sleeves lay in rings over themselves)
                one, near = tailor.welded(p, tri)
                arm = np.minimum(limbs[:, 1:3].max(1), tailor.smooth((cKDTree(body.p[body.hand]).query(p)[0] - 0.05) / 0.06))
                p = p + (tailor.evened(p, one, near, 40) - p) * tailor.evened(arm[:, None], one, near, 4)
            least, most = (v + tailor.room(p, f"{sex} {name}") * cm for v in (least, most))
            before, after, wide = tailor.IRONED.get(f"{sex} {name}", tailor.IRONED.get(name, (0, 0, 0)))
            p = tailor.ironed(p, tri, limbs, before, 12)
            p = tailor.laid(skin, p, limbs, least, most, by, layers)
            p = tailor.ironed(p, tri, limbs, after, wide)
            if name in ("Jeans", "Shorts"):
                p = tailor.flat(skin, p, tri, band)
            if name in ("Tee", "Sweater", "Hoodie", "Jacket"):
                under = [q["p"] for b in ("Jeans", "Shorts", "Skirt") for q in garment(sex, b, body, order)]
                q = tailor.over(skin, p, limbs, under, p[:, 1].min(), band + 0.04, tailor.OVER * cm, 3.0 if name == "Sweater" else 1.0, tailor.room(p, f"{sex} {name} over") * cm)
                p = np.where(vest[:, None], p, q)
            if name == "LongSleeve" or vest.any():
                bands = [[q["p"] for q in garment(sex, b, body, order)] for b in ("Jeans", "Shorts")]
                q = tailor.inside(skin, p, [q for b in bands for q in b], rim, np.max([tailor.rim(b, p, band) for b in bands], 0))
                q = q + skin.hips(q)[1] * (tailor.room(q, f"{sex} {name} tucked") * cm)[:, None]
                mine = vest if vest.any() else limbs[:, 1] + limbs[:, 2] < 0.5
                p = np.where(mine[:, None], q, p)
                # (What is deep in the trousers nobody sees, and it came through them when one bent down.)
                tri = tailor.trimmed(p, tri, rim, mine, tailor.DEEP * cm)
        elif name in HANGS:                         # (close round the hips, or every top stood off as far as its pleats)
            at = tailor.smooth((p[:, 1] - (band - 0.20)) / 0.08) * (1 if name == "Skirt" else 0)
            more = 0.4 * tailor.smooth((p[:, 1] - (band - 0.075)) / 0.02)      # (its band reaches higher in front than trousers do, and a shirt is not all the way in there)
            more = more + tailor.room(p, f"{sex} {name}")
            p = tailor.laid(skin, p, limbs, (tailor.BAND[0] + more) * cm, (tailor.BAND[1] + more) * cm, at)
        n = tailor.turned(was, p, n, tri, smooth_normals)
        if name in tailor.LIES:
            bones = tailor.as_the_skin(body, theirs, list(order), p, tri, ids, w0, keep)
        else:
            bones = on_order(theirs, list(order))[ids], w0
            if name in HANGS:
                bones = eased(body, name, list(order), p, tri, *bones)
                if name == "Skirt":                     # (its waist goes with the skin, as what is tucked in and what hangs over it does; with the hips alone it came through both)
                    at = tailor.smooth((p[:, 1] - (band - 0.10)) / 0.06)
                    bones = tailor.mixed(bones, tailor.as_the_skin(body, theirs, list(order), p, tri, ids, w0, np.zeros(len(p))), at, len(order))
        c = c.copy()
        c[:, 2] = 0
        if name in tailor.LIES:
            out = np.zeros_like(p)                  # (away from the limb each point is on)
            main = limbs.argmax(1)
            for k in np.unique(main):
                if k in skin.of:
                    out[main == k] = skin.under(p[main == k], k)[1]
            if keep.any():                          # (blue: cloth whose inside is outside)
                one, near = tailor.welded(p, tri)
                c[:, 2] = tailor.evened(tailor.lining_out(p, tri, out)[:, None], one, near, 4)[:, 0] > 0.3
            # (A sharp fold's far side, turned inside out where nothing lies over it, was a dark splinter on the back of a shirt.)
            turned_, free = tailor.facing(p, tri, out)
            wrong = (turned_ < -0.2) & free & (c[tri][:, :, 2].max(1) < 0.5)
            tri = tri.copy()
            wrong = tailor.splinters(p, tri, wrong)
            tri[wrong] = tri[wrong][:, ::-1]
            wrong = tailor.sewn_on_wrong(p, tri)
            tri[wrong] = tri[wrong][:, ::-1]
            n = tailor.outwards(n, tri[wrong], out)
        elif name in HANGS:                         # (the bow on a dress: a ribbon in loops shows both its sides, and one is as bright as the other)
            turned_, free = tailor.facing(p, tri, skin.hips(p)[1])
            c[np.unique(tri[tailor.ribbon(tri, (turned_ < -0.2) & free & (p[tri][:, :, 1].min(1) > band + 0.06))]), 2] = 1
        made.append({"p": p, "n": n, "uv": uv, "tri": tri, "bones": bones, "under": body.round(p, ids, w0, theirs), "colour": c})
    return made


TIED = ("Ponytail", "Bun", "Braid")


def flatter(body: Body, p: np.ndarray, name: str) -> np.ndarray:
    """Hair parted in the middle stood up in two lumps, like a heart from in front: each side lies lower on the top of the head."""
    if name == "Coils":
        return p
    far, i = cKDTree(body.p).query(p, 12)
    near = 1 / np.maximum(far, 1e-4)
    under, up = (np.einsum("vk,vkc->vc", near / near.sum(1)[:, None], a[i]) for a in (body.p, body.n))
    ease = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))  # noqa: E731
    by = ease((up[:, 1] - 0.45) / 0.4) * ease(np.abs(p[:, 0]) / 0.028) * (0.36 if name in ("Quiff", "Crop") else 0.5)
    d = far[:, 0]
    by = np.where(d < 0.008, 0, by * (1 - 0.008 / np.maximum(d, 0.008)))
    if name in TIED:                    # (drawn back tight: what stands off at the temples lies close, the tail is left)
        close = 1 - np.where(d < 0.008, d, 0.008 + 0.25 * (d - 0.008)) / np.maximum(d, 1e-4)
        by = np.maximum(by, close * ease((p[:, 2] + 0.05) / 0.04) * ease((p[:, 1] - (body.p[:, 1].max() - 0.2)) / 0.03))
    return p + (under - p) * by[:, None]


def combed_out(body: Body, p: np.ndarray, name: str) -> np.ndarray:
    """The studio's short haircuts lay inside the skull behind, and one saw a bald head: what is there comes out over the scalp, its locks in their order."""
    near = body.p[:, 1] > body.p[:, 1].max() - 0.20
    at, out = body.p[near], body.n[near]
    far, i = cKDTree(at).query(p, 8)
    by = 1 / np.maximum(far, 1e-4)
    by /= by.sum(1)[:, None]
    n = np.einsum("vk,vkc->vc", by, out[i])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    high = np.einsum("vc,vc->v", p - np.einsum("vk,vkc->vc", by, at[i]), n)
    low, full = 0.004, 0.014                                  # (from 3 cm under the skin to 14 mm over it: now from 4 to 14)
    want = np.where(high < full, full - (full - low) * np.clip((full - high) / (full + 0.03), 0, 1), high)
    ease = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))  # noqa: E731
    ear = body.joints["Head"][2, 3]
    behind = ease((ear - 0.01 - p[:, 2]) / 0.03) * ease((p[:, 1] - (body.p[:, 1].max() - 0.19)) / 0.02)
    behind = np.maximum(behind, ease((ear + 0.06 - p[:, 2]) / 0.03) * ease((p[:, 1] - (body.p[:, 1].max() - 0.085)) / 0.02))      # (and over the crown)
    return p + n * ((want - high) * behind)[:, None]


def round_tail(body: Body, p: np.ndarray, n: np.ndarray, tri: np.ndarray):
    """A bun, a tail or a braid is round in itself: Humanoit turns its hairs away from the head, and the sun never reached the top of a bun."""
    far = cKDTree(body.p).query(p)[0]
    off = np.nonzero((far > 0.015) & (p[:, 2] < body.joints["Head"][2, 3] - 0.06))[0]
    if len(off) < 50:
        return n, tri
    tree, n = cKDTree(p[off]), n.copy()
    mid = np.stack([p[off][k].mean(0) for k in tree.query_ball_point(p[off], 0.05)])
    out = p[off] - mid
    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)
    by = np.clip((far[off] - 0.015) / 0.015, 0, 1)[:, None] * 0.8
    n[off] = n[off] * (1 - by) + out * by
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    wrong = np.einsum("ij,ij->i", np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]), n[tri].mean(1)) < 0
    tri = tri.copy()
    tri[wrong] = tri[wrong][:, ::-1]
    return n, tri


def ribbons(g: Glb, keep: int, wide: float, steps: int):
    """Humanoit's single hairs, fewer and a little wider: points, normals, uvs (v: root to tip), triangles, colours."""
    out = [[], [], [], [], []]
    at = 0
    rng = np.random.default_rng(7)
    parts = [q for _, _, q, _, _ in pieces_of(g)]
    total = sum(len(g.read(q["attributes"]["POSITION"])) for q in parts)
    for q in parts:
        a = q["attributes"]
        p, c = g.read(a["POSITION"]).astype(float), g.read(a["COLOR_0"]).astype(float)
        tri = g.read(q["indices"])[:, 0].astype(int).reshape(-1, 3)
        # (Each hair is a run of points joined to each other and to nothing else.)
        ends = np.zeros(len(p) + 1, int)
        np.maximum.at(ends, tri.min(1), tri.max(1))
        reach = np.maximum.accumulate(ends[:-1])
        cuts = np.nonzero(reach[:-1] < np.arange(1, len(p)))[0] + 1
        runs = np.split(np.arange(len(p)), cuts)
        runs = [r for r in runs if len(r) >= 4]
        pick = rng.permutation(len(runs))[:max(1, round(keep * len(p) / total))]
        for k in sorted(pick):
            r = runs[k]
            m = len(r) // 2
            left, right = p[r[0:2 * m:2]], p[r[1:2 * m:2]]
            mid, half = (left + right) / 2, (right - left) / 2
            s = np.linspace(0, m - 1, steps + 1)
            lo = np.minimum(s.astype(int), m - 2)
            f = (s - lo)[:, None]
            mid = mid[lo] * (1 - f) + mid[lo + 1] * f
            side = half[lo] * (1 - f) + half[lo + 1] * f
            way = np.linalg.norm(side, axis=1, keepdims=True)
            side = side / np.maximum(way, 1e-9) * np.maximum(way * wide, 0.00003)
            along = np.gradient(mid, axis=0)
            nrm = np.cross(side, along)
            nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
            pts = np.stack([mid - side, mid + side], 1).reshape(-1, 3)
            out[0].append(pts)
            out[1].append(np.repeat(nrm, 2, 0))
            out[2].append(np.stack([np.tile([0.0, 1.0], steps + 1), np.repeat(np.linspace(0, 1, steps + 1), 2)], 1))
            n = np.arange(steps) * 2 + at
            out[3].append(np.stack([n, n + 1, n + 3, n, n + 3, n + 2], 1).reshape(-1, 3))
            out[4].append(np.repeat(c[r[:1], :3], len(pts), 0))
            at += len(pts)
    return [np.concatenate(v) for v in out]


def jawed(names: list[str], ids: np.ndarray, w: np.ndarray, share: np.ndarray):
    """What moves with the jaw, taken from the head's own share."""
    head = np.where(ids == names.index("Head"), w, 0)
    return np.c_[ids, np.full(len(ids), names.index("Jaw"))], np.c_[w - head * share[:, None], head.sum(1) * share]


def fixed_to_head(names: list[str], count: int):
    ids, w = np.zeros((count, 4), int), np.zeros((count, 4))
    ids[:, 0], w[:, 0] = names.index("Head"), 1
    return ids, w


#: Where the hair ends, from the side: how far forward (m) and how high, on the man's head: nape, behind and over the ear, temple, brow.
HAIRLINE = ((-0.20, 1.612), (-0.055, 1.618), (-0.030, 1.650), (-0.016, 1.698), (0.000, 1.712), (0.026, 1.708), (0.040, 1.690), (0.052, 1.712), (0.072, 1.742), (0.092, 1.756), (0.118, 1.766), (0.20, 1.768))


def scalp(sex: str, p: np.ndarray, uv: np.ndarray, tri: np.ndarray, size: int) -> np.ndarray:
    """All of the scalp, as the head's picture has it. (Humanoit roots every hair along the parting and the crown, which says nothing of the rest.)"""
    from skin_life import soft
    of = {k: np.array(json.loads((P / f"raw/{k}.hair_at.json").read_text())["matrix"]).reshape(4, 4).T for k in (sex, "male")}
    q = np.c_[p, np.ones(len(p))] @ (of["male"] @ np.linalg.inv(of[sex])).T
    line = np.array(HAIRLINE)
    over = q[:, 1] - np.interp(q[:, 2], *line.T)                # (m above the line)
    im, drawn, rng = np.zeros((size, size), np.float32), np.zeros((size, size), np.float32), np.random.default_rng(7)
    for t in tri[(over[tri] > -0.03).any(1)]:
        a, h = uv[t] * (size - 1), over[t]
        lo, hi = np.floor(a.min(0)).astype(int), np.ceil(a.max(0)).astype(int) + 1
        x, y = np.meshgrid(np.arange(max(lo[0], 0), min(hi[0], size - 1) + 1), np.arange(max(lo[1], 0), min(hi[1], size - 1) + 1))
        e1, e2 = a[1] - a[0], a[2] - a[0]
        det = e1[0] * e2[1] - e1[1] * e2[0]
        if abs(det) < 1e-9:
            continue
        u, v = ((x - a[0, 0]) * e2[1] - (y - a[0, 1]) * e2[0]) / det, ((y - a[0, 1]) * e1[0] - (x - a[0, 0]) * e1[1]) / det
        on = (u > -0.02) & (v > -0.02) & (u + v < 1.02)
        drawn[y[on], x[on]] = 1
        im[y[on], x[on]] = np.maximum(im[y[on], x[on]], np.clip((h[0] + u[on] * (h[1] - h[0]) + v[on] * (h[2] - h[0]) + 0.003) / 0.012 + rng.uniform(-0.25, 0.25, on.sum()), 0, 1))
    # (Only what is drawn counts: at the edge of a piece of the picture the nothing beside it made a pale ring.)
    return np.where(soft(drawn, 3) > 0.02, soft(im, 3) / np.maximum(soft(drawn, 3), 0.02), 0)


def growth(sex: str, body: Body, skins: dict) -> None:
    """low/<sex>.growth.png: where hair grows, as the head's picture has it: red the scalp, green a whole beard, blue chin and lip, alpha the lip."""
    p, _n, uv, tri = skins["human_skin"]
    tree, size = cKDTree(p), 1024
    out = np.zeros((size, size, 4), np.float32)

    def splat(roots: np.ndarray, channel: int, r: int, full: float):
        d, i = tree.query(roots, 3)
        w = 1 / np.maximum(d, 1e-5)
        near = np.ptp(uv[i], axis=1).max(1) < 0.05
        at = np.where(near[:, None], np.einsum("vk,vkc->vc", w / w.sum(1, keepdims=True), uv[i]), uv[i[:, 0]])
        im = np.zeros((size, size), np.float32)
        x, y = np.clip((at * (size - 1)).round().astype(int), 0, size - 1).T
        np.add.at(im, (y, x), 1)
        from skin_life import soft
        im = soft(im, r)
        out[:, :, channel] = np.maximum(out[:, :, channel], np.clip(im / (np.percentile(im[im > im.max() * 0.02], 50) * full), 0, 1))
    out[:, :, 0] = scalp(sex, p, uv, tri, size)
    if sex == "male":
        for name, channel in (("BeardShort", 1), ("Goatee", 2), ("Moustache", 3)):
            f = P / f"raw/{sex}-{name}.glb"
            if f.is_file():
                g = Glb(f)
                starts = []
                for _, _, q, _, _ in pieces_of(g):
                    v = g.read(q["attributes"]["POSITION"]).astype(float)
                    t = g.read(q["indices"])[:, 0].astype(int).reshape(-1, 3)
                    np.ones(len(v), bool)
                    ends = np.zeros(len(v) + 1, int)
                    np.maximum.at(ends, t.min(1), t.max(1))
                    reach = np.maximum.accumulate(ends[:-1])
                    starts.append(v[np.r_[0, np.nonzero(reach[:-1] < np.arange(1, len(v)))[0] + 1]])
                splat(np.concatenate(starts), channel, 4, 0.8)
    Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(P / f"low/{sex}.growth.png")


def hair_place(sex: str, p: np.ndarray, from_head: bool = False) -> np.ndarray:
    """Hair as its studio has it (``from_head``: as it was exported, from the middle of the skull) to where the base's head is."""
    told = json.loads((P / f"raw/{sex}.hair_at.json").read_text())
    m = np.array(told["matrix"]).reshape(4, 4).T
    return np.c_[p + (np.array(told["origin"]) if from_head else 0), np.ones(len(p))] @ m[:3].T


def main(sex: str, want: list[str]) -> None:
    body = Body(sex)
    Maker.by = NARROW[sex]
    slim = body.built()
    low = Glb(P / f"low/{sex}.glb")
    (P / "ready").mkdir(exist_ok=True)
    outfit = CROWD / f"{sex}_01.glb"
    skins = {}
    names = Maker(low, body.hinge).names
    told = {}
    for _, mat, q, theirs, _ in pieces_of(low):
        a = q["attributes"]
        p = low.read(a["POSITION"]).astype(float)
        tri = low.read(q["indices"])[:, 0].astype(int).reshape(-1, 3)
        skins[mat] = (p, low.read(a["NORMAL"]).astype(float), low.read(a["TEXCOORD_0"]).astype(float), tri)
        skins[mat + " bones"] = (on_order(theirs, names)[low.read(a["JOINTS_0"]).astype(int)], low.read(a["WEIGHTS_0"]).astype(float))
    if not want or "body" in want:
        m = Maker(low, body.hinge)
        hide = {}
        for kind, pieces in HIDES.items():
            for piece in pieces:
                cloth = [(q["p"], q["tri"]) for q in garment(sex, piece, slim, tuple(names))]
                if not cloth:
                    continue
                for mat in ("human_skin", "human_body"):
                    p, n, _, _ = skins[mat]
                    i, w = body.nearest(p, n)
                    c = covered(slim, p + np.einsum("vk,vkc->vc", w, body.moves["Build"][i]), np.einsum("vk,vkc->vc", w, slim.n[i]), cloth)
                    # (Shared by several: only what every one of them covers.)
                    hide[mat, kind] = np.minimum(hide.get((mat, kind), 1), c)
        # (And wherever a camera still saw into something empty, player_fit.py open wrote it down: there the skin stays,
        # but as deep under the cloth as elsewhere: a quarter is uncut and all the way in, DEEPER_HLSL.)
        seen = P / f"low/{sex}.open.npz"
        if seen.is_file():
            at, of = np.concatenate([skins[k][0] for k in ("human_skin", "human_body")]), np.load(seen)
            for kind in HIDES:
                if kind in of and (of[kind] > 0).any() and len(of[kind]) == len(at):
                    tree = cKDTree(at[of[kind] > 0])
                    for mat in ("human_skin", "human_body"):
                        if (mat, kind) in hide:
                            hide[mat, kind] = np.minimum(hide[mat, kind], np.clip(tree.query(skins[mat][0])[0] / 0.05, 0.25, 1))
        for mat in ("human_skin", "human_body"):
            p, n, uv, tri = skins[mat]
            i, w = body.nearest(p, n)
            nn = np.einsum("vk,vkc->vc", w, body.n[i])
            nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
            told[mat] = {"furthest from Humanoit's own points mm": round(float(body.tree.query(p)[0].max() * 1000), 2)}
            h = [hide.get((mat, k), np.zeros(len(p))) for k in HIDES]
            m.part(mat, p, nn, uv, tri, *jawed(names, *skins[mat + " bones"], np.einsum("vk,vk->v", w, body.jaw[i])), shapes_at(body, i, w, True), np.stack(h[:4], 1), (np.stack(h[4:6], 1), np.stack([h[6], h[6]], 1)))
        for mat, parts in (("human_teeth", ("Teeth",)), ("human_eyes", ("Left eye", "Right eye"))):
            p, n, uv, tri = skins[mat]
            shapes = {}
            own = np.concatenate([np.arange(body.at[k][0], sum(body.at[k])) for k in parts])
            i = own[cKDTree(body.base[own]).query(p)[1]]
            for name in SHAPES:
                d = body.raw[name][i]
                if np.abs(d).max() > LEAST:
                    shapes[name] = (d, np.zeros_like(d))
            bones = skins[mat + " bones"]
            if mat == "human_teeth":
                bones = jawed(names, *bones, body.teeth_jaw[cKDTree(body.teeth).query(p)[1]])
            m.part(mat, p, n, uv, tri, *bones, shapes)
        # Lashes: every second of Humanoit's own, as blades.
        g = Glb(P / f"raw/{sex}.glb")
        for name, _, q, theirs, _ in pieces_of(g):
            if "lash" not in name.lower():
                continue
            p = g.read(q["attributes"]["POSITION"]).astype(float)
            s, c = body.at[name]
            tri = g.read(q["indices"])[:, 0].astype(int).reshape(-1, 3)
            use, tri = np.unique(tri, return_inverse=True)
            tri = tri.reshape(-1, 3)
            bones = (on_order(theirs, names)[g.read(q["attributes"]["JOINTS_0"]).astype(int)][use], g.read(q["attributes"]["WEIGHTS_0"]).astype(float)[use])
            m.part("human_lash", p[use], g.read(q["attributes"]["NORMAL"]).astype(float)[use], np.zeros((len(use), 2)), tri, *bones, {k: (body.raw[k][s:s + c][use], np.zeros((len(use), 3))) for k in SHAPES if np.abs(body.raw[k][s:s + c]).max() > LEAST}, two_sided=True)
        t = Path(tempfile.gettempdir()) / f"{sex}_player.glb"
        m.save(t)
        told["body"] = wear(outfit, t, P / f"ready/{sex}_player_01.glb")
        told["body"].pop("moved_cm")
        print(sex, json.dumps(told), flush=True)
    face = {n for n, s in BOOK["shapes"].items() if any(k.startswith("face.") for k in s)}
    for name, rule in {**BOOK["clothes"], **BOOK["brows"], **BOOK["beards"], **BOOK["hair"]}.items():
        if (want and name not in want) or rule.get("only", sex) != sex:
            continue
        made = []
        if "wears" in rule:
            worn = garment(sex, name, slim, tuple(names))
            if not worn:
                continue
            m = Maker(low, body.hinge)
            even_light(P / f"low/{sex}-{name}.life.png")
            for q in worn:
                m.part("human_piece", q["p"], q["n"], q["uv"], q["tri"], *q["bones"], shapes_at(body, *q["under"], False, set(SHAPES) - {"Build"}), q["colour"], two_sided=True)
                if name in HIDES["Shoes"]:
                    print(sex, name, "sole cm", round(float(slim.p[:, 1].min() - q["p"][:, 1].min()) * 100, 2), flush=True)
            made.append((m, name))
        elif "beard" in rule:
            f = P / f"raw/{sex}-{name}.glb"
            if not f.is_file():
                continue
            brow = name.startswith("Brows")
            for tail, keep, wide, steps in (("", 1100 if brow else 4200, 1.15 if brow else 1.5, 2 if brow else 3),):
                p, n, uv, tri, c = ribbons(Glb(f), keep, wide, steps)
                m = Maker(low, body.hinge)
                i, w = body.nearest(p[(np.arange(len(p)) // (2 * steps + 2)) * (2 * steps + 2)], None)      # (the whole hair goes with its root)
                g = Glb(P / f"raw/{sex}.glb")
                ids, w0 = body.ids[i[:, 0]], body.weights[i[:, 0]]
                m.part("human_fuzz", p, n, uv, tri, *jawed(names, on_order(body.names, names)[ids], w0, np.einsum("vk,vk->v", w, body.jaw[i])), shapes_at(body, i, w, False), np.c_[c / max(c.mean(), 1e-6) * 0.5, np.ones(len(c))], two_sided=True)
                made.append((m, name + tail))
        else:
            for tail in ("",):
                f = P / f"raw/{sex}-{name}{tail}.glb"
                if not f.is_file():
                    continue
                g = Glb(f)
                m = Maker(low, body.hinge)
                for _k, (_, mat, q, _, world) in enumerate(pieces_of(g)):
                    a = q["attributes"]
                    p = np.c_[g.read(a["POSITION"]).astype(float), np.ones(len(g.read(a["POSITION"])))] @ world[:3].T
                    p = combed_out(body, flatter(body, hair_place(sex, p, True), name), name)
                    n = g.read(a["NORMAL"]).astype(float) @ world[:3, :3].T
                    tri = g.read(q["indices"])[:, 0].astype(int).reshape(-1, 3)
                    if name in TIED:
                        n, tri = round_tail(body, p, n, tri)
                    c = g.read(a["COLOR_0"]).astype(float)
                    c = np.c_[c[:, :3] / max(c[:, :3].mean(), 1e-6) * 0.5, np.ones(len(c))]
                    roots = np.clip(p[:, 1], body.joints["Head"][1, 3] + 0.02, None)          # (a long end goes with the head it hangs from, not the chest)
                    i, w = body.round(np.c_[p[:, 0], roots, p[:, 2]], *fixed_to_head(names, len(p)), names, 24)
                    m.part(f"human_hair{'_strands' if 'strand' in mat.lower() else ''}", p, n, g.read(a["TEXCOORD_0"]).astype(float), tri, *fixed_to_head(names, len(p)), shapes_at(body, i, w, False, face), c, two_sided=True)
                made.append((m, name + tail))
                if not tail:
                    for im in g.j.get("images", []):
                        if im.get("name") == "Fitted fibers":
                            Image.open(io.BytesIO(g.view(im["bufferView"]))).convert("RGBA").resize((2048, 2048), Image.LANCZOS).save(P / f"low/{sex}-{name}.hair.png")
        for m, called in made:
            t = Path(tempfile.gettempdir()) / f"{sex}_{called}.glb"
            m.save(t)
            r = wear(outfit, t, P / f"ready/{sex}__{called.replace('-', '_')}.glb", "easy", 2)
            print(sex, called, r["triangles"], "triangles", round(r["bytes"] / 1048576, 1), "MB", flush=True)
    if not want or "growth" in want:
        growth(sex, body, skins)
    (P / "player.json").write_text((Path(__file__).parent / "player.json").read_text())


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
