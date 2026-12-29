"""Furniture as boxes in the Unreal map (tools/unreal/room_solids_setup.py)."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import patch_tiles  # noqa: E402
import room_solids_setup as solids  # noqa: E402
import setup_world  # noqa: E402
import streaming_setup  # noqa: E402

TILE = {"ix": -8, "iz": -3}


def test_a_box_is_in_unreals_centimetres_its_height_last():
    assert solids.boxes_of({"yaw": 0, "boxes": [[1, 2, 3, 0.5, 1.5, 0.25]]}) == [100, 300, 200, 50, 25, 150]


def test_the_tiles_furniture_streams_with_its_rooms_and_goes_with_them():
    label = solids.label_of(TILE)
    assert streaming_setup.streamed(label)
    assert patch_tiles.is_old(label, {**TILE, "patch_surfaces": "x", "patch_indoors": True})
    assert not patch_tiles.is_old(label, {**TILE, "patch_surfaces": "x"})


def test_only_the_tiles_own_shop_signs_are_let_through():
    assert solids.is_sign("Kerbside -8,-3 — hero_storefront_sign_12", TILE)
    assert solids.is_sign("Kerbside -8,-3 — storefront_sign", TILE)
    assert not solids.is_sign("Kerbside -8,-2 — storefront_sign", TILE)
    assert not solids.is_sign("Kerbside -8,-3 — hero_storefront_wall", TILE)
    assert not setup_world.blocks("storefront_sign")


def test_tiles_are_read_as_the_other_scripts_read_them():
    assert solids.tiles_of("-8:-3;0:-2") == [TILE, {"ix": 0, "iz": -2}]
