"""The plain baskets of an export made before docs/181, taken out of a city already imported.

The export no longer sends them (module 17, ``exportSkip``) and the game stands its own (KerbsideHoops.cpp). Run in
Unreal, this finds each old one by its post -- 3.5 m of cylinder where the map's court has it -- and takes out the
post, the arm, the board and the ring there, whichever mesh each is in; nothing else of a mesh is touched. Done again, it finds none.

``KERBSIDE_HOOPS``: the folder with ``unreal/courts.json`` (hoops_models.mjs). ``KERBSIDE_CITY``: the city's folder.
``KERBSIDE_HOOPS_KEEP``: where each mesh is copied before it is changed. ``KERBSIDE_HOOPS_COUNT=1``: only counted.
"""

from __future__ import annotations

import json
import math
import os
import shutil
from pathlib import Path

#: The page's own measures of them (module 17): the board this far in from the end, the post this far out of it.
BOARD_IN, POST_OUT, POST_HIGH = 120.0, 45.0, 350.0


def baskets(courts: list[dict]) -> list[dict]:
    """Every basket of the map: where its post and its board stand, and the way (degrees) from the one to the other."""
    out = []
    for c in courts:
        cos, sin = math.cos(math.radians(c["yaw"])), math.sin(math.radians(c["yaw"]))
        for end in c["ends"]:
            at = lambda d: (c["x"] + cos * d * end, c["y"] + sin * d * end)  # noqa: E731, B023
            out.append({"post": at(c["l"] / 2 + POST_OUT), "board": at(c["l"] / 2 - BOARD_IN), "turn": c["yaw"]})
    return out


def boxes(basket: dict, foot: float) -> list[tuple[tuple, tuple, float]]:
    """What to clear, once its post's foot is known: (middle, half, turn) of the post, and of all that is up on it."""
    (px, py), (bx, by) = basket["post"], basket["board"]
    long = math.hypot(px - bx, py - by)
    ux, uy = (bx - px) / long, (by - py) / long
    # From a little behind the post to a little past the ring, which is 40 cm before the board and 25 across.
    far = long + 40 + 27
    mid = (px + ux * (far - 14) / 2, py + uy * (far - 14) / 2)
    return [((px, py, foot + POST_HIGH / 2), (13, 13, POST_HIGH / 2 + 3), basket["turn"]),
            ((*mid, foot + 330), ((far + 14) / 2, 94, 62), basket["turn"])]


#: What they came in as: the ground's own cylinders (posts, arms), boxes (boards) and rings; a tile's odds and ends before that.
NAMES = ("ground_cylinder", "ground_box", "ground_torus", "ground_buffer", "detail")


def posts(corners: list[tuple], counts: list[int], wanted: list[dict]) -> list[tuple[dict, float]]:
    """Which baskets' posts are among these solids, each with the height of its foot."""
    out, at = [], 0
    for c in counts:
        part = corners[at:at + c]
        at += c
        x, y, foot = sum(v[0] for v in part) / c, sum(v[1] for v in part) / c, min(v[2] for v in part)
        out += [(basket, foot) for basket in wanted if math.hypot(basket["post"][0] - x, basket["post"][1] - y) < 40]
    return out


def run(city: str, courts: list[dict], keep: str | None = None, count: bool = False) -> dict:
    import unreal
    lib, cuts, registry = unreal.EditorAssetLibrary, unreal.KerbsideMeshCuts, unreal.AssetRegistryHelpers.get_asset_registry()
    base, wanted, meshes, found = f"/Game/KerbsideRuntime/Tiles/{city}", baskets(courts), [], []
    # (A commandlet begins before the editor has listed its files: unasked, there were none here.)
    registry.scan_paths_synchronous([base], True)
    registry.wait_for_completion()
    for data in registry.get_assets_by_path(base, recursive=True):
        path = str(data.package_name)
        if str(data.asset_class_path.asset_name) != "StaticMesh" or "_rooms" in path or not str(data.asset_name).startswith(NAMES):
            continue
        mesh = data.get_asset()
        bounds = mesh.get_bounding_box()
        low, high = bounds.min, bounds.max
        if any(low.x - 200 < b["post"][0] < high.x + 200 and low.y - 200 < b["post"][1] < high.y + 200 for b in wanted):
            meshes.append((path, mesh))
            corners, counts = cuts.solids(mesh, POST_HIGH - 15, POST_HIGH + 15)
            found += posts([v.to_tuple() for v in corners], list(counts), wanted)
    # The board and the ring are in other meshes than the post: every mesh there is asked for all of them.
    done = {"looked_in": len(meshes), "posts": len(found), "meshes": {}}
    cut = [b for basket, foot in found for b in boxes(basket, foot)]
    args = [unreal.Vector(*b[0]) for b in cut], [unreal.Vector(*b[1]) for b in cut], [b[2] for b in cut]
    for path, mesh in meshes if cut else ():
        taken = cuts.take_out(mesh, *args, True)
        if not taken:
            continue
        done["meshes"][path.split(f"{city}/", 1)[1]] = taken
        if count:
            continue
        if keep:
            kept = Path(keep) / (path.split(f"{city}/", 1)[1].replace("/", "__") + ".uasset")
            kept.parent.mkdir(parents=True, exist_ok=True)
            if not kept.exists():
                shutil.copy2(unreal.SystemLibrary.get_system_path(mesh), kept)
        cuts.take_out(mesh, *args, False)
        lib.save_loaded_asset(mesh, only_if_is_dirty=False)
    unreal.log_warning(f"Kerbside old baskets: {json.dumps(done)}")
    return done


if __name__ == "__main__" and os.environ.get("KERBSIDE_HOOPS"):
    run(os.environ.get("KERBSIDE_CITY", "City_r1223d"), json.loads((Path(os.environ["KERBSIDE_HOOPS"]) / "unreal/courts.json").read_text()),
        os.environ.get("KERBSIDE_HOOPS_KEEP"), os.environ.get("KERBSIDE_HOOPS_COUNT") == "1")
