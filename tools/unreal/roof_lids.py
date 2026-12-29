"""The top ceilings of a city already imported, let down clear of the roofs over them (docs/176-roofs-joined.md).

A house's top ceiling lay in its roof or just under it: a house with simple rooms had one flat sheet 6 cm below, a
house with full rooms a slab 15 cm thick whose upper face was at the roof's own height. From above the pale ceiling came
through in wedges. The page now keeps it lower (modules 25 and 26, docs/inferred-interiors/renderer.mjs); this does the
same to the rooms' meshes that are in, with no new export: a sheet goes down, a slab gets thin from above, so that no
ceiling looks different from its room. Model files alone are changed: no actor, no map.

In the editor, headless: ``KERBSIDE_LIDS`` (tiles, "-7:-3;-8:-2", or "all") in ``KERBSIDE_CITY``. ``KERBSIDE_LIDS_KEEP``:
a folder each file is copied to before it is changed. Done again, it finds none: a lid let down is written in the keep
folder's list. ``KERBSIDE_LIDS_COUNT=1`` only counts.
"""
from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

#: How far a lid is let down (cm); it hung 6 cm under the roof.
DOWN_CM = 15.0
#: A full room's ceiling slab is this thick (cm; a sub-floor is 14.5), and this much of it is left.
SLAB_CM, LEFT_CM = (14.8, 15.3), 1.0
#: A ceiling is this large at least (m2).
LEAST_M2 = 1.5
#: The page's ceiling paints (module 25 CEILING_NEUTRALS and ceilingMaterial), as they come in a mesh's vertex colours.
PAINTS = (0xEFE8DA, 0xF0ECE2, 0xE6DBC6, 0xF2EBDD, 0xE9DFCB, 0xECE4D4)


def linear(paint: int) -> tuple[float, float, float]:
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in ((paint >> shift & 255) / 255 for shift in (16, 8, 0)))


def ceiling_paint(colour) -> bool:
    return any(all(abs(a - b) <= 0.012 for a, b in zip(colour[:3], linear(p), strict=True)) for p in PAINTS)


def lids(sheets: list[dict]) -> list[tuple[int, float]]:
    """Which of a mesh's level sheets are top ceilings, and how far down each goes: [(number, cm)].

    A sheet: {z (cm), m2, colour, at (the middle of its outline's box, cm), top (nothing level lies over it in the mesh)}."""
    out = []
    for i, s in enumerate(sheets):
        if not s["top"] or s["m2"] < LEAST_M2:
            continue
        under = [s["z"] - q["z"] for q in sheets if SLAB_CM[0] <= s["z"] - q["z"] <= SLAB_CM[1]
                 and abs(q["m2"] - s["m2"]) <= 0.02 * s["m2"] and max(abs(a - b) for a, b in zip(q["at"], s["at"], strict=True)) <= 2.0
                 and max(abs(a - b) for a, b in zip(q["colour"][:3], s["colour"][:3], strict=True)) <= 0.012]
        if under:
            out.append((i, round(under[0] - LEFT_CM, 2)))
        elif ceiling_paint(s["colour"]):
            out.append((i, DOWN_CM))
    return out


# ---- in the editor ------------------------------------------------------------------------


def kept_as_it_was(mesh) -> tuple:
    """What building a mesh again must leave alone: its slots, in order, with their materials, and whether it has a
    distance field (docs of the settled squares: a room has none, on purpose)."""
    import unreal
    slots = [(str(m.material_slot_name), m.material_interface.get_path_name() if m.material_interface else None) for m in mesh.get_editor_property("static_materials")]
    build = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem).get_lod_build_settings(mesh, 0)
    return slots, build.get_editor_property("distance_field_resolution_scale"), mesh.get_editor_property("generate_mesh_distance_field")


def run(city: str, tiles: set[str] | None, keep: str | None, count: bool = False) -> dict:
    """Every top ceiling of those tiles' rooms (None: every tile) let down; what was done."""
    import unreal
    lib, cuts = unreal.EditorAssetLibrary, unreal.KerbsideMeshCuts
    base = f"/Game/KerbsideRuntime/Tiles/{city}"
    listed = Path(keep) / "lids-done.json" if keep else None
    done = set(json.loads(listed.read_text())) if listed and listed.exists() else set()
    found = [a for a in unreal.AssetRegistryHelpers.get_asset_registry().get_assets_by_path(base, recursive=True)
             if "/StaticMeshes/" in str(a.package_name) and str(a.asset_name).startswith("room_structure")]
    said = {"meshes": 0, "changed": 0, "lids": 0, "slabs": 0, "m2": 0, "already": 0}
    for n, data in enumerate(sorted(found, key=lambda a: str(a.package_name))):
        path = str(data.package_name)
        tile = path[len(base) + 1:].split("/")[0]
        if "_rooms" not in tile or (tiles is not None and tile.split("_rooms")[0] not in tiles):
            continue
        said["meshes"] += 1
        if path in done:
            said["already"] += 1
            continue
        mesh = lib.load_asset(path)
        m2, heights, top, colours, middles = cuts.levels(mesh, LEAST_M2)
        which = lids([{"z": heights[i], "at": (middles[i].x, middles[i].y), "m2": m2[i], "top": top[i], "colour": (colours[i].r, colours[i].g, colours[i].b)} for i in range(len(m2))])
        if which:
            said["lids"] += len(which)
            said["slabs"] += sum(cm != DOWN_CM for _, cm in which)
            said["m2"] += round(sum(m2[i] for i, _ in which))
            if not count:
                if keep:
                    was = Path(unreal.SystemLibrary.get_system_path(mesh))
                    kept = Path(keep) / tile / was.name
                    kept.parent.mkdir(parents=True, exist_ok=True)
                    if not kept.exists():
                        shutil.copy2(was, kept)
                before = kept_as_it_was(mesh)
                if not cuts.let_down(mesh, LEAST_M2, [i for i, _ in which], [cm for _, cm in which]):
                    raise RuntimeError(f"{path}: its ceiling did not move")
                if kept_as_it_was(mesh) != before:
                    raise RuntimeError(f"{path}: its slots or its light shape changed; not saved")
                if not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
                    raise RuntimeError(f"{path} was not saved")
                said["changed"] += 1
                done.add(path)
                if listed:
                    listed.write_text(json.dumps(sorted(done)))
        if n % 50 == 49:
            unreal.log_warning(f"KERBSIDE LIDS so far {json.dumps(said)}")
            unreal.SystemLibrary.collect_garbage()
    return said


def main() -> None:
    import unreal
    want = os.environ["KERBSIDE_LIDS"]
    tiles = None if want == "all" else {f"tile_{t.replace(':', '_')}" for t in want.split(";") if t}
    unreal.log_warning(f"KERBSIDE LIDS {json.dumps(run(os.environ.get('KERBSIDE_CITY', 'City_r1223d'), tiles, os.environ.get('KERBSIDE_LIDS_KEEP'), os.environ.get('KERBSIDE_LIDS_COUNT') == '1'))}")


if __name__ == "__main__" and os.environ.get("KERBSIDE_LIDS"):
    main()
