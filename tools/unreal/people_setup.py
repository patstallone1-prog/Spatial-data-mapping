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
from pathlib import Path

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
#: kind: (cut by its picture's alpha, two-sided, roughness, specular, sheen)
PARTS = {
    "skin": (False, False, 0.52, 0.42, 0.0),     # lit through (subsurface), a little oily
    "eyes": (True, False, 0.12, 0.5, 0.0),
    "hair": (True, True, 0.46, 0.35, 0.0),
    "cloth": (False, True, 0.86, 0.25, 0.35),    # a nap that catches the light edge-on
    "shoes": (False, True, 0.5, 0.45, 0.0),
    # Humanoit's people (tools/people): one picture a kind, folds and pores in a second one (its normals).
    "human_skin": (False, False, 0.5, 0.42, 0.0),
    "human_eyes": (False, False, 0.08, 0.5, 0.0),
    "human_hair": (True, True, 0.62, 0.12, 0.0),   # (the strands' own colours are in their points)
    "human_cloth": (False, True, 0.84, 0.25, 0.0),
}
#: Bodies' coarser cuts, for people further off: how much of the triangles, from what share of the
#: screen's height. There were none: someone 80 m away was drawn as finely as someone in your face.
LODS = ((1.0, 1.0), (0.5, 0.35), (0.22, 0.14), (0.08, 0.05))
#: The outfit file a body was imported from (its fingerprint), kept on the body.
SOURCE_TAG = "KerbsideOutfit"
#: Which kind an outfit's material is, by the part its name starts with (build_crowd_outfits.mjs).
PART_OF = {"skin": "skin", "head": "skin", "mouth": "skin", "eyes": "eyes", "hair": "hair", "eyebrows": "hair",
           "facial_hair": "hair", "shoes": "shoes",
           "human_skin": "human_skin", "human_eyes": "human_eyes", "human_hair": "human_hair", "human_cloth": "human_cloth"}


def part_kind(material_name: str) -> str:
    """The kind of part a material dresses: "top__male_casualsuit01" is cloth, "head__basemesh" skin."""
    return PART_OF.get(material_name.split("__")[0].lower(), "cloth")


def outfit_files(folder: Path = OUTFITS, humans: Path = HUMANS) -> list[Path]:
    """One body a person: Humanoit's where there is one, else the crowd's."""
    return [humans / p.name if (humans / p.name).is_file() else p for p in sorted(folder.glob("*_[0-9][0-9].glb"))]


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


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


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
    white = _load("/Engine/EngineResources/WhiteSquareTexture")
    if white:
        picture.set_editor_property("texture", white)
    tint = X(unreal.MaterialExpressionVectorParameter, -900, 260)
    tint.set_editor_property("parameter_name", "Tint")
    tint.set_editor_property("default_value", unreal.LinearColor(1, 1, 1, 1))

    def finish():
        for amount, prop, y in ((rough, unreal.MaterialProperty.MP_ROUGHNESS, 520), (spec, unreal.MaterialProperty.MP_SPECULAR, 600)):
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
    if kind.startswith("human_"):
        # (The weave, the pores and the folds are in the pictures: nothing is drawn over them.)
        if kind == "human_hair":
            points = X(unreal.MaterialExpressionVertexColor, -640, 200)
            strands = X(unreal.MaterialExpressionMultiply, -400, 80)
            mel.connect_material_expressions(colour, "", strands, "A")
            mel.connect_material_expressions(points, "", strands, "B")
            colour = strands
        mel.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
        flat = _load("/Engine/EngineMaterials/DefaultNormal")
        if kind != "human_eyes" and flat:
            relief = X(unreal.MaterialExpressionTextureSampleParameter2D, -900, 620)
            relief.set_editor_property("parameter_name", "Relief")
            relief.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
            relief.set_editor_property("texture", flat)
            mel.connect_material_property(relief, "RGB", unreal.MaterialProperty.MP_NORMAL)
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


def relief_of(material):
    from surfaces_setup import _values
    found = _values(material, "texture_parameter_values")
    name = relief_name(list(found))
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


def dress_person(mesh, name: str) -> int:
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
        relief = relief_of(was)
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
    if held and not any(lib.get_metadata_tag(lib.load_asset(a), SOURCE_TAG) == made_from for a in held if "/SkeletalMeshes/" in a):
        # Their outfit was built anew since: kept, a person would wear the old one for good. (One in
        # use, the player's, cannot be deleted: it is imported over.)
        lib.delete_directory(folder)
        held = []
    if not held:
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
    report = report_path()
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps({"people": people}, indent=1))
    unreal.log(f"Kerbside people: {len(people)} bodies with their clips")
    return people


def people_meshes(saved: Path) -> list[str]:
    """The bodies people_setup imported (its report), for the live city's config; [] if none."""
    path = saved / "KerbsideValidation/people.json"
    try:
        return [p["mesh"] for p in json.loads(path.read_text())["people"] if len(p.get("clips", {})) >= 2]
    except (OSError, ValueError, KeyError):
        return []


if __name__ == "__main__" and unreal is not None:
    import_people()
