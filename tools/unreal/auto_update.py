"""Keep Kerbside in Unreal up to date with main: one update pass (launchd runs it every 30 min).

    python3 tools/unreal/auto_update.py [--dry-run] [--checkout DIR] [--area marina] [--batch 12]

The web app is always the live site; Unreal's world is imported into the project, so this does
what a person did by hand after a merge:

1. Keeps a clean checkout of main of its own (default ``~/Projects/Applications/kerbside-unreal-live``,
   a ``git worktree`` of this repository, detached), fetches, and fast-forwards it to origin/main.
2. Decides by the paths that changed since what was last applied:
   * the plugin's C++ (``unreal/Plugins``, the host module, install_runtime) -> install_runtime.py
     and build_macos.py;
   * the page (renderer modules), the data and models it reads (docs/), the exporter -> a fresh
     export (export_world.py, in batches) and import as a NEW revision (import_world.py);
   * the importer alone -> the import again, from the export already made for that commit;
   * anything else -> nothing.
3. Never touches the Unreal project while the game or the editor is running (or another import or
   build is): it defers and says so. One pass at a time (a lock). It refuses to start an export or
   import with under 8 GB free on the internal disk, and a watchdog stops the export/import if
   free space falls under 1.5 GB (macOS swap grows on the internal disk) or the game is started
   (Kerbside Unreal.app asks it to: the game comes first; an export carries on where it stopped).
4. The last good revision stays the default map until a new one has fully imported. After that,
   only revisions this tool made are removed, and never the newest two (current and previous):
   maps imported by hand are left alone.

Status for the app: ``~/Library/Application Support/Kerbside Unreal/status.json``; the log
``~/Library/Logs/Kerbside Unreal/auto-update.log`` (each step's output beside it).
``--dry-run`` prints the plan and changes nothing (it does not fetch; it reads origin/main as it is).
"""
from __future__ import annotations

import argparse
import datetime as dt
import fcntl
import fnmatch
import hashlib
import json
import logging
import os
import re
import shutil
import signal
import subprocess
import sys
import time
from collections.abc import Callable
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
APP = "Kerbside Unreal"
DEFAULT_CHECKOUT = Path.home() / "Projects/Applications/kerbside-unreal-live"
#: The external drive the engine, the derived-data cache and the exports live on, when mounted.
HP_DRIVE = Path("/Volumes/HP P700 1")
GB = 1024 ** 3
MIN_FREE_TO_START = 8 * GB
MIN_FREE_WATCHDOG = int(1.5 * GB)
MIN_FREE_EXPORT_DRIVE = 4 * GB
#: Failed imports of one commit before waiting for the next (a stop for the game does not count).
MAX_ATTEMPTS = 2
REVISION_PREFIX = "main_"
MAPS = "Content/KerbsideRuntime/Maps"

# ---- what changed ------------------------------------------------------------------------------
#: C++ the project compiles: copied by install_runtime.py, built by build_macos.py.
PLUGIN_RULES = ("unreal/Plugins/*", "unreal/Kerbside/Source/*")
PLUGIN_SUFFIXES = (".h", ".cpp", ".cs", ".uplugin")
PLUGIN_TOOLS = ("tools/unreal/install_runtime.py", "tools/unreal/build_macos.py")
#: What the exported tiles are made of: the page, what it reads from docs/, the exporter.
EXPORT_RULES = ("src/smc/renderer/*", "tools/build_deploy_pages.py",
                "tools/unreal/export_tiles.mjs", "tools/unreal/export_world.py",
                "tools/unreal/merge_exports.py", "tools/unreal/geometry.mjs",
                "tools/unreal/ground_layers.mjs", "tools/unreal/world_points.mjs",
                "tools/unreal/water_outlines.mjs", "tools/unreal/package.json",
                "tools/unreal/package-lock.json")
#: docs/ files the page reads: code, data, models. (Not the write-ups, not pictures: the exporter
#: reads no picture -- every texture is a 1-pixel blank -- so a new photo changes no tile.)
DOCS_SUFFIXES = (".js", ".mjs", ".json", ".glb", ".gltf", ".bin", ".html", ".geojson", ".csv")
DOCS_EXCLUDED = ("docs/reports/*", "docs/traffic-audits/*", "docs/home-shots/*")
#: What turns tiles into a map: the importer and its setup scripts (and the catalogue it reads).
IMPORT_RULES = ("tools/unreal/import_world.py", "tools/unreal/setup_world.py",
                "tools/unreal/*_setup.py", "tools/unreal/validate_world.py",
                "tools/unreal/engine_paths.py", "src/smc/world/catalogue.py")


def classify(paths: list[str]) -> dict[str, list[str]]:
    """Each changed path under what it calls for: ``plugin``, ``export``, ``import`` (or none)."""
    out: dict[str, list[str]] = {"plugin": [], "export": [], "import": []}
    for path in paths:
        if path in PLUGIN_TOOLS or (any(fnmatch.fnmatch(path, r) for r in PLUGIN_RULES)
                                    and path.endswith(PLUGIN_SUFFIXES)):
            out["plugin"].append(path)
        elif any(fnmatch.fnmatch(path, r) for r in IMPORT_RULES):
            out["import"].append(path)
        elif any(fnmatch.fnmatch(path, r) for r in EXPORT_RULES) or (
                path.startswith("docs/") and path.endswith(DOCS_SUFFIXES)
                and not any(fnmatch.fnmatch(path, r) for r in DOCS_EXCLUDED)):
            out["export"].append(path)
    return out


def plan_steps(plugin_paths: list[str] | None, world_paths: list[str] | None, *,
               plugin_current: bool = False, export_ready: bool = False) -> list[str]:
    """The steps a pass takes, in order, from the paths changed since the plugin and the world
    were last made. None: not known (the first pass, or a base no longer in the repository) --
    the plugin is then built unless the project has exactly these sources already
    (``plugin_current``), and the world is made."""
    steps = []
    if (classify(plugin_paths)["plugin"] if plugin_paths is not None else not plugin_current):
        steps.append("build-plugin")
    world = classify(world_paths) if world_paths is not None else None
    if world is None or world["export"]:
        steps += ["export", "import"]
    elif world["import"]:
        steps += ["import"] if export_ready else ["export", "import"]
    return steps


# ---- revisions and the default map ------------------------------------------------------------
REVISION_RE = re.compile(r"[A-Za-z0-9_]{1,48}")
MAP_LINE = re.compile(r"^((?:GameDefaultMap|EditorStartupMap)=)/Game/KerbsideRuntime/Maps/"
                      r"City(?:_([A-Za-z0-9_]+))?\.City(?:_[A-Za-z0-9_]+)?[ \t]*$", re.M)


def revision_name(commit: str, taken: set[str]) -> str:
    """``main_<sha7>``; a retry of one commit ``main_<sha7>_2`` (an import never replaces a map)."""
    base = REVISION_PREFIX + commit[:7]
    name, n = base, 1
    while name in taken:
        n += 1
        name = f"{base}_{n}"
    if not REVISION_RE.fullmatch(name):
        raise ValueError(f"bad revision name {name!r}")
    return name


def revisions_on_disk(project_dir: Path) -> set[str]:
    maps = project_dir / MAPS
    names = {p.stem for p in maps.glob("City_*.umap")} if maps.is_dir() else set()
    tiles = project_dir / "Content/KerbsideRuntime/Tiles"
    names |= {p.name for p in tiles.glob("City_*")} if tiles.is_dir() else set()
    return {n[len("City_"):] for n in names}


def default_revision(config_text: str) -> str | None:
    """The revision the project opens (the last GameDefaultMap line wins, as in Unreal);
    '' for the plain City map, None when it is not a Kerbside city."""
    found = None
    for m in MAP_LINE.finditer(config_text):
        if m.group(1).startswith("GameDefaultMap"):
            found = m.group(2) or ""
    return found


def with_default_revision(config_text: str, revision: str) -> str:
    """The config with the Kerbside default/startup map lines naming ``revision``; nothing else
    touched. Used only to put back the last good map if a failed import left another."""
    name = "City" + (f"_{revision}" if revision else "")
    return MAP_LINE.sub(lambda m: f"{m.group(1)}/Game/KerbsideRuntime/Maps/{name}.{name}", config_text)


def revision_paths(project_dir: Path, revision: str) -> list[Path]:
    """Everything one imported revision is, in the project: its map, the map's HLOD layers, its
    World Partition actors and objects, its tiles."""
    content, name = project_dir / "Content", f"City_{revision}"
    candidates = [content / "KerbsideRuntime/Maps" / f"{name}.umap",
                  *sorted((content / "KerbsideRuntime/Maps").glob(f"{name}_HLODLayer_*.uasset")),
                  content / "KerbsideRuntime/Tiles" / name,
                  content / "__ExternalActors__/KerbsideRuntime/Maps" / name,
                  content / "__ExternalObjects__/KerbsideRuntime/Maps" / name]
    return [p for p in candidates if p.exists()]


def plan_cleanup(revisions: list[dict], keep: set[str]) -> list[str]:
    """Revisions to delete: made by this tool (listed in its status), not kept. ``keep`` is the
    current and the previous good revision and whatever the project opens now."""
    return [r["revision"] for r in revisions
            if r["revision"] not in keep and r["revision"].startswith(REVISION_PREFIX)]


def plan_export_cleanup(exports_root: Path, keep_commits: set[str]) -> list[Path]:
    """Export folders (named by commit) other than the current world's."""
    if not exports_root.is_dir():
        return []
    return sorted(p for p in exports_root.iterdir()
                  if p.is_dir() and not any(p.name == c[:12] for c in keep_commits))


# ---- this Mac -------------------------------------------------------------------------------
UNREAL_RE = re.compile(r"(?:^|/)(UnrealEditor(?:-Cmd)?)(?=\s|$)")


def classify_processes(lines: list[str]) -> dict[str, list[str]]:
    """``ps -axo pid=,command=`` lines -> the game or editor (``interactive``), a headless
    editor (``commandlet``: an import), a build (``build``)."""
    out: dict[str, list[str]] = {"interactive": [], "commandlet": [], "build": []}
    for line in lines:
        m = UNREAL_RE.search(line)
        if m:
            out["commandlet" if m.group(1).endswith("-Cmd") else "interactive"].append(line.strip())
        elif "UnrealBuildTool" in line or "/BatchFiles/Mac/Build.sh" in line:
            out["build"].append(line.strip())
    return out


def unreal_processes() -> dict[str, list[str]]:
    ps = subprocess.run(["/bin/ps", "-axo", "pid=,command="], capture_output=True, text=True)
    return classify_processes(ps.stdout.splitlines())


def free_bytes(path: Path) -> int:
    path = Path(path)
    while not path.exists() and path != path.parent:
        path = path.parent
    return shutil.disk_usage(path).free


def disk_refusal(free: int, minimum: int, where: str) -> str | None:
    if free >= minimum:
        return None
    return f"only {free / GB:.1f} GB free on {where} (needs {minimum / GB:.0f} GB)"


def in_window(hour: int, spec: str | None) -> bool:
    """``"1-7"``: from 01:00 to before 07:00; ``"22-6"`` wraps past midnight; None: always."""
    if not spec:
        return True
    start, end = (int(v) for v in spec.split("-"))
    return start <= hour < end if start < end else (hour >= start or hour < end)


def paths_for(home: Path | None = None) -> dict[str, Path]:
    """Where the status, lock, stop request and logs are (computed; nothing is made here)."""
    home = Path.home() if home is None else home
    support, logs = home / "Library/Application Support" / APP, home / "Library/Logs" / APP
    return {"support": support, "status": support / "status.json", "lock": support / "update.lock",
            "stop": support / "stop-request", "logs": logs, "log": logs / "auto-update.log"}


def exports_root(checkout: Path, drive: Path = HP_DRIVE) -> Path:
    """The exports go on the external drive when it is mounted (2 GB+ each)."""
    if drive.is_mount():
        return drive / "Kerbside/unreal-auto"
    return checkout / "build/unreal-auto"


class Busy(RuntimeError):
    pass


class PassLock:
    """One pass at a time: an flock the system lets go of if the pass dies."""

    def __init__(self, path: Path):
        self.path, self.handle = path, None

    def __enter__(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.handle = open(self.path, "a+")
        try:
            fcntl.flock(self.handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.handle.close()
            raise Busy("another update pass is running") from None
        self.handle.seek(0)
        self.handle.truncate()
        self.handle.write(f"{os.getpid()}\n")
        self.handle.flush()
        return self

    def __exit__(self, *exc):
        fcntl.flock(self.handle, fcntl.LOCK_UN)
        self.handle.close()


# ---- status --------------------------------------------------------------------------------
def now() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def load_status(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {"schema": 1, "revisions": []}


def save_status(path: Path, status: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(status, indent=1) + "\n")
    os.replace(tmp, path)


# ---- running a step --------------------------------------------------------------------------
def stop_group(proc: subprocess.Popen, grace: float = 30) -> None:
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(proc.pid, sig)
        except ProcessLookupError:
            return
        try:
            proc.wait(timeout=grace)
            return
        except subprocess.TimeoutExpired:
            continue


def run_watched(command: list[str], *, cwd: Path, env: dict, log_path: Path,
                free: Callable[[], int], min_free: int = MIN_FREE_WATCHDOG,
                stop_wanted: Callable[[], bool] = lambda: False, poll: float = 5,
                grace: float = 30) -> tuple[int, str | None]:
    """Run a step in its own process group, output to ``log_path``. Stops the whole group (the
    import's headless editors with it) when free space drops under ``min_free`` or a stop is
    wanted (the game). Returns (exit code, why it was stopped or None)."""
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "a") as log:
        log.write(f"\n=== {now()} $ {' '.join(command)}\n")
        log.flush()
        proc = subprocess.Popen(command, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT,
                                start_new_session=True)
        while True:
            try:
                return proc.wait(timeout=poll), None
            except subprocess.TimeoutExpired:
                pass
            reason = None
            if free() < min_free:
                reason = f"stopped: under {min_free / GB:.1f} GB free on the internal disk"
            elif stop_wanted():
                reason = "paused: the game was started"
            if reason:
                log.write(f"=== {now()} {reason}\n")
                log.flush()
                stop_group(proc, grace)
                return proc.returncode if proc.returncode is not None else -9, reason


# ---- git ---------------------------------------------------------------------------------------
def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True,
                          text=True).stdout.strip()


def main_repo(path: Path) -> Path:
    """The repository's main working tree, from any of its worktrees."""
    common = git(path, "rev-parse", "--path-format=absolute", "--git-common-dir")
    return Path(common).parent


def ensure_checkout(repo: Path, checkout: Path) -> None:
    """A worktree of ``repo`` at origin/main, detached, made once."""
    if (checkout / ".git").exists():
        return
    git(repo, "fetch", "--quiet", "origin", "main")
    checkout.parent.mkdir(parents=True, exist_ok=True)
    git(repo, "worktree", "add", "--detach", str(checkout), "origin/main")


def fast_forward(checkout: Path, target: str) -> str:
    """Move the clean checkout to ``target``; refuses local edits and a non-fast-forward."""
    if git(checkout, "status", "--porcelain", "--untracked-files=no"):
        raise RuntimeError(f"{checkout} has local edits; it is the updater's own checkout of main")
    head = git(checkout, "rev-parse", "HEAD")
    if head == target:
        return head
    ancestor = subprocess.run(["git", "-C", str(checkout), "merge-base", "--is-ancestor", head,
                               target]).returncode == 0
    if not ancestor:
        raise RuntimeError(f"origin/main ({target[:7]}) is not ahead of the checkout ({head[:7]})")
    git(checkout, "checkout", "--quiet", "--detach", target)
    return target


def changed_paths(checkout: Path, base: str | None, target: str) -> list[str] | None:
    if not base:
        return None
    try:
        return git(checkout, "diff", "--name-only", base, target).splitlines()
    except subprocess.CalledProcessError:
        return None


def plugin_current(project: Path | None, checkout: Path) -> bool:
    """Whether the project already has exactly the checkout's plugin sources (install_runtime's
    record of what it copied): then the first pass need not build it."""
    if not project:
        return False
    try:
        installed = json.loads((project.parent / "Saved/KerbsideInstall/manifest.json").read_text())
    except (OSError, ValueError):
        return False
    plugin = checkout / "unreal/Plugins/KerbsideWorld"
    for source in plugin.rglob("*"):
        if source.is_file() and source.suffix in PLUGIN_SUFFIXES:
            rel = str(Path("Plugins/KerbsideWorld") / source.relative_to(plugin))
            if installed.get("files", {}).get(rel) != hashlib.sha256(source.read_bytes()).hexdigest():
                return False
    return True


# ---- the pass ----------------------------------------------------------------------------------
def unreal_paths(engine_arg: Path | None, xcode_arg: Path | None, project_arg: Path | None):
    sys.path.insert(0, str(HERE))
    import engine_paths

    return (engine_arg or engine_paths.find_engine(), xcode_arg or engine_paths.find_xcode(),
            project_arg or engine_paths.find_project())


class Pass:
    def __init__(self, args, log: logging.Logger, paths: dict[str, Path]):
        self.args, self.log, self.paths = args, log, paths
        self.status = load_status(paths["status"])

    def save(self, **changes) -> None:
        self.status.update(changes)
        if not self.args.dry_run:
            save_status(self.paths["status"], self.status)

    def say(self, text: str) -> None:
        self.log.info(text)

    def defer(self, reason: str) -> int:
        self.say(f"deferred: {reason}")
        self.save(deferred=reason, step=None)
        return 0

    def fail(self, step: str, message: str) -> int:
        self.log.error(f"{step} failed: {message}")
        self.save(step=None, last_error={"step": step, "message": message, "at": now()})
        return 1

    def env(self, engine: Path, xcode: Path, project: Path) -> dict:
        return dict(os.environ, KERBSIDE_ENGINE=str(engine), KERBSIDE_XCODE=str(xcode),
                    KERBSIDE_PROJECT=str(project), PYTHONUNBUFFERED="1")

    def watched(self, step: str, command: list[str], cwd: Path, env: dict, tag: str):
        self.save(step=step, step_started=now(), deferred=None)
        self.say(f"{step}: {' '.join(command)}")
        stop = self.paths["stop"]
        code, reason = run_watched(
            command, cwd=cwd, env=env, log_path=self.paths["logs"] / f"{step}-{tag}.log",
            free=lambda: free_bytes(Path.home()),
            stop_wanted=lambda: stop.exists() or bool(unreal_processes()["interactive"]))
        return code, reason

    def run(self) -> int:
        a = self.args
        checkout, repo = a.checkout.expanduser(), main_repo(a.repo.expanduser())
        self.save(last_check=now())
        if not (checkout / ".git").exists():
            if a.dry_run:
                self.say(f"checkout: would make {checkout} (git worktree of {repo}, origin/main)")
                checkout_for_diff = repo
            else:
                ensure_checkout(repo, checkout)
                checkout_for_diff = checkout
        else:
            checkout_for_diff = checkout
        if not a.dry_run:
            git(checkout, "fetch", "--quiet", "origin", "main")
        target = git(checkout_for_diff, "rev-parse", "origin/main")
        self.say(f"main: {target[:9]}" + (" (origin/main as it is: no fetch in a dry run)"
                                         if a.dry_run else ""))
        if not a.dry_run:
            fast_forward(checkout, target)
        self.save(target_commit=target)

        engine, xcode, project = unreal_paths(a.engine, a.xcode, a.project)
        if a.adopt_current and project:
            current = self.current_default(project)
            self.say(f"adopting the project's map City_{current} as main {target[:9]}")
            self.save(current_revision=current, current_commit=target, world_commit=target)
            if not a.dry_run and plugin_current(project, checkout):
                self.save(plugin_commit=target)
        plugin_base, world_base = self.status.get("plugin_commit"), self.status.get("world_commit")
        plugin_paths = changed_paths(checkout_for_diff, plugin_base, target)
        world_paths = changed_paths(checkout_for_diff, world_base, target)
        export_dir = exports_root(checkout) / target[:12]
        made = Path(self.status.get("current_export") or "/nonexistent")
        if (world_paths is not None and not classify(world_paths)["export"]
                and (made / "export_world.json").is_file()):
            # Nothing the tiles are made of changed since the last world: its export will do.
            export_dir = made
        export_ready = (export_dir / "export_world.json").is_file()
        steps = plan_steps(plugin_paths, world_paths, export_ready=export_ready,
                           plugin_current=plugin_current(project, checkout_for_diff))
        failed = [r for r in self.status.get("revisions", [])
                  if r.get("commit") == target and r.get("state") == "failed"]
        held = "import" in steps and len(failed) >= MAX_ATTEMPTS
        if held:
            self.say(f"main {target[:9]} failed to import {len(failed)} times: "
                     "waiting for the next commit")
            steps = [s for s in steps if s not in ("export", "import")]
        for kind, paths in (("plugin", plugin_paths), ("world", world_paths)):
            if paths is None:
                self.say(f"{kind}: not made by this updater yet (or its commit is gone)")
                continue
            for why, found in classify(paths).items():
                if found and (kind == "plugin") == (why == "plugin"):
                    shown = ", ".join(found[:4]) + (" ..." if len(found) > 4 else "")
                    self.say(f"changed ({why}): {len(found)} files: {shown}")
        self.say("plan: " + (", ".join(steps) if steps else "nothing to do (up to date)"))
        if a.dry_run:
            return self.dry_run_report(steps, target, engine, xcode, project, export_dir, export_ready)
        # What needs nothing is up to date with this commit now.
        if "build-plugin" not in steps:
            self.save(plugin_commit=target)
        if "import" not in steps and world_base and not held:
            self.save(world_commit=target)
        if not steps:
            self.save(deferred=None, step=None)
            return 0
        busy = unreal_processes()
        if busy["interactive"]:
            return self.defer("Unreal is open (the game or the editor): updating after it closes")
        if busy["commandlet"] or busy["build"]:
            return self.defer("another Unreal import or build is running")
        if not (engine and xcode and project):
            missing = [n for n, v in (("engine", engine), ("xcode", xcode), ("project", project)) if not v]
            return self.defer("not found: " + ", ".join(missing) + " (is the external drive connected?)")
        env = self.env(engine, xcode, project)
        py = sys.executable
        if "build-plugin" in steps:
            for step, command in (
                    ("install-runtime", [py, "tools/unreal/install_runtime.py", str(project)]),
                    ("build-plugin", [py, "tools/unreal/build_macos.py", "--project", str(project),
                                      "--engine", str(engine), "--xcode", str(xcode)])):
                code, reason = self.watched(step, command, checkout, env, target[:9])
                if reason:
                    return self.defer(reason)
                if code:
                    return self.fail(step, f"exit {code} (log: {self.paths['logs'] / f'{step}-{target[:9]}.log'})")
            self.save(plugin_commit=target, step=None)
            self.say(f"plugin built for {target[:9]}")
        if "import" not in steps:
            return 0
        if not in_window(dt.datetime.now().hour, a.world_hours):
            return self.defer(f"the world is rebuilt only between {a.world_hours} h")
        refusal = disk_refusal(free_bytes(Path.home()), MIN_FREE_TO_START, "the internal disk")
        if refusal:
            return self.defer(refusal)
        if "export" in steps and export_ready:
            self.say(f"export: {export_dir} is made already (an earlier pass)")
        elif "export" in steps:
            refusal = disk_refusal(free_bytes(export_dir), MIN_FREE_EXPORT_DRIVE, str(export_dir.parent))
            if refusal:
                return self.defer(refusal)
            command = [py, "tools/unreal/export_world.py", "--out", str(export_dir),
                       "--batch", str(a.batch), "--area", a.area]
            code, reason = self.watched("export", command, checkout, env, target[:9])
            if reason:
                return self.defer(reason + " (the export carries on from its last batch)")
            if code or not (export_dir / "export_world.json").is_file():
                return self.fail("export", f"exit {code} (log: {self.paths['logs'] / f'export-{target[:9]}.log'})")
        return self.import_world(target, export_dir, checkout, project, env)

    def import_world(self, target: str, export_dir: Path, checkout: Path, project: Path, env: dict) -> int:
        importer = checkout / "tools/unreal/import_world.py"
        if not importer.is_file():
            return self.fail("import", "tools/unreal/import_world.py is not on main yet")
        project_dir = project.parent
        config = project_dir / "Config/DefaultEngine.ini"
        good = default_revision(config.read_text()) if config.is_file() else None
        revisions = self.status.setdefault("revisions", [])
        # A failed or stopped attempt's half-made map goes before the next is tried (it was never
        # opened). A failure stays listed: it counts towards MAX_ATTEMPTS for its commit.
        for entry in [r for r in revisions if r.get("state") in ("failed", "importing", "stopped")]:
            if entry["revision"] != good:
                self.delete_revision(project_dir, entry["revision"])
                if entry["state"] != "failed":
                    revisions.remove(entry)
        taken = revisions_on_disk(project_dir) | {r["revision"] for r in revisions}
        revision = revision_name(target, taken)
        entry = {"revision": revision, "commit": target, "state": "importing", "at": now(),
                 "export": str(export_dir)}
        revisions.append(entry)
        self.save(revisions=revisions)
        command = [sys.executable, str(importer), "--manifest", str(export_dir / "manifest.json"),
                   "--revision", revision, "--batch", str(self.args.import_batch)]
        code, reason = self.watched("import", command, checkout, env, revision)
        now_default = default_revision(config.read_text()) if config.is_file() else None
        made = (project_dir / MAPS / f"City_{revision}.umap").is_file()
        if reason or code or now_default != revision or not made:
            # The last good map stays the one the project opens.
            if now_default != good and good is not None and config.is_file():
                config.write_text(with_default_revision(config.read_text(), good))
                self.say(f"default map put back to City_{good}")
            if reason:
                # (Left as it is while the game runs: removed before the next attempt.)
                entry["state"] = "stopped"
                self.save(revisions=revisions)
                return self.defer(reason)
            entry["state"] = "failed"
            self.save(revisions=revisions)
            why = f"exit {code}" if code else ("the map was not made" if not made
                                               else "the importer did not make it the default map")
            return self.fail("import", f"City_{revision}: {why} "
                                       f"(log: {self.paths['logs'] / f'import-{revision}.log'})")
        entry.update(state="good", at=now())
        try:
            report = json.loads((project_dir / "Saved/KerbsideValidation/import.json").read_text())
            entry["meshes"] = report.get("meshes")
        except (OSError, ValueError):
            pass
        previous = self.status.get("current_revision")
        self.save(revisions=revisions, previous_revision=previous, current_revision=revision,
                  current_commit=target, world_commit=target, current_export=str(export_dir),
                  last_success=now(), last_error=None,
                  step=None, deferred=None)
        self.say(f"City_{revision} is the default map (main {target[:9]})"
                 + (f"; previous City_{previous}" if previous is not None else ""))
        self.cleanup(project_dir, {revision, previous or "", good or ""}, export_dir)
        return 0

    def delete_revision(self, project_dir: Path, revision: str) -> None:
        for path in revision_paths(project_dir, revision):
            self.say(f"removing {path}")
            shutil.rmtree(path) if path.is_dir() else path.unlink()

    def cleanup(self, project_dir: Path, keep: set[str], export_dir: Path) -> None:
        revisions = self.status["revisions"]
        for name in plan_cleanup(revisions, keep):
            self.delete_revision(project_dir, name)
        self.status["revisions"] = [r for r in revisions if r["revision"] in keep]
        for folder in plan_export_cleanup(export_dir.parent, {export_dir.name}):
            self.say(f"removing export {folder}")
            shutil.rmtree(folder, ignore_errors=True)
        self.save()

    def dry_run_report(self, steps, target, engine, xcode, project, export_dir, export_ready) -> int:
        busy = unreal_processes()
        free = free_bytes(Path.home())
        lines = [f"engine : {engine or 'NOT FOUND'}", f"xcode  : {xcode or 'NOT FOUND'}",
                 f"project: {project or 'NOT FOUND'}",
                 "unreal : " + ("open (would defer)" if busy["interactive"] else
                                 "import/build running (would defer)" if busy["commandlet"] or busy["build"]
                                 else "not running"),
                 f"disk   : {free / GB:.1f} GB free on the internal disk"
                 + (f" -- {r}, would defer" if (r := disk_refusal(free, MIN_FREE_TO_START, 'it'))
                    and "import" in steps else "")]
        if "export" in steps:
            lines.append(f"export : {export_dir} (--area {self.args.area}, --batch {self.args.batch})")
        elif "import" in steps and export_ready:
            lines.append(f"export : {export_dir} (made already; reused)")
        if "import" in steps:
            taken = set()
            if project:
                taken = revisions_on_disk(project.parent)
            taken |= {r["revision"] for r in self.status.get("revisions", [])}
            lines.append(f"import : City_{revision_name(target, taken)} (--batch {self.args.import_batch});"
                         f" default map stays City_{self.current_default(project)} until it succeeds")
        lines.append(f"status : {self.paths['status']}")
        lines.append(f"log    : {self.paths['log']}")
        for line in lines:
            self.say(line)
        return 0

    @staticmethod
    def current_default(project: Path | None) -> str | None:
        config = project.parent / "Config/DefaultEngine.ini" if project else None
        return default_revision(config.read_text()) if config and config.is_file() else None


def lock_held(path: Path) -> bool:
    """Whether a pass holds the lock now (without taking it for long)."""
    if not path.exists():
        return False
    try:
        with PassLock(path):
            return False
    except Busy:
        return True


def summary(status: dict, running: bool) -> str:
    """One line for the app's notification."""
    current = status.get("current_revision")
    line = (f"World City_{current}" if current else "The world you imported") + (
        f" (main {status['current_commit'][:7]})" if status.get("current_commit") else "")
    target = (status.get("target_commit") or "")[:7]
    if running and status.get("step"):
        line += f". Updating to {target}: {status['step']} since {status.get('step_started', '?')[11:16]}"
    elif status.get("deferred"):
        line += f". Update waiting: {status['deferred']}"
    elif status.get("last_error"):
        line += f". Last update failed at {status['last_error'].get('step')}"
    elif target and status.get("world_commit") == status.get("plugin_commit") == status["target_commit"]:
        line += ". Up to date with main"
    return line + "."


def yield_to_game(paths: dict[str, Path], wait: float = 120, poll: float = 2) -> bool:
    """Ask a running pass to stop its export/import/build for the game, and wait for it to let
    go of the project. True when no pass holds it any more."""
    if not lock_held(paths["lock"]):
        return True
    paths["stop"].parent.mkdir(parents=True, exist_ok=True)
    paths["stop"].touch()
    deadline = time.monotonic() + wait
    while time.monotonic() < deadline:
        if not lock_held(paths["lock"]):
            return True
        time.sleep(poll)
    return False


def logger(path: Path | None) -> logging.Logger:
    log = logging.getLogger("kerbside-unreal-update")
    log.setLevel(logging.INFO)
    log.handlers.clear()
    stream = logging.StreamHandler(sys.stdout)
    stream.setFormatter(logging.Formatter("%(message)s"))
    log.addHandler(stream)
    if path:
        path.parent.mkdir(parents=True, exist_ok=True)
        handler = logging.FileHandler(path)
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
        log.addHandler(handler)
    return log


def parse(argv: list[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--dry-run", action="store_true", help="print the plan; change nothing")
    ap.add_argument("--checkout", type=Path, default=DEFAULT_CHECKOUT)
    ap.add_argument("--repo", type=Path, default=ROOT, help="the repository the checkout is a worktree of")
    ap.add_argument("--engine", type=Path)
    ap.add_argument("--xcode", type=Path)
    ap.add_argument("--project", type=Path)
    ap.add_argument("--area", default="marina", help="export_world.py --area")
    ap.add_argument("--batch", type=int, default=12, help="tiles per export run")
    ap.add_argument("--import-batch", type=int, default=3, help="tiles per headless import (6 filled a 16 GB Mac's swap)")
    ap.add_argument("--world-hours", help='rebuild the world only in these hours, e.g. "1-7"')
    ap.add_argument("--adopt-current", action="store_true",
                    help="take the project's current map as main's (no rebuild now)")
    ap.add_argument("--checkout-only", action="store_true", help="make the checkout and stop")
    ap.add_argument("--status", action="store_true", help="print one line of status (exit 2: updating)")
    ap.add_argument("--yield-to-game", action="store_true",
                    help="ask a running pass to stop for the game; wait up to 2 min")
    return ap.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse(argv)
    paths = paths_for()
    if args.status:
        running = lock_held(paths["lock"])
        print(summary(load_status(paths["status"]), running))
        return 2 if running else 0
    if args.yield_to_game:
        return 0 if yield_to_game(paths) else 1
    if args.checkout_only:
        ensure_checkout(main_repo(args.repo.expanduser()), args.checkout.expanduser())
        print(args.checkout.expanduser())
        return 0
    log = logger(None if args.dry_run else paths["log"])
    try:
        if args.dry_run:
            return Pass(args, log, paths).run()
        with PassLock(paths["lock"]):
            paths["stop"].unlink(missing_ok=True)
            update = Pass(args, log, paths)
            try:
                return update.run()
            except Exception as error:
                log.exception("update pass failed")
                return update.fail(update.status.get("step") or "update", str(error))
    except Busy as busy:
        log.info(str(busy))
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
