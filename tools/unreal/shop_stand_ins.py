"""The coloured boxes that stood in for clothes in the shops of a city already imported, found and taken out.

Until docs/173 a clothes shop was exported with slabs on its rails and drums for mannequins. The export no
longer makes them (shop_rooms.mjs, ``wear: true``), and the game hangs the real clothes; this takes them out of
the tiles that were made before, with no new export:

* outside Unreal, ``python shop_stand_ins.py <export dir> <out.json>`` finds them in the tiles' rooms files, each
  by its own shape (a slab is 3 cm thick, 70 to 90 cm high, its middle 1.15 m up a floor; a mannequin is a pole,
  two drums and a ball on one axis), and writes the place of each;
* inside it, with ``KERBSIDE_STAND_INS=<out.json>`` and ``KERBSIDE_CITY=City_r1223d``, the triangles that lie in those
  places are taken out of the tiles' meshes and nothing else is touched. Done again, it finds none.
"""

from __future__ import annotations

import json
import os
import struct
import sys
from pathlib import Path

#: The two kinds' own measures (m), from store-room.mjs storeFixtures: "rail" and "mannequin".
SLAB_THICK, SLAB_HIGH = 0.03, (0.69, 0.91)
DRUMS = ((0.03, 0.8, 0.03), (0.34, 0.55, 0.26), (0.3, 0.4, 0.24), (0.18, 0.22, 0.18))
#: What a corner may lie outside its box by, and still be of it.
SLACK = 0.004


def read_rooms(path: Path):
    """Each mesh of a rooms file: (its positions in the page's metres, its triangles)."""
    import numpy as np
    with open(path, "rb") as f:
        head = f.read(20)
        long = struct.unpack("<I", head[12:16])[0]
        doc = json.loads(f.read(long))
        f.read(8)
        blob = f.read()
    kinds = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}

    def read(index, wide):
        a = doc["accessors"][index]
        view = doc["bufferViews"][a["bufferView"]]
        at = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        kind = np.dtype(kinds[a["componentType"]])
        step = view.get("byteStride") or kind.itemsize * wide
        raw = np.frombuffer(blob, np.uint8, count=(a["count"] - 1) * step + kind.itemsize * wide, offset=at)
        rows = np.lib.stride_tricks.as_strided(raw, (a["count"], kind.itemsize * wide), (step, 1))
        return np.ascontiguousarray(rows).view(kind).reshape(a["count"], wide)

    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            yield node.get("name", ""), read(prim["attributes"]["POSITION"], 3).astype(float), read(prim["indices"], 1).reshape(-1, 3).astype(int)


def solids(points, triangles):
    """The separate solids of a mesh, each as its own corners (a corner's copies made one)."""
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    keys, one = np.unique(np.round(points, 4), axis=0, return_inverse=True)
    t = one.reshape(-1)[triangles]
    n = len(keys)
    links = coo_matrix((np.ones(len(t) * 2), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), shape=(n, n))
    _, part = connected_components(links, directed=False)
    used = np.zeros(n, bool)
    used[t.ravel()] = True
    order = np.argsort(part, kind="stable")
    for ids in np.split(order, np.flatnonzero(np.diff(part[order])) + 1):
        ids = ids[used[ids]]
        if len(ids):
            yield keys[ids]


def box_of(corners):
    """An upright box round eight corners: {at, half, yaw} (half: thin, up, long; yaw of the thin way), or None if they are no box."""
    import numpy as np
    if len(corners) != 8:
        return None
    low, high = corners[:, 1].min(), corners[:, 1].max()
    foot = corners[np.abs(corners[:, 1] - low) < 1e-3][:, [0, 2]]
    if len(foot) != 4 or high - low < 1e-3:
        return None
    way = sorted((foot[1:] - foot[0]).tolist(), key=lambda v: v[0] ** 2 + v[1] ** 2)
    thin, long = np.array(way[0]), np.array(way[1])
    a, b = np.hypot(*thin), np.hypot(*long)
    if a < 1e-3 or abs(float(thin @ long)) > 2e-3 * max(1e-3, a * b) + 1e-4:
        return None
    middle = corners.mean(axis=0)
    return {"at": [round(float(v), 4) for v in middle], "half": [round(float(v) / 2, 4) for v in (a, high - low, b)], "yaw": round(float(np.arctan2(thin[1], thin[0])), 5)}


def is_slab(box) -> bool:
    """A flat slab of a rail's "clothes"."""
    return bool(box) and abs(box["half"][0] * 2 - SLAB_THICK) < 0.002 and SLAB_HIGH[0] <= box["half"][1] * 2 <= SLAB_HIGH[1] and 0.2 < box["half"][2] * 2 < 0.8


def drum_of(corners):
    """Which of a mannequin's parts these corners are (its number in DRUMS), and its middle; or None."""
    import numpy as np
    if len(corners) < 20:
        return None
    size, middle = corners.max(axis=0) - corners.min(axis=0), (corners.max(axis=0) + corners.min(axis=0)) / 2
    for k, (w, h, d) in enumerate(DRUMS):
        across = np.hypot(size[0], size[2])
        # (Turned any way round: its two widths lie between the drum's own.)
        if abs(size[1] - h) < 0.006 and min(w, d) * 0.93 <= min(size[0], size[2]) and max(size[0], size[2]) <= max(w, d) * 1.01 and across <= np.hypot(w, d) * 1.02:
            return k, middle
    return None


def find(path: Path) -> dict:
    """The stand-ins of a tile's rooms: {slabs: [box], mannequins: [{at, half, yaw}]}."""
    slabs, drums = [], []
    for _, points, triangles in read_rooms(path):
        for corners in solids(points, triangles):
            box = box_of(corners)
            if is_slab(box):
                slabs.append(box)
            elif (d := drum_of(corners)) is not None:
                drums.append(d)
    # (Slabs come in rows of a dozen and more; one alone is some other thing.)
    slabs = [s for s in slabs if sum(1 for q in slabs if abs(q["at"][1] - s["at"][1]) < 0.01 and (q["at"][0] - s["at"][0]) ** 2 + (q["at"][2] - s["at"][2]) ** 2 < 0.36) >= 5]
    people = []
    for k, m in drums:
        if k != 1:
            continue
        near = {q for q, o in drums if (o[0] - m[0]) ** 2 + (o[2] - m[2]) ** 2 < 1e-3 and abs(o[1] - m[1]) < 0.9}
        if near == {0, 1, 2, 3}:
            people.append({"at": [round(float(m[0]), 4), round(float(m[1]) - 1.2 + 0.88, 4), round(float(m[2]), 4)], "half": [0.18, 0.88, 0.18], "yaw": 0.0})
    return {"slabs": slabs, "mannequins": people}


def main(export: Path, out: Path) -> dict:
    found = {}
    for path in sorted((export / "rooms").glob("tile_*.glb")):
        told = find(path)
        if told["slabs"] or told["mannequins"]:
            found[path.stem] = told
        print(f"{path.stem}: {len(told['slabs'])} slabs, {len(told['mannequins'])} mannequins", flush=True)
    out.write_text(json.dumps(found))
    return found


if __name__ == "__main__" and "unreal" not in sys.modules and len(sys.argv) == 3:
    main(Path(sys.argv[1]), Path(sys.argv[2]))
