"""Unreal traffic (tools/unreal/cars_setup.py + AKerbsideTraffic): the planning, outside Unreal."""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/unreal"))

import cars_setup  # noqa: E402


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_the_paints_are_the_web_citys():
    out = subprocess.run(["node", "--input-type=module", "-e",
                          "import('./docs/city/vehicles.mjs').then((m) => console.log(JSON.stringify({ PAINTS: m.PAINTS, PAINT_MIX: m.PAINT_MIX })))"],
                         cwd=ROOT, capture_output=True, text=True, check=True)
    web = json.loads(out.stdout)
    assert web["PAINTS"] == cars_setup.PAINTS
    assert web["PAINT_MIX"] == cars_setup.PAINT_MIX


@pytest.mark.parametrize(("name", "kind"), [
    ("BP_SportsCar_Pawn", "sports"), ("BP_vehCar_Sedan_01", "sedan"), ("BP_Coupe", "coupe"), ("BP_SUV_02", "suv"),
    ("BP_Hatchback", "hatchback"), ("BP_PickupTruck", "pickup"), ("BP_GarbageTruck", "garbage"), ("BP_SemiTruck", "semi"),
    ("BP_Taxi", "taxi"), ("BP_CityBus", "bus"), ("BP_DeliveryVan", "delivery_van"), ("BP_VehicleBase", None),
])
def test_vehicles_are_sorted_by_name(name, kind):
    assert cars_setup.classify(name) == kind


def test_a_vehicle_named_for_nothing_is_sorted_by_its_size():
    assert cars_setup.classify("BP_veh07", (1200, 260, 330)) == "bus"
    assert cars_setup.classify("BP_veh08", (560, 210, 260)) == "delivery_van"
    assert cars_setup.classify("BP_veh09", (480, 190, 175)) == "suv"
    assert cars_setup.classify("BP_veh10", (400, 175, 145)) == "hatchback"
    assert cars_setup.classify("BP_veh11", (470, 182, 145)) == "sedan"
    assert cars_setup.classify("BP_veh12") is None


def test_each_kind_has_its_paints_and_share_split_between_its_vehicles():
    entries = cars_setup.kind_entries({"/Game/A.A_C": "sedan", "/Game/B.B_C": "sedan", "/Game/T.T_C": "taxi"})
    sedans = [e for e in entries if e["kind"] == "sedan"]
    assert len(sedans) == 2 and sum(e["share"] for e in sedans) == pytest.approx(26)
    assert len(sedans[0]["paints"]) == len(cars_setup.CITY_MIX) == len(sedans[0]["paint_shares"])
    assert all(0 <= c <= 1 for rgb in sedans[0]["paints"] for c in rgb)
    taxi = next(e for e in entries if e["kind"] == "taxi")
    assert taxi["paints"] == [], "a taxi keeps its livery"
    # Linear, not sRGB: mid grey is about a fifth.
    assert cars_setup.linear("#808080")[0] == pytest.approx(0.2158, abs=1e-3)


def test_a_two_way_street_is_two_lanes_each_on_its_own_right():
    # A street running east (x+) 10 m wide with two lanes.
    lane = {"use": "vehicle", "kind": "residential", "width_m": 10, "lanes": 2, "oneway": False, "points": [[0, 0], [50, 0], [100, 0]]}
    east, west = cars_setup.drive_lanes([lane])
    # Heading east, the right is the south: +z. Heading back west, the north: -z.
    assert all(z == pytest.approx(2.5) for _, z in east["points"]) and east["points"][0][0] == 0
    assert all(z == pytest.approx(-2.5) for _, z in west["points"]) and west["points"][0][0] == 100
    assert east["speed_ms"] == cars_setup.SPEED_DEFAULT_MS
    # Heading north (z-), the right is the east (x+).
    north = cars_setup.offset_line([[0, 0], [0, -50]], 2)
    assert north[0][0] == pytest.approx(2) and north[1][0] == pytest.approx(2)


def test_one_way_streets_service_ways_and_footways():
    one = {"use": "vehicle", "kind": "primary", "width_m": 9, "lanes": 3, "oneway": True, "points": [[0, 0], [0, 40]]}
    (only,) = cars_setup.drive_lanes([one])
    # Heading south (z+), the right is the west (x-): the kerbside lane, 3 m out of 4.5.
    assert only["points"][0][0] == pytest.approx(-3)
    assert only["speed_ms"] == pytest.approx(13.4)
    assert cars_setup.drive_lanes([{**one, "kind": "service"}]) == []
    assert cars_setup.drive_lanes([{**one, "use": "pedestrian"}]) == []


def test_the_paint_parameters_are_the_paints_not_the_glass():
    names = ["Paint Color", "BodyColor", "Glass Tint", "Headlight Color", "Tire Color", "Dirt Amount Color", "Car Paint Tint", "Base Color"]
    assert cars_setup.paint_parameter_names(names) == ["BodyColor", "Car Paint Tint", "Paint Color"]


def test_the_runtime_has_traffic_and_the_plugin_needs_chaos_vehicles():
    plugin = ROOT / "unreal/Plugins/KerbsideWorld"
    descriptor = json.loads((plugin / "KerbsideWorld.uplugin").read_text())
    assert {"Name": "ChaosVehiclesPlugin", "Enabled": True} in descriptor["Plugins"]
    assert '"ChaosVehicles"' in (plugin / "Source/KerbsideWorld/KerbsideWorld.Build.cs").read_text()
    header = (plugin / "Source/KerbsideWorld/Public/KerbsideTraffic.h").read_text()
    for name in ("Lanes", "Kinds", "PaintParameters", "MaxCars", "PhysicsCm", "EnterNearest", "ExitCar"):
        assert name in header
    source = (plugin / "Source/KerbsideWorld/Private/KerbsideTraffic.cpp").read_text()
    # Far cars lose their physics; kinds are loaded in the background and let go.
    assert "SetSimulatePhysics(false)" in source and "RequestAsyncLoad" in source and "ReleaseHandle" in source
    assert "AKerbsideWalker::UseVehicle" in (plugin / "Source/KerbsideWorld/Private/KerbsideWorldActors.cpp").read_text()
    import package_plugin
    assert "cars_setup.py" in package_plugin.BUNDLED and "ChaosVehiclesPlugin" in package_plugin.NEEDS
    assert "cars_setup.place(" in (ROOT / "tools/unreal/setup_world.py").read_text()
    assert math.isfinite(cars_setup.SPEED_DEFAULT_MS)
