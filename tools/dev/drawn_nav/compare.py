"""Before/after table of the drawn city's navigation map (docs/137a).

Each run is one tools/dev/kb_page.mjs output with the steps tools/dev/traffic/track.js,
tools/dev/drawn_nav/stats.js, tools/dev/traffic/motion.js, tools/dev/lane_audit/audit.js and
--measure (any order; each is found by its keys). Several runs a side are averaged (traffic's size
differs run to run: the figures are rates, not totals).

    python3 tools/dev/drawn_nav/compare.py --before off1.json off2.json --after on1.json on2.json \
        [--summary out.json]
"""
import argparse
import json


def steps(path):
    with open(path) as fh:
        d = json.load(fh)
    found = {"loadS": d.get("loadS")}
    for s in d.get("steps", []):
        v = s.get("value")
        if not isinstance(v, dict):
            continue
        if "queue_starts" in v:
            found["track"] = v
        elif "walkers" in v and "lanes" in v:
            found["stats"] = v
        elif "people" in v and "cars" in v:
            found["motion"] = v
        elif "categories" in v:
            found["lanes"] = v
        elif "heapMB" in v:
            found["measure"] = v
    return found


# What the head of a stalled queue gave as its reason, grouped (track.js why_stalled keys).
STALL_HEADS = {
    "a light": ("light",),
    "a junction's order": ("clearing the junction", "giving way", "way out is blocked", "stop sign"),
    "someone crossing or in the road": ("someone crossing", "someone in the road", "you"),
    "a car in its way or blocked": ("a car in its way", "a car in the lane", "blocked"),
}


def per(n, d, scale=1.0):
    return None if not d else n / d * scale


def figures(r):
    f = {"City load (s)": r.get("loadS")}
    T = r.get("track")
    if T:
        cm = T["car_s"] / 60 or 1
        c = T["counts"]
        f["car-minutes followed (track)"] = round(cm, 1)
        f["stalls over 30 s / 100 car-min"] = per(c.get("stall_30", 0), cm, 100)
        f["stalls over 60 s / 100 car-min"] = per(c.get("stall_60", 0), cm, 100)
        f["stalls over 120 s / 100 car-min"] = per(c.get("stall_120", 0), cm, 100)
        f["spins / 100 car-min"] = per(c.get("spin", 0), cm, 100)
        f["snaps near you / 100 car-min"] = per(c.get("snap_close", 0), cm, 100)
        f["hops near you / 100 car-min"] = per(c.get("hop_close", 0), cm, 100)
        f["under way over the kerb (% car-time)"] = per(c.get("kerb_s", 0), T["car_s"], 100)
        Q = T["queue_starts"]
        f["queue move-off lag, mean (s)"] = per(Q["sum"], Q["n"])
        f["queue move-offs over 3 s (%)"] = per(Q["over 3 s"], Q["n"], 100)
        f["why stalled (top 3)"] = "; ".join(f"{k} {v}" for k, v in sorted(T.get("why_stalled", {}).items(), key=lambda kv: -kv[1])[:3]) or "-"
        # (By what the head of the queue waited for at the 30 s mark: docs/137a round 4.)
        for label, words in STALL_HEADS.items():
            n = sum(v for k, v in T.get("why_stalled", {}).items() if any(w in k for w in words))
            f[f"stalls over 30 s, head at {label} / 100 car-min"] = per(n, cm, 100)
        S30 = T.get("stalls30")
        if S30:
            lit = [e for e in S30 if "light" in str((e.get("chain") or [{}])[-1].get("reason"))]
            held = {}
            for e in lit:
                for k, v in ((e.get("head_why") if e.get("head_why") is not None else e.get("why")) or {}).items():
                    if "light" not in k:
                        held[k] = held.get(k, 0) + v
            f["30 s stalls at a light: head also stood for (s, top 3)"] = "; ".join(f"{k} {v}" for k, v in sorted(held.items(), key=lambda kv: -kv[1])[:3]) or "-"
            at = [e["head_at"] for e in S30 if e.get("head_at")]
            f["30 s stall heads: line drawn over 1 m further back (%)"] = per(sum(1 for h in at if h.get("line_back", 0) > 1), len(at), 100)
            f["30 s stall heads: within 3 m of their line (%)"] = per(sum(1 for h in at if -1 <= h.get("to_line", 99) <= 3), len(at), 100)
            f["30 s stall heads: turning at it (%)"] = per(sum(1 for h in at if abs(h.get("turn", 0)) > 30), len(at), 100)
    S = r.get("stats")
    if S:
        for kind in ("car", "taxi", "bus"):
            L = S["lanes"].get(kind)
            if not L:
                continue
            f[f"{kind}s: mean distance from drawn lane middle (m)"] = L["mean_from_lane_m"]
            f[f"{kind}s: within 0.5 m of drawn lane middle (%)"] = L["within_0_5_share"] * 100
            f[f"{kind}s: centre off drawn carriageway (%)"] = L["off_road_share"] * 100
            f[f"{kind}s: samples compared"] = L["compared"]
        B = S["bikes"]
        f["bikes: in the painted bike lane where there is one (%)"] = B["in_lane_share"] * 100
        f["bikes: mean distance from bike-lane middle (m)"] = B["mean_from_bike_line_m"]
        f["bikes: off drawn carriageway (%)"] = B["off_road_share"] * 100
        f["bikes: samples on bike-lane streets"] = B["lane_street"]
        P = S["walkers"]
        f["walkers: on the drawn walk (%)"] = P["walk_share"] * 100
        f["walkers: in road at a crossing/junction (%)"] = P["road_crossing_share"] * 100
        f["walkers: in road elsewhere, astray (%)"] = P["road_astray_share"] * 100
        f["walkers: on other ground (%)"] = P["other_share"] * 100
        f["walker samples"] = P["samples"]
        f["mean moving speed (m/s)"] = S["speed"]["mean_moving_ms"]
        f["standing in the lane (% of under-way samples)"] = S["speed"]["standing_share"] * 100
        f["trips completed / car-minute"] = S["trips"]["per_car_minute"]
        Bu = S.get("buses") or {}
        f["buses: turning samples with body off carriageway (%)"] = (Bu.get("turning_off_share") or 0) * 100
        f["buses: straight samples with body off carriageway (%)"] = (Bu.get("straight_off_share") or 0) * 100
        f["frame time p50 while counting (ms)"] = S["frames"]["p50"]
        f["frame time p99 while counting (ms)"] = S["frames"]["p99"]
    M = r.get("motion")
    if M:
        C = M["cars"]
        f["cars shaking (% car-time)"] = per(C.get("shake_s", 0), C.get("car_s", 0), 100)
        f["car jumps / car-min"] = per(C.get("jumps", 0), C.get("car_s", 0) / 60)
        ppl = [v for k, v in M["people"].items() if k != "court"]
        mv = sum(p["moving_s"] for p in ppl)
        f["walkers astray in road (% moving)"] = per(sum(p["road_astray_s"] for p in ppl), mv, 100)
        f["walkers backwards (% moving)"] = per(sum(p["backward_s"] for p in ppl), mv, 100)
        f["walkers in road off a mapped crossing (% moving)"] = per(sum(p["road_off_crossing_s"] for p in ppl), mv, 100)
        pr = C.get("parked_room") or {}
        tot = sum(pr.values()) or 0
        f["passing parked cars with under 0.2 m (%)"] = per(pr.get("overlap", 0) + pr.get("under 0.2", 0), tot, 100)
    LA = r.get("lanes")
    if LA:
        cat = LA["categories"]
        h = LA.get("cityVsPaintHist") or {}
        n = sum(h.values())
        f["lane audit: city lane vs painted lane middle over 0.5 m (%)"] = per(sum(h.get(k, 0) for k in ("0.5-1", "1-1.5", "1.5-2", ">2")), n, 100)
        f["lane audit: within 0.25 m (%)"] = per(h.get("<0.25", 0), n, 100)
        f["lane audit: samples compared"] = n
        f["lane audit: city lane on a painted line (m)"] = cat.get("city_lane_on_line", {}).get("count", 0)
        f["lane audit: city lane within 1 m of an island (m)"] = cat.get("city_lane_island", {}).get("count", 0)
    ME = r.get("measure")
    if ME:
        f["heap after GC (MB)"] = ME.get("heapMB")
        fr = ME.get("frames") or {}
        f["frames at the end (6 s): fps"] = fr.get("fps")
        f["frames at the end (6 s): p95 (ms)"] = fr.get("p95ms")
    return f


def mean(vals):
    nums = [v for v in vals if isinstance(v, (int, float))]
    if not nums:
        strs = [str(v) for v in vals if v is not None]
        return " / ".join(strs) if strs else None
    return sum(nums) / len(nums)


def median(vals):
    nums = sorted(v for v in vals if isinstance(v, (int, float)))
    if not nums:
        return None
    m = len(nums) // 2
    return nums[m] if len(nums) % 2 else (nums[m - 1] + nums[m]) / 2


def fmt(v):
    if v is None:
        return "-"
    if isinstance(v, float):
        return f"{v:.3f}" if abs(v) < 10 else f"{v:.1f}"
    return str(v)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--before", nargs="+", required=True)
    ap.add_argument("--after", nargs="+", required=True)
    ap.add_argument("--summary")
    a = ap.parse_args()
    B = [figures(steps(p)) for p in a.before]
    A = [figures(steps(p)) for p in a.after]
    keys = list(dict.fromkeys([k for f in B + A for k in f]))
    print(f"| figure | off mean (runs: {len(B)}) | on mean (runs: {len(A)}) | off median | on median | off, each run | on, each run |")
    print("|---|---:|---:|---:|---:|---|---|")
    rows = {}
    for k in keys:
        b, o = mean([f.get(k) for f in B]), mean([f.get(k) for f in A])
        bm, om = median([f.get(k) for f in B]), median([f.get(k) for f in A])
        rows[k] = {"off": b, "on": o, "off_median": bm, "on_median": om, "off_runs": [f.get(k) for f in B], "on_runs": [f.get(k) for f in A]}
        print(f"| {k} | {fmt(b)} | {fmt(o)} | {fmt(bm)} | {fmt(om)} | {' / '.join(fmt(f.get(k)) for f in B)} | {' / '.join(fmt(f.get(k)) for f in A)} |")
    if a.summary:
        with open(a.summary, "w") as fh:
            json.dump({"before": a.before, "after": a.after, "rows": rows}, fh, indent=1)


if __name__ == "__main__":
    main()
