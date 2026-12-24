"""Bring an imported city's people and bay up to date without importing the city again.

The people (people_setup.py) and the bay's chop (water_setup.CHOP) are set at the end of an
import; when only they change, this redoes just them on the map:

* the people's folder is emptied and imported again from build/unreal-crowd (build it first:
  ``node tools/unreal/build_crowd_outfits.mjs --store build/unreal-crowd``), and the live city's
  PeopleMeshes rewritten in Config/DefaultGame.ini;
* each ocean body in the map gets the chop again (UKerbsideWaterWaves).

    UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script=tools/unreal/refresh_people_water.py
    (KERBSIDE_MAP=/Game/KerbsideRuntime/Maps/City_r1222q; default: the project's GameDefaultMap)
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))


def people_block(text: str, meshes: list[str], looks: list[str] | None = None) -> str:
    """DefaultGame.ini with the live city's PeopleMeshes lines replaced by `meshes`, and what they are
    seen in by `looks` (people_setup.looks_lines)."""
    lines = text.splitlines()
    out, placed = [], False
    for line in lines:
        if looks is not None and line[:1] in "+!" and line[1:].startswith("PeopleLooks="):
            continue
        if line.startswith("+PeopleMeshes=") or line.startswith("!PeopleMeshes="):
            if not placed:
                out.append("!PeopleMeshes=ClearArray")
                out.extend(f'+PeopleMeshes="{m}"' for m in meshes)
                out.extend(looks or [])
                placed = True
            continue
        out.append(line)
    if not placed:
        raise ValueError("no PeopleMeshes in the live city's block; import the city first")
    return "\n".join(out) + "\n"


def default_map(project_dir: Path) -> str:
    text = (project_dir / "Config/DefaultEngine.ini").read_text(errors="replace")
    found = re.findall(r"^GameDefaultMap=(\S+)$", text, flags=re.M)
    return found[-1].split(".")[0]


def main() -> None:
    import people_setup
    import water_setup

    import unreal
    project = Path(unreal.Paths.project_dir())
    lib = unreal.EditorAssetLibrary
    if lib.does_directory_exist(people_setup.FOLDER):
        lib.delete_directory(people_setup.FOLDER)
    people = people_setup.import_people()
    meshes = people_setup.people_meshes(Path(unreal.Paths.project_saved_dir()))
    config = project / "Config/DefaultGame.ini"
    config.write_text(people_block(config.read_text(), meshes, people_setup.looks_lines(people_setup.people_looks(Path(unreal.Paths.project_saved_dir())))))
    unreal.log(f"Kerbside refresh: {len(people)} people, {len(meshes)} in the live city")
    level = os.environ.get("KERBSIDE_MAP") or default_map(project)
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level(level)
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    water = water_setup.Water({}, project)
    oceans = [a for a in actors.get_all_level_actors() if isinstance(a, unreal.WaterBodyOcean)]
    for actor in oceans:
        water._chop(actor)
        unreal.log(f"Kerbside refresh: chop on {actor.get_actor_label()}, at most {water.counts.get('max_wave_cm')} cm")
    if not oceans:
        unreal.log_warning("Kerbside refresh: no ocean body loaded in the map; its chop is unchanged")
    # (A world-partitioned map keeps each actor in a package of its own: every changed one saved.)
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)


if __name__ == "__main__":
    main()
