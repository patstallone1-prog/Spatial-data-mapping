"""The near-surface photographs from Poly Haven (CC0): which texture each surface kind lays, and
fetching its maps. ``docs/textures/near/`` holds what the page samples (module 02 NEAR_SURFACE):
a colour picture and a normal map a kind. The raw maps are fetched here; Blender tunes them for
the street's light (tools/materials/tune_near_photos.py) and writes the pictures and
``docs/textures/near/sources.json``.

    python tools/materials/polyhaven_near.py <raw dir>          # fetch the 1k maps of every kind
    python tools/materials/polyhaven_near.py <raw dir> --only lawn sand

The four older photographs (asphalt, concrete, wood, painted-wood) are ambientCG's (docs/51) and
are left as they are: nothing here touches them.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from pathlib import Path

API = "https://api.polyhaven.com"
AGENT = {"User-Agent": "kerbside-materials/1.0"}

# kind -> the Poly Haven texture laid on it, what it is laid on, and how Blender tunes it for the
# street's light. ``ao``: how much of the texture's ambient occlusion is multiplied into its colour
# (the street's surfaces are lit matt -- module 02 PLAIN_LIGHT -- so a crevice is only dark if the
# picture says so). ``contrast``: the picture's light and dark about its mean, raised to this power
# (under 1 calms a photograph shot in hard light). ``knee``: lightness above which a highlight is
# rolled off (a glint on wet sand or a shiny pebble is the light of the day it was shot, not
# ours). ``relief``: how strongly the page bends the light by the normal map; ``detail``: the share
# of the picture's light and dark the page lays on the surface's own colour. ``neutral``: how far the
# picture's colour is taken to grey (the surface's colour is the city's; brick and stone, which
# replace a painted pattern outright, keep the photograph's own: mortar is brick's hue, not its
# lightness).
KINDS: dict[str, dict] = {
    "stucco": {"asset": "white_stucco_02", "on": "stucco house and building walls (module 07 nearWallKind)",
               "ao": 0.6, "contrast": 0.8, "knee": 0.82, "relief": 0.7, "detail": 0.8},
    "lawn": {"asset": "leafy_grass", "on": "lawns, yards and park grass (module 16 grassTexture)",
             "ao": 0.7, "contrast": 0.75, "knee": 0.8, "relief": 0.5, "detail": 0.55},
    "soil": {"asset": "dirt", "on": "bare soil: tree pits, beds and park dirt (module 16 soilTexture)",
             "ao": 0.8, "contrast": 0.85, "knee": 0.82, "relief": 0.8, "detail": 0.9},
    "sand": {"asset": "coast_sand_01", "on": "beaches (module 09 SAND)",
             "ao": 0.6, "contrast": 0.8, "knee": 0.78, "relief": 0.6, "detail": 0.8},
    "roof-gravel": {"asset": "tarred_gravel", "on": "flat tar and gravel roofs (module 12 roofSurfaceTexture tar, gravel)",
                    "ao": 0.7, "contrast": 0.85, "knee": 0.8, "relief": 0.6, "detail": 0.8},
    "court": {"asset": "rubberized_track", "on": "poured-rubber play surfaces and courts (module 18 rubberTexture)",
              "ao": 0.5, "contrast": 0.8, "knee": 0.85, "relief": 0.4, "detail": 0.7},
    "stone": {"asset": "stone_wall", "on": "rubble stone walls: public stairways, retaining and garden walls (module 13 stoneWallTexture)",
              "ao": 0.9, "contrast": 0.9, "knee": 0.85, "relief": 1.0, "detail": 1.0, "neutral": 0.3},
    "brick": {"asset": "red_brick", "on": "brick garden and retaining walls (module 13 brickWallTexture)",
              "ao": 0.8, "contrast": 0.9, "knee": 0.85, "relief": 0.8, "detail": 1.0, "neutral": 0.0},
    "trail": {"asset": "gravel_ground_01", "on": "park trails and gravel paths (decomposed granite)",
              "ao": 0.7, "contrast": 0.85, "knee": 0.8, "relief": 0.7, "detail": 0.85},
    # (Tuned without Blender, by tools/materials/polyhaven_relief.py, which also writes its row.)
    "metal": {"asset": "blue_metal_plate", "on": "street-light, signal, trolley and sign poles (module 21 poleMetal)",
              "ao": 0.5, "contrast": 0.7, "knee": 0.85, "relief": 0.5, "detail": 0.6},
}
MAPS = {"Diffuse": "diff", "nor_gl": "nor_gl", "arm": "arm"}


def get(url: str) -> bytes:
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r:
                return r.read()
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 + attempt * 3)
    raise RuntimeError(url)


def fetch(kind: str, out: Path, res: str = "1k") -> dict:
    spec = KINDS[kind]
    asset = spec["asset"]
    info = json.loads(get(f"{API}/info/{asset}"))
    files = json.loads(get(f"{API}/files/{asset}"))
    got = {}
    for key, short in MAPS.items():
        f = files[key][res]["jpg"]
        path = out / f"{asset}_{short}_{res}.jpg"
        if not path.exists() or path.stat().st_size != f.get("size"):
            path.write_bytes(get(f["url"]))
        got[short] = {"file": path.name, "url": f["url"], "md5": f.get("md5")}
    dims = info.get("dimensions") or [None, None]
    return {"kind": kind, "asset": asset, "name": info.get("name"), "authors": info.get("authors"),
            "license": "CC0-1.0", "info_url": f"{API}/info/{asset}", "page": f"https://polyhaven.com/a/{asset}",
            "tile_m": round(dims[0] / 1000, 3) if dims[0] else None, "maps": got}


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("out", type=Path)
    p.add_argument("--only", nargs="*", default=None)
    a = p.parse_args(argv)
    a.out.mkdir(parents=True, exist_ok=True)
    rows = {}
    for kind in a.only or KINDS:
        rows[kind] = fetch(kind, a.out)
        print(kind, rows[kind]["asset"], rows[kind]["tile_m"], "m")
    (a.out / "fetched.json").write_text(json.dumps({"kinds": rows, "tuning": {k: KINDS[k] for k in rows}}, indent=1) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
