"""What is seen past the edge of the built city: the web's simple city, landscape, bridges and the sea.

``far_city.mjs`` packs them (``far_city.json`` and its .glb pieces); this brings them in and stands them
round the city. Seen and never walked on: no collision, no light shapes, never streamed away. The
unseen wall (AKerbsideWorldEdge) still stops you where the built city ends.

On a finished city, in a commandlet: KERBSIDE_FAR_CITY=<folder of far_city.json>
KERBSIDE_FAR_LEVEL=/Game/KerbsideRuntime/Maps/City_x. Run again, it replaces what it laid before.
KERBSIDE_FAR_CITY=0 takes it up. KERBSIDE_FAR_ONLY=<start of a name> does it for those pieces alone,
KERBSIDE_FAR_ONLY=listed for just the ones in far_city.json and its ``gone`` (far_open.mjs).
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

try:
    import unreal
except ImportError:  # (the plain parts are tested outside Unreal)
    unreal = None

FOLDER = "/Game/KerbsideRuntime/FarCity"
LABEL = "Kerbside far city"
#: The Water plugin's own sea for far off.
SEA_MATERIAL = "/Water/Materials/WaterSurface/Water_FarMesh"
MADE, MADE_TAG = "3", "KerbsideMade"
#: The far parks and yards are one green of the page's in the pieces' corners, brighter than any lawn here: drawn as the flat
#: lawns of the built squares are (docs/191), which they meet at the edge of the city.
GRASS_SHAPE = json.loads((Path(__file__).resolve().parent / "grass_shape.json").read_text())
FAR_LAWN = tuple(round(m * s * GRASS_SHAPE["in_unreal"], 4) for m, s in zip(GRASS_SHAPE["lawn_mean"], GRASS_SHAPE["lawn_share"], strict=True))
#: A far house's paint. The pieces hold it linear, and it comes to the material taken for sRGB and made linear once
#: more: light blue walls stood deep blue and most of the rest near black (seen 2026-12-29 from Moscone's courts). Undone.
FAR_HOUSE = "float3 K = saturate(C.rgb); return lerp(1.055 * pow(max(K, 0.0031308), 1.0 / 2.4) - 0.055, 12.92 * K, step(K, 0.0031308));"
FAR_PLAIN = "return C.g > 1.5 * max(C.r, C.b) ? float3(%s, %s, %s) : C.rgb;" % FAR_LAWN


def plan(manifest: dict, folder: Path) -> list[dict]:
    """The pieces to bring in, checked: every file there, and none outside its folder."""
    if manifest.get("schema") != "kerbside.far_city/1":
        raise ValueError("not a far city")
    rows = []
    for piece in manifest["pieces"]:
        path = (folder / piece["file"]).resolve()
        if not path.is_relative_to(folder.resolve()):
            raise ValueError(f"{piece['file']} is outside the folder")
        if not path.is_file() or path.stat().st_size != piece["bytes"]:
            raise ValueError(f"{piece['file']} is missing or cut short")
        rows.append({**piece, "path": path, "name": path.stem})
    return rows


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def _import(source: Path, folder: str, name: str | None = None) -> None:
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(source)), ("destination_path", folder), ("automated", True), ("replace_existing", True), ("save", True)):
        task.set_editor_property(key, value)
    if name:
        task.set_editor_property("destination_name", name)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])


def ensure_material(kind: str, folder: Path):
    """The vertex's own colour, times the page's window picture on the houses."""
    if kind == "far_sea":
        found = _load(SEA_MATERIAL)
        if found is None:
            raise RuntimeError("Kerbside far city: the Water plugin's far sea is not there")
        return found
    path = f"{FOLDER}/M_{kind}"
    found = _load(path)
    if found and unreal.EditorAssetLibrary.get_metadata_tag(found, MADE_TAG) == MADE:
        return found
    import skins  # noqa: PLC0415 (needs the editor's unreal)
    mel = unreal.MaterialEditingLibrary
    if found:
        mel.delete_all_material_expressions(found)
    mat = found or unreal.AssetToolsHelpers.get_asset_tools().create_asset(f"M_{kind}", FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    mat.set_editor_property("two_sided", kind != "far_land")
    colour, joined = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -700, 0), []
    source, pin = colour, ""
    if kind == "far_house":
        if not _load(f"{FOLDER}/T_far_facade"):
            _import(folder / "facade.png", FOLDER, "T_far_facade")
        texture = _load(f"{FOLDER}/T_far_facade")
        if texture is None:
            raise RuntimeError("Kerbside far city: the houses' picture did not come in")
        picture = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -700, 250)
        picture.set_editor_property("texture", texture)
        paint = skins.custom(mat, FAR_HOUSE, ["C"], returns="3", at=(-560, 0), description="Kerbside far houses' paint")
        source = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -350, 100)
        joined += [mel.connect_material_expressions(colour, "", paint, "C"), mel.connect_material_expressions(paint, "", source, "A"), mel.connect_material_expressions(picture, "RGB", source, "B")]
    if kind == "far_plain":
        source = skins.custom(mat, FAR_PLAIN, ["C"], returns="3", at=(-350, 0), description="Kerbside far lawns")
        joined.append(mel.connect_material_expressions(colour, "", source, "C"))
    rough = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -350, 350)
    rough.set_editor_property("r", 0.92)
    joined += [mel.connect_material_property(source, pin, unreal.MaterialProperty.MP_BASE_COLOR), mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)]
    if not all(joined):
        raise RuntimeError(f"Kerbside far city: a pin of {kind} did not connect")
    mel.set_material_usage(mat, unreal.MaterialUsage.MATUSAGE_NANITE)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.set_metadata_tag(mat, MADE_TAG, MADE)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def listed(manifest: dict) -> set[str]:
    """The names of the pieces a far_city.json is about: the ones it brings and the ones that are to go."""
    return {Path(p["file"]).stem for p in manifest["pieces"]} | set(manifest.get("gone", []))


def is_of(label: str, only: str, names: set[str] | None) -> bool:
    """An actor of the far city this run replaces. (By their whole names where they are listed: far_plain_500_0_1 is the start of _0_12.)"""
    return label in {f"{LABEL} - {n}" for n in names} if names is not None else label.startswith(f"{LABEL} - {only}" if only else LABEL)


def missing(labels, names: set[str]) -> list[str]:
    """The listed pieces no actor stands for. (One may stand twice: far_land_8000_m1_m1 and far_sea_8000_0_0 did, laid once more on 27 and 30 December; all of them go.)"""
    return sorted(names - {n for n in names if f"{LABEL} - {n}" in set(labels)})


def take_up(actors, only: str = "", names: set[str] | None = None) -> int:
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    old = [d for d in (known[1] if isinstance(known, tuple) else known) if is_of(str(d.get_editor_property("label")), only, names)]
    lib.load_actors([d.get_editor_property("guid") for d in old])
    if names is not None and (away := missing([str(a.get_actor_label()) for a in actors.get_all_level_actors()], names)):
        raise RuntimeError(f"of {len(names)} far pieces these do not stand there: {away}: another far city; nothing saved")
    return sum(int(actors.destroy_actor(a)) for a in actors.get_all_level_actors() if is_of(str(a.get_actor_label()), only, names))


def lay(folder: Path, yaw: float, actors, only: str = "") -> dict:
    rows = [r for r in plan(json.loads((folder / "far_city.json").read_text()), folder) if only == "listed" or r["name"].startswith(only)]
    if not rows and only != "listed":
        raise ValueError(f"no piece is called {only}")
    lib, triangles = unreal.EditorAssetLibrary, 0
    if not only and lib.does_directory_exist(f"{FOLDER}/Pieces"):
        lib.delete_directory(f"{FOLDER}/Pieces")
    for row in rows:
        into = f"{FOLDER}/Pieces/{row['name']}"
        if only and lib.does_directory_exist(into):
            lib.delete_directory(into)
        _import(row["path"], into)
        meshes = [m for m in (lib.load_asset(p) for p in lib.list_assets(into, recursive=True)) if isinstance(m, unreal.StaticMesh)]
        if len(meshes) != 1:
            raise RuntimeError(f"Kerbside far city: {len(meshes)} meshes came in from {row['file']}, not one")
        mesh, sea = meshes[0], row["material"] == "far_sea"
        # (No light shape: the pieces are kept out of that lighting, and each would be built, seconds long, at its first loading.)
        if not unreal.KerbsideWorldLibrary.leave_out_light_shape(mesh, sea):
            raise RuntimeError(f"Kerbside far city: {row['file']} keeps a light shape")
        if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, not sea, 0, False, False):
            raise RuntimeError(f"Kerbside far city: {row['file']} could not be set up")
        mesh.set_material(0, ensure_material(row["material"], folder))
        actor = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
        actor.set_actor_rotation(unreal.Rotator(pitch=0, yaw=yaw, roll=0), False)
        actor.set_actor_label(f"{LABEL} - {row['name']}")
        actor.set_folder_path("Kerbside/Far city")
        part = actor.get_component_by_class(unreal.StaticMeshComponent)
        part.set_static_mesh(mesh)
        part.set_collision_profile_name("NoCollision")
        part.set_cast_shadow(not sea and row["size"] <= 500)
        for name in ("receives_decals", "affect_distance_field_lighting", "affect_dynamic_indirect_lighting", "can_ever_affect_navigation"):
            part.set_editor_property(name, False)
        actor.set_editor_property("tags", [unreal.Name("kerbside.far_city")])
        actor.set_editor_property("is_spatially_loaded", False)
        actor.set_editor_property("hlod_layer", None)
        actor.set_editor_property("enable_auto_lod_generation", False)
        lib.save_loaded_asset(mesh, only_if_is_dirty=False)
        box = actor.get_actor_bounds(False)
        unreal.log(f"Kerbside far city: {row['name']} at {box[0]} half {box[1]}")
        triangles += row["triangles"]
    return {"pieces": len(rows), "triangles": triangles}


def main() -> None:
    if (here := str(Path(__file__).resolve().parent)) not in sys.path:
        sys.path.insert(0, here)
    import setup_world
    level, given, only = os.environ["KERBSIDE_FAR_LEVEL"], os.environ["KERBSIDE_FAR_CITY"], os.environ.get("KERBSIDE_FAR_ONLY", "")
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if given != "0":
        plan(json.loads((Path(given) / "far_city.json").read_text()), Path(given))   # (before anything is taken up)
    if not levels.load_level(level):
        raise RuntimeError(f"{level} did not open")
    names = listed(json.loads((Path(given) / "far_city.json").read_text())) if only == "listed" else None
    gone = take_up(actors, only, names)
    done = lay(Path(given), setup_world.import_probe(), actors, only) if given != "0" else {}
    for name in sorted((names or set()) - {Path(p["file"]).stem for p in json.loads((Path(given) / "far_city.json").read_text())["pieces"]} if names else ()):
        unreal.EditorAssetLibrary.delete_directory(f"{FOLDER}/Pieces/{name}")
    if not levels.save_current_level():
        raise RuntimeError(f"saving {level} failed")
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    unreal.log_warning(f"KERBSIDE FAR CITY {done} (taken up {gone})")


if __name__ == "__main__" and unreal is not None:
    main()
