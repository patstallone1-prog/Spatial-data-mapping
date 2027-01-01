"""What each of the project's materials is used on, written into it and saved.

Unreal draws a material on a kind of mesh -- a skinned person, a Nanite wall, an instanced sea
wall -- only when the material is marked for that kind. The editor marks one the first time it
meets it and forgets when it closes; the game cannot, and draws the grey default material
instead. So the app's people walked about as grey dummies in their dressed bodies, and every car
came grey (2026-12-21). Every master this project makes is marked here, once, for what it is
used on (``FLAGS``), and an import ends by checking them all (``mark_all``).
"""

from __future__ import annotations

import os
import time

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = "/Game/KerbsideRuntime"
USAGES = ("skeletal_mesh", "morph_targets", "nanite", "instanced_static_meshes", "static_lighting")
#: (a part of the asset's path, the kinds of mesh it is used on); the first that matches is it.
FLAGS = (
    ("/People/", ("skeletal_mesh", "morph_targets")),
    ("/Player/", ("skeletal_mesh", "morph_targets")),
    ("/Characters/", ("skeletal_mesh", "morph_targets")),
    ("/Hoops/M_HoopsShoe", ("skeletal_mesh",)),
    ("/Hoops/M_HoopsRing", ()),
    ("/Hoops/M_HoopsAim", ("instanced_static_meshes",)),
    ("/Hoops/M_HoopsCord", ("instanced_static_meshes",)),
    # (See-through: Nanite draws no translucent material; its meshes are kept off Nanite.)
    ("Glass", ()),
    ("/Water/M_KerbsideSeawall", ("nanite", "instanced_static_meshes")),
    ("/Water/", ("instanced_static_meshes",)),
    ("/Live/Materials/M_KerbsideSignal", ("instanced_static_meshes",)),
    # (The dashes of the line to your home, KerbsideTutorial.cpp, are instances of one square.)
    ("/Live/Materials/M_KerbsidePlayBox", ("nanite", "instanced_static_meshes")),
    ("/Live/Materials/M_KerbsideCarSmoke", ()),
    ("/Live/", ("nanite",)),
    # (A tile's shut doors are instances of their leaves, KerbsideDoors.cpp: every shut shop door was grey squares, docs/172.)
    ("/Doors", ("nanite", "instanced_static_meshes")),
    ("/Vegetation/", ("nanite", "instanced_static_meshes")),
    ("/Foliage/", ("nanite", "instanced_static_meshes")),
    # (A door's leaves and other repeated pieces wear a wall's skin too.)
    ("/Surfaces/M_KerbsideSkin", ("nanite", "instanced_static_meshes")),
    ("/Surfaces/M_KerbsideOverhead", ()),
    ("/Surfaces/M_KerbsideWire", ("nanite", "instanced_static_meshes")),
    ("", ("nanite",)),
)


def usages_for(path: str) -> tuple[str, ...]:
    return next(kinds for part, kinds in FLAGS if part in path)


def mark(material, usages) -> bool:
    """``material`` (a master) marked for ``usages``; True when that changed it (and saved it)."""
    changed = False
    for usage in usages:
        prop = f"used_with_{usage}"
        try:
            if material.get_editor_property(prop):
                continue
            material.set_editor_property(prop, True)
            changed = True
        except Exception as error:  # noqa: BLE001 -- an engine that names it otherwise
            unreal.log_warning(f"Kerbside materials: {material.get_name()} has no {prop}: {error}")
    if changed:
        unreal.MaterialEditingLibrary.recompile_material(material)
        unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return changed


def see_through(material) -> bool:
    try:
        mode = material.get_editor_property("blend_mode")
    except Exception:  # noqa: BLE001 -- not a master
        return False
    return mode not in (unreal.BlendMode.BLEND_OPAQUE, unreal.BlendMode.BLEND_MASKED)


def mark_all(root: str = ROOT, within_s: float = float("inf")) -> dict:
    """Every master under ``root`` marked for what it is used on; what was found and changed. Run again to carry on
    where ``within_s`` was up."""
    registry = unreal.AssetRegistryHelpers.get_asset_registry()
    found, changed, end = 0, [], time.monotonic() + within_s
    for data in registry.get_assets_by_path(root, recursive=True):
        if time.monotonic() > end:
            unreal.log(f"Kerbside materials: stopped at {within_s:.0f} s, more to do")
            break
        if str(data.asset_class_path.asset_name) != "Material":
            continue
        material = data.get_asset()
        if not isinstance(material, unreal.Material):
            continue
        found += 1
        path = material.get_path_name()
        usages = tuple(u for u in usages_for(path) if not (u == "nanite" and see_through(material)))
        if mark(material, usages):
            changed.append(path.split(".")[0])
    unreal.log(f"Kerbside materials: {found} masters, {len(changed)} newly marked: {', '.join(changed)}")
    return {"masters": found, "marked": changed}


if __name__ == "__main__" and unreal is not None:
    # (KERBSIDE_MARK: a part of the project alone, "/Game/KerbsideRuntime/Tiles/City_r1223d/Doors_fronts", and how long at most.)
    for part in os.environ.get("KERBSIDE_MARK", ROOT).split(";"):
        mark_all(part, float(os.environ.get("KERBSIDE_MARK_S", "inf")))
