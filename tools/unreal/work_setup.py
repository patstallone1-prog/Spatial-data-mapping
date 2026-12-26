"""The work button's things in Unreal (docs/177-work-button.md): the watering can, the coiled hose and the
rod (unreal/assets/work), the captured moves of tools/unreal/work_moves.py for each person, and the two
films a wash, a wet patch or fresh paint is shown with.

``KERBSIDE_WORK_CLIPS``: a GLB a person (crime_models.mjs work). The ways in are crime_setup.py's own.

    UnrealEditor-Cmd <project> -run=pythonscript -script=tools/unreal/work_setup.py
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import crime_setup  # noqa: E402

try:
    import unreal
except ImportError:  # (tests read the plain parts)
    unreal = None

ROOT = Path(__file__).resolve().parents[2]
FOLDER = "/Game/KerbsideRuntime/Work"
MODELS = ROOT / "unreal/assets/work"
CLIPS = Path(os.environ["KERBSIDE_WORK_CLIPS"]) if os.environ.get("KERBSIDE_WORK_CLIPS") else None
#: By the name the sidecar and UKerbsideWork ask for them by (crime_models.mjs WORK_PAGE, WORK_CMU).
MOVES = ("Sweep", "WashWindow", "PaintWall", "Hammer", "Cast", "HoldRod", "Reel", "LiftBox", "HoldBox", "CarryBox", "SetDown", "ReachUp", "PutOnShelf")
#: The engine's own small fountain, copied so that a packaged game has it: the water of a hose or a can.
WATER = ("/Niagara/DefaultAssets/Templates/Systems/FountainLightweight", f"{FOLDER}/NS_KerbsideWater")
TAG = "kerbside.film"
#: Where a point is on the film: its corner (O), and its sides (U, V: a direction over the length, 1/cm).
WHERE = "float3 d = P - O.xyz; return float2(dot(d, U.xyz), dot(d, V.xyz));"
#: How much of the film is there: the mask, nothing past its edges, broken up as dirt is (``Rough`` 0: even).
MUCH = ("float2 e = saturate(min(Q, 1.0 - Q) * 40.0); float edge = e.x * e.y; "
        "float broken = lerp(1.0, saturate(N * 1.4 + 0.25), Speckle); return saturate(M * broken * edge * Strength);")


def films() -> list[str]:
    """M_KerbsideWorkFilm, a decal for what is solid, and M_KerbsideWorkGlass, a sheet just off a pane."""
    import skins

    lib, mel, made = unreal.EditorAssetLibrary, unreal.MaterialEditingLibrary, []
    code = hashlib.sha256((WHERE + MUCH).encode()).hexdigest()[:16]
    for name, decal in (("M_KerbsideWorkFilm", True), ("M_KerbsideWorkGlass", False)):
        path = f"{FOLDER}/{name}"
        if lib.does_asset_exist(path):
            if lib.get_metadata_tag(lib.load_asset(path), TAG) == code:
                continue
            lib.delete_asset(path)
        mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
        if decal:
            mat.set_editor_property("material_domain", unreal.MaterialDomain.MD_DEFERRED_DECAL)
        else:
            mat.set_editor_property("two_sided", True)
            mat.set_editor_property("translucency_lighting_mode", unreal.TranslucencyLightingMode.TLM_SURFACE_PER_PIXEL_LIGHTING)
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)

        def node(kind, x, y, **values):
            n = mel.create_material_expression(mat, kind, x, y)
            for key, value in values.items():
                n.set_editor_property(key, value)
            return n

        where, much = skins.custom(mat, WHERE, ["P", "O", "U", "V"], returns="2", at=(-900, 0), description="Kerbside film: where"), \
            skins.custom(mat, MUCH, ["Q", "M", "N", "Speckle", "Strength"], returns="1", at=(-300, 0), description="Kerbside film: how much")
        world = node(unreal.MaterialExpressionWorldPosition, -1300, -80)
        mel.connect_material_expressions(world, "", where, "P")
        for k, key in enumerate("OUV"):
            mel.connect_material_expressions(node(unreal.MaterialExpressionVectorParameter, -1300, 40 + 160 * k, parameter_name=f"Film{key}"), "", where, key)
        mask = node(unreal.MaterialExpressionTextureSampleParameter2D, -620, 200, parameter_name="Mask", sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR,
                    texture=lib.load_asset("/Engine/EngineResources/WhiteSquareTexture"))
        mask.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
        noise = node(unreal.MaterialExpressionNoise, -620, 460, scale=0.045, levels=4, output_min=0.0, output_max=1.0)
        mel.connect_material_expressions(where, "", mask, "UVs")
        mel.connect_material_expressions(where, "", much, "Q")
        mel.connect_material_expressions(mask, "R", much, "M")
        mel.connect_material_expressions(noise, "", much, "N")
        for k, (key, value) in enumerate((("Speckle", 1.0), ("Strength", 0.7))):
            mel.connect_material_expressions(node(unreal.MaterialExpressionScalarParameter, -620, 640 + 100 * k, parameter_name=key, default_value=value), "", much, key)
        colour = node(unreal.MaterialExpressionVectorParameter, -300, -260, parameter_name="Colour", default_value=unreal.LinearColor(0.09, 0.075, 0.055, 1.0))
        rough = node(unreal.MaterialExpressionScalarParameter, -300, -100, parameter_name="Rough", default_value=0.85)
        mel.connect_material_property(colour, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
        mel.connect_material_property(much, "", unreal.MaterialProperty.MP_OPACITY)
        mel.recompile_material(mat)
        lib.set_metadata_tag(mat, TAG, code)
        lib.save_loaded_asset(mat, only_if_is_dirty=False)
        made.append(name)
    return made


def water() -> bool:
    lib = unreal.EditorAssetLibrary
    return lib.does_asset_exist(WATER[1]) or (lib.does_asset_exist(WATER[0]) and bool(lib.duplicate_asset(*WATER)) and lib.save_asset(WATER[1], only_if_is_dirty=False))


def install() -> dict:
    import play_setup

    crime_setup.FOLDER, crime_setup.MODELS, crime_setup.CLIPS, crime_setup.MOVES = FOLDER, MODELS, CLIPS, MOVES
    done = {"models": crime_setup.import_models(), "films": films(), "water": water(), "clips": crime_setup.import_clips()}
    play_setup.write_cook_list()
    unreal.log_warning(f"KERBSIDE WORK {json.dumps(done)}")
    return done


if __name__ == "__main__" and unreal is not None:
    install()
