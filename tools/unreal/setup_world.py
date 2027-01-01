"""Run inside UE after compiling KerbsideWorld. Creates a separate playable city map.

KERBSIDE_TILE_MANIFEST selects a verified local export. Without it, and with no local
``build/unreal-pilot`` export, the published world (``KERBSIDE_WORLD``, default ``marina``) is
downloaded by fetch_world.py into the project's Saved folder, every file checked against the hash
Kerbside's store publishes for it. Never loads/replaces an existing user map or touches existing
project content. Runs from this repository or from the Kerbside plugin's Content/Python, where
the same scripts are bundled with the object catalogue.
Run with UnrealEditor-Cmd <project> -run=pythonscript -script=<absolute script path>.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import math
import os
import re
import sys
from pathlib import Path

import unreal

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))


def _catalogue_module():
    """smc/world/catalogue.py, loaded by itself: the package's __init__ wants numpy, which Unreal's
    Python does not have. In the plugin it sits beside this script as kerbside_catalogue.py."""
    for candidate in (HERE / "kerbside_catalogue.py", ROOT / "src/smc/world/catalogue.py"):
        if candidate.exists():
            spec = importlib.util.spec_from_file_location("kerbside_catalogue", candidate)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module
    raise FileNotFoundError("object catalogue code not found beside the importer or in the repository")


def _catalogue_path() -> Path:
    for candidate in (HERE / "object-catalogue.json", ROOT / "docs/object-catalogue.json"):
        if candidate.exists():
            return candidate
    raise FileNotFoundError("object-catalogue.json not found beside the importer or in the repository")


import engine_paths  # noqa: E402
import skins  # noqa: E402

object_catalogue = _catalogue_module()
CATALOGUE = object_catalogue.load(_catalogue_path())
REVISION = os.environ.get("KERBSIDE_WORLD_REVISION", "")
if REVISION and not re.fullmatch(r"[A-Za-z0-9_]{1,48}", REVISION):
    raise ValueError("Invalid world revision")
MAP_NAME = "City" + ("_" + REVISION if REVISION else "")
LEVEL = "/Game/KerbsideRuntime/Maps/" + MAP_NAME
CONTENT = "/Game/KerbsideRuntime/Tiles/" + MAP_NAME
PHYSICS = "/Game/KerbsideRuntime/Physics"


def archetype(surface: str) -> dict:
    """The surface's archetype in docs/object-catalogue.json; an unknown surface stops the import.

    Paint the exporter kept as a mesh of its own ("marking:geometry", ground_layers.mjs) is the
    same paint, drawn differently.
    """
    name = surface.split("|")[0]
    name = name[: -len(":geometry")] if name.endswith(":geometry") else name
    found = object_catalogue.archetype(name, CATALOGUE)
    if found is None:
        raise ValueError(f"Surface {surface!r} is not in docs/object-catalogue.json; catalogue it before importing")
    return found


#: Surfaces drawn from a model rather than built by the page: their fine detail Unreal welds.
MODEL_SURFACE = re.compile(r"^(furniture:|hero:|street_cafe|tree:|foliage:|park_|interior|bistro|planter|garage_surround|vehicle|car:)")


def blocks(surface: str) -> bool:
    """Whether the drawn mesh is solid to the walker (the catalogue's archetype stops a character).

    Paint, leaves, awnings, signs overhead, borrowed interiors and effects never create invisible
    walls; a window or facade trim is held by its wall (source "host"), not by its own pane. A
    tree's bark is solid whether the tree was measured or inferred.
    """
    a = archetype(surface)
    return "character" in a["collision"]["blocks"] and a["collision"]["source"] != "host"


def physical_material(material_id: str, cache: dict):
    """One KerbsidePhysicalMaterial per catalogue material: friction dry and wet, restitution and
    density. The sky moves its friction toward the wet value as the streets soak."""
    if material_id in cache:
        return cache[material_id]
    values = object_catalogue.physical_material(material_id, CATALOGUE)
    name = "PMK_" + re.sub(r"[^A-Za-z0-9_]", "_", material_id)
    path = f"{PHYSICS}/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        asset = unreal.EditorAssetLibrary.load_asset(path)
    else:
        factory = unreal.PhysicalMaterialFactoryNew()
        factory.set_editor_property("physical_material_class", unreal.KerbsidePhysicalMaterial.static_class())
        asset = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
            name, PHYSICS, unreal.KerbsidePhysicalMaterial, factory)
    if asset is None:
        raise RuntimeError(f"Could not create physical material {path}")
    asset.set_editor_property("catalogue_material", material_id)
    asset.set_editor_property("dry_friction", values["friction"])
    asset.set_editor_property("dry_static_friction", values["static_friction"])
    asset.set_editor_property("wet_friction", values["wet_friction"])
    asset.set_editor_property("friction", values["friction"])
    asset.set_editor_property("static_friction", values["static_friction"])
    asset.set_editor_property("restitution", values["restitution"])
    asset.set_editor_property("density", max(values["density_g_cm3"], 0.001))
    unreal.EditorAssetLibrary.save_loaded_asset(asset, only_if_is_dirty=False)
    cache[material_id] = asset
    return asset


def canonical_surface(slot: str, available: dict) -> str:
    slot = skins.split(slot)[0]          # (what it is made of rides in the name: skins.py)
    if slot in available:
        return slot
    # Unreal may append a duplicate-name counter. Do not treat arbitrary unknown
    # material slots as non-colliding: that can silently erase building collision.
    candidates = []
    for name in available:
        # Observed UE 5.8 material slots replace ':' with '_'; asset names can
        # remove punctuation. Duplicate materials also receive bare numeric counters.
        aliases = {name, re.sub(r"[^A-Za-z0-9_]", "_", name), re.sub(r"[^A-Za-z0-9_]", "", name)}
        if any(slot == alias or any(slot.startswith(alias + separator)
               and slot[len(alias + separator):].isdigit() for separator in ("_", ".", ""))
               for alias in aliases):
            candidates.append(name)
    if len(candidates) == 1:
        return candidates[0]
    raise ValueError(f"Unmapped imported surface {slot!r}; inspect Interchange output")


def conversion_from_probe(center: tuple, extent: tuple) -> tuple:
    """A metre-space probe's centre (10,20,30), half-extents (.5,1,1.5).

    Detect installed Interchange basis/signs and centimetre scaling. Never guess the
    translator's orientation. Its east and up axes must be orthogonal/vertical.
    """
    basis = [[0.0, 0.0, 0.0] for _ in range(3)]
    used = set()
    for world_axis in range(3):
        candidates = [i for i, size in enumerate((50, 100, 150)) if abs(extent[world_axis] - size) < .1]
        if len(candidates) != 1 or candidates[0] in used:
            raise ValueError("Interchange axis probe has unexpected units or rotated/recentred geometry")
        source_axis = candidates[0]
        expected = (1000, 2000, 3000)[source_axis]
        if abs(abs(center[world_axis]) - expected) > .1:
            raise ValueError("Interchange axis probe was recentred/scaled")
        basis[source_axis][world_axis] = math.copysign(1.0, center[world_axis])
        used.add(source_axis)
    if basis[1] != [0, 0, 1]:
        raise ValueError("glTF up must become Unreal +Z")
    yaw = -math.degrees(math.atan2(basis[0][1], basis[0][0]))
    angle = math.radians(yaw)
    south = (basis[2][0] * math.cos(angle) - basis[2][1] * math.sin(angle),
             basis[2][0] * math.sin(angle) + basis[2][1] * math.cos(angle))
    if abs(south[0]) > 1e-6 or abs(south[1] - 1) > 1e-6:
        raise ValueError("Unexpected handedness; cannot align east/south/up with a rigid yaw")
    return tuple(tuple(b) for b in basis), yaw


def import_probe() -> float:
    # A generated calibration fixture is not part of the world and is never placed.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from axis_probe import write_probe
    probe = Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/axis-probe.glb"
    write_probe(probe)
    folder = "/Game/KerbsideRuntime/Calibration"
    task = unreal.AssetImportTask()
    task.filename = str(probe)
    task.destination_path = folder
    task.automated = True
    task.replace_existing = True
    task.save = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    meshes = [unreal.EditorAssetLibrary.load_asset(p) for p in unreal.EditorAssetLibrary.list_assets(folder)]
    meshes = [m for m in meshes if isinstance(m, unreal.StaticMesh)]
    if len(meshes) != 1:
        raise RuntimeError("Axis calibration imported no unique mesh")
    bounds = meshes[0].get_bounds()
    center = tuple(getattr(bounds.origin, a) for a in ("x", "y", "z"))
    extent = tuple(getattr(bounds.box_extent, a) for a in ("x", "y", "z"))
    _, yaw = conversion_from_probe(center, extent)
    return yaw


def validate_manifest(path: Path) -> dict:
    manifest = json.loads(path.read_text())
    if manifest.get("schema_version") != 2 or not manifest.get("renderer_sha256"):
        raise ValueError("Re-export using current exporter; old unversioned tiles rejected")
    if "degenerate_dropped" not in manifest or manifest.get("geometry_contract", "active-nondegenerate-v1") != "active-nondegenerate-v1":
        raise ValueError("Re-export active nondegenerate geometry; legacy buffer exports rejected")
    if not manifest.get("tiles"):
        raise ValueError("No tiles; refusing an empty city")
    for tile in manifest["tiles"]:
        asset = (path.parent / tile["file"]).resolve()
        if not asset.is_relative_to(path.parent.resolve()):
            raise ValueError("Tile path escapes export directory")
        if asset.stat().st_size != tile["bytes"] or hashlib.sha256(asset.read_bytes()).hexdigest() != tile["sha256"]:
            raise ValueError(f"Stale/corrupt tile: {asset}")
        rooms = tile.get("rooms")
        if rooms and rooms_enabled():
            asset = (path.parent / rooms["file"]).resolve()
            if not asset.is_relative_to(path.parent.resolve()):
                raise ValueError("Rooms path escapes export directory")
            if asset.stat().st_size != rooms["bytes"] or hashlib.sha256(asset.read_bytes()).hexdigest() != rooms["sha256"]:
                raise ValueError(f"Stale/corrupt rooms: {asset}")
        if tile.get("doors"):
            import doors_setup
            for leaf in doors_setup.tile_doors(tile, path.parent)["leaves"].values():
                doors_setup.verified(leaf, path.parent)
    return manifest


def rooms_enabled() -> bool:
    return os.environ.get("KERBSIDE_ROOMS", "1") != "0"


def manifest_path() -> tuple[Path, bool]:
    """(manifest, fetched): the export named by KERBSIDE_TILE_MANIFEST, else a local pilot export,
    else the published world downloaded into the project (checked file by file)."""
    named = os.environ.get("KERBSIDE_TILE_MANIFEST")
    if named:
        return Path(named).resolve(), False
    local = ROOT / "build/unreal-pilot/manifest.json"
    if local.exists():
        return local.resolve(), False
    import fetch_world
    name = os.environ.get("KERBSIDE_WORLD", "marina")
    out = Path(unreal.Paths.project_saved_dir()) / "Kerbside" / "worlds" / f"{name}-unreal"
    with unreal.ScopedSlowTask(100, f"Downloading the Kerbside world ({name})") as task:
        task.make_dialog(True)
        shown = [0]

        def progress(done: int, total: int, _rel: str) -> None:
            pct = int(100 * done / max(total, 1))
            if pct > shown[0]:
                task.enter_progress_frame(pct - shown[0], f"Downloading the Kerbside world: {done / 1e6:,.0f} of {total / 1e6:,.0f} MB")
                shown[0] = pct

        path = fetch_world.fetch(name, out, progress=progress, cancelled=task.should_cancel)
    return path.resolve(), True


#: Rooms are drawn to here (cm, to the middle of their 62 m square): past it a window shows its
#: glass, and the rooms of the next streets cost nothing.
ROOMS_DRAWN_CM = 13000.0


def import_rooms(tile: dict, export: Path, folder: str, manifest: dict, actors, yaw: float, streaming, dresser) -> int:
    """A tile's rooms (its own rooms file): furnished rooms behind the windows and the doors, near
    detail only (never in a building's far stand-in). Their floors, walls and stairs are solid, for
    whoever goes in; the furniture is not. Returns the meshes placed."""
    rooms = tile.get("rooms")
    if not rooms or not rooms_enabled():
        return 0
    source = (export / rooms["file"]).resolve()
    task = unreal.AssetImportTask()
    task.filename = str(source)
    task.destination_path = folder
    task.automated = True
    task.replace_existing = False
    task.save = True
    import patch_tiles
    import settle_looks
    import streaming_setup
    import surfaces_setup
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    share_pictures(folder)
    surfaces_setup.learn(source)
    available = {name[len("inside:"):]: n for name, n in manifest.get("surfaces", {}).items() if name.startswith("inside:")}
    placed = 0
    for asset_path in unreal.EditorAssetLibrary.list_assets(folder, recursive=True):
        mesh = unreal.EditorAssetLibrary.load_asset(asset_path)
        if not isinstance(mesh, unreal.StaticMesh):
            continue
        slots = mesh.get_editor_property("static_materials")
        surfaces = [canonical_surface(str(s.material_slot_name).split("|")[0], available) for s in slots]
        kinds = [archetype(s) for s in surfaces]
        # (Glass and other see-through things are not Nanite's to draw.)
        solid = not any(surfaces_setup.kept(name) or surfaces_setup.see_through(slot.material_interface, name)
                        for name, slot in zip(surfaces, slots, strict=True))
        holds = bool(patch_tiles.HOLDS_YOU & set(surfaces))
        if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, solid, 5, False, holds):
            raise RuntimeError(f"Nanite setup failed for {mesh.get_name()}")
        if not unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, holds):
            raise RuntimeError(f"Room mesh setup failed for {mesh.get_name()}")
        actor = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
        actor.set_actor_rotation(unreal.Rotator(pitch=0, yaw=yaw, roll=0), False)
        actor.set_actor_label(f"Kerbside rooms {tile['ix']},{tile['iz']} — {mesh.get_name()}")
        actor.set_folder_path("Kerbside/Rooms")
        component = actor.get_component_by_class(unreal.StaticMeshComponent)
        if not component.set_static_mesh(mesh):
            raise RuntimeError(f"Could not attach room mesh {mesh.get_name()}")
        component.set_collision_profile_name("BlockAll" if holds else "NoCollision")
        component.set_simulate_physics(False)
        component.set_editor_property("receives_decals", False)
        # (The house's walls keep the sun out; a shadow map of every chair behind them, and a
        # place in the street's bounced light, cost more than the street did.)
        component.set_cast_shadow(False)
        component.set_editor_property("affect_distance_field_lighting", False)
        component.set_editor_property("affect_dynamic_indirect_lighting", False)
        component.set_cull_distance(ROOMS_DRAWN_CM)
        dresser.dress(component, surfaces, [str(s.material_slot_name) for s in slots], indoors=True)
        # (The model itself wears it too, with no notes and no light shape: settle_looks.py.)
        settle_looks.settle(mesh, [component.get_material(i) for i in range(len(slots))], room=True)
        actor.set_editor_property("tags", [unreal.Name(f"kerbside.archetype:{k['id']}") for k in kinds] + [unreal.Name("kerbside.rooms")])
        streaming.assign(actor, [k["id"] for k in kinds], None, near_only=True, ring=streaming_setup.ROOMS_RING)
        unreal.EditorAssetLibrary.save_loaded_asset(mesh, only_if_is_dirty=False)
        placed += 1
    return placed


#: An import in parts, each its own Unreal process (tools/unreal/import_world.py), so a whole
#: city is not held in one: a 16 GB Mac filled its disk with swap at 10-19 tiles in one process.
#:   all     one process does everything (the default, as before)
#:   start   makes the map: sky, ground volumes; no tiles
#:   tiles   opens the map, adds the tiles in KERBSIDE_TILES ("ix:iz;ix:iz"), saves it
#:   finish  opens the map, places what spans the city (water, traffic, people, the spawn),
#:           saves it, makes it the default and writes the report from the parts'
PHASES = ("all", "start", "tiles", "finish")


def import_phase() -> str:
    phase = os.environ.get("KERBSIDE_IMPORT_PHASE", "all")
    if phase not in PHASES:
        raise ValueError(f"KERBSIDE_IMPORT_PHASE must be one of {PHASES}")
    return phase


def phase_tiles(manifest: dict, phase: str, asked: str | None) -> list[dict]:
    """The manifest's tiles this process imports."""
    if phase in ("start", "finish"):
        return []
    if phase == "all" or not asked:
        if phase == "tiles":
            raise ValueError("KERBSIDE_IMPORT_PHASE=tiles needs KERBSIDE_TILES")
        return list(manifest["tiles"])
    want = {k.strip() for k in asked.split(";") if k.strip()}
    chosen = [t for t in manifest["tiles"] if f"{t['ix']}:{t['iz']}" in want]
    missing = want - {f"{t['ix']}:{t['iz']}" for t in chosen}
    if missing:
        raise ValueError(f"Tiles not in the manifest: {sorted(missing)}")
    return chosen


#: The numbers a batch adds up, merged by the finishing process (merge_parts).
SUMMED = ("meshes", "static_colliders", "room_meshes", "foliage_material_slots", "grass_sods", "meshes_kept_dry")


def merge_parts(parts: list[dict]) -> dict:
    """One report from the batches': sums, the bounds that hold them all, the first spawn, and
    every tile's audit (a tile imported twice is an error)."""
    out = {k: 0 for k in SUMMED}
    out.update({"collision_triangle_audit": [], "lo": [math.inf] * 3, "hi": [-math.inf] * 3, "spawn_gltf_m": None,
                "sections": {}})
    seen = set()
    for part in parts:
        for k in SUMMED:
            out[k] += part.get(k, 0)
        for audit in part.get("collision_triangle_audit", []):
            if audit["tile"] in seen:
                raise ValueError(f"{audit['tile']} imported twice")
            seen.add(audit["tile"])
            out["collision_triangle_audit"].append(audit)
        out["lo"] = [min(a, b) for a, b in zip(out["lo"], part.get("lo", out["lo"]), strict=True)]
        out["hi"] = [max(a, b) for a, b in zip(out["hi"], part.get("hi", out["hi"]), strict=True)]
        out["spawn_gltf_m"] = out["spawn_gltf_m"] or part.get("spawn_gltf_m")
        for name, section in (part.get("sections") or {}).items():
            out["sections"].setdefault(name, []).append(section)
    return out


def parts_dir() -> Path:
    return Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation" / f"import-parts-{MAP_NAME}"


#: Where the page's pictures live once imported: one texture a picture (the exporter names each
#: by its pixels, kx_<hash>), shared by every tile that shows it.
PICTURES = "/Game/KerbsideRuntime/Pictures"
PICTURE_NAME = re.compile(r"kx_[0-9a-f]{16}")


def share_pictures(folder: str) -> dict:
    """Each picture a tile brought moved to PICTURES, or, when another tile already brought it,
    the tile's copy folded into that one (its materials pointed there) and deleted."""
    moved = folded = 0
    before = material_pictures(folder)
    for asset_path in unreal.EditorAssetLibrary.list_assets(folder, recursive=True):
        found = PICTURE_NAME.search(asset_path.rsplit("/", 1)[-1])
        if not found:
            continue
        asset = unreal.EditorAssetLibrary.load_asset(asset_path)
        if not isinstance(asset, unreal.Texture):
            continue
        shared = f"{PICTURES}/{found.group(0)}"
        if unreal.EditorAssetLibrary.does_asset_exist(shared):
            if unreal.EditorAssetLibrary.consolidate_assets(unreal.EditorAssetLibrary.load_asset(shared), [asset]):
                folded += 1
        elif unreal.EditorAssetLibrary.rename_asset(asset_path, shared):
            moved += 1
    return {"moved": moved, "folded": folded, "pointed_again": keep_pictures(before)}


def material_pictures(folder: str) -> dict[str, dict[str, str]]:
    """{material: {parameter: its picture's shared name (kx_...)}} of the materials a tile brought."""
    out = {}
    for asset_path in unreal.EditorAssetLibrary.list_assets(folder, recursive=True):
        if "/Materials/" not in asset_path:
            continue
        material = unreal.EditorAssetLibrary.load_asset(asset_path)
        if not isinstance(material, unreal.MaterialInstanceConstant):
            continue
        for value in material.get_editor_property("texture_parameter_values"):
            found = PICTURE_NAME.search(value.parameter_value.get_path_name()) if value.parameter_value else None
            if found:
                out.setdefault(asset_path, {})[str(value.parameter_info.name)] = found.group(0)
    return out


def keep_pictures(before: dict[str, dict[str, str]]) -> int:
    """Every material pointed at the shared picture it had, and saved so: one whose picture had been
    moved but was not itself saved came back without it (four rooms' floors and a house's front
    were drawn blank, 2026-12-23). Returns how many had to be pointed again."""
    mended = 0
    for asset_path, pictures in before.items():
        material = unreal.EditorAssetLibrary.load_asset(asset_path)
        now = {str(v.parameter_info.name): v.parameter_value.get_path_name() if v.parameter_value else "" for v in material.get_editor_property("texture_parameter_values")}
        for parameter, picture in pictures.items():
            shared = f"{PICTURES}/{picture}"
            if now.get(parameter, "").startswith(shared + ".") or not unreal.EditorAssetLibrary.does_asset_exist(shared):
                continue
            unreal.MaterialEditingLibrary.set_material_instance_texture_parameter_value(material, parameter, unreal.EditorAssetLibrary.load_asset(shared))
            mended += 1
        unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return mended


def main() -> None:
    phase = import_phase()
    path, fetched = manifest_path()
    manifest = validate_manifest(path)
    reuse = os.environ.get("KERBSIDE_REUSE_IMPORTED_REVISION", "")
    if reuse and (not re.fullmatch(r"[A-Za-z0-9_]{1,48}", reuse) or not manifest.get("diagnostic_only")):
        raise ValueError("Imported asset reuse is only allowed for explicit diagnostic revisions")
    region = manifest.get("region", "sf-corridor")
    page = ROOT / "docs" / "app-model.html" if region == "sf-corridor" else ROOT / "docs/app-regions" / region / "app-model.html"
    # A local export must match this checkout's page. A downloaded world is checked file by file
    # against the hashes Kerbside published for it instead: the plugin carries no page.
    # (KERBSIDE_EXPORTED_PAGE=<its sha256>: said by whoever knows that the page has moved on since
    # this export and that its tiles still stand -- another part of the city changed, not these.)
    known = os.environ.get("KERBSIDE_EXPORTED_PAGE", "")
    if not fetched and manifest["renderer_sha256"] not in (known, hashlib.sha256(page.read_bytes()).hexdigest()):
        raise ValueError("Renderer changed after tile export; re-export before importing")
    tiles = phase_tiles(manifest, phase, os.environ.get("KERBSIDE_TILES"))
    opening = phase in ("tiles", "finish")
    if opening and not unreal.EditorAssetLibrary.does_asset_exist(LEVEL):
        raise RuntimeError(f"{LEVEL} does not exist; run KERBSIDE_IMPORT_PHASE=start first")
    if not opening and unreal.EditorAssetLibrary.does_asset_exist(LEVEL):
        raise RuntimeError(f"{LEVEL} exists; refusing to replace a saved map. Use a new revision path.")
    yaw = import_probe()
    # All failures before this point are non-mutating. The user's currently open world
    # is untouched when this script runs in a separate commandlet process.
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    import ground_setup
    import streaming_setup
    # A World Partition map (streaming_setup) unless KERBSIDE_WORLD_PARTITION=0.
    if opening:
        if not levels.load_level(LEVEL):
            raise RuntimeError(f"Could not open {LEVEL}")
        # (A World Partition map keeps each actor in its own file: a batch adds its tiles' actors
        # and saves them without loading the others -- which a commandlet cannot always do.)
    elif not streaming_setup.new_level(levels, LEVEL):
        raise RuntimeError("Could not create dedicated Kerbside map")
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not opening:
        scene = actors.spawn_actor_from_class(unreal.KerbsideCelestialSky, unreal.Vector(0, 0, 0))
        scene.set_actor_label("Kerbside — Epic Celestial Vault, San Francisco live clock")
        scene.sync_clock()
        scene.apply_weather()
    meshes, colliders, room_meshes = 0, 0, 0
    collision_audit = []
    physics = {}
    archetype_counts: dict = {}
    # Leaves, bark, shrubs and litter get the wind-driven foliage material; lawns get grass.
    import foliage_setup
    import grass_setup
    foliage, grown = foliage_setup.ensure_assets(Path(unreal.Paths.project_saved_dir()) / "KerbsideFoliage")
    foliage_slots, grass_sods = 0, 0
    import weather_setup
    weather = weather_setup.ensure_assets()
    lo, hi = [math.inf] * 3, [-math.inf] * 3
    kept_dry = 0
    # Ground and paint through the ground RVT, Nanite by surface (ground_setup); HLOD layers.
    ground = ground_setup.Ground(manifest, actors, archetype, blocks, place=not opening)
    import surfaces_setup
    dresser = surfaces_setup.Surfaces(manifest)
    streaming = streaming_setup.Streaming()
    if not opening:
        streaming.set_up_map(unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world())
    # Night lighting, trees by species, rooms behind windows, lanes and spots, the globe.
    import cesium_setup
    import crowd_setup
    import interiors_setup
    import lighting_setup
    import quixel_trees
    import street_lines_setup
    import vegetation_setup
    groves = 0
    lighting = lighting_setup.Lighting()
    vegetation = vegetation_setup.Vegetation()
    interiors = interiors_setup.Interiors(manifest, lighting.mpc or lighting_setup.ensure_collection())
    import doors_setup
    import room_solids_setup
    doors = doors_setup.Doors(manifest, path.parent, f"/Game/KerbsideRuntime/Tiles/City_{reuse}" if reuse else CONTENT, yaw,
                              {"canonical_surface": canonical_surface, "share_pictures": share_pictures}, streaming, dresser, interiors)
    import patch_tiles
    import settle_looks
    taken_up: list[str] = []
    extras_by_tile = {}
    street_lines: dict = {}
    spawn = None
    pictures = {"moved": 0, "folded": 0, "pointed_again": 0}
    for tile in tiles:
        base = f"/Game/KerbsideRuntime/Tiles/City_{reuse}" if reuse else CONTENT
        folder = f"{base}/tile_{tile['ix']}_{tile['iz']}{patch_tiles.folder_suffix(tile)}"
        if tile.get("patch"):  # (some of its surfaces made over since: patch_tiles.py)
            taken_up += patch_tiles.take_up(actors, tile)
        if tile.get("rooms_only"):  # (something added to its rooms, and nothing else: stair_rails.mjs)
            room_meshes += import_rooms(tile, path.parent, folder, manifest, actors, yaw, streaming, dresser)
            unreal.SystemLibrary.collect_garbage()
            continue
        source = (path.parent / tile["file"]).resolve()
        surfaces_setup.learn(source)
        if not reuse:
            task = unreal.AssetImportTask()
            task.filename = str(source)
            task.destination_path = folder
            task.automated = True
            task.replace_existing = False
            task.save = True
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
            for k, v in share_pictures(folder).items():
                pictures[k] += v
        imported = []
        for asset_path in unreal.EditorAssetLibrary.list_assets(folder, recursive=True):
            asset = unreal.EditorAssetLibrary.load_asset(asset_path)
            if isinstance(asset, unreal.StaticMesh):
                if reuse:
                    data = asset.get_editor_property("asset_import_data")
                    if not data or [Path(p).resolve() for p in data.extract_filenames()] != [source]:
                        raise RuntimeError(f"Diagnostic reuse source mismatch: {asset_path}")
                imported.append(asset)
        if not imported:
            raise RuntimeError(f"Interchange imported no meshes for {tile['file']}")
        fallback_triangles = 0
        model_welds: dict[str, int] = {}
        model_got: dict[tuple, int] = {}
        tile_actors = []
        for mesh in imported:
            slots = mesh.get_editor_property("static_materials")
            surfaces = [canonical_surface(str(s.material_slot_name).split("|")[0], tile["surfaces"]) for s in slots]
            # Importer should preserve per-surface mesh nodes; mixed semantic meshes
            # cannot be assigned a collision policy without a separate collision export.
            policies = {blocks(surface) for surface in surfaces}
            if len(policies) != 1:
                raise RuntimeError(f"Mixed/unknown collision policy in {mesh.get_name()}: {surfaces}")
            blocking = True in policies
            kinds = [archetype(s) for s in surfaces]
            ground.nanite(mesh, surfaces, blocking, [k["id"] for k in kinds])
            if not unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, blocking):
                raise RuntimeError(f"Collision setup failed for {mesh.get_name()}")
            if blocking:
                got = mesh.get_num_triangles(0)
                # A modelled object (a hydrant, a bench, a tree) is a model's millimetre detail,
                # which Unreal's build welds; the city's own surfaces (walls, ground) are counted
                # face for face. What a model lost is reported per surface, not fatal.
                if all(MODEL_SURFACE.match(s) for s in surfaces):
                    # (A model surface may come in several meshes: tallied by surface set, below.)
                    key = tuple(sorted(set(surfaces)))
                    model_got[key] = model_got.get(key, 0) + got
                else:
                    fallback_triangles += got
            # Asset actor factories are not guaranteed to be available in commandlets.
            actor = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
            if actor is None:
                raise RuntimeError(f"Could not spawn static city actor for {mesh.get_name()}")
            actor.set_actor_rotation(unreal.Rotator(pitch=0, yaw=yaw, roll=0), False)
            actor.set_actor_label(f"Kerbside {tile['ix']},{tile['iz']} — {mesh.get_name()}")
            if up := ground_setup.lift_of(ground_setup.surface_of_label(str(actor.get_actor_label()))):
                actor.set_actor_location(unreal.Vector(0, 0, up), False, False)
            actor.set_folder_path("Kerbside/City")
            component = actor.get_component_by_class(unreal.StaticMeshComponent)
            if not component.set_static_mesh(mesh):
                raise RuntimeError(f"Could not attach city mesh {mesh.get_name()}")
            component.set_collision_profile_name("BlockAll" if blocking else "NoCollision")
            component.set_simulate_physics(False)
            # What it is, from the catalogue: its friction and bounce, whether it throws a shadow,
            # and tags a game reads (kerbside.archetype:..., kerbside.material:..., ...).
            if blocking:
                component.set_phys_material_override(physical_material(kinds[0]["material"], physics))
            component.set_cast_shadow(any(k["shadow"]["casts"] for k in kinds))
            # Rain wets what is out in it: not rooms, water or glass (weather_setup.receives_wet).
            wets = any(weather_setup.receives_wet(k) for k in kinds)
            component.set_editor_property("receives_decals", wets)
            kept_dry += int(not wets)
            origin, extent = actor.get_actor_bounds(False)
            for i, (o, e) in enumerate(((origin.x, extent.x), (origin.y, extent.y), (origin.z, extent.z))):
                lo[i], hi[i] = min(lo[i], o - e), max(hi[i], o + e)
            actor.set_editor_property("tags", [unreal.Name(tag) for tag in sorted(
                {f"kerbside.{field}:{value}" for k in kinds for field, value in
                 (("archetype", k["id"]), ("material", k["material"]), ("traversal", k["traversal"]))})])
            for k in kinds:
                archetype_counts[k["id"]] = archetype_counts.get(k["id"], 0) + 1
            layer = ground.dress(component, surfaces, tile)
            interiors.dress_windows(component, surfaces, tile)
            tile_actors.append((actor, surfaces))
            streaming.assign(actor, [k["id"] for k in kinds], layer)
            foliage_slots += foliage_setup.dress_component(component, surfaces, foliage)
            # What is left in the tile's own glTF materials: vertex colour x picture x tint.
            dresser.dress(component, surfaces, [str(s.material_slot_name) for s in slots])
            if not reuse:  # (The importer's notes, 110 KB a model and read in with the city, and the material nobody sees: settle_looks.py.)
                settle_looks.settle(mesh, [component.get_material(i) for i in range(len(slots))])
            unreal.EditorAssetLibrary.save_loaded_asset(mesh, only_if_is_dirty=False)
            meshes += 1
            colliders += int(blocking)
        for key, got in model_got.items():
            want = sum(tile["surfaces"].get(s, 0) for s in key)
            if got < want:
                model_welds["+".join(key)] = want - got
            fallback_triangles += max(got, want)
        expected_triangles = sum(n for surface, n in tile["surfaces"].items() if blocks(surface))
        # (UE 5.8's mesh build drops slivers the exporter kept: up to 0.02% of a tile seen, none a
        # wall. More than 1 in 2000 is a lost surface, and stops the import.)
        lost = expected_triangles - fallback_triangles
        if lost < 0 or lost > max(8, expected_triangles // 2000):
            raise RuntimeError(f"Collision lost/changed source faces in {tile['file']}: "
                               f"{fallback_triangles} fallback vs {expected_triangles} exported")
        collision_audit.append({"tile": tile["file"], "exported_blocking_triangles": expected_triangles,
                                "fallback_blocking_triangles": fallback_triangles, "slivers_dropped": lost,
                                "model_faces_welded": model_welds})
        room_meshes += import_rooms(tile, path.parent, f"{base}/tile_{tile['ix']}_{tile['iz']}_rooms{patch_tiles.folder_suffix(tile)}", manifest, actors, yaw, streaming, dresser)
        doors.hang(actors, tile)
        room_solids_setup.place(actors, streaming, tile, doors_setup.tile_doors(tile, path.parent) if rooms_enabled() else None)
        for key, n in street_lines_setup.lay(actors, tile, path.parent, base, ground, streaming).items():
            street_lines[key] = street_lines.get(key, 0) + n
        grass_sods += grass_setup.plant(actors, tile, path.parent, grown)
        # Each tile's Interchange results and build data let go before the next: held, a district
        # of 35 tiles took a 16 GB Mac 11 GB into swap and filled its disk (2026-12-21).
        unreal.SystemLibrary.collect_garbage()
        extras = lighting_setup.tile_extras(tile, path.parent)
        extras_by_tile[(tile["ix"], tile["iz"])] = extras
        lighting.place(actors, tile, extras)
        if (stood := quixel_trees.stand(actors, streaming, tile, path.parent, tile_actors)) is None:
            vegetation.plant(actors, tile, extras, tile_actors)
        else:
            groves += stood
        if spawn is None and tile.get("spawn_gltf_m"):
            spawn = tile["spawn_gltf_m"]
    part = {"meshes": meshes, "static_colliders": colliders, "room_meshes": room_meshes,
            "foliage_material_slots": foliage_slots, "grass_sods": grass_sods, "meshes_kept_dry": kept_dry,
            "collision_triangle_audit": collision_audit, "lo": lo, "hi": hi, "spawn_gltf_m": spawn,
            "sections": {"ground_rvt": ground.report(), "surfaces": dresser.report(), "night_lighting": lighting.report(), "vegetation": {**vegetation.report(), "quixel_trees": groves},
                         "interiors": interiors.report(), "doors": doors.report(), "pictures": pictures, "street_lines": street_lines}}
    if phase in ("start", "tiles"):
        name_of_patch = next((tile["patch"] for tile in tiles if tile.get("patch")), None)
        if name_of_patch:
            import edge_wear_setup
            unreal.log_warning(f"KERBSIDE PATCH corners {edge_wear_setup.lay(path.parent, base, yaw, actors, name_of_patch)}")
        for tile in tiles:
            if tile.get("patch_whole"):
                patch_tiles.count_new(actors, tile, path.parent)
        streaming.finish(actors)
        if not levels.save_current_level():
            raise RuntimeError(f"Saving {LEVEL} failed")
        if any(tile.get("patch") for tile in tiles):
            patch_tiles.forget(taken_up, Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir())))
            unreal.log_warning(f"KERBSIDE PATCHED {meshes} meshes, {grass_sods} sods into {LEVEL}")
            return
        parts = parts_dir()
        parts.mkdir(parents=True, exist_ok=True)
        name = "start" if phase == "start" else "tiles-" + hashlib.sha1(";".join(sorted(f"{t['ix']}:{t['iz']}" for t in tiles)).encode()).hexdigest()[:10]
        (parts / f"{name}.json").write_text(json.dumps(part, indent=1) + "\n")
        unreal.log(f"Kerbside import {phase}: {len(tiles)} tiles into {LEVEL}")
        return
    sections = {}
    if phase == "finish":
        merged = merge_parts([json.loads(f.read_text()) for f in sorted(parts_dir().glob("*.json"))])
        meshes, colliders, room_meshes = merged["meshes"], merged["static_colliders"], merged["room_meshes"]
        foliage_slots, grass_sods, kept_dry = merged["foliage_material_slots"], merged["grass_sods"], merged["meshes_kept_dry"]
        collision_audit, lo, hi, spawn, sections = merged["collision_triangle_audit"], merged["lo"], merged["hi"], merged["spawn_gltf_m"], merged["sections"]
        if len(collision_audit) != len(manifest["tiles"]):
            raise RuntimeError(f"{len(collision_audit)} of {len(manifest['tiles'])} tiles imported; finish refused")
        for tile in manifest["tiles"]:
            extras_by_tile[(tile["ix"], tile["iz"])] = lighting_setup.tile_extras(tile, path.parent)
    if colliders == 0 or spawn is None:
        raise RuntimeError("No world collision or supported road spawn; refusing release")
    # The wet film over everything the rain reaches, a little beyond the tiles.
    centre = unreal.Vector(*[(a + b) / 2 for a, b in zip(lo, hi, strict=True)])
    half = [(b - a) / 2 + 500 for a, b in zip(lo, hi, strict=True)]
    weather_setup.place_decals(actors, weather, centre, half)
    # Chips and cracks along the buildings' bare corners (edge_wear.mjs), where somebody has looked for them.
    import edge_wear_setup
    try:
        sections["edge_wear"] = edge_wear_setup.lay(path.parent, f"/Game/KerbsideRuntime/Tiles/City_{reuse}" if reuse else CONTENT, yaw, actors)
    except Exception as why:  # (a city with clean corners is still a city)
        unreal.log_error(f"Kerbside edge wear: none laid: {why}")
    world_now = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    crowd = crowd_setup.place(actors, world_now, manifest, path.parent, extras_by_tile)
    # Chaos vehicle traffic on the lanes (cars_setup.py: City Sample's and the template's cars).
    import cars_setup
    traffic = cars_setup.place(actors, world_now, manifest, path.parent)
    # The app's own people, traffic and economy, run by the sidecar (server/live) and drawn here
    # (AKerbsideLiveCity, live_city_setup.py): its models imported once, then the actor placed.
    import live_city_setup
    live = {"enabled": False, "reason": "KerbsideWorld built without AKerbsideLiveCity"}
    if live_city_setup.available():
        import people_setup
        people_setup.import_people()
        # The player is one of them too (or a mannequin, where they are not in the project).
        import characters_setup
        characters_setup.install()
        made = live_city_setup.import_models()
        live_city_setup.write_config(made["models"], made["kinds"], yaw)
        # What the player hears, the courthouse, and the look of what play.mjs stands in the street.
        import play_setup
        play_setup.install()
        # The basketball courts, and who plays on them (docs/181).
        import hoops_setup
        hoops_setup.install()
        live = live_city_setup.place_live_city(world_now, import_yaw=yaw, signals=live_city_setup.signal_lenses(extras_by_tile))
    globe = cesium_setup.place(actors, manifest)
    # The bay with waves, ponds, the view under water and swimming (water.json; water_setup.py).
    import water_setup
    water = water_setup.Water(manifest, path.parent)
    water.place(actors)
    # Every master marked for what it is drawn on (material_flags.py), or a game draws it grey.
    import material_flags
    material_flags.mark_all()
    # Probe-calibrated actor rotation makes world X=east, Y=south, Z=up in cm.
    # The player starts right outside their own front door, and stops at a wall nobody sees where the
    # city ends (start_place.py).
    import start_place

    def walked_on(name: str) -> bool:
        try:
            return archetype(canonical_surface(name.split("|")[0], manifest["surfaces"]))["traversal"] == "walk_on"
        except ValueError:
            return False

    begin = start_place.start(manifest, path.parent, spawn, walked_on, start_place.home())
    x, y, z = begin["xyz"]
    start = actors.spawn_actor_from_class(unreal.PlayerStart, unreal.Vector(x * 100, z * 100, y * 100 + 95), unreal.Rotator(pitch=0, yaw=begin["yaw"], roll=0))
    start.set_actor_label(f"Kerbside — start, {begin['where']}")
    edge = actors.spawn_actor_from_class(unreal.KerbsideWorldEdge, unreal.Vector(0, 0, 0))
    edge.set_actor_label("Kerbside — the end of the map (a wall nobody sees)")
    edge.set_folder_path("Kerbside/City")
    edge.set_editor_property("tiles", [unreal.IntPoint(ix, iz) for ix, iz in start_place.edge_tiles(manifest)])
    edge.set_editor_property("tile_cm", float(manifest["tile_m"]) * 100.0)
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    world.get_world_settings().set_editor_property("default_game_mode", unreal.KerbsideGameMode.static_class())
    streaming.finish(actors)
    if not levels.save_current_level():
        raise RuntimeError("City save failed; default map unchanged")
    # Only make the city the default after it actually exists and collision import passed,
    # and not for a trial import (KERBSIDE_KEEP_DEFAULT_MAP=1): that is opened by its path.
    if os.environ.get("KERBSIDE_KEEP_DEFAULT_MAP") != "1":
        from install_runtime import ENGINE_CONFIG, managed_config
        config = Path(unreal.Paths.project_dir()) / "Config/DefaultEngine.ini"
        maps = ("\n[/Script/EngineSettings.GameMapsSettings]\n"
                f"GameDefaultMap={LEVEL}.{MAP_NAME}\nEditorStartupMap={LEVEL}.{MAP_NAME}\n")
        config.write_text(managed_config(config.read_text(), ENGINE_CONFIG + maps))
    report = {"schema_version": 1, "level": LEVEL, "manifest": str(path),
              "diagnostic_only": manifest.get("diagnostic_only", False),
              "diagnostic_reuse_revision": reuse,
              "renderer_sha256": manifest["renderer_sha256"], "meshes": meshes,
              "static_colliders": colliders,
              "foliage_material_slots": foliage_slots, "grass_sods": grass_sods, "spawn_gltf_m": spawn, "import_yaw": yaw, "start": begin,
              "collision_triangle_audit": collision_audit,
              "ground_rvt": ground.report(),
              "night_lighting": lighting.report(), "vegetation": vegetation.report(),
              "interiors": interiors.report(), "doors": doors.report(), "room_meshes": room_meshes, "downloaded": fetched,
              "pictures": pictures, "street_lines": street_lines, "import_phase": phase, "batches": sections,
              "crowd": crowd, "traffic": traffic, "live_city": live, "cesium": globe, "water": water.report(),
              "streaming": streaming.report(str(engine_paths.find_engine() or "<engine>"),
                                            unreal.Paths.convert_relative_path_to_full(unreal.Paths.get_project_file_path()), LEVEL),
              "object_catalogue": {"version": CATALOGUE["version"], "physical_materials": sorted(physics),
                                   "archetype_meshes": dict(sorted(archetype_counts.items()))},
              "physics": "Chaos static triangle collision + CharacterMovement capsule; friction dry to wet with the weather",
              "weather": {"wet_decals": 2, "meshes_kept_dry": kept_dry,
                          "collection": weather_setup.MPC, "weathers": [str(n) for n in unreal.KerbsideCelestialSky.weather_names()]},
              "lighting": "Epic Celestial Vault sun/moon/clouds, SF live clock + realtime SkyLight + volumetric fog",
              "validation_state": "requires native walking/shadow/spawn acceptance; NOT release approved"}
    dest = Path(unreal.Paths.project_saved_dir()) / "KerbsideValidation/import.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(report, indent=2) + "\n")
    unreal.log(json.dumps(report))


if __name__ == "__main__":
    main()
