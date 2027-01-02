"""Tree openings over the sidewalk, poles out of the street, fallen leaves (docs/226): the plans, and what the editor's script makes of them."""

from __future__ import annotations

import gzip
import json
import math
from itertools import pairwise
from pathlib import Path

import numpy as np
import pytest

pytest.importorskip("scipy.ndimage")
pytest.importorskip("cv2")
from tools.unreal import ground_setup, leaves_model, mend_streets, streaming_setup
from tools.unreal import leaves_plan as L
from tools.unreal import street_mends as M

ROOT = Path(__file__).resolve().parents[1]


def flat(x0, z0, x1, z1, y, cells=1):
    """A level quad as triangles, in so many steps a side."""
    xs, zs = np.linspace(x0, x1, cells + 1), np.linspace(z0, z1, cells + 1)
    return np.array([t for a, b in pairwise(xs) for c, d in pairwise(zs)
                     for t in ([(a, y, c), (a, y, d), (b, y, c)], [(b, y, c), (a, y, d), (b, y, d)])], np.float32)


# A street along x at z 0..10, its sidewalks 15 cm over it to either side.
STREET = flat(-30, -3, 30, 13, 0.0, 6)
WALKS = np.concatenate([flat(-30, -4, 30, 0, 0.15, 6), flat(-30, 10, 30, 14, 0.15, 6)])


def test_an_opening_the_sidewalk_comes_through_goes_up_with_all_in_it_and_no_further():
    sheet, soil = flat(0, -2, 1, -1, 0.149), flat(0.1, -1.9, 0.9, -1.1, 0.17)
    (got,) = M.openings([sheet], [soil], M.Ground(WALKS))
    assert got["up"] == pytest.approx(0.009, abs=1e-4)
    assert got["shows"] == pytest.approx(0.39, abs=0.06), "the rim round the soil"
    assert got["goes"] and M.boxed(got) == pytest.approx([-3, -203, 103, -97, 0.9], abs=0.05)
    (fine,) = M.openings([flat(0, -2, 1, -1, 0.15 + M.GAP_M + 0.002)], [], M.Ground(WALKS))
    assert not fine["goes"] and fine["shows"] == 0


def test_an_opening_left_at_the_streets_height_comes_up_to_the_sidewalk():
    (got,) = M.openings([flat(0, -2, 1, -1, 0.0)], [], M.Ground(WALKS))
    assert got["up"] == pytest.approx(0.15 + M.GAP_M, abs=1e-4)


def pole(x, z, tall=8.0, wide=0.12, surface="furniture:utility_pole", y=0.15):
    at = np.array([(x + sx * wide, y + h, z + sz * wide) for h in (0, tall) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))], np.float32)
    idx = np.array([k for i in range(4) for k in (i, (i + 1) % 4, i + 4, (i + 1) % 4, (i + 1) % 4 + 4, i + 4)])
    return M.parts_of("0_0", surface, at, idx)


def line(surface, *pts):
    at = np.array([p for q in pts for p in (q, (q[0], q[1] + 0.02, q[2]))], np.float32)
    return M.parts_of("0_0", surface, at, np.array([k for i in range(0, len(at) - 2, 2) for k in (i, i + 1, i + 2, i + 1, i + 3, i + 2)]))


def plan(parts, pits=()):
    return M.plan_poles(parts, M.Ground(WALKS), M.Ground(STREET), list(pits))


def test_a_pole_partly_in_the_street_goes_the_few_inches_and_takes_its_arm_and_its_wires_ends():
    arm = line("furniture:street_light", (0, 7.0, 0.1), (0, 7.0, 2.0))
    wire = line("furniture:overhead_wire", (0, 8.1, 0.05), (20, 7.8, 0.05))
    below = line("furniture:trolley_wire", (0.1, 2.0, 0.1), (20, 2.0, 0.1))
    (got,) = plan(pole(0, 0.05) + arm + wire + below)
    assert not got["gone"] and got["by"][0] == pytest.approx(0, abs=0.05)
    assert -0.3 < got["by"][2] < -0.17, "its whole foot behind the curb, and no further"
    moved = got["move"]["0_0"]
    at, by = np.concatenate([m[0] for m in moved]), np.concatenate([m[1] for m in moved])
    assert len(at) == 8 + 4 + 2, "the pole, the arm, and one end of the one wire tied to it"
    assert (np.abs(at[-2:, 0]) < 0.01).all() and (by[-2:, 1] == 0).all()


def test_a_wire_at_the_end_of_a_cross_arm_is_tied_to_the_pole_too():
    arm, wire = line("furniture:utility_pole", (-1, 7.5, 0), (1, 7.5, 0)), line("furniture:overhead_wire", (0.95, 7.55, 0), (30, 7, 0))
    (got,) = plan(pole(0, 0.05) + arm + wire)
    assert got["wires"] == 1 and sum(len(m[0]) for m in got["move"]["0_0"]) == 8 + 4 + 2


def test_a_pole_on_the_sidewalk_stays_and_one_without_a_wire_far_from_any_is_taken_out():
    assert plan(pole(5, -0.5)) == []
    near, far = plan(pole(0, 3.0, 3.0, 0.03, "furniture:post", 0.0))[0], None
    assert not near["gone"] and near["by"][2] < -3
    wide = M.plan_poles(pole(0, 5, 3.0, 0.03, "furniture:post", 0.0), M.Ground(flat(-30, 14, 30, 16, 0.15, 6)), M.Ground(flat(-30, -3, 30, 15, 0.0, 6)), [])
    far = wide[0]
    assert far["gone"] and far["by"] == [0, M.DOWN_M, 0]


def test_two_poles_do_not_go_to_one_place_and_none_into_a_trees_opening():
    a, b = plan(pole(0, 0.2, 3, 0.05, "furniture:post") + pole(0.02, 0.35, 3, 0.05, "furniture:post"), [{"at": [0, -0.5], "size": [1, 1]}])
    to = [(q["at"][0] + q["by"][0], q["at"][1] + q["by"][2]) for q in (a, b)]
    assert math.dist(*to) > 0.15
    assert all(math.hypot(x, z + 0.5) > 0.5 for x, z in to)


def test_corners_are_written_once_in_unreals_centimetres():
    c = np.array([[1, 2, 3], [1, 2, 3], [4, 5, 6]], np.float32)
    got = M.packed([(c, np.repeat([[0.1, 0.2, 0.3]], 3, 0))])
    assert got["n"] == 2
    assert [tuple(round(v, 3) for v in p) for p in mend_streets.points(got["at"])] == [(100, 300, 200), (400, 600, 500)]
    assert mend_streets.points(got["by"])[0] == pytest.approx((10, 30, 20), abs=1e-3)


def test_a_models_file_says_which_surface_it_is():
    f = M.surface_of
    assert f("furniture_utility_pole_6dc9270fd04106143232683265c5a687") == "furniture:utility_pole" and f("walk_-9_-3_e565eada98c8f8807698026e7ccc5dad") == "walk"
    assert f("tree_pit_hard_ground") == "tree_pit|hard_ground" and f("tree_pit_soil_-10_-4") == "tree_pit_soil" and f("waterworks_gutter_-9_-3") == "waterworks:gutter"
    assert M.SHEET.match(f("tree_pit_-9_-4")) and M.STREET.match(f("inferred_asphalt")) and M.WIRE.match(f("furniture_trolley_wire_-3_1"))


# ---- leaves --------------------------------------------------------------------------------


def ground():
    return {"firm": M.Ground(WALKS), "soft": M.Ground(flat(-30, -14, 30, -4, 0.15, 6)), "street": M.Ground(STREET), "stripes": M.Ground(flat(4, 0, 7, 10, 0.06))}


def drifts(tree, houses=()):
    n, x0, z0 = 200, tree[0] - 10, tree[2] - 10
    return L.under(tree, *L.look(ground(), list(houses), x0, z0, n), x0, z0)


PLANE = [0, 0.15, -1.5, 0, 9, 3, "model:round", {"species": "Platanus x hispanica :: Sycamore"}]


def test_leaves_lie_on_the_sidewalk_and_along_the_gutter_and_never_in_the_middle_of_the_street():
    got = drifts(PLANE)
    assert len(got) > 12 and {g[0] for g in got} == {"lobed"}
    flat_ones, gutter = [g for g in got if g[1] != "gutter"], [g for g in got if g[1] == "gutter"]
    assert len(gutter) >= 2
    for _, _, x, high, z, turn, *_ in gutter:
        assert 0.1 < z < L.GUTTER_M and high < 0.02 and min(turn % 180, 180 - turn % 180) < 12, "in the gutter, along the curb"
        assert not 3.3 < x < 7.7, "not on the stripes"
    for _, _, _, high, z, *_ in flat_ones:
        assert z < -0.4 and high == pytest.approx(0.15, abs=0.02)
    assert drifts(PLANE) == got, "the same leaves every time"


def test_none_in_a_house_and_none_under_a_palm_or_a_cypress():
    house = np.array([(-30, -30), (30, -30), (30, -2), (-30, -2)], float)
    assert all(g[4] > -2 for g in drifts(PLANE, [house]))
    for species in ("Cupressus macrocarpa", "Phoenix canariensis"):
        assert drifts([*PLANE[:7], {"species": species}]) == []
    assert drifts([*PLANE[:6], "palm", None]) == []


def test_a_bare_plane_lies_in_more_leaves_than_an_evergreen():
    fig = [*PLANE[:7], {"species": "Ficus microcarpa nitida 'Green Gem'"}]
    assert L.kind_of(fig)[0] == "oval" and len(drifts(fig)) < len(drifts(PLANE))
    assert L.kind_of([*PLANE[:7], None])[0] in leaves_model.KINDS


def test_the_drifts_in_the_repository_are_real_leaves_on_bent_cards():
    raw = (ROOT / "unreal/assets/leaves/leaves.glb").read_bytes()
    doc = json.loads(raw[20 : 20 + int.from_bytes(raw[12:16], "little")])
    names = {m["name"] for m in doc["meshes"]}
    assert names == {f"SM_Leaves_{k}_{s}" for k in leaves_model.KINDS for s in leaves_model.DRIFTS}
    assert set(L.TINT) == set(leaves_model.KINDS)
    for m in doc["meshes"]:
        at = doc["accessors"][m["primitives"][0]["attributes"]["POSITION"]]
        assert at["min"][1] > 0 and at["max"][1] < 0.09, "over the ground, and no heap to trip on"
        assert doc["accessors"][m["primitives"][0]["indices"]]["count"] / 3 < 400
    licence = json.loads((ROOT / "unreal/assets/leaves/LICENCES.json").read_text())
    assert "CC0" in json.dumps(licence) and "ambientCG" in json.dumps(licence)


# ---- the editor's script, as far as it runs without one --------------------------------------


def test_only_the_models_something_is_planned_for_are_touched():
    tiles = {"-5_-2": {"openings": {}, "poles": {}}, "-5_-3": {"openings": {}}}
    w = lambda label: mend_streets.wanted(label, tiles)  # noqa: E731
    assert w("Kerbside -5,-2 — tree_pit_soil_-10_-4") == ("-5_-2", "openings")
    assert w("Kerbside -5,-2 — furniture_tree_grate_-9_-3") == ("-5_-2", "openings")
    assert w("Kerbside -5,-2 — furniture_utility_pole_6dc9") == ("-5_-2", "poles")
    assert w("Kerbside -5,-3 — furniture_post") is None and w("Kerbside -5,-2 — walk_-9_-3") is None and w("Kerbside -6,-2 — tree_pit") is None
    assert w("Kerbside trees -5,-2 at 1,2") is None


def test_what_hangs_on_a_moved_pole_goes_along_and_its_neighbor_does_not():
    poles = [{"at": [-10.0, 4.0], "by": [0.1, 0.05, -0.2], "hangs": [[-10.1, 0, 3.9, -9.9, 8, 4.1], [-10.1, 7.8, 4.0, -7.0, 8.0, 4.2]]}]
    assert mend_streets.moved_with((-1020.0, 430.0, 400.0), poles) == pytest.approx((10, -20, 5))
    assert mend_streets.moved_with((-710.0, 410.0, 770.0), poles) == pytest.approx((10, -20, 5)), "the light at the end of its arm"
    assert mend_streets.moved_with((-710.0, 410.0, 300.0), poles) is None
    assert mend_streets.moved_with((-1200.0, 400.0, 400.0), poles) is None


def slab(x0, z0, x1, z1, y):
    return np.array([[[x0, y, z0], [x1, y, z0], [x1, y, z1]], [[x0, y, z0], [x1, y, z1], [x0, y, z1]]], np.float32)


def test_a_shelter_with_a_foot_in_the_roadway_goes_behind_the_curb_whole_and_one_on_the_sidewalk_stays():
    def box(x0, y0, z0, x1, y1, z1):
        c = np.array([[x, y, z] for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)], np.float32)
        return {"tile": "0_0", "surface": "furniture:shelter", "corners": c, "lo": c.min(0), "hi": c.max(0), "stands": False}
    def shelter(x, z):
        return [box(x, 0.15, z, x + 0.1, 2.5, z + 0.1), box(x + 3, 0.15, z, x + 3.1, 2.5, z + 0.1), box(x, 2.45, z - 0.2, x + 3.1, 2.6, z + 1.2)]
    firm, road = M.Ground(slab(0, 10, 60, 15, 0.15)), M.Ground(slab(0, 0, 60, 10.2, 0.0))
    parts = [*shelter(10, 9.7), *shelter(40, 11)]
    out = M.plan_shelters(parts, firm, road)
    assert len(out) == 1 and out[0]["pieces"] == 3 and len(out[0]["hangs"]) == 3
    assert abs(out[0]["by"][0]) < 0.06 and 0.75 <= out[0]["by"][2] < 0.95
    post = {"tile": "0_0", "surface": "furniture:post", "corners": np.zeros((3, 3)), "lo": np.zeros(3), "hi": np.ones(3), "stands": True, "foot": (11.5, 11.0), "r": 0.05}
    by = M.plan_shelters([*parts, post], firm, road)[0]["by"]
    assert math.hypot(by[0], by[2]) > 1, "no pole is left standing in it"
    assert M.is_platform("furniture:shelter", np.array([0, 0, 0]), np.array([3, 0.25, 18])) and not M.is_platform("furniture:shelter", np.array([0, 2.4, 0]), np.array([1.5, 2.5, 4.2]))



def test_what_is_not_found_in_the_map_is_named():
    assert mend_streets.short({"a": 5, "b": 3}, {"a": 9}) == {"b": [0, 3]}


def test_leaves_stream_with_their_place():
    assert streaming_setup.streamed("Kerbside leaves -5,-2") and mend_streets.LEAVES.match("Kerbside leaves -5,-2")


def test_the_pads_are_another_yellow_than_the_stripes():
    stripes = json.loads(gzip.decompress((ROOT / "server/live/stripes.json.gz").read_bytes()))["colors"]
    lin = lambda h: np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]) ** 2.2  # noqa: E731
    yellow = next(c for c, name in stripes["stripes"].items() if name == "yellow")
    paint = lin(yellow) * ground_setup.ALBEDO["road-paint"][0]
    for pad in stripes["pads"]:
        seen = (lin(pad) * ground_setup.PAD_GAIN) ** (1 / 2.2) * 255
        assert np.linalg.norm(seen - paint ** (1 / 2.2) * 255) > 45
        assert seen[1] / seen[0] < 0.78 < (paint[1] / paint[0]) ** (1 / 2.2), "nearer to orange"


def test_what_is_kept_is_the_file_before_the_first_change(tmp_path):
    from tools.unreal.mend_streets import kept
    (tmp_path / "Content/Tiles").mkdir(parents=True)
    file = tmp_path / "Content/Tiles/tree_pit_-9.5_x.uasset"
    file.write_bytes(b"as it was")
    copy = kept(tmp_path / "Content", tmp_path / "keep", "Tiles/tree_pit_-9.5_x")
    file.write_bytes(b"mended")
    assert kept(tmp_path / "Content", tmp_path / "keep", "Tiles/tree_pit_-9.5_x") == copy and copy.read_bytes() == b"as it was"


def test_the_sidewalk_is_cut_out_within_an_openings_edge_and_not_under_one_of_another_shape():
    flat = lambda *c: np.array([[[x, y, z] for x, y, z in t] for t in c], np.float32)  # noqa: E731
    a, b, c, d = (0, 1, 0), (1.4, 1, 0), (1.4, 1.1, 1.4), (0, 1.1, 1.4)
    low, high, *round_ = M.outline(flat((a, b, c), (a, c, d)), 0.16)
    x, y = round_[::2], round_[1::2]
    assert len(x) == 4 and (min(x), max(x), min(y), max(y)) == (3, 137, 3, 137)
    assert (low, high) == (round(100 * (1.16 - M.BELOW_M), 2), round(100 * (1.26 + M.ABOVE_M), 2))
    far = (1.4, 1, 1.4)
    assert M.outline(flat((a, b, (0.2, 1, 0.2)), (b, far, (1.2, 1, 0.2))), 0) is None, "a corner piece is no whole opening"


def test_only_the_sidewalk_itself_is_cut():
    for name, is_it in {"walk_-12_-3": True, "walk@-12_-3": True, "walk": True, "walk_narrow": True, "walk_underlay_-12_-3": False, "walk_fill_underlay": False, "front_walk": False}.items():
        assert bool(mend_streets.SIDEWALK.match(name)) is is_it, name
    assert mend_streets.PIT.match("tree_pit_hard_ground") and not mend_streets.PIT.match("tree_pit_soil_-12_-3")
