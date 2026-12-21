"""Room kits from the owner's Spawn world: kit choice, size order and the breakfast table."""

from __future__ import annotations

from shapely.geometry import LineString, box

from smc.interiors.inference.catalog import Catalog
from smc.interiors.inference.furnish import RoomFurnisher
from smc.interiors.inference.room_kits import (
    KIT_NAMES,
    KITS,
    by_kit,
    choose_kit,
    clear_size,
    fitting_kits,
)
from smc.interiors.inference.style import house_style


def test_every_kit_table_has_four_kits_from_compact_to_suite():
    assert KIT_NAMES == ("compact", "deep", "wide", "suite")
    for kind, table in KITS.items():
        assert len(table) == 4, kind
        assert all(w > 0 and d > 0 for w, d in table)


def test_a_room_takes_only_kits_it_is_big_enough_for_either_way_round():
    assert fitting_kits("bedroom", 2.6, 2.6) == []
    assert fitting_kits("primary_bedroom", 2.8, 2.5) == [0]
    assert fitting_kits("bedroom", 4.2, 3.7) == [0, 1, 2, 3]
    assert fitting_kits("living", 2.6, 3.6) == [0, 2]  # 2.7 x 2.4 and 3.6 x 2.6, turned
    assert fitting_kits("closet", 9, 9) == []


def test_the_kit_is_drawn_by_the_seed_so_large_rooms_vary():
    picks = {choose_kit("living", 4.5, 4.0, seed) for seed in range(12)}
    assert picks == {0, 1, 2, 3}
    assert choose_kit("living", 1.0, 1.0, 3) is None


def test_the_kits_size_is_tried_first_then_smaller_then_larger():
    beds = [(1.8,), (1.5,), (0.95,)]
    assert by_kit(beds, 3) == beds
    assert by_kit(beds, 2) == beds
    assert by_kit(beds, 1) == beds
    # A compact room starts a step down, at a double; a single only where nothing else fits.
    assert by_kit(beds, 0) == [(1.5,), (0.95,), (1.8,)]
    assert by_kit(beds, None) == beds
    assert by_kit([(2.2,), (1.65,)], 0) == [(2.2,), (1.65,)]


def test_clear_size_is_long_side_then_short_side():
    assert clear_size(box(0, 0, 2, 5)) == (5.0, 2.0)


def _kitchen(depth, nook):
    room = {"id": f"k{depth}", "kind": "kitchen", "shape": box(0, 0, 4.2, depth), "materials": {}}
    style = house_style("kit-test", 120, 600)
    door = LineString([(3.2, 0), (4.1, 0)])
    return RoomFurnisher(room, style, Catalog(), [door], 0.0, nook=nook).furnish()


def test_a_kitchen_with_no_dining_room_gets_a_breakfast_table_where_it_fits():
    deep = [o for o in _kitchen(4.4, True) if o["role"] == "dining_table"]
    assert deep and deep[0]["size_m"][0] == 1.2
    shallow = [o["role"] for o in _kitchen(3.0, True)]
    assert "dining_table" in shallow and shallow.count("dining_chair") == 1
    assert "dining_table" not in [o["role"] for o in _kitchen(3.6, False)]
