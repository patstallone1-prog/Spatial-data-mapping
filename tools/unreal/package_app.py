"""Kerbside in Unreal as its own Mac app: the city cooked and packed, opened like any other app.

    python3 tools/unreal/package_app.py [--map City_r1222q] [--out "/Volumes/HP P700 1/Kerbside/app"]

Unreal's BuildCookRun builds the game (no editor), cooks only the city's map and what it uses,
packs it, and archives ``Kerbside.app``; every large thing it writes -- the cook, the staged build,
the app -- goes under ``--out`` (an external drive: the internal disk has no room for a cook), and
the cooker's caches where the editor keeps its own (``--cache``). ``~/Applications/Kerbside
Unreal.app`` is made a link to the app, so it opens from Launchpad and Spotlight beside the web
app's Kerbside.app.

The map left out is the project's default (Config/DefaultEngine.ini GameDefaultMap): the city the
import last finished. The app keeps the plugin's settings (the live city's sidecar, its keys), so
on this Mac it plays exactly as ``-game`` from the editor does.
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
from launch_macos import zen_data  # noqa: E402

DEFAULT_OUT = Path("/Volumes/HP P700 1/Kerbside/app")
DEFAULT_CACHE = Path("/Volumes/HP P700 1/Kerbside/unreal-ddc")
LINK_NAME = "Kerbside Unreal.app"
#: A whole city's cook in 16 GB. Left to itself it loads 256 packages at a time and lets go of them once in
#: a while: 21 GB in a minute and a half, and its swap filled the disk. Without the loading thread it takes 8 at
#: a time; what is done with is let go of every few seconds (the cooker's own small sweeps: a limit on memory
#: makes it wait a minute after each big one, and stops the small ones too). Three shader compilers, not seven.
COOK_LIGHTLY = (
    "-NoAsyncLoadingThread",
    "-ini:Editor:[CookSettings]:SoftGCTimeFractionBudget=0.4,[CookSettings]:SoftGCMinimumPeriodSeconds=3,"
    "[CookSettings]:MemoryMinFreePhysical=0,[CookSettings]:MemoryMinFreeVirtual=0",
    "-ini:Engine:[DevOptions.Shaders]:NumUnusedShaderCompilingThreads=7",
    "-dpcvars=Editor.AsyncStaticMeshCompilationMaxConcurrency=2,Editor.AsyncTextureCompilationMaxConcurrency=2",
)


def default_map(project: Path) -> str | None:
    """The project's GameDefaultMap, as a map name (City_r1222q), or None."""
    ini = project.parent / "Config/DefaultEngine.ini"
    if not ini.is_file():
        return None
    found = re.findall(r"^GameDefaultMap=(\S+)$", ini.read_text(errors="replace"), flags=re.M)
    return found[-1].split(".")[-1] if found else None


def map_path(name: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9_]{1,64}", name):
        raise ValueError(f"not a map name: {name!r}")
    return f"/Game/KerbsideRuntime/Maps/{name}"


def uat_command(engine: Path, project: Path, map_name: str, out: Path, cache: Path, config: str = "Development") -> list[str]:
    if config not in ("Development", "Shipping"):
        raise ValueError("config is Development or Shipping")
    # (Quoted: the cooker splits this line at spaces, and an external drive's name has some. Without them
    # it found no cache at /Volumes/HP and made everything again on the internal disk.)
    cooker = " ".join([f'-LocalDataCachePath="{cache}"', f'-ZenDataPath="{zen_data(cache)}"', *COOK_LIGHTLY])
    return [str(engine / "Engine/Build/BatchFiles/RunUAT.sh"), "BuildCookRun",
            f"-project={project}", "-noP4", "-platform=Mac", f"-clientconfig={config}", "-utf8output", "-unattended",
            "-build", "-cook", "-iterate", f"-map={map_path(map_name)}", "-stage", "-pak", "-iostore", "-archive",
            # (Unreal's build accelerator writes nothing through a link to another drive, and the
            # project's Intermediate is one: the first compile stopped at a header it had just made.)
            "-ubtargs=-NoUBA -MaxParallelActions=4",
            f"-CookOutputDir={out / 'cook'}", f"-stagingdirectory={out / 'stage'}", f"-archivedirectory={out}",
            f"-AdditionalCookerOptions={cooker}"]


def archived_app(out: Path) -> Path | None:
    """The app the archive step wrote (``<out>/Mac/Kerbside.app``, or wherever under ``out``)."""
    for candidate in [out / "Mac/Kerbside.app", *sorted(out.glob("*/Kerbside.app")), *sorted(out.glob("**/Kerbside.app"))]:
        if candidate.is_dir() and "stage" not in candidate.relative_to(out).parts:
            return candidate
    return None


def beside_intermediate(project: Path) -> list[Path]:
    """Xcode's project is written in Intermediate and names the rest as ``../Build`` and so on. Where
    Intermediate is a link to another drive, those are looked for there: a link back to each."""
    intermediate, made = project.parent / "Intermediate", []
    there = intermediate.resolve().parent
    if not intermediate.is_symlink() or there == project.parent.resolve():
        return made
    for name in ("Build", "Binaries", "Config", "Saved"):
        link, own = there / name, project.parent / name
        if own.exists() and not link.exists() and not link.is_symlink():
            link.symlink_to(own, target_is_directory=True)
            made.append(link)
    return made


def link_into_applications(app: Path, home: Path | None = None) -> Path:
    folder = (home or Path.home()) / "Applications"
    folder.mkdir(parents=True, exist_ok=True)
    link = folder / LINK_NAME
    if link.is_symlink():
        link.unlink()
    elif link.exists():
        raise FileExistsError(f"{link} exists and is not a link; leaving it")
    link.symlink_to(app, target_is_directory=True)
    return link


def main() -> int:
    sys.path.insert(0, str(HERE))
    import engine_paths
    from build_macos import developer_dir
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--project", type=Path, default=None)
    parser.add_argument("--engine", type=Path, default=None)
    parser.add_argument("--xcode", type=Path, default=None)
    parser.add_argument("--map", default=None, help="map name under /Game/KerbsideRuntime/Maps (default: the project's)")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--config", default="Development", choices=("Development", "Shipping"))
    parser.add_argument("--no-link", action="store_true", help="leave ~/Applications alone")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    project = (args.project or engine_paths.find_project()).resolve(strict=True)
    engine = args.engine or engine_paths.find_engine()
    xcode = args.xcode or engine_paths.find_xcode()
    map_name = args.map or default_map(project)
    if not map_name:
        parser.error("no --map and no GameDefaultMap in the project")
    command = uat_command(engine, project, map_name, args.out, args.cache, args.config)
    if args.dry_run:
        print(" ".join(command))
        return 0
    args.out.mkdir(parents=True, exist_ok=True)
    beside_intermediate(project)
    env = dict(os.environ, DEVELOPER_DIR=str(developer_dir(xcode)))
    code = subprocess.call(command, env=env)
    if code:
        print(f"package_app: BuildCookRun failed ({code})", file=sys.stderr)
        return code
    app = archived_app(args.out)
    if not app:
        print(f"package_app: no Kerbside.app under {args.out}", file=sys.stderr)
        return 1
    print(f"package_app: {app}")
    if not args.no_link:
        print(f"package_app: {link_into_applications(app)} -> {app}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
