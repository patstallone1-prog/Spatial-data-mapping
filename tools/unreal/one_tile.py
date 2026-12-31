"""One square of a patch as a patch of its own (docs/147-unreal-parity.md): the same files by a second name, its line alone in the list, its edges alone.

An import keeps what every square before it brought in until Unreal ends: the third square of a patch of three went past 10 GB of swap on
a Mac of 16 GB (30 December 2026). One start a square, and the memory is given back between two of them.

    one_tile.py <patch folder> <ix:iz> <out folder>
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from pathlib import Path


def one(patch: Path, key: str, out: Path) -> dict:
    patch = patch.resolve()
    manifest = json.loads((patch / "manifest.json").read_text())
    mine = [t for t in manifest["tiles"] if f"{t['ix']}:{t['iz']}" == key]
    if len(mine) != 1:
        raise ValueError(f"{key} is not in {patch}")
    if out.exists():
        shutil.rmtree(out)          # (second names and a list: the patch keeps its files)
    # (The files themselves by a second name, on one disk: the import takes no path that leads out of its folder, and a symbolic link does.)
    shutil.copytree(patch, out, copy_function=os.link, ignore=lambda at, names: {n for n in names if n.startswith(".") or (Path(at) == patch and n in ("manifest.json", "edges"))})
    # (The edges are laid by what lies in the folder, not by the list: edge_wear_setup.lay.)
    edge = patch / "edges" / f"tile_{key.replace(':', '_')}.glb"
    (out / "edges").mkdir()
    if edge.exists():
        os.link(edge, out / "edges" / edge.name)
    (out / "manifest.json").write_text(json.dumps({**manifest, "tiles": mine}, indent=1) + "\n")
    return mine[0]


if __name__ == "__main__":
    t = one(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]))
    print(f"{t['ix']}:{t['iz']} of {t.get('patch')} in {sys.argv[3]}")
