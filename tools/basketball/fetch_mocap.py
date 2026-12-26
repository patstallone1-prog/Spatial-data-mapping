"""Fetch the free basketball motion capture the game's players are built from (not committed: .mocap/).

* CMU Graphics Lab Motion Capture Database, subjects 06, 78, 102, 124, 16, 127, 09_12, 15_12, 86_14, as Bruce Hahne's
  BVH conversion (github.com/una-dinosauria/cmu-mocap). Optical, 120 fps. "Free for use in research
  and commercial projects worldwide." The data used in this project was obtained from mocap.cs.cmu.edu.
  The database was created with funding from NSF EIA-0196217.
* BallPlay-M, the subset in github.com/wyhuai/SkillMimic (Apache-2.0, Copyright 2024 Yinhuai Wang).
  Optical, 60 fps, with the fingers and the ball's own path.
"""
import concurrent.futures as cf, json, sys, urllib.request
from pathlib import Path

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ".mocap")
CMU = "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/"
SM = "https://raw.githubusercontent.com/wyhuai/SkillMimic/main/"
TREE = "https://api.github.com/repos/wyhuai/SkillMimic/git/trees/main?recursive=1"

def get(url, path):
    if path.exists() and path.stat().st_size: return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(urllib.request.urlopen(url, timeout=90).read())

jobs = [(CMU + "READMEFIRST.txt", OUT / "cmu/READMEFIRST.txt")]
trials = [("006", f"06_{t:02}") for t in range(2, 16)] + [("078", f"78_{t:02}") for t in range(1, 36)] \
    + [("102", f"102_{t:02}") for t in range(1, 34)] + [("124", f"124_{t:02}") for t in (3, 4, 5, 6, 11)] + [("015", "15_12"), ("086", "86_14"), ("009", "09_12")] \
    + [("016", f"16_{t:02}") for t in (8, 11, 13, 15, 17, 19, 33, 35, 36, 37, 39, 41, 43, 48, 50, 51, 53, 55, 57)] + [("127", f"127_{t:02}") for t in (3, 4, 5, 9, 11, 13, 14, 15, 16, 17, 19)]
jobs += [(f"{CMU}data/{d}/{t}.bvh", OUT / f"cmu/{t}.bvh") for d, t in trials]
tree = json.load(urllib.request.urlopen(TREE, timeout=60))["tree"]
root = "skillmimic/data/motions/BallPlay-M/"
jobs += [(SM + t["path"], OUT / "ballplay" / t["path"].removeprefix(root)) for t in tree if t["path"].startswith(root) and t["path"].endswith(".pt")]
jobs += [(SM + "LICENSE", OUT / "ballplay/LICENSE")]
with cf.ThreadPoolExecutor(12) as pool:
    for f, (u, _) in [(pool.submit(get, *j), j) for j in jobs]:
        try: f.result()
        except Exception as e: print("miss", u, e)
print(sum(1 for _ in OUT.rglob("*.bvh")), "bvh", sum(1 for _ in OUT.rglob("*.pt")), "pt")
