"""The road under a pavement does not come through it where the pavement dips to a ramp (tools/unreal/ground_setup.py)."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import ground_setup  # noqa: E402


def test_the_walks_and_what_lies_on_them_stand_a_finger_over_the_road():
    for mesh in ("walk", "walk_-11_-3", "walk_-12_-3_bf7777492bd454b2cc1ccd6b64f83b72", "tree_pit_-11_-3",
                 "tactile_warning_-11_-3", "tactile_warning_geometry"):
        assert ground_setup.lift_of(ground_setup.surface_of_label(f"Kerbside -6,-2 — {mesh}")) == 1.5, mesh
    for label in ("Kerbside -6,-2 — road_-11_-3", "Kerbside -6,-2 — front_walk", "Kerbside -6,-2 — kerb", "Kerbside -6,-2 — walkway_sign",
                  # (What lies under the walks came up through the lawns with them, docs/202.)
                  "Kerbside -6,-2 — walk_underlay_-11_-3", "Kerbside -6,-2 — walk_fill_underlay_2",
                  "Kerbside grass -6,-2", "Kerbside edge wear -6,-2 - walk"):
        assert ground_setup.lift_of(ground_setup.surface_of_label(label)) == 0, label


def test_a_car_park_stands_over_the_lawn_round_it():
    for mesh in ("parking_lot", "parking_lot_-9_-10", "parking_bays", "parking_wheel_stop_2"):
        assert ground_setup.lift_of(ground_setup.surface_of_label(f"Kerbside -5,-5 — {mesh}")) == 2.5, mesh
    assert ground_setup.lift_of(ground_setup.surface_of_label("Kerbside -5,-5 — park_-9_-10")) == 0
