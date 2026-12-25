"""The recorded lines as Unreal takes them (tools/npc-voices/publish.py)."""

from __future__ import annotations

import importlib.util
import json
import wave
from pathlib import Path

import numpy as np
import pytest

PATH = Path(__file__).resolve().parents[1] / "tools/npc-voices/publish.py"
spec = importlib.util.spec_from_file_location("npc_voice_publish", PATH)
publish = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publish)


def back(code: np.ndarray) -> np.ndarray:
    """Mu-law read as KerbsidePlay.cpp reads it."""
    u = ~code & 0xFF
    size = (((u & 0x0F) << 3) + 0x84) << ((u >> 4) & 7)
    return np.where(u & 0x80, 0x84 - size, size - 0x84)


def test_a_sample_comes_back_within_one_part_in_thirty() -> None:
    x = np.array([0, 1, -1, 100, -100, 5000, -5000, 32767, -32768], dtype=np.int16)
    y = back(np.frombuffer(publish.mulaw(x), dtype=np.uint8).astype(np.int32))
    assert np.all(np.abs(y - x.astype(np.int32)) <= np.maximum(8, np.abs(x.astype(np.int32)) / 30))


def test_a_pack_is_its_lines_where_the_index_says(tmp_path: Path) -> None:
    for name, n in (("a", 2400), ("b", 1200)):
        path = tmp_path / "v" / f"{name}.wav"
        path.parent.mkdir(exist_ok=True)
        with wave.open(str(path), "wb") as f:
            f.setparams((1, 2, publish.RATE, 0, "NONE", ""))
            f.writeframes(np.full(n, 1000, dtype="<i2").tobytes())
    pack = {"name": "p", "voice": "v", "ids": ["a", "b"], "at": [0, 0.1, 0.25, 0.05]}
    assert len(publish.ul_pack(pack, tmp_path)) == 2400 + 1200 + 2 * publish.GAP
    with pytest.raises(ValueError, match="starts at"):
        publish.ul_pack({**pack, "at": [0, 0.1, 0.3, 0.05]}, tmp_path)


def test_what_is_recorded_and_not_published_waits_by_voice() -> None:
    recorded = [{"voice": "a", "ids": ["1", "2"]}, {"voice": "b", "ids": ["1"]}]
    assert publish.waiting(recorded, [{"voice": "a", "ids": ["1"]}]) == {"1": ["b"], "2": ["a"]}
    assert publish.waiting(recorded, recorded) == {}


def test_a_large_index_is_split_and_the_waiting_list_is_left_alone(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path, waits = tmp_path / "npc-voices.json", tmp_path / "npc-voices-waiting.json"
    waits.write_text("{}")
    (tmp_path / "npc-voices-7.json").write_text("{}")
    packs = [{"name": f"p{n}", "ids": ["x" * 90]} for n in range(9)]
    monkeypatch.setattr(publish, "LARGEST", 100)
    publish.write_index({"base": "b", "packs": packs}, path)
    assert json.loads(path.read_text())["parts"] == ["npc-voices-0.json"]
    assert publish.packs_of(path) == packs
    assert waits.exists() and not (tmp_path / "npc-voices-7.json").exists()
