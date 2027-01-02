#!/usr/bin/env python3
"""What is said about the racing club, recorded in the voices there are (docs/222-racing.md, docs/185-invented-voices.md).

    python3 tools/race/record.py send <folder> <name> <refs name>     the lines sent to Kaggle (a quarter of an hour of one card)
    python3 tools/race/record.py fetch <folder> <name>                packs and the log brought to <folder>/<name>

``refs name`` is the kernel that holds the people's own clips (qwen_kaggle.py people). Nothing here is added to the script's own recordings.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "npc-voices"))

import qwen_kaggle as kaggle  # noqa: E402


def lines() -> list[dict]:
    """Every line in every voice that says it: the founder's in his, yours in both."""
    words = json.loads((ROOT / "docs" / "city" / "race-words.json").read_text(encoding="utf-8"))
    who = {"founder": [words["voice"]], "you": ["player_f", "player_m"]}
    return [
        {"voice": voice, "id": line["id"], "text": line["t"], "moment": line["m"], "pack": "race", "pass": 1}
        for side, voices in who.items()
        for group in words[side].values()
        for line in group
        for voice in voices
    ]


if __name__ == "__main__":
    do, folder, name, *rest = sys.argv[1:]
    if do == "send":
        jobs = lines()
        print(len(jobs), "clips")
        # (Each said several times over and the take kept that is most surely that person's.)
        tries = [{**job, "tries": 5, "like": 0} for job in jobs]
        kaggle.push(Path(folder), name, "better", {"AT/jobs.json": json.dumps(tries, ensure_ascii=False)}, 1500, rest[:1])
    else:
        kaggle.fetch(Path(folder), name)
