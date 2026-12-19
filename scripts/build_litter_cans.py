#!/usr/bin/env python3
"""The public litter and recycling cans OpenStreetMap maps on the corridor's pavements.

Reads the corridor's detail features (``docs/sf-corridor-detail-*.json``: OpenStreetMap points
with their tags) and keeps ``amenity=waste_basket`` (a litter can) and ``amenity=recycling``
(a recycling can or container), each where it was mapped. Nothing is added where none is
mapped. The page draws them (module 21, addLitterCans: bin-models.mjs) and the living city's
people throw their rubbish into them (view.mjs, the ``litter_bin`` surface).

    python3 scripts/build_litter_cans.py

Writes ``docs/litter-cans.json``. Licence: OpenStreetMap, ODbL (attributed on the page).
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KINDS = {"waste_basket": "litter", "recycling": "recycling"}
OUT = ROOT / "docs/litter-cans.json"


def cans(features: list[dict]) -> list[dict]:
    """The cans among detail features: [{id, p: [lon, lat], kind}] in id order, each id once."""
    out, seen = [], set()
    for f in features:
        fields = f.get("fields") or {}
        tags, point = fields.get("tags") or {}, fields.get("point")
        kind = KINDS.get(tags.get("amenity"))
        if not kind or not isinstance(point, list) or len(point) != 2 or f.get("key") in seen:
            continue
        # A recycling *centre* (a yard, a depot) is not a can on the pavement.
        if kind == "recycling" and tags.get("recycling_type") == "centre":
            continue
        seen.add(f.get("key"))
        out.append({"id": f.get("key"), "p": [round(float(point[0]), 7), round(float(point[1]), 7)], "kind": kind})
    return sorted(out, key=lambda c: str(c["id"]))


def main() -> None:
    features = []
    for path in sorted((ROOT / "docs").glob("sf-corridor-detail-*.json")):
        features += json.loads(path.read_text()).get("features") or []
    found = cans(features)
    OUT.write_text(json.dumps({"schema": "kerbside.litter_cans/1", "source": "OpenStreetMap amenity=waste_basket|recycling (ODbL)",
                               "basis": "mapped points only: a can stands where one was mapped", "cans": found}, separators=(",", ":")) + "\n")
    print(f"{len(found)} cans -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
