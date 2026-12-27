"""The corner tools run by hand, one after another on one made-up crossing whose corner is missing (docs/184):
trial_roads.mjs writes its roads, edge_audit.py finds the hole, corner_trial.mjs lays the corner, and edge_audit.py finds it whole."""
import gzip
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from tools.dev import edge_audit as E

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="node is needed")


def quad(x0, z0, x1, z1, y):
    return [[(x0, y, z0), (x1, y, z1), (x1, y, z0)], [(x0, y, z0), (x0, y, z1), (x1, y, z1)]]


def node(tool, *args):
    done = subprocess.run([NODE, str(ROOT / "tools/dev" / tool), *map(str, args)], capture_output=True, text=True, timeout=120, cwd=ROOT)
    assert done.returncode == 0, done.stderr[-1500:]
    return done.stdout


def page_roads(path, bulbs=()):
    """Two streets 10 m wide that cross at (100, 100)."""
    def line(f):
        return [[*f(t), 5.0] for t in range(40, 161, 4)]

    ew, ns = line(lambda t: (t, 100.0)), line(lambda t: (100.0, t))
    path.write_text(json.dumps({"roads": [ew, ns], "nodes": [[100, 100, 5.0]], "bulbs": list(bulbs), "pads": [], "spots": [],
                                "lanes": [[*r[0][:2], *r[-1][:2], 5.0, 5.0, 5.0] for r in (ew, ns)],
                                "boxes": [[[95, 95], [105, 95], [105, 105], [95, 105]]]}))


def ground(folder, corner_from):
    """The block south-east of the crossing, its walks and kerbs begun ``corner_from`` metres from the corner (105, 105)."""
    folder.mkdir()
    a = 105 + corner_from
    parts = {"road": quad(40, 95, 160, 105, 0.06) + quad(95, 40, 105, 95, 0.06) + quad(95, 105, 105, 160, 0.06),
             "walk_fill_underlay": quad(105, 105, 160, 160, 0.01),
             "walk": quad(max(a, 105.15), 105.15, 160, 109, 0.186) + quad(105.15, max(a, 109), 109, 160, 0.186),
             "kerb": quad(a, 105, 160, 105.15, 0.186) + quad(105, a, 105.15, 160, 0.186)}
    head = {"tile": [0, 0], "tile_m": 250, "parts": [{"surface": k, "triangles": len(v)} for k, v in parts.items()]}
    data = np.array([t for v in parts.values() for t in v]) * 1000
    (folder / "ground_0_0.bin.gz").write_bytes(gzip.compress(json.dumps(head).encode() + b"\n" + data.round().astype("<i4").tobytes()))
    def leg(i, dx, dz):
        return {"id": i, "name": f"street {i}", "cls": "residential", "dx": dx, "dz": dz, "inner": 5.0, "walk": 4.0, "length": 60.0, "at": 5.0, "laid": None}

    corner = {"x": 105, "z": 105, "turn": 90, "side": 1, "island": False, "a": leg(1, 1, 0), "b": leg(2, 0, 1),
              "kerbA": [[105 + d / 2, 105, 0, 1] for d in range(33)], "kerbB": [[105, 105 + d / 2, 1, 0] for d in range(33)]}
    (folder / "corners.json.gz").write_bytes(gzip.compress(json.dumps(
        {"schema": 18, "corners": [corner], "ramps": [], "pads": [], "drops": [], "crossings": [], "drains": []}).encode()))


def test_a_missing_corner_is_found_laid_and_found_whole(tmp_path):
    raw, before, after = tmp_path / "page.json", tmp_path / "before", tmp_path / "after"
    page_roads(raw)
    ground(before, corner_from=4.0)
    assert json.loads(node("trial_roads.mjs", raw, before)) == {"roads": 2, "nodes": 1, "extensions": 0, "rings": 0}
    was = E.audit(before, before / "roads.json")
    assert was["places"] == was["measured"] == was["bad"] == 1 and "pit" in was["by"], was
    stats = json.loads(next(line for line in node("corner_trial.mjs", before, after, "0:0").splitlines() if line.startswith("{")))
    assert stats["laid"] == 1, stats
    now = E.audit(after, before / "roads.json")
    assert now["measured"] == 1 and now["bad"] == 0, now
    assert now["sum"]["pit"] < 0.2 < was["sum"]["pit"], (was["sum"], now["sum"])


def test_the_edge_audit_leaves_a_whole_corner_alone_and_measures_walk_in_the_road(tmp_path):
    raw = tmp_path / "page.json"
    page_roads(raw)
    for name in ("whole", "out"):
        ground(tmp_path / name, corner_from=0.0)
        node("trial_roads.mjs", raw, tmp_path / name)
    whole = E.audit(tmp_path / "whole", tmp_path / "whole/roads.json")
    assert whole["measured"] == 1 and whole["bad"] == 0, whole
    # Two square metres of walk laid from the block out into the street.
    file = tmp_path / "out/ground_0_0.bin.gz"
    head, body = gzip.decompress(file.read_bytes()).split(b"\n", 1)
    head = json.loads(head)
    head["parts"].append({"surface": "walk", "triangles": 2})
    file.write_bytes(gzip.compress(json.dumps(head).encode() + b"\n" + body + (np.array(quad(108, 104, 110, 105, 0.186)) * 1000).round().astype("<i4").tobytes()))
    row = E.audit(tmp_path / "out", tmp_path / "out/roads.json")["rows"][0]
    assert "out" in row["bad"] and 1.3 < row["out"] < 2.0, row


def test_a_kerb_extension_is_written_as_ground_and_is_no_road(tmp_path):
    def side(d, into):
        return {"dir": d, "into": into, "bulb": 2.0, "run": 6.0}

    page_roads(tmp_path / "page.json", [{"K": [103, 103], "sides": [side([1, 0], [0, 1]), side([0, 1], [1, 0])]}])
    said = json.loads(node("trial_roads.mjs", tmp_path / "page.json", tmp_path))
    assert said["extensions"] == 1 and said["rings"] >= 1, said
    page = json.loads((tmp_path / "page.json").read_text())
    (tmp_path / "plain.json").write_text(json.dumps({**page, "rings": []}))
    def at(name):
        return E.Roads(tmp_path / name).mask(105, 105)

    taken = at("plain.json") & ~at("roads.json")
    assert 5 < taken.sum() * E.PX ** 2 < 40, "the extension's own ground, and no more"
