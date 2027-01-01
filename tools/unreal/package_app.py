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
#: A whole city's cook in 16 GB (docs/196-download-build.md). Left to itself it loads 256 packages at a time and lets go of them once
#: in a while: 24 GB, and its swap filled the disk. One at a time (KerbsideCalmCook.cpp), cleared up whenever it holds 8 GB.
COOK_LIGHTLY = (
    # (-ansimalloc: Unreal's own memory manager kept all it had ever held, 13 GB after one moment with 19,753 packages.)
    "-KerbsideCalmCook", "-ansimalloc", "-NoAsyncLoadingThread",
    "-ini:Editor:[CookSettings]:MemoryMinFreePhysical=0,[CookSettings]:MemoryMinFreeVirtual=0,"
    "[CookSettings]:MemoryMaxUsedPhysical=8000,[CookSettings]:SoftGCTimeFractionBudget=0.2,"
    "[CookSettings]:SoftGCMinimumPeriodSeconds=8",
    "-ini:Engine:[DevOptions.Shaders]:NumUnusedShaderCompilingThreads=7",
    # (Every model made ready where it is read. A square that waits for its models is put at the back and the next begun: with
    # 22,938 models on the way at once the packer went from 10 to 14 GB, 30 December 2026.)
    "-dpcvars=Editor.AsyncStaticMeshCompilation=0,Editor.AsyncTextureCompilation=0,Editor.AsyncSkinnedAssetCompilation=0,Editor.AsyncSoundWaveCompilation=0",
)
#: What the game loads by its name alone (KerbsideLiveCity, KerbsideWalker, the weather): the cooker cannot find it by itself.
BY_NAME = (
    *(f"/Game/KerbsideRuntime/{name}" for name in (
        "People", "Sounds", "Court", "Goods", "Bags", "Garments", "Crime", "Work", "Hoops", "Live", "Moves", "Weather", "Foliage", "Home", "Kitchen")),
    "/Game/Characters/Mannequins", "/Game/KerbsideRuntime/Player")
#: Of the engine's own, and in no picture of the game: reading faces from a camera (600 MB), and cleaning the path tracer's pictures.
NEVER = ("/MetaHuman", "/MetaHumanCoreTech", "/NNEDenoiser")   # (their .uplugin names, not their folders)
#: The rules' helper (tools/unreal/bundle_helper.mjs), under the project's Content: staged as loose files, for it is a program.
HELPER = "KerbsideHelper"
FREE = "/Game/Build/Mac/Resources/Unrestricted.entitlements"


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


def with_keys(text: str, section: str, lines: list[str]) -> str:
    """An ini's text with these lines in that section: ``Key=`` in the place of its own, ``+Key=`` added once."""
    head = f"[{section}]"
    rows = text.splitlines()
    if head not in rows:
        rows += ["", head]
    start = rows.index(head) + 1
    end = next((i for i in range(start, len(rows)) if rows[i].startswith("[")), len(rows))
    own = [r for r in rows[start:end] if r.strip()]
    for line in lines:
        if line.startswith("+"):
            if line not in own:
                own.append(line)
            continue
        key = line.split("=", 1)[0] + "="
        own = [r for r in own if not r.startswith(key)] + [line]
    return "\n".join([*rows[:start], *own, "", *rows[end:]]).rstrip("\n") + "\n"


def ready_project(project: Path, engine: Path, map_name: str) -> list[Path]:
    """The project's settings for an app of its own; none of them changes how ``-game`` plays. A Shipping app is shut off from the
    network by the engine's default (Sandbox.NoNet), and with it from the rules' helper; RepoPath names this Mac's folders."""
    config, resources = project.parent / "Config", project.parent / "Build/Mac/Resources"
    game = [f'+DirectoriesToAlwaysCook=(Path="{path}")' for path in BY_NAME]
    game += [f'+DirectoriesToNeverCook=(Path="{path}")' for path in NEVER]
    game += [f'+DirectoriesToAlwaysStageAsNonUFS=(Path="{HELPER}")', "+IniKeyDenylist=RepoPath", "+IniKeyDenylist=NodePath"]
    changes = {
        config / "DefaultGame.ini": [("/Script/UnrealEd.ProjectPackagingSettings", game)],
        config / "DefaultEngine.ini": [
            ("/Script/EngineSettings.GameMapsSettings", [f"GameDefaultMap={map_path(map_name)}.{map_name}"]),
            ("/Script/MacTargetPlatform.XcodeProjectSettings", [
                f'PremadeMacEntitlements=(FilePath="{FREE}")', f'ShippingSpecificMacEntitlements=(FilePath="{FREE}")',
                "bMacSignToRunLocally=True", "CodeSigningPrefix=com.kerbside"])],
    }
    done = []
    resources.mkdir(parents=True, exist_ok=True)
    plain = resources / "Unrestricted.entitlements"
    if not plain.exists():
        plain.write_bytes((engine / "Engine/Build/Mac/Resources/Unrestricted.entitlements").read_bytes())
        done.append(plain)
    for path, sections in changes.items():
        before = text = path.read_text() if path.is_file() else ""
        for section, lines in sections:
            text = with_keys(text, section, lines)
        if text != before:
            path.write_text(text)
            done.append(path)
    return done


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


def cook_command(engine: Path, project: Path, map_name: str, cache: Path) -> list[str]:
    """Only the packing of the city, into the project's Saved/Cooked, by the editor itself. Its store of built models is plain files in
    ``cache``: Zen's service is one for all the Unreals of a Mac, and this may be a Mac where another one is somebody's own."""
    return [str(engine / "Engine/Binaries/Mac/UnrealEditor-Cmd"), str(project), "-run=Cook", "-targetplatform=Mac",
            f"-map={map_path(map_name)}", "-unattended", "-nop4", "-notraceserver", "-stdout", "-utf8output", "-skipzenstore",
            "-ddc=InstalledNoZenLocalFallback", f"-LocalDataCachePath={cache}", *COOK_LIGHTLY]


def app_command(engine: Path, project: Path, out: Path, config: str = "Shipping", built: bool = False) -> list[str]:
    """The app put together from a city that is packed already (the project's own Saved/Cooked): built, staged, compressed. It is
    not archived: that is one more copy of everything, and the drive has no room for it. Apple's own chips only, as the helper."""
    if config not in ("Development", "Shipping"):
        raise ValueError("config is Development or Shipping")
    return [str(engine / "Engine/Build/BatchFiles/RunUAT.sh"), "BuildCookRun", f"-project={project}", "-noP4", "-platform=Mac",
            f"-clientconfig={config}", "-utf8output", "-unattended", *([] if built else ["-build"]), "-skipcook", "-stage", "-pak", "-iostore", "-compressed",
            "-nodebuginfo", "-clientarchitecture=arm64", "-ubtargs=-NoUBA -MaxParallelActions=3", f"-stagingdirectory={out / 'stage'}"]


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
    parser.add_argument("--cooked", action="store_true", help="the city is packed already: only build and put the app together")
    parser.add_argument("--built", action="store_true", help="with --cooked: the program is compiled already (on another Mac): only put the app together")
    parser.add_argument("--cook-only", action="store_true", help="only pack the city, its store of built models as plain files in --cache")
    parser.add_argument("--no-link", action="store_true", help="leave ~/Applications alone")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    project = (args.project or engine_paths.find_project()).resolve(strict=True)
    engine = args.engine or engine_paths.find_engine()
    xcode = args.xcode or engine_paths.find_xcode()
    map_name = args.map or default_map(project)
    if not map_name:
        parser.error("no --map and no GameDefaultMap in the project")
    if args.built and not args.cooked:
        parser.error("--built goes with --cooked")
    if args.cook_only:
        command = cook_command(engine, project, map_name, args.cache)
    elif args.cooked:
        command = app_command(engine, project, args.out, args.config, args.built)
    else:
        command = uat_command(engine, project, map_name, args.out, args.cache, args.config)
    if args.dry_run:
        print(" ".join(command))
        return 0
    args.out.mkdir(parents=True, exist_ok=True)
    beside_intermediate(project)
    for path in ready_project(project, engine, map_name):
        print(f"package_app: settings in {path.name}")
    env = dict(os.environ, DEVELOPER_DIR=str(developer_dir(xcode)))
    code = subprocess.call(command, env=env)
    if code:
        print(f"package_app: {'the packing' if args.cook_only else 'BuildCookRun'} failed ({code})", file=sys.stderr)
        return code
    if args.cook_only:
        return 0
    app = next(iter(sorted((args.out / "stage").glob("*/*.app"))), None) if args.cooked else archived_app(args.out)
    if not app:
        print(f"package_app: no Kerbside.app under {args.out}", file=sys.stderr)
        return 1
    print(f"package_app: {app}")
    if not args.no_link:
        print(f"package_app: {link_into_applications(app)} -> {app}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
