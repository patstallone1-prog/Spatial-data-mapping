"""poses.py <out.png> <glb> Clip@t[:side] …: the body at moments of its clips."""
import bpy, sys, os
import numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index("--") + 1:]; out, f, want = a[0], a[1], a[2:]
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = "BLENDER_EEVEE_NEXT"; sc.eevee.taa_render_samples = 16; sc.view_settings.view_transform = "AgX"
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.65, 0.8, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.6
s = bpy.data.lights.new("s", "SUN"); s.energy = 3.4; so = bpy.data.objects.new("s", s); so.rotation_euler = (0.8, 0.15, -0.5); sc.collection.objects.link(so)
bpy.ops.mesh.primitive_plane_add(size=30); cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co; cam.lens = 70
bpy.ops.import_scene.gltf(filepath=f); arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
for o in bpy.data.objects:
    if "Icosphere" in o.name: o.hide_render = True
acts = {x.name.split("_")[0].split(".")[0]: x for x in bpy.data.actions}; print("ACTS", sorted(acts)[:40])
W, HH = 400, 620; big = np.zeros((HH, W * len(want), 4), np.float32); fps = sc.render.fps
for k, q in enumerate(want):
    name, t = q.split("@"); t, _, side = t.partition(":"); act = acts[name]
    arm.animation_data_create(); arm.animation_data.action = act
    if act.slots: arm.animation_data.action_slot = act.slots[0]
    for tr in list(arm.animation_data.nla_tracks): arm.animation_data.nla_tracks.remove(tr)
    sc.frame_set(int(float(t) * fps)); at = Vector((0, 0, 0.85)); co.location = at + Vector((3.4, -1.6, 0.35) if side else (0.9, -3.8, 0.35)); co.rotation_euler = (at - co.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.resolution_x, sc.render.resolution_y = W, HH; p = f"/tmp/p_{os.getpid()}.png"; sc.render.filepath = p; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(p); big[:, k * W:(k + 1) * W] = np.array(im.pixels[:], np.float32).reshape(HH, W, 4); bpy.data.images.remove(im); os.remove(p)
o = bpy.data.images.new("o", W * len(want), HH); o.pixels = big.ravel(); o.filepath_raw = out; o.file_format = "PNG"; o.save()
