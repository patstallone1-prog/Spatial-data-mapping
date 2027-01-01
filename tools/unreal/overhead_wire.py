"""The wires over the street, drawn at least a pixel wide and as faint as they are thin (docs/209).

A wire is a tube of 2.6 cm: from 10 m on, at half resolution, less than one pixel. Whatever is solid is in a pixel or not, so
in one frame such a wire is a row of dots, and which dots changes with every frame. Here each corner of the tube is moved out
from the wire's middle as far as its pixels need, and each pixel is given the share of it that the wire of 2.2 cm really covers,
worked out exactly: a line of one brightness, at any distance and resolution, that gets fainter with distance and not fatter.
The engine has nothing ready for it: Nanite draws nothing see-through, and TSR's own look for thin things only holds on to a
line that was hit in some frame.

Two things a model needs for it, and gets from ``dress``: Nanite off, and in its first uv which way each corner lies from its
wire's middle (KerbsideMeshCuts.cpp WireSpokes; the export has only the tube). The way in the map: the looks the wires wear
get the material below as their parent, so the map and its actors are not touched.

    KERBSIDE_REFRESH=overhead  KERBSIDE_KEEP=<folder>  refresh_looks.py     in the editor: all of it for a project, and the check
    python3 overhead_wire.py --back <folder> --content <project>/Content    the way back, with the editor shut
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
from pathlib import Path

try:
    import unreal
except ImportError:  # (tests import the plain parts)
    unreal = None

#: The wires' surfaces, by the page's names and the models'. (The chain link's own are surfaces_setup.WIRE_SURFACE.) The page gives the
#: same name to the black steel frames where two streets' wires cross (module 21, part "crossing_frame": bars of 7 by 9 cm): those are
#: solid things and stay as they are. Only the shape tells them apart (``is_wire``).
OVERHEAD = re.compile(r"^furniture[:_](overhead|trolley)_wire")
MATERIAL = "M_KerbsideOverhead"
#: cm: from a tube's middle to its corners as exported (export_tiles.mjs WIRE_M / 2); half a wire's width as drawn (the mean of the
#: three-sided tube's); the furthest a corner is ever moved out, which is what the bounds allow for.
HELD, HALF, WIDEST = 1.3, 1.08, 75.0
#: The least share of a pixel that says where the wire is and how it moves (velocity and depth). Below it the pixel moves as what is behind it.
CLIP = 0.08
#: How far a pixel's corner is from its middle, and a little.
REACH = 0.75

#: A corner: ``P`` where it is, from the eye (cm), ``UV`` its way from the wire's middle, folded (an octahedron laid flat). Twice as far
#: out as is needed, for a side of a three-sided tube lies half as far from the middle as its corners do.
#: The pixel's size goes by the distance and not by the depth: turning the head then changes nothing in it, and the frame before is worked out as this one.
CORNER_HLSL = f"""
float2 F = UV * 2.0 - 1.0;
float3 D = float3(F.x, F.y, 1.0 - abs(F.x) - abs(F.y));
if (D.z < 0.0)
{{
    D.x = (1.0 - abs(F.y)) * (F.x < 0.0 ? -1.0 : 1.0);
    D.y = (1.0 - abs(F.x)) * (F.y < 0.0 ? -1.0 : 1.0);
}}
float3 Away = normalize(TransformLocalVectorToWorld(Parameters, normalize(D)));
Mid = P - {HELD} * Away;
float Pixel = length(Mid) * 2.0 * ResolvedView.ViewSizeAndInvSize.z / ResolvedView.ViewToClip[0][0];
return Away * (min(2.0 * ({HALF} + {REACH} * Pixel), {WIDEST}) - {HELD});
"""
#: A pixel: ``Mid`` the point of the wire's middle beside it, ``P`` where the pixel is. The middle is a straight line on the screen; how
#: much of the pixel's square lies within half a wire of it is the wire's share: the square seen across the line is a
#: slope, a level and a slope (Rise is its integral from the left), so the shares along the line add up to the wire's width in every row.
SHARE_HLSL = f"""
float3 Ax = ddx(Mid), Ay = ddy(Mid);
float3 Way = dot(Ax, Ax) > dot(Ay, Ay) ? Ax : Ay;
Way = Way / max(length(Way), 1e-6);
float Far = length(Mid);
float3 Beside = cross(Mid, Way);
Beside = Beside / max(length(Beside), 1e-4 * Far);
float4 C0 = mul(float4(P, 1.0), ResolvedView.TranslatedWorldToClip);
float4 C1 = mul(float4(Mid, 1.0), ResolvedView.TranslatedWorldToClip);
float4 C2 = mul(float4(Mid + Way * Far * 0.02, 1.0), ResolvedView.TranslatedWorldToClip);
float4 C3 = mul(float4(Mid + Beside * {HALF}, 1.0), ResolvedView.TranslatedWorldToClip);
float2 Half = 0.5 * ResolvedView.ViewSizeAndInvSize.xy;
float2 At = C1.xy / C1.w;
float2 Line = (C2.xy / C2.w - At) * Half;
float2 Across = float2(Line.y, -Line.x) / max(length(Line), 1e-5);
float Off = dot((C0.xy / C0.w - At) * Half, Across);
float Wire = abs(dot((C3.xy / C3.w - At) * Half, Across));
float A = max(max(abs(Across.x), abs(Across.y)), 0.05), B = max(min(abs(Across.x), abs(Across.y)), 0.05);
float4 Ends = float4(0.5 * (A + B), 0.5 * (A - B), -0.5 * (A - B), -0.5 * (A + B));
float4 Hi = max(Off + Wire + Ends, 0.0), Lo = max(Off - Wire + Ends, 0.0);
float4 Rise = 0.5 * (Hi * Hi - Lo * Lo);
float Share = (Rise.x - Rise.y - Rise.z + Rise.w) / (A * B);
float Pixel = Far * 2.0 * ResolvedView.ViewSizeAndInvSize.z / ResolvedView.ViewToClip[0][0];
float Last = ({WIDEST} * 0.5 - {HALF}) / {REACH};
return saturate(Share * Weight) * saturate((Last - Pixel) / (0.3 * Last));
"""
#: Which text the material was made from, kept on it: an older one is made again in place.
TAG, MADE = "KerbsideOverhead", hashlib.sha256((CORNER_HLSL + SHARE_HLSL + f"translucent {CLIP}").encode()).hexdigest()[:12]


# ---- the way back (outside the editor) ----------------------------------------------------


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def keep(files: list[Path], content: Path, folder: Path) -> int:
    """Each file as it is now copied to ``folder``, by its place in the project; one kept before is left, for it is the older."""
    listed = folder / "kept.json"
    known = json.loads(listed.read_text()) if listed.exists() else {}
    new = 0
    for path in files:
        place = str(path.relative_to(content))
        if place in known:
            continue
        to = folder / place
        to.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, to)
        if (known_sha := sha(to)) != sha(path):
            raise RuntimeError(f"{place} was not copied whole")
        known[place] = known_sha
        new += 1
    folder.mkdir(parents=True, exist_ok=True)
    listed.write_text(json.dumps(known, indent=1))
    return new


def back(folder: Path, content: Path) -> int:
    """Every kept file put where it was; all are looked at before the first is written."""
    known = json.loads((folder / "kept.json").read_text())
    for place, was in known.items():
        if not (folder / place).exists() or sha(folder / place) != was:
            raise RuntimeError(f"{place} is not what was kept: nothing was put back")
        if not (content / place).parent.exists():
            raise RuntimeError(f"{content} has no {Path(place).parent}: nothing was put back")
    for place, was in known.items():
        shutil.copy2(folder / place, content / place)
        if sha(content / place) != was:
            raise RuntimeError(f"{place} was not put back whole")
    return len(known)


# ---- in the editor ------------------------------------------------------------------------


def master():
    """The wires' own material: see-through by their share of the pixel, no shadow, one-sided (the near half of the tube, once)."""
    import skins
    from surfaces_setup import FOLDER, _load, _set, _tools
    path = f"{FOLDER}/{MATERIAL}"
    found = _load(path)
    if found and unreal.EditorAssetLibrary.get_metadata_tag(found, TAG) == MADE:
        return found
    mel, P = unreal.MaterialEditingLibrary, unreal.MaterialProperty
    if found:
        mel.delete_all_material_expressions(found)
    mat = found or _tools().create_asset(MATERIAL, FOLDER, unreal.Material, unreal.MaterialFactoryNew())
    for name, value in (("two_sided", False), ("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT), ("opacity_mask_clip_value", CLIP), ("output_translucent_velocity", True),
                        ("translucency_lighting_mode", unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_NON_DIRECTIONAL)):
        _set(mat, name, value)

    def node(cls, x, y, **settings):
        made = mel.create_material_expression(mat, cls, x, y)
        for key, value in settings.items():
            _set(made, key, value)
        return made

    def join(source, out, to, pin):
        if not mel.connect_material_expressions(source, out, to, pin):
            raise RuntimeError(f"{MATERIAL}: {pin or out} did not connect")

    def give(source, out, prop):
        if not mel.connect_material_property(source, out, prop):
            raise RuntimeError(f"{MATERIAL}: {prop} did not connect")
    colour = node(unreal.MaterialExpressionMultiply, -600, -100)
    join(node(unreal.MaterialExpressionVertexColor, -900, -200), "", colour, "A")
    join(node(unreal.MaterialExpressionVectorParameter, -900, 0, parameter_name="Tint", default_value=unreal.LinearColor(0.0252, 0.0296, 0.0284, 1)), "", colour, "B")
    give(colour, "", P.MP_BASE_COLOR)
    for name, value, y, prop in (("Roughness", 0.55, 200, P.MP_ROUGHNESS), ("Metallic", 0.4, 300, P.MP_METALLIC)):
        give(node(unreal.MaterialExpressionScalarParameter, -600, y, parameter_name=name, default_value=value), "", prop)
    where = unreal.WorldPositionIncludedOffsets
    corner = skins.custom(mat, CORNER_HLSL, ["UV", "P"], returns="3", outputs={"Mid": "3"}, at=(-900, 500), description="Kerbside wire, a corner")
    join(node(unreal.MaterialExpressionTextureCoordinate, -1200, 450), "", corner, "UV")
    join(node(unreal.MaterialExpressionWorldPosition, -1200, 550, world_position_shader_offset=where.WPT_CAMERA_RELATIVE_NO_OFFSETS), "", corner, "P")
    give(corner, "", P.MP_WORLD_POSITION_OFFSET)
    middle = node(unreal.MaterialExpressionVertexInterpolator, -600, 600)
    join(corner, "Mid", middle, "")
    share = skins.custom(mat, SHARE_HLSL, ["Mid", "P", "Weight"], returns="1", at=(-300, 600), description="Kerbside wire, its share of a pixel")
    join(middle, "", share, "Mid")
    join(node(unreal.MaterialExpressionWorldPosition, -600, 700, world_position_shader_offset=where.WPT_CAMERA_RELATIVE), "", share, "P")
    join(node(unreal.MaterialExpressionScalarParameter, -600, 800, parameter_name="Weight", default_value=1.0), "", share, "Weight")
    give(share, "", P.MP_OPACITY)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.set_metadata_tag(mat, TAG, MADE)
    if not unreal.EditorAssetLibrary.save_loaded_asset(mat, only_if_is_dirty=False):
        raise RuntimeError(f"{MATERIAL} was not saved")
    return mat


def is_wire(mesh) -> bool:
    """Every triangle of it a side of a three-sided tube, HELD from its middle to a corner. Only looks."""
    return unreal.KerbsideMeshCuts.wire_spokes(mesh, HELD, WIDEST, False)[0] > 0


def dress(mesh) -> int:
    """One wire model made ready for the material (not saved): how many triangles. An import calls it, and the refresh."""
    if not unreal.KerbsideWorldLibrary.configure_surface_nanite(mesh, False, 0, False, False):
        raise RuntimeError(f"{mesh.get_name()} was not taken off Nanite")
    known, off = unreal.KerbsideMeshCuts.wire_spokes(mesh, HELD, WIDEST, True)
    if known <= 0:
        raise RuntimeError(f"{mesh.get_name()} is not a wire of three sides, {2 * HELD} cm across")
    return known


def _file(package: str) -> Path:
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    return content / f"{package.removeprefix('/Game/')}.uasset"


def _wires() -> list:
    found = unreal.AssetRegistryHelpers.get_asset_registry().get_assets_by_path("/Game/KerbsideRuntime/Tiles", recursive=True)
    return [a for a in found if "/StaticMeshes/" in str(a.package_name) and OVERHEAD.match(str(a.asset_name))]


def only_wires(look: str) -> list[str]:
    """Who else wears this look, for it is about to be a wire's alone: a model by its name, an actor by the tag in its file."""
    users = unreal.AssetRegistryHelpers.get_asset_registry().get_referencers(look, unreal.AssetRegistryDependencyOptions()) or []
    other = []
    for package in map(str, users):
        if "/__ExternalActors__/" in package:
            path = _file(package)
            if path.exists() and b"kerbside.archetype:furniture.overhead_wire" not in path.read_bytes():
                other.append(package)
        elif not OVERHEAD.match(package.rsplit("/", 1)[1]):
            other.append(package)
    return other


#: A crossing frame's own colour (0x141617), as its look's Tint: what is neither this nor a wire is not known, and nothing is written.
FRAME = (0.0070, 0.0080, 0.0086)


def sorted_out(rows: list[tuple[str, bool, str, tuple]]) -> tuple[list[str], list[str]]:
    """(the looks that are to be the wires', what stands against writing at all). ``rows``: (model, is it a wire, a look it wears, that look's
    colour), every one of them, before the first is written: all or nothing."""
    looks, against = sorted({look for _, wire, look, _ in rows if wire}), []
    for model, wire, look, tint in rows:
        if not wire and look in looks:
            against.append(f"{model} is no wire and wears a wire's look, {look}")
        elif not wire and max(abs(a - b) for a, b in zip(tint, FRAME, strict=True)) > 0.002:
            against.append(f"{model} is neither a wire nor a crossing frame (its colour is {tint})")
    return looks, against


def refresh() -> dict:
    """All of it for a project that has its wires, then the check. Run again, it does only what is not done."""
    folder = os.environ.get("KERBSIDE_KEEP")
    if not folder:
        raise RuntimeError("KERBSIDE_KEEP: the folder where each file goes as it was, which is the way back")
    import surfaces_setup as surfaces
    mel, lib = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary
    models, worn_by, rows = _wires(), {}, []
    if not models:
        raise RuntimeError("no wires were found")
    shape = {str(a.package_name): is_wire(a.get_asset()) for a in models}
    for a in models:
        for slot in a.get_asset().static_materials:
            worn = slot.material_interface
            if not isinstance(worn, unreal.MaterialInstanceConstant) or not worn.get_path_name().startswith(f"{surfaces.FOLDER}/Looks/"):
                raise RuntimeError(f"{a.package_name} wears {worn and worn.get_path_name()}, not a shared look")
            path, tint = worn.get_path_name().split(".")[0], surfaces._values(worn, "vector_parameter_values").get("Tint")
            worn_by[path] = worn
            rows.append((str(a.package_name), shape[str(a.package_name)], path, (tint.r, tint.g, tint.b) if tint else (1.0, 1.0, 1.0)))
    mine, against = sorted_out(rows)
    against += [f"{path} is worn by more than wires: {other[:5]}" for path in mine if (other := only_wires(path))]
    wires, frames = ([a for a in models if shape[str(a.package_name)] is wire] for wire in (True, False))
    unreal.log_warning(f"KERBSIDE WIRES {len(models)} models: {len(wires)} wires, {len(frames)} crossing frames; the wires' looks {mine}; against it {len(against)}")
    if against or not wires:
        raise RuntimeError(f"nothing was written: {against[:6]}")
    looks = {path: worn_by[path] for path in mine}
    content = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))
    kept = keep([_file(str(a.package_name)) for a in models] + [_file(p) for p in worn_by], content, Path(folder))
    made, done = master(), {"wires": len(wires), "frames": len(frames), "looks": len(looks), "kept": kept, "models": 0, "triangles": 0}
    for a in wires:
        mesh = a.get_asset()
        if not wrong(mesh, own=False):
            continue
        done["triangles"] += dress(mesh)
        if not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
            raise RuntimeError(f"{a.package_name} was not saved")
        done["models"] += 1
    for path, look in looks.items():
        if look.get_editor_property("parent") != made:
            mel.set_material_instance_parent(look, made)
            mel.update_material_instance(look)
            if not lib.save_loaded_asset(look, only_if_is_dirty=False):
                raise RuntimeError(f"{path} was not saved")
    faults = {str(a.package_name): said for a in wires if (said := wrong(a.get_asset()))}
    # (The frames, and what they wear: byte for byte as they were kept.)
    known = json.loads((Path(folder) / "kept.json").read_text())
    for package in [*(str(a.package_name) for a in frames), *(p for p in worn_by if p not in looks)]:
        if sha(_file(package)) != known[str(_file(package).relative_to(content))]:
            faults[package] = "it is no wire, and it was changed"
    if faults:
        raise RuntimeError(f"the check: {len(faults)} of {len(models)} models wrong: {[*faults.items()][:5]}")
    return {**done, "checked": len(models), "material": lib.get_metadata_tag(made, TAG)}


def wrong(mesh, own: bool = True) -> str | None:
    """What keeps a wire model from being drawn right, in words; None where all is as it should be. ``own``: its material too."""
    if mesh.get_editor_property("nanite_settings").get_editor_property("enabled"):
        return "Nanite is on"
    known, off = unreal.KerbsideMeshCuts.wire_spokes(mesh, HELD, WIDEST, False)
    if known <= 0 or off > 0.1:
        return f"its corners do not know their wire's middle ({known} triangles, {off:.2f} cm off)"
    if own and any(s.material_interface is None or s.material_interface.get_base_material().get_name() != MATERIAL for s in mesh.static_materials):
        return "it wears another material"
    return None


if __name__ == "__main__" and unreal is None:
    ask = argparse.ArgumentParser(description="The wires' models and looks as they were before KERBSIDE_REFRESH=overhead. Shut the editor first.")
    ask.add_argument("--back", type=Path, required=True)
    ask.add_argument("--content", type=Path, required=True)
    asked = ask.parse_args()
    print(f"{back(asked.back, asked.content)} files put back")
