"""The sidewalks' look brought up to ground_setup.py's in a city already built, without an import.

Run inside Unreal (-ExecutePythonScript). It writes only the ground's material and the looks made of it that carry
a sidewalk's squares: no map, no mesh, no actor. A kerb, a drive, the gutter strip and the road keep theirs.
The distant copies hold a picture of the old look until they are built again.
"""

import sys
from pathlib import Path

import unreal

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ground_setup as ground  # noqa: E402

master = unreal.load_asset(f"{ground.FOLDER}/{ground.GROUND_MASTER}")
assert master, "no ground material in this project"
ground.renewed(master, {ground.SQUARES_NOTE: ground.SQUARES_HLSL})
looks = [unreal.load_asset(p) for p in unreal.EditorAssetLibrary.list_assets(f"{ground.FOLDER}/Pictured", recursive=False)]
walks = [m for m in looks if isinstance(m, unreal.MaterialInstanceConstant) and m.get_name().endswith("_concrete_squares")]
newer = [m.get_name() for m in walks if ground.squares_renewed(m)]
mel = unreal.MaterialEditingLibrary
right = all(abs(mel.get_material_instance_scalar_parameter_value(m, "Detail") - ground.SQUARES_NEAR[3]) < 0.001 for m in walks)
unreal.log_warning(f"KERBSIDE SIDEWALK {len(looks)} looks, {len(walks)} with squares, {len(newer)} renewed, right={right}: {newer}")
