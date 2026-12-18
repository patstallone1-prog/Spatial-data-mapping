"""plot.py run.json k out.png: the k-th plotted place (or "c3": the third worst corner) of a sidewalk audit (audit.js with
window.__sidewalkAuditOpts.plots), from above, north up, 0.5 m cells. Where a sidewalk should be
(bright): walk pale grey, walk on the roadway at a corner magenta, low concrete tan, road red, other green, bare or nothing black. Elsewhere
(dim): the same, darker."""
import json
import sys

from PIL import Image, ImageDraw

text = open(sys.argv[1]).read()
run = json.loads(text[text.find("{"):])
audit = [s["value"] for s in run["steps"] if isinstance(s.get("value"), dict) and "classes" in s["value"]][-1]
which = sys.argv[2]
p = audit["cornerPlots"][int(which[1:])] if which.startswith("c") else audit["plots"][int(which)]
rows = p["rows"]
px = 8
im = Image.new("RGB", (len(rows[0]) * px, len(rows) * px), (255, 255, 255))
dr = ImageDraw.Draw(im)
bright = {"X": (255, 0, 255), "W": (215, 215, 210), "L": (200, 170, 110), "R": (230, 30, 30), "O": (40, 170, 40), "B": (0, 0, 0), "N": (0, 0, 0)}
dim = {"w": (150, 150, 150), "l": (130, 110, 70), "r": (60, 60, 66), "o": (30, 90, 30), "b": (25, 25, 60), "n": (255, 255, 255)}
for j, row in enumerate(rows):
    for i, ch in enumerate(row):
        col = bright.get(ch) or dim.get(ch, (255, 0, 255))
        dr.rectangle([i * px, j * px, (i + 1) * px - 1, (j + 1) * px - 1], fill=col)
dr.text((6, 6), f"({p['x']}, {p['z']}) r {p['r']} m", fill=(255, 255, 0))
im.save(sys.argv[3])
