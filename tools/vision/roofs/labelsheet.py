#!/usr/bin/env python3
"""Pictures for labelling roofs by hand, made from the raw sources only: no result of the reader is on them.

    python tools/vision/roofs/labelsheet.py --work work/ --out test/ --district Marina --per-district 13

Picks buildings by a fixed seed, equally from the districts: half at random, half from the third whose raw
heights vary most (else nearly every sample is a plain flat roof). For each: the August 2022 photograph,
the February 2025 one and the shaded LiDAR surface, street side down, with a metre grid.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import colour  # noqa: E402
import place  # noqa: E402
import surface  # noqa: E402
from windows import CELL, FLIGHTS, Frame, Store  # noqa: E402

SEED = 1223


def relief(z: np.ndarray) -> np.ndarray:
    """Height tint under a hillshade."""
    lo, hi = np.percentile(z, [12, 99.5])
    tint = cv2.applyColorMap(np.uint8(np.clip((z - lo) / max(hi - lo, 1), 0, 1) * 255), cv2.COLORMAP_VIRIDIS)[..., ::-1]
    gx, gy = cv2.Sobel(z, cv2.CV_32F, 1, 0) / 2, cv2.Sobel(z, cv2.CV_32F, 0, 1) / 2
    shade = np.clip(0.62 + (gx + gy) * 0.7, 0.05, 1.25)[..., None]
    return np.uint8(np.clip(tint * shade, 0, 255))


def with_grid(image: np.ndarray, frame: Frame, scale: int, ring=None, step: int = 2) -> np.ndarray:
    out = cv2.resize(image, (frame.cols * scale, frame.rows * scale), interpolation=cv2.INTER_CUBIC)
    for name, half in (("x", frame.cols * CELL / 2), ("y", frame.rows * CELL / 2)):
        for m in range(-int(half // step) * step, int(half) + 1, step):
            if name == "x":
                p = int((m + half) / CELL * scale)
                cv2.line(out, (p, 0), (p, 8 if m % 10 else 18), (255, 255, 0), 1)
                cv2.putText(out, str(m), (p + 2, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 0), 1, cv2.LINE_AA)
            else:
                p = int((half - m) / CELL * scale)
                cv2.line(out, (0, p), (8 if m % 10 else 18, p), (255, 255, 0), 1)
                cv2.putText(out, str(m), (2, p - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 0), 1, cv2.LINE_AA)
    if ring is not None:
        pts = np.round((frame.to_px(ring) + 0.5) * scale).astype(np.int32)
        cv2.polylines(out, [pts], True, (255, 0, 255), 1, cv2.LINE_AA)
    return out


def choose(buildings: list[dict], spread: dict[str, float], per_district: int, seed: int = SEED) -> list[dict]:
    rng = random.Random(seed)
    out = []
    for district in sorted({b["district"] for b in buildings}):
        here = sorted((b for b in buildings if b["district"] == district and b["area_m2"] >= 35), key=lambda b: b["id"])
        rng.shuffle(here)
        plain = here[: (per_district + 1) // 2]
        rest = here[len(plain):]
        rest.sort(key=lambda b: -spread.get(b["id"], 0))
        rough = rest[: max(1, len(rest) // 3)]
        rng.shuffle(rough)
        mixed = plain + rough[: per_district - len(plain)]
        rng.shuffle(mixed)
        out += mixed
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--per-district", type=int, default=13)
    parser.add_argument("--district", required=True)
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument("--not-in", type=Path, help="folder of sample_*.json whose buildings were already looked at")
    parser.add_argument("--at-random", action="store_true", help="a plain draw, not a spread of easy and hard roofs")
    args = parser.parse_args()
    store = Store(args.work)
    everyone = json.loads((args.work / "buildings.json").read_text())["buildings"]
    old = {s["id"] for p in args.not_in.glob("sample_*.json") for s in json.loads(p.read_text())["sample"]} if args.not_in else set()
    ready = [b for b in everyone if b["id"] not in old and b["district"] == args.district and store.ready(b)]
    print(len(ready), "ready", flush=True)
    if args.at_random:   # every roof has the same chance; what the measured run already looked up is used again
        ready = random.Random(args.seed).sample(sorted(ready, key=lambda b: b["id"]), args.per_district)
    rows, spread = [], {}
    for b in ready:
        frame = Frame(b["utm"], (b.get("front") or {}).get("bearing"))
        h = store.heights(frame)
        if h is None:
            continue
        z = surface.fill(h["mid"], h["valid"])
        out = surface.polygon_mask(frame, frame.ring)
        core = surface.polygon_erode(out, 1.0)
        if core.sum() < 30 or not h["ground"].size:
            continue
        spread[b["id"]] = float(np.subtract(*np.percentile(z[core], [92, 15])))
        row = {"id": b["id"], "at": frame.origin.tolist(), "height": float(np.median(z[out]) - np.percentile(h["ground"], 40))}
        for key in FLIGHTS:
            photo = store.photo(key, frame)
            if photo is None:
                continue
            got = colour.lean(photo["rgb"], z, out)
            e, n = frame.u * got["dx"] + frame.v * got["dy"]
            row[key] = {"e": float(e), "n": float(n), "clear": got["clear"]}
        rows.append(row)
    if args.at_random:
        rows = [r for r in map(json.loads, (args.work / "looks.jsonl").read_text().splitlines()) if "at" in r]
    known = {r["id"]: r for r in rows}
    args.out.mkdir(parents=True, exist_ok=True)
    picked = ready if args.at_random else choose([b for b in ready if b["id"] in known], spread, args.per_district, args.seed)
    # The first round takes every other one of each district, so both rounds are equally mixed.
    listing = []
    tag = "".join(w[0] for w in args.district.split())
    for n, b in enumerate(picked):
        frame = Frame(b["utm"], (b.get("front") or {}).get("bearing"))
        h = store.heights(frame)
        z = surface.fill(h["mid"], h["valid"])
        scale = max(4, min(10, 760 // max(frame.rows, frame.cols)))
        panels = []
        for key in FLIGHTS:
            rule = place.expected_lean(rows, key, tuple(frame.origin), known[b["id"]]["height"])
            shift = (float(rule[0] @ frame.u), float(rule[0] @ frame.v)) if rule else (0.0, 0.0)
            photo = store.photo(key, frame, shift, 2)
            image = photo["rgb"] if photo else np.zeros((frame.rows * 2, frame.cols * 2, 3), np.uint8)
            panels.append(with_grid(np.uint8(np.clip(image * (1.25 if key.endswith("2022") else 1.0), 0, 255)), frame, scale))
        panels.append(with_grid(relief(z), frame, scale, frame.ring))
        sheet = np.hstack(panels)
        cv2.putText(sheet, f"{tag}{n:02d}  {b['id']}  {b['district']}", (30, sheet.shape[0] - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.6,
                    (255, 255, 255), 2, cv2.LINE_AA)
        cv2.imwrite(str(args.out / f"raw_{tag}{n:02d}.png"), sheet[..., ::-1])
        listing.append({"n": f"{tag}{n:02d}", "id": b["id"], "district": b["district"], "round": "before" if n % 2 == 0 else "after"})
    (args.out / f"sample_{tag}.json").write_text(json.dumps({"seed": args.seed, "ready": len(ready), "sample": listing}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
