"""Blender, headless: the bodies sit.py or climb.py wrote, side by side, with what they are on.

    Blender -b --python tools/moves/picture.py -- <folder of .obj> <out.png> <box: x0,x1,y0,y1,z0,z1 (m; left, up, ahead)> [turn, degrees] [apart, m]
"""
import math
import sys
from pathlib import Path

import bpy

folder, out, box = sys.argv[sys.argv.index("--") + 1:][:3]
more = sys.argv[sys.argv.index("--") + 4:]
turn, apart = float(more[0]) if more else 60.0, float(more[1]) if len(more) > 1 else 1.3
bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgb):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    return m


skin, wood, floor = mat("body", (.75, .55, .42)), mat("seat", (.25, .42, .6)), mat("floor", (.8, .8, .78))
files = sorted(Path(folder).glob("*.obj"))
x0, x1, y0, y1, z0, z1 = (float(v) for v in box.split(","))
a = math.radians(turn)
for k, f in enumerate(files):
    V, F = [], []
    for line in f.read_text().splitlines():
        p = line.split()
        if p[0] == "v":
            V.append(tuple(float(q) for q in p[1:]))
        elif p[0] == "f":
            F.append([int(q) - 1 for q in p[1:]])
    parts = [("body", V, F, skin)]
    c = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    parts.append(("seat", c, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], wood))
    for name, v, t, m in parts:
        # (x left, y up, z ahead to Blender's x, y, z, each turned so that it is seen from their side.)
        w = [(x * math.cos(a) + z * math.sin(a) + k * apart, -(z * math.cos(a) - x * math.sin(a)), y) for x, y, z in v]
        me = bpy.data.meshes.new(name)
        me.from_pydata(w, [], t)
        me.materials.append(m)
        bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, me))
n = len(files)
me = bpy.data.meshes.new("floor")
me.from_pydata([(-2, -3, 0), (n * apart + 1, -3, 0), (n * apart + 1, 3, 0), (-2, 3, 0)], [], [(0, 1, 2, 3)])
me.materials.append(floor)
s = bpy.context.scene
s.collection.objects.link(bpy.data.objects.new("floor", me))
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type, cam.data.ortho_scale = "ORTHO", n * apart + .3
cam.location, cam.rotation_euler = ((n - 1) * apart / 2, -10, 1.6), (math.radians(86), 0, 0)
s.collection.objects.link(cam)
s.camera = cam
s.render.engine = "BLENDER_WORKBENCH"
s.display.shading.color_type, s.display.shading.show_cavity, s.display.shading.show_shadows = "MATERIAL", True, True
s.render.resolution_x, s.render.resolution_y = 1500, int(1500 * 2.3 / (n * apart + .3))
s.render.filepath = str(Path(out).resolve())
bpy.ops.render.render(write_still=True)
