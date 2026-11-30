"""Poly Haven's maps (tools/materials/polyhaven_near.py) tuned in Blender for the street's light,
and written where the page reads them: ``docs/textures/near/{kind}-color.jpg`` (1024 px) and
``-normal.jpg`` (512 px), with ``sources.json`` (where each came from, and what was done to it).

    ~/Applications/Blender.app/Contents/MacOS/Blender -b --python tools/materials/tune_near_photos.py -- \\
        --raw <raw dir> --out docs/textures/near [--preview <png>]

Why tune at all. The page lights a street's surfaces matt (module 02 PLAIN_LIGHT: no microfacet
highlight below roughness 0.35), so a roughness map would change nothing there, and the picture is
laid as light and dark about its own mean over the surface's colour (NEAR_SURFACE: the photograph
divided by its mean). So what a photograph brings is only its light and dark, and that is where
the tuning goes:

- ambient occlusion multiplied in (``ao``), so a crevice between stones is dark without a
  highlight model to make it so;
- the shine damped: where the roughness map says the surface was glossy (a wet pebble, a polished
  aggregate face), the brightness the camera caught there is partly the sky it reflected, and it
  is taken down by up to a quarter;
- highlights rolled off above ``knee`` and the light and dark calmed (``contrast``, a power on
  each pixel's lightness over the mean), so a photograph shot in hard sun does not carry its
  own sun into ours;
- the colour made neutral (each pixel's lightness kept, its hue taken to the grey of the mean):
  the surface's own colour is the city's (a lawn's kind of grass, a wall's paint), the picture
  gives it grain.

``--preview`` renders each tuned kind on a tile under a sun at 40 degrees, with the normal map at
the page's relief, side by side, for a look before it ships.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from polyhaven_near import KINDS  # noqa: E402


def args():
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--preview", type=Path, default=None)
    p.add_argument("--only", nargs="*", default=None)
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def load(path: Path, colour: bool) -> tuple[np.ndarray, bpy.types.Image]:
    im = bpy.data.images.load(str(path), check_existing=False)
    im.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    return px.reshape(h, w, 4), im


def resized(a: np.ndarray, size: int) -> np.ndarray:
    """Box-filtered down to ``size`` (the maps are square, powers of two)."""
    h = a.shape[0]
    if h == size:
        return a
    k = h // size
    return a.reshape(size, k, size, k, a.shape[2]).mean((1, 3))


def save(a: np.ndarray, path: Path, quality: int = 88, colour: bool = True):
    h, w = a.shape[:2]
    im = bpy.data.images.new(path.stem, w, h, alpha=False)
    im.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    rgba = np.concatenate([a[..., :3], np.ones((h, w, 1), np.float32)], -1)
    im.pixels.foreach_set(rgba.astype(np.float32).ravel())
    im.filepath_raw = str(path)
    im.file_format = "JPEG"
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = quality
    im.save(filepath=str(path), quality=quality)
    bpy.data.images.remove(im)


LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)


def tune(kind: str, raw: Path, row: dict) -> tuple[np.ndarray, np.ndarray, dict]:
    spec = KINDS[kind]
    colour, _ = load(raw / row["maps"]["diff"]["file"], True)
    arm, _ = load(raw / row["maps"]["arm"]["file"], False)
    normal, _ = load(raw / row["maps"]["nor_gl"]["file"], False)
    c = colour[..., :3].astype(np.float64)
    ao, rough = arm[..., 0:1].astype(np.float64), arm[..., 1:2].astype(np.float64)
    # Ambient occlusion into the colour.
    c *= 1.0 - spec["ao"] * (1.0 - ao)
    # The shine damped where the surface was glossy.
    c *= 1.0 - 0.25 * (1.0 - rough) ** 2
    lum = np.maximum((c * LUM).sum(-1, keepdims=True), 1e-4)
    # Highlights rolled off above the knee.
    knee = spec["knee"]
    over = np.maximum(lum - knee, 0.0)
    soft = np.where(lum > knee, knee + (1 - knee) * np.tanh(over / (1 - knee)), lum)
    # Light and dark calmed about the mean.
    mean = float(soft.mean())
    calm = mean * (soft / mean) ** spec["contrast"]
    # Neutral: the mean's grey, at each pixel's own lightness (by default a tenth of the hue left).
    grey = np.repeat(calm, 3, -1)
    hue = c / lum * calm
    n = spec.get("neutral", 0.9)
    out = np.clip(n * grey + (1 - n) * hue, 0.0, 1.0)
    out = resized(out.astype(np.float32), 1024)
    nrm = resized(normal[..., :3], 512)
    # (A box filter shortens the normals: back to unit length, in 0..1.)
    v = nrm * 2.0 - 1.0
    v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
    nrm = (v + 1.0) / 2.0
    stats = {"mean_srgb": [round(float(x), 3) for x in out.reshape(-1, 3).mean(0)],
             "spread": round(float(out.reshape(-1, 3).mean(-1).std()), 4),
             "raw_mean_lum": round(float((colour[..., :3] * LUM).sum(-1).mean()), 3)}
    return out, nrm, stats


def preview(kinds: list[str], out_dir: Path, path: Path):
    """Each kind on a tile, lit by a sun 40 degrees up and a pale sky, its normal map at the
    page's relief; one row, rendered with Cycles (it runs headless)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.device = "CPU"
    tile = 256
    scene.render.resolution_x = tile * len(kinds)
    scene.render.resolution_y = tile
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.62, 0.7, 0.8, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    scene.world = world
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.2
    sun.rotation_euler = (math.radians(50), 0, math.radians(35))
    scene.collection.objects.link(sun)
    for i, kind in enumerate(kinds):
        bpy.ops.mesh.primitive_plane_add(size=1.0, location=(i * 1.0, 0, 0))
        plane = bpy.context.active_object
        mat = bpy.data.materials.new(kind)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        bsdf.inputs["Roughness"].default_value = 0.9
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(out_dir / f"{kind}-color.jpg"))
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = bpy.data.images.load(str(out_dir / f"{kind}-normal.jpg"))
        ntex.image.colorspace_settings.name = "Non-Color"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = KINDS[kind]["relief"]
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
        plane.data.materials.append(mat)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = len(kinds) * 1.0
    cam.location = ((len(kinds) - 1) / 2, 0, 5)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.filepath = str(path)
    scene.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)


def main():
    a = args()
    fetched = json.loads((a.raw / "fetched.json").read_text())["kinds"]
    a.out.mkdir(parents=True, exist_ok=True)
    sources_path = a.out / "sources.json"
    sources = json.loads(sources_path.read_text()) if sources_path.exists() else {"schema": "kerbside.near_photos/1", "kinds": {}}
    kinds = [k for k in (a.only or fetched) if k in fetched]
    for kind in kinds:
        row = fetched[kind]
        colour, normal, stats = tune(kind, a.raw, row)
        save(colour, a.out / f"{kind}-color.jpg", 88, True)
        save(normal, a.out / f"{kind}-normal.jpg", 90, False)
        spec = KINDS[kind]
        sources["kinds"][kind] = {
            "source": "Poly Haven", "asset": row["asset"], "name": row["name"], "page": row["page"],
            "authors": row["authors"], "license": "CC0-1.0", "tile_m": row["tile_m"], "on": spec["on"],
            "maps": {k: v["url"] for k, v in row["maps"].items()},
            "tuned": {k: spec[k] for k in ("ao", "contrast", "knee")} | {"rough_damp": 0.25, "neutral": spec.get("neutral", 0.9), "tool": "tools/materials/tune_near_photos.py (Blender)"},
            "page_uniforms": {"relief": spec["relief"], "detail": spec["detail"], "mean": stats["mean_srgb"]},
            "stats": stats,
        }
        print(kind, stats)
    sources_path.write_text(json.dumps(sources, indent=1) + "\n")
    if a.preview:
        preview(kinds, a.out, a.preview)


if __name__ == "__main__":
    main()
