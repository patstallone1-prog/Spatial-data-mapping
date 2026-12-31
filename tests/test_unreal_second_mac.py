"""tools/unreal/second_mac.sh with a stand-in for Unreal: a good import is packed, a failed one leaves the project as it was."""

import os
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path

import pytest

TOOLS = Path(__file__).parents[1] / "tools/unreal"
FAKE = r"""#!/bin/bash
C="$(dirname "$1")/Content"; A="$C/__ExternalActors__/KerbsideRuntime/Maps/City_r1223d/0/A"; T="$C/KerbsideRuntime/Tiles/City_r1223d/tile_1_1_x1"
[ -e "$C/../no-memory" ] && { rm "$A/1.uasset"; exec sleep 60; }
for a in "$@"; do case "$a" in -abslog=*) [ -e "$C/../no-doors" ] || echo 'KERBSIDE STANDS {}' > "${a#-abslog=}"; exit 0;; esac; done
rm "$A/1.uasset"; [ -e "$C/../no-import" ] && exit 1
echo new > "$A/N.uasset"; mkdir -p "$T"; echo m > "$T/a.uasset"; echo again > "$C/KerbsideRuntime/Maps/City_r1223d.umap"; echo "KERBSIDE PATCHED 1 meshes"
"""


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


@pytest.mark.skipif(sys.platform != "darwin", reason="clones of APFS")
@pytest.mark.parametrize("fails", [None, "no-import", "no-doors", "no-memory"])
def test_one_area(tmp_path, fails):
    r, c = tmp_path / "root", tmp_path / "root/Kerbside/Content"
    write(r / "UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd", FAKE)
    (r / "UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd").chmod(0o755)
    for rel in ("Kerbside.uproject", "Saved/KerbsideFoliage/textures/T_White.png", "Plugins/KerbsideWorld/Binaries/Mac/libUnrealEditor-KerbsideWorld.dylib"):
        write(r / "Kerbside" / rel, "{}")
    # (What runs on this Mac is not the test's business: an Unreal is up when root/up counts down to nothing.)
    write(tmp_path / "bin/pgrep", '#!/bin/bash\nn="$(cat "$UP" 2>/dev/null)" || exit 1; [ "$n" -gt 0 ] || exit 0; echo $((n-1)) > "$UP"; exit 1\n')
    (tmp_path / "bin/pgrep").chmod(0o755)
    write(r / "areas/in-x1/manifest.json", '{"renderer_sha256": "a", "tiles": [{"ix": 1, "iz": 1}]}')
    write(r / "areas/doors-x1/tile_1_1.json", "{}")
    (r / "tree/tools/unreal").mkdir(parents=True)
    for f in ("carry_area.py", "one_tile.py"):
        shutil.copy(TOOLS / f, r / "tree/tools/unreal")
    for i in "12345":
        write(c / f"__ExternalActors__/KerbsideRuntime/Maps/City_r1223d/0/A/{i}.uasset", i)
    write(c / "KerbsideRuntime/Maps/City_r1223d.umap", "map")
    write(c / "KerbsideRuntime/Tiles/City_r1223d/tile_1_1_old/a.uasset", "old")
    was = {p.relative_to(c).as_posix(): (p.read_text(), p.stat().st_mtime_ns) for p in c.rglob("*.u*")}

    def run():
        env = {**os.environ, "PATH": f"{tmp_path}/bin:{os.environ['PATH']}", "UP": str(tmp_path / "up"), "KERBSIDE_LOOK_S": "0.2", "KERBSIDE_SWAP_MB": "-1" if (r / "Kerbside/no-memory").exists() else "90000"}
        return subprocess.run(["bash", str(TOOLS / "second_mac.sh"), str(r), "x1", "1:1"], capture_output=True, text=True, env=env)

    for looks in ("0", "1"):   # (up at the first look; started by somebody during the record)
        write(tmp_path / "up", looks)
        said = run().stdout
        assert "Unreal runs" in said or "less than 15 GB" in said
        assert not (r / "content-before-x1").exists() and not (r / "packs/x1-in.log").exists()
    (tmp_path / "up").unlink()
    if fails:
        write(r / "Kerbside" / fails, "")
        for _ in range(2):
            assert run().returncode == 1
            assert {p.relative_to(c).as_posix(): (p.read_text(), p.stat().st_mtime_ns) for p in c.rglob("*.u*")} == was
        (r / "Kerbside" / fails).unlink()
    done = run()
    if "less than 15 GB" in done.stdout:
        pytest.skip("too little room")
    assert done.returncode == 0, done.stdout + done.stderr
    with tarfile.open(r / "packs/x1.tar") as t:
        assert len(t.getnames()) == 3
    assert not (r / "content-before-x1").exists() and "already" in run().stdout
