"""The coloured boxes that stood in for clothes in the shops of a city already imported, found and taken out.

Until docs/173 a clothes shop was exported with slabs on its rails and drums for mannequins. The export no
longer makes them (shop_rooms.mjs, ``wear: true``), and the game hangs the real clothes; this takes them out of
the tiles that were made before, with no new export:

* outside Unreal, ``python shop_stand_ins.py <export dir> <out.json>`` finds them in the tiles' rooms files, each
  by its own shape (a slab is 3 cm thick, 70 to 90 cm high, its middle 1.15 m up a floor; a mannequin is a pole,
  two drums and a ball on one axis), and writes the place of each;
* inside it, with ``KERBSIDE_STAND_INS=<out.json>`` and ``KERBSIDE_CITY=City_r1223d``, the triangles that lie in those
  places are taken out of the tiles' meshes and nothing else is touched. Done again, it finds none.
  A tile whose rooms a patch laid anew (``tile_-7_-2_rooms_fronts``) is cleared there: make the list from that export first.
  ``KERBSIDE_STAND_INS_KEEP``: a folder each mesh is copied to before it is changed.
"""

from __future__ import annotations

import json
import os
import shutil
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


def meshes_with(path: Path, boxes: list[dict]) -> list[dict]:
    """The meshes of a rooms file that have any of ``boxes`` in them: {triangles, low, high, gone, boxes: [which]}."""
    import numpy as np
    at, half, yaw = (np.array([b[k] for b in boxes]) for k in ("at", "half", "yaw"))
    half, out = half + SLACK, []
    for _, points, triangles in read_rooms(path):
        low, high = points.min(axis=0), points.max(axis=0)
        near = np.flatnonzero(np.all((at + 0.5 > low) & (at - 0.5 < high), axis=1))
        gone, which, v = np.zeros(len(triangles), bool), [], points[triangles]
        for k in near:
            d, c, s = v - at[k], np.cos(yaw[k]), np.sin(yaw[k])
            local = np.stack([d[..., 0] * c + d[..., 2] * s, d[..., 1], -d[..., 0] * s + d[..., 2] * c], axis=-1)
            inside = np.all(np.abs(local) <= half[k], axis=(1, 2))
            if inside.any():
                gone |= inside
                which.append(int(k))
        if which:
            # (What is left of it, to be known by when this is run again: a speck in the first box, if nothing is.)
            left = points[np.unique(triangles[~gone])] if not gone.all() else at[which[:1]]
            out.append({"after": [left.min(axis=0).round(4).tolist(), left.max(axis=0).round(4).tolist()], "triangles": len(triangles), "low": low.round(4).tolist(), "high": high.round(4).tolist(), "gone": int(gone.sum()), "boxes": which})
    return out


def main(export: Path, out: Path) -> dict:
    found = {}
    for path in sorted((export / "rooms").glob("tile_*.glb")):
        told = find(path)
        if told["slabs"] or told["mannequins"]:
            told["meshes"] = meshes_with(path, told["slabs"] + told["mannequins"])
            found[path.stem] = told
        print(f"{path.stem}: {len(told['slabs'])} slabs, {len(told['mannequins'])} mannequins", flush=True)
    out.write_text(json.dumps(found))
    return found


#: The ways round a tile's own axes (x, up, z in metres) may lie in Unreal's (cm).
FRAMES = {"xzy": lambda x, y, z: (x * 100, z * 100, y * 100), "zxy": lambda x, y, z: (z * 100, x * 100, y * 100), "-zxy": lambda x, y, z: (-z * 100, x * 100, y * 100), "x-zy": lambda x, y, z: (x * 100, -z * 100, y * 100)}


def frame_of(mesh: dict, low, high) -> str | None:
    """The way round in which a mesh of the file is the one Unreal has between ``low`` and ``high`` (cm)."""
    for name, turn in FRAMES.items():
        a, b = turn(*mesh["low"]), turn(*mesh["high"])
        if all(abs(min(p, q) - l) < 0.6 and abs(max(p, q) - h) < 0.6 for p, q, l, h in zip(a, b, low, high)):
            return name
    return None


def as_unreal(box: dict, frame: str) -> tuple[tuple, tuple, float]:
    """A box of the file as KerbsideMeshCuts.h takes it: middle, half, turn (degrees)."""
    import math
    turn = FRAMES[frame]
    way = turn(math.cos(box["yaw"]), 0.0, math.sin(box["yaw"]))
    return turn(*box["at"]), tuple((h + SLACK) * 100 for h in (box["half"][0], box["half"][2], box["half"][1])), math.degrees(math.atan2(way[1], way[0]))


def folders_of(tile: str, there: list[str]) -> list[str]:
    """Which of a city's folders hold a tile's rooms now: those a patch laid (``tile_-7_-2_rooms_fronts``), for the ones
    before it are taken up and only their files are left; or else the tile's own."""
    laid = sorted(f for f in there if f.startswith(f"{tile}_rooms_"))
    return laid or [f for f in there if f == f"{tile}_rooms"]


def take_out(found: dict, city: str) -> dict:
    """In Unreal: every stand-in out of the city's rooms; {folder: {meshes, triangles, missing}}. ``missing``: the sizes, in
    triangles, of the file's meshes that are not in the folder -- any at all, and the file is of another export."""
    import unreal
    lib, registry, done = unreal.EditorAssetLibrary, unreal.AssetRegistryHelpers.get_asset_registry(), {}
    base = f"/Game/KerbsideRuntime/Tiles/{city}"
    there = sorted({str(p).rsplit("/", 1)[1] for p in registry.get_sub_paths(base, False)})
    for tile, told in found.items():
        boxes = told["slabs"] + told["mannequins"]
        if not folders_of(tile, there):
            done[tile] = {"meshes": 0, "triangles": 0, "missing": [m["triangles"] for m in told["meshes"]]}
        for name in folders_of(tile, there):
            done[name] = clear_folder(unreal, lib, registry, f"{base}/{name}", told["meshes"], boxes)
    unreal.log_warning(f"Kerbside stand-ins: {json.dumps(done)}")
    if any(d["missing"] for d in done.values()):
        unreal.log_error("Kerbside stand-ins: some meshes were not found; is the list from the export these rooms came from?")
    return done


def clear_folder(unreal, lib, registry, folder: str, meshes: list[dict], boxes: list[dict]) -> dict:
    sizes: dict[tuple, list] = {}
    for data in registry.get_assets_by_path(folder, recursive=True):
        if str(data.asset_class_path.asset_name) == "StaticMesh":
            sizes.setdefault(tuple(sorted(int(v) for v in str(data.get_tag_value("ApproxSize") or "0x0x0").split("x"))), []).append(data)

    def look_for(low, high):
        want = sorted((h - l) * 100 for l, h in zip(low, high))
        for size, list_ in sizes.items():
            if any(abs(a - b) > 2 for a, b in zip(size, want)):
                continue
            for data in list_:
                asset = data.get_asset()
                box = asset.get_bounding_box()
                frame = frame_of({"low": low, "high": high}, box.min.to_tuple(), box.max.to_tuple())
                if frame:
                    return asset, frame
        return None

    count, taken, missing = 0, 0, []
    for mesh in meshes:
        hit = look_for(mesh["low"], mesh["high"]) or look_for(*mesh["after"])
        if not hit:
            missing.append(mesh["triangles"])
            continue
        asset, frame = hit
        places = [as_unreal(boxes[k], frame) for k in mesh["boxes"]]
        middles, halves, turns = [unreal.Vector(*p[0]) for p in places], [unreal.Vector(*p[1]) for p in places], [p[2] for p in places]
        # (The speck an emptied mesh keeps is no stand-in.)
        gone = unreal.KerbsideMeshCuts.take_out(asset, middles, halves, turns, True)
        if gone > 1:
            if keep := os.environ.get("KERBSIDE_STAND_INS_KEEP"):
                was = Path(unreal.SystemLibrary.get_system_path(asset))
                kept = Path(keep) / folder.rsplit("/", 1)[1] / was.name
                kept.parent.mkdir(parents=True, exist_ok=True)
                if not kept.exists():
                    shutil.copy2(was, kept)
            unreal.KerbsideMeshCuts.take_out(asset, middles, halves, turns, False)
            lib.save_loaded_asset(asset, only_if_is_dirty=False)
            taken += gone
        count += 1
        unreal.log_warning(f"Kerbside stand-ins: {asset.get_name()}: {gone} of {mesh['gone']} triangles")
    return {"meshes": count, "triangles": taken, "missing": missing}


if __name__ == "__main__" and os.environ.get("KERBSIDE_STAND_INS"):
    take_out(json.loads(Path(os.environ["KERBSIDE_STAND_INS"]).read_text()), os.environ.get("KERBSIDE_CITY", "City_r1223d"))
elif __name__ == "__main__" and len(sys.argv) == 3:
    main(Path(sys.argv[1]), Path(sys.argv[2]))
