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
    # The panel stands in its frame (docs/garage-openings.mjs garageFrame, docs/104), whose rule
    # the fit must agree with: no wider than 0.9 of its wall, kept off the wall's ends.
    assert "garageFrameFor(opening)" in panel
    from pathlib import Path
    frame = (Path(__file__).resolve().parents[1] / "docs" / "garage-openings.mjs").read_text()
    assert "const width = Math.min(g.w, length * 0.9);" in frame
    assert "const along = Math.min(Math.max(g.t * length, half), Math.max(half, length - half));" in frame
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


def test_touching_buildings_are_drawn_in_clearly_different_colours() -> None:
    """Module 12 distinctTint: a palette colour unlike its drawn neighbours' (delta E 10), a read
    colour moved in lightness only, and a building with nobody next door left as it was."""
    page = _page_js()
    assert "tint = distinctTint(feature, tint, palette, seed, sampled); DRAWN_TINT.set(" in page
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is needed to run the page's own code")
    from tests.test_interior_publish import ROOT
    three = (ROOT / "docs/vendor/three-0.160.0/three.module.min.js").as_uri()
    script = "\n".join([
        f"const THREE = await import({json.dumps(three)});",
        "THREE.ColorManagement.enabled = true;",
        "const DRAWN_TINT = new Map(), NEIGHBOUR_DELTA_E = 10, NEIGHBOUR_READ_SHIFT = 0.08;",
        "const random = () => 0;",                         # the seeded pick: palette[0]
        "let NEXT = [];",
        _extract("tintLab", page), _extract("tintGap", page),
        "function touchingBuildings() { return new Set(NEXT); }",
        _extract("distinctTint", page),
        "const palette = [0xe8e0d0, 0xe9e1d1, 0x8aa1b5, 0xc98f6b];",
        "const alone = distinctTint({}, palette[0], palette, 1, false);",
        "DRAWN_TINT.set('a', 0xe8e0d0); NEXT = [{ osm_id: 'a' }];",
        "const pal = distinctTint({}, palette[0], palette, 1, false);",
        "const read = distinctTint({}, 0xe8e0d0, palette, 1, true);",
        "const c = new THREE.Color(read), h = {}; c.getHSL(h, THREE.SRGBColorSpace); const o = {}; new THREE.Color(0xe8e0d0).getHSL(o, THREE.SRGBColorSpace);",
        "console.log(JSON.stringify({ alone, pal, palGap: tintGap(pal, 0xe8e0d0), read, readGap: tintGap(read, 0xe8e0d0), dh: Math.abs(h.h - o.h), dl: Math.abs(h.l - o.l) }));",
    ])
    out = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    got = json.loads(out.stdout)
    assert got["alone"] == 0xE8E0D0
    assert got["pal"] == 0x8AA1B5 and got["palGap"] >= 10          # the near-identical second skipped
    assert got["readGap"] > 3 and got["dh"] < 0.01 and got["dl"] <= 0.081   # a read colour: lightness only


def test_a_shopfront_building_has_the_inside_faces_of_its_walls_cut_at_its_glass() -> None:
    """Module 12 storefrontInnerFaces: seen through a designed front's glass, an empty shop shows
    its own far wall, not the street beyond (the facade is drawn from the street only)."""
    page = _page_js()
    # (Cut at its garages' openings as well as its glass: docs/104.)
    assert 'const inner=storefrontInnerFaces(feature,exteriorPlan,hillLift,height,garageCut?.frames || []);' in page
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is needed to run the page's own code")
    script = "\n".join([
        "class Mesh{constructor(g,m){this.geometry=g;this.material=m;}}",
        "const THREE={Mesh,DoubleSide:2,BufferGeometry:class{setAttribute(k,v){this[k]=v;}computeVertexNormals(){}},",
        "  Float32BufferAttribute:class{constructor(a){this.array=a;}},MeshLambertMaterial:class{constructor(o){Object.assign(this,o);}}};",
        "const xy=(x,y)=>[x,y];",                                # lon/lat as metres; page z = -y
        "const STOREFRONT_INNER_M=0.03, storefrontInnerMaterial={};",
        _extract("glassOnRing", page),
        _extract("storefrontInnerFaces", page),
        # A 10 x 8 m shop (page z from 0 to -8); its front on the z = 0 wall with a 4 m window.
        "const feature={points:[[0,0],[10,0],[10,8],[0,8],[0,0]]};",
        "const plan={origin_lon_lat:[0,0],facades:[{a:[0,0],b:[10,0],openings:[{kind:'window',u:3,w:4,v:0.5,h:2}]}]};",
        "const m=storefrontInnerFaces(feature,plan,0,3.5), p=m.geometry.position.array;",
        "let area=0, inside=true;",
        "for(let i=0;i<p.length;i+=9){const u=[p[i+3]-p[i],p[i+4]-p[i+1],p[i+5]-p[i+2]],v=[p[i+6]-p[i],p[i+7]-p[i+1],p[i+8]-p[i+2]];",
        "  area+=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;",
        "  for(let k=0;k<9;k+=3){const x=p[i+k],z=p[i+k+2]; if(x<-1e-6||x>10+1e-6||z>1e-6||z<-8-1e-6) inside=false;}}",
        "console.log(JSON.stringify({area,inside}));",
    ])
    out = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    got = json.loads(out.stdout)
    # The walls' 36 m round x 3.5 m (less a hair at the inset corners), less the 4 x 2 m window.
    assert got["area"] == pytest.approx(36 * 3.5 - 8, abs=0.6)
    assert got["inside"]


def test_a_kerb_cut_garage_door_is_as_wide_as_doors_are_made() -> None:
    page = _page_js()
    assert "garageDoorWidth(cutW - 2 * GARAGE_CUT_MARGIN_M)" in page
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is needed to run the page's own code")
    script = "\n".join([
        "const GARAGE_SINGLE_M=[2.44,2.74], GARAGE_DOUBLE_M=4.88;",
        _extract("garageDoorWidth", page),
        "console.log(JSON.stringify([2.0, 2.5, 3.2, 4.0, 4.7, 5.4, 7].map(garageDoorWidth)));",
    ])
    out = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == [2.0, 2.5, 2.74, 2.74, 2.74, 4.88, 4.88]


def test_a_measured_garage_door_fills_its_opening_whatever_its_shape() -> None:
    # Flexible in both directions, with a least width and height: the door is the measured
    # rectangle (single, double, tall, low and wide), never snapped to a stock size.
    page = _page_js()
    assert "garageOpeningSize(o.w, o.h, at.L)" in page
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is needed to run the page's own code")
    script = "\n".join([
        "const GARAGE_MIN_W_M = 2.2, GARAGE_OPENING_H_M = [1.9, 3.3];",
        _extract("garageOpeningSize", page),
        "const sizes = [[2.4, 2.0, 8], [4.9, 2.1, 8], [3.0, 3.0, 8], [5.6, 2.0, 8], [3.37, 2.63, 8], [1.5, 1.5, 8], [8, 4, 6], [2.6, 2.1, 2.2]];",
        "console.log(JSON.stringify(sizes.map(([w, h, wall]) => garageOpeningSize(w, h, wall))));",
    ])
    out = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    got = [(round(r["w"], 2), round(r["h"], 2)) for r in json.loads(out.stdout)]
    # Five openings of different proportions come back exactly as measured.
    assert got[:5] == [(2.4, 2.0), (4.9, 2.1), (3.0, 3.0), (5.6, 2.0), (3.37, 2.63)]
    # Too small to be a garage: the least door. Too big for its wall: nine tenths of it, the tallest door.
    assert got[5] == (2.2, 1.9) and got[6] == (5.4, 3.3)
    # A wall narrower than the least door: the door is what the wall allows.
    assert got[7] == (1.98, 2.1)
