"""More tiles added to a finished city (setup_world.py, its ``tiles`` phase): what spans the city is let out to them.

The ground's virtual textures (every painted line: ground_setup.fit_volumes), the unseen wall at the end of the map and the wet film reach round the tiles there were when the city was finished; a
tile added after stood behind the wall. Run in the editor on the map: KERBSIDE_CITY_TILES="ix:iz;..." is every tile now.
"""

import os
import sys
from pathlib import Path

import unreal

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ground_setup  # noqa: E402

LEVEL = f"/Game/KerbsideRuntime/Maps/City_{os.environ['KERBSIDE_WORLD_REVISION']}"
TILES = sorted({tuple(int(n) for n in k.split(":")) for k in os.environ["KERBSIDE_CITY_TILES"].split(";") if k.strip()})
TILE_CM = 25_000.0

levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
if not levels.load_level(LEVEL):
    raise RuntimeError(f"could not open {LEVEL}")
subsystem = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
actors = subsystem.get_all_level_actors()
fitted = ground_setup.fit_volumes(subsystem, TILES)
edges = [a for a in actors if isinstance(a, unreal.KerbsideWorldEdge)]
if len(edges) != 1:
    raise RuntimeError(f"{len(edges)} walls at the end of the map, not one")
edges[0].modify()
edges[0].set_editor_property("tiles", [unreal.IntPoint(ix, iz) for ix, iz in TILES])
lo = [min(t[i] for t in TILES) * TILE_CM for i in (0, 1)]
hi = [(max(t[i] for t in TILES) + 1) * TILE_CM for i in (0, 1)]
films = [a for a in actors if isinstance(a, unreal.DecalActor) and "wet" in a.get_actor_label().lower()]
for film in films:
    film.modify()
    at = film.get_actor_location()
    film.set_actor_location(unreal.Vector((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, at.z), False, False)
    size = film.decal.get_editor_property("decal_size")
    # (X is the depth it is thrown, up and down: to the hilltops. Y is north to south, Z west to east.)
    film.decal.set_editor_property("decal_size", unreal.Vector(max(size.x, 20_000.0), max(size.y, (hi[1] - lo[1]) / 2 + 500), max(size.z, (hi[0] - lo[0]) / 2 + 500)))
if not levels.save_current_level():
    raise RuntimeError("could not save")
unreal.log_warning(f"KERBSIDE WIDENED to {len(TILES)} tiles, {len(films)} wet films, the paint {fitted}")
