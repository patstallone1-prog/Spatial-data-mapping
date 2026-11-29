"""Garages only where their own kerb cut is, and a front door on every house, never under one."""

from __future__ import annotations

import json
import re
import subprocess

import pytest

from tests.test_corridor_geometry_rules import NODE, _extract, _page_js

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")

# A flat metre frame: lon/lat are metres / 100000, and y is north.
PREAMBLE = """
const xy = (lon, lat) => [lon * 100000, lat * 100000];
const M = (x, y) => [x / 100000, y / 100000];
function buildingAt() { return null; }
function photographedEdge() { return false; }
// The street is to the north.
function streetDistanceFacing(wall) { return wall.nz < -0.5 ? 5 : Infinity; }
const GARAGE_REACH_PAGE_M = 22;
const GARAGE_HEIGHT_M = 2.7;
const GARAGE_DOOR_ROOM_M = 1.75;
"""


def _run(body: str, names: tuple[str, ...]) -> dict:
    js = _page_js()
    consts = "\n".join(re.search(rf"const {n} = [0-9.]+;", js).group(0)
                       for n in ("DOOR_CLEAR_M", "DOOR_LEAF_M"))
    if "normaliseGarages" in names:
        # The kerb cut a garage stands behind, and the driveway no tree stands in.
        consts += "\nconst GARAGE_CUT_MARGIN_M = 0.15;\nconst DRIVEWAY_ZONES = [];\nconst GARAGE_SINGLE_M = [2.44, 2.74], GARAGE_DOUBLE_M = 4.88;"
        names = (*names, "cutOnWall", "cutDrawnWidth", "garageDoorWidth", "drivewayZone", "inDriveway", "pointInRing")
    if "normaliseGarages" in names:
        consts += "\nconst GARAGE_ALIGN_SLACK_M = 0.3, GARAGE_MIN_W_M = 2.2;"
        names = (*names, "garageOnItsCut", "garageFrontBlocked")
    if "settleDoors" in names:
        consts += "\nconst garageDoorStats = { moved: 0, measuredMoved: 0, dropped: 0, stuck: 0, takenDown: 0 }; let garageMergedMeshes = null;"
        names = (*names, "moveDoorOffGarages", "takeDownGarage")
    if "frontDoorSpot" in names:
        # A party wall never has the door; with buildingAt() empty, no wall is one.
        names = (*names, "partyWall", "wallPoint")
    script = PREAMBLE + consts + "\n" + "\n".join(_extract(n, js) for n in names) + "\n" + body
    out = subprocess.run([NODE, "-"], input=script, capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def _house(x0: float, width: float) -> str:
    # A 10 m deep house, its street wall along y = 0 facing north (outward is +y).
    return (f"{{ kind: 'building', covered: true, points: [M({x0}, 0), M({x0}, -10), "
            f"M({x0 + width}, -10), M({x0 + width}, 0), M({x0}, 0)] }}")


def test_a_neighbours_cut_moves_to_the_house_it_is_in_front_of_and_duplicates_merge() -> None:
    result = _run(f"""
    const a = {_house(0, 7)}, b = {_house(7, 7)};
    // Both cuts were attached to house a; the second is in front of house b.
    const g = (cx) => ({{ a: M(7, 0), b: M(0, 0), t: 0.5, w: 2.6, n: 0, cp: M(cx, 3) }});
    a.garages = [g(3.5), g(10.5), g(3.6)];
    normaliseGarages([a, b]);
    console.log(JSON.stringify({{ a: a.garages.length, b: (b.garages || []).length,
      cutsKept: a.kerb_cuts.length }}));
    """, ("outwardBearing", "normaliseGarages"))
    assert result == {"a": 1, "b": 1, "cutsKept": 3}


def test_the_front_door_is_beside_the_garage_never_under_it() -> None:
    result = _run(f"""
    const house = {_house(0, 7.5)};
    house.garages = [{{ a: M(7.5, 0), b: M(0, 0), t: 0.5, w: 2.6, n: 0 }}];
    const spot = frontDoorSpot(house);
    const garages = garagesOnWall(house, spot.wall);
    console.log(JSON.stringify({{ along: spot.along, garage: garages[0].along, gw: garages[0].w,
      street: spot.wall.nz < 0 }}));
    """, ("footprintWalls", "bestFacadeWall", "garagesOnWall", "frontDoorSpot"))
    assert result["street"], "the door is on the street wall"
    gap = abs(result["along"] - result["garage"])
    assert gap >= result["gw"] / 2 + 1.05 / 2 + 0.35 - 1e-6


def test_an_inferred_interior_door_under_a_garage_moves_beside_it() -> None:
    result = _run(f"""
    function distanceToSegmentSquared(px, pz, ax, az, bx, bz) {{
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      let t = ((px - ax) * dx + (pz - az) * dz) / L; t = Math.max(0, Math.min(1, t));
      return (ax + dx * t - px) ** 2 + (az + dz * t - pz) ** 2;
    }}
    function insideFootprint(entry, x, z) {{ return x > 0 && x < 7.5 && z > 0 && z < 10; }}
    // No photographed front here: the inferred door is all there is.
    function photoEntryDoor() {{ return null; }}
    const way = {_house(0, 7.5)};
    way.garages = [{{ a: M(7.5, 0), b: M(0, 0), t: 0.5, w: 2.6, n: 0 }}];
    // Page frame: z = -y, so the street wall (y = 0) is the edge z = 0 from x = 7.5 to x = 0.
    const entry = {{ way, local: [[7.5, 0], [0, 0], [0, 10], [7.5, 10], [7.5, 0]] }};
    // Inferred, dead centre: under the garage.
    entry.doors = [doorOn(entry, 0, 0.5, 1.0, 2)];
    settleDoors(entry);
    const d = entry.doors[0];
    console.log(JSON.stringify({{ n: entry.doors.length, centre: (d.t0 + d.t1) / 2 * 7.5 }}));
    """, ("garageSpansOnEdge", "doorOn", "settleDoors"))
    assert result["n"] == 1
    # The garage spans 3.75 +- 1.3 m along the edge; the door's centre clears it by half a leaf.
    assert abs(result["centre"] - 3.75) >= 1.3 + 0.5 + 0.35 - 1e-6


def test_a_garage_never_slides_off_its_kerb_cut() -> None:
    # A cut at the very corner of the frontage: a door kept on the wall would stand beside the cut,
    # not behind it, so there is none; one a little in from the corner is drawn behind its cut.
    result = _run(f"""
    const a = {_house(0, 7)}, b = {_house(20, 7)};
    a.garages = [{{ a: M(7, 0), b: M(0, 0), t: 0.96, w: 2.6, n: 0, cp: M(0.25, 3) }}];
    b.garages = [{{ a: M(27, 0), b: M(20, 0), t: 0.5, w: 2.6, n: 0, cp: M(21.6, 3) }}];
    const stats = normaliseGarages([a, b]);
    const g = b.garages[0], [ax] = xy(...g.a), [bx] = xy(...g.b), centre = ax + (bx - ax) * g.t;
    console.log(JSON.stringify({{ a: a.garages.length, b: b.garages.length, offCut: stats.offCut || 0,
      lo: centre - g.w / 2, hi: centre + g.w / 2 }}));
    """, ("outwardBearing", "normaliseGarages"))
    assert result["a"] == 0 and result["offCut"] == 1
    assert result["b"] == 1
    # Behind the cut (21.6 +- 1.3 m, with 0.3 m slack), never beyond it.
    assert result["lo"] >= 21.6 - 1.3 - 0.3 - 1e-6 and result["hi"] <= 21.6 + 1.3 + 0.3 + 1e-6


def test_no_garage_where_the_ground_in_front_of_the_door_is_built_on() -> None:
    # The neighbour's bay stands 1.5 m out in front of half the cut: the door would open into it.
    result = _run(f"""
    const a = {_house(0, 7)};
    const bay = {{ kind: 'building', covered: true, points: [M(4.5, 0.02), M(4.5, 1.5), M(9, 1.5), M(9, 0.02), M(4.5, 0.02)] }};
    a.garages = [{{ a: M(7, 0), b: M(0, 0), t: 0.4, w: 2.6, n: 0, cp: M(4.2, 3) }}];
    const stats = normaliseGarages([a, bay]);
    console.log(JSON.stringify({{ n: (a.garages || []).length, indent: stats.indent || 0 }}));
    """, ("outwardBearing", "normaliseGarages"))
    assert result == {"n": 0, "indent": 1}


def test_a_photographed_door_under_a_garage_moves_beside_it_and_keeps_its_photograph() -> None:
    result = _run(f"""
    function distanceToSegmentSquared(px, pz, ax, az, bx, bz) {{
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      let t = ((px - ax) * dx + (pz - az) * dz) / L; t = Math.max(0, Math.min(1, t));
      return (ax + dx * t - px) ** 2 + (az + dz * t - pz) ** 2;
    }}
    function insideFootprint(entry, x, z) {{ return x > 0 && x < 7.5 && z > 0 && z < 10; }}
    function photoEntryDoor() {{ return null; }}
    const way = {_house(0, 7.5)};
    way.garages = [{{ a: M(7.5, 0), b: M(0, 0), t: 0.5, w: 2.6, n: 0 }}];
    const entry = {{ way, local: [[7.5, 0], [0, 0], [0, 10], [7.5, 10], [7.5, 0]] }};
    // Photographed (source 1), dead centre: under the garage.
    const door = doorOn(entry, 0, 0.5, 1.0, 1);
    door.photoEntry = {{ u: 3.25, w: 1.0 }};
    entry.doors = [door];
    settleDoors(entry);
    const d = entry.doors[0];
    console.log(JSON.stringify({{ n: entry.doors.length, source: d.source, photo: Boolean(d.photoEntry),
      centre: (d.t0 + d.t1) / 2 * 7.5, moved: garageDoorStats.measuredMoved }}));
    """, ("garageSpansOnEdge", "doorOn", "settleDoors"))
    assert result["n"] == 1 and result["source"] == 1 and result["photo"] and result["moved"] == 1
    assert abs(result["centre"] - 3.75) >= 1.3 + 0.5 + 0.35 - 1e-6


def test_a_photographed_door_with_no_room_beside_the_garage_takes_the_garage_down() -> None:
    # A 4 m front: a 2.6 m garage leaves no clear wall for a door beside it. The photographed door
    # stays; the garage (only the kerb's) goes, and its drawn quad is folded to nothing.
    result = _run(f"""
    function distanceToSegmentSquared(px, pz, ax, az, bx, bz) {{
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      let t = ((px - ax) * dx + (pz - az) * dz) / L; t = Math.max(0, Math.min(1, t));
      return (ax + dx * t - px) ** 2 + (az + dz * t - pz) ** 2;
    }}
    function insideFootprint(entry, x, z) {{ return x > 0 && x < 4 && z > 0 && z < 10; }}
    function photoEntryDoor() {{ return null; }}
    const way = {_house(0, 4)};
    way.osm_id = 9;
    way.garages = [{{ a: M(4, 0), b: M(0, 0), t: 0.5, w: 2.6, n: 0 }}];
    // The merged garage quad at the door, 0.12 m out, and its record.
    const quad = [[0.7, 0, -0.12], [3.3, 0, -0.12], [3.3, 2.7, -0.12], [0.7, 2.7, -0.12], [9, 0, 9]];
    const pos = {{ count: 5, getX: (v) => quad[v][0], getY: (v) => quad[v][1], getZ: (v) => quad[v][2],
      setXYZ: (v, x, y, z) => {{ quad[v] = [x, y, z]; }} }};
    const merged = {{ isMesh: true, parent: {{}}, userData: {{ surface: "garage" }}, geometry: {{ attributes: {{ position: pos }} }} }};
    const scene = {{ traverse: (f) => f(merged) }};
    const GARAGE_DOORS = new Map([["k", {{ key: "k", building: "9", x: 2, z: -0.12, yaw: 0, w: 2.6, h: 2.7 }}]]);
    const entry = {{ way, local: [[4, 0], [0, 0], [0, 10], [4, 10], [4, 0]] }};
    entry.doors = [doorOn(entry, 0, 0.5, 1.0, 1)];
    settleDoors(entry);
    const spread = Math.max(...quad.slice(0, 4).map((p) => Math.hypot(p[0] - quad[0][0], p[2] - quad[0][2])));
    console.log(JSON.stringify({{ doors: entry.doors.length, garages: way.garages.length, open: GARAGE_DOORS.size,
      spread, other: quad[4][0], down: garageDoorStats.takenDown }}));
    """, ("garageSpansOnEdge", "doorOn", "settleDoors"))
    assert result == {"doors": 1, "garages": 0, "open": 0, "spread": 0, "other": 9, "down": 1}


def test_a_narrow_house_with_two_cuts_in_front_gets_one_garage_door() -> None:
    result = _run(f"""
    const a = {_house(0, 8.3)};
    a.garages = [{{ a: M(8.3, 0), b: M(0, 0), t: 0.25, w: 2.93, n: 0, cp: M(2.0, 3) }},
                 {{ a: M(8.3, 0), b: M(0, 0), t: 0.75, w: 2.93, n: 0, cp: M(6.0, 3) }}];
    normaliseGarages([a]);
    console.log(JSON.stringify({{ n: a.garages.length, w: a.garages[0].w }}));
    """, ("outwardBearing", "normaliseGarages"))
    assert result["n"] == 1
    assert result["w"] <= 8.3 * 0.62 + 1e-9


def test_a_garage_leaves_room_on_its_frontage_for_the_front_door() -> None:
    result = _run(f"""
    const a = {_house(0, 6.0)};
    a.garages = [{{ a: M(6, 0), b: M(0, 0), t: 0.5, w: 4.9, n: 0, cp: M(3, 3) }}];
    normaliseGarages([a]);
    const spot = frontDoorSpot(a);
    console.log(JSON.stringify({{ w: a.garages[0].w, door: Boolean(spot),
      street: spot && spot.wall.nz < 0 }}));
    """, ("outwardBearing", "normaliseGarages", "footprintWalls", "bestFacadeWall", "garagesOnWall",
          "frontDoorSpot"))
    assert result["w"] < 4.9 and result["door"] and result["street"]


def test_a_house_shell_lights_like_the_batched_house_it_replaces() -> None:
    """The colour change as a house came into range was the shell's material: three.js's default
    environment intensity (1.0) against the batch's 0.35. Walls must keep matching;
    glass is a light grey pane (WINDOW_GLASS) rather than a painted dark one."""
    js = _page_js()
    rule = r'name === "glass" \? 1\.6 : {0}name === "metal" \? 1\.1 : 0\.35'
    batched = re.search(r"envMapIntensity: material\." + rule.format(r"material\."), js)
    shell = re.search(r"envMapIntensity: spec\.material\." + rule.format(r"spec\.material\."), js)
    assert batched and shell, "the shell wall must reflect the sky as the batched wall does"
    glass = re.search(r"const homeGlassMaterial = new THREE\.MeshStandardMaterial\(\{ "
                      r"color: WINDOW_GLASS\.tint,\s*transparent: true, opacity: WINDOW_GLASS\.opacity", js)
    assert glass, "shell glass is the one window glass"


def test_houses_ahead_of_the_walker_keep_layout_and_shell_windows_are_clear() -> None:
    """Houses went white ahead of the walker: every house within 45 m swapped its batched walls
    for a shell whose half-clear panes showed the sunlit plaster behind them. A shell now stands
    only on window decals already drawn in the same places (tests/test_house_windows.py), and
    its glass is now neutral and clear from either side."""
    js = _page_js()
    shells = _extract("updateHomeShells", js)
    assert "doorsNear(x, z, HOME_SHELL_REACH_M)" in shells and "e.decalLayout" in shells
    assert "candidates.slice(0, HOME_SHELL_MAX)" in shells
    glass = re.search(r"const homeGlassMaterial = new THREE\.MeshStandardMaterial\(\{ color: WINDOW_GLASS\.tint,"
                      r"\s*transparent: true, opacity: WINDOW_GLASS\.opacity,[^}]*side: THREE\.FrontSide", js)
    assert glass, "the street face of a pane is its own one-sided material"
    # A slight grey: a pane that can be seen to be there, and still a window (2026-11-12: at
    # 0.12 and near white it could not be told from an open hole). No transmission: it would
    # draw the scene twice a frame.
    # (2026-11-25) Real glass: grey and seen through face-on (GLASS.face_opacity, 0.2) and a mirror of the
    # sky and street at a slant (module 02 realGlass), its edges grimy -- not a flat grey.
    spec = re.search(r"const WINDOW_GLASS = \{ tint: 0x([0-9a-f]{6}), opacity: GLASS\.face_opacity,", js)
    r, g, b = (int(spec.group(1)[i:i + 2], 16) / 255 for i in (0, 2, 4))
    assert 0.25 < 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.6
    assert "realGlass(homeGlassMaterial, { paneUv: true });" in js
    assert "transmission" not in js[js.index("const WINDOW_GLASS"):js.index("const homeFrameMaterial")]
    assert "map: paneGlassTexture()" in js
    build = _extract("buildHomeShell", js)
    assert "pane.rotation.y = Math.atan2(-nx, -nz);" in build, "the outside pane faces the street"
    assert "shellGlassInside" in build
    # Frames nothing measured are painted white, as most of the city's are; the shell's frames
    # and the window pictures are the one colour, so they do not change as the shell is built.
    assert "const homeFrameMaterial = new THREE.MeshStandardMaterial({ color: WINDOW_FRAME_DEFAULT," in js
    frame = re.search(r'const WINDOW_FRAME_DEFAULT = "#([0-9a-f]{6})";', js)
    r, g, b = (int(frame.group(1)[i:i + 2], 16) / 255 for i in (0, 2, 4))
    assert 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.85, "an unmeasured frame is white"
    # The rooms' floors and ceilings stop at the lining, and the lining short of the corners:
    # in the outer wall's plane their edges showed through the house as dashed white lines.
    # (The page draws with a logarithmic depth buffer, so a polygon offset cannot do this.)
    interior = _extract("buildInterior", js)
    assert "const slabRing = insetRing(entry, ring.slice(0, -1), INTERIOR_WALL_INSET_M);" in interior
    assert "floorShapeWithStairCuts(slabRing, stairCuts)" in interior
    # Each end of the lining meets the next lining round the corner: short of an outside corner,
    # on past an inside one, where a lining cut at the corner left an open shaft to the outer
    # wall and the neighbour's party wall behind it.
    assert "nx * INTERIOR_WALL_INSET_M, nz * INTERIOR_WALL_INSET_M, liningMitre(entry, edge, INTERIOR_WALL_INSET_M)), shellPlaster)" in build
    # (The lining is laid by outsideWallLining, which buildInterior calls.)
    assert "liningMitre(entry, i, INTERIOR_WALL_INSET_M)" in _extract("outsideWallLining", js)


def test_window_pictures_exist_before_the_first_building_is_drawn() -> None:
    """An accepted photographed front on a building that is not a home draws its windows
    (photoOpeningParts -> homeDesignMaterial) while the streets are built. With the window
    materials declared further down the page they were still uninitialised, and the page
    stopped at "Building the streets"."""
    js = _page_js()
    first_build = js.index("buildingMesh(way)")
    for name in ("const homeWindowTexture", "const homeDecalMaterial", "const homeDesignMaterials"):
        assert js.index(name) < first_build, name


def test_the_frame_loop_goes_on_when_the_browser_withholds_frames() -> None:
    """On battery, a browser can stop firing requestAnimationFrame for a visible page; the doors,
    window decals and shells are laid out in the loop, so a timer stands in for the frame."""
    js = _page_js()
    request = _extract("requestFrame", js)
    assert "requestAnimationFrame(" in request and "setTimeout(" in request
    assert "id === frameRequest" in request and "!document.hidden" in request
    animate = _extract("animate", js)
    # Every frame asks for the next -- except in the headset, whose session hands them out.
    assert "const xrFrame = META && renderer.xr.isPresenting;" in animate
    assert animate.index("if (!xrFrame) requestFrame();") < animate.index("now = now || performance.now();")


def test_a_garage_stands_straight_back_from_its_kerb_cut_and_a_little_narrower() -> None:
    result = _run(f"""
    const a = {_house(0, 12)};
    // The kerb point 6 m out, the cut's bearing south-east (away from the road): straight back
    // from it is x = 8 on the wall, not where its centre squares onto the wall (x = 2).
    a.garages = [{{ a: M(12, 0), b: M(0, 0), t: 0.5, w: 3.0, n: 0, cp: M(2, 4),
                    kp: M(2, 6), on: 135 }}];
    normaliseGarages([a]);
    const g = a.garages[0];
    const [ax] = xy(g.a[0], g.a[1]), [bx] = xy(g.b[0], g.b[1]);
    console.log(JSON.stringify({{ x: ax + (bx - ax) * g.t, w: g.w,
      onPath: inDriveway(5, -3), beside: inDriveway(1, -3), zones: DRIVEWAY_ZONES.length }}));
    """, ("outwardBearing", "normaliseGarages"))
    assert result["x"] == pytest.approx(8, abs=0.05), "behind where the kerb was cut"
    assert result["w"] == pytest.approx(3.0 - 0.3), "slightly narrower than the cut"
    assert result["zones"] == 1
    assert result["onPath"] and not result["beside"], "no tree between the cut and the door"


def test_two_cuts_in_front_of_one_house_make_one_door_across_both_never_between() -> None:
    result = _run(f"""
    const a = {_house(0, 8.3)};
    // Two cuts side by side: one double door spanning them.
    a.garages = [{{ a: M(8.3, 0), b: M(0, 0), t: 0.5, w: 2.4, n: 0, cp: M(2.4, 3) }},
                 {{ a: M(8.3, 0), b: M(0, 0), t: 0.5, w: 2.4, n: 0, cp: M(4.6, 3) }}];
    normaliseGarages([a]);
    const g = a.garages[0];
    const [ax] = xy(g.a[0], g.a[1]), [bx] = xy(g.b[0], g.b[1]);
    console.log(JSON.stringify({{ n: a.garages.length, x: ax + (bx - ax) * g.t, w: g.w }}));
    """, ("outwardBearing", "normaliseGarages"))
    assert result["n"] == 1
    lo, hi = 2.4 - 1.2, 4.6 + 1.2
    assert lo <= result["x"] - result["w"] / 2 and result["x"] + result["w"] / 2 <= hi, "within the cuts"


def test_the_lining_meets_round_an_inside_corner() -> None:
    """An L-shaped house: at its outside corners the lining stops where the next lining stands,
    and at its inside corner it runs on past the corner to meet it. Cut at the corner, the two
    linings at the inside corner stood apart and left an open shaft down the room's corner."""
    js = _page_js()
    script = "\n".join(_extract(n, js) for n in ("insideFootprint", "liningMitre")) + """
// An L, counter-clockwise: 10 x 10 with the 5 x 5 north-east quarter taken out.
const local = [[0, 0], [10, 0], [10, 5], [5, 5], [5, 10], [0, 10], [0, 0]];
const entry = { local, minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
console.log(JSON.stringify(local.slice(0, -1).map((_, i) => liningMitre(entry, i, 0.08)
  .map((m) => Math.round(m * 1000) / 1000))));
"""
    out = subprocess.run([NODE, "-"], input=script, capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    mitres = json.loads(out.stdout)
    # Edge 2 (10,5)->(5,5) ends at the inside corner, edge 3 (5,5)->(5,10) starts there.
    assert mitres[2] == [0.08, -0.08], mitres
    assert mitres[3] == [-0.08, 0.08], mitres
    for edge in (0, 1, 4, 5):
        assert mitres[edge] == [0.08, 0.08], mitres
