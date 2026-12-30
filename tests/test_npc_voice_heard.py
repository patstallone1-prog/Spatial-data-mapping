"""The recorder's ear for words (tools/npc-voices/heard.py): by sound, and still strict."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "npc-voices"))
from heard import allowed, wrong


def passes(want, heard):
    return wrong(want, heard) <= allowed(len(want.split()))


@pytest.mark.parametrize("want, heard", [
    ("Deliveries cost fifteen. Flat rate.", "Deliveries cost 15 flat rate."), ("Twelve fifty, cash.", "1250 cash."), ("Forty-five hundred, cash.", "4,500 cash."),
    ("Two hundred and twenty-five, cash.", "$225 cash"[1:]), ("Karl. It's called Karl.", "Carl, it's called Carl."), ("Socks on, dammit.", "Socks on, damn it."),
    ("Should've called ahead.", "should have called ahead."), ("Here. Count it on dry land.", "Here. Counted on dry land."), ("Twenty-one? Proof.", "21 proof"), ("Ow!", "Oh!"), ("Ohh.", "Oh."), ("Aah!", "Ah!"),
])
def test_right_however_it_is_spelt(want, heard):
    assert passes(want, heard)


@pytest.mark.parametrize("want, heard", [
    ("I'll kill you", "I'll call you"), ("Leave me alone", "Leave him alone"), ("Take the bag.", "Take the bus."), ("Get out", "Got it"), ("Yes.", "No."), ("Ow!", "No."),
    ("Fifteen, cash.", "50 cash."), ("Not in here.", ""), ("I was in line.", "I was in line. I was in line."),
])
def test_other_words_are_wrong(want, heard):
    assert not passes(want, heard)


def test_the_last_sound_of_a_word_is_not_cut():
    np = pytest.importorskip("numpy")
    pytest.importorskip("soundfile")
    from voice import rings_out
    word = [.5] * 20 + [.01] * 9 + [.3] * 8 + [.01] * 40
    assert rings_out(np.array(word), .05, 18) == 37, "a t: silence, then its sound"
    assert rings_out(np.array([.5] * 20 + [.01] * 40 + [.4] * 20), .05, 18) == 20, "what comes long after is not of the word"
    assert rings_out(np.array([.5] * 300), .05, 18) == 108, "nor does it ring for ever"
