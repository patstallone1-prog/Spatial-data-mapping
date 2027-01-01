"""Actors of a patch taken out of a finished map, each by its name, and nothing else (play test, 31 December 2026).

    KERBSIDE_LEVEL=/Game/... KERBSIDE_TAKE_OUT=names.json <editor> -run=pythonscript -script=.../take_out_actors.py

names.json: {"patch": "rails1", "labels": ["Kerbside rooms -8,-3 — stair_guard_1a2b...", ...]}
Each name must be that of exactly one actor, and that actor's model must lie in the patch's own folder; else nothing is taken out. The models' files stay.
"""

from __future__ import annotations

import collections
import json
import os
import sys
from pathlib import Path

if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)

try:
    import unreal
except ImportError:          # (the choosing is tested outside)
    unreal = None


def choose(labels: list[str], known: list[str]) -> list[str]:
    """What keeps those names from being taken out: asked twice, in the map not at all or more than once, or of nobody's square."""
    asked, there = collections.Counter(labels), collections.Counter(known)
    return ([] if labels else ["no names"]) + [f"asked {n} times: {q}" for q, n in asked.items() if n > 1] \
        + [f"{there[q]} in the map: {q}" for q in asked if there[q] != 1] + [f"no piece of a square: {q}" for q in asked if not q.startswith("Kerbside ") or " — " not in q]


def of_patch(path: str, patch: str) -> bool:
    """Whether a model lies in a folder that patch laid (``tile_-8_-3_rails1/``, ``tile_-8_-3_rooms_rails1/``)."""
    folder = path.split("/Tiles/", 1)[-1].split("/")[1:2]
    return bool(patch) and bool(folder) and folder[0].startswith("tile_") and folder[0].endswith(f"_{patch}")


def main() -> dict:
    import patch_tiles
    ask = json.loads(Path(os.environ["KERBSIDE_TAKE_OUT"]).read_text())
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(os.environ["KERBSIDE_LEVEL"]):
        raise RuntimeError("the map did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    descs = known[1] if isinstance(known, tuple) else known
    if wrong := choose(ask["labels"], [str(d.get_editor_property("label")) for d in descs]):
        raise RuntimeError(f"nothing taken out: {wrong[:5]}")
    want = set(ask["labels"])
    mine = [d for d in descs if str(d.get_editor_property("label")) in want]
    lib.load_actors([d.get_editor_property("guid") for d in mine])
    here = [a for a in actors.get_all_level_actors() if str(a.get_actor_label()) in want]
    paths = {str(a.get_actor_label()): a.static_mesh_component.static_mesh.get_path_name() for a in here if isinstance(a, unreal.StaticMeshActor)}
    if len(here) != len(want) or len(paths) != len(want) or (others := [q for q, p in paths.items() if not of_patch(p, ask["patch"])]):
        raise RuntimeError(f"nothing taken out: {len(here)} of {len(want)} opened, {len(paths)} are models, of another folder: {others[:3] if len(paths) == len(want) else '?'}")
    packages = [str(d.get_editor_property("actor_package")) for d in mine]
    gone = sum(int(actors.destroy_actor(a)) for a in here)
    if gone != len(want):
        raise RuntimeError(f"{gone} of {len(want)} went: not saved")
    if not levels.save_current_level():
        raise RuntimeError("the map was not saved")
    left = patch_tiles.forget(packages, Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir())))
    return {"patch": ask["patch"], "taken_out": gone, "files": left}


if __name__ == "__main__" and unreal is not None:
    unreal.log_warning("KERBSIDE TAKEN OUT " + json.dumps(main()))
