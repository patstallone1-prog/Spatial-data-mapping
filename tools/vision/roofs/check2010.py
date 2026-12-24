#!/usr/bin/env python3
"""Hold measured heights and pitches against an independent survey: the 2010 laser flight of the same city.

    python tools/vision/roofs/check2010.py --work work/ --roofs roofs/ --count 10 --seed 1

Source: USGS ARRA-CA_GoldenGate_2010 (public domain), about two points a square metre, read node by node from the
public EPT store: another year, another sensor, another crew than the 2023 survey the roofs are measured on.
Roofs rebuilt between the two flights differ for that reason, so medians are the figure to read.
"""

from __future__ import annotations

import argparse
import io
import json
import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from measure import frame_for

BASE = "https://usgs-lidar-public.s3.amazonaws.com/ARRA-CA_GoldenGate_2010"
AGENT = {"User-Agent": "asset-fetch/1.0"}


class Survey:
    def __init__(self, keep: Path):
        import requests

        self.web, self.keep = requests.Session(), keep
        self.web.headers.update(AGENT)
        keep.mkdir(parents=True, exist_ok=True)
        head = json.loads(self._get("ept.json"))
        self.low, self.size = np.array(head["bounds"][:3], float), float(head["bounds"][3] - head["bounds"][0])
        self.counts: dict = {}
        self._more("0-0-0-0")

    def _get(self, name: str) -> bytes:
        path = self.keep / name.replace("/", "_")
        if not path.exists():
            r = self.web.get(f"{BASE}/{name}", timeout=60)
            r.raise_for_status()
            path.write_bytes(r.content)
        return path.read_bytes()

    def _more(self, key: str) -> None:
        self.counts |= json.loads(self._get(f"ept-hierarchy/{key}.json"))

    def points(self, box) -> np.ndarray:
        """x, y (web mercator), z, class, of every point in the box."""
        import laspy

        out, todo = [], ["0-0-0-0"]
        while todo:
            key = todo.pop()
            d, x, y, z = map(int, key.split("-"))
            size = self.size / 2**d
            x0, y0 = self.low[0] + x * size, self.low[1] + y * size
            if x0 > box[2] or y0 > box[3] or x0 + size < box[0] or y0 + size < box[1] or key not in self.counts:
                continue
            if self.counts[key] == -1:
                self._more(key)
            if self.counts.get(key, 0) > 0:
                las = laspy.read(io.BytesIO(self._get(f"ept-data/{key}.laz")))
                p = np.column_stack([las.x, las.y, las.z, las.classification])
                out.append(p[(p[:, 0] >= box[0]) & (p[:, 0] <= box[2]) & (p[:, 1] >= box[1]) & (p[:, 1] <= box[3])])
            todo += [f"{d + 1}-{2 * x + i}-{2 * y + j}-{2 * z + k}" for i in (0, 1) for j in (0, 1) for k in (0, 1)]
        return np.vstack(out) if out else np.zeros((0, 4))


def plane(p: np.ndarray) -> tuple[float, np.ndarray, int]:
    """Pitch in degrees, downhill direction, points used: least squares, twice trimmed."""
    use = np.ones(len(p), bool)
    for _ in range(4):
        a = np.column_stack([p[use, 0], p[use, 1], np.ones(use.sum())])
        c = np.linalg.lstsq(a, p[use, 2], rcond=None)[0]
        off = np.abs(p[:, 0] * c[0] + p[:, 1] * c[1] + c[2] - p[:, 2])
        use = off < max(0.15, 2.5 * np.median(off))
        if use.sum() < 6:
            break
    return float(np.degrees(np.arctan(np.hypot(c[0], c[1])))), -c[:2], int(use.sum())


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--roofs", required=True, type=Path)
    parser.add_argument("--count", type=int, default=10)
    parser.add_argument("--seed", type=int, default=1)
    args = parser.parse_args()
    from rasterio.warp import transform
    from shapely import contains_xy
    from shapely.geometry import Polygon

    everyone = {b["id"]: b for b in json.loads((args.work / "buildings.json").read_text())["buildings"]}
    survey = Survey(args.work / "ept2010")
    order = sorted(everyone)
    random.Random(args.seed).shuffle(order)
    heights, pitches = [], []
    for bid in order:
        if len(heights) >= args.count and len({p[0] for p in pitches}) >= args.count:
            break
        got = json.loads((args.roofs / f"{bid}.json").read_text())
        if got["state"] != "measured" or not got["main_part"]:
            continue
        main_part = next(p for p in got["parts"] if p["id"] == got["main_part"])
        slopes = [f for f in got["facets"] if f["pitch_deg"] >= 12 and f["area_m2"] >= 15]
        want_height, want_pitch = len(heights) < args.count, bool(slopes) and len({p[0] for p in pitches}) < args.count
        if not (want_height or want_pitch):
            continue
        frame = frame_for(everyone[bid])
        moved = np.array(got["place"]["outline_moved_m"])
        shift = np.array([moved @ frame.u, moved @ frame.v])
        ring = frame.to_utm(np.array(got["outline"]) + shift)
        lon, lat = transform("EPSG:6339", "EPSG:3857", ring[:, 0].tolist(), ring[:, 1].tolist())
        raw = survey.points((min(lon) - 12, min(lat) - 12, max(lon) + 12, max(lat) + 12))
        if len(raw) < 30:
            continue
        e, n = transform("EPSG:3857", "EPSG:6339", raw[:, 0].tolist(), raw[:, 1].tolist())
        d = np.column_stack([e, n]) - frame.origin
        local = np.column_stack([d @ frame.u, d @ frame.v]) - shift

        def inside(shape, by):
            area = Polygon(shape).buffer(0).buffer(-by)
            return raw[contains_xy(area, local[:, 0], local[:, 1]), 2], local[contains_xy(area, local[:, 0], local[:, 1])]  # noqa: B023

        if want_height:
            z, _ = inside(main_part["ring"], 0.6)
            if len(z) >= 8:
                here = got["ground_height_navd88_m"] + main_part["height_m"]
                heights.append((bid, got["shape"]["id"], main_part["height_m"], round(here, 2), round(float(np.median(z)), 2), round(here - float(np.median(z)), 2)))
        if want_pitch:
            for f in slopes[:2]:
                z, xy = inside(f["ring"], 0.4)
                if len(z) < 12:
                    continue
                pitch, _, used = plane(np.column_stack([xy, z]))
                pitches.append((bid, got["shape"]["id"], f["area_m2"], f["pitch_deg"], round(pitch, 1), round(f["pitch_deg"] - pitch, 1), used, len(z)))
    print("roof level: id, shape, height over ground, elevation 2023, 2010, difference")
    for row in heights:
        print("  ", *row)
    off = np.array([h[-1] for h in heights])
    print(f"level: {len(off)} roofs, median difference {np.median(off):+.2f} m, median size {np.median(np.abs(off)):.2f} m, within 0.3 m of the median {np.mean(np.abs(off - np.median(off)) < 0.3):.0%}")
    print("pitch: id, shape, area, degrees 2023, 2010, difference, points used, points")
    for row in pitches:
        print("  ", *row)
    off = np.array([p[5] for p in pitches])
    print(f"pitch: {len(off)} faces of {len({p[0] for p in pitches})} roofs, median difference {np.median(off):+.1f}, median size {np.median(np.abs(off)):.1f}, 90 % within {np.percentile(np.abs(off), 90):.1f} degrees")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
