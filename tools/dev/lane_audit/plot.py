"""plot.py run.json k out.png: the k-th plotted place of a lane audit (audit.js with
window.__laneAuditOpts.plots), from above, north up. Ground: dark roadway, slate a junction's box,
pale green island, white off the road. Rings: green the islands laid, red the rings said. Paint:
yellow centre / median-edge / fill-yellow lines, white lane / edge / fill-white lines, orange
transitions; pale blue the crossings, the stop lines and words, the bus boxes; orange arrows.
The City's lanes: magenta the kerb lane (0), cyan the next ones, each lane's middle. docs/136a."""
import json
import sys

from PIL import Image, ImageDraw

text = open(sys.argv[1]).read()
run = json.loads(text[text.find("{"):])
audit = [s["value"] for s in run["steps"] if isinstance(s.get("value"), dict) and "categories" in s["value"] and "city" in s["value"]][-1]
p = audit["plots"][int(sys.argv[2])]
cx, cz, R = p["x"], p["z"], p["r"]
size = 1000
sc = size / (2 * R)
im = Image.new("RGB", (size, size), (255, 255, 255))
dr = ImageDraw.Draw(im)


def P(x, z):
    return ((x - cx + R) * sc, (z - cz + R) * sc)


col = {"r": (70, 70, 74), "b": (95, 105, 125), "i": (190, 235, 190), ".": (250, 250, 250)}
st = 0.5
for j, row in enumerate(p["lattice"]):
    for i, ch in enumerate(row):
        x, z = cx - R + i * st, cz - R + j * st
        dr.rectangle([P(x - st / 2, z - st / 2), P(x + st / 2, z + st / 2)], fill=col.get(ch, (0, 0, 0)))
for key, tri in p["tris"]:
    dr.polygon([P(tri[0], tri[1]), P(tri[2], tri[3]), P(tri[4], tri[5])], fill=(150, 190, 230) if key == "crossing" else (120, 170, 255))
for ring in p["said"]:
    dr.line([P(x, z) for x, z in ring + ring[:1]], fill=(220, 30, 30), width=2)
for ring in p["laid"]:
    dr.line([P(x, z) for x, z in ring + ring[:1]], fill=(0, 150, 0), width=3)
lc = {"centre": (240, 190, 20), "median-edge": (240, 190, 20), "fill-yellow": (200, 150, 0), "transition": (255, 120, 0)}
for kind, pts in p["lines"]:
    dr.line([P(x, z) for x, z in pts], fill=lc.get(kind, (255, 255, 255)), width=3 if kind != "lane" else 2)
for j, poly in p["city"]:
    dr.line([P(x, z) for x, z in poly], fill=(230, 0, 200) if j == 0 else (0, 200, 230), width=2)
for x, z, ux, uz in p.get("arrows", []):
    dr.line([P(x - ux * 1.3, z - uz * 1.3), P(x + ux * 1.3, z + uz * 1.3)], fill=(255, 120, 0), width=4)
dr.text((8, 8), f"({cx}, {cz}) r {R} m", fill=(0, 0, 0))
im.save(sys.argv[3])
