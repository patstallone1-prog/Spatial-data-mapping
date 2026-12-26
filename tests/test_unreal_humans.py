"""Humanoit's people on the crowd's own movements (tools/people): joints, clips, height, and what may be kept here."""
import json
import struct
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools/people"), str(ROOT / "tools/unreal")]

import people_setup  # noqa: E402
import skin_life  # noqa: E402
import wear_human  # noqa: E402

BONES = {"Hips": (None, (0, 0.9, 0)), "Spine": ("Hips", (0, 1.0, 0)), "Head": ("Spine", (0, 1.5, 0)), "Jaw": ("Head", (0, 1.55, 0.02))}
for side, x in (("Left", 1), ("Right", -1)):
    BONES |= {f"{side}Arm": ("Spine", (x * .15, 1.4, 0)), f"{side}ForeArm": (f"{side}Arm", (x * .3, 1.2, 0)), f"{side}Hand": (f"{side}ForeArm", (x * .45, 1.0, 0)),
              f"{side}UpLeg": ("Hips", (x * .1, .88, 0)), f"{side}Leg": (f"{side}UpLeg", (x * .1, .48, 0)), f"{side}Foot": (f"{side}Leg", (x * .1, .08, 0))}
    for finger in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
        for k in (1, 2, 3):
            BONES[f"{side}Hand{finger}{k}"] = (f"{side}Hand" if k == 1 else f"{side}Hand{finger}{k - 1}", (x * (.5 + .03 * k), .95 - .03 * k, 0))


def body(path: Path, tall: float, clip: bool, prefix: str = "mixamorig:") -> Path:
    """A stick person: a point at every joint and one on the ground under each foot."""
    names = list(BONES)
    at = {n: np.array(p, float) * tall for n, (_, p) in BONES.items()}
    nodes = [{"name": prefix * (n != "Jaw") + n, "translation": [float(v) for v in at[n] - (at[BONES[n][0]] if BONES[n][0] else 0)],
              "children": [names.index(c) for c in names if BONES[c][0] == n]} for n in names]
    for n in nodes:
        if not n["children"]:
            n.pop("children")
    nodes.append({"name": "body", "mesh": 0, "skin": 0})
    points = [at[n] for n in names] + [np.array([s * .1 * tall, 0, 0]) for s in (1, -1)]
    joints = [*range(len(names)), names.index("LeftFoot"), names.index("RightFoot")]
    blob, views, acc = bytearray(), [], []

    def put(a, kind, comp):
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes})
        blob.extend(a.tobytes())
        acc.append({"bufferView": len(views) - 1, "componentType": comp, "count": len(a), "type": kind})
        return len(acc) - 1
    n = len(points)
    j4, w4 = np.zeros((n, 4), "<u2"), np.zeros((n, 4), "<f4")
    j4[:, 0], w4[:, 0] = joints, 1
    prim = {"attributes": {"POSITION": put(np.array(points, "<f4"), "VEC3", 5126), "NORMAL": put(np.tile([0, 1, 0], (n, 1)).astype("<f4"), "VEC3", 5126),
                           "TEXCOORD_0": put(np.zeros((n, 2), "<f4"), "VEC2", 5126), "JOINTS_0": put(j4, "VEC4", 5123), "WEIGHTS_0": put(w4, "VEC4", 5126)},
            "indices": put(np.arange(n // 3 * 3, dtype="<u4"), "SCALAR", 5125), "material": 0}
    doc = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0, len(names)]}], "nodes": nodes, "meshes": [{"primitives": [prim]}], "materials": [{"name": "human_skin"}]}
    back = np.tile(np.eye(4), (len(names), 1, 1))
    back[:, :3, 3] = [-at[k] for k in names]
    doc["skins"] = [{"joints": list(range(len(names))), "inverseBindMatrices": put(back.transpose(0, 2, 1).reshape(-1, 16).astype("<f4"), "MAT4", 5126)}]
    if clip:
        t = put(np.array([0, .5, 1], "<f4"), "SCALAR", 5126)
        s = np.sin(.4)
        turn = put(np.array([[0, 0, 0, 1], [s, 0, 0, np.cos(.4)], [0, 0, 0, 1]], "<f4"), "VEC4", 5126)
        lift = put(np.array([[0, .9 * tall, 0], [.2, .9 * tall, 0], [0, .5 * tall, 0]], "<f4"), "VEC3", 5126)
        doc["animations"] = [{"name": "Walk", "samplers": [{"input": t, "output": turn}, {"input": t, "output": lift}],
                              "channels": [{"sampler": 0, "target": {"node": names.index("LeftArm"), "path": "rotation"}}, {"sampler": 1, "target": {"node": 0, "path": "translation"}}]}]
    doc |= {"accessors": acc, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    text = json.dumps(doc).encode()
    text += b" " * (-len(text) % 4)
    path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(text) + len(blob), len(text), 0x4E4F534A) + text + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    return path


def test_a_new_body_wears_the_old_ones_movements(tmp_path):
    told = wear_human.wear(body(tmp_path / "old.glb", 1.0, True), body(tmp_path / "new.glb", 1.2, False), tmp_path / "out.glb")
    assert told["stride"] == 1.2 and set(told["moved_cm"]) == {"Walk"}
    out = wear_human.Glb(tmp_path / "out.glb")
    assert [n["name"] for n in out.j["nodes"] if "mesh" in n] == ["body"] and len(out.j["skins"][0]["joints"]) == len(BONES)
    stands, _ = wear_human.worlds(out.j)
    names = [n["name"].split(":")[-1] for n in out.j["nodes"]]
    assert np.allclose(stands[names.index("Head")][:3, 3], [0, 1.8, 0], atol=1e-5)
    clip = out.j["animations"][0]
    hips = next(s for s, c in zip(clip["samplers"], clip["channels"], strict=True) if c["target"]["path"] == "translation")
    y = out.read(hips["output"])[:, 1]
    # On its feet it stands at its own height; sunk by the old one's 40 cm, its soles are where the old one's were.
    assert np.allclose(y, [1.08, 1.08, 0.68], atol=1e-4)
    # Every joint has its turn written: one left out would fall back to a rest that is not the clip's.
    assert sum(c["target"]["path"] == "rotation" for c in clip["channels"]) == len(BONES)


def test_a_body_short_of_a_joint_is_refused(tmp_path):
    short = body(tmp_path / "new.glb", 1.0, False)
    short.write_bytes(short.read_bytes().replace(b"mixamorig:Spine", b"mixamorig:Spyne"))
    try:
        wear_human.wear(body(tmp_path / "old.glb", 1.0, True), short, tmp_path / "out.glb")
    except ValueError as why:
        assert "Spine" in str(why)
    else:
        raise AssertionError("a body with no spine was dressed")


def test_the_people_are_the_ones_there_were():
    """No new NPCs: every person of humans.json is an outfit the crowd has already, under its own name."""
    people = json.loads((ROOT / "tools/people/humans.json").read_text())
    names = [p["name"] for p in people]
    assert len(names) == len(set(names)) == 28
    assert set(names) == {f"{s}_{n:02d}" for s in ("male", "female") for n in range(1, 13)} | {f"{s}_{d}_01" for s in ("male", "female") for d in ("police", "paramedic")}
    families = [p["hair"]["family"] for p in people]
    assert families.count("ponytail") >= 5 and len(set(families)) >= 7, "one haircut on everybody"
    assert len({p["look"]["skin"] for p in people}) >= 6


def test_unreal_dresses_them_in_their_own_materials():
    for part in ("human_skin", "human_eyes", "human_hair", "human_cloth"):
        assert people_setup.part_kind(part) == part and part in people_setup.PARTS
    assert people_setup.part_kind("top__male_casualsuit01") == "cloth"
    assert people_setup.relief_name(["BaseColorTexture", "NormalTexture", "NormalTexture_Tiling"]) == "NormalTexture"
    assert people_setup.relief_name(["BaseColorTexture"]) is None
    shares = [a for a, _ in people_setup.LODS]
    assert shares[0] == 1 and shares == sorted(shares, reverse=True)


def test_a_person_wears_the_new_body_where_there_is_one(tmp_path):
    (tmp_path / "old").mkdir()
    (tmp_path / "new").mkdir()
    for n in ("male_01", "male_judge_01", "female_01"):
        (tmp_path / "old" / f"{n}.glb").touch()
    for n in ("male_01", "stranger_01"):
        (tmp_path / "new" / f"{n}.glb").touch()
    files = people_setup.outfit_files(tmp_path / "old", tmp_path / "new")
    assert [f"{p.parent.name}/{p.stem}" for p in files] == ["old/female_01", "new/male_01", "old/male_judge_01"]


def test_the_police_keep_their_cap():
    """The new wardrobe has no police cap: the old outfit's is sized to the new head and set on its crown."""
    ring = np.array([[np.cos(a) * .08, 0, np.sin(a) * .1] for a in np.linspace(0, 2 * np.pi, 9)[:8]])

    def person(crown: float, wide: float, skin: str, hat: bool):
        """A head of two rings, and a hat on it."""
        g = wear_human.Glb.__new__(wear_human.Glb)
        head = np.r_[ring * [wide, 1, wide] + [0, crown - .1, 0], ring * [wide * .3, 1, wide * .3] + [0, crown, 0]]
        arrays = [head, np.arange(16)[:, None]]
        g.j = {"materials": [{"name": skin}], "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "material": 0}]}]}
        if hat:
            arrays += [ring * 1.1 + [0, crown - .02, 0], np.tile([0., 1, 0], (8, 1)), np.array([0, 1, 2, 2, 3, 4])[:, None]]
            g.j["materials"].append({"name": "hat__baseball_cap"})
            g.j["meshes"][0]["primitives"].append({"attributes": {"POSITION": 2, "NORMAL": 3}, "indices": 4, "material": 1})
        g.read = lambda i: arrays[i]
        return g
    parts, rim = wear_human.capped(person(1.7, 1, "head__basemesh", True), person(1.8, 1.2, "human_skin", False), np.array([0, 1.5, 0]), np.array([0, 1.6, 0]))
    points, _, uvs, tris, material = parts[0]
    assert material["name"] == "hat__baseball_cap" and len(uvs) == len(points) and len(tris) == 6
    assert np.isclose(np.ptp(points[:, 0]), .16 * 1.1 * 1.2 * 1.07) and 1.75 < rim < 1.8
    assert wear_human.capped(person(1.7, 1, "skin", False), person(1.8, 1, "human_skin", False), np.zeros(3), np.zeros(3)) == ([], None)
    assert people_setup.part_kind("hat__baseball_cap") == "cloth"


def test_nobody_is_ghostly_and_nobody_is_black():
    """Every skin asked for lands between a warm fair tan and a deep brown light can still be read on, in the same order."""
    people = json.loads((ROOT / "tools/people/humans.json").read_text())
    asked = sorted({p["look"]["skin"] for p in people}, key=lambda h: skin_life.to_lab(np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]))[0])
    tones = [skin_life.tone_for(h) for h in asked]
    lights = [t[0] for t in tones]
    assert lights == sorted(lights) and lights[0] >= 33 and lights[-1] <= 72 and lights[-1] - lights[0] > 30
    assert all(t[1] > 12 and t[2] > 18 for t in tones), "grey skin"
    back = skin_life.to_rgb(np.array(tones))
    assert np.allclose(skin_life.to_lab(back), tones, atol=.6)


def test_shade_and_oil_go_on_with_the_skin(tmp_path):
    """skin_life's pictures replace the plain one and bring a second: shade in red, roughness in green."""
    slim = tmp_path / "someone.glb"
    (tmp_path / "someone.skin.png").write_bytes(b"toned")
    (tmp_path / "someone.skin_life.png").write_bytes(b"life")
    materials = [{"name": "human_skin", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "roughnessFactor": .5}}, {"name": "human_cloth", "pbrMetallicRoughness": {}}]
    textures, pictures = [{"source": 0, "sampler": 0}], [("skin_c", "image/png", b"plain")]
    wear_human.alive(materials, textures, pictures, slim)
    assert pictures == [("skin_c", "image/png", b"toned"), ("skin_life", "image/png", b"life")]
    skin = materials[0]
    assert skin["occlusionTexture"] == skin["pbrMetallicRoughness"]["metallicRoughnessTexture"] == {"index": 1} and textures[1]["source"] == 1
    assert "roughnessFactor" not in skin["pbrMetallicRoughness"] and "occlusionTexture" not in materials[1]


def test_epics_character_data_stays_out_of_the_repository():
    """Their bodies come from Epic's character data: its terms are the owner's to keep, and the page hands files to anyone."""
    tools = {p.name for p in (ROOT / "tools/people").iterdir() if p.is_file()}
    for path in (ROOT / "tools/people/make_humans.mjs", ROOT / "tools/people/slim_human.py", ROOT / "tools/people/wear_human.py", ROOT / "tools/people/skin_life.py",
                 ROOT / "tools/people/view_humans.py", ROOT / "tools/people/pose_humans.py", ROOT / "tools/people/serve_humanoit.sh"):
        assert path.name in tools
    assert not [n for n in tools if n.endswith((".glb", ".png", ".student", ".bin"))]
    assert "unreal-crowd" not in "".join(p.name for p in (ROOT / "docs").iterdir())


# ---- outfits (docs/168-people.md) ----------------------------------------------------------------
TAILOR, FABRICS, BASES, WARDROBE = ROOT / "tools/people/tailor.py", ROOT / "tools/people/fabrics.py", ROOT / "tools/people/bases.json", ROOT / "tools/people/wardrobe.json"


def test_everyone_has_outfits_that_can_be_cut():
    tailor, fabrics = pytest.importorskip("tailor"), pytest.importorskip("fabrics")
    assert Path(tailor.__file__) == TAILOR and Path(fabrics.__file__) == FABRICS
    outfits = json.loads(WARDROBE.read_text())["outfits"]
    people = {p["name"]: p for p in json.loads((ROOT / "tools/people/humans.json").read_text())}
    civilians = {n for n in people if "_police_" not in n and "_paramedic_" not in n}
    assert {b["name"] for b in json.loads(BASES.read_text())} == {n + "_b" for n in civilians}
    assert len({o["name"] for o in outfits}) == len(outfits)
    for who in civilians:
        theirs = [o for o in outfits if o["of"] == who]
        assert sorted(o["name"] for o in theirs) == [f"{who}_{k}" for k in (2, 3, 4)]
        assert len({(o["top"][1], tuple(o.get("legs", o.get("skirt")))) for o in theirs}) == 3, f"{who}'s outfits are alike"
    for o in outfits:
        cut, cloth, neck = o["top"]
        assert cut in tailor.CUTS and cloth in fabrics.TOPS and neck in ("collar", "polo", "band", "puff", "hood", "lapel", "rib")
        if "legs" in o:
            assert o["legs"][0] in tailor.LEGS and o["legs"][1] in fabrics.BOTTOMS
        else:
            assert o["skirt"][2] in ("pleat", "skirt") and o["of"].startswith("female")
        assert bool(o.get("open")) == ("under" in o)
        assert len(o["ways"]) >= (1 if "base" in o else 3) and all(len(w) == (3 if "under" in o else 2) for w in o["ways"])
        # (Light enough to have folds, dark enough to have been worn.)
        for w in o["ways"]:
            for colour in w:
                assert 0.008 < sum(people_setup.linear(colour)) / 3 < 0.9, (o["name"], colour)


def test_the_basketball_players_clothes_can_be_cut_and_are_dealt_to_nobody_else():
    tailor, fabrics = pytest.importorskip("tailor"), pytest.importorskip("fabrics")
    hoops = json.loads((ROOT / "tools/people/hoops.json").read_text())["outfits"]
    bases = {b["name"]: b for b in json.loads(BASES.read_text()) + json.loads((ROOT / "tools/people/hoops_players.json").read_text())}
    assert not {o["name"] for o in hoops} & {o["name"] for o in json.loads(WARDROBE.read_text())["outfits"]}
    assert sum(not o.get("female", o["of"].startswith("female")) for o in hoops) > len(hoops) / 2
    for o in hoops:
        assert o["name"].endswith("_hoops") and o["top"][0] in tailor.CUTS and o["legs"][0] in tailor.LEGS
        assert o["top"][1] in fabrics.TOPS and o["legs"][1] in fabrics.BOTTOMS
        assert "highTops" in [w[0] for w in bases[o["of"] + "_b"]["wears"]], "nobody plays in boots"


def test_every_cloth_has_its_own_place_on_the_sheet():
    fabrics = pytest.importorskip("fabrics")
    boxes = [fabrics.box_of(c, p) for c in fabrics.TOPS for p in fabrics.PARTS] + [fabrics.box_of(c, "leg") for c in fabrics.BOTTOMS]
    for i, (a0, b0, a1, b1) in enumerate(boxes):
        assert 0 <= a0 < a1 <= fabrics.SHEET and 0 <= b0 < b1 <= fabrics.SHEET
        assert not any(a0 < c1 and c0 < a1 and b0 < d1 and d0 < b1 for c0, d0, c1, d1 in boxes[i + 1:])
    u, v = fabrics.spot_of("denim", "arm")(np.array([0, 1.0]), np.array([0, 1.0])).T
    x0, y0, x1, y1 = fabrics.box_of("denim", "arm")
    assert x0 / 4096 < u[0] < u[1] < x1 / 4096 and y0 / 4096 < v[0] < v[1] < y1 / 4096


def test_the_game_is_told_who_wears_what():
    lines = people_setup.looks_lines([{"person": "male_01", "mesh": "/Game/P/a.a", "ways": [["#ffffff", "#000000"], ["#808080", "#ffffff", "#ffffff"]]}, {"person": "female_04", "mesh": "/Game/P/b.b", "ways": []}])
    assert lines[0] == "!PeopleLooks=ClearArray"
    assert lines[1] == '+PeopleLooks=(Person="male_01",Mesh="/Game/P/a.a",Ways=((Top=(R=1.0,G=1.0,B=1.0,A=1),Bottom=(R=0.0,G=0.0,B=0.0,A=1)),(Top=(R=0.2159,G=0.2159,B=0.2159,A=1),Bottom=(R=1.0,G=1.0,B=1.0,A=1),Under=(R=1.0,G=1.0,B=1.0,A=1))))'
    assert lines[2] == '+PeopleLooks=(Person="female_04",Mesh="/Game/P/b.b")'
    header = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideLiveCity.h").read_text()
    for name in ("FKerbsidePersonLook", "FString Person;", "FSoftObjectPath Mesh;", "TArray<FKerbsideWay> Ways;", "TArray<FKerbsidePersonLook> PeopleLooks;"):
        assert name in header
    code = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideLiveCity.cpp").read_text()
    for at in (people_setup.DYE_TOP, people_setup.DYE_LEGS, people_setup.DYE_UNDER, people_setup.DYE_HAIR, people_setup.DYE_SKIN):
        assert f"Set({at}, " in code


def test_people_hold_their_heads_up():
    people = json.loads((ROOT / "tools/people/humans.json").read_text())
    held = [p["posture"] for p in people]
    assert set(held) == set(wear_human.POSTURES) and max(held.count(h) for h in set(held)) <= 10
    for back, chest, neck, face, _, _ in wear_human.POSTURES.values():
        assert abs(back) <= 5 and abs(chest) <= 7 and neck <= 6 and -8 <= face <= 3
    assert wear_human.UPRIGHT["Call"][1] < -5, "on the phone the face goes down to the street"
    # A body stooped with its chin up and its shoulders by its ears is stood straight, whatever it was doing.
    names = sorted(wear_human.HELD)
    number = {n: k for k, n in enumerate(names)}
    at = {"Hips": (0, 1, 0), "Spine": (0, 1.1, 0), "Spine1": (0, 1.2, 0), "Spine2": (0, 1.3, 0), "Neck": (0, 1.5, 0), "Head": (0, 1.6, 0),
          "LeftShoulder": (.05, 1.45, 0), "RightShoulder": (-.05, 1.45, 0), "LeftArm": (.2, 1.44, 0), "RightArm": (-.2, 1.44, 0), "LeftForeArm": (.25, 1.2, 0), "RightForeArm": (-.25, 1.2, 0)}
    rest = []
    for n in names:
        m = np.eye(4)
        m[:3, 3] = at[n]
        rest.append(m)
    world = np.tile(np.array(rest), (4, 1, 1, 1))
    lean = wear_human.about(np.tile([1.0, 0, 0], (4, 1)), np.radians(60))
    chin = wear_human.about(np.tile([1.0, 0, 0], (4, 1)), np.radians(-20))
    world[:, number["Neck"], :3, :3], world[:, number["Head"], :3, :3] = lean, chin
    now = wear_human.upright(world, rest, number, "tall", "Idle")
    up = now[number["Neck"]][0] @ [0, 1, 0]
    face = now[number["Head"]][0] @ [0, 0, 1]
    assert up[1] > 0.99 and abs(face[1]) < 0.01


def test_a_call_is_held_to_the_ear():
    code = (ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideLiveCity.cpp").read_text()
    assert "HoldPhone(A.Slot, A.Act == Calling" in code and "HoldPhone(Slot, false)" in code


def test_a_sleeve_begins_inside_the_garment_and_uniforms_are_uniforms():
    text = TAILOR.read_text()
    assert "marks = np.r_[-0.068, -0.035" in text, "ending level with the shoulder, one looked into the armhole"
    book = json.loads(WARDROBE.read_text())["outfits"]
    for who in ("female_police_01", "male_police_01", "female_paramedic_01", "male_paramedic_01"):
        (only,) = [o for o in book if o["of"] == who]
        assert only["top"][2] == "collar" and only["legs"][0] == "straight" and len(only["ways"]) == 1


def test_people_stand_with_their_feet_under_them():
    sys.path.insert(0, str(ROOT / "tools/people"))
    import numpy as np
    import wear_human as w
    names = ["Hips", *(s + n for s in ("Left", "Right") for n in ("UpLeg", "Leg", "Foot", "Arm", "ForeArm", "Hand"))]
    number, spots = {n: k for k, n in enumerate(names)}, {"Hips": (0, 1.0, 0)}
    for side, x in (("Left", 1), ("Right", -1)):
        spots |= {side + "UpLeg": (x * 0.09, 0.95, 0), side + "Leg": (x * 0.17, 0.5, 0), side + "Foot": (x * 0.25, 0.08, 0),
                  side + "Arm": (x * 0.18, 1.4, 0), side + "ForeArm": (x * 0.32, 1.15, 0), side + "Hand": (x * 0.34, 0.9, 0)}
    rest = [np.eye(4) for _ in names]
    world = np.tile(np.eye(4), (3, len(names), 1, 1))
    for n, k in number.items():
        rest[k][:3, 3] = spots[n]
        world[:, k, :3, 3] = spots[n]
    eased = w.at_ease(world, rest, number, "easy", "Idle")
    for side, x in (("Left", 1), ("Right", -1)):
        leg = eased[number[side + "UpLeg"]][0] @ (np.array(spots[side + "Foot"]) - spots[side + "UpLeg"])
        assert abs(np.degrees(np.arctan2(x * leg[0], -leg[1])) - w.STANCE["easy"]) < 0.1, "each leg leans as the posture has it"
        assert np.allclose(eased[number[side + "Foot"]][0], np.eye(3)), "the foot stays flat"
        arm = eased[number[side + "Arm"]][0] @ (np.array(spots[side + "ForeArm"]) - spots[side + "Arm"])
        assert abs(np.degrees(np.arctan2(x * arm[0], -arm[1])) - w.ARMS_OUT) < 0.1
    assert not any(number[s + n] in w.at_ease(world, rest, number, "easy", "Walk") for s in ("Left", "Right") for n in ("UpLeg", "Leg")), "a stride is left alone"
