"""The grass editor: a page of sliders on the game's own grass (docs/grass-strands.mjs, GRASS_LOOK).

    python3 tools/dev/grass_tuner/serve.py [port]

The lawn is set; the park's, the meadow's and the wood's grass follow it. Looks only: where grass grows
is not here. Looks are kept outside the repository, in LOOKS: "current" is what the sliders show now.
"""

from __future__ import annotations

import json
import os
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
DOCS = HERE.parents[2] / "docs"
LOOKS = Path.home() / "Library" / "Application Support" / "Kerbside" / "grass-looks.json"
#: The sheet cut from Quixel's scans, where this Mac has it (never in the repository: docs/183). A copy on the
#: Mac: a server the app starts may not read an outside drive, and waited for it without a word.
OWN_SHEET = Path(os.environ.get("KERBSIDE_GRASS_SHEET", LOOKS.with_name("grass-tufts.png")))
FILES = {
    "/": (HERE / "page.html", "text/html; charset=utf-8"),
    "/grass-strands.mjs": (DOCS / "grass-strands.mjs", "text/javascript"),
    "/three.module.min.js": (DOCS / "vendor/three-0.160.0/three.module.min.js", "text/javascript"),
    "/walk.jpg": (DOCS / "textures/near/concrete-color.jpg", "image/jpeg"),
}
#: key, its group, what it says, its ends in words, its least, its most, its step. The game's own setting
#: is GRASS_LOOK's.
SLIDERS = [
    ("bright", "Color", "Shade", "darker", "lighter", 0.4, 1.8, 0.01),
    ("green", "Color", "Green", "browner", "greener", -1.0, 1.0, 0.01),
    ("warm", "Color", "Warmth", "bluer", "yellower", -1.0, 1.0, 0.01),
    ("sat", "Color", "Color strength", "grey", "strong", 0.0, 2.0, 0.01),
    ("contrast", "Strand by strand", "Strand to strand contrast", "all alike", "all different", 0.0, 1.6, 0.01),
    ("dry", "Strand by strand", "Dry, straw-colored strands", "none", "many", -0.65, 0.65, 0.01),
    ("patch", "Strand by strand", "Green and dry patches", "even all over", "patchy", 0.0, 2.5, 0.01),
    ("full", "Fullness", "Fullness", "thin", "thick", 0.25, 1.6, 0.01),
    ("wide", "Fullness", "Strand width", "fine", "broad", 0.4, 2.2, 0.01),
    ("long", "Shape", "Length", "short", "long", 0.3, 3.0, 0.01),
    ("even", "Shape", "Uneven heights", "freshly cut", "ragged", 0.0, 4.0, 0.01),
    ("lean", "Shape", "Lean", "upright", "leaning", 0.0, 2.5, 0.01),
    ("droop", "Shape", "Droop at the tips", "stiff", "drooping", 0.0, 6.0, 0.01),
    ("tip", "Light and depth", "Light at the tips", "dull", "bright", 0.6, 2.2, 0.01),
    ("root", "Light and depth", "Shade between strands", "dark", "light", 0.05, 1.2, 0.01),
    ("floor", "Light and depth", "Shade at the ground", "dark", "light", 0.05, 1.3, 0.01),
]
KEYS = {s[0]: s for s in SLIDERS}


def game() -> dict:
    """GRASS_LOOK as the game has it now."""
    text = re.search(r"GRASS_LOOK=Object\.freeze\(\{([^}]*)\}\)", (DOCS / "grass-strands.mjs").read_text())[1]
    return {k: float(v) for k, v in (pair.split(":") for pair in text.split(","))}


def page_data() -> dict:
    now = game()
    if set(now) != set(KEYS):
        raise SystemExit(f"the sliders and GRASS_LOOK differ: {set(now) ^ set(KEYS)}")
    names = ("key", "group", "label", "low", "high", "min", "max", "step")
    return {"sliders": [dict(zip(names, s, strict=True)) | {"game": now[s[0]]} for s in SLIDERS], "looks": looks(), "scanned": OWN_SHEET.exists()}


def looks() -> dict:
    return json.loads(LOOKS.read_text()) if LOOKS.exists() else {}


def cleaned(values: dict) -> dict:
    """Only sliders there are, inside their ends: nothing else can be saved as a look."""
    return {k: min(max(float(v), KEYS[k][5]), KEYS[k][6]) for k, v in values.items() if k in KEYS}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args) -> None:
        pass

    def send(self, body: bytes, kind: str, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        path = self.path.split("?")[0]
        if path in FILES:
            file, kind = FILES[path]
            self.send(file.read_bytes(), kind)
        elif path == "/tufts.png":
            self.send((OWN_SHEET if OWN_SHEET.exists() else DOCS / "textures/grass/tufts.png").read_bytes(), "image/png")
        elif path == "/data":
            self.send(json.dumps(page_data()).encode(), "application/json")
        else:
            self.send(b"not here", "text/plain", 404)

    def do_POST(self) -> None:
        if self.path != "/look" or self.headers.get("Content-Type") != "application/json":
            return self.send(b"not here", "text/plain", 404)
        sent = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 100_000)))
        name, kept = str(sent["name"])[:40], looks()
        if sent.get("values") is None:
            kept.pop(name, None)
        else:
            kept[name] = {"values": cleaned(sent["values"])}
        LOOKS.parent.mkdir(parents=True, exist_ok=True)
        part = LOOKS.with_suffix(".part")
        part.write_text(json.dumps(kept, indent=1))
        part.replace(LOOKS)
        self.send(json.dumps(kept).encode(), "application/json")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8799
    page_data()
    print(f"http://127.0.0.1:{port}/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
