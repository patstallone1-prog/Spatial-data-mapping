"""One way to ask a vision model about a roof, three things behind it: NVIDIA's trial service, an open model on a
Kaggle GPU (answers in batches, see kaggle_read.py), and a stand-in that proves the machinery and reads nothing.

NVIDIA API Trial Terms of Service, version of 19 September 2025, read on 2026-12-23:
- 1.2: "limited trial purposes only and without use of the API Service or Generated Content in production";
  1.4: without a subscription, "internal testing and evaluation purposes" only.
- 2.2: we must hold the rights to what is sent (the crops are CC0 and public domain). 2.6(a), 4.3: no personal data.
- 3.3: what is sent and answered may be used to improve NVIDIA's products.
- The terms give no number for the request rate, and the answers carry no limit headers.
So NVIDIA may compare models on the hand-checked roofs, TRIAL_CALLS in all at RATE_PER_MIN, counted in a ledger on
disk that outlives the process. It never reads districts for the game unless the owner's file LONG_RUN_OK is there.

What came of it, 24 December 2026:
- NVIDIA: not available for pictures. Text was answered in a second, but every call with a picture (seven models, 23:06
  to 01:30) ended in http 503 or a timeout, and one model in http 404. 31 of the 600 calls were used.
- Qwen4-35B-A3B on Kaggle, 40 random roofs: exact shape 25 of 40 without thinking and 28 with a little, against 34 for
  the measurement. Share of found things that are real, measured / kept by the model (little thinking): railings 26 / 36 %,
  patches 8 / 11 %, decks 50 / 57 %, raised boxes 72 / 74 %, vents 65 / 64 %. It keeps nearly everything it is shown.
  8 and 27 seconds a roof on two T4s. Not worth a run, so no roof in roofs.json.gz was read by a model.
"""

from __future__ import annotations

import base64
import json
import time
from pathlib import Path

URL = "https://integrate.api.nvidia.com/v1"
KEY = Path.home() / ".kerbside-keys" / "roof.key"
RATE_PER_MIN = 10
TRIAL_CALLS = 600
LONG_RUN_OK = "nvidia-long-run.ok"
AGENT = "asset-fetch/1.0"


class Wait(Exception):
    """Come back later: too many requests, or the far side is down."""

    def __init__(self, why: str, seconds: float | None = None):
        super().__init__(why)
        self.seconds = seconds


class Refused(Exception):
    """Asking again will not help: a bad key, an unknown model, or no calls left."""


class Ledger:
    """Counts calls on disk, before they are made, so a crash can only over-count."""

    def __init__(self, path: Path, most: int = TRIAL_CALLS):
        self.path, self.most = Path(path), most

    def used(self) -> int:
        return len(self.path.read_text().splitlines()) if self.path.exists() else 0

    def take(self, what: str) -> None:
        if self.used() >= self.most:
            raise Refused(f"the {self.most} trial calls are used up")
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a") as f:
            f.write(json.dumps({"at": time.strftime("%FT%TZ", time.gmtime()), "for": what}) + "\n")


class Nvidia:
    name = "nvidia"

    def __init__(self, model: str, ledger: Ledger, effort: str | None = None, url: str = URL, key: Path = KEY,
                 rate: float = RATE_PER_MIN, timeout: float = 240, max_tokens: int = 8000):
        self.model, self.ledger, self.effort, self.url, self.key = model, ledger, effort, url.rstrip("/"), key
        self.gap, self.last, self.timeout, self.max_tokens = 60.0 / rate, 0.0, timeout, max_tokens

    @staticmethod
    def ready(key: Path = KEY) -> bool:
        try:
            return key.stat().st_size > 20
        except OSError:
            return False

    def _post(self, body: dict, what: str) -> dict:
        import requests

        pause = self.last + self.gap - time.monotonic()
        if pause > 0:
            time.sleep(pause)
        self.ledger.take(what)
        self.last = time.monotonic()
        try:
            r = requests.post(f"{self.url}/chat/completions", json=body, timeout=self.timeout, headers={
                "Authorization": "Bearer " + self.key.read_text().strip(), "Accept": "application/json", "User-Agent": AGENT})
        except requests.RequestException as exc:
            raise Wait(f"network: {type(exc).__name__}") from None
        if r.status_code in (401, 403, 404, 410):
            raise Refused(f"http {r.status_code}")
        if r.status_code in (408, 409, 425, 429) or r.status_code >= 500:
            raise Wait(f"http {r.status_code}", retry_after(r.headers.get("Retry-After")))
        if r.status_code != 200:   # the far side's words may repeat the request: keep the number only
            raise ValueError(f"http {r.status_code}")
        return r.json()

    def check(self) -> str:
        got = self._post({"model": self.model, "messages": [{"role": "user", "content": "Answer with the word ok."}], "max_tokens": 400}, "check")
        return (got["choices"][0]["message"].get("content") or "").strip()[:40]

    def ask(self, pictures: list[bytes], text: str, name: str = "") -> dict:
        body = {"model": self.model, "max_tokens": self.max_tokens, "temperature": 0.2, "messages": [message(pictures, text)]}
        if self.effort:
            body["reasoning_effort"] = self.effort
        began = time.monotonic()
        got = self._post(body, f"{self.model} {name}")
        choice = got["choices"][0]
        return {"text": choice["message"].get("content") or "", "finish": choice.get("finish_reason"),
                "seconds": round(time.monotonic() - began, 2), "usage": got.get("usage") or {}, "model": self.model}


class StandIn:
    """Answers from the question itself, always the first choice. Its answers are worth nothing and say so."""

    name = "stand-in"
    model = "stand-in (not a reader)"

    def __init__(self, seconds: float = 0.0, trouble: list | None = None):
        self.seconds, self.trouble = seconds, trouble or []

    def check(self) -> str:
        return "ok"

    def ask(self, pictures: list[bytes], text: str, name: str = "") -> dict:
        time.sleep(self.seconds)
        if self.trouble:
            exc = self.trouble.pop(0)
            if exc:
                raise exc
        shape = next((line[2:].split(":")[0] for line in text.splitlines() if line.startswith("- ")), "none_fits")
        return {"text": json.dumps({"shape": shape, "covering": "cannot_tell", "things": {}}), "finish": "stop",
                "seconds": self.seconds, "usage": {}, "model": self.model}


def message(pictures: list[bytes], text: str) -> dict:
    return {"role": "user", "content": [
        *({"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(p).decode()}} for p in pictures),
        {"type": "text", "text": text}]}


def retry_after(value: str | None) -> float | None:
    """Seconds from a Retry-After header, given as a number or a date; at most an hour."""
    if not value:
        return None
    try:
        return min(3600.0, max(1.0, float(value)))
    except ValueError:
        from email.utils import parsedate_to_datetime
        try:
            return min(3600.0, max(1.0, parsedate_to_datetime(value).timestamp() - time.time()))
        except (TypeError, ValueError):
            return None
