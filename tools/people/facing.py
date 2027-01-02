"""Cloth whose shading looks away from its own faces is turned back to them.

``python facing.py <glb ...>``: each file is mended where it lies, after player_wear.py or wear_human.py, before the import.

The cloth is cut down from a hundred thousand triangles to a few thousand. Where it folds sharply (the seat of the jeans,
under a flap) a corner keeps the direction of the cloth as it was, which can now point into the face it belongs to: the light
falls on the wrong side and the face is black from every side, a small black triangle on the seat of blue trousers
(2 January 2027; docs/232-body.md). Nothing is moved and no corner is added: the directions are bent until they stand out of
all their faces, and a face that lies quite turned over between its neighbours is turned round.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from patches import numbers, read, write

#: How far out of its face a direction stands at the least (the cosine to the face's own), and how often it is tried.
OUT, TIMES = .15, 24
#: What is cloth: hair and lashes are cards, seen from both sides, and have directions of their own.
CLOTH = ("human_piece", "human_outfit", "human_cloth")


def unit(v: np.ndarray) -> np.ndarray:
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def against(p: np.ndarray, n: np.ndarray, tri: np.ndarray) -> np.ndarray:
    """Of each triangle, how many of its corners look away from it."""
    g = unit(np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]))
    return ((n[tri] * g[:, None]).sum(-1) < 0).sum(1)


def faced(p: np.ndarray, n: np.ndarray, tri: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The directions and the triangles again, mended. ``p`` (m), ``n`` a corner, ``tri`` its triangles."""
    p, n, tri = p.astype(float), unit(n.astype(float)), tri.copy()
    g = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
    size = np.linalg.norm(g, axis=1)
    g = unit(g)
    # Turned over: all its corners look clearly away, as they do for no fold.
    over = (size > 1e-12) & ((n[tri] * g[:, None]).sum(-1).max(1) < -.3)
    tri[over] = tri[over][:, ::-1]
    g[over] *= -1
    for _ in range(TIMES):
        d = (n[tri] * g[:, None]).sum(-1)
        short = np.where((d < OUT) & (size[:, None] > 1e-12), OUT + .05 - d, 0.)
        if not short.any():
            break
        add = np.zeros_like(n)
        most = np.zeros(len(n))
        np.add.at(add, tri.reshape(-1), (short[..., None] * g[:, None] * size[:, None, None]).reshape(-1, 3))
        np.add.at(most, tri.reshape(-1), (np.where(short > 0, 1., 0.) * size[:, None]).reshape(-1))
        n = unit(n + add / np.maximum(most, 1e-15)[:, None])
    return n.astype(np.float32), tri


def mend(path: Path) -> tuple[int, int] | None:
    """Black faces before and after; None where there is no cloth."""
    j, blob = read(path)
    out, was, left = bytearray(blob), 0, 0
    found = False
    for m in j["meshes"]:
        for q in m["primitives"]:
            if j["materials"][q["material"]]["name"] not in CLOTH or "NORMAL" not in q["attributes"]:
                continue
            found = True
            p, n = (numbers(j, blob, q["attributes"][k]) for k in ("POSITION", "NORMAL"))
            flat = numbers(j, blob, q["indices"])
            tri = flat.reshape(-1, 3).astype(np.int64)
            n1, tri1 = faced(p, n, tri)
            was += int((against(p, n, tri) > 0).sum())
            left += int((against(p, n1, tri1) > 0).sum())
            for k, a in ((q["attributes"]["NORMAL"], n1.astype("<f4")), (q["indices"], tri1.reshape(-1, 1).astype(flat.dtype))):
                v = j["bufferViews"][j["accessors"][k]["bufferView"]]
                at, step = v.get("byteOffset", 0) + j["accessors"][k].get("byteOffset", 0), v.get("byteStride", 0) or a[0].nbytes
                for i, row in enumerate(a) if step != a[0].nbytes else ():
                    out[at + i * step:at + i * step + a[0].nbytes] = row.tobytes()
                if step == a[0].nbytes:
                    out[at:at + a.nbytes] = a.tobytes()
    if not found:
        return None
    if was:
        write(path, j, bytes(out))
    return was, left


if __name__ == "__main__":
    for name in sys.argv[1:]:
        if (r := mend(Path(name))) is not None:
            print(f"{Path(name).stem}: {r[0]} faces with a corner looking away, {r[1]} now", flush=True)
