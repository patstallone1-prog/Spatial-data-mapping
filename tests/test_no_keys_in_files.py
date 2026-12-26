"""No key in a file of the repository, which is public, and none in what a failed request is told as."""

import re
import subprocess
from pathlib import Path

import pytest

from smc.imagery.http import PermanentError, TransientError, without_keys

ROOT = Path(__file__).resolve().parents[1]
SHAPES = (
    r"MLY(\||%7C)[0-9]{8,}(\||%7C)[0-9a-f]{16,}",  # Mapillary
    r"access_token=[A-Za-z0-9%|_.-]{20,}",
    r"gh[pousr]_[A-Za-z0-9]{30,}",
    r"github_pat_[A-Za-z0-9_]{40,}",
    r"nvapi-[A-Za-z0-9_-]{40,}",
    r"sk-ant-[A-Za-z0-9-]{30,}",
    r"hf_[A-Za-z0-9]{32,}",
    r"sb_secret_[A-Za-z0-9_-]{20,}",
)


def test_no_file_of_the_repository_holds_a_key():
    found = subprocess.run(["git", "grep", "-lIE", "|".join(SHAPES), "--", ".", ":!tests/test_no_keys_in_files.py"], cwd=ROOT, capture_output=True, text=True)
    assert found.returncode in (0, 1), found.stderr
    # (The names only: a failing test's words are published too.)
    assert not found.stdout.split(), f"a key in {found.stdout.split()}"


def test_what_failed_is_told_without_the_key():
    url = "https://example.org/images?access_token=MLY%7C123%7Cabc&fields=id"
    assert without_keys(url) == "https://example.org/images?access_token=...&fields=id"
    source = (ROOT / "src/smc/imagery/http.py").read_text()
    for raised in re.findall(r"raise (?:Permanent|Transient)Error\((.*)\)", source):
        assert "without_keys" in raised, raised


@pytest.mark.parametrize("kind", [PermanentError, TransientError])
def test_the_errors_are_errors(kind):
    assert issubclass(kind, RuntimeError)
