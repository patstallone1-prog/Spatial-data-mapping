"""How a fence is gone over, at every height: the hands on its top rail, the legs just over it (docs/213-body.md, docs/200-play.md).

    climb.py <moves.bin> <people> [--old] [--rows] [--low <cm the far ground lies lower>]
    climb.py <moves.bin> <people> --obj <folder> <rise cm> <person> [seconds ...] [--old]

The way of it is KerbsideClimb.cpp's OverThin, done here in the same steps (its captured ways are read from
KerbsideClimbWays.inl), the pose is its Show; then it is measured on people of the city in their clothes: how far the palm is from
the rail while it is held, and how the legs come over it: the lowest of each foot and shin as it is above the rail, and the most
that anything of the legs is in it.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import touch as T  # noqa: E402
from sit import joints  # noqa: E402
from touch import GIRTH, I, PARENT, Book, between, person, reach  # noqa: E402

CPP = Path(__file__).resolve().parents[2] / "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private"
FPS = 30
#: And so far back from it, pulled up, for the legs to come up before it (cm).
BACK = 14.
REACH_S, KNEE_OFF, PER_M, OFF, FALL = .28, 46., .52, 31., 981.
RATE, LET_GO, LANDS, ENDS, PULL0, PULL1, RISE0, STEP_END = .72, 22 / 30, 28 / 30, 34 / 30, 12 / 30, 36 / 30, 10 / 30, 66 / 30
STEP, VAULT, DROP, HANG, THICK = 44., 118., 270., 205., 4.


def ways() -> dict:
    text = (CPP / "KerbsideClimbWays.inl").read_text()
    return {n: np.array([[float(v.rstrip("f")) for v in r.split(",")] for r in re.findall(r"\{([-.\df,]+)\}", body)]) for n, body in re.findall(r"(\w+)Way\[\] = \{(.*?)\n\};", text, re.S)}


WAYS = ways()


def ease(k):
    k = np.clip(k, 0, 1)
    return k * k * (3 - 2 * k)


def way(name, s):
    W = WAYS[name]
    f = np.clip(s * FPS, 0, len(W) - 1)
    i = min(int(f), len(W) - 2)
    return W[i] + (W[i + 1] - W[i]) * (f - i)


def when(name, ahead):
    W = WAYS[name]
    for i in range(1, len(W)):
        if W[i, 0] >= ahead:
            return (i - 1 + (ahead - W[i - 1, 0]) / max(.01, W[i, 0] - W[i - 1, 0])) / FPS
    return (len(W) - 1) / FPS


class Fence:
    """A thin one: the walker's feet ``away`` before it, its top ``rise`` over them, the ground past it ``low`` lower."""

    def __init__(self, rise, low=0., away=60., thick=THICK, old=False):
        self.knee, self.old = 40. if old else KNEE_OFF, old
        self.rise, self.low, self.thick, self.start = rise, low, thick, -away
        self.ground, self.far, self.far_ground = -rise, thick + OFF, -rise - low

    def past(self, a):
        over = self.thick * ease((a + 12) / 24)
        if a <= 0:
            return a + over
        room, ends = max(10., self.far - self.thick), WAYS["FenceVault"][-1, 0]
        return over + room * min(1., (1 - np.exp(-a / room)) / (1 - np.exp(-ends / room)))

    def vault(self, t, start, ahead, up, blend, held=True):
        at = start + t * RATE
        if at < LET_GO:
            w, still = way("FenceVault", at), 1 - ease(t / blend)
            return self.past(w[0] + ahead * still), w[1] + up * still, "FenceVault", at, np.clip(1 - (at - .6) * 9, 0, 1) * (1 if held or self.old else ease(t / .12)), False
        t -= (LET_GO - start) / RATE
        off = way("FenceVault", LET_GO)
        sinks = (off[1] - way("FenceVault", LET_GO - .03)[1]) / .03 * RATE
        drop = max(1., off[1] - self.far_ground)
        falls = (sinks + np.sqrt(sinks ** 2 + 2 * FALL * drop)) / FALL
        at = LET_GO + (LANDS - LET_GO) * min(1., t / falls)
        high = drop > 90
        if t >= falls and not high:
            at = LANDS + t - falls
        goes = self.past(way("FenceVault", at)[0])
        x = goes + (self.far - goes) * ease(t / falls) if high else goes
        return x, off[1] + sinks * t - .5 * FALL * t * t if t < falls else self.far_ground, "FenceVault", at, 0., t >= falls and (high or at >= ENDS)

    def at(self, t):
        """Ahead of the edge, over it (cm), the move and how far into it, how much the hands hold, done."""
        self.soles = 0.
        if self.rise <= STEP and -self.far_ground <= STEP + 20:
            as_ = np.clip(self.start, -78, -50)
            start, ends = when("StepOver", as_), WAYS["StepOver"][-1, 0]
            m = start + t
            a = way("StepOver", m)[0] + (self.start - as_) * (1 - ease(t / .4))
            k = ease((a + 10) / 20)
            return a if a <= 0 else a / ends * self.far, self.ground + (self.far_ground - self.ground) * k, "StepOver", m, 0., m >= STEP_END
        if self.rise <= VAULT and -self.far_ground <= VAULT + 60:
            as_ = np.clip(self.start, -125, -108)
            start, room, back = when("FenceVault", as_), -62., .24
            if self.start > room:
                if t < back:
                    return self.start + (room - self.start) * ease(t / back), self.ground, "FenceVault", start - (back - t) * .4, 0., False
                t -= back
            return self.vault(t, start, min(self.start, room) - as_, self.ground - way("FenceVault", start)[1], .38, False)
        hung = max(self.ground, -HANG)
        if t < REACH_S:
            k = ease(t / REACH_S)
            return self.start + (-self.knee - self.start) * k, self.ground + (hung - self.ground) * k, None if self.old else "FenceClimb", 0. if self.old else PULL0 - (REACH_S - t) * .8, k, False
        t -= REACH_S
        rises, low, high = max(.75, self.rise / 100 * PER_M), way("FenceClimb", PULL0)[1], way("FenceClimb", PULL1)[1]
        if t < rises:
            k = t / rises
            at = PULL0 + (PULL1 - PULL0) * k
            self.soles = min(1., min(k, 1 - k) * 6)
            return -self.knee - 6 * np.sin(k * np.pi) - (0 if self.old else BACK * ease((k - .5) / .5)), hung + (high - hung) * (way("FenceClimb", at)[1] - low) / (high - low), "FenceClimb", at, 1., False
        t -= rises
        w = way("FenceVault", RISE0)
        return self.vault(t, RISE0, -self.knee - (0 if self.old else BACK) - w[0], high - w[1], .3)


def bend(P, R, who, limb, to, share, side):
    """KerbsideLimbs::Bend and Apply: the hand turned with its forearm."""
    c, b = I[limb], PARENT[I[limb]]
    a = PARENT[b]
    A, B, C = P[a], P[b], P[c]
    to = C + (to - C) * share
    l1, l2 = np.linalg.norm(B - A), np.linalg.norm(C - B)
    far = np.clip(np.linalg.norm(to - A), abs(l1 - l2) + .01, l1 + l2 - .002)
    d = (to - A) / np.linalg.norm(to - A)
    pole = (B - A) - d * ((B - A) @ d)
    if np.linalg.norm(pole) < .03 * l1:
        pole = side - d * (side @ d)
    pole /= np.linalg.norm(pole)
    cos = np.clip((l1 ** 2 + far ** 2 - l2 ** 2) / (2 * l1 * far), -1, 1)
    k, e = A + d * l1 * cos + pole * l1 * np.sqrt(1 - cos ** 2), A + d * far
    R = R.copy()
    R[a] = between(B - A, k - A) @ R[a]
    turn = between(C - B, e - k)
    R[b] = turn @ R[b]
    if limb.endswith("Hand"):
        R[c] = turn @ R[c]
    return joints(who, P[0], R), R


# ---- made to fit this fence (KerbsideClimbFit.cpp has the same) ------------------------------------------------------
#: The palm from the wrist, and its skin under it; how wide apart they hold; the sole under the ankle's height as it was bound; from
#: the ankle ahead to the toes' end and back to the heel; how thick a leg in trousers is, and a knee beside the fence; what is left (m).
PALM, UNDER, APART, SOLE, TOE, HEEL, LEG, KNEE, CLEAR, GAP, FOOT, FACE = .068, .048, .21, .022, .25, .08, .12, .135, .035, .02, .058, .08
#: Over a low one each leg as high as it takes: how high the lowest of it passed in the capture (in legs), and when it is on its way
#: up, over, and down again (s of StepOver).
PASSED = {"Left": (.66, .35, .68, .90, 1.10), "Right": (.44, 1.10, 1.43, 1.95, 2.15)}
#: When the body sinks to the arms' reach and is let go of again (s of the move), and how far at most, up and down (m).
SINKS, SINK, HANGS = {"FenceVault": (.16, .36, .44, .60), "FenceClimb": (.80, 1.00, 9., 10.)}, .22, .40
#: When each leg goes over it: outside of this it is beside the fence, in it over it (s of the move: from, wholly, still, no longer).
CROSS = {"FenceVault": {"Left": (.30, .46, .66, .76), "Right": (.26, .46, .62, .72)}, "StepOver": {"Left": (.45, .65, .85, 1.05), "Right": (.80, 1.15, 1.90, 2.10)}}
#: Till then (s of the vault) the hands are on their way to it, and never through it.
GRIPS = .34
#: As near as an ankle comes to its hip (in legs); how far the body is raised for its legs (m), in so many goes.
FOLD, RAISE, LIFT, GOES, NEARS = .30, .18, .45, 7, .10
#: A rung for the feet up a high one (m), and for how much of it a foot is on its way to the next.
RUNG, STEPS = .34, .4


def knee_out(P, R, who, leg, foot, limit, sign, side):
    """The knee turned out about the line from hip to ankle till it is no further ahead than ``limit`` (``sign`` 1; -1: no less far)."""
    a, b, c = I[leg], PARENT[I[foot]], I[foot]
    A, B, C = P[a], P[b], P[c]
    d = (C - A) / max(np.linalg.norm(C - A), 1e-6)
    m = A + d * ((B - A) @ d)
    u = B - m
    r = np.linalg.norm(u)
    if (B[2] - limit) * sign <= 0 or r < .01:
        return P, R
    u /= r
    v = np.cross(d, u)
    if v[0] * side < 0:
        v = -v
    # m.z + r (cos u.z + sin v.z) = limit, the smaller turn of the two.
    amp, phase, want = np.hypot(u[2], v[2]), np.arctan2(v[2], u[2]), (limit - m[2]) / r
    turn = np.arccos(np.clip(want / max(amp, 1e-6), -1, 1))
    th = min(((phase + e * turn + np.pi) % (2 * np.pi) - np.pi for e in (1, -1)), key=abs)
    th = np.clip(th, -1.75, 1.75)
    k = m + r * (np.cos(th) * u + np.sin(th) * v)
    R = R.copy()
    R[a] = between(B - A, k - A) @ R[a]
    R[b] = between(C - B, C - k) @ R[b]
    keep = R[c].copy()
    Q = joints(who, P[0], R)
    R[c] = keep
    return Q, R


def lacks(hip, knee, ankle, F, low, th):
    """How much higher the shin and how much higher the knee would have to be to clear it; a round leg, so it comes and goes softly."""
    foot, body = 0., 0.
    for k in range(13):
        u = k / 6 - 1          # -1 the hip, 0 the knee, 1 the ankle
        q = knee + (ankle - knee) * u if u > 0 else knee + (knee - hip) * u
        d = max(-q[2], q[2] - th, 0.)
        if d >= LEG + NEARS:
            continue
        need = (np.sqrt(max(0., LEG ** 2 - d * d)) + GAP - q[1]) * (1 - T.smooth(LEG * .7, LEG + NEARS, d))
        shin = T.smooth(.15, .55, u)
        foot, body = max(foot, need * shin / max(u, .5)), max(body, need * (1 - shin))
    for z, y in ((TOE, 0), (TOE * .6, .03), (0, 0), (-HEEL, 0)):
        q = ankle + F @ [0, y - low, z]
        d = max(-q[2], q[2] - th, 0.)
        if d < FOOT + NEARS:
            foot = max(foot, (np.sqrt(max(0., FOOT ** 2 - d * d)) + GAP - q[1]) * (1 - T.smooth(FOOT, FOOT + NEARS, d)))
    return foot, body


def leg_over(P, R, who, s, at, near, th, beside):
    """One leg with its ankle at ``at``, its knee beside the fence where it is below its top."""
    P, R = reach(P, R, who, s + "Foot", np.zeros(3), at, 3., 1.)
    P = joints(who, P[0], R)
    knee = P[I[s + "Leg"]]
    k = (1 - T.smooth(-.08, .02, knee[1])) * beside
    if k > 0:
        lim = knee[2] + ((-KNEE if near else th + KNEE) - knee[2]) * k
        P, R = knee_out(P, R, who, s + "UpLeg", s + "Foot", lim, 1 if near else -1, 1 if s == "Left" else -1)
    return P, R


def fitted(P, R, who, fence, on, hands, move, when_=0.):
    """Hands on its top, feet over it and not through it. ``on``: where the body is from the edge (m)."""
    th = fence.thick / 100
    P = P + on
    long = np.linalg.norm(who.off[I["LeftForeArm"]]) + np.linalg.norm(who.off[I["LeftHand"]])
    wrist = {s: np.array([q * APART, UNDER, th / 2 - PALM * .6]) for s, q in (("Left", 1), ("Right", -1))}
    sunk = 0.
    if move in SINKS:
        # The shoulders no further from it than the arms are long: in the captures the body flew higher over it, and hung lower.
        t0, t1, t2, t3 = SINKS[move]
        k = T.smooth(t0, t1, when_) * (1 - T.smooth(t2, t3, when_))
        for s in wrist:
            A = P[I[s + "Arm"]]
            room = np.sqrt(max(1e-4, (long * .985) ** 2 - min((A[2] - wrist[s][2]) ** 2 + (A[0] - wrist[s][0]) ** 2, (long * .8) ** 2)))
            sunk = max(sunk, np.clip(A[1] - wrist[s][1] - room, 0, SINK) * k)
            if move == "FenceClimb" and k <= 0:
                sunk = min(sunk, -np.clip(wrist[s][1] - room - A[1], 0, HANGS) * hands)
        P = P - [0, sunk, 0]
    ats, nears, over = {}, {}, {}
    for s, q in (("Left", 1), ("Right", -1)):
        foot = s + "Foot"
        at, F = P[I[foot]].copy(), R[I[foot]]
        # (The feet stay as high as they were: the knees are drawn up for it, as far as they fold.)
        hip = P[I[s + "UpLeg"]]
        at[1] = max(at[1], min(at[1] + max(sunk, 0), hip[1] - np.sqrt(max(0., (FOLD * who.leg) ** 2 - (at[2] - hip[2]) ** 2))))
        if move == "StepOver":
            stood = on[1] + who.ankle + SOLE
            low, t0, t1, t2, t3 = PASSED[s]
            more = np.clip(fence.rise / 100 + CLEAR - low * who.leg, -.3, .25)
            at[1] = max(stood, at[1] + more * T.smooth(t0, t1, when_) * (1 - T.smooth(t2, t3, when_)))
        if fence.soles > .001:
            u = (on[1] + fence.rise / 100) / RUNG + (.5 if q > 0 else 0)
            n = np.floor(u)
            rung = (n + ease((u - n - (1 - STEPS)) / STEPS) + (.35 if q > 0 else .85)) * RUNG - fence.rise / 100
            want = np.array([q * .14, min(rung, -.12), at[2]])
            at = at + (want - at) * fence.soles
        # No part of the foot in it below its top: on whichever side of it the ankle is.
        toe, heel = (F @ [0, 0, TOE])[2], (F @ [0, 0, -HEEL])[2]
        lowest = at[1] - who.ankle + min((F @ [0, 0, TOE])[1], (F @ [0, 0, -HEEL])[1], 0)
        c = CROSS.get(move, {}).get(s)
        over[s] = T.smooth(c[0], c[1], when_) * (1 - T.smooth(c[2], c[3], when_)) if c else 0.
        in_ = (1 - T.smooth(-.06, CLEAR, lowest)) * (1 - over[s])
        nears[s] = at[2] < th / 2
        if nears[s]:
            at[2] += min(0., -3 * GAP - max(toe, LEG, heel) - at[2]) * in_
        else:
            at[2] += max(0., th + GAP + max(-heel, -toe, LEG) - at[2]) * in_
        ats[s] = at
    # The legs, and what they lack over it made up: the shin by its foot, the knee by the body; all of it only while they cross.
    P0, R0, up, lift = P, R, 0., {"Left": 0., "Right": 0.}
    for go in range(GOES):
        P, R, body = P0 + [0, up, 0], R0, 0.
        for s in ats:
            P, R = leg_over(P, R, who, s, ats[s] + [0, lift[s], 0], nears[s], th, 1 - over[s])
        if go == GOES - 1:
            break
        for s in ats:
            f, b = lacks(*(P[I[s + n]] for n in ("UpLeg", "Leg", "Foot")), R0[I[s + "Foot"]], who.ankle, th)
            lift[s] = over[s] * min(LIFT, lift[s] / max(over[s], .01) + f)
            body = max(body, over[s] * min(RAISE, up / max(over[s], .01) + b))
        up = body
    held = {}
    before = move == "FenceClimb" or (move == "FenceVault" and when_ < GRIPS)
    for s, q in (("Left", 1), ("Right", -1)):
        if hands <= .001 and not before:
            continue
        # Flat on its top, the fingers over it; let go of when the arm is no longer long enough.
        a = PARENT[PARENT[I[s + "Hand"]]]
        share = hands * (1 - T.smooth(long - .012, long + .25, np.linalg.norm(wrist[s] - P[a])))
        held[s] = share
        if share <= .001 and not before:
            continue
        c = I[s + "Hand"]
        at = P[c] + (wrist[s] - P[c]) * share
        beside = 0.
        if before:
            # Up before its face and then over its top, never through it: the fingers up till they are there.
            top = T.smooth(-.06, UNDER - .01, at[1] - wrist[s][1] + UNDER)
            beside = (1 - top) * T.smooth(-.32, -.16, at[2])
            at[2] = min(at[2], -FACE + (wrist[s][2] + FACE) * top)
        P, R = reach(P, R, who, s + "Hand", np.zeros(3), at, 3., 1.)
        flat = np.array([[0, 0, -q], [0, 1, 0], [q, 0, 0]], float)
        tilt = T.Rot.from_euler("x", 14 - 94 * beside, degrees=True).as_matrix()
        R[c] = (T.Rot.from_rotvec(max(share, beside) * (T.Rot.from_matrix(tilt @ flat) * T.Rot.from_matrix(R[c]).inv()).as_rotvec()) * T.Rot.from_matrix(R[c])).as_matrix()
        P = joints(who, P[0], R)
    return P, R, held


def shown(book, who, fence, t, old=False):
    """The body as it is drawn ``t`` s into it, from the edge (m: left, up, ahead); how much each hand holds; whether it is over."""
    x, y, move, at, hands, done = fence.at(t)
    if move is None:
        P, R = who.stand
    else:
        P, R, _ = book.at(who, move, at)
    on = np.array([0, y, x]) / 100
    rail = np.array([0, 0, fence.thick / 2]) / 100
    if not old:
        P, R, held = fitted(P, R, who, fence, on, hands, move, at)
        return P, R, held if move else {}, done, move
    for s, q in (("Left", 1), ("Right", -1)):
        if hands > .001:
            P, R = bend(P, R, who, s + "Hand", rail + [q * .21, .03, 0] - on, hands, np.array([0, -1., -.4]))
        if fence.soles > .001:
            step, up = 34., y + fence.rise
            rung = (np.floor(up / step + (.5 if q > 0 else 0)) + (.5 if q > 0 else 1)) * step
            P, R = bend(P, R, who, s + "Foot", np.array([q * .13, min(rung - fence.rise, -12) / 100, -.11]) - on, fence.soles, np.array([0, .1, 1.]))
    return P + on, R, {"Left": hands, "Right": hands} if move else {}, done, move


def measured(book, who, fence, old=False, step=1 / 30):
    main = who.W.argmax(1)
    legs = np.isin(main, [I[s + n] for s in ("Left", "Right") for n in ("UpLeg", "Leg", "Foot", "ToeBase")])
    low = {s: np.isin(main, [I[s + n] for n in ("Leg", "Foot", "ToeBase")]) for s in ("Left", "Right")}
    palm = {s: main == I[s + "Hand"] for s in ("Left", "Right")}
    out = {"hand": [], "deep": 0., "through": 0., "foot": {"Left": [], "Right": []}, "lift": []}
    t, was = 0., None
    while t < 8:
        P, R, hands, done, move = shown(book, who, fence, t, old)
        v = who.drawn(P, R)
        th = fence.thick / 100
        for s in palm:
            if hands.get(s, 0) > .98:
                q = v[palm[s]]
                # (To the top of the rail and the faces under it.)
                d = np.maximum(np.maximum(-q[:, 2], q[:, 2] - th), 0)
                g = np.where(q[:, 1] > 0, np.hypot(d, q[:, 1]), np.where(d > 0, d, -np.minimum(-q[:, 1], np.minimum(q[:, 2], th - q[:, 2]))))
                out["hand"].append(float(g.min()))
        over = (v[:, 2] > .002) & (v[:, 2] < th - .002)
        q = v[(palm["Left"] | palm["Right"]) & (v[:, 1] < -.06) & (v[:, 2] < .3), 2]
        # (Fingers that are over its top hang down behind it: that is holding on to it.)
        if fence.at(t)[0] < -20 and len(q) and max(hands.values(), default=0) < .49:
            out["hands through"] = max(out.get("hands through", 0.), float(q.max()))
        q = v[over & legs & (v[:, 1] > -.3), 1]
        if len(q):
            out["deep"] = min(out["deep"], float(q.min()))
        # Further down: how far the legs are through its face, before they are over it.
        if fence.at(t)[0] < -20:
            q = v[legs & (v[:, 1] < -.3) & (v[:, 1] > -fence.rise / 100 + .05), 2]
            if len(q):
                out["through"] = max(out["through"], float(q.max()))
        for s, m in low.items():
            if (over & m).any() and v[over & m, 1].min() > -.3:
                out["foot"][s].append(float(v[over & m, 1].min()))
        if done:
            break
        t += step
    return out


def tried(book, people, old=False, rises=range(32, 263, 10), low=0., cast=None):
    said = json.loads(GIRTH.read_text())
    rows = []
    for n, s in cast or said["cast"][:4]:
        who = person(people, n, said)
        for r in rises:
            m = measured(book, who, Fence(r, low, old=old), old, 1 / 20)
            feet = [min(v) if v else np.nan for v in m["foot"].values()]
            rows.append({"who": n, "rise": r, "hand": max(m["hand"]) if m["hand"] else np.nan, "in": min(m["hand"]) if m["hand"] else np.nan, "least": np.nanmin(feet), "most": np.nanmax(feet), "deep": m["deep"], "through": m["through"], "hands through": m.get("hands through", 0.)})
    return rows


def main(argv):
    old = "--old" in argv
    argv = [a for a in argv if a != "--old"]
    book, people = Book(argv[0]), Path(argv[1])
    if "--obj" in argv:
        out, rise, name = argv[argv.index("--obj") + 1:][:3]
        who, F = person(people, name, json.loads(GIRTH.read_text())), Fence(float(rise), old=old)
        Path(out).mkdir(parents=True, exist_ok=True)
        for k, t in enumerate(argv[argv.index("--obj") + 4:]):
            P, R, *_ = shown(book, who, F, float(t), old)
            v = who.drawn(P, R) + [0, float(rise) / 100, 0]
            with open(Path(out) / f"{k:02d}.obj", "w") as f:
                f.writelines(f"v {a:.4f} {b:.4f} {c:.4f}\n" for a, b, c in v)
                f.writelines(f"f {a + 1} {b + 1} {c + 1}\n" for a, b, c in who.T)
        return
    rows = tried(book, people, old, low=float(argv[argv.index("--low") + 1]) if "--low" in argv else 0.)
    for r in sorted({r["rise"] for r in rows}):
        q = [x for x in rows if x["rise"] == r]
        f = lambda k, g: g([x[k] * 100 for x in q if not np.isnan(x[k])], default=float("nan"))  # noqa: E731
        print(f"{r:3d} cm: palm off the rail at most {f('hand', max):5.1f}, in it {f('in', min):5.1f}; the lower leg over it at least {f('least', min):6.1f}, at most {f('most', max):5.1f}; any leg in its top {-f('deep', min):4.1f}, through its face {f('through', max):4.1f}, a hand {f('hands through', max):4.1f}")


if __name__ == "__main__":
    main(sys.argv[1:])
