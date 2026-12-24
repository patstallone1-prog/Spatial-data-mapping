"""The pictures of chipped and cracked corners (docs/169-edge-wear.md), from scanned walls.

A corner where two walls, or a wall and a roof, meet in the open is where render breaks first. The
shapes here are real ones: the bare patches and the cracks of a photographed peeling wall (Poly
Haven, CC0) are cut out one by one and laid along an edge, turned and sized by chance; what shows
in them is a photograph of what is under that finish. Four strips, one under the other, each
``ALONG_M`` long and ``ACROSS_M`` deep, the corner at the top of its strip:

    edge-color.jpg   what is seen where the finish is gone, its broken rim lighter
    edge-nm.png      red, green: which way it faces (OpenGL's); blue: how worn an edge has to be for
                     this spot to be gone (0 the first to go, 1 never)

    python tools/edges/chips.py <raw dir>        # fetch the scans (1-2k), write docs/textures/edges

A wall's own wear (tools/unreal/edge_wear.mjs) is then one number at each point along it: the same
picture gives a nick or two on a kept house and a ragged corner on a poor one.
"""
from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/textures/edges"
SHAPES = "peeling_painted_wall"      # its bare patches and cracks, against one flat colour of paint
SHAPES_M = 1.8
ALONG_M, ACROSS_M, WIDE, HIGH = 3.2, 0.2, 2048, 256
#: Each strip: the scan of what is under the finish, how light it is laid (its mean, linear), the
#: size of its chips (m, least and most), chips and cracks a metre, how sharp the break is.
STRIPS = {
    "render": {"under": "rough_plaster_broken", "mean": (0.36, 0.33, 0.28), "chip_m": (0.015, 0.10), "chips": 7.0, "cracks": 3.2, "depth": 1.0},
    "concrete": {"under": "concrete_layers", "mean": (0.42, 0.40, 0.36), "chip_m": (0.010, 0.06), "chips": 6.0, "cracks": 2.4, "depth": 1.3},
    "brick": {"under": "brick_wall_005", "mean": (0.30, 0.17, 0.11), "chip_m": (0.012, 0.05), "chips": 8.0, "cracks": 0.8, "depth": 1.2},
    "paint": {"under": "weathered_peeling_timber", "mean": (0.30, 0.25, 0.19), "chip_m": (0.012, 0.09), "chips": 9.0, "cracks": 1.2, "depth": 0.45},
}


def fetch(asset: str, kind: str, raw: Path, res: str = "1k") -> Path:
    path = raw / f"{asset}_{kind}_{res}.jpg"
    if not path.exists():
        raw.mkdir(parents=True, exist_ok=True)
        ask = urllib.request.Request(f"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/{res}/{asset}/{asset}_{kind}_{res}.jpg", headers={"User-Agent": "asset-fetch/1.0"})
        path.write_bytes(urllib.request.urlopen(ask, timeout=60).read())
    return path


def shapes(picture) -> tuple[list, list]:
    """The wall's bare patches and its cracks, each a small picture of distances (px): under 0 in it."""
    from scipy import ndimage as nd

    c = np.asarray(picture.convert("RGB"), np.float32) / 255
    paint = np.median(c.reshape(-1, 3), axis=0)
    # (The paint is one hue: how far a spot is from it, whatever the light on it.)
    hue = c / c.sum(2, keepdims=True).clip(1e-3)
    off = np.linalg.norm(hue - paint / paint.sum(), axis=2) + 0.35 * np.clip(paint.mean() - c.mean(2) - 0.10, 0, 1)
    bare = nd.binary_opening(off > 0.055, iterations=1)
    chips, cracks = [], []
    # (A crack is darker than what lies a few pixels either side of it: cut into lengths a hand long.)
    lum = nd.gaussian_filter(c.mean(2), 0.8)
    thin = nd.binary_dilation(nd.black_tophat(lum, size=13) > 0.075, iterations=1) & ~nd.binary_dilation(nd.binary_opening(bare, iterations=8), iterations=14)
    label, n = nd.label(thin, structure=np.ones((3, 3)))
    for k, box in enumerate(nd.find_objects(label), 1):
        h, w = (q.stop - q.start for q in box)
        if max(h, w) < 110:
            continue
        m = label[box] == k
        for y in range(0, max(1, h - 60), 260):
            for x in range(0, max(1, w - 60), 260):
                bit = m[y:y + 260, x:x + 260]
                if bit.sum() > 180 and max(np.ptp(np.nonzero(bit)[0]), np.ptp(np.nonzero(bit)[1])) > 100:
                    bit = np.pad(bit, 40)
                    cracks.append((nd.distance_transform_edt(~bit) - nd.distance_transform_edt(bit)).astype(np.float32))
    label, n = nd.label(nd.binary_closing(bare, iterations=2), structure=np.ones((3, 3)))
    for k, box in enumerate(nd.find_objects(label), 1):
        m = label[box] == k
        area = int(m.sum())
        if min(box[0].start, box[1].start) == 0 or box[0].stop == c.shape[0] or box[1].stop == c.shape[1]:
            continue
        thick = nd.distance_transform_edt(np.pad(m, 1)).max()
        m = np.pad(m, 40)
        dist = nd.distance_transform_edt(~m) - nd.distance_transform_edt(m)
        if thick >= 9 and area > 900:
            chips.append(dist.astype(np.float32))
    return chips, cracks


def stamp(field: np.ndarray, patch: np.ndarray, at: tuple[float, float], turn: float, scale: float, goes: float, soft: float) -> None:
    """Lays one shape on a strip's field: gone at ``goes``, and a little more of it the worse the edge is."""
    h, w = field.shape
    reach = int(np.hypot(*patch.shape) * scale / 2) + 2
    y0, y1, x0, x1 = max(0, int(at[1]) - reach), min(h, int(at[1]) + reach), int(at[0]) - reach, int(at[0]) + reach
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    dx, dy = (xx - at[0]) / scale, (yy - at[1]) / scale
    u = np.cos(turn) * dx + np.sin(turn) * dy + patch.shape[1] / 2
    v = -np.sin(turn) * dx + np.cos(turn) * dy + patch.shape[0] / 2
    from scipy.ndimage import map_coordinates
    d = map_coordinates(patch, [v, u], order=1, mode="constant", cval=1e3) * scale
    value = goes + np.clip(d / soft, -0.06, 4.0)
    cols = np.arange(x0, x1) % w                       # (The strip repeats along itself.)
    field[y0:y1, cols] = np.minimum(field[y0:y1, cols], value)


def noise(rng, h: int, w: int, size: float) -> np.ndarray:
    from scipy.ndimage import gaussian_filter
    n = gaussian_filter(rng.standard_normal((h, w)), size, mode="wrap")
    return (n / n.std()).astype(np.float32)


def strip(name: str, spec: dict, chips: list, cracks: list, rng) -> np.ndarray:
    """How worn an edge has to be for each spot of the strip to be gone."""
    field = np.full((HIGH, WIDE), 4.0, np.float32)
    px_x, px_y = WIDE / ALONG_M, HIGH / ACROSS_M       # (Finer across than along: shapes are laid in the finer.)
    big = np.full((HIGH, int(WIDE * px_y / px_x)), 4.0, np.float32)
    least, most = spec["chip_m"]
    for k in range(int(spec["chips"] * ALONG_M)):
        size = least * (most / least) ** (rng.random() ** 1.7)
        patch = chips[rng.integers(len(chips))]
        span = np.sqrt((patch < 0).sum())              # (px across, were it square)
        scale = size * px_y / span
        # A big break only on a bad corner; a nick on any.
        goes = 0.10 + 0.75 * (np.log(size / least) / np.log(most / least)) * (0.75 + 0.5 * rng.random())
        stamp(big, patch, (rng.random() * big.shape[1], size * px_y * (rng.random() * 0.42 - 0.12)), rng.random() * 6.283, scale, float(np.clip(goes, 0.08, 0.93)), 13.0)
    for k in range(int(spec["cracks"] * ALONG_M)):
        patch = cracks[rng.integers(len(cracks))]
        long = max(patch.shape) - 80
        scale = (0.05 + 0.10 * rng.random()) * px_y / long
        stamp(big, patch, (rng.random() * big.shape[1], long * scale * (0.35 + 0.15 * rng.random())), (rng.random() - 0.5) * 1.6 + (0 if patch.shape[0] > patch.shape[1] else 1.571), scale, 0.30 + 0.5 * rng.random(), 3.5)
    big += 0.035 * noise(rng, HIGH, big.shape[1], 2.2) + 0.03 * noise(rng, HIGH, big.shape[1], 6)   # (no break is a smooth one)
    # (Specks smaller than a fingernail are left out: at a street's length they read as a dotted line.)
    from scipy.ndimage import grey_closing
    big = np.maximum(big, grey_closing(big, size=(5, 5), mode=("nearest", "wrap")))
    # The very corner is rubbed in places: a few millimetres, ragged, more of it the worse the edge is.
    y, n = np.arange(HIGH)[:, None] / px_y, big.shape[1]
    where = noise(rng, 1, n, 110) * 0.6 + noise(rng, 1, n, 30) * 0.45
    rub = 0.0035 + 0.0016 * noise(rng, HIGH, n, 9) + 0.001 * noise(rng, HIGH, n, 3)
    big = np.minimum(big, np.clip(0.70 - 0.20 * where, 0.40, 1.0) + np.clip((y - rub) / 0.02, -0.03, 4))
    from PIL import Image
    return np.asarray(Image.fromarray(big).resize((WIDE, HIGH), Image.BILINEAR))


def main(argv=None) -> int:
    from PIL import Image
    from scipy.ndimage import gaussian_filter

    raw = Path((argv or sys.argv[1:])[0])
    chips, cracks = shapes(Image.open(fetch(SHAPES, "diff", raw, "2k")))
    print(len(chips), "bare patches and", len(cracks), "cracks cut out of", SHAPES)
    colour, nm = np.zeros((HIGH * len(STRIPS), WIDE, 3), np.float32), np.zeros((HIGH * len(STRIPS), WIDE, 3), np.float32)
    for k, (name, spec) in enumerate(STRIPS.items()):
        rng = np.random.default_rng(1223 + k)
        gone = strip(name, spec, chips, cracks, rng)
        under = np.asarray(Image.open(fetch(spec["under"], "diff", raw)).convert("RGB").resize((int(WIDE * 1.5 / ALONG_M), int(HIGH * 1.5 / ACROSS_M))), np.float32) / 255
        under = np.tile(under, (1, 4, 1))[300:300 + HIGH, :WIDE] ** 2.2
        under = under / under.reshape(-1, 3).mean(0) * np.array(spec["mean"])
        # How deep it is broken: a step down at the rim, the rubble of the break within.
        rel = gaussian_filter(np.clip(gone, 0, 1.2), 1.0, mode=("nearest", "wrap"))
        gy, gx = np.gradient(rel)
        rough = noise(rng, HIGH, WIDE, 1.2) * 0.10 + noise(rng, HIGH, WIDE, 4) * 0.16
        ry, rx = np.gradient(rough)
        lean = 9.0 * spec["depth"]
        nx, ny = -(gx * lean + rx * 1.1), (gy * lean + ry * 1.1)
        n = np.dstack([nx, ny, np.ones_like(nx)])
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        shade = 1 + 0.10 * rough[..., None]
        y0 = k * HIGH
        colour[y0:y0 + HIGH] = np.clip(under * shade, 0, 1) ** (1 / 2.2)
        nm[y0:y0 + HIGH] = np.dstack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.clip(gone, 0, 1)])
        print(name, "gone at", {s: round(float((gone < s).mean()), 3) for s in (0.2, 0.4, 0.6, 0.8, 1.0)})
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray((colour * 255 + 0.5).astype("uint8")).save(OUT / "edge-color.jpg", quality=88)
    Image.fromarray((nm * 255 + 0.5).astype("uint8")).save(OUT / "edge-nm.png", optimize=True)
    (OUT / "sources.json").write_text(json.dumps({"schema": "kerbside.edge_wear/1", "license": "CC0-1.0", "source": "Poly Haven", "shapes": SHAPES, "along_m": ALONG_M, "across_m": ACROSS_M,
        "strips": {n: s["under"] for n, s in STRIPS.items()}, "page": [f"https://polyhaven.com/a/{a}" for a in [SHAPES, *(s["under"] for s in STRIPS.values())]]}, indent=1) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
