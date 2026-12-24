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


def blocks(data: dict) -> list[dict]:
    """The block sides with a tree against a width rule, the tightest first."""
    out = []
    for b in data["blocks"]:
        tight = sorted((t for t in b["trees"] if t["path_m"] is not None and t["path_m"] < SF_M - 1e-6), key=lambda t: t["path_m"])
        if tight:
            out.append({**b, "tight": tight, "least": tight[0]["path_m"], "ada": sum(t["path_m"] < ADA_M - 1e-6 for t in tight)})
    return sorted(out, key=lambda b: b["least"])


def report(data: dict) -> str:
    found, trees = blocks(data), [t for b in data["blocks"] for t in b["trees"]]
    known = [t for t in trees if t["path_m"] is not None]
    lines = [
        "# 170a: block sides where a street tree leaves too little sidewalk", "",
        "Made by `tools/dev/tree_lines_report.py` from the sidewalks as this city draws them, not from a survey: a",
        "row here means \"look at this block\", not \"this block breaks the law\". The rules are in docs/170.", "",
        f"- {len(data['blocks'])} block sides, {len(trees)} trees by a kerb; the clear path could be measured at {len(known)}.",
        f"- **{len(found)} block sides** have a tree leaving less than San Francisco's 48 inches ({sum(len(b['tight']) for b in found)} trees).",
        f"- **{sum(b['ada'] > 0 for b in found)} of them** have one leaving less than the ADA's 36 inches ({sum(b['ada'] for b in found)} trees).", "",
        "| Street | Tightest | Trees under 48 in | Under 36 in | Where the tightest stands | City tree number |", "|---|---|---|---|---|---|"]
    for b in found:
        t = b["tight"][0]
        lines.append(f"| {b['street']} | {inches(t['path_m'])} | {len(b['tight'])} of {len(b['trees'])} | {b['ada'] or 'none'} | {t['at'][1]:.5f}, {t['at'][0]:.5f} | {t['id'] or 'none'} |")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    target.write_text(report(json.loads(source.read_text())))
    print(target)
