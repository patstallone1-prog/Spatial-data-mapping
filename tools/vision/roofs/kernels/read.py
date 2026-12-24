"""Runs on a private Kaggle GPU session: an open vision model, served by llama.cpp, answers a batch of roofs.

Input, any /kaggle/input/**/batch.jsonl, lines of three kinds:
  {"job": {"limit_s", "model": {"name", "repo", "files", "first", "mmproj", "slots"}}}
  {"image": id, "jpeg": base64}
  {"id", "images": [image id, ...], "text", "effort", "max_tokens"}
Output in /kaggle/working: replies.jsonl (a line as each answer comes, so a cut session loses nothing), summary.jsonl.
"""
import glob
import json
import os
import shutil
import subprocess
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

BUILD = "b13681"
CTX = 12288
BEGAN = time.time()
OUT, TMP = "/kaggle/working", "/tmp/run"


def say(**k):
    k["at_s"] = round(time.time() - BEGAN)
    print(json.dumps(k), flush=True)
    with open(f"{OUT}/summary.jsonl", "a") as f:
        f.write(json.dumps(k) + "\n")


def fetch(url, folder):
    name = f"{TMP}/{url.rsplit('/', 1)[1]}"
    req = urllib.request.Request(url, headers={"User-Agent": "asset-fetch/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r, open(name, "wb") as f:
        shutil.copyfileobj(r, f, 1 << 22)
    os.makedirs(folder, exist_ok=True)
    subprocess.run(["tar", "xzf", name, "-C", folder], check=True)
    os.remove(name)


def start(m):
    base = f"https://github.com/ggml-org/llama.cpp/releases/download/{BUILD}"
    for n in (f"llama-{BUILD}-bin-ubuntu-cuda-12.8-x64.tar.gz", f"cudart-llama-{BUILD}-bin-ubuntu-cuda-12.8-x64.tar.gz"):
        fetch(f"{base}/{n}", f"{TMP}/bin")
    from huggingface_hub import snapshot_download
    folder = snapshot_download(m["repo"], allow_patterns=[*m["files"], m["mmproj"]], local_dir=f"{TMP}/{m['name']}")
    say(state="fetched", disk_free_gb=round(shutil.disk_usage(TMP).free / 1e9))
    server = glob.glob(f"{TMP}/bin/**/llama-server", recursive=True)[0]
    libs = sorted({os.path.dirname(p) for p in glob.glob(f"{TMP}/bin/**/*.so*", recursive=True)})
    env = {**os.environ, "LD_LIBRARY_PATH": ":".join([*libs, os.environ.get("LD_LIBRARY_PATH", "")])}
    log = open(f"{OUT}/server.log", "w")
    proc = subprocess.Popen([server, "-m", f"{folder}/{m['first']}", "--mmproj", f"{folder}/{m['mmproj']}", "-c", str(m["slots"] * CTX),
                             "-np", str(m["slots"]), "--host", "127.0.0.1", "--port", "8099", "--jinja"], env=env, stdout=log, stderr=log)
    began = time.time()
    while time.time() - began < 1200 and proc.poll() is None:
        try:
            if urllib.request.urlopen("http://127.0.0.1:8099/health", timeout=5).status == 200:
                return proc
        except OSError:
            pass
        time.sleep(3)
    raise RuntimeError(f"the server did not start: {proc.poll()}")


def main():
    os.makedirs(TMP, exist_ok=True)
    job, images, rows = {}, {}, []
    for p in glob.glob("/kaggle/input/**/batch.jsonl", recursive=True):
        for line in open(p):
            r = json.loads(line)
            if "job" in r:
                job = r["job"]
            elif "image" in r:
                images[r["image"]] = r["jpeg"]
            else:
                rows.append(r)
    m = job["model"]
    say(state="begun", images=len(images), requests=len(rows))
    proc = start(m)
    say(state="serving", model=m["name"])
    lock, began, done = threading.Lock(), time.time(), [0]
    out = open(f"{OUT}/replies.jsonl", "a")

    def ask(r):
        if time.time() - BEGAN > job["limit_s"] - 300:
            return
        body = {"max_tokens": r.get("max_tokens", 6000), "temperature": 0.2, "messages": [{"role": "user", "content": [
            *({"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + images[i]}} for i in r["images"]),
            {"type": "text", "text": r["text"]}]}], "chat_template_kwargs": {"enable_thinking": bool(r.get("effort"))}}
        if r.get("effort"):
            body["reasoning_effort"] = r["effort"]
        t = time.time()
        try:
            req = urllib.request.Request("http://127.0.0.1:8099/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"})
            got = json.loads(urllib.request.urlopen(req, timeout=900).read())
            c = got["choices"][0]
            ans = {"id": r["id"], "text": c["message"].get("content") or "", "finish": c.get("finish_reason"), "usage": got.get("usage")}
        except Exception as e:
            ans = {"id": r["id"], "error": f"{type(e).__name__}: {e}"[:200]}
        ans["seconds"], ans["model"] = round(time.time() - t, 2), f"{m['repo']}/{m['first']}"
        with lock:
            out.write(json.dumps(ans) + "\n")
            out.flush()
            done[0] += 1

    # One way of asking after the other, so each has its own honest speed.
    for effort in dict.fromkeys(r.get("effort") for r in rows):
        mine = [r for r in rows if r.get("effort") == effort]
        t, before = time.time(), done[0]
        with ThreadPoolExecutor(m["slots"]) as pool:
            list(pool.map(ask, mine))
        say(state="answered", effort=effort, done=done[0] - before, requests=len(mine), per_roof_s=round((time.time() - t) / max(1, done[0] - before), 2))
    say(state="finished", done=done[0], seconds=round(time.time() - began))
    proc.terminate()


main()
