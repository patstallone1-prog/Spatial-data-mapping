#!/usr/bin/env python3
"""The script recorded on Kaggle's free cards in place of this Mac (docs/163, docs/179): the same voices, levels, packs.

    voice_kaggle.py start <folder> <name> [hours]     every line that is not in <folder>/have.json yet
    voice_kaggle.py status <folder> | fetch <folder> <voices folder>

What goes up: voice.py, publish.py, the script and the rules' faces: our own words, no key. What comes back: packs
(``.webm``, ``.json``, ``.ul``) and their index, put in ``packs-<name>/`` beside the packs already there.
"""
import base64
import json
import shutil
import sys
import time
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from write_kaggle import cli, status, user  # noqa: E402

HERE = Path(__file__).resolve().parent
CITY = HERE.parents[1] / "docs" / "city"

KERNEL = r'''
import base64, json, os, subprocess, sys, time, zlib
T0, LIMIT = time.time(), @@
FILES = json.loads(zlib.decompress(base64.b64decode(DATA)))
R, B = "/tmp/repo", "/tmp/voices"
for name, text in FILES.items():
    os.makedirs(os.path.dirname(f"{R}/{name}"), exist_ok=True); open(f"{R}/{name}", "w").write(text)
def sh(c): print(f"[{time.time() - T0:.0f}s] {c[:160]}", flush=True); return subprocess.run(c, shell=True).returncode
sh("nvidia-smi -L; ffmpeg -version | head -1; pip install -q kokoro==0.9.4 'misaki[en]' soundfile https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl 2>&1 | tail -2")
os.makedirs(B, exist_ok=True); sh("df -h /tmp /kaggle/working")
n = int(subprocess.run("nvidia-smi -L | wc -l", shell=True, capture_output=True, text=True).stdout or 1)
WORK = 4
env = lambda i: {**os.environ, "KERBSIDE_VOICES": B, "KERBSIDE_PART": f"{i}/{WORK}", "CUDA_VISIBLE_DEVICES": str(i % max(1, n)), "KERBSIDE_UNTIL": str(T0 + LIMIT - 1500), "OMP_NUM_THREADS": "1"}
ps = [subprocess.Popen([sys.executable, f"{R}/tools/npc-voices/voice.py", "synth"], env=env(i)) for i in range(WORK)]
print("ended", [p.wait() for p in ps], flush=True)
e = {**os.environ, "KERBSIDE_VOICES": B}
print("check", subprocess.run([sys.executable, f"{R}/tools/npc-voices/voice.py", "check"], env=e).returncode, flush=True)
print("pack", subprocess.run([sys.executable, f"{R}/tools/npc-voices/voice.py", "pack"], env=e).returncode, flush=True)
print("ul", subprocess.run([sys.executable, f"{R}/tools/npc-voices/publish.py", "--packs", f"{B}/packs", "--masters", f"{B}/wav"], env=e).returncode, flush=True)
sh(f"cd {B} && tar cf /kaggle/working/packs.tar packs && ls -la /kaggle/working && ls packs | wc -l")
print("done", round(time.time() - T0))
'''


def start(folder, name, hours=4.0):
    files = {f"tools/npc-voices/{f}": (HERE / f).read_text(encoding="utf-8") for f in ("voice.py", "publish.py")}
    files |= {f"docs/city/{f}": (CITY / f).read_text(encoding="utf-8") for f in ("npc-script.json", "rules.json", "npc-voices.json")}
    rules = json.loads(files["docs/city/rules.json"])
    files["docs/city/rules.json"] = json.dumps({"contacts": rules["contacts"]})
    data = base64.b64encode(zlib.compress(json.dumps(files).encode(), 9)).decode()
    limit = int(hours * 3600)
    d = folder / name
    d.mkdir(parents=True, exist_ok=True)
    (d / "run.py").write_text(f"DATA = {data!r}\n" + KERNEL.replace("@@", str(limit), 1), encoding="utf-8")
    me = user()
    (d / "kernel-metadata.json").write_text(json.dumps({"id": f"{me}/{name}", "title": name, "code_file": "run.py", "language": "python", "kernel_type": "script", "is_private": "true",
                                                       "enable_gpu": "true", "enable_internet": "true", "dataset_sources": [], "competition_sources": [], "kernel_sources": [], "model_sources": []}))
    words = cli("kernels", "push", "-p", str(d), "-t", str(limit + 900), "--accelerator", "NvidiaTeslaT4")
    jobs = json.loads((folder / "jobs.json").read_text()) if (folder / "jobs.json").exists() else {}
    jobs[name] = {"ref": f"{me}/{name}", "at": time.time(), "said": words[-300:]}
    (folder / "jobs.json").write_text(json.dumps(jobs, indent=1))
    print(len(data) // 1024, "KB ->", words.splitlines()[-1] if words else "")


def fetch(folder, voices):
    for name, state in status(folder).items():
        if state != "COMPLETE":
            continue
        got = folder / name / "output"
        got.mkdir(exist_ok=True)
        cli("kernels", "output", f"{user()}/{name}", "-p", str(got), "-o", "-q", timeout=3600)
        shutil.unpack_archive(got / "packs.tar", got, filter="data")
        into = voices / f"packs-{name}"
        shutil.move(got / "packs", into)
        (got / "packs.tar").unlink()
        (folder / name / "taken").write_text(str(time.time()))
        print(name, "->", into, len(list(into.iterdir())), "files")


if __name__ == "__main__":
    do, where, *rest = sys.argv[1:]
    where = Path(where)
    where.mkdir(parents=True, exist_ok=True)
    if do == "start":
        start(where, rest[0], float(rest[1]) if len(rest) > 1 else 4.0)
    elif do == "status":
        status(where)
    else:
        fetch(where, Path(rest[0]))
