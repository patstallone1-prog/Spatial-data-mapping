"""The block sides where a street tree leaves less of the sidewalk than the rules ask (docs/170).

    python3 tools/dev/tree_lines_report.py <tree-lines.json> docs/170a-narrow-sidewalks.md

``tree-lines.json`` is what the page's ``kerbsideTreeLines()`` gives; the Unreal export writes it beside its tiles.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

#: 36 in (2010 ADA Standards 403.5.1), 48 in (San Francisco Public Works), 80 in (307.4), in metres; and the
#: height the Unreal city lifts a crown to and the least tree it lifts (tools/unreal/tree_crowns.mjs).
ADA_M, SF_M, HEAD_M, LIFTED_LEAST_M = 0.9144, 1.2192, 2.032, 3.4


def inches(m: float | None) -> str:
    return "not known" if m is None else f"{m / 0.0254:.0f} in"


#: The Marina tiles the Unreal city is built of, in the page's metres (x east, z south).
MARINA = (-2250, -1250, -1000, -250)


def blocks(data: dict) -> list[dict]:
    """The block sides with a tree against a width rule, the tightest first."""
    out = []
    for b in data["blocks"]:
        tight = sorted((t for t in b["trees"] if t["path_m"] is not None and 0 < t["path_m"] < SF_M - 1e-6), key=lambda t: t["path_m"])
        if tight:
            t = tight[0]
            here = MARINA[0] <= t["x"] < MARINA[1] and MARINA[2] <= t["z"] < MARINA[3]
            out.append({**b, "tight": tight, "least": t["path_m"], "marina": here, "ada": sum(q["path_m"] < ADA_M - 1e-6 for q in tight)})
    return sorted(out, key=lambda b: b["least"])


def table(found: list[dict]) -> list[str]:
    lines = ["| Street | Tightest | Trees under 48 in | Under 36 in | Where the tightest stands | City tree number |", "|---|---|---|---|---|---|"]
    for b in found:
        t = b["tight"][0]
        street = "an unnamed lane" if str(b["street"]).isdigit() else b["street"]
        lines.append(f"| {street} | {inches(t['path_m'])} | {len(b['tight'])} of {len(b['trees'])} | {b['ada'] or 'none'} | {t['at'][1]:.5f}, {t['at'][0]:.5f} | {t['id'] or 'none'} |")
    return lines


def report(data: dict) -> str:
    found, trees = blocks(data), [t for b in data["blocks"] for t in b["trees"]]
    past = sum(t["path_m"] is not None and t["path_m"] <= 0 for t in trees)
    known = sum(t["path_m"] is not None for t in trees) - past
    marina, rest = [b for b in found if b["marina"]], [b for b in found if not b["marina"]]
    say = lambda list_: f"**{len(list_)} block sides**, {sum(len(b['tight']) for b in list_)} trees under 48 inches, {sum(b['ada'] for b in list_)} of them under 36"
    return "\n".join([
        "# 170a: block sides where a street tree leaves too little sidewalk", "",
        "Made by `tools/dev/tree_lines_report.py` from the sidewalks as this city draws them, not from a survey: a",
        "row here means \"look at this block\", not \"this block breaks the law\". The rules are in docs/170.", "",
        f"- {len(data['blocks'])} block sides, {len(trees)} trees by a kerb; the clear path could be measured at {known}.",
        f"- {past} more stand past the edge of the sidewalk drawn here, so they say nothing of its width; they are not listed.",
        f"- In the Marina: {say(marina)}.", f"- Elsewhere: {say(rest)}.", "",
        "## The Marina", "", *table(marina), "", "## Elsewhere in the city", "", *table(rest)]) + "\n"


if __name__ == "__main__":
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    target.write_text(report(json.loads(source.read_text())))
    print(target)
