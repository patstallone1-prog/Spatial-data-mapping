"""The coloured boxes that stood in for clothes in the shops of a city already imported, taken out of it (docs/173).

Until docs/173 a clothes shop was exported with slabs on its rails and drums for mannequins. The export no
longer makes them (shop_rooms.mjs, ``wear: true``), and the game hangs the real clothes; this takes them out of
rooms imported from an export made before, with no new export. Run in Unreal, it goes through the rooms' meshes
of ``KERBSIDE_STAND_INS`` (tiles, "-7:-2;-8:-2") in ``KERBSIDE_CITY`` and knows each stand-in by its own shape: a
slab is 3 cm thick and 70 to 90 cm high, in a row with others; a mannequin is a pole, two drums and a ball on
one axis. Those triangles go and nothing else is touched. Done again, it finds none.

A tile whose rooms a patch laid anew (``tile_-7_-2_rooms_fronts``) is cleared there; otherwise in its own ``tile_-7_-2_rooms``.
``KERBSIDE_STAND_INS_KEEP``: a folder each mesh is copied to before it is changed.
"""

from __future__ import annotations

import json
import math
import os
import shutil
from pathlib import Path

#: The tiles with clothes shops in them in the export of 23 December.
TILES = "-7:-2;-8:-2"
#: The two kinds' own measures (cm), from store-room.mjs storeFixtures: "rail" and "mannequin" (across, up, across).
SLAB_THICK, SLAB_HIGH, SLAB_LONG = 3.0, (69.0, 91.0), (20.0, 80.0)
DRUMS = ((3.0, 80.0, 3.0), (34.0, 55.0, 26.0), (30.0, 40.0, 24.0), (18.0, 22.0, 18.0))
#: A mannequin's height, from the floor, and what a corner may lie outside its box by.
TALL, SLACK = 176.0, 0.4


def slab_of(corners) -> dict | None:
    """The slab these corners (cm, z up) are: {at, half (thin, long, up), turn (degrees, of the thin way)}; None if they are none."""
    if len(corners) != 8:
        return None
    low, high = min(c[2] for c in corners), max(c[2] for c in corners)
    foot = [c for c in corners if c[2] - low < 0.1]
    if len(foot) != 4 or not SLAB_HIGH[0] <= high - low <= SLAB_HIGH[1]:
        return None
    thin, long = sorted(((c[0] - foot[0][0], c[1] - foot[0][1]) for c in foot[1:]), key=lambda v: math.hypot(*v))[:2]
    a, b = math.hypot(*thin), math.hypot(*long)
    if abs(a - SLAB_THICK) > 0.2 or not SLAB_LONG[0] <= b <= SLAB_LONG[1] or abs(thin[0] * long[0] + thin[1] * long[1]) > 0.02 * a * b:
        return None
    return {"at": [sum(c[k] for c in corners) / 8 for k in range(3)], "half": [a / 2, b / 2, (high - low) / 2], "turn": math.degrees(math.atan2(thin[1], thin[0]))}


def drum_of(corners) -> tuple[int, list[float]] | None:
    """Which of a mannequin's parts these corners are (its number in DRUMS), and its middle; or None."""
    if len(corners) < 20:
        return None
    low, high = ([f(c[k] for c in corners) for k in range(3)] for f in (min, max))
    x, y, z = (h - l for l, h in zip(low, high))
    for k, (w, up, d) in enumerate(DRUMS):
        # (Turned any way round: its two widths lie between the drum's own.)
        if abs(z - up) < 0.6 and min(w, d) * 0.93 <= min(x, y) and max(x, y) <= max(w, d) * 1.02:
            return k, [(l + h) / 2 for l, h in zip(low, high)]
    return None


def stand_ins(solids) -> list[dict]:
    """The boxes to clear, of all the solids of a tile's rooms: its slabs, those in a row, and its mannequins whole."""
    slabs, drums = [], []
    for corners in solids:
        if slab := slab_of(corners):
            slabs.append(slab)
        elif drum := drum_of(corners):
            drums.append(drum)
    beside = lambda a, b, far: math.hypot(a[0] - b[0], a[1] - b[1]) < far
    # (Slabs come in rows of a dozen and more; one alone is some other thing.)
    out = [s for s in slabs if sum(1 for q in slabs if abs(q["at"][2] - s["at"][2]) < 12 and beside(q["at"], s["at"], 60)) >= 5]
    for k, middle in drums:
        if k == 1 and {n for n, o in drums if beside(o, middle, 3) and abs(o[2] - middle[2]) < 90} == {0, 1, 2, 3}:
            # (The body's middle is 1.2 m up a figure of 1.76.)
            out.append({"at": [middle[0], middle[1], middle[2] - 120.0 + TALL / 2], "half": [18.0, 18.0, TALL / 2], "turn": 0.0})
    return out


def folders_of(tile: str, there: list[str]) -> list[str]:
    """Which of a city's folders hold a tile's rooms now: those a patch laid (``tile_-7_-2_rooms_fronts``), for the ones
    before it are taken up and only their files are left; or else the tile's own."""
    return sorted(f for f in there if f.startswith(f"{tile}_rooms_")) or [f for f in there if f == f"{tile}_rooms"]


def clear_folder(folder: str, keep: str | None) -> dict:
    """One folder of rooms: its stand-ins found, all of them, then taken out of whichever meshes hold them."""
    import unreal
    lib, cuts = unreal.EditorAssetLibrary, unreal.KerbsideMeshCuts
    solids, meshes = [], []
    for n, data in enumerate(unreal.AssetRegistryHelpers.get_asset_registry().get_assets_by_path(folder, recursive=True)):
        if str(data.asset_class_path.asset_name) != "StaticMesh":
            continue
        corners, counts = cuts.solids(data.get_asset(), 20.0, 91.0)
        at = 0
        for count in counts:
            solids.append([c.to_tuple() for c in corners[at:at + count]])
            at += count
        if counts:
            meshes.append(str(data.package_name))
        if n % 200 == 199:
            unreal.SystemLibrary.collect_garbage()
    boxes, changed, taken = stand_ins(solids), 0, 0
    middles, halves = [unreal.Vector(*b["at"]) for b in boxes], [unreal.Vector(*(h + SLACK for h in b["half"])) for b in boxes]
    turns = [b["turn"] for b in boxes]
    for path in meshes if boxes else ():
        mesh = lib.load_asset(path)
        if not cuts.take_out(mesh, middles, halves, turns, True):
            continue
        if keep:
            was = Path(unreal.SystemLibrary.get_system_path(mesh))
            kept = Path(keep) / folder.rsplit("/", 1)[1] / was.name
            kept.parent.mkdir(parents=True, exist_ok=True)
            if not kept.exists():
                shutil.copy2(was, kept)
        taken += cuts.take_out(mesh, middles, halves, turns, False)
        lib.save_loaded_asset(mesh, only_if_is_dirty=False)
        changed += 1
    return {"stand_ins": len(boxes), "meshes": changed, "triangles": taken}


def run(city: str, tiles: str = TILES, keep: str | None = None) -> dict:
    """In Unreal: every stand-in out of those tiles' rooms; {folder: {stand_ins, meshes, triangles}}."""
    import unreal
    base, done = f"/Game/KerbsideRuntime/Tiles/{city}", {}
    there = sorted({str(p).rsplit("/", 1)[1] for p in unreal.AssetRegistryHelpers.get_asset_registry().get_sub_paths(base, False)})
    for tile in (f"tile_{t.replace(':', '_')}" for t in tiles.split(";") if t):
        folders = folders_of(tile, there)
        if not folders:
            unreal.log_error(f"Kerbside stand-ins: {tile} has no rooms in {city}")
        for name in folders:
            done[name] = clear_folder(f"{base}/{name}", keep)
            unreal.log_warning(f"Kerbside stand-ins: {name}: {json.dumps(done[name])}")
    unreal.log_warning(f"Kerbside stand-ins: all {json.dumps(done)}")
    return done


if __name__ == "__main__" and os.environ.get("KERBSIDE_STAND_INS"):
    run(os.environ.get("KERBSIDE_CITY", "City_r1223d"), os.environ["KERBSIDE_STAND_INS"], os.environ.get("KERBSIDE_STAND_INS_KEEP"))
