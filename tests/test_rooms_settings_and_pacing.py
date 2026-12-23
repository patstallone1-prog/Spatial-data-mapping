"""Rooms laid out as rooms, the walker's indoor pace, the messages that fade, the houses' materials,
and the settings that pace the page.

A sofa's back is to a wall and it faces the room; the television is on the wall it faces; a bed's
head is to a wall with a chest of drawers on another. Inside a house the walker walks (3 mph).
A message over the view fades after four seconds. Houses are clad in the material libraries, not
hung with photographs of themselves. The page draws at a chosen frame rate, idles when nothing
moves, brings detail in by zoom, and never makes three.js draw the city twice for a light bulb.
"""

from __future__ import annotations

import json
import re
import subprocess

import pytest

from tests.test_corridor_geometry_rules import NODE, _extract, _page_js

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")


def _node(script: str) -> dict:
    out = subprocess.run([NODE, "-"], input=script, capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_pieces_back_onto_a_wall_and_face_into_the_room() -> None:
    js = _page_js()
    script = """
const entry = { local: [[0, 0], [6, 0], [6, 4], [0, 4], [0, 0]], minX: 0, maxX: 6, minZ: 0, maxZ: 4 };
const ROOM_DOOR_CLEAR_M = 0.8;
""" + "\n".join(_extract(n, js) for n in ("pointInRing", "insideFootprint", "roomLayout")) + """
const room = [[0, 0], [6, 0], [6, 4], [0, 4]];
const layout = roomLayout(entry, room, []);
const longest = layout.walls[0];
const spot = layout.alongWall(longest, 2.1, 0.95)[0];
// The piece's front (local +z) after the turn: (sin yaw, cos yaw).
const front = [Math.sin(spot.yaw), Math.cos(spot.yaw)];
const toCentre = [3 - spot.cx, 2 - spot.cz];
const blockedByDoor = roomLayout(entry, room, [[3, 0.5, 1]]).fits(3, 0.6, 0, 2.1, 0.95);
layout.occupy(spot.cx, spot.cz, spot.yaw, 2.1, 0.95);
console.log(JSON.stringify({
  wallLength: longest.len,
  facesIn: front[0] * toCentre[0] + front[1] * toCentre[1] > 0,
  backGap: Math.min(spot.cz, 4 - spot.cz) - 0.95 / 2,
  fits: layout.fits(3, 2, 0, 1, 1, false),
  overlapsSofa: !layout.fits(spot.cx, spot.cz, spot.yaw, 1, 0.5),
  blockedByDoor,
}));
"""
    result = _node(script)
    assert result["wallLength"] == 6
    assert result["facesIn"], "a piece backed onto a wall faces into the room"
    assert 0 <= result["backGap"] < 0.1, "and stands against that wall"
    assert result["fits"] and result["overlapsSofa"], "placed pieces block what comes after"
    assert not result["blockedByDoor"], "nothing stands in a doorway"


def test_the_living_room_and_bedroom_rules() -> None:
    js = _page_js()
    living = _extract("furnishLiving", js)
    # The television is on a wall facing the sofa, at a viewing distance, square to it.
    assert "if (wall.nx * nx + wall.nz * nz > -0.85) continue;" in living
    assert "spot.distance >= 1.9 && spot.distance <= 5.8" in living
    assert '"coffee_table"' in living and '"armchair"' in living
    bedroom = _extract("furnishBedroom", js)
    assert '"nightstand"' in bedroom and '"dresser"' in bedroom
    # The chest of drawers goes on another wall than the bed's.
    assert "layout.walls.filter((w) => w !== wall)" in bedroom
    room = _extract("furnishRoomFor", js)
    assert "addCeilingLight(" in room
    build = _extract("buildInterior", js)
    assert "furnishRoom(group, entry, room, floorY, height, doorsInPlan, index)" in build
    # One light for the room the walker is in, kept in the scene; none added per house.
    assert "new THREE.PointLight" not in build
    assert "scene.add(indoorLight);" in js


def test_rooms_are_painted_carpeted_and_opened_to_each_other() -> None:
    js = _page_js()
    # Every room its own colour, never the one next to it; the same house the same each visit.
    paints = js[js.index("const WALL_PAINTS = ["):js.index("function roomPaint")]
    assert paints.count("0x") >= 24
    assert "if (i === avoid)" in _extract("roomPaint", js)
    build = _extract("buildInterior", js)
    assert "roomPaint(houseSeed, roomCounter, lastPaint)" in build
    assert "paintMaterial(paint)" in build
    # Carpet is the room's own shape, the pattern at its own scale -- no rugs laid on top.
    assert "new THREE.Mesh(new THREE.ShapeGeometry(shape), carpetMaterial(style, colour))" in build
    assert "map.repeat.set(1 / 0.6, 1 / 0.6)" in _extract("carpetMaterial", js)
    assert "addRug(" not in js
    # No wall between the kitchen, the living room and the dining room; every other way through is open, no door in it.
    assert "if (OPEN_PLAN.has(sideA) && OPEN_PLAN.has(sideB)) continue;" in build
    assert 'kind: sides.every((k) => OPEN_PLAN.has(k)) ? "open_plan" : "doorway"' in build
    assert "roomDoors.push(" not in js and "nearestRoomDoor" not in js and "swingRoomDoors" not in js


def test_inside_a_house_the_walker_walks() -> None:
    js = _page_js()
    script = "const state = { indoors: true, firstPerson: true, dist: 30 };\n" + \
        re.search(r"const INDOOR_SPEED = [^;]+;", js).group(0) + \
        "\nconst FIRST_PERSON_SPEED = 5.36;\n" + _extract("avatarMoveSpeed", js) + \
        "\nconsole.log(JSON.stringify({ mps: avatarMoveSpeed() }));"
    assert _node(script)["mps"] == pytest.approx(3 * 0.44704, abs=0.002)
    assert "state.indoors = Boolean(insideId && insideEntry?.interior);" in _extract("updateDoors", js)


def test_messages_fade_and_no_house_promises_a_floor_it_cannot_reach() -> None:
    js = _page_js()
    assert "const HINT_SHOW_MS = 4000;" in js
    hint = _extract("setHint", js)
    assert "now - hintSince > HINT_SHOW_MS" in hint and 'doorHint.style.opacity = "0"' in hint
    update = _extract("updateDoors", js)
    assert "storey up" not in update and '"No house interior"' in update
    show = _extract("showDoor", js)
    # A small rise: the rooms come down to the street door and the door opens.
    assert "ground - street <= (shopFront ? SHOP_LOWERED_MAX_M : ROOMS_LOWERED_MAX_M)" in show and "door.entry.roomsLowered = true;" in show


def test_houses_are_clad_in_material_not_hung_with_photographs() -> None:
    js = _page_js()
    assert "const FACADE_PHOTOS = false;" in js
    assert "if (!FACADE_PHOTOS) return false;" in _extract("photographedEdge", js)
    pick = _extract("pickMaterial", js)
    # Nothing read off the building: concrete, from the photographed concrete library.
    assert 'const DEFAULT_CLADDING = "concrete";' in js
    assert "photoLabel: DEFAULT_CLADDING" in pick and "default_concrete_not_inferred" in pick
    assert "homeCladdingFor" not in js and "random(seed) * total" not in pick


def test_settings_pace_the_page_and_detail_comes_with_zoom() -> None:
    js = _page_js()
    presets = js[js.index("const QUALITY_PRESETS = {"):js.index("const FPS_CHOICES")]
    for name in ("low:", "medium:", "high:", "max:"):
        assert name in presets
    assert "const FPS_CAP = 40;" in js and "const FPS_CHOICES = [15, 30, 40];" in js
    assert "saved.fps === 0 || saved.fps > FPS_CAP" in js
    assert "window.kerbsideSettings = {" in js and 'const settingsButton = document.getElementById("settings-toggle");' in js
    animate = _extract("animate", js)
    assert "SETTINGS.fps > 0 ? 1000 / SETTINGS.fps : 0" in animate and "IDLE_FRAME_MS" in animate
    drops = js[js.index("const ZOOM_DROPS = {"):js.index("const ZOOM_HIDDEN")]
    tier = {n: drops[drops.index(f"  {n}: "):] for n in (3, 2, 1, 0)}
    for n in (3, 2, 1):
        tier[n] = tier[n][:tier[n].index(f"  {n - 1}: ")]
    # Pulling back: the poles, wires and street furniture first, then the houses' windows and
    # doors, then the kerbs; the paint and the houses' own colours and shapes last of all.
    assert 'surface.startsWith("furniture:")' in tier[3] and '"house_window"' in tier[2]
    assert '"kerb"' in tier[1] and '"marking"' in tier[0] and '"footprint"' in tier[0]
    assert '"marking"' not in tier[3] + tier[2] + tier[1]
    zoom = _extract("updateZoomTier", js)
    assert "setPavingJoints(tier >= 4)" in zoom and "setCityAsTiles(tier === 0)" in zoom
    cull = _extract("cullDetailByDistance", js)
    # Only when the view changed, and cell by cell.
    assert "!viewChanged(eye)" in cull and "for (const cell of detailCells)" in cull
    assert "m.forceSinglePass = true" in cull
    # The build rests between slices of work.
    assert "const rest = QUALITY().restMs;" in _extract("yieldFrame", js)


def test_model_glass_never_turns_on_the_transmission_pass() -> None:
    js = _page_js()
    glass = _extract("plainGlass", js)
    assert "m.transmission > 0" in glass
    assert "plainGlass(gltf.scene)" in _extract("interiorModelFile", js)
    assert "interiorModelFile(row, row.model)" in _extract("loadInteriorModel", js)
    # The models come only for the house the walker is at.
    assert "whenNear(entry, () => loadInteriorModel(role, seed))" in _extract("interiorModel", js)
    assert "plainGlass(gltf.scene)" in _extract("loadInteriorAsset", js)


def test_one_world_search_reaches_every_region_and_no_region_is_chosen() -> None:
    from pathlib import Path
    root = Path(__file__).resolve().parents[1]
    index = json.loads((root / "docs/search-index.json").read_text())
    built = [r for r in json.loads((root / "docs/app-regions.json").read_text())["regions"] if r.get("built")]
    assert len(index["regions"]) == len(built) >= 2
    names = {r["name"] for r in index["regions"]}
    regions_with_rows = {index["regions"][row[3]]["name"] for row in index["addresses"]}
    # A cloud-released cell of open land or a suburb OpenStreetMap has no addresses for has none
    # to search; every region built here does.
    local = {r["name"] for r in built if r.get("published_via") != "cloud release"}
    assert local <= regions_with_rows <= names, "every built region's addresses are searchable"
    js = _page_js()
    assert "new URL(\"search-index.json\"" in js and "elsewhere.addresses" in js
    # Travelling to a hit elsewhere loads that region's full model; no picker to choose it from.
    assert "window.kerbsideOpenFullRegionAt(place.lon, place.lat)" in js
    assert "group.hidden = true;" in js and "group.hidden = false;" not in js
    assert "state.dist > REGION_ENTER_DIST_M" in js and "REGION_SETTLE_MS" in js


def test_regions_are_built_in_this_page_not_loaded_as_another() -> None:
    js = _page_js()
    # The same code, attached: the page's renderer, its own assets, no frame loop, tile tree,
    # region markers or bay of its own, and a world placed in the page's scene.
    assert "const ATTACH = globalThis.__kerbsideGuest || null;" in js
    assert "const renderer = ATTACH ? ATTACH.renderer : new THREE.WebGLRenderer(" in js
    assert "if (ATTACH) ATTACH.onRoot(root); else scene.add(root);" in js
    assert "if (!ATTACH) animate();" in js and "if (!ATTACH) await loadTileTree();" in js
    attach = _extract("attachRegion", js)
    assert "location.assign" not in attach and "await makeWindow(globalThis.__kerbsideGuest)" in attach
    factory = _extract("guestFactory", js)
    assert "export default async function kerbsideWindow(__kerbsideGuestIn)" in factory and "GUEST_FACTORIES.set(located, made)" in factory
    # A region page's own relative fetches are resolved against that page, not this one.
    assert "__kerbsideGuestIn.resolve" in attach
    # One region in full at a time: the one left behind is let go.
    assert "releaseHostWorld()" in attach and "releaseGuest(previous)" in attach
    assert "earthDrop(hx, -hy)" in attach and "metersPerLon / api.metersPerLon" in attach
    # The walker stands on, and walks round, the attached region's ground and walls.
    ground = _extract("walkerGroundInfo", js)
    assert "guest.api.walkerGroundInfo(gx,gz,Number.isFinite(feet) ? feet-guest.oy : null)" in ground
    assert "return {...info,y:info.y+guest.oy};" in ground
    assert "guest.api.wallSegmentsNear(gx, gz)" in _extract("wallSegmentsNear", js)


def test_lamps_hang_clear_of_the_walker_and_pictures_face_the_room() -> None:
    js = _page_js()
    light = _extract("addCeilingLight", js)
    assert "const drop = pendant ? 0.16 : 0.2;" in light and "const target = pendant ? 0.4 : 0.12;" in light
    living = _extract("furnishLiving", js)
    assert "paintingMaterial(seed + 7)" in living and 'interiorModel("picture"' not in living


def test_a_house_has_one_floor_under_every_room() -> None:
    js = _page_js()
    build = _extract("buildInterior", js)
    # The rooms, the slab between them, the floors above and the threshold through each outside
    # door: all the house's one wood.
    assert build.count("houseFloorMaterial(houseSeed)") == 4
    assert "roomFloorMaterial" not in js
    assert "HOUSE_FLOORS[index]" in _extract("houseFloorMaterial", js)
