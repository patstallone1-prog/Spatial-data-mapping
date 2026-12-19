#!/usr/bin/env python3
"""Publish a packed world (pack_world.mjs) to the public store for the app's downloaded world.

    python3 tools/unreal/upload_world.py <packed dir> [--name marina] [--dry-run]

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


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("packed", type=Path)
    ap.add_argument("--name", default="marina")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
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
    for i, (key, path, ctype, cache) in enumerate(files, 1):
        store.put_file(key, path, content_type=ctype, cache_control=cache)
        if i % 10 == 0 or i == len(files):
            print(f"  {i}/{len(files)}")
    store.put(f"world/{a.name}/latest.json", json.dumps(pointer).encode(), content_type="application/json", cache_control=FRESH)
    print(f"world/{a.name}/latest.json -> {version}")


if __name__ == "__main__":
    main()
