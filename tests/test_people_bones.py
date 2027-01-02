"""A person built anew keeps their skeleton and every move that hangs on it (tools/unreal/people_setup.py clear)."""
import hashlib
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import people_setup


def test_only_what_comes_in_anew_is_taken_away(tmp_path):
    humans, people = tmp_path / "humans", tmp_path / "Content/KerbsideRuntime/People"
    humans.mkdir()
    there = {}
    for name, folder in (("female_03", "female_03/female_03"), ("female_03_2", "female_03/looks/female_03_2/female_03_2"), ("male_police_01", "male_police_01/male_police_01"), ("male_police_01_2", "male_police_01/looks/male_police_01_2/male_police_01_2")):
        (humans / f"{name}.glb").write_bytes(name.encode())
        mark = hashlib.sha256(name.encode()).hexdigest()[:16].encode() if "police" in name else b"older"
        for file in (f"SkeletalMeshes/{name}", "Textures/cloth_life", "Materials/human_cloth", *([f"SkeletalMeshes/{name}_Skeleton"] if "looks" not in folder else [])):
            at = people / folder / f"{file}.uasset"
            at.parent.mkdir(parents=True, exist_ok=True)
            at.write_bytes(b"..KerbsideOutfit.." + mark)
            there[name, file] = at
    for move in ("Walk", "Vault", "WashWindow"):
        (people / f"female_03/{move}.uasset").write_bytes(b"move")
    assert people_setup.clear(tmp_path / "Content", humans) == ["female_03", "female_03_2"]
    left = {f.name for f in (people / "female_03").rglob("*.uasset")}
    assert left == {"female_03_Skeleton.uasset", "Walk.uasset", "Vault.uasset", "WashWindow.uasset"}
    assert all(at.is_file() for (name, _), at in there.items() if "police" in name)
