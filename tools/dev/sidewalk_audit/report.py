"""report.py run.json: the sidewalk audit's counts (tools/dev/sidewalk_audit/audit.js) and its
worst holes, from a kb_page run's output."""
import json
import sys

text = open(sys.argv[1]).read()
run = json.loads(text[text.find("{"):])
audits = [s["value"] for s in run["steps"] if isinstance(s.get("value"), dict) and "classes" in s["value"]]
kerbs = [s["value"] for s in run["steps"] if isinstance(s.get("value"), dict) and s["value"].get("kerbAudit")]


def kerb_report(k, top):
    """The kerb audit's part (tools/dev/sidewalk_audit/kerbs.js, docs/137b)."""
    d, e, c, f = k["division"], k["edge"], k["corners"], k["furniture"]
    print(f"kerbs: {k['stations']} stations every {k['station_m']} m; audit {k['ms']} ms; skipped {k['skipped']}")
    print("  division (stations): " + ", ".join(f"{n} {d.get(n, 0)}" for n in ("ok", "flat", "gap", "over", "bulb", "ramp", "drop", "none")))
    print("    gap shows:", ", ".join(f"{a} {b}" for a, b in sorted(d["gap_by"].items(), key=lambda kv: -kv[1])[:6]))
    print("    flat before the edge:", ", ".join(f"{a} {b}" for a, b in sorted(d["flat_by"].items(), key=lambda kv: -kv[1])[:6]))
    print(f"  edge: teeth {e['teeth']} ({e['teeth_per_km']}/km), rough {e['rough']} ({e['rough_share']}), edge/kerb length {e['edge_len_ratio']}")
    print(f"  corners {c['corners']} (within {c['r']} m): split {c['split']}, steps {c['steps']}")
    for w in c["worst"][:top]:
        print(f"    ({w['x']}, {w['z']}) {w['streets']} pieces {w['pieces']} steps {w['steps']}")
    print(f"  furniture {f['all']}: off the walk {f['off_walk']} (roadway {f['on_roadway']}, kerbside band {f.get('kerbside_off')}); trees {f.get('trees')}")
    print("    by:", ", ".join(f"{a} {b}" for a, b in sorted(f["by"].items(), key=lambda kv: -kv[1])))
    for w in f["worst"][:top]:
        print("    ", w)


if kerbs and not audits:
    kerb_report(kerbs[-1], int(sys.argv[2]) if len(sys.argv) > 2 else 10)
    sys.exit(0)
if not audits:
    sys.exit(f"no audit in {sys.argv[1]} (ready={run.get('ready')}, exceptions={run.get('exceptions')})")
a = audits[-1]
top = int(sys.argv[2]) if len(sys.argv) > 2 else 10
print(f"load {run.get('loadS')} s; audit {a['ms']} ms; {json.dumps(a['stats'])}")
print(f"expected {a['expected_m2']} m2; tops {a['families']}; missing (not specks) {a['missing_m2']} m2")
for cls in ("speck", "square", "chunk", "run"):
    c = a["classes"].get(cls, {"count": 0, "m2": 0})
    print(f"  {cls:7s} {c['count']:5d}  {c['m2']:9.1f} m2")
print("  missing by what shows:", ", ".join(f"{k} {v}" for k, v in sorted(a.get("missing_by_top", {}).items(), key=lambda kv: -kv[1])[:8]))
for cls in ("run", "chunk", "square"):
    print(f"{cls}: worst {top}")
    for it in a["worst"].get(cls, [])[:top]:
        ways = ", ".join(f"{k} {v}" for k, v in sorted(it["ways"].items(), key=lambda kv: -kv[1])[:2])
        keys = ", ".join(f"{k} {v}" for k, v in sorted(it["why"]["keys"].items(), key=lambda kv: -kv[1])[:3])
        w = it["why"]
        print(f"   ({it['x']}, {it['z']}) {it['m2']} m2 len {it['len']}  [{ways}]  top: {keys}  paved {w['paved']} buried {w['buried']} notDrawn {w['notDrawn']} round {w.get('round', 0)} fill {w['fill']} stale {w['stale']} mapped {w.get('mapped')} cuts {w.get('cuts')}")
        if w.get("lay"):
            print("        lay:", json.dumps(w["lay"]))
c = a.get("corners")
if c:
    print(f"corners {c['corners']} (zone {c['corner_r']} m, holes within {c['near']} m); "
          f"with holes {c['corners_with_holes']}; jagged {c['jagged_corners']}; "
          f"corner pieces decided but not laid {c['missing_corner_pieces']}; no piece decided {c['invalid_corners']}")
    for where in ("corner", "mid"):
        h = c["holes"].get(where, {})
        cells = "  ".join(f"{cls} {h.get(cls, {}).get('count', 0)}/{h.get(cls, {}).get('m2', 0)}" for cls in ("speck", "square", "chunk", "run"))
        miss = sum(v["m2"] for k, v in h.items() if k != "speck")
        print(f"  {where:6s} missing (not specks) {miss:.1f} m2   {cells}")
    j = c["jagged"]
    print(f"  jagged: walk on road {j['on_road_m2']} m2 (bulb-outs apart: {j.get('bulb_cells', 0) * 0.25} m2), stray {j['stray']}/{j['stray_m2']} m2, sliver {j['sliver']}/{j['sliver_m2']} m2")
    print("    on road by key:", ", ".join(f"{k} {v}" for k, v in sorted(j["by_key"].items(), key=lambda kv: -kv[1])[:6]))
    print(f"  worst corners ({top}):")
    for e in c["worst"][:top]:
        print(f"   ({e['x']}, {e['z']}) {e['streets']} score {e['score']}: missing {e['missing_m2']} ({e['holes']}), on road {e['on_road_m2']}, "
              f"stray {e['stray']}/{e['stray_m2']}, sliver {e['sliver']}/{e['sliver_m2']}, valid {e['valid']} laid {e['laid']}")
print("frontage", json.dumps(a.get("frontage")))
print("streetShapes", json.dumps(a.get("streetShapes")))
if kerbs:
    kerb_report(kerbs[-1], top)
