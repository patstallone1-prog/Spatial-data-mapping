"""Dressed interiors (docs/90-dressed-interiors-and-physics.md): every room furnished past its essentials from
the shared library, houses that differ from the house next door, the hero pass on its cached
plan, and the same dressing in restaurants and shops."""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

import pytest

pytest.importorskip("shapely")

import itertools

from shapely.geometry import box

from smc.interiors.inference import HouseInput, StoreyInput, hero, infer_house
from smc.interiors.inference.catalog import Catalog, library_tiers
from smc.interiors.inference.validate import validate_house
from smc.interiors.restaurants import RestaurantInput, infer_restaurant

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / "docs/interior-assets/library.json"


def objects(house):
    return [o for f in house["storeys"] for o in f["objects"]]


@pytest.fixture(scope="module")
def street():
    """Three houses of one size side by side: what a block of the Marina is."""
    return [infer_house(HouseInput(f"osm-dress-{i}", box(0, 0, 7.5, 13), (StoreyInput(2.9), StoreyInput(2.8))))
            for i in range(3)]


def test_dressed_houses_are_valid_full_and_varied(street):
    for house in street:
        report = validate_house(house)
        assert report["passed"], report["errors"]
        items = objects(house)
        roles = Counter(o["role"] for o in items)
        area = sum(o["area_m2"] for f in house["storeys"] for o in f["rooms"]) if "area_m2" in house["storeys"][0]["rooms"][0] else 7.5 * 13 * 2
        # Lived in: far more than the essentials (it was about 0.15 a square metre before).
        assert len(items) / area > 0.3, len(items) / area
        assert len(roles) >= 30, sorted(roles)
        # Each kind of thing where it belongs: rugs flat on the floor, pictures on walls, lights
        # on ceilings, cushions on seats.
        for o in items:
            kind = o["support"]["kind"]
            if o["role"] == "rug":
                assert kind == "floor_cover"
            if o["role"] in {"wall_art", "mirror", "wall_clock"}:
                assert kind == "wall"
            if o["role"] == "ceiling_lamp":
                assert kind == "ceiling"
            if o["role"] == "cushion":
                assert kind == "seat"
        assert roles["ceiling_lamp"] >= len([r for f in house["storeys"] for r in f["rooms"] if r["kind"] not in ("stair",)]) // 2
    # Not carbon copies: the same footprint draws different pieces and a different household.
    picks = [{(o["role"], o["asset"]["id"]) for o in objects(h) if not o["asset"]["procedural"]} for h in street]
    for a, b in itertools.pairwise(picks):
        assert len(a & b) / max(1, min(len(a), len(b))) < 0.6
    layouts = [sorted(o["role"] for o in objects(h)) for h in street]
    assert layouts[0] != layouts[1] or layouts[1] != layouts[2]


def test_library_is_licensed_credited_and_served_from_the_store():
    lib = json.loads(LIBRARY.read_text())
    assert lib["schema"] == "kerbside.interior_library/1"
    assets = lib["assets"]
    assert len({a["role"] for a in assets}) >= 70 and len(assets) >= 400
    stamp = lib["stamp"]
    for a in assets:
        assert a["license"] in {"CC-BY-4.0", "CC0-1.0", "project"}, a["id"]
        assert a["store"] is True
        assert re.fullmatch(rf"/store/interior-library/{stamp}/(kiln/)?[A-Za-z0-9_]+\.glb", a["model"]), a["model"]
        assert len(a["dimensions_m"]) == 3 and min(a["dimensions_m"]) >= 0
        if a["license"] == "CC-BY-4.0":
            assert a["attribution"] and "CC-BY" in a["attribution"]
    # Every Kiln program made the asset it names.
    kiln = {a["role"] for a in assets if a.get("kiln")}
    assert kiln == {p.stem for p in (ROOT / "tools/interiors/kiln").glob("*.js")}


def test_catalog_tiers_and_preferred_description():
    rows = [{"id": f"x{i}", "store": True, "bytes": i, "description": d}
            for i, d in enumerate(["A plain stool."] + ["A chair."] * 6 + ["An elegant leather chair."])]
    library_tiers(rows)
    # Its words first (plain, elegant), else its share of the role by size: a quarter each end.
    assert [r["tier"] for r in rows] == ["economy", "economy"] + ["standard"] * 4 + ["premium", "premium"]
    catalog = Catalog()
    style = {"style": "contemporary", "tier": "standard", "seed": 7}
    plain = catalog.choose("armchair", style, (0.8, 0.85, 0.8), "a:1")
    wanted = next(a for a in catalog.by_role["armchair"] if a["id"] != plain["id"] and a.get("description"))
    picked = catalog.choose("armchair", style, (0.8, 0.85, 0.8), "a:1", prefer=wanted["description"])
    assert picked["id"] != plain["id"] or picked["id"] == wanted["id"]


PLAN = {"objects": [
    {"role": "sofa", "quantity": 1, "description": "grey linen three-seat sofa", "placement": "wall",
     "on_top": [{"role": "cushion", "quantity": 2}]},
    {"role": "bookshelf", "quantity": 1, "description": "tall oak bookshelf", "on_top": [{"role": "book", "quantity": 3}]},
    {"role": "wall_art", "quantity": 1, "description": "abstract print"},
    {"role": "plant", "quantity": 1, "description": "fiddle leaf fig"},
]}


def test_hero_pass_dresses_from_its_plan_and_falls_back(monkeypatch, tmp_path):
    monkeypatch.setattr(hero, "LEDGER", tmp_path / "ledger.jsonl")
    monkeypatch.setattr(hero, "HEROES", {"osm-hero-1"})
    asked = []
    monkeypatch.setattr(hero, "ask", lambda prompt, *, building, room: asked.append(room) or PLAN)
    house = infer_house(HouseInput("osm-hero-1", box(0, 0, 7.5, 13), (StoreyInput(2.9),)))
    assert house.get("hero") is True and validate_house(house)["passed"]
    rooms = [r for f in house["storeys"] for r in f["rooms"] if r.get("hero")]
    assert rooms and asked
    # Only the kept layout was asked about, never the candidates on the way to it.
    assert len(asked) == len(set(asked))
    # A hero layout that fails validation leaves the procedural one standing, and says why.
    assert hero.as_hero("osm-hero-1", lambda: {"validation": {"errors": ["boom"]}}, lambda r: False) is None
    assert "boom" in (tmp_path / "ledger.jsonl").read_text()
    # Not a hero: never asked.
    asked.clear()
    infer_house(HouseInput("osm-not-hero", box(0, 0, 7.5, 13), (StoreyInput(2.9),)))
    assert not asked


def test_restaurants_are_dressed_by_their_trade():
    venue = infer_restaurant(RestaurantInput("dress-cafe", box(0, 0, 9, 15), average_spend_per_person=32))
    assert venue["validation"]["passed"], venue["validation"]["errors"]
    items = venue["storeys"][0]["objects"]
    dressed = [o for o in items if ":dress:" in o["id"]]
    assert len(dressed) >= 10
    assert {"plant", "wall_art", "ceiling_lamp"} <= {o["role"] for o in dressed}
    # Its placeholder props are real things now.
    assert not any(o["role"] in {"table_item", "counter_item"} for o in items)
