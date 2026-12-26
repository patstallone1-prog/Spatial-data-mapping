"""The plain baskets of an export made before docs/181, taken out of a city already imported.

The export no longer sends them (module 17, ``exportSkip``) and the game stands its own (KerbsideHoops.cpp). Run in
Unreal, this finds each old one by its post -- 3.5 m of cylinder where the map's court has it -- and takes out the
post, the arm, the board and the ring there; nothing else of the mesh is touched. Done again, it finds none.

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


def run(city: str, courts: list[dict], keep: str | None = None, count: bool = False) -> dict:
    import unreal
    lib, cuts, registry = unreal.EditorAssetLibrary, unreal.KerbsideMeshCuts, unreal.AssetRegistryHelpers.get_asset_registry()
    base, done, wanted = f"/Game/KerbsideRuntime/Tiles/{city}", {}, baskets(courts)
    # (A commandlet begins before the editor has listed its files: unasked, there were none here.)
    registry.scan_paths_synchronous([base], True)
    registry.wait_for_completion()
    for n, data in enumerate(registry.get_assets_by_path(base, recursive=True)):
        name, path = str(data.asset_name), str(data.package_name)
        # (They came with no name of their own, among a tile's odds and ends.)
        if str(data.asset_class_path.asset_name) != "StaticMesh" or "_rooms" in path or not name.startswith(("detail", "furniture_detail", "court")):
            continue
        mesh = data.get_asset()
        bounds = mesh.get_bounding_box()
        low, high = bounds.min, bounds.max
        near = [b for b in wanted if low.x - 20 < b["post"][0] < high.x + 20 and low.y - 20 < b["post"][1] < high.y + 20]
        if near and high.z - low.z > POST_HIGH - 5:
            corners, counts = cuts.solids(mesh, POST_HIGH - 4, POST_HIGH + 4)
            at, found = 0, []
            for c in counts:
                part = [v.to_tuple() for v in corners[at:at + c]]
                at += c
                x, y, foot = sum(v[0] for v in part) / c, sum(v[1] for v in part) / c, min(v[2] for v in part)
                found += [b for basket in near if math.hypot(basket["post"][0] - x, basket["post"][1] - y) < 25 for b in boxes(basket, foot)]
            if found:
                args = [unreal.Vector(*b[0]) for b in found], [unreal.Vector(*b[1]) for b in found], [b[2] for b in found]
                taken = cuts.take_out(mesh, *args, True)
                if taken and not count:
                    if keep:
                        was = Path(unreal.SystemLibrary.get_system_path(mesh))
                        kept = Path(keep) / path.split(f"{city}/", 1)[1].replace("/", "__")
                        kept.parent.mkdir(parents=True, exist_ok=True)
                        if not kept.exists():
                            shutil.copy2(was, kept)
                    cuts.take_out(mesh, *args, False)
                    lib.save_loaded_asset(mesh, only_if_is_dirty=False)
                done[path] = {"baskets": len(found) // 2, "triangles": taken}
        if n % 300 == 299:
            unreal.SystemLibrary.collect_garbage()
    unreal.log_warning(f"Kerbside old baskets: {json.dumps(done)}")
    return done


if __name__ == "__main__" and os.environ.get("KERBSIDE_HOOPS"):
    run(os.environ.get("KERBSIDE_CITY", "City_r1223d"), json.loads((Path(os.environ["KERBSIDE_HOOPS"]) / "unreal/courts.json").read_text()),
        os.environ.get("KERBSIDE_HOOPS_KEEP"), os.environ.get("KERBSIDE_HOOPS_COUNT") == "1")
