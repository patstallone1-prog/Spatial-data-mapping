"""What a car wears when it is damaged: the twins of its own materials, ``<name>_Hurt`` (docs/220-cars.md).

Every material a vehicle has (live_city_setup.py) gets one more that is the same material with the crash in it: the body bent by
its vertices, paint scraped to primer and steel, glass crazed or gone, lamps broken, bullet holes. They read one small picture with
a line for each damaged car (KerbsideCarMarks.cpp); the line's number is custom primitive data 8. Nothing but a damaged car wears
them. All the looks are in car_damage.hlsl, which docs/city/car-damage.html draws too.
"""

from __future__ import annotations

import sys
from pathlib import Path

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

HERE = Path(__file__).resolve().parent
SUFFIX = "_Hurt"
SHADER = HERE / "car_damage.hlsl"
#: As KerbsideCarMarks.h has it: places across, lines high for a car, cars, and the custom primitive data its line's number is in.
WIDE, HIGH, ROWS, ROW_DATA = 288, 9, 24, 8
#: The furthest a place of a body goes (cm; car-dents.mjs DENTS.end_m, and its folds), which Nanite has to know.
FURTHEST_CM = 110.0
#: Raised when what is made here is another: the twins are then made anew.
MADE_TAG, MADE = "KerbsideHurtMade", "2"
SMOKE = "M_KerbsideCarSmoke"

#: The shader text stands in a struct, the only way a Custom node can have functions. A place is turned to the model's own frame
#: (m, y up) first: Unreal's is cm, z up.
DEFINES = f"""#define KD_TEX Texture2D KdT, SamplerState KdS
#define KD_ARG KdT, KdS
#define KD_LOAD(X, Y) KdT.Load(int3(int(X), int(Y), 0))
#define KD_SAMPLE(At) KdT.SampleLevel(KdS, (At) / float2({WIDE}.0, {HIGH * ROWS}.0), 0.0)
"""
PLACE = "float3 Q = P.xzy / 100.0;\n"
FACES = "float3 M = normalize(N.xzy);\n"
#: node: (what it gives back: floats, more outputs {name: floats}, inputs after P, T and Row, its code)
CODE = {
    "move": ("3", {}, (), PLACE + "return K.KdMove(T, TSampler, Q, Row).xzy * 100.0;"),
    "inner_move": ("3", {}, (), PLACE + "return K.KdInner(T, TSampler, Q, Row).xzy * 100.0;"),
    "face": ("3", {}, ("N", "Side"), PLACE + FACES + "return normalize(K.KdFace(T, TSampler, Q, M, Row).xzy) * (Side < 0.0 ? -1.0 : 1.0);"),
    "paint_face": ("3", {}, ("N", "Side"), PLACE + FACES + "return normalize((K.KdFace(T, TSampler, Q, M, Row) + K.KdHoles(T, TSampler, Q, M, Row)).xzy) * (Side < 0.0 ? -1.0 : 1.0);"),
    "glass_face": ("3", {}, ("N", "Side"), PLACE + FACES + "float2 Tip = K.KdGlass(T, TSampler, Q, M, Row).zw;\nreturn normalize((K.KdFace(T, TSampler, Q, M, Row) + float3(Tip.x, Tip.y, Tip.x)).xzy) * (Side < 0.0 ? -1.0 : 1.0);"),
    # (A door's inside is not scraped with its outside: seen from behind, the sheet is as it was.)
    "paint": ("3", {"Rough": "1", "Metal": "1", "Coat": "1", "CoatRough": "1"}, ("N", "Side", "Base", "R", "Mt", "Ct", "CtR"), PLACE + FACES + """float4 D = Side < 0.0 ? float4(0.0, 0.0, 0.0, 0.0) : K.KdPaint(T, TSampler, Q, M, Row);
Rough = lerp(lerp(R, 0.6, max(D.x, D.w * 0.6)), 0.42, D.y); Metal = lerp(Mt, 0.9, D.y * (1.0 - D.z)); Coat = Ct * (1.0 - max(max(D.x, D.y), D.z)); CoatRough = lerp(CtR, 0.35, D.w);
return lerp(lerp(Base, float3(0.36, 0.37, 0.38), D.x), float3(0.62, 0.62, 0.63), D.y) * (1.0 - D.z * 0.98);"""),
    "glass": ("3", {"Rough": "1"}, ("N", "Base", "R"), PLACE + FACES + """float4 G = K.KdGlass(T, TSampler, Q, M, Row);
Rough = lerp(lerp(R, 0.5, G.x), 1.0, G.y);
return lerp(lerp(Base, float3(0.55, 0.62, 0.60), G.x * 0.85), float3(0.006, 0.006, 0.006), G.y);"""),
    "lamp": ("3", {"Rough": "1", "Lit": "3"}, ("Base", "R", "Glow"), PLACE + """float L = K.KdLamp(T, TSampler, Q, Row);
Rough = lerp(R, 0.6, L); Lit = Glow * (1.0 - L);
return lerp(Base, 0.03 + 0.25 * step(0.75, K.KdNoise(Q * 60.0)), L);"""),
}

#: A puff of smoke: a square of the plane turned to you, going up, wider and thinner, its turn by custom primitive data 0 and how much
#: of it there is by 1. Offsets and looks are in the material, so nothing has to tick.
SMOKE_MOVE = """float Age = frac(Time * 0.34 + Turn), Wide = lerp(14.0, 95.0, sqrt(Age)) * (0.6 + 0.5 * Much);
float3 Up = float3(0.0, 0.0, 1.0), Right = normalize(cross(Up, Eye - Mid) + float3(0.0001, 0.0, 0.0)), Over = normalize(cross(Eye - Mid, Right));
float Sway = sin(Turn * 40.0 + Time * 0.7) * 22.0 * Age;
return Mid + Right * ((UV.x - 0.5) * Wide * 2.0 + Sway) + Over * ((0.5 - UV.y) * Wide * 2.0) + Up * (Age * 190.0) - W;"""
SMOKE_LOOK = """float Age = frac(Time * 0.34 + Turn); float2 D = UV - 0.5;
float2 Q = UV * 3.2 + float2(Turn * 17.0, Age * 1.3), I = floor(Q), F = frac(Q); F = F * F * (3.0 - 2.0 * F);
float4 H = frac(sin(float4(dot(I, float2(127.1, 311.7)), dot(I + float2(1, 0), float2(127.1, 311.7)), dot(I + float2(0, 1), float2(127.1, 311.7)), dot(I + float2(1, 1), float2(127.1, 311.7)))) * 43758.5);
float Cloud = lerp(lerp(H.x, H.y, F.x), lerp(H.z, H.w, F.x), F.y);
return saturate((1.0 - length(D) * 2.0) * 2.0 - Cloud * 0.7) * smoothstep(0.0, 0.08, Age) * pow(1.0 - Age, 0.7) * saturate(Much * 1.4) * 0.8;"""


def code_of(kind: str, shader: str | None = None) -> str:
    """The whole text of one Custom node."""
    return f"{DEFINES}struct FKerbsideHurt\n{{\n{shader if shader is not None else SHADER.read_text(encoding='utf-8')}\n}};\nFKerbsideHurt K;\n{CODE[kind][3]}"


def twin_name(path: str) -> str:
    """``/a/b/M_X.M_X`` or ``/a/b/M_X``: the path of its twin's package."""
    return path.split(".")[0] + SUFFIX


def _connect(source, pin_from: str, target, pin: str) -> None:
    if not unreal.MaterialEditingLibrary.connect_material_expressions(source, pin_from, target, pin):
        raise RuntimeError(f"car damage: {pin} did not connect")


def table(folder: str):
    """An empty table, for the twins to be made with (the game gives them its own)."""
    path = f"{folder}/T_KerbsideCarMarks"
    found = unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None
    if not found:
        found = unreal.EditorAssetLibrary.duplicate_asset("/Engine/EngineResources/Black", path)
        for key, value in (("srgb", False), ("compression_settings", unreal.TextureCompressionSettings.TC_HDR), ("virtual_texture_streaming", False), ("never_stream", True)):
            found.set_editor_property(key, value)
        unreal.EditorAssetLibrary.save_loaded_asset(found, only_if_is_dirty=False)
    return found


class Hurt:
    """The nodes of one twin: ``node(kind, {input: source or (source, pin)})``, and what bends it."""

    def __init__(self, material, folder: str):
        import skins
        self.material, self.skins, self.y = material, skins, 900
        make = lambda cls: self._make(cls)  # noqa: E731
        place = make(unreal.MaterialExpressionLocalPosition)
        place.set_editor_property("included_offsets", unreal.PositionIncludedOffsets.EXCLUDE_OFFSETS)
        place.set_editor_property("local_origin", unreal.LocalPositionOrigin.PRIMITIVE)
        marks = make(unreal.MaterialExpressionTextureObjectParameter)
        marks.set_editor_property("parameter_name", "Marks")
        marks.set_editor_property("texture", table(folder))
        marks.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
        row = make(unreal.MaterialExpressionScalarParameter)
        for key, value in (("parameter_name", "Row"), ("default_value", 0.0), ("use_custom_primitive_data", True), ("primitive_data_index", ROW_DATA)):
            row.set_editor_property(key, value)
        normal = self._turned(make(unreal.MaterialExpressionVertexNormalWS), unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, unreal.MaterialVectorCoordTransform.TRANSFORM_LOCAL)
        self.given = {"P": place, "T": marks, "Row": row, "N": normal, "Side": make(unreal.MaterialExpressionTwoSidedSign)}
        material.set_editor_property("tangent_space_normal", False)
        material.set_editor_property("max_world_position_offset_displacement", FURTHEST_CM)

    def _make(self, cls):
        self.y += 120
        return unreal.MaterialEditingLibrary.create_material_expression(self.material, cls, -1500, self.y)

    def _turned(self, source, out_of, into):
        node = self._make(unreal.MaterialExpressionTransform)
        node.set_editor_property("transform_source_type", out_of)
        node.set_editor_property("transform_type", into)
        _connect(source, "", node, "")
        return node

    def node(self, kind: str, more: dict | None = None):
        returns, outputs, inputs, _ = CODE[kind]
        names = ["P", "T", "Row", *inputs]
        made = self.skins.custom(self.material, code_of(kind), names, returns=returns, outputs=outputs, at=(-700, self.y), description=f"Kerbside car damage: {kind}")
        for name in names:
            source = (more or {}).get(name, self.given.get(name))
            source, pin = source if isinstance(source, tuple) else (source, "")
            _connect(source, pin, made, name)
        return made

    def world(self, node):
        return self._turned(node, unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_LOCAL, unreal.MaterialVectorCoordTransform.TRANSFORM_WORLD)

    def bent(self, face: str, move: str = "move") -> list[tuple]:
        """The pins that bend it: where its vertices go, and the way it faces then."""
        return [(self.world(self.node(face)), "", "Normal"), (self.world(self.node(move)), "", "WorldPositionOffset")]


def hurt_pins(material, folder: str, kind: str, pins: list[tuple]) -> list[tuple]:
    """The pins (source, its output, pin) of a twin of a material that has ``pins`` (source, pin). ``kind``: paint, part, inner (the seats and door cards) or glass."""
    of, has = Hurt(material, folder), {pin: source for source, pin in pins}
    if kind == "glass":
        node = of.node("glass", {"Base": has["BaseColor"], "R": has["Roughness"]})
        new = {"BaseColor": "", "Roughness": "Rough"}
    else:
        zero = of._make(unreal.MaterialExpressionConstant)
        node = of.node("paint", {"Base": has["BaseColor"], "R": has["Roughness"], "Mt": has["Metallic"], "Ct": has.get("ClearCoat", zero), "CtR": has.get("ClearCoatRoughness", zero)})
        new = {"BaseColor": "", "Roughness": "Rough", "Metallic": "Metal", **({"ClearCoat": "Coat", "ClearCoatRoughness": "CoatRough"} if "ClearCoat" in has else {})}
    out = [(node, pin_from, pin) for pin, pin_from in new.items()] + [(source, "", pin) for source, pin in pins if pin not in new]
    return out + of.bent({"glass": "glass_face", "paint": "paint_face"}.get(kind, "face"), "inner_move" if kind == "inner" else "move")


def _finish(material, usages=("nanite",)):
    import material_flags
    material_flags.mark(material, usages)
    unreal.MaterialEditingLibrary.recompile_material(material)
    unreal.EditorAssetLibrary.set_metadata_tag(material, MADE_TAG, MADE)
    unreal.EditorAssetLibrary.save_loaded_asset(material, only_if_is_dirty=False)
    return material


def _fresh(folder: str, name: str):
    """(the material to fill, True) or (the one there is, False)."""
    path, lib = f"{folder}/{name}", unreal.MaterialEditingLibrary
    found = unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None
    if found and unreal.EditorAssetLibrary.get_metadata_tag(found, MADE_TAG) == MADE:
        return found, False
    if found:
        lib.delete_all_material_expressions(found)
        return found, True
    return unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.Material, unreal.MaterialFactoryNew()), True


def picture_master(folder: str):
    """For a model that has its looks in a picture (the jeep, the bus)."""
    material, empty = _fresh(folder, "M_KerbsideLivePicture" + SUFFIX)
    if not empty:
        return material
    lib = unreal.MaterialEditingLibrary
    picture = lib.create_material_expression(material, unreal.MaterialExpressionTextureSampleParameter2D, -1100, 0)
    picture.set_editor_property("parameter_name", "Picture")
    pins = [(picture, "BaseColor")]
    for i, (key, value) in enumerate((("Roughness", 0.5), ("Metallic", 0.0), ("Specular", 0.5))):
        node = lib.create_material_expression(material, unreal.MaterialExpressionScalarParameter, -1100, 250 + 100 * i)
        node.set_editor_property("parameter_name", key)
        node.set_editor_property("default_value", value)
        pins.append((node, key))
    out = lib.create_material_expression(material, unreal.MaterialExpressionMakeMaterialAttributes, 200, 200)
    material.set_editor_property("use_material_attributes", True)
    material.set_editor_property("two_sided", True)
    for source, pin_from, pin in hurt_pins(material, folder, "part", pins):
        _connect(source, pin_from, out, pin)
    if not lib.connect_material_property(out, "", unreal.MaterialProperty.MP_MATERIAL_ATTRIBUTES):
        raise RuntimeError("car damage: the pictured twin's attributes did not connect")
    return _finish(material)


def picture_twin(of, folder: str):
    """The twin of an imported pictured material, beside it: its own base picture and figures in picture_master."""
    lib, path = unreal.MaterialEditingLibrary, twin_name(of.get_path_name())
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    names = [str(n) for n in lib.get_texture_parameter_names(of)]
    name = next((n for n in names if "basecolor" in n.lower().replace(" ", "")), None)
    picture = lib.get_material_instance_texture_parameter_value(of, name) if name and isinstance(of, unreal.MaterialInstanceConstant) else None
    if picture is None:
        raise RuntimeError(f"car damage: {of.get_path_name()} has no base picture among {names}")
    at, called = path.rsplit("/", 1)
    made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(called, at, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    lib.set_material_instance_parent(made, picture_master(folder))
    lib.set_material_instance_texture_parameter_value(made, "Picture", picture)
    for key in ("Roughness", "Metallic"):
        had = next((str(n) for n in lib.get_scalar_parameter_names(of) if str(n).lower().startswith(key.lower())), None)
        if had:
            lib.set_material_instance_scalar_parameter_value(made, key, lib.get_material_instance_scalar_parameter_value(of, had))
    unreal.EditorAssetLibrary.save_loaded_asset(made, only_if_is_dirty=False)
    return made


def ensure_smoke(folder: str):
    """The smoke from under a bonnet (KerbsideCarMarks.cpp Smoke)."""
    import skins
    material, empty = _fresh(folder, SMOKE)
    if not empty:
        return material
    lib = unreal.MaterialEditingLibrary
    X = lambda cls, y: lib.create_material_expression(material, cls, -900, y)  # noqa: E731
    for key, value in (("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT), ("shading_model", unreal.MaterialShadingModel.MSM_DEFAULT_LIT), ("two_sided", True),
                       ("translucency_lighting_mode", unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_NON_DIRECTIONAL)):
        material.set_editor_property(key, value)
    given = {"Time": X(unreal.MaterialExpressionTime, 0), "UV": X(unreal.MaterialExpressionTextureCoordinate, 100), "Eye": X(unreal.MaterialExpressionCameraPositionWS, 200), "Mid": X(unreal.MaterialExpressionObjectPositionWS, 300), "W": X(unreal.MaterialExpressionWorldPosition, 400)}
    given["W"].set_editor_property("world_position_shader_offset", unreal.WorldPositionIncludedOffsets.WPT_EXCLUDE_ALL_SHADER_OFFSETS)
    for i, name in enumerate(("Turn", "Much")):
        node = X(unreal.MaterialExpressionScalarParameter, 500 + 100 * i)
        for key, value in (("parameter_name", name), ("default_value", 0.0), ("use_custom_primitive_data", True), ("primitive_data_index", i)):
            node.set_editor_property(key, value)
        given[name] = node
    for code, names, returns, prop in ((SMOKE_MOVE, ("Time", "UV", "Eye", "Mid", "W", "Turn", "Much"), "3", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET), (SMOKE_LOOK, ("Time", "UV", "Turn", "Much"), "1", unreal.MaterialProperty.MP_OPACITY)):
        node = skins.custom(material, code, list(names), returns=returns, at=(-400, 100 if returns == "3" else 500), description="Kerbside car smoke")
        for name in names:
            _connect(given[name], "", node, name)
        lib.connect_material_property(node, "", prop)
    grey = X(unreal.MaterialExpressionConstant3Vector, 800)
    grey.set_editor_property("constant", unreal.LinearColor(0.30, 0.30, 0.31, 1.0))
    lib.connect_material_property(grey, "", unreal.MaterialProperty.MP_BASE_COLOR)
    return _finish(material, ())


def twins(meshes: list[str], folder: str) -> dict:
    """Every material the vehicles' ``meshes`` wear has its twin: {material: twin}. Wheels wear the others' and are never dressed."""
    import live_city_setup as live
    masters = {"paint": live.ensure_material(live.PAINT_MATERIAL, True, hurt="paint"), "part": live.ensure_material(live.VERTEX_MATERIAL, False, hurt="part"), "inner": live.ensure_material(live.VERTEX_MATERIAL, False, hurt="inner"),
               "glass": live.ensure_material(live.VERTEX_MATERIAL, False, hurt="glass"), "lamp": live.ensure_lamp(hurt=True)}
    for kind in live.PARTS:
        if kind != "lamp":
            live.ensure_part(kind, masters[{"glass": "glass", "interior": "inner"}.get(kind, "part")], suffix=SUFFIX)
    ensure_smoke(folder)
    # (Its twins there already stay and hang on it: it is made anew itself.)
    picture_master(folder)
    done = {}
    for path in meshes:
        mesh = unreal.EditorAssetLibrary.load_asset(path)
        for i in range(len(mesh.get_editor_property("static_materials"))):
            worn = mesh.get_material(i)
            if not worn or worn.get_path_name() in done:
                continue
            twin = twin_name(worn.get_path_name())
            if not unreal.EditorAssetLibrary.does_asset_exist(twin):
                twin = picture_twin(worn, folder).get_path_name()
            done[worn.get_path_name()] = twin
    return done


def main() -> None:
    """The twins alone, for models imported before."""
    # (Run as a script Unreal has this folder on no path of its own.)
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import live_city_setup as live
    meshes = [path for entry in live.import_plan(live.load_manifest()) if entry["model"] != "bike" for path in live.meshes_there(entry)]
    unreal.log_warning(f"Kerbside car damage: {len(twins(meshes, live.MATERIALS))} materials have their twin, making {MADE}")


if __name__ == "__main__" and unreal is not None:
    main()
