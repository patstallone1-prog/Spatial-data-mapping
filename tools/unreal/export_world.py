"""Export a district for Unreal in batches of tiles, merged into one export with one manifest.

A whole district is too big for one headless build on a 16 GB Mac (the page, three.js and every
tile's rooms in one Node heap), so ``export_tiles.mjs`` is run over a few tiles at a time
(``--only "ix:iz;ix:iz"``), each batch into its own folder, then ``merge_exports.py`` makes the one
export Unreal imports, and ``export_tiles.mjs --water-only`` traces the merged district's water
(a batch's water covers only its own tiles, so the merge drops it).

    python3 tools/unreal/export_world.py --out <dir> [--batch 12] [--area marina|full]
                                         [--tiles "ix:iz;..."] [--region <name>] [--plan]

Which tiles: the exporter cuts the page's world into ``--tile`` metre squares keyed
``floor(x / tile):floor(z / tile)``, x east and z south of the middle of the payload's bbox
(``k.DATA.bbox``, the frame the manifest records). ``--area full`` is every tile of that bbox;
``--area marina`` (the default) the 35 the published Marina world holds; ``--tiles`` any list.
``--plan`` prints the batches and exports nothing.

A batch whose folder already holds a manifest of the same tiles from the same page is kept, so an
export stopped part way (the game started, the disk ran low) carries on where it stopped. The
batches are deleted once merged (their files are hard-linked into the export, so nothing is
copied twice). Run from anywhere: it works in the checkout it is in.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXPORTER = "tools/unreal/export_tiles.mjs"
TILE_M = 250
#: Node's heap for one batch: a 12-tile batch of the Marina with its rooms peaks near 9 GB.
HEAP_MB = 10500
#: Named districts as tile rectangles (ix0, ix1, iz0, iz1, inclusive) at 250 m tiles of the corridor.
#: The Marina: the 35 tiles of the published ``world/marina-unreal`` (x -10..-4, z -5..-1).
AREAS = {"marina": (-10, -4, -5, -1)}
PAYLOAD = "sf-corridor-3d.json"


def world_dir(root: Path, region: str | None) -> Path:
    """Where the exporter reads the page and its payload (export_tiles.mjs WORLD)."""
    return root / "docs" / "app-regions" / region if region else root / "docs"


def payload_bbox(root: Path, region: str | None = None) -> dict:
    """The payload's bbox (west/south/east/north): the page's DATA.bbox, the export's frame."""
    candidates = [world_dir(root, region) / PAYLOAD]
    if region:
        candidates.append(root / "docs" / "regions" / region / PAYLOAD)
    for path in candidates:
        if path.is_file():
            bbox = json.loads(path.read_text(encoding="utf-8"))["bbox"]
            return {k: float(bbox[k]) for k in ("west", "south", "east", "north")}
    raise FileNotFoundError(f"no {PAYLOAD} for {region or 'the corridor'} ({candidates[0]})")


def grid_from_bbox(bbox: dict, tile_m: float = TILE_M, pad: int = 0) -> list[tuple[int, int]]:
    """Every tile key (ix, iz) the bbox covers, in the exporter's frame, ``pad`` tiles round it."""
    mid_lat = (bbox["south"] + bbox["north"]) / 2
    per_lon = 111320 * math.cos(math.radians(mid_lat))
    half_x = (bbox["east"] - bbox["west"]) / 2 * per_lon
    half_z = (bbox["north"] - bbox["south"]) / 2 * 111320
    # (A point exactly on the far edge is in the last tile, not one past it.)
    ix0, ix1 = math.floor(-half_x / tile_m), math.ceil(half_x / tile_m) - 1
    iz0, iz1 = math.floor(-half_z / tile_m), math.ceil(half_z / tile_m) - 1
    return [(ix, iz) for iz in range(iz0 - pad, iz1 + pad + 1) for ix in range(ix0 - pad, ix1 + pad + 1)]


def area_tiles(name: str) -> list[tuple[int, int]]:
    ix0, ix1, iz0, iz1 = AREAS[name]
    return [(ix, iz) for iz in range(iz0, iz1 + 1) for ix in range(ix0, ix1 + 1)]


def parse_tiles(text: str) -> list[tuple[int, int]]:
    """``"ix:iz;ix:iz"`` (the exporter's own --only form; ``ix,iz`` is taken too)."""
    out = []
    for part in filter(None, (p.strip() for p in text.split(";"))):
        pair = part.replace(",", ":").split(":")
        if len(pair) != 2:
            raise ValueError(f"tile {part!r} is not ix:iz (tiles are separated by ';')")
        out.append((int(pair[0]), int(pair[1])))
    return out


def only_arg(tiles: list[tuple[int, int]]) -> str:
    return ";".join(f"{ix}:{iz}" for ix, iz in tiles)


def plan_batches(tiles: list[tuple[int, int]], batch: int) -> list[list[tuple[int, int]]]:
    """The tiles, each once, row by row (north to south, west to east), ``batch`` at a time:
    neighbours together, so a batch's rooms and furniture are of one stretch of street."""
    if batch < 1:
        raise ValueError("--batch must be at least 1")
    ordered = sorted(set(tiles), key=lambda t: (t[1], t[0]))
    return [ordered[i:i + batch] for i in range(0, len(ordered), batch)]


def export_command(node: str, out: Path, tiles: list[tuple[int, int]], *, region: str | None = None,
                   tile_m: int = TILE_M, heap_mb: int = HEAP_MB) -> list[str]:
    command = [node, f"--max-old-space-size={heap_mb}", EXPORTER, "--tile", str(tile_m),
               "--out", str(out), "--only", only_arg(tiles)]
    return command + (["--region", region] if region else [])


def water_command(node: str, out: Path, *, region: str | None = None, heap_mb: int = HEAP_MB) -> list[str]:
    command = [node, f"--max-old-space-size={heap_mb}", EXPORTER, "--water-only", str(out)]
    return command + (["--region", region] if region else [])


def batch_done(folder: Path, tiles: list[tuple[int, int]], page_sha: str | None) -> bool:
    """A batch already exported from this page, of these tiles (an empty tile writes nothing)."""
    try:
        manifest = json.loads((folder / "manifest.json").read_text())
    except (OSError, ValueError):
        return False
    if page_sha and manifest.get("renderer_sha256") != page_sha:
        return False
    wanted = set(tiles)
    return all((t["ix"], t["iz"]) in wanted for t in manifest.get("tiles", []))


def page_sha256(root: Path, region: str | None) -> str | None:
    page = world_dir(root, region) / "app-model.html"
    return hashlib.sha256(page.read_bytes()).hexdigest() if page.is_file() else None


def write_page(root: Path, region: str | None) -> None:
    """The page the exporter runs. The corridor's alone (docs/app-model.html): the full deploy
    build writes ~270 regional pages, gigabytes the internal disk does not have, for nothing."""
    if region:
        subprocess.run([sys.executable, str(root / "tools/build_deploy_pages.py")], cwd=root, check=True)
        return
    sys.path.insert(0, str(root / "src"))
    from smc.renderer.pages import SF_SUPPORT, app_page, app_template

    docs = root / "docs"
    (docs / "app-model.html").write_text(
        app_page(app_template(), title="SF Corridor", index="app-regions.json",
                 local_ground=(docs / "app-sf-corridor-ground.json").exists(),
                 visual_support=SF_SUPPORT if (docs / SF_SUPPORT).is_file() else ""),
        encoding="utf-8")


def ensure_node_modules(root: Path, npm: str = "npm") -> None:
    """three.js and glTF-Transform for the exporter, as the lock file pins them (npm ci), once per
    lock file: a fresh checkout has none."""
    folder = root / "tools/unreal"
    lock = folder / "package-lock.json"
    stamp = folder / "node_modules/.kerbside-lock-sha256"
    want = hashlib.sha256(lock.read_bytes()).hexdigest()
    if stamp.is_file() and stamp.read_text().strip() == want:
        return
    subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=folder, check=True)
    stamp.write_text(want + "\n")


def run(command: list[str], cwd: Path) -> None:
    print("$ " + " ".join(command), flush=True)
    code = subprocess.run(command, cwd=cwd).returncode
    if code:
        raise RuntimeError(f"export_tiles.mjs exited {code}")


def export(out: Path, batches: list[list[tuple[int, int]]], *, root: Path = ROOT, region: str | None = None,
           tile_m: int = TILE_M, heap_mb: int = HEAP_MB, node: str = "node", build_page: bool = True,
           keep_batches: bool = False) -> dict:
    """Export every batch (skipping those already done), merge, add the water. Returns the record
    written beside the manifest (``export_world.json``)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import merge_exports

    started = time.time()
    if build_page:
        write_page(root, region)
    ensure_node_modules(root)
    page_sha = page_sha256(root, region)
    out.mkdir(parents=True, exist_ok=True)
    (out / "export_world.json").unlink(missing_ok=True)
    folders = []
    for i, tiles in enumerate(batches, 1):
        folder = out / "batches" / f"b{i:02d}"
        folders.append(folder)
        if batch_done(folder, tiles, page_sha):
            print(f"batch {i}/{len(batches)}: kept ({len(tiles)} tiles)", flush=True)
            continue
        shutil.rmtree(folder, ignore_errors=True)
        print(f"batch {i}/{len(batches)}: {only_arg(tiles)}", flush=True)
        run(export_command(node, folder, tiles, region=region, tile_m=tile_m, heap_mb=heap_mb), root)
    exported = [f for f in folders if json.loads((f / "manifest.json").read_text()).get("tiles")]
    if not exported:
        raise RuntimeError("no batch wrote a tile: the plan is outside the page's world")
    merged = merge_exports.merge(exported, out)
    run(water_command(node, out, region=region, heap_mb=heap_mb), root)
    record = {"schema": 1, "tiles": len(merged["tiles"]), "batches": len(batches), "tile_m": tile_m,
              "region": region or "sf-corridor", "renderer_sha256": merged["renderer_sha256"],
              "seconds": round(time.time() - started), "complete": True}
    if not keep_batches:
        shutil.rmtree(out / "batches", ignore_errors=True)
    (out / "export_world.json").write_text(json.dumps(record, indent=1) + "\n")
    return record


def planned_tiles(args, root: Path = ROOT) -> list[tuple[int, int]]:
    if args.tiles:
        return parse_tiles(args.tiles)
    if args.area == "full" or args.region:
        return grid_from_bbox(payload_bbox(root, args.region), args.tile, args.pad)
    if args.tile != TILE_M:
        raise SystemExit(f"--area {args.area} is named in {TILE_M} m tiles; pass --tiles for --tile {args.tile}")
    return area_tiles(args.area)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", type=Path, help="the merged export (required unless --plan)")
    ap.add_argument("--batch", type=int, default=12, help="tiles per exporter run (default 12)")
    ap.add_argument("--area", default="marina", choices=[*AREAS, "full"])
    ap.add_argument("--tiles", help='"ix:iz;ix:iz;..." instead of an area')
    ap.add_argument("--region", help="a built region (docs/app-regions/<name>) instead of the corridor")
    ap.add_argument("--tile", type=int, default=TILE_M)
    ap.add_argument("--pad", type=int, default=0, help="tiles round the bbox (--area full)")
    ap.add_argument("--heap", type=int, default=HEAP_MB, help="Node heap per batch, MB")
    ap.add_argument("--node", default=shutil.which("node") or "node")
    ap.add_argument("--no-page-build", action="store_true", help="use the app-model.html already there")
    ap.add_argument("--keep-batches", action="store_true")
    ap.add_argument("--plan", action="store_true", help="list the batches; export nothing")
    args = ap.parse_args(argv)
    batches = plan_batches(planned_tiles(args), args.batch)
    if args.plan:
        n = sum(map(len, batches))
        print(f"{n} tiles of {args.tile} m in {len(batches)} batches of up to {args.batch}"
              f" ({args.region or 'the corridor'}):")
        for i, tiles in enumerate(batches, 1):
            print(f"  b{i:02d}  {len(tiles):3d}  --only \"{only_arg(tiles)}\"")
        return 0
    if not args.out:
        ap.error("--out is required (or --plan)")
    record = export(args.out.resolve(), batches, region=args.region, tile_m=args.tile, heap_mb=args.heap,
                    node=args.node, build_page=not args.no_page_build, keep_batches=args.keep_batches)
    print(f"{record['tiles']} tiles in {record['batches']} batches -> {args.out} ({record['seconds']} s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
