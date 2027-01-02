"""The skin under a passer-by's clothes lies deeper, so that it does not come through them.

``python under.py <glb ...>``: each body is mended where it lies, after hems.py and patches.py, before people_setup.py.

Skin and cloth lie a few millimetres apart. At ten metres Unreal draws a cut of a fifth of the triangles, whose faces miss the
true surface by more than that: flecks of skin on an officer's shirt (2 January 2027; docs/232-body.md). Skin with cloth all
over it is let in by ``DEEP``, less towards a collar, a cuff or a hem, where it is seen. No point is added, and the bones and
the weights stay.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from patches import numbers, read, write

#: How deep (m), over how long a way from bare skin it gets there, how far over the skin cloth still covers it, and from how far in it is looked for.
DEEP, WAY, OVER, BELOW = .022, .03, .07, .012
#: The looks out from the skin: straight, and aslant all round. Cloth on every one of them covers it.
SLANT = .6


def unit(v: np.ndarray) -> np.ndarray:
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def hits(at: np.ndarray, way: np.ndarray, far: float, tri: np.ndarray) -> np.ndarray:
    """Whether a look from ``at`` along ``way`` (length one) meets one of the triangles ``tri`` (n, 3, 3) within ``far``."""
    a, e, f = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    out = np.zeros(len(at), bool)
    for k in range(0, len(at), 256):
        o, d = at[k:k + 256, None], way[k:k + 256, None]
        h = np.cross(d, f[None])
        det = (e[None] * h).sum(-1)
        with np.errstate(divide="ignore", invalid="ignore"):
            i = 1 / det
            s = o - a[None]
            u = (s * h).sum(-1) * i
            q = np.cross(s, e[None])
            v = (d * q).sum(-1) * i
            t = (f[None] * q).sum(-1) * i
            out[k:k + 256] = ((np.abs(det) > 1e-14) & (u > -1e-4) & (v > -1e-4) & (u + v < 1.0001) & (t > 0) & (t < far)).any(1)
    return out


def sunk(skin: np.ndarray, normal: np.ndarray, cloth: np.ndarray) -> np.ndarray:
    """The skin's points again, those under ``cloth`` (triangles, n x 3 x 3) deeper. Points at one place stay at one place."""
    place, back = np.unique(np.round(skin, 5), axis=0, return_inverse=True)
    back = back.reshape(-1)
    n = np.zeros_like(place)
    np.add.at(n, back, normal)
    n = unit(n)
    side = unit(np.cross(n, np.where(np.abs(n[:, :1]) < .8, [[1., 0, 0]], [[0., 1, 0]])))
    up = np.cross(n, side)
    covered = np.ones(len(place), bool)
    for w in (n, *(unit(n + SLANT * (c * side + s * up)) for c, s in ((1, 0), (-1, 0), (0, 1), (0, -1)))):
        covered[covered] = hits(place[covered] - BELOW * n[covered], w[covered], OVER + BELOW, cloth)
    bare = place[~covered]
    if not len(bare) or not covered.any():
        return skin
    far = np.concatenate([np.sqrt(((p[:, None] - bare[None]) ** 2).sum(-1)).min(1) for p in np.array_split(place[covered], max(1, covered.sum() // 500))])
    place = place.copy()
    place[covered] -= (DEEP * np.clip(far / WAY, 0, 1))[:, None] * n[covered]
    return np.where(covered[back][:, None], place[back], skin)


def mend(path: Path) -> float | None:
    """How much of the skin is covered now lies deeper (0 to 1); None where there are no clothes."""
    j, blob = read(path)
    cloth, skins = [], []
    for m in j["meshes"]:
        for q in m["primitives"]:
            name = j["materials"][q["material"]]["name"]
            if name in ("human_cloth", "human_wear"):
                cloth.append(numbers(j, blob, q["attributes"]["POSITION"])[numbers(j, blob, q["indices"]).reshape(-1, 3).astype(int)].astype(float))
            elif name == "human_skin":
                skins.append(q["attributes"])
    if not cloth or not skins:
        return None
    out, moved, all_ = bytearray(blob), 0, 0
    for at in skins:
        p, n = numbers(j, blob, at["POSITION"]).astype(float), numbers(j, blob, at["NORMAL"]).astype(float)
        new = sunk(p, n, np.concatenate(cloth)).astype("<f4")
        moved, all_ = moved + int((np.abs(new - p).max(1) > 1e-4).sum()), all_ + len(p)
        a = j["accessors"][at["POSITION"]]
        v = j["bufferViews"][a["bufferView"]]
        k, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride", 0) or 12
        for i, row in enumerate(new):
            out[k + i * step:k + i * step + 12] = row.tobytes()
        a["min"], a["max"] = new.min(0).tolist(), new.max(0).tolist()
    write(path, j, bytes(out))
    return moved / all_


if __name__ == "__main__":
    for name in sys.argv[1:]:
        if (r := mend(Path(name))) is not None:
            print(f"{Path(name).stem}: {100 * r:.0f} % of the skin lies deeper", flush=True)
