"""A finished Unreal city's looks and grass squares, brought up to docs/183 where they stand."""

import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import refresh_looks  # noqa: E402
import rekind_sods  # noqa: E402
import skins  # noqa: E402

TABLE = refresh_looks.table()


def test_every_skin_has_pictures_and_numbers():
    for name, spec in TABLE["specs"].items():
        made = skins.parameters({"relief": spec})
        assert made and made["Fin"][0] > 0, name
        for folder, file in (made["colour"], made["relief"]):
            assert (skins.folders()[folder] / file).exists(), (name, file)


def test_a_wall_keeps_its_pattern_and_gains_its_weather():
    new = refresh_looks.becomes("MI_KerbsideSkin2_000000000000", "T_ph_concrete_cast_nh", "kx_731de973781c7477", 0.8, TABLE)
    assert new["spec"]["pattern"] == "ph-concrete-cast" and new["spec"]["finish"]["bump"] == 0.9
    plain = refresh_looks.becomes("MI_KerbsideSkin2_000000000000", "T_stucco_smooth_nh", None, 1, TABLE)
    assert plain["spec"]["pattern"] == "stucco-smooth" and plain["spec"]["finish"]["bump"] == 0.7


def test_boards_that_have_gone_become_planks_and_both_designs_are_used():
    got = {refresh_looks.becomes(f"MI_KerbsideSkin2_{k:012x}", "T_ph_siding_lap_nh", None, 1, TABLE)["spec"]["pattern"] for k in range(60)}
    assert {"plank-cove", "plank-bevel", "plank-square"} <= got
    assert refresh_looks.becomes("a", "T_ph_siding_lap_nh", None, 1, TABLE) == refresh_looks.becomes("a", "T_ph_siding_lap_nh", None, 1, TABLE)


def test_painted_brick_is_told_from_bare():
    of = lambda shade: refresh_looks.becomes("x", "T_ph_brick_red_nh", None, shade, TABLE)["spec"]["finish"]["wear"]  # noqa: E731
    assert of(1.0) == 0 and of(0.25) > 0


def test_a_pitched_roof_is_known_by_its_picture_and_a_flat_one_left_alone():
    picture = next(k for k, r in TABLE["roofs"].items() if r["spec"].startswith("roof tile"))
    roof = refresh_looks.becomes("x", None, picture, 1, TABLE)
    assert roof["spec"]["pattern"] == "ph-roof-clay" and roof["spec"]["roof"] and 0.4 < roof["mean"][0] < 0.7
    assert refresh_looks.becomes("x", None, "kx_a23793cf11ec347e", 1, TABLE) is None
    assert refresh_looks.becomes("x", "T_metal_normal", None, 1, TABLE) is None


def test_a_landmarks_roof_is_weathered_and_laid_on_as_it_was():
    slate = refresh_looks.becomes("x", "T_ph_roof_slate_nh", None, 0.75, TABLE)
    assert slate["same"] and slate["spec"]["pattern"] == "ph-roof-slate" and slate["spec"]["finish"]["wear"] == 0


def test_swards_are_the_pages():
    words = (ROOT / "docs/grass-strands.mjs").read_text()
    for name, (cover, length, kind) in rekind_sods.SWARD.items():
        c, n, k = re.search(name + r":\{cover:([\d.]+),len:([\d.]+),kind:(\d)\}", words).groups()
        assert (float(c), float(n), int(k)) == (cover, length, kind)
    assert f"KIND_STEP = {rekind_sods.KIND_STEP};" in (ROOT / "tools/unreal/grass_sods.mjs").read_text()


def test_squares_are_read_out_of_a_map_and_told_their_kind():
    row = lambda i, j, cover=255: struct.pack("<hhfHbbBBbB", i, j, 5.0, 0xFFFF, 1, -2, cover, 60, 0, 0)  # noqa: E731
    rows = b"".join([row(0, 0), row(1, 0), row(30, 0), row(31, 0, 71)])
    actor = b"\x00KerbsideGrassField\x07" + struct.pack("<i", len(rows)) + rows + b"tail" * 9
    assert rekind_sods.packed(actor) == rows
    made, seen = rekind_sods.rekind(rows, [[(-1, -1), (5, -1), (5, 5), (-1, 5)]])
    assert dict(seen) == {"park": 2, "lawn": 1, "forest": 1} and len(made) == len(rows)
    for k in range(4):
        assert made[k * 16:k * 16 + 12] == rows[k * 16:k * 16 + 12]
    assert [struct.unpack_from("<BBb", made, k * 16 + 12) for k in range(4)] == [(255, 52, 30), (255, 52, 30), (255, 30, 0), (219, 150, 90)]


def test_every_floor_wood_of_the_page_is_laid_in_boards():
    """The four woods have the page's own board sizes, and the shader's braces are whole (docs/210)."""
    import re as _re

    import surfaces_setup as surfaces
    page = (ROOT / "docs/floor-finish.mjs").read_text()
    sizes = {(float(a), float(b), float(c)) for a, b, c in _re.findall(r'kind: "boards".*?board: \[([\d.]+), ([\d.]+)\], grain: ([\d.]+)', page)}
    assert {row[:3] for row in surfaces.WOODS.values()} == sizes and len(sizes) == 4
    code = surfaces.BOARDS_HLSL
    assert code.count("{") == code.count("}") and code.count("(") == code.count(")") and "{{" not in code
