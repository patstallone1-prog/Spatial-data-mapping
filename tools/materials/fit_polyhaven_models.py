"""Poly Haven's models (tools/materials/polyhaven_models.py) fitted in Blender for the page: the
pieces kept, put on the ground about their middle and faced the way the code-built part they
replace faces, sized to the city's, cut to the triangle budget, their pictures made small and
their shine damped, and written as GLB to ``docs/city/models/street/`` with ``models.json``.

    ~/Applications/Blender.app/Contents/MacOS/Blender -b --python tools/materials/fit_polyhaven_models.py -- \\
        --raw <raw dir> --out docs/city/models/street [--preview <png>]

Sizes. A model is fitted along the ground only (its length to ``length_m``, its depth by the
same factor or to ``depth_m``), never in height: a bench's seat stays at 0.45 m and a table's top
at 0.75 m whatever the length. Facing: the page's park parts are laid out along +x with a bench's
back toward -z (module 18 benchParts); Blender's +y is the page's -z.

Shine. The street is lit matt below roughness 0.35 (module 02 PLAIN_LIGHT), and a model's
roughness and metal maps are a texture fetch each for nothing there: they are taken out, and each
material is given the roughness its catalogue optics say (``finish``) and no metal -- painted cast
iron is paint, not metal (docs/object-catalogue.json cast_iron).
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path

import bpy
import mathutils

sys.path.insert(0, str(Path(__file__).resolve().parent))
from polyhaven_models import MODELS, SETS  # noqa: E402

BENCH_CLOSE = {"legs_single": 0.13, "arm_rest_01": 0.13, "legs_double": -0.15, "arm_rest_02": -0.15}
BENCH_PIECES = ["seat", "seat_back", "back_support_l", "back_support_r", "arm_rest_01", "arm_rest_02",
                "legs_single", "legs_double", "crossbar", "suspended_support_01"]


def args():
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--preview", type=Path, default=None)
    p.add_argument("--set", default="street", choices=sorted(SETS))
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def tris(objs) -> int:
    return sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)


def fit(name: str, spec: dict, raw: Path, row: dict, out: Path) -> dict:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(raw / row["gltf"]))
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if name == "park-bench":
        keep = set(BENCH_PIECES)
        for o in list(meshes):
            if o.name not in keep:
                bpy.data.objects.remove(o)
        meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        # The kit's end legs stand clear of the seat (room for a connector, to chain benches):
        # one bench, its legs and arms brought in to the seat's ends.
        for o in meshes:
            o.location.x += BENCH_CLOSE.get(o.name, 0.0)
        bpy.context.view_layer.update()
    elif spec.get("keep"):
        # One piece (or a few) of a set: the rest taken out. Kept pieces are brought together
        # side by side (a set is laid out spread across the floor for its picture).
        keep = list(spec["keep"])
        for o in list(meshes):
            if o.name not in keep:
                bpy.data.objects.remove(o)
        meshes = sorted((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: keep.index(o.name))
        x = 0.0
        for o in meshes:
            o.location.y = 0.0
            o.location.x = x + o.dimensions.x / 2
            x += o.dimensions.x + 0.02
        bpy.context.view_layer.update()
    before = tris(meshes)
    # One object: the pieces joined (a draw a material on the page, not one a piece).
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    # Its place, turn and size into the mesh: the object at the origin, unturned, unscaled.
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = mathutils.Matrix.Identity(4)
    bpy.context.view_layer.update()
    # Long side along x.
    dims = obj.dimensions
    # (The mesh itself turned and sized, not the object: an operator's ``transform_apply`` went
    # unapplied here, headless, and the table came out sideways.)
    if spec.get("turn", True) and dims.y > dims.x:
        obj.data.transform(mathutils.Matrix.Rotation(math.pi / 2, 4, "Z"))
    # A bench's back toward +y (the page's -z): the back is where the top of the bench is.
    if name == "park-bench":
        top = [v.co.copy() for v in obj.data.vertices]
        hi = max(p.z for p in top)
        upper = [p.y for p in top if p.z > hi - 0.15]
        mid = (max(p.y for p in top) + min(p.y for p in top)) / 2
        if sum(upper) / len(upper) < mid:
            obj.data.transform(mathutils.Matrix.Rotation(math.pi, 4, "Z"))
    # On the ground about its middle; sized along the ground only.
    pts = [v.co for v in obj.data.vertices]
    lo = mathutils.Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = mathutils.Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre = (lo + hi) / 2
    for v in obj.data.vertices:
        v.co.x -= centre.x
        v.co.y -= centre.y
        v.co.z -= lo.z
    length, depth = hi.x - lo.x, hi.y - lo.y
    # (What goes on a desk keeps the size Poly Haven measured it at.)
    sx = 1.0 if spec.get("true_size") else spec.get("length_m", length) / length
    sy = 1.0 if spec.get("true_size") else (spec["depth_m"] / depth if spec.get("depth_m") else sx)
    sz = 1.0
    # A thing modelled at the wrong size altogether: brought to its length, height and all.
    if spec.get("uniform_m"):
        sx = sy = sz = spec["uniform_m"] / length
    obj.data.transform(mathutils.Matrix.Diagonal((sx, sy, sz, 1.0)))
    obj.data.update()
    # Cut to the budget.
    now = tris([obj])
    if now > spec["triangles"]:
        mod = obj.modifiers.new("cut", "DECIMATE")
        mod.ratio = spec["triangles"] / now * 0.97
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="cut")
    after = tris([obj])
    # Materials: the shine damped, the roughness/metal and occlusion maps out, pictures small.
    finishes = []
    for slot in obj.material_slots:
        m = slot.material
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        f = next(v for k, v in spec["finish"].items() if k and k in m.name.lower()) if any(k and k in m.name.lower() for k in spec["finish"]) else spec["finish"][""]
        for inp in ("Roughness", "Metallic"):
            for link in list(bsdf.inputs[inp].links):
                nt.links.remove(link)
        bsdf.inputs["Roughness"].default_value = f["roughness"]
        bsdf.inputs["Metallic"].default_value = f["metal"]
        for n in list(nt.nodes):
            if n.type == "GROUP" or (n.type == "TEX_IMAGE" and n.image and re.search(r"_arm_\d+k", n.image.name)):
                nt.nodes.remove(n)
        for n in nt.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                side = spec["texture_px"] if "_diff" in n.image.name else spec["texture_px"] // 2
                if n.image.size[0] > side:
                    n.image.scale(side, side)
        finishes.append({"material": m.name, **f})
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"{name}.glb"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True, export_image_format="JPEG",
                              export_jpeg_quality=85, export_apply=True, export_yup=True)
    d = obj.dimensions
    return {"file": path.name, "asset": row["asset"], "name": row["name"], "page": row["page"], "authors": row["authors"],
            "license": "CC0-1.0", "replaces": spec["replaces"], "triangles": after, "triangles_source": before,
            "size_m": [round(d.x, 3), round(d.z, 3), round(d.y, 3)], "texture_px": spec["texture_px"], "finish": finishes,
            "bytes": path.stat().st_size, "tool": "tools/materials/fit_polyhaven_models.py (Blender)"}


def preview(out: Path, names: list[str], path: Path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.render.resolution_x, scene.render.resolution_y = 384 * len(names), 384
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.62, 0.7, 0.8, 1)
    scene.world = world
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(45), 0, math.radians(30))
    scene.collection.objects.link(sun)
    for i, n in enumerate(names):
        bpy.ops.import_scene.gltf(filepath=str(out / f"{n}.glb"))
        for o in bpy.context.selected_objects:
            o.location.x += i * 2.4
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.4 * len(names)
    # (From in front and above, the bench's back away from the eye: a picnic table's length across
    # the picture, its benches before and behind it.)
    cam.location = (2.4 * (len(names) - 1) / 2, -3.2, 4.0)
    cam.rotation_euler = (math.radians(40), 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def main():
    a = args()
    fetched = json.loads((a.raw / "fetched.json").read_text())["models"]
    models = SETS[a.set]
    manifest_path = a.out / "models.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {"schema": f"kerbside.{a.set}_models/1", "models": {}}
    for name, spec in models.items():
        manifest["models"][name] = fit(name, spec, a.raw, fetched[name], a.out)
        print(name, {k: manifest["models"][name][k] for k in ("triangles", "triangles_source", "size_m", "bytes")})
    manifest_path.write_text(json.dumps(manifest, indent=1) + "\n")
    if a.preview:
        preview(a.out, list(models), a.preview)


if __name__ == "__main__":
    main()
