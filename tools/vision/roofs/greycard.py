"""Take each flight's colour cast out, using the streets as a grey card.

Sunlit asphalt is close to neutral, and both flights saw the same streets. Each mosaic was stretched in its
own way (asphalt is 90 of 255 in one and 170 in the other, while white is 255 in both), so a plain gain
would dim one flight's whites. Instead each band is raised to a power (in linear light) that leaves black
and white where they are and brings sunlit asphalt to a neutral grey of L* 50, b* 2. The February flight's
blue goes, and both come to one tone. L* 50 is a convention: absolute reflectance is not known here.
"""

from __future__ import annotations

import math

import cv2
import numpy as np

from windows import CELL, FLIGHTS, Store

TARGET_LAB = (50.0, 0.0, 2.0)


def linear(v):
    v = np.asarray(v, np.float64) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def target_rgb() -> np.ndarray:
    rgb = cv2.cvtColor(np.float32([[TARGET_LAB]]), cv2.COLOR_LAB2RGB)[0, 0] * 255
    return linear(rgb)


def balance(store: Store, streets: list, most: int = 60) -> dict:
    """{flight: {"power": [r, g, b], "blocks": n, "spread": ...}} from the photograph blocks on disk."""
    import rasterio

    out = {}
    for flight in FLIGHTS:
        greys = []
        names = [n for n, share in store.photos.items() if n.startswith(flight) and share > 0.95]
        for name in names[:: max(1, len(names) // most)]:
            box = store.blocks[name]
            pts = []
            for x0, y0, x1, y1 in streets:
                length = math.hypot(x1 - x0, y1 - y0)
                if length < 1:
                    continue
                t = np.arange(0, length, 0.5) / length
                x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
                nx, ny = -(y1 - y0) / length, (x1 - x0) / length
                for off in (-2.6, -1.3, 1.3, 2.6):
                    pts.append(np.column_stack([x + nx * off, y + ny * off]))
            pts = np.concatenate(pts)
            pts = pts[(pts[:, 0] > box[0]) & (pts[:, 0] < box[2] - 0.3) & (pts[:, 1] > box[1] + 0.3) & (pts[:, 1] < box[3])]
            if len(pts) < 300:
                continue
            with rasterio.open(store.work / "photos" / f"{name}.tif") as src:
                rgb = src.read((1, 2, 3))
            got = rgb[:, ((box[3] - pts[:, 1]) / CELL).astype(int), ((pts[:, 0] - box[0]) / CELL).astype(int)].T.astype(float)
            light = got @ (0.299, 0.587, 0.114)
            # Shade and paint are the ends; sunlit asphalt is the brighter mode between them.
            lo, hi = np.percentile(light, [5, 95])
            count, edges = np.histogram(light, 40, (lo, hi))
            half = (lo + hi) / 2
            upper = np.where(edges[:-1] > lo + 0.3 * (half - lo), count, 0)
            mode = edges[int(np.convolve(upper, np.ones(3), "same").argmax())] + (hi - lo) / 80
            near = np.abs(light - mode) < 0.12 * mode + 3
            if near.sum() > 80:
                greys.append(np.median(got[near], 0))
        if len(greys) < 4:
            continue
        greys = np.array(greys)
        mid = np.median(greys, 0)
        out[flight] = {"power": [round(float(v), 4) for v in np.log(target_rgb()) / np.log(linear(mid))], "asphalt_rgb": [round(float(v)) for v in mid],
                       "blocks": len(greys), "spread_rgb": [round(float(v), 1) for v in np.median(np.abs(greys - mid), 0)]}
    return out
