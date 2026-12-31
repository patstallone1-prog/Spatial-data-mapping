"""The prebuilt room modules as spaces of the Interior Studio (docs/interior-lab/rooms).

One room each: every kind of room_kits.py in its four sizes, furnished by the same furnisher that
fills the city's homes, with one door and one window. The studio opens them under "Room modules";
what a person makes of one is saved by tools/dev/room_editor.mjs in data/room-modules, where the
improved room is read again.

    PYTHONPATH=src python scripts/build_room_modules.py
"""

from __future__ import annotations

import json
from pathlib import Path

from shapely.errors import GEOSException
from shapely.geometry import LineString, Polygon, box, mapping

from smc.interiors.inference.catalog import Catalog
from smc.interiors.inference.furnish import RoomFurnisher
from smc.interiors.inference.room_kits import KIT_NAMES, KITS
from smc.interiors.inference.style import door_finish, house_style, room_materials

OUT = Path(__file__).resolve().parents[1] / "docs/interior-lab/rooms"
#: What the furnisher calls each kit's room, and the name a person reads. (No stair: the studio keeps stairs fixed.)
KINDS = {
    "living": ("living", "Living room"),
    "kitchen": ("kitchen", "Kitchen"),
    "bedroom": ("primary_bedroom", "Bedroom"),
    "bath": ("full_bathroom", "Bathroom"),
    "dining": ("dining", "Dining room"),
    "office": ("office", "Office"),
    "utility": ("utility", "Laundry"),
    "hallway": ("hallway", "Hallway"),
    "garage": ("garage", "Garage"),
}
SIZES = {"compact": "small", "deep": "deep", "wide": "wide", "suite": "large"}
WALL = 0.15
HEIGHT = 2.9
EVIDENCE = {
    "grade": "inferred",
    "confidence": 0.2,
    "measured": False,
    "freshness": None,
    "corroboration_count": 0,
}


def module(kind: str, kit: int, catalog: Catalog, grow: float) -> dict:
    """The room of this kind and size, ``grow`` metres larger each way; ValueError when it cannot be furnished."""
    engine_kind, label = KINDS[kind]
    w, d = (round(v + grow, 2) for v in KITS[kind][kit])
    key = f"room-{kind}-{KIT_NAMES[kit]}"
    room_id = f"{key}:L0:R0"
    style = house_style(f"{key}", 120.0, None)
    materials = room_materials(style, engine_kind, 0)
    inside = box(0, 0, w, d)
    door_w = min(0.88, w - 0.3)
    middle = w / 2 if kind == "hallway" else min(w - door_w / 2 - 0.12, w * 0.78)
    doors = [LineString([(middle - door_w / 2, 0), (middle + door_w / 2, 0)])]
    if kind == "hallway":
        doors.append(LineString([(middle - door_w / 2, d), (middle + door_w / 2, d)]))
    openings = [
        {
            "id": f"{key}:door:{i}",
            "rooms": [room_id, "outside"],
            "type": "single_door",
            "segment": mapping(line),
            "width_m": door_w,
            "height_m": 2.1,
            "leaf_count": 1,
            "material": "painted_timber",
            "swing_into": room_id,
            "clearance": mapping(line.buffer(0.72, cap_style=2)),
            "entrance": True,
            "appearance": door_finish(style, engine_kind, f"{key}:door:{i}"),
            **EVIDENCE,
        }
        for i, line in enumerate(doors)
    ]
    windows = []
    if kind not in {"hallway", "garage"}:
        # (On the wall across from the door: a bathroom's is small and high.)
        ww, sill, wh = (0.6, 1.45, 0.6) if kind == "bath" else (min(1.6, w - 0.7), 0.95, 1.35)
        windows.append(
            {
                "edge": 1,
                "a": [w + WALL, d + WALL],
                "b": [-WALL, d + WALL],
                "u": round((w + 2 * WALL - ww) / 2, 3),
                "v": sill,
                "w": ww,
                "h": wh,
            }
        )
    polygon = mapping(inside)
    room = {
        "id": room_id,
        "kind": engine_kind,
        "materials": materials,
        "shape": inside,
        "polygon": polygon,
        "area_m2": inside.area,
        **EVIDENCE,
    }
    furnisher = RoomFurnisher(
        room, style, catalog, doors, 0.0, windows=windows, dress=True, nook=kind == "kitchen"
    )
    furnisher.kit = kit  # (this module's own size, not one drawn by the seed)
    objects = furnisher.furnish()
    room.pop("shape")
    for o in objects:
        if o["support"]["kind"] in {"wall", "ceiling"}:
            o["support"]["id"] = (
                room_id  # (what the studio calls a wall or a ceiling: the room it belongs to)
            )
    footprint: Polygon = box(-WALL, -WALL, w + WALL, d + WALL)
    return {
        "schema": "kerbside.inferred_house/1",
        "id": key,
        "name": f"{label}, {SIZES[KIT_NAMES[kit]]} ({w:g} x {d:g} m)",
        "units": "metres",
        "coordinates": "local XY floor plane; object position is [x, elevation, y]",
        "grade": "inferred",
        "confidence": 0.2,
        "measured": False,
        "provenance": {
            "layout": "A room module: room_kits.py size, furnish.py furniture. No real room."
        },
        "module": {"kind": kind, "kit": KIT_NAMES[kit], "size_m": [w, d]},
        "style": style,
        "stairs": [],
        "total_height_m": HEIGHT,
        "envelope": {"windows": windows},
        "storeys": [
            {
                "level": 0,
                "elevation_m": 0.0,
                "height_m": HEIGHT,
                "footprint": mapping(footprint),
                "inside": polygon,
                "slab_holes": [],
                "rooms": [room],
                "openings": openings,
                "walls": [],
                "objects": objects,
                **EVIDENCE,
            }
        ],
        "validation": {"passed": True, "errors": [], "warnings": []},
    }


def main() -> None:
    catalog = Catalog()
    OUT.mkdir(parents=True, exist_ok=True)
    rows = []
    for kind in KINDS:
        for kit, name in enumerate(KIT_NAMES):
            for grow in (0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.3):
                try:
                    house = module(kind, kit, catalog, grow)
                    break
                except (ValueError, GEOSException) as error:
                    why = error
            else:
                print(f"{kind} {name}: left out, {why}")
                continue
            (OUT / f"{house['id']}.json").write_text(
                json.dumps(house, separators=(",", ":")) + "\n"
            )
            rows.append(
                {
                    "id": house["id"],
                    "name": house["name"],
                    "file": f"{house['id']}.json",
                    "group": "Room modules",
                    **house["module"],
                }
            )
            print(
                f"{house['name']}: {len(house['storeys'][0]['objects'])} things"
                + (f", {grow} m over the kit's least" if grow else "")
            )
    (OUT / "manifest.json").write_text(
        json.dumps({"schema": "kerbside.room_modules/1", "houses": rows}, indent=1) + "\n"
    )


if __name__ == "__main__":
    main()
