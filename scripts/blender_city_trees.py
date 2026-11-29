"""The city's street trees, first stage: Blender (run headless).

    Blender -b --factory-startup --disable-autoexec -P scripts/blender_city_trees.py -- \
        --src <downloaded model.gltf> --id <tree id> --out <folder> \
        [--near 2600] [--far 700] [--bake 512] [--cells 13] [--prune 0.04]

A Poly Haven tree (CC0: docs/nature/trees/CREDITS.md) is millions of modelled leaves and a trunk
and branches of hundreds of thousands of faces. Made here into what the city draws one with:

    bark   the trunk and branches together, decimated to ``--near`` faces, unwrapped, and the
           original's colour and its relief baked onto that (Cycles, selected to active:
           ``--bake`` px colour and normal map); decimated again to ``--far`` faces for the far
           tier (the unwrap and the bake carried down);
    leaves the leaves as cards: the crown cut into cells (``--cells`` across its height), a card
           where a cell holds leaves -- at their middle, facing out of the crown, sized to the
           cell -- shaded by how full the cell is. The card's picture is the city's own leaf card
           (vegetation-geometry.mjs leafCardTextures), tinted the tree's own green (the mean of
           its leaf texture, written in the report): no leaf texture of its own.

Writes <out>/<id>.glb (nodes "near" and "far", each with "bark" and "leaves"), <id>-bark.png,
<id>-bark-normal.png and <id>.json (the report: sizes, faces, the leaf colour). The model is data:
nothing in its folder is run.
"""

import argparse
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--src", required=True)
    p.add_argument("--id", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--near", type=int, default=2600)
    p.add_argument("--far", type=int, default=700)
    p.add_argument("--bake", type=int, default=512)
    p.add_argument("--cells", type=int, default=13)
    p.add_argument("--far-cards", type=float, default=0.6)
    p.add_argument("--slack", type=float, default=1.25, help="the near tier collapsed again (harder prune) while over this many times --near: a second collapse can thin thick stems to slivers (the jacaranda's), so such a tree is given more")
    p.add_argument("--prune", type=float, default=0.04, help="twigs under this share of the height go from the near tier (three times it from the far)")
    return p.parse_args(argv)


def faces(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def select_only(*obs, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = active or obs[0]


def prune_twigs(ob, least, keep_ground=False):
    """The loose pieces of ``ob`` smaller than ``least`` (m, their bounds' diagonal) taken off:
    twigs a collapse cannot take below a few faces each, hidden in the crown anyway."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    # (In the harder prunes, a piece that starts at the ground is a trunk or a stem, whatever its
    # size: kept. The jacaranda's three stems are loose pieces, and a harder prune took them all.)
    zs = [v.co.z for v in bm.verts]
    floor = min(zs) + 0.12 * (max(zs) - min(zs)) if zs and keep_ground else -1e9
    seen, drop = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, part = [v], []
        seen.add(v.index)
        while stack:
            w = stack.pop()
            part.append(w)
            for e in w.link_edges:
                o = e.other_vert(w)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        co = np.array([w.co[:] for w in part])
        if co[:, 2].min() > floor and np.linalg.norm(co.max(axis=0) - co.min(axis=0)) < least:
            drop.extend(part)
    bmesh.ops.delete(bm, geom=drop, context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def decimated(src, name, target, least=0.0, slack=1.25):
    """A copy of ``src`` with its pieces under ``least`` m taken off, collapsed to about
    ``target`` faces."""
    ob = src.copy()
    ob.data = src.data.copy()
    ob.name = name
    bpy.context.collection.objects.link(ob)
    if least > 0:
        prune_twigs(ob, least)
    collapse(ob, target)
    # A collapse stops short where the crown is many loose twigs (each keeps a few faces): left
    # over ``slack`` x the target, the twigs a little bigger are taken off too and it is collapsed
    # again -- on a copy, kept only while it still has half the target (island_tree_01 at a 900
    # target stayed at 2,331 faces after one pass, and one prune 1.6x up left the bare trunk).
    for _ in range(6):
        if faces(ob) <= target * slack or least <= 0:
            break
        least *= 1.2
        trial = ob.copy()
        trial.data = ob.data.copy()
        bpy.context.collection.objects.link(trial)
        prune_twigs(trial, least, keep_ground=True)
        collapse(trial, target)
        if faces(trial) < target * 0.5:
            bpy.data.objects.remove(trial, do_unlink=True)
            break
        bpy.data.objects.remove(ob, do_unlink=True)
        trial.name = name
        ob = trial
    return ob


def collapse(ob, target):
    n = faces(ob)
    if n > target:
        mod = ob.modifiers.new("decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(1e-4, target / n)
        select_only(ob)
        bpy.ops.object.modifier_apply(modifier=mod.name)


def leaf_colour(mat):
    """The mean colour (linear) of a leaf texture's opaque pixels, or a street-tree green."""
    try:
        node = next(n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image)
        img = node.image
        px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
        keep = px[px[:, 3] > 0.5] if img.channels == 4 else px
        if len(keep) < 16:
            keep = px
        return [float(x) for x in keep[:, :3].mean(axis=0)]
    except StopIteration:
        return [0.18, 0.3, 0.1]


def main():
    a = parse()
    os.makedirs(a.out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=a.src)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    # Everything in the world frame, one object a material.
    for ob in meshes:
        select_only(ob)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if len(ob.data.materials) > 1:
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.separate(type="MATERIAL")
            bpy.ops.object.mode_set(mode="OBJECT")
    parts = {"trunk": [], "branches": [], "leaves": []}
    for ob in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        name = (ob.data.materials[0].name if ob.data.materials else ob.name).lower()
        kind = "leaves" if "lea" in name else "branches" if "branch" in name else "trunk"
        parts[kind].append(ob)
    if not parts["trunk"] or not parts["leaves"]:
        raise SystemExit(f"no trunk or no leaves in {a.src}: {[o.name for o in bpy.context.scene.objects]}")

    # Stood on the ground at the origin: the trunk's foot (the lowest twentieth of it) centred.
    trunk_pts = np.concatenate([np.array([v.co[:] for v in o.data.vertices]) for o in parts["trunk"]])
    z0 = trunk_pts[:, 2].min()
    foot = trunk_pts[trunk_pts[:, 2] < z0 + (trunk_pts[:, 2].max() - z0) * 0.05]
    cx, cy = foot[:, 0].mean(), foot[:, 1].mean()
    for ob in [o for group in parts.values() for o in group]:
        ob.data.transform(Matrix.Translation((-cx, -cy, -z0)))
        ob.data.update()

    # ---- the bark ----------------------------------------------------------------------------
    select_only(*(parts["trunk"] + parts["branches"]))
    bpy.ops.object.duplicate()
    bpy.ops.object.join()
    high = bpy.context.view_layer.objects.active
    high.name = "bark-high"
    high_faces = faces(high)
    tall = max(high.dimensions)
    near = decimated(high, "bark", a.near, least=tall * a.prune, slack=a.slack)
    select_only(near)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01)
    bpy.ops.object.mode_set(mode="OBJECT")
    # Baked: the original's colour, and its relief as a normal map on the decimated shape.
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 4
    size = max(high.dimensions)
    mat = bpy.data.materials.new("bark")
    mat.use_nodes = True
    near.data.materials.clear()
    near.data.materials.append(mat)
    nodes = mat.node_tree.nodes
    images = {}
    for key, colour in (("colour", "sRGB"), ("normal", "Non-Color")):
        img = bpy.data.images.new(f"{a.id}-{key}", a.bake, a.bake, alpha=False)
        img.colorspace_settings.name = colour
        images[key] = img
    tex = nodes.new("ShaderNodeTexImage")
    for key, kind, filt in (("colour", "DIFFUSE", {"COLOR"}), ("normal", "NORMAL", None)):
        tex.image = images[key]
        nodes.active = tex
        select_only(high, near, active=near)
        kw = dict(type=kind, use_selected_to_active=True, cage_extrusion=size * 0.01, max_ray_distance=size * 0.03, margin=4)
        if filt:
            kw["pass_filter"] = filt
        bpy.ops.object.bake(**kw)
        path = os.path.join(a.out, f"{a.id}-bark{'' if key == 'colour' else '-normal'}.png")
        images[key].filepath_raw = path
        images[key].file_format = "PNG"
        images[key].save()
    # The bark material as the export carries it: the baked colour and normal.
    bsdf = nodes.get("Principled BSDF")
    tex.image = images["colour"]
    mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    ntex = nodes.new("ShaderNodeTexImage")
    ntex.image = images["normal"]
    nmap = nodes.new("ShaderNodeNormalMap")
    mat.node_tree.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
    mat.node_tree.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.92
    far = decimated(near, "bark-far", a.far, least=tall * a.prune * 3)

    # ---- the leaves as cards -------------------------------------------------------------------
    leaf_mat = parts["leaves"][0].data.materials[0] if parts["leaves"][0].data.materials else None
    measured = leaf_colour(leaf_mat) if leaf_mat else [0.3, 0.45, 0.2]
    # The texture's mean is sRGB and darkened by the gaps and the shade between its leaves: its
    # hue kept, linear, its brightest channel brought to the code-built street tree's (0x86b35e:
    # 0.45 linear), so the cards on the city's pale leaf card read as bright as the other trees.
    lin = [((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92 for c in measured]
    green = [c * 0.45 / max(1e-3, max(lin)) for c in lin]
    pts = np.concatenate([np.array([v.co[:] for v in o.data.vertices], dtype=np.float32) for o in parts["leaves"]])
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    cell = (hi[2] - lo[2]) / a.cells
    key = np.floor((pts - lo) / cell).astype(np.int64)
    dims = key.max(axis=0) + 1
    flat = (key[:, 0] * dims[1] + key[:, 1]) * dims[2] + key[:, 2]
    ids, inverse, counts = np.unique(flat, return_inverse=True, return_counts=True)
    sums = np.zeros((len(ids), 3), dtype=np.float64)
    np.add.at(sums, inverse, pts)
    mids = sums / counts[:, None]
    # A cell with a sprinkle of leaves is no card: under a fifth of the fuller cells' count.
    full = np.percentile(counts, 75)
    keep = counts >= full * 0.2
    mids, counts = mids[keep], counts[keep]
    centre = np.array([0.0, 0.0, lo[2] + (hi[2] - lo[2]) * 0.55])
    rng = np.random.default_rng(len(a.id) * 7919)

    def cards(name, share, grow):
        order = rng.permutation(len(mids))[: max(1, int(len(mids) * share))]
        mesh = bpy.data.meshes.new(name)
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new("UVMap")
        col = bm.loops.layers.color.new("Col")
        for i in order:
            p, n = mids[i], counts[i]
            out = p - centre
            out[2] *= 0.5
            out = out / (np.linalg.norm(out) or 1)
            # Facing out of the crown and up a little, turned a little at random.
            normal = out * 0.7 + np.array([0, 0, 0.55]) + rng.normal(0, 0.25, 3)
            normal = normal / (np.linalg.norm(normal) or 1)
            side = np.cross(normal, [0, 0, 1])
            if np.linalg.norm(side) < 1e-3:
                side = np.array([1.0, 0, 0])
            side = side / np.linalg.norm(side)
            up = np.cross(side, normal)
            h = cell * 0.85 * grow * (0.8 + 0.4 * min(1.0, n / full))
            corners = [p - side * h - up * h, p + side * h - up * h, p + side * h + up * h, p - side * h + up * h]
            face = bm.faces.new([bm.verts.new(c.tolist()) for c in corners])
            shade = 0.82 + 0.3 * rng.random() - 0.12 * (p[2] < centre[2])
            for loop, (u, v) in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1)), strict=True):
                loop[uv].uv = (u, v)
                loop[col] = (*(c * shade for c in green), 1.0)
        bm.to_mesh(mesh)
        bm.free()
        ob = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(ob)
        lm = bpy.data.materials.get("leaves") or bpy.data.materials.new("leaves")
        mesh.materials.append(lm)
        return ob

    leaves_near = cards("leaves", 1.0, 1.0)
    leaves_far = cards("leaves-far", a.far_cards, 1.0 / math.sqrt(a.far_cards))

    # ---- written ---------------------------------------------------------------------------------
    report = {"id": a.id, "src": os.path.basename(os.path.dirname(a.src)), "height_m": float(hi[2]), "crown": [float(lo[2]), float(hi[2])],
              "radius_m": float(max(np.abs(pts[:, :2]).max(axis=0))), "trunk_m": float(foot[:, 0].max() - foot[:, 0].min()),
              "faces": {"high": high_faces, "leaves_high": int(sum(faces(o) for o in parts["leaves"])), "bark_near": faces(near), "bark_far": faces(far),
                        "cards_near": faces(leaves_near), "cards_far": faces(leaves_far)},
              "cell_m": float(cell), "leaf_colour": green, "leaf_measured_srgb": measured, "bake_px": a.bake}
    for ob in list(bpy.context.scene.objects):
        if ob not in (near, far, leaves_near, leaves_far):
            bpy.data.objects.remove(ob, do_unlink=True)
    roots = {}
    for tier, (bark, leaves) in {"near": (near, leaves_near), "far": (far, leaves_far)}.items():
        root = bpy.data.objects.new(tier, None)
        bpy.context.collection.objects.link(root)
        bark.name, leaves.name = f"{tier}-bark", f"{tier}-leaves"
        bark.parent = root
        leaves.parent = root
        roots[tier] = root
    bpy.ops.export_scene.gltf(filepath=os.path.join(a.out, f"{a.id}.glb"), export_format="GLB", export_yup=True,
                              export_apply=True, export_normals=True, export_texcoords=True, export_vertex_color="ACTIVE",
                              export_image_format="AUTO")
    with open(os.path.join(a.out, f"{a.id}.json"), "w") as f:
        json.dump(report, f, indent=1)
    print("TREE", json.dumps(report))


main()
