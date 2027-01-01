"""Whether a blow touches: every pair of moves.bin on the game's own people, small, tall and heavy, with their clothes on.

    touch.py --girth <people>                     how thick each of them is where they are struck: tools/moves/girth.json
    touch.py <moves.bin> <people> --cuffs          an officer behind somebody: nothing but the hands touches
    touch.py <moves.bin> <people> [--all] [--old]  the gap from what strikes to the skin or the cloth as it lands, and how deep it goes

``people``: the folder of the people's own files (build/unreal-humans: one .glb an outfit). What Unreal does is done here
in the same steps (KerbsideMoves.cpp: Fit, Touches, Reach), and then measured on the drawn body, not on the rule's own
idea of it. ``--old``: as it was before 30 December 2026 (the captured pose for a body that is still standing, no
thickness, one size of arm): the fist stopped a hand's breadth or two before the face.
"""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation as Rot

sys.path.insert(0, str(Path(__file__).parent))
import canon as C  # noqa: E402
from build import turn_y  # noqa: E402

I, J, PARENT = C.I, C.J, C.mocap.PARENT
GIRTH = Path(__file__).with_name("girth.json")
#: Where a body is struck: the joint, from it (its own turn: left, up, ahead) to inside the body, and the way out (KerbsideMoves.cpp SpotFor).
SPOT = {"head": ("Head", (0, .05, 0), (0, 0, 1)), "chin": ("Head", (0, -.015, 0), (0, 0, 1)), "sideL": ("Head", (0, .03, .05), (1, 0, 0)), "sideR": ("Head", (0, .03, .05), (-1, 0, 0)),
        "nape": ("Head", (0, .04, 0), (0, 0, -1)), "chest": ("Spine2", (0, .03, 0), (0, 0, 1)), "breast": ("Spine2", (.1, .03, 0), (0, 0, 1)), "belly": ("Spine1", (0, -.03, 0), (0, 0, 1)),
        "ribsL": ("Spine1", (0, .02, .02), (1, 0, 0)), "ribsR": ("Spine1", (0, .02, .02), (-1, 0, 0)), "back": ("Spine2", (0, .02, 0), (0, 0, -1)), "blade": ("Spine2", (.1, .02, 0), (0, 0, -1))}
ORDER = [*SPOT, "fore"]
OLD = {"head": .115, "chin": .095, "sideL": .075, "sideR": .075, "nape": .09, "chest": .135, "breast": .135, "belly": .125, "ribsL": .135, "ribsR": .135, "back": .125, "blade": .125, "fore": .045}
TIP = {"LeftHand": (.088, 0, 0), "RightHand": (-.088, 0, 0), "LeftFoot": (0, -.045, .13), "RightFoot": (0, -.045, .13)}
TRUNK = {I[n] for n in ("Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftShoulder", "RightShoulder")}
AIM = {"LeftUpLeg": ("LeftLeg", (0, -1, 0)), "LeftLeg": ("LeftFoot", (0, -1, 0)), "RightUpLeg": ("RightLeg", (0, -1, 0)), "RightLeg": ("RightFoot", (0, -1, 0)),
       "LeftArm": ("LeftForeArm", (1, 0, 0)), "LeftForeArm": ("LeftHand", (1, 0, 0)), "RightArm": ("RightForeArm", (-1, 0, 0)), "RightForeArm": ("RightHand", (-1, 0, 0))}
KIND = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


#: A blow that is slipped stops so far short of the face that was there (m).
SHORT = .08
#: What is further off than this for the arm at its longest is not thrown: another is chosen (m).
MOST_MISS = .04
#: Further to the side of where it landed than this, it goes past the body, not into it (m).
BESIDE = .16
#: How much higher or lower than it was captured a blow may have to go (m).
MOST_LIFT = .30


def between(a, b):
    a, b = np.asarray(a, float) / np.linalg.norm(a), np.asarray(b, float) / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    if c < -.999999:
        return Rot.from_rotvec(np.pi * np.array([0, 0, 1.0])).as_matrix()
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def smooth(a, b, x):
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


class Glb:
    def __init__(self, path):
        b = Path(path).read_bytes()
        n = struct.unpack("<I", b[12:16])[0]
        self.g, self.blob = json.loads(b[20:20 + n]), b[28 + n:]

    def get(self, i):
        a = self.g["accessors"][i]
        v = self.g["bufferViews"][a["bufferView"]]
        t, w = np.dtype(KIND[a["componentType"]]), WIDE[a["type"]]
        at, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride") or t.itemsize * w
        raw = np.frombuffer(self.blob, "u1", count=step * (a["count"] - 1) + t.itemsize * w, offset=at)
        out = np.lib.stride_tricks.as_strided(raw, (a["count"], t.itemsize * w), (step, 1)).copy().view(t).reshape(a["count"], w)
        return out.astype(float) / (np.iinfo(t).max if a.get("normalized") else 1)


class Person:
    """One of the city's people as KerbsideWear has them (FKerbsideWear::Make), with their skin and clothes."""

    def __init__(self, path: Path, clips: Path | None = None):
        f = Glb(path)
        g = f.g
        self.name = Path(path).stem
        nodes = g["nodes"]
        up = {c: i for i, x in enumerate(nodes) for c in x.get("children", [])}

        def world(move=None):
            done = {}

            def of(i):
                if i in done:
                    return done[i]
                x = nodes[i]
                t, q = x.get("translation", [0, 0, 0]), x.get("rotation", [0, 0, 0, 1])
                if move and x.get("name") in move:
                    t, q = move[x["name"]].get("translation", t), move[x["name"]].get("rotation", q)
                R, P = Rot.from_quat(q).as_matrix(), np.array(t, float)
                if i in up:
                    A, B = of(up[i])
                    R, P = A @ R, B + A @ P
                done[i] = (R, P)
                return done[i]
            return {x.get("name", "").removeprefix("mixamorig:"): of(i) for i, x in enumerate(nodes)}

        skin = g["skins"][0]
        inv = f.get(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        names = [nodes[j]["name"].removeprefix("mixamorig:") for j in skin["joints"]]
        bind = {n: np.linalg.inv(m) for n, m in zip(names, inv)}
        Q0 = {n: m[:3, :3] / np.cbrt(np.linalg.det(m[:3, :3])) for n, m in bind.items()}
        P0 = {n: m[:3, 3] for n, m in bind.items()}
        across = P0["LeftUpLeg"] - P0["RightUpLeg"]
        self.face = np.arctan2(-across[2], across[0])
        F = turn_y(-self.face)
        Q0, P0 = {n: F @ q for n, q in Q0.items()}, {n: F @ p for n, p in P0.items()}
        long = list(J)
        D, P = [np.eye(3)] * 22, np.zeros((22, 3))
        for j, n in enumerate(long):
            p = PARENT[j]
            D[j] = D[p] if p >= 0 else np.eye(3)
            P[j] = P[p] + D[p] @ (P0[n] - P0[long[p]]) if p >= 0 else P0[n]
            if n in AIM:
                D[j] = between(D[j] @ (P0[AIM[n][0]] - P0[n]), AIM[n][1]) @ D[j]
            elif n in ("LeftHand", "RightHand"):
                D[j] = between(D[j] @ (P0[n + "Middle1"] - P0[n]), (1 if n[0] == "L" else -1, 0, 0)) @ D[j]
                row = D[j] @ (P0[n + "Index1"] - P0[n + "Pinky1"])
                D[j] = Rot.from_rotvec([np.arctan2(row[1], row[2]), 0, 0]).as_matrix() @ D[j]
            elif n in ("LeftFoot", "RightFoot"):
                toe = P0[n[:-4] + "ToeBase"] - P0[n]
                D[j] = turn_y(-np.arctan2(toe[0], toe[2]))
        self.D, self.P0 = np.stack(D), np.stack([P0[n] for n in long])
        self.off = np.stack([P[j] - P[PARENT[j]] if PARENT[j] >= 0 else np.zeros(3) for j in range(22)])
        self.ankle = self.P0[I["LeftFoot"]][1]
        self.leg = np.linalg.norm(self.off[I["LeftLeg"]]) + np.linalg.norm(self.off[I["LeftFoot"]])
        self.tall = self.P0[I["Head"]][1] + .215
        self.tpose = P
        # What is drawn: each point by the joints that carry it (a finger by its hand).
        def under(n):
            for j, m in enumerate(long):
                if n == m:
                    return j
            return I["LeftHand"] if n.startswith("LeftHand") else I["RightHand"] if n.startswith("RightHand") else I["Head"]
        to = np.array([under(n) for n in names])
        V, W, H, T = [], [], [], []
        for m in g["meshes"]:
            for q in m["primitives"]:
                a = q["attributes"]
                v, js, ws = f.get(a["POSITION"]), f.get(a["JOINTS_0"]).astype(int), f.get(a["WEIGHTS_0"])
                w = np.zeros((len(v), 22))
                np.add.at(w, (np.arange(len(v))[:, None], to[js]), ws)
                T.append(f.get(q["indices"]).astype(int).reshape(-1, 3) + sum(len(x) for x in V))
                V.append(v)
                W.append(w / w.sum(1, keepdims=True))
                H.append(np.full(len(v), "hair" in g["materials"][q["material"]]["name"]))
        self.V, self.W, self.hair, self.T = np.concatenate(V) @ F.T, np.concatenate(W), np.concatenate(H), np.concatenate(T)
        self.solid = self.T[~self.hair[self.T].any(1)]
        # How they stand: their own idle, half a second in.
        c = Glb(clips) if clips else f
        move = {}
        for a in c.g.get("animations", []):
            if a["name"] == "Idle":
                for ch in a["channels"]:
                    s = a["samplers"][ch["sampler"]]
                    t, v = c.get(s["input"])[:, 0], c.get(s["output"])
                    move.setdefault(c.g["nodes"][ch["target"]["node"]]["name"], {})[ch["target"]["path"]] = v[np.searchsorted(t, min(.5, t[-1]))]
        assert move, f"{path}: no idle"
        w = world(move)
        self.stand = np.stack([F @ w[n][1] for n in long]), np.stack([F @ w[n][0] @ Q0[n].T @ D[j].T for j, n in enumerate(long)])
        self.girth = OLD

    def places(self, hips, R):
        P = np.zeros((22, 3))
        P[0] = np.array([hips[0], hips[1] - C.mocap.ANKLE_H / .86, hips[2]]) * self.leg + [0, self.ankle, 0]
        for j in range(1, 22):
            P[j] = P[PARENT[j]] + R[PARENT[j]] @ self.off[j]
        return P

    def drawn(self, P, R):
        """Every point of the skin and the clothes for a pose."""
        out = np.zeros_like(self.V)
        for j in range(22):
            on = self.W[:, j] > .001
            out[on] += self.W[on, j:j + 1] * ((self.V[on] - self.P0[j]) @ (R[j] @ self.D[j]).T + P[j])
        return out

    def measure(self):
        """From the middle out to the skin or the cloth, at each of the places (m)."""
        # (Points all over each of its triangles: a coat has corners a hand's breadth apart.)
        k = np.array([(i, j, 6 - i - j) for i in range(7) for j in range(7 - i)]) / 6.0
        main, skin = self.W.argmax(1), self.V[self.T]
        ok = (np.isin(main, list(TRUNK)) & ~self.hair)[self.T].all(1)
        V = np.einsum("kc,tcx->tkx", k, skin[ok]).reshape(-1, 3)
        out = {}
        for z, (joint, at, way) in SPOT.items():
            j = I[joint]
            v = (V - self.P0[j]) @ self.D[j].T
            far = []
            for s in ((1, -1) if at[0] else (1,)):
                rel = v - np.array(at) * [s, 1, 1]
                along = rel @ np.array(way, float)
                near = np.linalg.norm(rel - along[:, None] * way, axis=1)
                got = along[(near < .025) & (along > .03) & (along < .4)]
                far.append(np.max(got) if len(got) else OLD[z])
            out[z] = round(float(np.mean(far)), 3)
        # The forearm, halfway down: how thick it is with its sleeve.
        r = []
        for n in ("LeftForeArm", "RightForeArm"):
            j = I[n]
            at = np.einsum("kc,tcx->tkx", k, skin[(main == j)[self.T].all(1)]).reshape(-1, 3)
            v = (at - self.P0[j]) @ self.D[j].T
            L = np.linalg.norm(self.off[j + 1])
            v = v[(np.abs(v[:, 0]) > .42 * L) & (np.abs(v[:, 0]) < .68 * L)]
            r.append(np.median(np.hypot(v[:, 1], v[:, 2])) if len(v) else .045)
        out["fore"] = round(float(np.mean(r)), 3)
        return out

    def under(self, book):
        """From the hips' middle down to what they sit on (m): what half of the seat of their trousers, or the coat under them, comes to."""
        P, R, _ = book.at(self, "SeatChairSits", 0.0)
        k = np.array([(i, j, 6 - i - j) for i in range(7) for j in range(7 - i)]) / 6.0
        f = self.drawn(P, R)[self.solid] - P[0]
        f = f[(np.abs(f[:, :, 0]).min(1) < .2) & (np.abs(f[:, :, 2]).min(1) < .25)]
        q = np.einsum("kc,tcx->tkx", k, f).reshape(-1, 3)
        low = [-q[(abs(q[:, 0] - x) < .02) & (abs(q[:, 2] - z) < .02), 1].min(initial=0) for x in np.arange(-.12, .13, .04) for z in np.arange(-.10, .11, .04)]
        return round(float(np.median([v for v in low if v > .05])), 3)


class Book:
    def __init__(self, path):
        b = Path(path).read_bytes()
        _, n, frames = struct.unpack("<III", b[4:16])
        self.head = json.loads(b[16:16 + n])
        a = np.frombuffer(b[16 + n:], "<u1").reshape(frames, 204)
        f = a[:, :28].copy().view("<f4").astype(float)
        self.hips, self.root = f[:, :3], f[:, 3:]
        self.R = Rot.from_quat((a[:, 28:].copy().view("<i2").reshape(-1, 4) / 32767.0)).as_matrix().reshape(frames, 22, 3, 3)
        self.moves = {m["id"]: m for m in self.head["moves"]}

    def at(self, who: Person, name, t):
        """The joints of ``who`` at ``t``, in the body's own frame, and how far that has gone from the start (m, their own size)."""
        m = self.moves[name]
        x = np.clip(t * 30, 0, m["frames"] - 1)
        i = int(x)
        k, a, b = x - i, m["from"] + i, m["from"] + min(i + 1, m["frames"] - 1)
        R = self.R[a] if k < 1e-6 else np.stack([Rot.from_matrix(self.R[a][j]).as_matrix() if np.allclose(self.R[a][j], self.R[b][j]) else (Rot.from_rotvec(k * (Rot.from_matrix(self.R[b][j]) * Rot.from_matrix(self.R[a][j]).inv()).as_rotvec()) * Rot.from_matrix(self.R[a][j])).as_matrix() for j in range(22)])
        P = who.places(self.hips[a] * (1 - k) + self.hips[b] * k, R)
        went = self.root[a] * (1 - k) + self.root[b] * k
        return P, R, np.append(went[:3] * who.leg, went[3])


def blend(A, B, k, who):
    """Two poses mixed as the engine mixes them: turn by turn, the hips' place between."""
    (PA, RA), (PB, RB) = A, B
    if k <= 0:
        return A
    if k >= 1:
        return B
    R = np.stack([(Rot.from_rotvec(k * (Rot.from_matrix(RB[j]) * Rot.from_matrix(RA[j]).inv()).as_rotvec()) * Rot.from_matrix(RA[j])).as_matrix() for j in range(22)])
    P = np.zeros((22, 3))
    P[0] = PA[0] * (1 - k) + PB[0] * k
    for j in range(1, 22):
        P[j] = P[PARENT[j]] + R[PARENT[j]] @ who.off[j]
    return P, R


def key_of(zone, end, left, both=False):
    if end == "behind":
        return "nape" if zone in ("head", "side", "chin") else "blade" if both else "back"
    # (Face to face a left hand comes from their right.)
    return zone + ("R" if left else "L") if zone in ("side", "ribs") else "breast" if both else zone


def spot(who, key, P, R, side=1.0, more=0.0):
    joint, at, way = SPOT[key]
    return P[I[joint]] + R[I[joint]] @ (np.array(at) * [side, 1, 1] + np.array(way, float) * (who.girth[key] + more))


def reach(P, R, who, limb, tip, want, most, share):
    """KerbsideWear::Reach."""
    c, b = I[limb], PARENT[I[limb]]
    a = PARENT[b]
    off = want - (P[c] + R[c] @ tip)
    n = np.linalg.norm(off)
    if n > most:
        off = off * most / n
    off = off * share
    A, B, Z, to = P[a], P[b], P[c], P[c] + off
    l1, l2 = np.linalg.norm(B - A), np.linalg.norm(Z - B)
    way = (to - A) / np.linalg.norm(to - A)
    far = np.clip(np.linalg.norm(to - A), abs(l1 - l2) + .01, l1 + l2 - .002)
    pole = (B - A) - way * ((B - A) @ way)
    pole /= max(np.linalg.norm(pole), 1e-9)
    cos = np.clip((l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), -1, 1)
    k, e = A + way * l1 * cos + pole * l1 * np.sqrt(1 - cos * cos), A + way * far
    P, R = P.copy(), R.copy()
    R[a] = between(B - A, k - A) @ R[a]
    R[b] = between(Z - B, e - k) @ R[b]
    P[b], P[c] = k, e
    return P, R


class Bout:
    """One pair on two people of the city, as UKerbsideMoves has it."""

    def __init__(self, book, pair, A, sA, B, sB, old=False):
        self.book, self.p, self.A, self.B, self.sA, self.sB, self.old = book, pair, A, B, sA, sB, old
        m = book.moves[pair["a"]]
        self.t, self.limb, self.both = m["hit"]["t"], m["hit"]["limb"], bool(m.get("both"))
        self.tool = m.get("tool") or 0.0
        self.left, self.end = self.limb.startswith("Left"), pair["end"]
        self.turn = np.radians(pair.get("turn", 180))
        P, R = self.striker(self.t)
        self.high = ((P[I[self.limb]] + R[I[self.limb]] @ self.tip(self.limb)) * sA)[1]
        if old:
            size = .7 * A.tall * sA / 1.75 + .3 * B.tall * sB / 1.75
            self.apart, self.aside = pair["apart"] * size, pair["aside"] * size
        else:
            self.fit()

    def tip(self, limb):
        """What strikes, with what is held in the hand."""
        x = np.array(TIP[limb])
        return x + (np.sign(x) * [self.tool, 0, 0] if limb.endswith("Hand") else 0)

    def other(self, t):
        """The struck one's pose at ``t`` of the blow: stood, and into the captured one as the engine has them in it."""
        begins, into = max(0.0, self.p["b_at"]), max(0.0, -self.p["b_at"])
        P, R, went = self.book.at(self.B, self.p["b"], into + max(0.0, t - begins))
        _, _, start = self.book.at(self.B, self.p["b"], into)
        k = smooth(0, 1, np.clip((t - begins) / (.1 if into > 0 else .08), 0, 1))
        at = (went - start) if t >= begins else np.zeros(4)
        P, R = blend(self.B.stand, (P, R), k, self.B)
        return P, R, at

    def marks(self, t, captured=False, more=0.0):
        """Where on the other it is to land, from where they began (their own frame): UKerbsideMoves::Marks."""
        begins, into = max(0.0, self.p["b_at"]), max(0.0, -self.p["b_at"])
        Pc, Rc, went = self.book.at(self.B, self.p["b"], into + max(0.0, t - begins))
        _, _, start = self.book.at(self.B, self.p["b"], into)
        at = went - start
        k = 1.0 if captured else smooth(0, 1, np.clip((t - begins) / (.1 if into > 0 else .08), 0, 1))
        both = self.both and not self.old
        if self.end == "dodge":
            # (Where they were: a hand's breadth short of the face that was there.)
            pts = [spot(self.B, key_of(self.p["zone"], "", self.left), *self.B.stand, 1.0, SHORT)]
            return [q * self.sB for q in pts]
        if self.end == "block":
            limb = (self.book.moves[self.p["b"]].get("hit") or {}).get("limb", "RightForeArm")
            f = I["LeftForeArm" if limb == "LeftForeArm" else "RightForeArm"]

            def of(P, R):
                along = (P[f + 1] - P[f]) / np.linalg.norm(P[f + 1] - P[f])
                out = np.array([0, 0, 1.0]) if self.old else np.array([0, 0, 1.0]) - along * along[2]
                # (Wherever along it the fist comes by: a small one lower down on a tall one's arm.)
                u = .55 if self.old or abs(P[f + 1][1] - P[f][1]) < .04 else np.clip((self.high / self.sB - P[f][1]) / (P[f + 1][1] - P[f][1]), .15, .95)
                return [P[f] + (P[f + 1] - P[f]) * u + out / max(np.linalg.norm(out), .2) * (self.B.girth["fore"] + more)]
        else:
            # (The right hand on what is to its own right: their left, face to face.)
            key, side = key_of(self.p["zone"], self.end, self.left, both), (-1.0 if self.left else 1.0) * (-1.0 if self.end == "behind" else 1.0)

            def of(P, R):
                return [spot(self.B, key, P, R, q, more) for q in ((side, -side) if both else (1.0,))]
        pts = [a * (1 - k) + b * k for a, b in zip(of(*self.B.stand), of(Pc, Rc))]
        return [(q @ turn_y(at[3]).T + at[:3] * [1, 0, 1]) * self.sB for q in pts]

    def striker(self, t):
        P, R, went = self.book.at(self.A, self.p["a"], t)
        T = turn_y(went[3])
        return P @ T.T + went[:3], np.einsum("ab,jbc->jac", T, R)

    def fit(self):
        """KerbsideMoves::Fit: how far apart and aside these two have to stand for this arm to get to this body."""
        P, R = self.striker(self.t)
        c = I[self.limb]
        a = PARENT[PARENT[c]]
        tip = (P[c] + R[c] @ self.tip(self.limb)) * self.sA
        want = np.mean(self.marks(self.t), axis=0)
        if self.both:
            o = I["LeftHand" if self.limb == "RightHand" else "RightHand"]
            tip = (tip + (P[o] + R[o] @ self.tip(J[o])) * self.sA) / 2
        most = (np.linalg.norm(P[PARENT[c]] - P[a]) + np.linalg.norm(P[c] - P[PARENT[c]])) * self.sA * .985
        w, h = P[c] * self.sA, P[a] * self.sA
        up = want[1] - tip[1]
        # (As high as the arm goes, and no nearer than it has to be.)
        side = w[0] - h[0]
        room = most * most - side * side - (w[1] + up - h[1]) ** 2
        back = max(0.0, w[2] - (h[2] + np.sqrt(max(room, .04))))
        z = tip[2] - back
        Q = turn_y(self.turn)
        s = Q @ [want[0], 0, want[2]]
        self.apart, self.aside = z - s[2], tip[0] - s[0]
        # What the arm at its longest still leaves.
        Q, U = P, R
        for limb, on in zip([self.limb, "LeftHand" if self.limb == "RightHand" else "RightHand"], self.marks(self.t)):
            on = self.world(on) / self.sA
            Q, U = reach(Q, U, self.A, limb, self.tip(limb), on, .5, 1.0)
            self.miss = max(getattr(self, "miss", 0.0), np.linalg.norm(Q[I[limb]] + U[I[limb]] @ self.tip(limb) - on) * self.sA)

    def world(self, q):
        return np.asarray(q) @ turn_y(self.turn).T + [self.aside, 0, self.apart]

    def arm(self, t):
        """The striker's joints as drawn at ``t``: the captured blow, and the arm brought to its mark (Touches)."""
        P, R = self.striker(t)
        self.limbs = [self.limb]
        if self.end == "dodge" and self.old:
            return P, R
        share = smooth(-.17, -.01, t - self.t) * (1 - smooth(.05, .2, t - self.t))
        pts = [self.world(q) / self.sA for q in self.marks(min(t, self.t), captured=self.old)]
        tip = P[I[self.limb]] + R[I[self.limb]] @ self.tip(self.limb)
        if self.both and (self.old or len(pts) > 1):
            o = "LeftHand" if self.limb == "RightHand" else "RightHand"
            self.limbs.append(o)
            if self.old:
                pts.append(P[I[o]] + R[I[o]] @ self.tip(o) + pts[0] - tip)
        after = t - self.t
        if not self.old and self.end != "dodge" and 0 < after < .4:
            # It has landed: it goes on from there as it was captured, but along the skin, not through it.
            share, live, out = 1.0, self.marks(t), self.marks(t, more=.1)
            for i, limb in enumerate(self.limbs[:len(pts)]):
                now, on = P[I[limb]] + R[I[limb]] @ self.tip(limb), self.world(live[i]) / self.sA
                n = self.world(out[i]) / self.sA - on
                n /= np.linalg.norm(n)
                at = pts[i] + (now - pts[i]) * smooth(.05, .2, after)
                off = at - on
                deep = -(off @ n)
                if deep > 0 and np.linalg.norm(off + n * deep) < BESIDE:
                    at = at + n * deep
                pts[i] = at
        for limb, want in zip(self.limbs, pts):
            P, R = reach(P, R, self.A, limb, self.tip(limb), want, .3 if self.old else .5, share)
        if self.end == "block":
            self.limbs = self.limbs[:1]
        return P, R

    def gap(self, t):
        """From what strikes to the other's skin or clothes at ``t`` (m); below nought: so deep in."""
        P, R = self.arm(t)
        Pb, Rb, at = self.other(t)
        if not hasattr(self, "tree") or self.tree[0] != t:
            v = self.B.drawn(Pb, Rb)
            v = self.world((v @ turn_y(at[3]).T + at[:3]) * self.sB)
            self.tree = t, v[self.B.solid]
        _, f = self.tree
        out = []
        for limb in self.limbs:
            x = (P[I[limb]] + R[I[limb]] @ self.tip(limb)) * self.sA
            out.append(nearest(x, f))
        return max(out, key=abs) if len(out) > 1 else out[0]


def grasp(P, R, who, limb, tip, want, share, wide):
    """KerbsideWear::Grasp: the whole arm to a hold, the wrist straight, the elbow out to a side clear of their own clothes."""
    c, b = I[limb], PARENT[I[limb]]
    a = PARENT[b]
    P, R = P.copy(), R.copy()
    A, l1, l2 = P[a], np.linalg.norm(who.off[b]), np.linalg.norm(who.off[c]) + tip
    to = want - A
    way = to / np.linalg.norm(to)
    far = np.clip(np.linalg.norm(to), abs(l1 - l2) + .01, l1 + l2 - .002)
    pole = np.array(wide, float) - way * (np.array(wide, float) @ way)
    pole /= np.linalg.norm(pole)
    cos = np.clip((l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), -1, 1)
    k = A + way * l1 * cos + pole * l1 * np.sqrt(1 - cos * cos)
    e = A + way * far
    x = np.array([1.0 if limb.startswith("Left") else -1.0, 0, 0])
    for j, d in ((a, k - A), (b, e - k)):
        turn = between(R[j] @ x, d) @ R[j]
        R[j] = (Rot.from_rotvec(share * (Rot.from_matrix(turn) * Rot.from_matrix(R[j]).inv()).as_rotvec()) * Rot.from_matrix(R[j])).as_matrix()
    R[c] = (Rot.from_rotvec(share * (Rot.from_matrix(R[b]) * Rot.from_matrix(R[c]).inv()).as_rotvec()) * Rot.from_matrix(R[c])).as_matrix()
    P[b] = P[a] + R[a] @ who.off[b]
    P[c] = P[b] + R[b] @ who.off[c]
    return P, R


class Cuff:
    """An officer behind somebody, their hands at the other's wrists (UKerbsideMoves::Behind): how far behind these two bodies have to
    stand so that nothing but the hands touches."""

    ROOM = .19      # between the front of the one and the back, or the hands, of the other (m)
    PALM = .068     # from the wrist to the middle of the palm
    LIFT, DOWN, WIDE, BENT, ELBOW, CLEAR = .34, .22, .06, .93, (.2, .2), .08

    def __init__(self, book, A, sA, B, sB, old=False):
        self.book, self.A, self.B, self.sA, self.sB, self.old = book, A, B, sA, sB, old
        self.p = next(p for p in book.head["pairs"] if p["end"] == "cuff")
        size = (A.tall * sA + B.tall * sB) / 3.5
        self.apart, self.aside = self.p["apart"] * size, self.p["aside"] * size
        if not old:
            self.apart = max(self.need(t) for t in (.5, 1.2, 1.9, 2.6))

    def pose(self, who, move, t):
        return self.book.at(who, move, t)[:2]

    def front(self, PA, RA):
        return [spot(self.A, k, PA, RA, q) for k, q in (("head", 1), ("chin", 1), ("chest", 1), ("breast", 1), ("breast", -1), ("belly", 1))] + [PA[0] + RA[0] @ [0, 0, self.A.girth["belly"]]]

    def need(self, t):
        PA, RA = self.pose(self.A, self.p["a"], t)
        PB, RB = self.pose(self.B, self.p["b"], t)
        front = self.front(PA, RA)
        back = [spot(self.B, k, PB, RB, q) for k, q in (("nape", 1), ("back", 1), ("blade", 1), ("blade", -1))]
        back.append(PB[0] + RB[0] @ [0, 0, -self.B.girth["back"] - .04])
        hands = [PB[I[h]] - [0, 0, .06] for h in ("LeftHand", "RightHand")]
        pairs = [(a * self.sA, b * self.sB, self.ROOM) for a in front for b in back] + [(a * self.sA, b * self.sB, .05) for a in front for b in hands]
        return max([a[2] - b[2] + room for a, b, room in pairs if abs(a[1] - b[1]) < .32])

    def drawn(self, t):
        PA, RA = self.pose(self.A, self.p["a"], t)
        PB, RB = self.pose(self.B, self.p["b"], t)
        if self.old:
            return PA, RA, PB, RB
        share = smooth(.1, .5, t)
        # (No nearer to the officer's own front than their hands are thick.)
        clear = max(q[2] for q in self.front(PA, RA)[2:]) * self.sA + self.CLEAR
        for side, x in (("Left", 1), ("Right", -1)):
            limb = side + "Hand"
            # Their wrists brought up and back to where the officer's arms get to, no more than LIFT.
            hand = PB[I[limb]]
            up = np.clip((PA[I[side + "Arm"]][1] - self.DOWN) * self.sA / self.sB - hand[1], 0, self.LIFT)
            # And as far back as it takes for the officer's arms to stay a little bent.
            top, long = PA[I[side + "Arm"]] * self.sA, (np.linalg.norm(self.A.off[I[side + "ForeArm"]]) + np.linalg.norm(self.A.off[I[limb]]) + self.PALM) * self.sA * self.BENT
            for k in range(9):
                hold = hand + [x * self.WIDE, up, -.04 - .025 * k]
                on = (hold - [0, 0, .03]) * self.sB + [self.aside, 0, self.apart]
                if np.linalg.norm(on - top) <= long or on[2] - .025 * self.sB < clear:
                    break
            PB, RB = reach(PB, RB, self.B, limb, np.zeros(3), hold, .5, 1.0)
            on = PB[I[limb]] - [0, 0, .03]
            PA, RA = grasp(PA, RA, self.A, limb, self.PALM, (on * self.sB + [self.aside, 0, self.apart]) / self.sA, share, (x, *self.ELBOW))
        return PA, RA, PB, RB

    def measure(self, t=1.6):
        """(chest to back, the further hand from the other's wrist or sleeve, how deep the officer's forearms are in their own clothes,
        chest to the hands held behind the back)."""
        PA, RA, PB, RB = self.drawn(t)
        a = self.A.drawn(PA, RA) * self.sA
        b = self.B.drawn(PB, RB) * self.sB + [self.aside, 0, self.apart]
        main = self.A.W.argmax(1)
        own = np.isin(main, list(TRUNK)) & ~self.A.hair
        skin = b[self.B.solid]
        # (The nearest of the officer's trunk and head to anything of the other's.)
        near = sorted(own.nonzero()[0], key=lambda i: -a[i, 2])[:400]
        arms = np.isin(self.B.W.argmax(1), [I[s + n] for s in ("Left", "Right") for n in ("Arm", "ForeArm", "Hand")])
        body, theirs = b[self.B.solid[~arms[self.B.solid].any(1)]], b[self.B.solid[arms[self.B.solid].all(1)]]
        chest, hold = (min(nearest(a[i], f) for i in near[::8]) for f in (body, theirs))
        hands = max((nearest((PA[I[h]] + RA[I[h]] @ (np.array(TIP[h]) * self.PALM / .088)) * self.sA, skin) for h in ("LeftHand", "RightHand")), key=abs)
        mine = self.A.solid[own[self.A.solid].all(1)]
        fore = min(nearest((PA[I[s + "ForeArm"]] * (1 - u) + PA[I[s + "Hand"]] * u) * self.sA, a[mine]) for s in ("Left", "Right") for u in (.35, .7, 1.0))
        return chest, hands, fore, hold


def cuffs(book, people, old=False):
    girth = json.loads(GIRTH.read_text())
    cast = [(person(people, n, girth), s) for n, s in girth["cast"]]
    out = []
    for A, sA in cast:
        for B, sB in cast:
            c = Cuff(book, A, sA, B, sB, old)
            # (The worst of the shot, from when the hands are there.)
            m = [c.measure(t) for t in (.6, 1.6, 2.5)]
            out.append((A.name, B.name, c.apart, min(q[0] for q in m), max((q[1] for q in m), key=abs), min(q[2] for q in m), min(q[3] for q in m)))
    return out


def nearest(x, f):
    """How far a point is from a skin of triangles (m); below nought where it is inside, by how much of the skin is all round it
    (the winding number: open jackets and cut-away skin do not fool it as the nearest triangle's own side did)."""
    a, b, c = f[:, 0] - x, f[:, 1] - x, f[:, 2] - x
    la, lb, lc = np.linalg.norm(a, axis=1), np.linalg.norm(b, axis=1), np.linalg.norm(c, axis=1)
    turn = 2 * np.arctan2((a * np.cross(b, c)).sum(1), la * lb * lc + (a * b).sum(1) * lc + (b * c).sum(1) * la + (c * a).sum(1) * lb)
    near = np.argsort(np.minimum(np.minimum(la, lb), lc))[:80]
    a, b, c = a[near], b[near], c[near]
    ab, ac = b - a, c - a
    d1, d2, d3, d4, d5 = (ab * ab).sum(1), (ab * ac).sum(1), (ac * ac).sum(1), -(a * ab).sum(1), -(a * ac).sum(1)
    den = np.maximum(d1 * d3 - d2 * d2, 1e-14)
    v, w = (d3 * d4 - d2 * d5) / den, (d1 * d5 - d2 * d4) / den
    best = np.where((v >= 0) & (w >= 0) & (v + w <= 1), np.linalg.norm(a + ab * v[:, None] + ac * w[:, None], axis=1), 9.0)
    for p, q in ((a, b), (b, c), (c, a)):
        e = q - p
        u = np.clip(-(p * e).sum(1) / np.maximum((e * e).sum(1), 1e-14), 0, 1)
        best = np.minimum(best, np.linalg.norm(p + e * u[:, None], axis=1))
    return float(best.min() * (-1 if turn.sum() / (4 * np.pi) > .5 else 1))


def fits(book, p, sizeA, sizeB):
    """Whether these two would ever be given it: UKerbsideMoves::Choose (a blow as much too high for one as this is not chosen)."""
    y = book.moves[p["a"]]["hit"]["at"][1]
    return p["a"] in ("Shove", "ShoveOff", "ToolSwing") or abs((y + p["high"]) * sizeB - y * sizeA) <= MOST_LIFT


def person(people: Path, name: str, girth: dict | None) -> Person:
    base = "_".join(name.split("_")[:3 if name.split("_")[1] in ("police", "paramedic", "judge") else 2])
    p = Person(people / f"{name}.glb", people / f"{base}.glb")
    if girth:
        p.girth = dict(zip(girth["at"], girth["people"][name]))
    return p


def tried(book: Book, people: Path, old=False, only=None, deeper=False):
    """Every pair on every two of the cast (small, tall, heavy, thin, in a thick coat): [(gap, deepest, pair, A, B, bout)], how many
    were never to be thrown, and which blows each two have for each way it can end."""
    girth = json.loads(GIRTH.read_text())
    cast = [(person(people, n, None if old else girth), s) for n, s in girth["cast"]]
    rows, left, left_for = [], 0, {}
    for p in book.head["pairs"]:
        if p["end"] == "cuff" or (only and p["a"] not in only and p["b"] not in only):
            continue
        for A, sA in cast:
            for B, sB in cast:
                b = None if not fits(book, p, A.tall * sA / 1.75, B.tall * sB / 1.75) else Bout(book, p, A, sA, B, sB, old)
                if b is None or (not old and b.miss > MOST_MISS):
                    left += 1
                    continue
                left_for.setdefault((A.name, B.name), {}).setdefault(p["end"], set()).add(p["a"])
                if p["end"] == "dodge":
                    # (Not to be touched at all, all the while it goes by.)
                    g = min(b.gap(b.t + k / 30) for k in range(-2, 3))
                    rows.append((g, g, p, A.name, B.name, b))
                    continue
                g = b.gap(b.t)
                rows.append((g, min([g] + [b.gap(b.t + k / 30) for k in range(-3, 4) if k]) if deeper else g, p, A.name, B.name, b))
    return rows, left, left_for


def main(argv):
    if argv[0] == "--under":
        # touch.py --under <moves.bin> <people>: into girth.json, beside the others.
        book, people, said = Book(argv[1]), Path(argv[2]), {}
        for f in sorted(people.glob("*.glb")):
            said[f.stem] = person(people, f.stem, None).under(book)
        rest = GIRTH.read_text().rstrip().removesuffix("}").rstrip()
        rest = rest.split(',\n "under"')[0]
        GIRTH.write_text(rest + ',\n "under": ' + json.dumps(said) + "}\n")
        print(len(said), "people, hips", min(said.values()), "to", max(said.values()), "m over what they sit on")
        return
    if argv[0] == "--girth":
        people, out, about = Path(argv[1]), {}, {}
        for f in sorted(people.glob("*.glb")):
            p = person(people, f.stem, None)
            m = p.measure()
            out[f.stem] = [m[k] for k in ORDER]
            about[f.stem] = (p.tall, m)
            print(f.stem, f"{p.tall:.2f} m", m)
        first = [n for n in out if "police" not in n and "paramedic" not in n]
        small, tall = min(first, key=lambda n: about[n][0]), max(first, key=lambda n: about[n][0])
        heavy, thin = max(first, key=lambda n: about[n][1]["belly"]), min(first, key=lambda n: about[n][1]["belly"])
        coat = max((n for n in first if n not in (heavy,)), key=lambda n: about[n][1]["chest"])
        cast = [[small, .95], [tall, 1.05], [heavy, 1.0], [thin, 1.0], [coat, 1.0]]
        lines = ",\n  ".join(f'"{n}": {json.dumps(v)}' for n, v in out.items())
        GIRTH.write_text(f'{{"about": "How far it is from the middle of each of the people to their skin or clothes where they are struck (m): touch.py --girth", "at": {json.dumps(ORDER)},\n "cast": {json.dumps(cast)},\n "people": {{\n  {lines}}}}}\n')
        return
    if "--cuffs" in argv:
        for r in cuffs(Book(argv[0]), Path(argv[1]), "--old" in argv):
            print(f"{r[0]:12s} behind {r[1]:12s} {r[2]:.2f} m: chest to back {r[3] * 100:6.1f} cm, hands off the wrists {r[4] * 100:5.1f}, forearms in their own clothes {r[5] * 100:5.1f}, chest to the held hands {r[6] * 100:5.1f}")
        return
    old = "--old" in argv
    book = Book(argv[0])
    rows, left, left_for = tried(book, Path(argv[1]), old, argv[argv.index("--only") + 1].split(",") if "--only" in argv else None, "--deep" in argv)
    blows, cast = [p for p in book.head["pairs"] if p["end"] != "cuff"], json.loads(GIRTH.read_text())["cast"]
    hits = [r for r in rows if r[2]["end"] != "dodge"]
    G = np.array([r[0] for r in hits])
    print(f"{len(blows)} pairs, {len(cast)} x {len(cast)} bodies: {len(hits)} blows that land; gap mean {G.mean() * 100:.1f} cm, median {np.median(G) * 100:.1f}, worst {G.max() * 100:.1f}, deepest {G.min() * 100:.1f}; {int((G > .06).sum())} further than 6 cm, {int((G < -.04).sum())} deeper than 4 cm")
    dodged = np.array([r[0] for r in rows if r[2]["end"] == "dodge"])
    print(f"{len(dodged)} slipped: nearest {dodged.min() * 100:.1f} cm, {int((dodged < 0).sum())} that touch")
    if "--deep" in argv:
        D = np.array([r[1] for r in hits])
        print(f"a tenth of a second each way: deepest {D.min() * 100:.1f} cm, {int((D < -.04).sum())} deeper than 4 cm")
    print(f"{left} that those two cannot reach each other with, never chosen; the fewest blows any two have:", {e: min(len(v.get(e, ())) for v in left_for.values()) for e in ("hit", "hard", "fall", "behind", "block", "dodge")})
    slips = {}
    for r in rows:
        if r[2]["end"] == "dodge":
            slips.setdefault(r[2]["b"], []).append(r[0])
    print("slipped by:", ", ".join(f"{k} {min(v) * 100:.0f} to {max(v) * 100:.0f} cm, {sum(x < 0 for x in v)} of {len(v)} touch" for k, v in slips.items()))
    if "--slips" in argv:
        for r in sorted((r for r in rows if r[2]["end"] == "dodge"), key=lambda r: r[0])[:40]:
            print(f'{r[2]["a"]:16s} {r[2]["b"]:12s} {r[0] * 100:6.1f} cm ({r[3]} at {r[4]}, {r[5].apart:.2f} m apart) at {r[2]["b_at"]}')
    seen = {}
    for r in hits:
        k = (r[2]["a"], r[2]["b"], r[2]["end"])
        seen.setdefault(k, []).append(r)
    for k, v in sorted(seen.items(), key=lambda q: -max(abs(r[0]) for r in q[1]))[:None if "--all" in argv else 25]:
        far, deep = max(v, key=lambda r: r[0]), min(v, key=lambda r: r[1])
        print(f"{k[0]:16s} {k[1]:16s} {k[2]:7s} furthest {far[0] * 100:6.1f} cm ({far[3]} on {far[4]}, {far[5].apart:.2f} m apart), deepest {deep[1] * 100:6.1f} cm ({deep[3]} on {deep[4]})")


if __name__ == "__main__":
    main(sys.argv[1:])
