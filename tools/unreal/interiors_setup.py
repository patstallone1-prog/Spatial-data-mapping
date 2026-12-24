"""Rooms behind the windows: the rooms the page builds, behind clear glass.

The rooms come in the tiles. The exporter (export_tiles.mjs buildRooms) has the page build every
house's windowed shell and every building's rooms with its own builders -- the interior engine's
generated plans, the fitted plans, a house's plain rooms; a shop keeps its shell and the backdrop
behind its glass, as on the street -- so Unreal shows what the app shows through each window, and
what a person inside sees (the owner's rule: real rooms behind glass, never a painted one where a
room is built). This module only dresses the glass: every window surface clear (M_KerbsideGlass3).

M_KerbsideWindowRoom (a room drawn inside the glass by interior mapping) is kept for office
curtain walls, which have no built rooms (the page's curtain_room); the export has no surface of
its own for them yet (the page draws them as a shader on the building), so nothing is given it
until it does (OFFICE_GLASS). KERBSIDE_INTERIORS=0 leaves the glass as imported.
"""

from __future__ import annotations

import math
import os

import surfaces_setup

try:
    import unreal
except ImportError:          # the planning functions also run (and are tested) outside Unreal
    unreal = None

FOLDER = "/Game/KerbsideRuntime/Interiors"
#: Window glass surfaces (catalogue building.window, without frames and reveals).
GLASS = {"window", "hero:glass", "house_window", "glass:window", "canonical_window", "storefront"}
#: The clear glass: what is behind it seen plainly head on, the sky and the street across in it
#: as the view slants (a pane reflects a twentieth face on and nearly all edge on). It was a
#: fifth of a flat blue-white film, which the sun turned into a white card.
GLASS_MASTER = "M_KerbsideGlass3"
GLASS_HLSL = "float c = saturate(abs(dot(normalize(N), normalize(V)))); return lerp(0.92, 0.16, pow(c, 0.42));"
ROOM_CM = (360.0, 300.0)      # a room's width and depth, its height
WINDOW_HLSL = f"""
float3 n = normalize(float3(N.x, N.y, 0) + float3(1e-5, 0, 0));
float3 t = normalize(cross(float3(0, 0, 1), n));
float3 d = -V;
float3 ld = float3(dot(d, t), max(dot(d, -n), 1e-3), d.z);
float3 lp = float3(dot(P, t) / {ROOM_CM[0]}, 0, P.z / {ROOM_CM[1]});
float3 cell = floor(lp);
float3 f = float3(lp.x - cell.x, 0, lp.z - cell.z);
float3 s = step(0, ld);
float3 tt = (s - f) / (ld + (1 - abs(sign(ld))) * 1e-5);
float tmin = min(min(tt.x, tt.y), tt.z);
float3 hit = f + ld * tmin;
float seed = frac(sin(dot(cell + float3(0, dot(floor(P.xy / 1000), float2(3.1, 7.7)), 0), float3(12.9898, 78.233, 37.719))) * 43758.5453);
float3 wall = lerp(float3(0.78, 0.72, 0.62), float3(0.62, 0.68, 0.72), frac(seed * 7.13));
float3 c = wall;
if (tmin == tt.z) c = ld.z > 0 ? float3(0.86, 0.85, 0.82) : lerp(float3(0.42, 0.32, 0.22), float3(0.55, 0.5, 0.46), frac(seed * 3.7));
else if (tmin == tt.y) c = wall * 0.85;
c *= lerp(1.0, 0.55, saturate(hit.y));
float lit = step(0.45, frac(seed * 13.1)) * Night;
return float4(c, lit);
"""


def enabled() -> bool:
    return os.environ.get("KERBSIDE_INTERIORS", "1") != "0"


def window_room_face(p, v, n, room=ROOM_CM):
    """WINDOW_HLSL's ray in Python: which face of the room behind the glass a view ray meets
    ("side", "back", "floor" or "ceiling") and how deep (0 at the glass, 1 at the back wall)."""
    nn = (n[0], n[1], 0.0)
    ln = math.hypot(*nn) or 1.0
    nn = (nn[0] / ln, nn[1] / ln, 0.0)
    t = (-nn[1], nn[0], 0.0)                                   # cross(up, n)
    d = tuple(-c for c in v)
    ld = (d[0] * t[0] + d[1] * t[1], max(-(d[0] * nn[0] + d[1] * nn[1]), 1e-3), d[2])
    lp = ((p[0] * t[0] + p[1] * t[1]) / room[0], 0.0, p[2] / room[1])
    f = (lp[0] - math.floor(lp[0]), 0.0, lp[2] - math.floor(lp[2]))
    tt = [((1.0 if ld[i] >= 0 else 0.0) - f[i]) / (ld[i] if abs(ld[i]) > 1e-9 else 1e-5) for i in range(3)]
    tmin = min(tt)
    depth = f[1] + ld[1] * tmin
    face = "back" if tmin == tt[1] else ("ceiling" if ld[2] > 0 else "floor") if tmin == tt[2] else "side"
    return face, depth


#: Curtain-wall glass with no rooms behind it: given the painted room (none exported yet).
OFFICE_GLASS = {"curtain_wall", "office_glass"}


def glass_for(surface: str) -> str | None:
    """Which material a window surface gets: "room" (painted, offices only), "glass" or None."""
    base = surface.split("|")[0]
    if base in OFFICE_GLASS:
        return "room"
    return "glass" if base in GLASS else None


# ---- in the editor ------------------------------------------------------------------------


def _material(name: str, glass: bool, night_mpc):
    path = f"{FOLDER}/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    mel = unreal.MaterialEditingLibrary
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    X = lambda cls, x, y: mel.create_material_expression(mat, cls, x, y)  # noqa: E731
    spec = X(unreal.MaterialExpressionConstant, -300, 200)
    spec.set_editor_property("r", 0.9)
    rough = X(unreal.MaterialExpressionConstant, -300, 300)
    rough.set_editor_property("r", 0.04)
    mel.connect_material_property(spec, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    if glass:
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
        # (Forward-shaded glass; UE 5.8 dropped that mode, so the per-pixel surface lighting nearest it.)
        tlm = unreal.TranslucencyLightingMode
        mat.set_editor_property("translucency_lighting_mode", getattr(tlm, "TLM_SURFACE_FORWARD_SHADING", None) or tlm.TLM_SURFACE_PER_PIXEL_LIGHTING)
        tint = X(unreal.MaterialExpressionConstant3Vector, -300, 0)
        tint.set_editor_property("constant", unreal.LinearColor(0.012, 0.016, 0.017, 1))
        import skins
        opacity = skins.custom(mat, GLASS_HLSL, ["N", "V"], returns="1", at=(-300, 100), description="Kerbside glass")
        for cls, pin in ((unreal.MaterialExpressionVertexNormalWS, "N"), (unreal.MaterialExpressionCameraVectorWS, "V")):
            mel.connect_material_expressions(X(cls, -600, 100), "", opacity, pin)
        mel.connect_material_property(tint, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(opacity, "", unreal.MaterialProperty.MP_OPACITY)
        # By night, past where the rooms behind are drawn (setup_world ROOMS_DRAWN_CM), a lit one is
        # the lamplight in its window.
        from live_city_setup import _to_the_eye
        lamp = skins.custom(mat, surfaces_setup.LAMPLIT_HLSL + f"float Far = smoothstep(10500.0, 13000.0, Depth); return Night * Far > 0.001 ? {surfaces_setup.LAMPLIGHT} * (Night * Far * 0.34 * L.At(P)) : 0.0;",
                            ["Night", "P", "Depth"], returns="3", at=(-300, 500), description="Kerbside lit windows, far off")
        for source, pin in ((surfaces_setup.night_input(mat, -600, 500), "Night"), (X(unreal.MaterialExpressionWorldPosition, -600, 600), "P"),
                            (X(unreal.MaterialExpressionPixelDepth, -600, 700), "Depth")):
            mel.connect_material_expressions(source, "", lamp, pin)
        mel.connect_material_property(_to_the_eye(mat, lamp), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    else:
        mat.set_editor_property("used_with_nanite", True)
        custom = X(unreal.MaterialExpressionCustom, -700, 0)
        custom.set_editor_property("code", WINDOW_HLSL)
        custom.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT4)
        custom.set_editor_property("description", "Kerbside window room (interior mapping)")
        inputs = []
        for n in ("P", "V", "N", "Night"):
            ci = unreal.CustomInput()
            ci.set_editor_property("input_name", n)
            inputs.append(ci)
        custom.set_editor_property("inputs", inputs)
        for cls, pin in ((unreal.MaterialExpressionWorldPosition, "P"), (unreal.MaterialExpressionCameraVectorWS, "V"),
                         (unreal.MaterialExpressionVertexNormalWS, "N")):
            mel.connect_material_expressions(X(cls, -1000, 0), "", custom, pin)
        night = X(unreal.MaterialExpressionCollectionParameter, -1000, 200)
        night.set_editor_property("collection", night_mpc)
        night.set_editor_property("parameter_name", "Night")
        mel.connect_material_expressions(night, "", custom, "Night")
        rgb = X(unreal.MaterialExpressionComponentMask, -400, -100)
        lit = X(unreal.MaterialExpressionComponentMask, -400, 0)
        for mask, channels in ((rgb, (True, True, True, False)), (lit, (False, False, False, True))):
            for channel, on in zip("rgba", channels, strict=True):
                mask.set_editor_property(channel, on)
            mel.connect_material_expressions(custom, "", mask, "")
        # By day a room is dim behind glass; lit rooms glow warm after dark.
        dim = X(unreal.MaterialExpressionMultiply, -200, -150)
        mel.connect_material_expressions(rgb, "", dim, "A")
        dim.set_editor_property("const_b", 0.35)
        glow = X(unreal.MaterialExpressionMultiply, -200, -40)
        mel.connect_material_expressions(rgb, "", glow, "A")
        mel.connect_material_expressions(lit, "", glow, "B")
        warm = X(unreal.MaterialExpressionMultiply, -50, -40)
        mel.connect_material_expressions(glow, "", warm, "A")
        warm.set_editor_property("const_b", 3.0)
        mel.connect_material_property(dim, "", unreal.MaterialProperty.MP_BASE_COLOR)
        mel.connect_material_property(warm, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False)
    return mat


class Interiors:
    def __init__(self, manifest: dict, night_mpc):
        self.on = enabled()
        self.rooms = manifest.get("rooms") or {"skipped": "export made before rooms were exported"}
        self.counts = {"clear_glass_slots": 0, "window_room_slots": 0}
        if not self.on:
            return
        self.room = _material("M_KerbsideWindowRoom", False, night_mpc)
        self.glass = _material(GLASS_MASTER, True, night_mpc)

    def dress_windows(self, component, surfaces: list[str], tile: dict) -> int:
        if not self.on:
            return 0
        changed = 0
        for i, surface in enumerate(surfaces):
            kind = glass_for(surface)
            # (Only what the page drew see-through: a window's opaque parts keep their colours.)
            if kind == "glass" and not surfaces_setup.see_through(component.get_material(i), surface):
                continue
            if kind:
                component.set_material(i, self.room if kind == "room" else self.glass)
                self.counts["window_room_slots" if kind == "room" else "clear_glass_slots"] += 1
                changed += 1
        return changed

    def report(self) -> dict:
        return {"enabled": self.on, "rooms_exported": self.rooms, **self.counts}
