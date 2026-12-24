#!/usr/bin/env python3
"""One private Kaggle GPU job that has an open vision model answer a batch: make, send, look, fetch.

    python tools/vision/roofs/kaggle_read.py send  --job work/kg_read1 --name vc-read1 --batch rows.jsonl [--limit 5400]
    python tools/vision/roofs/kaggle_read.py state --job work/kg_read1
    python tools/vision/roofs/kaggle_read.py fetch --job work/kg_read1

``rows.jsonl`` holds image lines and question lines (see kernels/read.py; bench.py pack writes them). Nothing is sent
while ``kaggle.paused`` lies beside the job's root. The crops are CC0 and public domain; dataset and kernel are private.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

KAGGLE = Path.home() / ".local/bin/kaggle"
# Apache-2.0 on its model card (read 2026-12-23), base model Qwen/Qwen4-35B-A3B, no gate
MODEL = {"name": "qwen4-35b-a3b", "repo": "unsloth/Qwen4-35B-A3B-GGUF", "files": ["UD-IQ4_XS/*"],
         "first": "UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf", "mmproj": "mmproj-F16.gguf", "slots": 4}


def cli(*args: str, timeout: float = 1800) -> tuple[int, str]:
    r = subprocess.run([str(KAGGLE), *args], capture_output=True, text=True, timeout=timeout)
    return r.returncode, (r.stdout + r.stderr)[-1500:]


def paused(folder: Path) -> bool:
    return any((p / "kaggle.paused").exists() for p in folder.resolve().parents)


def send(folder: Path, name: str, batch: Path, limit: int, kernel_only: bool = False) -> str:
    if paused(folder):
        raise SystemExit("Kaggle work is paused")
    owner = re.search(r"username:\s*(\S+)", cli("config", "view")[1]).group(1)
    (folder / "data").mkdir(parents=True, exist_ok=True)
    (folder / "code").mkdir(exist_ok=True)
    with (folder / "data/batch.jsonl").open("w") as out:
        out.write(json.dumps({"job": {"limit_s": limit, "model": MODEL}}) + "\n")
        with batch.open() as rows:
            shutil.copyfileobj(rows, out)
    ref = f"{owner}/{name}"
    (folder / "data/dataset-metadata.json").write_text(json.dumps({"title": name, "id": ref, "licenses": [{"name": "CC0-1.0"}]}))
    shutil.copy(Path(__file__).parent / "kernels/read.py", folder / "code/run.py")
    (folder / "code/kernel-metadata.json").write_text(json.dumps({
        "id": f"{ref}-run", "title": f"{name}-run", "code_file": "run.py", "language": "python", "kernel_type": "script",
        "is_private": "true", "enable_gpu": "true", "enable_internet": "true", "machine_shape": "NvidiaTeslaT4",
        "dataset_sources": [ref], "competition_sources": [], "kernel_sources": [], "model_sources": []}))
    (folder / "job.json").write_text(json.dumps({"ref": f"{ref}-run", "data": ref, "limit_s": limit}))
    if not kernel_only:
        bad, words = cli("datasets", "create", "-p", str(folder / "data"), "-q")
        if bad or "error" in words.lower():
            raise SystemExit(f"upload failed: {words[-300:]}")
        import time
        for _ in range(40):
            if "ready" in cli("datasets", "status", ref)[1]:
                break
            time.sleep(6)
    bad, words = cli("kernels", "push", "-p", str(folder / "code"), "--accelerator", "NvidiaTeslaT4", "-t", str(limit))
    if bad or "error" in words.lower():
        raise SystemExit(f"push refused: {words[-300:]}")
    return words


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("what", choices=("send", "push", "state", "fetch"))
    parser.add_argument("--job", required=True, type=Path)
    parser.add_argument("--name", default="vc-read1")
    parser.add_argument("--batch", type=Path)
    parser.add_argument("--limit", type=int, default=5400)
    args = parser.parse_args()
    if args.what in ("send", "push"):
        print(send(args.job, args.name, args.batch, args.limit, args.what == "push"))
        return 0
    ref = json.loads((args.job / "job.json").read_text())["ref"]
    if args.what == "state":
        print(cli("kernels", "status", ref)[1].strip())
        return 0
    (args.job / "answers").mkdir(exist_ok=True)
    print(cli("kernels", "output", ref, "-p", str(args.job / "answers"), "-o", "-q")[1])
    return 0


if __name__ == "__main__":
    sys.exit(main())
