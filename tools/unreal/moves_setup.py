"""Brings the library of captured moves into the project: one small asset for every body (docs/199-fight.md).

    KERBSIDE_MOVES="/Volumes/HP P700 1/Kerbside/moves-1230/moves.bin" \\
    UnrealEditor-Cmd <Kerbside.uproject> -run=pythonscript -script="<repo>/tools/unreal/moves_setup.py" -nullrhi -unattended -nosplash

Needs the plugin built with KerbsideMoves.h in it, and moves.bin (tools/moves/build.py makes it). About a minute, 1.5 MB,
no map touched. Run again after every build of the library. The asset: /Game/KerbsideRuntime/Moves/Book; the packed app
takes it along because the folder is named to be cooked (package_app.py's always-cook list, or DefaultGame.ini).
"""
import os

import unreal

FROM = os.environ.get("KERBSIDE_MOVES", "/Volumes/HP P700 1/Kerbside/moves-1230/moves.bin")
FOLDER, NAME = "/Game/KerbsideRuntime/Moves", "Book"


def main():
    if not os.path.exists(FROM):
        raise SystemExit(f"KERBSIDE no moves at {FROM}")
    path = f"{FOLDER}/{NAME}"
    book = unreal.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None
    if book is None:
        factory = unreal.DataAssetFactory()
        factory.set_editor_property("data_asset_class", unreal.KerbsideMoveBook)
        book = unreal.AssetToolsHelpers.get_asset_tools().create_asset(NAME, FOLDER, unreal.KerbsideMoveBook, factory)
    n = book.read_file(FROM)
    if not n:
        raise SystemExit(f"KERBSIDE {FROM} is not a library of moves")
    if not unreal.EditorAssetLibrary.save_asset(path, only_if_is_dirty=False):
        raise SystemExit("KERBSIDE the library could not be saved")
    unreal.log(f"KERBSIDE moves: {n} moves in {path}")


main()
