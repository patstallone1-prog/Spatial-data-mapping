"""The streets' paint is always loaded, and nothing else is (docs/199)."""
import importlib
import sys
from pathlib import Path

UNREAL = Path(__file__).resolve().parents[1] / "tools/unreal"


def module(name, monkeypatch):
    monkeypatch.syspath_prepend(str(UNREAL))
    sys.modules.pop(name, None)
    return importlib.import_module(name)


def test_the_paint_is_known_by_its_file(tmp_path, monkeypatch):
    kept = module("paint_kept", monkeypatch)
    folder = tmp_path / "Content/__ExternalActors__/Maps/City/A/BC"
    folder.mkdir(parents=True)
    (folder / "PAINT.uasset").write_bytes(b"..RVT_KerbsideGroundRanked..VirtualTextureRenderPassType..")
    (folder / "VOLUME.uasset").write_bytes(b"..RVT_KerbsideGroundRanked..")
    (folder / "HOUSE.uasset").write_bytes(b"..wall..")
    assert kept.packages(tmp_path / "Content/__ExternalActors__") == ["/Game/__ExternalActors__/Maps/City/A/BC/PAINT"]


def test_a_new_import_keeps_the_paint_loaded_and_streams_the_rest(monkeypatch):
    setup = module("streaming_setup", monkeypatch)

    class Actor(dict):
        def set_editor_property(self, name, value):
            self[name] = value
    streaming = setup.Streaming.__new__(setup.Streaming)
    streaming.on, streaming.layers = True, {k: k for k in setup.LAYERS}
    streaming.counts = {"ground": 0, "buildings": 0, "trees": 0, "near_only": 0, "always_loaded": 0, "paint": 0}
    paint, road = Actor(), Actor()
    streaming.assign(paint, ["ground.paint"], "paint")
    streaming.assign(road, ["ground.road"], "ground")
    assert paint["is_spatially_loaded"] is False and paint["hlod_layer"] is None
    assert "is_spatially_loaded" not in road and road["hlod_layer"] == "ground"
    assert streaming.counts["paint"] == 1
