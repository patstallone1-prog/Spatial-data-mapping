"""plot.py run.json k out.png: the k-th plotted place of an island audit (audit.js with
window.__islandAuditOpts.plots), from above, north up. Lattice: dark road, brown road where an
island was said to be, pale green island, white off the road. Rings: green laid, red said.
Magenta: pavement on the road; blue: paint on an island. Dots: things standing (red on the road,
green on an island, grey off it). Orange ticks: sign plates, the tick toward the way they face."""
import json
import math
import sys

from PIL import Image, ImageDraw

text = open(sys.argv[1]).read()
run = json.loads(text[text.find("{"):])
audit = [s["value"] for s in run["steps"] if isinstance(s.get("value"), dict) and "categories" in s["value"]][-1]
p = audit["plots"][int(sys.argv[2])]
cx, cz, R = p["x"], p["z"], p["r"]
size = 1000
sc = size / (2 * R)
im = Image.new("RGB", (size, size), (255, 255, 255))
dr = ImageDraw.Draw(im)
P = lambda x, z: ((x - cx + R) * sc, (z - cz + R) * sc)
col = {"r": (70, 70, 74), "s": (150, 95, 50), "i": (190, 235, 190), ".": (250, 250, 250)}
st = 0.5
for j, row in enumerate(p["lattice"]):
    for i, ch in enumerate(row):
        x, z = cx - R + i * st, cz - R + j * st
        a, b = P(x - st / 2, z - st / 2), P(x + st / 2, z + st / 2)
        dr.rectangle([a, b], fill=col.get(ch, (0, 0, 0)))
for key, tri, kind in p["tris"]:
    pts = [P(tri[0], tri[1]), P(tri[2], tri[3]), P(tri[4], tri[5])]
    dr.polygon(pts, fill=(235, 0, 235) if kind == "remnant" else (40, 90, 255))
for ring in p["said"]:
    dr.line([P(x, z) for x, z in ring + ring[:1]], fill=(220, 30, 30), width=2)
for ring in p["laid"]:
    dr.line([P(x, z) for x, z in ring + ring[:1]], fill=(0, 150, 0), width=3)
for it in p["items"]:
    x, z = it[0], it[1]
    if it[2] == "stop_pad":
        yaw, L, D = it[4], it[5], it[6]
        ux, uz = math.cos(yaw), -math.sin(yaw)
        vx, vz = -uz, ux
        corners = [(x + ux * a * L / 2 + vx * b * D / 2, z + uz * a * L / 2 + vz * b * D / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        dr.polygon([P(*c) for c in corners], outline=(0, 120, 255), width=3)
        continue
    c = {"road": (255, 0, 0), "island": (0, 160, 0)}.get(it[3], (120, 120, 120))
    a = P(x, z)
    dr.ellipse([a[0] - 4, a[1] - 4, a[0] + 4, a[1] + 4], fill=c)
for x, z, yaw, style, gnd, label in p["plates"]:
    a = P(x, z)
    b = P(x + math.sin(yaw) * 1.6, z + math.cos(yaw) * 1.6)
    dr.line([a, b], fill=(255, 140, 0), width=3)
    dr.ellipse([a[0] - 3, a[1] - 3, a[0] + 3, a[1] + 3], outline=(255, 0, 0) if gnd == "road" else (0, 0, 0))
dr.text((8, 8), f"({cx}, {cz}) r {R} m", fill=(0, 0, 0))
im.save(sys.argv[3])
