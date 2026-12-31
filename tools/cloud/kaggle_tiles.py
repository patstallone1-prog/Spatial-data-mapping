"""Unreal's tiles exported on Kaggle's free CPU machines (4 cores, 30 GB of memory; no GPU hours used).

The export is plain Node (tools/unreal/export_tiles.mjs) over code and data that are public, so a session clones the
repository at one commit, builds the page, writes its tiles and leaves them as its output. Nothing secret goes there:
no token, no key, no path of this machine.

    python tools/cloud/kaggle_tiles.py start  <folder> <name> <commit> "-6:1;-6:2" ["-5:1;-5:3" ...]   (one session a set)
    python tools/cloud/kaggle_tiles.py status <folder>
    python tools/cloud/kaggle_tiles.py fetch  <folder> <export dir>     what is finished, checked against its hashes

A session writes each tile as it is done, and stops itself before Kaggle would (LIMIT_S).
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

KAGGLE = Path.home() / ".local/bin/kaggle"
REPO = "https://github.com/patstallone1-prog/Spatial-data-mapping.git"
LIMIT_S = 5 * 3600

KERNEL = r'''
import json, os, subprocess, sys, time
SHA, REPO, TILES, EXTRA, LIMIT = @@
T0, W, OUT = time.time(), "/tmp/w", "/kaggle/working/out"
def sh(cmd, **k):
    print(f"[{time.time() - T0:.0f}s] {cmd[:160]}", flush=True)
    return subprocess.run(cmd, shell=True, **k).returncode
def must(cmd):
    if sh(cmd): sys.exit("failed: " + cmd[:160])
print(os.cpu_count(), "cores;", open("/proc/meminfo").readline().strip(), flush=True)
must(f"mkdir -p {W} {OUT} && cd {W} && git init -q && git remote add o {REPO} && git fetch -q --depth 1 o {SHA} && git checkout -q FETCH_HEAD")
must("cd /tmp && curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt -o s.txt && f=$(grep -o 'node-v[0-9.]*-linux-x64.tar.xz' s.txt | head -1) && curl -fsSLO https://nodejs.org/dist/latest-v22.x/$f && grep \" $f\" s.txt | sha256sum -c && mkdir -p node && tar xJf $f -C node --strip-components=1")
os.environ["PATH"] = "/tmp/node/bin:" + os.environ["PATH"]
must(f"cd {W}/tools/unreal && npm ci --no-audit --no-fund --silent")
must(f"cd {W} && PYTHONPATH=src python3 tools/build_deploy_pages.py")
os.environ["KERBSIDE_TILES_A_RUN"] = "99"
for n in range(12):
    if time.time() - T0 > LIMIT: break
    code = sh(f"cd {W} && node --max-old-space-size=22000 tools/unreal/export_tiles.mjs --out {OUT} --only='{TILES}' --resume {EXTRA} 2>&1 | tee -a /kaggle/working/export.log | grep --line-buffered -E 'page built|tile_|rooms |tiles this run|wrote|Error|error:' | cut -c1-200; exit ${{PIPESTATUS[0]}}", executable="/bin/bash")
    print(f"[{time.time() - T0:.0f}s] exit {code}; tiles:", sorted(os.listdir(OUT + "/tiles")) if os.path.isdir(OUT + "/tiles") else [], flush=True)
    if code in (0, 3): break      # (3: what it was run for is not there; a second try would be the same)
json.dump({"sha": SHA, "tiles": TILES, "exit": code, "seconds": round(time.time() - T0)}, open("/kaggle/working/done.json", "w"))
sh("tail -40 /kaggle/working/export.log")
sys.exit(0 if code == 0 else 1)
'''


def cli(*args, timeout=1800) -> str:
    r = subprocess.run([str(KAGGLE), *args], capture_output=True, text=True, timeout=timeout)
    return (r.stdout + r.stderr).strip()


def user() -> str:
    return re.search(r"username:\s*(\S+)", cli("config", "view")).group(1)


def start(folder: Path, name: str, sha: str, sets: list[str], extra: str = "") -> None:
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise SystemExit("a whole commit, 40 characters: a branch may move while the session waits")
    jobs = json.loads((folder / "jobs.json").read_text()) if (folder / "jobs.json").exists() else {}
    for i, tiles in enumerate(sets, 1):
        key = f"{name}-{i}"
        d = folder / key
        d.mkdir(parents=True, exist_ok=True)
        ref = f"{user()}/{key}"
        (d / "run.py").write_text(KERNEL.replace("@@", repr((sha, REPO, tiles, extra, LIMIT_S)), 1))
        (d / "kernel-metadata.json").write_text(json.dumps({
            "id": ref, "title": key, "code_file": "run.py", "language": "python", "kernel_type": "script", "is_private": "true",
            "enable_gpu": "false", "enable_internet": "true", "dataset_sources": [], "competition_sources": [], "kernel_sources": [], "model_sources": []}))
        words = cli("kernels", "push", "-p", str(d), "-t", str(LIMIT_S + 1800))
        jobs[key] = {"ref": ref, "tiles": tiles, "sha": sha, "at": time.time(), "said": words[-200:]}
        (folder / "jobs.json").write_text(json.dumps(jobs, indent=1))
        print(key, tiles, "->", words.splitlines()[-1] if words else "")


def status(folder: Path) -> dict:
    jobs = json.loads((folder / "jobs.json").read_text())
    out = {}
    for key, j in jobs.items():
        m = re.search(r"KernelWorkerStatus\.(\w+)", words := cli("kernels", "status", j["ref"], timeout=120))
        out[key] = m.group(1) if m else words[-120:]
        print(key, j["tiles"], out[key])
    return out


def fetch(folder: Path, into: Path) -> None:
    """Each finished session's output, its tiles' hashes checked, put together as one export."""
    jobs = json.loads((folder / "jobs.json").read_text())
    for key, state in status(folder).items():
        got = folder / key / "output"
        if state != "COMPLETE" or (folder / key / "taken").exists():
            continue
        got.mkdir(exist_ok=True)
        cli("kernels", "output", jobs[key]["ref"], "-p", str(got), "-o", "-q", timeout=3600)
        m = json.loads((got / "out/manifest.json").read_text())
        for t in m["tiles"]:
            if hashlib.sha256((got / "out" / t["file"]).read_bytes()).hexdigest() != t["sha256"]:
                raise SystemExit(f"{key}: {t['file']} is not as it was written")
        into.mkdir(parents=True, exist_ok=True)
        shutil.move(got / "out", into / key)
        (folder / key / "taken").write_text(str(time.time()))
        print(key, "taken:", [f"{t['ix']}:{t['iz']}" for t in m["tiles"]])


if __name__ == "__main__":
    do, where, *rest = sys.argv[1:]
    where = Path(where)
    if do == "start":
        # (An option and its value are ONE word here: '--city-ground "a;b|c;d"'. Given as two, the value was taken for a set of tiles and
        # the option stood in no command: three sessions made tiles for two hours that nobody had asked for, 2026-12-30.)
        extra = " ".join(a for a in rest if a.startswith("--"))
        if any(a in ("--city-ground", "--ground-shapes", "--rooms-only") for a in rest):
            raise SystemExit("an option and its value are one word here, quoted together")
        rest = [a for a in rest if not a.startswith("--")]
        start(where, rest[0], rest[1], rest[2:], extra)
    elif do == "status":
        status(where)
    else:
        fetch(where, Path(rest[0]))
