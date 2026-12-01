"""The interiors' shared asset library from Holodeck's annotated Objaverse objects (docs/89 I-6).

Holodeck (allenai/Holodeck, Apache-2.0) annotated 50,092 Objaverse objects with a category, a
description, a real size and where each may stand (floor, wall, on another object, ceiling). It
carries no licence: each object's licence is Objaverse's own record. This builds, in stages, a
curated library the procedural furnisher and the hero tier both draw from:

    licences  every annotated object's licence and counts (faces, likes, views) from Objaverse's
              160 metadata shards, streamed one at a time   -> <out>/licences.json
    select    the objects that fit the furnisher's roles: a usable licence (CC-BY or CC0, never
              share-alike or non-commercial), a size inside the role's range, a sane face count,
              the best liked first; ``--per-role`` of each               -> <out>/selection.json
    fetch     each selected GLB downloaded, then (tools/interiors/normalize_glb.mjs) turned to face
              +z by its annotated angle, scaled to its annotated size, stood on its base, centred,
              simplified (20k triangles furniture, 3k small things), textures WebP at most 1K;
              the download deleted                                       -> <out>/glb/<uid>.glb
    publish   the GLBs to the public store under ``interior-library/<stamp>/`` and the library's
              entries (role, size, credit) to docs/interior-assets/library.json

Usage:  python tools/interiors/objaverse_library.py licences|select|fetch|publish [--out DIR]
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HF = "https://huggingface.co/datasets/allenai/objaverse/resolve/main"
USABLE = {"by": "CC-BY-4.0", "by-4.0": "CC-BY-4.0", "cc0": "CC0-1.0", "cc0-1.0": "CC0-1.0"}
OUT = ROOT / "build/interior-library"
LIBRARY = ROOT / "docs/interior-assets/library.json"

#: Holodeck categories (lower case) for each furnisher role, and the role's plausible size range
#: in cm (w, d, h: the largest of its two plan sides, the smaller, its height) -- an object outside
#: it is mis-annotated or a toy of the thing. ``small``: simplified harder (3k triangles).
ROLES: dict[str, dict] = {
    "sofa": {"cats": ["sofa", "couch", "loveseat", "sectional sofa"], "size": [(140, 60, 60), (320, 120, 110)]},
    "armchair": {"cats": ["armchair", "recliner", "lounge chair", "club chair"], "size": [(55, 55, 65), (110, 110, 120)]},
    "coffee_table": {"cats": ["coffee table", "cocktail table"], "size": [(55, 35, 25), (150, 100, 55)]},
    "side_table": {"cats": ["side table", "end table", "nightstand", "bedside table"], "size": [(30, 30, 35), (75, 65, 80)]},
    "nightstand": {"cats": ["nightstand", "bedside table", "night table"], "size": [(30, 28, 35), (75, 60, 80)]},
    "bed": {"cats": ["bed", "double bed", "single bed", "queen bed"], "size": [(90, 180, 30), (230, 240, 160)]},
    "dresser": {"cats": ["dresser", "chest of drawers", "commode", "drawer"], "size": [(60, 35, 60), (190, 70, 140)]},
    "wardrobe": {"cats": ["wardrobe", "armoire", "closet", "cupboard"], "size": [(70, 40, 150), (220, 75, 240)]},
    "bookshelf": {"cats": ["bookcase", "shelves", "bookshelf", "shelf"], "size": [(50, 22, 80), (220, 50, 240)]},
    "tv_stand": {"cats": ["tv stand", "media console", "television stand", "sideboard"], "size": [(90, 30, 35), (240, 60, 90)]},
    "television": {"cats": ["television set", "tv", "flat screen tv"], "size": [(60, 3, 35), (200, 40, 120)], "small": True},
    "sideboard": {"cats": ["sideboard", "buffet", "credenza", "console table", "cabinet"], "size": [(80, 30, 60), (240, 65, 120)]},
    "dining_table": {"cats": ["dining table", "table", "kitchen table"], "size": [(80, 70, 65), (260, 130, 85)]},
    "dining_chair": {"cats": ["chair", "dining chair", "side chair", "kitchen chair"], "size": [(35, 35, 70), (65, 65, 115)]},
    "bar_stool": {"cats": ["stool", "bar stool"], "size": [(28, 28, 55), (60, 60, 110)]},
    "desk": {"cats": ["desk", "writing desk", "computer desk"], "size": [(80, 45, 65), (200, 100, 90)]},
    "office_chair": {"cats": ["office chair", "swivel chair", "desk chair"], "size": [(45, 45, 75), (80, 80, 130)]},
    "floor_lamp": {"cats": ["floor lamp", "standing lamp", "lamp"], "size": [(20, 20, 110), (70, 70, 200)], "small": True},
    "table_lamp": {"cats": ["table lamp", "lamp", "desk lamp"], "size": [(12, 12, 20), (50, 50, 75)], "small": True},
    "ceiling_lamp": {"cats": ["chandelier", "pendant light", "ceiling light", "light"], "size": [(20, 20, 10), (110, 110, 110)], "small": True},
    "rug": {"cats": ["rug", "carpet", "mat", "area rug", "doormat"], "size": [(60, 40, 0), (400, 300, 12)], "small": True},
    "plant": {"cats": ["plant", "potted plant", "flowerpot", "houseplant", "flower pot"], "size": [(20, 20, 40), (90, 90, 200)], "small": True},
    "plant_small": {"cats": ["plant", "potted plant", "flowerpot", "succulent", "flower"], "size": [(8, 8, 10), (35, 35, 45)], "small": True},
    "wall_art": {"cats": ["painting", "picture", "poster", "frame", "picture frame"], "size": [(25, 1, 25), (160, 8, 120)], "small": True},
    "mirror": {"cats": ["mirror", "wall mirror"], "size": [(30, 1, 40), (120, 10, 190)], "small": True},
    "wall_clock": {"cats": ["clock", "wall clock"], "size": [(18, 2, 18), (60, 12, 60)], "small": True},
    "refrigerator": {"cats": ["refrigerator", "fridge"], "size": [(55, 55, 140), (100, 85, 210)]},
    "cooker": {"cats": ["stove", "oven", "range", "cooker", "stove top"], "size": [(50, 50, 75), (100, 75, 110)]},
    "washing_machine": {"cats": ["washing machine", "washer", "laundry machine"], "size": [(55, 50, 75), (75, 80, 110)]},
    "clothes_dryer": {"cats": ["clothes dryer", "dryer", "tumble dryer"], "size": [(55, 50, 75), (75, 80, 110)]},
    "toilet": {"cats": ["toilet", "toilet bowl"], "size": [(33, 45, 60), (60, 85, 100)]},
    "bath_sink": {"cats": ["sink", "bathroom sink", "washbasin", "vanity"], "size": [(40, 30, 15), (120, 65, 100)]},
    "bathtub": {"cats": ["bathtub", "bath tub", "tub"], "size": [(130, 65, 40), (190, 95, 80)]},
    "microwave": {"cats": ["microwave", "microwave oven"], "size": [(35, 25, 20), (65, 50, 45)], "small": True},
    "kettle": {"cats": ["kettle", "teakettle", "electric kettle", "teapot"], "size": [(12, 12, 12), (30, 25, 35)], "small": True},
    "toaster": {"cats": ["toaster"], "size": [(18, 12, 15), (45, 30, 30)], "small": True},
    "coffee_maker": {"cats": ["coffee maker", "coffee machine", "espresso machine"], "size": [(15, 15, 20), (50, 45, 50)], "small": True},
    "trash_can": {"cats": ["trash can", "garbage can", "wastebasket", "bin"], "size": [(18, 18, 25), (55, 55, 90)], "small": True},
    "laundry_basket": {"cats": ["laundry basket", "hamper", "basket"], "size": [(30, 25, 25), (70, 55, 70)], "small": True},
    "coat_rack": {"cats": ["coat rack", "hat rack", "coat stand"], "size": [(30, 30, 140), (80, 80, 200)], "small": True},
    "shoe_rack": {"cats": ["shoe rack", "shoe cabinet"], "size": [(50, 20, 30), (130, 45, 120)]},
    "ottoman": {"cats": ["ottoman", "pouf", "footstool", "hassock"], "size": [(35, 35, 30), (120, 90, 55)]},
    "piano": {"cats": ["piano", "upright piano"], "size": [(120, 45, 100), (170, 160, 150)]},
    "guitar": {"cats": ["guitar", "acoustic guitar"], "size": [(25, 8, 80), (50, 20, 125)], "small": True},
    "toy_box": {"cats": ["toy box", "toy chest", "trunk", "chest"], "size": [(45, 30, 30), (110, 60, 70)]},
    "pet_bed": {"cats": ["dog bed", "pet bed", "cat bed"], "size": [(35, 30, 8), (110, 90, 40)], "small": True},
    "filing_cabinet": {"cats": ["filing cabinet", "file cabinet"], "size": [(35, 40, 50), (100, 70, 140)]},
    "computer_monitor": {"cats": ["monitor (computer equipment) computer monitor", "computer monitor", "monitor"], "size": [(35, 10, 25), (90, 30, 65)], "small": True},
    "laptop": {"cats": ["laptop computer", "laptop", "notebook computer"], "size": [(25, 18, 1), (45, 35, 30)], "small": True},
    "book": {"cats": ["book", "books", "stack of books"], "size": [(10, 2, 14), (40, 30, 40)], "small": True},
    "vase": {"cats": ["vase", "urn", "pottery"], "size": [(8, 8, 12), (45, 45, 70)], "small": True},
    "bowl": {"cats": ["bowl", "fruit bowl", "salad bowl"], "size": [(10, 10, 4), (40, 40, 20)], "small": True},
    "mug": {"cats": ["mug", "cup", "coffee mug"], "size": [(6, 6, 6), (16, 14, 15)], "small": True},
    "plate": {"cats": ["plate", "dish"], "size": [(15, 15, 1), (35, 35, 6)], "small": True},
    "bottle": {"cats": ["bottle", "wine bottle", "water bottle"], "size": [(5, 5, 15), (14, 14, 40)], "small": True},
    "candle": {"cats": ["candle", "candle holder", "candlestick"], "size": [(4, 4, 6), (25, 25, 45)], "small": True},
    "table_clock": {"cats": ["alarm clock", "clock", "table clock"], "size": [(8, 4, 8), (30, 20, 35)], "small": True},
    "pan": {"cats": ["frying pan", "pan", "skillet", "saucepan", "pot", "cooking pot"], "size": [(15, 15, 5), (55, 35, 30)], "small": True},
    "cutting_board": {"cats": ["chopping board", "cutting board"], "size": [(20, 15, 1), (55, 40, 5)], "small": True},
    "knife_block": {"cats": ["knife block", "knife holder"], "size": [(8, 8, 15), (30, 25, 40)], "small": True},
    "towel": {"cats": ["towel", "bath towel"], "size": [(20, 5, 5), (100, 60, 90)], "small": True},
    "remote": {"cats": ["remote control", "remote"], "size": [(3, 10, 1), (8, 25, 5)], "small": True},
    "box": {"cats": ["box", "storage box", "cardboard box"], "size": [(15, 15, 10), (70, 50, 50)], "small": True},
    "basket": {"cats": ["basket", "wicker basket"], "size": [(15, 15, 10), (60, 50, 50)], "small": True},
    "cushion": {"cats": ["pillow", "cushion", "throw pillow"], "size": [(30, 10, 25), (70, 25, 60)], "small": True},
    "telephone": {"cats": ["telephone", "phone"], "size": [(8, 6, 4), (30, 25, 20)], "small": True},
    "radio": {"cats": ["radio receiver", "radio"], "size": [(12, 6, 8), (60, 30, 40)], "small": True},
    "headphones": {"cats": ["headphones", "headset"], "size": [(12, 6, 12), (28, 18, 28)], "small": True},
    "teddy_bear": {"cats": ["teddy bear", "stuffed animal", "plush toy"], "size": [(15, 10, 15), (60, 45, 70)], "small": True},
    "globe": {"cats": ["globe"], "size": [(15, 15, 20), (50, 50, 110)], "small": True},
    "fan": {"cats": ["fan", "electric fan", "desk fan"], "size": [(20, 15, 25), (55, 45, 140)], "small": True},
    "umbrella_stand": {"cats": ["umbrella stand", "umbrella"], "size": [(15, 15, 40), (40, 40, 90)], "small": True},
    "fire_extinguisher": {"cats": ["fire extinguisher"], "size": [(10, 10, 35), (25, 25, 80)], "small": True},
    "crate": {"cats": ["crate", "wooden crate"], "size": [(30, 25, 20), (90, 70, 70)]},
    "barrel": {"cats": ["barrel", "keg"], "size": [(35, 35, 50), (80, 80, 120)]},
    "bench": {"cats": ["bench"], "size": [(80, 30, 35), (220, 70, 100)]},
    "cash_register": {"cats": ["cash register", "register"], "size": [(25, 25, 15), (60, 55, 50)], "small": True},
    "shopping_basket": {"cats": ["shopping basket", "shopping cart"], "size": [(30, 25, 20), (100, 70, 110)], "small": True},
    "mannequin": {"cats": ["mannequin", "dress form"], "size": [(30, 20, 120), (70, 50, 200)]},
    "clothes_rack": {"cats": ["clothes rack", "garment rack", "coat rack"], "size": [(60, 35, 110), (180, 70, 200)]},
}

#: Words that mark a piece as of the older styles (the "heritage" palette's houses draw these).
TRADITIONAL = ("vintage", "antique", "classic", "victorian", "traditional", "ornate", "tufted", "chesterfield", "carved",
               "baroque", "rococo", "colonial", "rustic", "wooden", "wicker", "rattan", "farmhouse")

#: Objects whose face counts make them heavy to simplify (and usually scans): skipped.
MAX_FACES = 400_000
#: Words in a description that mark a thing as not the plain household piece (a toy, a model, a
#: fantasy prop, a ruin).
NOT_REAL = ("toy", "miniature", "model of", "cartoon", "low poly", "low-poly", "fantasy", "medieval", "sci-fi",
            "damaged", "broken", "ruined", "rusty", "abandoned", "game asset", "stylized", "stylised", "lego", "voxel", "pixel")


def fetch(url: str, dest: Path, tries: int = 4) -> Path:
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "kerbside-interiors/1"})
            with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            return dest
        except Exception:
            if k == tries - 1:
                raise
            time.sleep(2 + 3 * k)
    return dest


def annotations(out: Path) -> dict:
    src = Path(os.environ.get("HOLODECK_ANNOTATIONS", out / "annotations.json.gz"))
    if not src.exists():
        fetch("https://pub-daedd7738a984186a00f2ab264d06a07.r2.dev/2023_09_23/annotations.json.gz", src)
    return json.load(gzip.open(src))


def stage_licences(out: Path) -> None:
    ann = annotations(out)
    paths_file = out / "object-paths.json.gz"
    if not paths_file.exists():
        fetch(f"{HF}/object-paths.json.gz", paths_file)
    paths = json.load(gzip.open(paths_file))
    want: dict[str, list[str]] = {}
    for uid in ann:
        p = paths.get(uid)
        if p:
            want.setdefault(p.split("/")[1], []).append(uid)
    done_file = out / "licences.json"
    table = json.loads(done_file.read_text()) if done_file.exists() else {}
    shards_done = {v["shard"] for v in table.values()}
    for i, shard in enumerate(sorted(want)):
        if shard in shards_done:
            continue
        with tempfile.TemporaryDirectory() as tmp:
            meta = json.load(gzip.open(fetch(f"{HF}/metadata/{shard}.json.gz", Path(tmp) / "m.json.gz")))
        for uid in want[shard]:
            m = meta.get(uid) or {}
            table[uid] = {"shard": shard, "path": paths[uid], "license": m.get("license"), "faces": m.get("faceCount"),
                          "likes": m.get("likeCount"), "views": m.get("viewCount"), "name": (m.get("name") or "")[:80],
                          "author": (m.get("user") or {}).get("displayName") or (m.get("user") or {}).get("username"),
                          "url": m.get("viewerUrl") or m.get("uri"), "animated": bool(m.get("animationCount"))}
        done_file.write_text(json.dumps(table))
        print(f"[{i + 1}/{len(want)}] {shard}: {len(want[shard])} objects, {len(table)} in all", flush=True)


def size_cm(a: dict) -> tuple[float, float, float] | None:
    s = a.get("size")
    if not isinstance(s, list) or len(s) != 3 or not all(isinstance(v, (int, float)) for v in s):
        return None
    w, d, h = s
    return (max(w, d), min(w, d), h)


def stage_select(out: Path, per_role: int) -> None:
    ann = annotations(out)
    lic = json.loads((out / "licences.json").read_text())
    picked, used = {}, set()
    for role, spec in ROLES.items():
        lo, hi = spec["size"]
        rows = []
        for uid, a in ann.items():
            if a.get("category", "").lower() not in spec["cats"] or uid in used:
                continue
            m = lic.get(uid)
            if not a.get("size") or not m or m["license"] not in USABLE or m["animated"] or not m["faces"] or m["faces"] > MAX_FACES:
                continue
            text = f"{a.get('description') or ''} {a.get('description_auto') or ''} {m['name']}".lower()
            if any(w in text for w in NOT_REAL):
                continue
            s = size_cm(a)
            if s is None or not all(lo[k] <= s[k] <= hi[k] for k in range(3)):
                continue
            if role in ("wall_art", "mirror", "wall_clock") and not a.get("onWall"):
                continue
            if role not in ("wall_art", "mirror", "wall_clock", "ceiling_lamp") and not (a.get("onFloor") or a.get("onObject")):
                continue
            # The best liked and seen, then the lighter: a careful modeller's piece first.
            score = (m["likes"] or 0) * 4 + (m["views"] or 0) / 50 - (m["faces"] / 40_000)
            rows.append((score, uid))
        rows.sort(reverse=True)
        chosen = [uid for _, uid in rows[:per_role]]
        used.update(chosen)
        picked[role] = chosen
        print(f"{role:18s} {len(rows):5d} usable, {len(chosen)} chosen", flush=True)
    sel = {"per_role": per_role, "roles": {r: [{"uid": u, "category": ann[u]["category"], "size_cm": ann[u]["size"],
                                                "rot": ann[u].get("pose_z_rot_angle", 0), "description": (ann[u].get("description") or "")[:160],
                                                "on": [k for k in ("onFloor", "onWall", "onObject", "onCeiling") if ann[u].get(k)],
                                                **{k: lic[u][k] for k in ("path", "license", "author", "url", "faces", "name")}} for u in us]
                                           for r, us in picked.items()}}
    (out / "selection.json").write_text(json.dumps(sel, indent=1))
    print(f"selected {sum(len(v) for v in picked.values())} objects for {sum(1 for v in picked.values() if v)} roles")


def stage_fetch(out: Path, limit: int | None, redo_turned: bool = False) -> None:
    sel = json.loads((out / "selection.json").read_text())
    glb = out / "glb"
    glb.mkdir(parents=True, exist_ok=True)
    report_file = out / "fetched.json"
    report = json.loads(report_file.read_text()) if report_file.exists() else {}
    jobs = [(role, o) for role, objs in sel["roles"].items() for o in objs]
    if limit:
        jobs = jobs[:limit]
    for i, (role, o) in enumerate(jobs):
        uid = o["uid"]
        if uid in report and (glb / f"{uid}.glb").exists() and not (redo_turned and abs(o["rot"] % 6.2832) > 0.05 and abs(o["rot"] % 6.2832 - 6.2832) > 0.05):
            continue
        small = ROLES[role].get("small", False)
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp) / "raw.glb"
            try:
                fetch(f"{HF}/{o['path']}", raw)
                w, d, h = (v / 100 for v in o["size_cm"])
                r = subprocess.run(["node", str(ROOT / "tools/interiors/normalize_glb.mjs"), str(raw), str(glb / f"{uid}.glb"),
                                    "--size", f"{w},{h},{d}", "--rot", str(-o["rot"]), "--tris", "3000" if small else "20000",
                                    "--tex", "512" if small else "1024"], capture_output=True, text=True, timeout=600)
                if r.returncode:
                    raise RuntimeError(r.stderr.strip().splitlines()[-1] if r.stderr.strip() else "normalize failed")
                stats = json.loads(r.stdout.strip().splitlines()[-1])
                report[uid] = {"role": role, **stats}
            except Exception as error:  # noqa: BLE001 -- recorded, the run goes on
                report[uid] = {"role": role, "error": str(error)[:200]}
        report_file.write_text(json.dumps(report, indent=1))
        ok = "ok" if "error" not in report[uid] else report[uid]["error"]
        print(f"[{i + 1}/{len(jobs)}] {role} {uid}: {ok}", flush=True)


def stage_publish(out: Path, store_url: str | None) -> None:
    sel = json.loads((out / "selection.json").read_text())
    report = json.loads((out / "fetched.json").read_text())
    good = [(role, o) for role, objs in sel["roles"].items() for o in objs
            if "error" not in report.get(o["uid"], {"error": 1}) and (out / "glb" / f"{o['uid']}.glb").exists()]
    # Kiln's programs (tools/interiors/kiln/<role>.js, rendered to <out>/kiln/<role>.glb): the roles
    # no usable Objaverse object fills, made here and kept as source.
    kiln = sorted((out / "kiln").glob("*.glb")) if (out / "kiln").exists() else []
    kiln_dims = {}
    if kiln:
        script = ("import {NodeIO} from '@gltf-transform/core';import {getBounds} from '@gltf-transform/functions';"
                  "const io=new NodeIO();const out={};for(const p of process.argv.slice(1)){const d=await io.read(p);"
                  "const b=getBounds(d.getRoot().listScenes()[0]);out[p]=[0,1,2].map(i=>+(b.max[i]-b.min[i]).toFixed(3));}"
                  "console.log(JSON.stringify(out));")
        r = subprocess.run(["node", "--input-type=module", "-e", script, *map(str, kiln)], capture_output=True, text=True, cwd=ROOT / "tools/interiors", check=True)
        kiln_dims = json.loads(r.stdout)
    digest = hashlib.sha256()
    for _, o in sorted(good, key=lambda x: x[1]["uid"]):
        digest.update((out / "glb" / f"{o['uid']}.glb").read_bytes())
    for k in kiln:
        digest.update(k.read_bytes())
    stamp = digest.hexdigest()[:12]
    prefix = f"interior-library/{stamp}"
    if store_url:
        sys.path.insert(0, str(ROOT / "src"))
        from smc.cloud.store import open_store
        store = open_store(store_url, role="public")
        for i, (_, o) in enumerate(good):
            store.put_file(f"{prefix}/{o['uid']}.glb", out / "glb" / f"{o['uid']}.glb", content_type="model/gltf-binary",
                           cache_control="public, max-age=31536000, immutable")
            if i % 50 == 0:
                print(f"uploaded {i + 1}/{len(good)}", flush=True)
        for k in kiln:
            store.put_file(f"{prefix}/kiln/{k.name}", k, content_type="model/gltf-binary", cache_control="public, max-age=31536000, immutable")
    assets = []
    for role, o in good:
        st = report[o["uid"]]
        assets.append({"id": f"objaverse:{o['uid']}", "role": role, "license": USABLE[o["license"]],
                       "source": o["url"] or f"https://objaverse.allenai.org/explore/?query={o['uid']}",
                       "attribution": f"{o['name'] or o['category']} by {o['author'] or 'unknown'} (Objaverse, {USABLE[o['license']]})",
                       "model": f"/store/{prefix}/{o['uid']}.glb", "store": True,
                       "dimensions_m": st["size_m"], "triangles": st["triangles"], "bytes": st["bytes"],
                       "category": o["category"], "description": o["description"], "on": o["on"],
                       "style": "traditional" if any(w in f"{o['description']} {o['name']}".lower() for w in TRADITIONAL) else "contemporary"})
    for k in kiln:
        assets.append({"id": f"kiln:{k.stem}", "role": k.stem, "license": "project", "source": f"tools/interiors/kiln/{k.stem}.js",
                       "attribution": "Kerbside, made with Kiln (instruktlabs/kiln, MIT)", "model": f"/store/{prefix}/kiln/{k.name}", "store": True,
                       "dimensions_m": kiln_dims[str(k)], "bytes": k.stat().st_size, "category": k.stem, "kiln": True})
    LIBRARY.write_text(json.dumps({"schema": "kerbside.interior_library/1", "stamp": stamp,
                                   "source": "Holodeck annotations 2023_09_23 (allenai/Holodeck, Apache-2.0) over Objaverse (allenai/objaverse)",
                                   "licences": "CC-BY-4.0 and CC0-1.0 only; each object credited in its attribution",
                                   "assets": assets}, indent=1))
    print(f"library {stamp}: {len(assets)} assets for {len({a['role'] for a in assets})} roles -> {LIBRARY.relative_to(ROOT)}")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("stage", choices=["licences", "select", "fetch", "publish"])
    p.add_argument("--out", type=Path, default=OUT)
    p.add_argument("--per-role", type=int, default=8)
    p.add_argument("--limit", type=int)
    p.add_argument("--redo-turned", action="store_true", help="normalize again the objects with an annotated turn")
    p.add_argument("--store", default=os.environ.get("KERBSIDE_PUBLIC_STORE"))
    a = p.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    if a.stage == "licences":
        stage_licences(a.out)
    elif a.stage == "select":
        stage_select(a.out, a.per_role)
    elif a.stage == "fetch":
        stage_fetch(a.out, a.limit, a.redo_turned)
    else:
        stage_publish(a.out, a.store)


if __name__ == "__main__":
    main()
