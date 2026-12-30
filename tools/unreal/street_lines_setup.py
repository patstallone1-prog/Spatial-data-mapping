"""The streets' painted lines as Unreal splines (AKerbsideStreetLines).

The exporter reads the page's lane lines back out of its merged paint as lines (street_lines.mjs):
where each runs, how wide, what colour, and after which points a broken one lays nothing. Here a
tile's lines go to one actor, which lays each along a spline, splits it at its strokes, and bakes
the strokes into one mesh that draws into the ground's virtual texture with the rest of the paint.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

try:
    import unreal
except ImportError:          # read_lines runs (and is tested) outside the editor
    unreal = None

SCHEMA = "kerbside.street_lines/1"
SURFACE = "marking"


def read_lines(tile: dict, export_dir: Path) -> list[dict]:
    """A tile's lines in Unreal's centimetres (glTF x, y, z at world x, z, y), checked against
    the manifest; [] where the tile has none or the export is older than they are."""
    entry = tile.get("lines")
    if not entry:
        return []
    raw = (Path(export_dir) / entry["file"]).read_bytes()
    if hashlib.sha256(raw).hexdigest() != entry["sha256"]:
        raise ValueError(f"{entry['file']} does not match its manifest")
    data = json.loads(raw)
    if data.get("schema") != SCHEMA:
        raise ValueError(f"{entry['file']}: {data.get('schema')!r} is not {SCHEMA!r}")
    return [{"points": [(x * 100.0, z * 100.0, y * 100.0) for x, y, z in line["points"]], "gaps": line["gaps"],
             "width_cm": line["width"] * 100.0, "colour": tuple(line["colour"])} for line in data["lines"]]


def lay(actors, tile: dict, export_dir: Path, base: str, ground, streaming=None) -> dict:
    """One tile's lines laid, baked and dressed as paint; returns what was laid."""
    lines = read_lines(tile, export_dir)
    if not lines or not ground.layers:
        return {"lines": 0, "strokes": 0, "triangles": 0}
    ix, iz = tile["ix"], tile["iz"]
    # In the middle of its tile, as near the world's origin as the tile is: floats stay fine.
    middle = unreal.Vector((tile["x0"] + tile["x1"]) * 50.0, (tile["z0"] + tile["z1"]) * 50.0, lines[0]["points"][0][2])
    actor = actors.spawn_actor_from_class(unreal.KerbsideStreetLines, middle)
    actor.set_actor_label(f"Kerbside street lines {ix},{iz}")
    actor.set_folder_path("Kerbside/Street lines")
    for line in lines:
        actor.add_line([unreal.Vector(*p) for p in line["points"]], line["gaps"], line["width_cm"],
                       unreal.LinearColor(*line["colour"], 1.0))
    import patch_tiles
    path = f"{base}/tile_{ix}_{iz}_lines{patch_tiles.folder_suffix(tile)}/SM_StreetLines"
    triangles = actor.bake_to(path, ground.paint)
    if not triangles:
        raise RuntimeError(f"tile {ix},{iz}: {len(lines)} street lines baked to nothing")
    component = actor.get_component_by_class(unreal.StaticMeshComponent)
    ground.nanite(component.get_editor_property("static_mesh"), [SURFACE], False, ["ground.paint"])
    if ground.dress(component, [SURFACE], tile) != "paint":
        raise RuntimeError(f"{SURFACE!r} is not paint in this export's ground layers")
    unreal.EditorAssetLibrary.save_asset(path, only_if_is_dirty=False)
    if streaming is not None:
        streaming.assign(actor, ["ground.paint"], "paint")
    return {"lines": len(lines), "strokes": tile["lines"]["strokes"], "triangles": triangles}
