"""Plans of many rooms as the furnisher lays them out, and how often each arrangement is taken.

    PYTHONPATH=src python tools/interiors/arrangement_sheet.py out.png [seeds]
"""
from __future__ import annotations

import collections
import math
import sys
import time

from PIL import Image, ImageDraw
from shapely.geometry import LineString, box

from smc.interiors.inference.catalog import Catalog
from smc.interiors.inference.furnish import RoomFurnisher
from smc.interiors.inference.style import house_style

SIZES = {
    "living": [(3.4, 4.2), (4.2, 5.2), (3.6, 7.2)], "kitchen": [(2.4, 4.2), (3.4, 4.0), (4.0, 4.6)], "bedroom": [(2.8, 3.2), (3.2, 4.0)], "primary_bedroom": [(3.6, 4.4)],
    "full_bathroom": [(1.7, 2.5), (2.3, 2.8), (2.6, 3.2)], "office": [(3.0, 3.6)], "dining": [(3.2, 4.0)],
}
COLOUR = {"bed": "#8fb0d8", "sofa": "#d59a6a", "armchair": "#e0b088", "tv_stand": "#555", "coffee_table": "#b58b5b", "counter": "#c9c2b4", "sink_counter": "#8fc7d0", "cooker": "#d86a5a", "refrigerator": "#9aa3ad",
          "bath_shower": "#a9d8e6", "shower": "#6cc0dc", "toilet": "#eee", "bath_sink": "#cfe8ee", "desk": "#b58b5b", "office_chair": "#777", "rug": "#efe3cf", "nightstand": "#a77f55", "wardrobe": "#7c5f43", "dresser": "#93714f"}


def room(kind, w, d, seed):
    k = f"sheet{seed}:{kind}:{w}x{d}"
    data = {"id": k, "kind": kind, "shape": box(0, 0, w, d), "materials": {}}
    doors = [LineString([(0.25, 0), (1.1, 0)])] if seed % 2 else [LineString([(0, d - 1.1), (0, d - 0.25)])]
    window = {"a": (w, 0), "b": (w, d), "u": d / 2 - 0.6, "w": 1.2, "v": 0.9, "h": 1.3}
    f = RoomFurnisher(data, house_style(k, 140, 900), Catalog(), doors, 0.0, windows=[window], dress=True)
    try:
        return data, f.furnish(), doors
    except ValueError as error:
        return data, str(error), doors


def main(out, seeds=4):
    cell, scale = 300, 38
    rows = [(k, s) for k, sizes in SIZES.items() for s in sizes]
    sheet = Image.new("RGB", (cell * seeds, cell * len(rows)), "#f4f1ea")
    tally = collections.defaultdict(collections.Counter)
    t0, n = time.time(), 0
    for r, (kind, (w, d)) in enumerate(rows):
        for seed in range(max(seeds, 24)):
            data, items, doors = room(kind, w, d, seed)
            n += 1
            tally[kind][data.get("arrangement", "none" if isinstance(items, list) else "FAILED")] += 1
            if seed >= seeds:
                continue
            g, x0, y0 = ImageDraw.Draw(sheet), seed * cell + 12, r * cell + 26
            g.text((x0, y0 - 18), f"{kind} {w}x{d} {data.get('arrangement', '-')}", fill="#222")
            g.rectangle([x0, y0, x0 + w * scale, y0 + d * scale], fill="#fff", outline="#222", width=3)
            for line in doors:
                g.line([(x0 + x * scale, y0 + y * scale) for x, y in line.coords], fill="#3a9", width=5)
            g.line([x0 + w * scale, y0 + (d / 2 - 0.6) * scale, x0 + w * scale, y0 + (d / 2 + 0.6) * scale], fill="#49f", width=5)
            if not isinstance(items, list):
                g.text((x0 + 6, y0 + 6), items[-40:], fill="red")
                continue
            for item in sorted(items, key=lambda i: i["role"] != "rug"):
                if item["support"]["kind"] != "floor" or item["position_m"][1] > 0.5:
                    continue
                pts = [(x0 + x * scale, y0 + y * scale) for x, y in item["footprint"]["coordinates"][0]]
                g.polygon(pts, fill=COLOUR.get(item["role"], "#cbb7dd"), outline="#444")
                x, _, y = item["position_m"]
                a = math.radians(item["rotation_deg"])
                g.line([x0 + x * scale, y0 + y * scale, x0 + (x - math.sin(a) * item["size_m"][2] / 2) * scale, y0 + (y + math.cos(a) * item["size_m"][2] / 2) * scale], fill="#a00")
    sheet.save(out)
    print(f"{n} rooms, {1000 * (time.time() - t0) / n:.0f} ms each")
    for kind, counts in tally.items():
        print(kind, dict(counts))


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 4)
