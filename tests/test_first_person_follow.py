"""First person looks where the body faces (page module 26 firstPersonFollow, 2026-11-28): forward
on the screen is the walker's forward whatever turned it; a drag looks about up to a head's turn,
past it the body turns with the drag; once the walker moves the look eases back ahead; a view the
page sets (a door, a pin) turns the body to it."""

from __future__ import annotations

import json
import math
import subprocess

import pytest

from tests.test_corridor_geometry_rules import NODE, _extract, _page_js

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")


def _run(steps: list[dict], body: float = 0.0) -> dict:
    """From the eyes, ahead, then each step: {moved, drag, view (the view's yaw set first: by a
    drag when ``drag``, else by the page), body (the body turned first)}. Returns the last frame."""
    js = _page_js()
    consts = "\n".join(line for line in js.splitlines() if line.startswith(("const FP_", "var fpLastAt")))
    script = consts + f"""
const state = {{ firstPerson: true, explore: false, yaw: {body} + Math.PI }};
const avatar = {{ rotation: {{ y: {body} }} }};
""" + _extract("fpHeadTurn", js) + _extract("firstPersonFollow", js) + """
let now = 1000, out = null;
firstPersonFollow(1 / 60, false, false, now);
for (const s of __STEPS__) {
  now += 1000 / 60;
  if (s.body !== undefined) avatar.rotation.y = s.body;
  if (s.view !== undefined) state.yaw = s.view;
  firstPersonFollow(1 / 60, Boolean(s.moved), Boolean(s.drag), now);
  const head = Math.atan2(Math.sin(state.yaw - avatar.rotation.y - Math.PI), Math.cos(state.yaw - avatar.rotation.y - Math.PI));
  out = { head, body: avatar.rotation.y, view: state.yaw };
}
console.log(JSON.stringify(out));
""".replace("__STEPS__", json.dumps(steps))
    run = subprocess.run([NODE, "-"], input=script, capture_output=True, text=True, timeout=30)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def test_a_body_turned_round_takes_the_view_with_it() -> None:
    """Down tapped: the body half a turn round, the view where it was. The next frame the view
    looks the body's way (the audit found it 2.86 rad off a second after a tap), and the body
    keeps the way it was turned."""
    out = _run([{"body": math.pi - 0.3}, {}])
    assert abs(out["head"]) < 1e-9
    assert out["body"] == pytest.approx(math.pi - 0.3)


def test_a_drag_looks_about_and_past_the_head_the_body_turns() -> None:
    body = 1.0
    look = _run([{"drag": True, "view": body + math.pi + 0.8}, {}, {}], body)
    assert look["head"] == pytest.approx(0.8, abs=1e-6), "standing, the look about stays"
    far = _run([{"drag": True, "view": body + math.pi + 2.2}], body)
    assert far["head"] == pytest.approx(1.45, abs=1e-6)
    assert far["body"] == pytest.approx(body + 0.75, abs=1e-6)
    # Dragging while walking: the look is the drag's, not eased away under it.
    held = _run([{"drag": True, "view": body + math.pi + 0.8}] + [{"drag": True, "moved": True}] * 30, body)
    assert held["head"] == pytest.approx(0.8, abs=1e-6)
    # Let go and walk on: back ahead within a second.
    back = _run([{"drag": True, "view": body + math.pi + 0.8}] + [{"moved": True}] * 60, body)
    assert abs(back["head"]) < 0.03


def test_a_view_set_by_the_page_turns_the_body_to_it() -> None:
    out = _run([{"view": 2.0}], 0.0)
    assert out["head"] == pytest.approx(0.0, abs=1e-9)
    assert math.cos(out["body"] - (2.0 - math.pi)) == pytest.approx(1.0)
