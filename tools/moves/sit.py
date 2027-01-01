"""Whether somebody sits on the seat: every kind of it, at its own heights, on small, tall and heavy people in their clothes (docs/211).

    sit.py <moves.bin> <people> [--rows]                 hips on the seat, soles on the floor, feet that stay where they are
    sit.py <moves.bin> <people> --obj <folder> <kind> <height cm> <person> [times]      the body as drawn, for a picture

The rule is the game's own (KerbsideSeat.cpp: Warped), done here in the same steps and then measured on the drawn skin. What is
moved is the captured move: the hips go to this seat's height as far as they have gone down in the capture, the feet stay on the
floor under them (or go up on a stool's rung, one after the other), hands that lie on a thigh stay on it.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import touch as T  # noqa: E402
from touch import GIRTH, I, PARENT, Book, person, reach, smooth  # noqa: E402

#: Hips over the seat, at least and at most (m; girth.json "under").
UNDER = (.13, .172)
#: The palm from the wrist; a hand lies on a thigh up to so far from its middle, and not at all from so far.
PALM, ON, OFF = .068, .17, .26
#: A foot goes up on the rung: the left as they come down, the right once they sit; and down again, right and left, before they get up (s).
RUNG = {"down": (.45, .1), "sits": (.0, .35), "upR": (.0, .25), "upL": (.1, .4)}
#: From what height on the feet go up on the rung (m), and how high that is at least.
RUNG_FROM, RUNG_LEAST = .58, .12
#: From the hips' middle down to the thighs' joints in the captures (in legs), and from the ankle as it was bound down to the floor under the sole (m).
DROP, SOLE, TOE = .0581, .022, .13
KINDS = ("Chair", "Chair2", "Sofa", "Bench", "Stool", "Right", "Left")
#: The heights each is tried at (m), from server/live/seat-shapes.json.
HEIGHTS = {"Chair": (.25, .39, .45, .52), "Chair2": (.39, .45, .52), "Sofa": (.37, .41, .47, .54), "Bench": (.38, .45, .56, .66), "Stool": (.69, .75, .80), "Right": (.39, .45, .52, .75), "Left": (.39, .52)}


def joints(who, hips, R):
    P = np.zeros((22, 3))
    P[0] = hips
    for j in range(1, 22):
        P[j] = P[PARENT[j]] + R[PARENT[j]] @ who.off[j]
    return P


def aside(x, a, b):
    """How far a point is from the line between two."""
    d = b - a
    return float(np.linalg.norm(x - a - d * np.clip((x - a) @ d / (d @ d), 0, 1)))


def warped(book, who, under, kind, part, t, high, sat=0.0):
    """The body ``t`` seconds into a part (Down, Sits, Up) on a seat ``high`` over the floor (its own size), and how far it has gone."""
    name = f"Seat{kind}{part}"
    m = book.moves[name]
    P, R, went = book.at(who, name, t if part != "Sits" else t % m["seconds"])
    # (The library sets the hips by the length of the legs alone; whose thighs begin higher on them stood that much off the ground.)
    own = -who.off[1][1] - DROP * who.leg
    begins, ends = book.at(who, name, 0.0)[0], book.at(who, name, m["seconds"])[0]
    Stood, Sat = (begins, ends) if part == "Down" else (ends, begins)
    P = P + [0, own, 0]
    stood, low = Stood[0, 1] + own, Sat[0, 1] + own
    share = 1.0 if part == "Sits" else np.clip((stood - P[0, 1]) / (stood - low), 0, 1)
    # (Sat is sat, whichever of the sat moves it is: no step from one into the next.)
    to = high + np.clip(under, *UNDER) - (P[0, 1] if part == "Sits" else low)
    # The soles on the floor: as far over it as they were lifted in the capture over where they stood, and no lower.
    feet = []
    for s in ("Left", "Right"):
        at = P[I[s + "Foot"]]
        floor = Stood[I[s + "Foot"]][1] + (Sat[I[s + "Foot"]][1] - Stood[I[s + "Foot"]][1]) * share
        rise = 0.0 if part == "Sits" else max(0.0, at[1] - own - floor)
        # (On the ball of the foot the heel is up: the ankle is as much higher as the toes reach down.)
        down = -(R[I[s + "Foot"]] @ [0, 0, 1])[1] * TOE
        feet.append(np.array([at[0], who.ankle + SOLE + max(rise, down), at[2]]))
    if high > RUNG_FROM:
        end = m["seconds"]
        up = {"Down": (smooth(end - RUNG["down"][0], end - RUNG["down"][1], t), 0.0), "Sits": (1.0, smooth(*RUNG["sits"], sat)), "Up": (1 - smooth(*RUNG["upL"], t), 1 - smooth(*RUNG["upR"], t))}[part]
        for k in (0, 1):
            feet[k][1] = feet[k][1] * (1 - up[k]) + (who.ankle + SOLE + max(to, RUNG_LEAST)) * up[k]
    Q = joints(who, P[0] + [0, to * share, 0], R)
    hands = []
    for s in ("Left", "Right"):
        palm = np.array([PALM if s == "Left" else -PALM, 0, 0])
        at = P[I[s + "Hand"]] + R[I[s + "Hand"]] @ palm
        best = min((aside(at, P[a], P[b]), a) for a, b in ((I["LeftUpLeg"], I["LeftLeg"]), (I["RightUpLeg"], I["RightLeg"])))
        hands.append((s, palm, best[1], R[best[1]].T @ (at - P[best[1]]), 1 - smooth(ON, OFF, best[0])))
    for s, want in zip(("Left", "Right"), feet):
        Q, R = reach(Q, R, who, s + "Foot", np.zeros(3), want, 3.0, 1.0)
        Q = joints(who, Q[0], R)
    for s, palm, thigh, rel, on in hands:
        if on > .001:
            Q, R = reach(Q, R, who, s + "Hand", palm, Q[thigh] + R[thigh] @ rel, .4, on)
            Q = joints(who, Q[0], R)
    return Q, R, went


def soles(who, v):
    main = who.W.argmax(1)
    return [v[(main == I[s + "Foot"]) | (main == I[s + "ToeBase"])] for s in ("Left", "Right")]


def seat_gap(who, P, v, high):
    """From the seat up to the middle of what rests on it (m); below nought: that deep in."""
    q = v[who.solid].mean(1) - P[0]
    q = np.concatenate([q, v[who.solid].reshape(-1, 3) - P[0]])
    low = [-q[(abs(q[:, 0] - x) < .03) & (abs(q[:, 2] - z) < .03), 1].min(initial=0) for x in np.arange(-.12, .13, .06) for z in np.arange(-.09, .10, .06)]
    return P[0, 1] - float(np.median([w for w in low if w > .05])) - high


def tried(book, people, kinds=KINDS, step=3):
    said = json.loads(GIRTH.read_text())
    cast = [(person(people, n, said), s, said["under"][n]) for n, s in said["cast"]]
    rows = []
    for kind in kinds:
        for h in HEIGHTS[kind]:
            for who, s, under in cast:
                high, sole, slid, gap = h / s, [], [], []
                for part in ("Down", "Sits", "Up"):
                    m, was = book.moves[f"Seat{kind}{part}"], None
                    n = m["frames"] if part != "Sits" else 30
                    for f in range(0, n, step):
                        P, R, went = warped(book, who, under, kind, part, f / 30, high, f / 30)
                        v = who.drawn(P, R)
                        L = soles(who, v)
                        low = [x[:, 1].min() * s for x in L]
                        sole.append(min(low) if high <= RUNG_FROM else max(0.0, min(low)))
                        if part == "Sits":
                            gap.append(seat_gap(who, P, v, high) * s)
                        # (How far a foot on the floor goes over it from picture to picture.)
                        c, d = np.cos(went[3]), np.sin(went[3])
                        at = [(P[I[q + "Foot"]] @ np.array([[c, 0, -d], [0, 1, 0], [d, 0, c]]) + went[:3]) * s for q in ("Left", "Right")]
                        if was is not None:
                            # (Slower than a step: a foot that creeps over the floor. A step is a step.)
                            move = [np.linalg.norm((a - b)[[0, 2]]) for a, b, y in zip(at, was[0], low) if y < .02]
                            slid += [x for x in move if x < .035]
                        was = (at, low)
                rows.append({"kind": kind, "high": h, "who": who.name, "gap": float(np.mean(gap)), "under": min(sole), "over": float(np.percentile(sole, 90)), "slid": max(slid)})
    return rows


def main(argv):
    book, people = Book(argv[0]), Path(argv[1])
    if "--obj" in argv:
        out, kind, high, name = argv[argv.index("--obj") + 1:][:4]
        said = json.loads(GIRTH.read_text())
        who = person(people, name, said)
        times = argv[argv.index("--obj") + 5:] or ["Down:0", "Down:.5", "Down:.75", "Down:1", "Sits:1", "Up:.5", "Up:1"]
        Path(out).mkdir(parents=True, exist_ok=True)
        down = book.moves[f"Seat{kind}Down"]
        end = book.at(who, f"Seat{kind}Down", down["seconds"])[2]
        for k, w in enumerate(times):
            part, x = w.split(":")
            m = book.moves[f"Seat{kind}{part}"]
            P, R, went = warped(book, who, said["under"][name], kind, part, float(x) * (m["seconds"] if part != "Sits" else 1), float(high) / 100, 1.0)
            v = who.drawn(P, R)
            # (Seen from the seat: its middle at nought, looking along +z.)
            turn = went[3] - end[3] if part == "Down" else went[3] if part == "Up" else 0.0
            at = T.turn_y(-end[3]) @ (went[:3] - end[:3]) if part == "Down" else went[:3] if part == "Up" else np.zeros(3)
            v = v @ T.turn_y(turn).T + at
            with open(Path(out) / f"{k:02d}.obj", "w") as f:
                f.writelines(f"v {a:.4f} {b:.4f} {c:.4f}\n" for a, b, c in v)
                f.writelines(f"f {a + 1} {b + 1} {c + 1}\n" for a, b, c in who.T)
        return
    rows = tried(book, people)
    for r in rows if "--rows" in argv else []:
        print(f"{r['kind']:7s} {r['high'] * 100:3.0f} cm {r['who']:12s} seat {r['gap'] * 100:+5.1f} cm, soles lowest {r['under'] * 100:+5.1f}, {r['over'] * 100:+5.1f}, slid {r['slid'] * 100:4.1f}")
    for kind in KINDS:
        q = [r for r in rows if r["kind"] == kind]
        print(f"{kind:7s} off the seat {min(r['gap'] for r in q) * 100:+5.1f} to {max(r['gap'] for r in q) * 100:+5.1f} cm; soles {min(r['under'] for r in q) * 100:+5.1f} to {max(r['over'] for r in q) * 100:+5.1f} cm; the foot that bears slides at most {max(r['slid'] for r in q) * 100:.1f} cm in a tenth of a second")


if __name__ == "__main__":
    main(sys.argv[1:])
