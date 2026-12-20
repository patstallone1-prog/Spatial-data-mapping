"""Download a published Unreal world (upload_world.py --unreal) and check every byte of it.

    python3 tools/unreal/fetch_world.py [--name marina] [--out <folder>]

Reads ``world/<name>-unreal/latest.json`` from Kerbside's public store, then that version's
``files.json`` (checked against the pointer), then every file it lists into ``<out>/<version>/``,
each from ``blobs/<sha256>``. A file already there with the right size and sha256 is kept, one
the version held before has is taken from it (an update downloads only what changed), a broken
download is resumed where it stopped, and anything that does not match its hash is fetched
again, never imported.
Prints the manifest's path: the importer's ``KERBSIDE_TILE_MANIFEST``.

Standard library only, so it runs in Unreal's own Python (the Kerbside plugin calls ``fetch``).
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import shutil
import ssl
import urllib.error
import urllib.request
from pathlib import Path, PurePosixPath
from typing import Callable

#: Kerbside's public store (docs/asset-map/index.json "origin"); KERBSIDE_STORE_ORIGIN overrides.
STORE = "https://djllcgon03ax2.cloudfront.net"
CHUNK = 1 << 20
AGENT = "Kerbside-Unreal/1"


def _context() -> ssl.SSLContext:
    """A TLS context that verifies. Unreal's bundled Python can lack a certificate store of its own;
    then the system's (macOS, Linux) or certifi's, if installed, are used -- never no checking."""
    ctx = ssl.create_default_context()
    if ctx.get_ca_certs() or ctx.cert_store_stats().get("x509_ca"):
        return ctx
    for cafile in ("/etc/ssl/cert.pem", "/etc/ssl/certs/ca-certificates.crt", "/etc/pki/tls/certs/ca-bundle.crt"):
        if os.path.exists(cafile):
            return ssl.create_default_context(cafile=cafile)
    try:
        import certifi  # type: ignore
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ctx  # Windows: the system store is loaded on demand


def _open(url: str, start: int = 0):
    headers = {"User-Agent": AGENT, "Accept-Encoding": "identity"}
    if start:
        headers["Range"] = f"bytes={start}-"
    return urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60, context=_context())


def _json(url: str) -> tuple[dict, bytes]:
    with _open(url) as r:
        body = r.read()
        if r.headers.get("Content-Encoding", "").lower() == "gzip" or body[:2] == b"\x1f\x8b":
            body = gzip.decompress(body)
    return json.loads(body), body


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(CHUNK), b""):
            h.update(block)
    return h.hexdigest()


def _safe(rel: str) -> PurePosixPath:
    p = PurePosixPath(rel)
    if p.is_absolute() or ".." in p.parts or not p.parts:
        raise ValueError(f"unsafe path in the file list: {rel!r}")
    return p


def _download(url: str, target: Path, want: dict, progress: Callable[[int], None]) -> None:
    """``target`` holding exactly ``want`` (bytes, sha256): resumed from a ``.part`` when possible."""
    part = target.with_name(target.name + ".part")
    have = part.stat().st_size if part.exists() else 0
    if have > want["bytes"]:
        part.unlink()
        have = 0
    for attempt in range(2):
        try:
            with _open(url, have) as r:
                encoded = r.headers.get("Content-Encoding", "").lower() == "gzip"
                resumed = have and r.status == 206 and not encoded
                mode = "ab" if resumed else "wb"
                if not resumed:
                    have = 0
                with part.open(mode) as f:
                    source = gzip.GzipFile(fileobj=r) if encoded else r
                    for block in iter(lambda: source.read(CHUNK), b""):
                        f.write(block)
                        progress(len(block))
            break
        except urllib.error.HTTPError as e:
            if e.code == 416 and attempt == 0:  # the range was past the end: start over
                part.unlink(missing_ok=True)
                have = 0
                continue
            raise
    if part.stat().st_size != want["bytes"] or _sha256(part) != want["sha256"]:
        part.unlink(missing_ok=True)
        raise ValueError(f"{target.name}: the download does not match its published hash; try again")
    os.replace(part, target)


def latest(name: str = "marina", store: str | None = None) -> dict:
    """The published world's pointer: its version, size and tile count, without downloading it."""
    base = (store or os.environ.get("KERBSIDE_STORE_ORIGIN") or STORE).rstrip("/")
    world = f"{name}-unreal" if not name.endswith("-unreal") else name
    pointer, _ = _json(f"{base}/world/{world}/latest.json")
    if pointer.get("schema") != "kerbside.unreal_world_pointer/1":
        raise ValueError(f"{world}: not an Unreal world pointer ({pointer.get('schema')!r})")
    return pointer


def fetch(name: str = "marina", out: Path | str | None = None, *, store: str | None = None,
          progress: Callable[[int, int, str], None] | None = None,
          cancelled: Callable[[], bool] | None = None, keep_old: bool = False) -> Path:
    """Download the published world ``name``; returns its manifest path.

    ``progress(done_bytes, total_bytes, file)`` is called as it goes; ``cancelled()`` returning true
    stops between blocks of work (a partial file is resumed next time). Older versions in ``out``
    are removed once the new one is complete, unless ``keep_old``.
    """
    base = (store or os.environ.get("KERBSIDE_STORE_ORIGIN") or STORE).rstrip("/")
    world = f"{name}-unreal" if not name.endswith("-unreal") else name
    root = Path(out or Path.home() / ".kerbside" / "worlds" / world)
    pointer = latest(world, base)
    version = str(pointer["version"])
    if not version.isalnum():
        raise ValueError("bad version in the pointer")
    listing, raw = _json(f"{base}/world/{world}/{version}/{pointer['files']}")
    if hashlib.sha256(raw).hexdigest() != pointer["files_sha256"]:
        raise ValueError("the file list does not match the pointer; try again")
    files = listing["files"]
    total = sum(f["bytes"] for f in files)
    done = 0
    folder = root / version
    folder.mkdir(parents=True, exist_ok=True)

    def step(n: int, rel: str) -> None:
        nonlocal done
        done += n
        if progress:
            progress(done, total, rel)
        if cancelled and cancelled():
            raise KeyboardInterrupt("cancelled")

    older = [d for d in root.iterdir() if d.is_dir() and d.name != version] if root.exists() else []

    def held(target: Path, rel: PurePosixPath, f: dict) -> bool:
        if target.exists() and target.stat().st_size == f["bytes"] and _sha256(target) == f["sha256"]:
            return True
        for old in older:  # the same file in the version this one replaces
            candidate = old.joinpath(*rel.parts)
            if candidate.is_file() and candidate.stat().st_size == f["bytes"] and _sha256(candidate) == f["sha256"]:
                shutil.copy2(candidate, target)
                return True
        return False

    for f in files:
        rel = _safe(f["path"])
        target = folder.joinpath(*rel.parts)
        target.parent.mkdir(parents=True, exist_ok=True)
        if held(target, rel, f):
            target.with_name(target.name + ".part").unlink(missing_ok=True)  # a download it no longer needs
            step(f["bytes"], f["path"])
            continue
        _download(f"{base}/world/{world}/blobs/{f['sha256']}", target, f, lambda n, p=f["path"]: step(n, p))
    manifest = folder / "manifest.json"
    if not manifest.exists():
        raise ValueError("the world has no manifest.json")
    (folder / ".complete").write_text(json.dumps({"version": version, "files": len(files), "bytes": total}))
    if not keep_old:
        for old in root.iterdir():
            if old.is_dir() and old.name != version:
                shutil.rmtree(old, ignore_errors=True)
    return manifest


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--name", default="marina")
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--store", default=None)
    a = ap.parse_args()
    last = [-1]

    def show(done: int, total: int, _rel: str) -> None:
        pct = int(100 * done / max(total, 1))
        if pct != last[0]:
            last[0] = pct
            print(f"\r{pct:3d}%  {done / 1e6:,.0f} / {total / 1e6:,.0f} MB", end="", flush=True)

    path = fetch(a.name, a.out, store=a.store, progress=show)
    print(f"\n{path}")


if __name__ == "__main__":
    main()
