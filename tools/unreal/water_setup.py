"""Unreal's water for the imported city: the bay with waves, ponds still, a view under the surface,
and swimming.

The page draws its own water, so the export leaves water out and writes where it is instead
(``water.json``, tools/unreal/water_outlines.mjs): each body's shore and still surface, the open
bay marked ``ocean``. Here:

* every body goes into one ``AKerbsideWaterLevels``: where the walker swims (UKerbsideMovement,
  KerbsideWater.h), which needs no plugin;
* with Unreal's Water plugin (enabled by install_runtime / the Kerbside plugin), a ``WaterZone``
  over the city and a ``WaterBodyOcean`` along the bay's shore with Gerstner waves -- short and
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
#: The bay's chop in centimetres: wavelengths 1.5-18 m, heights 4-45 cm, from the west-north-west
#: (the afternoon sea breeze through the Golden Gate), spread wide, the short waves steep.
CHOP = {"num_waves": 24, "seed": 11, "randomness": 0.4,
        "min_wavelength": 150.0, "max_wavelength": 1800.0, "wavelength_falloff": 2.0,
        "min_amplitude": 4.0, "max_amplitude": 45.0, "amplitude_falloff": 2.0,
        "wind_angle_deg": 20.0, "direction_angular_spread_deg": 60.0,
        "small_wave_steepness": 0.45, "large_wave_steepness": 0.2, "steepness_falloff": 1.0}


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
        unreal.EditorAssetLibrary.save_loaded_asset(asset)
        return asset, "kerbside"
    except Exception as error:  # (the plugin's API moves between versions)
        unreal.log_warning(f"Kerbside water: own waves not made ({error}); using Unreal's ocean waves")
        epic = unreal.load_asset(EPIC_WAVES)
        return epic, "epic" if epic else "none"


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
    x, y = ue_xy(*body["outline"][0])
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
        cx, cy = ue_xy((x0 + x1) / 2, (z0 + z1) / 2)
        zone = actors.spawn_actor_from_class(unreal.WaterZone, unreal.Vector(cx, cy, self.data["sea_y"] * 100.0))
        zone.set_actor_label("Kerbside water zone")
        zone.set_folder_path("Kerbside/Water")
        # A little past the city on every side, so the bay's far edge is not seen ending.
        zone.set_editor_property("zone_extent", unreal.Vector2D((x1 - x0) * 100.0 + 40000.0, (z1 - z0) * 100.0 + 40000.0))
        waves, source = _waves()
        self.counts["waves"] = source
        for n, body in enumerate(bodies):
            if body["kind"] == "ocean":
                actor = _body(actors, unreal.WaterBodyOcean, body, f"Kerbside bay {n}")
                if waves:
                    _set_waves(actor, waves)
                self.counts["oceans"] += 1
            else:
                name = body.get("name") or f"pond {n}"
                _body(actors, unreal.WaterBodyLake, body, f"Kerbside {name}")
                self.counts["lakes"] += 1
            self.counts["bodies"] += 1

    def report(self) -> dict:
        return dict(self.counts)
