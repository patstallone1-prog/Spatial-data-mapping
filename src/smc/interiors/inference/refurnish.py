"""A finished home's rooms furnished again, its plan kept (docs/166-room-arrangements.md).

A home's plan -- its rooms, doors, stairs and walls -- is slow to find (some twenty seconds, and
about three homes in ten have none), and it does not change when the furnishing does. So the way
every home gets today's furnishing is to take the plan it already has and furnish its rooms again:
under a second a home, and every home that has rooms gets it. A room that cannot be furnished the
new way keeps the furniture it had, and a home that then fails its own checks is given back as it
was.
"""

from __future__ import annotations

import copy

from shapely.errors import GEOSException
from shapely.geometry import shape

from smc.interiors.inference.catalog import Catalog
from smc.interiors.inference.engine import cabinet_dividers
from smc.interiors.inference.furnish import RoomFurnisher

#: The rooms the arrangements are for; the rest (halls, closets, garages, half baths) stand.
KINDS = {"living", "kitchen", "dining", "bedroom", "primary_bedroom", "full_bathroom", "office"}


def _validate(house: dict) -> dict:
    if house.get("schema") == "kerbside.inferred_residential/1":
        from smc.interiors.inference.residential_validate import validate_residential

        return validate_residential(house)
    from smc.interiors.inference.validate import validate_house

    return validate_house(house)


def _open_again(floor: dict, room_ids: set[str]) -> None:
    """A way a cabinet had narrowed is whole again until the new cabinets are in."""
    for o in floor["openings"]:
        if o["type"] == "partial_cabinet" and set(o["rooms"]) & room_ids:
            o["type"] = "full_access"
            for key in ("blocked_by", "clear_width_m", "passable_segments"):
                o.pop(key, None)


def _room_again(house: dict, floor: dict, room: dict, catalog: Catalog) -> bool:
    """One room furnished again in place; False (and nothing changed) when it cannot be."""
    if room["kind"] not in KINDS or room.get("hero"):
        return False
    portals = [o for o in floor["openings"] if room["id"] in o["rooms"]]
    unit = room["id"].rsplit(":", 1)[0]
    dining = any(r["kind"] == "dining" and r["id"].rsplit(":", 1)[0] == unit for r in floor["rooms"])
    work = {**room, "shape": shape(room["polygon"])}
    work.pop("arrangement", None)
    try:
        items = RoomFurnisher(
            work,
            house["style"],
            catalog,
            [shape(o["segment"]) for o in portals],
            floor["elevation_m"],
            portal_zones=[shape(o["clearance"]) for o in portals],
            windows=(house.get("envelope") or {}).get("windows", []),
            dress=True,
            nook=room["kind"] == "kitchen" and not dining,
        ).furnish()
    except (ValueError, GEOSException):
        return False
    work.pop("shape")
    room.clear()
    room.update(work)
    floor["objects"] = [o for o in floor["objects"] if o["room_id"] != room["id"]] + items
    return True


def refurnish_house(house: dict, catalog: Catalog | None = None) -> tuple[dict, dict]:
    """The home with its rooms furnished again, and what was done: {rooms, again, kept, passed}."""
    catalog = catalog or Catalog()
    out = copy.deepcopy(house)
    again, kept = [], []
    for floor in out["storeys"]:
        rooms = {r["id"] for r in floor["rooms"] if r["kind"] in KINDS and not r.get("hero")}
        _open_again(floor, rooms)
        for room in floor["rooms"]:
            if room["id"] in rooms:
                (again if _room_again(out, floor, room, catalog) else kept).append(room["id"])
        cabinet_dividers(floor["openings"], floor["objects"])
    out["validation"] = _validate(out)
    if not out["validation"]["passed"]:
        # Whatever rooms the checks name have their old furniture back; failing that, all of them.
        named = {r for r in again if any(r in e for e in out["validation"]["errors"])}
        for back in (named, set(again)):
            if not back:
                continue
            for floor, was in zip(out["storeys"], house["storeys"], strict=True):
                old = {r["id"]: r for r in was["rooms"]}
                floor["rooms"] = [copy.deepcopy(old[r["id"]]) if r["id"] in back else r for r in floor["rooms"]]
                floor["objects"] = [o for o in floor["objects"] if o["room_id"] not in back] + [
                    copy.deepcopy(o) for o in was["objects"] if o["room_id"] in back
                ]
                _open_again(floor, {r["id"] for r in floor["rooms"]})
                cabinet_dividers(floor["openings"], floor["objects"])
            again = [r for r in again if r not in back]
            kept += sorted(back)
            out["validation"] = _validate(out)
            if out["validation"]["passed"]:
                break
    if not out["validation"]["passed"] or not again:
        return house, {"again": [], "kept": kept, "passed": False, "errors": out["validation"]["errors"][:4]}
    out["estimated_furniture_cost_usd"] = sum(
        o["asset"]["estimated_cost_usd"] for f in out["storeys"] for o in f["objects"] if o.get("asset")
    )
    out["refurnished"] = "arrangements/1"
    return out, {"again": again, "kept": kept, "passed": True}
