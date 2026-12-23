"""World Partition and HLODs for the imported city: near detail streams, far stays as a stand-in.

Before, the city map was one level: every tile's every mesh, collider and grass field loaded at
once, near or not. A World Partition map loads the squares round the player (its runtime grid) in
full and draws one stand-in (HLOD) of the rest, built offline from the same meshes and always there:

* ground   -> HL_KerbsideGround, Instancing: the far ground is the ground meshes themselves
  (Nanite), still reading the ground RVT, so roads do not change colour where streaming ends;
* buildings and structures -> HL_KerbsideBuildings, MeshApproximate: one small merged shell per
  square with its colours baked into one picture;
* trees    -> HL_KerbsideTrees, Instancing;
* paint, furniture, fences, rooms and grass have no stand-in: near detail only.

There is no level between (the owner, 2026-12-23): what is near enough to see well is there in full.
A stand-in the map's own settings do not name is dropped at the build and the map's default one takes
its place, which was a second copy of the whole city, rooms and all: KerbsideStreaming.cpp names them.

Always loaded: the sky, the ground RVT volumes, the wet-street decals, the player start; they are
one per city, not per place. Build the HLODs after import with ``hlod_build_command`` (a separate
commandlet, ``tools/unreal/build_hlods.py``). KERBSIDE_WORLD_PARTITION=0 imports a plain level, as
before.
"""

from __future__ import annotations

import os
import re

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

FOLDER = "/Game/KerbsideRuntime/HLOD"
#: HLOD layer name -> its builder (unreal.HLODLayerType member).
LAYERS = {"ground": ("HL_KerbsideGround", "INSTANCING"),
          "buildings": ("HL_KerbsideBuildings", "MESH_APPROXIMATE"),
          "trees": ("HL_KerbsideTrees", "INSTANCING")}
#: The city in full: squares of the exporter's own (cells.mjs CELL_M), read in when they come within
#: NEAR_CM of the player. Past it a pixel of the app's window is a quarter of a metre and more.
CELL_CM = 12500
NEAR_CM = 20000
#: The far buildings: what a pixel at NEAR_CM can show, and no more. Voxels of 60 cm, a face kept
#: where leaving it out would move the wall by 25 cm; one picture a square, 1024 on a side.
FAR_SHELL = {"approximation_accuracy": .6, "geometric_deviation": .25, "clamp_voxel_dimension": 512,
             "support_ray_tracing": False, "allow_distance_field": False}
FAR_PICTURE_PX = 1024
#: Actor labels the importer gives what stands in one place (setup_world, foliage_setup).
STREAMED_LABEL = re.compile(r"^Kerbside (grass |lamps |trees |rooms |spots )?-?\d+,-?\d+")


def enabled() -> bool:
    return os.environ.get("KERBSIDE_WORLD_PARTITION", "1") != "0"


def hlod_kind(archetype_ids: list[str], layer: str | None) -> str | None:
    """Which HLOD layer a city mesh belongs to, or None for near detail only."""
    if layer == "paint":
        return None
    if layer == "ground":
        return "ground"
    if any(a.startswith(("building.", "structure.")) for a in archetype_ids):
        return "buildings"
    if any(a in {"vegetation.tree", "vegetation.foliage"} for a in archetype_ids):
        return "trees"
    return None


def streamed(label: str) -> bool:
    """Tile meshes and grass fields stream with their place; every other actor is one per city."""
    return bool(STREAMED_LABEL.match(label))


def hlod_build_command(engine: str, project: str, level: str) -> list[str]:
    """The commandlet that builds the map's HLOD actors after import."""
    return [f"{engine}/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor", project, level,
            "-run=WorldPartitionBuilderCommandlet", "-Builder=WorldPartitionHLODsBuilder",
            "-SetupHLODs", "-BuildHLODs", "-AllowCommandletRendering", "-Unattended", "-NoSplash"]


# ---- in the editor ------------------------------------------------------------------------


def new_level(levels, path: str) -> bool:
    """A World Partition map when enabled, else a plain one (as before)."""
    if not enabled():
        return levels.new_level(path)
    try:
        return levels.new_level(path, True)
    except TypeError as error:
        raise RuntimeError("This engine's LevelEditorSubsystem.new_level takes no partitioned flag; "
                           "import with KERBSIDE_WORLD_PARTITION=0") from error


def ensure_layers() -> dict:
    tools = unreal.AssetToolsHelpers.get_asset_tools()
    made = {}
    for kind, (name, builder) in LAYERS.items():
        path = f"{FOLDER}/{name}"
        layer = unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None
        if layer is None:
            factory_class = getattr(unreal, "HLODLayerFactory", None)
            layer = tools.create_asset(name, FOLDER, unreal.HLODLayer, factory_class() if factory_class else None)
            if layer is None:
                raise RuntimeError(f"Could not create HLOD layer {path}")
        try:
            layer.set_editor_property("layer_type", getattr(unreal.HLODLayerType, builder))
        except Exception as error:  # noqa: BLE001 -- name the engine API this needs
            raise RuntimeError(f"HLODLayer.layer_type {builder} could not be set ({error}); "
                               "import with KERBSIDE_WORLD_PARTITION=0") from error
        layer.set_editor_property("is_spatially_loaded", False)
        layer.set_editor_property("parent_layer", None)
        if builder == "MESH_APPROXIMATE":
            shape_far(layer)
        made[kind] = layer
    for layer in made.values():
        unreal.EditorAssetLibrary.save_loaded_asset(layer, only_if_is_dirty=False)
    return made


def shape_far(layer) -> None:
    """A far square's shell and its one picture, as FAR_SHELL says."""
    settings = layer.get_editor_property("hlod_builder_settings")
    shell = settings.get_editor_property("mesh_approximation_settings")
    for name, value in FAR_SHELL.items():
        shell.set_editor_property(name, value)
    picture = shell.get_editor_property("material_settings")
    # (Unreal's own enum repeats its name in its members', and which part Python drops differs by version.)
    one_size = next(m for m in dir(unreal.TextureSizingType) if m.endswith("USE_SINGLE_TEXTURE_SIZE"))
    picture.set_editor_property("texture_sizing_type", getattr(unreal.TextureSizingType, one_size))
    picture.set_editor_property("texture_size", unreal.IntPoint(FAR_PICTURE_PX, FAR_PICTURE_PX))
    # (Its colour is all that reads at that distance: no pictures of its bumps, shine or metal.)
    for name in ("normal_map", "metallic_map", "roughness_map", "specular_map", "ambient_occlusion_map"):
        picture.set_editor_property(name, False)
    shell.set_editor_property("material_settings", picture)
    settings.set_editor_property("mesh_approximation_settings", shell)


class Streaming:
    def __init__(self):
        self.on = enabled()
        self.layers = ensure_layers() if self.on else {}
        self.counts = {"ground": 0, "buildings": 0, "trees": 0, "near_only": 0, "always_loaded": 0}

    def set_up_map(self, world) -> None:
        """The map's own settings, once, as it is made (KerbsideStreaming.cpp)."""
        if not self.on:
            return
        library = unreal.KerbsideStreamingLibrary
        if not library.set_up_city(world, CELL_CM, NEAR_CM, list(self.layers.values())):
            raise RuntimeError("The new map's streaming could not be set up")
        self.said = library.describe_city(world)
        unreal.log(f"Kerbside streaming: {self.said}")

    def assign(self, actor, archetype_ids: list[str], layer: str | None, near_only: bool = False) -> None:
        """``near_only``: never in a far stand-in (a house's rooms are not part of its outside)."""
        if not self.on:
            return
        kind = None if near_only else hlod_kind(archetype_ids, layer)
        # (Said of the near-only ones too: an actor told nothing is given the map's own stand-in.)
        actor.set_editor_property("hlod_layer", self.layers[kind] if kind else None)
        actor.set_editor_property("enable_auto_lod_generation", bool(kind))
        self.counts[kind or "near_only"] += 1

    def finish(self, actors) -> None:
        """Everything not placed per tile is loaded wherever the player is."""
        if not self.on:
            return
        for actor in actors.get_all_level_actors():
            if not streamed(actor.get_actor_label()):
                actor.set_editor_property("is_spatially_loaded", False)
                self.counts["always_loaded"] += 1

    def report(self, engine_hint: str, project: str, level: str) -> dict:
        if not self.on:
            return {"world_partition": False}
        return {"world_partition": True, "hlod_layers": {k: v[0] for k, v in LAYERS.items()},
                "near_cm": NEAR_CM, "cell_cm": CELL_CM,
                "actors": self.counts, "hlods_built": False,
                "hlod_build_command": hlod_build_command(engine_hint, project, level)}


def load_everything() -> int:
    """In a World Partition map the editor loads no cell by itself: load every actor, for the
    scripts that audit or change the whole city. Returns how many were loaded (0: not partitioned)."""
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if not world or not world.get_world_settings().get_editor_property("world_partition"):
        return 0
    library = unreal.WorldPartitionBlueprintLibrary
    found = library.get_actor_descs()
    ok, descs = found if isinstance(found, tuple) else (True, found)
    if not ok:
        raise RuntimeError("Could not list the map's World Partition actors")
    guids = [d.get_editor_property("guid") for d in descs]
    if guids and not library.load_actors(guids):
        raise RuntimeError("Could not load the map's World Partition actors")
    return len(guids)
