"""The bag people carry, made ready to hang (docs/173-shopping-in-unreal.md).

A museum's scan of a real leather bag (the "Guide's bag", Wirtualne Muzea Malopolski, CC0), lying
flat with its strap out behind it: stood up so that it hangs from the strap, thinned to what a street
of them can bear, its pictures brought down to a street's size. Nothing of it is modelled here.

    ~/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/people/bag_model.py -- \
        <source.glb> <out.glb> [--triangles 6000] [--pixels 1024]

Out: x along the bag, y up, z through it (glTF), its origin at the top of the strap, as
big as it is (the scan is in metres).
"""

import argparse
import math
import sys

import bpy
import mathutils

p = argparse.ArgumentParser()
p.add_argument("source"); p.add_argument("out")
p.add_argument("--triangles", type=int, default=6000); p.add_argument("--pixels", type=int, default=1024)
a = p.parse_args(sys.argv[sys.argv.index("--") + 1:])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a.source)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
for o in bpy.data.objects:
    o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
bag = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
print("BAG as scanned", len(bag.data.polygons), [round(v, 3) for v in bag.dimensions])

# (A scan's skin is cut along its pictures' seams: closed first, or it comes apart as it is thinned.)
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=max(bag.dimensions) * 1e-5); bpy.ops.object.mode_set(mode="OBJECT")
thin = bag.modifiers.new("thin", "DECIMATE")
thin.ratio = min(1.0, a.triangles / max(1, len(bag.data.polygons)))
bpy.ops.object.modifier_apply(modifier="thin")

# It lies on its back with the strap out to one side: up on end, its width along x, and round till the
# edge the strap is buckled to is level -- the strap then stands over the middle of it.
LEVEL = math.radians(72)
turn = mathutils.Matrix.Rotation(LEVEL, 4, "Y") @ mathutils.Matrix.Rotation(math.pi / 2, 4, "Z") @ mathutils.Matrix.Rotation(math.pi / 2, 4, "Y")
bag.data.transform(turn)
high = max(v.co.z for v in bag.data.vertices); low = min(v.co.z for v in bag.data.vertices)
top = [v.co for v in bag.data.vertices if v.co.z > high - (high - low) * 0.02]
hung = mathutils.Vector((sum(c.x for c in top) / len(top), sum(c.y for c in top) / len(top), high))
bag.data.transform(mathutils.Matrix.Translation(-hung))
bag.data.update()
for image in bpy.data.images:
    if image.size[0] > a.pixels:
        image.scale(a.pixels, a.pixels)
bag.name = bag.data.name = "leather"
bpy.ops.object.shade_smooth()
bpy.ops.export_scene.gltf(filepath=a.out, export_format="GLB", use_selection=True, export_image_format="JPEG", export_yup=True)
box = [[round(min(v.co[i] for v in bag.data.vertices), 3), round(max(v.co[i] for v in bag.data.vertices), 3)] for i in range(3)]
print("BAG", len(bag.data.polygons), "x y z", box, [tuple(i.size) for i in bpy.data.images])
