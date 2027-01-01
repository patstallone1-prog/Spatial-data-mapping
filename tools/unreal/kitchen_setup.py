"""The kitchen the restaurant game is played in, brought into Unreal (docs/212-kitchen-in-unreal.md).

Each model named below, as one static mesh in ``/Game/KerbsideRuntime/Kitchen``: KayKit's Restaurant Bits by Kay Lousberg (CC0 1.0,
docs/interior-assets/CREDITS.md), which the city's interiors use already (docs/interior-assets/business-lowpoly). What stands where is the
helper's (server/live/kitchen-stage.mjs); the plates and the rest of the food are the shops' (goods_setup.py).

One already in is kept; ``KERBSIDE_KITCHEN_AGAIN=1`` makes all anew. The files are read where they are checked out, else out of git.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
FOLDER, FROM = "/Game/KerbsideRuntime/Kitchen", "docs/interior-assets/business-lowpoly"
MODELS = (
    "kay_cuttingboard", "kay_dishrack", "kay_food_ingredient_bun", "kay_food_ingredient_burger_cooked", "kay_food_ingredient_burger_trash",
    "kay_food_ingredient_burger_uncooked", "kay_food_ingredient_carrot", "kay_food_ingredient_carrot_pieces", "kay_food_ingredient_cheese",
    "kay_food_ingredient_cheese_chopped", "kay_food_ingredient_cheese_slice", "kay_food_ingredient_ham", "kay_food_ingredient_ham_cooked",
    "kay_food_ingredient_ham_trash", "kay_food_ingredient_lettuce", "kay_food_ingredient_lettuce_chopped", "kay_food_ingredient_lettuce_slice",
    "kay_food_ingredient_onion", "kay_food_ingredient_onion_rings", "kay_food_ingredient_potato", "kay_food_ingredient_potato_chopped",
    "kay_food_ingredient_potato_mashed", "kay_food_ingredient_steak", "kay_food_ingredient_steak_pieces", "kay_food_ingredient_tomato",
    "kay_food_ingredient_tomato_slices", "kay_fridge_a", "kay_jar_a_small", "kay_jar_b_small", "kay_jar_c_small", "kay_jar_d_small", "kay_ketchup",
    "kay_kitchencabinet", "kay_kitchencounter_sink", "kay_kitchencounter_straight_a", "kay_kitchencounter_straight_b", "kay_knife", "kay_mustard",
    "kay_oven", "kay_pan_a", "kay_pan_b", "kay_pot_a", "kay_pot_b", "kay_stove_multi", "kay_stove_single", "kay_stove_single_countertop",
)


def model_file(name: str, into: Path) -> Path:
    """Where the model is on disk: in the tree, or written to ``into`` out of git (a sparse checkout has not got it)."""
    path = f"{FROM}/{name.replace('_', '-', 1)}.glb"
    if (ROOT / path).exists():
        return ROOT / path
    out = into / Path(path).name
    out.write_bytes(subprocess.run(["git", "show", f"HEAD:{path}"], cwd=ROOT, check=True, capture_output=True).stdout)
    return out


def install() -> dict:
    from goods_setup import bring_in, write_cook_list
    again, done = os.environ.get("KERBSIDE_KITCHEN_AGAIN") == "1", {"made": 0, "kept": 0, "failed": []}
    with tempfile.TemporaryDirectory() as into:
        for name in MODELS:
            try:
                done["made" if bring_in({"file": model_file(name, Path(into)), "name": name, "folder": FOLDER}, again) else "kept"] += 1
            except Exception as error:   # (one bad model does not cost the rest)
                done["failed"].append(f"{name}: {error}")
    write_cook_list()
    unreal.log_warning(f"Kerbside kitchen: {json.dumps(done)}")
    return done


if __name__ == "__main__" and unreal is not None:
    install()
