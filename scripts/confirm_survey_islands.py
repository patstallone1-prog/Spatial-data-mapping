#!/usr/bin/env python3
"""Confirm or reject the surveyed kerb rings the photograph could not see raised (docs/111).

For each ``survey_unconfirmed`` island in ``docs/sf-corridor-islands.json``:

- the lidar's ground returns round it (USGS 3DEP): is its inside a kerb above the road?
- the city's street trees (``docs/sf-tree-survey``, DataSF): a median tree on it?
- the streets' centre lines (``docs/sf-corridor-3d.json``): a carriageway through its middle?

``smc.islands.confirm.judge`` decides. A confirmed ring gets ``confirmed_by`` (the page keeps it
as it keeps a photographed one: module 15 ``surveyedIslandKept``); a rejected one gets
``evidence_against`` (recorded, not dropped: a light or a crossing on it still keeps it, as now).
Every ring gets ``evidence``: the lidar's step and counts, the trees, the centre line.

    python scripts/confirm_survey_islands.py [--limit N] [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from smc.islands.confirm import centre_line_through, judge, lidar_step, trees_on  # noqa: E402

ISLANDS = ROOT / "docs" / "sf-corridor-islands.json"
WORLD = ROOT / "docs" / "sf-corridor-3d.json"
TREES = ROOT / "docs" / "sf-tree-survey"


def enu(lon: float, lat: float, lon0: float, lat0: float) -> tuple[float, float]:
    return ((lon - lon0) * 111_320.0 * math.cos(math.radians(lat0)), (lat - lat0) * 111_320.0)


def median_trees() -> list[tuple[float, float]]:
    out = []
    for f in sorted(TREES.glob("*.json")):
        data = json.loads(f.read_text())
        if not isinstance(data, list):
            continue
        out.extend((t["p"][0], t["p"][1]) for t in data if isinstance(t, dict) and t.get("site") == "median" and t.get("p"))
    return out


def centre_lines() -> list[list[tuple[float, float]]]:
    world = json.loads(WORLD.read_text())
    return [[(p[0], p[1]) for p in w["points"]] for w in world["ways"] if w.get("kind") == "street" and len(w.get("points") or []) >= 2]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    from smc.lidar.ept import SF_DATASET, EptReader

    payload = json.loads(ISLANDS.read_text())
    todo = [i for i in payload["islands"] if i.get("basis") == "survey_unconfirmed" and not i.get("rejected_by")]
    if args.limit:
        todo = todo[: args.limit]
    trees, lines = median_trees(), centre_lines()
    reader = EptReader(SF_DATASET, cache=False)
    verdicts: Counter = Counter()
    started = time.time()
    for k, island in enumerate(todo):
        ring_ll = island["p"]
        lon0 = sum(p[0] for p in ring_ll) / len(ring_ll)
        lat0 = sum(p[1] for p in ring_ll) / len(ring_ll)
        ring = [enu(p[0], p[1], lon0, lat0) for p in ring_ll]
        reach = max(max(abs(x), abs(y)) for x, y in ring) + 4.0
        near = lambda q: abs(q[0] - lon0) < 0.003 and abs(q[1] - lat0) < 0.003  # noqa: E731
        t_local = [enu(t[0], t[1], lon0, lat0) for t in trees if near(t)]
        l_local = [[enu(p[0], p[1], lon0, lat0) for p in line] for line in lines if any(near(p) for p in line)]
        step = None
        for attempt in range(3):
            try:
                cloud = reader.around(lat0, lon0, reach, resolution_m=0.15).ground()
                # The cloud's own frame is about (lat0, lon0) too: the ring is in it.
                step = lidar_step(cloud.east, cloud.north, cloud.up, ring)
                break
            except Exception as exc:  # the network: try again, then judge without it
                if attempt == 2:
                    print(f"  {k}: lidar {exc}", flush=True)
                time.sleep(3 * (attempt + 1))
        n_trees = trees_on(t_local, ring)
        through = centre_line_through(l_local, ring)
        verdict, why = judge(step, n_trees, through)
        island["evidence"] = {
            "lidar_step_m": None if step is None or step.median_m is None else round(step.median_m, 3),
            "lidar_raised_share": None if step is None else round(step.raised_share, 2),
            "lidar_points": None if step is None else [step.inside_n, step.road_n],
            "median_trees": n_trees, "centre_line_through": through, "verdict": verdict, "why": why,
            "sources": ["usgs_3dep:" + SF_DATASET, "datasf_street_trees", "osm_centre_lines"],
        }
        island.pop("confirmed_by", None)
        island.pop("evidence_against", None)
        if verdict == "confirmed":
            island["confirmed_by"] = why
        elif verdict == "rejected":
            island["evidence_against"] = why
        verdicts[(verdict, why)] += 1
        print(f"  {k + 1}/{len(todo)} {island.get('lines')} {verdict} ({why}) step={island['evidence']['lidar_step_m']} "
              f"trees={n_trees} through={through} {time.time() - started:.0f} s", flush=True)
    payload.setdefault("stats", {})["evidence"] = {f"{v}:{w}": n for (v, w), n in sorted(verdicts.items())}
    print(json.dumps(payload["stats"]["evidence"], indent=1))
    if not args.dry_run:
        ISLANDS.write_text(json.dumps(payload, separators=(",", ":")) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
