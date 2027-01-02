"""World Partition and HLODs for the imported city: near detail streams, far stays as a stand-in.

Before, the city map was one level: every tile's every mesh, collider and grass field loaded at
once, near or not. A World Partition map loads the squares round the player (its runtime grid) in
full and draws one stand-in (HLOD) of the rest, built offline from the same meshes and always there:

* ground   -> HL_KerbsideGround, UKerbsideFarGroundBuilder: a square's ground in one trimmed mesh,
  still reading the ground RVT, so roads do not change colour where streaming ends, and with nothing
  to collide with (the ground meshes themselves brought every kerb's collision with them);
* buildings and structures -> HL_KerbsideBuildings, UKerbsideFarBuilder: one small merged shell per
  square in each surface's mean colour (KerbsideFar.cpp), no picture, its panes lit at night;
* trees    -> HL_KerbsideTrees, Instancing;
* paint is always in, the whole city's (576 models, 34 MB): the far ground reads it too, so a street has its
  lines to the end, and none is ever seen to come in (docs/203);
* furniture, fences, rooms and grass have no stand-in: near detail only.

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
#: HLOD layer name -> its builder: an unreal.HLODLayerType member, or a class of the plugin's own.
#: (Unreal's Mesh Approximate is built for Windows alone: on a Mac it stops the build.)
LAYERS = {"ground": ("HL_KerbsideGround", "KerbsideFarGroundBuilder"),
          "buildings": ("HL_KerbsideBuildings", "KerbsideFarBuilder"),
          "trees": ("HL_KerbsideTrees", "INSTANCING")}
#: The city in full: squares of the exporter's own (cells.mjs CELL_M), read in when they come within
#: NEAR_CM of the player. Past it a pixel of the app's window is a quarter of a metre and more.
CELL_CM = 12500
NEAR_CM = 20000
#: Rooms behind windows are drawn to 130 m (setup_world.ROOMS_DRAWN_CM) and were half of all the models read in: a ring of
#: their own, in squares half as wide, read in just before they are drawn (KerbsideStreaming.cpp SetUpRing).
ROOMS_RING = "Rooms"
ROOMS_CELL_CM = 6250
ROOMS_NEAR_CM = 14000
#: The far buildings' material (KerbsideFar.cpp MaterialPath): the corners' colours, and by night the
#: panes -- corners with no alpha -- lit in some rooms and not in others.
FAR_MATERIAL = "M_KerbsideFar"
FAR_ROOM_CM = 240
FAR_LIT = 0.38
FAR_NIGHT = f"""float3 cell = floor(P / {FAR_ROOM_CM:.1f} + 0.01);
float room = frac(sin(dot(cell, float3(12.9898, 78.233, 37.719))) * 43758.5453);
return (1.0 - Pane) * Night * step(room, {FAR_LIT}) * float3(1.0, 0.70, 0.40) * (0.45 + room);"""
#: Actor labels the importer gives what stands in one place (setup_world, foliage_setup).
STREAMED_LABEL = re.compile(r"^Kerbside (grass |lamps |trees |rooms |spots |leaves |edge wear )?-?\d+,-?\d+")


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
    far_material()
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
            own = not builder.isupper()
            layer.set_editor_property("layer_type", unreal.HLODLayerType.CUSTOM if own else getattr(unreal.HLODLayerType, builder))
            if own:
                # (By its path: Python is given no name for a class no blueprint can use.)
                layer.set_editor_property("hlod_builder_class", unreal.load_class(None, f"/Script/KerbsideWorld.{builder}"))
        except Exception as error:
            raise RuntimeError(f"HLODLayer.layer_type {builder} could not be set ({error}); "
                               "import with KERBSIDE_WORLD_PARTITION=0") from error
        layer.set_editor_property("is_spatially_loaded", False)
        layer.set_editor_property("parent_layer", None)
        made[kind] = layer
    for layer in made.values():
        unreal.EditorAssetLibrary.save_loaded_asset(layer, only_if_is_dirty=False)
    return made


def far_material():
    """What every far building wears: made once."""
    path = f"{FOLDER}/{FAR_MATERIAL}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    import skins
    from live_city_setup import _to_the_eye
    from surfaces_setup import night_input
    lib = unreal.MaterialEditingLibrary
    material = unreal.AssetToolsHelpers.get_asset_tools().create_asset(FAR_MATERIAL, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    material.set_editor_property("used_with_nanite", True)
    material.set_editor_property("two_sided", True)
    colour = lib.create_material_expression(material, unreal.MaterialExpressionVertexColor, -700, 0)
    rough = lib.create_material_expression(material, unreal.MaterialExpressionConstant, -400, 200)
    rough.set_editor_property("r", 0.8)
    if not (lib.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
            and lib.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)):
        raise RuntimeError(f"{FAR_MATERIAL}: its colour did not connect")
    lit = skins.custom(material, FAR_NIGHT, ["Pane", "Night", "P"], returns="3", at=(-300, 400), description="Kerbside far panes by night")
    place = lib.create_material_expression(material, unreal.MaterialExpressionWorldPosition, -700, 600)
    for source, pin, key in ((colour, "A", "Pane"), (night_input(material, -700, 450), "", "Night"), (place, "", "P")):
        if not lib.connect_material_expressions(source, pin, lit, key):
            raise RuntimeError(f"{FAR_MATERIAL}: {key} did not connect")
    lib.connect_material_property(_to_the_eye(material, lit), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    lib.recompile_material(material)
    unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return material


class Streaming:
    def __init__(self):
        self.on = enabled()
        self.layers = ensure_layers() if self.on else {}
        self.counts = {"ground": 0, "buildings": 0, "trees": 0, "near_only": 0, "always_loaded": 0, "paint": 0}

    def set_up_map(self, world) -> None:
        """The map's own settings, once, as it is made (KerbsideStreaming.cpp)."""
        if not self.on:
            return
        library = unreal.KerbsideStreamingLibrary
        if not library.set_up_city(world, CELL_CM, NEAR_CM, list(self.layers.values())):
            raise RuntimeError("The new map's streaming could not be set up")
        if not library.set_up_ring(world, ROOMS_RING, ROOMS_CELL_CM, ROOMS_NEAR_CM):
            raise RuntimeError("The new map's ring of rooms could not be set up")
        self.said = library.describe_city(world)
        unreal.log(f"Kerbside streaming: {self.said}")

    def assign(self, actor, archetype_ids: list[str], layer: str | None, near_only: bool = False, ring: str | None = None) -> None:
        """``near_only``: never in a far stand-in (a house's rooms are not part of its outside). ``ring``: one of its own."""
        if not self.on:
            return
        if ring:
            actor.set_editor_property("runtime_grid", ring)
        if layer == "paint" and not near_only:
            actor.set_editor_property("is_spatially_loaded", False)
            self.counts["paint"] += 1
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
    library.load_actors(guids)            # (UE 5.8's says nothing back)
    return len(guids)
