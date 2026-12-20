"""The city's traffic in Unreal: Chaos vehicles on the streets' lanes (AKerbsideTraffic).

* Vehicles: every Blueprint in the project whose native parent is a Chaos ``WheeledVehiclePawn``
  -- City Sample Vehicles' 13 (Fab, free; UE-only licence, so never in the web city) and the
  Vehicle template's ``SportsCar_Pawn``, the orange sports car, which stands in for the web
  city's Porsche -- sorted into the city's kinds by name, else by size. What it found and how it
  sorted them is written to ``Saved/KerbsideCars/kinds.json``; a kind changed there is kept
  the next time. Kinds the packs do not have (ambulance, police, box truck) are reported.
* Paints: each kind's shares from the web city (docs/city/vehicles.mjs PAINT_MIX, copied here and
  checked against it by the tests), set on the vector parameters of the vehicles' materials that
  are their paint (read off the vehicles themselves).
* Lanes: the exporter's vehicle lanes (``lanes.json``), one per direction on its own side of the
  road (San Francisco drives on the right), traced onto the imported ground.

City Sample's own damage -- its bodies crumpling where they are hit -- is the vehicles' own
Blueprints', and is kept as it is.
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

# The web city's paints and their shares by kind (docs/city/vehicles.mjs PAINTS, PAINT_MIX).
PAINTS = {
    "white": "#eeeeea", "pearl": "#e3dfd3", "black": "#141518", "blueblack": "#0f1622",
    "silver": "#b4b8bc", "lightsilver": "#c9ccce", "lightgrey": "#8e9398", "grey": "#6b7076", "graphite": "#3f4348", "gunmetal": "#2b2f34",
    "red": "#9e1b1f", "candy": "#b5121b", "maroon": "#5a1418", "darkgreen": "#1f3a2c", "green": "#2e4a37",
    "blue": "#1f3d70", "darkblue": "#1a2c52", "navy": "#131f3b", "skyblue": "#5a86b8",
    "beige": "#8b7355", "gold": "#c9a227", "orange": "#d4661c", "yellow": "#e2b51b",
}
CITY_MIX = [
    ["white", 16], ["pearl", 4], ["black", 12], ["blueblack", 4],
    ["silver", 5], ["lightsilver", 2], ["lightgrey", 5], ["grey", 6], ["graphite", 5], ["gunmetal", 2],
    ["red", 7], ["candy", 3], ["maroon", 3], ["darkgreen", 5], ["green", 1.5],
    ["blue", 5], ["darkblue", 5], ["navy", 4], ["skyblue", 2.5], ["beige", 1.5], ["gold", 0.5], ["orange", 0.5], ["yellow", 0.5],
]
PAINT_MIX = {
    "economy": CITY_MIX, "sedan": CITY_MIX,
    "compact_ev": [["white", 22], ["pearl", 5], ["black", 9], ["blueblack", 3], ["silver", 5], ["lightgrey", 6], ["grey", 7], ["graphite", 5], ["red", 6], ["candy", 3], ["darkgreen", 4], ["blue", 9], ["darkblue", 5], ["navy", 3], ["skyblue", 6], ["yellow", 1], ["orange", 1]],
    "suv": [["white", 15], ["pearl", 4], ["black", 15], ["blueblack", 5], ["silver", 5], ["lightsilver", 2], ["lightgrey", 4], ["grey", 6], ["graphite", 6], ["gunmetal", 3], ["red", 5], ["maroon", 4], ["darkgreen", 7], ["green", 2], ["blue", 4], ["darkblue", 5], ["navy", 5], ["beige", 2], ["gold", 1]],
    "pickup": [["white", 22], ["pearl", 2], ["black", 15], ["blueblack", 3], ["silver", 7], ["lightgrey", 4], ["grey", 6], ["graphite", 5], ["gunmetal", 3], ["red", 9], ["candy", 2], ["maroon", 3], ["darkgreen", 6], ["blue", 4], ["darkblue", 4], ["navy", 3], ["beige", 2]],
    "sports": [["white", 11], ["pearl", 3], ["black", 12], ["blueblack", 3], ["silver", 5], ["grey", 5], ["graphite", 5], ["red", 17], ["candy", 6], ["blue", 8], ["darkblue", 4], ["skyblue", 4], ["darkgreen", 4], ["yellow", 7], ["orange", 6]],
    "delivery_van": [["white", 82], ["silver", 6], ["lightgrey", 4], ["black", 3], ["blue", 2], ["darkblue", 2], ["red", 1]],
    "box_truck": [["white", 70], ["red", 6], ["blue", 6], ["darkblue", 3], ["silver", 5], ["black", 4], ["darkgreen", 3], ["yellow", 2], ["orange", 1]],
}

#: The kinds, in the order a name is tried against them: the words that name one, the web
#: city's paint mix for it (None: its own livery), and its share of the street's cars (percent,
#: about the Marina's: mostly sedans and SUVs).
KINDS = [
    ("garbage", ("garbage", "trash", "refuse"), None, 1),
    ("bus", ("bus", "coach"), None, 2),
    ("semi", ("semi", "tractor", "lorry", "freight"), "box_truck", 1),
    ("taxi", ("taxi",), None, 4),
    ("delivery_van", ("van", "delivery", "courier"), "delivery_van", 7),
    ("pickup", ("pickup", "truck"), "pickup", 8),
    ("suv", ("suv", "crossover", "jeep"), "suv", 22),
    ("hatchback", ("hatch", "compact"), "economy", 12),
    ("sports", ("sportscar", "sports", "sport", "supercar"), "sports", 4),
    ("coupe", ("coupe",), "sedan", 6),
    ("sedan", ("sedan", "saloon"), "sedan", 26),
]
KIND_NAMES = [k[0] for k in KINDS]
#: The web city's kinds these packs have no vehicle for (the old models stay in the web city).
NOT_IN_PACKS = ["ambulance", "patrol", "box_truck", "sweeper"]
#: Blueprints that are parents for the others, not cars.
NOT_A_CAR = ("base", "parent", "master", "template", "abstract", "_ai")
#: Lanes no car is spawned on.
NOT_DRIVEN = {"service", "parking_aisle", "driveway", "track"}
#: Speeds by street kind (m/s): 25 mph through the Marina, 30 on the arterials.
SPEED_MS = {"motorway": 24.0, "trunk": 15.6, "primary": 13.4, "secondary": 13.4}
SPEED_DEFAULT_MS = 11.2
FOLDER_LABEL = "Kerbside/Traffic"


def linear(hex_colour: str) -> tuple[float, float, float]:
    """An sRGB hex colour as linear RGB (what a material's vector parameter takes)."""
    def one(c: int) -> float:
        v = c / 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    h = hex_colour.lstrip("#")
    return tuple(one(int(h[i:i + 2], 16)) for i in (0, 2, 4))


def classify(name: str, size_cm: tuple[float, float, float] | None = None) -> str | None:
    """A vehicle's kind from its asset name, else from its size (length, width, height in cm)."""
    low = name.lower().replace(" ", "").replace("-", "_")
    if any(word in low for word in NOT_A_CAR):
        return None
    for kind, words, _, _ in KINDS:
        if any(word in low for word in words):
            return kind
    if not size_cm:
        return None
    length, _, height = size_cm
    if length > 900:
        return "bus" if height < 380 else "semi"
    if height > 230:
        return "delivery_van"
    if length > 520:
        return "pickup"
    if height > 165:
        return "suv"
    if length < 420:
        return "hatchback"
    return "sedan"


def kind_entries(found: dict[str, str]) -> list[dict]:
    """Each kind the project has a vehicle for: its vehicles (their share split between them),
    its paints as linear RGB with their shares."""
    entries = []
    for kind, _, mix, share in KINDS:
        vehicles = sorted(path for path, k in found.items() if k == kind)
        for path in vehicles:
            paints = PAINT_MIX.get(mix, []) if mix else []
            entries.append({"kind": kind, "vehicle": path, "share": share / len(vehicles),
                            "paints": [linear(PAINTS[n]) for n, _ in paints], "paint_shares": [w for _, w in paints]})
    return entries


def drive_lanes(lanes: list[dict]) -> list[dict]:
    """The exporter's vehicle lanes as the lanes a car drives: one per direction, on its own side
    of the road (right-hand traffic), points in glTF metres (x east, z south)."""
    out = []
    for lane in lanes:
        if lane.get("use") != "vehicle" or lane.get("kind") in NOT_DRIVEN or len(lane["points"]) < 2:
            continue
        speed = SPEED_MS.get(str(lane.get("kind", "")).replace("_link", ""), SPEED_DEFAULT_MS)
        count = max(1, int(lane.get("lanes") or 1))
        width = float(lane.get("width_m") or 3.2 * count)
        if lane.get("oneway"):
            # The rightmost lane of a one-way street (kerbside; the others overtake).
            offset = (width / 2 - width / count / 2) if count > 1 else 0.0
            out.append({"points": offset_line(lane["points"], offset), "speed_ms": speed})
            continue
        # A two-way street: the lane nearest the middle on each side.
        each = width / max(2, count)
        for points in (lane["points"], lane["points"][::-1]):
            out.append({"points": offset_line(points, each / 2), "speed_ms": speed})
    return out


def offset_line(points: list[list[float]], right_m: float) -> list[list[float]]:
    """``points`` moved ``right_m`` to the right of their own direction (x east, z south: the
    right of a heading (dx, dz) is (-dz, dx))."""
    if not right_m:
        return [list(p) for p in points]
    out = []
    for i, (x, z) in enumerate(points):
        a, b = points[max(0, i - 1)], points[min(len(points) - 1, i + 1)]
        dx, dz = b[0] - a[0], b[1] - a[1]
        n = math.hypot(dx, dz) or 1.0
        out.append([x - dz / n * right_m, z + dx / n * right_m])
    return out


def paint_parameter_names(names: list[str]) -> list[str]:
    """Of a car's materials' vector parameters, those that are its paint."""
    picked = []
    for name in names:
        low = name.lower()
        if any(w in low for w in ("glass", "light", "lamp", "tyre", "tire", "rim", "interior", "dirt", "emissive")):
            continue
        if "paint" in low or (("body" in low or "car" in low) and ("col" in low or "tint" in low)):
            picked.append(name)
    return sorted(set(picked))


# ---- in the editor ------------------------------------------------------------------------


def available() -> bool:
    return unreal is not None and hasattr(unreal, "KerbsideTraffic")


def _kinds_file() -> Path:
    return Path(unreal.Paths.project_saved_dir()) / "KerbsideCars/kinds.json"


def _vehicle_info(class_path: str) -> tuple[tuple[float, float, float] | None, list[str]]:
    """A vehicle Blueprint's size (cm) and its materials' vector parameter names."""
    size, params = None, []
    try:
        cls = unreal.load_object(None, class_path)
        mesh_component = unreal.get_default_object(cls).get_editor_property("mesh")
        mesh = None
        for prop in ("skeletal_mesh_asset", "skeletal_mesh"):
            try:
                mesh = mesh_component.get_editor_property(prop)
                if mesh:
                    break
            except Exception:
                continue
        if mesh:
            extent = mesh.get_bounds().box_extent
            size = (2 * extent.x, 2 * extent.y, 2 * extent.z)
            for slot in mesh.get_editor_property("materials"):
                material = slot.get_editor_property("material_interface")
                if material:
                    params += [str(n) for n in unreal.MaterialEditingLibrary.get_vector_parameter_names(material)]
    except Exception as error:      # a vehicle that will not open: sorted by name alone
        unreal.log_warning(f"Kerbside traffic: could not read {class_path}: {error}")
    return size, params


def find_vehicles() -> tuple[dict[str, str], list[str], list[str]]:
    """({class path: kind}, [paint parameters], [unsorted class paths]) for the project's Chaos
    vehicles, with the kinds in Saved/KerbsideCars/kinds.json kept."""
    registry = unreal.AssetRegistryHelpers.get_asset_registry()
    blueprints = registry.get_assets_by_class(unreal.TopLevelAssetPath("/Script/Engine", "Blueprint"), True)
    kept = {}
    if _kinds_file().exists():
        kept = json.loads(_kinds_file().read_text()).get("kinds", {})
    found, unsorted, params = {}, [], []
    for asset in blueprints:
        parent = str(asset.get_tag_value("NativeParentClass") or "")
        if "WheeledVehiclePawn" not in parent or not str(asset.package_name).startswith("/Game/"):
            continue
        name = str(asset.asset_name)
        path = f"{asset.package_name}.{name}_C"
        if path in kept:
            if kept[path] in KIND_NAMES:
                found[path] = kept[path]
            continue
        size, names = _vehicle_info(path)
        kind = classify(name, size)
        params += names
        if kind:
            found[path] = kind
        elif not any(w in name.lower() for w in NOT_A_CAR):
            unsorted.append(path)
    _kinds_file().parent.mkdir(parents=True, exist_ok=True)
    _kinds_file().write_text(json.dumps({
        "about": "Kerbside's traffic: each Chaos vehicle's kind. Change a kind (one of 'kinds_known'), or 'none' to leave a vehicle out, then import again.",
        "kinds_known": KIND_NAMES, "kinds": {**{p: "none" for p in unsorted}, **found, **kept}}, indent=2) + "\n")
    return found, paint_parameter_names(params), unsorted


def place(actors, world, manifest: dict, export_dir: Path) -> dict:
    if not available():
        return {"enabled": False, "reason": "KerbsideWorld built without AKerbsideTraffic (rebuild the plugin)"}
    import crowd_setup
    found, paint_params, unsorted = find_vehicles()
    if not found:
        return {"enabled": False, "reason": "no Chaos vehicles in the project: add City Sample Vehicles (Fab) and the Vehicle template's content",
                "kinds_file": str(_kinds_file())}
    lanes = drive_lanes(crowd_setup.lanes_in(crowd_setup.load_lanes(manifest, export_dir), manifest["tiles"]))
    built = []
    for lane in lanes:
        points = []
        for x, z in lane["points"]:
            ground = crowd_setup._ground(world, x * 100.0, z * 100.0)
            if ground is not None:
                points.append(unreal.Vector(x * 100.0, z * 100.0, ground + 5.0))
        if len(points) < 2:
            continue
        item = unreal.KerbsideTrafficLane()
        item.set_editor_property("points", points)
        item.set_editor_property("speed_cms", lane["speed_ms"] * 100.0)
        built.append(item)
    kinds = []
    for entry in kind_entries(found):
        kind = unreal.KerbsideCarKind()
        kind.set_editor_property("kind", entry["kind"])
        kind.set_editor_property("vehicle", unreal.SoftClassPath(entry["vehicle"]))
        kind.set_editor_property("share", float(entry["share"]))
        kind.set_editor_property("paints", [unreal.LinearColor(r, g, b, 1.0) for r, g, b in entry["paints"]])
        kind.set_editor_property("paint_shares", [float(w) for w in entry["paint_shares"]])
        kinds.append(kind)
    traffic = actors.spawn_actor_from_class(unreal.KerbsideTraffic, unreal.Vector(0, 0, 0))
    traffic.set_actor_label("Kerbside — traffic (Chaos vehicles)")
    traffic.set_folder_path(FOLDER_LABEL)
    traffic.set_editor_property("lanes", built)
    traffic.set_editor_property("kinds", kinds)
    if paint_params:
        traffic.set_editor_property("paint_parameters", paint_params)
    max_cars = int(os.environ.get("KERBSIDE_TRAFFIC_CARS", "24"))
    traffic.set_editor_property("max_cars", max_cars)
    have = sorted(set(found.values()))
    return {"enabled": True, "lanes": len(built), "vehicles": len(found), "kinds": have,
            "kinds_missing": [k for k in KIND_NAMES if k not in have] + NOT_IN_PACKS,
            "unsorted_vehicles": unsorted, "paint_parameters": paint_params, "max_cars": max_cars,
            "kinds_file": str(_kinds_file())}
