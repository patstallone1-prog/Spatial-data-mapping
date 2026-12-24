"""Fit a measured roof to the closed list of shapes in vocabulary.json."""

from __future__ import annotations

import json
import math
from pathlib import Path

VOCABULARY = Path(__file__).with_name("vocabulary.json")
#: How far outside its range a descriptor may lie before it counts for nothing.
SOFT = {"levels": 1, "wells": 1, "wells_enclosed": 1, "dormers": 1, "facets": 3, "tilt": 2.5, "slenderness": 0.35,
        "level_gap": 1.0, "valleys_parallel": 1, "mansard_sides": 1, "turret": 1, "rooms": 0.04, "well_share": 0.06}


def load() -> dict:
    return json.loads(VOCABULARY.read_text())


def member(value: float, lo: float, hi: float, soft: float) -> float:
    if lo <= value <= hi:
        return 1.0
    return max(0.0, 1 - (lo - value if value < lo else value - hi) / soft)


def score(entry: dict, d: dict) -> float:
    """Weighted geometric mean of how well each expected descriptor holds: one bad miss costs a lot."""
    total = weight = 0.0
    for key, (lo, hi, w) in entry["expect"].items():
        if w <= 0:
            continue
        m = member(float(d.get(key, 0)), lo, hi, SOFT.get(key, 0.25))
        total += w * math.log(max(m, 0.04))
        weight += w
    return math.exp(total / weight) * entry.get("prior", 1.0)


def fit_shape(vocabulary: dict, d: dict) -> dict:
    ranked = sorted(((score(e, d), len(e["expect"]), e["id"]) for e in vocabulary["shapes"]), reverse=True)
    best, second = ranked[0], ranked[1]
    fits = best[0] >= vocabulary["none_fits_below"]
    return {"id": best[2] if fits else "none_fits", "closest": best[2], "score": round(best[0], 3),
            "runner_up": {"id": second[2], "score": round(second[0], 3)}}


#: Which coarse class each entry belongs to, for comparing with labels and with older files.
def coarse(shape_id: str) -> str:
    if shape_id.startswith(("flat", "false_front_flat")):
        return "flat"
    if shape_id.startswith(("front_", "mansard_front", "mixed_flat")):
        return "part_pitched"
    if shape_id.startswith(("hip", "pyramid")):
        return "hip"
    if shape_id.startswith(("gable", "false_front_gable", "gambrel")):
        return "gable"
    if shape_id.startswith("shed"):
        return "shed"
    return "none_fits" if shape_id == "none_fits" else "other"
