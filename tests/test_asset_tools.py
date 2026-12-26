"""What the sound and plant tools made is what they say they make (tools/sounds/build_sounds.py,
tools/plants), and the page probes are whole scripts (tools/dev/mesh_census.js, talk_check.js)."""

from __future__ import annotations

import ast
import json
import shutil
import struct
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PLANTS = ROOT / "docs/city/models/plants"


def test_every_sound_played_is_one_of_the_picks():
    picks = json.loads((ROOT / "tools/sounds/picks.json").read_text())
    listed = json.loads((ROOT / "docs/city/sounds.json").read_text())
    assert "CC0" in listed["basis"]
    assert set(listed["sounds"]) == set(picks)
    credits = (ROOT / "docs/city/sounds/CREDITS.md").read_text()
    for name, row in listed["sounds"].items():
        assert row["clips"], name
        for clip in row["clips"]:
            assert clip["from"] in picks[name][4], f"{clip['file']} is not from a pick of {name}"
            assert f"freesound.org/s/{clip['from']})" in credits
            assert (ROOT / "docs/city/sounds" / clip["file"]).stat().st_size > 500


def test_the_tools_fetch_from_the_named_libraries_and_say_nothing_of_the_project():
    for path in ("tools/sounds/build_sounds.py", "tools/plants/polyhaven_get.py", "tools/plants/polyhaven_prep.py"):
        text = (ROOT / path).read_text()
        ast.parse(text)
        assert '"User-Agent": "asset-fetch/1.0"' in text or '"User-Agent":"asset-fetch/1.0"' in text, path
    assert "dl.polyhaven.org" in (ROOT / "tools/plants/polyhaven_get.py").read_text()


@pytest.mark.parametrize("tool", [ROOT / "tools/plants/grown.mjs", ROOT / "tools/plants/scanned.mjs", ROOT / "tools/plants/scanned_simplify.mjs"], ids=lambda p: p.name)
def test_the_plant_tools_are_whole(tool):
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    subprocess.run([node, "--check", str(tool)], check=True)


def test_each_plant_stands_on_its_foot_and_is_light_enough_to_plant_a_street():
    files = sorted(PLANTS.glob("*.glb"))
    credits = (PLANTS / "CREDITS.md").read_text()
    assert len(files) >= 8
    for path in files:
        assert path.stem in credits, path.name
        head = path.read_bytes()
        found = json.loads(head[20:20 + struct.unpack("<I", head[12:16])[0]])
        assert path.stat().st_size < 1_500_000, path.name
        assert found["nodes"], path.name


@pytest.mark.parametrize("probe", [ROOT / "tools/dev/mesh_census.js", ROOT / "tools/dev/talk_check.js", ROOT / "tools/dev/counter_talk_check.js", ROOT / "tools/dev/street_talk_check.js"], ids=lambda p: p.name)
def test_a_page_probe_is_a_whole_script(probe):
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    # (kb_page.mjs runs a probe as the body of an async function in the page.)
    source = "const F = Object.getPrototypeOf(async function () {}).constructor; new F(require('fs').readFileSync(process.argv[1], 'utf8'))"
    subprocess.run([node, "-e", source, str(probe)], check=True)
