"""What a shop sells, brought into Unreal (docs/173-shopping-in-unreal.md).

* the goods on its shelves (unpack_goods.mjs): one static mesh a product in
  ``/Game/KerbsideRuntime/Goods``, asked for by name by UKerbsideShopFloor for the shop you are in;
* the bags on people's arms (tools/people/bag_model.py) in ``/Game/KerbsideRuntime/Bags``;
* the clothes on the rails and their cards, in ``/Game/KerbsideRuntime/Garments``;
* and those folders in the list of what a packaged game is given, for no map names them.

``KERBSIDE_SHOP_ASSETS`` names the folder that holds ``goods``, ``bags`` and ``garments``. One already
imported is kept, so a run cut short goes on where it stopped; ``KERBSIDE_GOODS_SECONDS`` is how long one run
may go on (it says how many are left), and ``KERBSIDE_GOODS_AGAIN=1`` makes all anew.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import time
from pathlib import Path

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))   # (Unreal does not look beside the script it runs)
GOODS, BAGS, GARMENTS = (f"/Game/KerbsideRuntime/{name}" for name in ("Goods", "Bags", "Garments"))
COOK = (GOODS, BAGS, GARMENTS)
#: Whose copy of a shop's piece brings its pictures in, and which pieces are the shop's (garment_fit.py).
FIRST = "female_01"
SHARED = frozenset(json.loads((ROOT / "tools/people/garments.json").read_text())["pieces"])
#: On a material already marked for shelves.
SHELF_TAG = "KerbsideShelf"
ASSETS = Path(os.environ.get("KERBSIDE_SHOP_ASSETS", ROOT / "build/shop-assets"))


def asset_name(stem: str) -> str:
    """The name of a model's asset: the sidecar's own, a "-" in it "_" (KerbsideShopFloor.cpp AssetIn)."""
    return stem.replace("-", "_")


def plan(assets: Path) -> list[dict]:
    """Every mesh to bring in: {file, name, folder}."""
    out = []
    for sub, folder in (("goods", GOODS), ("bags", BAGS), ("garments/hung", f"{GARMENTS}/Hung")):
        for path in sorted((Path(assets) / sub).glob("*.glb")):
            out.append({"file": path, "name": asset_name(path.stem), "folder": folder})
    return out


def bring_in(entry: dict, again: bool = False) -> bool:
    """One model as one static mesh, its pictures and materials beside it. False: it was there."""
    from play_setup import _exists, _import
    lib, name, folder = unreal.EditorAssetLibrary, entry["name"], entry["folder"]
    want, parts = f"{folder}/{name}", f"{folder}/Parts/{name}"
    if _exists(want):
        if not again:
            return False
        lib.delete_asset(want)
        lib.delete_directory(parts)
    _import([(entry["file"], parts, name)])
    meshes = [a for a in (lib.load_asset(p) for p in lib.list_assets(parts, recursive=True)) if isinstance(a, unreal.StaticMesh)]
    if len(meshes) != 1:
        raise RuntimeError(f"{entry['file'].name} came in as {len(meshes)} meshes, not one")
    mesh = meshes[0]
    if not lib.rename_asset(mesh.get_path_name().split(".")[0], want):
        raise RuntimeError(f"{want} was not made")
    lib.save_directory(parts, only_if_is_dirty=False, recursive=True)
    lib.save_asset(want, only_if_is_dirty=False)
    return True


def fit_for_shelves(until: float) -> dict:
    """The goods' and the clothes' materials marked for copies of one mesh, which is how a shelf is drawn: the game
    cannot mark one itself, and without it drew every sweater in the grey default (24 December). Each is an
    instance of the engine's own master for glTF, so the mark goes on the instance."""
    lib, registry = unreal.EditorAssetLibrary, unreal.AssetRegistryHelpers.get_asset_registry()
    usage, mel, done = unreal.MaterialUsage.MATUSAGE_INSTANCED_STATIC_MESHES, unreal.MaterialEditingLibrary, {"fit": 0, "kept": 0, "left": 0}
    # (The clothes first: a run may be cut short.)
    for folder in (f"{GARMENTS}/Hung/Parts", f"{GOODS}/Parts"):
        for data in registry.get_assets_by_path(folder, recursive=True):
            if str(data.asset_class_path.asset_name) != "MaterialInstanceConstant":
                continue
            path = str(data.package_name)
            if lib.get_metadata_tag(lib.load_asset(path), SHELF_TAG) == "1":
                done["kept"] += 1
                continue
            if time.monotonic() > until:
                done["left"] += 1
                continue
            material = lib.load_asset(path)
            mel.set_material_usage_override(material, usage, True, True)
            mel.update_material_instance(material)
            lib.set_metadata_tag(material, SHELF_TAG, "1")
            lib.save_loaded_asset(material, only_if_is_dirty=False)
            done["fit"] += 1
    return done


def import_cards(assets: Path) -> int:
    """The pictures over the clothes: no smaller copies of them, for they are drawn at their own size."""
    from play_setup import _exists, _import
    folder, made = f"{GARMENTS}/Cards", 0
    for path in sorted((Path(assets) / "garments/cards").glob("*.png")):
        name = asset_name(path.stem)
        if _exists(f"{folder}/{name}"):
            continue
        _import([(path, folder, name)])
        picture = unreal.EditorAssetLibrary.load_asset(f"{folder}/{name}")
        picture.set_editor_property("mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
        picture.set_editor_property("lod_group", unreal.TextureGroup.TEXTUREGROUP_UI)
        unreal.EditorAssetLibrary.save_loaded_asset(picture, only_if_is_dirty=False)
        made += 1
    return made


def import_worn(assets: Path, until: float) -> dict:
    """The pieces cut to each person, and that person under them, on their own joints (garment_fit.py)."""
    import people_setup
    lib, done = unreal.EditorAssetLibrary, {}
    files = sorted((Path(assets) / "garments/on").glob("*/*.glb"), key=lambda p: (p.parent.name != FIRST, p.name))
    for path in files:
        if time.monotonic() > until:
            done["left"] = done.get("left", 0) + 1
            continue
        person, piece = path.stem.split("__")[:2]
        body = lib.load_asset(f"{people_setup.FOLDER}/{person}/{person}/SkeletalMeshes/{person}")
        if body is None:
            raise RuntimeError(f"{person} is not in")
        want = f"{GARMENTS}/On/{person}/{path.stem}"
        made_from = hashlib.sha256(path.read_bytes()).hexdigest()[:16]
        if lib.does_asset_exist(want):
            # (Not kept in a name: what Python still holds, Unreal does not delete, and says nothing of it.)
            if lib.get_metadata_tag(lib.load_asset(want), people_setup.SOURCE_TAG) == made_from:
                continue
            unreal.SystemLibrary.collect_garbage()
            if not lib.delete_asset(want) or lib.does_asset_exist(want):
                raise RuntimeError(f"{want} could not be deleted to be made again: move its .uasset away with Unreal shut")
        shared = piece in SHARED
        told = people_setup.import_look(path, person, body.get_editor_property("skeleton"), f"{GARMENTS}/On/{person}/Parts/{piece}",
                                        f"{FIRST}__{piece}" if shared else path.stem)
        if not lib.rename_asset(told["mesh"].split(".")[0], want):
            raise RuntimeError(f"{want} was not made")
        lib.save_asset(want, only_if_is_dirty=False)
        done[person] = done.get(person, 0) + 1
    return done


def write_cook_list() -> None:
    """Beside play_setup's own folders, in its block."""
    import play_setup
    config = Path(unreal.Paths.project_dir()) / "Config/DefaultGame.ini"
    text = config.read_text() if config.exists() else ""
    config.write_text(play_setup.managed(text, play_setup.cook_block()))


def install(assets: Path = ASSETS) -> dict:
    again, made, kept, left, failed = os.environ.get("KERBSIDE_GOODS_AGAIN") == "1", 0, 0, 0, []
    until = time.monotonic() + float(os.environ.get("KERBSIDE_GOODS_SECONDS", "3600"))
    # (The bag and the clothes first: there are few of them, and more to see in them.)
    for entry in sorted(plan(assets), key=lambda e: e["folder"] == GOODS):
        if time.monotonic() > until:
            left += 1
            continue
        try:
            if bring_in(entry, again):
                made += 1
            else:
                kept += 1
        except Exception as error:   # (one bad model does not cost the rest; all are told below)
            failed.append(f"{entry['name']}: {error}")
    done = {"made": made, "kept": kept, "left": left, "cards": import_cards(assets), "failed": failed}
    try:
        done["worn"] = import_worn(assets, until)
    except Exception as error:
        failed.append(f"worn: {error}")
    done["shelves"] = fit_for_shelves(until)
    write_cook_list()
    # (A warning, for a commandlet says nothing less aloud.)
    unreal.log_warning(f"Kerbside goods: {json.dumps(done)}")
    return done


if __name__ == "__main__" and unreal is not None:
    install()
