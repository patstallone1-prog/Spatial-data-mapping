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
MASTERS = Path(os.environ.get("KERBSIDE_SOUND_MASTERS", ROOT / "build/unreal-sounds"))
COURT_FILES = Path(os.environ.get("KERBSIDE_COURT", ROOT / "build/unreal-court"))
#: Asked for by name while the game runs, so no map leads the cook to them.
COOK = ("/Game/KerbsideRuntime/People", SOUNDS, COURT, "/Game/KerbsideRuntime/Goods", "/Game/KerbsideRuntime/Bags", "/Game/KerbsideRuntime/Garments", "/Game/KerbsideRuntime/Crime", "/Game/KerbsideRuntime/Work", "/Game/KerbsideRuntime/Hoops")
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


def import_court() -> dict:
    files = sorted(COURT_FILES.glob("court_[0-9][0-9].glb"))
    if not files:
        unreal.log_warning(f"Kerbside court: nothing in {COURT_FILES}; hearings are held in the street")
        return {"enabled": False, "reason": f"nothing in {COURT_FILES}"}
    lib, made = unreal.EditorAssetLibrary, 0
    for n, path in enumerate(files):
        want, folder = f"{COURT}/SM_Court_{n:02d}", f"{COURT}/Parts/{path.stem}"
        if not _exists(want):
            _import([(path, folder, path.stem)])
            mesh = next((a for a in (lib.load_asset(p) for p in lib.list_assets(folder, recursive=True)) if isinstance(a, unreal.StaticMesh)), None)
            if mesh is None:
                raise RuntimeError(f"Kerbside court: {path.name} came in with no mesh")
            unreal.KerbsideWorldLibrary.configure_world_mesh(mesh, True)
            if not lib.rename_asset(mesh.get_path_name().split(".")[0], want):
                raise RuntimeError(f"Kerbside court: {want} was not made")
            lib.save_asset(want, only_if_is_dirty=False)
        made += 1
    return {"enabled": True, "parts": made}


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
