"""The builders of the City's realism records (docs/95): real opening hours matched to tenants
(scripts/build_opening_hours.py) and the census tracts' profiles (scripts/build_neighbourhood_profiles.py)."""

from __future__ import annotations

from scripts.build_neighbourhood_profiles import blend, profile, share
from scripts.build_opening_hours import build, norm, same


def _source(name: str, brand: str = "") -> dict:
    return {"names": {norm(name)}, "brand": norm(brand), "oh": "Mo-Fr 09:00-17:00", "lat": 37.8, "lon": -122.44}


def test_names_match_exactly_or_by_a_chains_brand_never_by_a_branch_name() -> None:
    assert norm("The Café & Bar, SF") == "cafeandbar"
    assert same(norm("Starbucks Coffee"), _source("Starbucks", "Starbucks"))
    assert same(norm("Blue Bottle"), _source("Blue Bottle"))
    # A bank branch called "Marina" is not the Marina Theatre.
    assert not same(norm("Marina Theatre"), _source("Marina"))
    assert not same("", _source("Anything"))


def test_a_tenant_takes_the_nearest_store_finders_hours_and_only_within_reach() -> None:
    ways = [{"kind": "building", "osm_id": 7, "centroid": [-122.44, 37.8], "shops": [{"n": "Starbucks", "t": "cafe"}, {"n": "Nobody", "t": "shop"}]},
            {"kind": "building", "osm_id": 8, "centroid": [-122.44, 37.8], "shops": [{"n": "Starbucks", "t": "cafe"}]}]
    osm = [{"osm": "node/1", "name": "Starbucks", "oh": "Mo-Su 06:00-20:00", "lat": 37.8, "lon": -122.44}]
    atp = [{"spider": "starbucks_us", "ref": "9", "name": "Starbucks", "brand": "Starbucks", "oh": "Mo-Su 05:30-21:00", "lat": 37.8003, "lon": -122.44},
           {"spider": "starbucks_us", "ref": "far", "name": "Starbucks", "brand": "Starbucks", "oh": "Mo-Su 07:00-19:00", "lat": 37.81, "lon": -122.44},
           {"spider": "x", "name": "Closed", "oh": "Tu", "lat": 37.8, "lon": -122.44}]
    out = build(osm, atp, ways, {"7"})
    assert out["schema"] == "kerbside.opening_hours/1"
    assert out["counts"]["tenants"] == 2 and out["counts"]["matched"] == 1
    assert out["counts"]["sources"] == 3, "a source with no time in it is not one"
    [row] = out["places"]["7"]
    assert row["src"] == "atp:starbucks_us:9" and row["oh"] == "Mo-Su 05:30-21:00", "the store finder, within reach"
    assert "8" not in out["places"], "only the City's buildings"


def test_a_tracts_profile_is_shares_that_sum_to_one_and_blending_weighs_them() -> None:
    t = {k: {} for k in ("B11016", "B08201", "B25003", "B25002", "B08301", "B03002", "B23025", "B19013", "B01001")}
    t["B11016"] = {"B11016001": 100, "B11016003": 30, "B11016010": 50, "B11016011": 20}
    t["B08201"] = {"B08201001": 100, "B08201002": 40, "B08201003": 45, "B08201004": 15}
    t["B25002"] = {"B25002001": 120, "B25002002": 100}
    t["B25003"] = {"B25003001": 100, "B25003002": 30}
    t["B08301"] = {"B08301001": 80, "B08301002": 30, "B08301010": 20, "B08301021": 30}
    t["B03002"] = {"B03002003": 150, "B03002006": 40, "B03002012": 20}
    t["B23025"] = {"B23025001": 160, "B23025004": 120, "B23025005": 6}
    t["B01001"] = {"B01001001": 220, "B01001009": 50, "B01001033": 50, "B01001015": 60, "B01001039": 60}
    p = profile(t)
    for key in ("size_share", "commute", "heritage", "ages"):
        assert abs(sum(p[key].values()) - 1) < 0.01, key
    assert p["occupancy"] == round(100 / 120, 4) and p["car_share"] == 0.6 and p["unemployment"] == round(6 / 126, 4)
    assert share({}) == {}
    b = blend([{"a": 1.0, "n": {"x": 0.0}}, {"a": 3.0, "n": {"x": 1.0}}], [1, 3])
    assert b == {"a": 2.5, "n": {"x": 0.75}}
