// The use command (the right button) told from a look round (docs/149-carrying-in-the-hand.md).
//
// The same button turns the view when it is dragged. Taken as "use" the moment it went down, every
// look round with food in the hand was a mouthful begun, and a long one a whole meal. So a press is
// only a use once it has been held in one place a moment; one that moves is a look, whatever it
// does after; one let go of at once is a tap (a thing used in one go: put on, taken). Pure.

export const USE_HOLD = Object.freeze({
  //: How long it is held still before it counts as held (s).
  hold_s: 0.18,
  //: And over how many frames: in one long frame the time was up before the drag, or the release, had
  //: been read, and a look round on a slow machine lifted the food (seen in the city at 4 to 10 a second).
  frames: 3,
  //: How far it moves before it is a drag (px), and for how long after the press that is asked (s):
  //: once you are eating, the view can be turned without stopping.
  drag_px: 6, settle_s: 0.45,
});

export function createUseHold(P = USE_HOLD) {
  let on = false, t0 = 0, x0 = 0, y0 = 0, drag = false, asked = 0, was = false, last = null, lastAt = -Infinity;
  const end = (how, now) => { on = false; last = how; lastAt = now; return how; };
  return {
    down(now, x, y) { on = true; t0 = now; x0 = x; y0 = y; drag = false; asked = 0; was = false; },
    //: ``pressed``: whether the button is still down as the pointer has it (its release can be lost:
    //: let go outside the window).
    move(now, x, y, pressed = true) {
      if (!on) return;
      if (!pressed) { end("lost", now); return; }
      if (!drag && now - t0 < P.settle_s * 1000 && Math.hypot(x - x0, y - y0) > P.drag_px) drag = true;
    },
    //: Let go: "tap", "held" or "drag" (null when it was not down).
    up(now) { return on ? end(drag ? "drag" : was ? "held" : "tap", now) : null; },
    cancel(now = 0) { if (on) end("lost", now); },
    //: Whether it is being held now, as a use. Asked once a frame.
    held(now) {
      if (!on || drag) return false;
      asked += 1;
      if (asked >= P.frames && now - t0 >= P.hold_s * 1000) was = true;
      return was;
    },
    //: Whether a press is under way or was let go of just now (a context menu of the same press).
    busy(now) { return on || now - lastAt < 80; },
    get last() { return last; },
  };
}
