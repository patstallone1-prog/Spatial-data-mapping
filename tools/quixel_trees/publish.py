"""Put a build of the Megascans street trees (pack.mjs) in the public store, where the page reads it.

    python tools/quixel_trees/publish.py <build folder> --stamp            # print its name
    python tools/quixel_trees/publish.py <build folder> --into <folder>    # lay it out as the store, for KB_STORE_LOCAL
    python tools/quixel_trees/publish.py <build folder> --store s3://bucket

Every file goes under ``trees/<stamp>/``, the stamp a hash of the build, which docs/megascans-trees.mjs
names (MEGASCANS_TREES). The files are cut from Quixel scans under the Fab Standard License: they may
be used inside the game and not handed out, so they go to the store and never into this repository.
``--store`` puts them on the web and needs the owner's word.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from pathlib import Path

TYPES = {".glb": "model/gltf-binary", ".webp": "image/webp", ".json": "application/json"}
FOREVER = "public, max-age=31536000, immutable"
PICTURES = ("leaf", "leaf-n", "bark", "bark-n")


def build_files(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.iterdir() if p.suffix in TYPES and not p.name.startswith("."))


def stamp(folder: Path) -> str:
    digest = hashlib.sha256()
    for name in build_files(folder):
        digest.update(name.encode())
        digest.update((folder / name).read_bytes())
    return digest.hexdigest()[:12]


def check(folder: Path) -> dict:
    """The build is whole: its index, the distant trees, and each kit's model and pictures."""
    files = set(build_files(folder))
    if "trees.json" not in files:
        raise SystemExit(f"{folder} is not a build of tools/quixel_trees/pack.mjs (no trees.json)")
    index = json.loads((folder / "trees.json").read_text())
    want = {"far.glb"}
    for kit in index["kits"]:
        want |= {f"{kit}.glb", *(f"{kit}-{p}.webp" for p in PICTURES)}
    missing = sorted(want - files)
    if missing:
        raise SystemExit(f"{folder}: missing {', '.join(missing)}")
    return index


def lay_out(folder: Path, into: Path) -> Path:
    check(folder)
    at = into / "trees" / stamp(folder)
    at.mkdir(parents=True, exist_ok=True)
    for name in build_files(folder):
        shutil.copy2(folder / name, at / name)
    return at


def publish(folder: Path, store) -> str:
    check(folder)
    prefix = f"trees/{stamp(folder)}"
    # (The index last: a page that finds it finds the rest.)
    for name in sorted(build_files(folder), key=lambda n: n == "trees.json"):
        source = folder / name
        store.put_file(f"{prefix}/{name}", source, content_type=TYPES[source.suffix], cache_control=FOREVER)
    return prefix


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("folder", type=Path)
    p.add_argument("--stamp", action="store_true")
    p.add_argument("--into", type=Path)
    p.add_argument("--store")
    a = p.parse_args()
    if a.into:
        print(lay_out(a.folder, a.into))
    elif a.store:
        from smc.cloud.store import open_store

        print(publish(a.folder, open_store(a.store, role="public")))
    else:
        check(a.folder)
        print(stamp(a.folder))


if __name__ == "__main__":
    main()
