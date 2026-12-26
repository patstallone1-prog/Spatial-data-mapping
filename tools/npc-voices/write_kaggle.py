#!/usr/bin/env python3
"""The people's lines, written by an open-weight model on Kaggle's free cards (docs/179).

    python3 tools/npc-voices/write_kaggle.py start  <folder> <name> <requests.jsonl> <model[,model]> [hours]
    python3 tools/npc-voices/write_kaggle.py status <folder>
    python3 tools/npc-voices/write_kaggle.py peek   <folder> <name>        what it has written so far
    python3 tools/npc-voices/write_kaggle.py fetch  <folder>

``requests.jsonl``: scenes.py's. A session (private; our own words and nothing else go up: no key, no name) takes
llama.cpp's server from conda-forge, the weights from Hugging Face (Apache 2.0, no token), answers the
requests in many slots at once, writes each as it comes and stops itself in time, before Kaggle would.
"""
import base64
import json
import lzma
import re
import subprocess
import sys
import time
from pathlib import Path

KAGGLE = Path.home() / ".local/bin/kaggle"
HF = "https://huggingface.co/{}/resolve/main/{}"
#: name: [repository, file]. Each model's own page says Apache 2.0 (checked 2026-12-25).
MODELS = {
    "dolphin": ["bartowski/cognitivecomputations_Dolphin-Mistral-24B-Venice-Edition-GGUF", "cognitivecomputations_Dolphin-Mistral-24B-Venice-Edition-Q5_K_M.gguf"],
    "danspe": ["bartowski/PocketDoc_Dans-PersonalityEngine-V1.3.0-24b-GGUF", "PocketDoc_Dans-PersonalityEngine-V1.3.0-24b-Q5_K_M.gguf"],
    "harbinger": ["LatitudeGames/Harbinger-24B-GGUF", "Harbinger-24B-Q5_K_M.gguf"],
}
SAMPLER = {"temperature": 0.95, "min_p": 0.08, "top_p": 1.0, "top_k": 0, "repeat_penalty": 1.0, "dry_multiplier": 0.4, "dry_base": 1.75, "dry_allowed_length": 4}

KERNEL = r'''
import base64, json, lzma, os, subprocess, sys, threading, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
T0 = time.time()
LIMIT, MODELS, SAMPLER, SLOTS, CTX = @@
ASKS = [json.loads(l) for l in lzma.decompress(base64.b85decode(open(__file__).read().split("#DATA:")[-1].strip() if False else DATA)).decode().splitlines()]
W = "/kaggle/working"
def say(*a): print(f"[{time.time() - T0:.0f}s]", *a, flush=True)
def sh(cmd): say(cmd[:180]); return subprocess.run(cmd, shell=True).returncode
# llama.cpp ready built for CUDA, from conda-forge (MIT).
sh("nvidia-smi -L; cd /tmp && curl -fsSL https://github.com/mamba-org/micromamba-releases/releases/latest/download/micromamba-linux-64 -o mm && chmod +x mm")
for spec in ("llama.cpp=*=cuda129*", "llama.cpp=*=cuda*"):
    if sh(f"CONDA_OVERRIDE_CUDA=13.0 /tmp/mm create -y -q -r /tmp/mamba -n l -c conda-forge '{spec}' 2>&1 | tail -5; test -x /tmp/mamba/envs/l/bin/llama-server") == 0: break
SERVER = "/tmp/mamba/envs/l/bin/llama-server"
assert os.path.exists(SERVER), "no server"
os.environ["LD_LIBRARY_PATH"] = "/tmp/mamba/envs/l/lib:/usr/local/nvidia/lib64:" + os.environ.get("LD_LIBRARY_PATH", "")
sh(SERVER + " --version; " + SERVER + " --list-devices")
def ask(q, sampler):
    b = {"messages": [{"role": "system", "content": q["system"]}, {"role": "user", "content": q["user"]}], "max_tokens": q.get("max", 420), "cache_prompt": True, "seed": q["seed"], **({**sampler, "temperature": 0.2, "stop": ["\n"]} if q["form"] == "guess" else sampler)}
    r = json.load(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8080/v1/chat/completions", json.dumps(b).encode(), {"Content-Type": "application/json"}), timeout=900))
    return r["choices"][0]["message"]["content"], r["usage"]["completion_tokens"]
share = (LIMIT - 60) / len(MODELS)
for k, (name, repo, file) in enumerate(MODELS):
    until = T0 + share * (k + 1)
    url = f"https://huggingface.co/{repo}/resolve/main/{file}"
    if sh(f"cd /tmp && rm -f m.gguf && curl -fsSL --retry 5 -C - -o m.gguf '{url}' && ls -la m.gguf"): say("no weights", name); continue
    p = subprocess.Popen([SERVER, "-m", "/tmp/m.gguf", "-ngl", "99", "-c", str(SLOTS * CTX), "-np", str(SLOTS), "--port", "8080", "-fa", "on", "-b", "2048", "-ub", "512"], stdout=open(f"{W}/server-{name}.log", "w"), stderr=subprocess.STDOUT)
    up = False
    for _ in range(200):
        time.sleep(3)
        try: up = json.load(urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=3)).get("status") == "ok"
        except Exception: pass
        if up or p.poll() is not None: break
    say(name, "up" if up else "did not start")
    if not up: sh(f"tail -30 {W}/server-{name}.log"); continue
    out, lock, n, toks, t1 = open(f"{W}/{name}.jsonl", "a"), threading.Lock(), [0], [0], time.time()
    def one(q):
        if time.time() > until - 20: return
        for go in range(3):
            try: text, c = ask(q, SAMPLER); break
            except Exception as e: text = None; time.sleep(2 + go * 5)
        if text is None: say("lost", q["id"]); return
        with lock:
            out.write(json.dumps({"id": q["id"], "section": q["section"], "tag": q.get("tag", ""), "form": q["form"], "card": q.get("card"), "shape": q.get("shape"), "model": name, "text": text}, ensure_ascii=False) + "\n"); out.flush()
            # (In the log as well: that can be read while the session runs, its files only when it ends.)
            print("@@" + json.dumps({"id": q["id"], "text": text}, ensure_ascii=False), flush=True)
            n[0] += 1; toks[0] += c
            if n[0] % 100 == 0: say(name, n[0], "of", len(ASKS), round(toks[0] / (time.time() - t1), 1), "tokens a second")
    with ThreadPoolExecutor(SLOTS) as ex: list(ex.map(one, ASKS))
    say(name, "wrote", n[0], "of", len(ASKS), round(toks[0] / (time.time() - t1), 1), "tokens a second")
    p.kill(); p.wait(); time.sleep(3)
say("done")
'''


def cli(*args, timeout=1800):
    r = subprocess.run([str(KAGGLE), *args], capture_output=True, text=True, timeout=timeout)
    return (r.stdout + r.stderr).strip()


def user():
    return re.search(r"username:\s*(\S+)", cli("config", "view")).group(1)


def start(folder, name, requests, models, hours=2.0, slots=16, ctx=2048):
    asks = [json.loads(line) for line in open(requests, encoding="utf-8")]
    # (Those that begin alike together: the server has the beginning worked out already.)
    if asks[0]["form"] != "guess":
        asks.sort(key=lambda q: q["system"][:2400])
    keep = ("id", "section", "tag", "form", "card", "shape", "system", "user", "max")
    rows = "\n".join(json.dumps({**{k: q[k] for k in keep if q.get(k) not in (None, "")}, "seed": 1000 + i}, ensure_ascii=False) for i, q in enumerate(asks))
    data = base64.b85encode(lzma.compress(rows.encode(), preset=9 | lzma.PRESET_EXTREME)).decode()
    limit = int(hours * 3600)
    code = KERNEL.replace("@@", repr((limit, [[m, *MODELS[m]] for m in models.split(",")], SAMPLER, slots, ctx)), 1)
    code = code.replace('open(__file__).read().split("#DATA:")[-1].strip() if False else DATA', "DATA").replace("T0 = time.time()", f"T0 = time.time()\nDATA = {data!r}", 1)
    d = folder / name
    d.mkdir(parents=True, exist_ok=True)
    (d / "run.py").write_text(code, encoding="utf-8")
    me = user()
    (d / "kernel-metadata.json").write_text(json.dumps({
        "id": f"{me}/{name}", "title": name, "code_file": "run.py", "language": "python", "kernel_type": "script", "is_private": "true", "enable_gpu": "true",
        "enable_internet": "true", "dataset_sources": [], "competition_sources": [], "kernel_sources": [], "model_sources": []}))
    words = cli("kernels", "push", "-p", str(d), "-t", str(limit + 900), "--accelerator", "NvidiaTeslaT4")
    jobs = json.loads((folder / "jobs.json").read_text()) if (folder / "jobs.json").exists() else {}
    jobs[name] = {"ref": f"{me}/{name}", "requests": str(requests), "asks": len(asks), "models": models, "at": time.time(), "said": words[-300:]}
    (folder / "jobs.json").write_text(json.dumps(jobs, indent=1))
    print(len(asks), "requests,", len(code) // 1024, "KB ->", words.splitlines()[-1] if words else "")


def status(folder):
    out = {}
    for name, j in json.loads((folder / "jobs.json").read_text()).items():
        if (folder / name / "taken").exists():
            continue
        m = re.search(r"KernelWorkerStatus\.(\w+)", words := cli("kernels", "status", j["ref"], timeout=120))
        out[name] = m.group(1) if m else words[-160:]
        print(name, out[name])
    return out


def peek(folder, name, seconds=25):
    """What a running session has written so far, off its log: <folder>/<name>/so-far.jsonl."""
    p = subprocess.Popen([str(KAGGLE), "kernels", "logs", f"{user()}/{name}", "-f"], stdout=open(folder / name / "so-far.log", "w"), stderr=subprocess.STDOUT)
    time.sleep(seconds)
    p.kill()
    rows = [r[2:] for r in (folder / name / "so-far.log").read_text(encoding="utf-8", errors="replace").splitlines() if r.startswith("@@") and r.endswith("}")]
    asked = {(q := json.loads(line))["id"]: q for line in open(json.loads((folder / "jobs.json").read_text()).get(name, {}).get("requests", folder / name / "requests.jsonl"), encoding="utf-8")}
    rows = [json.dumps({**{k: v for k, v in asked[a["id"]].items() if k not in ("system", "user", "max")}, **a}, ensure_ascii=False) for a in map(json.loads, rows)]
    (folder / name / "so-far.jsonl").write_text("\n".join(rows) + "\n", encoding="utf-8")
    print(name, len(rows), "so far")


def fetch(folder):
    for name, state in status(folder).items():
        if state not in ("COMPLETE", "ERROR", "CANCEL_ACKNOWLEDGED"):
            continue
        got = folder / name / "output"
        got.mkdir(exist_ok=True)
        print(cli("kernels", "output", f"{user()}/{name}", "-p", str(got), "-o", "-q", timeout=3600)[-200:])
        n = {p.name: sum(1 for _ in open(p, encoding="utf-8")) for p in got.glob("*.jsonl")}
        print(name, state, n)
        if state == "COMPLETE" and n:
            (folder / name / "taken").write_text(str(time.time()))


if __name__ == "__main__":
    do, where, *rest = sys.argv[1:]
    where = Path(where)
    where.mkdir(parents=True, exist_ok=True)
    if do == "start":
        start(where, rest[0], Path(rest[1]), rest[2], float(rest[3]) if len(rest) > 3 else 2.0)
    elif do == "status":
        status(where)
    elif do == "peek":
        peek(where, rest[0])
    else:
        fetch(where)
