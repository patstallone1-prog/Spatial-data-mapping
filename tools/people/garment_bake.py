"""One garment off somebody's back: a game piece to wear, the same piece on its hanger, and its picture.

    Blender -b --factory-startup --python tools/people/garment_bake.py -- <out folder> <piece> | own:<person> [...]

``own:<person>`` is what they came in, a piece a place (``worn/own_top__<person>.glb``, own_bottom, own_shoes), to wear only.

The clothes are Humanoit's, modelled on the people there are (docs/168): each is taken whole from the person
in ``garments.json`` who wears it, cut down, and its stitches, weave and folds baked into one picture. Written:

* ``worn/<piece>.glb`` in that person's own shape, with the weights it moves by (garment_fit.py carries it to others);
* ``hung/<piece>.glb`` its arms let down and laid flat, as on a hanger or a shelf, its hook (or sole) at the origin;
* ``cards/<piece>.png`` 576 x 384, for the card over it (UKerbsideShopFloor, 288 x 192).

Made from Epic's character data (docs/168 "Terms"): the out folder is never in the repository.
"""
import json
import math
import os
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HUMANOIT = os.environ.get("KERBSIDE_HUMANOIT", "/Volumes/HP P700 1/Kerbside/humanoit-1223")
OUT, *WANT = sys.argv[sys.argv.index("--") + 1:]
SPECS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "garments.json")))["pieces"]
#: Parts drawn into the picture, not kept as shape (as slim_human.py).
SMALL = ("stitch", "seam", "thread", "hardware", "snap", "cord", "binding", "lace", "button", "zip", "eyelet", "rivet", "studs", "fringe")
PIXELS = 1024
#: How far down a sleeve hangs beside what is on a hanger (degrees; 90 is straight down).
HANGS = 80
for sub in ("worn", "hung", "cards"):
    os.makedirs(os.path.join(OUT, sub), exist_ok=True)


def only(*obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def own_specs(person):
    """What ``person`` came in: {piece: spec}. A dress is their top, and they have no bottom."""
    b = open(f"{HUMANOIT}/raw/{person}.glb", "rb")
    b.seek(12)
    n = struct.unpack("<I", b.read(4))[0]
    b.seek(20)
    j = json.loads(b.read(n))
    out = {}
    for m in j["meshes"]:
        names = {j["materials"][p["material"]]["name"] for p in m["primitives"]}
        for piece, place, marks in (("own_top", "top", ("front", "welt", "finish", "ribbing", "midriff", "lace")), ("own_bottom", "bottom", ("straps", "fringe", "pleats")), ("own_shoes", "shoes", ("bumper", "rubber"))):
            mark = next((k for k in marks if k in names), None)
            if mark == "straps" and "lace" in names:        # (a slip dress has straps, and so have jeans)
                mark = None
            if mark:
                out[f"{piece}__{person}"] = {"from": person, "mark": mark, "place": place, "triangles": 2400, "own": True, **({"with": "whole"} if mark == "straps" else {})}
                break
    return out


def garment_of(donor, mark, dst, beside=None):
    """The person's file with nobody in it: only the mesh one of whose materials is ``mark``."""
    b = open(f"{HUMANOIT}/raw/{donor}.glb", "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j, rest = json.loads(b[20:20 + n]), b[20 + n:]
    names = [{j["materials"][p["material"]]["name"] for p in m["primitives"]} for m in j["meshes"]]
    hits = [i for i, s in enumerate(names) if mark in s and (beside is None or beside in s)]
    if len(hits) != 1:
        raise SystemExit(f"{donor}: {len(hits)} meshes with a part called {mark}")
    for nd in j["nodes"]:
        nd.pop("weights", None)
        if "mesh" in nd and nd["mesh"] != hits[0]:
            nd.pop("mesh"), nd.pop("skin", None)
    for p in j["meshes"][hits[0]]["primitives"]:
        p.pop("targets", None)
        p["attributes"] = {k: v for k, v in p["attributes"].items() if k in ("POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0")}
    j.pop("animations", None)
    s = json.dumps(j).encode()
    s += b" " * (-len(s) % 4)
    open(dst, "wb").write(struct.pack("<4sIIII", b"glTF", 2, 20 + len(s) + len(rest), len(s), 0x4E4F534A) + s + rest)


def mend(image, plain):
    """Where a line from the small garment met none of the whole one the picture is black: the cloth round
    about is carried in over it (or, for the folds, none)."""
    n = image.size[0]
    q = np.array(image.pixels[:], np.float32).reshape(n, n, 4)
    c = q[:, :, :3]
    if plain:
        c[(c.sum(2) < 0.3) | (c[:, :, 2] < 0.62)] = plain    # (or a fold that faces the wrong way)
    else:
        lum = c.sum(2)
        usual = float(np.median(lum[lum > 0.004]))
        have = lum > min(0.03, usual * 0.25)
        for _ in range(400):
            if have.all():
                break
            total, count = np.zeros_like(c), np.zeros((n, n), np.float32)
            for axis in (0, 1):
                for by in (1, -1):
                    near = np.roll(have, by, axis)
                    total += np.roll(c, by, axis) * near[:, :, None]
                    count += near
            new = ~have & (count > 0)
            c[new] = total[new] / count[new][:, None]
            have |= new
    image.pixels = q.ravel()


def bake(piece, spec):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    tmp = f"{OUT}/{piece}.tmp.glb"
    garment_of(spec["from"], spec["mark"], tmp, spec.get("with"))
    bpy.ops.import_scene.gltf(filepath=tmp)
    os.remove(tmp)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    arm.data.pose_position = "REST"
    high = next(o for o in bpy.data.objects if o.type == "MESH" and "Icosphere" not in o.name)
    sc = bpy.context.scene
    low = high.copy()
    low.data = high.data.copy()
    low.name = piece
    sc.collection.objects.link(low)
    big = [i for i, m in enumerate(low.data.materials) if not any(s in m.name.lower() for s in SMALL)]
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index not in big], context="FACES")
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
    bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if v.is_boundary], dist=0.0015)
    seen = set()
    for f in list(bm.faces):                                # (loose scraps and threads: they hold the thinning up)
        if f in seen:
            continue
        stack, part = [f], []
        seen.add(f)
        while stack:
            q = stack.pop()
            part.append(q)
            for e in q.edges:
                for g in e.link_faces:
                    if g not in seen:
                        seen.add(g)
                        stack.append(g)
        if sum(q.calc_area() for q in part) < 0.0004:
            bmesh.ops.delete(bm, geom=part, context="FACES")
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(low.data)
    bm.free()
    only(low)
    thin = low.modifiers.new("thin", "DECIMATE")
    thin.ratio = min(1.0, spec["triangles"] / len(low.data.polygons))
    thin.use_collapse_triangulate = True
    low.modifiers.move(len(low.modifiers) - 1, 0)
    bpy.ops.object.modifier_apply(modifier="thin")
    while low.data.uv_layers:
        low.data.uv_layers.remove(low.data.uv_layers[0])
    low.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Its colour and its folds, from the whole garment onto the small one.
    sc.render.engine = "CYCLES"
    sc.cycles.samples, sc.cycles.use_denoising = 6, False
    for m in high.data.materials:
        for x in m.node_tree.nodes:
            if x.type == "BSDF_PRINCIPLED":
                for name, value in (("Metallic", 0.0), ("Alpha", 1.0)):
                    for link in list(x.inputs[name].links):
                        m.node_tree.links.remove(link)
                    x.inputs[name].default_value = value
    look = bpy.data.materials.new("human_cloth")
    look.use_nodes = True
    nt = look.node_tree
    shader = nt.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 0.85
    pictures = {}
    for name, colour in (("colour", True), ("folds", False)):
        image = bpy.data.images.new(f"{piece}_{name}", PIXELS, PIXELS, alpha=False)
        image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        image.generated_color = (0.5, 0.5, 0.5, 1) if colour else (0.5, 0.5, 1, 1)
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = image
        pictures[name] = node
    low.data.materials.clear()
    low.data.materials.append(look)
    for p in low.data.polygons:
        p.material_index, p.use_smooth = 0, True
    b = sc.render.bake
    b.use_selected_to_active, b.cage_extrusion, b.max_ray_distance, b.margin, b.use_clear = True, 0.008, 0.022, 8, True
    b.use_pass_direct = b.use_pass_indirect = False
    b.use_pass_color = True
    for name, kind in (("colour", "DIFFUSE"), ("folds", "NORMAL")):
        for x in nt.nodes:
            x.select = False
        pictures[name].select = True
        nt.nodes.active = pictures[name]
        only(low, high)
        bpy.ops.object.bake(type=kind)
    for name, plain in (("colour", None), ("folds", (0.5, 0.5, 1.0))):
        mend(pictures[name].image, plain)
    tint = spec.get("tint")
    if tint:                                                # (the plain ones: the same cloth and folds, another dye)
        image = pictures["colour"].image
        q = np.array(image.pixels[:], np.float32).reshape(-1, 4)
        q[:, :3] = np.clip(q[:, :3].mean(1, keepdims=True) / max(1e-3, float(np.median(q[:, :3].mean(1)))) * np.array(tint), 0, 1)
        image.pixels = q.ravel()
    for node in pictures.values():
        node.image.pack()
    nt.links.new(pictures["colour"].outputs["Color"], shader.inputs["Base Color"])
    turn = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(pictures["folds"].outputs["Color"], turn.inputs["Color"])
    nt.links.new(turn.outputs["Normal"], shader.inputs["Normal"])
    bpy.data.objects.remove(high)

    only(low)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    save = dict(export_format="GLB", use_selection=True, export_animations=False, export_yup=True, export_image_format="JPEG", export_tangents=False)
    only(low, arm)
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/worn/{piece}.glb", **save)

    if spec.get("own"):
        print("GARMENT", piece, len(low.data.polygons), "triangles", flush=True)
        return
    # On its hanger: the arms let down beside it (the skeleton's own), then flat.
    if spec["place"] in ("top", "dress", "coat"):
        arm.data.pose_position = "POSE"
        bpy.context.view_layer.update()
        for side, sign in (("Left", 1), ("Right", -1)):
            bone = arm.pose.bones[f"mixamorig:{side}Arm"]
            head, elbow = arm.matrix_world @ bone.head, arm.matrix_world @ arm.pose.bones[f"mixamorig:{side}ForeArm"].head
            down = math.degrees(math.atan2(head.z - elbow.z, abs(elbow.x - head.x)))
            bone.matrix = arm.matrix_world.inverted() @ Matrix.Translation(head) @ Matrix.Rotation(sign * math.radians(HANGS - down), 4, "Y") @ Matrix.Translation(-head) @ arm.matrix_world @ bone.matrix
            bpy.context.view_layer.update()
    shown = bpy.data.objects.new(f"{piece}_hung", bpy.data.meshes.new_from_object(low.evaluated_get(bpy.context.evaluated_depsgraph_get())))
    sc.collection.objects.link(shown)
    shown.data.transform(low.matrix_world)
    p = np.array([v.co for v in shown.data.vertices])
    if spec["place"] == "shoes":
        flat, at = 1.0, (float((p[:, 0].min() + p[:, 0].max()) / 2), float((p[:, 1].min() + p[:, 1].max()) / 2), float(p[:, 2].min()))
    else:
        flat, at = spec.get("flat", 0.42), (float((p[:, 0].min() + p[:, 0].max()) / 2), float((p[:, 1].min() + p[:, 1].max()) / 2), float(p[:, 2].max()))
    shown.data.transform(Matrix.Diagonal((1, flat, 1, 1)) @ Matrix.Translation(-Vector(at)))
    shown.data.update()
    only(shown)
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/hung/{piece}.glb", **save)

    # Its picture, from a little to one side.
    low.hide_render = True
    p = np.array([v.co for v in shown.data.vertices])
    mid, size = Vector([float(v) for v in (p.min(0) + p.max(0)) / 2]), np.ptp(p, axis=0)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = float(max(size[0] * 1.15, size[2] * 1.12 * 1.5))
    way = Vector((0.32, -1.0, 0.16)).normalized()
    cam.location, cam.rotation_euler = mid + way * 4, way.to_track_quat("Z", "Y").to_euler()
    sc.collection.objects.link(cam)
    sc.camera = cam
    for place, power, wide in (((-1.6, -2.2, 1.8), 95, 1.6), ((2.2, -1.6, 0.6), 40, 2.0), ((0.4, 1.8, 1.8), 50, 1.2)):
        lamp = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "AREA"))
        lamp.data.energy, lamp.data.size = power, wide
        lamp.location = mid + Vector(place)
        lamp.rotation_euler = Vector(place).to_track_quat("Z", "Y").to_euler()
        sc.collection.objects.link(lamp)
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.86, 0.86, 0.84, 1)
    sc.cycles.samples, sc.cycles.use_denoising = 48, True
    sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x, sc.render.resolution_y = 576, 384
    sc.render.filepath = f"{OUT}/cards/{piece}.png"
    bpy.ops.render.render(write_still=True)
    print("GARMENT", piece, "from", spec["from"], len(low.data.polygons), "triangles, hung", [round(float(v), 2) for v in size], flush=True)


for want in WANT or sorted(SPECS):
    for piece, spec in own_specs(want[4:]).items() if want.startswith("own:") else [(want, SPECS[want])]:
        bake(piece, spec)
