"""World Partition and HLODs for the imported city: near detail streams, far stays as a stand-in.

Before, the city map was one level: every tile's every mesh, collider and grass field loaded at
once, near or not. A World Partition map loads the tiles round the player (its runtime grid) and
draws a hierarchical LOD (HLOD) of the rest, built offline from the same meshes:

* ground   -> HL_KerbsideGround, Instancing: the far ground is the ground meshes themselves
  (Nanite), still reading the ground RVT, so roads do not change colour where streaming ends;
* buildings and structures -> HL_KerbsideBuildings, MeshApproximate: one merged, simplified
  shell per cell with its materials baked, the large saving at a distance;
* far off, those shells are merged again, coarser, into HL_KerbsideFar, always in memory;
* trees    -> HL_KerbsideTrees, Instancing;
* paint, furniture, fences and grass have no HLOD: near detail only.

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
          "trees": ("HL_KerbsideTrees", "INSTANCING"),
          "far": ("HL_KerbsideFar", "MESH_APPROXIMATE")}
#: The three levels of the city, prepared once and only ever loaded (docs/157): in full round the
#: player (the map's own runtime grid), the buildings' merged shells out to MEDIUM_CM, and past that
#: a coarser one of the same shells that is always in memory, so there is something to see at once
#: wherever the camera turns. The ground and the trees far off are the near ones' own meshes.
MEDIUM_CM = 90000
MEDIUM_CELL_CM = 25600
LAYER_SETTINGS = {"buildings": {"is_spatially_loaded": True, "cell_size": MEDIUM_CELL_CM, "loading_range": float(MEDIUM_CM)},
                  "ground": {"is_spatially_loaded": False}, "trees": {"is_spatially_loaded": False},
                  "far": {"is_spatially_loaded": False}}
PARENTS = {"buildings": "far"}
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
        for name_, value in LAYER_SETTINGS[kind].items():
            layer.set_editor_property(name_, value)
        made[kind] = layer
    for kind, parent in PARENTS.items():
        made[kind].set_editor_property("parent_layer", made[parent])
    for layer in made.values():
        unreal.EditorAssetLibrary.save_loaded_asset(layer, only_if_is_dirty=False)
    return made


class Streaming:
    def __init__(self):
        self.on = enabled()
        self.layers = ensure_layers() if self.on else {}
        self.counts = {"ground": 0, "buildings": 0, "trees": 0, "near_only": 0, "always_loaded": 0}

    def assign(self, actor, archetype_ids: list[str], layer: str | None, near_only: bool = False) -> None:
        """``near_only``: never in a far stand-in (a house's rooms are not part of its outside)."""
        if not self.on:
            return
        kind = None if near_only else hlod_kind(archetype_ids, layer)
        if kind:
            actor.set_editor_property("hlod_layer", self.layers[kind])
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
