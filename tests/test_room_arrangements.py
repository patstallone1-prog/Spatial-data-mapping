"""Rooms laid out as groups (smc.interiors.inference.arrangements): whole, reachable, off the doors."""

from __future__ import annotations

import collections
import importlib.util
import math
from pathlib import Path

import pytest
from shapely.geometry import box, shape

spec = importlib.util.spec_from_file_location("arrangement_sheet", Path(__file__).parents[1] / "tools/interiors/arrangement_sheet.py")
sheet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sheet)


def _floor(items):
    return [i for i in items if i["support"]["kind"] == "floor" and i["role"] != "rug" and i["size_m"][1] > 0.05 and i["position_m"][1] < 0.3]


@pytest.mark.parametrize("kind,w,d", [("living", 4.2, 5.2), ("living", 3.6, 7.2), ("kitchen", 3.4, 4.0), ("kitchen", 4.0, 4.6), ("primary_bedroom", 3.6, 4.4), ("full_bathroom", 2.6, 3.2)])
def test_a_room_is_arranged_whole_inside_its_walls_clear_of_its_door(kind, w, d):
    seen = collections.Counter()
    for seed in range(8):
        data, items, doors = sheet.room(kind, w, d, seed)
        assert isinstance(items, list), items
        seen[data.get("arrangement")] += 1
        floor = _floor(items)
        shapes = [shape(i["footprint"]) for i in floor]
        for i, a in enumerate(shapes):
            assert box(0, 0, w, d).buffer(0.001).covers(a), floor[i]["role"]
            assert not any(a.intersects(line.buffer(0.7, cap_style=2)) for line in doors), floor[i]["role"]
            for j in range(i):
                assert a.intersection(shapes[j]).area < 0.002, (floor[i]["role"], floor[j]["role"])
        # The same room is the same every time.
        again = sheet.room(kind, w, d, seed)[1]
        assert [(i["role"], i["position_m"]) for i in again] == [(i["role"], i["position_m"]) for i in items]
    assert None not in seen
    assert len(seen) >= (1 if kind == "full_bathroom" else 2), seen


def test_the_sofa_looks_at_the_television_and_the_kitchen_runs_are_unbroken():
    for seed in range(12):
        data, items, _ = sheet.room("living", 4.2, 5.2, seed)
        if data["arrangement"] in ("facing", "corner"):
            sofa, stand = (next(i for i in items if i["role"] == r) for r in ("sofa", "tv_stand"))
            a = math.radians(sofa["rotation_deg"])
            dx, dy = stand["position_m"][0] - sofa["position_m"][0], stand["position_m"][2] - sofa["position_m"][2]
            assert (-math.sin(a) * dx + math.cos(a) * dy) / math.hypot(dx, dy) > 0.99
        data, items, _ = sheet.room("kitchen", 3.4, 4.0, seed)
        run = [i for i in items if i["role"] in ("sink_counter", "cooker", "refrigerator")]
        assert len(run) == 3
        beside = [i for i in items if i["role"] in ("counter", "sink_counter", "cooker", "refrigerator")]
        for i in run:
            assert any(shape(i["footprint"]).distance(shape(j["footprint"])) < 0.01 for j in beside if j is not i), i["role"]


def test_a_small_bathroom_has_a_shower_and_a_large_one_both():
    small = [sheet.room("full_bathroom", 1.7, 2.5, s)[1] for s in (1, 3, 5)]
    assert all(isinstance(i, list) and any(o["role"] == "shower" for o in i) for i in small)
    roles = {o["role"] for o in sheet.room("full_bathroom", 2.6, 3.2, 2)[1]}
    assert {"shower", "bath_shower", "toilet", "bath_sink"} <= roles
