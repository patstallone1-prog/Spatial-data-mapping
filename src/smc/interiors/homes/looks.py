"""How a home looks: one family of paints, woods, stone and cloth a home, and which of them each room takes."""

from __future__ import annotations

import hashlib

#: Calm paints for the hall and the open rooms (one a home), quiet colours for bedrooms and studies.
LOOKS = {
    "modern": {"name": "Warm modern", "walls": ["#efebe3", "#ece9e2", "#f1eee8"], "quiet": ["#dfe3dc", "#d9dfe4", "#e8dfd3", "#e3dcd6"], "deep": "#5f6b66", "floor": "#b58f62", "wood": "#9a7350", "fabric": "#8d8f8a", "metal": "#2c2d2e", "kitchen": ["white", "oak", "sage"], "cloth": ["linen_sand", "linen_grey", "weave_oat"]},
    "classic": {"name": "San Francisco classic", "walls": ["#f0e8d8", "#ede4d3", "#e9e6db"], "quiet": ["#cfd9d2", "#d6dbe6", "#ead9cb", "#e7e0c9"], "deep": "#3f5560", "floor": "#8a5a36", "wood": "#6d4529", "fabric": "#8b7a66", "metal": "#a98748", "kitchen": ["cream", "white", "navy"], "cloth": ["damask_cream", "velvet_green", "stripe_blue"]},
    "midcentury": {"name": "Mid-century", "walls": ["#eee9dc", "#ece8de", "#e8e4d6"], "quiet": ["#d8dcc6", "#e6cfb4", "#cfdadb", "#ead9a9"], "deep": "#7a5b3a", "floor": "#a5744a", "wood": "#7d4f2e", "fabric": "#b3743c", "metal": "#b08d57", "kitchen": ["walnut", "white", "sage"], "cloth": ["weave_ochre", "linen_rust", "linen_sand"]},
    "coastal": {"name": "Bay light", "walls": ["#f3f2ec", "#eff1ee", "#f2efe6"], "quiet": ["#cfdfe6", "#dbe7e3", "#e9e4d6", "#d5dfe9"], "deep": "#426a7c", "floor": "#c4a67c", "wood": "#a98a63", "fabric": "#9db0b6", "metal": "#8f9496", "kitchen": ["white", "navy", "oak"], "cloth": ["linen_white", "stripe_blue", "gingham_blue"]},
    "city": {"name": "City dark", "walls": ["#e4e1da", "#dedcd6", "#e6e2d8"], "quiet": ["#c9ced1", "#cfc8bd", "#bfc9c3", "#d8cfc6"], "deep": "#33393d", "floor": "#6b4a33", "wood": "#4e3626", "fabric": "#5d6469", "metal": "#1f2021", "kitchen": ["navy", "walnut", "oak"], "cloth": ["velvet_navy", "linen_grey", "herringbone_grey"]},
}
TILE_ROOMS = {"full_bathroom", "toilet"}
TILES = ["#d9d6ce", "#c9ccca", "#b9b4aa", "#e3dfd6"]


def pick(seed: str, options):
    """One of ``options``, always the same one for the same words."""
    options = list(options)
    return options[int.from_bytes(hashlib.sha256(seed.encode()).digest()[:4], "big") % len(options)]


def look_of(home_id: str) -> dict:
    """A home's look: its family, and its one choice out of each of the family's lists."""
    name = pick(f"{home_id}:look", LOOKS)
    f = LOOKS[name]
    return {"id": name, **{k: v for k, v in f.items() if not isinstance(v, list)}, "wall": pick(f"{home_id}:wall", f["walls"]), "quiets": f["quiet"], "kitchen": pick(f"{home_id}:kitchen", f["kitchen"]), "tile": pick(f"{home_id}:tile", TILES)}


def materials(look: dict, room: dict, home_id: str) -> dict:
    kind = room["kind"]
    wall = look["wall"]
    if kind in ("bedroom", "primary_bedroom", "office", "library", "dressing", "music", "studio", "games", "media"):
        wall = pick(f"{home_id}:{room['id']}:paint", look["quiets"])
    if kind in ("library", "media") and pick(f"{home_id}:{room['id']}:deep", [0, 1]):
        wall = look["deep"]
    tiled = kind in TILE_ROOMS
    bare = kind in ("garage", "storage")
    if kind == "utility":
        tiled = True
    floor, finish = (look["tile"], "tile") if tiled else ("#a5a39c", "concrete") if kind == "garage" else (look["floor"], "timber")
    return {
        "wall": "#e7e5df" if bare else wall, "accent_wall": look["deep"], "trim": "#f3f0e8", "ceiling": "#f4f2ec", "wall_finish": "matte_plaster",
        "light_temperature_k": 2900, "wood": look["wood"], "fabric": look["fabric"], "metal": look["metal"], "countertop": "#e9e6df",
        "floor": floor, "floor_finish": finish, "roughness": 0.7,
    }  # fmt: skip
