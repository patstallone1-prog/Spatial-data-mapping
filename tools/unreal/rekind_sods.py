"""The grass squares a city's map already holds, told again which are a park's (docs/183).

    python3 tools/unreal/rekind_sods.py <the map's actor folder> <out folder>

An export of before 27 December 2026 packed a lawn's and a park's squares alike, and gave every one
the old short blades' length; the tufts need the kind. Nothing else about a square changes (where it
is, how high, which of its sixteen pieces grow), so the map's own bytes are read out of its grass
fields, the last bytes of each square are set as grass_sods.mjs now writes them, and refresh_looks.py
plants them back. A wood's squares are known by how thinly they grew. Parks are the page's own rings
(data/sf_public_works/ground_cover.json).
"""

from __future__ import annotations

import json
import struct
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOD = 16
#: SWARD (docs/grass-strands.mjs), and KIND_STEP (grass_sods.mjs): held to them by tests/test_unreal_refresh.py.
SWARD = {"lawn": (1.0, 0.3, 0), "park": (1.0, 0.52, 1), "forest": (0.86, 1.5, 3)}
KIND_STEP = 30
FRAME = {"lon": -122.41975, "lat": 37.79775, "per_lon": 87962.73524906783, "per_lat": 111320}


def plausible(rows: bytes) -> bool:
    """Whether these bytes are packed squares: row by row, west to east, none of them empty."""
    last = None
    for k in range(0, len(rows), SOD):
        i, j, y, mask = struct.unpack_from("<hhfH", rows, k)
        if not mask or not -60 < y < 400 or (last is not None and (j, i) <= last):
            return False
        last = (j, i)
    return True


def packed(actor: bytes) -> bytes | None:
    """The squares in a grass field's file: a count of bytes, then that many (the longest such run)."""
    best = None
    for at in range(0, len(actor) - 20):
        n = struct.unpack_from("<i", actor, at)[0]
        if n < SOD or n % SOD or at + 4 + n > len(actor) or (best and n <= len(best)):
            continue
        head = actor[at + 4:at + 4 + min(n, SOD * 40)]
        if plausible(head) and plausible(actor[at + 4:at + 4 + n]):
            best = actor[at + 4:at + 4 + n]
    return best


def park_rows(cover: dict) -> list[list[tuple[float, float]]]:
    f = FRAME
    return [[((lon - f["lon"]) * f["per_lon"], (f["lat"] - lat) * f["per_lat"]) for lon, lat in park["p"]] for park in cover["parks"]]


def in_parks(rings, points: list[tuple[int, int]], side: float = 0.5) -> set[tuple[int, int]]:
    """Which squares have their middle in a park (each row's crossings, once)."""
    wanted: dict[int, list[int]] = {}
    for i, j in points:
        wanted.setdefault(j, []).append(i)
    out = set()
    for ring in rings:
        z0, z1 = min(z for _, z in ring), max(z for _, z in ring)
        for j, row in wanted.items():
            z = (j + 0.5) * side
            if not z0 <= z <= z1:
                continue
            cut = sorted(ax + (z - az) / (bz - az) * (bx - ax)
                         for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]) if (az > z) != (bz > z))
            for a, b in zip(cut[::2], cut[1::2]):
                out.update((i, j) for i in row if a <= (i + 0.5) * side <= b)
    return out


def rekind(rows: bytes, rings) -> tuple[bytes, Counter]:
    out, seen = bytearray(rows), Counter()
    places = [struct.unpack_from("<hh", rows, k) for k in range(0, len(rows), SOD)]
    parks = in_parks(rings, places)
    for n, place in enumerate(places):
        k = n * SOD
        old_kind, thin = struct.unpack_from("<b", rows, k + 14)[0], rows[k + 12] < 128
        name = "forest" if thin or old_kind == SWARD["forest"][2] * KIND_STEP else "park" if place in parks else "lawn"
        cover, length, kind = SWARD[name]
        out[k + 12], out[k + 13] = round(cover * 255), round(length * 100)
        struct.pack_into("<b", out, k + 14, kind * KIND_STEP)
        seen[name] += 1
    return bytes(out), seen


def main(actors: Path, out: Path) -> dict:
    rings = park_rows(json.loads((ROOT / "data/sf_public_works/ground_cover.json").read_text()))
    out.mkdir(parents=True, exist_ok=True)
    fields = {}
    for path in sorted(actors.rglob("*.uasset")):
        raw = path.read_bytes()
        if b"KerbsideGrassField" not in raw or not (rows := packed(raw)):
            continue
        made, seen = rekind(rows, rings)
        file = out / f"{path.stem}.sods"
        file.write_bytes(made)
        i, j = struct.unpack_from("<hh", rows, 0)
        fields[path.stem] = {"file": str(file), "count": len(made) // SOD, "first": [i, j], **seen}
    (out / "fields.json").write_text(json.dumps(fields, indent=1) + "\n")
    return fields


if __name__ == "__main__":
    made = main(Path(sys.argv[1]).expanduser(), Path(sys.argv[2]).expanduser())
    total = Counter()
    for field in made.values():
        total.update({k: v for k, v in field.items() if k in (*SWARD, "count")})
    print(len(made), "fields", dict(total))
