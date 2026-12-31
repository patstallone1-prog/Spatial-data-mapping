#!/usr/bin/env python3
"""The script recorded by invented people on Kaggle's free cards, an hour at a time (docs/185).

    qwen_kaggle.py people <folder> <name> [hours]             the people themselves, measured, and a sample to be listened to
    qwen_kaggle.py ways <folder> <name> <refs name> <hours> <mood,mood>      these moods from their clip and told in words: the better kept
    qwen_kaggle.py record <folder> <name> <refs name> [hours] [passes]   what is not in <folder>/have.json yet, most heard first; two may
                                                              wait at once. <refs name>,<older refs name>: robbed and clipped from the older
    qwen_kaggle.py prepare <folder> <name> <refs name> [hours] [passes] [short|court]    only what is said in passing
                                                              (docs/197) or at a hearing (docs/201), written out and not sent
    qwen_kaggle.py send <folder> <name>                       what was prepared, sent: this is what takes the card's hours
    qwen_kaggle.py status <folder>
    qwen_kaggle.py fetch <folder> [name]                      packs and logs brought here, have.json made longer
    qwen_kaggle.py index <folder>                             packs/npc-voices.json: every part's packs in one index

What goes up is our own: these programs, the table, the lines. No key, no name. The clips as the model made them stay in the
part's output on Kaggle (``raw.tar``), so the sliders can be turned again without a card.
"""
import base64
import json
import subprocess
import sys
import time
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from voice_kaggle import cli, user  # noqa: E402

HERE = Path(__file__).resolve().parent
CITY = HERE.parents[1] / "docs" / "city"
PROGRAMS = ("sliders.py", "heard.py", "qwen_voice.py", "voice.py", "refs.py", "record.py")

RUN = r'''
import base64, glob, json, os, subprocess, sys, time, zlib
T0, LIMIT, KIND, TAG = time.time(), @@
R, AT, W, py = "/tmp/repo", "/tmp/at", "/kaggle/working", "/tmp/v/bin/python"
for name, text in json.loads(zlib.decompress(base64.b64decode(DATA))).items():
    p = name.replace("AT/", AT + "/") if name.startswith("AT/") else f"{R}/{name}"
    os.makedirs(os.path.dirname(p), exist_ok=True); open(p, "w").write(text)
def sh(c):
    r = subprocess.run(c, shell=True, capture_output=True, text=True); print(f"[{time.time() - T0:.0f}s] {c[:120]} -> {r.returncode} {(r.stdout + r.stderr)[-6000:].strip()}", flush=True); return r.returncode
os.environ.update(HF_HOME="/tmp/hf", UV_CACHE_DIR="/tmp/uv", PYTHONUNBUFFERED="1", TOKENIZERS_PARALLELISM="false", OMP_NUM_THREADS="2", KERBSIDE_VOICES=AT, KERBSIDE_UNTIL=str(T0 + LIMIT - (150 if KIND == "remake" else 420)), KERBSIDE_TAG=TAG)
sh("nvidia-smi -L; pip install -q uv; (apt-get install -y -q sox libsox-fmt-all >/dev/null 2>&1; which sox ffmpeg)")
sh("uv venv -q --python 3.11 /tmp/v && uv pip install -q --python /tmp/v/bin/python torch==2.8.0 torchaudio==2.8.0 qwen-tts==0.1.1 librosa soundfile soxr onnxruntime 'huggingface_hub<1'")
n = int(subprocess.run("nvidia-smi -L | wc -l", shell=True, capture_output=True, text=True).stdout or 1)
if KIND in ("record", "remake", "better"):          # (the newest people; those before them, where a remake brings both)
    found = sorted(glob.glob("/kaggle/input/**/refs.tar", recursive=True), key=lambda p: b'"before"' in subprocess.run(["tar", "xOf", p, "refs/refs.json"], capture_output=True).stdout)
    sh(f"tar xf {found[-1]} -C {AT} && ls {AT}/refs | wc -l")
    if len(found) > 1: sh(f"mkdir -p {AT}/old && tar xf {found[0]} -C {AT}/old && echo [] > {AT}/old/jobs.json")
    if len(found) > 1 and KIND == "record": sh(f"{py} {R}/tools/npc-voices/refs.py {AT} stronger")
def both(*a, at=AT):
    ps = []
    for i in range(n):
        ps.append(subprocess.Popen(f"timeout {max(60, int(T0 + LIMIT + 120 - time.time()))} {py} {R}/tools/npc-voices/{a[0]}.py {at} {a[1]} 2>&1 | grep --line-buffered '^\\[\\|Error\\|error\\|line [0-9]'", shell=True, env={**os.environ, "CUDA_VISIBLE_DEVICES": str(i), "CARD": str(i), "CARDS": str(n)})); time.sleep(8)
    print(f"[{time.time() - T0:.0f}s] {a} ended", [p.wait() for p in ps], flush=True)
go = True
if KIND == "people":
    both("refs", "anchors"); sh(f"{py} {R}/tools/npc-voices/refs.py {AT} choose"); both("refs", "moods"); sh(f"{py} {R}/tools/npc-voices/refs.py {AT} join"); sh(f"tar cf {W}/refs.tar -C {AT} refs")
    both("record", "first"); print("STEADY" if sh(f"{py} {R}/tools/npc-voices/record.py {AT} steady") == 0 else "NOT STEADY", flush=True); sh(f"cp {AT}/sample.* {W}/"); sh(f"{py} {R}/tools/npc-voices/record.py {AT} pack"); sh(f"tar cf {W}/packs.tar -C {AT} packs")
    go = False          # (the sample is listened to before anything is recorded)
if KIND == "remake":
    if len(json.load(open(f"{AT}/redo.json"))): both("refs", "moods"); sh(f"{py} {R}/tools/npc-voices/refs.py {AT} join")
    for way in ("mood", "told"): os.environ["KERBSIDE_WAY"] = way; both("record", "first")
    os.environ.pop("KERBSIDE_WAY"); sh(f"{py} {R}/tools/npc-voices/refs.py {AT} settle"); sh(f"tar cf {W}/refs.tar -C {AT} refs")
    # (Chosen by those lines: so it is measured on others.)
    os.environ["KERBSIDE_JOBS"] = "check.json"; both("record", "first"); print("STEADY" if sh(f"{py} {R}/tools/npc-voices/record.py {AT} steady") == 0 else "NOT STEADY", flush=True); sh(f"cp {AT}/sample.* {W}/")
    if os.path.exists(f"{AT}/old"):          # (the sample as the people before the remake say it)
        os.environ.pop("KERBSIDE_JOBS"); both("record", "first", at=f"{AT}/old"); sh(f"{py} {R}/tools/npc-voices/record.py {AT}/old steady; cp {AT}/old/sample.mp3 {W}/sample-before.mp3; cp {AT}/old/sample.txt {W}/sample-before.txt; tar cf {W}/sample-flac.tar -C {AT} sample old/sample")
    go = False
if go:
    both("record", "better" if KIND == "better" else "rest")
    sh(f"{py} {R}/tools/npc-voices/record.py {AT} pack"); sh(f"tar cf {W}/packs.tar -C {AT} packs; tar cf {W}/raw.tar -C {AT} raw")
sh(f"cat {AT}/log-*.jsonl > {W}/made.jsonl")
sh(f"ls -la {W}"); print("done", round(time.time() - T0))
'''


def coarse(group):
    """The pack a line goes in: what is heard at one place or time together, small enough to fetch in a moment."""
    parts = group.split(".")
    return ".".join(parts[:1] if parts[0] in ("you", "leave") else parts[:2])


def jobs(folder, passes=3, only=None):
    subprocess.run(["node", str(HERE / "cast.mjs"), str(folder / "jobs.json"), *([f"--{only}"] if only else [])], check=True, stdout=subprocess.DEVNULL)
    have = set(json.loads((folder / "have.json").read_text())) if (folder / "have.json").exists() else set()
    for p in folder.glob("*/again.json"):          # (check_part.py: heard here and not good enough; the later take counts)
        good = {f"{q['voice']}|{i}" for f in folder.glob("*/packs/packs.json") if (f.parents[1] / "taken").exists() and f.parents[1].name != p.parent.name and (f.parents[1] / "taken").stat().st_mtime > (p.parent / "taken").stat().st_mtime for q in json.loads(f.read_text()) for i in q["ids"]}
        have -= set(json.loads(p.read_text())) - good
    all_ = [{**{k: j[k] for k in ("voice", "id", "text", "moment")}, "pack": coarse(j["group"]), "pass": j["pass"]} for j in json.loads((folder / "jobs.json").read_text()) if j["pass"] <= passes]
    # (Heard most, whoever plays: ordinary talk, counters, the telephone, orders of the police, and answers to what you choose.)
    table = json.loads((CITY / "voice-sliders.json").read_text())["moments"]
    all_.sort(key=lambda j: (j["pass"], not (table[j["moment"]].get("ref", j["moment"]) == "calm" or j["moment"] == "police" or j["pack"].startswith("choice"))))
    return all_, [j for j in all_ if f"{j['voice']}|{j['id']}" not in have]


def tests(list_, skip=0, n=3):
    """``n`` lines of some length for every voice in every mood (``skip``: not the first so many)."""
    some, few = {}, []
    for j in list_:
        k = (j["voice"], j["moment"])
        if 5 <= len(j["text"].split()) <= 14 and some.get(k, 0) < skip + n:
            some[k] = some.get(k, 0) + 1
            few += [j] * (some[k] > skip)
    return few


#: What was tried both ways before (all their moods): not tried again.
SETTLED = ("f_edie", "f_wren", "m_arlo", "player_m")


def push(folder, name, kind, files, seconds, sources=(), send_=True):
    files |= {f"tools/npc-voices/{f}": (HERE / f).read_text(encoding="utf-8") for f in PROGRAMS} | {"docs/city/voice-sliders.json": (CITY / "voice-sliders.json").read_text(encoding="utf-8")}
    data = base64.b64encode(zlib.compress(json.dumps(files, ensure_ascii=False).encode(), 9)).decode()
    d, me = folder / name, "@me"          # (whose it is, is filled in as it is sent)
    d.mkdir(parents=True, exist_ok=True)
    (d / "run.py").write_text(f"DATA = {data!r}\n" + RUN.replace("@@", f"{seconds}, {kind!r}, {name.split('-')[-1]!r}", 1), encoding="utf-8")
    (d / "kernel-metadata.json").write_text(json.dumps({"id": f"{me}/{name}", "title": name, "code_file": "run.py", "language": "python", "kernel_type": "script", "is_private": "true",
                                                       "enable_gpu": "true", "enable_internet": "true", "dataset_sources": [], "competition_sources": [], "kernel_sources": [f"{me}/{s}" for s in sources], "model_sources": []}))
    print(len(data) // 1024, "KB in", d)
    if send_:
        send(folder, name, seconds)


def send(folder, name, seconds=None):
    d = folder / name
    meta = d / "kernel-metadata.json"
    seconds = seconds or int((d / "run.py").read_text(encoding="utf-8").split("T0, LIMIT, KIND, TAG = time.time(), ", 1)[1].split(",", 1)[0])
    meta.write_text(meta.read_text().replace("@me/", f"{user()}/"))
    words = cli("kernels", "push", "-p", str(d), "-t", str(seconds + 600), "--accelerator", "NvidiaTeslaT4")
    known = json.loads((folder / "jobs-sent.json").read_text()) if (folder / "jobs-sent.json").exists() else {}
    known[name] = {"at": time.time(), "said": words[-300:]}
    (folder / "jobs-sent.json").write_text(json.dumps(known, indent=1))
    print("->", words.strip().splitlines()[-1] if words.strip() else "")


def fetch(folder, only=None):
    have = set(json.loads((folder / "have.json").read_text())) if (folder / "have.json").exists() else set()
    for name in json.loads((folder / "jobs-sent.json").read_text()):
        if (only and name != only) or (folder / name / "taken").exists():
            continue
        got = folder / name
        cli("kernels", "output", f"{user()}/{name}", "-p", str(got), "-o", "-q", "--file-pattern", r"(packs|refs|sample-flac)\.tar|sample.*\.(mp3|txt)|made\.jsonl|\.log", timeout=3600)
        if (got / "packs.tar").exists():
            subprocess.run(["tar", "xf", str(got / "packs.tar"), "-C", str(got)], check=True)
            (got / "packs.tar").unlink()
            packs = json.loads((got / "packs" / "packs.json").read_text())
            have |= {f"{p['voice']}|{i}" for p in packs for i in p["ids"]}
            (folder / "have.json").write_text(json.dumps(sorted(have)))
            print(name, sum(len(p["ids"]) for p in packs), "clips in", len(packs), "packs")
        elif not (got / "refs.tar").exists():
            print(name, "nothing yet")
            continue
        (got / "taken").write_text(str(time.time()))


def strangers(folder, tries=6, under=.5):
    """The lines whose clip is nearer to somebody else, to be said ``tries`` times; and every line of a voice's mood that is mostly somebody else's (told how, from the calm clip)."""
    table, last, by = json.loads((CITY / "voice-sliders.json").read_text())["moments"], {}, {}
    for part in sorted(folder.glob("*/taken"), key=lambda p: p.stat().st_mtime):
        if (part.parent / "packs").exists() and (part.parent / "made.jsonl").exists():
            last |= {(q["v"], q["id"]): q for q in map(json.loads, open(part.parent / "made.jsonl")) if q.get("use")}
    ref = lambda q: table[q["m"]].get("ref", q["m"])          # noqa: E731
    for q in last.values():
        if "as" in q:
            by.setdefault((q["v"], ref(q)), []).append(q["as"] == q["v"])
    lost = {k for k, l in by.items() if len(l) > 3 and sum(l) / len(l) < under}
    print("told how from now on:", ", ".join(".".join(k) for k in sorted(lost)))
    out = []
    for j in jobs(folder)[0]:
        q = last.get((j["voice"], j["id"]))
        if q and (q.get("as", j["voice"]) != j["voice"] or (j["voice"], ref(q)) in lost and q.get("as") != j["voice"]):
            out.append({**j, "tries": tries, "told": (j["voice"], ref(q)) in lost, "like": q.get("like", 0)})
    return out


def index(folder):
    """Every part's packs under one roof, each line once in a voice."""
    out, packs, seen = folder / "packs", [], set()
    out.mkdir(exist_ok=True)
    parts = sorted(folder.glob("*/packs/packs.json"), key=lambda p: (p.parents[1] / "taken").stat().st_mtime)
    for n, part in enumerate(parts):
        later = {f"{p['voice']}|{i}" for q in parts[n + 1:] for p in json.loads(q.read_text()) for i in p["ids"]}
        not_good = set(json.loads((part.parents[1] / "again.json").read_text())) if (part.parents[1] / "again.json").exists() else set()
        not_good &= later          # (a clip that ends a little short is better than none)
        not_good |= {f"{p['voice']}|{i}" for q in parts[n + 1:] if (q.parents[1] / "better").exists() for p in json.loads(q.read_text()) for i in p["ids"]}
        for p in json.loads(part.read_text()):
            keep = [k for k, i in enumerate(p["ids"]) if (p["voice"], i) not in seen and f"{p['voice']}|{i}" not in not_good]
            if not keep:
                continue
            if len(keep) < len(p["ids"]):
                m = p["moments"]
                p = {**p, "ids": [p["ids"][k] for k in keep], "at": [x for k in keep for x in p["at"][2 * k:2 * k + 2]], "moments": m if isinstance(m, str) else [m[k] for k in keep]}
            seen |= {(p["voice"], i) for i in p["ids"]}
            for ext in ("webm", "json"):
                if (part.parent / f"{p['name']}.{ext}").exists():
                    (part.parent / f"{p['name']}.{ext}").rename(out / f"{p['name']}.{ext}")
            packs.append(p)
    table = json.loads((CITY / "voice-sliders.json").read_text())
    own = {k: {q: x for q, x in v.items() if q != "say"} for k, v in table["voices"].items()}
    moments = {k: {q: x for q, x in v.items() if q not in ("say", "run")} for k, v in table["moments"].items()}
    head = {"version": 2, "own": True, "jaw_fps": 25, "limits": table["limits"], "after": table["after"], "live": table["live"], "voices": own, "moments": moments}
    (out / "npc-voices.json").write_text(json.dumps({**head, "packs": packs}, separators=(",", ":")) + "\n")
    print(len(seen), "clips,", len({i for _, i in seen}), "lines,", len(packs), "packs,", round(sum(f.stat().st_size for f in out.iterdir()) / 1e6), "MB")


if __name__ == "__main__":
    do, where, *rest = sys.argv[1:]
    where = Path(where)
    where.mkdir(parents=True, exist_ok=True)
    if do == "people":
        all_, left = jobs(where)
        need = sorted({(j["voice"], j["moment"]) for j in all_})
        few = tests(left)
        push(where, rest[0], "people", {"AT/need.json": json.dumps(need), "AT/jobs.json": json.dumps(few, ensure_ascii=False)}, int(float(rest[1] if len(rest) > 1 else 1.5) * 3600))
    elif do == "ways":          # (these moods both ways for everybody, the better one kept, and measured on other lines)
        all_, moods = jobs(where)[0], rest[3].split(",")
        few = [j for j in tests(all_) if j["moment"] in moods and j["voice"] not in SETTLED]
        check = [j for j in tests(all_, 6) if j["moment"] in moods]
        print(len(few), "lines, twice, then", len(check))
        push(where, rest[0], "remake", {"AT/need.json": "[]", "AT/redo.json": "[]", "AT/jobs.json": json.dumps(few, ensure_ascii=False), "AT/check.json": json.dumps(check, ensure_ascii=False)}, int(float(rest[2]) * 3600), rest[1].split(","))
    elif do == "record":
        hours, passes = float(rest[2]) if len(rest) > 2 else 1.0, int(rest[3]) if len(rest) > 3 else 3
        # (What a part still away was given is left to it, so two may wait at once; what it does not make comes back here.)
        away = set()
        for name in json.loads((where / "jobs-sent.json").read_text()):
            if (where / name / "given.json").exists() and not (where / name / "taken").exists():
                away |= set(json.loads((where / name / "given.json").read_text()))
        left = [j for j in jobs(where, passes)[1] if f"{j['voice']}|{j['id']}" not in away][:int(hours * 8000)]          # (what an hour makes)
        (where / rest[0]).mkdir(exist_ok=True)
        push(where, rest[0], "record", {"AT/jobs.json": json.dumps(left, ensure_ascii=False)}, int(hours * 3600), rest[1].split(","))
        (where / rest[0] / "given.json").write_text(json.dumps([f"{j['voice']}|{j['id']}" for j in left]))
        print(len(left), "clips given;", len(away), "with parts still away")
    elif do == "prepare":
        hours, passes = float(rest[2]) if len(rest) > 2 else 1.0, int(rest[3]) if len(rest) > 3 else 2
        left = jobs(where, passes, only=rest[4] if len(rest) > 4 else "short")[1][:int(hours * 8000)]
        push(where, rest[0], "record", {"AT/jobs.json": json.dumps(left, ensure_ascii=False)}, int(hours * 3600), rest[1].split(","), send_=False)
        (where / rest[0] / "given.json").write_text(json.dumps([f"{j['voice']}|{j['id']}" for j in left]))
        print(len(left), "clips prepared; nothing was sent")
    elif do == "send":
        send(where, rest[0])
    elif do == "better":
        few = strangers(where)
        print(len(few), "lines came out as somebody else")
        push(where, rest[0], "better", {"AT/jobs.json": json.dumps(few, ensure_ascii=False)}, int(float(rest[2]) * 3600), rest[1].split(","))
        (where / rest[0] / "better").touch()          # (what it holds counts, not the clip before)
    elif do == "fetch":
        fetch(where, *rest)
    elif do == "index":
        index(where)
    else:
        for name in json.loads((where / "jobs-sent.json").read_text()):
            print(name, cli("kernels", "status", f"{user()}/{name}").strip()[-60:])
