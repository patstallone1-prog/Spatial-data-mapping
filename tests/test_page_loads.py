"""The page as shipped runs from top to bottom without an error.

Every other test here pulls a function out of the renderer by name and runs it on its own.
That is how two load-time errors -- a call above the `const` it read, a call to a function
that had been removed -- went out with every test green and a page that drew nothing. This
runs the whole script in Node (tests/page_smoke/run.mjs) with three.js and the DOM stubbed
and the committed payload served to its fetches, and fails on the first uncaught error.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
# The app's own viewer (the browser map page it was cut from is no longer published).
PAGE = ROOT / "docs" / "app-model.html"
NODE = shutil.which("node")
# The whole page built in Node (the ground under the road, every kerb and fence): about three
# minutes on a laptop, longer on a CI runner shared with the other test workers.
PAGE_TIMEOUT_S = 900


def page_module(out: Path, page: Path = PAGE) -> Path:
    text = page.read_text(encoding="utf-8")
    start = text.index('<script type="module">')
    js = text[start + len('<script type="module">'):text.index("</script>", start)]
    js = re.sub(r'^import \* as THREE from "[^"]+";', "const THREE = globalThis.__THREE;", js, flags=re.M)
    js = re.sub(r'^import \{ GLTFLoader \} from "[^"]+";',
                "const GLTFLoader = globalThis.__THREE.GLTFLoader;", js, flags=re.M)
    # The city fleet's compressed models are decoded in the browser; no model is loaded here.
    js = re.sub(r'^import \{ MeshoptDecoder \} from "[^"]+";',
                "const MeshoptDecoder = globalThis.__THREE.MeshoptDecoder || {};", js, flags=re.M)
    # This pure scheduler runs unchanged. Node cannot import an HTTP module URL;
    # resolve its same checked-in source locally, without stubbing its behavior.
    js = re.sub(r'import\(sharedAsset\("world-streaming\.mjs(?:\?rev=[^"\s]+)?"\)\)',
                f'import({json.dumps((ROOT / "docs/world-streaming.mjs").as_uri())})', js)
    js = re.sub(r'import\(sharedAsset\("grass-strands\.mjs(?:\?rev=[^"\s]+)?"\)\)',
                f'import({json.dumps((ROOT / "docs/grass-strands.mjs").as_uri())})', js)
    # Any other checked-in module the page imports by its shared-asset URL, the same way: the
    # page's own source, resolved locally (a module imported while the page loads -- the sky,
    # the reflectance table -- was an http: URL Node refuses, and the load failed on it).
    js = re.sub(r'import\(sharedAsset\("([\w./-]+\.mjs)(?:\?rev=[^"\s]+)?"\)\)',
                lambda m: f'import({json.dumps((ROOT / "docs" / m.group(1)).as_uri())})'
                if (ROOT / "docs" / m.group(1)).exists() else m.group(0), js)
    out.write_text(js, encoding="utf-8")
    return out


@pytest.mark.skipif(NODE is None, reason="node is needed to run the page")
def test_the_shipped_page_loads_without_an_error(tmp_path: Path) -> None:
    if not PAGE.exists() or not (ROOT / "docs" / "sf-corridor-3d.json").exists():
        pytest.skip("no built page to load")
    module = page_module(tmp_path / "page.mjs")
    out = subprocess.run([NODE, str(ROOT / "tests" / "page_smoke" / "run.mjs"), str(ROOT), str(module)],
                         capture_output=True, text=True, timeout=PAGE_TIMEOUT_S)
    assert out.returncode == 0 and out.stdout.strip(), out.stdout[-2000:] + out.stderr[-2000:]
    result = json.loads(out.stdout.strip().splitlines()[-1])
    assert result["ok"], result
    # The page reached its exports, and the terrain it loaded stands under the corridor.
    assert result["exports"] > 50, result
    assert result["terrain"] and 40 < result["h0"] < 80, result
    # A world with no streets in it loaded without an error once, from an Overpass answer
    # that had no elements; a page that builds nothing is not a page that works.
    assert result["ways"] > 20_000 and result["streets"] > 2_000, result
    # The corner pieces. Every corner cut that reconciled is laid unless a third carriageway
    # runs across it; the two legs' own roads and their end caps are never a reason. 403 of
    # 1,738 were once refused for those, and the missing corner chunks came back three times.
    corners = result["corners"]
    assert corners and corners["valid"] > 3000, corners
    pairs = corners["laid"] + corners["skipped"]["onRoad"]
    assert corners["laid"] / pairs >= 0.9, corners
    assert corners["skipped"]["shape"] == 0 and corners["skipped"]["unlaid"] == 0, corners


# (City mode, the page's own start, begins on a street corner and builds its area behind the loading screen; Explore
# begins on its full square: module 00 cityStartsSmall.)
@pytest.mark.skipif(NODE is None, reason="node is needed to run the page")
@pytest.mark.parametrize(("mode", "streets", "ways"), [("explore", 20, (500, 5000)), ("city", 2, (50, 500))])
def test_bounded_installed_app_boots_with_real_cell_loading(tmp_path: Path, mode: str, streets: int, ways: tuple[int, int]) -> None:
    module = page_module(tmp_path / "bounded-page.mjs")
    result = subprocess.run(
        [NODE, str(ROOT / "tests/page_smoke/run.mjs"), str(ROOT), str(module),
         str(ROOT / "docs"), "?light=3&at=-122.429,37.798", mode],
        capture_output=True, text=True, timeout=PAGE_TIMEOUT_S,
    )
    assert result.returncode == 0, result.stdout[-2000:] + result.stderr[-2000:]
    state = json.loads(result.stdout.strip().splitlines()[-1])
    assert state["ok"] and state["terrain"] and state["streets"] > streets, state
    assert ways[0] < state["ways"] < ways[1], state  # must not silently load a whole city


@pytest.mark.skipif(NODE is None, reason="node is needed to run regional pages")
@pytest.mark.parametrize("region", ["berkeley-downtown", "oakland-downtown",
                                     "palo-alto-downtown", "san-jose-downtown"])
def test_bay_area_full_detail_pages_load_mapped_ramps(tmp_path: Path, region: str) -> None:
    assets = ROOT / "docs" / "app-regions" / region
    page = assets / "app-model.html"
    if not page.exists() or not (assets / "sf-corridor-3d.json").exists():
        pytest.skip("region has not been published")
    module = page_module(tmp_path / "region.mjs", page)
    out = subprocess.run([NODE, str(ROOT / "tests" / "page_smoke" / "run.mjs"),
                          str(ROOT), str(module), str(assets)],
                         capture_output=True, text=True, timeout=PAGE_TIMEOUT_S)
    assert out.returncode == 0 and out.stdout.strip(), out.stdout[-2000:] + out.stderr[-2000:]
    result = json.loads(out.stdout.strip().splitlines()[-1])
    assert result["ok"] and result["ways"] > 1000, result
    assert result["ramps"] > 0, result
