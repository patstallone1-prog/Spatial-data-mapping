"""The basketball courts' painted concrete, from Poly Haven scans (CC0), for docs/court-surface.mjs.

    docs/textures/court/ground-color.jpg    the concrete under the paint: pitted, patched (concrete_floor_worn_02)
    docs/textures/court/ground-normal.jpg   its relief (OpenGL's way up)
    docs/textures/court/wear.jpg            red: how well paint holds there (floor paint as it peels, concrete_floor_painted);
                                            green: cracks (cracked_concrete); blue: stains (damaged_concrete_floor)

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
ASSETS = {"ground": "concrete_floor_worn_02", "paint": "concrete_floor_painted", "cracks": "cracked_concrete", "stains": "damaged_concrete_floor"}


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
    rows = {k: {"source": "Poly Haven", "asset": g_["asset"], "name": g_["name"], "page": f"https://polyhaven.com/a/{g_['asset']}", "authors": g_["authors"], "license": "CC0-1.0",
                "tile_m": g_["tile_m"], "maps": {m: v["url"] for m, v in g_["maps"].items()}} for k, g_ in got.items()}
    (OUT / "sources.json").write_text(json.dumps({"schema": "kerbside.court_surface/1", "mean_srgb": mean, "scans": rows, "tool": "tools/materials/court_surface.py"}, indent=1) + "\n")
    print("mean", mean, "paint holds", round(float(holds.mean()), 3), "cracks", round(float(cracks.mean()), 3))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1])))
