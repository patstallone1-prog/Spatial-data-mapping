#!/usr/bin/env python3
"""The floors of the houses with rooms, kept for exports that build no rooms (docs/190, docs/147).

A whole export writes each house's floor height into its doors files. ``export_tiles.mjs --ground-only`` builds no
rooms, so it reads them here to take the ground out from over the floors.

    python3 tools/unreal/house_floors.py <export dir> [<export dir> ...]

Later folders win. Writes tools/unreal/house-floors.json: { floors: { osm id: metres above the page's nought } }.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

OUT = Path(__file__).with_name("house-floors.json")


def floors(folders: list[Path]) -> dict[str, float]:
    out: dict[str, float] = {}
    for folder in folders:
        files = sorted((folder / "doors").glob("tile_*.json"))
        if not files:
            raise SystemExit(f"{folder}: no doors files")
        for file in files:
            for osm, room in json.loads(file.read_text())["rooms"].items():
                out[osm] = round(float(room["floor"]), 3)
    return dict(sorted(out.items()))


def main() -> None:
    got = floors([Path(a) for a in sys.argv[1:]])
    if not got:
        raise SystemExit("name the exports to read")
    OUT.write_text(json.dumps({"schema": "kerbside.house-floors/1", "units": "metres, the page's height", "floors": got}, separators=(",", ":")) + "\n")
    print(f"{len(got)} floors, {OUT.stat().st_size / 1000:.0f} kB -> {OUT}")


if __name__ == "__main__":
    main()
