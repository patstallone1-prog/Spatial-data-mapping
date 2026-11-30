"""The shop engines fit the shops a street really has (2026-11-29: 3 of 8 Marina stores and 6 of
22 specialty shops were fitted): a dry cleaner and a nail salon have their own programmes, a
narrow grocer is a small-format store, and a shell with a stepped rear gets its back of house in
the other corner or a deeper band."""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import pytest
from shapely.geometry import Polygon, mapping, shape

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from smc.interiors.specialty import infer_specialty_shop, service_programme  # noqa: E402
from smc.interiors.stores import StoreInput, infer_store, validate_store  # noqa: E402
from smc.interiors.stores import engine as store_engine  # noqa: E402

ROWS = json.loads((ROOT / "tests/fixtures/specialty-shops.json").read_text())


def test_a_name_gives_a_kind_its_service_programme():
    assert service_programme("laundry", "Super Cleaners") == "dry_cleaning"
    assert service_programme("laundry", "The Missing Sock Drycleaners") == "dry_cleaning"
    assert service_programme("laundry", "Wash & Dry Cleaners", {"self_service": "yes"}) is None
    assert service_programme("laundry", "The Missing Sock Laundry") is None
    assert service_programme("salon", "Zenbi Nails") == "nails"
    assert service_programme("salon", "Cheryl Chakler Salon") is None
    assert service_programme("barber", "Nail It Barbers") is None
    with pytest.raises(ValueError, match="specific service program"):
        service_programme("salon", "Lotus Massage")


def _roles(plan):
    return {o["role"] for o in plan["storeys"][0]["objects"]}


def _of(kind):
    return copy.deepcopy(next(r for r in ROWS if r["kind"] == kind))


def test_a_dry_cleaner_is_a_counter_and_rails_not_washing_machines():
    row = _of("laundry") | {"service_programme": "dry_cleaning"}
    plan = infer_specialty_shop(row)
    assert plan["validation"]["passed"] and plan["service_programme"] == "dry_cleaning"
    roles = _roles(plan)
    assert {"reception_desk", "clothing_rail"} <= roles
    assert not roles & {"commercial_washer", "stacked_dryer", "laundry_payment"}
    # The kind's own programme is as it was.
    assert "commercial_washer" in _roles(infer_specialty_shop(_of("laundry")))


def test_a_nail_salon_is_tables_and_chairs_not_basins():
    row = _of("salon") | {"service_programme": "nails"}
    plan = infer_specialty_shop(row)
    assert plan["validation"]["passed"] and plan["service_programme"] == "nails"
    roles = _roles(plan)
    assert {"reception_desk", "salon_chair", "display_table", "waiting_bench"} <= roles
    assert not roles & {"styling_station", "shampoo_station"}


def test_a_programme_must_be_its_kinds_own():
    with pytest.raises(ValueError, match="conflicts"):
        infer_specialty_shop(_of("salon") | {"service_programme": "dry_cleaning"})
    with pytest.raises(ValueError, match="unknown service programme"):
        infer_specialty_shop(_of("salon") | {"service_programme": "tattoo"})


def _store(points, kind="corner_store", entry=(3.5, 0.0)):
    return StoreInput.from_json({
        "id": "test-store", "kind": kind, "footprint": mapping(Polygon(points)), "height_m": 4.0,
        "entrances": [{"point": list(entry), "width_m": 1.0, "basis": "test"}],
    })


def test_a_shell_with_a_stepped_rear_is_fitted_with_another_back_of_house():
    # Seven metres wide, twenty-two deep; the rear left corner is stepped in, where the plain
    # arrangement puts the WC.
    spec = _store([(0, 0), (7, 0), (7, 22), (2.6, 22), (2.6, 19.2), (0, 19.2)])
    with pytest.raises(ValueError):
        for theta in (0, 180, 90, -90):
            store_engine._build(spec, theta, store_engine.Catalog(), 0)
            raise AssertionError("the plain arrangement was expected not to fit this shell")
    plan = infer_store(spec)
    assert validate_store(plan)["passed"]
    assert plan["back_of_house"]["wc_corner"] in {"left", "right"}
    rooms = {r["kind"]: shape(r["polygon"]) for r in plan["storeys"][0]["rooms"]}
    assert rooms["toilet"].area >= 3.5 and rooms["stockroom"].area >= 3.5


def test_a_regular_shell_keeps_the_plain_arrangement():
    plan = infer_store(_store([(0, 0), (9, 0), (9, 18), (0, 18)], entry=(4.5, 0.0)))
    assert "back_of_house" not in plan


def test_a_narrow_or_small_grocer_is_a_small_format_store():
    from run_shop_interiors import small_format

    narrow = {"kind": "grocery", "height_m": 4.1, "footprint": mapping(Polygon([(0, 0), (7, 0), (7, 30), (0, 30)]))}
    assert small_format(narrow)["kind"] == "corner_store"
    assert "small format" in small_format(narrow)["programme_basis"]
    big = {"kind": "grocery", "height_m": 4.1, "footprint": mapping(Polygon([(0, 0), (20, 0), (20, 28), (0, 28)]))}
    assert small_format(big) == big
    low = {"kind": "corner_store", "height_m": 2.37, "footprint": big["footprint"]}
    assert small_format(low)["height_m"] == 2.4 and "2.37" in small_format(low)["height_basis"]
    assert small_format({**low, "height_m": 1.9})["height_m"] == 1.9, "a storey far too low is not papered over"
    assert narrow["kind"] == "grocery", "the row given is not changed"
