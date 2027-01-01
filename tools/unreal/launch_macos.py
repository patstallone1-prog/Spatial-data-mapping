"""Launch the installed world with its Xcode/Metal toolchain, without global changes.

Uses the project's existing default map. Does not install, rebuild, import, migrate
or replace any assets. Additional Unreal arguments may follow ``--``.
"""
from __future__ import annotations

import argparse
import os
import subprocess
from pathlib import Path

from build_macos import developer_dir
from install_runtime import PLAY


def launch_command(project: Path, engine: Path, log: Path, extra: list[str]) -> list[str]:
    project = project.resolve(strict=True)
    binary = (engine.resolve(strict=True)
              / "Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor")
    if project.suffix != ".uproject" or not binary.is_file():
        raise ValueError("existing Unreal project and engine installation required")
    # (No Python: the game has no use for the editor's, whose own clearing up stopped it a fifth of a second at a time.)
    return [str(binary), str(project), "-game", "-windowed", "-NoSplash", "-DisablePython", "-notraceserver",   # (one left behind held a whole core for eleven hours)
            "-abslog=" + str(log.resolve()), *extra]


def play_arguments(project: Path) -> list[str]:
    """The settings that are the game's alone (install_runtime.PLAY_CONFIG), if this project has them.

    Never for an editor script: those find the city's tiles by the list of files the game leaves out."""
    return [f"-CustomConfig={PLAY}"] if (project.parent / "Config/Custom" / PLAY / "DefaultEngine.ini").is_file() else []


#: Where Unreal keeps built models when nobody names a place: the editor scripts that import the city write here.
SHARED_ZEN = "Library/Application Support/Epic/UnrealEngine/Common/Zen/Data"


def zen_data(cache: Path, home: Path | None = None) -> Path:
    """The store of built models the game reads: the importers' own, if it stands on the same drive as the cache.

    Until 29 December 2026 the game had one of its own (``cache``/Zen). Every import built the models into the one and the
    game built them again into the other as it met them: 15 GB twice over, and work done while you walked that was done
    already. Named as Unreal names it, link and all: its server takes another spelling for another store."""
    shared = (home or Path.home()) / SHARED_ZEN
    try:
        together = shared.is_dir() and shared.resolve().stat().st_dev == cache.stat().st_dev
    except OSError:
        together = False
    return shared if together else cache / "Zen"


def cache_arguments(cache: Path, home: Path | None = None) -> list[str]:
    cache = cache.resolve()
    if cache.is_relative_to("/Volumes") and (
            len(cache.parts) < 4 or not Path(*cache.parts[:3]).is_mount()):
        raise ValueError("External cache volume is not mounted; refusing internal-disk fallback")
    # subprocess passes each argument intact. Embedded quotes would be quoted
    # twice by Unreal's macOS argv reconstruction and silently defeat the override.
    return [f"-LocalDataCachePath={cache}", f"-ZenDataPath={zen_data(cache, home)}"]


def spent_reporters(listing: str, after_s: int = 120) -> list[int]:
    """Unreal's crash reporters (``ps -axo pid=,etime=,ucomm=,command=``) that have had their two minutes.

    On this Mac one never ends by itself: it keeps a whole core busy until it is stopped. Four of
    them, one three hours old, took the city from 30 frames a second to 5 (2026-12-23)."""
    found = []
    for line in listing.splitlines():
        pid, age, name, _ = (line.split(None, 3) + ["", "", "", ""])[:4]
        if not name.startswith("CrashReportClie"):
            continue
        days, _, clock = age.rpartition("-")
        seconds = 0
        for part in clock.split(":"):
            seconds = seconds * 60 + int(part)
        if seconds + int(days or 0) * 86400 >= after_s:
            found.append(int(pid))
    return found


def stop_spent_reporters() -> int:
    """Stops them. What a crash left (its log and minidump, in Saved/Crashes) is not touched."""
    listing = subprocess.run(["ps", "-axo", "pid=,etime=,ucomm=,command="], capture_output=True, text=True, check=False).stdout
    pids = spent_reporters(listing)
    for pid in pids:
        subprocess.run(["kill", "-9", str(pid)], check=False)
    return len(pids)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", type=Path, default=None, help="found by engine_paths.py when left out")
    parser.add_argument("--engine", type=Path, default=None, help="found by engine_paths.py when left out")
    parser.add_argument("--xcode", type=Path, default=None, help="found by engine_paths.py when left out")
    parser.add_argument("--log", type=Path, required=True)
    parser.add_argument("--cache-dir", type=Path, required=True,
                        help="Writable derived-data cache (prefer the external drive)")
    parser.add_argument("--check-only", action="store_true")
    parser.add_argument("unreal_args", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    # Left out, each is found on this Mac (engine_paths.py): the Epic launcher's newest engine,
    # the selected Xcode, the Kerbside project in ~/Documents/Unreal Projects.
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import engine_paths
    args.project = args.project or engine_paths.find_project()
    args.engine = args.engine or engine_paths.find_engine()
    args.xcode = args.xcode or engine_paths.find_xcode()
    missing = [n for n in ("project", "engine", "xcode") if getattr(args, n) is None]
    if missing:
        parser.error("not found on this Mac: " + ", ".join(missing) + " (run python3 tools/unreal/engine_paths.py)")
    extra = args.unreal_args[1:] if args.unreal_args[:1] == ["--"] else args.unreal_args
    command = launch_command(args.project, args.engine, args.log, extra)
    # Explicit command-line overrides also cover installed-editor launches where
    # macOS drops hyphenated UE environment variables. Zen has a separate override.
    cache = args.cache_dir.resolve()
    command += cache_arguments(cache) + play_arguments(args.project)
    env = dict(os.environ, DEVELOPER_DIR=str(developer_dir(args.xcode)))
    # Xcode alone is not sufficient: the separately installed Metal toolchain must
    # resolve too. Refuse a launch that would simply repeat the shader stall.
    for check in (["/usr/bin/xcrun", "--sdk", "macosx", "--show-sdk-version"],
                  ["/usr/bin/xcrun", "--sdk", "macosx", "--find", "metal"]):
        subprocess.run(check, env=env, check=True)
    if args.check_only:
        return 0
    cache.mkdir(parents=True, exist_ok=True)
    args.log.resolve().parent.mkdir(parents=True, exist_ok=True)
    stop_spent_reporters()
    return subprocess.call(command, env=env)


if __name__ == "__main__":
    raise SystemExit(main())
