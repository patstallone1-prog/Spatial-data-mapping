"""Unreal's water for the imported city: the bay with waves, ponds still, a view under the surface,
and swimming.

The page draws its own water, so the export leaves water out and writes where it is instead
(``water.json``, tools/unreal/water_outlines.mjs): each body's shore and still surface, the open
bay marked ``ocean``. Here:

* every body goes into one ``AKerbsideWaterLevels``: where the walker swims (UKerbsideMovement,
  KerbsideWater.h), which needs no plugin;
* with Unreal's Water plugin (enabled by install_runtime / the Kerbside plugin), a ``WaterZone``
  over the city and one ``WaterBodyOcean`` over the whole bay (BAY) with Gerstner waves -- short and
  steep, the bay's afternoon chop from the west-north-west -- and a still ``WaterBodyLake`` for
  each pond and lagoon. Water bodies carry their own underwater view (fog, colour, light
  falling off with depth) once the camera is under; the water reflects the sky and the buildings
  by Lumen (install_runtime: r.ReflectionMethod=1).

KERBSIDE_WATER=0 imports without it.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

import unreal

FOLDER = "/Game/KerbsideRuntime/Water"
WAVES = "WW_KerbsideBay"
#: Unreal's own ocean waves, used if Kerbside's cannot be made.
EPIC_WAVES = "/Water/Waves/GerstnerWaves_Ocean.GerstnerWaves_Ocean"
#: The bay's waves in centimetres: long and low, as inside the seawalls on a fair day, from the west-north-west
#: (the sea breeze through the Golden Gate): 3-24 m from crest to crest, 1-6 cm from trough to crest, a hand's breadth
#: where they meet. (22 cm, 1.5-18 m and steep, broke over Fort Mason's pier; 9 cm still looked an open sea, and the
#: owner found it "very choppy" on 29 December 2026.)
CHOP = {"num_waves": 14, "seed": 11, "randomness": 0.35,
        "min_wavelength": 300.0, "max_wavelength": 2400.0, "wavelength_falloff": 1.6,
        "min_amplitude": 0.5, "max_amplitude": 3.0, "amplitude_falloff": 1.8,
        "wind_angle_deg": 20.0, "direction_angular_spread_deg": 45.0,
        "small_wave_steepness": 0.15, "large_wave_steepness": 0.08, "steepness_falloff": 1.0}
#: The bay's own instance of Unreal's ocean material: the ripples its pictures draw on the waves, softer (its own
#: figures: 0.25 near, 0.3 and 0.25 far off), wider and slower, and no foam laid on still water.
BAY_MATERIAL, BAY_PARENT = "MI_KerbsideBay", "/Water/Materials/WaterSurface/Water_Material_Ocean"
BAY_LOOK = {"Default Near Normal Strength": 0.1, "Default Distant Normal Strength": 0.1, "Default Distant Normal StrengthB": 0.08,
            "Default Near Water Scale": 768.0, "Default Disant Water Speed": 0.4, "Foam Opacity": 0.35}
#: The bay is murky: one sees a metre or two into it. Unreal's ocean is ten times as clear (absorption 10, 150, 350 cm
#: times 8; scattering 0.5), so the bed three metres down shone teal and stopped at a straight line where the built
#: ground ends (seen 2026-12-30). Both by the same ten: the colour of the deep stays as it was.
BAY_MURK = {"Absorption": (10.0, 150.0, 350.0, 0.8), "Scattering": (1.0, 1.0, 1.0, 5.0)}


#: The seawall's stone: the page's stone photograph (Poly Haven stone_wall, docs/textures/near),
#: laid on every face by world position (the blocks are scaled, so their own uvs would stretch),
#: darker and greener where the tide wets it, a band to half a metre over the still water.
SEAWALL = "M_KerbsideSeawall"
SEAWALL_HLSL = r"""
float3 n = abs(normalize(N));
n = n / (n.x + n.y + n.z);
float3 c = Texture2DSample(Photo, PhotoSampler, W.yz / TileCm).rgb * n.x
         + Texture2DSample(Photo, PhotoSampler, W.xz / TileCm).rgb * n.y
         + Texture2DSample(Photo, PhotoSampler, W.xy / TileCm).rgb * n.z;
float wet = 1.0 - smoothstep(SeaZ + 20.0, SeaZ + 60.0, W.z);
float3 weed = c * float3(0.42, 0.50, 0.40);
return lerp(c * 0.95, weed, wet * 0.85);
"""


#: The bay as drawn, in metres (x0, z0, x1, z1): from under the Marina's shore out past where the far
#: sea's sheet begins (far_city.mjs BAY_TILES). Unreal's ocean is drawn everywhere in its extent but
#: inside its spline, which is an ISLAND: given the bay's own outline it left out the bay. So the
#: spline is ten metres of dry land well inside the city, and the shore is where the ground rises.
BAY = (-3550.0, -3300.0, 550.0, -650.0)
ISLAND = (-1000.0, -680.0, 10.0)


def in_bay(x: float, z: float) -> bool:
    return BAY[0] <= x <= BAY[2] and BAY[1] <= z <= BAY[3]


def seawall_material():
    """The seawall's material, made once (SEAWALL_HLSL over the stone photograph)."""
    lib = unreal.EditorAssetLibrary
    path = f"{FOLDER}/{SEAWALL}"
    if lib.does_asset_exist(path):
        return lib.load_asset(path)
    import ground_setup
    photo = ground_setup.ensure_photos().get("stone") or _import_stone()
    mel = unreal.MaterialEditingLibrary
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(SEAWALL, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    custom = X(unreal.MaterialExpressionCustom, -500, 0)
    custom.set_editor_property("code", SEAWALL_HLSL)
    custom.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    ports = []
    for name in ("W", "N", "TileCm", "SeaZ", "Photo"):
        port = unreal.CustomInput()
        port.set_editor_property("input_name", name)
        ports.append(port)
    custom.set_editor_property("inputs", ports)
    world = X(unreal.MaterialExpressionWorldPosition, -900, -200)
    normal = X(unreal.MaterialExpressionVertexNormalWS, -900, -100)
    tile = X(unreal.MaterialExpressionScalarParameter, -900, 0)
    tile.set_editor_property("parameter_name", "TileCm")
    tile.set_editor_property("default_value", 200.0)
    sea = X(unreal.MaterialExpressionScalarParameter, -900, 100)
    sea.set_editor_property("parameter_name", "SeaZ")
    sea.set_editor_property("default_value", 0.0)
    texture = X(unreal.MaterialExpressionTextureObjectParameter, -900, 200)
    texture.set_editor_property("parameter_name", "Photo")
    if photo:
        texture.set_editor_property("texture", photo)
    for source, port in ((world, "W"), (normal, "N"), (tile, "TileCm"), (sea, "SeaZ"), (texture, "Photo")):
        mel.connect_material_expressions(source, "", custom, port)
    mel.connect_material_property(custom, "", unreal.MaterialProperty.MP_BASE_COLOR)
    rough = X(unreal.MaterialExpressionConstant, -500, 200)
    rough.set_editor_property("r", 0.85)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    lib.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


def _import_stone():
    root = Path(__file__).resolve().parents[2] / "docs/textures/near/stone-color.jpg"
    if not root.exists():
        return None
    task = unreal.AssetImportTask()
    task.filename = str(root)
    task.destination_path = f"{FOLDER}/Photos"
    task.automated = True
    task.replace_existing = True
    task.save = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    return unreal.EditorAssetLibrary.load_asset(f"{FOLDER}/Photos/stone-color")


def enabled() -> bool:
    return os.environ.get("KERBSIDE_WATER", "1") != "0"


def plugin_present() -> bool:
    return all(hasattr(unreal, name) for name in ("WaterBodyOcean", "WaterBodyLake", "WaterZone"))


def ue_xy(x: float, z: float) -> tuple[float, float]:
    """glTF metres (x east, z south) to the imported city's centimetres (X east, Y south)."""
    return x * 100.0, z * 100.0


def load(manifest: dict, export: Path) -> dict | None:
    entry = manifest.get("water")
    if not entry:
        return None
    path = (export / entry["file"]).resolve()
    if not path.is_relative_to(export.resolve()):
        raise ValueError("water.json path escapes export directory")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != entry["sha256"]:
        raise ValueError("Stale/corrupt water.json")
    return json.loads(raw)


def _waves():
    """Kerbside's bay chop as a Water Waves asset; Unreal's own ocean waves if it cannot be made."""
    path = f"{FOLDER}/{WAVES}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path), "kerbside"
    try:
        factory = unreal.WaterWavesAssetFactory() if hasattr(unreal, "WaterWavesAssetFactory") else None
        # (UE 5.8's Python has the factory but not the asset class: the factory says which it makes.)
        cls = getattr(unreal, "WaterWavesAsset", None) or (factory.get_editor_property("supported_class") if factory else None)
        asset = unreal.AssetToolsHelpers.get_asset_tools().create_asset(WAVES, FOLDER, cls, factory)
        waves = unreal.new_object(unreal.GerstnerWaterWaves, outer=asset)
        generator = unreal.new_object(unreal.GerstnerWaterWaveGeneratorSimple, outer=waves)
        for name, value in CHOP.items():
            generator.set_editor_property(name, value)
        waves.set_editor_property("gerstner_wave_generator", generator)
        asset.set_editor_property("water_waves", waves)
        unreal.EditorAssetLibrary.save_loaded_asset(asset, only_if_is_dirty=False)
        return asset, "kerbside"
    except Exception as error:  # (the plugin's API moves between versions)
        unreal.log_warning(f"Kerbside water: own waves not made ({error}); using Unreal's ocean waves")
        epic = unreal.load_asset(EPIC_WAVES)
        return epic, "epic" if epic else "none"


def bay_material():
    """BAY_MATERIAL as BAY_LOOK says. A name Unreal's material does not know is an error, not a wish."""
    path, lib, edit = f"{FOLDER}/{BAY_MATERIAL}", unreal.EditorAssetLibrary, unreal.MaterialEditingLibrary
    # (In a short run the engine's own folders are not listed yet, and the parent came back as nothing: seen 2026-12-30.)
    unreal.AssetRegistryHelpers.get_asset_registry().scan_paths_synchronous(["/Water"], False)
    parent = lib.load_asset(BAY_PARENT)
    if parent is None:
        raise RuntimeError(f"Kerbside water: {BAY_PARENT} did not load")
    look = lib.load_asset(path) if lib.does_asset_exist(path) else unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        BAY_MATERIAL, FOLDER, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    if look.get_editor_property("parent") != parent:
        edit.set_material_instance_parent(look, parent)
    known = {str(n) for n in edit.get_scalar_parameter_names(look)}
    if missing := set(BAY_LOOK) - known:
        raise RuntimeError(f"Kerbside water: Unreal's ocean has no {sorted(missing)}")
    for name, value in BAY_LOOK.items():
        edit.set_material_instance_scalar_parameter_value(look, name, value)
    if missing := set(BAY_MURK) - {str(n) for n in edit.get_vector_parameter_names(look)}:
        raise RuntimeError(f"Kerbside water: Unreal's ocean has no {sorted(missing)}")
    for name, value in BAY_MURK.items():
        edit.set_material_instance_vector_parameter_value(look, name, unreal.LinearColor(*value))
    edit.update_material_instance(look)
    lib.save_loaded_asset(look, only_if_is_dirty=False)
    return look


def _set_waves(actor, waves) -> bool:
    """The bay's waves on an ocean body. UE 5.8 takes the waves object (a WaterWavesBase), not the
    asset that holds it; earlier versions took the asset. Neither: the ocean keeps its default."""
    for candidate in (waves, _inner_waves(waves)):
        if candidate is None:
            continue
        try:
            actor.set_water_waves(candidate)
            return True
        except Exception as error:  # (the plugin's API moves between versions)
            last = error
    unreal.log_warning(f"Kerbside water: waves not set on the bay ({last}); its default waves stay")
    return False


def _inner_waves(waves):
    try:
        return waves.get_editor_property("water_waves")
    except Exception:  # (not an asset holding waves)
        return None


def _body(actors, cls, body: dict, label: str):
    x, y = ue_xy(*body.get("at", body["outline"][0]))
    z = body["surface_y"] * 100.0
    actor = actors.spawn_actor_from_class(cls, unreal.Vector(x, y, z))
    actor.set_actor_label(label)
    actor.set_folder_path("Kerbside/Water")
    spline = actor.get_water_spline()
    spline.clear_spline_points(False)
    for px, pz in body["outline"]:
        sx, sy = ue_xy(px, pz)
        spline.add_spline_point(unreal.Vector(sx, sy, z), unreal.SplineCoordinateSpace.WORLD, False)
    spline.set_closed_loop(True, False)
    spline.update_spline()
    if hasattr(actor, "post_edit_change"):  # rebuild the body's mesh from its new shore
        actor.post_edit_change()
    return actor


class Water:
    def __init__(self, manifest: dict, export: Path):
        self.data = load(manifest, export) if enabled() else None
        self.counts = {"bodies": 0, "oceans": 0, "lakes": 0, "swim_bodies": 0, "waves": None,
                       "plugin": plugin_present(), "reason": None}

    def place(self, actors) -> None:
        if not enabled():
            self.counts["reason"] = "KERBSIDE_WATER=0"
            return
        if not self.data or not self.data.get("bodies"):
            self.counts["reason"] = "the export has no water.json (export_tiles.mjs --water-only <export>)"
            return
        bodies = self.data["bodies"]
        levels = actors.spawn_actor_from_class(unreal.KerbsideWaterLevels, unreal.Vector(0, 0, 0))
        levels.set_actor_label("Kerbside water — where the walker swims")
        levels.set_folder_path("Kerbside/Water")
        for body in bodies:
            outline = [unreal.Vector2D(*ue_xy(x, z)) for x, z in body["outline"]]
            levels.add_body(outline, body["surface_y"] * 100.0, unreal.Name(body["kind"]))
            self.counts["swim_bodies"] += 1
        if not plugin_present():
            self.counts["reason"] = "Unreal's Water plugin is off: swimming only, no water drawn"
            return
        x0, z0, x1, z1 = self.data["bounds"]
        if any(b["kind"] == "ocean" for b in bodies):
            x0, z0, x1, z1 = min(x0, BAY[0]), min(z0, BAY[1]), max(x1, BAY[2]), max(z1, BAY[3])
        zone = self.lay_zone(actors, (x0, z0, x1, z1), self.data["sea_y"])
        for n, body in enumerate(bodies):
            if body["kind"] == "ocean" or self.is_bay(body):
                if not self.counts["oceans"]:
                    self.lay_bay(actors, self.data["sea_y"], zone)
            else:
                name = body.get("name") or f"pond {n}"
                _body(actors, unreal.WaterBodyLake, body, f"Kerbside {name}")
                self.counts["lakes"] += 1
            self.counts["bodies"] += 1
        self.build_shore(actors)

    def is_bay(self, body: dict) -> bool:
        """A stretch of the bay an export closed off as a pond: at the sea's height, by the shore."""
        xs, zs = [p[0] for p in body["outline"]], [p[1] for p in body["outline"]]
        return abs(body["surface_y"] - self.data["sea_y"]) < 0.05 and in_bay((min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2)

    def lay_zone(self, actors, bounds, sea_y: float):
        """One zone over all the water (each body is drawn by the zone it lies in)."""
        x0, z0, x1, z1 = bounds
        cx, cy = ue_xy((x0 + x1) / 2, (z0 + z1) / 2)
        zone = actors.spawn_actor_from_class(unreal.WaterZone, unreal.Vector(cx, cy, sea_y * 100.0))
        zone.set_actor_label("Kerbside water zone")
        zone.set_folder_path("Kerbside/Water")
        zone.set_editor_property("zone_extent", unreal.Vector2D((x1 - x0) * 100.0 + 10000.0, (z1 - z0) * 100.0 + 10000.0))
        return zone

    def lay_bay(self, actors, sea_y: float, zone):
        """The bay, one ocean over BAY, with the chop on it, drawn by ``zone``.

        (Left to look for its zone, the ocean of a map laid again found the one just taken up -- the map's
        own list still held it -- and stayed tied to it: a zone with no water in it, and a dry bay.)"""
        ix, iz, half = ISLAND[0], ISLAND[1], ISLAND[2] / 2
        ring = [[ix - half, iz - half], [ix + half, iz - half], [ix + half, iz + half], [ix - half, iz + half]]
        cx, cy = (BAY[0] + BAY[2]) / 2, (BAY[1] + BAY[3]) / 2
        actor = _body(actors, unreal.WaterBodyOcean, {"outline": ring, "surface_y": sea_y, "at": (cx, cy)}, "Kerbside bay")
        lib = getattr(unreal, "KerbsideWaterWaves", None)
        size = unreal.Vector2D((BAY[2] - BAY[0]) * 100.0, (BAY[3] - BAY[1]) * 100.0)
        if lib is None or not lib.draw_in(actor, zone):
            raise RuntimeError("Kerbside water: the bay is not drawn by the zone laid for it (is the plugin built?)")
        if not lib.spread_bay(actor, size):
            raise RuntimeError("Kerbside water: the bay does not lie over its zone")
        if not self._chop(actor):
            raise RuntimeError("Kerbside water: the bay has no waves")
        self._look(actor)
        self.counts["oceans"] += 1
        return actor

    def build_shore(self, actors) -> None:
        """The seawalls (water.json "shore", walls; sand is the beach's own ground)."""
        runs = [r for r in (self.data or {}).get("shore", []) if r.get("kind") == "wall" and len(r.get("points", [])) >= 2]
        self.counts["shore_walls"] = 0
        self.counts["shore_sand"] = sum(1 for r in (self.data or {}).get("shore", []) if r.get("kind") == "sand")
        if not runs or not hasattr(unreal, "KerbsideShore"):
            return
        sea_z = self.data["sea_y"] * 100.0
        shore = actors.spawn_actor_from_class(unreal.KerbsideShore, unreal.Vector(0, 0, sea_z))
        shore.set_actor_label("Kerbside seawall")
        shore.set_folder_path("Kerbside/Water")
        material = seawall_material()
        if material:
            mi = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
                f"MI_{SEAWALL}_{abs(int(sea_z))}", FOLDER, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew()) \
                if not unreal.EditorAssetLibrary.does_asset_exist(f"{FOLDER}/MI_{SEAWALL}_{abs(int(sea_z))}") \
                else unreal.EditorAssetLibrary.load_asset(f"{FOLDER}/MI_{SEAWALL}_{abs(int(sea_z))}")
            unreal.MaterialEditingLibrary.set_material_instance_parent(mi, material)
            unreal.MaterialEditingLibrary.set_material_instance_scalar_parameter_value(mi, "SeaZ", sea_z)
            unreal.EditorAssetLibrary.save_loaded_asset(mi, only_if_is_dirty=False)
            shore.set_stone(mi)
        bottom = sea_z - 250.0     # well under the lowest trough, into the seabed
        for run in runs:
            points = [unreal.Vector(*ue_xy(x, z), top * 100.0) for x, z, top in run["points"]]
            self.counts["shore_walls"] += shore.add_wall(points, bottom, 70.0)

    def _look(self, actor) -> None:
        body, look = actor.get_water_body_component(), bay_material()
        body.set_editor_property("water_material", look)
        if body.get_editor_property("water_material") != look:
            raise RuntimeError("Kerbside water: the bay did not take its own look")

    def _chop(self, actor) -> bool:
        """The bay's chop (CHOP) set by the plugin's UKerbsideWaterWaves on the body itself."""
        lib = getattr(unreal, "KerbsideWaterWaves", None)
        if lib is None:
            return False
        c = CHOP
        top = lib.set_chop(actor, c["num_waves"], c["seed"], c["randomness"], c["min_wavelength"], c["max_wavelength"],
                           c["wavelength_falloff"], c["min_amplitude"], c["max_amplitude"], c["amplitude_falloff"],
                           c["wind_angle_deg"], c["direction_angular_spread_deg"], c["small_wave_steepness"],
                           c["large_wave_steepness"], c["steepness_falloff"])
        self.counts["waves"] = "kerbside"
        self.counts["max_wave_cm"] = round(float(top), 1)
        return top > 0

    def report(self) -> dict:
        return dict(self.counts)
