"""Paint against property lines and windows on the designed fronts (docs/84-buildings.md).

    python scripts/audit_exterior_paint.py [docs/storefront-exteriors.json] [--area W S E N]

For every designed front in the area: a tenant's paint (its facade span u0..u1 on an edge) that
runs past the footprint's edge (over the property line), a split between two tenants' paint that
falls through a window or door, an opening outside its own tenant's span, and touching tenants on
one edge painted the same (delta E under 10)."""
from __future__ import annotations

import argparse
import collections
import json
import math
import sys

MARINA = (-122.4478, 37.7983, -122.4310, 37.8082)


def lab(hex_colour: str) -> tuple[float, float, float]:
    rgb = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    x = (0.4124 * lin[0] + 0.3576 * lin[1] + 0.1805 * lin[2]) / 0.95047
    y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
    z = (0.0193 * lin[0] + 0.1192 * lin[1] + 0.9505 * lin[2]) / 1.08883
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116  # noqa: E731
    return 116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))


def delta_e(a: str, b: str) -> float:
    return math.dist(lab(a), lab(b))


def audit(plans: dict, area=MARINA) -> dict:
    out = collections.Counter()
    cases: dict[str, list] = collections.defaultdict(list)
    for bid, plan in plans.items():
        pts = plan.get("canonical_points") or []
        if not pts:
            continue
        cx = sum(p[0] for p in pts) / len(pts)
        cy = sum(p[1] for p in pts) / len(pts)
        if not (area[0] <= cx <= area[2] and area[1] <= cy <= area[3]):
            continue
        out["plans"] += 1
        by_edge = collections.defaultdict(list)
        for f in plan.get("facades", []):
            out["facades"] += 1
            length = math.dist(f["a"], f["b"])
            by_edge[f["edge"]].append(f)
            if f["u1"] > length + 0.05 or f["u0"] < -0.05:
                out["paint_past_property_line"] += 1
                cases["paint_past_property_line"].append([bid, f["id"], round(f["u0"], 2), round(f["u1"], 2), round(length, 2)])
            for o in f.get("openings", []):
                if o["u"] < f["u0"] - 0.02 or o["u"] + o["w"] > f["u1"] + 0.02:
                    out["opening_outside_its_tenant"] += 1
                    cases["opening_outside_its_tenant"].append([bid, f["id"], o["kind"], round(o["u"], 2), round(o["w"], 2), round(f["u0"], 2), round(f["u1"], 2)])
        for edge, facades in by_edge.items():
            facades.sort(key=lambda f: f["u0"])
            for f, g in zip(facades, facades[1:]):
                out["tenant_splits"] += 1
                split = f["u1"]
                for h in (f, g):
                    for o in h.get("openings", []):
                        if o["u"] + 0.02 < split < o["u"] + o["w"] - 0.02:
                            out["split_through_opening"] += 1
                            cases["split_through_opening"].append([bid, h["id"], o["kind"], round(o["u"], 2), round(o["w"], 2), round(split, 2)])
                a, b = (f.get("palette") or {}).get("wall"), (g.get("palette") or {}).get("wall")
                if a and b and f.get("tenant_id") != g.get("tenant_id") and delta_e(a, b) < 10:
                    out["touching_tenants_same_paint"] += 1
                    cases["touching_tenants_same_paint"].append([bid, f["id"], g["id"], a, b, round(delta_e(a, b), 1)])
    return {"counts": dict(out), "cases": {k: v for k, v in cases.items()}}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("plans", nargs="?", default="docs/storefront-exteriors.json")
    ap.add_argument("--area", nargs=4, type=float, default=MARINA)
    ap.add_argument("--json")
    args = ap.parse_args(argv)
    data = json.load(open(args.plans))
    result = audit(data.get("buildings", data), tuple(args.area))
    if args.json:
        json.dump(result, open(args.json, "w"), indent=1)
    print(json.dumps(result["counts"]))
    for kind, rows in result["cases"].items():
        print(kind, len(rows), rows[:5])
    return 0


if __name__ == "__main__":
    sys.exit(main())
