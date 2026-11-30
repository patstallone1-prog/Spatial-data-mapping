"""Poly Haven models (CC0) that replace a park's code-built boxes: which model, fetched as glTF at
1k, for tools/materials/fit_polyhaven_models.py (Blender) to fit to the city's sizes and budget.

    python tools/materials/polyhaven_models.py <raw dir>

What each replaces, and why it was chosen over the rest of Poly Haven's catalogue, is in
docs/86-surfaces-and-polyhaven.md.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from polyhaven_near import API, get  # noqa: E402

# model -> the Poly Haven asset, the page file it becomes, and how it is fitted: ``keep`` the
# objects kept (a modular set's one piece), ``length_m`` its length on the ground (along x: its
# longer side turned that way, unless ``turn`` is False) and ``depth_m`` across it (Poly Haven's
# picnic table is a long one, 3 m with its benches 2.24 m apart outside to outside; the city's
# are six feet by about five, as the box table it replaces),
# ``triangles`` the most it may have (docs/city/objects.json lod.near_max_triangles), ``texture_px``
# its pictures' side, ``roughness`` / ``metal`` per material name fragment (the street is lit matt:
# a model's own shine is damped to what the catalogue's optics give the material).
MODELS: dict[str, dict] = {
    "picnic-table": {"asset": "wooden_picnic_table", "replaces": "module 18 picnicParts (park picnic tables)",
                     "keep": None, "length_m": 1.83, "depth_m": 1.6, "triangles": 3500, "texture_px": 512,
                     "finish": {"": {"roughness": 0.9, "metal": 0.0}}},
    "park-bench": {"asset": "modular_street_seating", "replaces": "module 18 benchParts (park benches)",
                   "keep": None, "length_m": 1.8, "depth_m": 0.62, "triangles": 3500, "texture_px": 512,
                   "finish": {"timber": {"roughness": 0.88, "metal": 0.0}, "": {"roughness": 0.6, "metal": 0.0}}},
}


def fetch(name: str, out: Path) -> dict:
    spec = MODELS[name]
    asset = spec["asset"]
    info = json.loads(get(f"{API}/info/{asset}"))
    g = json.loads(get(f"{API}/files/{asset}"))["gltf"]["1k"]["gltf"]
    d = out / asset
    (d / "textures").mkdir(parents=True, exist_ok=True)
    (d / f"{asset}.gltf").write_bytes(get(g["url"]))
    for rel, f in g["include"].items():
        p = d / rel
        if not p.exists() or p.stat().st_size != f.get("size"):
            p.write_bytes(get(f["url"]))
    return {"model": name, "asset": asset, "name": info.get("name"), "authors": info.get("authors"), "license": "CC0-1.0",
            "page": f"https://polyhaven.com/a/{asset}", "gltf": str((d / f"{asset}.gltf").relative_to(out)),
            "polycount": info.get("polycount"), "dimensions_mm": info.get("dimensions")}


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("out", type=Path)
    a = p.parse_args(argv)
    a.out.mkdir(parents=True, exist_ok=True)
    rows = {name: fetch(name, a.out) for name in MODELS}
    (a.out / "fetched.json").write_text(json.dumps({"models": rows, "fit": MODELS}, indent=1) + "\n")
    for r in rows.values():
        print(r["model"], r["asset"], r["polycount"], r["dimensions_mm"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
