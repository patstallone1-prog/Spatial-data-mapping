"""The live city's people in the app's own bodies (build_crowd_outfits.mjs), not Epic's mannequins.

Imports each outfit (``build/unreal-crowd/<sex>_<nn>.glb``: the app's MakeHuman body dressed,
with its Idle, Walk and Run clips and the page's step turns) into ``/Game/KerbsideRuntime/People/<name>/`` and names its
clips ``Idle``, ``Walk``, ``Run``, ``TurnLeft`` and ``TurnRight`` there, which AKerbsideLiveCity plays (a body with its own
clips walks on them; a mannequin keeps the walker's animation Blueprint). Writes
``Saved/KerbsideValidation/people.json``; live_city_setup.write_config lists the bodies as the
live city's PeopleMeshes.

Run in the editor:  UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script=people_setup.py
(setup_world.py calls ``import_people()`` when it places the live city).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))      # (run by itself, its neighbours are not found otherwise)
try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUTFITS = Path(os.environ.get("KERBSIDE_CROWD_OUTFITS", ROOT / "build/unreal-crowd"))
#: The same people in Humanoit's bodies (tools/people, docs/168), worn in place of the outfit of the same
#: name when they are there. Kept by themselves: building the outfits again must not put the old ones back.
HUMANS = Path(os.environ.get("KERBSIDE_HUMANS", ROOT / "build/unreal-humans"))
FOLDER = "/Game/KerbsideRuntime/People"
CLIPS = ("Idle", "Walk", "Run", "TurnLeft", "TurnRight")
#: What else they do (build_crowd_outfits.mjs ACTS; server/live/play.mjs actOf asks for them by name).
ACTS = ("Sit", "Drive", "Talk", "Call", "FoldArms", "LeanWall", "Browse", "Interact", "Point", "Halt", "Radio", "Cuffing",
        "HandsUp", "Cuffed", "CuffedWalk", "WallSpread", "StretcherCarry", "StretcherLift", "Kneel", "CPR", "Push",
        "Fall", "LieHurt", "GetUp", "HitHead", "HitChest", "PunchCross", "PunchGuard")
#: The people's own masters, one a kind of part: glTF's stand-ins are the engine plugin's, which
#: cannot be marked for skinned meshes, and a game drew every person in the grey default instead.
LOOKS = f"{FOLDER}/Looks"
#: The one sheet of cloths (tools/people/fabrics.py), and who wears what cut from it (tools/people/wardrobe.json).
SHEET = Path(os.environ.get("KERBSIDE_WEAR", ROOT / "build/unreal-humans-wear"))
WARDROBE = ROOT / "tools/people/wardrobe.json"
#: People whose first outfit, Humanoit's own, stays in turn with the tailored ones.
OWN_TOO = ("female_04", "female_05", "female_06", "female_08")
#: Custom primitive data (KerbsideLiveCity.cpp Dye): where each colour a person is given starts.
DYE_TOP, DYE_LEGS, DYE_UNDER, DYE_HAIR, DYE_SKIN = 0, 4, 8, 12, 16
#: kind: (cut by its picture's alpha, two-sided, roughness, specular, sheen)
PARTS = {
    "skin": (False, False, 0.70, 0.30, 0.0),     # lit through (subsurface); dry (they shone like dolls)
    "eyes": (True, False, 0.12, 0.5, 0.0),
    "hair": (True, True, 0.46, 0.35, 0.0),
    "cloth": (False, True, 0.86, 0.25, 0.35),    # a nap that catches the light edge-on
    "shoes": (False, True, 0.5, 0.45, 0.0),
    # Humanoit's people (tools/people): one picture a kind, folds and pores in a second one (its normals).
    "human_skin": (False, False, 0.7, 0.30, 0.0),
    "human_eyes": (False, False, 0.08, 0.5, 0.0),
    "human_hair": (True, True, 0.62, 0.12, 0.0),   # (the strands' own colours are in their points)
    "human_cloth": (False, True, 0.84, 0.25, 0.0),
    "human_wear": (False, True, 0.86, 0.22, 0.0),  # everybody's tailored clothes: one sheet of cloths, dyed (fabrics.py)
}
#: Bodies' coarser cuts, for people further off: how much of the triangles, from what share of the
#: screen's height. There were none: someone 80 m away was drawn as finely as someone in your face.
LODS = ((1.0, 1.0), (0.5, 0.35), (0.22, 0.14), (0.08, 0.05))
#: The outfit file a body was imported from (its fingerprint), kept on the body.
SOURCE_TAG = "KerbsideOutfit"
#: Which kind an outfit's material is, by the part its name starts with (build_crowd_outfits.mjs).
PART_OF = {"skin": "skin", "head": "skin", "mouth": "skin", "eyes": "eyes", "hair": "hair", "eyebrows": "hair",
           "facial_hair": "hair", "shoes": "shoes",
           "human_skin": "human_skin", "human_eyes": "human_eyes", "human_hair": "human_hair", "human_cloth": "human_cloth", "human_wear": "human_wear"}


def part_kind(material_name: str) -> str:
    """The kind of part a material dresses: "top__male_casualsuit01" is cloth, "head__basemesh" skin."""
    return PART_OF.get(material_name.split("__")[0].lower(), "cloth")


def outfit_files(folder: Path = OUTFITS, humans: Path = HUMANS) -> list[Path]:
    """One body a person: Humanoit's where there is one, else the crowd's."""
    return [humans / p.name if (humans / p.name).is_file() else p for p in sorted(folder.glob("*_[0-9][0-9].glb"))]


def look_files(humans: Path = HUMANS) -> list[Path]:
    """The tailored outfits (female_03_2: the second outfit of female_03), the first of each person's before the rest."""
    return sorted(humans.glob("*_[0-9][0-9]_[0-9].glb"))


def linear(colour: str) -> tuple[float, float, float]:
    """"#rrggbb" as light."""
    v = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(round(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4, 4) for c in v)


def looks_lines(looks: list[dict]) -> list[str]:
    """The live city's PeopleLooks in its config: each outfit's body and the colours it is worn in."""
    def ink(c: str) -> str:
        r, g, b = linear(c)
        return f"(R={r},G={g},B={b},A=1)"
    out = ["!PeopleLooks=ClearArray"]
    for look in looks:
        ways = ",".join("(" + ",".join(f"{k}={ink(c)}" for k, c in zip(("Top", "Bottom", "Under"), w, strict=False)) + ")" for w in look["ways"])
        out.append(f'+PeopleLooks=(Person="{look["person"]}",Mesh="{look["mesh"]}"' + (f",Ways=({ways})" if ways else "") + ")")
    return out


def clip_of(name: str) -> str | None:
    """Which of the body's clips an imported animation is (Interchange names it after the clip,
    often with the mesh's name before it)."""
    low = name.lower()
    # (The longest first: a "CuffedWalk" ends in "Walk" too.)
    for clip in sorted(CLIPS + ACTS, key=len, reverse=True):
        if low == clip.lower() or low.endswith(clip.lower()):
            return clip
    return None


def report_path() -> Path:
    return Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/people.json"


#: Woven cloth: threads over and under in the garment's own uvs, seen close to; and the light its
#: nap throws back edge-on. Colour out; nothing where Sheen is 0 (skin, hair, shoes).
CLOTH_HLSL = r"""
if (Sheen <= 0.0) return Base;
float2 T = UV * 420.0;
float Px = max(fwidth(T.x), fwidth(T.y));
float2 F = frac(T) - 0.5;
float Over = frac((floor(T.x) + floor(T.y)) * 0.5) * 2.0;
float Thread = lerp(cos(F.x * 3.1416), cos(F.y * 3.1416), step(0.5, Over));
float3 C = Base * lerp(1.0, 0.82 + 0.26 * Thread, 1.0 - smoothstep(0.3, 0.9, Px));
float Edge = pow(1.0 - saturate(dot(N, V)), 3.0);
return C * (1.0 + Sheen * Edge) + Sheen * Edge * 0.02;
"""


#: Clothes in the colours their wearer was given: the points say whose colour (red the top's, green the
#: legs', blue what is under an open front), the third picture how far each spot takes it (a button does not).
DYE_HLSL = r"""
float3 Dye = Whose.r * lerp(float3(0.42, 0.42, 0.44), DyeTop, saturate(DyeTopOn))
           + Whose.g * lerp(float3(0.10, 0.12, 0.16), DyeLegs, saturate(DyeLegsOn))
           + Whose.b * lerp(float3(0.70, 0.70, 0.68), DyeUnder, saturate(DyeUnderOn));
return Base * lerp(float3(1, 1, 1), Dye, saturate(Life.b * 1.02));
"""


#: Skin close to: pores a millimetre apart, worked out from where the point is on the body (no picture to keep, and no
#: seam between one part of the picture and another), gone before they are too small to draw; and the down
#: on a face, which catches the light along its edge.
PORES_HLSL = r"""
float3 Step = fwidth(P);
float Px = max(Step.x, max(Step.y, Step.z));
float Near = 1.0 - smoothstep(0.03, 0.09, Px);
float3 Q = P / 0.105, Cell = floor(Q);
float Best = 9.0, Next = 9.0;
for (int i = 0; i < 27; i++)
{
    float3 C = Cell + float3(i % 3, (i / 3) % 3, i / 9) - 1.0;
    float3 H = frac(sin(float3(dot(C, float3(127.1, 311.7, 74.7)), dot(C, float3(269.5, 183.3, 246.1)), dot(C, float3(113.5, 271.9, 124.6)))) * 43758.5453);
    float3 D = C + H - Q;
    float R = dot(D, D);
    if (R < Best) { Next = Best; Best = R; } else { Next = min(Next, R); }
}
float Pore = 1.0 - smoothstep(0.06, 0.42, sqrt(Best));
float Crease = 1.0 - smoothstep(0.02, 0.20, sqrt(Next) - sqrt(Best));    // (the fine net of lines between them)
float Hgt = (-0.0036 * Pore - 0.0024 * Crease) * Near;
float2 Ux = ddx(UV), Uy = ddy(UV);
float Det = Ux.x * Uy.y - Ux.y * Uy.x;
Det = abs(Det) < 1e-12 ? 1e-12 : Det;
float Hx = ddx(Hgt), Hy = ddy(Hgt);
float3 Pu = (ddx(P) * Uy.y - ddy(P) * Ux.y) / Det, Pv = (ddy(P) * Ux.x - ddx(P) * Uy.x) / Det;
float2 Slope = float2((Hx * Uy.y - Hy * Ux.y) / Det / max(length(Pu), 1e-3), (Hy * Ux.x - Hx * Uy.x) / Det / max(length(Pv), 1e-3));
NormalOut = normalize(float3(Relief.xy - clamp(Slope, -0.35, 0.35), Relief.z));
RoughOut = clamp(Life.g + 0.07 * Pore * Near, 0.25, 1.0);
float Down = pow(1.0 - saturate(dot(N, V)), 3.5);
return Base * (1.0 - 0.10 * Pore * Near) + Down * 0.045 * lerp(Base, float3(1.0, 0.93, 0.86), 0.35);
"""


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def _plain_life():
    """A small picture of no shade and middling roughness, for a part with none of its own (the master needs one of the right kind)."""
    path = f"{LOOKS}/T_PlainLife"
    if not _load(path):
        import struct
        import zlib
        row = b"\0" + bytes((255, 160, 0)) * 4
        chunk = lambda k, d: struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))  # noqa: E731
        file = Path(unreal.Paths.project_saved_dir()) / "T_PlainLife.png"
        file.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 4, 4, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(row * 4)) + chunk(b"IEND", b""))
        task = unreal.AssetImportTask()
        for key, value in (("filename", str(file)), ("destination_path", LOOKS), ("destination_name", "T_PlainLife"), ("automated", True), ("replace_existing", True), ("save", True)):
            task.set_editor_property(key, value)
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    return _numbers(_load(path))


def wear_sheet() -> dict:
    """The sheet of cloths, brought in once: {"wear_c", "wear_n", "wear_life"}."""
    out = {}
    for name in ("wear_c", "wear_n", "wear_life"):
        path, file = f"{LOOKS}/T_{name}", SHEET / f"{name}.png"
        print_ = hashlib.sha256(file.read_bytes()).hexdigest()[:16]
        if not (_load(path) and unreal.EditorAssetLibrary.get_metadata_tag(_load(path), SOURCE_TAG) == print_):
            task = unreal.AssetImportTask()
            for key, value in (("filename", str(file)), ("destination_path", LOOKS), ("destination_name", f"T_{name}"), ("automated", True), ("replace_existing", True), ("save", True)):
                task.set_editor_property(key, value)
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
            texture = _load(path)
            if texture is None:
                raise RuntimeError(f"Kerbside people: {file} did not come in")
            if name == "wear_n":
                texture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
                texture.set_editor_property("srgb", False)
            unreal.EditorAssetLibrary.set_metadata_tag(texture, SOURCE_TAG, print_)
            unreal.EditorAssetLibrary.save_loaded_asset(texture, only_if_is_dirty=False)
        out[name] = _numbers(_load(path)) if name == "wear_life" else _load(path)
    return out


def _engine(path: str):
    """One of the engine's own pictures. (Asked for outright: a commandlet's list of assets may not hold the engine's yet.)"""
    found = unreal.load_asset(path)
    if found is None:
        raise RuntimeError(f"Kerbside people: the engine has no {path}")
    return found


def _numbers(texture):
    """A picture that holds numbers, not colours: read as it is written."""
    if texture and (texture.get_editor_property("srgb") or texture.get_editor_property("compression_settings") != unreal.TextureCompressionSettings.TC_BC7):
        texture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_BC7)
        texture.set_editor_property("srgb", False)
        unreal.EditorAssetLibrary.save_loaded_asset(texture, only_if_is_dirty=False)
    return texture


def part_master(kind: str):
    """M_KerbsidePerson_<kind>: its picture x tint, marked for skinned bodies."""
    import material_flags
    name, (cut, both, rough, spec, sheen) = f"M_KerbsidePerson_{kind}", PARTS[kind]
    found = _load(f"{LOOKS}/{name}")
    if found:
        return found
    mel = unreal.MaterialEditingLibrary
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, LOOKS, unreal.Material, unreal.MaterialFactoryNew())
    mat.set_editor_property("two_sided", both)
    if cut:
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
        mat.set_editor_property("opacity_mask_clip_value", 0.4)
        mat.set_editor_property("dithered_lod_transition", True)
    if kind in ("skin", "human_skin"):
        mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_SUBSURFACE_PROFILE)
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    picture = X(unreal.MaterialExpressionTextureSampleParameter2D, -900, 0)
    picture.set_editor_property("parameter_name", "Picture")
    picture.set_editor_property("texture", _engine("/Engine/EngineResources/WhiteSquareTexture"))
    tint = X(unreal.MaterialExpressionVectorParameter, -900, 260)
    tint.set_editor_property("parameter_name", "Tint")
    tint.set_editor_property("default_value", unreal.LinearColor(1, 1, 1, 1))

    def finish(set_rough: bool = True):
        for amount, prop, y in ((rough, unreal.MaterialProperty.MP_ROUGHNESS, 520), (spec, unreal.MaterialProperty.MP_SPECULAR, 600)):
            if prop == unreal.MaterialProperty.MP_ROUGHNESS and not set_rough:
                continue
            constant = X(unreal.MaterialExpressionConstant, -400, y)
            constant.set_editor_property("r", amount)
            mel.connect_material_property(constant, "", prop)
        if cut:
            mel.connect_material_property(picture, "A", unreal.MaterialProperty.MP_OPACITY_MASK)
        material_flags.mark(mat, ("skeletal_mesh", "morph_targets"))
        mel.recompile_material(mat)
        unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
        return mat

    colour = X(unreal.MaterialExpressionMultiply, -640, 80)
    mel.connect_material_expressions(picture, "RGB", colour, "A")
    mel.connect_material_expressions(tint, "", colour, "B")

    def given(name: str, index: int, y: int):
        """A colour a person is given in the game; its last number is 0 on a body nobody has dressed."""
        node = X(unreal.MaterialExpressionVectorParameter, -1300, y)
        for key, value in (("parameter_name", name), ("default_value", unreal.LinearColor(0, 0, 0, 0)), ("use_custom_primitive_data", True), ("primitive_data_index", index)):
            node.set_editor_property(key, value)
        return node

    def custom(code: str, ports: dict, y: int, label: str, returns: str = "3"):
        import skins
        node = skins.custom(mat, code, list(ports), returns=returns, at=(-450, y), description=label)
        for pin, (source, out) in ports.items():
            if not mel.connect_material_expressions(source, out, node, pin):
                raise RuntimeError(f"Kerbside people: {kind}'s {pin} did not connect")
        return node
    if kind == "human_wear":
        sheet = wear_sheet()
        picture.set_editor_property("texture", sheet["wear_c"])
        relief, life = X(unreal.MaterialExpressionTextureSampleParameter2D, -900, 620), X(unreal.MaterialExpressionTextureSampleParameter2D, -900, 860)
        for node, name, texture, sampler in ((relief, "Relief", sheet["wear_n"], unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL),
                                             (life, "Life", sheet["wear_life"], unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
            node.set_editor_property("parameter_name", name)
            node.set_editor_property("texture", texture)
            node.set_editor_property("sampler_type", sampler)
        dyes = {n: given(n, at, 200 + 160 * i) for i, (n, at) in enumerate((("DyeTop", DYE_TOP), ("DyeLegs", DYE_LEGS), ("DyeUnder", DYE_UNDER)))}
        whose = X(unreal.MaterialExpressionVertexColor, -1300, 760)
        node = custom(DYE_HLSL, {"Base": (colour, ""), "Whose": (whose, ""), "Life": (life, "RGB"),
                                 **{n: (p, "") for n, p in dyes.items()}, **{n + "On": (p, "A") for n, p in dyes.items()}}, 200, "Kerbside dyes")
        mel.connect_material_property(node, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(relief, "RGB", unreal.MaterialProperty.MP_NORMAL)
        mel.connect_material_property(life, "R", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)
        mel.connect_material_property(life, "G", unreal.MaterialProperty.MP_ROUGHNESS)
        return finish(set_rough=False)
    if kind in ("human_skin", "human_hair", "skin", "hair"):
        shade = given("OwnShade", DYE_SKIN if "skin" in kind else DYE_HAIR, 420)
        colour = custom("return Base * lerp(float3(1, 1, 1), Shade, saturate(On));", {"Base": (colour, ""), "Shade": (shade, ""), "On": (shade, "A")}, 80, "Kerbside own shade")
    if kind.startswith("human_"):
        # (The weave, the pores and the folds are in the pictures: nothing is drawn over them.)
        if kind == "human_hair":
            points = X(unreal.MaterialExpressionVertexColor, -640, 200)
            strands = X(unreal.MaterialExpressionMultiply, -400, 80)
            mel.connect_material_expressions(colour, "", strands, "A")
            mel.connect_material_expressions(points, "", strands, "B")
            colour = strands
        mel.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
        if kind != "human_eyes":
            flat = _engine("/Engine/EngineMaterials/DefaultNormal")
            relief = X(unreal.MaterialExpressionTextureSampleParameter2D, -900, 620)
            relief.set_editor_property("parameter_name", "Relief")
            relief.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
            relief.set_editor_property("texture", flat)
            if kind not in ("human_skin", "human_cloth"):
                mel.connect_material_property(relief, "RGB", unreal.MaterialProperty.MP_NORMAL)
        if kind in ("human_skin", "human_cloth"):
            # Shade that stays (red) and how rough each spot is (green): tools/people/skin_life.py.
            life = X(unreal.MaterialExpressionTextureSampleParameter2D, -900, 860)
            life.set_editor_property("parameter_name", "Life")
            life.set_editor_property("texture", _plain_life())
            life.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
            mel.connect_material_property(life, "R", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)
        if kind == "human_cloth":
            mel.connect_material_property(relief, "RGB", unreal.MaterialProperty.MP_NORMAL)
            mel.connect_material_property(life, "G", unreal.MaterialProperty.MP_ROUGHNESS)
            return finish(set_rough=False)
        if kind == "human_skin":
            import skins
            carried = X(unreal.MaterialExpressionVertexInterpolator, -900, 1120)
            ports = {"Base": (colour, ""), "Relief": (relief, "RGB"), "Life": (life, "RGB"), "P": (carried, ""),
                     "UV": (X(unreal.MaterialExpressionTextureCoordinate, -900, 1200), ""),
                     "N": (X(unreal.MaterialExpressionVertexNormalWS, -900, 1280), ""), "V": (X(unreal.MaterialExpressionCameraVectorWS, -900, 1360), "")}
            mel.connect_material_expressions(X(unreal.MaterialExpressionPreSkinnedPosition, -1150, 1120), "", carried, "")
            node = skins.custom(mat, PORES_HLSL, list(ports), returns="3", outputs={"NormalOut": "3", "RoughOut": "1"}, at=(-300, 400), description="Kerbside pores and down")
            for pin, (source, out) in ports.items():
                if not mel.connect_material_expressions(source, out, node, pin):
                    raise RuntimeError(f"Kerbside people: skin's {pin} did not connect")
            mel.connect_material_property(node, "", unreal.MaterialProperty.MP_BASE_COLOR)
            mel.connect_material_property(node, "NormalOut", unreal.MaterialProperty.MP_NORMAL)
            mel.connect_material_property(node, "RoughOut", unreal.MaterialProperty.MP_ROUGHNESS)
            return finish(set_rough=False)
        return finish()
    cloth = X(unreal.MaterialExpressionCustom, -400, 80)
    cloth.set_editor_property("code", CLOTH_HLSL)
    cloth.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    cloth.set_editor_property("description", "Kerbside cloth")
    ports = []
    for n in ("Base", "UV", "N", "V", "Sheen"):
        port = unreal.CustomInput()
        port.set_editor_property("input_name", n)
        ports.append(port)
    cloth.set_editor_property("inputs", ports)
    value = X(unreal.MaterialExpressionConstant, -640, 420)
    value.set_editor_property("r", sheen)
    for source, pin in ((colour, "Base"), (X(unreal.MaterialExpressionTextureCoordinate, -640, 200), "UV"),
                        (X(unreal.MaterialExpressionVertexNormalWS, -640, 280), "N"),
                        (X(unreal.MaterialExpressionCameraVectorWS, -640, 350), "V"), (value, "Sheen")):
        mel.connect_material_expressions(source, "", cloth, pin)
    mel.connect_material_property(cloth, "", unreal.MaterialProperty.MP_BASE_COLOR)
    return finish()


def relief_name(names: list[str]) -> str | None:
    """Which of an imported material's pictures is its normals ("NormalTexture"; not how it is tiled)."""
    return next((n for n in sorted(names) if "normal" in n.lower() and "clearcoat" not in n.lower().replace(" ", "")), None)


def life_name(names: list[str]) -> str | None:
    """Which of an imported material's pictures is its shade and roughness ("OcclusionTexture", "MetallicRoughnessTexture")."""
    return next((n for n in sorted(names, reverse=True) if any(w in n.lower() for w in ("occlusion", "roughness")) and "clearcoat" not in n.lower().replace(" ", "")), None)


def picture_named(material, which):
    """An imported material's picture, by one of the two choosers above; None if it has none."""
    from surfaces_setup import _values
    found = _values(material, "texture_parameter_values")
    name = which(list(found))
    return found[name] if name else None


def coarser(mesh, name: str) -> int:
    """The body's coarser cuts (LODS), made once. Returns how many levels it has."""
    system = unreal.get_editor_subsystem(unreal.SkeletalMeshEditorSubsystem)
    if system.get_lod_count(mesh) >= len(LODS):
        return system.get_lod_count(mesh)
    rows = []
    for k, (share, screen) in enumerate(LODS):
        row = unreal.SkeletalMeshLODInfo()
        size = unreal.PerPlatformFloat()
        size.set_editor_property("default", screen)
        row.set_editor_property("screen_size", size)
        row.set_editor_property("lod_hysteresis", 0.02)
        cut = unreal.SkeletalMeshOptimizationSettings()
        cut.set_editor_property("num_of_triangles_percentage", share)
        cut.set_editor_property("max_bones_per_vertex", 4 if k < 2 else 2)
        row.set_editor_property("reduction_settings", cut)
        rows.append(row)
    try:
        mesh.set_editor_property("lod_info", rows)
    except Exception as why:  # (an engine that keeps them to itself still makes them at its own sizes)
        unreal.log_warning(f"Kerbside people: {name}'s coarser cuts keep Unreal's own sizes ({why})")
    if not system.regenerate_lod(mesh, len(LODS), False, False):
        unreal.log_warning(f"Kerbside people: {name} has no coarser cuts")
    unreal.EditorAssetLibrary.save_loaded_asset(mesh, only_if_is_dirty=False)
    return system.get_lod_count(mesh)


def dress_person(mesh, name: str, pictures_of: str | None = None) -> int:
    """Each part of an imported person in the people's own masters, its picture and colour kept."""
    from ground_setup import picture_of
    from surfaces_setup import TINT_NAMES, _values, pick
    mel, done = unreal.MaterialEditingLibrary, 0
    slots = []
    for slot in mesh.get_editor_property("materials"):
        # (A copy of the slot: one read from the body is a copy already, and setting it set nothing.)
        slot = slot.copy()
        slots.append(slot)
        was = slot.get_editor_property("material_interface")
        if was is None or "/Looks/" in was.get_path_name():
            continue
        label = was.get_name()
        if part_kind(label) == "human_wear":
            slot.set_editor_property("material_interface", part_master("human_wear"))
            done += 1
            continue
        if label.startswith("hoops_shoe__"):      # (a basketball shoe: its design's own pictures, dyed as its wearer has them)
            import hoops_setup
            slot.set_editor_property("material_interface", hoops_setup.shoe_look(label.split("__", 1)[1]))
            done += 1
            continue
        if pictures_of:
            shared = _load(f"{LOOKS}/MI_{pictures_of}_{label}".replace("-", "_"))
            if shared is None:
                raise RuntimeError(f"Kerbside people: {name}'s {label} has no pictures ({pictures_of} is not in)")
            slot.set_editor_property("material_interface", shared)
            done += 1
            continue
        path = f"{LOOKS}/MI_{name}_{label}".replace("-", "_")
        mi = _load(path)
        vectors = _values(was, "vector_parameter_values")
        tint = vectors.get(pick(list(vectors), TINT_NAMES) or "")
        if not mi:
            mi = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
                path.rsplit("/", 1)[1], LOOKS, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
            mel.set_material_instance_parent(mi, part_master(part_kind(label)))
        # (Every time: one kept from an older outfit has that one's colour, and a picture since gone.)
        picture = picture_of(was)
        if picture:
            mel.set_material_instance_texture_parameter_value(mi, "Picture", picture)
        life = picture_named(was, life_name) if part_kind(label) in ("human_skin", "human_cloth") else None
        if life:
            mel.set_material_instance_texture_parameter_value(mi, "Life", _numbers(life))
        relief = picture_named(was, relief_name)
        if relief:
            mel.set_material_instance_texture_parameter_value(mi, "Relief", relief)
        # (White where it has none: a kept one may hold the yellow a texture's tiling was read as.)
        mel.set_material_instance_vector_parameter_value(mi, "Tint", tint if tint is not None else unreal.LinearColor(1, 1, 1, 1))
        unreal.EditorAssetLibrary.save_loaded_asset(mi, only_if_is_dirty=False)
        slot.set_editor_property("material_interface", mi)
        done += 1
    if done:
        mesh.set_editor_property("materials", slots)
        # (Saved whether or not Unreal thinks it changed: a commandlet marks nothing as changed, and
        # everyone was dressed on every import and grey in every game.)
        if not unreal.EditorAssetLibrary.save_loaded_asset(mesh, only_if_is_dirty=False):
            raise RuntimeError(f"Kerbside people: {name}'s clothes were not saved")
        left = [s.get_editor_property("material_interface") for s in mesh.get_editor_property("materials")]
        bare = [m.get_name() for m in left if m and "/Looks/" not in m.get_path_name()]
        if bare:
            raise RuntimeError(f"Kerbside people: {name} still wears {', '.join(bare)}")
    return done


def import_outfit(path: Path) -> dict | None:
    folder = f"{FOLDER}/{path.stem}"
    lib = unreal.EditorAssetLibrary
    made_from = hashlib.sha256(path.read_bytes()).hexdigest()[:16]
    held = lib.list_assets(folder, recursive=True) if lib.does_directory_exist(folder) else []
    own = f"{folder}/{path.stem}/SkeletalMeshes/{path.stem}"
    body, bones = _load(own), _load(f"{own}_Skeleton")
    if body and lib.get_metadata_tag(body, SOURCE_TAG) != made_from:
        # Their outfit was built anew since. (The folder was thrown away here and brought in again, and with it the skeleton that the
        # moves they were given later hang on, their garments and the ball players': crime_setup, work_setup, goods_setup, hoops_setup.)
        raise RuntimeError(f"Kerbside people: an older {path.stem} is there; run `python3 people_setup.py <Content>` before the editor")
    if bones and not body:
        on_their_bones(path, folder, bones)
    elif not held:
        task = unreal.AssetImportTask()
        task.filename = str(path)
        task.destination_path = folder
        task.automated = True
        task.replace_existing = True
        task.save = True
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    mesh, clips = None, {}
    for asset_path in lib.list_assets(folder, recursive=True):
        asset = lib.load_asset(asset_path)
        if isinstance(asset, unreal.SkeletalMesh) and mesh is None:
            mesh = asset
        elif isinstance(asset, unreal.AnimSequence):
            clip = clip_of(asset.get_name())
            if clip and clip not in clips:
                want = f"{folder}/{clip}"
                if asset.get_path_name().split(".")[0] != want and not lib.does_asset_exist(want):
                    lib.rename_asset(asset.get_path_name().split(".")[0], want)
                clips[clip] = f"{want}.{clip}"
    if mesh is None:
        unreal.log_warning(f"Kerbside people: no body in {path.name}")
        return None
    # (Unreal drops a part it cannot read with no more than a warning: people without heads.)
    sections = unreal.get_editor_subsystem(unreal.SkeletalMeshEditorSubsystem).get_num_sections(mesh, 0)
    if sections < len(mesh.get_editor_property("materials")):
        raise RuntimeError(f"Kerbside people: {path.stem} came in with {sections} of its {len(mesh.get_editor_property('materials'))} parts")
    dressed = dress_person(mesh, path.stem)
    levels = coarser(mesh, path.stem)
    if lib.get_metadata_tag(mesh, SOURCE_TAG) != made_from:
        lib.set_metadata_tag(mesh, SOURCE_TAG, made_from)
        lib.save_loaded_asset(mesh, only_if_is_dirty=False)
    return {"name": path.stem, "dressed": dressed, "levels": levels, "clip_seconds": seconds(clips), "sex": path.stem.split("_")[0], "mesh": mesh.get_path_name(), "clips": clips}


def on_their_bones(path: Path, folder: str, skeleton) -> None:
    """A body built anew, on the skeleton the person has: every move they have goes on moving it."""
    lib = unreal.EditorAssetLibrary
    assets = _engine("/Interchange/Pipelines/DefaultGLTFAssetsPipeline")
    common, moves = assets.get_editor_property("common_skeletal_meshes_and_animations_properties"), assets.get_editor_property("animation_pipeline")
    common.set_editor_property("skeleton", skeleton)
    moves.set_editor_property("import_animations", False)
    options = unreal.InterchangePipelineStackOverride()
    options.add_pipeline(assets)
    options.add_pipeline(_engine("/Interchange/Pipelines/DefaultGLTFPipeline"))
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(path)), ("destination_path", folder), ("automated", True), ("replace_existing", True), ("save", True), ("options", options)):
        task.set_editor_property(key, value)
    try:
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    finally:
        common.set_editor_property("skeleton", None)
        moves.set_editor_property("import_animations", True)
    body = _load(f"{folder}/{path.stem}/SkeletalMeshes/{path.stem}")
    if body is None or body.get_editor_property("skeleton") != skeleton:
        raise RuntimeError(f"Kerbside people: {path.stem} did not come in on their own skeleton")
    for p in lib.list_assets(f"{folder}/{path.stem}", recursive=True):       # (should one have come in all the same)
        if isinstance(lib.load_asset(p), unreal.AnimSequence):
            lib.delete_asset(p.split(".")[0])


def clear(content: Path, humans: Path = HUMANS) -> list[str]:
    """Before the editor (KERBSIDE_HUMANS=... python3 people_setup.py <Content>): what is to come in anew is taken away, file by file; the
    skeleton and the moves stay. From inside an old mesh cannot be taken away for good: it stays under its name."""
    gone = []
    for glb in sorted(humans.glob("*_[0-9][0-9]*.glb")):
        look = re.fullmatch(r"(.+_\d\d)_\d", glb.stem)
        folder = content / "KerbsideRuntime/People" / (f"{look[1]}/looks/{glb.stem}/{glb.stem}" if look else f"{glb.stem}/{glb.stem}")
        body = folder / f"SkeletalMeshes/{glb.stem}.uasset"
        # (Its mark stands in the file as it is written there.)
        if not body.is_file() or hashlib.sha256(glb.read_bytes()).hexdigest()[:16].encode() in body.read_bytes():
            continue
        for file in sorted(folder.rglob("*.uasset")):
            if not file.stem.endswith("_Skeleton"):
                file.unlink()
        gone.append(glb.stem)
    return gone


def import_look(path: Path, person: str, skeleton, folder: str | None = None, pictures_of: str | None = None) -> dict:
    """One more outfit of someone who is in already: on their skeleton, so that their clips move it.
    ``folder``, ``pictures_of``: a piece of clothing instead (goods_setup.py), and whose pictures it wears (its own: its name)."""
    folder, lib = folder or f"{FOLDER}/{person}/looks/{path.stem}", unreal.EditorAssetLibrary
    made_from = hashlib.sha256(path.read_bytes()).hexdigest()[:16]
    find = lambda: next((a for a in (lib.load_asset(p) for p in (lib.list_assets(folder, recursive=True) if lib.does_directory_exist(folder) else [])) if isinstance(a, unreal.SkeletalMesh)), None)  # noqa: E731
    mesh = find()
    if mesh is None or lib.get_metadata_tag(mesh, SOURCE_TAG) != made_from:
        if mesh:
            lib.delete_directory(folder)
        # (Unreal's own way in for glTF, told whose skeleton it is; put back after, and never saved.)
        assets = _engine("/Interchange/Pipelines/DefaultGLTFAssetsPipeline")
        common = assets.get_editor_property("common_skeletal_meshes_and_animations_properties")
        common.set_editor_property("skeleton", skeleton)
        options = unreal.InterchangePipelineStackOverride()
        options.add_pipeline(assets)
        options.add_pipeline(_engine("/Interchange/Pipelines/DefaultGLTFPipeline"))
        task = unreal.AssetImportTask()
        for key, value in (("filename", str(path)), ("destination_path", folder), ("automated", True), ("replace_existing", True), ("save", True), ("options", options)):
            task.set_editor_property(key, value)
        try:
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
        finally:
            common.set_editor_property("skeleton", None)
        mesh = find()
    if mesh is None:
        raise RuntimeError(f"Kerbside people: no body in {path.name}")
    if mesh.get_editor_property("skeleton") != skeleton:
        raise RuntimeError(f"Kerbside people: {path.stem} came in on a skeleton of its own; {person}'s clips would not move it")
    sections = unreal.get_editor_subsystem(unreal.SkeletalMeshEditorSubsystem).get_num_sections(mesh, 0)
    if sections < len(mesh.get_editor_property("materials")):
        raise RuntimeError(f"Kerbside people: {path.stem} came in with {sections} of its {len(mesh.get_editor_property('materials'))} parts")
    first = pictures_of or f"{person}_2"
    dress_person(mesh, path.stem, None if path.stem == first else first)
    levels = coarser(mesh, path.stem)
    lib.set_metadata_tag(mesh, SOURCE_TAG, made_from)
    lib.save_loaded_asset(mesh, only_if_is_dirty=False)
    return {"person": person, "mesh": mesh.get_path_name(), "levels": levels}


def import_looks(people: list[dict]) -> list[dict]:
    """Every tailored outfit of the people who are in, with its colours, and Humanoit's own where they keep it."""
    if not look_files():
        return []
    book = {o["name"]: o for o in json.loads(WARDROBE.read_text())["outfits"]}
    inside = {p["name"]: p for p in people}
    out = [{"person": n, "mesh": inside[n]["mesh"], "ways": []} for n in OWN_TOO if n in inside]
    for path in look_files():
        person = path.stem.rsplit("_", 1)[0]
        if person not in inside or path.stem not in book:
            continue
        skeleton = unreal.EditorAssetLibrary.load_asset(inside[person]["mesh"].split(".")[0]).get_editor_property("skeleton")
        out.append({**import_look(path, person, skeleton), "ways": book[path.stem]["ways"]})
    return out


def seconds(clips: dict) -> dict:
    """How long each clip runs: a clip of no length is a pose, and a person on it would not walk."""
    out = {}
    for clip, path in clips.items():
        asset = unreal.EditorAssetLibrary.load_asset(path.split(".")[0])
        out[clip] = round(float(asset.get_play_length()), 3) if asset else 0.0
        if out[clip] < 0.2:
            raise RuntimeError(f"Kerbside people: {path} runs {out[clip]} s; re-import the person")
    return out


def import_people() -> list[dict]:
    people = [p for p in (import_outfit(f) for f in outfit_files()) if p]
    try:
        looks = import_looks(people)
    except Exception as why:  # (the people are in, and are seen in the one outfit they came in)
        unreal.log_error(f"Kerbside people: no tailored outfits: {why}")
        looks = []
    report = report_path()
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps({"people": people, "looks": looks}, indent=1))
    unreal.log(f"Kerbside people: {len(people)} bodies with their clips, {len(looks)} outfits")
    return people


def people_meshes(saved: Path) -> list[str]:
    """The bodies people_setup imported (its report), for the live city's config; [] if none."""
    path = saved / "KerbsideValidation/people.json"
    try:
        return [p["mesh"] for p in json.loads(path.read_text())["people"] if len(p.get("clips", {})) >= 2]
    except (OSError, ValueError, KeyError):
        return []


def people_looks(saved: Path) -> list[dict]:
    """The outfits import_looks brought in (its report), for the live city's config; [] if none."""
    try:
        return json.loads((saved / "KerbsideValidation/people.json").read_text()).get("looks", [])
    except (OSError, ValueError):
        return []


if __name__ == "__main__" and unreal is not None:
    import_people()
elif __name__ == "__main__":
    print("anew:", " ".join(clear(Path(sys.argv[1]))) or "nobody")
