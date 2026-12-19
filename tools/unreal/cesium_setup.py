"""Cesium for Unreal: the city on the globe, and the world beyond it as a backdrop.

* ``CesiumGeoreference`` at the export frame's middle (manifest ``frame``), so Unreal's origin is a
  real longitude and latitude, east is +X and south +Y, exactly the importer's convention. The
  tiles' heights are NAVD88 metres; Cesium's are above the WGS84 ellipsoid, which lies about
  GEOID_M above NAVD88 here (GEOID18 in San Francisco), so the origin sits that far below.
* A backdrop tileset -- Cesium World Terrain with Bing imagery by default, or Google's
  Photorealistic 3D Tiles with KERBSIDE_CESIUM_BACKDROP=google (check Google's terms first) --
  with the corridor cut out of it (``CesiumCartographicPolygon`` round the union of the tiles),
  so the measured city is never drawn twice. The cut is visual only: the backdrop makes no
  collision at all.

Needs the Cesium for Unreal plugin in the engine and an ion token (CESIUM_ION_TOKEN). Without
either, the import goes on and the report says why there is no backdrop. KERBSIDE_CESIUM=0 skips it.
"""

from __future__ import annotations

import os

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

#: WGS84 ellipsoid minus NAVD88 heights near San Francisco (GEOID18 undulation, metres).
GEOID_M = -32.4
BACKDROPS = {"terrain": (1, 2), "google": (2275207, None)}   # ion asset id, imagery overlay id


def enabled() -> bool:
    return os.environ.get("KERBSIDE_CESIUM", "1") != "0"


def origin(manifest: dict) -> dict:
    frame = manifest["frame"]
    return {"longitude": frame["mid_lon"], "latitude": frame["mid_lat"], "height_m": GEOID_M}


def outline_rings(tiles: list[dict]) -> list[list[tuple[float, float]]]:
    """The union of the tiles' squares as closed rings of (x, z) glTF metres, outer and holes.

    Every square contributes its four edges; an edge two squares share cancels. What is left is
    chained into rings, walking each boundary once.
    """
    edges: dict[tuple, tuple] = {}
    for t in tiles:
        x0, x1, z0, z1 = t["x0"], t["x1"], t["z0"], t["z1"]
        for a, b in (((x0, z0), (x1, z0)), ((x1, z0), (x1, z1)), ((x1, z1), (x0, z1)), ((x0, z1), (x0, z0))):
            if (b, a) in edges:
                del edges[(b, a)]
            else:
                edges[(a, b)] = (a, b)
    starts: dict[tuple, list[tuple]] = {}
    for a, b in edges:
        starts.setdefault(a, []).append(b)
    rings = []
    while starts:
        first = next(iter(starts))
        ring, at = [first], first
        while True:
            nxt = starts[at].pop()
            if not starts[at]:
                del starts[at]
            if nxt == first:
                break
            ring.append(nxt)
            at = nxt
        # Drop points in the middle of a straight run.
        simple = [p for i, p in enumerate(ring)
                  if (ring[i - 1][0] - p[0]) * (ring[(i + 1) % len(ring)][1] - p[1])
                  != (ring[i - 1][1] - p[1]) * (ring[(i + 1) % len(ring)][0] - p[0])]
        rings.append(simple)
    return rings


def ring_lonlat(ring, frame: dict) -> list[tuple[float, float]]:
    return [(frame["mid_lon"] + x / frame["metres_per_lon"], frame["mid_lat"] - z / frame["metres_per_lat"]) for x, z in ring]


# ---- in the editor ------------------------------------------------------------------------


def place(actors, manifest: dict) -> dict:
    if not enabled():
        return {"backdrop": False, "reason": "KERBSIDE_CESIUM=0"}
    if not hasattr(unreal, "CesiumGeoreference"):
        return {"backdrop": False, "reason": "Cesium for Unreal plugin not installed in this engine"}
    token = os.environ.get("CESIUM_ION_TOKEN", "")
    where = origin(manifest)
    geo = actors.spawn_actor_from_class(unreal.CesiumGeoreference, unreal.Vector(0, 0, 0))
    geo.set_actor_label("Kerbside — Cesium georeference")
    geo.set_editor_property("origin_longitude", where["longitude"])
    geo.set_editor_property("origin_latitude", where["latitude"])
    geo.set_editor_property("origin_height", where["height_m"])
    report = {"georeference": where, "backdrop": False}
    if not token:
        report["reason"] = "CESIUM_ION_TOKEN not set: georeference only"
        return report
    kind = os.environ.get("KERBSIDE_CESIUM_BACKDROP", "terrain")
    asset, imagery = BACKDROPS[kind]
    tileset = actors.spawn_actor_from_class(unreal.Cesium3DTileset, unreal.Vector(0, 0, 0))
    tileset.set_actor_label(f"Kerbside — Cesium backdrop ({kind})")
    tileset.set_editor_property("georeference", geo)
    tileset.set_editor_property("ion_asset_id", asset)
    tileset.set_editor_property("ion_access_token", token)
    tileset.set_editor_property("create_physics_meshes", False)
    polygons = []
    for i, ring in enumerate(outline_rings(manifest["tiles"])):
        poly = actors.spawn_actor_from_class(unreal.CesiumCartographicPolygon, unreal.Vector(0, 0, 0))
        poly.set_actor_label(f"Kerbside — Cesium corridor cut {i}")
        spline = poly.get_component_by_class(unreal.SplineComponent)
        spline.set_spline_points([unreal.Vector(x * 100, z * 100, 0) for x, z in ring],
                                 unreal.SplineCoordinateSpace.WORLD, True)
        for p in range(len(ring)):
            spline.set_spline_point_type(p, unreal.SplinePointType.LINEAR, True)
        polygons.append(poly)
    overlay = tileset.add_component_by_class(unreal.CesiumPolygonRasterOverlay, False, unreal.Transform(), False) \
        if hasattr(tileset, "add_component_by_class") else None
    if overlay is not None:
        overlay.set_editor_property("polygons", polygons)
        overlay.set_editor_property("exclude_selected_tiles", True)
    if imagery:
        bing = tileset.add_component_by_class(unreal.CesiumIonRasterOverlay, False, unreal.Transform(), False) \
            if hasattr(tileset, "add_component_by_class") else None
        if bing is not None:
            bing.set_editor_property("ion_asset_id", imagery)
            bing.set_editor_property("ion_access_token", token)
    report.update({"backdrop": kind, "ion_asset_id": asset, "corridor_cut_rings": len(polygons),
                   "cut_applied": overlay is not None})
    return report
