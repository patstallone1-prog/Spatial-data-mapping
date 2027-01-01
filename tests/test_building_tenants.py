"""Which business stands in which building (src/smc/buildings/tenants.py): its own address first, zoning only in doubt."""

from __future__ import annotations

import json
import re
from pathlib import Path

from smc.buildings.tenants import (
    AddressBook,
    apply_review,
    digest,
    judge,
    parse_address,
    street_key,
)

ROOT = Path(__file__).resolve().parents[1]
M_LON, M_LAT = 1 / (111320 * 0.7902), 1 / 111320


def house(at, address, code="RH-3", size=8.0, **more):
    x, y = at
    ring = [[-122.43 + (x + a * size) * M_LON, 37.8 + (y + b * size) * M_LAT] for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return {"kind": "building", "osm_id": f"{x},{y}", "centroid": [-122.43 + x * M_LON, 37.8 + y * M_LAT], "points": ring,
            "address": {"formatted": address}, "zoning": {"code": code}, **more}


FRANCISCO = house((0, 0), "1429;1431 Francisco Street, San Francisco, CA, 94123")
STREET = [FRANCISCO, house((20, 0), "1425 Francisco Street"), house((40, 0), "1419 Francisco Street"),
          house((1700, -400), "1427 Stockton Street, San Francisco, CA, 94133", "NCD"), house((1700, -420), "1433 Stockton Street", "NCD"),
          house((-300, 200), "2030 Chestnut Street", "NC-2"), house((-330, 200), "2040 Chestnut Street", "NC-2", shops=[{"n": "Nice Cuts"}])]
BOOK = AddressBook(STREET)


def test_addresses_are_read_as_people_write_them():
    assert parse_address("1581 Webster St  Ste 216") == ((1581,), "webster", "Ste 216")
    assert parse_address("1429;1431 Francisco Street, San Francisco")[0] == (1429, 1431)
    assert street_key("N Point St") == street_key("North Point Street") == "north point"
    assert parse_address("Fort Mason Center, Bldg D") is None


def test_the_same_number_of_another_street_is_the_wrong_house():
    firenze = {"name": "Firenze By Night", "category": "italian_restaurant", "address": "1429 Stockton St", "postcode": "94133-3817"}
    verdict = judge(firenze, FRANCISCO, BOOK)
    assert not verdict.keep and "wrong house" in verdict.why


def test_a_shop_at_its_own_number_stays_in_a_homes_zone():
    verdict = judge({"name": "Corner Market", "category": "grocery_store", "address": "1431 Francisco St"}, FRANCISCO, BOOK)
    assert verdict.keep and not verdict.doubt


def test_a_near_miss_stays_but_is_a_doubt():
    verdict = judge({"name": "Corner Market", "category": "grocery_store", "address": "1423 Francisco St"}, FRANCISCO, BOOK)
    assert verdict.keep and verdict.doubt


def test_a_misspelt_street_is_the_street_and_an_unknown_one_of_another_town_is_not():
    chestnut = STREET[5]
    assert judge({"name": "Cleaners", "category": "laundry_service", "address": "2030 Chesnut St"}, chestnut, BOOK).keep
    ramp = {"name": "Boat Ramp", "category": "marina", "address": "1298 Chesapeake Dr", "postcode": "94063"}
    assert not judge(ramp, chestnut, BOOK).keep


def test_the_house_beside_that_has_it_already_keeps_it():
    assert not judge({"name": "Nice Cuts", "category": "hair_salon", "address": "2040 Chestnut St"}, STREET[5], BOOK).keep


def test_a_place_without_an_address_goes_with_the_misplaced_ones_it_came_with():
    book_shop = {"name": "A Bookshop", "category": "bookstore"}
    others = [{"name": "Ramen", "category": "ramen_restaurant", "address": "1429 Stockton St"}]
    assert not judge(book_shop, FRANCISCO, BOOK, [book_shop, *others]).keep
    assert judge(book_shop, FRANCISCO, BOOK, [book_shop]).keep


def test_what_no_street_shows_is_no_shopfront():
    at = {"address": "1429 Francisco St"}
    for name, category in (("1429 Francisco Apartments", "rental_service"), ("UPS Access Point location", "shipping_center"), ("A Designer", "interior_design")):
        assert not judge({"name": name, "category": category, **at}, FRANCISCO, BOOK).keep, name
    assert not judge({"name": "A Shop", "category": "shopping", "operating_status": "permanently_closed", **at}, FRANCISCO, BOOK).keep
    # (The same trade in a street of shops is one.)
    assert judge({"name": "A Designer", "category": "interior_design", "address": "2030 Chestnut St"}, STREET[5], BOOK).keep


def test_the_reviewed_list_is_put_on_once_and_for_all():
    way = {"osm_id": 7, "archetype": "office", "shops": [{"n": "Dr. A", "t": "pharmacy"}, {"n": "Firenze By Night", "t": "restaurant"}]}
    reviewed = {"houses": {"7": {"out": {digest("firenze by  night"): "wrong house"}, "kind": {digest("Dr. A"): "clinic"}, "archetype": "civic", "name": "A Clinic"}}}
    assert apply_review(way, reviewed)
    assert way == {"osm_id": 7, "archetype": "civic", "name": "A Clinic", "shops": [{"n": "Dr. A", "t": "clinic"}]}
    assert not apply_review(way, reviewed)
    plain = {"osm_id": 7, "archetype": "office", "shops": [{"n": "Firenze By Night", "t": "restaurant"}]}
    apply_review(plain, reviewed, names_only=True)
    assert plain == {"osm_id": 7, "archetype": "office"}


def test_the_living_city_holds_the_reviewed_list():
    reviewed = json.loads((ROOT / "tools/city/tenants-reviewed.json").read_text())["houses"]
    ways = {str(w["osm_id"]): w for w in json.loads((ROOT / "docs/city/area-ways.json").read_text())["ways"] if w["kind"] == "building"}
    for house_id, row in reviewed.items():
        way = ways[house_id]
        assert not {digest(s["n"]) for s in way.get("shops") or []} & set(row.get("out") or {}), house_id
        assert not row.get("archetype") or way["archetype"] == row["archetype"], house_id
        assert all(re.fullmatch(r"[0-9a-f]{12}", d) for d in [*(row.get("out") or {}), *(row.get("kind") or {})]), "names stay out of the list"
    assert not ways["263267150"].get("shops"), "1429 Francisco is a home"
    # The ones the owner's word keeps: corner shops in homes zones.
    for house_id in ("258683257", "260130978", "262679839", "262714309"):
        assert ways[house_id]["shops"], house_id


def test_the_places_keep_what_the_rule_asks_of_them():
    # (scripts/build_building_enrichment.py cannot run here, without the source's own files: its query and its record are read.)
    text = (ROOT / "scripts/build_building_enrichment.py").read_text(encoding="utf-8")
    assert "addresses[1].freeform AS address" in text
    for field in ("address", "postcode", "operating_status"):
        assert f'"{field}":' in text
