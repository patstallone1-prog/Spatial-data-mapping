"""What a home can be furnished with, brought into Unreal (docs/217-home-editor.md).

* each model of ``KERBSIDE_HOME_PIECES`` (tools/unreal/home_pieces.mjs writes that folder) as one static mesh
  ``/Game/KerbsideRuntime/Home/SM_<name>``, drawn with the same masters as the rooms' own furniture (surfaces_setup.py), lit
  indoors, Nanite where it is not see-through, with no collision: who walks is stopped by the boxes the city tells of;
* the rooms' masters once more, leaving out what was changed (surfaces_setup.py HOME_MASTERS), and a plain gray.

One already in is kept, so a run cut short goes on where it stopped; ``KERBSIDE_HOME_SECONDS`` is how long one run may take
(default 1500). It places nothing and changes no map.

    KERBSIDE_HOME_PIECES=<folder> UnrealEditor-Cmd <project> -run=pythonscript -script=tools/unreal/home_pieces_setup.py
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # (Unreal does not look beside the script it runs)

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
FOLDER = "/Game/KerbsideRuntime/Home"
LIST = ROOT / "tools/unreal/home-pieces.json"


def wanted(folder: Path, listed: Path = LIST) -> tuple[list[dict], list[str]]:
    """The models of the list that are in the folder ({file, mesh}), and the names of those that are not."""
    names = [p["mesh"] for p in json.loads(listed.read_text())["pieces"].values()]
    here = [{"file": folder / f"{n}.glb", "mesh": f"SM_{n}"} for n in names if (folder / f"{n}.glb").is_file()]
    return here, [n for n in names if not (folder / f"{n}.glb").is_file()]


def marked() -> dict[str, str]:
    """The masters whose kinds of mesh have to be written into them for a packaged game (material_flags.py)."""
    from live_city_setup import MATERIALS
    from play_setup import BOX_MATERIAL
    import surfaces_setup
    return {BOX_MATERIAL: f"{MATERIALS}/{BOX_MATERIAL}", **{name: f"{FOLDER}/{name}" for name in [*surfaces_setup.HOME_MASTERS, surfaces_setup.HOME_GRAY]}}


def bring_in(entry: dict, surfaces) -> bool:
    """One model. False: it was there."""
    import surfaces_setup
    from play_setup import _exists, _import
    lib, want, parts = unreal.EditorAssetLibrary, f"{FOLDER}/{entry['mesh']}", f"{FOLDER}/Parts/{entry['mesh']}"
    if _exists(want):
        return False
    if lib.does_directory_exist(parts):
        lib.delete_directory(parts)
    _import([(entry["file"], parts, entry["mesh"])])
    meshes = [a for a in (lib.load_asset(p) for p in lib.list_assets(parts, recursive=True)) if isinstance(a, unreal.StaticMesh)]
    if len(meshes) != 1:
        raise RuntimeError(f"{entry['file'].name} came in as {len(meshes)} meshes, not one")
    mesh, solid = meshes[0], True
    for i, slot in enumerate(mesh.get_editor_property("static_materials")):
        own = slot.material_interface
        if own is None or surfaces_setup.see_through(own, "furnishing"):   # (glass stays as it came)
            solid = solid and own is None
            continue
        mesh.set_material(i, surfaces.look(own, "furnishing", indoors=True)[0])
    if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, solid, 5, False, False) or not unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, False):
        raise RuntimeError(f"{entry['mesh']} could not be set up")
    if not lib.rename_asset(mesh.get_path_name().split(".")[0], want):
        raise RuntimeError(f"{want} was not made")
    lib.save_directory(parts, only_if_is_dirty=False, recursive=True)
    lib.save_asset(want, only_if_is_dirty=False)
    return True


def main() -> None:
    import material_flags
    import skins
    import surfaces_setup
    folder = Path(os.environ["KERBSIDE_HOME_PIECES"])
    until = time.monotonic() + float(os.environ.get("KERBSIDE_HOME_SECONDS", "1500"))
    here, missing = wanted(folder)
    surfaces = surfaces_setup.Surfaces()
    flat = next(iter(surfaces.reliefs.values()), None)
    weather = skins.ensure_pictures([skins.WEATHER], flat=True).get(skins.WEATHER)
    done = {"masters": surfaces_setup.home_masters(flat, weather), "made": 0, "kept": 0, "left": 0, "missing": missing[:20], "failed": []}
    for n, entry in enumerate(here):
        if time.monotonic() > until:
            done["left"] = len(here) - n
            break
        try:
            made = bring_in(entry, surfaces)
            done["made" if made else "kept"] += 1
        except Exception as problem:
            done["failed"].append(f"{entry['mesh']}: {problem}"[:200])
        if n % 40 == 39:
            unreal.SystemLibrary.collect_garbage()
    done["marked"] = [name for name, path in marked().items() if material_flags.mark(unreal.load_asset(path), material_flags.usages_for(path))]
    unreal.log_warning(f"Kerbside home: {json.dumps(done)}")


if __name__ == "__main__" and unreal is not None:
    main()
