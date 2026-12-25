"""The pistol's captured moves, on the Soldier's joints as the page's other takes are (docs/174): aim,
fire, reload, and the pistol held ready, from Quaternius's Universal Animation Library 1 (CC0 1.0),
retargeted by tools/avatars/build_moves.py. crime_models.mjs puts them on each of the city's bodies.

    Blender --background --python tools/unreal/pistol_moves.py -- <AnimationLibrary_Godot_Standard.gltf> <Soldier.glb> <out dir>
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "avatars"))
import build_moves as moves  # noqa: E402

library, soldier, out = (Path(a) for a in sys.argv[sys.argv.index("--") + 1:][:3])
moves.MOVES = {
    "Aim": ("ual1", "Pistol_Aim_Neutral", True),
    "Shoot": ("ual1", "Pistol_Shoot", False),
    "Reload": ("ual1", "Pistol_Reload", False),
    "PistolReady": ("ual1", "Pistol_Idle_Loop", True),
}
one = {}
_source = moves.source


def source(path, names, facing):
    """(Library 2 has none of these: library 1 stands in for it, read once.)"""
    if "lib" not in one:
        one["lib"] = _source(library, moves.UAL1_TO_MIXAMO, facing)
    return one["lib"]


moves.source = source
report = moves.build("pistol", soldier, library, library, out)
print("PISTOL MOVES", {k: (v["from"], v["duration_s"]) for k, v in report["moves"].items()}, report["bytes"])
