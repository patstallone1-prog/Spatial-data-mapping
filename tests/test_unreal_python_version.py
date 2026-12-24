"""Unreal 5.8 runs its scripts with Python 3.11: what is newer than that stops an import half way."""

import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
FILES = sorted((ROOT / "tools/unreal").glob("*.py"))


def test_unreals_python_can_read_every_script():
    assert len(FILES) > 20
    if sys.version_info < (3, 12):
        for path in FILES:
            compile(path.read_text(), str(path), "exec")
        return
    beside = Path(sys.executable).parent / "ruff"
    ruff = str(beside) if beside.exists() else shutil.which("ruff")
    if not ruff:
        pytest.skip("this Python is newer than Unreal's, and there is no ruff to ask")
    run = subprocess.run([ruff, "check", "--isolated", "--target-version", "py311", "--select", "E9", *map(str, FILES)],
                         capture_output=True, text=True, check=False)
    assert run.returncode == 0, run.stdout[-2000:]
