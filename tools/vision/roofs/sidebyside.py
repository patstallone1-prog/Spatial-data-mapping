#!/usr/bin/env python3
"""Photo, height and layout side by side, for looking at (macOS: the SVG is drawn by Quick Look).

    python tools/vision/roofs/sidebyside.py --work work/ --roofs roofs/ --out pictures/ --ids 1,2,3
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import labelsheet  # noqa: E402
import layout as drawing  # noqa: E402
import surface  # noqa: E402
from windows import CELL, Store  # noqa: E402
from measure import frame_for  # noqa: E402


def render(svg: str, width: int, height: int) -> np.ndarray | None:
    """Quick Look only draws a square: the drawing is put in the corner of one, and cut out again."""
    side = max(width, height)
    box = [float(v) for v in re.search(r'viewBox="([^"]+)"', svg)[1].split()]
    size = max(box[2:])
    svg = re.sub(r'viewBox="[^"]+" width="[^"]+" height="[^"]+"', f'viewBox="{box[0]} {box[1]} {size} {size}" width="1000" height="1000"', svg, count=1)
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "roof.svg"
        path.write_text(svg)
        subprocess.run(["qlmanage", "-t", "-s", str(side), "-o", folder, str(path)], capture_output=True, timeout=60, check=False)
        image = cv2.imread(str(path) + ".png")
    if image is None:
        return None
    image = cv2.resize(image, (side, side), interpolation=cv2.INTER_AREA)
    return image[:height, :width]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--roofs", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--ids", required=True, help="building ids, or a sample file")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    store = Store(args.work)
    everyone = {b["id"]: b for b in json.loads((args.work / "buildings.json").read_text())["buildings"]}
    if args.ids.endswith(".json"):
        names = {s["id"]: s["n"] for s in json.loads(Path(args.ids).read_text())["sample"]}
    else:
        names = {i: i for i in args.ids.split(",")}
    for bid, name in names.items():
        path = args.roofs / f"{bid}.json"
        if not path.exists():
            print(name, bid, "not measured")
            continue
        got = json.loads(path.read_text())
        frame = frame_for(everyone[bid])
        moved = np.array(got["place"]["outline_moved_m"])
        shift = np.array([moved @ frame.u, moved @ frame.v])
        scale = max(4, min(10, 760 // max(frame.rows, frame.cols)))
        panels = []
        for key in ("noaa-2022", "noaa-2025"):
            off = got["sources"].get(key, {}).get("offset_m", (0, 0))
            photo = store.photo(key, frame, off, 2)
            image = photo["rgb"] if photo else np.zeros((frame.rows * 2, frame.cols * 2, 3), np.uint8)
            panels.append(labelsheet.with_grid(image, frame, scale, frame.ring + shift))
        h = store.heights(frame)
        panels.append(labelsheet.with_grid(labelsheet.relief(surface.fill(h["mid"], h["valid"])), frame, scale, frame.ring + shift))
        svg = drawing.draw(got, scale / CELL)
        head = svg.split("width=\"", 1)[1]
        width, height = int(head.split('"')[0]), int(head.split('height="')[1].split('"')[0])
        image = render(svg, width, height)
        if image is None:
            image = np.full((height, width, 3), 255, np.uint8)
        tall = max(panels[0].shape[0], height)
        row = [np.vstack([p, np.full((tall - p.shape[0], p.shape[1], 3), 30, np.uint8)]) for p in panels]
        row.append(np.vstack([image[..., ::-1], np.full((tall - height, width, 3), 255, np.uint8)]))
        sheet = np.hstack(row)
        cv2.imwrite(str(args.out / f"{name}.png"), sheet[..., ::-1])
        print(name, bid, got.get("shape", {}).get("id"), got.get("shape", {}).get("score"), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
