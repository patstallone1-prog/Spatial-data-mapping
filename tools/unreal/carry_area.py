"""Areas imported on a second Mac, carried over into the map of this one as files (docs/147-unreal-parity.md).

Every actor of the city is a file of its own under a random name, so an import on another Mac takes away the area's old actor
files, writes new ones and leaves the rest as they are. No Unreal is needed to bring them over, and none may run.

On the second Mac, on its copy of the project:
    carry_area.py state  <Content> base.json                        once, before the first import there
    carry_area.py state  <Content> before.json                      before each import (the first time: base.json again)
    carry_area.py pack   <Content> before.json <name> out.tar --base base.json --commit <tree's commit>
                                                                    after the import AND its signs and doors
Here, under the heavy lock (lock.mjs):
    carry_area.py put    <Content> <name>.tar --keep <folder>       looks at everything first; then puts in, safe to run again
    carry_area.py settle <Content> <name>.tar --keep <folder> --counted <actors the game counted>    the kept files go
    carry_area.py undo   <Content> <name>.tar --keep <folder>       as it was before
Where a step went over the whole map here after the project was copied (the ground's heights), its changes are made known:
    carry_area.py known  <state before the step> known.json <state after it>          then: put ... --known known.json

Never carried: the map file itself, and the ocean (OCEAN below), which every import writes again without a change of its own.
Runs with the Python every Mac has (3.9).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
from collections import Counter
from pathlib import Path

RUNTIME = "KerbsideRuntime"
#: The water's own actor in City_r1223d: written again by every import, the same thing on both Macs.
OCEAN = "2/1K/BN572RFESHGG94JQN5K1NL.uasset"
LOCK = Path("/tmp/kerbside-heavy.lock/owner.json")


class Stop(Exception):
    """Something is not as it has to be; nothing has been touched unless the text says so."""


def sha(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for part in iter(lambda: f.read(1 << 20), b""):
            h.update(part)
    return h.hexdigest()


def kind(rel: str, map_name: str) -> str:
    """actor | object (the map's folders in the outliner) | map | model (this map's areas) | shared."""
    if rel.startswith(f"__ExternalActors__/{RUNTIME}/Maps/{map_name}/"):
        return "actor"
    if rel.startswith(f"__ExternalObjects__/{RUNTIME}/Maps/{map_name}/"):
        return "object"
    if rel.startswith(f"{RUNTIME}/Maps/"):
        return "map"
    return "model" if rel.startswith(f"{RUNTIME}/Tiles/{map_name}/") else "shared"


def files(content: Path, map_name: str):
    for top in (f"__ExternalActors__/{RUNTIME}/Maps/{map_name}", f"__ExternalObjects__/{RUNTIME}/Maps/{map_name}", RUNTIME):
        for folder, _, names in os.walk(content / top, followlinks=True):
            for name in names:
                if not name.startswith("."):
                    path = Path(folder) / name
                    yield path.relative_to(content).as_posix(), path


def state(content: Path, map_name: str) -> dict:
    """Every file as it is now. The actors by their contents: put asks for them here before it takes one away."""
    out = {}
    for rel, path in files(content, map_name):
        s = path.stat()
        out[rel] = [s.st_size, s.st_mtime_ns, sha(path) if kind(rel, map_name) in ("actor", "object") else None]
    if not any(kind(rel, map_name) == "actor" for rel in out):
        raise Stop(f"no actors of {map_name} in {content}")
    return {"map": map_name, "files": out}


def of_patch(rel: str, map_name: str, name: str) -> bool:
    """In a folder this patch made: Tiles/<map>/<something>_<name>/..."""
    return rel.split("/")[3].endswith(f"_{name}") and kind(rel, map_name) == "model"


def pack(content: Path, before: dict, base: dict, name: str, out: Path, commit: str) -> dict:
    if not re.fullmatch(r"[A-Za-z0-9]+", name):
        raise Stop(f"a patch name of letters and digits, please: {name!r}")
    map_name, was, first = before["map"], before["files"], base["files"]
    now = {rel: path for rel, path in files(content, map_name)}
    add, gone, left, wrong = {}, {}, Counter(), []
    for rel, path in sorted(now.items()):
        k, s = kind(rel, map_name), path.stat()
        # (Shared files of an area carried before this one go along again: this one may stand on them.)
        old = was.get(rel) if k != "shared" else first.get(rel)
        if old is None:
            if k == "map" or (k == "model" and not of_patch(rel, map_name, name)):
                wrong.append(f"new, and not of {name}: {rel}")
            else:
                add[rel] = {"kind": k, "bytes": s.st_size, "sha256": sha(path)}
        elif [s.st_size, s.st_mtime_ns] != old[:2] and (old[2] is None or sha(path) != old[2]):
            if k in ("map", "shared") or rel.endswith("/" + OCEAN):
                left["the map file" if k == "map" else "the ocean's actor" if k == "actor" else "/".join(rel.split("/")[:3])] += 1
            else:
                wrong.append(f"changed in its place: {rel}")
    for rel, old in was.items():
        if rel not in now:
            if kind(rel, map_name) in ("actor", "object") and not rel.endswith("/" + OCEAN):
                if first.get(rel, old)[2] != old[2] or rel not in first:
                    wrong.append(f"taken away, and made on this Mac: {rel}")
                gone[rel] = {"bytes": old[0], "sha256": old[2]}
            else:
                wrong.append(f"gone: {rel}")
    if wrong:
        raise Stop(f"{len(wrong)} files are not what one import does:\n  " + "\n  ".join(wrong[:12]))
    count = Counter(v["kind"] for v in add.values())
    if not count["actor"] or not count["model"]:
        raise Stop(f"nothing of {name} here: {dict(count)}")
    m = {"schema": 1, "name": name, "map": map_name, "commit": commit, "add": add, "delete": gone, "left": dict(left),
         "counts": {**count, "deleted": len(gone), "bytes": sum(v["bytes"] for v in add.values())}}
    part = out.with_name(out.name + ".part")
    with tarfile.open(part, "w") as t:
        head = part.with_name(part.name + ".json")
        head.write_text(json.dumps(m))
        t.add(head, "pack.json")
        head.unlink()
        for rel in add:
            t.add(now[rel].resolve(), "files/" + rel, recursive=False)
    os.replace(part, out)
    return m


def running() -> list:
    """The process ids of every Unreal that runs."""
    r = subprocess.run(["pgrep", "-x", "UnrealEditor|UnrealEditor-Cmd|UnrealEditor-Mac.*"], capture_output=True, text=True)
    return r.stdout.split()


def lock_is_mine() -> bool:
    """Started by the command that holds the heavy lock."""
    try:
        owner, pid = int(json.loads(LOCK.read_text())["pid"]), os.getpid()
    except (OSError, ValueError, KeyError):
        return False
    while pid > 1:
        if pid == owner:
            return True
        pid = int(subprocess.run(["ps", "-o", "ppid=", "-p", str(pid)], capture_output=True, text=True).stdout.strip() or 0)
    return False


def allowed(content: Path) -> None:
    # (A folder beside no project is a trial of files: no lock, no Unreal to ask after.)
    if not any(content.resolve().parent.glob("*.uproject")):
        return
    if not lock_is_mine():
        raise Stop("not under the heavy lock: start it through lock.mjs")
    if running():
        raise Stop(f"Unreal runs ({' '.join(running())})")


class Pack:
    def __init__(self, path: Path):
        self.tar = tarfile.open(path, "r:")
        self.members = {t.name: t for t in self.tar.getmembers() if t.isfile()}
        if len(self.members) != len(self.tar.getmembers()):
            raise Stop("the pack holds something that is no plain file")
        self.m = json.loads(self.tar.extractfile(self.members["pack.json"]).read())
        map_name, name = self.m["map"], self.m["name"]
        for rel in [*self.m["add"], *self.m["delete"]]:
            k = kind(rel, map_name)
            if rel.startswith("/") or ".." in rel.split("/") or not re.match(r"(__External(Actors|Objects)__|KerbsideRuntime)/", rel) \
                    or k == "map" or (k == "model" and not of_patch(rel, map_name, name)) or rel.endswith("/" + OCEAN):
                raise Stop(f"the pack may not carry {rel}")
        if any(kind(rel, map_name) not in ("actor", "object") for rel in self.m["delete"]):
            raise Stop("the pack may take away nothing but actors")
        if {"files/" + rel for rel in self.m["add"]} | {"pack.json"} != set(self.members):
            raise Stop("the pack's list and its files are not the same")

    def write(self, rel: str, to) -> None:
        h, f = hashlib.sha256(), self.tar.extractfile(self.members["files/" + rel])
        for part in iter(lambda: f.read(1 << 20), b""):
            h.update(part)
            if to is not None:
                to.write(part)
        if h.hexdigest() != self.m["add"][rel]["sha256"]:
            raise Stop(f"damaged in the pack: {rel}")


def same(path: Path, want: dict) -> bool:
    return path.is_file() and path.stat().st_size == want["bytes"] and sha(path) == want["sha256"]


def bare(gone: Path) -> None:
    """The folder of a file that went, where it was the last in it."""
    if gone.parent.is_dir() and not os.listdir(gone.parent):
        os.rmdir(gone.parent)


def known(before: dict, after: dict) -> dict:
    """What one step here did to the actors that stood: { file: [its hash before, bytes and hash after] }."""
    a, b = before["files"], after["files"]
    if before["map"] != after["map"]:
        raise Stop("two records of different maps")
    # (An actor the step took away is not in it: an area that is to take that one up itself is stopped at it, no other.)
    return {rel: [a[rel][2], b[rel][0], b[rel][2]] for rel in a if a[rel][2] and rel in b and a[rel][2] != b[rel][2]}


def as_here(content: Path, delete: dict, steps: dict) -> dict:
    """The delete list with the hashes the files have HERE where a known step changed them from what the second Mac had."""
    out = {}
    for rel, want in delete.items():
        k = steps.get(rel)
        out[rel] = {"bytes": k[1], "sha256": k[2]} if k and k[0] == want["sha256"] and same(content / rel, {"bytes": k[1], "sha256": k[2]}) else want
    return out


def note(path: Path, data: dict) -> None:
    part = path.with_name(path.name + ".part")
    with open(part, "w") as f:
        f.write(json.dumps(data))
        f.flush()
        os.fsync(f.fileno())
    os.replace(part, path)


def actors(content: Path, map_name: str) -> int:
    return sum(kind(rel, map_name) == "actor" for rel, _ in files(content, map_name))


def look(content: Path, p: Pack, kept: Path, journal: dict, ours_stay: list) -> list:
    """Everything put needs to be so, before it touches anything -> the shared files of ours that stay instead of the pack's."""
    m, wrong, stay = p.m, [], []
    for rel, want in m["delete"].items():
        here = content / rel
        if here.is_file():
            if not same(here, want):
                wrong.append(f"to be taken away, but it has changed here: {rel}")
        elif not (journal and same(kept / rel, want)):
            wrong.append(f"to be taken away, but it is not here: {rel}")
    for rel, want in m["add"].items():
        here = content / rel
        if here.exists() and not same(here, want):
            if want["kind"] == "shared" and any(rel.startswith(f) for f in ours_stay):
                stay.append(rel)
            else:
                wrong.append(f"here already, with other contents: {rel}")
    for folder in {"/".join(rel.split("/")[:4]) for rel, v in m["add"].items() if v["kind"] == "model"}:
        for f in (content / folder).rglob("*") if (content / folder).is_dir() else []:
            if f.is_file() and not f.name.startswith(".") and f.relative_to(content).as_posix() not in m["add"]:
                wrong.append(f"of this patch name, but not in the pack: {f.relative_to(content).as_posix()}")
    if wrong:
        raise Stop(f"{len(wrong)} files are not as the second Mac found or left them; nothing touched now:\n  " + "\n  ".join(wrong[:20]))
    for rel in m["add"]:
        p.write(rel, None)
    return stay


def put(content: Path, path: Path, keep: Path, ours_stay: list, stop_after=None, steps=None) -> str:
    allowed(content)
    p = Pack(path)
    m, home = p.m, keep / p.m["name"]
    kept, book = home / "replaced", home / "journal.json"
    j = json.loads(book.read_text()) if book.exists() else {}
    whole = hashlib.sha256(json.dumps(m, sort_keys=True).encode()).hexdigest()
    if j and j["pack"] != whole:
        raise Stop(f"another pack of the name {m['name']} was put in before")
    if j.get("step") == "undone":
        j = {}
    if j.get("step") in ("in", "settled"):
        bad = [rel for rel, w in m["add"].items() if rel not in j["ours"] and not same(content / rel, w)] + [rel for rel in m["delete"] if (content / rel).exists()]
        if bad:
            raise Stop(f"{m['name']} was put in, but {len(bad)} of its files are not so any more, such as {bad[0]}")
        return f"{m['name']} is in already"
    m["delete"] = j.get("delete") or as_here(content, m["delete"], steps or {})
    ours = look(content, p, kept, j, ours_stay)
    room = [shutil.disk_usage(next(f for f in (d, *d.parents) if f.exists())).free for d in (content, keep.resolve())]
    if room[0] < m["counts"]["bytes"] + 2e9 or room[1] < sum(v["bytes"] for v in m["delete"].values()) + 1e9:
        raise Stop(f"too little room: {room[0] / 1e9:.1f} GB for the project, {room[1] / 1e9:.1f} GB for what it replaces")
    if not j:
        shutil.rmtree(kept, ignore_errors=True)
        kept.mkdir(parents=True)
        j = {"pack": whole, "step": "started", "ours": ours, "delete": m["delete"], "made": [rel for rel in m["add"] if not (content / rel).exists()],
             "actors_before": actors(content, m["map"])}
        note(book, j)
    left = [stop_after] if stop_after is not None else None      # (for the test: broken off after so many files)

    def tick():
        if left is not None:
            left[0] -= 1
            if left[0] < 0:
                raise KeyboardInterrupt
    # What goes away is kept first, all of it, and looked at again.
    for rel, want in m["delete"].items():
        if not same(kept / rel, want):
            (kept / rel).parent.mkdir(parents=True, exist_ok=True)
            tick()
            shutil.copyfile(content / rel, kept / rel)
            if not same(kept / rel, want):
                raise Stop(f"could not be kept: {rel}; the map is as it was")
    # The models and looks before the actors that stand on them.
    for rel in sorted((r for r in m["add"] if r not in j["ours"]), key=lambda r: ("shared", "model", "object", "actor").index(m["add"][r]["kind"])):
        here = content / rel
        if here.exists():
            continue
        here.parent.mkdir(parents=True, exist_ok=True)
        part = here.with_name("." + here.name + ".carry")
        with open(part, "wb") as f:
            p.write(rel, f)
        tick()
        os.replace(part, here)
    for rel in m["delete"]:
        if (content / rel).exists():
            tick()
            (content / rel).unlink()
            bare(content / rel)
    n = actors(content, m["map"])
    made = sum(m["add"][rel]["kind"] == "actor" for rel in j["made"])
    went = sum(kind(rel, m["map"]) == "actor" for rel in m["delete"])
    if n != j["actors_before"] - went + made:
        raise Stop(f"put in, but {n} actor files instead of {j['actors_before']} - {went} + {made}: undo it")
    note(book, {**j, "step": "in", "actors_now": n})
    return f"{m['name']} is in: {went} actors away, {made} new, {n} in the map; {len(ours)} looks of ours kept. What went is in {kept}"


def undo(content: Path, path: Path, keep: Path) -> str:
    allowed(content)
    p = Pack(path)
    m, home = p.m, keep / p.m["name"]
    kept, book = home / "replaced", home / "journal.json"
    j = json.loads(book.read_text()) if book.exists() else {}
    if j.get("step") not in ("started", "in"):
        raise Stop(f"nothing to undo: {j.get('step') or 'never put in'}")
    m["delete"] = j.get("delete") or m["delete"]
    mine = [rel for rel in j["made"] if m["add"][rel]["kind"] != "shared"]
    bad = [rel for rel in mine if (content / rel).exists() and not same(content / rel, m["add"][rel])]
    bad += [rel for rel, w in m["delete"].items() if not same(content / rel, w) and ((content / rel).exists() or not same(kept / rel, w))]
    if bad:
        raise Stop(f"{len(bad)} files have changed since; nothing touched:\n  " + "\n  ".join(bad[:20]))
    for rel in m["delete"]:
        if not (content / rel).exists():
            (content / rel).parent.mkdir(parents=True, exist_ok=True)
            part = (content / rel).with_name("." + Path(rel).name + ".carry")
            shutil.copyfile(kept / rel, part)
            os.replace(part, content / rel)
    for rel in j["made"]:
        for f in ([content / rel] if rel in mine else []) + [(content / rel).with_name("." + Path(rel).name + ".carry")]:
            if f.exists():
                f.unlink()
        bare(content / rel)
    for folder in {"/".join(rel.split("/")[:4]) for rel in mine if m["add"][rel]["kind"] == "model"}:
        for d, _, _ in sorted(os.walk(content / folder), key=lambda x: -len(x[0])):
            if not os.listdir(d):
                os.rmdir(d)
    n = actors(content, m["map"])
    if n != j["actors_before"]:
        raise Stop(f"undone, but {n} actor files instead of {j['actors_before']}")
    note(book, {**j, "step": "undone"})
    return f"{m['name']} is out again: {n} actors as before (its shared looks stay, nothing asks for them)"


def settle(content: Path, path: Path, keep: Path, counted: int) -> str:
    allowed(content)
    m = Pack(path).m
    home = keep / m["name"]
    j = json.loads((home / "journal.json").read_text())
    if j["step"] == "settled":
        return "settled already"
    if j["step"] != "in" or counted != m["counts"]["actor"]:
        raise Stop(f"step {j['step']}, {counted} actors counted, {m['counts']['actor']} brought: what was replaced is kept")
    note(home / "journal.json", {**j, "step": "settled"})
    shutil.rmtree(home / "replaced")
    return f"{m['name']} is settled"


def main() -> None:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("do", choices=("state", "pack", "put", "undo", "settle", "known"))
    a.add_argument("content", type=Path)
    a.add_argument("file", type=Path)
    a.add_argument("name", nargs="?")
    a.add_argument("out", nargs="?", type=Path)
    a.add_argument("--map", default="City_r1223d")
    a.add_argument("--base", type=Path)
    a.add_argument("--commit", default="")
    a.add_argument("--keep", type=Path)
    a.add_argument("--known", type=Path, action="append", default=[], help="what a step over the whole map changed here since the copy (known)")
    a.add_argument("--counted", type=int, default=-1)
    a.add_argument("--ours-stay", action="append", default=[], help="a shared folder whose files of ours stay where the pack has others of the same name (never written over)")
    q = a.parse_args()
    try:
        if q.do == "state":
            s = state(q.content, q.map)
            q.file.write_text(json.dumps(s))
            print(f"{len(s['files'])} files noted")
        elif q.do == "pack":
            if not (q.name and q.out and q.base):
                a.error("pack <Content> before.json <name> out.tar --base base.json")
            m = pack(q.content, json.loads(q.file.read_text()), json.loads(q.base.read_text()), q.name, q.out, q.commit)
            print(json.dumps({"counts": m["counts"], "left where they are": m["left"], "sha256": sha(q.out)}))
        elif q.do == "known":
            if not q.name:
                a.error("known <state before> known.json <state after>")
            k = known(json.loads(q.content.read_text()), json.loads(Path(q.name).read_text()))
            q.file.write_text(json.dumps(k))
            print(f"{len(k)} actors changed in their place")
        elif not q.keep:
            a.error(f"{q.do} needs --keep <folder>")
        else:
            steps = {rel: k for f in q.known for rel, k in json.loads(f.read_text()).items()}
            print(put(q.content, q.file, q.keep, q.ours_stay, None, steps) if q.do == "put" else undo(q.content, q.file, q.keep) if q.do == "undo" else settle(q.content, q.file, q.keep, q.counted))
    except Stop as why:
        sys.exit(f"STOPPED: {why}")


if __name__ == "__main__":
    main()
