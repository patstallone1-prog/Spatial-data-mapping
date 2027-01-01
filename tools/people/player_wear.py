"""player_wear.py: Humanoit's clothes (raw/<sex>-<piece>.glb) as a player wears them, for player_glb.py.

Blender -b --factory-startup --python player_wear.py -- <female|male> [piece…]

Each is thinned to what player.json "clothes" says, its seams, threads and folds baked into its picture and relief from the
whole garment. Writes low/<sex>-<piece>.glb and .{c,n,life}.png; life: red = shade, green = how rough, blue = how far it
takes the colour it is given (a zip and a sole keep their own). A jacket's points say which of its two cloths they are (red, green).
"""
import json
import os
import sys
import time

import bmesh
import bpy
import numpy as np

P = os.environ.get("KERBSIDE_PLAYER", "/Volumes/HP P700 1/Kerbside/playtest-0101/person")
A = sys.argv[sys.argv.index("--") + 1:]
SEX, WANT = A[0], A[1:]
BOOK = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "player.json")))["clothes"]
#: What is drawn into the picture and not kept as a shape; and what keeps its own colour.
SMALL = ("stitch", "thread", "snap", "binding", "eyelet", "rivet", "studs", "seams", "trim")
OWN = ("hardware", "rubber", "sole", "cap", "bumper", "stripe", "eyelet", "lenses", "buttons", "zip", "piping", "laces", "cords", "temples", "snap")
t0 = time.time()
say = lambda *a: print("WEAR", f"{time.time() - t0:.0f}s", *a, flush=True)  # noqa: E731


def only(*obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def garment(name, rule):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f"{P}/raw/{SEX}-{rule.get('of', name)}.glb")
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    arm.data.pose_position = "REST"
    whole = [o for o in bpy.data.objects if o.type == "MESH" and "Icosphere" not in o.name]
    for o in whole:
        only(o)
        if o.parent_type == "BONE":
            m = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = m
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    lows = []
    for k, o in enumerate(whole):
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        names = [m.name.lower() if m else "" for m in c.data.materials]
        big = [i for i, n in enumerate(names) if not any(s in n for s in SMALL)] or list(range(len(names)))
        bm = bmesh.new()
        bm.from_mesh(c.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index not in big], context="FACES")
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003)
        if "above" in rule:                  # (cut off there, as shorts are; the hem turned in)
            bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(0, 0, rule["above"][SEX]), plane_no=(0, 0, 1), clear_inner=True)
            hem = [e for e in bm.edges if e.is_boundary and all(abs(v.co.z - rule["above"][SEX]) < 0.001 for v in e.verts)]
            made = [v for v in bmesh.ops.extrude_edge_only(bm, edges=hem)["geom"] if isinstance(v, bmesh.types.BMVert)]
            for side in (1, -1):
                leg = [v for v in made if v.co.x * side > 0]
                mid = sum((v.co for v in leg), start=leg[0].co * 0) / max(1, len(leg))
                for v in leg:
                    v.co += (mid - v.co).normalized() * 0.006
                    v.co.z += 0.022
        bm.to_mesh(c.data)
        bm.free()
        attr = c.data.color_attributes.new("Whose", "BYTE_COLOR", "POINT")
        attr.data.foreach_set("color", [0.0 if len(whole) > 1 and k == 0 else 1.0, 1.0 if len(whole) > 1 and k == 0 else 0.0, 0.0, 1.0] * len(c.data.vertices))
        area = sum(p.area for p in c.data.polygons)
        lows.append((c, area))
    total = sum(a for _, a in lows)
    for c, a in lows:
        now = sum(len(p.vertices) - 2 for p in c.data.polygons)
        want = rule.get("triangles", 9000) * a / total
        if now > want:
            only(c)
            m = c.modifiers.new("d", "DECIMATE")
            m.ratio, m.use_collapse_triangulate = want / now, True
            c.modifiers.move(len(c.modifiers) - 1, 0)
            bpy.ops.object.modifier_apply(modifier="d")
        bm = bmesh.new()
        bm.from_mesh(c.data)
        bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if v.is_boundary], dist=0.0015)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=0.0004)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(c.data)
        bm.free()
    parts = [c for c, _ in lows]
    for i, c in enumerate(parts):
        w = c.data.attributes.new("garment", "INT", "FACE")
        w.data.foreach_set("value", [i] * len(c.data.polygons))
        while c.data.uv_layers:
            c.data.uv_layers.remove(c.data.uv_layers[0])
        c.data.uv_layers.new(name="UVMap")
    only(*parts)
    if len(parts) > 1:
        bpy.ops.object.join()
    low = parts[0]
    low.name = "low_wear"
    only(low)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.003, area_weight=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples, sc.cycles.use_denoising = 4, False
    pr = bpy.context.preferences.addons["cycles"].preferences
    pr.compute_device_type = "METAL"
    pr.get_devices()
    for d in pr.devices:
        d.use = True
    sc.cycles.device = "GPU"
    n = rule.get("pixels", 2048)

    def picture(what, size, colour, fill):
        i = bpy.data.images.new(what, size, size, alpha=False)
        i.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        i.generated_color = fill
        return i
    imgs = {"c": picture("c", n, True, (.6, .6, .6, 1)), "n": picture("n", n, False, (.5, .5, 1, 1)), "dye": picture("dye", n // 2, False, (1, 1, 1, 1)), "ao": picture("ao", n // 2, False, (1, 1, 1, 1))}
    mm = bpy.data.materials.new("human_piece")
    mm.use_nodes = True
    low.data.materials.clear()
    low.data.materials.append(mm)
    for p in low.data.polygons:
        p.material_index, p.use_smooth = 0, True
    nodes = {}
    for k, i in imgs.items():
        nodes[k] = mm.node_tree.nodes.new("ShaderNodeTexImage")
        nodes[k].image = i

    def bake(target, highs, key, what, clear=True):
        nt = target.data.materials[0].node_tree
        for x in nt.nodes:
            x.select = False
        nodes[key].select = True
        nt.nodes.active = nodes[key]
        only(target)
        for h in highs:
            h.select_set(True)
        bpy.context.view_layer.objects.active = target
        b = sc.render.bake
        b.use_selected_to_active, b.cage_extrusion, b.max_ray_distance, b.margin, b.use_clear = bool(highs), 0.008, 0.022, 12, clear
        if what == "DIFFUSE":
            b.use_pass_direct = b.use_pass_indirect = False
            b.use_pass_color = True
        bpy.ops.object.bake(type=what)
    for o in whole:
        for m in o.data.materials:
            for x in m.node_tree.nodes:
                if x.type == "BSDF_PRINCIPLED":
                    for s, v in (("Metallic", 0), ("Alpha", 1)):
                        for q in list(x.inputs[s].links):
                            m.node_tree.links.remove(q)
                        x.inputs[s].default_value = v
    which = np.empty(len(low.data.polygons), np.int32)
    low.data.attributes["garment"].data.foreach_get("value", which)
    sides = []
    for i, o in enumerate(whole):
        side = low.copy()
        side.data = low.data.copy()
        sc.collection.objects.link(side)
        bm = bmesh.new()
        bm.from_mesh(side.data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[k] for k in np.nonzero(which != i)[0]], context="FACES")
        bm.to_mesh(side.data)
        bm.free()
        sides.append(side)
        for o2 in bpy.data.objects:
            o2.hide_render = o2 not in (o, side)
        bake(side, [o], "c", "DIFFUSE", i == 0)
        bake(side, [o], "n", "NORMAL", i == 0)
    for i, o in enumerate(whole):            # (what takes a colour: white there, black where it keeps its own)
        for m in o.data.materials:
            for x in m.node_tree.nodes:
                if x.type == "BSDF_PRINCIPLED":
                    for q in list(x.inputs["Base Color"].links):
                        m.node_tree.links.remove(q)
                    own = any(s in m.name.lower() for s in OWN)
                    x.inputs["Base Color"].default_value = (0, 0, 0, 1) if own else (1, 1, 1, 1)
        for o2 in bpy.data.objects:
            o2.hide_render = o2 not in (o, sides[i])
        bake(sides[i], [o], "dye", "DIFFUSE", i == 0)
    for s in sides:
        bpy.data.objects.remove(s)
    sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance, sc.cycles.samples = 0.12, 24
    for o in bpy.data.objects:
        o.hide_render = o is not low
    bake(low, [], "ao", "AO")
    out = f"{P}/low/{SEX}-{name}"
    px = lambda k: np.array(imgs[k].pixels[:], np.float32).reshape(imgs[k].size[1], imgs[k].size[0], 4)  # noqa: E731
    lum = px("c")[:, :, :3].mean(2)
    lum = lum.reshape(n // 2, 2, n // 2, 2).mean((1, 3))
    life = np.ones((n // 2, n // 2, 4), np.float32)
    life[:, :, 0], life[:, :, 2] = px("ao")[:, :, 0], px("dye")[:, :, 0]
    life[:, :, 1] = rule.get("rough", 0.86)
    li = picture("life", n // 2, False, (1, 1, 1, 1))
    li.pixels = life.ravel()
    for k, i in (("c", imgs["c"]), ("n", imgs["n"]), ("life", li)):
        i.filepath_raw, i.file_format = f"{out}.{k}.png", "PNG"
        i.save()
    low.data.attributes.remove(low.data.attributes["garment"])
    for m in list(mm.node_tree.nodes):
        if m.type == "TEX_IMAGE":
            mm.node_tree.nodes.remove(m)
    only(low)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    low.data.color_attributes.active_color = low.data.color_attributes["Whose"]
    only(arm, low)
    bpy.ops.export_scene.gltf(filepath=f"{out}.glb", export_format="GLB", use_selection=True, export_animations=False, export_yup=True, export_image_format="NONE", export_tangents=False, export_vertex_color="ACTIVE", export_morph=False)
    say(SEX, name, "of", sum(len(o.data.polygons) for o in whole), "kept", len(low.data.polygons))


for name, rule in BOOK.items():
    if (not WANT or name in WANT) and os.path.exists(f"{P}/raw/{SEX}-{rule.get('of', name)}.glb"):
        try:
            garment(name, rule)
        except Exception as e:  # noqa: BLE001
            say(name, "FAILED", repr(e)[:300])
