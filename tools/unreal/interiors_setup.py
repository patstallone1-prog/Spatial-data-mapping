"""Rooms behind the windows: real furniture where the interior engine laid a house out, a painted
room (interior mapping) behind every other window.

* Laid-out houses: ``docs/inferred-interiors/map-overlay.json`` places each plan the interior engine
  made (``osm-*.json``: storeys, rooms, objects with role, position, size and heading) at its
  longitude and latitude. Each object's role takes a model from ``docs/interior-assets`` (CC0,
  imported once under /Game/KerbsideRuntime/Interiors), and the objects of one role in one tile
  become instances of it (AKerbsideInstanceSet), standing on the floor found under the house.
  Only the ground storey for now: the city's building shells have no floors between storeys.
  Windows in those tiles get clear glass (M_KerbsideGlass), so the rooms can be seen.
* Every other window gets M_KerbsideWindowRoom: a room drawn inside the glass by ray-casting into
  a box behind the wall (interior mapping, as City Sample's buildings do): walls, floor and
  ceiling in colours that vary room by room, darker with depth, and after dark (the street lamps'
  MPC_KerbsideNight) about half the rooms lit. It costs one material, no geometry.

This places from the plans directly rather than through a PCG graph: the plans already say where
everything goes, and PCG's value is scattering what is not planned (see the drive-back list).
KERBSIDE_INTERIORS=0 imports without either.
"""

from __future__ import annotations

import json
import math
import os
from pathlib import Path

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
FOLDER = "/Game/KerbsideRuntime/Interiors"
#: Window glass surfaces (catalogue building.window, without frames and reveals).
GLASS = {"window", "house_window", "glass:window", "canonical_window", "storefront"}
ROOM_CM = (360.0, 300.0)      # a room's width and depth, its height
WINDOW_HLSL = f"""
float3 n = normalize(float3(N.x, N.y, 0) + float3(1e-5, 0, 0));
float3 t = normalize(cross(float3(0, 0, 1), n));
float3 d = -V;
float3 ld = float3(dot(d, t), max(dot(d, -n), 1e-3), d.z);
float3 lp = float3(dot(P, t) / {ROOM_CM[0]}, 0, P.z / {ROOM_CM[1]});
float3 cell = floor(lp);
float3 f = float3(lp.x - cell.x, 0, lp.z - cell.z);
float3 s = step(0, ld);
float3 tt = (s - f) / (ld + (1 - abs(sign(ld))) * 1e-5);
float tmin = min(min(tt.x, tt.y), tt.z);
float3 hit = f + ld * tmin;
float seed = frac(sin(dot(cell + float3(0, dot(floor(P.xy / 1000), float2(3.1, 7.7)), 0), float3(12.9898, 78.233, 37.719))) * 43758.5453);
float3 wall = lerp(float3(0.78, 0.72, 0.62), float3(0.62, 0.68, 0.72), frac(seed * 7.13));
float3 c = wall;
if (tmin == tt.z) c = ld.z > 0 ? float3(0.86, 0.85, 0.82) : lerp(float3(0.42, 0.32, 0.22), float3(0.55, 0.5, 0.46), frac(seed * 3.7));
else if (tmin == tt.y) c = wall * 0.85;
c *= lerp(1.0, 0.55, saturate(hit.y));
float lit = step(0.45, frac(seed * 13.1)) * Night;
return float4(c, lit);
"""


def enabled() -> bool:
    return os.environ.get("KERBSIDE_INTERIORS", "1") != "0"


def window_room_face(p, v, n, room=ROOM_CM):
    """WINDOW_HLSL's ray in Python: which face of the room behind the glass a view ray meets
    ("side", "back", "floor" or "ceiling") and how deep (0 at the glass, 1 at the back wall)."""
    nn = (n[0], n[1], 0.0)
    ln = math.hypot(*nn) or 1.0
    nn = (nn[0] / ln, nn[1] / ln, 0.0)
    t = (-nn[1], nn[0], 0.0)                                   # cross(up, n)
    d = tuple(-c for c in v)
    ld = (d[0] * t[0] + d[1] * t[1], max(-(d[0] * nn[0] + d[1] * nn[1]), 1e-3), d[2])
    lp = ((p[0] * t[0] + p[1] * t[1]) / room[0], 0.0, p[2] / room[1])
    f = (lp[0] - math.floor(lp[0]), 0.0, lp[2] - math.floor(lp[2]))
    tt = [((1.0 if ld[i] >= 0 else 0.0) - f[i]) / (ld[i] if abs(ld[i]) > 1e-9 else 1e-5) for i in range(3)]
    tmin = min(tt)
    depth = f[1] + ld[1] * tmin
    face = "back" if tmin == tt[1] else ("ceiling" if ld[2] > 0 else "floor") if tmin == tt[2] else "side"
    return face, depth


def plans_in(manifest: dict) -> list[dict]:
    """Every laid-out house whose origin is in an exported tile: its plan, origin (glTF metres)
    and tile."""
    overlay = json.loads((ROOT / "docs/inferred-interiors/map-overlay.json").read_text())["buildings"]
    frame = manifest["frame"]
    found = []
    for building, entry in sorted(overlay.items()):
        lon, lat = entry["origin_lon_lat"]
        east = (lon - frame["mid_lon"]) * frame["metres_per_lon"]
        north = (lat - frame["mid_lat"]) * frame["metres_per_lat"]
        x, z = east, -north
        tile = next((t for t in manifest["tiles"] if t["x0"] <= x < t["x1"] and t["z0"] <= z < t["z1"]), None)
        path = ROOT / "docs/inferred-interiors" / entry["file"]
        if tile and path.is_file():
            found.append({"building": building, "plan": json.loads(path.read_text()), "origin": (east, north), "tile": tile})
    return found


def ground_objects(plan: dict, origin: tuple[float, float]) -> list[dict]:
    """The ground storey's objects in glTF metres (x east, z south) with Unreal yaw degrees."""
    east, north = origin
    storey = next((s for s in plan["storeys"] if s["level"] == 0), None)
    out = []
    for o in (storey or {}).get("objects", []):
        px, elev, py = o["position_m"]
        out.append({"role": o["role"], "x": east + px, "z": -north - py, "elevation_m": storey["elevation_m"] + elev,
                    "size_m": o.get("size_m") or [1, 1, 1], "yaw": -float(o.get("rotation_deg") or 0), "id": o["id"]})
    return out


def model_for(role: str, assets: list[dict], key: str) -> dict | None:
    """One asset for a role, picked by the object's id so a house is the same every import."""
    choices = sorted((a for a in assets if a.get("role") == role and a.get("model")), key=lambda a: a["id"])
    if not choices:
        return None
    return choices[sum(map(ord, key)) % len(choices)]


# ---- in the editor ------------------------------------------------------------------------


def _material(name: str, glass: bool, night_mpc):
    path = f"{FOLDER}/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    mel = unreal.MaterialEditingLibrary
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    spec = X(unreal.MaterialExpressionConstant, -300, 200)
    spec.set_editor_property("r", 0.9)
    rough = X(unreal.MaterialExpressionConstant, -300, 300)
    rough.set_editor_property("r", 0.04)
    mel.connect_material_property(spec, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    if glass:
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
        mat.set_editor_property("translucency_lighting_mode", unreal.TranslucencyLightingMode.TLM_SURFACE_FORWARD_SHADING)
        tint = X(unreal.MaterialExpressionConstant3Vector, -300, 0)
        tint.set_editor_property("constant", unreal.LinearColor(0.55, 0.62, 0.64, 1))
        opacity = X(unreal.MaterialExpressionConstant, -300, 100)
        opacity.set_editor_property("r", 0.22)
        mel.connect_material_property(tint, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(opacity, "", unreal.MaterialProperty.MP_OPACITY)
    else:
        mat.set_editor_property("used_with_nanite", True)
        custom = X(unreal.MaterialExpressionCustom, -700, 0)
        custom.set_editor_property("code", WINDOW_HLSL)
        custom.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT4)
        custom.set_editor_property("description", "Kerbside window room (interior mapping)")
        inputs = []
        for n in ("P", "V", "N", "Night"):
            ci = unreal.CustomInput()
            ci.set_editor_property("input_name", n)
            inputs.append(ci)
        custom.set_editor_property("inputs", inputs)
        for cls, pin in ((unreal.MaterialExpressionWorldPosition, "P"), (unreal.MaterialExpressionCameraVectorWS, "V"),
                         (unreal.MaterialExpressionVertexNormalWS, "N")):
            mel.connect_material_expressions(X(cls, -1000, 0), "", custom, pin)
        night = X(unreal.MaterialExpressionCollectionParameter, -1000, 200)
        night.set_editor_property("collection", night_mpc)
        night.set_editor_property("parameter_name", "Night")
        mel.connect_material_expressions(night, "", custom, "Night")
        rgb = X(unreal.MaterialExpressionComponentMask, -400, -100)
        lit = X(unreal.MaterialExpressionComponentMask, -400, 0)
        for mask, channels in ((rgb, (True, True, True, False)), (lit, (False, False, False, True))):
            for channel, on in zip("rgba", channels, strict=True):
                mask.set_editor_property(channel, on)
            mel.connect_material_expressions(custom, "", mask, "")
        # By day a room is dim behind glass; lit rooms glow warm after dark.
        dim = X(unreal.MaterialExpressionMultiply, -200, -150)
        mel.connect_material_expressions(rgb, "", dim, "A")
        dim.set_editor_property("const_b", 0.35)
        glow = X(unreal.MaterialExpressionMultiply, -200, -40)
        mel.connect_material_expressions(rgb, "", glow, "A")
        mel.connect_material_expressions(lit, "", glow, "B")
        warm = X(unreal.MaterialExpressionMultiply, -50, -40)
        mel.connect_material_expressions(glow, "", warm, "A")
        warm.set_editor_property("const_b", 3.0)
        mel.connect_material_property(dim, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(warm, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    return mat


class Interiors:
    def __init__(self, manifest: dict, night_mpc):
        self.on = enabled()
        self.counts = {"window_room_slots": 0, "clear_glass_slots": 0, "houses": 0, "furniture": 0, "roles_without_model": []}
        if not self.on:
            return
        self.plans = plans_in(manifest)
        self.tiles_with_rooms = {(p["tile"]["ix"], p["tile"]["iz"]) for p in self.plans}
        self.room = _material("M_KerbsideWindowRoom", False, night_mpc)
        self.glass = _material("M_KerbsideGlass", True, night_mpc)
        self.assets = json.loads((ROOT / "docs/interior-assets/manifest.json").read_text())["assets"]
        self.meshes: dict[str, object] = {}

    def dress_windows(self, component, surfaces: list[str], tile: dict) -> int:
        if not self.on:
            return 0
        clear = (tile["ix"], tile["iz"]) in self.tiles_with_rooms
        changed = 0
        for i, surface in enumerate(surfaces):
            if surface.split("|")[0] in GLASS:
                component.set_material(i, self.glass if clear else self.room)
                changed += 1
        self.counts["clear_glass_slots" if clear else "window_room_slots"] += changed
        return changed

    def _mesh(self, asset: dict):
        if asset["id"] in self.meshes:
            return self.meshes[asset["id"]]
        folder = f"{FOLDER}/Assets/{asset['id']}"
        if not unreal.EditorAssetLibrary.does_directory_exist(folder) or not unreal.EditorAssetLibrary.list_assets(folder):
            task = unreal.AssetImportTask()
            task.filename = str(ROOT / "docs/interior-assets" / asset["model"])
            task.destination_path = folder
            task.automated = True
            task.save = True
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
        mesh = next((m for m in (unreal.EditorAssetLibrary.load_asset(p) for p in unreal.EditorAssetLibrary.list_assets(folder, recursive=True))
                     if isinstance(m, unreal.StaticMesh)), None)
        self.meshes[asset["id"]] = mesh
        return mesh

    def furnish(self, actors, floor_at) -> None:
        """Every laid-out house's ground storey; floor_at(x_cm, y_cm) gives the floor's z in cm."""
        if not self.on:
            return
        for house in self.plans:
            objects = ground_objects(house["plan"], house["origin"])
            if not objects:
                continue
            east, north = house["origin"]
            floor = floor_at(east * 100.0, -north * 100.0)
            if floor is None:
                continue
            by_mesh: dict[str, list] = {}
            for o in objects:
                asset = model_for(o["role"], self.assets, o["id"])
                mesh = self._mesh(asset) if asset else None
                if mesh is None:
                    if o["role"] not in self.counts["roles_without_model"]:
                        self.counts["roles_without_model"].append(o["role"])
                    continue
                height = max(mesh.get_bounds().box_extent.z * 2, 1.0)
                scale = max(0.3, min(3.0, o["size_m"][1] * 100.0 / height))
                by_mesh.setdefault(asset["id"], [mesh, []])[1].append(unreal.Transform(
                    location=unreal.Vector(o["x"] * 100.0, o["z"] * 100.0, floor + o["elevation_m"] * 100.0),
                    rotation=unreal.Rotator(0, o["yaw"], 0), scale=unreal.Vector(scale, scale, scale)))
            t = house["tile"]
            for asset_id, (mesh, transforms) in by_mesh.items():
                stand = actors.spawn_actor_from_class(unreal.KerbsideInstanceSet, unreal.Vector(0, 0, 0))
                stand.set_actor_label(f"Kerbside rooms {t['ix']},{t['iz']} {house['building']} {asset_id}")
                stand.set_folder_path("Kerbside/Interiors")
                self.counts["furniture"] += stand.place_instances(mesh, transforms, True, True)
            self.counts["houses"] += 1

    def report(self) -> dict:
        return {"enabled": self.on, **self.counts}
