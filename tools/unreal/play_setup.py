"""What the player hears and is shown of what happens to them, in Unreal (docs/167-unreal-systems.md).

* the city's sounds (docs/164): the mono masters tools/sounds/build_sounds.py cut (CC0), each a
  SoundWave in ``/Game/KerbsideRuntime/Sounds``, going round where the page's does;
* the courthouse (export_court.mjs): a mesh a material in ``/Game/KerbsideRuntime/Court``;
* the material the doors, stretchers and light bars of server/live/play.mjs are drawn in;
* and the folders a game must be given though no map names them: AKerbsidePlay and
  UKerbsideGaitAnim ask for what is in them by name.

``KERBSIDE_SOUND_MASTERS`` names the masters' folder and ``KERBSIDE_COURT`` the courthouse's; a
folder that is not there is said and left out (the city runs without it, silent or without a court).
"""

from __future__ import annotations

import json
import os
from pathlib import Path

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
SOUNDS = "/Game/KerbsideRuntime/Sounds"
COURT = "/Game/KerbsideRuntime/Court"
BOX_MATERIAL = "M_KerbsidePlayBox"
#: The courthouse's parts: told apart by their fingerprint, and made anew when what is made of them here changes.
COURT_TAG, COURT_MADE, COURT_LIT, COURT_LEAF, COURT_LAMP = "KerbsideCourtSource", "1", "M_CourtLit", "SM_CourtLeaf", 5.0
COURT_LEAVES = tuple(f"/Game/KerbsideRuntime/Tiles/City_r1223d/Doors/wood_{kind}" for kind in ("two_panel_4a2f1f", "two_panel_6b4a2f", "six_panel_4a2f1f"))   # (one column of panels: between two there was a black slit)
MASTERS = Path(os.environ.get("KERBSIDE_SOUND_MASTERS", ROOT / "build/unreal-sounds"))
COURT_FILES = Path(os.environ.get("KERBSIDE_COURT", ROOT / "build/unreal-court"))
#: Asked for by name while the game runs, so no map leads the cook to them.
COOK = ("/Game/KerbsideRuntime/People", SOUNDS, COURT, "/Game/KerbsideRuntime/Goods", "/Game/KerbsideRuntime/Bags", "/Game/KerbsideRuntime/Garments", "/Game/KerbsideRuntime/Crime", "/Game/KerbsideRuntime/Work", "/Game/KerbsideRuntime/Hoops", "/Game/KerbsideRuntime/Home", "/Game/KerbsideRuntime/Kitchen")
BEGIN = "; BEGIN KERBSIDE COOK"
END = "; END KERBSIDE COOK"


def sound_plan(listed: dict, masters: Path) -> list[dict]:
    """Every clip of docs/city/sounds.json that has a master: {file, name, loop}. The name is what
    the sidecar says (play.mjs fileOf), a "-" in it "_" (KerbsidePlay.cpp Wave)."""
    plan = []
    for name in sorted(listed["sounds"]):
        sound = listed["sounds"][name]
        for clip in sound["clips"]:
            stem = Path(clip["file"]).stem
            wav = Path(masters) / f"{stem}.wav"
            if wav.exists():
                plan.append({"file": wav, "name": stem.replace("-", "_"), "loop": bool(sound["loop"])})
    return plan


def cook_block(folders=COOK) -> str:
    lines = ["[/Script/UnrealEd.ProjectPackagingSettings]"]
    lines += [f'+DirectoriesToAlwaysCook=(Path="{f}")' for f in folders]
    return "\n".join(lines) + "\n"


def managed(text: str, block: str) -> str:
    """``text`` (an ini) with this block in place of the last one, all else kept."""
    if BEGIN in text and END in text:
        head, rest = text.split(BEGIN, 1)
        text = head.rstrip("\n") + "\n" + rest.split(END, 1)[1].lstrip("\n")
    return text.rstrip("\n") + f"\n\n{BEGIN}\n{block}{END}\n"


# ---- in the editor ------------------------------------------------------------------------


def _exists(path: str) -> bool:
    return unreal.EditorAssetLibrary.does_asset_exist(path)


def _import(files: list[tuple[Path, str, str]]) -> None:
    """[(file, folder, name)] through Unreal's own importers."""
    tasks = []
    for path, folder, name in files:
        task = unreal.AssetImportTask()
        for key, value in (("filename", str(path)), ("destination_path", folder), ("destination_name", name),
                           ("automated", True), ("replace_existing", True), ("save", True)):
            task.set_editor_property(key, value)
        tasks.append(task)
    if tasks:
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)


def import_sounds() -> dict:
    index = ROOT / "docs/city/sounds.json"
    plan = sound_plan(json.loads(index.read_text()), MASTERS) if index.exists() else []
    if not plan:
        unreal.log_warning(f"Kerbside sounds: no masters in {MASTERS}; the city is silent")
        return {"enabled": False, "reason": f"no masters in {MASTERS}"}
    lib = unreal.EditorAssetLibrary
    _import([(p["file"], SOUNDS, p["name"]) for p in plan if not _exists(f"{SOUNDS}/{p['name']}")])
    missing = []
    for p in plan:
        wave = lib.load_asset(f"{SOUNDS}/{p['name']}") if _exists(f"{SOUNDS}/{p['name']}") else None
        if not isinstance(wave, unreal.SoundWave):
            missing.append(p["name"])
            continue
        if bool(wave.get_editor_property("looping")) != p["loop"]:
            wave.set_editor_property("looping", p["loop"])
            lib.save_loaded_asset(wave, only_if_is_dirty=False)
    if missing:
        raise RuntimeError(f"Kerbside sounds: {len(missing)} did not import: {', '.join(missing[:8])}")
    return {"enabled": True, "sounds": len(plan)}


def court_plan(told: dict) -> list[dict]:
    """court.json's parts in the order the game takes them in: {name, file, tag, lit, lamp, picture, colour}.

    The tag is the file's fingerprint with what is made of it here, so a part that changed, and only that, is
    taken in again. (Until 30 December 2026 a part that was there was never looked at again: a courthouse
    mended in the export never came into the game.)"""
    rows = [{**part, "asset": f"SM_Hall_{n:02d}"} for n, part in enumerate(told["parts"])]
    rows += [{**part, "asset": f"SM_Hall_{part['name'].removeprefix('court_')}", "lit": False} for part in told.get("swing", [])]
    return [{**row, "file": f"{row['name']}.glb", "tag": f"{COURT_MADE}:{row['sha']}:{int(bool(row.get('lit')))}{int(bool(row.get('lamp')))}"} for row in rows]


def ensure_court_lit():
    """What shines by itself in the courthouse: a lamp's glass, a sign, the view out of a window. Unlit, as bright
    on the screen whatever the camera is exposed for: the signs were dark, and the windows black."""
    from live_city_setup import _to_the_eye
    path = f"{COURT}/{COURT_LIT}"
    if _exists(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    lib = unreal.MaterialEditingLibrary
    material = unreal.AssetToolsHelpers.get_asset_tools().create_asset(COURT_LIT, COURT, unreal.Material, unreal.MaterialFactoryNew())
    material.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    material.set_editor_property("used_with_nanite", True)
    picture = lib.create_material_expression(material, unreal.MaterialExpressionTextureSampleParameter2D, -700, 0)
    picture.set_editor_property("parameter_name", "Picture")
    picture.set_editor_property("texture", unreal.EditorAssetLibrary.load_asset("/Engine/EngineResources/WhiteSquareTexture"))
    tint = lib.create_material_expression(material, unreal.MaterialExpressionVectorParameter, -700, 260)
    tint.set_editor_property("parameter_name", "Tint")
    tint.set_editor_property("default_value", unreal.LinearColor(1, 1, 1, 1))
    both = lib.create_material_expression(material, unreal.MaterialExpressionMultiply, -300, 100)
    lib.connect_material_expressions(picture, "RGB", both, "A")
    lib.connect_material_expressions(tint, "", both, "B")
    lib.connect_material_property(_to_the_eye(material, both), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    lib.recompile_material(material)
    unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return material


def _shine(row: dict, folder: str, mesh) -> None:
    """The part's own material in place of the lit one it came with."""
    lib, tools = unreal.EditorAssetLibrary, unreal.AssetToolsHelpers.get_asset_tools()
    name = f"MI_{row['asset']}"
    own = tools.create_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    own.set_editor_property("parent", ensure_court_lit())
    if row.get("picture"):
        found = [a for a in (lib.load_asset(p) for p in lib.list_assets(folder, recursive=True)) if isinstance(a, unreal.Texture2D)]
        if not found:
            raise RuntimeError(f"Kerbside court: {row['file']} came in without its picture")
        unreal.MaterialEditingLibrary.set_material_instance_texture_parameter_value(own, "Picture", found[0])
    bright = COURT_LAMP if row.get("lamp") else 1.0
    unreal.MaterialEditingLibrary.set_material_instance_vector_parameter_value(own, "Tint", unreal.LinearColor(*[c * bright for c in row["colour"]], 1))
    unreal.MaterialEditingLibrary.update_material_instance(own)
    lib.save_loaded_asset(own, only_if_is_dirty=False)
    mesh.set_material(0, own)


def import_court() -> dict:
    index = COURT_FILES / "court.json"
    if not index.exists():
        unreal.log_warning(f"Kerbside court: nothing in {COURT_FILES}; hearings are held in the street")
        return {"enabled": False, "reason": f"nothing in {COURT_FILES}"}
    told = json.loads(index.read_text())
    if told.get("schema") != "kerbside.unreal_court/2":
        raise RuntimeError(f"Kerbside court: {index} is from before 30 December 2026; run tools/unreal/export_court.mjs again")
    lib, plan, made = unreal.EditorAssetLibrary, court_plan(told), 0
    for row in plan:
        want, folder = f"{COURT}/{row['asset']}", f"{COURT}/Hall/{row['asset']}"
        if _exists(want) and lib.get_metadata_tag(lib.load_asset(want), COURT_TAG) == row["tag"]:
            continue
        for old in (want,):
            if _exists(old):
                lib.delete_asset(old)
        if lib.does_directory_exist(folder):
            lib.delete_directory(folder)
        _import([(COURT_FILES / row["file"], folder, row["asset"])])
        mesh = next((a for a in (lib.load_asset(p) for p in lib.list_assets(folder, recursive=True)) if isinstance(a, unreal.StaticMesh)), None)
        if mesh is None:
            raise RuntimeError(f"Kerbside court: {row['file']} came in with no mesh")
        unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, True)
        if row.get("lit"):
            _shine(row, folder, mesh)
        lib.set_metadata_tag(mesh, COURT_TAG, row["tag"])
        if mesh.get_path_name().split(".")[0] != want and not lib.rename_asset(mesh.get_path_name().split(".")[0], want):
            raise RuntimeError(f"Kerbside court: {want} was not made")
        lib.save_asset(want, only_if_is_dirty=False)
        made += 1
    # What an earlier building left over: more parts than this one has, and the whole of the first one (SM_Court_NN).
    keep, gone = {row["asset"] for row in plan} | {COURT_LEAF, COURT_LIT}, []
    for path in lib.list_assets(COURT, recursive=False):
        name = path.split(".")[-1]
        if name.startswith(("SM_Hall_", "SM_Court_")) and name not in keep:
            lib.delete_asset(path.split(".")[0])
            gone.append(name)
    if lib.does_directory_exist(f"{COURT}/Parts"):
        lib.delete_directory(f"{COURT}/Parts")
    return {"enabled": True, "parts": len(plan), "taken_in": made, "taken_out": len(gone), "leaf": court_leaf()}


def court_leaf() -> str | None:
    """The courthouse's doors are the city's own (docs/147): a dark panelled leaf that the houses have, by a name of
    its own so that the game finds it whatever the tiles are called."""
    lib, want = unreal.EditorAssetLibrary, f"{COURT}/{COURT_LEAF}"
    if _exists(want):
        if COURT_LEAVES[0] in lib.get_metadata_tag(lib.load_asset(want), COURT_TAG):
            return want
        if not lib.list_assets(COURT_LEAVES[0], recursive=True):
            return want                     # (the better one is not here: what hangs there stays)
        lib.delete_asset(want)
    for shelf in COURT_LEAVES:
        for path in lib.list_assets(shelf, recursive=True) if lib.does_directory_exist(shelf) else []:
            mesh = lib.load_asset(path)
            if isinstance(mesh, unreal.StaticMesh):
                if not lib.duplicate_asset(path.split(".")[0], want):
                    raise RuntimeError(f"Kerbside court: {want} was not made of {path}")
                lib.set_metadata_tag(lib.load_asset(want), COURT_TAG, shelf)
                lib.save_asset(want, only_if_is_dirty=False)
                return want
    unreal.log_warning("Kerbside court: none of the city's wooden leaves is here; its doorways stand open")
    return None


def ensure_box():
    """A door, a stretcher, a lamp: its colour (custom primitive data 0-2) and, a lamp, its light (3)."""
    from live_city_setup import MATERIALS, _to_the_eye
    path = f"{MATERIALS}/{BOX_MATERIAL}"
    if _exists(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    lib = unreal.MaterialEditingLibrary
    material = unreal.AssetToolsHelpers.get_asset_tools().create_asset(BOX_MATERIAL, MATERIALS, unreal.Material, unreal.MaterialFactoryNew())

    def parameter(cls, name, index, y, value):
        node = lib.create_material_expression(material, cls, -600, y)
        for key, v in (("parameter_name", name), ("default_value", value), ("use_custom_primitive_data", True), ("primitive_data_index", index)):
            node.set_editor_property(key, v)
        return node

    colour = parameter(unreal.MaterialExpressionVectorParameter, "Colour", 0, 0, unreal.LinearColor(0.6, 0.6, 0.6, 1))
    lit = parameter(unreal.MaterialExpressionScalarParameter, "Lit", 3, 260, 0.0)
    light = lib.create_material_expression(material, unreal.MaterialExpressionMultiply, -300, 160)
    lib.connect_material_expressions(colour, "", light, "A")
    lib.connect_material_expressions(lit, "", light, "B")
    bright = lib.create_material_expression(material, unreal.MaterialExpressionMultiply, -100, 160)
    bright.set_editor_property("const_b", 9.0)
    lib.connect_material_expressions(light, "", bright, "A")
    rough = lib.create_material_expression(material, unreal.MaterialExpressionConstant, -300, 340)
    rough.set_editor_property("r", 0.42)
    lib.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
    lib.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    lib.connect_material_property(_to_the_eye(material, bright), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    lib.recompile_material(material)
    unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return material


def write_cook_list() -> str:
    config = Path(unreal.Paths.project_dir()) / "Config/DefaultGame.ini"
    text = managed(config.read_text() if config.exists() else "", cook_block())
    config.write_text(text)
    return str(config)


def install() -> dict:
    ensure_box()
    done = {"sounds": import_sounds(), "court": import_court(), "cook": write_cook_list()}
    unreal.log(f"Kerbside play: {json.dumps(done)}")
    return done


if __name__ == "__main__" and unreal is not None:
    install()
