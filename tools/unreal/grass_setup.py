"""The grass in Unreal: the page's own tufts (docs/grass-strands.mjs, docs/183), stood round the player.

One pattern of 160 tufts in rank order is made into six meshes, each the first so many of them over a
thatch of sixteen squares (``grass_shape.json``, written from the page's module by ``grass_sods.mjs``
and held to it by a test). A sod's place, how much grass it grows, how long, of what kind and which of
its sixteen squares are lawn come from the exporter with each tile, and AKerbsideGrassField stands the
ones round the eye. The material works out each tuft -- its height, lay and lean from where it stands
in the world, its width and whether it stands at all from how far off it is -- in the very words the
page's shader uses, and draws it from the page's own picture of scanned strands
(docs/textures/grass/tufts.png), so the two grow the same grass, and no change of level is seen.

Nothing here moves a collider or a measured surface: ground cover is drawn, not surveyed.
"""

from __future__ import annotations

import base64
import json
import os
import struct
from pathlib import Path

try:
    import unreal
except ImportError:          # the mesh writer and the shader also run (and are tested) outside
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Foliage/Grass"
MATERIAL = "M_KerbsideGrass2"
#: (Names of their own: a project's older sods, of single blades, are not reused.)
SOD_MESH, PICTURE = "SM_KerbsideTufts", "T_KerbsideTufts"
SHAPE = json.loads((Path(__file__).resolve().parent / "grass_shape.json").read_text())
#: A tuft's six points -- which side, how far up -- and its four faces; a thatch square's corners and two.
POINTS = ((-1, 0), (1, 0), (-1, .5), (1, .5), (-1, 1), (1, 1))
FACES = (0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4)
SQUARE, SQUARE_FACES = ((0, 0), (1, 0), (0, 1), (1, 1)), (0, 2, 1, 1, 2, 3)
#: How the mesh stands before the material shapes it (m): a blade's half width, its height. The
#: material takes these off again to find the sod a blade belongs to.
BAKED_HALF_M, BAKED_TALL_M = .003, .2
#: What AKerbsideGrassField says of a sod, in its order.
SOD_DATA = ("Mask", "Cover", "Len", "SlopeX", "SlopeY", "Kind")

def picture_file() -> Path:
    """The sheet of tufts: the one cut from Quixel's Megascans where this machine has it (it may be played
    but not handed out, so it is never in the repository: docs/183), else the repository's, of open scans."""
    own = os.environ.get("KERBSIDE_GRASS_SHEET", "")
    here = Path(__file__).resolve().parent
    places = [Path(own)] if own else []
    places += [here.parents[1] / "docs/textures/grass/tufts.png", here / "textures/grass/tufts.png"]
    return next((p for p in places if p.exists()), places[-1])


#: One tuft, in the vertex shader: where its point goes, and what the pixels need of it.
GRASS_WPO = SHAPE["helpers"] + r"""
float3 At = WorldPos * 0.01;
float side = U0.x, t = U0.y, rank = U1.x;
float4 s = float4(U3.x, U3.y, U4.x, U4.y), o = float4(U5.x, U5.y, U1.y, frac(U3.x * 7.31 + U5.y));
bool lies = rank < 0.0;
float2 centre = (floor((At.xy - U2 - float2(side * %(half)s, 0.0)) / %(sod)s + 0.5) + 0.5) * %(sod)s;
// (Each sod's pattern is moved round within it by its own amount, or thin grass stood in rows.)
float2 u = lies ? (U2 + %(sod)s / %(cuts)s * 0.5) / %(sod)s : frac(U2 / %(sod)s + float2(fes.fesHash(centre), fes.fesHash(centre.yx + 31.7)));
float2 R = (u - 0.5) * %(sod)s;
uint2 cut = uint2(clamp(floor(u * %(cuts)s), 0.0, %(cuts)s - 1.0));
bool grows = ((uint(Mask + 0.5) >> (cut.x + %(cuts)su * cut.y)) & 1u) == 1u;
float2 Slope = float2(SlopeX, SlopeY);
float2 P = centre + R;
float3 root = float3(P, At.z - t * %(tall)s + dot(R, Slope) - 0.012);
float d = length(root - Eye * 0.01), len = Len, cover = Cover, kind = round(Kind / %(step)s);
float rise = 0.0; float2 foot = 0.0; float3 face = float3(0, 1, 0); float2 sheet = 0.0; float4 look = 0.0;
if (lies) {
float2 corner = float2(side, t), at = U2;
""" % {"half": BAKED_HALF_M, "tall": BAKED_TALL_M, "sod": SHAPE["sod_m"], "cuts": SHAPE["cuts"], "step": SHAPE["kind_step"]} + SHAPE["thatch"] + r"""
foot = (corner - 0.5) * %(sod)s / %(cuts)s;
t = 0.0;
} else {
""" % {"sod": SHAPE["sod_m"], "cuts": SHAPE["cuts"]} + SHAPE["body"] + r"""
}
Face = face.xzy;
Sheet = float3(sheet, d);
Look = look;
if (!grows) return root * 100.0 - WorldPos;
float3 off = float3(foot, rise + dot(foot, Slope)) * 100.0;
// The sward waves in long gusts, and parts round the walker's feet (docs/foliage-motion.mjs).
float v = Wind.z, stands = saturate(rise / 0.06);
float wave = sin(Time * 1.7 - dot(WorldPos.xy, Wind.xy) * 0.0035);
off.xy += Wind.xy * t * t * (0.35 * v + 0.45 * v * wave) * stands;
float2 from = root.xy * 100.0 - Walker.xy;
float press = (1.0 - smoothstep(Walker.w * 0.3, Walker.w, length(from))) * step(abs(root.z * 100.0 - Walker.z), 150.0);
off.xy += normalize(from + 0.0001) * press * t * 8.0;
if (!lies) off.z *= 1.0 - 0.8 * press;
return root * 100.0 + off - WorldPos;
"""

#: The strand there, and whether it is one (the page's fragment).
GRASS_COLOUR = r"""
float2 uv = Sheet.xy; float d = Sheet.z; float4 look = Look;
float4 ink = Texture2DSample(Ink, InkSampler, uv);
float2 px = fwidth(uv) * %(size)s;
// (A small picture of a tuft is mostly gaps: what counts as grass is let out as it shrinks.)
Seen = look.z < 0.0 ? step(smoothstep(%(near)s, %(far)s, d), frac(dot(floor(Parameters.SvPosition.xy), float2(0.7548777, 0.5698403))))
  : ink.a * (1.0 + 0.3 * max(0.0, log2(max(max(px.x, px.y), 1.0))));
float3 dye;
""" % {"size": float(SHAPE["sheet"]), "near": float(SHAPE["thatch_reach"][0]), "far": float(SHAPE["thatch_reach"][1])} + SHAPE["strand"] + f"dye *= {SHAPE['in_unreal']};" + r"""
// (Little of it: at more, a low sun turned a whole lawn lime.)
Through = dye * float3(0.8, 1.0, 0.5) * 0.2 * saturate(look.z);
return dye;
"""


def write_sod(path: Path, blades: int) -> Path:
    """The first ``blades`` tufts of the pattern, over the thatch where the level has it, as glTF (metres, y
    up), each point carrying which side and how far up, its rank and its numbers in five UV sets."""
    position, normal, uv, index = [], [], [[] for _ in range(6)], []

    def stand(rank, x, z, s0, s1, s2, s3, o0, o1, o2, points, faces):
        base = len(position)
        for side, t in points:
            position.append((x + side * BAKED_HALF_M, t * BAKED_TALL_M, z))
            normal.append((0.0, 1.0, 0.0))
            for k, pair in enumerate(((side, t), (rank, o2), (x, z), (s0, s1), (s2, s3), (o0, o1))):
                uv[k].append((float(pair[0]), float(pair[1])))
        index.extend(base + f for f in faces)
    for rank, row in enumerate(SHAPE["blades"][:blades]):
        stand(rank, *row[:9], POINTS, FACES)
    if next(level for level in SHAPE["levels"] if level["blades"] == blades)["thatch"]:
        for x, z in SHAPE["squares"]:
            stand(-1, x, z, 0, 0, 0, 0, 0, 0, 0, SQUARE, SQUARE_FACES)
    blob, views, accessors = b"", [], []

    def add(values, kind, ctype=5126, target=34962):
        nonlocal blob
        flat = [c for v in values for c in (v if isinstance(v, tuple) else (v,))]
        data = struct.pack(f"<{len(flat)}{'f' if ctype == 5126 else 'H'}", *flat)
        while len(blob) % 4:
            blob += b"\0"
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target})
        blob += data
        acc = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(values), "type": kind}
        if kind == "VEC3":
            acc["min"] = [min(v[i] for v in values) for i in range(3)]
            acc["max"] = [max(v[i] for v in values) for i in range(3)]
        accessors.append(acc)
        return len(accessors) - 1
    attrs = {"POSITION": add(position, "VEC3"), "NORMAL": add(normal, "VEC3"),
             **{f"TEXCOORD_{k}": add(uv[k], "VEC2") for k in range(6)}}
    faces = add(index, "SCALAR", 5123, 34963)
    name = path.stem
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({
        "asset": {"version": "2.0", "generator": "kerbside grass_setup.py"}, "scenes": [{"nodes": [0]}], "scene": 0,
        "nodes": [{"mesh": 0, "name": name}],
        "materials": [{"name": "grass", "doubleSided": True, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 1}}],
        "meshes": [{"name": name, "primitives": [{"attributes": attrs, "indices": faces, "material": 0}]}],
        "accessors": accessors, "bufferViews": views,
        "buffers": [{"byteLength": len(blob), "uri": "data:application/octet-stream;base64," + base64.b64encode(blob).decode()}]}))
    return path


def ensure_picture():
    """The sheet of tufts as a texture, its smaller copies as full of grass as itself."""
    import foliage_setup as foliage  # noqa: PLC0415
    texture = foliage._load(f"{FOLDER}/{PICTURE}")
    if texture:
        return kept_whole(texture)
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(picture_file())), ("destination_path", FOLDER), ("destination_name", PICTURE),
                       ("automated", True), ("replace_existing", True), ("save", True)):
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    texture = foliage._load(f"{FOLDER}/{PICTURE}")
    if not texture:
        raise RuntimeError(f"the grass picture did not import: {picture_file()}")
    texture.set_editor_property("srgb", True)
    unreal.EditorAssetLibrary.save_loaded_asset(texture, only_if_is_dirty=False)
    return kept_whole(texture)


def kept_whole(texture):
    """The sheet always in memory at its full size (1.3 MB). Streamed, its small copies were drawn
    under the feet of whoever began on grass, and blades came out as broad leaves (2026-12-27)."""
    if not texture.get_editor_property("never_stream"):
        texture.set_editor_property("never_stream", True)
        unreal.EditorAssetLibrary.save_loaded_asset(texture, only_if_is_dirty=False)
    return texture


def ensure_material(mpc):
    import foliage_setup as foliage  # noqa: PLC0415
    import skins  # noqa: PLC0415 (needs the editor's unreal)
    path = f"{FOLDER}/{MATERIAL}"
    mat = foliage._load(path)
    if mat:
        return mat
    mel = unreal.MaterialEditingLibrary
    mat = foliage._tools().create_asset(MATERIAL, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    for prop, value in (("two_sided", True), ("used_with_instanced_static_meshes", True), ("tangent_space_normal", False), ("blend_mode", unreal.BlendMode.BLEND_MASKED), ("opacity_mask_clip_value", 0.5),
                        ("shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)):
        mat.set_editor_property(prop, value)

    def node(cls, x, y, **settings):
        made = mel.create_material_expression(mat, cls, x, y)
        for key, value in settings.items():
            made.set_editor_property(key, value)
        return made
    ports = {f"U{k}": node(unreal.MaterialExpressionTextureCoordinate, -1500, k * 80, coordinate_index=k) for k in range(6)}
    for k, name in enumerate(SOD_DATA):
        ports[name] = node(unreal.MaterialExpressionPerInstanceCustomData, -1500, 520 + k * 80, data_index=k,
                           const_default_value=(65535.0, 1.0, 0.6, 0.0, 0.0, 0.0)[k])
    ports["Wind"] = node(unreal.MaterialExpressionCollectionParameter, -1500, 1040, collection=mpc, parameter_name="Wind")
    ports["Walker"] = node(unreal.MaterialExpressionCollectionParameter, -1500, 1120, collection=mpc, parameter_name="Walker")
    ports["Time"] = node(unreal.MaterialExpressionTime, -1500, 1200)
    ports["WorldPos"] = node(unreal.MaterialExpressionWorldPosition, -1500, 1280,
                             world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_EXCLUDE_ALL_SHADER_OFFSETS)
    ports["Eye"] = node(unreal.MaterialExpressionCameraPositionWS, -1500, 1360)
    blade = skins.custom(mat, GRASS_WPO, list(ports), returns="3", outputs={"Face": "3", "Sheet": "3", "Look": "4"},
                         at=(-900, 400), description="Kerbside grass blade")
    for name, source in ports.items():
        if not mel.connect_material_expressions(source, "", blade, name):
            raise RuntimeError(f"grass material: {name} would not connect")
    mel.connect_material_property(blade, "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET)
    carried = {}
    for k, name in enumerate(("Face", "Sheet", "Look")):
        carried[name] = node(unreal.MaterialExpressionVertexInterpolator, -600, 500 + k * 120)
        if not mel.connect_material_expressions(blade, name, carried[name], ""):
            raise RuntimeError(f"grass material: {name} would not carry")
    colour = skins.custom(mat, GRASS_COLOUR, ["Sheet", "Look", "Ink"], returns="3", outputs={"Through": "3", "Seen": "1"}, at=(-300, 0),
                          description="Kerbside grass colour")
    ink = node(unreal.MaterialExpressionTextureObject, -600, -100, texture=ensure_picture())
    if not mel.connect_material_expressions(ink, "", colour, "Ink"):
        raise RuntimeError("grass material: the picture would not connect")
    for name in ("Sheet", "Look"):
        mel.connect_material_expressions(carried[name], "", colour, name)
    mel.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(colour, "Through", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)
    mel.connect_material_property(colour, "Seen", unreal.MaterialProperty.MP_OPACITY_MASK)
    # (Lit as a sward is, from above, whichever side of a blade is seen: no two-sided sign.)
    mel.connect_material_property(carried["Face"], "", unreal.MaterialProperty.MP_NORMAL)
    for value, prop, y in ((0.96, unreal.MaterialProperty.MP_ROUGHNESS, 160), (0.12, unreal.MaterialProperty.MP_SPECULAR, 220)):
        mel.connect_material_property(node(unreal.MaterialExpressionConstant, -300, y, r=value), "", prop)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def ensure_grass(work: Path, mpc):
    """(the six sods, the material), made once."""
    import foliage_setup as foliage  # noqa: PLC0415
    names = [f"{SOD_MESH}_{level['blades']}" for level in SHAPE["levels"]]
    missing = [write_sod(work / f"{n}.gltf", level["blades"]) for n, level in zip(names, SHAPE["levels"])
               if not unreal.EditorAssetLibrary.does_directory_exist(f"{FOLDER}/{n}")]
    for file in missing:
        foliage._import([file], f"{FOLDER}/{file.stem}")
    meshes = []
    for name in names:
        found = [unreal.EditorAssetLibrary.load_asset(a) for a in unreal.EditorAssetLibrary.list_assets(f"{FOLDER}/{name}", recursive=True)]
        mesh = next((m for m in found if isinstance(m, unreal.StaticMesh)), None)
        if mesh is None:
            raise RuntimeError(f"the grass sod {name} did not import")
        # (Every blade is moved by its material: no Nanite, no simpler level of the engine's own.)
        unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, False, 0, False, True)
        meshes.append(mesh)
    return meshes, ensure_material(mpc)


def plant(actors, tile: dict, export_dir: Path, grass) -> int:
    """The grass field of a tile, with its sods; how many it holds."""
    entry = tile.get("grass")
    if not entry or not grass or not str(entry["file"]).endswith(".sods"):
        return 0
    meshes, material = grass
    field = actors.spawn_actor_from_class(unreal.KerbsideGrassField, unreal.Vector(0, 0, 0))
    field.set_actor_label(f"Kerbside grass {tile['ix']},{tile['iz']}")
    field.set_folder_path("Kerbside/Grass")
    held = field.plant_sods(meshes, [level["to"] * 100.0 for level in SHAPE["levels"]], material, str(export_dir / entry["file"]))
    if held != entry["count"]:
        raise RuntimeError(f"grass {entry['file']}: {held} sods held of {entry['count']}")
    return held
