"""The importer's notes taken off a city's models.

Interchange leaves on every mesh the whole description it was read from (InterchangeAssetImportData): about 110 KB each,
1 GB over the city's 9,000, read in with the city and used by nothing in it. Only a re-import from the editor's menu
asks for them, and these are imported by script. Run in the editor (commandlet):

    KERBSIDE_CONTENT=/Game/KerbsideRuntime/Tiles/City_r1223d ... -run=pythonscript -script=drop_import_notes.py

Saves as it goes. One run does KERBSIDE_NOTES_A_RUN models (4,000) from the number in the file KERBSIDE_NOTES_AT and
writes there how far it came, or "done": the editor never gives back all it read, and 15,000 in one run ended it.
"""

import os
from pathlib import Path

import unreal

BASE = os.environ["KERBSIDE_CONTENT"]
KINDS = {"StaticMesh"}
BATCH = 200
AT = Path(os.environ["KERBSIDE_NOTES_AT"])
A_RUN = int(os.environ.get("KERBSIDE_NOTES_A_RUN", "4000"))

registry = unreal.AssetRegistryHelpers.get_asset_registry()
registry.search_all_assets(True)
found = sorted((a for a in registry.get_assets_by_path(BASE, recursive=True) if str(a.asset_class_path.asset_name) in KINDS),
               key=lambda a: str(a.package_name))
first = int(AT.read_text()) if AT.exists() else 0
last = min(first + A_RUN, len(found))
dropped = kept = failed = 0
for n, data in enumerate(found[first:last], first + 1):
    mesh = data.get_asset()
    if mesh is None:
        failed += 1
        continue
    if mesh.get_editor_property("asset_import_data") is None:
        kept += 1
    else:
        mesh.set_editor_property("asset_import_data", None)
        if unreal.EditorAssetLibrary.save_loaded_asset(mesh, only_if_is_dirty=False):
            dropped += 1
        else:
            failed += 1
    mesh = None
    if n % BATCH == 0:
        AT.write_text(str(n))
        unreal.SystemLibrary.collect_garbage()
        unreal.log_warning(f"KERBSIDE NOTES {n} of {len(found)}: {dropped} taken off")
AT.write_text("done" if last == len(found) else str(last))
unreal.log_warning(f"KERBSIDE NOTES to {last} of {len(found)}: {dropped} taken off, {kept} had none, {failed} failed")
