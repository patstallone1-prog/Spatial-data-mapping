"""The sidewalk editor: a page of sliders on the game's own sidewalk recipe (recipe.py).

    python3 tools/dev/sidewalk_tuner/serve.py [port]

Looks are kept outside the repository, in LOOKS: "current" is what the sliders show now.
"""

from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import recipe  # noqa: E402

TEXTURES = HERE.parents[2] / "docs" / "textures" / "near"
LOOKS = Path.home() / "Library" / "Application Support" / "Kerbside" / "sidewalk-looks.json"
KEYS = {s[0]: s for s in recipe.SLIDERS}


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
        if path == "/":
            self.send((HERE / "page.html").read_bytes(), "text/html; charset=utf-8")
        elif path == "/data":
            self.send(json.dumps(recipe.page_data() | {"looks": looks()}).encode(), "application/json")
        elif path.startswith("/tex/") and path[5:] in {p.name for p in TEXTURES.glob("*.jpg")}:
            self.send((TEXTURES / path[5:]).read_bytes(), "image/jpeg")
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
            kept[name] = {"values": cleaned(sent["values"]), "off": [g for g in sent.get("off", []) if g in {s[1] for s in recipe.SLIDERS}]}
        LOOKS.parent.mkdir(parents=True, exist_ok=True)
        part = LOOKS.with_suffix(".part")
        part.write_text(json.dumps(kept, indent=1))
        part.replace(LOOKS)
        self.send(json.dumps(kept).encode(), "application/json")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8798
    recipe.page_data()
    print(f"http://127.0.0.1:{port}/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
