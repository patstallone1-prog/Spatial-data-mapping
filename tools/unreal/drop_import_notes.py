"""The importer's notes taken off a city's models.

Interchange leaves on every mesh the whole description it was read from (InterchangeAssetImportData): about 110 KB each,
1 GB over the city's 9,000, read in with the city and used by nothing in it. Only a re-import from the editor's menu
asks for them, and these are imported by script. Run in the editor (commandlet):

    KERBSIDE_CONTENT=/Game/KerbsideRuntime/Tiles/City_r1223d ... -run=pythonscript -script=drop_import_notes.py

Saves as it goes; run again to carry on where it stopped.
"""

import os

import unreal

BASE = os.environ["KERBSIDE_CONTENT"]
KINDS = {"StaticMesh"}
BATCH = 200

registry = unreal.AssetRegistryHelpers.get_asset_registry()
registry.search_all_assets(True)
found = [a for a in registry.get_assets_by_path(BASE, recursive=True) if str(a.asset_class_path.asset_name) in KINDS]
dropped = kept = failed = 0
for n, data in enumerate(found, 1):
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
        unreal.SystemLibrary.collect_garbage()
        unreal.log_warning(f"KERBSIDE NOTES {n} of {len(found)}: {dropped} taken off")
unreal.log_warning(f"KERBSIDE NOTES DONE {len(found)} models: {dropped} taken off, {kept} had none, {failed} failed")
