"""slim_human.py: Humanoit's whole export (raw/<name>.glb, 0.7M triangles) to a game body, slim/<name>.glb.

One skin mesh (head, hands, what shows; brows, lashes and beard baked in), one cloth mesh, eyes, and
Humanoit's own game hair. Pictures are baked from the whole body onto the small one.
Blender -b --factory-startup --python slim_human.py -- <name> [skin tris] [cloth tris] [hair near|mid]
"""
import bpy, bmesh, sys, os, json, struct, time, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
H = os.environ.get("KERBSIDE_HUMANOIT", "/Volumes/HP P700 1/Kerbside/humanoit-1223")
A = sys.argv[sys.argv.index("--") + 1:]
NAME, SKIN_T, CLOTH_T, HAIR = A[0], int(A[1]) if len(A) > 1 else 4600, int(A[2]) if len(A) > 2 else 4400, A[3] if len(A) > 3 else "near"
t0 = time.time(); say = lambda *a: print("SLIM", f"{time.time()-t0:.0f}s", *a, flush=True)

def lean(src, dst):
    """The export without the 50 face shapes a street does not use (the jaw's is kept)."""
    b = open(src, "rb").read(); n = struct.unpack("<I", b[12:16])[0]; j = json.loads(b[20:20 + n]); rest = b[20 + n:]
    for m in j["meshes"]:
        names = m.get("extras", {}).get("targetNames", [])
        k = names.index("jawOpen") if "jawOpen" in names else None
        for p in m["primitives"]:
            if "targets" in p: p["targets"] = [{"POSITION": p["targets"][k]["POSITION"]}] if k is not None else []
            if not p.get("targets"): p.pop("targets", None)
            for a in list(p["attributes"]):
                if a not in ("POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0") and not a.startswith("COLOR_0"): p["attributes"].pop(a)
        if k is not None: m["extras"]["targetNames"] = ["jawOpen"]; m["weights"] = [0]
        else: m.pop("weights", None)
    for nd in j["nodes"]: nd.pop("weights", None)
    j.pop("animations", None)
    s = json.dumps(j).encode(); s += b" " * (-len(s) % 4)
    open(dst, "wb").write(struct.pack("<4sIIII", b"glTF", 2, 12 + 8 + len(s) + len(rest), len(s), 0x4E4F534A) + s + rest)

bpy.ops.wm.read_factory_settings(use_empty=True)
os.makedirs(H + "/slim", exist_ok=True)
tmp = f"{H}/slim/{NAME}.tmp.glb"; lean(f"{H}/raw/{NAME}.glb", tmp)
bpy.ops.import_scene.gltf(filepath=tmp); os.remove(tmp)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
arm.data.pose_position = "REST"
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.name != "Icosphere"]
hair_at = next((o.matrix_world.copy() for o in meshes if "hair cards" in o.name.lower()), None)
say("read", [(o.name, len(o.data.polygons)) for o in meshes])

def only(*obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]

def copy(o, name):
    c = o.copy(); c.data = o.data.copy(); c.name = name; bpy.context.scene.collection.objects.link(c); return c

def jaw_group(o):
    """How much of the jaw's opening each point takes, as the weight of a bone; its hinge from the same."""
    keys = o.data.shape_keys
    if not keys: return None
    n = len(o.data.vertices); a = np.empty(n * 3); b = np.empty(n * 3)
    keys.key_blocks[0].data.foreach_get("co", a); keys.key_blocks["jawOpen"].data.foreach_get("co", b)
    a, d = a.reshape(-1, 3), (b - a).reshape(-1, 3); m = np.linalg.norm(d, axis=1); top = m.max()
    only(o); o.active_shape_key_index = 0; bpy.ops.object.shape_key_remove(all=True)
    return a, d, m

def drop_hidden(o, cover, dirs=20, far=0.45, both=True, eps=0.0015, spare=0, only_below=None):
    """Faces nobody can see: every way out of them meets the cover."""
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); mw = o.matrix_world
    golden = math.pi * (3 - math.sqrt(5)); out = [Vector((math.cos(golden * i) * math.sqrt(1 - z * z), math.sin(golden * i) * math.sqrt(1 - z * z), z)) for i in range(dirs) for z in [0.12 + 0.86 * (i + 0.5) / dirs]]
    gone = []
    for f in bm.faces:
        c = f.calc_center_median(); hidden = True
        for s in ((1, -1) if both else (1,)):
            nrm = f.normal * s; q = nrm.to_track_quat("Z", "Y"); start = c + nrm * eps
            if sum(cover.ray_cast(start, q @ d, far)[0] is None for d in out) > (spare if only_below is None or c.z < only_below else 0): hidden = False; break
        if hidden: gone.append(f)
    k = len(gone); bmesh.ops.delete(bm, geom=gone, context="FACES"); bm.to_mesh(me); bm.free(); return k

def shrink(o, tris, group=None, factor=0.0):
    now = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if now <= tris: return now
    only(o); m = o.modifiers.new("d", "DECIMATE"); m.ratio = tris / now; m.use_collapse_triangulate = True
    if group: m.vertex_group = group; m.invert_vertex_group = True; m.vertex_group_factor = factor
    o.modifiers.move(len(o.modifiers) - 1, 0); bpy.ops.object.modifier_apply(modifier="d")
    return len(o.data.polygons)

def weld(o, d):
    only(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=d); bpy.ops.object.mode_set(mode="OBJECT")

def tree(obs):
    vs, fs = [], []
    for o in obs:
        k = len(vs); vs += [v.co.copy() for v in o.data.vertices]; fs += [[k + i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(vs, fs)

for o in meshes:                       # one frame for all
    only(o); 
    if o.parent and o.parent.type != "ARMATURE" or o.parent_type == "BONE":
        m = o.matrix_world.copy(); o.parent = None; o.matrix_world = m
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True) if not o.data.shape_keys else None
kind = lambda o: o.name.lower()
body = next(o for o in meshes if kind(o).startswith("fitted body"))
eyes = [o for o in meshes if " eye" in kind(o) and "brow" not in kind(o)]
teeth = next((o for o in meshes if kind(o).startswith("teeth")), None)
fuzz = [o for o in meshes if "brow" in kind(o) or "lash" in kind(o) or "beard" in kind(o) or "mustache" in kind(o) or "facial" in kind(o)]
cards = [o for o in meshes if "hair cards" in kind(o)]
cloth = [o for o in meshes if o not in (body, teeth) and o not in eyes + fuzz + cards]
say("cloth", [o.name for o in cloth], "fuzz", [o.name for o in fuzz], "world", [tuple(round(x, 3) for x in o.matrix_world.translation) for o in (body, *cloth[:1])])

# The jaw: a bone's weight from the opening shape.
hinge = None
for o in [body] + ([teeth] if teeth else []) + fuzz + eyes:
    got = jaw_group(o)
    if got is None: continue
    a, d, m = got
    if o is body:
        full = m.max(); k = m > full * 0.8; y, z = a[k][:, 1], a[k][:, 2]
        # small turn about x at (y0, z0): dy = -t (z - z0), dz = t (y - y0)
        M = np.vstack([np.c_[-z, np.ones(k.sum()), np.zeros(k.sum())], np.c_[y, np.zeros(k.sum()), -np.ones(k.sum())]])
        t, tz, ty = np.linalg.lstsq(M, np.r_[d[k][:, 1], d[k][:, 2]], rcond=None)[0]; hinge = (0.0, ty / t, tz / t); say("jaw hinge (blender)", [round(v, 3) for v in hinge], "turn", round(float(t), 3), "opens cm", round(full * 100, 1))
    if o in (body, teeth):
        r = np.hypot(a[:, 1] - hinge[1], a[:, 2] - hinge[2]) * abs(t); w = np.clip(m / np.maximum(r, 1e-4), 0, 1); w[m < full * 0.02] = 0
        g = o.vertex_groups.new(name="Jaw"); q = np.round(w * 20).astype(int)
        for lv in range(1, 21): g.add([int(i) for i in np.nonzero(q == lv)[0]], lv / 20, "REPLACE")
high_body = [body] + fuzz

# Cloth: the small parts (stitches, eyelets, cords) are drawn into its picture, not kept.
SMALL = ("stitch", "seam", "thread", "hardware", "snap", "cord", "binding", "lace", "button", "zip", "eyelet", "rivet", "studs")
lows = []
for o in cloth:
    c = copy(o, "low_" + o.name); names = [m.name.lower() if m else "" for m in c.data.materials]
    big = [i for i, n in enumerate(names) if not any(s in n for s in SMALL)]
    if big and len(big) < len(names):
        bm = bmesh.new(); bm.from_mesh(c.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index not in big], context="FACES"); bm.to_mesh(c.data); bm.free()
    weld(c, 0.0004); shrink(c, 9000); lows.append(c)
say("cloth first cut", [(c.name, len(c.data.polygons)) for c in lows])
cover = tree(lows)
if lows:
    say("cloth nobody sees", [drop_hidden(c, cover) for c in lows])
area = [sum(p.area for p in c.data.polygons) for c in lows]
shoe = lambda c: c.location is not None and max((v.co.z for v in c.data.vertices), default=1) < 0.55
share = [a * (2.2 if shoe(c) else 1) for a, c in zip(area, lows)]
for c, s in zip(lows, share): shrink(c, max(260, int(CLOTH_T * s / sum(share))))
say("cloth", [(c.name, len(c.data.polygons)) for c in lows])

# Skin: what shows of it, the face kept closest.
skin = copy(body, "low_skin"); weld(skin, 0.0002)
hidden = drop_hidden(skin, cover, dirs=16, both=False, eps=0.0008, spare=2, only_below=arm.data.bones["mixamorig:Neck"].head_local.z - 0.04) if lows else 0
P = np.array([v.co for v in skin.data.vertices]); headz = arm.data.bones["mixamorig:Head"].head_local.z
def region(o, pick, tris):
    """Only the faces picked are thinned; where they meet the rest is kept."""
    ids = [p.index for p in o.data.polygons if pick(p.center, p.normal)]
    if len(ids) <= tris: return len(ids)
    only(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="DESELECT"); bpy.ops.object.mode_set(mode="OBJECT")
    for i in ids: o.data.polygons[i].select = True
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_mode(type="FACE"); bpy.ops.mesh.decimate(ratio=tris / len(ids)); bpy.ops.object.mode_set(mode="OBJECT")
    return len([1 for p in o.data.polygons if pick(p.center, p.normal)])
only(skin); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode="OBJECT")
# (Inside the mouth and nose: what a line out of the face meets the face again.)
mouth = Vector((0, float(P[(P[:, 2] > headz - 0.02) & (P[:, 2] < headz + 0.03) & (np.abs(P[:, 0]) < 0.01)][:, 1].min()), headz))
isface = lambda c, n: c.z > headz - 0.035 and c.y < 0.0 and abs(c.x) < 0.075
ishead = lambda c, n: c.z > headz - 0.12 and abs(c.x) < 0.14 and not isface(c, n)
others = lambda c, n: not isface(c, n) and not ishead(c, n)
say("skin shown", len(skin.data.polygons)); told = [region(skin, isface, int(SKIN_T * 0.5)), region(skin, ishead, int(SKIN_T * 0.2)), region(skin, others, int(SKIN_T * 0.3))]
now = len(skin.data.polygons); say("skin", now, "face, head, others", told, "hidden", hidden)
if teeth:
    tl = copy(teeth, "low_teeth"); only(tl); r = tl.modifiers.new("r", "REMESH"); r.mode = "VOXEL"; r.voxel_size = 0.0011; tl.modifiers.move(len(tl.modifiers) - 1, 0); bpy.ops.object.modifier_apply(modifier="r")
    dt = tl.modifiers.new("dt", "DATA_TRANSFER"); dt.object = teeth; dt.use_vert_data = True; dt.data_types_verts = {"VGROUP_WEIGHTS"}; dt.vert_mapping = "NEAREST"; bpy.ops.object.datalayout_transfer(modifier="dt"); bpy.ops.object.modifier_apply(modifier="dt"); shrink(tl, 420); say("teeth", len(tl.data.polygons), len(tl.vertex_groups))

# UVs: the head round a cylinder, front widest; the rest of the skin in the strip below it; teeth in a corner.
def fresh_uv(o):
    while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
    return o.data.uv_layers.new(name="UVMap")
def smart(o, box, angle=1.15, margin=0.006, faces=None):
    only(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="DESELECT"); bpy.ops.object.mode_set(mode="OBJECT")
    ids = faces if faces is not None else range(len(o.data.polygons))
    if not len(ids): return
    for p in ids: o.data.polygons[p].select = True
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.uv.smart_project(angle_limit=angle, island_margin=margin, area_weight=0.0); bpy.ops.object.mode_set(mode="OBJECT")
    uv = o.data.uv_layers.active.data; x0, y0, x1, y1 = box
    ls = [l for p in ids for l in o.data.polygons[p].loop_indices]; m = max(max(uv[l].uv) for l in ls) or 1
    for l in ls: u, v = uv[l].uv; uv[l].uv = (x0 + u / m * (x1 - x0), y0 + v / m * (y1 - y0))
uv = fresh_uv(skin); me = skin.data
chin = headz - 0.03; cx, cy = 0.0, float(np.median(P[P[:, 2] > headz + 0.05][:, 1])); hi = P[:, 2].max()
head_faces, rest_faces = [], []
for p in me.polygons:
    c = p.center; (head_faces if c.z > headz - 0.11 and abs(c.x) < 0.13 else rest_faces).append(p.index)
lo = min(me.vertices[v].co.z for f in head_faces for v in me.polygons[f].vertices)
bend = lambda a: math.copysign(abs(a / math.pi) ** 0.72, a) * 0.5 + 0.5     # the face gets most of the width
inner = []
for f in head_faces:
    p = me.polygons[f]; c = p.center; out = Vector((c.x - cx, c.y - cy, 0))
    if p.normal.dot(Vector((c.x - cx, c.y - cy, (c.z - (headz + 0.07)) * 0.6))) < -0.004 and c.z < headz + 0.09: inner.append(f); continue
    base = math.atan2(c.x - cx, -(c.y - cy))
    for l in p.loop_indices:
        q = me.vertices[me.loops[l].vertex_index].co; a = math.atan2(q.x - cx, -(q.y - cy))
        if a - base > math.pi: a -= 2 * math.pi
        if base - a > math.pi: a += 2 * math.pi
        k = (q.z - lo) / (hi - lo); r = math.hypot(q.x - cx, q.y - cy)
        crown = max(0, k - 0.86) / 0.14
        uv.data[l].uv = (min(0.998, max(0.002, 0.004 + 0.992 * bend(max(-math.pi, min(math.pi, a))))), 0.27 + 0.725 * k)
smart(skin, (0.004, 0.004, 0.86, 0.255), faces=rest_faces + inner)
if teeth: fresh_uv(tl); smart(tl, (0.87, 0.004, 0.996, 0.12))
for c in lows: fresh_uv(c)
if lows:
    only(*lows); bpy.ops.object.join(); wear = lows[0]; wear.name = "low_cloth"; smart(wear, (0.003, 0.003, 0.997, 0.997), margin=0.004)

# Bake.
sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = 1; sc.cycles.use_denoising = False
try:
    pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices(); [setattr(d, "use", True) for d in pr.devices]; sc.cycles.device = "GPU"
except Exception as e: say("no gpu", e)
def picture(name, n, colour):
    i = bpy.data.images.new(name, n, n, alpha=False, float_buffer=False); i.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    i.generated_color = (0.5, 0.35, 0.28, 1) if colour else (0.5, 0.5, 1, 1); return i
def surface(o, name, *imgs):
    m = bpy.data.materials.new(name); m.use_nodes = True; o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons: p.material_index = 0; p.use_smooth = True
    nt = m.node_tree; bs = nt.nodes["Principled BSDF"]; nodes = []
    for i in imgs: x = nt.nodes.new("ShaderNodeTexImage"); x.image = i; nodes.append(x)
    return m, nt, bs, nodes
def bake_(low, highs, colour, normal, ray, extrude, clear):
    for img, what in ((colour, "DIFFUSE"), (normal, "NORMAL")):
        m = low.data.materials[0]; nt = m.node_tree
        for x in nt.nodes: x.select = False
        node = next(x for x in nt.nodes if x.type == "TEX_IMAGE" and x.image == img); node.select = True; nt.nodes.active = node
        only(low); [h.select_set(True) for h in highs]; bpy.context.view_layer.objects.active = low
        b = sc.render.bake; b.use_selected_to_active = True; b.cage_extrusion = extrude; b.max_ray_distance = ray; b.margin = 8; b.use_clear = clear
        if what == "DIFFUSE": b.use_pass_direct = b.use_pass_indirect = False; b.use_pass_color = True
        bpy.ops.object.bake(type=what)
for o in meshes:                       # (metal hides a colour from the bake; see-through strands bake solid)
    for m in o.data.materials:
        if m and m.use_nodes:
            for x in m.node_tree.nodes:
                if x.type == "BSDF_PRINCIPLED":
                    for l in list(x.inputs["Metallic"].links): m.node_tree.links.remove(l)
                    x.inputs["Metallic"].default_value = 0
                    if o in fuzz:
                        for l in list(x.inputs["Alpha"].links): m.node_tree.links.remove(l)
                        x.inputs["Alpha"].default_value = 1
def bake(low, highs, *a): bake_(low, highs, *a); say("baked", low.name)
sc_col, sc_nrm = picture("skin_c", 2048, True), picture("skin_n", 1024, False)
surface(skin, "skin", sc_col, sc_nrm); bake(skin, high_body, sc_col, sc_nrm, 0.02, 0.006, True)
if cards:                              # the hair's own colour on the scalp and at the hairline under it, so no gap shows skin
    root = bpy.data.images.new("root", 1024, 1024, alpha=True); root.generated_color = (0, 0, 0, 0); root.alpha_mode = "CHANNEL_PACKED"
    m = skin.data.materials[0]; x = m.node_tree.nodes.new("ShaderNodeTexImage"); x.image = root
    for mm in cards[0].data.materials:
        for y in mm.node_tree.nodes:
            if y.type == "BSDF_PRINCIPLED":
                for l in list(y.inputs["Alpha"].links): mm.node_tree.links.remove(l)
                y.inputs["Alpha"].default_value = 1
    b = sc.render.bake; b.margin = 0
    for q in m.node_tree.nodes: q.select = False
    x.select = True; m.node_tree.nodes.active = x; only(skin); cards[0].select_set(True); bpy.context.view_layer.objects.active = skin
    b.use_selected_to_active = True; b.cage_extrusion = 0.022; b.max_ray_distance = 0.024; b.use_clear = True; b.use_pass_direct = b.use_pass_indirect = False; b.use_pass_color = True; bpy.ops.object.bake(type="DIFFUSE")
    r = np.array(root.pixels[:], np.float32).reshape(1024, 1024, 4); hit = (r[:, :, 3] > 0.5) | (r[:, :, :3].sum(2) > 0.004)
    def soft(v, n):
        for _ in range(n): v = (v + np.roll(v, 1, 0) + np.roll(v, -1, 0) + np.roll(v, 1, 1) + np.roll(v, -1, 1)) / 5
        return v
    k = soft(hit.astype(np.float32), 5); tone = np.stack([soft(np.where(hit, r[:, :, c], 0), 5) for c in range(3)], 2) / np.maximum(k, 1e-3)[:, :, None]
    k = np.clip(k * 1.5 - 0.35, 0, 0.94).repeat(2, 0).repeat(2, 1)[:, :, None]; tone = tone.repeat(2, 0).repeat(2, 1) * 0.75
    q = np.array(sc_col.pixels[:], np.float32).reshape(2048, 2048, 4); q[:, :, :3] = q[:, :, :3] * (1 - k) + tone * k; sc_col.pixels = q.ravel(); m.node_tree.nodes.remove(x); say("scalp painted", round(float(hit.mean()), 3))
if teeth: surface(tl, "skin2", sc_col, sc_nrm); bake(tl, [teeth], sc_col, sc_nrm, 0.01, 0.004, False)
if lows:
    cc, cn = picture("cloth_c", 2048, True), picture("cloth_n", 1024, False); surface(wear, "cloth", cc, cn); sc.cycles.samples = 6; bake(wear, cloth, cc, cn, 0.03, 0.012, True)
say("baked")
def half(i, n):
    i.scale(n, n); i.filepath_raw = f"{H}/slim/{NAME}.{i.name}.png"; i.file_format = "PNG"; i.save()
half(sc_col, 1024); half(sc_nrm, 512)
if lows: half(cc, 1024); half(cn, 512)

# Eyes: the front of each ball, one picture for the pair.
only(*eyes); bpy.ops.object.join(); ball = eyes[0]; ball.name = "low_eyes"; weld(ball, 0.00002); shrink(ball, 420)
img = next(x.image for m in ball.data.materials for x in m.node_tree.nodes if x.type == "TEX_IMAGE" and x.image and x.image.colorspace_settings.name == "sRGB")
img = img.copy(); img.name = "eyes_c"; half(img, 256)

def dress(o, name, colour, normal=None, rough=0.6):
    m, nt, bs, nodes = surface(o, name, colour, *([normal] if normal else [])); nt.links.new(nodes[0].outputs["Color"], bs.inputs["Base Color"]); bs.inputs["Roughness"].default_value = rough
    if normal: x = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(nodes[1].outputs["Color"], x.inputs["Color"]); nt.links.new(x.outputs["Normal"], bs.inputs["Normal"])
if teeth: only(skin, tl); bpy.ops.object.join()
dress(skin, "human_skin", sc_col, sc_nrm, 0.5); dress(ball, "human_eyes", img, None, 0.1); out = [skin, ball]
if lows: dress(wear, "human_cloth", cc, cn, 0.85); out.append(wear)

# Hair: Humanoit's own game cut (a soft volume under a few hundred strips), fast on the head.
if os.path.exists(f"{H}/raw/{NAME}-hair-{HAIR}.glb"):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f"{H}/raw/{NAME}-hair-{HAIR}.glb"); new = [o for o in bpy.data.objects if o not in before]
    hs = [o for o in new if o.type == "MESH" and "Icosphere" not in o.name]
    for o in hs:
        m = o.matrix_world.copy(); o.modifiers.clear(); o.parent = None; o.matrix_world = m; o.vertex_groups.clear(); only(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o not in hs: bpy.data.objects.remove(o)
    only(*hs); 
    if len(hs) > 1: bpy.ops.object.join()
    h = hs[0]; h.name = "low_hair"
    # (Its own place is the scalp's; the whole export's cards say where that is.)
    hb = np.array([v.co for v in h.data.vertices]); cb = np.array([v.co for v in cards[0].data.vertices]) if cards else hb
    move = (np.percentile(cb, 97, axis=0) + np.percentile(cb, 3, axis=0) - np.percentile(hb, 97, axis=0) - np.percentile(hb, 3, axis=0)) / 2
    guess = Vector((0, -0.01, 1.61)); say("hair box moves", [round(float(x), 3) for x in move], "hair node", [round(x, 3) for x in hair_at.translation] if hair_at else None, "size", (hb.max(0) - hb.min(0)).round(3), (cb.max(0) - cb.min(0)).round(3))
    for v in h.data.vertices: v.co += Vector([float(x) for x in move])
    # Its strands: half the size, cut out rather than see-through, and no pale fringe round each.
    picture_ = next(x.image for m in h.data.materials for x in m.node_tree.nodes if x.type == "TEX_IMAGE" and x.image and "coverage" in x.image.name.lower())
    solid = next((x.image for m in h.data.materials for x in m.node_tree.nodes if x.type == "TEX_IMAGE" and x.image and "streak" in x.image.name.lower()), None)
    n = picture_.size[0]; a = np.array(picture_.pixels[:], np.float32).reshape(n, n, 4); k = a[:, :, 3:]; mean = (a[:, :, :3] * k).sum((0, 1)) / max(k.sum(), 1e-6)
    a[:, :, :3] = a[:, :, :3] * np.clip(k * 3, 0, 1) + mean * (1 - np.clip(k * 3, 0, 1)); a[:, :, 3] = np.clip(k[:, :, 0] * 1.35, 0, 1)
    # Both layers in one picture (the volume's streaks in the left half, the strips' in the right): one piece to draw.
    size = 512; both_ = np.zeros((size, size * 2, 4), np.float32)
    def fit(im, m):
        c = im.reshape(m, m, 4); step = m // size
        return c.reshape(size, step, size, step, 4).mean((1, 3)) if step > 1 else c.repeat(size // m, 0).repeat(size // m, 1)
    if solid: q = np.array(solid.pixels[:], np.float32); m2 = solid.size[0]; q = fit(q, m2); q[:, :, 3] = 1; both_[:, :size] = q
    both_[:, size:] = fit(a, n); hair_c = bpy.data.images.new("hair_c", size * 2, size, alpha=True); hair_c.alpha_mode = "CHANNEL_PACKED"; hair_c.pixels = both_.ravel(); hair_c.filepath_raw = f"{H}/slim/{NAME}.hair_c.png"; hair_c.file_format = "PNG"; hair_c.save()
    strips = [any(x.type == "TEX_IMAGE" and x.image == picture_ for x in m.node_tree.nodes) for m in h.data.materials]
    huv = h.data.uv_layers.active.data
    for p in h.data.polygons:
        for l in p.loop_indices: u, v = huv[l].uv; huv[l].uv = (min(1, max(0, u)) * 0.5 + (0.5 if strips[p.material_index] else 0), v)
    m, nt, bs, nodes = surface(h, "human_hair", hair_c); bs.inputs["Roughness"].default_value = 0.5; m.use_backface_culling = False
    at = nt.nodes.new("ShaderNodeVertexColor"); at.layer_name = h.data.color_attributes[0].name; mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 1
    nt.links.new(nodes[0].outputs["Color"], mix.inputs[6]); nt.links.new(at.outputs["Color"], mix.inputs[7]); nt.links.new(mix.outputs[2], bs.inputs["Base Color"])
    cutoff = nt.nodes.new("ShaderNodeMath"); cutoff.operation = "GREATER_THAN"; cutoff.inputs[1].default_value = 0.35; nt.links.new(nodes[0].outputs["Alpha"], cutoff.inputs[0]); nt.links.new(cutoff.outputs[0], bs.inputs["Alpha"])
    g = h.vertex_groups.new(name="mixamorig:Head"); g.add(range(len(h.data.vertices)), 1.0, "REPLACE"); md = h.modifiers.new("a", "ARMATURE"); md.object = arm; h.parent = arm; out.append(h)
    say("hair", len(h.data.polygons))

for o in out:
    if o.type == "MESH" and not any(m.type == "ARMATURE" for m in o.modifiers): md = o.modifiers.new("a", "ARMATURE"); md.object = arm
    only(o); bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4) if o.vertex_groups else None; bpy.ops.object.vertex_group_normalize_all(lock_active=False)
only(arm); bpy.ops.object.mode_set(mode="EDIT"); hd = arm.data.edit_bones["mixamorig:Head"]; j = arm.data.edit_bones.new("Jaw"); j.head = Vector(hinge); j.tail = Vector(hinge) + Vector((0, -0.05, 0)); j.parent = hd; bpy.ops.object.mode_set(mode="OBJECT")
only(arm, *out)
bpy.ops.export_scene.gltf(filepath=f"{H}/slim/{NAME}.glb", export_format="GLB", use_selection=True, export_animations=False, export_yup=True, export_image_format="AUTO", export_tangents=False, export_vertex_color="ACTIVE", export_all_influences=False, export_morph=False)
say("saved", round(os.path.getsize(f"{H}/slim/{NAME}.glb") / 1048576, 2), "MB", sum(len(o.data.polygons) for o in out), "tris", "pieces", [(o.name, len(o.data.polygons)) for o in out])
