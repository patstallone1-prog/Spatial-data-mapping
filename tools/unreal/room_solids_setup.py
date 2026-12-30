"""What stands in the rooms made solid in Unreal (docs/193-rooms-you-walk-in.md).

The exporter lists each building's furniture as boxes in its tile's doors file ("stands", tools/unreal/room_solids.mjs).
One AKerbsideRoomSolids a tile holds them, a component a building, streamed with the rooms; nothing of it is drawn.

Run by the importer with a tile's doors, or by itself over a map already made, from a newer export's doors files:

    KERBSIDE_LEVEL=/Game/... KERBSIDE_TILES="-8:-3;0:-2" KERBSIDE_STANDS=<folder of tile_x_z.json> <editor> -run=pythonscript -script=...

By itself it also judges the hung doors again by that export (a door shut by its shop's own sign opens), and lets
whoever walks through the shops' signs, as the catalogue has it.
"""

from __future__ import annotations

import json
import os
import re
import sys
from math import degrees
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

import doors_setup  # noqa: E402

SCHEMA = doors_setup.SCHEMA


def label_of(tile: dict) -> str:
    """(As a tile's rooms are named, so it streams with them and goes when they are made over.)"""
    return f"Kerbside rooms {tile['ix']},{tile['iz']} — solids"


def boxes_of(building: dict) -> list[float]:
    """A building's boxes as AddBuilding takes them: x, y, z and the whole size, cm, Unreal's way round."""
    out: list[float] = []
    for x, y, z, wide, high, deep in building["boxes"]:
        out += [*doors_setup.cm([x, y, z]), wide * 100.0, deep * 100.0, high * 100.0]
    return out


def place(actors, streaming, tile: dict, data: dict | None) -> int:
    """A tile's furniture made solid. Returns how many boxes."""
    stands = (data or {}).get("stands") or {}
    if not stands:
        return 0
    import streaming_setup
    actor = actors.spawn_actor_from_class(unreal.KerbsideRoomSolids, unreal.Vector(0, 0, 0))
    actor.set_actor_label(label_of(tile))
    actor.set_folder_path("Kerbside/Rooms")
    count = 0
    for building in stands.values():
        got = actor.add_building(boxes_of(building), degrees(building["yaw"]))
        if got != len(building["boxes"]):
            raise RuntimeError(f"{label_of(tile)}: {got} of {len(building['boxes'])} boxes")
        count += got
    actor.set_editor_property("tags", [unreal.Name("kerbside.room_solids")])
    streaming.assign(actor, ["interior.furniture"], None, near_only=True, ring=streaming_setup.ROOMS_RING)
    return count


def tiles_of(text: str) -> list[dict]:
    return [dict(zip(("ix", "iz"), (int(v) for v in t.split(":")), strict=True)) for t in text.split(";") if t]


def is_sign(label: str, tile: dict) -> bool:
    """A tile's shop signs, by the actor's label ("Kerbside -8,-3 — hero_storefront_sign_12")."""
    return bool(re.match(rf"^Kerbside {tile['ix']},{tile['iz']} — (hero[_:]?)?storefront_sign(?![a-z])", label))


def over(level: str, tiles: list[dict], folder: Path) -> dict:
    import patch_tiles
    import streaming_setup
    files = {}
    for t in tiles:
        data = json.loads((folder / f"tile_{t['ix']}_{t['iz']}.json").read_text())
        if data.get("schema") != SCHEMA or "stands" not in data:
            raise ValueError(f"{t}: no furniture in its doors file; export again")
        files[t["ix"], t["iz"]] = data
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    solids, doors, signs = {label_of(t) for t in tiles}, {f"Kerbside {t['ix']},{t['iz']} — doors": t for t in tiles}, []
    wanted = [d for d in (known[1] if isinstance(known, tuple) else known)
              if (label := str(d.get_editor_property("label"))) in solids or label in doors or any(is_sign(label, t) for t in tiles)]
    lib.load_actors([d.get_editor_property("guid") for d in wanted])
    done = {"tiles": len(tiles), "boxes": 0, "signs": 0, "doors": 0, "changed": {}, "unknown": 0}
    gone = []
    for actor in list(actors.get_all_level_actors()):
        label = str(actor.get_actor_label())
        if label in solids:
            gone.append(actor)
        elif label in doors:
            t = doors[label]
            for row in files[t["ix"], t["iz"]]["doors"]:
                v = doors_setup.door_values(row)
                # (Python has a bool function's out value alone, and None where it said no.)
                changed = unreal.KerbsideRoomSolids.judge_door(actor, unreal.Vector(*v["at"]), unreal.Name(v["state"]), unreal.Vector(*v["ramp"]))
                done["doors"] += int(changed is not None)
                done["unknown"] += int(changed is None)
                if changed:
                    done["changed"][v["state"]] = done["changed"].get(v["state"], 0) + 1
        elif any(is_sign(label, t) for t in tiles):
            signs.append(actor)
    old = [str(d.get_editor_property("actor_package")) for d in wanted if str(d.get_editor_property("label")) in solids]
    if sum(int(actors.destroy_actor(a)) for a in gone) != len(old):
        raise RuntimeError("the old furniture could not be taken up")
    for actor in signs:
        actor.modify()
        actor.get_component_by_class(unreal.StaticMeshComponent).set_collision_profile_name("NoCollision")
        done["signs"] += 1
    streaming = streaming_setup.Streaming()
    for t in tiles:
        done["boxes"] += place(actors, streaming, t, files[t["ix"], t["iz"]])
    if not levels.save_current_level():
        raise RuntimeError(f"saving {level} failed")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    patch_tiles.forget(old, Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir())))
    return done


if __name__ == "__main__" and unreal is not None:
    unreal.log_warning("KERBSIDE STANDS " + json.dumps(over(os.environ["KERBSIDE_LEVEL"], tiles_of(os.environ["KERBSIDE_TILES"]), Path(os.environ["KERBSIDE_STANDS"]))))
