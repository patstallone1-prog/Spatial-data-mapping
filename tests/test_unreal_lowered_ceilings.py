"""lowered_ceilings.py: which rooms get a hung ceiling, how low, and that nobody sees over it."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import check_rooms
import lowered_ceilings as low

RING = np.array([[0.0, 0.0], [8.0, 0.0], [8.0, 8.0], [0.0, 8.0]])
quad = lambda a, b, c, d: [[a, b, c], [a, c, d]]   # noqa: E731
flat = lambda x0, z0, x1, z1, y: quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1])   # noqa: E731
upright = lambda x0, z0, x1, z1, y0, y1: quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0])   # noqa: E731


def storey(lid=4.5, well=False):
    """One storey 4.5 m high in two rooms, parted at x = 4 with a door 2.1 m high; a well at the far corner of the second."""
    holes = ((0, 0, 8, 5), (0, 5, 5.5, 8)) if well else ((0, 0, 8, 8),)
    t = [q for y in (0, lid) for h in holes for q in flat(*h, y)]
    for a, b in zip(RING, np.roll(RING, -1, axis=0), strict=True):
        t += upright(*a, *b, 0, lid)
    for x in (3.95, 4.05):
        t += upright(x, 0, x, 3, 0, lid) + upright(x, 4, x, 8, 0, lid) + upright(x, 3, x, 4, 2.1, lid)
    return np.array(t, float)


def hung(tris, glass=(), **more):
    glass = np.array([q for g in glass for q in upright(*g)], float).reshape(-1, 3, 3)
    return low.hang(tris, np.full((len(tris), 3), 0.5), glass, 0.0, 4.5, RING, [], scan=True, **more)


def test_a_tall_room_comes_down_and_nobody_sees_over_it():
    faces, colours, rows = hung(storey())
    assert [r["why"] for r in rows] == ["hung", "hung"] and all(r["now"] == low.HANG_M and r["looks"] > 1000 and r["gaps"] == 0 for r in rows)
    assert len(faces) == len(colours) and faces[:, :, 1].max() <= 4.5
    assert faces[:, :, [0, 2]].min() >= -1e-6 and faces[:, :, [0, 2]].max() <= 8 + 1e-6, "nothing through the outer wall"


def test_a_high_window_raises_it_in_its_own_room_only():
    rows = hung(storey(), [(0, 1, 0, 2, 1.0, 3.3)])[2]
    assert sorted(r["now"] for r in rows) == [low.HANG_M, round(3.3 + low.OVER_HEAD_M, 2)]


def test_a_window_as_high_as_the_ceiling_gets_a_cove():
    faces, _, rows = hung(storey(), [(0, 1, 0, 2, 1.0, 4.4)])
    row = next(r for r in rows if r["why"].startswith("hung, short"))
    assert row["now"] == low.HANG_M and row["gaps"] == 0
    level = faces[np.ptp(faces[:, :, 1], axis=1) < 1e-6]
    assert level[level[:, :, 0].max(1) < 4][:, :, 0].min() == pytest.approx(low.COVE_M), "it stops short of that wall, in a straight line"


def test_a_shallow_room_with_high_windows_stays_as_it_is(monkeypatch):
    monkeypatch.setattr(low, "COVE_M", 2.6)
    _, _, rows = hung(storey(), [(0, 1, 0, 2, 1.0, 4.4)])
    assert "too shallow for its high windows" in [r["why"] for r in rows]


def test_the_well_stays_open_and_is_closed_off_by_a_strip():
    faces, _, rows = hung(storey(well=True))
    assert all(r["gaps"] == 0 for r in rows)
    level = faces[np.ptp(faces[:, :, 1], axis=1) < 1e-6].mean(1)
    assert not ((level[:, 0] > 5.6) & (level[:, 2] > 5.1)).any(), "nothing hangs over the stair"
    assert (np.ptp(faces[:, :, 1], axis=1) > 1).any()


def test_the_scan_sees_a_gap(monkeypatch):
    whole = low.without
    monkeypatch.setattr(low, "without", lambda polys, zone: whole(polys, zone)[1:])     # (a piece of the ceiling left out)
    assert sum(r["gaps"] for r in hung(storey(well=True))[2]) > 0


def test_a_slot_too_narrow_for_a_room_is_closed_too():
    """Beside a pier 15 cm off the wall (263269854, 31 December): the sheet stopped short of it and one looked up through it."""
    pier = np.array(upright(3.75, 5, 3.75, 6, 0, 4.5) + upright(3.70, 5, 3.70, 6, 0, 4.5), float)
    faces, _, rows = hung(np.concatenate([storey(), pier]))
    assert all(r["gaps"] == 0 for r in rows)
    level = faces[np.ptp(faces[:, :, 1], axis=1) < 1e-6][:, :, [0, 2]]
    p = np.array([3.85, 5.5])
    side = lambda a, b: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])   # noqa: E731
    assert any(len({np.sign(side(t[i], t[(i + 1) % 3])) for i in range(3)} - {0.0}) == 1 for t in level), "nothing hangs in the slot"


def test_a_wedge_where_the_plates_do_not_meet_is_closed_too():
    """0.3 by 1.5 m with no old ceiling, too narrow for a well: one looked through it into the storey above."""
    t = storey()
    lid = (t[:, :, 1] == 4.5).all(1)
    split = [q for h in ((0, 0, 8, 5), (0, 6.5, 8, 8), (0, 5, 5.5, 6.5), (5.8, 5, 8, 6.5)) for q in flat(*h, 4.5)]
    faces, _, _ = hung(np.concatenate([t[~lid], np.array(split, float), np.array(flat(0, 0, 8, 8, 6), float)]))
    level = faces[np.ptp(faces[:, :, 1], axis=1) < 1e-6][:, :, [0, 2]]
    side = lambda p, a, b: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])   # noqa: E731
    assert any(len({np.sign(side((5.66, 5.74), t[i], t[(i + 1) % 3])) for i in range(3)} - {0.0}) == 1 for t in level)


def test_a_look_that_leaves_the_room_s_piece_of_the_grid_says_nothing():
    """It was booked on the piece's edge, and a closed ceiling had a gap (263277923, 31 December)."""
    stand = np.zeros((40, 40), bool)
    stand[10:30, 10:30] = True
    far = np.array(upright(-9, 2.3, 9, 2.3, 0, 4.5), float)           # (0.3 m past the edge of the piece)
    assert low.looked_over(far, stand, np.ones((40, 40), bool), 0.0, 2.95, np.zeros(2), 4.5)[1] == 0
    near = np.array(upright(-9, 1.9, 9, 1.9, 0, 4.5), float)
    assert low.looked_over(near, stand, np.ones((40, 40), bool), 0.0, 2.95, np.zeros(2), 4.5)[1] > 0


def test_a_well_along_an_outer_wall_goes_up_to_it():
    well = np.array([[0.2, 1.0], [1.3, 1.0], [1.3, 4.0], [0.2, 4.0]])
    out = low.to_the_wall(well, RING)
    assert out[:, 0].min() < 0 and out[:, 0].max() == 1.3 and out[:, 1].tolist() == well[:, 1].tolist()
    assert low.to_the_wall(well + np.array([2, 0]), RING).tolist() == (well + np.array([2, 0])).tolist(), "one in the middle stays as it is"


def test_a_garage_stays_tall_and_a_living_room_behind_a_garage_door_does_not():
    door, sofa = np.array([[0.05, 1.0, 1.5]]), np.tile([1.5, 0.5, 1.5], (low.FURNISHED, 1))
    assert [r["why"] for r in hung(storey(), garage=door)[2]].count("a garage") == 1
    assert [r["why"] for r in hung(storey(), garage=door, things=sofa)[2]] == ["hung", "hung"]


def test_homes_only():
    assert low.is_home({"tags": {"building": "apartments"}})
    assert not low.is_home({"tags": {"building": "school"}}) and not low.is_home({"tags": {"building": "yes", "shop": "bakery"}}) and not low.is_home(None)


def test_what_is_written_reads_back(tmp_path):
    faces, colours, _ = hung(storey())
    path = tmp_path / "tile_0_0.glb"
    path.write_bytes(low.glb({"0_0": [(faces, colours)]}))
    assert np.allclose(np.sort(check_rooms.triangles(path, low.SURFACE).reshape(-1, 3), axis=0), np.sort(faces.reshape(-1, 3), axis=0), atol=1e-3)


def square_folder(tmp_path, ix, gaps=0):
    faces, colours, rows = hung(storey())
    body, folder = low.glb({"0_0": [(faces, colours)]}), tmp_path / f"{ix}:0"
    (folder / "rooms").mkdir(parents=True)
    (folder / f"rooms/tile_{ix}_0.glb").write_bytes(body)
    rows[0]["gaps"] = gaps
    (folder / f"ceilings_{ix}_0.json").write_text(json.dumps({"7": {"storeys": ["hung"], "rows": rows}}))
    tile = {"file": f"rooms/tile_{ix}_0.glb", "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest(), "ix": ix, "iz": 0, "triangles": len(faces), "models": 1, "homes": 1, "patch": "one"}
    (folder / "manifest.json").write_text(json.dumps({"schema_version": 2, "tiles": [tile]}))
    return folder


def test_squares_joined_keep_both_forms_of_the_name_and_let_nothing_unclean_in(tmp_path):
    a, b, bad = square_folder(tmp_path, 1), square_folder(tmp_path, 2), square_folder(tmp_path, 3, gaps=1)
    low.joined([a, b], tmp_path / "all", "ceilings9")
    m = json.loads((tmp_path / "all/manifest.json").read_text())
    n = sum(t["triangles"] for t in m["tiles"])
    assert m["surfaces"] == {"lowered_ceiling": n, "inside:lowered_ceiling": n} and {t["patch"] for t in m["tiles"]} == {"ceilings9"}
    with pytest.raises(ValueError, match="not clean"):
        low.joined([a, bad], tmp_path / "other", "ceilings9")
    assert not (tmp_path / "other").exists() and low.joined([bad], tmp_path / "other", "ceilings9", {"7": 1})[0]["through"] == 1


def test_a_home_taken_out_leaves_its_neighbour_whole(tmp_path):
    faces, colours, _ = hung(storey())
    path = tmp_path / "tile_0_0.glb"
    path.write_bytes(low.glb({"0_0": [(faces, colours), (faces + np.array([8.0, 0, 0]), colours)], "9_9": [(faces, colours)]}))
    body, gone = low.without_homes(path, ["a"], {"a": RING, "b": RING + np.array([8.0, 0])})
    path.write_bytes(body)
    left = check_rooms.triangles(path, low.SURFACE)
    assert gone == {"a": 2 * len(faces)} and len(left) == len(faces) and left[:, :, 0].min() >= 8 - 1e-3


def test_a_square_with_nothing_left_in_it_is_not_in_the_folder(tmp_path):
    a, b = square_folder(tmp_path, 1), square_folder(tmp_path, 2)
    low.joined([a, b], tmp_path / "all", "ceilings9", None, {"1:0": ["7"]}, {"7": RING})
    assert [t["ix"] for t in json.loads((tmp_path / "all/manifest.json").read_text())["tiles"]] == [2]
    assert not (tmp_path / "all/rooms/tile_1_0.glb").exists()


def test_only_the_homes_named_stay_moved_to_the_height_of_the_map_s_rooms(tmp_path):
    faces, colours, _ = hung(storey())
    path = tmp_path / "tile_0_0.glb"
    path.write_bytes(low.glb({"0_0": [(faces, colours), (faces + np.array([8.0, 0, 0]), colours)]}))
    body, kept = low.without_homes(path, {"b": -0.2}, {"a": RING, "b": RING + np.array([8.0, 0])})
    path.write_bytes(body)
    left = check_rooms.triangles(path, low.SURFACE)
    assert kept == {"b": len(faces)} and len(left) == len(faces) and left[:, :, 0].min() >= 8 - 1e-3
    assert abs(left[:, :, 1].max() - (faces[:, :, 1].max() - 0.2)) < 1e-3
