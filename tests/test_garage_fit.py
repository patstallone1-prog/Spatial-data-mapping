"""Every garage is fitted to its own wall once (module 13 fitGaragesToWalls), so the door drawn
(garagePanel), the windows laid round it and the doors moved off it use the same opening
(docs/84-buildings.md)."""

from __future__ import annotations

import json
import shutil
import subprocess

import pytest

from tests.test_corridor_geometry_rules import _extract, _page_js


def test_garages_are_fitted_to_their_wall_as_the_door_is_drawn() -> None:
    page = _page_js()
    assert "garageStats.fittedToWall = fitGaragesToWalls(DATA.ways || []);" in page
    # The panel's own rule, which the fit must agree with.
    panel = _extract("garagePanel", page)
    assert "const width = Math.min(opening.w, length * 0.9);" in panel
    assert "const t = Math.min(Math.max(opening.t * length, half), Math.max(half, length - half));" in panel
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is needed to run the page's own code")
    script = "\n".join([
        "const xy=(x,y)=>[x,y];",          # (lon/lat as metres: the walls below are in metres)
        _extract("fitGaragesToWalls", page),
        "const wall={a:[0,0],b:[6,0]};",
        "const ways=[{garages:[",
        "  {...wall,t:0.05,w:2.6},",       # by the corner: slid on to the wall
        "  {...wall,t:0.5,w:7},",          # wider than the wall: 0.9 of it
        "  {...wall,t:0.5,w:2.6},",        # fits already: unchanged
        "]}];",
        "const n=fitGaragesToWalls(ways);",
        "const again=fitGaragesToWalls(ways);",
        "const panel=g=>{const L=6,width=Math.min(g.w,L*0.9),half=width/2;const t=Math.min(Math.max(g.t*L,half),Math.max(half,L-half));return [t-half,t+half];};",
        "console.log(JSON.stringify({n,again,spans:ways[0].garages.map(g=>[g.t*6-g.w/2,g.t*6+g.w/2]),panels:ways[0].garages.map(panel)}));",
    ])
    out = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    got = json.loads(out.stdout)
    assert got["n"] == 2 and got["again"] == 0
    for span, drawn in zip(got["spans"], got["panels"], strict=True):
        assert span == pytest.approx(drawn, abs=1e-9)          # what is kept is what is drawn
        assert span[0] >= -1e-9 and span[1] <= 6 + 1e-9          # on its wall, both ends
    assert got["spans"][0] == pytest.approx([0, 2.6])
    assert got["spans"][1] == pytest.approx([0.3, 5.7])
    assert got["spans"][2] == pytest.approx([1.7, 4.3])


def test_a_stored_layout_stands_in_its_own_shell_or_is_refused() -> None:
    """A stored interior is placed from its own origin (never the editor's) and drawn only where
    its ground floor is the building's footprint today (module 23 interiorFitsShell)."""
    page = _page_js()
    request = _extract("requestGeneratedInterior", page)
    assert "const origin=hasSource?xy(lon, lat):(entry.editorOrigin||xy(lon, lat));" in request
    assert "if(hasSource&&!interiorFitsShell(entry,house,origin))" in request
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is needed to run the page's own code")
    script = "\n".join([
        # A 7 x 24 m shop; page x east, z = -north. Its footprint corners in page metres.
        "const local=[[0,0],[7,0],[7,-24],[0,-24],[0,0]];",
        "const insideFootprint=(e,x,z)=>x>0&&x<7&&z<0&&z>-24;",
        _extract("interiorFitsShell", page),
        "const entry={local};",
        # The layout in metres east/north of its origin at the shop's middle (3.5 E, 12 N).
        "const fp=[[-3.5,-12],[3.5,-12],[3.5,12],[-3.5,12],[-3.5,-12]];",
        "const house={storeys:[{footprint:{coordinates:[fp]}}]};",
        "console.log(JSON.stringify({own:interiorFitsShell(entry,house,[3.5,12]),",
        "  shifted:interiorFitsShell(entry,house,[3.5,15.5]),",            # placed from another origin
        "  older:interiorFitsShell(entry,{storeys:[{footprint:{coordinates:[[[-3.5,-12],[3.5,-12],[3.5,6],[-3.5,6],[-3.5,-12]]]}}]},[3.5,12]),",
        "  none:interiorFitsShell(entry,{storeys:[]},[3.5,12])}));",
    ])
    out = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == {"own": True, "shifted": False, "older": False, "none": False}
