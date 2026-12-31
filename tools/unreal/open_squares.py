"""New squares made room for in the finished city, in one start of the editor: the far city's pieces with the squares cut out
(far_open.mjs), then the wall at the end of the map, the paint's textures and the wet film let out to them (widen_city.py).
Before their import, in the same turn.

KERBSIDE_WORLD_REVISION=r1223d KERBSIDE_FAR_CITY=<far_open.mjs's folder> KERBSIDE_CITY_TILES="ix:iz;..." (every square, the new ones too)
"""

import os
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
os.environ["KERBSIDE_FAR_LEVEL"] = f"/Game/KerbsideRuntime/Maps/City_{os.environ['KERBSIDE_WORLD_REVISION']}"
os.environ["KERBSIDE_FAR_ONLY"] = "listed"
import far_city_setup  # noqa: E402

far_city_setup.main()
runpy.run_path(str(HERE / "widen_city.py"), run_name="widen_city")
