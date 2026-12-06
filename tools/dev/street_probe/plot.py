"""plot.py run.json k cx cz R out.png: the k-th __dump of a kb_page run from above, coloured by
surface, the highest drawn last (magenta: the underlay showing; black: nothing drawn)."""
import json
import sys
from PIL import Image, ImageDraw
path, k, cx, cz, R, out = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5]), sys.argv[6]
t = open(path).read()
d = json.loads(t[t.find("{"):])
D = [s["value"] for s in d["steps"] if "__dump" in s.get("eval", "")][k]
COL = {"road": (60, 60, 64), "walk_underlay": (255, 0, 255), "walk": (190, 190, 185), "kerb": (255, 140, 0), "median": (120, 200, 255), "tactile_warning": (230, 200, 40),
       "crossing": (250, 250, 250), "waterworks:gutter": (90, 120, 90), "parking_lot": (80, 80, 110), "plaza": (150, 220, 150), "walk_narrow": (170, 170, 220)}
W = 1100
sc = W / (2 * R)
im = Image.new("RGB", (W, W), (0, 0, 0))
dr = ImageDraw.Draw(im)
tris = []
for key, ts in D.items():
    surf = key.split("|")[0]
    c = COL.get(surf, (140, 90, 60))
    if key.endswith("|ramp"):
        c = (110, 140, 190)
    elif surf == "walk" and "|inferred" in key:
        c = (215, 215, 160)
    for tr in ts:
        tris.append(((tr[1] + tr[4] + tr[7]) / 3, c, tr))
tris.sort(key=lambda a: a[0])
for _, c, tr in tris:
    pts = [((tr[i] - cx + R) * sc, (tr[i + 2] - cz + R) * sc) for i in (0, 3, 6)]
    dr.polygon(pts, fill=c, outline=tuple(int(v * 0.82) for v in c))
im.save(out)
print({key: len(v) for key, v in D.items()})
