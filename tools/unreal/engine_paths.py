"""Where Unreal, Xcode and the Kerbside project are on this Mac, found rather than typed.

    python3 tools/unreal/engine_paths.py          # what was found, and what is missing

Engines: ``KERBSIDE_ENGINE`` if set, else the newest ``UE_5.*`` the Epic Games Launcher installed
(``/Users/Shared/Epic Games``), else one on an external drive (``/Volumes/<drive>/UE_5.*`` or
``/Volumes/<drive>/UnrealEngine/UE_5.*``: the HP drive mounts as ``/Volumes/HP P700 1``). Xcode:
``KERBSIDE_XCODE``, else the one ``xcode-select`` names, else /Applications/Xcode.app, else one at
the top of an external drive (``/Volumes/<drive>/Xcode.app``). Project:
``KERBSIDE_PROJECT``, else ``~/Documents/Unreal Projects/Kerbside/Kerbside.uproject``.
So the same commands work on the Mac with the HP drive and on a Mac with the engine installed.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

VOLUMES = Path("/Volumes")


def external_drives(volumes: Path = VOLUMES) -> list[Path]:
    """Each folder in /Volumes. (A drive that is not mounted can leave a plain folder of its name
    there, with an empty ``UE_5.8`` in it: engine_version() and find_xcode() turn those down.)"""
    try:
        return sorted(v for v in volumes.iterdir() if v.is_dir())
    except OSError:
        return []


#: Where engines are: the Epic launcher's folder, then each drive and its ``UnrealEngine`` folder.
ENGINE_HOMES = (Path("/Users/Shared/Epic Games"),
                *(home for drive in external_drives() for home in (drive, drive / "UnrealEngine")))
DEFAULT_PROJECT = Path.home() / "Documents/Unreal Projects/Kerbside/Kerbside.uproject"


def engine_version(engine: Path) -> tuple[int, int, int] | None:
    """(major, minor, patch) from Engine/Build/Build.version, or None if it is not an engine."""
    try:
        v = json.loads((engine / "Engine/Build/Build.version").read_text())
        return int(v["MajorVersion"]), int(v["MinorVersion"]), int(v.get("PatchVersion", 0))
    except (OSError, ValueError, KeyError):
        return None


def engines(homes=ENGINE_HOMES) -> list[tuple[tuple[int, int, int], Path]]:
    """Every engine found, newest first."""
    found = []
    for home in homes:
        try:
            for folder in home.iterdir():
                if re.fullmatch(r"UE_\d+\.\d+.*", folder.name) and (version := engine_version(folder)):
                    found.append((version, folder))
        except OSError:
            continue
    return sorted(found, key=lambda item: item[0], reverse=True)


def find_engine(env: dict | None = None, homes=ENGINE_HOMES) -> Path | None:
    env = os.environ if env is None else env
    named = env.get("KERBSIDE_ENGINE")
    if named:
        return Path(named) if engine_version(Path(named)) else None
    found = engines(homes)
    return found[0][1] if found else None


def find_xcode(env: dict | None = None) -> Path | None:
    env = os.environ if env is None else env
    candidates = [env.get("KERBSIDE_XCODE")]
    try:
        developer = subprocess.run(["/usr/bin/xcode-select", "-p"], capture_output=True, text=True, timeout=10).stdout.strip()
        if developer.endswith("/Contents/Developer"):
            candidates.append(developer[: -len("/Contents/Developer")])
    except (OSError, subprocess.SubprocessError):
        pass
    candidates.append("/Applications/Xcode.app")
    candidates += [str(drive / "Xcode.app") for drive in external_drives()]
    for c in candidates:
        if c and (Path(c) / "Contents/Developer/usr/bin/xcodebuild").is_file():
            return Path(c)
    return None


def find_project(env: dict | None = None) -> Path | None:
    env = os.environ if env is None else env
    path = Path(env.get("KERBSIDE_PROJECT") or DEFAULT_PROJECT).expanduser()
    return path if path.is_file() else None


def main() -> int:
    engine, xcode, project = find_engine(), find_xcode(), find_project()
    version = engine_version(engine) if engine else None
    print(f"engine : {engine or 'NOT FOUND (install Unreal from the Epic Games Launcher, or set KERBSIDE_ENGINE)'}"
          + (f"  (UE {'.'.join(map(str, version))})" if version else ""))
    for v, folder in engines()[1:]:
        print(f"         also {folder} (UE {'.'.join(map(str, v))})")
    print(f"xcode  : {xcode or 'NOT FOUND (install Xcode from the App Store, open it once)'}")
    print(f"project: {project or f'NOT FOUND ({DEFAULT_PROJECT}; set KERBSIDE_PROJECT to another .uproject)'}")
    return 0 if engine and xcode and project else 1


if __name__ == "__main__":
    raise SystemExit(main())
