#!/usr/bin/env python3
"""Hold results against roofs labelled by hand. Labels are made from the raw pictures, before any result.

    python tools/vision/roofs/score.py --work work/ --roofs roofs/ --test test/ [--round before] [--false false.json]

``--false``: {"M00": ["f3", ...]}: features I looked at and found to be nothing, or the wrong thing.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import colour  # noqa: E402
import fit  # noqa: E402
import place  # noqa: E402
from measure import frame_for  # noqa: E402
from windows import CELL, Store  # noqa: E402

RAISED = {"stair_room", "roof_room", "platform", "raised_box", "machinery", "skylight", "chimney", "vent", "dormer"}
#: Which found kinds count as having seen a labelled thing at all, and which as having named it.
SEEN = {"vent": RAISED, "skylight": RAISED | {"light_well", "patch"}, "thing": RAISED | {"railing", "deck", "patch", "light_well"},
        "raised": RAISED, "wall": RAISED | {"railing"}, "machinery": RAISED, "stair_room": RAISED, "chimney": RAISED,
        "dormer": RAISED, "deck": {"deck"}, "solar_array": {"solar_array"}, "light_well": {"light_well"}, "patch": {"patch", "deck"}, "tree_over": {"tree_over"}}
NAMED = {"raised": RAISED - {"vent", "skylight", "chimney"}, "wall": {"raised_box", "railing", "machinery"}, "thing": SEEN["thing"],
         "stair_room": {"stair_room", "roof_room"}}


def centre(f: dict) -> np.ndarray:
    return np.array(f["at"]) if "at" in f else (np.array(f["from"]) + np.array(f["to"])) / 2


def match(label: list, found: list[dict], move: np.ndarray, used: set) -> tuple[dict | None, float]:
    kind, x, y, w, h = label
    best, gap = None, 99.0
    for f in found:
        if f["id"] in used or f["kind"] not in SEEN[kind]:
            continue
        d = float(np.hypot(*(centre(f) + move - (x, y))))
        reach = max(1.25, 0.45 * max(w, h))
        if d <= reach and (d - (0.5 if f["kind"] in NAMED.get(kind, {kind}) else 0)) < gap:
            best, gap = f, d - (0.5 if f["kind"] in NAMED.get(kind, {kind}) else 0)
    return best, float(np.hypot(*(centre(best) + move - (x, y)))) if best else 99.0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--roofs", required=True, type=Path)
    parser.add_argument("--test", required=True, type=Path)
    parser.add_argument("--round", default="before")
    parser.add_argument("--false", type=Path)
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    store = Store(args.work)
    everyone = {b["id"]: b for b in json.loads((args.work / "buildings.json").read_text())["buildings"]}
    looks = [json.loads(line) for line in (args.work / "looks.jsonl").read_text().splitlines()]
    known = {r["id"]: r for r in looks if "at" in r}
    gains = {k: v["power"] for k, v in json.loads((args.work / "greycard.json").read_text()).items()}
    wrong = json.loads(args.false.read_text()) if args.false else {}
    tally: Counter = Counter()
    seen, named, total = Counter(), Counter(), Counter()
    offs, de, de_final, sizes = [], [], [], []
    false_kinds, out_kinds = Counter(), Counter()
    lines = []
    for sample in sorted(args.test.glob("sample_*.json")):
        tag = sample.stem.split("_")[1]
        labels_path = args.test / f"labels_{tag}.json"
        if not labels_path.exists():
            continue
        labels = json.loads(labels_path.read_text())
        for s in json.loads(sample.read_text())["sample"]:
            want = labels.get(s["n"])
            path = args.roofs / f"{s['id']}.json"
            if want is None or (args.round not in ("all", s["round"])) or not path.exists():
                continue
            got = json.loads(path.read_text())
            tally["roofs"] += 1
            if got["state"] != "measured":
                lines.append(f"{s['n']} {got['state']}")
                continue
            frame = frame_for(everyone[s["id"]])
            moved = np.array(got["place"]["outline_moved_m"])
            move = np.array([moved @ frame.u, moved @ frame.v])
            shape = got["shape"]["id"]
            tally["shape_first"] += shape == want["shape"][0]
            tally["shape_ok"] += shape in want["shape"]
            tally["shape_or_second"] += shape in want["shape"] or got["shape"]["runner_up"]["id"] in want["shape"]
            tally["coarse_ok"] += fit.coarse(shape) in {fit.coarse(w) for w in want["shape"]}
            tally["none_fits"] += shape == "none_fits"
            note = f"{s['n']} {shape}{'' if shape in want['shape'] else ' X(' + want['shape'][0] + ')'}"
            if want.get("colour"):
                flight, x, y, w, h = want["colour"]
                me = known[s["id"]]
                rule = place.expected_lean(list(known.values()), flight, me["at"], me["height"])
                shift = (float(rule[0] @ frame.u), float(rule[0] @ frame.v)) if rule else (0, 0)
                photo = store.photo(flight, frame, shift)
                lab = colour.to_lab(photo["rgb"], gains[flight])
                px = frame.to_px(np.array([[x - w / 2, y + h / 2], [x + w / 2, y - h / 2]]))
                c0, r0, c1, r1 = (int(round(v)) for v in (px[0][0], px[0][1], px[1][0], px[1][1]))
                truth = np.median(lab[r0:r1 + 1, c0:c1 + 1].reshape(-1, 3), 0)
                part = _part_at(got, np.array([x, y]) - move)
                if part and "colour" in part:
                    same = part["colour"]["by_date"].get(flight)
                    if same:
                        de.append(colour.delta_e(truth, _lab_of(same)))
                    de_final.append(colour.delta_e(truth, part["colour"]["lab"]))
                    material = part["material"]["id"]
                    tally["material_n"] += 1
                    ok = material in want["material"]
                    tally["material_ok"] += ok
                    families = {m["family"] for m in fit.load()["materials"] if m["id"] in want["material"]}
                    tally["family_ok"] += part["material"]["family"] in families
                    note += f" | {material}{'' if ok else ' X'} dE {de_final[-1]:.0f}"
                else:
                    note += " | no part there"
            used: set = set()
            missed = []
            for label in want["features"]:
                total[label[0]] += 1
                f, d = match(label, got["features"], move, used)
                if f is None:
                    missed.append(label[0])
                    continue
                used.add(f["id"])
                seen[label[0]] += 1
                named[label[0]] += f["kind"] in NAMED.get(label[0], {label[0]})
                offs.append(d)
                if "size" in f:
                    sizes.append(abs(max(f["size"]) - max(label[3:])))
            sides = {f["faces"] for f in got["features"] if f["kind"] == "parapet"}
            for side in want.get("parapet", []):
                total["parapet"] += 1
                seen["parapet"] += side in sides
                named["parapet"] += side in sides
            out_kinds.update(f["kind"] for f in got["features"])
            for f in got["features"]:
                if f["id"] in wrong.get(s["n"], []):
                    false_kinds[f["kind"]] += 1
            lines.append(note + (f" | missed {missed}" if missed else ""))
    if not args.quiet:
        print("\n".join(lines))
    n = max(tally["roofs"], 1)
    print(f"\nroofs {tally['roofs']}: shape accepted {tally['shape_ok']}/{n}, my first choice {tally['shape_first']}/{n}, "
          f"accepted with runner-up {tally['shape_or_second']}/{n}, coarse class {tally['coarse_ok']}/{n}, none_fits {tally['none_fits']}")
    m = max(tally["material_n"], 1)
    print(f"material (closed list, my accepted ids) {tally['material_ok']}/{m}, family {tally['family_ok']}/{m}")
    if de:
        print(f"colour, same photograph: median dE00 {np.median(de):.1f}, 90% {np.percentile(de, 90):.1f}; as published: median {np.median(de_final):.1f}, 90% {np.percentile(de_final, 90):.1f}")
    rows = defaultdict(str)
    for k in total:
        rows[k] = f"  {k}: seen {seen[k]}/{total[k]}, named {named[k]}/{total[k]}"
    print("features I labelled\n" + "\n".join(rows[k] for k in sorted(rows)))
    print(f"  all: seen {sum(seen.values())}/{sum(total.values())}, named {sum(named.values())}/{sum(total.values())}")
    if offs:
        print(f"position error: median {np.median(offs):.2f} m, 90% {np.percentile(offs, 90):.2f} m; length error median {np.median(sizes):.2f} m")
    if wrong:
        print("found by the reader / of those judged false by eye: " + ", ".join(f"{k} {v}/{false_kinds[k]}" for k, v in out_kinds.most_common()))
    return 0


def _lab_of(hex_: str) -> np.ndarray:
    return colour.to_lab(np.array([[[int(hex_[i:i + 2], 16) for i in (1, 3, 5)]]], np.uint8))[0, 0]


def _part_at(got: dict, xy: np.ndarray) -> dict | None:
    import cv2

    inside = [p for p in got["parts"] if p["ring"] and cv2.pointPolygonTest(np.float32(p["ring"]), (float(xy[0]), float(xy[1])), False) >= 0]
    return min(inside, key=lambda p: p["area_m2"]) if inside else next((p for p in got["parts"] if p["id"] == got["main_part"]), None)


assert CELL == 0.25

if __name__ == "__main__":
    raise SystemExit(main())
