"""One Unreal export from several batch exports of a district.

A district too large for one headless build is exported a few tiles at a time
(``export_tiles.mjs --only``), each batch with its own ``manifest.json``. Unreal's importer and the
one-click download take one export. This writes it: every tile once, its files linked (or copied)
from the batch it came from, and one manifest whose counts are the batches' summed.

Batches must come from the same page (``renderer_sha256``) in the same frame, and agree on how
each ground surface is layered; only measured figures (areas, heights, triangle counts) differ.

    python3 tools/unreal/merge_exports.py build/b1 build/b2 build/b3 --out build/unreal-marina
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
from pathlib import Path

# What a ground surface's entry says about the surface itself, which batches must agree on; the
# rest of the entry is measured in that batch's tiles.
LAYERING = ("layer", "archetype", "terrain", "offset", "render_order", "priority")
COUNTS = ("degenerate_dropped", "duplicate_faces_dropped")
GROUND_COUNTS = ("stacked_ground_triangles", "paint_rvt_triangles", "paint_geometry_triangles")


def _files(tile: dict) -> list[str]:
    """Every file of the export a tile names: its mesh, its rooms, its lamps/trees/spots, its grass,
    its street lines, its doors and the leaves they are drawn with."""
    names = [tile["file"]]
    for key in ("rooms", "extras", "grass", "lines", "doors"):
        part = tile.get(key)
        if isinstance(part, dict) and part.get("file"):
            names += [part["file"], *part.get("leaves", [])]
    return names


def _ground_surface(a: dict, b: dict, name: str) -> dict:
    for key in LAYERING:
        if a.get(key) != b.get(key):
            raise ValueError(f"batches layer {name!r} differently ({key}: {a.get(key)!r} vs {b.get(key)!r})")
    out = dict(a)
    area_a, area_b = a.get("area_m2") or 0, b.get("area_m2") or 0
    out["area_m2"] = round(area_a + area_b, 3)
    if area_a + area_b:
        out["up_fraction"] = round(((a.get("up_fraction") or 0) * area_a + (b.get("up_fraction") or 0) * area_b) / (area_a + area_b), 4)
    heights = [h for h in (a.get("height_m"), b.get("height_m")) if h is not None]
    if heights:
        flat = [v for h in heights for v in (h if isinstance(h, list) else [h])]
        out["height_m"] = [min(flat), max(flat)] if any(isinstance(h, list) for h in heights) else max(flat)
    return out


def merge_manifests(manifests: list[dict], across_pages: bool = False) -> dict:
    """The one manifest: tiles in order, each once; surfaces' triangles and the rooms' counts summed.
    ``across_pages``: the batches may be of different pages (tiles added at the city's edge after the
    page moved on); the first's page is the one named, and every page is listed under ``pages``."""
    if not manifests:
        raise ValueError("no exports to merge")
    first = manifests[0]
    for m in manifests[1:]:
        if m["frame"] != first["frame"]:
            raise ValueError("batches are in different frames")
        if m["renderer_sha256"] != first["renderer_sha256"] and not across_pages:
            raise ValueError("batches were exported from different pages; export them again from one")
        if m.get("region") != first.get("region") or m.get("tile_m") != first.get("tile_m"):
            raise ValueError("batches are of different regions or tile sizes")
    out = json.loads(json.dumps(first))
    # A batch's water is traced over its own tiles: trace the merged district's afterwards
    # (export_tiles.mjs --water-only <out>).
    out.pop("water", None)
    seen, tiles = set(), []
    for m in manifests:
        for t in m["tiles"]:
            if t["file"] not in seen:
                seen.add(t["file"])
                tiles.append(t)
    out["tiles"] = sorted(tiles, key=lambda t: (t["iz"], t["ix"]))
    surfaces: dict = {}
    for m in manifests:
        for name, count in m.get("surfaces", {}).items():
            surfaces[name] = surfaces.get(name, 0) + count
    out["surfaces"] = dict(sorted(surfaces.items()))
    # What the surfaces are made of, by id (the same id is the same skin): triangles summed.
    found: dict = {}
    for m in manifests:
        for i, spec in (m.get("skins") or {}).items():
            kept = found.setdefault(i, {**spec, "triangles": 0})
            kept["triangles"] += spec.get("triangles", 0)
    if found:
        out["skins"] = dict(sorted(found.items()))
    for key in COUNTS:
        out[key] = sum(m.get(key, 0) for m in manifests)
    rooms = None
    for m in manifests:
        for k, v in (m.get("rooms") or {}).items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                rooms = rooms or {}
                # The budget is a limit each batch had, not a count.
                rooms[k] = max(rooms.get(k, 0), v) if k == "room_triangles" else rooms.get(k, 0) + v
    out["rooms"] = rooms
    ground = out.get("ground_layers")
    if ground:
        for m in manifests[1:]:
            g = m["ground_layers"]
            for key in ("contract", "catalogue_version", "up", "stack_m"):
                if g.get(key) != ground.get(key):
                    raise ValueError(f"batches' ground layers differ in {key}")
            for key in GROUND_COUNTS:
                ground[key] = ground.get(key, 0) + g.get(key, 0)
            lo, hi = ground["height_m"]
            ground["height_m"] = [min(lo, g["height_m"][0]), max(hi, g["height_m"][1])]
            for name, entry in g["surfaces"].items():
                mine = ground["surfaces"].get(name)
                ground["surfaces"][name] = entry if mine is None else _ground_surface(mine, entry, name)
    out["merged_from"] = len(manifests)
    if across_pages:
        out["pages"] = list(dict.fromkeys(m["renderer_sha256"] for m in manifests))
    return out


def add_tiles(city: Path, more: Path, keys: set[str], out: Path) -> dict:
    """``city``'s export with the tiles ``keys`` ("ix:iz") of a later one, ``more``, laid beside its
    own, and ``more``'s water, which must be traced over both (export_tiles.mjs --water-over)."""
    made = json.loads((more / "manifest.json").read_text())
    had = {f"{t['ix']}:{t['iz']}" for t in made["tiles"]}
    if keys - had:
        raise ValueError(f"not in {more}: {sorted(keys - had)}")
    if not made.get("water"):
        raise ValueError(f"{more} has no water")
    return merge([city, more], out, across_pages=True, keys=keys, water_of=more)


def _place(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        target.unlink()
    try:
        os.link(source, target)
    except OSError:
        shutil.copy2(source, target)


def merge(exports: list[Path], out: Path, across_pages: bool = False, keys: set[str] | None = None, water_of: Path | None = None) -> dict:
    """Write the merged export to ``out``; returns its manifest. Every file is checked by its hash.
    ``keys``: the tiles ("ix:iz") taken from the exports after the first (all of them)."""
    manifests = [json.loads((d / "manifest.json").read_text()) for d in exports]
    if keys is not None:
        for m in manifests[1:]:
            m["tiles"] = [t for t in m["tiles"] if f"{t['ix']}:{t['iz']}" in keys]
    merged = merge_manifests(manifests, across_pages)
    owner = {}
    for d, m in zip(exports, manifests):
        for t in m["tiles"]:
            owner.setdefault(t["file"], d)
    out.mkdir(parents=True, exist_ok=True)
    for t in merged["tiles"]:
        for name in _files(t):
            source = (owner[t["file"]] / name).resolve()
            if not source.is_relative_to(owner[t["file"]].resolve()):
                raise ValueError(f"{name} escapes its export")
            _place(source, out / name)
        if hashlib.sha256((out / t["file"]).read_bytes()).hexdigest() != t["sha256"]:
            raise ValueError(f"{t['file']} does not match its manifest")
    for name in ("lanes.json", "page.mjs"):
        if (exports[0] / name).exists():
            _place(exports[0] / name, out / name)
    if water_of:
        merged["water"] = json.loads((water_of / "manifest.json").read_text())["water"]
        _place(water_of / merged["water"]["file"], out / merged["water"]["file"])
    (out / "manifest.json").write_text(json.dumps(merged, indent=1))
    return merged


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("exports", nargs="+", type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--add-tiles", help="x:z;x:z -- lay these tiles of the second export beside the first's own, though the page has moved on between them")
    args = ap.parse_args()
    if args.add_tiles:
        if len(args.exports) != 2:
            ap.error("--add-tiles takes the city's export and the later one")
        m = add_tiles(*args.exports, set(args.add_tiles.split(";")), args.out)
    else:
        m = merge(args.exports, args.out)
    print(f"{len(m['tiles'])} tiles from {len(args.exports)} exports -> {args.out}")


if __name__ == "__main__":
    main()
