"""The homes' windows read from the glass that is drawn, and the names of their rooms (docs/230-homes.md)."""
import sys
from pathlib import Path

import numpy as np
import pytest
from shapely.geometry import box

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools/interiors"), str(ROOT / "tools/unreal")]

from home_inputs import crossed, faces, joined, on_wall, storeys  # noqa: E402
from home_rooms_setup import turned, yaw_of  # noqa: E402

from smc.interiors.homes import names  # noqa: E402


def pane(x0, x1, low, high, z):
    """Two triangles of glass in the wall z, looking south (z grows to the south)."""
    p = np.array([[x0, low, z], [x1, low, z], [x1, high, z], [x0, high, z]], float)
    return p, np.array([[0, 1, 2], [0, 2, 3]])


def test_a_pane_is_found_in_its_wall_at_its_height():
    points, tris = pane(1.0, 2.2, 3.8, 5.45, -6.0)  # the wall y = 6 (north is up in the plan)
    seen = np.array(faces(points, tris))
    out = (0.0, -1.0)
    found = on_wall((0, 6), (5, 6), out, seen)
    assert np.allclose(found, [[1.0, 2.2, 3.8, 5.45]])
    assert on_wall((0, 6), (5, 6), (0.0, 1.0), seen) == []  # its other side is nobody's window
    assert on_wall((0, 7), (5, 7), out, seen) == []


def test_panes_with_a_bar_between_are_one_window_and_two_windows_stay_two():
    assert joined([[1, 2, 0.8, 2.4], [2.1, 3, 0.8, 2.4]]) == [[1, 3, 0.8, 2.4]]
    assert joined([[1, 2, 0.8, 1.6], [1, 2, 1.7, 2.4]]) == [[1, 2, 0.8, 2.4]]
    assert len(joined([[1, 2, 0.8, 2.4], [2.6, 3, 0.8, 2.4]])) == 2


def test_no_floor_runs_through_a_row_of_windows():
    rows = [{"v": v, "h": 1.65, "w": 1.4} for v in (0.8, 3.6, 6.4)]
    assert storeys(rows, 9.0, 3) == [3.0, 3.0, 3.0]
    low = [{"v": v, "h": 1.65, "w": 1.4} for v in (0.8, 3.6, 6.4)]
    assert crossed(low, [4.5, 4.5])
    fitted = storeys(low, 9.0, 2)
    assert not crossed(low, fitted) and min(fitted) >= 2.35 and abs(sum(fitted) - 9.0) < 0.01


def row(v, n=5, h=1.65, w=1.4):
    return [{"v": v, "h": h, "w": w}] * n


def test_floors_go_where_the_rows_of_windows_leave_room():
    tall = [w for v in (4.5, 8.2, 11.9, 15.6, 19.3, 23.0, 26.7) for w in row(v)]  # eight storeys; the old guess made a ground floor of 7.4 m
    got = storeys(tall, 31.2, 8)
    assert not crossed(tall, got) and max(got) < 5.2 and len(got) == 8
    one = row(4.8)
    assert not crossed(one, storeys(one, 9.5, 3))


def test_what_cannot_be_cleared_costs_the_smaller_glass():
    both = [{"v": 2.3, "h": 0.5, "w": 1.0}, {"v": 2.85, "h": 2.7, "w": 3.8}]
    assert [w["w"] for w in crossed(both, storeys(both, 7.3, 2))] in ([], [1.0])


def test_the_cellars_windows_are_not_the_homes():
    assert crossed([{"v": -1.2, "h": 1.3, "w": 1}], [3.0]) == []


def test_the_importers_quarter_turn_is_found_or_refused():
    made = [[0, 0, 0, 10, 20, 30], [5, 1, 0, 9, 3, 4]]
    assert yaw_of([(m, turned(m, 90)) for m in made]) == 90
    with pytest.raises(RuntimeError):
        yaw_of([([-1, -1, 0, 1, 1, 1], [-1, -1, 0, 1, 1, 1])])


def storey(level, sizes, windows=True):
    """A hall with rooms of these widths along it, all 4 m deep, lit from the other side."""
    hall = {"poly": box(0, 0, sum(sizes), 1.2), "cls": "hall", "kind": "hallway", "extra": {}, "unit": None}
    rooms, ways, x, lit = [hall], [], 0.0, []
    for w in sizes:
        r = {"poly": box(x, 1.2, x + w, 5.2), "cls": "room", "kind": "office", "extra": {}, "unit": None}
        rooms.append(r)
        ways.append({"rooms": (r, hall)})
        lit.append({"a": (x + 0.5, 5.2), "b": (x + 1.7, 5.2), "normal": (0, 1), "w": 1.2, "sill": 0.8, "head": 2.4})
        x += w
    return {"level": level, "rooms": rooms, "openings": ways, "windows": lit if windows else [], "name": "private"}


def kinds(s):
    return [r["kind"] for r in s["rooms"][1:]]


def test_a_home_has_bedrooms_before_it_has_a_second_study():
    floors = [storey(0, [4, 4, 4]), storey(1, [3.5, 3.5, 4])]
    names.named(floors, None, 3)
    every = kinds(floors[0]) + kinds(floors[1])
    assert every.count("bedroom") >= 2
    assert every.count("office") <= 1
    assert all(every.count(k) == 1 for k in set(every) - {"bedroom"})


def test_a_dark_room_is_no_bedroom():
    s = storey(0, [4, 4, 4], windows=False)
    names.named([s], None, 1)
    assert "bedroom" not in kinds(s)


def test_what_one_walks_through_is_for_everybody():
    s = storey(0, [4, 4])
    first, second = s["rooms"][1:]
    s["openings"] = [{"rooms": (first, s["rooms"][0])}, {"rooms": (first, second)}]
    names.named([s], None, 2)
    assert first["kind"] in names.WALKED
    assert not names.chained([s])


def test_behind_a_bedroom_lies_its_own():
    s = storey(0, [4, 2])
    first, second = s["rooms"][1:]
    first["kind"] = "primary_bedroom"
    s["openings"] = [{"rooms": (first, s["rooms"][0])}, {"rooms": (first, second)}]
    names.named([s], None, 2)
    assert second["kind"] == "dressing"
