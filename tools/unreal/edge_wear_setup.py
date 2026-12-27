"""The city's chipped and cracked corners in Unreal (docs/169-edge-wear.md).

``edge_wear.mjs`` finds the bare corners of an exported city and writes thin strips along them, a
file a tile (``edges/tile_x_z.glb``); this brings them in, gives them their one material (what is
gone at each point is the strip's own number against the picture's) and stands them by the tiles
they were found on. They are drawn from near, throw no shadow and stop nothing.

Run with the map open (``setup_world.py`` calls ``lay`` when it finishes a city), or alone:
KERBSIDE_TILE_MANIFEST=<export>/manifest.json, on the city's map.
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

try:
    import unreal
except ImportError:  # (the plain parts are tested outside Unreal)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
FOLDER = "/Game/KerbsideRuntime/Surfaces/Edges"
MATERIAL = f"{FOLDER}/M_KerbsideEdgeWear1"
PICTURES = {"color": "edge-color.jpg", "nm": "edge-nm.png"}
LABEL = "Kerbside edge wear"
#: A break a hand wide is a pixel or two at this far (cm).
DRAWN_CM = 6000.0
#: Told on the material: one made before this is wired anew, in its place.
MADE, MADE_TAG = "2", "KerbsideMade"
#: Gone where the strip's wear (its colour's red) passes the picture's blue. A pixel wide, however far.
#: (The four kinds lie side by side in one picture: a strip fades out short of its far side, or
#: smaller pictures of it, seen from further off, show a sliver of the next kind's worst.)
MASK_HLSL = r"""
float across = frac(UV.y * 4.0);
float d = Worn - max(Gone, smoothstep(0.80, 0.94, across) * 1.1);
return saturate(d / max(fwidth(d), 0.004) + 0.5);
"""


def pictures_folder() -> Path:
    here = ROOT / "docs/textures/edges"
    return here if here.exists() else Path(__file__).resolve().parent / "textures/edges"


def files(export: Path) -> list[Path]:
    """The export's strips, a file a tile; [] where nobody has looked for its corners."""
    return sorted((export / "edges").glob("tile_*.glb"))


def tile_of(path: Path) -> tuple[int, int]:
    _, ix, iz = path.stem.split("_")
    return int(ix), int(iz)


def strips_tile(path: str) -> tuple[int, int] | None:
    """The square an asset of the strips belongs to (``.../tile_-6_-2_edges_1226/...``); None for anything else."""
    found = re.search(r"/tile_(-?\d+)_(-?\d+)_edges(?:_[^/]+)?/", path)
    return (int(found[1]), int(found[2])) if found else None


# ---- in the editor ------------------------------------------------------------------------


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def _import(source: Path, folder: str, name: str | None = None) -> None:
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(source)), ("destination_path", folder), ("automated", True), ("replace_existing", True), ("save", True)):
        task.set_editor_property(key, value)
    if name:
        task.set_editor_property("destination_name", name)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])


def ensure_material():
    found = _load(MATERIAL)
    if found and unreal.EditorAssetLibrary.get_metadata_tag(found, MADE_TAG) == MADE:
        return found
    textures = {}
    for key, file in PICTURES.items():
        name = f"T_edge_{key}"
        if not _load(f"{FOLDER}/{name}"):
            _import(pictures_folder() / file, FOLDER, name)
        texture = _load(f"{FOLDER}/{name}")
        if texture is None:
            raise RuntimeError(f"Kerbside edge wear: {file} did not come in")
        if key == "nm":
            texture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_BC7)
            texture.set_editor_property("srgb", False)
            unreal.EditorAssetLibrary.save_loaded_asset(texture, only_if_is_dirty=False)
        textures[key] = texture
    import skins
    mel = unreal.MaterialEditingLibrary
    if found:
        mel.delete_all_material_expressions(found)
    mat = found or unreal.AssetToolsHelpers.get_asset_tools().create_asset(MATERIAL.rsplit("/", 1)[1], FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
    mat.set_editor_property("opacity_mask_clip_value", 0.5)
    mat.set_editor_property("tangent_space_normal", True)
    colour = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -900, 0)
    colour.set_editor_property("texture", textures["color"])
    facing = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -900, 300)
    facing.set_editor_property("texture", textures["nm"])
    facing.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    worn = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -900, 600)
    place = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -900, 750)
    mask = skins.custom(mat, MASK_HLSL, ["Gone", "Worn", "UV"], returns="1", at=(-450, 450), description="Kerbside edge wear")
    # (The picture's green is up the wall, glTF's way; Unreal's normals want it down.)
    normal = skins.custom(mat, "float2 n = (P.rg * 2.0 - 1.0) * float2(1, -1); return normalize(float3(n, 0.9));", ["P"], returns="3", at=(-450, 250), description="Kerbside edge facing")
    rough = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -450, 600)
    rough.set_editor_property("r", 0.95)
    for ok in (mel.connect_material_expressions(facing, "B", mask, "Gone"), mel.connect_material_expressions(worn, "R", mask, "Worn"),
               mel.connect_material_expressions(place, "", mask, "UV"),
               mel.connect_material_expressions(facing, "RGB", normal, "P"),
               mel.connect_material_property(colour, "RGB", unreal.MaterialProperty.MP_BASE_COLOR),
               mel.connect_material_property(mask, "", unreal.MaterialProperty.MP_OPACITY_MASK),
               mel.connect_material_property(normal, "", unreal.MaterialProperty.MP_NORMAL),
               mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)):
        if not ok:
            raise RuntimeError("Kerbside edge wear: a pin did not connect")
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.set_metadata_tag(mat, MADE_TAG, MADE)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def as_drawn(mesh) -> None:
    """The strips as they were cut, drawn the plain way: Unreal's own thinning of small triangles kept half of them."""
    if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, False, 0, False, False):
        raise RuntimeError(f"Kerbside edge wear: {mesh.get_name()} could not be set up")
    no_light_shape(mesh)


def no_light_shape(mesh) -> bool:
    """No light shape (distance field) for a strip; whether it had one to lose.

    The strips are kept out of that lighting where they stand (``lay``), and the wall each lies on has a shape of its own. Unreal
    built one for every strip all the same, the first time it came near: 1 to 20 s each in the background, over half of all it built
    on a walk through the city, and clearing memory stood still meanwhile (docs/183)."""
    editor = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
    settings = editor.get_lod_build_settings(mesh, 0)
    if settings.get_editor_property("distance_field_resolution_scale") <= 0:
        return False
    settings.set_editor_property("distance_field_resolution_scale", 0.0)
    editor.set_lod_build_settings(mesh, 0, settings)
    return True


def without_light_shapes(base: str, tiles: set[tuple[int, int]] | None = None) -> dict:
    """The strips a city already has, their light shapes switched off where they lie (``tiles``: only those squares')."""
    lib, seen, changed = unreal.EditorAssetLibrary, 0, 0
    for path in lib.list_assets(base, recursive=True):
        at = strips_tile(str(path))
        if at is None or (tiles and at not in tiles):
            continue
        mesh = lib.load_asset(path)
        if not isinstance(mesh, unreal.StaticMesh):
            continue
        seen += 1
        if no_light_shape(mesh):
            if not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
                raise RuntimeError(f"{path} was not saved")
            changed += 1
    return {"strips": seen, "changed": changed}


def lay(export: Path, base: str, yaw: float, actors=None, patch: str | None = None) -> dict:
    """Every tile's strips in the open map, the ones there before taken up first (``patch``: those of a few tiles
    made over, whose old ones patch_tiles has taken up; beside the old folders, never in them)."""
    actors = actors or unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for actor in () if patch else actors.get_all_level_actors():
        if str(actor.get_actor_label()).startswith(LABEL):
            actors.destroy_actor(actor)
    found = files(export)
    if not found:
        return {"tiles": 0, "meshes": 0, "triangles": 0}
    material, meshes, triangles = ensure_material(), 0, 0
    for path in found:
        ix, iz = tile_of(path)
        folder = f"{base}/tile_{ix}_{iz}_edges" + (f"_{patch}" if patch else "")
        lib = unreal.EditorAssetLibrary
        if lib.does_directory_exist(folder):
            lib.delete_directory(folder)
        _import(path, folder)
        here = [m for m in (lib.load_asset(p) for p in lib.list_assets(folder, recursive=True)) if isinstance(m, unreal.StaticMesh)]
        if not here:
            raise RuntimeError(f"Kerbside edge wear: nothing came in from {path.name}")
        for mesh in here:
            as_drawn(mesh)
            mesh.set_material(0, material)
            body = mesh.get_editor_property("body_setup")
            if body:
                body.set_editor_property("collision_trace_flag", unreal.CollisionTraceFlag.CTF_USE_DEFAULT)
            triangles += mesh.get_num_triangles(0)
            actor = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
            actor.set_actor_rotation(unreal.Rotator(pitch=0, yaw=yaw, roll=0), False)
            actor.set_actor_label(f"{LABEL} {ix},{iz} - {mesh.get_name()}")
            actor.set_folder_path("Kerbside/Edge wear")
            part = actor.get_component_by_class(unreal.StaticMeshComponent)
            part.set_static_mesh(mesh)
            part.set_collision_profile_name("NoCollision")
            part.set_cast_shadow(False)
            for name in ("receives_decals", "affect_distance_field_lighting", "affect_dynamic_indirect_lighting"):
                part.set_editor_property(name, False)
            part.set_cull_distance(DRAWN_CM)
            actor.set_editor_property("tags", [unreal.Name("kerbside.edge_wear")])
            # (Never in a building's far stand-in.)
            actor.set_editor_property("hlod_layer", None)
            actor.set_editor_property("enable_auto_lod_generation", False)
            lib.save_loaded_asset(mesh, only_if_is_dirty=False)
            meshes += 1
        unreal.log(f"Kerbside edge wear: tile {ix},{iz}: {len(here)} meshes")
    return {"tiles": len(found), "meshes": meshes, "triangles": triangles}


def lay_again(export: Path, level: str, base: str, name: str) -> dict:
    """A finished city's strips all made anew, once its houses are (their walls and roofs are elsewhere now): the map opened,
    every old strip taken up wherever it lies, the export's laid in folders of their own (``name``), the map saved, and only then
    the old ones' files removed."""
    # (Run by itself, a script's own folder is not where Unreal looks for its neighbours.)
    if (here := str(Path(__file__).resolve().parent)) not in sys.path:
        sys.path.insert(0, here)
    import patch_tiles
    import setup_world
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not files(export):
        raise RuntimeError(f"no strips in {export}")
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    old = [d for d in (known[1] if isinstance(known, tuple) else known) if str(d.get_editor_property("label")).startswith(LABEL)]
    lib.load_actors([d.get_editor_property("guid") for d in old])
    gone = sum(int(actors.destroy_actor(a)) for a in actors.get_all_level_actors() if str(a.get_actor_label()).startswith(LABEL))
    if gone < len(old):
        raise RuntimeError(f"only {gone} of {len(old)} old strips could be taken up")
    done = lay(export, base, setup_world.import_probe(), actors, name)
    if not levels.save_current_level():
        raise RuntimeError(f"saving {level} failed")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    return {**done, "old": gone, "forgotten": patch_tiles.forget([str(d.get_editor_property("actor_package")) for d in old], content)}


if __name__ == "__main__" and unreal is not None:
    base = os.environ["KERBSIDE_EDGE_BASE"]
    if os.environ.get("KERBSIDE_EDGE_SHAPES") == "off":
        only = {tuple(int(n) for n in t.split(":")) for t in os.environ.get("KERBSIDE_EDGE_TILES", "").split(";") if t}
        unreal.log_warning(f"KERBSIDE EDGE SHAPES OFF {without_light_shapes(base, only or None)}")
    elif os.environ.get("KERBSIDE_EDGE_LEVEL"):
        unreal.log_warning(f"KERBSIDE EDGE WEAR AGAIN {lay_again(Path(os.environ['KERBSIDE_EDGE_EXPORT']), os.environ['KERBSIDE_EDGE_LEVEL'], base, os.environ['KERBSIDE_EDGE_NAME'])}")
    else:
        done = lay(Path(os.environ["KERBSIDE_TILE_MANIFEST"]).resolve().parent, base, float(os.environ.get("KERBSIDE_IMPORT_YAW", "0")))
        unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
        unreal.log(f"KERBSIDE EDGE WEAR {done}")
