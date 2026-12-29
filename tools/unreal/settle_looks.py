"""What a city's models carry and nobody uses, taken off them (MEMORY-PLAN.md, changes 1 and 3).

The importer gives every model materials of its own; surfaces_setup.dress then puts a shared one over each where the
model stands. The model still names its own, so 7,500 materials that nobody sees are read in with the city, each with the
importer's notes on it. Here the model is given what it wears. What it looks like does not change, the map is not saved,
and the actors keep their materials as they are: only model files, and the few own materials still worn (glass), are written.

On the way: the importer's notes off both. Rooms keep their light shape (distance field), though they are kept out of that
lighting where they stand (setup_world.import_rooms): without it every room is built once more, 0.5 GB of Unreal's cache and
five minutes for each two squares (29 December), and little memory is won.

In the editor, headless, a few squares a run (it opens the squares' actors, and never gives all of that back):

    KERBSIDE_LEVEL=/Game/KerbsideRuntime/Maps/City_r1223d KERBSIDE_TILES="-8:-3" KERBSIDE_SETTLED=<report.json>
    KERBSIDE_KEEP=<folder>     each file as it was is copied there first; copied back, everything is as before
    KERBSIDE_LOOK_ONLY=1       counts, and writes nothing but the report
    KERBSIDE_ROOMS_RING=1      also puts the squares' rooms in the ring of their own (streaming_setup.ROOMS_RING), and the ring in
                               the map if it has none. This does write the map and the rooms' actors: copy both first.
    KERBSIDE_ROOM_SHAPES_OFF=1 takes the rooms' light shapes off all the same (11 squares had it, 28 and 29 December)
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sys
from pathlib import Path

# (Unreal's own Python does not look beside the script it runs: found here, before any work, not after it.)
if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)
import streaming_setup as streaming

try:
    import unreal
except ImportError:          # (the choosing is tested outside)
    unreal = None

#: The actors that hold a square's own models: its street, doors, rooms, street lines and edge strips.
LABEL = re.compile(r"^Kerbside (?:(rooms|street lines|edge wear) )?(-?\d+),(-?\d+)(?!\d)")
A_TIME = 400


def tiles_asked(text: str) -> set[tuple[int, int]]:
    return {(int(a), int(b)) for a, b in (t.split(":") for t in text.split(";") if t.strip())}


def square_of(label: str) -> tuple[int, int] | None:
    found = LABEL.match(label)
    return (int(found[2]), int(found[3])) if found else None


def is_room(label: str) -> bool:
    return label.startswith("Kerbside rooms ")


def own_model(path: str) -> bool:
    """A model that belongs to one place in the city (a shared one is worn differently from place to place)."""
    return "/Tiles/" in path


def agreed(worn: list[list[str | None]]) -> list[str | None]:
    """What a model is to be given, slot by slot, from what it wears in each place it stands: None where they differ."""
    if not worn or len({len(w) for w in worn}) != 1:
        return []
    return [slot[0] if len(set(slot)) == 1 else None for slot in zip(*worn, strict=True)]


def file_of(package: str, content: Path) -> Path:
    if not package.startswith("/Game/"):
        raise ValueError(f"{package} is not the project's own")
    return content / (package[len("/Game/"):] + ".uasset")


def keep(file: Path, content: Path, kept: Path) -> int:
    """The file as it is, once: a second run does not write over what the first one kept."""
    to = kept / file.relative_to(content)
    if to.exists():
        return 0
    to.parent.mkdir(parents=True, exist_ok=True)
    part = to.with_suffix(".part")
    shutil.copy2(file, part)
    if part.stat().st_size != file.stat().st_size:
        raise RuntimeError(f"{file} was not kept whole")
    part.rename(to)
    return to.stat().st_size


# ---- in the editor ------------------------------------------------------------------------


def has_notes(asset) -> bool:
    """The importer's own notes. (Unreal gives every model a small empty note of its plain kind when it is read in: not that.)"""
    noted = asset.get_editor_property("asset_import_data")
    return noted is not None and type(noted).__name__ != "AssetImportData"


def settle(mesh, worn: list, room: bool = False) -> dict:
    """One model given what it wears (``worn``: a material or None, by slot); says what changed. Not saved here."""
    slots, given = list(mesh.get_editor_property("static_materials")), 0
    for slot, material in zip(slots, worn, strict=False):
        if material is not None and slot.get_editor_property("material_interface") != material:
            slot.set_editor_property("material_interface", material)
            given += 1
    noted = has_notes(mesh)
    if noted:
        mesh.set_editor_property("asset_import_data", None)
    if room and not unreal.KerbsideWorldLibrary.leave_out_light_shape(mesh, not given):
        raise RuntimeError(f"{mesh.get_name()} keeps a light shape")
    if given:                # (all slots at once: one rebuild, not one a slot)
        mesh.set_editor_property("static_materials", slots)
    return {"given": given, "noted": int(noted)}


def ring_rooms(world_, actors_: list) -> int:
    """These rooms read in by the ring of their own, saved; the map given that ring first, if need be."""
    library = unreal.KerbsideStreamingLibrary
    wanted = f" ring {streaming.ROOMS_RING} {streaming.ROOMS_CELL_CM} {streaming.ROOMS_NEAR_CM}"
    if wanted not in library.describe_city(world_):
        if not library.set_up_ring(world_, streaming.ROOMS_RING, streaming.ROOMS_CELL_CM, streaming.ROOMS_NEAR_CM):
            raise RuntimeError("the map could not be given the ring of rooms")
        if not unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level() or wanted not in library.describe_city(world_):
            raise RuntimeError("the map with the ring of rooms was not saved")
    moved = []
    for actor in actors_:
        if str(actor.get_editor_property("runtime_grid")) != streaming.ROOMS_RING:
            actor.modify()
            actor.set_editor_property("runtime_grid", streaming.ROOMS_RING)
            moved.append(actor.get_package())
    if moved and not unreal.EditorLoadingAndSavingUtils.save_packages(moved, False):
        raise RuntimeError("the rooms' actors were not saved")
    return len(moved)


def path_of(thing) -> str | None:
    return thing.get_path_name() if thing else None


def main() -> dict:
    tiles, report = tiles_asked(os.environ["KERBSIDE_TILES"]), Path(os.environ["KERBSIDE_SETTLED"])
    look_only, shapes_off = os.environ.get("KERBSIDE_LOOK_ONLY") == "1", os.environ.get("KERBSIDE_ROOM_SHAPES_OFF") == "1"
    kept = None if look_only else Path(os.environ["KERBSIDE_KEEP"])
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(os.environ["KERBSIDE_LEVEL"]):
        raise RuntimeError("the map did not open")
    world, lib = unreal.WorldPartitionBlueprintLibrary, unreal.EditorAssetLibrary
    known = world.get_actor_descs()
    mine = [d.get_editor_property("guid") for d in (known[1] if isinstance(known, tuple) else known)
            if square_of(str(d.get_editor_property("label"))) in tiles]
    for at in range(0, len(mine), A_TIME):
        world.load_actors(mine[at:at + A_TIME])
    stands: dict[str, list] = {}
    rooms: set[str] = set()
    room_actors = []
    for actor in actors.get_all_level_actors():
        label = str(actor.get_actor_label())
        if square_of(label) not in tiles:
            continue
        if is_room(label):
            room_actors.append(actor)
        for component in actor.get_components_by_class(unreal.StaticMeshComponent):
            mesh = component.get_editor_property("static_mesh")
            if mesh and own_model(mesh.get_path_name()):
                stands.setdefault(mesh.get_path_name(), []).append(component)
                if is_room(label):
                    rooms.add(mesh.get_path_name())
    done = {"actors": len(mine), "models": len(stands), "rooms": len(rooms), "slots_given": 0, "notes_off": 0, "differ": 0,
            "own_worn": 0, "saved": 0, "kept_bytes": 0, "changed_look": []}
    own: dict[str, object] = {}

    def write(asset) -> None:
        if look_only:
            return
        done["kept_bytes"] += keep(file_of(asset.get_package().get_name(), content), content, kept)
        if not lib.save_loaded_asset(asset, only_if_is_dirty=False):
            raise RuntimeError(f"{asset.get_path_name()} was not saved")
        done["saved"] += 1

    for path, components in sorted(stands.items()):
        mesh = components[0].get_editor_property("static_mesh")
        count = len(mesh.get_editor_property("static_materials"))
        before = [[path_of(c.get_material(i)) for i in range(count)] for c in components]
        give = agreed(before)
        done["differ"] += sum(1 for slot in zip(*before, strict=True) if len(set(slot)) > 1)
        worn = [components[0].get_material(i) if name else None for i, name in enumerate(give)]
        for material in worn:
            if material and own_model(material.get_path_name()):
                own[material.get_path_name()] = material
        if look_only:
            slots = mesh.get_editor_property("static_materials")
            done["slots_given"] += sum(1 for s, m in zip(slots, worn, strict=False) if m and s.material_interface != m)
            done["notes_off"] += int(has_notes(mesh))
            continue
        told = settle(mesh, worn, shapes_off and path in rooms)
        after = [[path_of(c.get_material(i)) for i in range(count)] for c in components]
        if after != before:
            done["changed_look"].append(path)
            raise RuntimeError(f"{path} would look different: {before} -> {after}")
        done["slots_given"] += told["given"]
        done["notes_off"] += told["noted"]
        if told["given"] or told["noted"]:       # (neither: done by an earlier run, and saved by it)
            write(mesh)
    for _, material in sorted(own.items()):
        done["own_worn"] += 1
        if not has_notes(material):
            continue
        done["notes_off"] += 1
        if not look_only:
            material.set_editor_property("asset_import_data", None)
            write(material)
    if os.environ.get("KERBSIDE_ROOMS_RING") == "1" and not look_only:
        done["ringed"] = ring_rooms(unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world(), room_actors)
    part = report.with_suffix(".part")          # (the report is there only when all of it was done)
    part.write_text(json.dumps(done, indent=1))
    part.rename(report)
    return done


if __name__ == "__main__" and unreal is not None:
    unreal.log_warning(f"KERBSIDE SETTLED {json.dumps(main())}")
