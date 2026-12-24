"""Humanoit's people on the crowd's own movements (tools/people): joints, clips, height, and what may be kept here."""
import json
import struct
import sys
from pathlib import Path

import numpy as np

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
