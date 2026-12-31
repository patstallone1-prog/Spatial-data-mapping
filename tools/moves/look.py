"""Looks at the packed moves (moves.bin) as Unreal will play them: pictures, and how near the two of a pair come.

    look.py <moves.bin> --check                          every pair: the fist from what it strikes as it lands, and how deep it ever goes in
    look.py <moves.bin> --feet                           how much the foot that bears them slides
    look.py <moves.bin> --draw out.jpg <a>[+<b>] ...     stick people; a blow with one of its answers, or a captured two
"""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial.transform import Rotation as Rot

sys.path.insert(0, str(Path(__file__).parent))
import canon as C  # noqa: E402
from build import AT, TIP, Body, turn_y  # noqa: E402

I, J = C.I, C.J


class Book:
    def __init__(self, path):
        b = Path(path).read_bytes()
        assert b[:4] == b"KBMV"
        _, n, frames = struct.unpack("<III", b[4:16])
        self.head = json.loads(b[16:16 + n])
        a = np.frombuffer(b[16 + n:], "<u1").reshape(frames, 28 + 176)
        f = a[:, :28].copy().view("<f4")
        self.hips, self.root = f[:, :3] * 0.86, f[:, 3:].copy()
        self.root[:, :3] *= 0.86
        q = a[:, 28:].copy().view("<i2").reshape(frames, 22, 4) / 32767.0
        self.R = Rot.from_quat(q.reshape(-1, 4)).as_matrix().reshape(frames, 22, 3, 3)
        self.moves = {m["id"]: m for m in self.head["moves"]}
        self.pairs = {(p["a"], p["b"], p["end"]): p for p in self.head["pairs"]}

    def at(self, body: Body, name: str, t: float, at=(0.0, 0.0), yaw=0.0):
        """Every joint and its turn at ``t`` of a move begun ``at``, facing ``yaw``."""
        m = self.moves[name]
        n = m["frames"]
        i = int(np.clip(round(t * 30), 0, n - 1)) if not m.get("loop") else int(round(t * 30)) % n
        i += m["from"]
        P = body.stand(self.hips[i:i + 1], self.R[i:i + 1])[0]
        s = body.leg / 0.86
        Q = turn_y(yaw)
        T = turn_y(self.root[i, 3])
        P = (P @ T.T + self.root[i, :3] * s) @ Q.T + [at[0], 0, at[1]]
        return P, np.einsum("ab,jbc->jac", Q @ T, self.R[i])


def segment(p, a, b):
    d = b - a
    u = np.clip((p - a) @ d / max(d @ d, 1e-9), 0, 1)
    return np.linalg.norm(p - (a + d * u))


def inside(p, P, R) -> float:
    """How deep a point is in a body: its head as a ball, its trunk as two thick lines (m; below nought: outside)."""
    head = P[13] + R[13] @ [0, 0.085, 0.02]
    return max(0.10 - np.linalg.norm(p - head), 0.115 - segment(p, P[0], P[I["Spine2"]] + [0, 0.05, 0]), 0.05 - segment(p, P[I["Spine2"]], P[12]))


def pair_at(book, body, p, t, tall=1.0):
    PA, RA = book.at(body, p["a"], t)
    PB, RB = book.at(body, p["b"], max(0.0, t - p["b_at"]), (p["aside"], p["apart"]), np.radians(p.get("turn", 180)))
    return PA, RA, PB, RB


def check(book, body):
    worst = []
    for p in book.pairs.values():
        if p["end"] == "cuff":
            continue
        hit = book.moves[p["a"]]["hit"]
        limb, t = hit["limb"], hit["t"]
        deep, off = -1, None
        for k in range(int(t * 30) - 6, int(t * 30) + 8):
            PA, RA, PB, RB = pair_at(book, body, p, k / 30)
            x = PA[I[limb]] + RA[I[limb]] @ np.array(TIP[limb])
            if p["end"] not in ("block", "dodge"):
                deep = max(deep, inside(x, PB, RB))
            if k == round(t * 30):
                off = inside(x, PB, RB)
        worst.append((round(float(deep), 3), round(float(off), 3), p["a"], p["b"], p["end"]))
    for w in sorted(worst, reverse=True):
        print(*w)


def feet(book, body):
    """How fast the foot that bears them slides over the ground, by move: the way over the ground put back, and left out."""
    for g in ("blow", "hit", "guard", "block", "dodge"):
        for m in [m for m in book.moves.values() if m["group"] == g]:
            out = []
            for own in (True, False):
                P = np.stack([book.at(body, m["id"], t / 30)[0] for t in range(m["frames"])])
                if not own:
                    s = body.leg / 0.86
                    P[:, :, [0, 2]] -= (book.root[m["from"]:m["from"] + m["frames"]][:, None, [0, 2]]) * s
                f = P[:, [I["LeftFoot"], I["RightFoot"]]]
                v = np.linalg.norm(np.diff(f[:, :, [0, 2]], axis=0), axis=2) * 30
                low = f[1:, :, 1] < f[:, :, 1].min() + 0.03
                bear = np.where(low, v, 9).min(1)
                out.append(float(np.median(bear[bear < 9])) if (bear < 9).any() else 9)
            print(f"{m['id']:16s} bearing foot {out[0] * 100:5.1f} cm/s, with the body kept on the spot {out[1] * 100:5.1f}")


def draw(book, body, out, specs, n=14, w=150, h=210):
    ims = []
    for spec in specs:
        top = spec.endswith("^")
        spec = spec.rstrip("^")
        a, _, b = spec.partition("+")
        if b:
            p = next(v for k, v in book.pairs.items() if k[:2] == (a, b))
            end = max(book.moves[a]["seconds"], p["b_at"] + book.moves[b]["seconds"])
            f = lambda t: ((x := pair_at(book, body, p, t))[:2], x[2:])  # noqa: E731
        elif a + ".A" in book.moves:
            m = book.moves[a + ".A"]
            at, yaw, end = m["meet"]["at"], np.radians(m["meet"]["yaw"]), m["seconds"]
            f = lambda t: (book.at(body, a + ".A", t), book.at(body, a + ".B", t, at, yaw))  # noqa: E731
        else:
            end = book.moves[a]["seconds"]
            f = lambda t: (book.at(body, a, t),)  # noqa: E731
        im = Image.new("RGB", (w * n, h), "white")
        d, S = ImageDraw.Draw(im), h / 2.9
        for k in range(n):
            t = end * k / (n - 1)
            who = f(t)
            X = (lambda q: (w * k + w * 0.3 + q[2] * S, h * 0.5 + q[0] * S)) if top else (lambda q: (w * k + w * 0.3 + q[2] * S, h - 14 - q[1] * S))
            d.line([(w * k, h - 14), (w * k + w, h - 14)], fill="#bbb")
            for q, (P, R) in enumerate(who):
                for j in range(1, 22):
                    nm = J[j]
                    col = ("#e07010" if "Right" in nm else "#2070d0" if "Left" in nm else "#333") if q == 0 else ("#c0a010" if "Right" in nm else "#109a6a" if "Left" in nm else "#999")
                    d.line([X(P[C.mocap.PARENT[j]]), X(P[j])], fill=col, width=3)
                for s, e in (("Left", 1), ("Right", -1)):
                    i = I[s + "Hand"]
                    d.line([X(P[i]), X(P[i] + R[i] @ [0.09 * e, 0, 0])], fill="#c0c", width=3)
                hd, r = X(P[13] + R[13] @ [0, 0.085, 0.02]), 0.1 * S
                d.ellipse([hd[0] - r, hd[1] - r, hd[0] + r, hd[1] + r], outline="#333" if q == 0 else "#999")
            d.text((w * k + 3, 2), f"{t:.2f}", fill="#666")
        d.text((3, 14), spec, fill="#000")
        ims.append(im)
    o = Image.new("RGB", (w * n, h * len(ims)), "white")
    for i, im in enumerate(ims):
        o.paste(im, (0, h * i))
    o.save(out, quality=82)


if __name__ == "__main__":
    book = Book(sys.argv[1])
    C.takes_from(Path(sys.argv[1]).parent / "src/page-takes.json")
    body = Body(C._takes["bodies"]["male"])
    if sys.argv[2] == "--check":
        check(book, body)
    elif sys.argv[2] == "--feet":
        feet(book, body)
    else:
        draw(book, body, sys.argv[3], sys.argv[4:])
