"""The streets' paint of a finished city, always loaded (docs/203): in the editor, headless, with

    KERBSIDE_LEVEL   the map
    KERBSIDE_PAINT   a JSON list of the actors' packages (``python3 tools/unreal/paint_kept.py <the map's actor folder> <out.json>``
                     writes it: opening all forty thousand actors to find six hundred would take the Mac's memory)

An import made since docs/203 does this by itself (streaming_setup.py assign). The ground's material is brought up to
date at the same time, so that the far ground takes the paint. Nothing is moved, drawn or taken out.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

try:
    import unreal
except ImportError:
    unreal = None


def painted(actor: bytes) -> bool:
    """Whether an actor's file is of paint: only paint writes into the ground's texture and is drawn nowhere else."""
    return b"RVT_KerbsideGroundRanked" in actor and b"VirtualTextureRenderPassType" in actor


def packages(folder: Path) -> list[str]:
    """The packages of the paint among a map's external actors."""
    content = next(p for p in folder.resolve().parents if p.name == "Content")
    return sorted(f"/Game/{p.resolve().relative_to(content).with_suffix('')}" for p in folder.rglob("*.uasset") if painted(p.read_bytes()))


def keep() -> dict:
    here = str(Path(__file__).resolve().parent)
    if here not in sys.path:
        sys.path.insert(0, here)
    import ground_setup
    level, wanted = os.environ["KERBSIDE_LEVEL"], set(json.loads(Path(os.environ["KERBSIDE_PAINT"]).read_text()))
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    world = unreal.WorldPartitionBlueprintLibrary
    known = world.get_actor_descs()
    mine = [d.get_editor_property("guid") for d in (known[1] if isinstance(known, tuple) else known)
            if str(d.get_editor_property("actor_package")) in wanted]
    if len(mine) != len(wanted):
        raise RuntimeError(f"{len(mine)} of {len(wanted)} painted actors are in the map: the list is not this map's")
    world.load_actors(mine)
    done = {"asked": len(wanted), "kept": 0, "already": 0}
    never = unreal.RuntimeVirtualTextureMainPassType.NEVER
    for actor in actors.get_all_level_actors():
        if actor.get_package().get_name() not in wanted:
            continue
        component = actor.get_component_by_class(unreal.StaticMeshComponent)
        if not component or component.get_editor_property("virtual_texture_render_pass_type") != never:
            raise RuntimeError(f"{actor.get_actor_label()} is not paint")
        if not actor.get_editor_property("is_spatially_loaded"):
            done["already"] += 1
            continue
        actor.modify()
        actor.set_editor_property("is_spatially_loaded", False)
        done["kept"] += 1
    if done["kept"] + done["already"] != done["asked"]:
        raise RuntimeError(f"{done}")
    if not levels.save_current_level():
        raise RuntimeError(f"saving {level} failed")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    ground = unreal.EditorAssetLibrary.load_asset(f"{ground_setup.FOLDER}/{ground_setup.GROUND_MASTER}")
    ground_setup.renewed(ground, {ground_setup.GROUND_NOTE: ground_setup.GROUND_HLSL})
    return done


if __name__ == "__main__" and unreal is None:
    Path(sys.argv[2]).write_text(json.dumps(found := packages(Path(sys.argv[1]))) + "\n")
    print(len(found), "painted actors")
elif __name__ == "__main__":
    said = keep()
    if out := os.environ.get("KERBSIDE_KEPT"):
        Path(out).write_text(json.dumps(said) + "\n")
    unreal.log_warning(f"KERBSIDE PAINT KEPT {json.dumps(said)}")
