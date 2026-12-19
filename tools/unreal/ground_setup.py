"""The ground and its paint in Unreal, drawn through runtime virtual textures: no z-fighting.

The page stacks road, sidewalk, patches and paint a few millimetres apart and keeps them apart
with the GPU's depth bias, which glTF cannot carry. The exporter (ground_layers.mjs) writes each
surface's role and depth order into the manifest (``ground_layers``); this makes what Unreal
needs for them, once, under /Game/KerbsideRuntime/Ground, and dresses each city mesh:

* ``RVT_KerbsideGround`` (colour and roughness) and ``RVT_KerbsideGroundHeight`` (height), and
  one volume of each over the city, always loaded;
* ``M_KerbsideGround``: ground writes its own colour and height into them, then draws the
  composited RVT texel wherever it faces up, sits at the height the RVT holds, and is not
  stacked (vertex alpha 1). Kerb faces, places under a freeway and anything a few centimetres
  off the RVT's height draw their own colour. Two ground meshes within a few centimetres of each
  other show the very same texel, so any fight between them cannot be seen;
* ``M_KerbsidePaint``: paint writes its colour, opacity and height into the RVTs in the page's
  depth order and is not a surface of its own in the main pass. Writing its height keeps a
  line that runs under a kerb from showing on the kerb's top.

Paint that is stacked or does not face up arrives as ``<surface>:geometry`` and is drawn as the
mesh it always was. Nothing here moves a vertex or a collider.

Nanite (nanite_policy): on for ground and solid surfaces, with a fine fixed position step and a
full fallback; off for paint and paint geometry, whose thin layers Nanite's simplification
pushes asphalt through. Foliage, glass and other surfaces are left as imported.

Run from setup_world.py. KERBSIDE_GROUND_RVT=0 imports without it (as before).
"""

from __future__ import annotations

import math
import os

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Ground"
RVT_COLOUR = "RVT_KerbsideGround"
RVT_HEIGHT = "RVT_KerbsideGroundHeight"
GROUND_MASTER = "M_KerbsideGround"
PAINT_MASTER = "M_KerbsidePaint"
CONTRACT = "rvt-v1"
GEOMETRY_SUFFIX = ":geometry"
#: Archetypes the exporter may call ground (ground_layers.mjs GROUND_ARCHETYPES) and paint.
GROUND_ARCHETYPES = {
    "ground.road", "ground.sidewalk", "ground.kerb", "ground.curb_ramp", "ground.terrain",
    "ground.tree_pit", "ground.lawn", "ground.court", "ground.trail", "ground.forest_floor",
    "ground.sand", "ground.gutter", "ground.deck",
}
PAINT_ARCHETYPE = "ground.paint"
#: Texels of the colour RVT, cm; the height RVT is coarser.
COLOUR_TEXEL_CM = 1.2
HEIGHT_TEXEL_CM = 5.0
TILE_PX = 256
#: Ground shows the RVT where its height is within MATCH cm of the RVT's, fading over FADE cm:
#: above the few millimetres between stacked layers, below a kerb's 10-18 cm.
HEIGHT_MATCH_CM = 6.0
HEIGHT_FADE_CM = 3.0
#: Faces up enough to take paint (|normal z|), fading over UP_FADE.
UP_MIN = 0.85
UP_FADE = 0.10
GROUND_ROUGHNESS = 0.88
PAINT_ROUGHNESS = 0.6
#: Nanite position step 2^-5 cm (0.3 mm): a fixed step, not Nanite's automatic one for a 250 m mesh.
NANITE_POSITION_PRECISION = 5

#: The ground material's choice, per pixel: its own colour or the RVT's. Mirrored by
#: ground_blend() below, which the tests check.
GROUND_HLSL = f"""
float up = saturate((abs(Nz) - {UP_MIN}) / {UP_FADE});
float match = 1.0 - saturate((abs(Z - RvtHeight) - {HEIGHT_MATCH_CM}) / {HEIGHT_FADE_CM});
float use = up * match * step(0.5, Writes);
return float4(lerp(Own, Rvt, use), lerp(OwnRough, RvtRough, use));
"""


def enabled() -> bool:
    return os.environ.get("KERBSIDE_GROUND_RVT", "1") != "0"


def ground_blend(own, rvt, own_rough, rvt_rough, z, rvt_height, nz, writes):
    """GROUND_HLSL in Python: (colour, roughness) a ground pixel draws."""
    sat = lambda v: max(0.0, min(1.0, v))  # noqa: E731
    up = sat((abs(nz) - UP_MIN) / UP_FADE)
    match = 1.0 - sat((abs(z - rvt_height) - HEIGHT_MATCH_CM) / HEIGHT_FADE_CM)
    use = up * match * (1.0 if writes >= 0.5 else 0.0)
    return tuple(o + (r - o) * use for o, r in zip(own, rvt, strict=True)), own_rough + (rvt_rough - own_rough) * use


def layers(manifest: dict) -> dict | None:
    """The export's ground layers, or None for an export made before them (imported as before)."""
    found = manifest.get("ground_layers")
    if not found:
        return None
    if found.get("contract") != CONTRACT:
        raise ValueError(f"Ground layer contract {found.get('contract')!r} is not {CONTRACT!r}; re-export")
    return found


def role(surface: str, ground: dict | None) -> tuple[str | None, int]:
    """("ground" | "paint" | None, RVT sort priority) for one tile surface."""
    if not ground:
        return None, 0
    entry = ground["surfaces"].get(surface) or ground["surfaces"].get(surface.split("|")[0]) or {}
    return entry.get("layer"), int(entry.get("priority") or 0)


def validate(ground: dict, archetype, blocks) -> None:
    """The exporter's roles agree with the catalogue the importer reads: ground is catalogued
    ground, paint is catalogued paint and never solid. Stops the import otherwise."""
    for surface, entry in ground["surfaces"].items():
        layer = entry.get("layer")
        if not layer:
            continue
        found = archetype(surface)["id"]
        if layer == "ground" and found not in GROUND_ARCHETYPES:
            raise ValueError(f"{surface!r} exported as ground but catalogued {found!r}")
        if layer == "paint" and (found != PAINT_ARCHETYPE or blocks(surface)):
            raise ValueError(f"{surface!r} exported as paint but catalogued {found!r}")
        if layer == "paint" and surface.endswith(GEOMETRY_SUFFIX):
            raise ValueError(f"{surface!r}: paint kept as geometry cannot go into the RVT")
        if not 0 <= int(entry.get("priority") or 0) <= 127:
            raise ValueError(f"{surface!r}: RVT priority out of range")


def volume_box(manifest: dict, ground: dict) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    """(corner, size) in Unreal cm of a square volume over every tile and the ground's heights.

    Tiles are in glTF metres (x east, z south, y up); the probe-calibrated import places glTF
    (x, y, z) at world (x, z, y) * 100, as the spawn and the grass are placed. Square, so a
    texel is square; two metres of headroom above and below the ground.
    """
    tiles = manifest["tiles"]
    x0, x1 = min(t["x0"] for t in tiles) * 100, max(t["x1"] for t in tiles) * 100
    y0, y1 = min(t["z0"] for t in tiles) * 100, max(t["z1"] for t in tiles) * 100
    low, high = ground.get("height_m") or (-50.0, 400.0)
    side = max(x1 - x0, y1 - y0)
    z0, z1 = (low - 2) * 100, (high + 2) * 100
    return (x0, y0, z0), (side, side, max(z1 - z0, 100.0))


def tile_count_log2(side_cm: float, texel_cm: float, low: int = 6, high: int = 12) -> int:
    """The RVT's size in tiles (log2) for texels no larger than texel_cm over side_cm."""
    tiles = side_cm / texel_cm / TILE_PX
    return max(low, min(high, math.ceil(math.log2(max(tiles, 1)))))


#: Nanite foliage: trunks, crowns and shrubs (KERBSIDE_NANITE_FOLIAGE=0 leaves them as imported).
FOLIAGE_ARCHETYPES = {"vegetation.tree", "vegetation.foliage", "vegetation.shrub"}


def nanite_policy(surface: str, layer: str | None, blocking: bool, archetype_id: str) -> bool | None:
    """True / False to set Nanite on / off, or None to leave the surface as imported."""
    if layer == "paint" or archetype_id == PAINT_ARCHETYPE:
        return False
    if layer == "ground" or blocking:
        return True
    if archetype_id in FOLIAGE_ARCHETYPES and os.environ.get("KERBSIDE_NANITE_FOLIAGE", "1") != "0":
        return True
    return None


def preserve_area(archetype_ids: list[str]) -> bool:
    """Leaf cards keep their area as Nanite simplifies them, so a crown stays full far away."""
    return any(a in {"vegetation.foliage", "vegetation.shrub"} for a in archetype_ids)


# ---- in the editor ------------------------------------------------------------------------


def _tools():
    return unreal.AssetToolsHelpers.get_asset_tools()


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def _set(obj, name: str, value) -> None:
    try:
        obj.set_editor_property(name, value)
    except Exception as error:     # noqa: BLE001 -- say which property this engine lacks
        raise RuntimeError(f"{type(obj).__name__}.{name} could not be set ({error}); "
                           "import with KERBSIDE_GROUND_RVT=0 and report the engine version") from error


def ensure_texture(name: str, material_type, tile_count: int):
    path = f"{FOLDER}/{name}"
    texture = _load(path)
    if texture is None:
        factory_class = getattr(unreal, "RuntimeVirtualTextureFactory", None)
        texture = _tools().create_asset(name, FOLDER, unreal.RuntimeVirtualTexture,
                                        factory_class() if factory_class else None)
        if texture is None:
            raise RuntimeError(f"Could not create {path}")
    _set(texture, "material_type", material_type)
    _set(texture, "tile_size", 2)                 # 2^(2+6) = 256 px
    _set(texture, "tile_border_size", 2)
    _set(texture, "tile_count", tile_count)
    unreal.EditorAssetLibrary.save_loaded_asset(texture)
    return texture


def ensure_textures(side_cm: float) -> dict:
    kinds = unreal.RuntimeVirtualTextureMaterialType
    return {"colour": ensure_texture(RVT_COLOUR, kinds.BASE_COLOR_NORMAL_ROUGHNESS, tile_count_log2(side_cm, COLOUR_TEXEL_CM)),
            "height": ensure_texture(RVT_HEIGHT, kinds.WORLD_HEIGHT, tile_count_log2(side_cm, HEIGHT_TEXEL_CM))}


def _graph(name: str, textures: dict, paint: bool):
    """M_KerbsideGround / M_KerbsidePaint: colour from the vertex (the exporter bakes it, RGBA)."""
    path = f"{FOLDER}/{name}"
    found = _load(path)
    if found:
        return found
    mel = unreal.MaterialEditingLibrary
    mat = _tools().create_asset(name, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    _set(mat, "two_sided", True)
    _set(mat, "used_with_nanite", True)
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    colour = X(unreal.MaterialExpressionVertexColor, -1200, -200)
    rough = X(unreal.MaterialExpressionScalarParameter, -1200, 0)
    _set(rough, "parameter_name", "Roughness")
    _set(rough, "default_value", PAINT_ROUGHNESS if paint else GROUND_ROUGHNESS)
    up = X(unreal.MaterialExpressionConstant3Vector, -1200, 120)
    _set(up, "constant", unreal.LinearColor(0, 0, 1, 0))
    where = X(unreal.MaterialExpressionWorldPosition, -1200, 240)
    z = X(unreal.MaterialExpressionComponentMask, -1000, 240)
    for channel, on in (("r", False), ("g", False), ("b", True), ("a", False)):
        _set(z, channel, on)
    mel.connect_material_expressions(where, "", z, "")
    # Into the RVTs: colour, roughness, height, and (paint) its opacity; ground's alpha is 1
    # where it writes and 0 where it is stacked.
    out = X(unreal.MaterialExpressionRuntimeVirtualTextureOutput, -400, 400)
    mel.connect_material_expressions(colour, "", out, "BaseColor")
    mel.connect_material_expressions(rough, "", out, "Roughness")
    mel.connect_material_expressions(up, "", out, "Normal")
    mel.connect_material_expressions(z, "", out, "WorldHeight")
    mel.connect_material_expressions(colour, "A", out, "Opacity")
    if paint:
        # Seen only where no RVT volume draws the paint (Exclusive): as the mesh it was.
        mel.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    else:
        kinds = unreal.RuntimeVirtualTextureMaterialType
        sample = X(unreal.MaterialExpressionRuntimeVirtualTextureSample, -900, -500)
        _set(sample, "virtual_texture", textures["colour"])
        _set(sample, "material_type", kinds.BASE_COLOR_NORMAL_ROUGHNESS)
        height = X(unreal.MaterialExpressionRuntimeVirtualTextureSample, -900, -260)
        _set(height, "virtual_texture", textures["height"])
        _set(height, "material_type", kinds.WORLD_HEIGHT)
        normal = X(unreal.MaterialExpressionVertexNormalWS, -1200, 360)
        nz = X(unreal.MaterialExpressionComponentMask, -1000, 360)
        for channel, on in (("r", False), ("g", False), ("b", True), ("a", False)):
            _set(nz, channel, on)
        mel.connect_material_expressions(normal, "", nz, "")
        custom = X(unreal.MaterialExpressionCustom, -600, -300)
        _set(custom, "code", GROUND_HLSL)
        _set(custom, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT4)
        _set(custom, "description", "Kerbside ground: own colour or the ground RVT")
        names = ["Own", "Rvt", "OwnRough", "RvtRough", "Z", "RvtHeight", "Nz", "Writes"]
        inputs = []
        for n in names:
            ci = unreal.CustomInput()
            ci.set_editor_property("input_name", n)
            inputs.append(ci)
        _set(custom, "inputs", inputs)
        for source, pin, name_ in ((colour, "", "Own"), (sample, "BaseColor", "Rvt"), (rough, "", "OwnRough"),
                                   (sample, "Roughness", "RvtRough"), (z, "", "Z"), (height, "WorldHeight", "RvtHeight"),
                                   (nz, "", "Nz"), (colour, "A", "Writes")):
            mel.connect_material_expressions(source, pin, custom, name_)
        rgb = X(unreal.MaterialExpressionComponentMask, -350, -320)
        for channel, on in (("r", True), ("g", True), ("b", True), ("a", False)):
            _set(rgb, channel, on)
        alpha = X(unreal.MaterialExpressionComponentMask, -350, -200)
        for channel, on in (("r", False), ("g", False), ("b", False), ("a", True)):
            _set(alpha, channel, on)
        mel.connect_material_expressions(custom, "", rgb, "")
        mel.connect_material_expressions(custom, "", alpha, "")
        # Without virtual texturing (a scalability level, a platform): the ground's own colour.
        switch_c = X(unreal.MaterialExpressionVirtualTextureFeatureSwitch, -150, -320)
        mel.connect_material_expressions(rgb, "", switch_c, "Yes")
        mel.connect_material_expressions(colour, "", switch_c, "No")
        switch_r = X(unreal.MaterialExpressionVirtualTextureFeatureSwitch, -150, -160)
        mel.connect_material_expressions(alpha, "", switch_r, "Yes")
        mel.connect_material_expressions(rough, "", switch_r, "No")
        mel.connect_material_property(switch_c, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(switch_r, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    return mat


def place_volumes(actors, textures: dict, corner, size) -> list:
    """One RVT volume per texture over the whole city, always loaded (not World Partition
    streamed): the RVT is one texture, and an unloaded volume would blank it everywhere."""
    placed = []
    for key, texture in textures.items():
        volume = actors.spawn_actor_from_class(unreal.RuntimeVirtualTextureVolume, unreal.Vector(*corner))
        if volume is None:
            raise RuntimeError("Could not place a runtime virtual texture volume")
        volume.set_actor_label(f"Kerbside — ground RVT volume ({key})")
        volume.set_folder_path("Kerbside/Ground")
        volume.set_actor_scale3d(unreal.Vector(*size))
        component = volume.get_component_by_class(unreal.RuntimeVirtualTextureComponent)
        _set(component, "virtual_texture", texture)
        try:
            volume.set_editor_property("is_spatially_loaded", False)
        except Exception:  # noqa: BLE001 -- not a World Partition map: always loaded anyway
            pass
        placed.append(volume)
    return placed


class Ground:
    """What setup_world.py needs per mesh, made once per import."""

    def __init__(self, manifest: dict, actors, archetype, blocks):
        self.layers = layers(manifest) if enabled() else None
        self.counts = {"ground_meshes": 0, "ground_non_writer_meshes": 0, "paint_meshes": 0, "paint_geometry_meshes": 0,
                       "nanite_on": 0, "nanite_off": 0, "nanite_as_imported": 0}
        if not self.layers:
            return
        validate(self.layers, archetype, blocks)
        corner, size = volume_box(manifest, self.layers)
        self.textures = ensure_textures(size[0])
        self.ground = _graph(GROUND_MASTER, self.textures, paint=False)
        self.paint = _graph(PAINT_MASTER, self.textures, paint=True)
        self.volumes = place_volumes(actors, self.textures, corner, size)
        self.box = {"corner_cm": corner, "size_cm": size,
                    "colour_texel_cm": round(size[0] / (TILE_PX << tile_count_log2(size[0], COLOUR_TEXEL_CM)), 3),
                    "height_texel_cm": round(size[0] / (TILE_PX << tile_count_log2(size[0], HEIGHT_TEXEL_CM)), 3)}

    def nanite(self, mesh, surfaces: list[str], blocking: bool, archetype_ids: list[str]) -> None:
        """Before ConfigureWorldMesh: Nanite on, off or as imported, by what the surface is."""
        decisions = {nanite_policy(s, role(s, self.layers)[0], blocking, a) for s, a in zip(surfaces, archetype_ids, strict=True)}
        decision = False if False in decisions else True if True in decisions else None
        if decision is None:
            self.counts["nanite_as_imported"] += 1
            return
        if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, decision, NANITE_POSITION_PRECISION,
                                                                    preserve_area(archetype_ids)):
            raise RuntimeError(f"Nanite setup failed for {mesh.get_name()}")
        self.counts["nanite_on" if decision else "nanite_off"] += 1

    def dress(self, component, surfaces: list[str], tile: dict) -> str | None:
        """Ground or paint material and RVT settings on one city mesh; returns its layer.

        Ground the exporter found mostly covered in this tile (a tunnel: ``rvt_non_writers``)
        takes the ground material but writes nothing into the RVT, so its colour and height
        never land under the street above it.
        """
        if not self.layers:
            return None
        found = {role(s, self.layers) for s in surfaces}
        if len(found) != 1:
            raise RuntimeError(f"Mixed ground layers in one mesh: {surfaces}")
        layer, priority = found.pop()
        if any(s.endswith(GEOMETRY_SUFFIX) for s in surfaces):
            self.counts["paint_geometry_meshes"] += 1
        if layer is None:
            return None
        writes = not (layer == "ground" and set(surfaces) & set(tile.get("rvt_non_writers") or []))
        textures = [self.textures["colour"], self.textures["height"]]
        if writes and not unreal.KerbsideWorldLibrary.configure_ground_layer(component, textures, layer == "ground", priority):
            raise RuntimeError(f"RVT setup failed for {component.get_name()}")
        if not writes:
            self.counts["ground_non_writer_meshes"] += 1
        for i in range(len(surfaces)):
            component.set_material(i, self.ground if layer == "ground" else self.paint)
        if layer == "paint":
            component.set_cast_shadow(False)
        self.counts[f"{layer}_meshes"] += 1
        return layer

    def report(self) -> dict:
        if not self.layers:
            return {"enabled": False, "reason": "KERBSIDE_GROUND_RVT=0" if not enabled() else "export has no ground_layers"}
        return {"enabled": True, "contract": CONTRACT, "volume": self.box, **self.counts,
                "stacked_ground_triangles": self.layers.get("stacked_ground_triangles", 0),
                "paint_rvt_triangles": self.layers.get("paint_rvt_triangles", 0),
                "paint_geometry_triangles": self.layers.get("paint_geometry_triangles", 0)}
