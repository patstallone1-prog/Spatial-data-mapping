"""Every city-mode home furnished again on the plan it has (docs/166-room-arrangements.md).

    PYTHONPATH=src python tools/interiors/refurnish_homes.py --out DIR [--workers 2] [--publish s3://bucket]

Reads each home the page would draw (the newest of the store's runs, or the site's own), furnishes
its rooms again (smc.interiors.inference.refurnish) and keeps it, gzipped, in DIR/houses as it goes:
run again, it does only what is missing. ``--publish`` then puts them in the store under
interiors/v4 with their tiles and index, which the page reads first.
"""

from __future__ import annotations

import argparse
import concurrent.futures as futures
import gzip
import json
import math
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
SITE = ROOT / "docs/inferred-interiors"
#: City mode's four neighbourhoods and their edge (docs/city: Marina, Cow Hollow, Pacific Heights, Russian Hill).
BOX = (-122.449, 37.785, -122.409, 37.809)
RUNS, PREFIX, REGION = ("interiors/v3", "interiors/v2", "interiors"), "interiors/v4", "sf-corridor"
_CATALOG = None


def store_origin() -> str:
    for rule in json.loads((ROOT / "vercel.json").read_text())["rewrites"]:
        if rule["source"] == "/store/:path*":
            return rule["destination"].split("/:")[0].rstrip("/")
    raise SystemExit("vercel.json has no /store rewrite")


def read(url: str) -> dict:
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "asset-fetch/1.0"})
            raw = urllib.request.urlopen(request, timeout=60).read()
            return json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
        except OSError:
            if attempt == 3:
                raise
            time.sleep(1 + 2 * attempt)
    raise AssertionError


def inside(lon: float, lat: float) -> bool:
    return BOX[0] <= lon <= BOX[2] and BOX[1] <= lat <= BOX[3]


def homes(origin: str) -> dict[str, dict]:
    """{osm id: {source, origin_lon_lat}} of every home the page draws rooms in, newest run first."""
    out: dict[str, dict] = {}
    for osm_id, ref in json.loads((SITE / "map-overlay.json").read_text())["buildings"].items():
        if inside(*ref["origin_lon_lat"]):
            out[osm_id] = {"source": str(SITE / ref["file"]), "origin_lon_lat": ref["origin_lon_lat"]}
    for run in RUNS:
        index = read(f"{origin}/{run}/overlay/index.json")
        deg = index["tile_deg"]
        for key in index["tiles"]:
            x, y = (int(n) for n in key.split("_"))
            if not (BOX[0] < (x + 1) * deg and x * deg < BOX[2] and BOX[1] < (y + 1) * deg and y * deg < BOX[3]):
                continue
            for osm_id, ref in read(f"{origin}/{run}/overlay/{key}.json")["buildings"].items():
                if osm_id not in out and "/shops/" not in ref["file"] and inside(*ref["origin_lon_lat"]):
                    out[osm_id] = {"source": f"{origin}/{ref['file']}", "origin_lon_lat": ref["origin_lon_lat"]}
    return out


def one(job: tuple[str, str, str]) -> dict:
    global _CATALOG
    from smc.interiors.inference.catalog import Catalog
    from smc.interiors.inference.refurnish import refurnish_house

    osm_id, source, target = job
    _CATALOG = _CATALOG or Catalog()
    try:
        house = read(source) if source.startswith("http") else json.loads(Path(source).read_text())
        house, done = refurnish_house(house, _CATALOG)
    except Exception as error:  # noqa: BLE001 - one odd home must not stop the rest: it is told
        return {"id": osm_id, "passed": False, "errors": [repr(error)[:200]]}
    if done["passed"]:
        path = Path(target)
        part = path.with_suffix(".part")
        part.write_bytes(gzip.compress(json.dumps(house, separators=(",", ":")).encode(), mtime=0))
        part.rename(path)
    rooms: dict[str, int] = {}
    for floor in house["storeys"]:
        for room in floor["rooms"]:
            if room.get("arrangement"):
                key = f"{room['kind']}:{room['arrangement']}"
                rooms[key] = rooms.get(key, 0) + 1
    return {"id": osm_id, "passed": done["passed"], "again": len(done["again"]), "kept": len(done["kept"]), "errors": done.get("errors", []), "arranged": rooms}


def publish(out: Path, listed: dict, bucket: str) -> None:
    from smc.cloud.store import open_store  # the public store, by its s3:// address

    store = open_store(bucket, role="public")
    index = read(f"{store_origin()}/interiors/v3/overlay/index.json")
    deg, tiles = index["tile_deg"], {}
    done_path = out / "published.json"
    done = set(json.loads(done_path.read_text())) if done_path.exists() else set()
    files = sorted((out / "houses").glob("osm-*.json.gz"))

    def put(path: Path) -> str:
        osm_id = path.name.removeprefix("osm-").removesuffix(".json.gz")
        if osm_id not in done:
            store.put(f"{PREFIX}/houses/{REGION}/osm-{osm_id}.json", path.read_bytes(), content_type="application/json",
                      content_encoding="gzip", cache_control="public, max-age=3600")
        return osm_id

    with futures.ThreadPoolExecutor(8) as pool:
        for n, osm_id in enumerate(pool.map(put, files)):
            done.add(osm_id)
            if n % 200 == 0:
                done_path.write_text(json.dumps(sorted(done)))
                print(f"{n} of {len(files)} put", flush=True)
    done_path.write_text(json.dumps(sorted(done)))
    for osm_id in sorted(done):
        lon, lat = listed[osm_id]["origin_lon_lat"]
        key = f"{math.floor(lon / deg)}_{math.floor(lat / deg)}"
        tiles.setdefault(key, {})[osm_id] = {"file": f"{PREFIX}/houses/{REGION}/osm-{osm_id}.json", "origin_lon_lat": [lon, lat]}

    def put_json(key: str, value: dict) -> None:
        store.put(key, gzip.compress(json.dumps(value, separators=(",", ":")).encode(), mtime=0), content_type="application/json",
                  content_encoding="gzip", cache_control="public, max-age=300")

    for key, buildings in tiles.items():
        put_json(f"{PREFIX}/overlay/{key}.json", {"schema": "kerbside.inferred_house_overlay/1", "tile": key, "buildings": buildings})
    put_json(f"{PREFIX}/overlay/index.json", {"schema": "kerbside.inferred_house_tiles/1", "tile_deg": deg, "tiles": {k: len(v) for k, v in sorted(tiles.items())}})
    print(f"published {len(done)} homes in {len(tiles)} tiles")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--publish", help="then put them in this store (s3://bucket)")
    args = parser.parse_args()
    (args.out / "houses").mkdir(parents=True, exist_ok=True)
    listed = homes(store_origin())
    (args.out / "homes.json").write_text(json.dumps(listed))
    jobs = [(k, v["source"], str(args.out / "houses" / f"osm-{k}.json.gz")) for k, v in listed.items()]
    jobs = [j for j in jobs if not Path(j[2]).exists()]
    print(f"{len(listed)} homes, {len(jobs)} to do", flush=True)
    t0 = time.time()
    with open(args.out / "report.jsonl", "a") as report, futures.ProcessPoolExecutor(args.workers) as pool:
        for n, row in enumerate(pool.map(one, jobs, chunksize=4), 1):
            report.write(json.dumps(row) + "\n")
            if n % 50 == 0:
                report.flush()
                print(f"{n} of {len(jobs)}, {time.time() - t0:.0f} s", flush=True)
    if args.publish:
        publish(args.out, listed, args.publish)


if __name__ == "__main__":
    main()
