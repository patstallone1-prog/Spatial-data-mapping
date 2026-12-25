"""The street doors in Unreal (docs/147-unreal-parity.md, "Going indoors").

The exporter writes each tile's doors (doors/tile_x_z.json, tools/unreal/doors.mjs) and the leaves
they are drawn with (doors/leaf_*.glb), each leaf in its own frame: hinge at nought, x along it.
This hangs them: one AKerbsideDoors a tile, a shut leaf an instance of its mesh with a box to walk
into. UKerbsideDoorways (KerbsideDoors.cpp) opens the one you press Enter at. The casing, the steps
and the wall with its opening are the tile's own, as before.

What is behind a door is import_rooms' (setup_world.py): a building's floors, walls and stairs are
a surface of their own there ("room_structure") and solid; its furniture is not, so nothing can
shut you in.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

SCHEMA = "kerbside.doors/1"
#: The rooms' surface that holds a walker up and stops them (export_tiles.mjs holdsUp).
STRUCTURE = "room_structure"


def verified(entry: dict, export: Path) -> Path:
    """A file the manifest names, whole, and inside the export."""
    asset = (export / entry["file"]).resolve()
    if not asset.is_relative_to(export.resolve()):
        raise ValueError(f"Path escapes the export: {entry['file']}")
    if hashlib.sha256(asset.read_bytes()).hexdigest() != entry["sha256"]:
        raise ValueError(f"Stale/corrupt: {asset}")
    return asset


def tile_doors(tile: dict, export: Path) -> dict | None:
    """The tile's doors file, or None (an export from before there were any)."""
    if not tile.get("doors"):
        return None
    data = json.loads(verified(tile["doors"], export).read_text())
    if data.get("schema") != SCHEMA:
        raise ValueError(f"Doors of another kind ({data.get('schema')}); export again")
    return data


def cm(at: list[float]) -> tuple[float, float, float]:
    """glTF metres (x east, y up, z south) as Unreal's centimetres (x east, y south, z up)."""
    return at[0] * 100.0, at[2] * 100.0, at[1] * 100.0


def door_values(row: dict) -> dict:
    """One door of the file as FKerbsideDoor has it, its leaves by their names."""
    x, y, z = cm(row["at"])
    return {"building": row["building"], "kind": row["kind"], "state": row["state"], "at": (x, y, z),
            "into": tuple(row["into"]), "width_cm": row["width"] * 100.0, "floor_z": row["floor"] * 100.0,
            "ramp": tuple(row["ramp"][k] * 100.0 for k in ("out", "y", "top")) if row.get("ramp") else (0.0, 0.0, 0.0),
            "leaves": [{"leaf": leaf["leaf"], "hinge": cm(leaf["at"]), "yaw": leaf["yaw"], "swing": float(leaf["swing"]),
                        "width_cm": leaf["width"] * 100.0, "scale": leaf["scale"], "sliding": bool(leaf.get("sliding"))}
                       for leaf in row["leaves"]]}


def lights(data: dict) -> list[tuple[float, float, float]]:
    """Where the rooms behind the tile's doors are lit from."""
    return [cm(at) for room in data["rooms"].values() for at in room["lights"]]


# ---- in the editor ------------------------------------------------------------------------


class Doors:
    """``setup``: the importer's own helpers (setup_world: canonical_surface, archetype, share_pictures)."""

    def __init__(self, manifest: dict, export: Path, base: str, yaw: float, setup, streaming, dresser, interiors):
        self.export, self.base, self.yaw, self.setup = export, base, yaw, setup
        self.streaming, self.dresser, self.interiors = streaming, dresser, interiors
        self.leaves: dict[str, list] = {}
        # (A leaf goes by its door's name: one made over by a patch would find the old one lying there.)
        self.shelf = next((f"_{tile['patch']}" for tile in manifest["tiles"] if tile.get("patch")), "")
        self.counts = {"doors": 0, "opens": 0, "leaf_meshes": 0, "leaves": 0, "lights": 0}

    def leaf(self, key: str, entry: dict) -> list:
        """A leaf's meshes, imported once however many tiles hang it."""
        if key in self.leaves:
            return self.leaves[key]
        folder = f"{self.base}/Doors{self.shelf}/{key}"
        library = unreal.EditorAssetLibrary
        import surfaces_setup
        source = verified(entry, self.export)
        fresh = not library.does_directory_exist(folder) or not library.list_assets(folder, recursive=True)
        if fresh:
            task = unreal.AssetImportTask()
            for name, value in (("filename", str(source)), ("destination_path", folder), ("automated", True), ("replace_existing", False), ("save", True)):
                task.set_editor_property(name, value)
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
            self.setup["share_pictures"](folder)
            # (A shut leaf is a copy of one mesh, and its material must say it may be drawn so: unmarked, the editor made
            # each again at every start, and a packaged game draws it in the grey default.)
            for path in library.list_assets(folder, recursive=True):
                material = library.load_asset(path)
                if isinstance(material, unreal.MaterialInstanceConstant):
                    unreal.MaterialEditingLibrary.set_material_usage_override(material, unreal.MaterialUsage.MATUSAGE_INSTANCED_STATIC_MESHES, True, True)
                    unreal.MaterialEditingLibrary.update_material_instance(material)
                    library.save_loaded_asset(material, only_if_is_dirty=False)
        surfaces_setup.learn(source)
        meshes = []
        for path in library.list_assets(folder, recursive=True):
            mesh = library.load_asset(path)
            if not isinstance(mesh, unreal.StaticMesh):
                continue
            slots = [str(s.material_slot_name) for s in mesh.get_editor_property("static_materials")]
            surfaces = [self.setup["canonical_surface"](s.split("|")[0], entry["surfaces"]) for s in slots]
            if fresh:
                solid = not any(surfaces_setup.kept(name) or surfaces_setup.see_through(slot.material_interface, name)
                                for name, slot in zip(surfaces, mesh.get_editor_property("static_materials"), strict=True))
                if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, solid, 5, False, False) or not unreal.KerbsideDoors.box_leaf(mesh):
                    raise RuntimeError(f"Door leaf setup failed for {path}")
                library.save_loaded_asset(mesh, only_if_is_dirty=False)
            meshes.append((mesh, slots, surfaces))
        if not meshes:
            raise RuntimeError(f"Interchange imported no meshes for {entry['file']}")
        self.leaves[key] = meshes
        return meshes

    def hang(self, actors, tile: dict) -> int:
        """A tile's doors, hung. Returns how many."""
        data = tile_doors(tile, self.export)
        if not data or not data["doors"]:
            return 0
        actor = actors.spawn_actor_from_class(unreal.KerbsideDoors, unreal.Vector(0, 0, 0))
        # (Labelled as a tile's mesh is, so it streams with the tile: streaming_setup STREAMED_LABEL.)
        actor.set_actor_label(f"Kerbside {tile['ix']},{tile['iz']} — doors")
        actor.set_folder_path("Kerbside/Doors")
        actor.set_editor_property("import_yaw", self.yaw)
        parts: dict[str, list[int]] = {}
        for key, entry in sorted(data["leaves"].items()):
            parts[key] = []
            for mesh, slots, surfaces in self.leaf(key, entry):
                n = actor.add_leaf_mesh(mesh)
                component = actor.get_editor_property("shut")[n]
                self.interiors.dress_windows(component, surfaces, tile)
                self.dresser.dress(component, surfaces, slots)
                component.set_editor_property("receives_decals", False)
                parts[key].append(n)
        for row in data["doors"]:
            values = door_values(row)
            door = unreal.KerbsideDoor()
            for name in ("building", "kind", "state"):
                door.set_editor_property(name, unreal.Name(values[name]))
            door.set_editor_property("at", unreal.Vector(*values["at"]))
            door.set_editor_property("into", unreal.Vector2D(*values["into"]))
            door.set_editor_property("ramp", unreal.Vector(*values["ramp"]))
            for name in ("width_cm", "floor_z"):
                door.set_editor_property(name, values[name])
            hung = []
            for leaf in values["leaves"]:
                one = unreal.KerbsideDoorLeaf()
                one.set_editor_property("parts", parts[leaf["leaf"]])
                one.set_editor_property("hinge", unreal.Vector(*leaf["hinge"]))
                for name in ("yaw", "swing", "width_cm", "scale"):
                    one.set_editor_property(name, leaf[name])
                one.set_editor_property("sliding", leaf["sliding"])
                hung.append(one)
            door.set_editor_property("leaves", hung)
            actor.add_door(door)
            self.counts["doors"] += 1
            self.counts["opens"] += int(values["state"] == "opens")
            self.counts["leaves"] += len(hung)
        lamps = lights(data)
        actor.set_editor_property("lights", [unreal.Vector(*at) for at in lamps])
        actor.set_editor_property("tags", [unreal.Name("kerbside.archetype:building.door"), unreal.Name("kerbside.doors")])
        self.streaming.assign(actor, ["building.door"], None)
        self.counts["lights"] += len(lamps)
        self.counts["leaf_meshes"] = len(self.leaves)
        return len(data["doors"])

    def report(self) -> dict:
        return dict(self.counts)
