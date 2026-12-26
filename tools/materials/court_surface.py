"""The basketball courts' painted concrete, the ball's leather and the baskets' steel, from Poly Haven scans (CC0),
for docs/court-surface.mjs and docs/city/hoops/{draw,hardware}.mjs.

    docs/textures/court/ground-color.jpg    the concrete under the paint: pitted, patched (concrete_floor_worn_02)
    docs/textures/court/ground-normal.jpg   its relief (OpenGL's way up)
    docs/textures/court/wear.jpg            red: how well paint holds there (floor paint as it peels, concrete_floor_painted);
                                            green: cracks (cracked_concrete); blue: stains (damaged_concrete_floor)

    docs/textures/court/ball-color.jpg      a basketball unrolled (longitude across, latitude down): scanned leather (brown_leather)
    docs/textures/court/ball-normal.jpg     under a ball's own pebbles and eight-panel seams, laid out on the sphere
    docs/textures/court/steel.jpg           red: where paint on steel has gone to rust (rusty_metal_04); green: its light and dark

    python tools/materials/court_surface.py <raw dir>

Needs Pillow, numpy and scipy (the repo's own environment has them). No Blender.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import polyhaven_near  # noqa: E402

OUT = ROOT / "docs/textures/court"
SIZE = 1024
ASSETS = {"ground": "concrete_floor_worn_02", "paint": "concrete_floor_painted", "cracks": "cracked_concrete", "stains": "damaged_concrete_floor",
          "leather": "brown_leather", "steel": "rusty_metal_04"}


def fetch(asset: str, raw: Path, maps: tuple[str, ...]) -> dict:
    info = json.loads(polyhaven_near.get(f"{polyhaven_near.API}/info/{asset}"))
    files = json.loads(polyhaven_near.get(f"{polyhaven_near.API}/files/{asset}"))
    got = {}
    for key in maps:
        f = files[key]["1k"]["jpg"]
        path = raw / f"{asset}_{key}.jpg"
        if not path.exists() or path.stat().st_size != f.get("size"):
            path.write_bytes(polyhaven_near.get(f["url"]))
        got[key] = {"path": path, "url": f["url"]}
    dims = info.get("dimensions") or [None]
    return {"asset": asset, "name": info.get("name"), "authors": info.get("authors"), "tile_m": round(dims[0] / 1000, 3) if dims[0] else None, "maps": got}


def ball(leather, w: int = 1024):
    """The ball unrolled: (colour 0..1, normal 0..1). Everything is laid out on the sphere, so nothing gathers at its ends."""
    import numpy as np
    from scipy.ndimage import map_coordinates
    from scipy.spatial import cKDTree

    r, h = 0.1195, w // 2
    lon, lat = np.meshgrid((np.arange(w) + 0.5) / w * 2 * np.pi, np.pi / 2 - (np.arange(h) + 0.5) / h * np.pi)
    p = np.dstack([np.cos(lat) * np.cos(lon), np.sin(lat), np.cos(lat) * np.sin(lon)])
    # Eight panels: two great circles, and an oval round each side, wider across the middle.
    around = np.arctan2(np.abs(p[:, :, 1]), np.abs(p[:, :, 2]))
    oval = np.abs(np.arccos(np.clip(np.abs(p[:, :, 0]), 0, 1)) - (0.92 + 0.17 * np.cos(2 * around)))
    seam = np.minimum(np.minimum(np.arcsin(np.abs(p[:, :, 0])), np.arcsin(np.abs(p[:, :, 1]))), oval) * r
    # Pebbles 3.6 mm apart, each a low dome, none in a seam.
    n = int(4 * np.pi * r * r / 0.0036**2 * 1.1)
    i = np.arange(n) + 0.5
    y, t = 1 - 2 * i / n, i * np.pi * (1 + 5**0.5)
    rng = np.random.default_rng(3)
    pts = np.stack([np.sqrt(1 - y * y) * np.cos(t), y, np.sqrt(1 - y * y) * np.sin(t)], 1) + rng.normal(0, 0.0032, (n, 3))
    d = cKDTree(pts).query(p.reshape(-1, 3))[0].reshape(h, w) * r
    dome = np.clip(1 - (d / 0.0019) ** 2, 0, 1)
    groove = 1 - np.clip((seam - 0.0022) / 0.0016, 0, 1)
    # The scan, laid on from three sides (0.1 m a picture).
    def lay(a, b):
        s_ = leather.shape[0]
        return map_coordinates(leather, [(a * r / 0.1 % 1) * s_, (b * r / 0.1 % 1) * s_], order=1, mode="wrap")
    k = np.abs(p) ** 4
    k /= k.sum(axis=2, keepdims=True)
    hide = lay(p[:, :, 1], p[:, :, 2]) * k[:, :, 0] + lay(p[:, :, 0], p[:, :, 2]) * k[:, :, 1] + lay(p[:, :, 0], p[:, :, 1]) * k[:, :, 2]
    hide /= hide.mean()
    # Handled: rubbed pale and grey in places, dark in the valleys.
    worn = np.zeros((h, w))
    for f, a in ((2.1, 0.6), (4.7, 0.3), (9.0, 0.1)):
        q = rng.normal(0, 1, (6, 3)) * f
        worn += a * np.mean([np.sin(p @ v + c) for v, c in zip(q, rng.uniform(0, 6.28, 6), strict=True)], axis=0)
    worn = np.clip(0.5 + worn * 1.4, 0, 1)[:, :, None]
    base = np.array([0.70, 0.335, 0.15]) * (1 - worn) + np.array([0.665, 0.40, 0.235]) * worn
    c = base * (0.55 + 0.45 * hide[:, :, None]) * (0.74 + 0.26 * dome[:, :, None])
    g = groove[:, :, None]
    c = c * (1 - g) + np.array([0.085, 0.075, 0.07]) * g
    hgt = dome * 0.00042 * (1 - groove) - groove * 0.0011 + (hide - 1) * 0.0004 * (1 - groove)
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) / (2 * np.maximum(np.cos(lat), 0.02) * r * 2 * np.pi / w)
    dy = np.gradient(hgt, axis=0) / (r * np.pi / h)
    nn = np.dstack([-dx, dy, np.ones_like(dx)])
    nn /= np.linalg.norm(nn, axis=2, keepdims=True)
    return np.clip(c, 0, 1), nn * 0.5 + 0.5


def main(raw: Path) -> int:
    import numpy as np
    from PIL import Image
    from scipy.ndimage import gaussian_filter

    raw.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    got = {k: fetch(a, raw, ("Diffuse", "nor_gl") if k == "ground" else ("Diffuse",)) for k, a in ASSETS.items()}

    def lum(k):
        c = np.asarray(Image.open(got[k]["maps"]["Diffuse"]["path"]).convert("RGB").resize((SIZE, SIZE)), dtype=np.float32) / 255
        return c, (c * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(axis=2)

    def spread(v, lo, hi):
        a, b = np.percentile(v, [lo, hi])
        return np.clip((v - a) / max(b - a, 1e-4), 0, 1)

    # The concrete: most of its brown taken out (San Francisco's is grey), its light and dark kept.
    c, y = lum("ground")
    g = c * 0.35 + y[:, :, None] * 0.65
    Image.fromarray((np.clip(g, 0, 1) * 255 + 0.5).astype("uint8")).save(OUT / "ground-color.jpg", quality=86)
    mean = [round(float(v), 3) for v in g.reshape(-1, 3).mean(axis=0)]
    Image.open(got["ground"]["maps"]["nor_gl"]["path"]).convert("RGB").resize((512, 512)).save(OUT / "ground-normal.jpg", quality=90)
    # Paint is the dark of its scan, bare floor the light.
    _, p = lum("paint")
    holds = 1 - spread(gaussian_filter(p, 0.7, mode="wrap"), 6, 97)
    # A crack is darker than the slab round it.
    _, k = lum("cracks")
    cracks = np.clip((gaussian_filter(k, 14, mode="wrap") - gaussian_filter(k, 0.8, mode="wrap") - 0.03) / 0.09, 0, 1)
    # Stains are broad: the scan with its grain taken out.
    _, s = lum("stains")
    stains = spread(gaussian_filter(s, 5, mode="wrap"), 2, 98)
    wear = np.dstack([holds, cracks, stains])
    Image.fromarray((wear * 255 + 0.5).astype("uint8")).save(OUT / "wear.jpg", quality=80, subsampling=0)
    _, h = lum("leather")
    c, nn = ball(np.clip(h / gaussian_filter(h, 60, mode="wrap"), 0.4, 1.7))
    Image.fromarray((c * 255 + 0.5).astype("uint8")).save(OUT / "ball-color.jpg", quality=88)
    Image.fromarray((nn * 255 + 0.5).astype("uint8")).save(OUT / "ball-normal.jpg", quality=90, subsampling=0)
    # Rust is redder than what paint is left.
    c, y = lum("steel")
    rust = spread(gaussian_filter((c[:, :, 0] - c[:, :, 2]) / np.maximum(y, 0.05), 0.8, mode="wrap"), 12, 80)
    steel = np.dstack([rust, np.clip(y / gaussian_filter(y, 40, mode="wrap") * 0.5, 0, 1), np.zeros_like(y)])
    Image.fromarray((steel * 255 + 0.5).astype("uint8")).resize((512, 512)).save(OUT / "steel.jpg", quality=85)
    rows = {k: {"source": "Poly Haven", "asset": g_["asset"], "name": g_["name"], "page": f"https://polyhaven.com/a/{g_['asset']}", "authors": g_["authors"], "license": "CC0-1.0",
                "tile_m": g_["tile_m"], "maps": {m: v["url"] for m, v in g_["maps"].items()}} for k, g_ in got.items()}
    (OUT / "sources.json").write_text(json.dumps({"schema": "kerbside.court_surface/1", "mean_srgb": mean, "scans": rows, "tool": "tools/materials/court_surface.py"}, indent=1) + "\n")
    print("mean", mean, "paint holds", round(float(holds.mean()), 3), "cracks", round(float(cracks.mean()), 3))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1])))
