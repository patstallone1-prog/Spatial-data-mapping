"""Trees in Unreal: Nanite foliage now, species grown in the Procedural Vegetation Editor when made.

* Nanite foliage (ground_setup.nanite_policy): trunks, crowns and shrubs are Nanite, leaf cards
  with "preserve area" so a crown keeps its fullness as Nanite simplifies it at a distance. The
  wind sway (foliage_setup's world-position offset) is evaluated by Nanite as before.
* Species: the exporter writes every tree the page plants (``extras`` trees: base, heading,
  height, crown radius and its kind, from the DataSF survey and the page's own inference). Where a
  grown asset for that kind exists -- ``/Game/KerbsideRuntime/Vegetation/SM_Tree_<kind>``, made in
  UE 5.8's Procedural Vegetation Editor (it is an editor tool, not a script) -- the tile's trees of
  that kind become instances of it, scaled to each tree's measured height, and the page's merged
  trees of that kind are hidden in that tile (their trunk collision stays). Kinds without an asset
  keep the page's trees. The import report lists every kind and how many trees it has, which is
  the list to grow.

KERBSIDE_TREE_SPECIES=0 keeps the page's trees everywhere.
"""

from __future__ import annotations

import os
import re

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Vegetation"


def enabled() -> bool:
    return os.environ.get("KERBSIDE_TREE_SPECIES", "1") != "0"


def asset_name(kind: str) -> str:
    return "SM_Tree_" + re.sub(r"[^A-Za-z0-9]+", "_", kind).strip("_")


def tree_transform(tree: list, asset_height_cm: float) -> tuple[tuple, float, float]:
    """((x, y, z) world cm, yaw degrees, uniform scale) for one exported tree on an asset of the
    given height: scaled so the asset stands as tall as the measured tree."""
    x, base_y, z, yaw, height_m = tree[0], tree[1], tree[2], tree[3], tree[4]
    scale = (height_m * 100.0) / max(asset_height_cm, 1.0)
    # three's yaw turns x toward -z; Unreal's turns X toward +Y (south): the opposite sense.
    return (x * 100.0, z * 100.0, base_y * 100.0), -yaw, max(0.2, min(5.0, scale))


def surfaces_of_kind(kind: str) -> set[str]:
    return {f"tree:{kind}", f"foliage:{kind}"}


class Vegetation:
    def __init__(self):
        self.on = enabled()
        self.kinds: dict[str, dict] = {}
        self.assets: dict[str, object] = {}

    def asset(self, kind: str):
        if kind not in self.assets:
            path = f"{FOLDER}/{asset_name(kind)}"
            self.assets[kind] = unreal.EditorAssetLibrary.load_asset(path) \
                if unreal.EditorAssetLibrary.does_asset_exist(path) else None
        return self.assets[kind]

    def plant(self, actors, tile: dict, extras: dict, tile_actors: list) -> int:
        """Species instances for this tile's trees where an asset exists; returns trees placed."""
        by_kind: dict[str, list] = {}
        for tree in extras["trees"]:
            by_kind.setdefault(tree[6], []).append(tree)
        placed = 0
        for kind, trees in by_kind.items():
            entry = self.kinds.setdefault(kind, {"trees": 0, "grown_asset": False, "placed": 0})
            entry["trees"] += len(trees)
            mesh = self.asset(kind) if self.on else None
            if mesh is None:
                continue
            entry["grown_asset"] = True
            height_cm = mesh.get_bounds().box_extent.z * 2
            transforms = []
            for tree in trees:
                at, yaw, scale = tree_transform(tree, height_cm)
                transforms.append(unreal.Transform(location=unreal.Vector(*at), rotation=unreal.Rotator(0, yaw, 0),
                                                   scale=unreal.Vector(scale, scale, scale)))
            stand = actors.spawn_actor_from_class(unreal.KerbsideInstanceSet, unreal.Vector(0, 0, 0))
            stand.set_actor_label(f"Kerbside trees {tile['ix']},{tile['iz']} {kind}")
            stand.set_folder_path("Kerbside/Trees")
            count = stand.place_instances(mesh, transforms, True, False)
            # The page's merged trees of this kind give way; their collision stays.
            hide = surfaces_of_kind(kind)
            for actor, surfaces in tile_actors:
                if set(surfaces) & hide:
                    actor.set_actor_hidden_in_game(True)
                    actor.get_component_by_class(unreal.StaticMeshComponent).set_visibility(False)
            entry["placed"] += count
            placed += count
        return placed

    def report(self) -> dict:
        return {"species_swap": self.on, "asset_folder": FOLDER,
                "kinds": {k: {**v, "asset": f"{FOLDER}/{asset_name(k)}"} for k, v in sorted(self.kinds.items())}}
