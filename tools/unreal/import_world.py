"""Import a whole exported Kerbside world into Unreal, a few tiles per Unreal process.

    python3 tools/unreal/import_world.py --manifest <export>/manifest.json --revision <rev> [--batch 6]

One editor process holds every tile it imports until it ends, and on a 16 GB Mac a district's
worth (10-19 tiles) filled the disk with swap. So the import is cut in parts, each its own
``UnrealEditor-Cmd`` running setup_world.py (KERBSIDE_IMPORT_PHASE):

* ``start``: the map /Game/KerbsideRuntime/Maps/City_<rev>, its sky and ground volumes;
* ``tiles``: ``--batch`` tiles at a time, added to the saved map;
* ``finish``: the water, traffic, people and the spawn, the map made the default, the report
  (Saved/KerbsideValidation/import.json).

A part that fails stops the import; the default map stays what it was (only ``finish`` sets
it). A watchdog stops a part when the internal disk's free space falls under ``--min-free-gb``
(swap grows on it). ``--resume`` skips the batches a previous run of the same revision saved.
Exit 0 on success.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))


def batches(tiles: list[dict], size: int) -> list[list[str]]:
    """The tiles in import order (row by row, as the exporter lays them) cut into batches."""
    if size < 1:
        raise ValueError("--batch must be at least 1")
    keys = [f"{t['ix']}:{t['iz']}" for t in sorted(tiles, key=lambda t: (t["iz"], t["ix"]))]
    return [keys[i:i + size] for i in range(0, len(keys), size)]


def part_name(keys: list[str]) -> str:
    """The file setup_world writes for a batch (its parts folder), so a resume can skip it."""
    return "tiles-" + hashlib.sha1(";".join(sorted(keys)).encode()).hexdigest()[:10]


def plan(manifest: dict, revision: str, size: int, done: set[str] | None = None) -> list[dict]:
    """Every part to run: start, the tile batches not already saved, finish."""
    if not revision or not revision.replace("_", "").isalnum() or len(revision) > 40:
        raise ValueError("--revision must be letters, digits and _ (at most 40)")
    done = done or set()
    steps = [] if "start" in done else [{"phase": "start", "tiles": []}]
    for keys in batches(manifest["tiles"], size):
        if part_name(keys) not in done:
            steps.append({"phase": "tiles", "tiles": keys})
    steps.append({"phase": "finish", "tiles": []})
    return steps


def free_gb(path: str = "/") -> float:
    return shutil.disk_usage(path).free / 1e9


def failed_in(text: str) -> bool:
    """Whether a part's log shows its Python failing (the commandlet's exit code need not)."""
    return "LogPython: Error" in text or "Python script executed successfully" not in text


def run_part(command: list[str], env: dict, log: Path, min_free_gb: float) -> int:
    """One Unreal process, stopped (its whole group) if the disk runs low; non-zero when it
    failed, whatever Unreal's own exit code."""
    start = log.stat().st_size if log.exists() else 0
    code = _run(command, env, log, min_free_gb)
    with log.open("rb") as f:
        f.seek(start)
        text = f.read().decode("utf-8", "replace")
    return code if code != 0 else (1 if failed_in(text) else 0)


def _run(command: list[str], env: dict, log: Path, min_free_gb: float) -> int:
    with log.open("ab") as out:
        child = subprocess.Popen(command, env=env, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        while child.poll() is None:
            if free_gb() < min_free_gb:
                os.killpg(child.pid, signal.SIGINT)
                try:
                    child.wait(timeout=60)
                except subprocess.TimeoutExpired:
                    os.killpg(child.pid, signal.SIGKILL)
                out.write(f"\nimport_world: stopped, {free_gb():.1f} GB free\n".encode())
                return 75
            time.sleep(5)
        return child.returncode


def unpack_live_models() -> None:
    """The live city's vehicle models made readable by Unreal (unpack_models.mjs), before the
    finishing part imports them. Without node, the finish reports the live city off."""
    root = HERE.parents[1]
    manifest = HERE / "live_models.json"
    node = shutil.which("node") or ("/opt/homebrew/bin/node" if Path("/opt/homebrew/bin/node").exists() else None)
    if not manifest.exists() or not node:
        return
    files = sorted({str(root / m["file"]) for m in json.loads(manifest.read_text())["models"].values()})
    subprocess.run([node, str(HERE / "unpack_models.mjs"), str(root / "build/unreal-models"), *files], cwd=HERE, check=True)
    # The people: the app's crowd as it is now, dressed (build_crowd_outfits.mjs). Offline, or the
    # store away, the outfits already built stay (or the walker's roster, where there are none).
    crowd = subprocess.run([node, str(HERE / "build_crowd_outfits.mjs"), "--store", str(root / "build/unreal-crowd")],
                           cwd=HERE, check=False)
    if crowd.returncode:
        print("[people] the app's crowd could not be fetched; the outfits already built (if any) stay", flush=True)


def main() -> int:
    import engine_paths
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--batch", type=int, default=6)
    parser.add_argument("--project", type=Path, default=None)
    parser.add_argument("--engine", type=Path, default=None)
    parser.add_argument("--xcode", type=Path, default=None)
    parser.add_argument("--min-free-gb", type=float, default=1.5)
    parser.add_argument("--resume", action="store_true", help="skip the parts a previous run of this revision saved")
    parser.add_argument("--log", type=Path, default=None)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text())
    project = args.project or engine_paths.find_project()
    engine = args.engine or engine_paths.find_engine()
    xcode = args.xcode or engine_paths.find_xcode()
    if not (project and engine):
        parser.error("Unreal project or engine not found (pass --project / --engine)")
    parts = Path(project).parent / "Saved/KerbsideValidation" / f"import-parts-City_{args.revision}"
    done = {p.stem for p in parts.glob("*.json")} if args.resume and parts.exists() else set()
    steps = plan(manifest, args.revision, args.batch, done)
    if args.dry_run:
        print(json.dumps(steps, indent=1))
        return 0
    if not args.resume and parts.exists():
        shutil.rmtree(parts)   # (left by an earlier, failed run of this revision: not this map's)
    binary = Path(engine) / "Engine/Binaries/Mac/UnrealEditor-Cmd"
    command = [str(binary), str(project), "-run=pythonscript", f"-script={HERE / 'setup_world.py'}", "-unattended", "-nosplash"]
    env = dict(os.environ, KERBSIDE_WORLD_REVISION=args.revision, KERBSIDE_TILE_MANIFEST=str(args.manifest.resolve()))
    if xcode:
        import launch_macos
        env["DEVELOPER_DIR"] = str(launch_macos.developer_dir(Path(xcode)))
    log = args.log or Path(project).parent / "Saved/Logs" / f"import_world-{args.revision}.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    unpack_live_models()
    for i, step in enumerate(steps, 1):
        env["KERBSIDE_IMPORT_PHASE"] = step["phase"]
        env["KERBSIDE_TILES"] = ";".join(step["tiles"])
        print(f"[{i}/{len(steps)}] {step['phase']} {' '.join(step['tiles'])}", flush=True)
        code = run_part(command, env, log, args.min_free_gb)
        if code != 0:
            print(f"import_world: {step['phase']} failed ({code}); see {log}", file=sys.stderr)
            return code or 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
