"""A home furnished again keeps its plan (smc.interiors.inference.refurnish, docs/166)."""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from smc.interiors.inference.catalog import Catalog
from smc.interiors.inference.refurnish import KINDS, refurnish_house

ROOT = Path(__file__).resolve().parents[1]
HOUSES = sorted((ROOT / "docs/inferred-interiors/houses").glob("**/*.json"))


@pytest.fixture(scope="module")
def home() -> dict:
    for path in HOUSES:
        house = json.loads(path.read_text())
        if house.get("storeys") and any(r["kind"] == "living" for f in house["storeys"] for r in f["rooms"]):
            return house
    pytest.skip("no home with rooms in the checkout")


def test_the_plan_is_kept_and_its_rooms_are_laid_out(home: dict) -> None:
    before = copy.deepcopy(home)
    house, done = refurnish_house(home, Catalog())
    assert home == before, "the home given is not changed"
    for was, now in zip(before["storeys"], house["storeys"], strict=True):
        assert [r["id"] for r in was["rooms"]] == [r["id"] for r in now["rooms"]]
        assert [r["polygon"] for r in was["rooms"]] == [r["polygon"] for r in now["rooms"]]
        assert was.get("walls") == now.get("walls")
        assert [o["id"] for o in was["openings"]] == [o["id"] for o in now["openings"]]
    assert done["passed"] and done["again"]
    assert any(r.get("arrangement") for f in house["storeys"] for r in f["rooms"] if r["kind"] in KINDS)
