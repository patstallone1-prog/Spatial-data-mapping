"""Builds docs/city/models/dogs/<model>.glb from Quaternius's Ultimate Animated Animals (CC0).

The owner, 2026-12-10: the dogs "look like cardboard cutouts being dragged" -- replace them with a
more realistic model that is animated. These are rigged models with their own walk, gallop,
idle, eat, attack, hit and death clips, made rounder here than the pack's faceted low-poly:

- one level of Catmull-Clark subdivision (applied under the armature, so the skin weights are
  carried to the new vertices) and smooth shading, after welding the separate material pieces
  so the surface does not open at their seams;
- one material; colour per face corner in COLOR_0. The coat is marked, not painted: pure red
  where the breed's main coat goes and pure green where its second coat goes (the page paints
  each breed's own colours over these: docs/city/dog-models.mjs); nose, eyes and pads keep
  their own colours;
- the pack's second, duplicate set of clips ("AnimalArmature|...") dropped; the stray cube,
  sphere, camera and light left out.

Sources (poly.pizza bundle "Animated Animal Pack", Quaternius, Public Domain CC0):
  husky  https://static.poly.pizza/611d25c7-430f-4bb5-ab2c-d8f5f3cb9712.glb  (Husky)
  shiba  https://static.poly.pizza/ba6d0ee3-bcc0-4ef0-9d3c-a3e245b41c77.glb  (Shiba Inu)
Saved as <raw>/Husky.glb and <raw>/ShibaInu.glb.

Run (Blender 4.5, headless, from outside the download folder):
  Blender -b --disable-autoexec --factory-startup -P tools/blender/build_city_dogs.py -- <raw> docs/city/models/dogs
"""
import bpy, bmesh, sys, os, json, hashlib

#: Which of each model's materials is the main coat (1), the second coat (2); the rest keep
#: their colour.
MODELS = {
    "husky": {"file": "Husky.glb", "coat": {"Material": 1, "Material.001": 2}},
    "shiba": {"file": "ShibaInu.glb", "coat": {"Main": 1, "Main_Light": 2}},
}
KEEP_CLIPS = ["Walk", "Gallop", "Idle", "Idle_2", "Idle_2_HeadLow", "Eating", "Attack", "Death",
              "Idle_HitReact_Left", "Idle_HitReact_Right", "Gallop_Jump", "Jump_ToIdle"]
MARK = {1: (1.0, 0.0, 0.0, 1.0), 2: (0.0, 1.0, 0.0, 1.0)}


def build(src, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    body = next(o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm)
    for o in list(bpy.data.objects):
        if o.type in {'MESH', 'CAMERA', 'LIGHT'} and o is not body:
            bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        if "|" in a.name or a.name not in KEEP_CLIPS:
            bpy.data.actions.remove(a)
    return arm, body


def recolour_and_round(body, coat):
    me = body.data
    # Colour per face corner from its material (or the coat's mark).
    col = me.color_attributes.new("Col", 'BYTE_COLOR', 'CORNER')
    mats = [m for m in me.materials]
    for poly in me.polygons:
        m = mats[poly.material_index] if poly.material_index < len(mats) else None
        cls = coat.get(m.name, 0) if m else 0
        if cls:
            c = MARK[cls]
        else:
            bsdf = m and m.node_tree and next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            c = tuple(bsdf.inputs['Base Color'].default_value) if bsdf else (0.02, 0.02, 0.02, 1.0)
        for li in poly.loop_indices:
            col.data[li].color = c
    me.color_attributes.active_color = col
    # Weld the material pieces (each was its own glTF primitive) so subdivision keeps them shut.
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me); bm.free()
    # One material that reads the colours.
    mat = bpy.data.materials.new("dog"); mat.use_nodes = True
    nt = mat.node_tree; bsdf = nt.nodes.get("Principled BSDF")
    attr = nt.nodes.new("ShaderNodeVertexColor"); attr.layer_name = "Col"
    nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.9
    me.materials.clear(); me.materials.append(mat)
    for p in me.polygons: p.material_index = 0
    # Rounder: subdivision applied first in the stack (under the armature), then smooth shading.
    bpy.context.view_layer.objects.active = body
    sub = body.modifiers.new("round", 'SUBSURF'); sub.levels = 1; sub.render_levels = 1
    while body.modifiers[0] != sub:
        bpy.ops.object.modifier_move_up(modifier="round")
    bpy.ops.object.modifier_apply(modifier="round")
    for p in body.data.polygons: p.use_smooth = True


def measure(arm, body):
    """Withers height and nose-to-rump length in the rest pose (world units, z up, -y forward)."""
    bones = {b.name: (arm.matrix_world @ b.head_local) for b in arm.data.bones}
    zs = [(body.matrix_world @ v.co).z for v in body.data.vertices]
    ys = [(body.matrix_world @ v.co).y for v in body.data.vertices]
    withers = bones.get("Torso3", bones.get("Torso")).z - min(zs)
    return {"withers": round(withers, 4), "ground": round(min(zs), 4), "length": round(max(ys) - min(ys), 4),
            "head_y": round(bones["Head"].y, 4)}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    raw, outdir = argv[0], argv[1]
    os.makedirs(outdir, exist_ok=True)
    meta = {}
    for name, spec in MODELS.items():
        src = os.path.join(raw, spec["file"])
        arm, body = build(src, outdir)
        recolour_and_round(body, spec["coat"])
        size = measure(arm, body)
        out = os.path.join(outdir, f"{name}.glb")
        bpy.ops.object.select_all(action='DESELECT')
        arm.select_set(True); body.select_set(True)
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True,
                                  export_animations=True, export_animation_mode='ACTIONS',
                                  export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                                  export_skins=True, export_morph=False, export_cameras=False,
                                  export_lights=False, export_yup=True, export_apply=False,
                                  export_draco_mesh_compression_enable=False)
        sha = hashlib.sha256(open(out, 'rb').read()).hexdigest()
        tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
        meta[name] = {**size, "triangles": tris, "clips": sorted(a.name for a in bpy.data.actions),
                      "sha256": sha, "bytes": os.path.getsize(out), "source": spec["file"]}
        print("BUILT", name, json.dumps(meta[name]))
    with open(os.path.join(outdir, "dogs.build.json"), "w") as f:
        json.dump(meta, f, indent=1)


main()
