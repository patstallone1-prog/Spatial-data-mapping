"""Houses of flats (docs/230-homes.md): no empty halls under them, and every flat is somebody else's."""

from shapely.geometry import box

from smc.interiors.homes import compose, looks


def room(kind, shape, cls="room", unit=None):
    return {"kind": kind, "poly": shape, "cls": cls, "unit": unit}


def storey(*pairs, rooms):
    return {"rooms": rooms, "closed": [], "openings": [{"rooms": p} for p in pairs]}


def test_a_hall_no_car_gets_into_is_walled_off_with_the_laundry_behind_it():
    hall, cars, empty = room("hallway", box(0, 0, 2, 30), "hall"), room("garage", box(2, 0, 12, 12)), room("garage", box(-12, 0, 0, 20))
    wash, other = room("utility", box(0, 30, 3, 33), "service"), room("utility", box(-12, 20, -9, 23), "service")
    s = storey([hall, cars], [hall, empty], [hall, wash], [empty, other], rooms=[hall, cars, empty, wash, other])
    compose.cellars(s, {"at": (12, 6)})
    assert [id(r) for r in s["closed"]] == [id(empty), id(other)]
    assert len(s["openings"]) == 2


def test_it_stays_when_somebody_has_to_go_through_it_or_it_is_small():
    hall, empty, stairs = room("hallway", box(0, 0, 2, 30), "hall"), room("garage", box(-12, 0, 0, 20)), room("hallway", box(-14, 0, -12, 20), "hall")
    bikes = room("garage", box(2, 0, 8, 5))
    s = storey([hall, empty], [empty, stairs], [hall, bikes], rooms=[hall, empty, stairs, bikes])
    compose.cellars(s, None)
    assert s["closed"] == [] and len(s["openings"]) == 3


def test_flats_do_not_all_look_alike():
    assert len({looks.look_of(f"osm-259262250:{u}{c}")["wall"] for u in (1, 2) for c in "ABCD"}) > 2


def test_where_the_kitchen_has_no_table_a_spare_corner_is_where_one_eats():
    from types import SimpleNamespace as N

    from smc.interiors.homes import furnish

    rooms = [{**room(k, box(0, 0, 3, 3), unit="1A"), "id": k} for k in ("living", "kitchen", "library")]
    assert furnish.instead(rooms[2], {"rooms": rooms}, [N(room=rooms[1], items=[])])[0] == "dining"
    assert "dining" not in furnish.instead(rooms[2], {"rooms": rooms}, [N(room=rooms[1], items=[N(role="dining_table")])])


def test_a_strip_beside_the_kitchen_is_a_part_of_it():
    kitchen, strip, other = room("kitchen", box(0, 0, 5, 4), unit="1B"), room("dining", box(0, 4, 5, 5.2), unit="1B"), room("dining", box(5, 0, 8.5, 4), unit="1B")
    rooms = [kitchen, strip, other]
    compose.strips(rooms)
    assert [id(r) for r in rooms] == [id(kitchen), id(other)] and abs(kitchen["poly"].area - 26) < 0.1


def test_a_bath_goes_into_a_dark_corner_and_the_rest_stays_one_room():
    from smc.interiors.homes import household

    window = {"a": (0.5, 0.0), "b": (2.5, 0.0), "normal": (0, -1)}
    bath, rest = household.cornered(box(0, 0, 4, 4), [window], [])
    assert 2.5 < bath.area < 5 and rest.geom_type == "Polygon" and rest.area > 11
    assert bath.centroid.y > 2
    assert household.cornered(box(0, 0, 2.4, 3), [window], []) is None


def test_a_flat_too_small_to_live_in_goes_to_the_one_beside_it():
    from smc.interiors.homes import household

    small, bath = room("living", box(0, 0, 3, 4), unit="1A"), room("full_bathroom", box(0, 4, 3, 6), "service", "1A")
    other, lone = room("living", box(3, 0, 9, 5), unit="1B"), room("living", box(20, 0, 23, 4), unit="1C")
    rooms = [small, bath, other, lone]
    household.tiny(rooms)
    assert {small["unit"], bath["unit"]} == {"1B"} and small["kind"] == "primary_bedroom"
    assert lone["unit"] == "1C" and lone["kind"] == "living"
