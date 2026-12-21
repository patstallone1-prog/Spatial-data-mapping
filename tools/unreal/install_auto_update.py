"""Install the Unreal auto-update: a launchd agent that runs auto_update.py, and Kerbside Unreal.app.

    python3 tools/unreal/install_auto_update.py --dry-run          # print the plist and the app
    python3 tools/unreal/install_auto_update.py                    # write them
    python3 tools/unreal/install_auto_update.py --print-commands   # the launchctl lines to run

Writes:

* ``~/Library/LaunchAgents/com.kerbside.unreal-auto-update.plist``: auto_update.py (from the
  updater's own checkout of main) at login and every 30 minutes, as a background process (low CPU
  and disk priority, nice 10). launchd starts no second copy while one runs; the pass's own lock
  and its checks (the game open, the disk) do the rest.
* ``~/Applications/Kerbside Unreal.app``: a small app (a shell script) that says what world you
  have and whether an update is under way -- an update in progress is paused so the game comes
  first, and the last good world is what opens -- then starts the game with launch_macos.py (the
  engine and Xcode found on this Mac, the derived-data cache on the external drive when it is
  there).

Nothing is loaded: ``--print-commands`` prints the ``launchctl`` lines to run once (and to undo).
The updater's checkout (``~/Projects/Applications/kerbside-unreal-live``) is made first if missing,
so the agent always runs the newest main's own updater.
"""
from __future__ import annotations

import argparse
import plistlib
import shlex
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import auto_update  # noqa: E402

LABEL = "com.kerbside.unreal-auto-update"
APP_NAME = "Kerbside Unreal"
APP_EXECUTABLE = "kerbside-unreal"
APP_ID = "com.kerbside.unreal-launcher"
INTERVAL_S = 30 * 60
DDC = auto_update.HP_DRIVE / "Kerbside/unreal-ddc"


def default_python() -> str:
    """A Python path that survives upgrades (Homebrew's python3 link, not its versioned binary)."""
    for candidate in (shutil.which("python3"), "/opt/homebrew/bin/python3", "/usr/bin/python3"):
        if candidate and Path(candidate).is_file():
            return candidate
    return sys.executable


def search_path() -> str:
    """launchd's PATH is /usr/bin:/bin:/usr/sbin:/sbin: add where node and git are."""
    dirs = []
    for tool in ("node", "npm", "git"):
        found = shutil.which(tool)
        if found and str(Path(found).parent) not in dirs:
            dirs.append(str(Path(found).parent))
    for d in ("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"):
        if d not in dirs:
            dirs.append(d)
    return ":".join(dirs)


def agent_plist(python: str, checkout: Path, logs: Path, *, interval: int = INTERVAL_S,
                background: bool = True, extra: list[str] | None = None, path: str | None = None) -> bytes:
    """The LaunchAgent: auto_update.py from the checkout, at load and every ``interval`` s."""
    agent = {
        "Label": LABEL,
        "ProgramArguments": [python, str(checkout / "tools/unreal/auto_update.py"),
                             "--checkout", str(checkout), *(extra or [])],
        "WorkingDirectory": str(checkout),
        "RunAtLoad": True,
        "StartInterval": interval,
        "ProcessType": "Background" if background else "Standard",
        "Nice": 10,
        "LowPriorityIO": background,
        "EnvironmentVariables": {"PATH": path or search_path(), "PYTHONUNBUFFERED": "1"},
        "StandardOutPath": str(logs / "launchd.log"),
        "StandardErrorPath": str(logs / "launchd.log"),
    }
    return plistlib.dumps(agent, sort_keys=False)


def app_info_plist() -> bytes:
    return plistlib.dumps({
        "CFBundleName": APP_NAME, "CFBundleDisplayName": APP_NAME, "CFBundleIdentifier": APP_ID,
        "CFBundleExecutable": APP_EXECUTABLE, "CFBundlePackageType": "APPL",
        "CFBundleShortVersionString": "1.0", "CFBundleVersion": "1",
        "LSMinimumSystemVersion": "12.0",
        # (No Dock icon: the script says what it is doing in a notification, starts the game
        # and is gone.)
        "LSUIElement": True,
    }, sort_keys=False)


def app_script(python: str, checkout: Path, logs: Path, *, engine: Path, xcode: Path,
               project: Path, ddc: Path = DDC) -> str:
    """Contents/MacOS/kerbside-unreal: status, pause an update, launch the last good world."""
    q = shlex.quote
    return f"""#!/bin/bash
# {APP_NAME}: plays Kerbside in Unreal. The world is kept up to date with main in the background
# by the launchd agent {LABEL} (tools/unreal/auto_update.py); this only starts the game.
# Written by tools/unreal/install_auto_update.py: run that again rather than editing this.
PY={q(python)}
CHECKOUT={q(str(checkout))}
ENGINE={q(str(engine))}
XCODE={q(str(xcode))}
PROJECT={q(str(project))}
LOGS={q(str(logs))}
DDC={q(str(ddc))}
UPDATER="$CHECKOUT/tools/unreal/auto_update.py"

notify() {{
  /usr/bin/osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "{APP_NAME}"' \\
    -e 'end run' "$1" >/dev/null 2>&1
}}

if [ ! -d "$ENGINE" ]; then
  notify "Unreal is not found at $ENGINE: is the external drive connected?"
  exit 1
fi
STATUS="$("$PY" "$UPDATER" --status 2>/dev/null)"
if [ $? -eq 2 ]; then
  # An update is under way: it stops (an export carries on later from its last batch) and the
  # last good world opens; the new one comes in after you quit.
  notify "$STATUS Pausing it: opening the last good world."
  "$PY" "$UPDATER" --yield-to-game >/dev/null 2>&1
else
  notify "${{STATUS:-Opening Kerbside.}}"
fi

# The derived-data cache on the external drive when it is there, else the project's own.
CACHE="$DDC"
[ -d "$CACHE" ] || CACHE="$(dirname "$PROJECT")/DerivedDataCache"
mkdir -p "$LOGS"
nohup "$PY" "$CHECKOUT/tools/unreal/launch_macos.py" --project "$PROJECT" --engine "$ENGINE" \\
  --xcode "$XCODE" --log "$LOGS/game.log" --cache-dir "$CACHE" >>"$LOGS/launch.log" 2>&1 &
exit 0
"""


def commands(agents_dir: Path, checkout: Path) -> list[str]:
    plist = agents_dir / f"{LABEL}.plist"
    target = f"gui/$(id -u)/{LABEL}"
    return [
        "# Start the updater (now, and at every login):",
        f"launchctl bootstrap gui/$(id -u) {shlex.quote(str(plist))}",
        "# Run a pass right now (optional; does nothing while one runs) and see what it is doing:",
        f"launchctl kickstart {target}",
        f"launchctl print {target} | head -20",
        f"python3 {shlex.quote(str(checkout / 'tools/unreal/auto_update.py'))} --status",
        "# Stop it (also before bootstrapping again after re-running the installer):",
        f"launchctl bootout {target}",
    ]


def write_app(apps_dir: Path, script: str) -> Path:
    app = apps_dir / f"{APP_NAME}.app"
    macos = app / "Contents/MacOS"
    macos.mkdir(parents=True, exist_ok=True)
    (app / "Contents/Info.plist").write_bytes(app_info_plist())
    exe = macos / APP_EXECUTABLE
    exe.write_text(script)
    exe.chmod(0o755)
    return app


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--dry-run", action="store_true", help="print the plist and the app's script")
    ap.add_argument("--print-commands", action="store_true", help="print the launchctl commands")
    ap.add_argument("--checkout", type=Path, default=auto_update.DEFAULT_CHECKOUT)
    ap.add_argument("--python", default=default_python(), help="the Python launchd and the app run")
    ap.add_argument("--agents-dir", type=Path, default=Path.home() / "Library/LaunchAgents")
    ap.add_argument("--apps-dir", type=Path, default=Path.home() / "Applications")
    ap.add_argument("--logs-dir", type=Path, default=auto_update.paths_for()["logs"])
    ap.add_argument("--interval", type=int, default=INTERVAL_S, help="seconds between passes")
    ap.add_argument("--standard-priority", action="store_true",
                    help="run at normal priority (Background keeps it to the efficiency cores: slower)")
    ap.add_argument("--world-hours", help='pass to auto_update.py: rebuild the world only then, e.g. "1-7"')
    ap.add_argument("--engine", type=Path)
    ap.add_argument("--xcode", type=Path)
    ap.add_argument("--project", type=Path)
    args = ap.parse_args(argv)
    if args.print_commands and not args.dry_run:
        print("\n".join(commands(args.agents_dir, args.checkout.expanduser())))
        return 0
    checkout = args.checkout.expanduser()
    logs = args.logs_dir.expanduser()
    engine, xcode, project = auto_update.unreal_paths(args.engine, args.xcode, args.project)
    missing = [n for n, v in (("engine", engine), ("xcode", xcode), ("project", project)) if not v]
    if missing:
        ap.error("not found on this Mac: " + ", ".join(missing)
                 + " (python3 tools/unreal/engine_paths.py; or pass --engine/--xcode/--project)")
    extra = ["--world-hours", args.world_hours] if args.world_hours else []
    plist = agent_plist(args.python, checkout, logs, interval=args.interval,
                        background=not args.standard_priority, extra=extra)
    script = app_script(args.python, checkout, logs, engine=engine, xcode=xcode, project=project)
    plist_path = args.agents_dir / f"{LABEL}.plist"
    app_path = args.apps_dir / f"{APP_NAME}.app"
    if args.dry_run:
        print(f"# {plist_path}\n{plist.decode()}")
        print(f"# {app_path}/Contents/Info.plist\n{app_info_plist().decode()}")
        print(f"# {app_path}/Contents/MacOS/{APP_EXECUTABLE}\n{script}")
        if not (checkout / ".git").exists():
            print(f"# would make the updater's checkout {checkout} (git worktree, origin/main)")
        if args.print_commands:
            print("\n".join(commands(args.agents_dir, args.checkout.expanduser())))
        return 0
    if not (checkout / ".git").exists():
        auto_update.ensure_checkout(auto_update.main_repo(auto_update.ROOT), checkout)
        print(f"made the updater's checkout {checkout}")
    logs.mkdir(parents=True, exist_ok=True)
    args.agents_dir.mkdir(parents=True, exist_ok=True)
    plist_path.write_bytes(plist)
    print(f"wrote {plist_path}")
    print(f"wrote {write_app(args.apps_dir, script)}")
    print("\nTo start it:\n" + "\n".join(commands(args.agents_dir, args.checkout.expanduser())))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
