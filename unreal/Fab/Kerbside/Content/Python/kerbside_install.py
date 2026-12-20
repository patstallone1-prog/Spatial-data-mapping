"""Kerbside's one-click install: the Kerbside menu, the first-start offer, and the install itself.

Install the Marina:
  1. The project's settings Kerbside needs (virtual texturing for the ground, Lumen, MegaLights,
     Kerbside's game mode and keys) are written into Config/DefaultEngine.ini and DefaultInput.ini,
     each inside a marked block with the original kept in Saved/KerbsideInstall/original. Virtual
     texturing only starts with the editor, so the first time the editor asks to be restarted; the
     install carries on by itself when it opens again.
  2. The published world is downloaded into Saved/Kerbside/worlds, every file checked against the
     hash Kerbside's store publishes for it (fetch_world.py), and a broken download resumes.
  3. setup_world.py builds a new map from it (/Game/KerbsideRuntime/Maps/City_marina_<version>),
     never touching an existing map, and the map is opened.

Nothing is downloaded or changed without a yes in a dialog, and nothing runs in a commandlet.
"""
from __future__ import annotations

import importlib
import json
import os
from pathlib import Path

import unreal

WORLD = "marina"
TITLE = "Kerbside"
ABOUT_URL = "https://spatial-data-mapping.vercel.app/world.html"
_tick = None


def _saved() -> Path:
    return Path(unreal.Paths.project_saved_dir()) / "Kerbside"


def _state() -> dict:
    path = _saved() / "state.json"
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def _save_state(**changes) -> dict:
    state = {**_state(), **changes}
    path = _saved() / "state.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, indent=1))
    return state


def _interactive() -> bool:
    """False in a commandlet, a build machine or an automated test: no dialogs, no installs."""
    line = unreal.SystemLibrary.get_command_line().lower()
    return not any(flag in line for flag in ("-run=", "-unattended", "-nullrhi", "-execcmds=automation"))


def _ask(text: str) -> bool:
    answer = unreal.EditorDialog.show_message(TITLE, text, unreal.AppMsgType.YES_NO, unreal.AppReturnType.NO)
    return answer == unreal.AppReturnType.YES


def _tell(text: str) -> None:
    unreal.EditorDialog.show_message(TITLE, text, unreal.AppMsgType.OK)


def _settings_in_place() -> bool:
    import install_runtime
    config = Path(unreal.Paths.project_config_dir()) / "DefaultEngine.ini"
    return config.exists() and install_runtime.BEGIN in config.read_text()


def _write_settings() -> None:
    """install_runtime's managed blocks, the originals kept once in Saved/KerbsideInstall/original."""
    import shutil

    import install_runtime
    home = Path(unreal.Paths.project_dir())
    backup = home / "Saved/KerbsideInstall/original"
    for name, block in (("DefaultEngine.ini", None), ("DefaultInput.ini", install_runtime.INPUT_CONFIG)):
        path = home / "Config" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        original = path.read_text() if path.exists() else ""
        keep = backup / "Config" / name
        if path.exists() and not keep.exists():
            keep.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, keep)
        text = install_runtime.engine_config(original) if block is None else block
        path.write_text(install_runtime.managed_config(original, text))


def _level(version: str) -> tuple[str, str]:
    revision = f"{WORLD}_{version}"
    return revision, f"/Game/KerbsideRuntime/Maps/City_{revision}"


def _open(level: str) -> None:
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level(level)


def install(confirm: bool = True) -> None:
    """Kerbside > Install the Marina."""
    import fetch_world
    try:
        pointer = fetch_world.latest(WORLD)
    except Exception as error:  # noqa: BLE001 - shown to the person, who can retry
        _tell(f"Kerbside could not reach its store to find the Marina:\n\n{error}\n\nCheck the internet connection and try again.")
        return
    version = str(pointer["version"])
    revision, level = _level(version)
    if unreal.EditorAssetLibrary.does_asset_exist(level):
        _save_state(installed=version, level=level, pending=False)
        _open(level)
        return
    size = pointer.get("bytes", 0) / 1e9
    if confirm and not _ask(
            f"Install San Francisco's Marina ({pointer.get('tiles', '?')} tiles of 250 m)?\n\n"
            f"Kerbside downloads about {size:.1f} GB, checks every file, and builds it into a new map "
            f"in this project ({level}). Your other maps are not touched. Building takes a while; "
            "the editor shows its progress."):
        _save_state(declined=True)
        return
    if not _settings_in_place():
        _write_settings()
        _save_state(pending=True, declined=False)
        _tell("Kerbside has set this project up (ground virtual texturing, Lumen, MegaLights, its game mode "
              "and keys).\n\nVirtual texturing starts only with the editor: please restart Unreal now. "
              "The Marina's download and build carry on by themselves when it opens again.")
        return
    os.environ["KERBSIDE_WORLD"] = WORLD
    os.environ["KERBSIDE_WORLD_REVISION"] = revision
    os.environ.pop("KERBSIDE_TILE_MANIFEST", None)
    _save_state(pending=True, declined=False)
    import setup_world
    setup_world = importlib.reload(setup_world)  # its map name is read from the environment
    try:
        setup_world.main()
    except KeyboardInterrupt:
        _tell("The download was stopped. Choose Kerbside > Install the Marina to carry on where it left off.")
        return
    except Exception as error:  # noqa: BLE001
        unreal.log_error(f"Kerbside install failed: {error}")
        _tell(f"Kerbside could not finish building the Marina:\n\n{error}\n\nThe details are in the Output Log. "
              "Nothing in your other maps was changed.")
        return
    _save_state(installed=version, level=level, pending=False)
    _open(level)
    _tell("The Marina is installed. Press Play to walk it.")


def open_marina() -> None:
    """Kerbside > Open the Marina."""
    level = _state().get("level")
    if level and unreal.EditorAssetLibrary.does_asset_exist(level):
        _open(level)
    elif _ask("The Marina is not installed in this project yet. Install it now?"):
        install(confirm=False)


def check_for_update() -> None:
    """Kerbside > Check for a newer Marina."""
    import fetch_world
    try:
        pointer = fetch_world.latest(WORLD)
    except Exception as error:  # noqa: BLE001
        _tell(f"Kerbside could not reach its store:\n\n{error}")
        return
    if pointer["version"] == _state().get("installed"):
        _tell("This project has the newest Marina.")
    elif _ask("A newer Marina is published. Install it as a new map? (The current one is kept.)"):
        install(confirm=False)


def about() -> None:
    unreal.SystemLibrary.launch_url(ABOUT_URL)


def _entry(menu, name: str, label: str, tip: str, command: str) -> None:
    entry = unreal.ToolMenuEntry(name=name, type=unreal.MultiBlockType.MENU_ENTRY)
    entry.set_label(label)
    entry.set_tool_tip(tip)
    entry.set_string_command(unreal.ToolMenuStringCommandType.PYTHON, unreal.Name(""), command)
    menu.add_menu_entry("Kerbside", entry)


def _menu() -> None:
    menus = unreal.ToolMenus.get()
    main = menus.find_menu("LevelEditor.MainMenu")
    if main is None:
        return
    kerbside = main.add_sub_menu("Kerbside", "", "Kerbside", "Kerbside", "San Francisco, street by street")
    _entry(kerbside, "KerbsideInstall", "Install the Marina…", "Download San Francisco's Marina and build it into a new map",
           "import kerbside_install; kerbside_install.install()")
    _entry(kerbside, "KerbsideOpen", "Open the Marina", "Open the installed Marina map",
           "import kerbside_install; kerbside_install.open_marina()")
    _entry(kerbside, "KerbsideUpdate", "Check for a newer Marina", "See whether Kerbside has published a newer Marina",
           "import kerbside_install; kerbside_install.check_for_update()")
    _entry(kerbside, "KerbsideAbout", "About Kerbside and its data", "Where the world comes from, and its licences",
           "import kerbside_install; kerbside_install.about()")
    menus.refresh_all_widgets()


def _first_tick(_delta: float) -> None:
    """Once the editor is drawn: carry on an install it was restarted for, or offer the first one."""
    global _tick
    unreal.unregister_slate_post_tick_callback(_tick)
    _tick = None
    state = _state()
    if state.get("pending"):
        install(confirm=False)
    elif not state.get("installed") and not state.get("declined"):
        install(confirm=True)


def register() -> None:
    global _tick
    try:
        _menu()
    except Exception as error:  # noqa: BLE001 - a menu failure must not stop the editor starting
        unreal.log_warning(f"Kerbside menu not added: {error}")
    if _interactive() and _tick is None:
        _tick = unreal.register_slate_post_tick_callback(_first_tick)
