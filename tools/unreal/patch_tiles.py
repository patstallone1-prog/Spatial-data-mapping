"""Some of a city's surfaces brought in anew, without the whole city again (docs/162-hero-buildings.md).

A landmark made over reaches Unreal only by an export and an import, two hours each for the whole
city. This cuts a small export to the surfaces that changed; ``setup_world.py`` (its ``tiles`` phase,
on the finished map) then takes the old ones up and lays these through the same steps as any tile.

    python3 tools/unreal/patch_tiles.py <new export> <patch folder> --name heroes2 --surfaces '^(hero:|yard$)' -5:-5 -4:-5
    KERBSIDE_IMPORT_PHASE=tiles KERBSIDE_TILES='-5:-5;-4:-5' ... setup_world.py with the patch's manifest

The grass fields of those tiles come along (a landmark's lawn grows), and nothing else of theirs:
rooms, doors, lines, lamps and trees stay as they stand.

``--indoors``: houses made over whole (their windows and doors read off photographs, a measured roof).
Rooms are cut to the windows and doors hang in the walls, so both come along and the old ones go.

``--whole``: the ground's height changed (docs/193): everything of the tile comes in anew, since all of it stands on that
ground -- its lamps, street lines and trees too (the trees from quixel_plan.mjs's files in the export's trees/).
``--within``: only the faces whose middle lies in the tile's own square, so that a house over the city's edge stays
as it was in the map until its other half goes from the far city in the same turn. A house over a line INSIDE the city
keeps its faces there: it is whole in one square's file, and no other has them (31 December: half a Safeway).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import struct
from array import array
from pathlib import Path


#: The rooms' surfaces a walker is held up or stopped by.
HOLDS_YOU = {"room_structure", "stair_guard"}
#: What a house is made of. Over a line inside the city it stays whole; the ground is cut there, since the next square has its own.
HOUSE = re.compile(r"^(awning|building|detail|door|hero|house|inferred_storefront|parapet|plain_room|roof|storefront|window|structure:(antenna|mast))")


def city_squares() -> set[tuple[int, int]]:
    """The city's squares, those that come later too."""
    here = Path(__file__).resolve().parent
    names = [n for f in ("city-tiles.json", "city-tiles-later.json") if (here / f).exists() for n in json.loads((here / f).read_text())]
    return {tuple(int(v) for v in n.split(":")) for n in names}


def surface_of(node: dict) -> str:
    return str((node.get("extras") or {}).get("surface", ""))


def drop_specks(j: dict, body: bytearray, at: int, p: dict, square: tuple[float, float, float, float] | None = None, over=None) -> int:
    """A mesh's faces with two corners in one place taken out of its list, in place; how many are left.

    Unreal drops them as it builds the mesh. In a whole tile they are lost among a million faces; in a
    patch of the ground alone they passed the import's limit for faces lost (one in 2,000), which is there
    for a wall gone missing."""
    index, pos = j["accessors"][p["indices"]], j["accessors"][p["attributes"]["POSITION"]]
    kind = {5123: "H", 5125: "I"}.get(index.get("componentType"))
    if not kind or pos.get("componentType") != 5126 or "sparse" in index or "sparse" in pos:
        return index["count"] // 3
    views, wide = j["bufferViews"], struct.calcsize(kind)
    iv, pv = views[index["bufferView"]], views[pos["bufferView"]]
    i0 = at + iv.get("byteOffset", 0) + index.get("byteOffset", 0)
    p0, step = at + pv.get("byteOffset", 0) + pos.get("byteOffset", 0), pv.get("byteStride", 12)
    faces = array(kind, bytes(body[i0:i0 + index["count"] * wide]))
    corner = [bytes(body[k:k + 12]) for k in range(p0, p0 + pos["count"] * step, step)]
    kept = array(kind)
    for t in range(0, len(faces) - 2, 3):
        a, b, c = corner[faces[t]], corner[faces[t + 1]], corner[faces[t + 2]]
        if a == b or b == c or a == c:
            continue
        if square:
            (ax, _, az), (bx, _, bz), (cx, _, cz) = (struct.unpack("<3f", v) for v in (a, b, c))
            x, z = (ax + bx + cx) / 3, (az + bz + cz) / 3
            if not (square[0] <= x < square[2] and square[1] <= z < square[3]) and not (over and over(x, z)):
                continue
        kept.extend(faces[t:t + 3])
    if square and not len(kept):
        return 0
    if len(kept) and len(kept) < len(faces):
        body[i0:i0 + len(kept) * wide] = kept.tobytes()
        index["count"] = len(kept)
    return index["count"] // 3


def cut_glb(data: bytes, keep: re.Pattern, square: tuple[float, float, float, float] | None = None,
            city: set[tuple[int, int]] = frozenset()) -> tuple[bytes, dict[str, int]]:
    """The file with only the nodes whose surface is wanted standing in its scene; {surface: triangles}. ``square``: only what lies
    in it, but a house's faces in another square of the ``city`` as well."""
    side = square[2] - square[0] if square else 0
    inner = (lambda x, z: (int(x // side), int(z // side)) in city) if city else None
    size = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20:20 + size])
    held: dict[str, int] = {}
    roots, body, done = [], bytearray(data), {}
    for i in j["scenes"][j.get("scene", 0)]["nodes"]:
        node = j["nodes"][i]
        if "mesh" not in node or not keep.search(surface_of(node)):
            continue
        for p in j["meshes"][node["mesh"]]["primitives"]:
            if p["indices"] not in done:
                done[p["indices"]] = drop_specks(j, body, 28 + size, p, square, inner if HOUSE.search(surface_of(node)) else None)
        if square and not any(done[p["indices"]] for p in j["meshes"][node["mesh"]]["primitives"]):
            continue                                                # (all of it over the line)
        roots.append(i)
        for p in j["meshes"][node["mesh"]]["primitives"]:
            held[surface_of(node)] = held.get(surface_of(node), 0) + done[p["indices"]]
    # (Meshes no node names are still brought in by Unreal, so they go; what they pointed at only takes room.)
    used = sorted({j["nodes"][i]["mesh"] for i in roots})
    place = {m: k for k, m in enumerate(used)}
    j["meshes"] = [j["meshes"][m] for m in used]
    j["nodes"] = [{**j["nodes"][i], "mesh": place[j["nodes"][i]["mesh"]]} for i in roots]
    j["scenes"] = [{**j["scenes"][j.get("scene", 0)], "nodes": list(range(len(roots)))}]
    j["scene"] = 0
    text = json.dumps(j, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    rest = bytes(body[20 + size:])
    return struct.pack("<4sII", b"glTF", 2, 20 + len(text) + len(rest)) + struct.pack("<I4s", len(text), b"JSON") + text + rest, held


def indoors_of(export: Path, out: Path, tile: dict) -> dict:
    """A tile's rooms, doors and door leaves laid in the patch's folder; the two entries for its manifest."""
    files = []
    if tile.get("rooms"):
        files.append(tile["rooms"]["file"])
    if tile.get("doors"):
        files.append(tile["doors"]["file"])
        files += [leaf["file"] for leaf in json.loads((export / tile["doors"]["file"]).read_text())["leaves"].values()]
    for name in files:
        (out / name).parent.mkdir(parents=True, exist_ok=True)
        if not (out / name).exists():                                # (a leaf hung in two tiles is one file)
            shutil.copy2(export / name, out / name)
    return {"rooms": tile.get("rooms"), "doors": tile.get("doors"), "patch_indoors": True}


def whole_of(export: Path, out: Path, tile: dict) -> dict:
    """What stands in a tile beside its surfaces, laid in the patch's folder: lamps, street lines, trees."""
    trees = f"trees/tile_{tile['ix']}_{tile['iz']}.json"
    if not (export / trees).is_file():
        raise ValueError(f"{export}/{trees} is not there: run quixel_plan.mjs over the export first")
    for name in [trees, *((tile[k] or {}).get("file") for k in ("extras", "lines") if tile.get(k))]:
        (out / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(export / name, out / name)
    return {"extras": tile.get("extras"), "lines": tile.get("lines"), "patch_whole": True}


#: Everything of a tile but its baked trees: quixel_trees.py plants those.
WHOLE = "^(?!(tree|foliage):)"


def cut(export: Path, out: Path, name: str, surfaces: str, keys: list[str], indoors: bool = False, whole: bool = False, within: bool = False) -> dict:
    keep = re.compile(surfaces)
    manifest = json.loads((export / "manifest.json").read_text())
    tiles = []
    for tile in manifest["tiles"]:
        if f"{tile['ix']}:{tile['iz']}" not in keys:
            continue
        glb, held = cut_glb((export / tile["file"]).read_bytes(), keep, tuple(tile[k] for k in ("x0", "z0", "x1", "z1")) if within else None, city_squares() if within else frozenset())
        if not held:
            raise ValueError(f"{tile['file']} holds nothing of {surfaces}")
        (out / tile["file"]).parent.mkdir(parents=True, exist_ok=True)
        (out / tile["file"]).write_bytes(glb)
        if tile.get("grass"):
            (out / tile["grass"]["file"]).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(export / tile["grass"]["file"], out / tile["grass"]["file"])
        edges = export / "edges" / f"tile_{tile['ix']}_{tile['iz']}.glb"    # (its corners' wear, where the walls now are)
        if edges.exists():
            (out / "edges").mkdir(parents=True, exist_ok=True)
            shutil.copy2(edges, out / "edges" / edges.name)
        tiles.append({**tile, "edges": edges.exists(), "surfaces": held, "triangles": sum(held.values()), "bytes": len(glb), "sha256": hashlib.sha256(glb).hexdigest(),
                      "extras": None, "lines": None, "rooms": None, "doors": None, "patch": name, "patch_surfaces": surfaces,
                      **(indoors_of(export, out, tile) if indoors else {}), **(whole_of(export, out, tile) if whole else {})})
    if len(tiles) != len(keys):
        raise ValueError(f"{len(tiles)} of {len(keys)} tiles are in {export}")
    (out / "manifest.json").write_text(json.dumps({**manifest, "tiles": tiles}, indent=1) + "\n")
    return {f"{t['ix']}:{t['iz']}": t["surfaces"] for t in tiles}


def folder_suffix(tile: dict) -> str:
    """Beside the tile's own folder, never in it."""
    return f"_{tile['patch']}" if tile.get("patch") else ""


def is_old(label: str, tile: dict) -> bool:
    """Whether an actor of the map is one the patch stands in for, by its label ("Kerbside -5,-5 — hero_stucco_...")."""
    if label == f"Kerbside grass {tile['ix']},{tile['iz']}":
        return bool(tile.get("grass"))
    if label.startswith(f"Kerbside edge wear {tile['ix']},{tile['iz']} - "):
        return bool(tile.get("edges"))
    if label.startswith(f"Kerbside rooms {tile['ix']},{tile['iz']} — ") or label == f"Kerbside {tile['ix']},{tile['iz']} — doors":
        # (What was added to the rooms goes with them when they come in anew; a second go at an addition takes up only the first.)
        return bool(tile.get("patch_indoors")) or bool(tile.get("rooms_only") and re.match(tile["patch_surfaces"], label.split(" — ", 1)[-1]))
    if tile.get("patch_whole") and re.match(rf"^Kerbside (lamps|street lines|trees) {tile['ix']},{tile['iz']}(?![\d.])", label):
        return True
    head = f"Kerbside {tile['ix']},{tile['iz']} — "
    if not label.startswith(head):
        return False
    if tile.get("patch_whole"):
        return True                                                 # (baked trees too: quixel_trees.py plants anew)
    # (Unreal writes a surface's colon as an underscore, or leaves it out.)
    mesh = label[len(head):]
    keep = re.compile(tile["patch_surfaces"])
    # (Then come its square, "@-9_-10", a material's hash or a counter.)
    bare = re.sub(r"(_[0-9a-f]{32}|_?-?\d+)+$", "", re.sub(r"^hero[_:]?", "hero:", mesh).split("@")[0])
    return bool(keep.search(bare))


def kind_of(label: str, tile: dict) -> str:
    """What an actor of the tile is, for the counts: its surface, or "rooms", "doors", "lamps", "street lines", "trees"."""
    at = f"{tile['ix']},{tile['iz']}"
    if m := re.match(rf"^Kerbside (rooms|lamps|street lines|trees|grass|edge wear) {at}(?![\d.])", label):
        return "solids" if label.endswith("— solids") else m[1]
    mesh = label.split(" — ", 1)[1] if label.startswith(f"Kerbside {at} — ") else re.sub(r"-?\d[\d_,.:-]*", "#", label)
    return re.sub(r"(_[0-9a-f]{32}|_?-?\d+)+$", "", mesh.split("@")[0]) or mesh


def tally(rows) -> dict[str, list[int]]:
    """{kind: [actors, things in them, triangles]} of (kind, things, triangles)."""
    out: dict[str, list[int]] = {}
    for kind, things, triangles in rows:
        got = out.setdefault(kind, [0, 0, 0])
        got[0], got[1], got[2] = got[0] + 1, got[1] + things, got[2] + triangles
    return dict(sorted(out.items()))


def twice(rows) -> list[str]:
    """What stands twice in one place: the same model at the same spot, of (label, model, place)."""
    seen: dict[tuple, str] = {}
    return [f"{label} on {seen[key]}" for label, *rest in rows if (key := tuple(rest)) in seen or seen.setdefault(key, label) is None]


def counted(found: list, tile: dict) -> tuple[dict[str, list[int]], list[tuple]]:
    """The tally of these actors, and each of their models with its place."""
    import unreal
    rows, stood = [], []
    for actor in found:
        label, things, triangles = str(actor.get_actor_label()), 0, 0
        placed = kind_of(label, tile) not in ("grass", "doors")      # (blades by the hundred thousand; two leaves may share a post)
        for part in actor.get_components_by_class(unreal.StaticMeshComponent):
            mesh = part.get_editor_property("static_mesh")
            if not mesh:
                continue
            many = isinstance(part, unreal.InstancedStaticMeshComponent)
            n = part.get_instance_count() if many else 1
            things, triangles = things + n, triangles + n * mesh.get_num_triangles(0)
            if not placed:
                continue
            places = [part.get_instance_transform(i, True).translation for i in range(n)] if many else [part.get_world_location()]
            stood += [(label, mesh.get_path_name(), round(v.x), round(v.y), round(v.z)) for v in places]
        lights = len(actor.get_components_by_class(unreal.LightComponent))
        rows.append((kind_of(label, tile), things or lights, triangles))
    return tally(rows), stood


def trees_planned(folder: Path, tile: dict) -> bool:
    """Whether the tile's tree plan (quixel_plan.mjs) has a tree in it: a pier or a point of rock has none."""
    plan = Path(folder) / "trees" / f"tile_{tile['ix']}_{tile['iz']}.json"
    return not plan.exists() or any(json.loads(plan.read_text())["cells"].values())


def wrong_in(got: dict, stood: list, trees_due: bool = True) -> str | None:
    """What is wrong with a tile brought in whole, or None: a thing twice in one place, a tree of the web page's own, no
    tree where some were planned."""
    double, page_trees = twice(stood), [k for k in got if re.match(r"(tree|foliage)[:_](?!pit|grate)", k)]
    if double or page_trees or (trees_due and not got.get("trees")):
        return f"{len(double)} things stand twice {double[:4]}; the page's own trees {page_trees}; trees {got.get('trees')}"
    return None


def count_new(actors, tile: dict, folder: Path) -> None:
    """Before the map is saved: what a tile brought in whole now has, by kind; stops where a thing stands twice or a tree is
    the web page's own and not Quixel's."""
    import unreal
    got, stood = counted([a for a in actors.get_all_level_actors() if is_old(str(a.get_actor_label()), tile)], tile)
    unreal.log_warning(f"KERBSIDE COUNT {tile['ix']},{tile['iz']} new {json.dumps(got)}")
    if wrong := wrong_in(got, stood, trees_planned(folder, tile)):
        raise RuntimeError(f"tile {tile['ix']},{tile['iz']}: {wrong}")


def stands_in(box, tile: dict) -> bool:
    """Whether an actor's box has its middle in the tile's square (Unreal's x and y are the page's x and z, in cm)."""
    low, high = box.get_editor_property("min"), box.get_editor_property("max")
    return tile["x0"] <= (low.x + high.x) / 200 < tile["x1"] and tile["z0"] <= (low.y + high.y) / 200 < tile["z1"]


def take_up(actors, tile: dict) -> list[str]:
    """The old ones gone from the open map (a World Partition map: found by their descriptions, loaded, then destroyed).
    Returns the packages they were kept in: saving the map leaves those on the disk (``forget``)."""
    import unreal
    lib = unreal.WorldPartitionBlueprintLibrary
    known = lib.get_actor_descs()
    descs = known[1] if isinstance(known, tuple) else known
    old = [d for d in descs if is_old(str(d.get_editor_property("label")), tile)]
    lib.load_actors([d.get_editor_property("guid") for d in old])        # (it says nothing: counted below)
    here = [actor for actor in actors.get_all_level_actors() if is_old(str(actor.get_actor_label()), tile)]
    if tile.get("patch_whole"):
        unreal.log_warning(f"KERBSIDE COUNT {tile['ix']},{tile['iz']} old {json.dumps(counted(here, tile)[0])}")
        mine = {str(d.get_editor_property("label")) for d in old}
        inside = [label for d in descs if (label := str(d.get_editor_property("label"))) not in mine and stands_in(d.get_editor_property("bounds"), tile)]
        unreal.log_warning(f"KERBSIDE COUNT {tile['ix']},{tile['iz']} left standing {json.dumps(tally((kind_of(label, tile), 1, 0) for label in inside))}")
    gone = sum(int(actors.destroy_actor(actor)) for actor in here)
    unreal.log_warning(f"KERBSIDE PATCH {tile['ix']},{tile['iz']}: {gone} of {len(old)} old actors taken up")
    if gone < len(old):
        raise RuntimeError(f"only {gone} of {len(old)} old actors could be taken up")
    return [str(d.get_editor_property("actor_package")) for d in old]


def file_of(package: str, content: Path) -> Path:
    """The file an actor of a World Partition map is kept in."""
    if not package.startswith("/Game/__ExternalActors__/"):
        raise ValueError(f"{package} is no actor's package")
    return content / (package[len("/Game/"):] + ".uasset")


def forget(packages: list[str], content: Path) -> int:
    """Once the map is saved: the files of actors taken up, which a map opened again would stand back in the street."""
    files = [f for f in (file_of(p, content) for p in packages) if f.exists()]
    for f in files:
        f.unlink()
    return len(files)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("export", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--name", required=True)
    p.add_argument("--surfaces")
    p.add_argument("--indoors", action="store_true", help="the tiles' rooms and doors too")
    p.add_argument("--whole", action="store_true", help="everything of the tiles: --indoors, lamps, street lines and trees too")
    p.add_argument("--within", action="store_true", help="only what lies in the tile's own square")
    a, keys = p.parse_known_args()
    if a.out.resolve() == a.export.resolve():
        raise SystemExit("the patch needs a folder of its own")
    if bool(a.surfaces) == a.whole:
        raise SystemExit("either --surfaces or --whole")
    print(json.dumps(cut(a.export, a.out, a.name, WHOLE if a.whole else a.surfaces, keys, a.indoors or a.whole, a.whole, a.within)))


if __name__ == "__main__":
    main()
