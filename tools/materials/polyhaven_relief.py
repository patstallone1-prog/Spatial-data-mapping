"""Photographed relief for building walls, and the poles' metal, from Poly Haven (CC0).

The walls' relief (docs/105, module 02 WALL_RELIEF) walks the eye's ray through a picture of a
material's heights. The first patterns were worked out from a seed (docs/wall-relief.mjs): right in
their courses, plain in their surface. These are scanned walls: each asset's height map (its
displacement), its normal map and its colour, packed as the two pictures the shader reads:

    docs/textures/relief/<id>-nh.jpg     red, green: the facing (the normal's x and y, OpenGL's way
                                         up); blue: the height, 0 the deepest .. 1 the proudest
    docs/textures/relief/<id>-color.jpg  the colour, laid as its light and dark about its own mean
                                         on the building's colour (grey for what is painted in life)

and ``docs/textures/relief/sources.json`` with what each is, whose, how big a repeat is and how
deep. The same run makes the poles' metal as a near photograph (module 02 NEAR_SURFACE "metal":
``docs/textures/near/metal-color.jpg`` and ``-normal.jpg``, and its row in the near sources).

    python tools/materials/polyhaven_relief.py <raw dir>            # fetch the 1k maps, write all
    python tools/materials/polyhaven_relief.py <raw dir> --only ph-brick-red

Needs Pillow and numpy (the repo's own environment has both). No Blender.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import polyhaven_near  # noqa: E402

OUT = ROOT / "docs/textures/relief"
NEAR = ROOT / "docs/textures/near"
SIZE = 1024

# id -> the Poly Haven texture, the claddings it is one of the patterns of, how deep it stands
# (m: the scan's own depth is not published, so this is the material's), ``neutral`` (how far its
# colour is taken to grey: a painted or rendered wall's colour is the building's; brick and stone
# keep their own), ``contrast`` (its light and dark about its mean, raised to this power), and
# how it is laid on (shade: how much of the colour picture's light and dark; ao: how dark the
# hollows are).
RELIEFS: dict[str, dict] = {
    "ph-brick-red": {"asset": "red_brick_03", "for": ["brick", "painted_brick"], "depth_m": 0.012, "neutral": 0.0, "contrast": 0.9, "shade": 1.0, "ao": 0.5},
    "ph-brick-orange": {"asset": "brick_wall_006", "for": ["brick"], "depth_m": 0.012, "neutral": 0.0, "contrast": 0.9, "shade": 1.0, "ao": 0.5},
    "ph-stone-ashlar": {"asset": "sandstone_blocks_05", "for": ["stone"], "depth_m": 0.03, "neutral": 0.15, "contrast": 0.9, "shade": 1.0, "ao": 0.55},
    "ph-stone-rough": {"asset": "stone_brick_wall_001", "for": ["stone"], "depth_m": 0.04, "neutral": 0.15, "contrast": 0.9, "shade": 1.0, "ao": 0.6},
    "ph-stucco-float": {"asset": "plastered_wall", "for": ["stucco_render"], "depth_m": 0.004, "neutral": 1.0, "contrast": 0.8, "shade": 0.7, "ao": 0.3},
    "ph-stucco-fine": {"asset": "white_stucco", "for": ["stucco_render"], "depth_m": 0.003, "neutral": 1.0, "contrast": 0.8, "shade": 0.7, "ao": 0.3},
    "ph-stucco-dash": {"asset": "plastered_wall_05", "for": ["stucco_render"], "depth_m": 0.006, "neutral": 1.0, "contrast": 0.8, "shade": 0.7, "ao": 0.35},
    "ph-siding-lap": {"asset": "weathered_plank_siding", "for": ["wood_siding"], "depth_m": 0.016, "neutral": 1.0, "contrast": 0.7, "shade": 0.55, "ao": 0.45},
    "ph-siding-planks": {"asset": "blue_painted_planks", "for": ["wood_siding"], "depth_m": 0.008, "neutral": 1.0, "contrast": 0.7, "shade": 0.55, "ao": 0.4},
    "ph-concrete-panel": {"asset": "concrete_wall_004", "for": ["concrete"], "depth_m": 0.008, "neutral": 1.0, "contrast": 0.8, "shade": 0.8, "ao": 0.4},
    "ph-concrete-cast": {"asset": "concrete_wall_007", "for": ["concrete"], "depth_m": 0.005, "neutral": 1.0, "contrast": 0.8, "shade": 0.8, "ao": 0.4},
    # The landmarks' roofs (module 25d): mission tile, and slates or sawn shingles in their courses.
    "ph-roof-clay": {"asset": "clay_roof_tiles_02", "for": ["hero:rooftile"], "depth_m": 0.04, "neutral": 0.0, "contrast": 0.7, "shade": 0.8, "ao": 0.6},
    "ph-roof-slate": {"asset": "roof_slates_02", "for": ["hero:shingle"], "depth_m": 0.012, "neutral": 1.0, "contrast": 0.75, "shade": 0.8, "ao": 0.5},
}
#: The poles' metal: a near photograph (NEAR_SURFACE "metal"), laid by the world's three planes.
METAL = {"asset": "blue_metal_plate", "on": "street-light, signal, trolley and sign poles (module 21 poleMetal)",
         "ao": 0.5, "contrast": 0.7, "knee": 0.85, "relief": 0.5, "detail": 0.6, "tile_m": 1.2}
MAPS = {"Diffuse": "diff", "nor_gl": "nor_gl", "Displacement": "disp"}


def fetch(asset: str, raw: Path, res: str = "1k") -> dict:
    info = json.loads(polyhaven_near.get(f"{polyhaven_near.API}/info/{asset}"))
    files = json.loads(polyhaven_near.get(f"{polyhaven_near.API}/files/{asset}"))
    got = {}
    for key, short in MAPS.items():
        f = files[key][res]["jpg"]
        path = raw / f"{asset}_{short}_{res}.jpg"
        if not path.exists() or path.stat().st_size != f.get("size"):
            path.write_bytes(polyhaven_near.get(f["url"]))
        got[short] = {"path": path, "url": f["url"]}
    dims = info.get("dimensions") or [None, None]
    return {"asset": asset, "name": info.get("name"), "authors": info.get("authors"), "maps": got,
            "tile_m": [round(dims[0] / 1000, 3), round(dims[1] / 1000, 3)] if dims[0] else None}


def tuned_colour(diff, neutral: float, contrast: float):
    """The colour picture as the page lays it: sRGB 0..1, greyed by ``neutral``, its light and dark
    about its mean softened by ``contrast``. Returns (picture, mean)."""
    import numpy as np

    c = np.asarray(diff.convert("RGB").resize((SIZE, SIZE)), dtype=np.float32) / 255
    lum = (c * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(axis=2, keepdims=True)
    c = c * (1 - neutral) + lum * neutral
    mean = c.reshape(-1, 3).mean(axis=0)
    c = mean * np.power(np.clip(c / np.maximum(mean, 1e-4), 1e-4, None), contrast)
    c = np.clip(c, 0, 1)
    return c, [round(float(v), 3) for v in c.reshape(-1, 3).mean(axis=0)]


def build(rid: str, raw: Path) -> dict:
    import numpy as np
    from PIL import Image

    spec = RELIEFS[rid]
    got = fetch(spec["asset"], raw)
    nor = np.asarray(Image.open(got["maps"]["nor_gl"]["path"]).convert("RGB").resize((SIZE, SIZE)), dtype=np.float32) / 255
    disp = np.asarray(Image.open(got["maps"]["disp"]["path"]).convert("L").resize((SIZE, SIZE)), dtype=np.float32) / 255
    # The height over the range the wall really uses (a scan's few stray texels are not its depth).
    lo, hi = np.percentile(disp, [1, 99])
    height = np.clip((disp - lo) / max(hi - lo, 1e-4), 0, 1)
    nh = np.dstack([nor[:, :, 0], nor[:, :, 1], height])
    colour, mean = tuned_colour(Image.open(got["maps"]["diff"]["path"]), spec["neutral"], spec["contrast"])
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray((nh * 255 + 0.5).astype("uint8")).save(OUT / f"{rid}-nh.jpg", quality=90, subsampling=0)
    Image.fromarray((colour * 255 + 0.5).astype("uint8")).save(OUT / f"{rid}-color.jpg", quality=86)
    return {"source": "Poly Haven", "asset": spec["asset"], "name": got["name"], "page": f"https://polyhaven.com/a/{spec['asset']}",
            "authors": got["authors"], "license": "CC0-1.0", "for": spec["for"], "tile_m": got["tile_m"], "depth_m": spec["depth_m"],
            "mean": mean, "mean_height": round(float(height.mean()), 3), "laid": {"shade": spec["shade"], "ao": spec["ao"]},
            "tuned": {"neutral": spec["neutral"], "contrast": spec["contrast"], "tool": "tools/materials/polyhaven_relief.py"},
            "maps": {k: v["url"] for k, v in got["maps"].items()}}


def build_metal(raw: Path) -> dict:
    """The poles' metal as a near photograph: grey (a pole's colour is its paint's), calmed, with
    its normal map at the size the page reads."""
    from PIL import Image

    got = fetch(METAL["asset"], raw)
    colour, mean = tuned_colour(Image.open(got["maps"]["diff"]["path"]), 1.0, METAL["contrast"])
    Image.fromarray((colour * 255 + 0.5).astype("uint8")).save(NEAR / "metal-color.jpg", quality=86)
    Image.open(got["maps"]["nor_gl"]["path"]).convert("RGB").resize((512, 512)).save(NEAR / "metal-normal.jpg", quality=90)
    return {"source": "Poly Haven", "asset": METAL["asset"], "name": got["name"], "page": f"https://polyhaven.com/a/{METAL['asset']}",
            "authors": got["authors"], "license": "CC0-1.0", "tile_m": METAL["tile_m"], "on": METAL["on"],
            "maps": {k: v["url"] for k, v in got["maps"].items() if k != "disp"},
            "tuned": {"ao": METAL["ao"], "contrast": METAL["contrast"], "knee": METAL["knee"], "rough_damp": 0.0, "neutral": 1.0,
                      "tool": "tools/materials/polyhaven_relief.py (Pillow)"},
            "page_uniforms": {"relief": METAL["relief"], "detail": METAL["detail"], "mean": mean},
            "stats": {"mean_srgb": mean}}


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("raw", type=Path)
    p.add_argument("--only", nargs="*", default=None)
    a = p.parse_args(argv)
    a.raw.mkdir(parents=True, exist_ok=True)
    path = OUT / "sources.json"
    rows = json.loads(path.read_text())["reliefs"] if path.exists() else {}
    for rid in a.only or RELIEFS:
        rows[rid] = build(rid, a.raw)
        print(rid, rows[rid]["asset"], rows[rid]["tile_m"], "m", "mean", rows[rid]["mean"])
    OUT.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"schema": "kerbside.wall_relief_photos/1", "reliefs": {k: rows[k] for k in RELIEFS if k in rows}}, indent=1) + "\n")
    if not a.only:
        near = json.loads((NEAR / "sources.json").read_text())
        near["kinds"]["metal"] = build_metal(a.raw)
        (NEAR / "sources.json").write_text(json.dumps(near, indent=1) + "\n")
        print("metal", near["kinds"]["metal"]["page_uniforms"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
