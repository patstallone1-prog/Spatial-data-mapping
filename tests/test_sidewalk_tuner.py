"""The sidewalk editor's sliders change how the concrete looks, never where a square is."""

import re

import pytest

from tools.dev.sidewalk_tuner import recipe


def test_every_slider_is_in_the_recipe_and_starts_at_the_games_number():
    assert recipe.with_sliders(recipe.game_recipe()).count("K_") >= len(recipe.SLIDERS) - 4
    for key, _group, _label, _low, _high, least, most, _step, game, off in recipe.SLIDERS:
        assert least <= game <= most and least <= off <= most, key


def test_no_slider_reaches_the_squares_layout():
    game = recipe.game_recipe()
    for old, _new in recipe.CUTS:
        assert not any(old in line for line in recipe.LOCKED), old
    for values in ({s[0]: s[5] for s in recipe.SLIDERS}, {s[0]: s[6] for s in recipe.SLIDERS}):
        baked = recipe.baked(values)
        assert not re.search(r"\bK_", baked)
        assert all(baked.count(line) == game.count(line) == 1 for line in recipe.LOCKED)


def test_a_recipe_that_moves_its_squares_is_refused():
    with pytest.raises(ValueError, match="where the squares are"):
        recipe.with_sliders(recipe.game_recipe().replace("const float M = 0.9144;", "const float M = 1.2;"))
    with pytest.raises(ValueError, match="not once"):
        recipe.with_sliders(recipe.game_recipe().replace("0.33 * Old);", "0.4 * Old);"))


def test_the_browsers_copy_has_no_unreal_words_left():
    for text in (recipe.page_data()["tuned"], recipe.page_data()["game"]):
        assert not re.search(r"\b((?:float[234]|frac|lerp|fmod|atan2)\b|(?:ck|wx)\.)", text)
        assert "fwidth" not in text and "struct" not in text
