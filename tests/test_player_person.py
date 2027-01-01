"""The one player a person makes: what the editor offers, what the book (player.json) makes, and what the game puts on are the same things.

A name that is on one side only is a slider that moves nothing, or a piece that is chosen and never seen."""

import json
import re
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
    assert set(maker.SLIMMER) | set(maker.COLLARS) <= set(BOOK["clothes"]) and set(maker.TIED) <= set(BOOK["hair"])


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


def test_a_shirts_cloth_stays_behind_its_rib(maker):
    """Two layers of one garment, the under one baked as covered: it goes back behind the other, also where it had come through."""
    np = pytest.importorskip("numpy")
    x, y = (v.ravel() for v in np.meshgrid(np.arange(6) * 0.01, np.arange(6) * 0.01))
    sheet = lambda z: np.c_[x, y, z]  # noqa: E731
    faces = np.array([t for r in range(5) for c in range(5) for t in ((r * 6 + c, r * 6 + c + 1, r * 6 + c + 7), (r * 6 + c, r * 6 + c + 7, r * 6 + c + 6))])
    under = np.where(np.arange(36) % 2, 0.0005, -0.0005)                # (in front here, behind there)
    p = np.r_[sheet(under), sheet(np.zeros(36))]
    now = maker.apart(p, np.tile([0.0, 0, 1], (72, 1)), np.r_[faces, faces + 36], np.arange(72) < 36)
    assert np.allclose(now[36:], p[36:])                                # the rib is where it was
    assert (now[:36, 2] < -0.003).all() and np.allclose(now[:36, :2], p[:36, :2])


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
