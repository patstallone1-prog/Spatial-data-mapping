#!/usr/bin/env python3
"""Count what a run found: cover, shapes, coverings, things, and how the shapes agree with the published hips.

    python tools/vision/roofs/tally.py --work work/ --roofs roofs/ [--shapes shapes.json]

"Good photo cover": one flight shows at least 95 % of the building and at least 40 % of the main part in the sun.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--roofs", required=True, type=Path)
    parser.add_argument("--shapes", type=Path, help="kerbside.roof_shapes/1, for its hips")
    args = parser.parse_args()
    looks = {r["id"]: r for r in map(json.loads, (args.work / "looks.jsonl").read_text().splitlines())}
    shapes, coarse, covers, families, kinds, states, cover = (Counter() for _ in range(7))
    by_district: dict = defaultdict(Counter)
    kind_roofs, sure, margins, moved, hips = Counter(), [], [], [], Counter()
    known = json.loads(args.shapes.read_text())["buildings"] if args.shapes else {}
    for path in sorted(args.roofs.glob("*.json")):
        got = json.loads(path.read_text())
        states[got["state"]] += 1
        district = by_district[got["district"]]
        district["all"] += 1
        if got["state"] != "measured":
            continue
        shapes[got["shape"]["id"]] += 1
        coarse[got["shape"]["coarse"]] += 1
        margins.append(got["shape"].get("margin", 0))
        moved.append(float(np.hypot(*got["place"]["outline_moved_m"])))
        main_part = next((p for p in got["parts"] if p["id"] == got["main_part"]), {})
        tone = main_part.get("colour")
        look = looks.get(got["building_id"], {})
        whole = [k for k in ("noaa-2022", "noaa-2025") if look.get(k, {}).get("cover", 0) >= 0.95]
        cover["both flights whole" if len(whole) == 2 else "one flight whole" if whole else "no flight whole"] += 1
        good = bool(tone and tone["source"] in whole and tone["sunlit_share"] >= 0.4 and not tone.get("only_in_shade"))
        cover["good"] += good
        district["good"] += good
        cover["colour only in shade"] += bool(tone and tone.get("only_in_shade"))
        cover["no colour"] += tone is None
        cover["changed between the flights"] += bool(tone and tone["covered_anew"])
        if tone:
            covers[main_part["material"]["id"]] += 1
            families[main_part["material"]["family"]] += 1
            sure.append(main_part["material"]["confidence"])
        kinds.update(f["kind"] for f in got["features"])
        kind_roofs.update({f["kind"] for f in got["features"]})
        if got["building_id"] in known:
            hips[f"published {known[got['building_id']].get('roof')}: here {got['shape']['coarse']}"] += 1
    total = sum(states.values())
    print("states", dict(states))
    print("cover", {k: f"{v} ({v / total:.0%})" for k, v in cover.items()})
    print("by district", {k: f"{v['good']}/{v['all']} good ({v['good'] / v['all']:.0%})" for k, v in by_district.items()})
    print("coarse", dict(coarse.most_common()))
    print("shapes", dict(shapes.most_common()))
    print("coverings", dict(covers.most_common()), "families", dict(families.most_common()))
    print("things (count, roofs with one)", {k: (v, kind_roofs[k]) for k, v in kinds.most_common()})
    print("outline moved, m: median", round(float(np.median(moved)), 2), "90 %", round(float(np.percentile(moved, 90)), 2),
          "| shape margin under 0.05:", f"{np.mean(np.array(margins) < 0.05):.0%}", "| covering confidence median", round(float(np.median(sure)), 2))
    if known:
        print("against the published shapes", dict(hips.most_common()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
