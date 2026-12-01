"""The city's kept changes as Unreal actions (tools/unreal/apply_world_changes.py, docs/89 P-5)."""

from __future__ import annotations

import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("apply_world_changes", Path(__file__).resolve().parents[1] / "tools/unreal/apply_world_changes.py")
awc = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(awc)


def test_units_and_axes_match_the_spawn():
    assert awc.to_ue(1.0, 2.0, 3.0) == (100.0, 300.0, 200.0)


def test_each_kind_becomes_one_action_and_plain_damage_is_left_alone():
    records = [
        {"key": "a", "change": True, "kind": "instance", "state": "leaning", "x": 1, "z": 2, "archetype": "street.parking_meter",
         "pose": {"fate": "leans", "tilt_deg": 25, "fx": 0, "fz": 1, "bias": 0.2, "along": 0, "w": 1.8}},
        {"key": "furn:osm-9:sofa1", "change": True, "kind": "furniture", "state": "moved", "x": 3, "z": 4, "place": "osm-9", "object": "sofa1",
         "pose": {"x": 1, "y": 0, "z": 2, "qx": 0, "qy": 0.1, "qz": 0, "qw": 0.995}},
        {"key": "w", "change": True, "kind": "wall", "state": "breached", "x": 0, "z": 0, "face": {"px": 0, "pz": 0, "nx": 0, "nz": 1, "y": 0.6, "size": 4}},
        {"key": "m", "change": True, "kind": "merged", "state": "breached", "x": 5, "z": 5, "pose": {"w": 1.2}},
        {"key": "street.bin@1,1", "broken": 1, "archetype": "street.bin", "x": 1, "z": 1},
    ]
    acts = {a["key"]: a for a in awc.plan_changes(records)}
    assert set(acts) == {"a", "furn:osm-9:sofa1", "w", "m"}
    assert acts["a"]["op"] == "lay" and acts["a"]["tilt_deg"] == 25 and acts["a"]["at"] == (100.0, 200.0, 0.0)
    assert acts["furn:osm-9:sofa1"]["op"] == "place" and acts["furn:osm-9:sofa1"]["local"] == (100.0, 200.0, 0.0)
    assert acts["w"]["op"] == "decal" and acts["w"]["size_cm"] >= awc.HOLE_CM
    assert acts["m"]["half_cm"] == 120.0


def test_a_laid_down_post_goes_beside_the_way_it_was_struck():
    rec = {"key": "p", "change": True, "kind": "instance", "state": "down", "x": 0, "z": 0, "archetype": "street.sign_post",
           "pose": {"fate": "down", "tilt_deg": 88, "fx": 0, "fz": -1, "bias": 0.5, "w": 1.8}}
    (a,) = awc.plan_changes([rec])
    # Down: 1.2 m on along the blow (page z -1.2 -> Unreal y -120) and put aside across it.
    assert round(a["to"][1]) == -120 and abs(a["to"][0]) > 50
