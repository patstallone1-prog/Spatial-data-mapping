"""Night lighting for the imported city: the page's street lamps, MegaLights, a night for windows.

The exporter writes each lamp head the page lights at night (``extras`` lamps: where its night
glow is). This places one AKerbsideStreetLights per tile with a downward spot light per lamp; the
actor lights them from dusk to dawn by the Celestial Vault sun and writes the city's night into
``MPC_KerbsideNight`` "Night" (0 day .. 1 night), which the window rooms read
(interiors_setup.py) to light some rooms after dark.

Lumen (software, as the Mac has no hardware ray tracing) and virtual shadow maps were already on;
install_runtime.py now also turns MegaLights on for the project, so hundreds of lamps can each cast
a shadow. Where MegaLights does not run, the lamps light without shadows.
KERBSIDE_STREET_LIGHTS=0 imports without lamps.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Lighting"
MPC = f"{FOLDER}/MPC_KerbsideNight"
FULL_BELOW_DEGREES = -4.0
OFF_ABOVE_DEGREES = 2.0


def enabled() -> bool:
    return os.environ.get("KERBSIDE_STREET_LIGHTS", "1") != "0"


def night_for(sun_elevation: float, full_below: float = FULL_BELOW_DEGREES, off_above: float = OFF_ABOVE_DEGREES) -> float:
    """AKerbsideStreetLights::NightFor in Python: 0 by day, 1 by night, smoothstep between."""
    if off_above <= full_below:
        return 1.0 if sun_elevation < full_below else 0.0
    t = max(0.0, min(1.0, (off_above - sun_elevation) / (off_above - full_below)))
    return t * t * (3 - 2 * t)


def tile_extras(tile: dict, export_dir: Path) -> dict:
    """A tile's lamps, trees and spots (world_points.mjs), checked against the manifest's hash."""
    entry = tile.get("extras")
    if not entry:
        return {"lamps": [], "trees": [], "spots": []}
    text = (export_dir / entry["file"]).read_text()
    if hashlib.sha256(text.encode()).hexdigest() != entry["sha256"]:
        raise ValueError(f"Stale/corrupt tile extras: {entry['file']}")
    return json.loads(text)


def to_world_cm(x: float, y: float, z: float) -> tuple[float, float, float]:
    """glTF metres (x east, y up, z south) to the probe-calibrated world: (x, z, y) * 100."""
    return (x * 100.0, z * 100.0, y * 100.0)


def lamp_colour(hex_colour: int) -> tuple[float, float, float]:
    return tuple(((hex_colour >> shift) & 255) / 255.0 for shift in (16, 8, 0))


# ---- in the editor ------------------------------------------------------------------------


def ensure_collection():
    if unreal.EditorAssetLibrary.does_asset_exist(MPC):
        return unreal.EditorAssetLibrary.load_asset(MPC)
    mpc = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        "MPC_KerbsideNight", FOLDER, unreal.MaterialParameterCollection, unreal.MaterialParameterCollectionFactoryNew())
    p = unreal.CollectionScalarParameter()
    p.set_editor_property("parameter_name", "Night")
    p.set_editor_property("default_value", 0.0)
    mpc.set_editor_property("scalar_parameters", [p])
    unreal.EditorAssetLibrary.save_loaded_asset(mpc, only_if_is_dirty=False)
    return mpc


class Lighting:
    def __init__(self):
        self.on = enabled()
        self.mpc = ensure_collection() if self.on else None
        self.lamps = 0

    def place(self, actors, tile: dict, extras: dict) -> int:
        if not self.on or not extras["lamps"]:
            return 0
        lights = actors.spawn_actor_from_class(unreal.KerbsideStreetLights, unreal.Vector(0, 0, 0))
        lights.set_actor_label(f"Kerbside lamps {tile['ix']},{tile['iz']}")
        lights.set_folder_path("Kerbside/Lights")
        lights.set_editor_property("night_parameters", self.mpc)
        lights.set_editor_property("full_below_degrees", FULL_BELOW_DEGREES)
        lights.set_editor_property("off_above_degrees", OFF_ABOVE_DEGREES)
        at = [unreal.Vector(*to_world_cm(x, y, z)) for x, y, z, _, _ in extras["lamps"]]
        colours = [unreal.LinearColor(*lamp_colour(int(c)), 1.0) for _, _, _, c, _ in extras["lamps"]]
        placed = lights.place_lamps(at, colours)
        self.lamps += placed
        return placed

    def report(self) -> dict:
        return {"street_lamps": self.lamps, "megalights": "r.MegaLights.EnableForProject=True (shadows where it runs)",
                "night_collection": MPC if self.on else None, "enabled": self.on}
