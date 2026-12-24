"""Kaggle CPU kernel: the LiDAR grids of the area, made next to the source. Output: rasters/*.tif, *.npz, index.json."""

import glob
import json
import os
import subprocess
import sys
import threading

subprocess.run([sys.executable, "-m", "pip", "install", "-q", "laspy==2.7.0", "lazrs==0.8.1", "rasterio"], check=True)
HERE = os.path.dirname(glob.glob("/kaggle/input/**/rasters.py", recursive=True)[0])
DONE = set()   # tiles made before, given by the driver
tiles = [t for t in json.load(open(f"{HERE}/laz.json")) if t[0].rsplit("_", 1)[1][:-4] not in DONE]
os.makedirs("/tmp/w", exist_ok=True)
workers = 4


def lane(k: int) -> None:
    mine = f"/tmp/w/t{k}.json"
    json.dump(tiles[k::workers], open(mine, "w"))
    subprocess.run([sys.executable, f"{HERE}/rasters.py", "--tiles", mine, "--buildings", f"{HERE}/buildings.json", "--out", f"/tmp/w/r{k}"], check=False)


threads = [threading.Thread(target=lane, args=(k,)) for k in range(workers)]
[t.start() for t in threads]
[t.join() for t in threads]
os.makedirs("/kaggle/working/rasters", exist_ok=True)
index = {}
for k in range(workers):
    path = f"/tmp/w/r{k}/index.json"
    if os.path.exists(path):
        index.update(json.load(open(path)))
    for f in glob.glob(f"/tmp/w/r{k}/*.tif") + glob.glob(f"/tmp/w/r{k}/*.npz"):
        if ".part." not in f:
            os.replace(f, "/kaggle/working/rasters/" + os.path.basename(f)) if os.stat(f).st_dev == os.stat("/kaggle/working").st_dev else subprocess.run(["mv", f, "/kaggle/working/rasters/"], check=True)
json.dump(index, open("/kaggle/working/rasters/index.json", "w"))
print(len(index), "of", len(tiles), "tiles")
