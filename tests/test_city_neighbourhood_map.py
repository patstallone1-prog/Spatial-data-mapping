"""tools/build_city_neighbourhoods.py: SF Find neighbourhoods on a grid, from the streets' tags."""

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("build_city_neighbourhoods", ROOT / "tools/build_city_neighbourhoods.py")
tool = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(tool)


def street(nhood, lon0, lat0, lon1, lat1):
    return {"nhood": nhood, "line": {"type": "LineString", "coordinates": [[lon0, lat0], [lon1, lat1]]}}


def test_each_cell_takes_the_neighbourhood_of_the_streets_round_it():
    box = {"south": 37.800, "west": -122.440, "north": 37.803, "east": -122.436}
    # Two east-west streets: the north one in the Marina, the south one in Cow Hollow (spelt as
    # the city spells Lower Pacific Heights once, to show the fix-up runs).
    streets = [street("Marina", -122.440, 37.8025, -122.436, 37.8025), street("Cow Hollow", -122.440, 37.8005, -122.436, 37.8005),
               street("Lower Pacfic Heights", -122.4399, 37.8000, -122.4398, 37.8000)]
    payload = tool.neighbourhoods(streets, box, cell_m=20.0)
    assert payload["schema"] == "kerbside.city_neighbourhoods/1"
    assert "Lower Pacific Heights" in payload["names"]
    assert tool.name_at(payload, -122.438, 37.8027) == "Marina"
    assert tool.name_at(payload, -122.438, 37.8003) == "Cow Hollow"
    assert tool.name_at(payload, -122.50, 37.80) is None
    assert payload["city_area"] == ["Marina", "Cow Hollow"]


def test_the_published_map_holds_the_four_city_neighbourhoods():
    payload = json.loads((ROOT / "docs/city-neighbourhoods.json").read_text())
    assert payload["city_area"] == ["Marina", "Cow Hollow", "Pacific Heights", "Russian Hill"]
    # Places everyone knows, in the neighbourhood they are in.
    assert tool.name_at(payload, -122.4363, 37.8008) == "Marina"            # Chestnut & Fillmore
    assert tool.name_at(payload, -122.4355, 37.7975) == "Cow Hollow"        # Union & Fillmore
    assert tool.name_at(payload, -122.4345, 37.7920) == "Pacific Heights"   # Alta Plaza
    assert tool.name_at(payload, -122.4187, 37.8021) == "Russian Hill"      # Lombard's crooked block
    for name in payload["city_area"]:
        assert 0.5 < payload["stats"][name]["area_km2"] < 2.5
