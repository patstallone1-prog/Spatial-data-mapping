"""How walls weather, in one picture: docs/textures/walls/weather.jpg (docs/183).

Every painted wall in the city takes its wear from this one 1024 picture (module 02 WALL_RELIEF), so
weather costs the memory of one texture however many claddings there are. Three scans, a channel each:

    red    where paint leaves wood: long flakes that follow the grain
    green  where paint or skim leaves render and brick: chips, and the cracks between them
    blue   dirt: how grimed the place is

Red and green are not pictures of a worn wall but the order it wears in. Each is ranked: the value at
a point is the share of the wall that is still painted when that point goes. So a wall that has lost
two parts in a hundred is everything over 0.98, and those are the places the scanned wall lost first,
in the shapes it lost them.

    python tools/materials/wall_weather.py <raw dir>      # fetches the scans (Poly Haven, CC0)

Needs numpy, Pillow and scipy.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import polyhaven_near  # noqa: E402

OUT = ROOT / "docs/textures/walls"
SIZE = 1024
#: The metres one repeat of the picture spans, on every wall (module 02 reads the same).
TILE_M = 2.2
SCANS = {"wood": "wood_peeling_paint_weathered", "render": "white_rough_plaster", "cracks": "peeling_painted_wall", "grime": "grey_plaster"}


def fetch(asset: str, raw: Path) -> dict:
    files = json.loads(polyhaven_near.get(f"{polyhaven_near.API}/files/{asset}"))
    info = json.loads(polyhaven_near.get(f"{polyhaven_near.API}/info/{asset}"))
    path = raw / f"{asset}_diff_1k.jpg"
    entry = files["Diffuse"]["1k"]["jpg"]
    if not path.exists() or path.stat().st_size != entry["size"]:
        path.write_bytes(polyhaven_near.get(entry["url"]))
    return {"path": path, "row": {"asset": asset, "name": info.get("name"), "page": f"https://polyhaven.com/a/{asset}", "authors": info.get("authors"), "license": "CC0-1.0", "map": entry["url"]}}


def read(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS), dtype=np.float32) / 255


def ranked(field: np.ndarray) -> np.ndarray:
    """The field as shares: evenly spread 0..1, its order kept."""
    order = np.argsort(np.argsort(field, axis=None, kind="stable"), kind="stable")
    return (order.reshape(field.shape) / (field.size - 1)).astype(np.float32)


def depth(bare: np.ndarray) -> np.ndarray:
    """How far inside the bare places a point is (over 0), or how far from one (under 0), wrapping."""
    tiled = np.tile(bare, (3, 3))
    signed = ndimage.distance_transform_edt(tiled) - ndimage.distance_transform_edt(~tiled)
    return signed[SIZE:2 * SIZE, SIZE:2 * SIZE].astype(np.float32)


def soft(v: np.ndarray, sigma: float) -> np.ndarray:
    return ndimage.gaussian_filter(v, sigma, mode="wrap")


def wood_order(rgb: np.ndarray) -> np.ndarray:
    # Bare wood is warm, the paint on it cold and dark.
    warm = soft(rgb[:, :, 0] - rgb[:, :, 2], 0.7)
    signed = depth(warm > 0.12)
    return ranked(np.sign(signed) * np.abs(signed) ** 0.6 + 2.2 * (warm - warm.mean()))


def render_order(chips: np.ndarray, cracked: np.ndarray) -> np.ndarray:
    lum = soft(chips.mean(axis=2), 0.7)
    signed = depth(lum < 0.56)
    order = np.sign(signed) * np.abs(signed) ** 0.6
    # The cracks: thin, darker than the paint they run through, and gone among the first.
    c = cracked.mean(axis=2)
    line = np.clip(soft(c, 9) - soft(c, 0.8), 0, 1)
    return ranked(order + 60 * np.clip(line - 0.05, 0, 0.2))


def grime(rgb: np.ndarray) -> np.ndarray:
    lum = rgb.mean(axis=2)
    dark = ranked(-(soft(lum, 2.0) + 0.6 * soft(lum, 14)))
    return dark


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("raw", type=Path)
    a = ap.parse_args(argv)
    a.raw.mkdir(parents=True, exist_ok=True)
    got = {k: fetch(asset, a.raw) for k, asset in SCANS.items()}
    rgb = {k: read(v["path"]) for k, v in got.items()}
    picture = np.dstack([wood_order(rgb["wood"]), render_order(rgb["render"], rgb["cracks"]), grime(rgb["grime"])])
    OUT.mkdir(parents=True, exist_ok=True)
    file = OUT / "weather.jpg"
    Image.fromarray((picture * 255 + 0.5).astype("uint8")).save(file, quality=90, subsampling=0)
    (OUT / "sources.json").write_text(json.dumps({"schema": "kerbside.wall_weather/1", "tool": "tools/materials/wall_weather.py", "tile_m": TILE_M,
                                                  "channels": {"red": "wood", "green": "render, cracks", "blue": "grime"}, "scans": {k: v["row"] for k, v in got.items()}}, indent=1) + "\n")
    print(file, file.stat().st_size)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
