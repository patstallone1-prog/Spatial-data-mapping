"""The stairs of a plan: flights, every step, what guards them (docs/230-homes.md, "Stairs")."""

from __future__ import annotations

import math

from shapely.geometry import Polygon, mapping

from .cells import FLIGHT, LANDING
from .plan import TREAD, risers

THICK = 0.30  # of a flight, from tread to soffit, at most


def _flight(frame, a, b, width, n, low, high):
    """One flight: its foot's and head's middles on the plan, metres; ``n`` risers."""
    return {"a": list(frame.world(a)), "b": list(frame.world(b)), "width_m": round(width, 3), "risers": n, "from_m": round(low, 4), "to_m": round(high, 4)}


def _rect(frame, a, b, width, t0, t1):
    """The piece of the way a-b between t0 and t1 metres from a, ``width`` wide."""
    length = math.dist(a, b) or 1
    ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    nx, ny = -uy * width / 2, ux * width / 2
    pts = [(a[0] + ux * t + nx * s, a[1] + uy * t + ny * s) for t, s in ((t0, 1), (t0, -1), (t1, -1), (t1, 1))]
    return mapping(Polygon([frame.world(p) for p in pts]))


def stairs_of(plan, door):
    """One stair from each storey to the next, all standing over one another."""
    heights = plan["heights"]
    main = plan["parts"][0] if plan["parts"] else None
    core = main["core"] if main else None
    if len(heights) < 2 or core is None or not core.stair:
        return []
    frame, out = main["frame"], []
    edge = core.vh + core.hw if core.side > 0 else core.vh
    near = frame.local(door["at"]) if door else (core.u0, edge)
    flip = abs(near[0] - core.u1) < abs(near[0] - core.u0)  # one starts up at the end nearer the street door
    for level, height in enumerate(heights[:-1]):
        base = sum(heights[:level])
        n = risers(height)
        rise = height / n
        flights, steps, landing = [], [], None
        if core.stair == "straight":
            v = edge + core.side * FLIGHT / 2
            a, b = ((core.u1, v), (core.u0, v)) if flip else ((core.u0, v), (core.u1, v))
            run = math.dist(a, b) / (n - 1)
            flights.append(_flight(frame, a, b, FLIGHT, n, base, base + height))
            steps = [(_rect(frame, a, b, FLIGHT, run * k, run * (k + 1)), base + rise * (k + 1)) for k in range(n - 1)]
            guard = [(a[0], edge), (b[0], edge)]
            access = [(a[0], edge), (a[0], edge + core.side * FLIGHT)]
        else:
            first = math.ceil(n / 2)
            second = n - first
            half = (core.u1 - core.u0) / 2
            ua, ub = (core.u1 - half / 2, core.u0 + half / 2) if flip else (core.u0 + half / 2, core.u1 - half / 2)
            wide = half - 0.05
            shift = 0.025 * (1 if ua < ub else -1)
            deep = core.depth
            v1, v2 = (first - 1) * TREAD, (second - 1) * TREAD
            a0, a1 = (ua - shift, edge), (ua - shift, edge + core.side * v1)
            b0, b1 = (ub + shift, edge + core.side * v2), (ub + shift, edge)
            flights += [_flight(frame, a0, a1, wide, first, base, base + rise * first), _flight(frame, b0, b1, wide, second, base + rise * first, base + height)]
            steps = [(_rect(frame, a0, a1, wide, TREAD * k, TREAD * (k + 1)), base + rise * (k + 1)) for k in range(first - 1)]
            far = edge + core.side * deep
            mid = (core.u0 + core.u1) / 2
            outer_a, outer_b = (core.u1, core.u0) if flip else (core.u0, core.u1)
            ring = [(outer_a, a1[1]), (mid, a1[1]), (mid, b0[1]), (outer_b, b0[1]), (outer_b, far), (outer_a, far)]
            landing = mapping(Polygon([frame.world(p) for p in ring]).buffer(0))
            steps.append((landing, base + rise * first))
            steps += [(_rect(frame, b0, b1, wide, TREAD * k, TREAD * (k + 1)), base + rise * (first + k + 1)) for k in range(second - 1)]
            guard = [(mid, edge), (mid, edge + core.side * min(v1, v2))]
            access = [(outer_a, edge), (mid, edge)]
        u0, u1 = core.u0, core.u1
        v0, v1_ = sorted((edge, edge + core.side * (FLIGHT if core.stair == "straight" else core.depth)))
        hole = mapping(Polygon([frame.world(p) for p in ((u0, v0), (u1, v0), (u1, v1_), (u0, v1_))]))
        out.append({
            "id": f"stair:{level}:{level + 1}", "from_level": level, "to_level": level + 1, "shape": core.stair,
            "footprint": hole, "slab_opening": hole, "flights": flights, "landing": landing, "thick_m": THICK,
            "steps": [{"footprint": g, "top_m": round(t, 4)} for g, t in steps],
            "rise_m": rise, "riser_count": n, "access_segment": {"type": "LineString", "coordinates": [list(frame.world(p)) for p in access]},
            "guard_segment": {"type": "LineString", "coordinates": [list(frame.world(p)) for p in guard]},
            "flight_width_m": FLIGHT, "tread_m": TREAD, "landing_depth_m": LANDING, "headroom_m": round(height - THICK, 3), "grade": "inferred",
        })  # fmt: skip
    return out
