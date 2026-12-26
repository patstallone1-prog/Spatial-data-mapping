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

def drop_hidden(o, cover, dirs=20, far=0.45, both=True, eps=0.0015, spare=0, only_below=None, border=None):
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
    if both:                           # (cloth: a lone face among others of the other kind goes with them, and scraps go)
        out_ = set(gone)
        for _ in range(3):
            flip = [f for f in bm.faces if (n := [g for e in f.edges for g in e.link_faces if g is not f]) and sum((g in out_) != (f in out_) for g in n) * 2 > len(n)]
            for f in flip: out_.symmetric_difference_update((f,))
        seen = set()
        for f in bm.faces:
            if f in out_ or f in seen: continue
            stack, part = [f], []; seen.add(f)
            while stack:
                q = stack.pop(); part.append(q)
                for e in q.edges:
                    for g in e.link_faces:
                        if g not in out_ and g not in seen: seen.add(g); stack.append(g)
            if sum(q.calc_area() for q in part) < 0.00025: out_.update(part)
        seen = set()                   # (and a small hidden patch inside a garment is no reason for a hole in it: hoodies had them)
        for f in list(out_):
            if f in seen: continue
            stack, part = [f], []; seen.add(f)
            while stack:
                q = stack.pop(); part.append(q)
                for e in q.edges:
                    for g in e.link_faces:
                        if g in out_ and g not in seen: seen.add(g); stack.append(g)
            if sum(q.calc_area() for q in part) < 0.004: out_.difference_update(part)
        gone = list(out_)
    if border:                         # a margin of what shows runs on under the cloth, a little drawn in, so a collar's edge has skin behind it
        out_ = set(gone); near = {v for f in bm.faces if f not in out_ for v in f.verts}
        for _ in range(border):
            more = [f for f in out_ if any(v in near for v in f.verts)]
            for f in more: out_.discard(f)
            fresh = {v for f in more for v in f.verts} - near
            for v in fresh: v.co -= v.normal * 0.004
            near |= fresh
        gone = list(out_)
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
    weld(c, 0.0004); shrink(c, 26000); lows.append(c)
say("cloth first cut", [(c.name, len(c.data.polygons)) for c in lows])
def close_seams(o, d):
    """A garment's pieces, whose stitched-over joins are gone, meet again."""
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if v.is_boundary], dist=d); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=0.0005); bm.to_mesh(o.data); bm.free()
cover = tree(lows)
if lows:
    say("cloth nobody sees", [drop_hidden(c, cover, dirs=11, eps=0.0004) for c in lows])
area = [sum(p.area for p in c.data.polygons) for c in lows]
shoe = lambda c: c.location is not None and max((v.co.z for v in c.data.vertices), default=1) < 0.55
share = [a * (3.0 if shoe(c) else 1) for a, c in zip(area, lows)]
def tuck(o, over, by, reach=0.03):
    """What lies just under another layer is drawn in, so the two do not trade places once they are coarse."""
    n = 0
    for v in o.data.vertices:
        if over.ray_cast(v.co + v.normal * 0.0005, v.normal, reach)[0] is not None: v.co -= v.normal * by; n += 1
    return n
COATS = ("jacket", "flannel"); coats = [c for c in lows if any(w in c.name.lower() for w in COATS)]
if coats: say("cloth under a coat", [tuck(c, tree(coats), 0.007, 0.05) for c in lows if c not in coats])
for c in lows: close_seams(c, 0.0015)
for c, s in zip(lows, share): shrink(c, max(260, int(CLOTH_T * s / sum(share))))
say("cloth", [(c.name, len(c.data.polygons)) for c in lows])

# Skin: what shows of it, the face kept closest.
skin = copy(body, "low_skin"); weld(skin, 0.0002)
hidden = drop_hidden(skin, cover, dirs=16, both=False, eps=0.0008, spare=2, only_below=arm.data.bones["mixamorig:Neck"].head_local.z - 0.04, border=5) if lows else 0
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
bm = bmesh.new(); bm.from_mesh(skin.data)
# (Slivers: a point from inside a nostril joined to the cheek is a dark line across the face.)
for _ in range(3):
    thin = [f for f in bm.faces if isface(f.calc_center_median(), None) and max(e.calc_length() for e in f.edges) > 0.006 and 2 * f.calc_area() / max(e.calc_length() for e in f.edges) < 0.0012]
    if not thin: break
    short = {min(f.edges, key=lambda e: e.calc_length()) for f in thin}; bmesh.ops.collapse(bm, edges=list(short)); bm.faces.ensure_lookup_table()
bmesh.ops.triangulate(bm, faces=bm.faces); bm.normal_update(); bm.to_mesh(skin.data); bm.free()
if lows:                               # (both are coarse now, and a belly came through a shirt here and there: what is under the cloth goes in behind it)
    worn = tree(lows); collar = arm.data.bones["mixamorig:Neck"].head_local.z; poked = 0
    for v in skin.data.vertices:
        if v.co.z > collar: continue
        over, under = worn.ray_cast(v.co, v.normal, 0.02)[3], worn.ray_cast(v.co, -v.normal, 0.014)[3]
        if under is not None and (over is None or under < over): v.co -= v.normal * (under + 0.006); poked += 1
        elif over is not None and over < 0.006: v.co -= v.normal * (0.006 - over)
    say("skin put back under the cloth", poked)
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
BE, BP = 0.12, 0.62                    # the face gets most of the width, and its middle no more than that
bow = lambda t: ((t + BE) ** BP - BE ** BP) / ((1 + BE) ** BP - BE ** BP)
unbow = lambda f: (f * ((1 + BE) ** BP - BE ** BP) + BE ** BP) ** (1 / BP) - BE
bend = lambda a: math.copysign(bow(abs(a / math.pi)), a) * 0.5 + 0.5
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
# (A face that comes out back to front, or far bigger than its neighbours, is a fold's inside -- a nostril, an ear:
# laid over the cheek it drew a dark line across it. Those go with the rest. Not at the crown, where the layout is
# always stretched: there they missed the hair's colour and showed as a bald patch.)
laid = [f for f in head_faces if f not in set(inner)]; big = {}
for f in laid:
    p = me.polygons[f]; q = [uv.data[l].uv for l in p.loop_indices]; big[f] = ((q[1].x - q[0].x) * (q[2].y - q[0].y) - (q[1].y - q[0].y) * (q[2].x - q[0].x)) / 2 / max(p.area, 1e-9) * (abs(math.atan2(p.center.x - cx, -(p.center.y - cy))) / math.pi + BE) ** (1 - BP)
usual = float(np.median(list(big.values()))); folded = [f for f, a in big.items() if (a < usual * 0.06 or a > usual * 7) and me.polygons[f].center.z < headz + 0.11]; inner += folded; say("head laid out", len(laid) - len(folded), "folds", len(inner))
smart(skin, (0.004, 0.004, 0.86, 0.255), faces=rest_faces + inner)
if teeth: fresh_uv(tl); smart(tl, (0.87, 0.004, 0.996, 0.12))
for c in lows: fresh_uv(c)
if lows:
    for i, c in enumerate(lows):
        a = c.data.attributes.new("garment", "INT", "FACE"); a.data.foreach_set("value", [i] * len(c.data.polygons))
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
                    if o in fuzz or o in cloth:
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
    # (Only the scalp and the hairline: long hair hanging past a cheek was painted on it.)
    vv, uu = np.mgrid[0:1024, 0:1024] / 1023.0; away = unbow(np.abs((uu - 0.5) * 2)) * math.pi; high_ = (vv - 0.27) / 0.725 * (hi - lo) + lo
    # (Gaps at a parting are closed over first: they left a bald patch.)
    def grown(v, n):
        for _ in range(n): v = v | np.roll(v, 1, 0) | np.roll(v, -1, 0) | np.roll(v, 1, 1) | np.roll(v, -1, 1)
        return v
    dyed = hit.copy(); hit = ~grown(~grown(hit, 40), 40)
    # (And a notch at the front, open to the forehead, goes up to the hairline the rest of the brow has.)
    brow = [float(high_[dyed[:, x] & (vv[:, x] > 0.27), x].min()) for x in range(1024) if away[0, x] < 0.9 and (dyed[:, x] & (vv[:, x] > 0.27)).any()]
    line = min(float(np.median(brow)) if len(brow) > 100 else hi, headz + 0.15); say("hairline", round(line - headz, 3)); hit |= (away < 1.3) & (high_ > max(line, headz + 0.128) + 0.004)
    hit &= (vv > 0.27) & ((high_ > headz + 0.128) | ((away > 1.2) & (high_ > headz + 0.09)) | ((away > 1.6) & (high_ > headz + 0.04)) | ((away > 2.0) & (high_ > headz - 0.02)))
    def soft(v, n):
        for _ in range(n): v = (v + np.roll(v, 1, 0) + np.roll(v, -1, 0) + np.roll(v, 1, 1) + np.roll(v, -1, 1)) / 5
        return v
    k = soft(hit.astype(np.float32), 14); have = soft(dyed.astype(np.float32), 60); usual = r[dyed][:, :3].mean(0)
    tone = np.stack([(soft(np.where(dyed, r[:, :, c], 0), 60) + usual[c] * 0.02) / (have + 0.02) for c in range(3)], 2)
    k = np.clip(k * 1.5 - 0.35, 0, 0.94).repeat(2, 0).repeat(2, 1)[:, :, None]; tone = tone.repeat(2, 0).repeat(2, 1) * (0.75 + 0.35 * min(1.0, float(usual.mean()) * 1.6))
    q = np.array(sc_col.pixels[:], np.float32).reshape(2048, 2048, 4); q[:, :, :3] = q[:, :, :3] * (1 - k) + tone * k; sc_col.pixels = q.ravel(); m.node_tree.nodes.remove(x); mk = bpy.data.images.new("scalp", 1024, 1024, alpha=False); mk.colorspace_settings.name = "Non-Color"; mk.pixels = np.concatenate([k[::2, ::2].repeat(3, 2), np.ones((1024, 1024, 1), np.float32)], 2).astype(np.float32).ravel(); mk.filepath_raw = f"{H}/slim/{NAME}.scalp.png"; mk.file_format = "PNG"; mk.save(); say("scalp painted", round(float(hit.mean()), 3))
if teeth: surface(tl, "skin2", sc_col, sc_nrm); bake(tl, [teeth], sc_col, sc_nrm, 0.01, 0.004, False)
if lows:
    cc, cn = picture("cloth_c", 2048, True), picture("cloth_n", 1024, False); surface(wear, "cloth", cc, cn); sc.cycles.samples = 6
    which = np.empty(len(wear.data.polygons), np.int32); wear.data.attributes["garment"].data.foreach_get("value", which)
    for i, whole in enumerate(cloth):   # (each from its own whole self: a shirt's colour came through on the jacket over it)
        part = copy(wear, f"bake_{i}"); bm = bmesh.new(); bm.from_mesh(part.data); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.faces[k] for k in np.nonzero(which != i)[0]], context="FACES"); bm.to_mesh(part.data); bm.free()
        if len(part.data.polygons): bake(part, [whole], cc, cn, 0.022, 0.008, i == 0)
        bpy.data.objects.remove(part)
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
    a[:, :, :3] = a[:, :, :3] * np.clip(k * 3, 0, 1) + mean * (1 - np.clip(k * 3, 0, 1)); a[:, :, 3] = k[:, :, 0]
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
    # The strands stand up a little: their own light and dark, as a height, turns the light strand by strand.
    grey = both_[:, :, :3].mean(2); grey = (np.roll(grey, 1, 0) + grey + np.roll(grey, -1, 0)) / 3; seam = np.zeros_like(grey); seam[:, 1:-1] = (grey[:, 2:] - grey[:, :-2]) * 2.6; seam[:, size - 2:size + 2] = 0
    nrm = np.stack([-seam, np.zeros_like(seam), np.ones_like(seam)], 2); nrm /= np.linalg.norm(nrm, axis=2, keepdims=True); hair_n = bpy.data.images.new("hair_n", size * 2, size, alpha=False); hair_n.colorspace_settings.name = "Non-Color"
    hair_n.pixels = np.concatenate([nrm * 0.5 + 0.5, np.ones((size, size * 2, 1))], 2).astype(np.float32).ravel(); hair_n.filepath_raw = f"{H}/slim/{NAME}.hair_n.png"; hair_n.file_format = "PNG"; hair_n.save()
    m, nt, bs, nodes = surface(h, "human_hair", hair_c, hair_n); bs.inputs["Roughness"].default_value = 0.62; bs.inputs["Specular IOR Level"].default_value = 0.2; m.use_backface_culling = False
    up = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(nodes[1].outputs["Color"], up.inputs["Color"]); nt.links.new(up.outputs["Normal"], bs.inputs["Normal"])
    at = nt.nodes.new("ShaderNodeVertexColor"); at.layer_name = h.data.color_attributes[0].name; mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 1
    nt.links.new(nodes[0].outputs["Color"], mix.inputs[6]); nt.links.new(at.outputs["Color"], mix.inputs[7]); nt.links.new(mix.outputs[2], bs.inputs["Base Color"])
    cutoff = nt.nodes.new("ShaderNodeMath"); cutoff.operation = "GREATER_THAN"; cutoff.inputs[1].default_value = 0.42; nt.links.new(nodes[0].outputs["Alpha"], cutoff.inputs[0]); nt.links.new(cutoff.outputs[0], bs.inputs["Alpha"])
    g = h.vertex_groups.new(name="mixamorig:Head"); g.add(range(len(h.data.vertices)), 1.0, "REPLACE"); md = h.modifiers.new("a", "ARMATURE"); md.object = arm; h.parent = arm; out.append(h)
    say("hair", len(h.data.polygons))

# Shade that stays: under the chin, in the collar, behind the ears, below the hairline, in folds.
if not sc.world: sc.world = bpy.data.worlds.new("w")
sc.world.light_settings.distance = 0.16; sc.cycles.samples = 24
kept = {o.name: o.hide_render for o in bpy.data.objects}
for o in bpy.data.objects: o.hide_render = o not in out
for o, n in [(skin, "skin_ao")] + ([(wear, "cloth_ao")] if lows else []):
    im = bpy.data.images.new(n, 512, 512, alpha=False); im.colorspace_settings.name = "Non-Color"; im.generated_color = (1, 1, 1, 1); nt = o.data.materials[0].node_tree; x = nt.nodes.new("ShaderNodeTexImage"); x.image = im
    for q in nt.nodes: q.select = False
    x.select = True; nt.nodes.active = x; only(o); b = sc.render.bake; b.use_selected_to_active = False; b.margin = 8; b.use_clear = True; bpy.ops.object.bake(type="AO"); im.filepath_raw = f"{H}/slim/{NAME}.{n}.png"; im.file_format = "PNG"; im.save(); nt.nodes.remove(x)
for o in bpy.data.objects: o.hide_render = kept[o.name]
ec = np.array([v.co for v in ball.data.vertices]); json.dump({"headz": headz, "lo": float(lo), "hi": float(hi), "be": BE, "bp": BP, "eye": [float(abs(ec[:, 0]).mean()), float(ec[:, 1].min()), float(ec[:, 2].mean())]}, open(f"{H}/slim/{NAME}.face.json", "w")); say("shaded")

# Small hairs, each a tapered blade of three triangles: lashes and brows where Humanoit's own stand, a short
# growth along the hairline, and strands that have come away from the rest.
rng = np.random.default_rng(int.from_bytes(NAME.encode()[-6:], "little")); blades = []
def blade(points, wide, colour, face):
    """Root, middle, tip; its flat side towards `face`."""
    a, b, c = (Vector([float(x) for x in p]) for p in points); side = (c - a).cross(Vector([float(x) for x in face]))
    if side.length < 1e-9 or (c - a).length < 1e-4: return
    side = side.normalized() * wide / 2; blades.append(((a - side, a + side, b - side * 0.7, b + side * 0.7, c), colour))
def strands_of(o):
    """A mesh of separate little tubes as (root-ish end, middle, other end) each."""
    n = len(o.data.vertices); q = np.empty(n * 3, np.float32); o.data.vertices.foreach_get("co", q); w_ = np.array(o.matrix_world); q = q.reshape(-1, 3) @ w_[:3, :3].T + w_[:3, 3]
    e = np.empty(len(o.data.edges) * 2, np.int32); o.data.edges.foreach_get("vertices", e); e = e.reshape(-1, 2); mark = np.arange(n)
    while True:                        # (every point takes the lowest number it is joined to)
        was = mark.copy(); low_ = np.minimum(mark[e[:, 0]], mark[e[:, 1]]); np.minimum.at(mark, e[:, 0], low_); np.minimum.at(mark, e[:, 1], low_); mark = mark[mark]
        if (was == mark).all(): break
    order_ = np.argsort(mark, kind="stable"); cuts = np.nonzero(np.diff(mark[order_]))[0] + 1; got = []
    for ids in np.split(order_, cuts):
        if len(ids) < 4: continue
        p = q[ids]; m = p.mean(0); ax = np.linalg.svd(p - m, full_matrices=False)[2][0]; t = (p - m) @ ax; got.append((p[t <= t.min() + 1e-4].mean(0), p[np.abs(t) <= np.quantile(np.abs(t), 0.25) + 1e-5].mean(0), p[t >= t.max() - 1e-4].mean(0)))
    return got
look = [p for f in ("humans.json", "hoops_players.json") for p in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), f)))]; look = next(p["look"] for p in look if p["name"].removesuffix("_b") == NAME.removesuffix("_b"))
tint = lambda h: [((int(h[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (1, 3, 5)]
hide = tree([skin])
for o in fuzz:
    lash = "lash" in kind(o) or "lash" in o.name.lower(); got = strands_of(o); most = 130 if lash else 170 if "brow" in o.name.lower() else 240
    if len(got) < 20: say("no separate hairs in", o.name, len(got)); continue
    for j in rng.permutation(len(got))[:most]:
        a, b, c = got[j]
        if hide.find_nearest(Vector([float(x) for x in c]))[3] < hide.find_nearest(Vector([float(x) for x in a]))[3]: a, c = c, a
        blade((a, b, c), 0.00042 if lash else 0.0005, [x * 0.5 for x in tint(look["browColor"])] if lash else tint(look["browColor"]), (0, -1, 0.15))
    say("small hairs", o.name, "of", len(got))
if cards and out[-1].name == "low_hair":
    h = out[-1]; mine = h.data.color_attributes[0]; hue = tint(look["hairColor"]); roof = tree([h]); mid = Vector((cx, cy, headz + 0.085)); flown = grown_ = 0
    for _ in range(900):               # strands come away: they follow the head, then leave it
        if flown >= 85: break
        d = Vector([float(x) for x in rng.normal(size=3)]).normalized()
        if d.z < -0.35 or (d.y < -0.55 and d.z < 0.55): continue
        at_, nr, _, _ = roof.ray_cast(mid + d * 0.35, -d, 0.35)
        if at_ is None: continue
        along = (Vector((0, 0, -1)) + Vector([float(x) for x in rng.normal(size=3) * 0.45])); along -= d * along.dot(d); along.normalize(); long_ = float(rng.uniform(0.012, 0.034)); lift_ = float(rng.uniform(0.0015, 0.006))
        blade((at_ - d * 0.001, at_ + along * long_ * 0.5 + d * lift_, at_ + along * long_ + d * lift_ * float(rng.uniform(0.5, 1.9))), 0.0004, [x * float(rng.uniform(0.8, 1.5)) for x in hue], d); flown += 1
    for _ in range(900):               # and a short growth at the hairline, lying on the brow
        if grown_ >= 110: break
        a = float(rng.uniform(-1.35, 1.35)); d = Vector((math.sin(a), -math.cos(a), 0)); z = None
        for step_ in range(26):        # (up the brow to where the hair begins, and only there: lower down they were scratches)
            z_ = headz + 0.075 + step_ * 0.004; on_ = hide.ray_cast(Vector((cx, cy, z_)) + d * 0.3, -d, 0.3)[0]
            if on_ is not None and roof.ray_cast(on_ + d * 0.0005, d, 0.03)[0] is not None: z = z_ - float(rng.uniform(0, 0.004)); break
        if z is None or step_ < 4: continue
        at_, nr, _, _ = hide.ray_cast(Vector((cx, cy, z)) + d * 0.3, -d, 0.3)
        if at_ is None: continue
        up_ = (Vector((0, 0, 1)) + d * -0.35 + Vector((float(rng.normal()) * 0.55, 0, 0))); up_ -= nr * up_.dot(nr); up_.normalize(); long_ = float(rng.uniform(0.004, 0.009))
        blade((at_, at_ + up_ * long_ * 0.5 + nr * 0.0012, at_ + up_ * long_ + nr * float(rng.uniform(0.0004, 0.0022))), 0.00026, [x * 1.25 for x in hue], nr); grown_ += 1
    say("strands away", flown, "at the hairline", grown_)
    # (Their colour is in their points; their picture is one plain spot of the hair's.)
    px = both_[size // 2 - 6:size // 2 + 6, size // 2 - 6:size // 2 + 6, :3].mean((0, 1)); px = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
    fine = bpy.data.meshes.new("fine"); fine.from_pydata([v for b_, _ in blades for v in b_], [], [t for i_ in range(len(blades)) for t in ((5 * i_, 5 * i_ + 1, 5 * i_ + 3), (5 * i_, 5 * i_ + 3, 5 * i_ + 2), (5 * i_ + 2, 5 * i_ + 3, 5 * i_ + 4))]); fine.update()
    fu = fine.uv_layers.new(name=h.data.uv_layers.active.name); [setattr(q_, "uv", (0.25, 0.5)) for q_ in fu.data]
    ca = fine.color_attributes.new(mine.name, mine.data_type, mine.domain); per = [tuple(min(1.0, c_ / max(float(p_), 1e-3)) for c_, p_ in zip(col, px)) + (1.0,) for _, col in blades]
    if mine.domain == "POINT": [setattr(ca.data[i_], "color", per[i_ // 5]) for i_ in range(len(blades) * 5)]
    else: [setattr(ca.data[l], "color", per[p.index // 3]) for p in fine.polygons for l in p.loop_indices]
    fo = bpy.data.objects.new("fine", fine); bpy.context.scene.collection.objects.link(fo); fine.materials.append(h.data.materials[0]); fine.color_attributes.active_color = ca; [setattr(p, "use_smooth", True) for p in fine.polygons]
    fo.vertex_groups.new(name="mixamorig:Head").add(range(len(fine.vertices)), 1.0, "REPLACE"); only(h, fo); bpy.context.view_layer.objects.active = h; bpy.ops.object.join(); say("fine hairs", len(blades), "hair now", len(h.data.polygons))

for o in out:
    if o.type == "MESH" and not any(m.type == "ARMATURE" for m in o.modifiers): md = o.modifiers.new("a", "ARMATURE"); md.object = arm
    only(o); bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4) if o.vertex_groups else None; bpy.ops.object.vertex_group_normalize_all(lock_active=False)
only(arm); bpy.ops.object.mode_set(mode="EDIT"); hd = arm.data.edit_bones["mixamorig:Head"]; j = arm.data.edit_bones.new("Jaw"); j.head = Vector(hinge); j.tail = Vector(hinge) + Vector((0, -0.05, 0)); j.parent = hd; bpy.ops.object.mode_set(mode="OBJECT")
only(arm, *out)
bpy.ops.export_scene.gltf(filepath=f"{H}/slim/{NAME}.glb", export_format="GLB", use_selection=True, export_animations=False, export_yup=True, export_image_format="AUTO", export_tangents=False, export_vertex_color="ACTIVE", export_all_influences=False, export_morph=False)
say("saved", round(os.path.getsize(f"{H}/slim/{NAME}.glb") / 1048576, 2), "MB", sum(len(o.data.polygons) for o in out), "tris", "pieces", [(o.name, len(o.data.polygons)) for o in out])
