"""The bay of a finished map laid again, without importing the city: what water the imports left there
is taken up (they gave Unreal's ocean the bay's outline, which it takes for an island, so the bay itself
was never drawn), then one zone and one ocean with waves (water_setup.lay_bay).

    KERBSIDE_MAP=/Game/KerbsideRuntime/Maps/City_r1223d UnrealEditor-Cmd ... -script=tools/unreal/bay_setup.py
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

SEA_Y = -0.022
OLD = ("Kerbside bay", "Kerbside water zone", "Kerbside pond")


def main() -> None:
    if (here := str(Path(__file__).resolve().parent)) not in sys.path:
        sys.path.insert(0, here)
    import unreal
    import water_setup
    level = os.environ["KERBSIDE_MAP"]
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    lib.load_actors([d.get_editor_property("guid") for d in (known[1] if isinstance(known, tuple) else known)
                     if str(d.get_editor_property("label")).startswith(OLD)])
    gone, kept = [], []
    for actor in actors.get_all_level_actors():
        label = str(actor.get_actor_label())
        if not label.startswith(OLD):
            continue
        at, half = actor.get_actor_bounds(False)
        unreal.log(f"Kerbside bay: {label} at {actor.get_actor_location()}, bounds {at} half {half}")
        # (A pond of the city's own, above the sea or away from the shore, stays.)
        pond = label.startswith("Kerbside pond")
        if pond and not (abs(actor.get_actor_location().z - SEA_Y * 100) < 5 and water_setup.in_bay(at.x / 100, at.y / 100)):
            kept.append(label)
            continue
        gone.append(label)
        actors.destroy_actor(actor)
    water = water_setup.Water({}, Path("."))
    zone = water.lay_zone(actors, water_setup.BAY, SEA_Y)
    bay = water.lay_bay(actors, SEA_Y, zone)
    for actor in (zone, bay):
        actor.set_editor_property("is_spatially_loaded", False)
    at, half = bay.get_actor_bounds(False)
    unreal.log(f"Kerbside bay: now at {at} half {half}, waves at most {water.counts.get('max_wave_cm')} cm")
    if not levels.save_current_level():
        raise RuntimeError(f"saving {level} failed")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    unreal.log_warning(f"KERBSIDE BAY laid; taken up {gone}; ponds kept {kept}; waves at most {water.counts.get('max_wave_cm')} cm; drawn by {zone.get_name()}")


if __name__ == "__main__":
    main()
