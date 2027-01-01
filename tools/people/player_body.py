"""player_body.py: the player's own body from Humanoit's whole one (raw/<sex>.glb), for player_glb.py.

Blender -b --factory-startup --python player_body.py -- <female|male>

The face's points stay where Humanoit has them, every one; the back of the head, the hands and the rest are thinned. Laid out
as slim_human.py lays a head out (round a cylinder, so skin_life.py's folds and blood know their places), and baked at 4096.
Writes low/<sex>.glb, low/<sex>.face.json and low/<sex>.{skin_c,skin_n,skin_ao,eyes_c,teeth_c}.png.
"""
import json
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Vector

P = os.environ.get("KERBSIDE_PLAYER", "/Volumes/HP P700 1/Kerbside/playtest-0101/person")
SEX = sys.argv[sys.argv.index("--") + 1]
OUT, SIZE = f"{P}/low/{SEX}", int(os.environ.get("KERBSIDE_SKIN", 4096))
#: Triangles: the back of the head, each hand's share of both, the rest, teeth and tongue.
HEAD, HANDS, REST, TEETH = 5500, 11000, 12500, 3000
t0 = time.time()
say = lambda *a: print("BODY", f"{time.time() - t0:.0f}s", *a, flush=True)  # noqa: E731
os.makedirs(f"{P}/low", exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f"{P}/raw/{SEX}.glb")
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
arm.data.pose_position = "REST"
part = {o.name.split(".")[0]: o for o in bpy.data.objects if o.type == "MESH"}
body, eyes, teeth = part["Fitted body"], [part["Left eye"], part["Right eye"]], part["Teeth"]


def only(*obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


for o in (body, teeth, *eyes):
    only(o)
    if o.parent_type == "BONE":
        m = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = m
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
headz = arm.data.bones["mixamorig:Head"].head_local.z
wrist = {s: arm.data.bones[f"mixamorig:{s}Hand"].head_local.copy() for s in ("Left", "Right")}

skin = body.copy()
skin.data = body.data.copy()
skin.name = "low_skin"
bpy.context.scene.collection.objects.link(skin)
only(skin)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=0.000002)
bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.object.mode_set(mode="OBJECT")
P_ = np.array([v.co for v in skin.data.vertices])
isface = lambda c, n: c.z > headz - 0.045 and c.y < 0.01 and abs(c.x) < 0.085  # noqa: E731
isear = lambda c, n: abs(c.x) > 0.055 and headz + 0.01 < c.z < headz + 0.13 and -0.01 < c.y < 0.06  # noqa: E731
ishead = lambda c, n: c.z > headz - 0.12 and abs(c.x) < 0.14 and not isface(c, n) and not isear(c, n)  # noqa: E731
hand = lambda c, n: any((c - w).dot(Vector((w.x, 0, -abs(w.x) * 0.7)).normalized()) > -0.02 and abs(c.x) > abs(w.x) - 0.05 and c.x * w.x > 0 for w in wrist.values())  # noqa: E731
rest = lambda c, n: not (isface(c, n) or isear(c, n) or ishead(c, n) or hand(c, n))  # noqa: E731


def region(o, pick, tris):
    """Only the faces picked are thinned; where they meet the rest is kept."""
    ids = [p.index for p in o.data.polygons if pick(p.center, p.normal)]
    if len(ids) <= tris:
        return len(ids)
    only(o)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    for i in ids:
        o.data.polygons[i].select = True
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.mesh.decimate(ratio=tris / len(ids))
    bpy.ops.object.mode_set(mode="OBJECT")
    return len([1 for p in o.data.polygons if pick(p.center, p.normal)])


def count(pick):
    return len([1 for p in skin.data.polygons if pick(p.center, p.normal)])


say("whole", len(skin.data.polygons), "face", count(isface), "ears", count(isear), "head", count(ishead), "hands", count(hand), "rest", count(rest))
told = [region(skin, ishead, HEAD), region(skin, hand, HANDS), region(skin, rest, REST)]
say("kept", len(skin.data.polygons), told)

# The mouth's inside is kept coarser, and teeth are made one skin of their own.
tl = teeth.copy()
tl.data = teeth.data.copy()
tl.name = "low_teeth"
bpy.context.scene.collection.objects.link(tl)
only(tl)
r = tl.modifiers.new("r", "REMESH")
r.mode, r.voxel_size = "VOXEL", 0.0006
tl.modifiers.move(len(tl.modifiers) - 1, 0)
bpy.ops.object.modifier_apply(modifier="r")
dt = tl.modifiers.new("dt", "DATA_TRANSFER")
dt.object, dt.use_vert_data, dt.data_types_verts, dt.vert_mapping = teeth, True, {"VGROUP_WEIGHTS"}, "NEAREST"
bpy.ops.object.datalayout_transfer(modifier="dt")
bpy.ops.object.modifier_apply(modifier="dt")
m = tl.modifiers.new("d", "DECIMATE")
m.ratio = TEETH / max(1, sum(len(p.vertices) - 2 for p in tl.data.polygons))
tl.modifiers.move(len(tl.modifiers) - 1, 0)
bpy.ops.object.modifier_apply(modifier="d")
say("teeth", len(tl.data.polygons))


# UVs: slim_human.py's layout.
def fresh_uv(o):
    while o.data.uv_layers:
        o.data.uv_layers.remove(o.data.uv_layers[0])
    return o.data.uv_layers.new(name="UVMap")


def smart(o, box, angle=1.15, margin=0.003, faces=None):
    only(o)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    ids = faces if faces is not None else range(len(o.data.polygons))
    for p in ids:
        o.data.polygons[p].select = True
        for q in o.data.polygons[p].loop_indices:
            o.data.uv_layers.active.data[q].uv = (0.5, 0.5)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.smart_project(angle_limit=angle, island_margin=margin, area_weight=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = o.data.uv_layers.active.data
    x0, y0, x1, y1 = box
    # (A face of no size comes back as the whole picture: it goes to a point.)
    size = lambda p: abs((uv[p.loop_indices[1]].uv - uv[p.loop_indices[0]].uv).cross(uv[p.loop_indices[2]].uv - uv[p.loop_indices[0]].uv)) / max(p.area, 1e-12)  # noqa: E731
    sizes = {p: size(o.data.polygons[p]) for p in ids}
    usual = float(np.median(list(sizes.values())))
    for p in ids:
        if sizes[p] > usual * 20:
            for q in o.data.polygons[p].loop_indices:
                uv[q].uv = uv[o.data.polygons[p].loop_indices[0]].uv if max(uv[o.data.polygons[p].loop_indices[0]].uv) < 0.99 else (0.0, 0.0)
    ls = [q for p in ids for q in o.data.polygons[p].loop_indices]
    at = np.array([uv[q].uv for q in ls if max(uv[q].uv) > 0])
    (lu, lv), (mu, mv) = at.min(0), at.max(0)
    for q in ls:
        u, v = uv[q].uv
        uv[q].uv = (x0 + max(0, u - lu) / (mu - lu) * (x1 - x0), y0 + max(0, v - lv) / (mv - lv) * (y1 - y0))


uv = fresh_uv(skin)
me = skin.data
cx, cy = 0.0, float(np.median(P_[P_[:, 2] > headz + 0.05][:, 1]))
head_faces, rest_faces = [], []
for p in me.polygons:
    c = p.center
    (head_faces if c.z > headz - 0.11 and abs(c.x) < 0.13 else rest_faces).append(p.index)
lo, hi = min(me.vertices[v].co.z for f in head_faces for v in me.polygons[f].vertices), float(P_[:, 2].max())
BE, BP = 0.12, 0.62
bow = lambda t: ((t + BE) ** BP - BE ** BP) / ((1 + BE) ** BP - BE ** BP)  # noqa: E731
bend = lambda a: math.copysign(bow(abs(a / math.pi)), a) * 0.5 + 0.5  # noqa: E731
inner = []
for f in head_faces:
    p = me.polygons[f]
    c = p.center
    if p.normal.dot(Vector((c.x - cx, c.y - cy, (c.z - (headz + 0.07)) * 0.6))) < -0.004 and c.z < headz + 0.09:
        inner.append(f)
        continue
    base = math.atan2(c.x - cx, -(c.y - cy))
    for q in p.loop_indices:
        v = me.vertices[me.loops[q].vertex_index].co
        a = math.atan2(v.x - cx, -(v.y - cy))
        a += 2 * math.pi * (round((base - a) / (2 * math.pi)))
        uv.data[q].uv = (min(0.998, max(0.002, 0.004 + 0.992 * bend(max(-math.pi, min(math.pi, a))))), 0.27 + 0.725 * (v.z - lo) / (hi - lo))
gone, laid, big = set(inner), [], {}
for f in head_faces:
    if f in gone:
        continue
    p = me.polygons[f]
    q = [uv.data[k].uv for k in p.loop_indices]
    big[f] = ((q[1].x - q[0].x) * (q[2].y - q[0].y) - (q[1].y - q[0].y) * (q[2].x - q[0].x)) / 2 / max(p.area, 1e-10) * (abs(math.atan2(p.center.x - cx, -(p.center.y - cy))) / math.pi + BE) ** (1 - BP)
usual = float(np.median(list(big.values())))
folded = [f for f, a in big.items() if (a < usual * 0.06 or a > usual * 7) and me.polygons[f].center.z < headz + 0.11]
inner = set(inner) | set(folded)


def doubled(faces, size=2048):
    """Faces that lie under another in the layout (a nostril's wing, a lip's inside): of two, the one that looks less outward."""
    owner, face_out = np.full((size, size), -1, np.int64), np.full(len(me.polygons), -9.0)
    under = set()
    shape = {}
    for f in faces:
        p = me.polygons[f]
        t = np.array([uv.data[k].uv for k in p.loop_indices]) * size
        out = Vector((p.center.x - cx, p.center.y - cy, 0)).normalized()
        face_out[f] = p.normal.dot(out)
        mid = t.mean(0)
        t = mid + (t - mid) * 0.9
        shape[f] = t
    for f in sorted(faces, key=lambda f: -face_out[f]):
        t = shape[f]
        x0, y0 = np.floor(t.min(0)).astype(int)
        x1, y1 = np.ceil(t.max(0)).astype(int) + 1
        x, y = np.meshgrid(np.arange(max(0, x0), min(size, x1)) + 0.5, np.arange(max(0, y0), min(size, y1)) + 0.5)
        if not x.size:
            continue
        d = (t[1, 1] - t[2, 1]) * (t[0, 0] - t[2, 0]) + (t[2, 0] - t[1, 0]) * (t[0, 1] - t[2, 1])
        if abs(d) < 1e-9:
            continue
        a = ((t[1, 1] - t[2, 1]) * (x - t[2, 0]) + (t[2, 0] - t[1, 0]) * (y - t[2, 1])) / d
        b = ((t[2, 1] - t[0, 1]) * (x - t[2, 0]) + (t[0, 0] - t[2, 0]) * (y - t[2, 1])) / d
        hit = (a >= 0) & (b >= 0) & (a + b <= 1)
        cells = owner[y[hit].astype(int), x[hit].astype(int)]
        if (cells >= 0).any():
            under.add(f)
        else:
            owner[y[hit].astype(int), x[hit].astype(int)] = f
    return under


twice = doubled([f for f in head_faces if f not in inner])
inner |= twice
say("laid over others", len(twice))
say("head laid out", len(head_faces) - len(inner), "folds", len(inner))
smart(skin, (0.004, 0.004, 0.996, 0.262), faces=sorted(inner))
smart(skin, (0.002, 0.002, 0.998, 0.998), margin=0.002, faces=rest_faces)
fresh_uv(tl)
smart(tl, (0.004, 0.004, 0.996, 0.996))
ball = eyes[0]

# Baked from the whole body.
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.samples, sc.cycles.use_denoising = 1, False
try:
    pr = bpy.context.preferences.addons["cycles"].preferences
    pr.compute_device_type = "METAL"
    pr.get_devices()
    for d in pr.devices:
        d.use = True
    sc.cycles.device = "GPU"
except Exception as e:  # noqa: BLE001
    say("no gpu", e)
for o in (body, teeth):
    for mm in o.data.materials:
        for x in mm.node_tree.nodes:
            if x.type == "BSDF_PRINCIPLED":
                for q in list(x.inputs["Metallic"].links):
                    mm.node_tree.links.remove(q)
                x.inputs["Metallic"].default_value = 0


def picture(name, n, colour):
    i = bpy.data.images.new(name, n, n, alpha=False)
    i.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    i.generated_color = (0.5, 0.35, 0.28, 1) if colour else (0.5, 0.5, 1, 1)
    return i


def surface(o, name, *imgs):
    mm = bpy.data.materials.new(name)
    mm.use_nodes = True
    o.data.materials.clear()
    o.data.materials.append(mm)
    for p in o.data.polygons:
        p.material_index, p.use_smooth = 0, True
    for i in imgs:
        mm.node_tree.nodes.new("ShaderNodeTexImage").image = i
    return mm


def bake(low, highs, img, what, ray=0.004, extrude=0.0015, clear=True):
    nt = low.data.materials[0].node_tree
    for x in nt.nodes:
        x.select = False
    node = next(x for x in nt.nodes if x.type == "TEX_IMAGE" and x.image == img)
    node.select = True
    nt.nodes.active = node
    only(low)
    for h in highs:
        h.select_set(True)
    bpy.context.view_layer.objects.active = low
    b = sc.render.bake
    b.use_selected_to_active, b.cage_extrusion, b.max_ray_distance, b.margin, b.use_clear = bool(highs), extrude, ray, 16, clear
    if what == "DIFFUSE":
        b.use_pass_direct = b.use_pass_indirect = False
        b.use_pass_color = True
    bpy.ops.object.bake(type=what)
    img.filepath_raw, img.file_format = f"{OUT}.{img.name}.png", "PNG"
    img.save()
    say("baked", img.name)


# (The head has a picture of its own, and what is below it another.)
below = skin.copy()
below.data = skin.data.copy()
below.name = "low_body"
sc.collection.objects.link(below)
for o, gone in ((skin, set(rest_faces)), (below, set(head_faces))):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in gone], context="FACES")
    bm.to_mesh(o.data)
    bm.free()
shades = []
for o, name, size in ((skin, "skin", SIZE), (below, "body", SIZE // 2)):
    c, n, ao = picture(f"{name}_c", size, True), picture(f"{name}_n", SIZE // 2, False), picture(f"{name}_ao", 1024, False)
    surface(o, f"human_{name}", c, n, ao)
    bake(o, [body], c, "DIFFUSE")
    bake(o, [body], n, "NORMAL")
    # (Once more from right at the surface: where two lips touch, the other lip was what was found.)
    bake(o, [body], c, "DIFFUSE", 0.0006, 0.0002, False)
    bake(o, [body], n, "NORMAL", 0.0006, 0.0002, False)
    shades.append((o, ao))
tc = picture("teeth_c", 512, True)
surface(tl, "human_teeth", tc)
bake(tl, [teeth], tc, "DIFFUSE", 0.01, 0.004)
sc.world = sc.world or bpy.data.worlds.new("w")
sc.world.light_settings.distance, sc.cycles.samples = 0.16, 24
for o in bpy.data.objects:
    o.hide_render = o not in (skin, below)
for o, ao in shades:
    bake(o, [], ao, "AO")
img = next(x.image for mm in ball.data.materials for x in mm.node_tree.nodes if x.type == "TEX_IMAGE" and x.image and x.image.colorspace_settings.name == "sRGB")
img.filepath_raw, img.file_format = f"{OUT}.eyes_c.png", "PNG"
img.save()
only(*eyes)
bpy.ops.object.join()
for o, name in ((ball, "human_eyes"),):
    surface(o, name)
ball.name = "low_eyes"
ec = np.array([v.co for v in ball.data.vertices])
json.dump({"headz": headz, "lo": float(lo), "hi": hi, "be": BE, "bp": BP, "eye": [float(abs(ec[:, 0]).mean()), float(ec[:, 1].min()), float(ec[:, 2].mean())]}, open(f"{OUT}.face.json", "w"))
for o in (skin, below, tl, ball):
    if not any(q.type == "ARMATURE" for q in o.modifiers):
        q = o.modifiers.new("a", "ARMATURE")
        q.object = arm
    only(o)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
only(arm, skin, below, tl, ball)
bpy.ops.export_scene.gltf(filepath=f"{OUT}.glb", export_format="GLB", use_selection=True, export_animations=False, export_yup=True, export_image_format="NONE", export_tangents=False, export_morph=False)
say("saved", [(o.name, len(o.data.polygons)) for o in (skin, below, tl, ball)])
