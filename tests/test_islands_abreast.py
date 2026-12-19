"""Never two islands abreast in one road at a junction (module 15 kbOneIslandAbreast).

The shapes are the islands the page built at Chestnut and Fillmore on 2026-12-19 (a headless
build's kerbsideIslandBuild(true)): the nose the crossing lands on, and 1.75 m beside it the end of
the parking strip's island down Fillmore. The owner: "if there are two right next to each other it
typically means only one actually exists".
"""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
MODULE = ROOT / "src/smc/renderer/page/module/15-interchanges-every-deck-s-height.js"
DATA = json.loads((ROOT / "tests/data/islands-chestnut-fillmore.json").read_text())

_spec = importlib.util.spec_from_file_location("geometry_rules", ROOT / "tests/test_corridor_geometry_rules.py")
_rules = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_rules)


def run(islands: list[dict], junction=None) -> dict:
    js = MODULE.read_text()
    fns = "\n".join(_rules._extract(n, js) for n in ("kbRingArea", "kbInRing", "kbSegCross", "kbRingSimple", "kbSegDist", "kbRingDist", "kbRingNearest",
                                                      "cpFrame", "cpUV", "cpXZ", "cpClipU", "kbOneIslandAbreast"))
    const = js[js.index("const ISLAND_ABREAST = "):js.index("var islandAbreastStats")]
    jx, jz = junction or DATA["junction"]
    script = f"""
const ISLAND_RAW = false, ISLAND_ABREAST_OFF = false;
const DATA = {{ intersections: [{{ lon: {jx}, lat: {-jz} }}] }};
const xy = (a, b) => [a, b];
var islandAbreastStats = {{ pairs: 0, dropped: 0, cut: 0, kept: [] }};
{const}
{fns}
const islands = {json.dumps(islands)};
const rings = islands.flatMap((i) => i.shapes);
// The road: everywhere no island is.
const insideCarriageway = (x, z) => !rings.some((r) => kbInRing(x, z, r));
const out = kbOneIslandAbreast(islands);
console.log(JSON.stringify({{ stats: islandAbreastStats, islands: out.map((i) => ({{ id: i.id, box: i.box, poles: i.poles.length, pads: i.pads.length }})) }}));
"""
    done = subprocess.run([NODE, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def island(id_, ring, poles=(), pads=()):
    xs, zs = [p[0] for p in ring], [p[1] for p in ring]
    return {"id": id_, "shapes": [ring], "outline": ring, "box": [min(xs), min(zs), max(xs), max(zs)],
            "poles": [list(p) for p in poles], "pads": [{"corners": c} for c in pads], "sides": [len(ring)], "source": "survey"}


def square(cx, cz, h=0.6):
    return [[cx - h, cz - h], [cx + h, cz - h], [cx + h, cz + h], [cx - h, cz + h]]


@pytest.mark.skipif(NODE is None, reason="node is needed")
def test_chestnut_and_fillmore_keeps_the_crossing_nose_and_cuts_the_strip_back():
    nose = island("nose", DATA["nose"], poles=[(-1465.5, -351.0)], pads=[square(-1467.5, -358.5), square(-1463.0, -348.8)])
    strip_poles = [(-1488.0 + 0.0, -520.0), (-1484.0, -490.0), (-1479.0, -455.0), (-1474.0, -420.0), (-1470.0, -395.0)]
    strip = island("strip", DATA["strip_end"], poles=strip_poles)
    out = run([nose, strip])
    assert out["stats"]["pairs"] == 1 and out["stats"]["kept"][0]["kept"] == "nose"
    ids = {i["id"]: i for i in out["islands"]}
    assert "nose" in ids and ids["nose"]["pads"] == 2                  # the crossing's island stands, as it was
    cut = [i for i in out["islands"] if i["id"].startswith("strip~abreast")]
    assert len(cut) == 1 and out["stats"]["cut"] == 1
    # The strip now stops short of the nose (its north end was at z -353; the nose runs to -362.5).
    assert cut[0]["box"][3] < -362.5 and cut[0]["box"][1] == pytest.approx(-532.7, abs=0.1)
    assert cut[0]["poles"] == len(strip_poles)                         # its own poles kept


@pytest.mark.skipif(NODE is None, reason="node is needed")
def test_islands_a_lane_apart_or_end_to_end_both_stand():
    # Two refuges 4 m apart (a lane between them): both real.
    a = island("a", [[0, 0], [2, 0], [2, 12], [0, 12]], pads=[square(1, 2)])
    b = island("b", [[6, 0], [8, 0], [8, 12], [6, 12]])
    # Two pieces end to end along the road, 1 m apart: not abreast.
    c = island("c", [[30, 0], [32, 0], [32, 10], [30, 10]])
    d = island("d", [[30, 11], [32, 11], [32, 21], [30, 21]])
    out = run([a, b, c, d], junction=(16, 12))
    assert {i["id"] for i in out["islands"]} == {"a", "b", "c", "d"} and out["stats"]["pairs"] == 0


@pytest.mark.skipif(NODE is None, reason="node is needed")
def test_a_small_twin_alongside_is_left_out_and_far_from_a_junction_nothing_changes():
    big = island("big", [[0, 0], [2.5, 0], [2.5, 14], [0, 14]], pads=[square(1.2, 3), square(1.2, 11)])
    twin = island("twin", [[4, 1], [5.5, 1], [5.5, 13], [4, 13]])
    out = run([big, twin], junction=(2, 16))
    assert [i["id"] for i in out["islands"]] == ["big"] and out["stats"]["dropped"] == 1
    far = run([island("big", [[900, 0], [902.5, 0], [902.5, 14], [900, 14]]), island("twin", [[904, 1], [905.5, 1], [905.5, 13], [904, 13]])], junction=(2, 16))
    assert len(far["islands"]) == 2


def test_the_rule_runs_after_the_centre_parking_and_reports_itself():
    js = MODULE.read_text()
    assert "const KB_ISLANDS = kbOneIslandAbreast(kbCentreParking(await kbBuildIslands()));" in js
    assert "abreast: islandAbreastStats" in js and "islands=abreast" in js
