"""The new homes' rooms brought into Unreal (docs/230-homes.md): what tools/interiors/home_rooms.mjs wrote, into
``/Game/KerbsideRuntime/Homes``. Changes no map; UKerbsideHomes (KerbsideHomes.cpp) puts the rooms up near whoever looks.

* each shared piece of furniture once (``Pieces/SM_piece_...``), drawn with the city's own masters, lit as rooms are; Nanite where it
  is not see-through; kept from run to run unless the piece itself changed;
* each home's own walls, floors, stairs and curtains (``Shells/SM_home_<id>``) and what one walks on (``..._hold``);
* each home's list (``Rooms/Home_<id>``) and the list of all (``HomeList``).

    KERBSIDE_HOME_ROOMS=<folder> UnrealEditor-Cmd <project> -run=pythonscript -script=tools/unreal/home_rooms_setup.py
    KERBSIDE_HOME_SECONDS=<n>    how long one run may take (default 1500); what is in stays, and the next run goes on
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # (Unreal does not look beside the script it runs)

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Homes"
TAG = "KerbsideFrom"  # (on a model: the fingerprint of the file it came from, and how the importer turned it)
LEAST = 0.6  # cm


def turned(box, yaw):
    """A box [x0, y0, z0, x1, y1, z1] turned by a quarter or none."""
    x0, y0, z0, x1, y1, z1 = box
    return {0: box, 90: [-y1, x0, z0, -y0, x1, z1], 180: [-x1, -y1, z0, -x0, -y0, z1], -90: [y0, -x1, z0, y1, -x0, z1]}[yaw]


def yaw_of(pairs, most=LEAST):
    """How the importer turned the models: the one quarter under which every model's box is where it was made. ``pairs``: (made, come in)."""
    good = [yaw for yaw in (0, 90, 180, -90) if all(max(abs(a - b) for a, b in zip(turned(made, yaw), came, strict=True)) < most for made, came in pairs)]
    if len(good) != 1:
        raise RuntimeError(f"the models came in turned in {len(good)} ways that fit, not one")
    return good[0]


def fingerprint(path: Path) -> str:
    return hashlib.sha1(path.read_bytes()).hexdigest()[:12]


def _box(mesh):
    b = mesh.get_bounding_box()
    return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]


def clear_glass():
    """A shower's glass: pale where one looks along it, next to nothing head on, lit by the room it stands in."""
    path = f"{FOLDER}/Shells/M_KerbsideClearGlass"
    lib, mel = unreal.EditorAssetLibrary, unreal.MaterialEditingLibrary
    if lib.does_asset_exist(path):
        return lib.load_asset(path)
    folder, name = path.rsplit("/", 1)
    made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.Material, unreal.MaterialFactoryNew())
    made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    made.set_editor_property("translucency_lighting_mode", unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_NON_DIRECTIONAL)
    made.set_editor_property("two_sided", True)
    tint = mel.create_material_expression(made, unreal.MaterialExpressionConstant3Vector, -400, 0)
    tint.set_editor_property("constant", unreal.LinearColor(0.72, 0.78, 0.77, 1))
    edge = mel.create_material_expression(made, unreal.MaterialExpressionFresnel, -400, 200)
    edge.set_editor_property("exponent", 3.0)
    edge.set_editor_property("base_reflect_fraction", 0.08)
    some = mel.create_material_expression(made, unreal.MaterialExpressionMultiply, -200, 200)
    some.set_editor_property("const_b", 0.45)
    mel.connect_material_expressions(edge, "", some, "A")
    mel.connect_material_property(tint, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(some, "", unreal.MaterialProperty.MP_OPACITY)
    mel.recompile_material(made)
    lib.save_asset(path, only_if_is_dirty=False)
    return made


def bring_in(file: Path, want: str, surfaces, *, shell=False, hold=False, looks=None) -> bool:
    """One model. False: this very file was in already."""
    import surfaces_setup
    from play_setup import _exists, _import

    lib, name, mark = unreal.EditorAssetLibrary, want.rsplit("/", 1)[1], fingerprint(file)
    if _exists(want) and lib.get_metadata_tag(lib.load_asset(want), TAG) == mark:
        return False
    parts = f"{FOLDER}/Parts/{name}"
    for old in (want,) if _exists(want) else ():
        lib.delete_asset(old)
    if lib.does_directory_exist(parts):
        lib.delete_directory(parts)
    _import([(file, parts, name)])
    meshes = [a for a in (lib.load_asset(p) for p in lib.list_assets(parts, recursive=True)) if isinstance(a, unreal.StaticMesh)]
    if len(meshes) != 1:
        raise RuntimeError(f"{file.name} came in as {len(meshes)} meshes, not one")
    mesh, solid = meshes[0], True
    if not hold:
        for i, slot in enumerate(mesh.get_editor_property("static_materials")):
            own = slot.material_interface
            if shell and own is not None and surfaces_setup.see_through(own, "interior"):
                raise RuntimeError(f"{name}: {own.get_name()} is see-through: the whole home would be drawn from its thinned stand-in")
            if looks is not None:  # (a home's walls: the materials all homes share)
                mesh.set_material(i, looks[own.get_name()])
                continue
            if own is None:
                continue
            if surfaces_setup.see_through(own, "furnishing"):  # (glass as it came is black in a room: UE 5.8 lets color through it, and no light on it)
                solid = False
                mesh.set_material(i, clear_glass())
                continue
            mesh.set_material(i, surfaces.look(own, "interior" if shell else "furnishing", indoors=True)[0])
    library = unreal.KerbsideWorldLibrary
    unreal.KerbsideHomeRooms.without_distance_field(mesh)
    if not library.configure_surface_nanite(mesh, solid and not hold, 4 if shell else 5, False, False) or not library.configure_world_mesh(mesh, hold):
        raise RuntimeError(f"{name} could not be set up")
    if not lib.rename_asset(mesh.get_path_name().split(".")[0], want):
        raise RuntimeError(f"{want} was not made")
    lib.set_metadata_tag(mesh, TAG, mark)
    lib.save_asset(want, only_if_is_dirty=False)
    if looks is None and not hold:
        lib.save_directory(parts, only_if_is_dirty=False, recursive=True)
    else:  # (nothing of what came along with it is used)
        lib.delete_directory(parts)
    return True


def curtains(came: Path, told: dict, surfaces, yaw: float):
    """The curtains' few shared lengths and their cloths, and the list that will say where they hang."""
    lib = unreal.EditorAssetLibrary
    _looks = f"{FOLDER}/Shells/SM_curtain_looks"
    bring_in(came / "shells" / "SM_curtain_looks.glb", _looks, surfaces, shell=True)
    cloths = {str(s.material_slot_name): s.material_interface for s in lib.load_asset(_looks).get_editor_property("static_materials")}
    for name in told["curtains"]["units"]:
        bring_in(came / "shells" / f"{name}.glb", f"{FOLDER}/Shells/{name}", surfaces, shell=True, looks={"cloth": next(iter(cloths.values()))})
    made = _asset(f"{FOLDER}/CurtainList", unreal.KerbsideHomeCurtainList)
    made.set_editor_property("units", [lib.load_asset(f"{FOLDER}/Shells/{n}") for n in told["curtains"]["units"]])
    made.set_editor_property("cloths", [cloths[c] for c in told["curtains"]["cloths"]])
    made.set_editor_property("import_yaw", yaw)
    return made


def _asset(path: str, cls):
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    factory = unreal.DataAssetFactory()
    factory.set_editor_property("data_asset_class", cls)
    folder, name = path.rsplit("/", 1)
    return unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, cls, factory)


def main() -> None:
    import surfaces_setup

    came = Path(os.environ["KERBSIDE_HOME_ROOMS"])
    until = time.monotonic() + float(os.environ.get("KERBSIDE_HOME_SECONDS", "1500"))
    told = json.loads((came / "rooms.json").read_text())
    surfaces, lib = surfaces_setup.Surfaces(), unreal.EditorAssetLibrary
    done = {"made": 0, "kept": 0, "left": 0, "homes": 0, "failed": []}
    _looks = f"{FOLDER}/Shells/SM_home_looks"
    bring_in(came / "shells" / "SM_home_looks.glb", _looks, surfaces, shell=True)
    looks = {str(s.material_slot_name): s.material_interface for s in lib.load_asset(_looks).get_editor_property("static_materials")}
    files = [(came / "pieces" / f"{p['mesh']}.glb", f"{FOLDER}/Pieces/{p['mesh']}", {}, p["box"]) for p in told["pieces"]]
    for h in told["homes"]:
        files += [(came / "shells" / f"{h['shell']}.glb", f"{FOLDER}/Shells/{h['shell']}", {"shell": True, "looks": looks}, h["box"]), (came / "shells" / f"{h['hold']}.glb", f"{FOLDER}/Shells/{h['hold']}", {"hold": True}, None)]
    began = time.monotonic()
    for n, (file, want, kind, _) in enumerate(files):
        if time.monotonic() > until:
            done["left"] = len(files) - n
            break
        try:
            done["made" if bring_in(file, want, surfaces, **kind) else "kept"] += 1
        except Exception as problem:
            done["failed"].append(f"{file.stem}: {problem}"[:200])
        if n % 25 == 24:
            unreal.SystemLibrary.collect_garbage()
            unreal.log_warning(f"Kerbside homes: {n + 1} of {len(files)} models, {time.monotonic() - began:.0f} s")
    if not done["left"]:
        pairs = [(box, _box(mesh)) for _, want, _, box in files if box and lib.does_asset_exist(want) and (mesh := lib.load_asset(want))]
        done["yaw"] = yaw = yaw_of(pairs)
        everything = _asset(f"{FOLDER}/HomeList", unreal.KerbsideHomeList)
        hung = curtains(came, told, surfaces, yaw) if told.get("curtains") else None
        # (The models lie in two folders: each name is given with its own.)
        for h in told["homes"]:
            text = json.loads((came / "homes" / f"{h['id']}.json").read_text())
            for key in ("shell", "hold"):
                text[key] = f"Shells/{text[key]}"
            for m in text["models"]:
                m["mesh"] = f"Pieces/{m['mesh']}"
            rooms = _asset(f"{FOLDER}/Rooms/Home_{h['id']}", unreal.KerbsideHomeRooms)
            if not rooms.read_file(json.dumps(text), FOLDER, yaw):
                done["failed"].append(f"{h['id']}: its list could not be read")
                continue
            lib.save_loaded_asset(rooms, only_if_is_dirty=False)
            everything.put(rooms)
            done["homes"] += 1
            if hung is not None and not hung.put(h["id"], unreal.Vector(*text["at"]), [float(v) for q in text["curtains"] for v in q]):
                done["failed"].append(f"{h['id']}: its curtains name what there is not")
        lib.save_loaded_asset(everything, only_if_is_dirty=False)
        if hung is not None:
            lib.save_loaded_asset(hung, only_if_is_dirty=False)
    unreal.log_warning(f"Kerbside homes: {json.dumps(done)}")


if __name__ == "__main__" and unreal is not None:
    main()
