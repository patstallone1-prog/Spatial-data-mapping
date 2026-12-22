"""NPC groundwork in Unreal: the page's lanes as ZoneGraph, its seats and shelters as Smart Objects.

* Lanes: the exporter writes every street, sidewalk, path, crossing and cycleway the page routes
  (``lanes.json``, world_points.lanesFromWays). Each that touches an exported tile is traced onto
  the imported ground and becomes a ZoneGraph spline shape (AKerbsideLaneNetwork) with a lane
  profile for its use and width: vehicle lanes split by direction, pedestrian and cycle lanes
  both ways. Mass crowds and Mass traffic follow ZoneGraph lanes.
* Spots: the exporter writes every instanced thing the catalogue says a person can sit on, shelter
  under, wait at, use or play on (``extras`` spots). Each becomes a Smart Object with the
  definition for its first use (``SOD_Kerbside_<use>``), which a StateTree's "use smart object"
  task claims: people sit on the real benches and wait under the real bus shelters.

Needs the KerbsideCrowd plugin (install_runtime.py with KERBSIDE_CROWD=1, which also enables
ZoneGraph, SmartObjects, StateTree and Mass). Without it, the import goes on and the report says so.
The Mass spawner and its StateTree behaviour are authored in the editor (the drive-back list).
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Crowd"
TRACE_FROM_CM = 50_000.0


def load_lanes(manifest: dict, export_dir: Path) -> list[dict]:
    entry = manifest.get("lanes")
    if not entry:
        return []
    text = (export_dir / entry["file"]).read_text()
    if hashlib.sha256(text.encode()).hexdigest() != entry["sha256"]:
        raise ValueError("Stale/corrupt lanes.json")
    return json.loads(text)["lanes"]


def lanes_in(lanes: list[dict], tiles: list[dict]) -> list[dict]:
    """Lanes with a point inside an exported tile (glTF x, z), whole, so a lane crossing a tile
    edge is not cut short."""
    def inside(x, z):
        return any(t["x0"] <= x < t["x1"] and t["z0"] <= z < t["z1"] for t in tiles)
    return [lane for lane in lanes if any(inside(x, z) for x, z in lane["points"])]


def profile_name(lane: dict) -> str:
    """AKerbsideLaneNetwork::ProfileName in Python."""
    if lane["use"] == "vehicle":
        return f"Kerbside{'OneWay' if lane.get('oneway') else 'Vehicle'}{max(1, min(8, int(lane['lanes'])))}"
    return "KerbsideCycle" if lane["use"] == "cycle" else "KerbsidePedestrian"


def spot_groups(spots: list[list]) -> dict[str, list[list]]:
    """Spots by their first use: one Smart Object definition per use."""
    groups: dict[str, list[list]] = {}
    for spot in spots:
        groups.setdefault(spot[5].split("+")[0], []).append(spot)
    return groups


# ---- in the editor ------------------------------------------------------------------------


def available() -> bool:
    return unreal is not None and hasattr(unreal, "KerbsideLaneNetwork")


def _ground(world, x_cm: float, y_cm: float):
    start, end = unreal.Vector(x_cm, y_cm, TRACE_FROM_CM), unreal.Vector(x_cm, y_cm, -TRACE_FROM_CM)
    result = unreal.SystemLibrary.line_trace_single(world, start, end, unreal.TraceTypeQuery.ECC_VISIBILITY,
                                                    True, [], unreal.DrawDebugTrace.NONE, True)
    hit = result[1] if isinstance(result, tuple) else result
    return None if hit is None or (isinstance(result, tuple) and not result[0]) else hit.to_tuple()[4].z


def floor_at(world):
    """floor_at(x_cm, y_cm) -> the ground's z in cm under that point, or None (interiors use it too)."""
    return lambda x, y: _ground(world, x, y)


def _definition(use: str):
    path = f"{FOLDER}/SOD_Kerbside_{use}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    factory_class = getattr(unreal, "SmartObjectDefinitionFactory", None)
    definition = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        f"SOD_Kerbside_{use}", FOLDER, unreal.SmartObjectDefinition, factory_class() if factory_class else None)
    if definition is not None:
        slot = unreal.SmartObjectSlotDefinition()
        definition.set_editor_property("slots", [slot])
        unreal.EditorAssetLibrary.save_loaded_asset(definition, only_if_is_dirty=False)
    return definition


def place(actors, world, manifest: dict, export_dir: Path, extras_by_tile: dict) -> dict:
    if not available():
        return {"enabled": False, "reason": "KerbsideCrowd plugin not installed (install_runtime.py with KERBSIDE_CROWD=1)"}
    lanes = lanes_in(load_lanes(manifest, export_dir), manifest["tiles"])
    built = []
    for lane in lanes:
        points = []
        for x, z in lane["points"]:
            ground = _ground(world, x * 100.0, z * 100.0)
            if ground is not None:
                points.append(unreal.Vector(x * 100.0, z * 100.0, ground + 2.0))
        if len(points) < 2:
            continue
        item = unreal.KerbsideLane()
        item.set_editor_property("points", points)
        item.set_editor_property("width_cm", lane["width_m"] * 100.0)
        item.set_editor_property("lanes", int(lane["lanes"]))
        item.set_editor_property("one_way", bool(lane.get("oneway")))
        item.set_editor_property("use", lane["use"])
        built.append(item)
    network = actors.spawn_actor_from_class(unreal.KerbsideLaneNetwork, unreal.Vector(0, 0, 0))
    network.set_actor_label("Kerbside — lanes (ZoneGraph)")
    shapes = network.build_lanes(built)
    spots = 0
    for (ix, iz), extras in extras_by_tile.items():
        for use, group in spot_groups(extras["spots"]).items():
            definition = _definition(use)
            holder = actors.spawn_actor_from_class(unreal.KerbsideSpots, unreal.Vector(0, 0, 0))
            holder.set_actor_label(f"Kerbside spots {ix},{iz} {use}")
            holder.set_folder_path("Kerbside/Crowd")
            spots += holder.place_spots([unreal.Transform(location=unreal.Vector(x * 100, z * 100, y * 100),
                                                          rotation=unreal.Rotator(0, -yaw, 0))
                                         for x, y, z, yaw, _, _ in group], definition)
    return {"enabled": True, "lanes_exported": len(lanes), "zone_shapes": shapes, "smart_objects": spots,
            "authored_in_editor": ["Mass spawner + entity config", "StateTree: walk lanes, use spots"]}
