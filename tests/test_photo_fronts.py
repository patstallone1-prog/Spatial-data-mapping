"""The fronts read off photographs (tools/build_photo_fronts.py): each stands on its house, as the page asks of a fit."""

import json
import math
from itertools import pairwise
from pathlib import Path

import pytest

DOCS = Path(__file__).resolve().parents[1] / "docs"
MANIFEST = json.loads((DOCS / "sf-corridor-frontage-fits.manifest.json").read_text())
TILES = [t for t in MANIFEST["tiles"] if t["region"] == "sf-photo-fronts"]
FITS = {k: v for t in TILES for k, v in json.loads((DOCS / t["path"]).read_text())["buildings"].items()}


def test_every_tile_is_there_and_counted():
    assert len(FITS) == sum(t["count"] for t in TILES) > 500
    assert MANIFEST["houses"] == sum(t["count"] for t in MANIFEST["tiles"])


def test_no_house_has_two_fits():
    others = {b for t in MANIFEST["tiles"] if t["region"] != "sf-photo-fronts"
              for b in json.loads((DOCS / t["path"]).read_text())["buildings"]}
    assert not others & set(FITS)


@pytest.mark.parametrize("role", ["window", "garage", "entrance"])
def test_openings_stand_on_the_wall(role):
    for key, f in FITS.items():
        for o in f["openings"]:
            if o["role"] == role:
                assert o["u"] >= 0 and o["u"] + o["w"] <= f["width_m"], key
                assert o["v"] >= 0 and o["v"] + o["h"] <= f["height_m"] - 0.1, key


def test_no_two_openings_share_a_place():
    for key, f in FITS.items():
        seen = f["openings"]
        for i, a in enumerate(seen):
            for b in seen[i + 1:]:
                over = min(a["u"] + a["w"], b["u"] + b["w"]) - max(a["u"], b["u"])
                up = min(a["v"] + a["h"], b["v"] + b["h"]) - max(a["v"], b["v"])
                if {a["role"], b["role"]} != {"window"}:
                    assert over <= 0.051 or up <= 0.051, key


def test_fronts_lie_on_an_edge_of_the_outline():
    k = 87962.735
    for key, f in FITS.items():
        a, b = [(p[0] * k, p[1] * 111320) for p in (f["a"], f["b"])]
        length = math.dist(a, b)
        t = ((b[0] - a[0]) / length, (b[1] - a[1]) / length)
        ring = [(p[0] * k, p[1] * 111320) for p in f["canonical_footprint"]]
        off = [max(abs((p[0] - a[0]) * -t[1] + (p[1] - a[1]) * t[0]) for p in edge)
               for edge in pairwise(ring) if math.dist(*edge) > 0.03]
        assert min(off) < 0.06, key


def test_the_colours_seen_are_on_the_houses():
    walls = [f["appearance"]["colour"] for f in FITS.values() if f["appearance"].get("colour")]
    assert len(walls) > 0.85 * len(FITS)
    assert len(set(walls)) > 300 and all(len(c) == 7 and c[0] == "#" for c in walls)


def test_a_colour_keeps_the_hue_that_was_seen():
    from tools.build_photo_fronts import colour, lab
    # A yellow house whose correction for the light turned it grey, and one read too poorly to use.
    _, a, b = lab(colour({"hex": "#ecc77d", "paint_hex": "#a0a09c", "confidence": 0.8, "shade": False}))
    assert b > 30 and abs(a) < 12
    assert colour({"hex": "#8a6a58", "paint_hex": "#c0a090", "confidence": 0.43}) is None
