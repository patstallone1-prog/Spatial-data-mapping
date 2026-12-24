"""Draw a roof layout as a plan: everything in its measured place, in its measured colour. SVG, metres."""

from __future__ import annotations

import math
from html import escape

INK = "#222"


def _d(ring, close=True) -> str:
    return "M" + "L".join(f"{x:.2f} {-y:.2f}" for x, y in ring) + ("Z" if close else "")


def _rect(f: dict) -> str:
    (cx, cy), (a, b), t = f["at"], f["size"], math.radians(f.get("angle", 0))
    ux, uy = (math.cos(t) * a / 2, math.sin(t) * a / 2), (-math.sin(t) * b / 2, math.cos(t) * b / 2)
    return _d([(cx + i * ux[0] + j * uy[0], cy + i * ux[1] + j * uy[1]) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


def shade(hex_: str, by: float) -> str:
    v = [int(hex_[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{max(0, min(255, round(c * by))):02x}" for c in v)


def draw(layout: dict, px_per_m: float = 24.0, names: bool = True) -> str:
    ring = layout["outline"]
    edge = layout.get("roof_edge") or ring
    xs, ys = [p[0] for p in ring + edge], [p[1] for p in ring + edge]
    pad = 1.6
    x0, x1, y0, y1 = min(xs) - pad, max(xs) + pad, min(ys) - pad, max(ys) + pad + (1.2 if names else 0)
    w, h = x1 - x0, y1 - y0
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.2f} {-y1:.2f} {w:.2f} {h:.2f}" width="{w * px_per_m:.0f}" height="{h * px_per_m:.0f}" '
           f'font-family="Helvetica,Arial,sans-serif">', f"<title>Roof {escape(layout['building_id'])}</title>",
           f'<rect x="{x0:.2f}" y="{-y1:.2f}" width="{w:.2f}" height="{h:.2f}" fill="#f6f5f2"/>',
           '<defs><pattern id="wood" width=".3" height=".3" patternUnits="userSpaceOnUse"><path d="M0 .15H.3" stroke="#000" stroke-opacity=".28" stroke-width=".03"/></pattern>'
           '<pattern id="cells" width="1" height="1.6" patternUnits="userSpaceOnUse"><path d="M0 0H1M0 0V1.6" stroke="#cfd8e6" stroke-width=".05"/></pattern></defs>']
    if layout.get("state") != "measured":
        out += [f'<path d="{_d(ring)}" fill="none" stroke="{INK}" stroke-width=".08" stroke-dasharray=".3 .2"/>', "</svg>"]
        return "\n".join(out)
    main = next((p for p in layout["parts"] if p["id"] == layout["main_part"]), None)
    ground = (main or {}).get("colour", {}).get("hex", "#bbbbbb")
    out.append(f'<path d="{_d(edge)}" fill="{ground}"/>')
    order = sorted(layout["parts"], key=lambda p: p["height_m"])
    for p in order:
        if p["ring"] and p["kind"] != "room_top":
            line = f' stroke="{INK}" stroke-width=".06"' if len(order) > 1 else ""
            out.append(f'<path d="{_d(p["ring"])}" fill="{p.get("colour", {}).get("hex", ground)}"{line}/>')
    for f in layout["facets"]:
        if f["pitch_deg"] >= 9.5 and f["ring"]:
            # A quiet shade by the side it faces, so pitched faces read as faces
            light = 0.5 + 0.5 * math.cos(math.radians(f["falls"] - 135))
            out.append(f'<path d="{_d(f["ring"])}" fill="{"#fff" if light > 0.5 else "#000"}" fill-opacity="{0.05 + 0.22 * abs(light - 0.5):.2f}" stroke="{INK}" stroke-width=".05" stroke-linejoin="round"/>')
            cx, cy = sum(p[0] for p in f["ring"]) / len(f["ring"]), sum(p[1] for p in f["ring"]) / len(f["ring"])
            a = math.radians(f["falls"])
            out.append(f'<path d="M{cx:.2f} {-cy:.2f}l{math.cos(a) * 0.9:.2f} {-math.sin(a) * 0.9:.2f}" stroke="{INK}" stroke-width=".05" marker-end=""/>'
                       f'<circle cx="{cx:.2f}" cy="{-cy:.2f}" r=".09" fill="{INK}"/>')
    rank = {"patch": 0, "deck": 1, "planter": 2, "light_well": 3, "tree_over": 8, "parapet": 7, "railing": 7}
    top_of = next((p.get("colour", {}).get("hex") for p in layout["parts"] if p["kind"] == "room_top"), None) or ground
    for f in sorted(layout["features"], key=lambda f: rank.get(f["kind"], 5)):
        kind = f["kind"]
        # What fills most of its box is drawn as that box: cleaner, and as true as the cells allow.
        boxy = "size" in f and (f.get("fills", 0) >= 0.72 or f.get("area_m2", 9) < 1.2) and kind != "patch"
        path = _rect(f) if boxy or not f.get("ring") and "size" in f else _d(f["ring"]) if f.get("ring") else ""
        tip = f"<title>{f['id']} {kind} {f.get('height_m', '')} ({f['how']}, {f['confidence']})</title>"
        if kind == "patch":
            body = f'<path d="{path}" fill="{f["colour"]["hex"]}"/>'
        elif kind == "light_well":
            body = f'<path d="{path}" fill="#1d2430" stroke="{INK}" stroke-width=".06"/>'
        elif kind in ("stair_room", "roof_room"):
            body = (f'<path d="{path}" transform="translate(.18 .18)" fill="#000" fill-opacity=".28"/>'
                    f'<path d="{path}" fill="{top_of}" stroke="{INK}" stroke-width=".1"/>')
        elif kind == "deck":
            body = f'<path d="{path}" fill="{f.get("hex") or "#a58a6a"}"/><path d="{path}" fill="url(#wood)" stroke="#5a452e" stroke-width=".06"/>'
        elif kind == "solar_array":
            body = f'<path d="{path}" fill="#27324a"/><path d="{path}" fill="url(#cells)" stroke="#dfe6f0" stroke-width=".05"/>'
        elif kind == "planter":
            body = f'<path d="{path}" fill="#6f8a45" stroke="#3f5424" stroke-width=".05"/>'
        elif kind == "tree_over":
            body = f'<path d="{path}" fill="#5c7a3a" fill-opacity=".55" stroke="#3f5424" stroke-width=".05" stroke-dasharray=".2 .12"/>'
        elif kind == "parapet":
            body = (f'<path d="M{f["from"][0]} {-f["from"][1]}L{f["to"][0]} {-f["to"][1]}" stroke="{shade(ground, 0.62)}" '
                    f'stroke-width="{min(0.45, 0.2 + 0.12 * f["height_m"]):.2f}" stroke-linecap="square"/>')
        elif kind == "railing" and "from" in f:
            body = (f'<path d="M{f["from"][0]} {-f["from"][1]}L{f["to"][0]} {-f["to"][1]}" stroke="#b3261e" stroke-width=".1" '
                    f'stroke-dasharray=".25 .15"/>')
        elif kind == "skylight":
            body = f'<path d="{path}" fill="#a9cbe0" stroke="{INK}" stroke-width=".06"/>'
        elif kind == "chimney":
            body = f'<path d="{path}" fill="#8b4a3a" stroke="{INK}" stroke-width=".06"/>'
        elif kind == "vent":
            r = max(0.12, math.sqrt(f["area_m2"] / math.pi))
            body = f'<circle cx="{f["at"][0]}" cy="{-f["at"][1]}" r="{r:.2f}" fill="#eee" stroke="{INK}" stroke-width=".05"/>'
        else:
            fill = f.get("hex") or shade(ground, 0.85)
            body = f'<path d="{path}" fill="{fill}" stroke="{INK}" stroke-width=".06"/>'
            if kind == "machinery":
                body += f'<path d="{path}" fill="none" stroke="{INK}" stroke-width=".03" stroke-dasharray=".08 .08"/>'
        out.append(f"<g>{tip}{body}</g>")
    out.append(f'<path d="{_d(edge)}" fill="none" stroke="{INK}" stroke-width=".07"/>')
    out.append(f'<path d="{_d(ring)}" fill="none" stroke="#c0187a" stroke-width=".04" stroke-dasharray=".3 .2"/>')
    base = max(-min(ys) + 1.2, -y0 - 0.4)
    out.append(f'<path d="M{min(xs):.2f} {base:.2f}h2" stroke="{INK}" stroke-width=".08"/><text x="{min(xs) + 2.2:.2f}" y="{base + 0.15:.2f}" font-size=".5">2 m, street side below</text>')
    if names:
        material = (main or {}).get("material", {})
        line = f"{layout['shape']['id']} {layout['shape']['score']:.2f}   {material.get('id', '?')} {material.get('score', 0):.2f}"
        out.append(f'<text x="{x0 + 0.3:.2f}" y="{-y1 + 0.9:.2f}" font-size=".62" fill="{INK}">{escape(line)}</text>')
    out.append("</svg>")
    return "\n".join(out)
