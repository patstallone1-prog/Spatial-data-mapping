"""City mode's four neighbourhoods drawn alike (tools/neighbourhood_parity.py; docs/124).

Every coverage measure -- a share of things that have their detail -- is held, neighbourhood by
neighbourhood, to the Marina's (the first built and the most worked on), except those the report
names as pending with the run that closes them. The measures are taken again here from the
committed data, so a change that drops a neighbourhood's detail fails here, not on the street.
"""

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("neighbourhood_parity", ROOT / "tools/neighbourhood_parity.py")
parity = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(parity)

OTHERS = ["Cow Hollow", "Pacific Heights", "Russian Hill"]


@pytest.fixture(scope="module")
def report():
    return parity.measure(ROOT)


def test_the_published_report_is_the_data_measured_again(report):
    published = json.loads((ROOT / "docs/neighbourhood-parity.json").read_text())
    assert published["neighbourhoods"] == report["neighbourhoods"] == ["Marina", *OTHERS]
    for name in report["neighbourhoods"]:
        assert published["by_neighbourhood"][name]["coverage"] == report["by_neighbourhood"][name]["coverage"], name


@pytest.mark.parametrize("measure", sorted(parity.COVERAGE))
def test_each_neighbourhood_is_drawn_as_fully_as_the_marina(report, measure):
    if measure in parity.PENDING:
        pytest.skip(f"pending: {parity.PENDING[measure]}")
    least = parity.COVERAGE[measure][1]
    marina = report["by_neighbourhood"]["Marina"]["coverage"][measure]
    assert marina is not None and marina > 0, measure
    for name in OTHERS:
        share = report["by_neighbourhood"][name]["coverage"][measure]
        assert share is not None, (measure, name)
        assert share >= least * marina, f"{name} {measure}: {share} against the Marina's {marina} (at least {least:.0%} of it)"


def test_every_pending_measure_is_named_in_the_plan():
    plan = (ROOT / "docs/124-city-neighbourhoods.md").read_text()
    for measure in parity.PENDING:
        assert measure in parity.COVERAGE
        assert f"`{measure}`" in plan, f"{measure} is pending but docs/124 does not say what closes it"


def test_the_basics_are_there_in_every_neighbourhood(report):
    # Not shares but the street itself: each neighbourhood has its streets, buildings, kerbs and
    # trees measured at all (a neighbourhood cut wrong, or a layer that stopped at the Marina,
    # shows up as nought here first).
    for name in ["Marina", *OTHERS]:
        n = report["by_neighbourhood"][name]
        assert n["density"]["street_km"] > 10, name
        assert n["counts"]["buildings"] > 1000, name
        assert n["counts"]["trees"] > 1000, name
        assert n["counts"]["junctions"] > 50, name
        assert n["counts"]["bus_stops"] > 20, name
