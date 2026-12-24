"""Cut one building out of the area's rasters, turned so its street side is at the bottom.

A building's own frame: ``x`` runs along the street side to the right, ``y`` from the street to the rear,
metres, origin at the middle of its outline. Everything measured (LiDAR, photographs) is resampled onto
the same 0.25 m grid in that frame; row 0 is the rear.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

CELL = 0.25
NODATA = -32768
MARGIN_M = 7.0
FLIGHTS = ("noaa-2022", "noaa-2025")


class Frame:
    def __init__(self, ring: list, bearing: float | None, margin: float = MARGIN_M):
        pts = np.asarray(ring, float)
        if bearing is None:   # no street: the longest side is taken for the front
            edges = np.roll(pts, -1, 0) - pts
            k = int(np.hypot(*edges.T).argmax())
            bearing = math.degrees(math.atan2(edges[k][1], -edges[k][0])) % 360
        rad = math.radians(bearing)
        self.bearing = bearing
        self.v = np.array([-math.sin(rad), -math.cos(rad)])   # street -> rear
        self.u = np.array([self.v[1], -self.v[0]])
        local = np.column_stack([pts @ self.u, pts @ self.v])
        mid = (local.min(0) + local.max(0)) / 2
        self.origin = self.u * mid[0] + self.v * mid[1]
        self.ring = local - mid
        half = (local.max(0) - local.min(0)) / 2 + margin
        self.cols, self.rows = (int(math.ceil(2 * h / CELL / 2)) * 2 for h in half)
        self.left, self.top = -self.cols * CELL / 2, self.rows * CELL / 2

    def to_utm(self, xy) -> np.ndarray:
        xy = np.asarray(xy, float)
        return self.origin + xy[..., :1] * self.u + xy[..., 1:2] * self.v

    def to_px(self, xy) -> np.ndarray:
        xy = np.asarray(xy, float)
        return np.stack([(xy[..., 0] - self.left) / CELL - 0.5, (self.top - xy[..., 1]) / CELL - 0.5], -1)

    def to_m(self, px) -> np.ndarray:
        px = np.asarray(px, float)
        return np.stack([(px[..., 0] + 0.5) * CELL + self.left, self.top - (px[..., 1] + 0.5) * CELL], -1)

    def bounds(self, extra: float = 1.0) -> tuple[float, float, float, float]:
        c = self.to_utm([[self.left, self.top], [-self.left, self.top], [self.left, -self.top], [-self.left, -self.top]])
        return (*(np.floor(c.min(0) - extra)), *(np.ceil(c.max(0) + extra)))

    def grid(self, bounds, scale: int = 1) -> tuple[np.ndarray, np.ndarray]:
        """For each of my cells, the column and row in a north-up window over ``bounds``."""
        cell = CELL / scale
        xs = self.left + (np.arange(self.cols * scale) + 0.5) * cell
        ys = self.top - (np.arange(self.rows * scale) + 0.5) * cell
        gx, gy = np.meshgrid(xs, ys)
        e = self.origin[0] + gx * self.u[0] + gy * self.v[0]
        n = self.origin[1] + gx * self.u[1] + gy * self.v[1]
        return ((e - bounds[0]) / CELL - 0.5).astype(np.float32), ((bounds[3] - n) / CELL - 0.5).astype(np.float32)


def _read(path: Path, bounds, box, count: int, fill):
    """The part of ``bounds`` that one file (covering ``box``) holds, in a window of bounds' size."""
    import rasterio
    from rasterio.windows import Window

    cols, rows = int(round((bounds[2] - bounds[0]) / CELL)), int(round((bounds[3] - bounds[1]) / CELL))
    c0, r0 = int(round((box[0] - bounds[0]) / CELL)), int(round((bounds[3] - box[3]) / CELL))
    c1, r1 = int(round((box[2] - bounds[0]) / CELL)), int(round((bounds[3] - box[1]) / CELL))
    a, b, c, d = max(0, c0), max(0, r0), min(cols, c1), min(rows, r1)
    if a >= c or b >= d:
        return None
    with rasterio.open(path) as src:
        part = src.read(window=Window(a - c0, b - r0, c - a, d - b))
    out = np.full((count, rows, cols), fill, part.dtype)
    out[:, b:d, a:c] = part[:count]
    return out


class Store:
    """The rasters on disk. Says which ground is ready, so a run can start before the last tile is in."""

    def __init__(self, work: Path):
        self.work = Path(work)
        self._ground: dict[str, tuple] = {}
        self.refresh()

    def refresh(self) -> None:
        index = self.work / "rasters" / "index.json"
        self.lidar = json.loads(index.read_text()) if index.exists() else {}
        plan, have = self.work / "photos" / "plan.json", self.work / "photos" / "index.json"
        self.blocks = {k: b["box"] for k, b in json.loads(plan.read_text()).items()} if plan.exists() else {}
        self.photos = json.loads(have.read_text()) if have.exists() else {}
        self.wanted = {t[0].rsplit("_", 1)[1][:-4]: t[2] for t in json.loads((self.work / "laz.json").read_text())}

    def ready(self, building: dict) -> bool:
        lon, lat = building["lonlat"]
        pad_x, pad_y = 0.00035, 0.00028
        near = [k for k, b in self.wanted.items() if b["minX"] - pad_x <= lon <= b["maxX"] + pad_x
                and b["minY"] - pad_y <= lat <= b["maxY"] + pad_y]
        frame = Frame(building["utm"], (building.get("front") or {}).get("bearing"))
        return bool(near) and all(k in self.lidar for k in near) and bool(self.blocks) and all(
            name in self.photos for flight in FLIGHTS for name, _ in self._squares(flight, frame.bounds()))

    def _squares(self, flight: str, bounds):
        """The photograph blocks that touch ``bounds``: name and ground box."""
        for name, box in self.blocks.items():
            if name.startswith(flight) and box[0] < bounds[2] and box[2] > bounds[0] and box[1] < bounds[3] and box[3] > bounds[1]:
                yield name, box

    def heights(self, frame: Frame) -> dict | None:
        import cv2

        bounds = frame.bounds()
        whole = None
        for name, info in self.lidar.items():
            part = _read(self.work / "rasters" / f"{name}.tif", bounds, info["bounds"], 5, NODATA)
            if part is None:
                continue
            part[3][part[3] == NODATA] = 0
            if whole is None:
                whole = part
            else:
                better = part[3] // 100 > whole[3] // 100
                whole[:, better] = part[:, better]
        if whole is None or not (whole[0] > NODATA).any():
            return None
        mx, my = frame.grid(bounds)
        out = {}
        for k, name in enumerate(("top", "mid", "low", "count", "strength")):
            out[name] = cv2.remap(whole[k], mx, my, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=NODATA)
        out["valid"] = out["mid"] > NODATA
        n = np.maximum(out["count"], 0)
        out["n"], out["multi"] = n // 100, (n % 100) / 100
        for name in ("top", "mid", "low"):
            out[name] = np.where(out["valid"], out[name] / 100.0, np.nan).astype(np.float32)
        out["ground"] = self.ground(bounds)
        return out

    def ground(self, bounds) -> np.ndarray:
        """Heights of the ground cells (1 m) inside ``bounds``, metres; may be empty under a dense block."""
        found = []
        for name, info in self.lidar.items():
            b = info["bounds"]
            if b[2] <= bounds[0] or b[0] >= bounds[2] or b[3] <= bounds[1] or b[1] >= bounds[3]:
                continue
            if name not in self._ground:
                if len(self._ground) > 6:
                    self._ground.pop(next(iter(self._ground)))
                g = np.load(self.work / "rasters" / f"{name}.ground.npz")
                self._ground[name] = (g["z"], float(g["left"]), float(g["top"]))
            z, left, top = self._ground[name]
            part = z[max(0, int(top - bounds[3])):max(0, int(top - bounds[1])), max(0, int(bounds[0] - left)):max(0, int(bounds[2] - left))]
            found.append(part[part > NODATA] / 100.0)
        return np.concatenate(found) if found else np.zeros(0)

    def photo(self, flight: str, frame: Frame, shift=(0.0, 0.0), scale: int = 1) -> dict | None:
        """RGBN in the building's frame. ``shift`` (metres, frame axes) says where on the photograph the
        roof lies relative to its true place; reading there takes the lean out."""
        import cv2

        bounds = frame.bounds(extra=1.0 + math.hypot(*shift))
        whole = None
        for name, box in self._squares(flight, bounds):
            if name not in self.photos:
                continue
            part = _read(self.work / "photos" / f"{name}.tif", bounds, box, 5, 0)
            if part is None:
                continue
            whole = part if whole is None else np.where(part[4] > 0, part, whole)
        if whole is None or not whole[4].any():
            return None
        moved = frame.u * shift[0] + frame.v * shift[1]
        mx, my = frame.grid(bounds, scale)
        mx, my = mx + np.float32(moved[0] / CELL), my - np.float32(moved[1] / CELL)
        image = cv2.remap(np.moveaxis(whole[:4], 0, -1).copy(), mx, my, cv2.INTER_CUBIC if scale > 1 else cv2.INTER_LINEAR)
        cover = cv2.remap(whole[4].copy(), mx, my, cv2.INTER_NEAREST) > 0
        return {"rgb": image[..., :3], "nir": image[..., 3], "covered": cover}
