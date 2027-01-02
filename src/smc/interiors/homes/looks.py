"""How a home looks: one family of paints, woods, stone and cloth a home, and which of them each room takes."""

from __future__ import annotations

import hashlib

#: Calm paints for the hall and the open rooms (one a home), quiet colours for bedrooms and studies.
LOOKS = {
    "modern": {"name": "Warm modern", "walls": ["#efebe3", "#ece9e2", "#f1eee8"], "quiet": ["#dfe3dc", "#d9dfe2", "#e6e0d7", "#dcdcd6"], "deep": "#6f7a74", "floor": "#b58f62", "wood": "#9a7350", "fabric": "#8d8f8a", "metal": "#2c2d2e", "kitchen": ["white", "oak", "sage"], "cloth": ["linen_sand", "linen_grey", "weave_oat"]},
    "classic": {"name": "San Francisco classic", "walls": ["#f0e8d8", "#ede4d3", "#e9e6db"], "quiet": ["#d3dbd3", "#d8dce2", "#e5ded3", "#dddcd2"], "deep": "#566872", "floor": "#a0764b", "wood": "#7a5033", "fabric": "#8b7a66", "metal": "#a98748", "kitchen": ["cream", "white", "navy"], "cloth": ["damask_cream", "velvet_green", "stripe_blue"]},
    "midcentury": {"name": "Mid-century", "walls": ["#eee9dc", "#ece8de", "#e8e4d6"], "quiet": ["#d9dccd", "#e3ddd0", "#d3dada", "#dcd9cf"], "deep": "#6c755f", "floor": "#a8794a", "wood": "#8a5a36", "fabric": "#b3743c", "metal": "#b08d57", "kitchen": ["walnut", "white", "sage"], "cloth": ["weave_ochre", "linen_rust", "linen_sand"]},
    "coastal": {"name": "Bay light", "walls": ["#f3f2ec", "#eff1ee", "#f2efe6"], "quiet": ["#d5e0e4", "#dde6e2", "#e8e5db", "#dae1e7"], "deep": "#5f7f8c", "floor": "#c4a67c", "wood": "#a98a63", "fabric": "#9db0b6", "metal": "#8f9496", "kitchen": ["white", "navy", "oak"], "cloth": ["linen_white", "stripe_blue", "gingham_blue"]},
    "city": {"name": "City dark", "walls": ["#e4e1da", "#dedcd6", "#e6e2d8"], "quiet": ["#d0d4d6", "#d5d1c9", "#ccd3ce", "#dad5cd"], "deep": "#566068", "floor": "#6a4b36", "wood": "#5a4030", "fabric": "#5d6469", "metal": "#1f2021", "kitchen": ["navy", "walnut", "oak"], "cloth": ["velvet_navy", "linen_grey", "herringbone_grey"]},
}
#: Oak, walnut or gray boards, one a home.
FLOORS = {"modern": ["#b79f7f", "#98918a", "#a58158"], "classic": ["#a58158", "#745a46", "#5e3f2a"], "midcentury": ["#a58158", "#745a46", "#b79f7f"], "coastal": ["#b79f7f", "#98918a", "#a58158"], "city": ["#745a46", "#98918a", "#5e3f2a"]}
TILE_ROOMS = {"full_bathroom", "toilet"}
#: A bath's floor, one a home: marble, limestone, terrazzo, small marble, gray stone (docs/floor-finish.mjs knows each by its tone).
TILES = ["#e9e9e6", "#ece3d0", "#e2d6c2", "#e4e5e4", "#8d9498"]


def pick(seed: str, options):
    """One of ``options``, always the same one for the same words."""
    options = list(options)
    return options[int.from_bytes(hashlib.sha256(seed.encode()).digest()[:4], "big") % len(options)]


def look_of(home_id: str) -> dict:
    """A home's look: its family, and its one choice out of each of the family's lists."""
    name = pick(f"{home_id}:look", LOOKS)
    f = LOOKS[name]
    return {"id": name, **{k: v for k, v in f.items() if not isinstance(v, list)}, "wall": pick(f"{home_id}:wall", f["walls"]), "quiets": f["quiet"], "kitchen": pick(f"{home_id}:kitchen", f["kitchen"]), "floor": pick(f"{home_id}:floor", FLOORS[name]), "carpet": pick(f"{home_id}:carpet", [None, None, None, "#cfc6b6", "#b9b7b1", "#c8bfae"]), "cloths": f["cloth"], "tile": pick(f"{home_id}:tile", TILES)}


def materials(look: dict, room: dict, home_id: str) -> dict:
    kind = room["kind"]
    wall = look["wall"]
    if kind in ("bedroom", "primary_bedroom", "office", "library", "dressing", "music", "studio", "games", "media"):
        wall = pick(f"{home_id}:{room['id']}:paint", look["quiets"])
    tiled = kind in TILE_ROOMS
    bare = kind in ("garage", "storage")
    if kind == "utility":
        tiled = True
    floor, finish = (look["tile"], "tile") if tiled else ("#a5a39c", "concrete") if kind == "garage" else (look["carpet"], "carpet") if look["carpet"] and kind in ("bedroom", "primary_bedroom") else (look["floor"], "timber")
    return {
        "wall": "#e7e5df" if bare else wall, "accent_wall": look["deep"], "trim": "#f3f0e8", "ceiling": "#f4f2ec", "wall_finish": "matte_plaster",
        "light_temperature_k": 2900, "wood": look["wood"], "fabric": look["fabric"], "metal": look["metal"], "countertop": "#e9e6df",
        "floor": floor, "floor_finish": finish, "roughness": 0.7,
    }  # fmt: skip
