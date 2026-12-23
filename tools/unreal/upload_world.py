#!/usr/bin/env python3
"""Publish a world to the public store: the app's packed world, or Unreal's own tiles.

    python3 tools/unreal/upload_world.py <packed dir> [--name marina] [--dry-run]
    python3 tools/unreal/upload_world.py <export dir> --unreal [--name marina] [--dry-run]

``--unreal`` publishes an export as the importer reads it (merge_exports.py makes one of batches):
each file once, under its own hash (``world/<name>-unreal/blobs/<sha256>``, skipped when the store
has it already), and ``<version>/files.json`` listing every file's path, size and sha256, which
fetch_world.py checks each download against. A new version uploads only what changed, and a
project that has the old one downloads only that. This is what lets an Unreal project with no
copy of this repository install the world (the Kerbside plugin's "Install the Marina").

Uploads every file under ``world/<name>/<version>/`` (version: the first 12 hex of the packed
manifest's sha256, so a device holding an older download never mixes its tiles with a newer
export's) and then ``world/<name>/latest.json`` pointing at it, which docs/world.html reads first.
The site serves the store at /store/ (vercel.json rewrite). Needs KERBSIDE_PUBLIC_STORE and the
public bucket's keys (cloud/config/controller.env).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))

TYPES = {".glb": "model/gltf-binary", ".json": "application/json"}
#: A version's files never change (its folder is its manifest's hash): kept a year. The pointer
#: is read fresh.
IMMUTABLE = "public, max-age=31536000, immutable"
FRESH = "no-cache"


def plan(packed: Path, name: str) -> tuple[str, list[tuple[str, Path, str, str]], dict]:
    """(version, [(key, path, content type, cache control)...], pointer) for a packed world."""
    manifest = packed / "manifest.json"
    version = hashlib.sha256(manifest.read_bytes()).hexdigest()[:12]
    files = []
    for path in sorted(p for p in packed.rglob("*") if p.is_file()):
        rel = path.relative_to(packed).as_posix()
        if path.suffix not in TYPES:
            continue
        files.append((f"world/{name}/{version}/{rel}", path, TYPES[path.suffix], IMMUTABLE))
    data = json.loads(manifest.read_text())
    pointer = {"schema": "kerbside.downloaded_world_pointer/1", "version": version, "base": f"{version}/",
               "title": data.get("title"), "tiles": len(data.get("tiles", [])), "bytes": data.get("bytes"),
               "exported_at": data.get("exported_at")}
    return version, files, pointer


def _tile_files(tile: dict) -> list[str]:
    names = [tile["file"]]
    for key in ("rooms", "extras", "grass", "lines", "doors"):
        part = tile.get(key)
        if isinstance(part, dict) and part.get("file"):
            names += [part["file"], *part.get("leaves", [])]
    return names


def plan_unreal(export: Path, name: str) -> tuple[str, list[tuple[str, Path, str, str]], bytes, dict]:
    """(version, files, files.json, pointer) for an Unreal export: what the manifest names, the
    manifest, the lanes and the water; the files list carries every file's size and hash."""
    manifest = export / "manifest.json"
    data = json.loads(manifest.read_text())
    version = hashlib.sha256(manifest.read_bytes()).hexdigest()[:12]
    names = ["manifest.json"] + [n for t in data["tiles"] for n in _tile_files(t)]
    for part in ("lanes", "water"):
        if (data.get(part) or {}).get("file"):
            names.append(data[part]["file"])
    files, index = [], []
    for rel in dict.fromkeys(names):
        path = (export / rel).resolve()
        if not path.is_relative_to(export.resolve()) or not path.is_file():
            raise ValueError(f"{rel}: not a file of the export")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        files.append((f"world/{name}/blobs/{digest}", path, TYPES.get(path.suffix, "application/octet-stream"), IMMUTABLE))
        index.append({"path": rel, "bytes": path.stat().st_size, "sha256": digest})
    listing = json.dumps({"schema": "kerbside.unreal_world_files/1", "version": version, "files": index}).encode()
    pointer = {"schema": "kerbside.unreal_world_pointer/1", "version": version, "base": f"{version}/",
               "files": "files.json", "files_sha256": hashlib.sha256(listing).hexdigest(),
               "bytes": sum(f["bytes"] for f in index), "tiles": len(data["tiles"]),
               "region": data.get("region"), "renderer_sha256": data.get("renderer_sha256")}
    return version, files, listing, pointer


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("packed", type=Path)
    ap.add_argument("--name", default="marina")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--unreal", action="store_true", help="publish an Unreal export (merge_exports.py) for the plugin")
    a = ap.parse_args()
    listing = None
    if a.unreal:
        a.name = a.name if a.name.endswith("-unreal") else a.name + "-unreal"
        version, files, listing, pointer = plan_unreal(a.packed, a.name)
    else:
        version, files, pointer = plan(a.packed, a.name)
    total = sum(p.stat().st_size for _, p, _, _ in files)
    print(f"world/{a.name}/{version}/: {len(files)} files, {total / 1e6:.0f} MB")
    if a.dry_run:
        return
    from smc.cloud.store import open_store
    url = os.environ.get("KERBSIDE_PUBLIC_STORE", "")
    if not url:
        raise SystemExit("KERBSIDE_PUBLIC_STORE is not set (source cloud/config/controller.env)")
    store = open_store(url, role="public")
    skipped = 0
    for i, (key, path, ctype, cache) in enumerate(files, 1):
        if listing is not None and store.head(key) is not None:  # a blob is its hash: already there
            skipped += 1
        else:
            store.put_file(key, path, content_type=ctype, cache_control=cache)
        if i % 10 == 0 or i == len(files):
            print(f"  {i}/{len(files)}")
    if skipped:
        print(f"  {skipped} files already in the store, not sent again")
    if listing is not None:
        store.put(f"world/{a.name}/{version}/files.json", listing, content_type="application/json", cache_control=IMMUTABLE)
    store.put(f"world/{a.name}/latest.json", json.dumps(pointer).encode(), content_type="application/json", cache_control=FRESH)
    print(f"world/{a.name}/latest.json -> {version}")


if __name__ == "__main__":
    main()
