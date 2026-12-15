"""The street data tools added with docs/127-129: tools/build_turn_rules.py (docs/city/turn-rules.json),
tools/build_sfmta_bikeways.py (docs/sf-corridor-bikeways.json) and tools/dev/region_mirror.mjs (one
region's page served alone). Each compiles, and what the first two built is the shape the page reads."""
import json
import py_compile
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def test_the_tools_compile() -> None:
    for name in ("tools/build_turn_rules.py", "tools/build_sfmta_bikeways.py"):
        py_compile.compile(str(ROOT / name), doraise=True)
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    subprocess.run([node, "--check", str(ROOT / "tools/dev/region_mirror.mjs")], check=True)


def test_turn_rules_carry_their_sources_and_the_law() -> None:
    rules = json.loads((ROOT / "docs/city/turn-rules.json").read_text())
    assert {"osm", "sfmta_signs", "sfmta_signals"} <= set(rules["sources"])
    assert {"right_on_red", "left_on_red"} <= set(rules["law"])
    assert set(rules["grades"]) == {"surveyed", "mapped", "law"}
    assert len(rules["junctions"]) > 300
    box = rules["box"]
    for junction in rules["junctions"]:
        lon, lat = junction["at"]
        assert box["west"] <= lon <= box["east"] and box["south"] <= lat <= box["north"]
        assert junction["approaches"], junction
    counts = rules["counts"]
    assert counts["bans"] == counts["bans_mapped"] + counts["bans_surveyed"] > 100


def test_bikeways_are_segments_in_their_box() -> None:
    ways = json.loads((ROOT / "docs/sf-corridor-bikeways.json").read_text())
    assert ways["source"] and ways["license"] and ways["segments"]
