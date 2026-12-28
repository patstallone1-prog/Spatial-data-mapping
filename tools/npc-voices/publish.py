#!/usr/bin/env python3
"""Put the recorded packs in the public store, and say in npc-voices.json where they are (docs/163).

    publish.py --packs FOLDER --masters FOLDER s3://bucket
    publish.py --packs FOLDER --masters FOLDER             (nothing leaves this machine)
    publish.py --packs FOLDER s3://bucket                  (the invented voices, docs/185: no masters are kept here)
    publish.py --packs FOLDER --page-only s3://bucket      (without Unreal's samples: the index says so, ``ul: false``)
    publish.py --packs FOLDER --first 1 s3://bucket        (a pack to try the store with; the index is left alone)

Without a store the packs are made ready for the live sidecar here (server/live/voices.mjs), and the
lines nobody else can hear yet are listed in npc-voices-waiting.json, by voice. Publishing empties it.

Beside each pack the page plays (Opus in WebM, its timing in JSON) goes the same sound as Unreal
takes it: ``<pack>.ul``, eight-bit mu-law, 24,000 samples a second and nothing else, so a line is a
range of bytes the live sidecar can ask for (server/live/serve.mjs voice) with no decoder in the
game. The folder in the store is named for what is in it, so an old page keeps its own packs.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import wave
from concurrent import futures
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
INDEX = ROOT / "docs/city/npc-voices.json"
WAITING = ROOT / "docs/city/npc-voices-waiting.json"
LARGEST = 300_000  # (bytes of one index file)
RATE = 24_000
GAP = int(0.15 * RATE)  # (between lines: voice.py pack)
MIME = {".webm": "audio/webm", ".json": "application/json", ".ul": "application/octet-stream"}


def mulaw(samples: np.ndarray) -> bytes:
    """16-bit samples as G.711 mu-law."""
    x = samples.astype(np.int32)
    sign = np.where(x < 0, 0x80, 0)
    size = np.minimum(np.abs(x), 32635) + 0x84
    power = np.floor(np.log2(size)).astype(np.int32) - 7
    return (~(sign | (power << 4) | ((size >> (power + 3)) & 0x0F)) & 0xFF).astype(np.uint8).tobytes()


def samples_of(path: Path) -> np.ndarray:
    with wave.open(str(path)) as f:
        if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (RATE, 1, 2):
            raise ValueError(f"{path}: not 24 kHz mono 16-bit")
        return np.frombuffer(f.readframes(f.getnframes()), dtype="<i2")


def ul_pack(pack: dict, masters: Path) -> bytes:
    """A pack's lines end to end as voice.py laid them, every start where its index says."""
    parts, at = [], 0
    for n, ident in enumerate(pack["ids"]):
        if abs(at / RATE - pack["at"][2 * n]) > 0.002:
            raise ValueError(f"{pack['name']}: {ident} starts at {at / RATE:.3f}, not {pack['at'][2 * n]}")
        sound = samples_of(masters / pack["voice"] / f"{ident}.wav")
        parts += [mulaw(sound), b"\xff" * GAP]
        at += len(sound) + GAP
    return b"".join(parts)


def ul_of(webm: Path, pack: dict) -> bytes:
    """The same from the page's own file, where the masters are elsewhere: as long as its index says, or it is refused."""
    ffmpeg = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
    out = subprocess.run([ffmpeg, "-v", "error", "-i", str(webm), "-ac", "1", "-ar", str(RATE), "-f", "mulaw", "-"], capture_output=True, check=True).stdout
    want = round((pack["at"][-2] + pack["at"][-1]) * RATE)
    if len(out) < want - RATE // 50:
        raise ValueError(f"{pack['name']}: {len(out) / RATE:.3f} s of sound, not {want / RATE:.3f}")
    return out


def packs_of(path: Path) -> list[dict]:
    """The packs an index names, its split-off parts' too."""
    index = json.loads(path.read_text())
    return index.get("packs") or [p for part in index["parts"] for p in json.loads((path.parent / part).read_text())["packs"]]


def waiting(recorded: list[dict], published: list[dict]) -> dict[str, list[str]]:
    """Each line recorded and not published: its id, and the voices it waits in."""
    out = {(i, p["voice"]) for p in published for i in p["ids"]}
    left: dict[str, list[str]] = {}
    for ident, voice in sorted({(i, p["voice"]) for p in recorded for i in p["ids"]} - out):
        left.setdefault(ident, []).append(voice)
    return left


def write_index(index: dict, path: Path) -> None:
    """The index as the page takes it: in parts when it is large."""
    for old in path.parent.glob(f"{path.stem}-[0-9]*.json"):
        old.unlink()
    body = json.dumps(index, separators=(",", ":"))
    if len(body) > LARGEST:
        cuts = len(body) // 250_000 + 1
        names = [f"{path.stem}-{i}.json" for i in range(cuts)]
        for i, name in enumerate(names):
            (path.parent / name).write_text(json.dumps({"packs": index["packs"][i::cuts]}, separators=(",", ":")) + "\n")
        body = json.dumps({**{k: v for k, v in index.items() if k != "packs"}, "parts": names}, separators=(",", ":"))
    path.write_text(body + "\n")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("store", nargs="?")
    parser.add_argument("--packs", type=Path, required=True)
    parser.add_argument("--masters", type=Path)
    parser.add_argument("--page-only", action="store_true")
    parser.add_argument("--first", type=int, default=0, metavar="N")
    parser.add_argument("--origin", default="https://djllcgon03ax2.cloudfront.net")
    args = parser.parse_args()
    index = json.loads((args.packs / INDEX.name).read_text())
    packs = index["packs"]
    build = hashlib.sha256(json.dumps(packs, sort_keys=True).encode()).hexdigest()[:12]
    for pack in packs if args.masters else []:
        target = args.packs / f"{pack['name']}.ul"
        if not target.exists() or target.stat().st_mtime < (args.packs / f"{pack['name']}.webm").stat().st_mtime:
            target.write_bytes(ul_pack(pack, args.masters))
    if not args.store and not args.masters:
        print(f"{len(packs)} packs, {sum(len(p['ids']) for p in packs)} clips; nothing to make ready: the sidecar reads the page's files")
        return
    if not args.store:
        left = waiting(packs, packs_of(INDEX))
        WAITING.write_text("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in left.items()) + "\n}\n")
        print(f"{len(packs)} packs ready on this machine; {len(left)} lines wait to be published")
        return
    sys.path.insert(0, str(ROOT / "src"))
    from smc.cloud.store import open_store

    store = open_store(args.store, role="public")
    kinds = [ext for ext in MIME if ext != ".ul" or not args.page_only]
    files = [args.packs / f"{p['name']}{ext}" for p in packs[: args.first or None] for ext in kinds]
    named = {p["name"]: p for p in packs}
    # (Gigabytes over a home line: what has gone is written down, and a second go sends only the rest.)
    note = args.packs / f"sent-{build}.txt"
    gone = set(note.read_text().split()) if note.exists() else set()
    if gone:
        print(f"{len(gone)} files went before; the rest is sent now")

    def put(path: Path) -> int:
        if path.name in gone:
            return 0
        body = path.read_bytes() if args.masters or path.suffix != ".ul" else ul_of(path.with_suffix(".webm"), named[path.stem])
        store.put(f"voices/{build}/{path.name}", body, content_type=MIME[path.suffix], cache_control="public, max-age=31536000, immutable")
        with note.open("a") as f:
            f.write(f"{path.name}\n")
        return len(body)

    with futures.ThreadPoolExecutor(4) as pool:
        total = sum(pool.map(put, files))
    # (The page asks its own site, which passes it on: from the store's own address Chrome gets no cross-origin header, for the
    # "priority" it sends (src/smc/cloud/site.py). The live sidecar has no site, and takes ``origin``.)
    index["base"], index["origin"] = f"/store/voices/{build}/", f"{args.origin}/voices/{build}/"
    if args.first:
        print("\n".join(f"{index['origin']}{f.name}" for f in files))
        return
    if args.page_only:
        index["ul"] = False          # (nobody asks for them: server/live/voices.mjs)
    write_index(index, INDEX)
    WAITING.write_text("{}\n")
    print(f"published {len(packs)} packs, {len(files)} files, {total / 1e6:.0f} MB at {index['origin']}")


if __name__ == "__main__":
    main()
