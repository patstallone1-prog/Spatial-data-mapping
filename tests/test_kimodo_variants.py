"""Kimodo's variations of the game's moves (docs/85-animation-variations.md): the list of what is asked
for (tools/avatars/kimodo_moves.py), the prep's maths (tools/avatars/kimodo_prep.py: mirroring, the
SOMA skeleton's forward kinematics, loops cut on a whole cycle and closed at the seam, drift taken
out), and the published takes (docs/city/models/moves/variants)."""

from __future__ import annotations

import json
import re
import struct
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/avatars"))

import kimodo_moves  # noqa: E402
import kimodo_prep as prep  # noqa: E402

VARIANTS = ROOT / "docs/city/models/moves/variants"


def glb_json(path: Path) -> dict:
    data = path.read_bytes()
    length, kind = struct.unpack_from("<II", data, 12)
    assert data[:4] == b"glTF" and kind == 0x4E4F534A
    return json.loads(data[20:20 + length])


def js_list(path: str, name: str) -> set[str]:
    text = (ROOT / path).read_text()
    block = re.search(rf"export const {name} = (?:\{{[^}}]*moves: )?\[([^\]]+)\]", text).group(1)
    return set(re.findall(r'"(\w+)"', block))


def test_every_move_has_two_to_five_takes_each_with_its_prompt():
    for name, spec in kimodo_moves.MOVES.items():
        assert 2 <= spec["n"] <= 5 and len(spec["prompts"]) == spec["n"], name
        assert spec["kind"] in ("once", "loop") and spec["blend"] in ("mix", "pick", "chain", "gait"), name
        assert spec.get("hand") in (None, "left", "right"), name
        assert spec["dur"] > 0, name
        if spec["blend"] == "gait":
            assert spec["kind"] == "loop", name
        if spec.get("new"):
            assert spec.get("hook"), f"{name}: a new move says where it plays"
        assert len(set(spec["prompts"])) == spec["n"], f"{name}: each take its own prompt"


def test_every_move_the_game_and_the_crowd_play_is_in_the_list():
    moves = set(kimodo_moves.MOVES)
    # The captured moves (build_moves.py), the crowd's, its fidgets and the takes it bakes.
    captured = set(re.findall(r'^\s+"(\w+)": \("(?:ual[12]|mixamo)"', (ROOT / "tools/avatars/build_moves.py").read_text(), re.M))
    assert captured <= moves, captured - moves
    assert js_list("docs/city/npc-figures.mjs", "CROWD_MOVES") <= moves
    assert js_list("docs/city/move-variants.mjs", "FIDGETS") <= moves
    baked = set(re.findall(r'"(\w+)"', re.search(r"export const CROWD_VARIANT_MOVES = \[([^\]]+)\]", (ROOT / "docs/city/npc-figures.mjs").read_text()).group(1)))
    assert baked <= moves, baked - moves
    # The arrest and the ambulance's new moves.
    assert {"WallSpread", "Cuffed", "CuffedWalk", "PoliceCarEnter", "CPR", "Cuffing"} <= moves
    assert {"Idle", "Walk", "Run"} <= moves


def test_mirroring_twice_is_the_take_again_and_swaps_the_hands():
    rng = np.random.default_rng(1)
    T = 5
    q = rng.normal(size=(T, len(prep.NAMES), 4))
    q /= np.linalg.norm(q, axis=-1, keepdims=True)
    local = prep.quat_to_mat(q * [1, 0.2, 0.2, 0.2] + [1, 0, 0, 0])
    hips = rng.normal(size=(T, 3))
    L2, H2 = prep.mirror(*prep.mirror(local, hips))
    assert np.allclose(L2, local) and np.allclose(H2, hips)
    _, P = prep.fk(local, hips)
    Lm, Hm = prep.mirror(local, hips)
    _, Pm = prep.fk(Lm, Hm)
    lh, rh = prep.J["LeftHand"], prep.J["RightHand"]
    # The left hand's path is the right's, reflected (the SOMA skeleton is symmetric to a few mm).
    assert np.allclose(Pm[:, rh] * [-1, 1, 1], P[:, lh], atol=0.01)


def test_the_t_pose_faces_forward_and_its_bones_point_where_the_skeleton_does():
    dirs, hips_h = prep.tpose_dirs()
    assert 0.9 < hips_h < 1.1
    assert dirs["LeftArm"][0] > 0.2 and abs(dirs["LeftArm"][1]) < 0.05      # out to the left (+x), level
    assert dirs["RightUpLeg"][1] < -0.3                                      # the legs down
    assert dirs["Hips"][1] > 0                                               # the hips up the spine
    local = np.tile(np.eye(3), (3, len(prep.NAMES), 1, 1))
    _, P = prep.fk(local, np.array([[0, 1, 0]] * 3, float))
    assert abs(prep.heading_angle(P)[0]) < 0.01   # (the hips a millimetre off square)
    turned, hips = prep.turn_whole(local, np.tile([0.0, 1.0, 0.0], (3, 1)), np.full(3, 0.5))
    _, P2 = prep.fk(turned, hips)
    assert abs(prep.heading_angle(P2)[0] - 0.5) < 0.01


def test_a_loop_is_cut_on_a_whole_cycle_and_closed_at_the_seam():
    T, period = 150, 37
    t = np.arange(T)
    angle = 0.4 * np.sin(2 * np.pi * t / period)
    local = np.tile(np.eye(3), (T, len(prep.NAMES), 1, 1)).copy()
    arm = prep.J["LeftArm"]
    local[:, arm] = prep.rot_y(angle) @ local[:, arm]
    hips = np.stack([0.01 * t, np.ones(T), np.zeros(T)], -1)
    _, P = prep.fk(local, hips)
    spec = {"kind": "loop", "blend": "chain", "dur": period / prep.FPS}
    a, b, err = prep.cut_loop(P, prep.heading_angle(P), spec, None)
    assert (b - a) % period == 0 and err < 1e-3
    L, _ = prep.close_seam(local, hips, a, b)
    assert len(L) == b - a
    raw = {"local_rot_mats": local, "posed_joints": P, "foot_contacts": np.zeros((T, 4), bool)}
    clip = prep.prepare(raw, {**spec, "name": "x"})
    # On the spot: the hips' drift taken out, about the middle.
    assert np.abs(clip["hips"][:, [0, 2]]).max() < 0.05
    assert clip["G"].shape[1] == len(clip["bones"]) and "Hips" in set(clip["bones"].tolist())


def test_a_one_off_is_trimmed_to_the_action():
    T = 120
    local = np.tile(np.eye(3), (T, len(prep.NAMES), 1, 1)).copy()
    arm = prep.J["RightArm"]
    k = np.clip((np.arange(T) - 50) / 15, 0, 1) * np.clip((80 - np.arange(T)) / 15, 0, 1)
    local[:, arm] = prep.rot_y(1.2 * k) @ local[:, arm]
    hips = np.tile([0.0, 1.0, 0.0], (T, 1))
    _, P = prep.fk(local, hips)
    a, z = prep.trim_once(P, {"kind": "once", "dur": 1.0})
    assert 30 < a < 55 and 75 < z < 100


def test_the_published_takes_are_on_every_body_and_only_on_its_bones():
    manifest = json.loads((VARIANTS / "variants.json").read_text())
    assert "Kimodo" in manifest["source"] and manifest["fps"] == 30
    assert set(manifest["targets"]) == {"male", "female", "soldier"}
    names = None
    for body, target in manifest["targets"].items():
        gltf = glb_json(VARIANTS / target["file"])
        clips = {a["name"] for a in gltf["animations"]}
        assert clips == set(target["clips"]), body
        names = names or clips
        assert clips == names, f"{body}: the same takes on every body"
        bound = {gltf["nodes"][c["target"]["node"]]["name"] for a in gltf["animations"] for c in a["channels"]}
        assert all(b.startswith("mixamorig:") for b in bound), body
        assert len(gltf.get("meshes", [])) == 1 and not gltf.get("images")
        for name, c in target["clips"].items():
            move, k = name.split("~")
            assert c["move"] == move and move in kimodo_moves.MOVES and 1 <= int(k) <= kimodo_moves.MOVES[move]["n"]
            assert c["blend"] == kimodo_moves.MOVES[move]["blend"] and c["duration_s"] > 0.15
    assert not names & set(kimodo_moves.REJECTED)
    moves = {n.split("~")[0] for n in names}
    # Most of the list made it (a move whose every take failed its checks is left out, and said so).
    assert len(moves) >= 0.9 * len(kimodo_moves.MOVES)


def test_the_crowd_has_its_own_smaller_file_of_only_the_takes_it_bakes():
    baked = set(re.findall(r'"(\w+)"', re.search(r"export const CROWD_VARIANT_MOVES = \[([^\]]+)\]", (ROOT / "docs/city/npc-figures.mjs").read_text()).group(1)))
    baked |= js_list("docs/city/npc-figures.mjs", "CROWD_MOVES") | js_list("docs/city/move-variants.mjs", "FIDGETS")
    takes = int(re.search(r"export const CROWD_TAKES = (\d+);", (ROOT / "docs/city/npc-figures.mjs").read_text()).group(1))
    for body in ("male", "female"):
        path = VARIANTS / f"crowd-{body}.glb"
        clips = {a["name"] for a in glb_json(path)["animations"]}
        assert clips and all(c.split("~")[0] in baked and int(c.split("~")[1]) <= takes for c in clips), body
        assert {"Idle", "CPR", "Cuffing", "LookAround"} <= {c.split("~")[0] for c in clips}, body
        assert not clips & set(kimodo_moves.REJECTED), body
        assert path.stat().st_size < (VARIANTS / f"{body}.glb").stat().st_size / 2


def test_a_swim_is_kept_only_lying_down_and_lifted_to_where_the_captured_stroke_floats():
    T = 40
    local = np.tile(np.eye(3), (T, len(prep.NAMES), 1, 1))
    _, upright = prep.fk(local, np.tile([0.0, 1.0, 0.0], (T, 1)))
    assert not prep.lying_down(upright)
    # Laid face down (the hips turned a quarter about x): head ahead, level with the hips.
    c, sn = np.cos(np.pi / 2), np.sin(np.pi / 2)
    laid = local.copy()
    laid[:, 0] = np.array([[1, 0, 0], [0, c, -sn], [0, sn, c]]) @ laid[:, 0]
    _, P = prep.fk(laid, np.tile([0.0, 0.15, 0.0], (T, 1)))
    assert prep.lying_down(P)
    for move in ("Swim", "SwimStroke"):
        assert kimodo_moves.MOVES[move]["lying"] == kimodo_moves.FLOAT
    assert 1.3 < kimodo_moves.FLOAT["up"] < 1.6


def test_a_take_standing_apart_from_its_siblings_is_named_for_a_look():
    stand = {"start": 1.6, "middle": 1.6, "end": 1.6, "lowest": 1.55, "lean": 5}
    floor = {"start": 0.7, "middle": 0.7, "end": 0.7, "lowest": 0.68, "lean": 5}
    shapes = {f"SeatIdle~{k}": ("SeatIdle", stand) for k in (1, 3, 4)} | {"SeatIdle~2": ("SeatIdle", floor)}
    assert set(prep.odd_ones_out(shapes)) == {"SeatIdle~2"}
    assert prep.odd_ones_out({"CPR~1": ("CPR", floor), "CPR~2": ("CPR", stand)}) == {}   # (two: no median)


def test_every_take_left_out_by_eye_is_a_take_of_the_list_and_says_why():
    for name, why in kimodo_moves.REJECTED.items():
        move, k = name.split("~")
        assert move in kimodo_moves.MOVES and 1 <= int(k) <= kimodo_moves.MOVES[move]["n"] and why, name
        # (A move keeps at least one take.)
        assert sum(f"{move}~{j}" not in kimodo_moves.REJECTED for j in range(1, kimodo_moves.MOVES[move]["n"] + 1)) >= 1, move


def _moving_once(T=90, travel=0.0, spin=0.0, rise=0.0):
    """A one-off: an arm swung through the middle, the hips carried ``travel`` m ahead, turned
    ``spin`` rad and raised ``rise`` m about the middle -- as Kimodo gives a step, a turn, a vault."""
    local = np.tile(np.eye(3), (T, len(prep.NAMES), 1, 1)).copy()
    k = np.clip((np.arange(T) - 20) / 50, 0, 1)
    arm = prep.J["RightArm"]
    local[:, arm] = prep.rot_y(1.2 * np.sin(np.pi * k)) @ local[:, arm]
    local, hips = prep.turn_whole(local, np.stack([np.zeros(T), 1 + rise * np.sin(np.pi * k), travel * k], -1), spin * k)
    _, P = prep.fk(local, hips)
    return {"local_rot_mats": local, "posed_joints": P, "foot_contacts": np.zeros((T, 4), bool)}


def test_a_step_the_page_carries_has_its_travel_taken_out_and_a_vault_its_rise():
    base = {"kind": "once", "blend": "mix", "dur": 1.0, "name": "x", "travel": True}
    kept = prep.prepare(_moving_once(travel=0.8), base)
    carried = prep.prepare(_moving_once(travel=0.8), {**base, "carried": True})
    assert np.abs(kept["hips"][-1, [0, 2]]).max() > 0.3            # (Knockback, Fall: the path kept)
    assert np.abs(carried["hips"][[0, -1]][:, [0, 2]]).max() < 0.02  # (WalkStart: the page moves the body)
    arc = prep.prepare(_moving_once(rise=0.4), {**base, "carried": "arc"})
    assert arc["hips"][:, 1].max() <= arc["hips"][0, 1] + 1e-6
    for move in ("WalkStart", "WalkStop"):
        assert kimodo_moves.MOVES[move].get("carried") is True
    assert kimodo_moves.MOVES["Vault"].get("carried") == "arc"


def test_a_step_turn_or_a_car_seat_keeps_its_steps_but_not_its_whole_body_turn():
    spec = {"kind": "once", "blend": "mix", "dur": 1.0, "name": "x"}
    turned = prep.prepare(_moving_once(spin=1.4), spec)
    spun = prep.prepare(_moving_once(spin=1.4), {**spec, "spin": True})
    head = lambda c: prep.heading_angle(c["P"].astype(np.float64))  # noqa: E731
    assert np.ptp(head(turned)) > 0.8 and np.ptp(head(spun)) < 0.05
    for move in ("TurnLeft", "TurnRight", "CarEnter", "CarExit"):
        assert kimodo_moves.MOVES[move].get("spin"), move


def test_every_new_move_is_played_somewhere_or_said_not_to_be():
    sources = "".join((ROOT / f).read_text() for f in (
        "docs/city/view.mjs", "docs/city/police.mjs", "docs/city/crash-scene.mjs", "docs/city/climb-play.mjs",
        "docs/city/npc-figures.mjs", "docs/city/move-variants.mjs",
        *[str(p.relative_to(ROOT)) for p in (ROOT / "src/smc/renderer/page/module").glob("*.js")]))
    doc = (ROOT / "docs/85-animation-variations.md").read_text()
    unplayed = doc[doc.index("Still built and published with no call site"):doc.index("## 5.")]
    for name, spec in kimodo_moves.MOVES.items():
        if spec.get("new"):
            assert f'"{name}"' in sources or f"| {name} |" in unplayed, f"{name}: no call site and not listed as unplayed"


def test_crowd_files_carry_the_car_takes_aimed_at_their_own_bones():
    """Getting out of a parked car and into one (docs/119): copied from the full files into the
    crowd's (tools/avatars/add_crowd_takes.py), every channel on a bone of the crowd file's own."""
    import add_crowd_takes
    from thin_moves import read_glb

    src = (ROOT / "docs/city/npc-figures.mjs").read_text()
    assert '"CarExit", "CarEnter"' in src
    for sex in ("male", "female"):
        gltf, binary = read_glb(VARIANTS / f"crowd-{sex}.glb")
        names = {a["name"] for a in gltf["animations"]}
        assert {"CarExit~1", "CarEnter~1"} <= names
        full, _ = read_glb(VARIANTS / f"{sex}.glb")
        for name in ("CarExit~1", "CarEnter~1"):
            anim = next(a for a in gltf["animations"] if a["name"] == name)
            twin = next(a for a in full["animations"] if a["name"] == name)
            assert len(anim["channels"]) == len(twin["channels"])
            for ch in anim["channels"]:
                assert 0 <= ch["target"]["node"] < len(gltf["nodes"])
            # The keys as published: the same count and times as in the full file.
            s0, t0 = anim["samplers"][0], twin["samplers"][0]
            assert gltf["accessors"][s0["input"]]["count"] == full["accessors"][t0["input"]]["count"]
            assert gltf["accessors"][s0["input"]]["max"] == full["accessors"][t0["input"]]["max"]
        assert len(binary) % 4 == 0
        # Run again: nothing to add, the file untouched.
        before = (VARIANTS / f"crowd-{sex}.glb").read_bytes()
        assert add_crowd_takes.copy_takes(sex, ["CarExit~1", "CarEnter~1"]) == []
        assert (VARIANTS / f"crowd-{sex}.glb").read_bytes() == before
