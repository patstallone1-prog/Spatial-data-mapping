"""The sea bed of a finished map: the shore tiles' ground, blue and just under the sea's surface, let down
where it is water (UKerbsideWaterWaves.SinkWaterGround), without importing the tiles again.

    KERBSIDE_MAP=/Game/.../City_r1223d KERBSIDE_BACKUP=<folder> UnrealEditor-Cmd ... -script=tools/unreal/seabed_setup.py

Only meshes the map still uses are touched, each copied to the backup first. The far stand-ins of those
tiles are built again afterwards (build_hlods.py).
"""
from __future__ import annotations

import os
import re
import shutil
from pathlib import Path

#: Ground pieces are 125 m a side, named by their place: the sea begins north of z = -750 m.
SHORE_ROW = -7


def shore_piece(name: str) -> bool:
    found = re.fullmatch(r"terrain_(-?\d+)_(-?\d+)", name)
    return bool(found) and int(found[2]) <= SHORE_ROW


def main() -> None:
    import unreal
    level, keep = os.environ["KERBSIDE_MAP"], Path(os.environ["KERBSIDE_BACKUP"])
    city, lib = level.rsplit("/", 1)[1], unreal.EditorAssetLibrary
    registry = unreal.AssetRegistryHelpers.get_asset_registry()
    tiles = f"/Game/KerbsideRuntime/Tiles/{city}"
    registry.scan_paths_synchronous([tiles, f"/Game/__ExternalActors__/KerbsideRuntime/Maps/{city}"], True)
    options, content = unreal.AssetRegistryDependencyOptions(), Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    used, sunk, corners = 0, [], 0
    for path in lib.list_assets(tiles, recursive=True):
        package, name = str(path).split(".")[0], str(path).split(".")[-1]
        if not shore_piece(name):
            continue
        if not any(f"/{city}/" in str(p) and "__ExternalActors__" in str(p) for p in registry.get_referencers(package, options) or []):
            continue
        used += 1
        file = content / (package.removeprefix("/Game/") + ".uasset")
        copy = keep / package.removeprefix(f"{tiles}/")
        if not (copy.parent / file.name).exists():
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file, copy.parent / file.name)
        count = unreal.KerbsideWaterWaves.sink_water_ground(lib.load_asset(path), 300.0, 60.0)
        if count < 0:
            raise RuntimeError(f"Kerbside sea bed: {package} has no shape to change")
        if count:
            if not lib.save_asset(package, only_if_is_dirty=False):
                raise RuntimeError(f"Kerbside sea bed: {package} was not saved")
            sunk.append(package.removeprefix(f"{tiles}/"))
            corners += count
    unreal.log(f"Kerbside sea bed: {sunk}")
    if not used:
        raise RuntimeError("Kerbside sea bed: the map uses no shore piece (was the registry read?)")
    unreal.log_warning(f"KERBSIDE SEABED {len(sunk)} of {used} pieces let down, {corners} corners")


if __name__ == "__main__":
    main()
