"""The player's own body and everything they can wear (docs/219-player.md), made by tools/people/player_glb.py.

Imports, from the folder in ``KERBSIDE_PLAYER`` (ready/ and low/), into ``/Game/KerbsideRuntime/Player``:
``<sex>_player_01/Body`` with its movements beside it and its shapes, ``<sex>_player_01/P_<piece>`` each piece on the same
skeleton, ``Pictures/`` and ``Looks/``. KerbsidePerson.cpp puts them together and sets the shapes and the colours.
The bodies are Epic's through Humanoit: never in the repository, the store or a web page, only in the packed game.

Run:  UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script=player_setup.py
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Player"
LOOKS, PICTURES = f"{FOLDER}/Looks", f"{FOLDER}/Pictures"
SOURCE_TAG = "KerbsidePlayer"
#: Coarser cuts: how much of the triangles, from what share of the screen's height. Yours is drawn by the first two; another
#: player is never drawn finer than the second (KerbsidePerson.cpp).
LODS = {"body": ((1.0, 1.0), (0.4, 0.55), (0.15, 0.2), (0.05, 0.07)), "hair": ((1.0, 1.0), (0.35, 0.5), (0.12, 0.2), (0.04, 0.07)),
        "fuzz": ((1.0, 1.0), (0.25, 0.5), (0.06, 0.22), (0.02, 0.07)), "piece": ((1.0, 1.0), (0.5, 0.45), (0.2, 0.2), (0.07, 0.07))}
#: The largest side a picture is kept at, by the end of its name.
SIZES = {"skin_light": 4096, "skin_young": 4096, "skin_deep": 2048, "skin_old": 4096, "skin_life": 2048, "growth": 1024,
         "body_light": 2048, "body_deep": 2048, "body_n": 2048, "body_life": 1024, "teeth_c": 1024, "eyes": 1024, "hair": 2048,
         "c": 1024, "n": 2048, "life": 1024}
NUMBERS, RELIEFS = ("skin_life", "body_life", "life", "growth"), ("skin_young", "skin_old", "body_n", "n")

#: A tone anywhere between the lightest and the deepest skin: the two pictures, brought to the tone that was chosen by what each is on
#: average (so the lips, the cheeks and the knuckles keep their place in it); spots with the sun and the years; and
#: what was shaved this morning, in the hair's colour.
SKIN_HLSL = r"""
float3 Mean = lerp(MeanLight, MeanDeep, Depth);
float3 C = lerp(Light, Deep, Depth) * Tone / max(Mean, 0.004);
C *= lerp(1.0, lerp(float3(1.0, 1.0, 1.0), float3(0.74, 0.58, 0.48), 0.9), saturate(Life.b * (Freckles + 0.55 * Age * Age)));
float L = dot(C, float3(0.3, 0.6, 0.1));
C = lerp(C, L * float3(1.06, 1.0, 0.94), 0.16 * Age);
float Cut = saturate(Growth.r * Scalp + max(Growth.g * Beard, max(Growth.b * Goatee, Growth.a * Moustache)));
float Dot = frac(sin(dot(floor(UV * 1500.0), float2(12.9898, 78.233))) * 43758.5453);
float Px = max(fwidth(UV.x), fwidth(UV.y)) * 1500.0;
Cut *= lerp(0.45 + 0.75 * smoothstep(0.35, 0.75, Dot), 0.86, smoothstep(0.35, 1.2, Px));
float Face = saturate(Growth.g + Growth.b + Growth.a - Growth.r);
C = lerp(C, lerp(HairColour, BeardColour, Face) * 0.42 + C * 0.10, saturate(Cut));
return C;
"""
RELIEF_HLSL = r"""
float3 N = lerp(Young, Old, saturate(Age));
return normalize(float3(N.xy, max(N.z, 0.05)));
"""
#: The pores the city's people have; but what they add at the edge of a face is white, and showed as a rim on dark skin.
PORES_EDGE = ("Down * 0.045 * lerp(Base, float3(1.0, 0.93, 0.86), 0.35)", "Down * 0.07 * Base")
#: (The engine lets a surface this dull shine fully at its edge; below about 0.25 it does so less and less.)
SHINE_HLSL = "return lerp(0.30, 0.05, pow(1.0 - saturate(dot(N, V)), 2.0));"
#: The skin under a garment is let go of (its points say which garments cover it), so that no arm comes through a sleeve.
HIDE_HLSL = r"""
// (Three of the four come in as a colour does, bent; the last one straight.)
Under.rgb = Under.rgb <= 0.04045 ? Under.rgb / 12.92 : pow(max((Under.rgb + 0.055) / 1.055, 0.0001), 2.4);
// (The larger, not the sum: where a top's hem lies over a waistband each alone is near its edge, and together they cut the skin one looks at.)
float4 By = Under * HideA;
float H = max(max(max(By.r, By.g), max(By.b, By.a)), More.y * HideB.g);
return H > HideAt ? 0.0 : 1.0;
"""
#: Under a skirt or a dress it stays, for one sees up it when its owner sits; but it is cloth there, close shorts.
SHORTS_HLSL = r"""
Under.rgb = Under.rgb <= 0.04045 ? Under.rgb / 12.92 : pow(max((Under.rgb + 0.055) / 1.055, 0.0001), 2.4);
float Hung = max(More.x * HideB.r, Dress.x * HideB.b);
float On = Hung > 0.02 && Hung + dot(Under, HideA) > HideAt ? 1.0 : 0.0;
RoughOut = lerp(Rough, 0.9, On);
return lerp(Base, Worn, On);
"""
#: And it lies so much deeper there (cm), or hips came through a skirt at every step; half a centimeter under all else, or it came through
#: waistbands and close sleeves in patches. Nothing at a hem, more the further in. (player_fit.py counts with the same: DEEPER)
DEEPER_HLSL = r"""
Under.rgb = Under.rgb <= 0.04045 ? Under.rgb / 12.92 : pow(max((Under.rgb + 0.055) / 1.055, 0.0001), 2.4);
float4 By = Under * HideA;
float H = max(max(max(By.r, By.g), max(By.b, By.a)), More.y * HideB.g);
return -N * max(2.5 * saturate(2.0 * max(More.x * HideB.r, Dress.x * HideB.b)), 0.5 * saturate(4.0 * H));
"""
PIECE_HLSL = r"""
float3 Dye = Whose.r >= Whose.g ? Main : Under;
float3 C = Base * 1.38;
C = lerp(C, C * Dye, saturate(Life.b * 1.02));
// (Its inside: the same cloth, a little darker; the light does the rest. At less than half a fold under an arm read as a slit. Blue: a hood or a collar, turned over.)
return Side < 0 && Whose.b < 0.5 ? C * 0.75 : C;
"""
SHADE_HLSL = "return lerp(0.55, 1.0, saturate(Life.r));"
HAIR_HLSL = r"""
float Each = saturate(Point.g * 1.05);
float3 C = Colour * (0.72 + 0.50 * Each) * (0.74 + 0.36 * Strand.g);
return C;
"""


def pictures(sex: str, low: Path) -> list[Path]:
    """Every picture the import takes for one sex: the skin's, and its pieces' (c, n, life, hair)."""
    return [p for p in sorted([*low.glob(f"{sex}.*.png"), *low.glob(f"{sex}-*.png")]) if p.stem.split(".", 1)[1] in SIZES]


def piece_of(stem: str) -> tuple[str, str]:
    """("female", "BeardShort") of ``female__BeardShort``."""
    sex, piece = stem.split("__", 1)
    return sex, piece


def kind_of(piece: str, book: dict) -> str:
    """Which cuts a piece gets: hair, fuzz (brows and beards) or cloth."""
    return "hair" if piece in book["hair"] else "fuzz" if piece in book["brows"] or piece in book["beards"] else "piece"


def _lib():
    return unreal.EditorAssetLibrary


def _load(path: str):
    return _lib().load_asset(path) if _lib().does_asset_exist(path) else None


def _print(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def picture(path: Path):
    """One picture, brought in when it is new or has changed."""
    what = path.stem.split(".", 1)[1]
    name = "T_" + path.stem.replace(".", "_").replace("-", "_")
    there, mark = _load(f"{PICTURES}/{name}"), _print(path)
    if there and _lib().get_metadata_tag(there, SOURCE_TAG) == mark:
        return there
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(path)), ("destination_path", PICTURES), ("destination_name", name), ("automated", True), ("replace_existing", True), ("save", False)):
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    t = _load(f"{PICTURES}/{name}")
    if t is None:
        raise RuntimeError(f"Kerbside player: {path.name} did not come in")
    c = unreal.TextureCompressionSettings
    t.set_editor_property("compression_settings", c.TC_NORMALMAP if what in RELIEFS else c.TC_BC7)
    t.set_editor_property("srgb", what not in NUMBERS + RELIEFS)
    t.set_editor_property("max_texture_size", SIZES[what])
    if what in RELIEFS:                       # (glTF's green is up)
        t.set_editor_property("flip_green_channel", True)
    _lib().set_metadata_tag(t, SOURCE_TAG, mark)
    _lib().save_loaded_asset(t, only_if_is_dirty=False)
    return t


def master(kind: str, sample: dict):
    """M_KerbsidePlayer_<kind>; ``sample``: pictures of the right sort for its parameters to start as."""
    import material_flags
    import people_setup
    import skins
    path = f"{LOOKS}/M_KerbsidePlayer_{kind}"
    pores_hlsl = people_setup.PORES_HLSL.replace(*PORES_EDGE)
    code = {"skin": SKIN_HLSL + RELIEF_HLSL + HIDE_HLSL + SHORTS_HLSL + DEEPER_HLSL + pores_hlsl + SHINE_HLSL, "piece": PIECE_HLSL + SHADE_HLSL, "hair": HAIR_HLSL, "fuzz": HAIR_HLSL + "2", "eyes": "4", "teeth": "1"}[kind] + VERSION
    mark, found = hashlib.sha256(code.encode()).hexdigest()[:16], _load(path)
    if found and _lib().get_metadata_tag(found, SOURCE_TAG) == mark:
        return found
    mel = unreal.MaterialEditingLibrary
    if found:
        mel.delete_all_material_expressions(found)
    mat = found or unreal.AssetToolsHelpers.get_asset_tools().create_asset(path.rsplit("/", 1)[1], LOOKS, unreal.Material, unreal.MaterialFactoryNew())
    mat.set_editor_property("two_sided", kind in ("piece", "hair", "fuzz"))
    prop, sampler = unreal.MaterialProperty, unreal.MaterialSamplerType
    y = [0]

    def node(cls, **values):
        y[0] += 130
        n = mel.create_material_expression(mat, cls, -1100, y[0])
        for k, v in values.items():
            n.set_editor_property(k, v)
        return n

    def tex(name: str, what: str):
        return node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name=name, texture=sample[what],
                    sampler_type=sampler.SAMPLERTYPE_NORMAL if what in RELIEFS else sampler.SAMPLERTYPE_LINEAR_COLOR if what in NUMBERS else sampler.SAMPLERTYPE_COLOR)

    def number(name: str, value: float = 0.0):
        return node(unreal.MaterialExpressionScalarParameter, parameter_name=name, default_value=value)

    def colour(name: str, *value):
        return node(unreal.MaterialExpressionVectorParameter, parameter_name=name, default_value=unreal.LinearColor(*value))

    def custom(hlsl: str, ports: dict, returns: str = "3", outputs: dict | None = None):
        y[0] += 60
        n = skins.custom(mat, hlsl, list(ports), returns=returns, outputs=outputs, at=(-500, y[0]), description="Kerbside player")
        for pin, (source, out) in ports.items():
            if not mel.connect_material_expressions(source, out, n, pin):
                raise RuntimeError(f"Kerbside player: {kind}'s {pin} did not connect")
        return n

    def give(n, out, to):
        if not mel.connect_material_property(n, out, to):
            raise RuntimeError(f"Kerbside player: {kind} gave nothing to {to}")

    def constant(v: float, to):
        give(node(unreal.MaterialExpressionConstant, r=v), "", to)
    if kind == "skin":
        mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_SUBSURFACE_PROFILE)
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
        uv, age = node(unreal.MaterialExpressionTextureCoordinate), number("Age")
        life = tex("Life", "skin_life")
        growth = tex("Growth", "growth")
        tone = custom(SKIN_HLSL, {"Light": (tex("Light", "skin_light"), "RGB"), "Deep": (tex("Deep", "skin_deep"), "RGB"), "Life": (life, "RGB"), "Growth": (growth, "RGBA"), "UV": (uv, ""),
                                  "MeanLight": (colour("MeanLight", .69, .33, .2, 1), ""), "MeanDeep": (colour("MeanDeep", .155, .058, .028, 1), ""), "Tone": (colour("Tone", .55, .28, .17, 1), ""),
                                  "Depth": (number("Depth", .2), ""), "Age": (age, ""), "Freckles": (number("Freckles"), ""), "HairColour": (colour("HairColour", .05, .03, .02, 1), ""),
                                  "BeardColour": (colour("BeardColour", .05, .03, .02, 1), ""), "Scalp": (number("Scalp"), ""), "Beard": (number("Beard"), ""), "Goatee": (number("Goatee"), ""), "Moustache": (number("Moustache"), "")})
        relief = custom(RELIEF_HLSL, {"Young": (tex("Young", "skin_young"), "RGB"), "Old": (tex("Old", "skin_old"), "RGB"), "Age": (age, "")})
        carried = node(unreal.MaterialExpressionVertexInterpolator)
        mel.connect_material_expressions(node(unreal.MaterialExpressionPreSkinnedPosition), "", carried, "")
        pores = custom(pores_hlsl, {"Base": (tone, ""), "Relief": (relief, ""), "Life": (life, "RGB"), "P": (carried, ""), "UV": (uv, ""),
                                                 "N": (node(unreal.MaterialExpressionVertexNormalWS), ""), "V": (node(unreal.MaterialExpressionCameraVectorWS), "")}, outputs={"NormalOut": "3", "RoughOut": "1"})
        under = node(unreal.MaterialExpressionVertexColor)
        whole = node(unreal.MaterialExpressionAppendVector)
        mel.connect_material_expressions(under, "", whole, "A")
        mel.connect_material_expressions(under, "A", whole, "B")
        hide_a = colour("HideA", 0, 0, 0, 0)
        more, dress = (node(unreal.MaterialExpressionTextureCoordinate, coordinate_index=k) for k in (1, 2))
        hide_b, hide_at = colour("HideB", 0, 0, 0, 0), number("HideAt", .5)
        shown = custom(HIDE_HLSL, {"Under": (whole, ""), "More": (more, ""), "HideA": (hide_a, "RGBA"), "HideB": (hide_b, ""), "HideAt": (hide_at, "")}, "1")
        shorts = custom(SHORTS_HLSL, {"Base": (pores, ""), "Rough": (pores, "RoughOut"), "Under": (whole, ""), "HideA": (hide_a, "RGBA"), "More": (more, ""), "Dress": (dress, ""), "HideB": (hide_b, ""), "HideAt": (hide_at, ""), "Worn": (colour("Worn", .03, .03, .035, 1), "")}, outputs={"RoughOut": "1"})
        give(shorts, "", prop.MP_BASE_COLOR)
        give(pores, "NormalOut", prop.MP_NORMAL)
        give(shorts, "RoughOut", prop.MP_ROUGHNESS)
        give(life, "R", prop.MP_AMBIENT_OCCLUSION)
        give(shown, "", prop.MP_OPACITY_MASK)
        give(custom(DEEPER_HLSL, {"N": (node(unreal.MaterialExpressionVertexNormalWS), ""), "Under": (whole, ""), "HideA": (hide_a, "RGBA"), "More": (more, ""), "Dress": (dress, ""), "HideB": (hide_b, "")}), "", prop.MP_WORLD_POSITION_OFFSET)
        give(custom(SHINE_HLSL, {"N": (node(unreal.MaterialExpressionVertexNormalWS), ""), "V": (node(unreal.MaterialExpressionCameraVectorWS), "")}, "1"), "", prop.MP_SPECULAR)
    elif kind == "piece":
        life = tex("Life", "life")
        give(custom(PIECE_HLSL, {"Base": (tex("Picture", "c"), "RGB"), "Life": (life, "RGB"), "Whose": (node(unreal.MaterialExpressionVertexColor), ""),
                                 "Main": (colour("Main", .5, .5, .5, 1), ""), "Under": (colour("Under", .8, .8, .8, 1), ""), "Side": (node(unreal.MaterialExpressionTwoSidedSign), "")}), "", prop.MP_BASE_COLOR)
        give(tex("Relief", "n"), "RGB", prop.MP_NORMAL)
        give(life, "G", prop.MP_ROUGHNESS)
        # (Never black: at the finer steps of picture quality it is all the light there is in the shade.)
        give(custom(SHADE_HLSL, {"Life": (life, "RGB")}, "1"), "", prop.MP_AMBIENT_OCCLUSION)
        constant(0.22, prop.MP_SPECULAR)
    elif kind in ("hair", "fuzz"):
        if kind == "hair":
            mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
            mat.set_editor_property("opacity_mask_clip_value", 0.35)
            mat.set_editor_property("dithered_lod_transition", True)
            strand = tex("Picture", "hair")
            # (Under a hat: what would come through its crown is not drawn.)
            carried = node(unreal.MaterialExpressionVertexInterpolator)
            mel.connect_material_expressions(node(unreal.MaterialExpressionPreSkinnedPosition), "", carried, "")
            give(custom("return P.z < HatAt ? Shown : 0.0;", {"P": (carried, ""), "Shown": (strand, "A"), "HatAt": (number("HatAt", 1000), "")}, "1"), "", prop.MP_OPACITY_MASK)
        else:
            strand = node(unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(.5, .5, .5, 1))
        give(custom(HAIR_HLSL, {"Strand": (strand, "RGB" if kind == "hair" else ""), "Point": (node(unreal.MaterialExpressionVertexColor), ""), "Colour": (colour("HairColour", .05, .03, .02, 1), "")}), "", prop.MP_BASE_COLOR)
        constant(0.55, prop.MP_ROUGHNESS)
        constant(0.16 if kind == "hair" else 0.06, prop.MP_SPECULAR)
    elif kind == "eyes":
        eye = tex("Picture", "eyes")
        give(custom("return lerp(Eye.rgb * 0.6, Eye.rgb * EyeColour * 2.6, Eye.a);", {"Eye": (eye, "RGBA"), "EyeColour": (colour("EyeColour", .25, .13, .06, 1), "")}), "", prop.MP_BASE_COLOR)
        constant(0.10, prop.MP_ROUGHNESS)
        constant(0.45, prop.MP_SPECULAR)
    else:
        give(tex("Picture", "teeth_c"), "RGB", prop.MP_BASE_COLOR)
        constant(0.28, prop.MP_ROUGHNESS)
        constant(0.4, prop.MP_SPECULAR)
    material_flags.mark(mat, ("skeletal_mesh", "morph_targets"))
    # (While its nodes are joined the engine compiles it half made and says it failed: only what it says after this line counts.)
    unreal.log_warning(f"KERBSIDE LOOK {kind}: joined")
    mel.recompile_material(mat)
    _lib().set_metadata_tag(mat, SOURCE_TAG, mark)
    _lib().save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


VERSION = " 2"


def look(name: str, kind: str, sample: dict, textures: dict, colours: dict | None = None):
    """MI_<name>: a master in one part's own pictures."""
    mel, path = unreal.MaterialEditingLibrary, f"{LOOKS}/MI_{name}"
    mi = _load(path) or unreal.AssetToolsHelpers.get_asset_tools().create_asset(path.rsplit("/", 1)[1], LOOKS, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mel.set_material_instance_parent(mi, master(kind, sample))
    for k, t in textures.items():
        mel.set_material_instance_texture_parameter_value(mi, k, t)
    for k, c in (colours or {}).items():
        mel.set_material_instance_vector_parameter_value(mi, k, unreal.LinearColor(*c, 1))
    _lib().save_loaded_asset(mi, only_if_is_dirty=False)
    return mi


def cuts(mesh, kind: str) -> int:
    """The coarser cuts (LODS), as one asset of settings a kind: what a mesh has of its own cannot be written from here."""
    system, path = unreal.get_editor_subsystem(unreal.SkeletalMeshEditorSubsystem), f"{LOOKS}/Cuts_{kind}"
    mark, found = hashlib.sha256(repr(LODS[kind]).encode()).hexdigest()[:16], _load(path)
    if found is None:
        factory = unreal.DataAssetFactory()
        factory.set_editor_property("data_asset_class", unreal.SkeletalMeshLODSettings)
        found = unreal.AssetToolsHelpers.get_asset_tools().create_asset(path.rsplit("/", 1)[1], LOOKS, unreal.SkeletalMeshLODSettings, factory)
    if _lib().get_metadata_tag(found, SOURCE_TAG) != mark:
        rows = []
        for k, (share, screen) in enumerate(LODS[kind]):
            row, size, cut = unreal.SkeletalMeshLODGroupSettings(), unreal.PerPlatformFloat(), unreal.SkeletalMeshOptimizationSettings()
            size.set_editor_property("default", screen)
            row.set_editor_property("screen_size", size)
            row.set_editor_property("lod_hysteresis", 0.02)
            cut.set_editor_property("num_of_triangles_percentage", share)
            cut.set_editor_property("max_bones_per_vertex", 4 if k < 2 else 2)
            cut.set_editor_property("remap_morph_targets", True)
            row.set_editor_property("reduction_settings", cut)
            rows.append(row)
        found.set_editor_property("lod_groups", rows)
        _lib().set_metadata_tag(found, SOURCE_TAG, mark)
        _lib().save_loaded_asset(found, only_if_is_dirty=False)
    mesh.set_editor_property("lod_settings", found)
    if not system.regenerate_lod(mesh, len(LODS[kind]), False, False):
        raise RuntimeError(f"Kerbside player: {mesh.get_name()} has no coarser cuts")
    return system.get_lod_count(mesh)


def bring(path: Path, folder: str, called: str, skeleton=None):
    """A GLB as the skinned mesh ``folder/called`` (on ``skeleton``, if one is given): (the mesh, whether it is new)."""
    import people_setup
    lib, mark = _lib(), _print(path)
    mesh, come = _load(f"{folder}/{called}"), f"{folder}/In_{called}"
    if mesh and lib.get_metadata_tag(mesh, SOURCE_TAG) == mark:
        return mesh, False
    if mesh:
        raise RuntimeError(f"Kerbside player: an older {called} is there; run clear() before the editor")
    skeleton = skeleton or _load(f"{folder}/Skeleton")
    assets = people_setup._engine("/Interchange/Pipelines/DefaultGLTFAssetsPipeline")
    common = assets.get_editor_property("common_skeletal_meshes_and_animations_properties")
    meshes = assets.get_editor_property("mesh_pipeline")
    common.set_editor_property("skeleton", skeleton)
    meshes.set_editor_property("import_morph_targets", True)
    options = unreal.InterchangePipelineStackOverride()
    options.add_pipeline(assets)
    options.add_pipeline(people_setup._engine("/Interchange/Pipelines/DefaultGLTFPipeline"))
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(path)), ("destination_path", come), ("automated", True), ("replace_existing", True), ("save", True), ("options", options)):
        task.set_editor_property(key, value)
    try:
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    finally:
        common.set_editor_property("skeleton", None)
    mesh = next((a for a in (lib.load_asset(p) for p in lib.list_assets(come, recursive=True)) if isinstance(a, unreal.SkeletalMesh)), None)
    if mesh is None or (skeleton and mesh.get_editor_property("skeleton") != skeleton):
        raise RuntimeError(f"Kerbside player: {path.name} did not come in on the player's skeleton")
    for p in lib.list_assets(come, recursive=True):
        asset = lib.load_asset(p)
        own = asset.get_path_name().split(".")[0]
        if asset == mesh:
            lib.rename_asset(own, f"{folder}/{called}")
        elif isinstance(asset, unreal.AnimSequence) and (clip := people_setup.clip_of(asset.get_name())) and not lib.does_asset_exist(f"{folder}/{clip}"):
            lib.rename_asset(own, f"{folder}/{clip}")
        elif isinstance(asset, unreal.Skeleton) and not skeleton:
            lib.rename_asset(own, f"{folder}/Skeleton")
    return _load(f"{folder}/{called}"), True


def dress(mesh, looks: dict) -> None:
    """Each part in the look its material's name asks for; the imported ones are thrown away."""
    slots, old = [], []
    for slot in mesh.get_editor_property("materials"):
        slot = slot.copy()
        was = slot.get_editor_property("material_interface")
        label = next((k for k in sorted(looks, key=len, reverse=True) if str(slot.get_editor_property("material_slot_name")).startswith(k) or (was and was.get_name().startswith(k))), None)
        if label is None:
            raise RuntimeError(f"Kerbside player: no look for {slot.get_editor_property('material_slot_name')} of {mesh.get_name()}")
        old.append(was)
        slot.set_editor_property("material_interface", looks[label])
        slots.append(slot)
    mesh.set_editor_property("materials", slots)
    _lib().save_loaded_asset(mesh, only_if_is_dirty=False)
    for was in old:
        if was and "/Looks/" not in was.get_path_name() and FOLDER in was.get_path_name():
            _lib().delete_asset(was.get_path_name().split(".")[0])


def settle(mesh, path: Path, kind: str) -> dict:
    """The coarser cuts, then the mark that says it is all done."""
    system = unreal.get_editor_subsystem(unreal.SkeletalMeshEditorSubsystem)
    levels = cuts(mesh, kind)
    shapes = len(mesh.get_editor_property("morph_targets"))
    _lib().set_metadata_tag(mesh, SOURCE_TAG, _print(path))
    _lib().save_loaded_asset(mesh, only_if_is_dirty=False)
    return {"mesh": mesh.get_path_name(), "shapes": shapes, "levels": levels, "points": [system.get_num_verts(mesh, k) for k in range(levels)]}


def note(source: Path, path: Path) -> None:
    file = source / "in.json"
    had = json.loads(file.read_text()) if file.is_file() else {}
    file.write_text(json.dumps({**had, path.stem: _print(path)}, indent=1))


def clear(source: Path, content: Path) -> None:
    """Before the editor (python3 player_setup.py <source> <Content>): the files of pieces that are to come in anew. From inside, an old
    mesh could not be taken away: it stays under its name."""
    import shutil
    had = json.loads((source / "in.json").read_text()) if (source / "in.json").is_file() else {}
    for body in sorted((source / "ready").glob("*_player_01.glb")):
        there = content / f"KerbsideRuntime/Player/{body.stem}"
        if there.is_dir() and had.get(body.stem) != _print(body):        # (new joints: its moves hold the old ones' places)
            shutil.rmtree(there)
            print("all anew:", body.stem)
    for glb in sorted((source / "ready").glob("*.glb")):
        sex, piece = glb.stem.split("__") if "__" in glb.stem else (glb.stem.split("_")[0], "")
        there = content / f"KerbsideRuntime/Player/{sex}_player_01/{'P_' + piece if piece else 'Body'}.uasset"
        if there.is_file() and had.get(glb.stem) != _print(glb):
            there.unlink()
            print("anew:", glb.stem)


def import_player(source: Path) -> dict:
    import people_setup
    book = json.loads((source / "player.json").read_text())
    low, ready, lib, out = source / "low", source / "ready", _lib(), {}
    for sex in ("female", "male"):
        person = f"{sex}_player_01"
        if not (ready / f"{person}.glb").is_file():
            continue
        t = {}
        for p in pictures(sex, low):
            owner, what = p.stem.split(".", 1)
            t.setdefault(owner.split("-", 1)[1] if "-" in owner else "", {})[what] = picture(p)
        own = t[""]
        some = next(v for k, v in t.items() if "c" in v)
        sample = {**own, **some, "hair": next(v["hair"] for v in t.values() if "hair" in v)}
        tone = json.loads((low / f"{sex}.skin.json").read_text())
        means = {"MeanLight": tone["light"], "MeanDeep": tone["deep"]}
        black = people_setup._engine("/Engine/EngineResources/Black")
        looks = {
            "human_skin": look(f"{sex}_skin", "skin", sample, {"Light": own["skin_light"], "Deep": own["skin_deep"], "Young": own["skin_young"], "Old": own["skin_old"], "Life": own["skin_life"], "Growth": own["growth"]}, means),
            "human_body": look(f"{sex}_body", "skin", sample, {"Light": own["body_light"], "Deep": own["body_deep"], "Young": own["body_n"], "Old": own["body_n"], "Life": own["body_life"], "Growth": black}, means),
            "human_eyes": look(f"{sex}_eyes", "eyes", sample, {"Picture": own["eyes"]}), "human_teeth": look(f"{sex}_teeth", "teeth", sample, {"Picture": own["teeth_c"]}),
            "human_lash": look(f"{sex}_fuzz", "fuzz", sample, {}), "human_fuzz": look(f"{sex}_fuzz", "fuzz", sample, {})}
        folder = f"{FOLDER}/{person}"
        path = ready / f"{person}.glb"
        mesh, new = bring(path, folder, "Body")
        if new:
            dress(mesh, looks)
            lib.delete_directory(f"{folder}/In_Body")
            out[person] = settle(mesh, path, "body")
            note(source, path)
        skeleton = mesh.get_editor_property("skeleton")
        for path in sorted(ready.glob(f"{sex}__*.glb")):
            _, piece = piece_of(path.stem)
            part, new = bring(path, folder, f"P_{piece}", skeleton)
            if not new:
                continue
            kind, mine = kind_of(piece, book), t.get(piece, {})
            if kind == "hair":
                worn = {"human_hair": look(f"{sex}_{piece}", "hair", sample, {"Picture": mine["hair"]})}
            elif kind == "fuzz":
                worn = {"human_fuzz": looks["human_fuzz"]}
            else:
                worn = {"human_piece": look(f"{sex}_{piece}", "piece", sample, {"Picture": mine["c"], "Relief": mine["n"], "Life": mine["life"]})}
            dress(part, worn)
            lib.delete_directory(f"{folder}/In_P_{piece}")
            out[path.stem] = settle(part, path, kind)
            note(source, path)
        # What is no longer in the book goes: a piece, its look, its pictures.
        named = {k for group in ("clothes", "brows", "beards", "hair") for k in book[group]}
        for where, start in ((folder, "P_"), (LOOKS, f"MI_{sex}_"), (PICTURES, f"T_{sex}_")):
            for p in lib.list_assets(where, recursive=False):
                called = p.rsplit("/", 1)[1].split(".")[0]
                owner = called[len(start):].split("_")[0]
                if called.startswith(start) and owner[:1].isupper() and owner not in named:
                    lib.delete_asset(p.split(".")[0])
    # The moves the city's people were given later (crime_models.mjs clips, work), on the player's own joints.
    import crime_setup
    import work_setup
    people_setup.FOLDER = crime_setup.FOLDER = FOLDER
    for folder, moves in (("clips", crime_setup.MOVES), ("work", work_setup.MOVES)):
        if (ready / folder).is_dir():
            unreal.log_warning(f"KERBSIDE PLAYER {folder}: {crime_setup.import_clips(ready / folder, moves)}")
    if out:
        report = Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/player.json"
        report.parent.mkdir(parents=True, exist_ok=True)
        report.write_text(json.dumps(out, indent=1))
    for name, told in out.items():
        unreal.log_warning(f"KERBSIDE PLAYER {name}: {told['shapes']} shapes, points {told['points']}")
    return out


if __name__ == "__main__" and unreal is not None:
    import_player(Path(os.environ["KERBSIDE_PLAYER"]))
elif __name__ == "__main__":
    clear(Path(sys.argv[1]), Path(sys.argv[2]))
