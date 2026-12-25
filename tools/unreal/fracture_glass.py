"""Panes of glass, broken in Blender, and the planks and pistol made ready to import (docs/174).

    Blender --background --factory-startup --python tools/unreal/fracture_glass.py -- <out dir> <Poly Haven dir>

A pane of glass is cut as glass goes: from where it was struck, cracks run out to the edges and a few
cross them, which leaves long shards (a home's plain glass) or a web that hangs together (a shop's
laminated front); a door's tempered glass is cut along Voronoi cells into dice, kept in the clumps it
falls in. Each piece is a mesh of its own in the pane's frame (origin at the pane's middle), so that
all of them stood at one place are the pane; Unreal keeps the ones that stay and drops the rest.

The planks are Poly Haven's modular_wooden_pier (CC0), taken apart into its boards; the pistol
their service_pistol (CC0), one of the two in the file, in its parts. ``crime.json`` lists it all.
"""

import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT, HAVEN = (Path(p) for p in sys.argv[sys.argv.index("--") + 1:][:2])
#: name -> size (m, x wide, z high), thickness, how many cracks run out and about where others cross them (m).
PANES = {
    "home": {"size": (1.0, 1.4), "thick": 0.004, "rays": 17, "rings": (0.13, 0.42)},
    "home_wide": {"size": (1.4, 1.2), "thick": 0.004, "rays": 18, "rings": (0.14, 0.46)},
    "shop": {"size": (2.2, 2.2), "thick": 0.009, "rays": 21, "rings": (0.09, 0.22, 0.42, 0.72)},
}


def clean():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, colour, alpha, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1.0)
    b.inputs["Alpha"].default_value = alpha
    b.inputs["Roughness"].default_value = rough
    if alpha < 1:
        m.surface_render_method = "BLENDED"
    return m


def slab(size, thick):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=bm.verts, vec=(size[0], thick, size[1]))
    return bm


def trim(bm, at, way):
    """What lies past ``at`` along ``way`` cut off, and the cut closed."""
    if not bm.verts:
        return
    cut = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=at, plane_no=way, clear_outer=True, dist=1e-6)
    edges = [e for e in cut["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
    if edges:
        bmesh.ops.contextual_create(bm, geom=edges)


def whole(bm):
    if len(bm.faces) < 4 or bm.calc_volume(signed=False) < 2e-9:
        bm.free()
        return None
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def cell(size, thick, seeds, i):
    """The piece of the pane nearer seed ``i`` than any other: the slab cut by each half-way plane."""
    bm, at = slab(size, thick), seeds[i]
    for j, other in enumerate(seeds):
        if j != i and (other - at).length > 1e-6:
            trim(bm, (at + other) / 2, (other - at).normalized())
    return whole(bm)


def piece(name, bms, mats):
    """One or more cells as one object, where they are in the pane; the broken edges in the second material."""
    joined = bmesh.new()
    for bm in bms:
        me = bpy.data.meshes.new("t")
        bm.to_mesh(me)
        joined.from_mesh(me)
        bpy.data.meshes.remove(me)
    joined.normal_update()
    for f in joined.faces:
        f.material_index = 0 if abs(f.normal.y) > 0.7 else 1
    lo, hi = ([fn(v.co[k] for v in joined.verts) for k in range(3)] for fn in (min, max))
    me = bpy.data.meshes.new(name)
    joined.to_mesh(me)
    joined.free()
    for m in mats:
        me.materials.append(m)
    bpy.context.collection.objects.link(bpy.data.objects.new(name, me))
    return {"name": name, "at": [round((lo[0] + hi[0]) / 2, 4), round((lo[2] + hi[2]) / 2, 4)], "size": [round(hi[0] - lo[0], 4), round(hi[2] - lo[2], 4)]}


def export(path):
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_yup=True, export_apply=True)


def pane(name, spec):
    clean()
    rnd = random.Random(f"kerbside-{name}")
    size, thick, n = spec["size"], spec["thick"], spec["rays"]
    crazed = name == "shop"
    mats = [material("glass_craze" if crazed else "glass_shard", (0.86, 0.93, 0.92) if crazed else (0.72, 0.86, 0.83), 0.5 if crazed else 0.3, 0.35 if crazed else 0.05),
            material("glass_edge", (0.7, 0.92, 0.86), 0.85, 0.2)]
    turns = [(k + rnd.uniform(-0.3, 0.3)) * math.tau / n for k in range(n)]
    way = lambda a: Vector((math.cos(a), 0, math.sin(a)))
    rows, hair = [], 0.0008
    for k in range(n):
        a, b = turns[k], turns[(k + 1) % n] + (math.tau if k == n - 1 else 0)
        mid = (a + b) / 2
        # Where others cross this one: each its own distance out, and none square to it.
        cuts = [(r * rnd.uniform(0.7, 1.4), mid + rnd.uniform(-0.45, 0.45)) for r in spec["rings"] if crazed or rnd.random() < 0.8]
        cuts.sort()
        for i in range(len(cuts) + 1):
            bm = slab(size, thick)
            # (A hair's breadth off each side, so that every crack is seen.)
            trim(bm, way(a + math.pi / 2) * hair, -way(a + math.pi / 2))
            trim(bm, way(b - math.pi / 2) * hair, -way(b - math.pi / 2))
            if i > 0:
                trim(bm, way(mid) * (cuts[i - 1][0] + hair), -way(cuts[i - 1][1]))
            if i < len(cuts):
                trim(bm, way(mid) * (cuts[i][0] - hair), way(cuts[i][1]))
            bm = whole(bm)
            if bm:
                rows.append(piece(f"glass_{name}_{len(rows):02d}", [bm], mats))
                bm.free()
    export(OUT / f"glass_{name}.glb")
    return {"file": f"glass_{name}.glb", "size": size, "pieces": rows}


def dice():
    """A door's pane: dice of about 14 mm in the clumps they come down in."""
    clean()
    rnd = random.Random("kerbside-dice")
    w, h, step = 0.9, 0.6, 0.017
    mats = [material("glass_shard", (0.72, 0.86, 0.83), 0.35, 0.08), material("glass_edge", (0.7, 0.92, 0.86), 0.9, 0.25)]
    nx, nz, seeds = int(w / step), int(h / step), []
    for a in range(nx):
        for b in range(nz):
            seeds.append(Vector(((a + 0.5 + rnd.uniform(-0.38, 0.38)) * step - w / 2, 0, (b + 0.5 + rnd.uniform(-0.38, 0.38)) * step - h / 2)))
    hubs = [Vector((rnd.uniform(-w / 2, w / 2), 0, rnd.uniform(-h / 2, h / 2))) for _ in range(34)]
    clumps = {}
    for i, s in enumerate(seeds):
        clumps.setdefault(min(range(len(hubs)), key=lambda k: (hubs[k] - s).length_squared), []).append(i)
    rows = []
    for ids in clumps.values():
        bms = []
        for i in ids:
            near = sorted(range(len(seeds)), key=lambda j: (seeds[j] - seeds[i]).length_squared)[:16]
            bm = cell((w, h), 0.006, [seeds[j] for j in near], 0)
            if bm:
                # Loosened: every die a little turned and out of its place.
                turn = Euler((rnd.uniform(-0.5, 0.5), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.5, 0.5))).to_matrix()
                bmesh.ops.rotate(bm, verts=bm.verts, cent=seeds[i], matrix=turn)
                bmesh.ops.translate(bm, verts=bm.verts, vec=(rnd.uniform(-0.004, 0.004), rnd.uniform(-0.006, 0.006), rnd.uniform(-0.004, 0.004)))
                bms.append(bm)
        if bms:
            rows.append(piece(f"glass_dice_{len(rows):02d}", bms, mats))
        for bm in bms:
            bm.free()
    export(OUT / "glass_dice.glb")
    return {"file": "glass_dice.glb", "size": [w, h], "pieces": rows}


def haven(folder):
    clean()
    bpy.ops.import_scene.gltf(filepath=str(HAVEN / folder / f"{folder}.gltf"))
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def planks():
    """The pier's boards, one by one: the three nearest a metre and a half long, laid along x."""
    boards = next(o for o in haven("modular_wooden_pier") if o.name.startswith("modular_wooden_pier_planks"))
    for o in list(bpy.context.scene.objects):
        if o is not boards:
            bpy.data.objects.remove(o)
    bpy.context.view_layer.objects.active = boards
    boards.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="LOOSE")
    bpy.ops.object.mode_set(mode="OBJECT")
    parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    sized = sorted(parts, key=lambda o: -max(o.dimensions))
    keep = [o for o in sized if 0.08 < sorted(o.dimensions)[1] < 0.4 and sorted(o.dimensions)[0] < 0.09][:4]
    for o in parts:
        if o not in keep:
            bpy.data.objects.remove(o)
    out = []
    for k, o in enumerate(keep):
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        d = list(o.dimensions)
        long, thin = d.index(max(d)), d.index(min(d))
        # Long along x, thin through y, as the panes are.
        cols = {0: Vector((1, 0, 0)), 1: Vector((0, 1, 0)), 2: Vector((0, 0, 1))}
        mid = 3 - long - thin
        m = Matrix((cols[long], cols[thin], cols[mid]))
        if m.determinant() < 0:
            m[2].negate()
        bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
        o.location = (0, 0, 0)
        o.data.transform(m.to_4x4())
        o.location = (0, 0, k * 0.4)
        o.name = o.data.name = f"plank_{k}"
        bpy.context.view_layer.update()
        out.append({"name": o.name, "size": [round(v, 3) for v in o.dimensions]})
    export(OUT / "planks.glb")
    return {"file": "planks.glb", "pieces": out}


def pistol():
    parts = haven("service_pistol")
    want = {"service_pistol_pistol_a", "service_pistol_slide_a", "service_pistol_magazine_loaded", "service_pistol_hammer_a", "service_pistol_trigger_a"}
    rows = []
    for o in parts:
        rows.append({"name": o.name, "at": [round(v, 3) for v in o.matrix_world.translation], "dims": [round(v, 3) for v in o.dimensions]})
        if o.name not in want:
            bpy.data.objects.remove(o)
    # (Its magazine is laid beside it in the file: put home.)
    bpy.data.objects["service_pistol_magazine_loaded"].location.x = 0.0
    parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = bpy.data.objects["service_pistol_pistol_a"]
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = bpy.context.view_layer.objects.active.data.name = "pistol"
    export(OUT / "pistol.glb")
    return {"file": "pistol.glb", "pieces": rows}


OUT.mkdir(parents=True, exist_ok=True)
made = {"schema": "kerbside.crime-models/1", "units": "metres", "panes": {n: pane(n, s) for n, s in PANES.items()}, "dice": dice(), "planks": planks(), "pistol": pistol()}
(OUT / "crime.json").write_text(json.dumps(made, indent=1) + "\n")
print("MADE", {k: len(v["pieces"]) for k, v in {**made["panes"], "dice": made["dice"], "planks": made["planks"]}.items()})
