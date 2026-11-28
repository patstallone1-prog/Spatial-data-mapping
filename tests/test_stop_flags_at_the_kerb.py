"""A stop's pole stands at the pavement's edge by its kerb, never in the road."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from tests.test_corridor_geometry_rules import _extract, _page_js

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is needed to run the renderer's own code")

# A street along x: carriageway |z| <= 5, pavement 5 < |z| <= 8 on the north side only (z < 0);
# the south side is a park's verge with no pavement. A second roadway lies at 9 <= z <= 15 east
# of x = 100 (the other half of a divided street: the gap between is not a place for a pole).
WORLD = """
const ROAD_TOP_M = 0, KERB_FALLBACK = 0.15, STOP_FLAG_GROUND_REACH_M = 10, STOP_FLAG_KERB_SETBACK_M = 0.5;
var stopFlagGroundStats = { moved: 0, dropped: 0, atKerb: 0 };
const surveyedIslandAt = (x, z) => x >= 200 && x <= 204 && Math.abs(z) < 1;
const insideCarriageway = (x, z, slack = 0) => !surveyedIslandAt(x, z) && ((Math.abs(z) <= 5 - slack) || (x >= 100 && z >= 9 + slack && z <= 15 - slack));
const insideJunctionBox = () => false, buildingAt = () => false, onCrossingGround = () => false;
const pavementTopAt = (x, z) => (z < -5 && z >= -8 ? 0.15 : undefined);
const groundLiftAt = () => 0;
const nearestKerbAt = (x, z, reach) => {
  const north = { x, z: -5, nx: 0, nz: -1 }, south = { x, z: 5, nx: 0, nz: 1 };
  const k = Math.abs(z + 5) <= Math.abs(z - 5) ? north : south;
  return Math.abs(z - k.z) <= reach ? k : null;
};
"""


def _run(body: str) -> dict:
    js = _page_js()
    parts = [WORLD, _extract("onStopFlagGround", js), _extract("stopFlagKerbSpot", js), _extract("stopFlagGroundNear", js), body]
    out = subprocess.run([NODE, "--input-type=module", "-e", "\n".join(parts)], capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


@needs_node
def test_a_stop_in_the_road_or_back_on_the_pavement_gets_its_pole_at_the_kerb() -> None:
    got = _run("""
      const road = stopFlagGroundNear(10, -3), back = stopFlagGroundNear(10, -7.4), far = stopFlagGroundNear(10, -30);
      console.log(JSON.stringify({ road, back, far, stats: stopFlagGroundStats }));
    """)
    # In the road (two metres out from the kerb) and at the back of the pavement alike: half a
    # metre behind the kerb's face, on the pavement, at its height.
    for spot in (got["road"], got["back"]):
        assert spot["x"] == 10 and abs(spot["z"] - (-5.5)) < 1e-9 and abs(spot["y"] - 0.15) < 1e-9
    # No kerb within reach and no pavement there: no pole.
    assert got["far"] is None
    assert got["stats"]["atKerb"] == 2


@needs_node
def test_a_stop_beside_a_park_stands_on_the_verge_but_never_between_a_streets_halves() -> None:
    got = _run("""
      console.log(JSON.stringify({ verge: stopFlagKerbSpot(10, 3), gap: stopFlagKerbSpot(120, 4), island: stopFlagKerbSpot(202, 0),
        onIsland: stopFlagGroundNear(202, 0) }));
    """)
    # No poured pavement south of the road, but nothing else either: the pole is on the verge.
    assert got["verge"] == [10, 5.5]
    # Further east the other half of the street is four metres on: that strip is not a stop's ground.
    assert got["gap"] is None
    # A boarding island's pole is the island's own.
    assert got["island"] is None and got["onIsland"]["x"] == 202 and got["onIsland"]["z"] == 0


def test_every_list_of_stops_is_stood_at_the_kerb_and_the_city_asks_the_page() -> None:
    js = _page_js()
    flags = _extract("addStopFlags", js)
    assert "if (!item.fixedAnchor && typeof stopFlagAnchor === \"function\")" in flags
    # The city's own poles: the attached region's flags are seen, and each pole asks for its spot.
    assert "for (const f of g?.api.stopFlags?.() || []) out.push(" in js
    assert "stopFlagSpot: (x, z) => (typeof stopFlagGroundNear === \"function\" ? stopFlagGroundNear(x, z) : null)," in js
    view = (ROOT / "docs/city/view.mjs").read_text(encoding="utf-8")
    assert "ctx.stopFlagSpot ? ctx.stopFlagSpot(st.x, st.z)" in view
    assert "V.set(st.x, groundAt(st.x, st.z), st.z)" in view
