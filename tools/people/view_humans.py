"""view.py <out.png> <glb> [glb…]: each body from the front, close on the face, three-quarter and side, in one light."""
import bpy, sys, math, os
from mathutils import Vector
a = sys.argv[sys.argv.index("--") + 1:]; out, files = a[0], a[1:]
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE_NEXT"; sc.eevee.taa_render_samples = 24; sc.view_settings.view_transform = "AgX"
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.65, 0.8, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.55
s = bpy.data.lights.new("s", "SUN"); s.energy = 3.6; s.angle = 0.02; so = bpy.data.objects.new("s", s); so.rotation_euler = (0.8, 0.15, -0.5); sc.collection.objects.link(so)
cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co; cam.lens = 85
tiles = []
for k, f in enumerate(files):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f); new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if "Icosphere" in o.name: o.hide_render = True
    arm = next(o for o in new if o.type == "ARMATURE"); head = arm.matrix_world @ next(b for b in arm.data.bones if b.name.endswith("Head")).head_local
    eye = head + Vector((0, 0, 0.08))
    for i, (at, off, size) in enumerate([(Vector((head.x, 0, head.z * 0.56)), (0.6, -7.5, 0.3), (420, 760)), (eye, (0, -1.35, 0), (620, 760)), (eye, (0.95, -0.95, 0.02), (620, 760)), (eye, (1.35, 0.05, 0), (620, 760)), (Vector((0, 0, 0.12)), (0.9, -1.5, 0.35), (420, 760))]):
        co.location = at + Vector(off); co.rotation_euler = (at - co.location).to_track_quat("-Z", "Y").to_euler(); cam.lens = 85 if i else 98
        sc.render.resolution_x, sc.render.resolution_y = size; p = f"/tmp/v_{os.getpid()}_{k}_{i}.png"; sc.render.filepath = p; bpy.ops.render.render(write_still=True); tiles.append((k, i, p))
    for o in new: bpy.data.objects.remove(o)
import numpy as np
W, HH = 420 * 2 + 620 * 3, 760; big = np.zeros((HH * len(files), W, 4), np.float32)
for k, i, p in tiles:
    im = bpy.data.images.load(p); q = np.array(im.pixels[:], np.float32).reshape(im.size[1], im.size[0], 4); x = 0 if i == 0 else 420 + 620 * (i - 1); y = HH * (len(files) - 1 - k); big[y:y + q.shape[0], x:x + q.shape[1]] = q; os.remove(p)
o = bpy.data.images.new("o", W, HH * len(files)); o.pixels = big.ravel(); o.filepath_raw = out; o.file_format = "PNG"; o.save(); print("VIEW", out)
