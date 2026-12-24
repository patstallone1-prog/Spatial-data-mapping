"""What a vision model is asked about one measured roof: two pictures, a short closed question, and how its answer
is read back. The model never gives an outline, a position, a size or a colour: those are measured. It chooses the
shape and the covering among the entries that fit the measurements, and says what each numbered thing is, if anything.
"""

from __future__ import annotations

import json
import math
import re

import cv2
import numpy as np

import colour
import fit
import surface
from labelsheet import relief
from windows import CELL, FLIGHTS, Store

LONG_SIDE_PX = 1000   # of each picture; a source cell is 0.25 m, so more pixels would show nothing more
THINGS_MAX = 24
KINDS = {
    "light_well": "a shaft down between walls", "stair_room": "a stair head or lift room", "roof_room": "a larger room on the roof",
    "skylight": "a skylight or glass", "chimney": "a chimney", "vent": "a vent, pipe or small cap", "machinery": "a unit or ducts",
    "raised_box": "something raised, kind not clear", "platform": "a low raised platform", "solar_array": "solar panels", "deck": "a deck or terrace",
    "railing": "a railing or fence", "planter": "plants in boxes or beds", "dormer": "a dormer", "patch": "only a patch of another colour or covering",
    "tree_over": "a tree crown", "wall_edge": "only the wall, parapet or roof edge itself", "nothing": "nothing there, a shadow or a stain"}


def _panel(frame, image, s, ring, m) -> np.ndarray:
    out = image.copy()
    pts = np.int32([(int((q[0] + 0.5) * s), int((q[1] + 0.5) * s)) for q in frame.to_px(np.asarray(ring) + m)])
    cv2.polylines(out, [pts], True, (255, 0, 255), 1, cv2.LINE_AA)
    x0, y0 = np.maximum(pts.min(0) - int(1.5 / CELL * s), 0)
    x1, y1 = pts.max(0) + int(1.5 / CELL * s)
    return out[y0:y1, x0:x1], (int(x0), int(y0))


def numbered(result: dict) -> list[dict]:
    """The things put to the model, the largest first when there are too many. Parapets are measured, not asked."""
    things = [f for f in result["features"] if f["kind"] != "parapet"]
    if len(things) > THINGS_MAX:
        size = {f["id"]: (f.get("area_m2") or 0.3) for f in things}
        keep = {f["id"] for f in sorted(things, key=lambda f: -size[f["id"]])[:THINGS_MAX]}
        things = [f for f in things if f["id"] in keep]
    return things


def pictures(store: Store, building: dict, frame, result: dict) -> list[bytes]:
    h = store.heights(frame)
    moved = np.array(result["place"]["outline_moved_m"])
    m = np.array([moved @ frame.u, moved @ frame.v])
    z = surface.fill(h["mid"], h["valid"])
    wide, deep = np.ptp(np.asarray(result["outline"]), 0) / CELL + 12
    s = max(2, min(14, int(LONG_SIDE_PX // max(2 * wide, deep))))
    shots = []
    for key in FLIGHTS:
        src = result["sources"].get(key)
        photo = store.photo(key, frame, tuple(src["offset_m"]) if src and src.get("offset_m") else (0.0, 0.0), 2)
        if photo is None:
            shots.append(np.full((frame.rows * s, frame.cols * s, 3), 128, np.uint8))
            continue
        rgb = np.uint8(np.clip(photo["rgb"].astype(np.float32) * (1.25 if key.endswith("2022") else 1.0), 0, 255))
        shots.append(cv2.resize(rgb, (frame.cols * s, frame.rows * s), interpolation=cv2.INTER_CUBIC))
    height = cv2.resize(relief(z), (frame.cols * s, frame.rows * s), interpolation=cv2.INTER_NEAREST)
    main = next((p for p in result["parts"] if p["id"] == result["main_part"]), {})
    best = shots[1] if main.get("colour", {}).get("source") == "noaa-2025" else shots[0]
    clean = np.hstack([_panel(frame, p, s, result["outline"], m)[0] for p in shots])
    marked = []
    for p in (best, height):
        p = p.copy()
        for n, f in enumerate(numbered(result), 1):
            _mark(p, frame, s, m, n, f)
        marked.append(_panel(frame, p, s, result["outline"], m)[0])
    return [_jpeg(clean), _jpeg(np.hstack(marked))]


def _mark(image, frame, s, m, n, f) -> None:
    def px(p):
        q = frame.to_px((np.asarray(p, float) + m)[None])[0]
        return int((q[0] + 0.5) * s), int((q[1] + 0.5) * s)

    if "from" in f:
        a, b = px(f["from"]), px(f["to"])
        cv2.line(image, a, b, (255, 230, 0), 1, cv2.LINE_AA)
        at = a
    elif f.get("ring"):
        pts = np.int32([px(p) for p in f["ring"]])
        x0, y0 = pts.min(0) - 2
        x1, y1 = pts.max(0) + 2
        cv2.rectangle(image, (int(x0), int(y0)), (int(x1), int(y1)), (255, 230, 0), 1)
        at = (int(x0), int(y0))
    else:
        c = px(f["at"])
        r = max(5, int(max(f["size"]) / 2 / CELL * s) + 3)
        cv2.circle(image, c, r, (255, 230, 0), 1, cv2.LINE_AA)
        at = (c[0] + r, c[1] - r)
    cv2.putText(image, str(n), (at[0] + 1, at[1] - 1), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 3, cv2.LINE_AA)
    cv2.putText(image, str(n), (at[0] + 1, at[1] - 1), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 230, 0), 1, cv2.LINE_AA)


def _jpeg(rgb: np.ndarray) -> bytes:
    side = max(rgb.shape[:2])
    if side > LONG_SIDE_PX:
        k = LONG_SIDE_PX / side
        rgb = cv2.resize(rgb, (int(rgb.shape[1] * k), int(rgb.shape[0] * k)), interpolation=cv2.INTER_AREA)
    return cv2.imencode(".jpg", rgb[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 90])[1].tobytes()


def shapes_for(vocabulary: dict, result: dict, most: int = 7) -> list[str]:
    """The entries the measurements leave open."""
    d = result["shape"]["numbers"]
    ranked = sorted(((fit.score(e, d), e["id"]) for e in vocabulary["shapes"]), reverse=True)
    return [i for s, i in ranked[:most] if s > 0.45] or [i for _, i in ranked[:3]]


def materials_for(vocabulary: dict, result: dict, most: int = 8) -> list[str]:
    part = next((p for p in result["parts"] if p["id"] == result["main_part"]), None)
    if not part or "colour" not in part or part["colour"].get("only_in_shade"):
        return []
    ranked = colour.rank_materials(vocabulary["materials"], part["colour"]["lab"], part["pitch_deg"], part["material"]["grain"], part.get("lidar_strength"))
    return [m["id"] for s, m in ranked[:most] if s > 0.12]


def question(vocabulary: dict, result: dict) -> tuple[str, dict]:
    names = {e["id"]: e["name"] for e in vocabulary["shapes"]}
    stuff = {e["id"]: e["name"] for e in vocabulary["materials"]}
    # In alphabetical order, so the list does not give away what the measurements prefer.
    shapes, materials, things = sorted(shapes_for(vocabulary, result)), sorted(materials_for(vocabulary, result)), numbered(result)
    lines = []
    for n, f in enumerate(things, 1):
        if "from" in f:
            size = f"line {math.dist(f['from'], f['to']):.1f} m long"
        else:
            size = f"{f['size'][0]:.1f} x {f['size'][1]:.1f} m"
        up = f", {f['height_m']:.1f} m above the roof" if f.get("height_m") else f", {f['depth_m']:.1f} m deep" if f.get("depth_m") else ""
        lines.append(f"{n}: {size}{up}")
    text = f"""You look straight down on one San Francisco roof, outlined in magenta. The street side is at the bottom.
Picture 1: the same roof on two dates, August 2022 (left) and February 2025 (right). One pixel of the source is 0.25 m, so small things are blurs.
Picture 2: left, one of the photographs with numbered marks; right, the measured heights as a shaded relief (yellow high, purple low) with the same marks.
Only the outlined roof counts, not its neighbours. Shadows are dark blue. Height comes from a laser survey and is right; the photographs may be shifted by up to a metre.

1. Shape of the whole roof. Choose one:
{chr(10).join(f"- {i}: {names[i]}" for i in shapes)}
- none_fits
"""
    if materials:
        text += f"""
2. Covering of its largest part. Choose one:
{chr(10).join(f"- {i}: {stuff[i]}" for i in materials)}
- cannot_tell
"""
    if things:
        text += f"""
3. What is at each number? Measured size:
{chr(10).join(lines)}
Choose for each one of:
{chr(10).join(f"- {k}: {v}" for k, v in KINDS.items())}
Say wall_edge or nothing whenever that is what you see. Do not guess a kind the pictures do not show: then say raised_box.
"""
    text += """
Answer with JSON only, no other words:
{"shape": "...", "covering": "...", "things": {"1": "...", "2": "..."}}"""
    return text, {"shapes": shapes, "materials": materials, "things": [f["id"] for f in things]}


def read_back(text: str, asked: dict) -> dict:
    """The answer, held to what was asked. Raises ValueError when there is no usable JSON in it."""
    text = re.sub(r"<think>.*?</think>", "", text or "", flags=re.S)
    found = None
    for start in [m.start() for m in re.finditer(r"\{", text)]:
        try:
            got, _ = json.JSONDecoder().raw_decode(text[start:])
        except ValueError:
            continue
        if isinstance(got, dict) and "shape" in got:
            found = got
            break
    if found is None:
        raise ValueError("no answer in JSON")
    shape = str(found.get("shape", "")).strip()
    cover = str(found.get("covering", "")).strip()
    things = found.get("things") if isinstance(found.get("things"), dict) else {}
    kinds = {}
    for n, i in enumerate(asked["things"], 1):
        k = str(things.get(str(n), "")).strip()
        if k in KINDS:
            kinds[i] = k
    return {"shape": shape if shape in asked["shapes"] or shape == "none_fits" else None,
            "covering": cover if cover in asked["materials"] else None, "covering_open": cover == "cannot_tell",
            "things": kinds, "unanswered": len(asked["things"]) - len(kinds)}
