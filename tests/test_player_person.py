"""The one player a person makes: what the editor offers, what the book (player.json) makes, and what the game puts on are the same things.

A name that is on one side only is a slider that moves nothing, or a piece that is chosen and never seen."""

import json
import re
import runpy
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PEOPLE = ROOT / "tools/people"
PRIVATE = ROOT / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private"
BOOK = json.loads((PEOPLE / "player.json").read_text())
WHO = (PRIVATE / "KerbsideWho.cpp").read_text()
PERSON = (PRIVATE / "KerbsidePerson.cpp").read_text()
HEADER = (PRIVATE / "KerbsidePerson.h").read_text()
SETUP = (ROOT / "tools/unreal/player_setup.py").read_text()
# (Two of them only run inside Blender, and one wants the painted skins: read, not imported.)
BODY = (ROOT / "tools/people/player_body.py").read_text()
SKIN = (ROOT / "tools/people/player_skin.py").read_text()
WEAR = (ROOT / "tools/people/player_wear.py").read_text()
GLB = (ROOT / "tools/people/player_glb.py").read_text()


def told(text: str, start: str, end: str) -> str:
    at = text.index(start)
    return text[at : text.index(end, at)]


def words(text: str) -> list[str]:
    return re.findall(r'TEXT\("([^"]*)"\)', text)


def choices(name: str) -> set[str]:
    """The ids of one of the editor's lists: { TEXT("Crop"), TEXT("Short") }."""
    return set(words(told(WHO, f"const FNames {name} ", "};"))[::2])


@pytest.fixture
def maker(monkeypatch):
    pytest.importorskip("scipy")
    monkeypatch.syspath_prepend(str(PEOPLE))
    import player_glb

    return player_glb


@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setitem(sys.modules, "unreal", types.SimpleNamespace())
    monkeypatch.syspath_prepend(str(ROOT / "tools/unreal"))
    monkeypatch.delitem(sys.modules, "player_setup", raising=False)
    import player_setup

    return player_setup


def test_every_slider_moves_a_shape_and_every_shape_has_a_slider():
    face = re.findall(r'\{ TEXT\("([A-Z]\w+)"\), TEXT\("[^"]+"\) \}', told(WHO, '{ TEXT("Face"), {', "} } } };") + "} }")
    build = re.findall(r'Of\(TEXT\("(\w+)"\)\)', told(WHO, "case EStep::Build:", "break;"))
    assert len(face) > 20 and len(build) == 3
    assert len(set(face + build)) == len(face + build)
    assert set(face + build) == set(BOOK["shapes"]) - {"Aged"}          # (age has a slider of its own)
    assert 'SetMorphTarget(TEXT("Aged")' in PERSON
    assert set(BOOK["withWeight"]) <= set(BOOK["shapes"])


def test_what_can_be_chosen_is_what_is_made():
    none = {"None"}
    assert choices("Tops") | choices("Bottoms") | choices("ShoeNames") | {"Glasses", "Beanie"} == set(BOOK["clothes"])
    assert choices("Hairs") - none - {"Shaved"} == set(BOOK["hair"])
    assert choices("BeardNames") - none - {"Stubble"} == set(BOOK["beards"])
    assert choices("BrowNames") == set(BOOK["brows"])


def test_a_new_person_and_the_shops_ask_only_for_what_there_is():
    made = {k for group in ("clothes", "hair", "beards", "brows") for k in BOOK[group]} | {"None"}
    fields = dict(re.findall(r'(\w+) = TEXT\("([^"]*)"\)', HEADER))
    assert {fields[k] for k in ("Hair", "Beard", "Brows", "Top", "Bottom", "Shoes")} <= made
    shop = words(told(PERSON, "static const FRow Rows[]", "} };"))
    assert set(shop[1::3]) <= set(BOOK["clothes"])
    inks = [fields[k] for k in fields if fields[k].startswith("#")] + shop[2::3] + words(told(WHO, "const TArray<FString> Skins", "const TCHAR* const Titles"))
    assert len(inks) > 40 and all(re.fullmatch(r"#[0-9a-f]{6}", i) for i in inks)


def test_the_skin_is_hidden_under_what_is_worn(maker):
    """Which cloth each hiding mask is for: in the order it is written by the one and read by the other."""
    a, b = told(PERSON, "const FLinearColor HideA(", ";"), told(PERSON, "const FLinearColor HideB(", ";")
    rows = [set(words(r)) for r in re.findall(r"\{([^}]*)\}", a + b)]
    assert rows == [set(maker.HIDES[k]) for k in ("Tee", "Long", "Jeans", "Shorts", "Skirt", "Shoes")]
    assert list(maker.HIDES)[:4] == ["Tee", "Long", "Jeans", "Shorts"]
    assert 'Top == TEXT("SummerDress")' in PERSON and "SummerDress" in maker.HIDES["Dress"]
    assert {p for pieces in maker.HIDES.values() for p in pieces} <= set(BOOK["clothes"])
    import player_tailor

    assert set(player_tailor.LIES) - {"Vest"} <= set(BOOK["clothes"]) and set(maker.TIED) <= set(BOOK["hair"])


def test_every_part_has_a_look_and_every_picture_is_made(setup):
    parts = set(re.findall(r"human_[a-z]+", BODY + GLB))
    assert {"human_skin", "human_body", "human_eyes", "human_teeth", "human_lash", "human_fuzz", "human_piece", "human_hair"} == parts
    for part in parts:
        assert f'"{part}": look' in SETUP or f'{{"{part}": ' in SETUP, part
    asked = set(re.findall(r'own\["(\w+)"\]', SETUP)) | set(re.findall(r'mine\["(\w+)"\]', SETUP))
    assert asked <= set(setup.SIZES)
    # Who writes them: the baker (player_body), the painter (player_skin), the tailor (player_wear) and the maker (player_glb).
    assert {"c", "n", "life"} == set(re.findall(r'\("(\w+)", (?:imgs\["\w"\]|li)\)', WEAR))
    assert ".hair.png" in GLB and ".growth.png" in GLB and ".eyes.png" in SKIN and '"teeth_c"' in BODY
    for name in asked - {"c", "n", "life", "hair", "growth", "eyes", "teeth_c"}:
        part, what = name.split("_")
        assert part in ("skin", "body") and re.search(rf"[{{\"_.]{what}\b", SKIN + BODY), name


def test_pieces_get_their_own_cuts(setup):
    assert setup.piece_of("female__BeardShort") == ("female", "BeardShort")
    kinds = {g: {setup.kind_of(p, BOOK) for p in BOOK[g]} for g in ("clothes", "hair", "beards", "brows")}
    assert kinds == {"clothes": {"piece"}, "hair": {"hair"}, "beards": {"fuzz"}, "brows": {"fuzz"}}
    assert {"body", "hair", "fuzz", "piece"} == set(setup.LODS)
    for cuts in setup.LODS.values():
        assert cuts[0] == (1.0, 1.0) and [s for s, _ in cuts] == sorted((s for s, _ in cuts), reverse=True)


def test_no_place_on_a_garment_is_black_for_being_covered(maker, tmp_path, setup):
    np = pytest.importorskip("numpy")
    from PIL import Image

    im = np.full((128, 128, 4), 255, np.uint8)
    im[:, :, 0] = 240
    im[60:70, :, 0] = 0                                                  # (the ring under a collar)
    im[:20, :20, 1] = 90
    file = tmp_path / "female-Tee.life.png"
    Image.fromarray(im).save(file)
    for _ in range(2):                                                   # (made again from the bake, not from itself)
        maker.even_light(file)
        now = np.asarray(Image.open(file))
        assert now[:, :, 0].min() > 225 and (now[:, :, 1:] == im[:, :, 1:]).all()
    assert "lerp(0.55, 1.0" in setup.SHADE_HLSL and "SHADE_HLSL" in SETUP.split("MP_AMBIENT_OCCLUSION")[1]


def cylinder(np, r: float, high: float = 0.5, round_: int = 48, up: int = 40):
    a, y = np.meshgrid(np.arange(round_) * 2 * np.pi / round_, np.linspace(0, high, up))
    out = np.stack([np.sin(a), np.zeros_like(a), np.cos(a)], -1).reshape(-1, 3)
    i = np.arange(round_ * (up - 1))
    j = i - i % round_ + (i + 1) % round_
    return out * r + np.c_[np.zeros(a.size), y.ravel(), np.zeros(a.size)], out, np.concatenate([np.c_[i, j, j + round_], np.c_[i, j + round_, i + round_]])


def test_a_loose_shirt_is_taken_in_and_its_layers_stay_in_order(maker):
    """1.3.0: a T-shirt stood 3 cm off the whole belly, and everybody looked fat in it."""
    np = pytest.importorskip("numpy")
    import player_tailor as tailor

    p, n, tri = cylinder(np, 0.12)
    body = types.SimpleNamespace(p=p, n=n, tri=tri, ids=np.zeros((len(p), 4), int), weights=np.eye(4)[np.zeros(len(p), int)], limb=np.array([0]))
    shirt = np.concatenate([n * 0.150, n * 0.154]) + np.tile(p * [0, 1, 0], (2, 1))        # (a hem: two layers, 3 cm off)
    limbs = np.eye(6)[np.zeros(len(shirt), int)]
    least, most = (np.full(len(shirt), v / 100) for v in tailor.LIES["Tee"])
    off = np.hypot(*tailor.laid(tailor.Skin(body), shirt, limbs, least, most)[:, [0, 2]].T) - 0.12
    inner, outer = off[: len(p)], off[len(p) :]
    assert 0.005 < inner.min() and outer.max() < 0.018 and (outer - inner).min() > 0.001
    assert all(0.4 <= lo < hi <= 1.5 for lo, hi in (tailor.LIES[k] for k in ("Tee", "LongSleeve", "Vest")))


def test_skin_that_was_cut_away_in_sight_is_counted_as_a_hole(maker):
    import shutil

    np = pytest.importorskip("numpy")
    if not shutil.which("cc"):
        pytest.skip("no C compiler")
    import player_fit as fit

    p, n, tri = cylinder(np, 0.10)
    facing = np.einsum("ij,ij->i", np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]), n[tri[:, 0]]) > 0
    assert facing.all()
    s = fit.seen(p, np.array([0, 0.25, 0]), 1.25, (30, 5))
    whole, face, _ = fit.draw(s, tri, 1)
    assert (whole < 9).sum() > 5000 and (face[whole < 9] == 1).all()
    kept, _, _ = fit.draw(s, tri, 1, (p[:, 1] < 0.25).astype(float))
    gone = (whole < 9) & (kept > 9)
    assert 0.35 < gone.sum() / (whole < 9).sum() < 0.65
    _, inside, _ = fit.draw(s, tri[:, ::-1], 0)                            # (turned inside out, one sees its inside)
    assert (inside[whole < 9] == -1).all()


def test_the_game_cuts_skin_and_shades_cloth_as_the_count_has_it(maker, setup):
    """Added up, a top's mask and the trousers' cut the skin at the very hem one looks over."""
    import player_fit as fit

    assert "max(" in told(setup.HIDE_HLSL, "float H", ";") and "dot(" not in setup.HIDE_HLSL and not fit.ADDED
    assert "Side < 0" in setup.PIECE_HLSL and "MaterialExpressionTwoSidedSign" in SETUP
    assert [float(v) for v in re.findall(r"([\d.]+) \* saturate", setup.DEEPER_HLSL)] == [v * 100 for v in fit.DEEPER] and "MP_WORLD_POSITION_OFFSET" in SETUP
    reach = told(HEADER, "static float Reach(", "}")
    assert {k: float(v) for k, v in re.findall(r'TEXT\("(\w+)"\) \? (\.\d+)f', reach)} == {k: v for k, v in fit.LEAN.items() if v < 1}
    assert "FKerbsidePerson::Reach(S.Key, S.Value)" in PERSON
    assert [set(m) for m in fit.MASKS] == [set(maker.HIDES[k]) for k in ("Tee", "Long", "Jeans", "Shorts", "Skirt", "Shoes", "Dress")]


def test_a_hem_beside_the_hips_is_told_from_the_leg_it_hangs_at(maker):
    """Told from the trunk's skin alone, a hand's breadth away there, every hem stood out 5 to 8 cm at the sides."""
    np = pytest.importorskip("numpy")
    import player_tailor as tailor

    trunk, n, tri = cylinder(np, 0.10)
    leg = trunk + np.array([0.17, 0, 0])
    p, limb = np.concatenate([trunk, leg]), np.repeat([0, 1], len(trunk))
    body = types.SimpleNamespace(p=p, n=np.concatenate([n, n]), tri=np.concatenate([tri, tri + len(trunk)]), ids=np.c_[limb, limb], weights=np.tile([1.0, 0.0], (len(p), 1)), limb=np.array([0, 3]))
    at = leg + n * 0.012
    outer = at[:, 0] > 0.20
    assert np.allclose(tailor.Skin(body).hips(at)[2][outer], 0.012, atol=0.002)
    limbs = np.eye(6)[np.zeros(len(at), int)]
    out = tailor.over(tailor.Skin(body), at, limbs, [leg + n * 0.010], 0.0, 0.6, 0.0035)
    assert np.linalg.norm(out - at, axis=1)[outer].max() < 0.006


def test_hair_behind_comes_out_over_the_scalp_in_its_order(monkeypatch):
    """Two haircuts lay inside the skull behind, and the person was bald from there."""
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    import player_glb

    i = np.arange(4000) + 0.5
    turn, up = np.pi * (1 + 5**0.5) * i, 1 - 2 * i / 4000
    n = np.c_[np.cos(turn) * np.sqrt(1 - up**2), up, np.sin(turn) * np.sqrt(1 - up**2)]
    head = np.eye(4)
    head[:3, 3] = (0, 1.63, 0.01)
    body = types.SimpleNamespace(p=n * 0.10 + [0, 1.70, 0.01], n=n, joints={"Head": head})
    back = np.array([0.0, 0.0, -1.0])
    hair = np.array([0, 1.70, 0.01]) + back * np.array([0.085, 0.095, 0.103, 0.13])[:, None]
    far = np.linalg.norm(player_glb.combed_out(body, hair, "Crop") - [0, 1.70, 0.01], axis=1) - 0.10
    assert far.min() > 0.003 and (np.diff(far) > 0).all() and abs(far[-1] - 0.03) < 0.001
    brow = np.array([[0, 1.70, 0.01 + 0.098]])
    assert np.allclose(player_glb.combed_out(body, brow, "Crop"), brow)


def test_the_build_lets_the_shoulders_down():
    np = pytest.importorskip("numpy")
    import player_tailor as tailor

    def at(*v):
        m = np.eye(4)
        m[:3, 3] = v
        return m
    body = types.SimpleNamespace(joints={"LeftArm": at(0.18, 1.45, 0), "LeftForeArm": at(0.33, 1.25, 0), "RightArm": at(-0.18, 1.45, 0), "RightForeArm": at(-0.33, 1.25, 0)})
    p = np.array([[0.19, 1.52, 0], [-0.19, 1.52, 0], [0.04, 1.52, 0], [0.12, 1.30, 0]])
    d = tailor.capped(body, p, 0.70, 0.88)
    assert (d[:2, 1] < -0.015).all() and np.allclose(d[0] * [-1, 1, 1], d[1]) and np.abs(d[2:]).max() < 0.002


def test_a_strap_sewn_on_inside_out_is_turned():
    """The studded strap down each thigh was inside out, and the game drew it black, like a slit in the trousers."""
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    import player_tailor as tailor

    box = np.array([[x, y, z] for x in (0, 0.02) for y in (0, 0.3) for z in (0, 0.002)], float)
    right = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
    sheet = np.array([[1, 0, 0], [1, 1, 0], [1, 0, 1]], float)
    p = np.concatenate([box, box + np.array([0.1, 0, 0]), sheet])
    tri = np.concatenate([right, right[:, ::-1] + 8, [[16, 18, 17]]])
    wrong = tailor.sewn_on_wrong(p, tri)
    assert not wrong[:12].any() and wrong[12:24].all() and not wrong[24]


def test_the_inside_of_cloth_is_no_black(setup):
    assert float(re.search(r"C \* ([\d.]+) : C", setup.PIECE_HLSL)[1]) >= 0.7


def test_a_bow_of_ribbon_looks_the_same_on_both_sides():
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    import player_tailor as tailor

    strip = lambda at, k: np.array([[at + i, at + i + 1, at + i + 2] for i in range(k)])  # noqa: E731
    tri = np.concatenate([strip(0, 10), strip(20, 10)])
    turned = np.zeros(20, bool)
    turned[[3, 4, 5, 15]] = True
    assert tailor.ribbon(tri, turned).tolist() == [True] * 10 + [False] * 10


def test_a_shirt_is_tucked_in_along_the_edge_of_the_band():
    """A waistband dips in front; tucked in at one height all round, the shirt left a strip of the belly bare."""
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    import player_tailor as tailor

    t = np.linspace(-np.pi, np.pi, 400)
    top = 1.04 - 0.03 * (np.cos(t) > 0.5)
    band = np.concatenate([np.c_[np.sin(t) * 0.14, top - d, np.cos(t) * 0.10] for d in (0, 0.02, 0.05)])
    at = tailor.rim([band, band + np.array([0, 0.02, 0])], np.array([[0, 1.0, 0.1], [0, 1.0, -0.1]]), 1.04)
    assert np.allclose(at, [1.01, 1.04], atol=0.002)


def test_the_close_views_hand_the_engine_numbers(tmp_path, monkeypatch):
    """Unreal's LinearColor takes no True or False: the first close views ended there, and only the other Mac could tell."""
    from unittest.mock import MagicMock

    class Colour:                       # (as the engine's: numbers only, and nothing to reckon with)
        def __init__(self, *of):
            assert all(type(v) in (int, float) for v in of), of
            self.r, self.g, self.b = of[:3]

    engine = MagicMock()
    engine.LinearColor = Colour
    mesh = engine.get_editor_subsystem.return_value.spawn_actor_from_class.return_value.skeletal_mesh_component
    mesh.get_material_slot_names.return_value = ["human_piece", "human_lash"]
    monkeypatch.setitem(sys.modules, "unreal", engine)
    monkeypatch.setitem(sys.modules, "player_setup", MagicMock(FOLDER="/Game/Player"))
    (tmp_path / "in").mkdir()
    (tmp_path / "in" / "f.json").write_text(json.dumps({"sex": "female", "skin": "#c08060", "top": "LongSleeve", "bottom": "Skirt", "clip": "Walk", "glasses": True, "hat": True, "beard": "Full", "close": {"waist": [0.6, 0, 40]}}))
    monkeypatch.setenv("KERBSIDE_PEOPLE", str(tmp_path / "in"))
    monkeypatch.setenv("KERBSIDE_PICTURES", str(tmp_path / "out"))
    runpy.run_path(str(ROOT / "tools" / "unreal" / "player_look.py"))
    engine.RenderingLibrary.export_render_target.assert_called_once()
    given = [c.args[1] for c in mesh.create_dynamic_material_instance.return_value.set_vector_parameter_value.call_args_list]
    assert given and all(isinstance(v, Colour) for v in given)


def test_what_is_tucked_in_reaches_as_deep_where_the_band_dips():
    """Cut 5 cm under the band's highest point, the shirt ended at the edge in front, where the band dips by as much: bare belly."""
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    import player_tailor as tailor

    high = np.arange(1.10, 0.90, -0.01)
    p = np.array([[x, y, z] for z in (0.1, -0.1) for y in high for x in (0.0, 0.01)])
    n = len(high) * 2
    tri = np.array([[k + s, k + s + 1, k + s + 2] for s in (0, n) for k in range(n - 2)])
    rim = np.where(p[:, 2] > 0, 0.97, 1.02)
    left = tailor.trimmed(p, tri, rim, np.ones(len(p), bool), 0.05)
    for front, edge in ((True, 0.97), (False, 1.02)):
        low = p[left][(p[left][:, :, 2] > 0).all(1) == front][:, :, 1].min()
        assert 0.045 < edge - low < 0.075


def test_cloth_gets_its_room_at_its_spot_only():
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    import player_tailor as tailor

    at, more, _ = tailor.CHEST
    p = np.array([at, [-at[0], *at[1:]], [0, 1.25, 0.10], [at[0], 1.0, at[2]]])
    assert np.allclose(tailor.room(p, "female Tee"), [more, more, 0, 0], atol=0.01)
    assert not tailor.room(p, "male Tee").any()
