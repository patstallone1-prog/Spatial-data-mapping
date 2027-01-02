"""Pictures of the race courses on the streets as they are drawn (tools/race/map.mjs writes what this reads).

    python tools/race/draw.py <folder> [course ...]     # <course>.png the whole, <course>-bends.png each bend from near
"""

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

LINE, ROOM = (0, 100, 255), (255, 140, 0)


def font(size: int) -> ImageFont.ImageFont:
    for name in ("/System/Library/Fonts/Supplemental/Arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def piece(doc: dict, gray: np.ndarray, box: tuple[float, float, float, float], width: int) -> Image.Image:
    """The roadway in ``box`` (x0, z0, x1, z1) with the line on it, and how far beside it a car has room."""
    r, k = doc["R"], width / (box[2] - box[0])
    i0, j0, i1, j1 = (round((box[n] - doc["x0" if n % 2 == 0 else "z0"]) / r) for n in range(4))
    size = (width, round((box[3] - box[1]) * k))
    image = Image.fromarray(gray).crop((i0, j0, i1, j1)).resize(size, Image.NEAREST).convert("RGB")
    draw = ImageDraw.Draw(image)
    course = doc["course"]
    line = course["pts"] + (course["pts"][:1] if course["ring"] else [])
    at = [((x - box[0]) * k, (z - box[1]) * k) for x, z in line]
    for side, room in ((-1, course["left"]), (1, course["right"])):
        for i in range(1, len(course["pts"]) - 1):
            (ax, az), (bx, bz) = at[i - 1], at[i + 1]
            length = math.hypot(bx - ax, bz - az) or 1
            out = room[i] * k * side
            x, z = at[i][0] - (bz - az) / length * out, at[i][1] + (bx - ax) / length * out
            draw.ellipse([x - 1.5, z - 1.5, x + 1.5, z + 1.5], fill=ROOM)
    draw.line(at, fill=LINE, width=max(2, round(0.5 * k)), joint="curve")
    return image


def bends(course: dict) -> list[int]:
    """Where the line turns most, one place for each bend."""
    pts, n = course["pts"], len(course["pts"])

    def heading(i: int) -> float:
        a, b = pts[max(0, i - 1)], pts[min(n - 1, i + 1)]
        return math.atan2(b[1] - a[1], b[0] - a[0])

    turn = [abs(math.remainder(heading(min(n - 1, i + 4)) - heading(max(0, i - 4)), math.tau)) for i in range(n)]
    found: list[int] = []
    for i in sorted(range(n), key=lambda i: -turn[i]):
        if turn[i] > 0.35 and all(abs(i - j) > 14 for j in found):
            found.append(i)
    return sorted(found)


def main() -> None:
    folder = Path(sys.argv[1])
    for path in sorted(folder.glob("*.json")):
        if len(sys.argv) > 2 and path.stem not in sys.argv[2:]:
            continue
        doc = json.loads(path.read_text())
        gray = np.fromfile(path.with_suffix(".gray"), dtype=np.uint8).reshape(doc["h"], doc["w"])
        course = doc["course"]
        box = (doc["x0"], doc["z0"], doc["x0"] + doc["w"] * doc["R"], doc["z0"] + doc["h"] * doc["R"])
        whole = piece(doc, gray, box, 1700)
        k, draw = 1700 / (box[2] - box[0]), ImageDraw.Draw(whole)
        for name, ax, az, bx, bz in doc["names"]:
            x, z = ((ax + bx) / 2 - box[0]) * k, ((az + bz) / 2 - box[1]) * k
            if 0 < x < whole.width and 0 < z < whole.height:
                draw.text((x, z), name, font=font(13), fill=(20, 20, 110), anchor="mm")
        for (x, z), word in ((course["pts"][0], "start"), (course["pts"][-1], "finish")):
            draw.text(((x - box[0]) * k, (z - box[1]) * k - 16), word, font=font(20), fill=(200, 0, 0), anchor="mm")
        draw.text((10, 8), f"{course['name']}: {course['length']:.0f} m", font=font(24), fill=LINE)
        whole.save(folder / f"{path.stem}.png")
        spots, side = bends(course), 420
        across = 4
        sheet = Image.new("RGB", (across * side, max(1, math.ceil(len(spots) / across)) * side), "white")
        for n, i in enumerate(spots):
            x, z = course["pts"][i]
            part = piece(doc, gray, (x - 32, z - 32, x + 32, z + 32), side - 6)
            ImageDraw.Draw(part).text((6, 4), f"{i * course['step']:.0f} m", font=font(18), fill=(200, 0, 0))
            sheet.paste(part, (n % across * side, n // across * side))
        sheet.save(folder / f"{path.stem}-bends.png")
        print(path.stem, len(spots), "bends")


if __name__ == "__main__":
    main()
