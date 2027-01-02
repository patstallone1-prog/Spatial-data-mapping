"""Pictures of the player's person in different choices, without the game: for the eye, after player_setup.py.

``KERBSIDE_PEOPLE``: a folder of player.json files; ``KERBSIDE_PICTURES``: where the pictures go (<name>_face, _side, _body).
A file may also name a move and a moment of it (``"clip": "Kneel", "moment": 1.5``) and close views instead of the three
(``"close": {"waist": [at what share of the height, from where round (degrees, 0: in front), how many cm high, and, if
not level, at what share of the height the eye is]}``).
Does by hand what KerbsidePerson.cpp does in the game; only to look at.
Run on the M5 on 1 January 2027 its pictures came out black, the test cube too, lit or not: use the game's own pictures (-KerbsideWhoShots) instead.

Run:  UnrealEditor-Cmd Kerbside.uproject -run=pythonscript -script=player_look.py -AllowCommandletRendering
"""

from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path

import unreal

sys.path.insert(0, str(Path(__file__).resolve().parent))
from player_setup import FOLDER, _load  # noqa: E402

LONG = ("LongSleeve", "Sweater", "Hoodie", "Jacket")


def linear(h: str) -> unreal.LinearColor:
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return unreal.LinearColor(*[c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v], 1)


def darker(c, by: float) -> unreal.LinearColor:
    """(The engine's own colors cannot be multiplied from Python.)"""
    return unreal.LinearColor(c.r * by, c.g * by, c.b * by, 1)


def depth(c) -> float:
    dark = lambda r, g, b: math.log(max(.004, .3 * r + .6 * g + .1 * b))  # noqa: E731
    light, deep = dark(.692, .331, .2015), dark(.155, .058, .028)
    return min(1.0, max(0.0, (light - dark(c.r, c.g, c.b)) / (light - deep)))


class Stage:
    def __init__(self):
        unreal.EditorLoadingAndSavingUtils.new_blank_map(False)
        self.actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        add = lambda cls, at, turn=(0, 0, 0): self.actors.spawn_actor_from_class(cls, unreal.Vector(*at), unreal.Rotator(*turn))  # noqa: E731
        # (Rotator: roll, pitch, yaw.) A window's light from one side, a softer one from the other, a rim behind.
        for at, lumen, size, warm in (((170, -190, 250), 26, 120, (1, .96, .9)), ((230, 180, 190), 9, 160, (.86, .93, 1)), ((-180, 110, 260), 22, 80, (1, 1, 1)), ((260, 0, 90), 4, 200, (1, 1, 1))):
            look = unreal.MathLibrary.find_look_at_rotation(unreal.Vector(*at), unreal.Vector(0, 0, 130))
            a = self.actors.spawn_actor_from_class(unreal.RectLight, unreal.Vector(*at), look)
            c = a.get_component_by_class(unreal.RectLightComponent)
            c.set_mobility(unreal.ComponentMobility.MOVABLE)
            c.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS)
            c.set_editor_property("intensity", lumen * 10.0)
            c.set_editor_property("source_width", size)
            c.set_editor_property("source_height", size)
            c.set_editor_property("attenuation_radius", 1200.0)
            c.set_light_color(unreal.LinearColor(*warm, 1))
        wall = add(unreal.StaticMeshActor, (-130, 0, 100))
        wall.static_mesh_component.set_static_mesh(unreal.load_asset("/Engine/BasicShapes/Cube"))
        wall.set_actor_scale3d(unreal.Vector(.1, 12, 8))
        floor = add(unreal.StaticMeshActor, (0, 0, -5))
        floor.static_mesh_component.set_static_mesh(unreal.load_asset("/Engine/BasicShapes/Cube"))
        floor.set_actor_scale3d(unreal.Vector(12, 12, .1))
        self.eye = add(unreal.SceneCapture2D, (0, 0, 0))
        self.lens = self.eye.capture_component2d
        self.lens.set_editor_property("capture_source", unreal.SceneCaptureSource.SCS_FINAL_COLOR_LDR)
        self.lens.set_editor_property("capture_every_frame", False)
        self.lens.set_editor_property("capture_on_movement", False)
        self.lens.set_editor_property("always_persist_rendering_state", True)
        p = self.lens.get_editor_property("post_process_settings")
        for k, v in (("auto_exposure_method", unreal.AutoExposureMethod.AEM_MANUAL), ("auto_exposure_bias", 0.0), ("auto_exposure_apply_physical_camera_exposure", False), ("bloom_intensity", 0.0), ("vignette_intensity", 0.0), ("motion_blur_amount", 0.0)):
            p.set_editor_property("override_" + k, True)
            p.set_editor_property(k, v)
        self.lens.set_editor_property("post_process_settings", p)
        self.lens.set_editor_property("post_process_blend_weight", 1.0)
        self.on: list = []

    def picture(self, file: Path, at, to, lens: float, wide: int, high: int):
        target = unreal.RenderingLibrary.create_render_target2d(self.eye, wide, high, unreal.TextureRenderTargetFormat.RTF_RGBA8_SRGB)
        self.eye.set_actor_location_and_rotation(unreal.Vector(*at), unreal.MathLibrary.find_look_at_rotation(unreal.Vector(*at), unreal.Vector(*to)), False, False)
        self.lens.set_editor_property("fov_angle", lens)
        self.lens.set_editor_property("texture_target", target)
        for _ in range(14):                # (the picture settles over its first frames)
            self.lens.capture_scene()
        unreal.RenderingLibrary.export_render_target(self.eye, target, str(file.parent), file.name)

    def person(self, p: dict):
        for a in self.on:
            self.actors.destroy_actor(a)
        self.on = []
        sex = p["sex"]
        folder = f"{FOLDER}/{sex}_player_01"
        top, bottom, shoes = p.get("top", "Tee"), p.get("bottom", "Jeans"), p.get("shoes", "HighTops")
        dress = top in ("Dress", "SummerDress")
        bottom = "None" if dress else bottom
        hair, brow = linear(p.get("hairColour", "#2a1c14")), linear(p.get("beardColour") or p.get("hairColour", "#2a1c14"))
        beard = p.get("beard", "None")
        tone, age = linear(p["skin"]), min(1, max(0, (p.get("age", 28) - 25) / 50))
        pieces = [(top, p.get("topColour", "#d9d2c3")), (bottom, p.get("bottomColour", "#3b4a63")), (shoes, p.get("shoesColour", "#2b2d33")), (p.get("hair", "Bob"), None), (p.get("brows", "BrowsNatural"), None), (beard, None)]
        pieces += [("Glasses", "#262628")] * bool(p.get("glasses")) + [("Beanie", p.get("hatColour", "#2f3b36"))] * bool(p.get("hat"))
        scale = p.get("height", 168 if sex == "female" else 180) / (168 if sex == "female" else 180)
        hat = 1000.0
        if p.get("hat"):
            b = _load(f"{folder}/P_Beanie").get_imported_bounds()
            hat = b.origin.z - b.box_extent.z + 2.5
        idle, moment = _load(f"{folder}/{p.get('clip', 'Idle')}"), float(p.get("moment", 0.4))
        if idle is None:
            unreal.log_warning(f"KERBSIDE LOOK no move {p['clip']}: standing")
            idle, moment = _load(f"{folder}/Idle"), 0.4
        hide_a = unreal.LinearColor(*map(float, (top == "Tee", top in LONG, bottom == "Jeans", bottom == "Shorts")))   # (it takes no yes or no)
        hide_b = unreal.LinearColor(*map(float, (bottom == "Skirt", shoes != "None", dress, 0)))
        for name, colour in [("Body", None), *pieces]:
            mesh = _load(f"{folder}/{name if name == 'Body' else 'P_' + name}") if name != "None" else None
            if mesh is None:
                continue
            a = self.actors.spawn_actor_from_class(unreal.SkeletalMeshActor, unreal.Vector(0, 0, 2.5 * scale), unreal.Rotator(0, 0, -90))
            self.on.append(a)
            c = a.skeletal_mesh_component
            c.set_skinned_asset_and_update(mesh)
            a.set_actor_scale3d(unreal.Vector(scale, scale, scale))
            c.set_forced_lod(1)
            c.override_animation_data(idle, False, False, moment, 1.0)
            for k, v in [*p.get("shape", {}).items(), ("Aged", age)]:
                c.set_morph_target(k, v, False)
            c.override_animation_data(idle, False, False, moment, 1.0)
            for i, slot in enumerate(c.get_material_slot_names()):
                m = c.create_dynamic_material_instance(i)
                for k, v in {"Tone": tone, "HideA": hide_a, "HideB": hide_b, "EyeColour": linear(p.get("eyes", "#4a2f1c")), "BeardColour": brow, "Main": linear(colour) if colour else tone, "Worn": darker(linear(p.get("topColour", "#d9d2c3") if dress else p.get("bottomColour", "#3b4a63")), .8), "Under": unreal.LinearColor(.72, .70, .66, 1),
                             "HairColour": brow if name == beard else darker(brow, .7) if name.startswith("Brows") else darker(hair, .25) if "lash" in str(slot) else hair}.items():
                    m.set_vector_parameter_value(k, v)
                for k, v in {"Depth": depth(tone), "Age": age, "Freckles": p.get("freckles", 0), "Scalp": {"None": 0, "Shaved": .75}.get(p.get("hair"), .9), "Beard": .55 if beard == "Stubble" else .5 * beard.startswith("Beard"),
                             "Goatee": .5 * (beard == "Goatee"), "Moustache": .5 * (beard in ("Goatee", "Moustache")), "HatAt": hat}.items():
                    m.set_scalar_parameter_value(k, float(v))
        return p.get("height", 168 if sex == "female" else 180) + 2.5


def main():
    people, out = Path(os.environ["KERBSIDE_PEOPLE"]), Path(os.environ["KERBSIDE_PICTURES"])
    out.mkdir(parents=True, exist_ok=True)
    stage = Stage()
    for f in sorted(people.glob("*.json")):
        p = json.loads(f.read_text())
        tall = stage.person(p)
        head = tall * .925
        for name, (share, turn, high, *eye) in p.get("close", {}).items():
            a, far = math.radians(turn), high / 2 / math.tan(math.radians(10))
            stage.picture(out / f"{f.stem}_{name}.png", (far * math.cos(a), far * math.sin(a), tall * eye[0] if eye else tall * share + far * .06), (0, 0, tall * share), 20, 900, 900)
        if "close" in p:
            unreal.log(f"KERBSIDE LOOK {f.stem}")
            continue
        stage.picture(out / f"{f.stem}_face.png", (150, -38, head + 2), (0, 0, head), 16, 1000, 1100)
        stage.picture(out / f"{f.stem}_side.png", (60, -140, head + 4), (0, 0, head), 17, 1000, 1100)
        stage.picture(out / f"{f.stem}_body.png", (400, -110, tall * .55), (0, 0, tall * .5), 27, 800, 1200)
        unreal.log(f"KERBSIDE LOOK {f.stem}")


main()
