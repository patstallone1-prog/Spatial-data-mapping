"""Hung doors and gates judged again over a finished map, and nothing else touched (docs/206-ways-in.md).

    KERBSIDE_LEVEL=/Game/... KERBSIDE_JUDGE=<doors.json> <editor> -run=pythonscript -script=.../judge_doors.py

doors.json: {"ix:iz": [{"id", "at": [x, y, z] (page metres), "state": "opens" | "no_way" | ..., "ramp": {out, y, top} | null}]}
(room_solids_setup.over judges every door of a square, and makes its furniture over as well.)
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

import doors_setup  # noqa: E402


def plan(data: dict) -> dict[str, list[tuple]]:
    """The doors to judge by the label of the actor that holds them: (id, place in cm, state, ramp in cm)."""
    out = {}
    for key, rows in data.items():
        ix, iz = (int(v) for v in key.split(":"))
        out[f"Kerbside {ix},{iz} — doors"] = [
            (r["id"], doors_setup.cm(r["at"]), r["state"],
             tuple(r["ramp"][k] * 100.0 for k in ("out", "y", "top")) if r.get("ramp") else (0.0, 0.0, 0.0)) for r in rows]
    return out


def judge(level: str, data: dict) -> dict:
    want = plan(data)
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    lib.load_actors([d.get_editor_property("guid") for d in (known[1] if isinstance(known, tuple) else known)
                     if str(d.get_editor_property("label")) in want])
    done = {"changed": [], "same": [], "unknown": []}
    seen = set()
    for actor in list(actors.get_all_level_actors()):
        label = str(actor.get_actor_label())
        if label not in want:
            continue
        seen.add(label)
        for name, at, state, ramp in want[label]:
            # (Python has a bool function's out value alone, and None where it said no.)
            got = unreal.KerbsideRoomSolids.judge_door(actor, unreal.Vector(*at), unreal.Name(state), unreal.Vector(*ramp))
            done["unknown" if got is None else "changed" if got else "same"].append(name)
    done["no_actor"] = sorted(set(want) - seen)
    if done["changed"]:
        if not levels.save_current_level():
            raise RuntimeError(f"saving {level} failed")
        unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    return done


if __name__ == "__main__" and unreal is not None:
    unreal.log_warning("KERBSIDE JUDGED " + json.dumps(judge(os.environ["KERBSIDE_LEVEL"], json.loads(Path(os.environ["KERBSIDE_JUDGE"]).read_text()))))
