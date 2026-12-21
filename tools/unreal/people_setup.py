"""The live city's people in the app's own bodies (build_crowd_outfits.mjs), not Epic's mannequins.

Imports each outfit (``build/unreal-crowd/<sex>_<nn>.glb``: the app's MakeHuman body dressed,
with its Idle, Walk and Run clips) into ``/Game/KerbsideRuntime/People/<name>/`` and names its
clips ``Idle``, ``Walk`` and ``Run`` there, which AKerbsideLiveCity plays (a body with its own
clips walks on them; a mannequin keeps the walker's animation Blueprint). Writes
``Saved/KerbsideValidation/people.json``; live_city_setup.write_config lists the bodies as the
live city's PeopleMeshes.

Run in the editor:  UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script=people_setup.py
(setup_world.py calls ``import_people()`` when it places the live city).
"""

from __future__ import annotations

import json
import os
from pathlib import Path

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUTFITS = Path(os.environ.get("KERBSIDE_CROWD_OUTFITS", ROOT / "build/unreal-crowd"))
FOLDER = "/Game/KerbsideRuntime/People"
CLIPS = ("Idle", "Walk", "Run")


def outfit_files(folder: Path = OUTFITS) -> list[Path]:
    return sorted(folder.glob("*_[0-9][0-9].glb"))


def clip_of(name: str) -> str | None:
    """Which of the body's clips an imported animation is (Interchange names it after the clip,
    often with the mesh's name before it)."""
    low = name.lower()
    for clip in CLIPS:
        if low == clip.lower() or low.endswith("_" + clip.lower()) or low.endswith(clip.lower()):
            return clip
    return None


def report_path() -> Path:
    return Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/people.json"


def import_outfit(path: Path) -> dict | None:
    folder = f"{FOLDER}/{path.stem}"
    lib = unreal.EditorAssetLibrary
    if not lib.does_directory_exist(folder) or not lib.list_assets(folder, recursive=True):
        task = unreal.AssetImportTask()
        task.filename = str(path)
        task.destination_path = folder
        task.automated = True
        task.replace_existing = True
        task.save = True
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    mesh, clips = None, {}
    for asset_path in lib.list_assets(folder, recursive=True):
        asset = lib.load_asset(asset_path)
        if isinstance(asset, unreal.SkeletalMesh) and mesh is None:
            mesh = asset
        elif isinstance(asset, unreal.AnimSequence):
            clip = clip_of(asset.get_name())
            if clip and clip not in clips:
                want = f"{folder}/{clip}"
                if asset.get_path_name().split(".")[0] != want and not lib.does_asset_exist(want):
                    lib.rename_asset(asset.get_path_name().split(".")[0], want)
                clips[clip] = f"{want}.{clip}"
    if mesh is None:
        unreal.log_warning(f"Kerbside people: no body in {path.name}")
        return None
    return {"name": path.stem, "sex": path.stem.split("_")[0], "mesh": mesh.get_path_name(), "clips": clips}


def import_people() -> list[dict]:
    people = [p for p in (import_outfit(f) for f in outfit_files()) if p]
    report = report_path()
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps({"people": people}, indent=1))
    unreal.log(f"Kerbside people: {len(people)} bodies with their clips")
    return people


def people_meshes(saved: Path) -> list[str]:
    """The bodies people_setup imported (its report), for the live city's config; [] if none."""
    path = saved / "KerbsideValidation/people.json"
    try:
        return [p["mesh"] for p in json.loads(path.read_text())["people"] if len(p.get("clips", {})) >= 2]
    except (OSError, ValueError, KeyError):
        return []


if __name__ == "__main__" and unreal is not None:
    import_people()
