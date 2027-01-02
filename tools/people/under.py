"""The skin under a passer-by's clothes lies deeper, so that it does not come through them.

``python under.py <glb ...>``: each body is mended where it lies, after hems.py and patches.py, before people_setup.py.

Skin and cloth lie a few millimetres apart. At ten metres Unreal draws a cut of a fifth of the triangles, whose faces miss the
true surface by more than that: flecks of skin on an officer's shirt (2 January 2027; docs/232-body.md). Skin with cloth all
over it is let in by ``DEEP``, less towards a collar, a cuff or a hem, where it is seen. No point is added, and the bones and
the weights stay.

``python under.py --player <ready>``: the two bodies a player wears clothes on, round the waist only. What is tucked in lies there where the
skin lies, or a little under it: a belt of skin showed over the trousers as an officer took hold of the player. It is let in by ``WAIST``
where every top with every trousers or skirt covers it, and so does a dress.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from patches import numbers, read, write

#: How deep (m), over how long a way from bare skin it gets there, how far over the skin cloth still covers it, and from how far in it is looked for.
DEEP, WAY, OVER, BELOW = .022, .03, .07, .012
#: A player's waist: how deep (m), and how far under the lowest and over the highest edge of what they wear on their legs.
WAIST, LOWER, HIGHER, EASE = .015, .24, .05, .02
TOPS, BOTTOMS, ALONE = ("Tee", "LongSleeve", "Sweater", "Hoodie", "Jacket"), ("Jeans", "Shorts", "Skirt"), ("SummerDress",)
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


def places(skin: np.ndarray, normal: np.ndarray):
    """Where the points lie, each place once: (places, which one each point is at, the normals there, five looks out)."""
    place, back = np.unique(np.round(skin, 5), axis=0, return_inverse=True)
    back = back.reshape(-1)
    n = np.zeros_like(place)
    np.add.at(n, back, normal)
    n = unit(n)
    side = unit(np.cross(n, np.where(np.abs(n[:, :1]) < .8, [[1., 0, 0]], [[0., 1, 0]])))
    up = np.cross(n, side)
    return place, back, n, (n, *(unit(n + SLANT * (c * side + s * up)) for c, s in ((1, 0), (-1, 0), (0, 1), (0, -1))))


def sunk(skin: np.ndarray, normal: np.ndarray, cloth: np.ndarray) -> np.ndarray:
    """The skin's points again, those under ``cloth`` (triangles, n x 3 x 3) deeper. Points at one place stay at one place."""
    place, back, n, looks = places(skin, normal)
    covered = np.ones(len(place), bool)
    for w in looks:
        covered[covered] = hits(place[covered] - BELOW * n[covered], w[covered], OVER + BELOW, cloth)
    bare = place[~covered]
    if not len(bare) or not covered.any():
        return skin
    far = np.concatenate([np.sqrt(((p[:, None] - bare[None]) ** 2).sum(-1)).min(1) for p in np.array_split(place[covered], max(1, covered.sum() // 500))])
    place = place.copy()
    place[covered] -= (DEEP * np.clip(far / WAY, 0, 1))[:, None] * n[covered]
    return np.where(covered[back][:, None], place[back], skin)


def waist(skin: np.ndarray, normal: np.ndarray, tops: list[np.ndarray], bottoms: list[np.ndarray], alone: list[np.ndarray] = ()) -> np.ndarray:
    """The body's points again, round the waist deeper where each of ``tops`` with each of ``bottoms``, and each of ``alone``, covers it (triangles)."""
    place, back, n, looks = places(skin, normal)
    edge = [max(t[..., 1].max() for t in bottoms), min(t[..., 1].max() for t in bottoms)]
    # (A band dips in front: its lowest edge, looked for all round.)
    for t in bottoms:
        p = t.reshape(-1, 3)
        way = np.floor((np.arctan2(p[:, 0], p[:, 2]) + np.pi) / (2 * np.pi) * 24).astype(int) % 24
        edge[1] = min(edge[1], *(p[way == w, 1].max() for w in np.unique(way)))
    high = np.minimum((place[:, 1] - edge[1] + LOWER) / EASE, (edge[0] + HIGHER - place[:, 1]) / EASE).clip(0, 1)
    at = np.flatnonzero(high > 0)
    near = lambda t: t[(t[..., 1].max(1) > edge[1] - LOWER - OVER) & (t[..., 1].min(1) < edge[0] + HIGHER + OVER)]  # noqa: E731
    tops, bottoms, alone = ([near(t) for t in kind] for kind in (tops, bottoms, alone))
    over = [[np.stack([hits(place[at] - BELOW * n[at], w[at], OVER + BELOW, t) for w in looks]) for t in kind] for kind in (tops, bottoms, alone)]
    covered = np.ones(len(at), bool)
    for a in over[0]:
        for b in over[1]:
            covered &= (a | b).all(0)
    for a in over[2]:
        covered &= a.all(0)
    place = place.copy()
    bare = place[at[~covered]]
    at, far = at[covered], np.ones(covered.sum())
    if len(bare):
        far = np.sqrt(((place[at][:, None] - bare[None]) ** 2).sum(-1)).min(1) / WAY
    place[at] -= (WAIST * high[at] * far.clip(0, 1))[:, None] * n[at]
    moved = np.zeros(len(place), bool)
    moved[at] = True
    return np.where(moved[back][:, None], place[back], skin)


def put(j: dict, blob: bytearray, at: dict, new: np.ndarray) -> None:
    """These points in place of a mesh's own."""
    a = j["accessors"][at["POSITION"]]
    v = j["bufferViews"][a["bufferView"]]
    k, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride", 0) or 12
    for i, row in enumerate(new):
        blob[k + i * step:k + i * step + 12] = row.tobytes()
    a["min"], a["max"] = new.min(0).tolist(), new.max(0).tolist()


def player(ready: Path) -> None:
    """Both bodies of ``ready`` mended where they lie."""
    def worn(path: Path) -> np.ndarray:
        j, blob = read(path)
        return np.concatenate([numbers(j, blob, q["attributes"]["POSITION"])[numbers(j, blob, q["indices"]).reshape(-1, 3).astype(int)].astype(float) for m in j["meshes"] for q in m["primitives"]])
    for sex in ("male", "female"):
        tops, bottoms, alone = ([worn(p) for n in names if (p := ready / f"{sex}__{n}.glb").exists()] for names in (TOPS, BOTTOMS, ALONE))
        path = ready / f"{sex}_player_01.glb"
        j, blob = read(path)
        out = bytearray(blob)
        for q in (q for m in j["meshes"] for q in m["primitives"] if j["materials"][q["material"]]["name"] == "human_body"):
            p, n = (numbers(j, blob, q["attributes"][k]).astype(float) for k in ("POSITION", "NORMAL"))
            new = waist(p, n, tops, bottoms, alone).astype("<f4")
            put(j, out, q["attributes"], new)
            d = np.linalg.norm(new - p, axis=1)
            print(f"{sex}: {(d > 1e-4).sum()} points of the waist deeper, {100 * d.max():.1f} cm at most, from {100 * p[d > 1e-4, 1].min():.0f} to {100 * p[d > 1e-4, 1].max():.0f} cm up", flush=True)
        write(path, j, bytes(out))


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
        put(j, out, at, new)
    write(path, j, bytes(out))
    return moved / all_


if __name__ == "__main__":
    if sys.argv[1:2] == ["--player"]:
        player(Path(sys.argv[2]))
        sys.exit()
    for name in sys.argv[1:]:
        if (r := mend(Path(name))) is not None:
            print(f"{Path(name).stem}: {100 * r:.0f} % of the skin lies deeper", flush=True)
