"""The Interior Studio's room modules (scripts/build_room_modules.py): one room each, furnished as homes are."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build_room_modules as rooms  # noqa: E402

from smc.interiors.inference.catalog import Catalog  # noqa: E402
from smc.interiors.inference.room_kits import KIT_NAMES, KITS  # noqa: E402


def test_a_module_is_its_kits_size_and_furnished():
    house = rooms.module("living", 3, Catalog(), 0.0)
    floor = house["storeys"][0]
    assert house["module"]["size_m"] == list(KITS["living"][3])
    assert {"sofa", "coffee_table"} <= {o["role"] for o in floor["objects"]}
    assert all(o["support"]["id"] == floor["rooms"][0]["id"] for o in floor["objects"] if o["support"]["kind"] == "wall")


def test_every_kind_the_studio_can_edit_is_built_in_every_size():
    rows = json.loads((ROOT / "docs/interior-lab/rooms/manifest.json").read_text())["houses"]
    assert {(r["kind"], r["kit"]) for r in rows} == {(k, n) for k in rooms.KINDS for n in KIT_NAMES}
    assert set(rooms.KINDS) == set(KITS) - {"stair"}
