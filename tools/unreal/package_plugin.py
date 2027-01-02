#!/usr/bin/env python3
"""Make the Kerbside plugin a person installs from Fab: one folder, and its zip for upload.

    python3 tools/unreal/package_plugin.py [--publisher "Kerbside"] [--engine 5.8] [--zip]

Writes ``build/fab/Kerbside/``, a self-contained Unreal plugin, in the layout Fab asks for
(Config, Content, Resources, Source, Kerbside.uplugin):

* ``Source/KerbsideWorld``: the runtime (unreal/Plugins/KerbsideWorld), each file headed with the
  publisher's copyright line, as Fab requires;
* ``Content/Python``: ``init_unreal.py`` and ``kerbside_install.py`` (unreal/Fab/Kerbside: the
  Kerbside menu and the one-click install), with the importer and its helpers from tools/unreal
  and the object catalogue beside them, so the plugin needs nothing from this repository;
* ``README.md`` and ``CREDITS.md``: what it does and where the world comes from.

The world itself is not inside: the plugin downloads it from Kerbside's store when asked, every
file checked against its published hash (fetch_world.py). With ``--zip``, also
``build/fab/Kerbside-<version>-UE<engine>.zip``: what is uploaded to Fab, one per engine version.
"""
from __future__ import annotations

import argparse
import json
import shutil
import struct
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
UNREAL = ROOT / "tools/unreal"
VERSION = "1.0.0"
#: The importer and what it imports; each runs in Unreal's own Python from Content/Python.
BUNDLED = ["setup_world.py", "axis_probe.py", "ground_setup.py", "streaming_setup.py", "lighting_setup.py",
           "interiors_setup.py", "vegetation_setup.py", "quixel_trees.py", "cesium_setup.py", "crowd_setup.py", "doors_setup.py", "room_solids_setup.py", "edge_wear_setup.py", "patch_tiles.py", "settle_looks.py", "foliage_setup.py", "grass_setup.py", "grass_shape.json",
           "weather_setup.py", "water_setup.py", "cars_setup.py", "install_runtime.py", "fetch_world.py", "engine_paths.py",
           "surfaces_setup.py", "overhead_wire.py", "live_city_setup.py", "car_damage_setup.py", "people_setup.py", "street_lines_setup.py", "characters_setup.py", "play_setup.py", "hoops_setup.py",
           "skins.py", "material_flags.py", "start_place.py"]
#: Engine plugins the importer and the runtime need; listed in the descriptor, enabled with it.
NEEDS = ["CelestialVault", "PythonScriptPlugin", "EditorScriptingUtilities", "Interchange", "InterchangeEditor", "Water", "ChaosVehiclesPlugin"]
SOURCE_SUFFIXES = {".h", ".cpp", ".cs", ".inl"}


def descriptor(publisher: str, engine: str) -> dict:
    return {
        "FileVersion": 3, "Version": 1, "VersionName": VERSION,
        "FriendlyName": "Kerbside: San Francisco's Marina",
        "Description": ("San Francisco's Marina district, street by street, from open city data: roads, kerbs "
                        "and paint, every building with windows and furnished rooms, trees, street lamps, the bay "
                        "with waves you can swim in. Kerbside > Install the Marina downloads and builds it."),
        "Category": "Kerbside",
        "CreatedBy": publisher, "CreatedByURL": "https://spatial-data-mapping.vercel.app/",
        "DocsURL": "https://spatial-data-mapping.vercel.app/world.html", "MarketplaceURL": "", "SupportURL": "",
        "EngineVersion": f"{engine}.0", "CanContainContent": True, "IsBetaVersion": True, "Installed": False,
        "Modules": [{"Name": "KerbsideWorld", "Type": "Runtime", "LoadingPhase": "Default",
                     "PlatformAllowList": ["Win64", "Mac", "Linux"]},
                    {"Name": "KerbsideMetal", "Type": "Runtime", "LoadingPhase": "PostConfigInit",
                     "PlatformAllowList": ["Win64", "Mac", "Linux"]}],
        "Plugins": [{"Name": name, "Enabled": True} for name in NEEDS],
    }


def headed(text: str, line: str) -> str:
    """The source with Fab's copyright comment as its first line (once)."""
    first = text.lstrip().splitlines()[0] if text.strip() else ""
    return text if first.startswith("// Copyright") else f"{line}\n\n{text}"


def icon_png(size: int = 128) -> bytes:
    """A plain kerb-and-road tile as a PNG (replace Resources/Icon128.png with real art for the listing)."""
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            if y > size * 0.62:
                r, g, b = (46, 49, 54)          # asphalt
            elif y > size * 0.55:
                r, g, b = (205, 200, 190)        # kerb
            elif y > size * 0.3 and x % 32 < 24:
                r, g, b = (231, 224, 208)        # a row of houses
            else:
                r, g, b = (160, 196, 222)        # sky
            if abs(y - size * 0.82) < 2 and x % 24 < 12:
                r, g, b = (240, 210, 60)         # the centre line
            row += bytes((r, g, b))
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b"")


#: The world's data, as the page's own sources record them (docs/data-sources is not public).
DATA = """## The city's data

| Source | What it gives the world | Licence |
| --- | --- | --- |
| OpenStreetMap contributors | streets, paths, buildings' outlines, parks, street furniture, shops | ODbL 1.0 (attribution and share-alike: openstreetmap.org/copyright) |
| DataSF / City and County of San Francisco | building footprints and heights, street trees, kerbs, parking and paint | City open data terms (data.sfgov.org) |
| USGS 3DEP lidar, NOAA aerial imagery | ground and building heights, the shore | U.S. public domain |
| Mapillary contributors | street-level photographs read for storefronts and street objects | CC BY-SA 4.0 |
"""


def credits() -> str:
    """CREDITS.md: the data sources, then every model collection's own credits, as recorded."""
    parts = ["# Kerbside: credits\n", "Kerbside's code is MIT licensed (LICENSE in the Kerbside repository).\n", DATA]
    for rel in ("docs/nature/trees/CREDITS.md", "docs/interior-assets/business-lowpoly/CREDITS.md", "docs/city/models/objects/CREDITS.md", "docs/interior-assets/HOMES-CREDITS.md"):
        path = ROOT / rel
        if path.exists():
            parts.append(f"\n## {rel.split('/')[-2].replace('-', ' ')}\n\n" + path.read_text().split("\n", 1)[-1])
    return "\n".join(parts)


def package(out: Path, publisher: str, engine: str, year: int = 2026) -> Path:
    if out.exists():
        shutil.rmtree(out)
    template = ROOT / "unreal/Fab/Kerbside"
    shutil.copytree(template, out, ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store"))
    (out / "Kerbside.uplugin").write_text(json.dumps(descriptor(publisher, engine), indent=2) + "\n")
    line = f"// Copyright {year} {publisher}. All Rights Reserved."
    source = ROOT / "unreal/Plugins/KerbsideWorld/Source"
    for path in sorted(source.rglob("*")):
        if path.is_file() and path.suffix in SOURCE_SUFFIXES:
            target = out / "Source" / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(headed(path.read_text(), line))
    python = out / "Content/Python"
    for name in BUNDLED:
        shutil.copy2(UNREAL / name, python / name)
    # The photographs and reliefs the surfaces are laid with (skins.py folders).
    for source in (ROOT / "docs/textures/near", ROOT / "docs/textures/relief", ROOT / "docs/textures/edges", ROOT / "docs/textures/grass", ROOT / "docs/textures/walls", UNREAL / "textures"):
        target = python / "textures" / ("" if source == UNREAL / "textures" else source.name)
        shutil.copytree(source, target, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".DS_Store"))
    shutil.copy2(ROOT / "src/smc/world/catalogue.py", python / "kerbside_catalogue.py")
    shutil.copy2(ROOT / "docs/object-catalogue.json", python / "object-catalogue.json")
    (out / "CREDITS.md").write_text(credits())
    (out / "Resources").mkdir(exist_ok=True)
    (out / "Resources/Icon128.png").write_bytes(icon_png())
    for stray in out.rglob("*.py"):
        if python not in stray.parents:
            raise ValueError(f"{stray}: Fab allows Python only under Content/Python")
    return out


def zip_plugin(folder: Path, engine: str) -> Path:
    target = folder.parent / f"Kerbside-{VERSION}-UE{engine}.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(folder.rglob("*")):
            if path.is_file():
                z.write(path, Path(folder.name) / path.relative_to(folder))
    return target


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--publisher", default="Kerbside")
    ap.add_argument("--engine", default="5.8", help="the engine version the upload is for (Fab builds it for that version)")
    ap.add_argument("--out", type=Path, default=ROOT / "build/fab/Kerbside")
    ap.add_argument("--zip", action="store_true")
    a = ap.parse_args()
    folder = package(a.out, a.publisher, a.engine)
    print(folder)
    if a.zip:
        print(zip_plugin(folder, a.engine))


if __name__ == "__main__":
    main()
