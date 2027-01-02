#!/usr/bin/env python3
"""Homes planned and furnished by src/smc/interiors/homes, as plan files.

    PYTHONPATH=src python tools/interiors/make_homes.py --inputs inputs.json --out DIR [id ...] [--jobs 6]
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
import traceback
from multiprocessing import Pool
from pathlib import Path

from smc.interiors.homes.write import house_of

HOMES: dict = {}
OUT = Path(".")


def rounded(v):
    if isinstance(v, float):
        return round(v, 4)
    if isinstance(v, dict):
        return {k: rounded(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [rounded(x) for x in v]
    return v


def one(key):
    try:
        from smc.interiors.homes import furnish

        fill = furnish.furnish
    except ImportError:
        fill = None
    try:
        house = house_of(HOMES[key], fill)
    except Exception:
        return key, traceback.format_exc()[-700:]
    raw = json.dumps(rounded(house), separators=(",", ":")).encode()
    (OUT / f"{HOMES[key]['id']}.json.gz").write_bytes(gzip.compress(raw, 6, mtime=0))
    return key, None


def start(inputs, out):
    global OUT
    HOMES.update(json.loads(Path(inputs).read_text()))
    OUT = Path(out)


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--inputs", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--jobs", type=int, default=5)
    p.add_argument("--every", type=int, default=1)
    p.add_argument("ids", nargs="*")
    a = p.parse_args()
    Path(a.out).mkdir(parents=True, exist_ok=True)
    start(a.inputs, a.out)
    ids = a.ids or [k for k, h in HOMES.items() if h.get("envelope")][:: a.every]
    with Pool(min(a.jobs, len(ids)), start, (a.inputs, a.out)) as pool:
        bad = [(k, e) for k, e in pool.imap_unordered(one, ids, chunksize=2) if e]
    for k, e in bad:
        print(k, e, file=sys.stderr)
    print(f"{len(ids) - len(bad)} homes written, {len(bad)} failed")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())
