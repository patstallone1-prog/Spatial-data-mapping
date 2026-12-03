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

# The office set (docs/city/models/office/): the desks of the service shops' back rooms and the
# restaurants' manager's corners (store-room.mjs, restaurant-scene.mjs), and what is on them, in
# place of the slab-and-box desks and the boxes standing for a screen, a keyboard and papers
# (docs/city/desk-kit.mjs lays them out). Desks are fitted along the ground as the park pieces are;
# what goes on a desk keeps Poly Haven's own measured size (``true_size``).
OFFICE: dict[str, dict] = {
    "office-desk": {"asset": "metal_office_desk", "replaces": "store-room.mjs desk, restaurant-scene.mjs office desk",
                    "keep": None, "length_m": 1.4, "depth_m": 0.7, "triangles": 3000, "texture_px": 512,
                    "finish": {"": {"roughness": 0.55, "metal": 0.0}}},
    "school-desk": {"asset": "SchoolDesk_01", "replaces": "store-room.mjs desk (a plainer one)",
                    "keep": None, "length_m": 1.2, "depth_m": 0.6, "triangles": 2500, "texture_px": 512,
                    "finish": {"": {"roughness": 0.7, "metal": 0.0}}},
    # (Poly Haven's "classic" laptop is modelled 65 cm across: brought to a 15-inch one's 36 cm.)
    "laptop": {"asset": "classic_laptop", "replaces": "the box screen and keyboard on a desk", "keep": None,
               "uniform_m": 0.36, "triangles": 2500, "texture_px": 256, "finish": {"": {"roughness": 0.45, "metal": 0.0}}},
    "papers": {"asset": "office_notepads", "replaces": "box papers on a desk", "keep": ["office_notepads_a4_stack", "office_notepads_a4_a"],
               "true_size": True, "turn": False, "triangles": 300, "texture_px": 256, "finish": {"": {"roughness": 0.9, "metal": 0.0}}},
    "legal-pad": {"asset": "office_notepads", "replaces": "box papers on a desk", "keep": ["office_notepads_yellow_pad"],
                  "true_size": True, "turn": False, "triangles": 200, "texture_px": 256, "finish": {"": {"roughness": 0.9, "metal": 0.0}}},
    "notes": {"asset": "office_notepads", "replaces": "box papers on a desk", "keep": ["office_notepads_note_stack", "office_notepads_sticky_stack"],
              "true_size": True, "turn": False, "triangles": 200, "texture_px": 256, "finish": {"": {"roughness": 0.9, "metal": 0.0}}},
    "notebook": {"asset": "binder_notebook", "replaces": "box files on a desk", "keep": ["binder_notebook_closed"],
                 "true_size": True, "turn": False, "triangles": 900, "texture_px": 256, "finish": {"": {"roughness": 0.8, "metal": 0.0}}},
    "clipboard": {"asset": "clipboard", "replaces": "box papers on a desk", "keep": None,
                  "true_size": True, "turn": False, "triangles": 900, "texture_px": 256, "finish": {"": {"roughness": 0.75, "metal": 0.0}}},
    "desk-lamp": {"asset": "desk_lamp_arm_01", "replaces": "a desk's lamp", "keep": None,
                  "uniform_m": None, "true_size": True, "turn": False, "triangles": 2500, "texture_px": 256,
                  "finish": {"": {"roughness": 0.5, "metal": 0.0}}},
}
SETS = {"street": MODELS, "office": OFFICE}


def fetch(name: str, out: Path, models: dict | None = None) -> dict:
    spec = (models or MODELS)[name]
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
    p.add_argument("--set", default="street", choices=sorted(SETS))
    a = p.parse_args(argv)
    a.out.mkdir(parents=True, exist_ok=True)
    models = SETS[a.set]
    rows = {name: fetch(name, a.out, models) for name in models}
    (a.out / "fetched.json").write_text(json.dumps({"models": rows, "fit": models}, indent=1) + "\n")
    for r in rows.values():
        print(r["model"], r["asset"], r["polycount"], r["dimensions_mm"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
