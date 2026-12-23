"""Build the imported city's far stand-ins (streaming_setup.py, docs/157-even-frames.md).

    python3 tools/unreal/build_hlods.py --level /Game/KerbsideRuntime/Maps/City_r1223a --log <file>

A World Partition map draws nothing past the tiles it has loaded until these are built: merged
shells of the buildings, the far ground and the far trees, made once, offline, and only loaded
afterwards. Run again after a stop it goes on: what is built and unchanged is left. One Unreal at a
time on a 16 GB Mac (tools/dev/heavy_lock.mjs).
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

from launch_macos import cache_arguments
from streaming_setup import hlod_build_command


def outcome(log: str) -> dict:
    """What the commandlet's log says of itself."""
    errors = [line for line in log.splitlines() if re.search(r"(LogWorldPartition\w*|LogHLOD\w*|LogCook|LogInit): Error:", line)]
    built = len(re.findall(r"Built HLOD actor|HLOD actor .* was (?:built|successfully built)|Building HLOD actor", log))
    return {"built": built, "errors": errors[:10], "finished": "Success - 0 error(s)" in log or "Execution of commandlet took" in log}


def main() -> int:
    from engine_paths import DEFAULT_PROJECT, engines
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--level", required=True)
    parser.add_argument("--log", type=Path, required=True)
    parser.add_argument("--project", type=Path, default=DEFAULT_PROJECT)
    parser.add_argument("--engine", type=Path, default=None)
    parser.add_argument("--xcode", type=Path, default=None)
    parser.add_argument("--cache", type=Path, default=None, help="where Unreal keeps what it has worked out")
    args = parser.parse_args()
    engine = args.engine or engines()[0][1]
    command = hlod_build_command(str(engine), str(args.project), args.level) + [f"-abslog={args.log}"]
    if args.cache:
        command += cache_arguments(args.cache)
    env = dict(os.environ)
    if args.xcode:
        env["DEVELOPER_DIR"] = str(args.xcode / "Contents/Developer")
    code = subprocess.run(command, check=False, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode
    said = outcome(args.log.read_text(errors="replace")) if args.log.is_file() else {"built": 0, "errors": ["no log"], "finished": False}
    print(f"exit {code}: {said['built']} stand-ins, {'finished' if said['finished'] else 'not finished'}")
    for line in said["errors"]:
        print("  " + line[:300])
    return 0 if code == 0 and said["finished"] else 1


if __name__ == "__main__":
    sys.exit(main())
