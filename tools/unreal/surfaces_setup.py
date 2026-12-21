"""Every city surface that is not ground in the page's colours: its vertex colour times its picture.

The page colours most of the city per vertex -- a house's stucco, trim and paint, a fence's
boards, a sign's face -- and lays a picture over it (a canvas the page draws, a Poly Haven
photograph). The exporter keeps both (export_tiles.mjs: COLOR_0, the material's picture named
``kx_<hash>``). Interchange's glTF materials keep only the picture and the base colour factor:
the vertex colour, which carries most of the city's colour, was lost, and the houses came in
white. Here every such slot takes an instance of ``M_KerbsideSurface`` (or
``M_KerbsideSurfaceCut`` where the page cuts the picture's alpha):

    base colour = vertex colour x Picture x Tint;   roughness, metallic as the page set them

Ground and paint (ground_setup), windows and rooms (interiors_setup) and foliage
(foliage_setup) keep their own materials: only a slot still holding the tile's own Interchange
material is changed. One instance a look, shared by every tile.
"""

from __future__ import annotations

import hashlib

try:
    import unreal
except ImportError:  # (tests import the plain parts)
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Surfaces"
SOLID = "M_KerbsideSurface"
CUT = "M_KerbsideSurfaceCut"
#: A sign's face: cut out like the page's (alphaTest 0.5) and one-sided, as the page draws it, so
#: its back is the sign's back, not its words mirrored.
SIGN = "M_KerbsideSurfaceSign"
SIGN_SURFACES = ("furniture:sign", "furniture_sign", "storefront_sign", "furniture:road_legend", "furniture_road_legend",
                 "furniture:shelter_ad", "furniture_shelter_ad")
#: Surfaces with materials of their own elsewhere.
KEEP = ("foliage", "tree", "glass", "window", "room", "water", "grass")
TINT_NAMES = ("basecolorfactor", "basecolor", "diffusecolor", "color")
ROUGH_NAMES = ("roughnessfactor", "roughness")
METAL_NAMES = ("metallicfactor", "metallic")


def kept(surface: str) -> bool:
    """A surface another setup dresses."""
    s = surface.lower()
    return any(k in s for k in KEEP)


def own_tile_material(path: str) -> bool:
    """A material Interchange made for a tile (the only kind changed here)."""
    return "/Tiles/" in path and "/Materials/" in path


def pick(names: list[str], wanted: tuple[str, ...]) -> str | None:
    """The first of ``names`` matching ``wanted`` in order (case, spaces and _ ignored)."""
    flat = {n: n.lower().replace("_", "").replace(" ", "") for n in names}
    for want in wanted:
        for name, f in flat.items():
            if want in f:
                return name
    return None


def look_key(master: str, picture: str | None, tint, rough: float, metal: float) -> str:
    """The name of one look's instance: the same look in any tile shares it."""
    raw = f"{master}|{picture}|{','.join(f'{c:.3f}' for c in tint)}|{rough:.2f}|{metal:.2f}"
    return f"MI_{master[2:]}_{hashlib.sha1(raw.encode()).hexdigest()[:12]}"


def _tools():
    return unreal.AssetToolsHelpers.get_asset_tools()


def _load(path: str):
    return unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def _set(obj, name, value):
    obj.set_editor_property(name, value)


def is_sign(surface: str) -> bool:
    return surface.startswith(SIGN_SURFACES)


def _master(name: str, cut: bool, two_sided: bool = True):
    path = f"{FOLDER}/{name}"
    found = _load(path)
    if found:
        return found
    mel = unreal.MaterialEditingLibrary
    mat = _tools().create_asset(name, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    _set(mat, "two_sided", two_sided)
    _set(mat, "used_with_nanite", True)
    _set(mat, "used_with_static_lighting", True)
    if cut:
        _set(mat, "blend_mode", unreal.BlendMode.BLEND_MASKED)
        _set(mat, "opacity_mask_clip_value", 0.5)
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    vertex = X(unreal.MaterialExpressionVertexColor, -900, -200)
    picture = X(unreal.MaterialExpressionTextureSampleParameter2D, -900, 0)
    _set(picture, "parameter_name", "Picture")
    white = _load("/Engine/EngineResources/WhiteSquareTexture")
    if white:
        _set(picture, "texture", white)
    tint = X(unreal.MaterialExpressionVectorParameter, -900, 260)
    _set(tint, "parameter_name", "Tint")
    _set(tint, "default_value", unreal.LinearColor(1, 1, 1, 1))
    rough = X(unreal.MaterialExpressionScalarParameter, -600, 360)
    _set(rough, "parameter_name", "Roughness")
    _set(rough, "default_value", 0.8)
    metal = X(unreal.MaterialExpressionScalarParameter, -600, 460)
    _set(metal, "parameter_name", "Metallic")
    _set(metal, "default_value", 0.0)
    a = X(unreal.MaterialExpressionMultiply, -600, -100)
    mel.connect_material_expressions(vertex, "", a, "A")
    mel.connect_material_expressions(picture, "RGB", a, "B")
    b = X(unreal.MaterialExpressionMultiply, -400, 0)
    mel.connect_material_expressions(a, "", b, "A")
    mel.connect_material_expressions(tint, "", b, "B")
    mel.connect_material_property(b, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(metal, "", unreal.MaterialProperty.MP_METALLIC)
    if cut:
        alpha = X(unreal.MaterialExpressionMultiply, -600, 160)
        mel.connect_material_expressions(vertex, "A", alpha, "A")
        mel.connect_material_expressions(picture, "A", alpha, "B")
        mel.connect_material_property(alpha, "", unreal.MaterialProperty.MP_OPACITY_MASK)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    return mat


def _values(mi, prop: str) -> dict:
    try:
        rows = list(mi.get_editor_property(prop))
    except Exception:  # (not an instance with parameters)
        return {}
    return {str(r.get_editor_property("parameter_info").get_editor_property("name")): r.get_editor_property("parameter_value")
            for r in rows}


def _is_cut(material) -> bool:
    """Interchange's instance of a masked or blended glTF material (the exporter writes alphaTest).

    Interchange keeps an opaque parent and overrides the blend mode on the instance, so the
    instance's own blend mode is asked first (the parent alone said "opaque" for every sign)."""
    try:
        mode = material.get_blend_mode()
        if mode is not None:
            return mode != unreal.BlendMode.BLEND_OPAQUE
    except Exception:  # (an engine without it: the overrides, then the parents)
        pass
    try:
        over = material.get_editor_property("base_property_overrides")
        if over.get_editor_property("override_blend_mode"):
            return over.get_editor_property("blend_mode") != unreal.BlendMode.BLEND_OPAQUE
    except Exception:  # (not an instance)
        pass
    parent = material
    for _ in range(6):
        nxt = parent.get_editor_property("parent") if isinstance(parent, unreal.MaterialInstance) else None
        if nxt is None:
            break
        parent = nxt
    if isinstance(parent, unreal.Material):
        return parent.get_editor_property("blend_mode") != unreal.BlendMode.BLEND_OPAQUE
    name = parent.get_name().lower() if parent else ""
    return "mask" in name or "blend" in name or "transl" in name


class Surfaces:
    def __init__(self):
        self.solid = _master(SOLID, False)
        self.cut = _master(CUT, True)
        self.sign = _master(SIGN, True, two_sided=False)
        self.looks: dict = {}
        self.counts = {"slots": 0, "kept": 0, "cut": 0}

    def look(self, material, sign: bool = False):
        from ground_setup import picture_of
        picture = picture_of(material)
        vectors = _values(material, "vector_parameter_values")
        scalars = _values(material, "scalar_parameter_values")
        t = vectors.get(pick(list(vectors), TINT_NAMES)) if vectors else None
        tint = (t.r, t.g, t.b) if t is not None else (1.0, 1.0, 1.0)
        rk, mk = pick(list(scalars), ROUGH_NAMES), pick(list(scalars), METAL_NAMES)
        rough = float(scalars[rk]) if rk else 0.8
        metal = float(scalars[mk]) if mk else 0.0
        cut = sign or _is_cut(material)
        master = self.sign if sign else self.cut if cut else self.solid
        name = look_key(master.get_name(), picture.get_path_name() if picture else None, tint, rough, metal)
        if name in self.looks:
            return self.looks[name], cut
        mi = _load(f"{FOLDER}/Looks/{name}")
        if not mi:
            mel = unreal.MaterialEditingLibrary
            mi = _tools().create_asset(name, f"{FOLDER}/Looks", unreal.MaterialInstanceConstant,
                                       unreal.MaterialInstanceConstantFactoryNew())
            mel.set_material_instance_parent(mi, master)
            if picture:
                mel.set_material_instance_texture_parameter_value(mi, "Picture", picture)
            mel.set_material_instance_vector_parameter_value(mi, "Tint", unreal.LinearColor(*tint, 1.0))
            mel.set_material_instance_scalar_parameter_value(mi, "Roughness", rough)
            mel.set_material_instance_scalar_parameter_value(mi, "Metallic", metal)
            unreal.EditorAssetLibrary.save_loaded_asset(mi)
        self.looks[name] = mi
        return mi, cut

    def dress(self, component, surfaces: list[str]) -> int:
        """Each slot of one city mesh still holding its tile's own material; returns how many."""
        done = 0
        for i, surface in enumerate(surfaces):
            material = component.get_material(i)
            if material is None or kept(surface) or not own_tile_material(material.get_path_name()):
                self.counts["kept"] += 1
                continue
            mi, cut = self.look(material, sign=is_sign(surface))
            component.set_material(i, mi)
            self.counts["cut"] += int(cut)
            done += 1
        self.counts["slots"] += done
        return done

    def report(self) -> dict:
        return {**self.counts, "looks": len(self.looks)}
