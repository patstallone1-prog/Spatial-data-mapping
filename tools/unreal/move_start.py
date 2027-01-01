"""The player's start of a finished map moved to where a new player's home is (docs/217), and nothing else changed.

    KERBSIDE_LEVEL=/Game/... KERBSIDE_START="<x> <y> <z> <yaw>" <editor> -run=pythonscript -script=.../move_start.py

Unreal centimetres and degrees; ``z`` is the walk's height, the start stands 95 cm over it, as setup_world.py puts it. The square
round it is what is read first; the game itself stands the player at their own door.
"""

from __future__ import annotations

import math
import os

try:
    import unreal
except ImportError:          # (the reading of the numbers is tested outside)
    unreal = None


def asked(text: str) -> tuple[float, float, float, float]:
    """The four numbers, or an error that says what is wrong with them."""
    got = [float(v) for v in text.split()]
    if len(got) != 4 or not all(math.isfinite(v) for v in got) or max(abs(v) for v in got[:2]) > 1e6 or not -2e3 < got[2] < 2e4:
        raise ValueError(f"not x y z yaw: {text!r}")
    return got[0], got[1], got[2], got[3]


def main() -> None:
    x, y, z, yaw = asked(os.environ["KERBSIDE_START"])
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(os.environ["KERBSIDE_LEVEL"]):
        raise RuntimeError("the map did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    descs = known[1] if isinstance(known, tuple) else known
    lib.load_actors([d.get_editor_property("guid") for d in descs if str(d.get_editor_property("label")).startswith("Kerbside — start")])
    here = [a for a in actors.get_all_level_actors() if isinstance(a, unreal.PlayerStart)]
    if len(here) != 1:
        raise RuntimeError(f"{len(here)} starts in the map, not one: nothing moved")
    start = here[0]
    was = start.get_actor_location()
    start.set_actor_location_and_rotation(unreal.Vector(x, y, z + 95.0), unreal.Rotator(pitch=0, yaw=yaw, roll=0), False, True)
    start.set_actor_label("Kerbside — start, outside a new player's home")
    if not unreal.EditorAssetLibrary.save_loaded_asset(start, only_if_is_dirty=False) and not levels.save_current_level():
        raise RuntimeError("the start could not be saved")
    unreal.log_warning(f"KERBSIDE START {was.x:.0f} {was.y:.0f} {was.z:.0f} -> {x:.0f} {y:.0f} {z + 95:.0f}, {yaw:.0f} degrees, {start.get_outermost().get_name()}")


if __name__ == "__main__" and unreal:
    main()
