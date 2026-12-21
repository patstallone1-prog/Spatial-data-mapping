"""Room kits: four sizes of each room, chosen by the room's clear width and depth (docs/138).

The sizes and the rules below come from the owner's Spawn world, where the room-kit plan was first
built on thirty test houses (its ``roomtypes.js`` sizes and ``houseline.js``/``suite.js`` rules). The
owner's content; only the numbers and the choices were taken, written again here for Kerbside's
furnisher.

A room takes one of the kits it is big enough for, picked by a seed, not always the biggest. So a
large room may be furnished as a compact one, and two houses of the same size differ. The kit then
says which furniture size the furnisher tries first; when that does not fit it still falls back to
the others, so a room is never left without what it needs.
"""

from __future__ import annotations

import math

from shapely.geometry import Polygon

#: Kit names, smallest to largest.
KIT_NAMES = ("compact", "deep", "wide", "suite")

#: The least clear width and depth (metres) of each kit, in the order of ``KIT_NAMES``. Width runs
#: along the room's long wall, depth away from it. From the Spawn world's ``sizes`` table.
KITS: dict[str, tuple[tuple[float, float], ...]] = {
    "living": ((2.7, 2.4), (2.8, 3.4), (3.6, 2.6), (4.0, 3.6)),
    "kitchen": ((2.7, 2.4), (2.8, 3.2), (3.4, 2.5), (4.0, 3.5)),
    "bedroom": ((2.7, 2.4), (2.8, 3.3), (3.4, 2.8), (4.0, 3.6)),
    "bath": ((1.85, 2.3), (2.0, 3.0), (2.6, 2.4), (3.3, 3.0)),
    "dining": ((2.4, 2.4), (2.6, 3.2), (3.3, 2.6), (4.0, 3.4)),
    "office": ((1.9, 2.2), (2.0, 3.0), (3.0, 2.5), (3.6, 3.2)),
    "utility": ((1.8, 2.0), (1.9, 2.8), (2.6, 2.1), (3.0, 3.0)),
    "hallway": ((1.15, 2.0), (1.4, 3.0), (2.0, 2.0), (2.5, 3.0)),
    "garage": ((5.0, 6.0), (5.0, 7.0), (5.0, 8.0), (5.0, 10.0)),
    "stair": ((1.53, 5.75), (2.76, 4.14), (3.1, 4.0), (3.2, 4.4)),
}

#: Kerbside's room kinds that share a kit table.
KIND_KIT = {
    "living": "living",
    "kitchen": "kitchen",
    "dining": "dining",
    "office": "office",
    "utility": "utility",
    "hallway": "hallway",
    "garage": "garage",
    "stair": "stair",
    "full_bathroom": "bath",
    "toilet": "bath",
}

#: A breakfast table in a kitchen on a floor with no dining room: round and small in a shallow
#: kitchen, a table for two where the kitchen is at least this deep.
NOOK = {"deep_m": 3.3, "small": (0.75, 0.75), "table": (1.2, 0.75)}


def kit_table(kind: str):
    if "bedroom" in kind:
        return KITS["bedroom"]
    key = KIND_KIT.get(kind)
    return KITS.get(key) if key else None


def clear_size(p: Polygon) -> tuple[float, float]:
    """The room's (width, depth): the long and short sides of its smallest enclosing rectangle."""
    ring = list(p.minimum_rotated_rectangle.exterior.coords)
    a = math.dist(ring[0], ring[1])
    b = math.dist(ring[1], ring[2])
    return max(a, b), min(a, b)


def fitting_kits(kind: str, width: float, depth: float) -> list[int]:
    """The kits a room of this clear size takes. A kit is tried both ways round."""
    table = kit_table(kind)
    if not table:
        return []
    return [
        k
        for k, (w, d) in enumerate(table)
        if (width >= w - 0.001 and depth >= d - 0.001) or (width >= d - 0.001 and depth >= w - 0.001)
    ]


def choose_kit(kind: str, width: float, depth: float, seed: int) -> int | None:
    """One of the kits that fit, by the seed: the index into ``KIT_NAMES``, or None."""
    fits = fitting_kits(kind, width, depth)
    return fits[seed % len(fits)] if fits else None


def by_kit(sizes, kit: int | None):
    """Furniture sizes (largest first) reordered so the kit's size is tried first.

    When the kit's size does not fit, the smaller ones are tried next and then the larger ones.
    """
    sizes = list(sizes)
    if kit is None or len(sizes) < 2:
        return sizes
    # Half the span: a suite or wide kit starts at the largest, a deep or compact one a step down
    # (a double bed, not a single); the smallest is left for rooms where nothing else fits.
    start = (len(KIT_NAMES) - 1 - kit) * (len(sizes) - 1) // (2 * (len(KIT_NAMES) - 1))
    return sizes[start:] + sizes[:start][::-1]
