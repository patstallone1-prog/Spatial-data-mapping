"""A block's rooms joined into few models (docs/194): what goes with what, and what a joined one must still be."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import join_rooms as join  # noqa: E402


def piece(name, x=1000.0, y=1000.0, size=800.0, key="solid", materials=("a",)):
    return {"name": name, "key": key, "low": [x, y, 0.0], "high": [x + size, y + size, 300.0], "materials": list(materials)}


def names(groups):
    return [sorted(p["name"] for p in g) for g in groups]


def test_only_one_blocks_pieces_of_one_kind_are_joined():
    joined, alone = join.groups([piece("a"), piece("b", 3000, materials=("b",)), piece("met", key="met"), piece("next", 7000),
                                 piece("met2", 2000, key="met"), piece("glass", key="")])
    assert sorted(names(joined)) == [["a", "b"], ["met", "met2"]]
    assert sorted(p["name"] for p in alone) == ["glass", "next"]


def test_no_model_has_more_materials_than_nanite_holds():
    joined, alone = join.groups([piece(f"p{i:03}", materials=(f"m{i:03}",)) for i in range(150)])
    assert [len({m for p in g for m in p["materials"]}) for g in joined] == [60, 60, 30] and not alone


def test_pieces_of_one_material_do_not_use_the_room_up():
    joined, _ = join.groups([piece(f"p{i:03}", materials=(f"m{i % 5}",)) for i in range(200)])
    assert len(joined) == 1 and len(joined[0]) == 200


def test_a_box_goes_to_the_square_unreal_puts_it_in():
    assert join.level_of([0, 0, 0], [6250, 6250, 900]) == 0
    assert join.level_of([-500, 0, 0], [6700, 6250, 900]) == 0        # a little over its block: still its own
    assert join.level_of([-3000, 0, 0], [9000, 6250, 900]) == 1
    assert join.cell_of([-13000, 10, 0], [-12600, 20, 0]) == (-3, 0)


def test_a_joined_model_never_grows_out_of_its_block():
    wide = [piece("left", x=-2500, size=3000), piece("right", x=5600, size=1000), piece("mid", x=2000, size=1000)]
    joined, alone = join.groups(wide)
    assert all(join.level_of(*join.around([(p["low"], p["high"]) for p in g])) == 0 for g in joined)
    assert sum(len(g) for g in joined) + len(alone) == 3


def test_what_is_lost_is_seen():
    was = {"materials": {"a": [10, 500.0], "b": [4, 90.0]}, "box": [0, 0, 0, 1, 1, 1], "met": 14, "drawn": 14}
    assert join.same(was, {**was, "materials": dict(was["materials"])}) == []
    assert join.same(was, {**was, "materials": {"a": [10, 500.0]}})
    assert join.same(was, {**was, "materials": {"a": [9, 500.0], "b": [4, 90.0]}})
    assert join.same(was, {**was, "materials": {"a": [10, 520.0], "b": [4, 90.0]}})
    assert join.same(was, {**was, "box": [0, 0, 0, 1, 1, 1.5]})
    assert join.same({**was, "met": 90000}, {**was, "met": 89000})


def test_nothing_goes_from_sight_sooner_than_it_did():
    assert join.drawn_to(13000, [[0, 0, 0], [3000, 4000, 0]], [0, 0, 0]) == 18000
    assert join.drawn_to(0, [[0, 0, 0]], [5, 5, 5]) == 0


def test_the_rooms_solids_are_left_alone():
    assert join.is_piece("Kerbside rooms -6,-3 — wall_12")
    assert not join.is_piece("Kerbside rooms -6,-3 — solids")
    assert not join.is_piece("Kerbside -6,-3 — doors")


def test_joined_again_the_models_lie_in_a_folder_of_their_own():
    assert join.folder_of((-6, -3), "").endswith("/tile_-6_-3_rooms_joined")
    assert join.folder_of((-6, -3), "1231").endswith("/tile_-6_-3_rooms_joined_1231")
