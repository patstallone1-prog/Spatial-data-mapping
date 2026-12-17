"""report.py run.json: the sidewalk audit's counts (tools/dev/sidewalk_audit/audit.js) and its
worst holes, from a kb_page run's output."""
import json
import sys

text = open(sys.argv[1]).read()
run = json.loads(text[text.find("{"):])
audits = [s["value"] for s in run["steps"] if isinstance(s.get("value"), dict) and "classes" in s["value"]]
if not audits:
    sys.exit(f"no audit in {sys.argv[1]} (ready={run.get('ready')}, exceptions={run.get('exceptions')})")
a = audits[-1]
top = int(sys.argv[2]) if len(sys.argv) > 2 else 10
print(f"load {run.get('loadS')} s; audit {a['ms']} ms; {json.dumps(a['stats'])}")
print(f"expected {a['expected_m2']} m2; tops {a['families']}; missing (not specks) {a['missing_m2']} m2")
for cls in ("speck", "square", "chunk", "run"):
    c = a["classes"].get(cls, {"count": 0, "m2": 0})
    print(f"  {cls:7s} {c['count']:5d}  {c['m2']:9.1f} m2")
for cls in ("run", "chunk", "square"):
    print(f"{cls}: worst {top}")
    for it in a["worst"].get(cls, [])[:top]:
        ways = ", ".join(f"{k} {v}" for k, v in sorted(it["ways"].items(), key=lambda kv: -kv[1])[:2])
        keys = ", ".join(f"{k} {v}" for k, v in sorted(it["why"]["keys"].items(), key=lambda kv: -kv[1])[:3])
        w = it["why"]
        print(f"   ({it['x']}, {it['z']}) {it['m2']} m2 len {it['len']}  [{ways}]  top: {keys}  paved {w['paved']} buried {w['buried']} notDrawn {w['notDrawn']} round {w.get('round', 0)} fill {w['fill']} stale {w['stale']} mapped {w.get('mapped')} cuts {w.get('cuts')}")
        if w.get("lay"):
            print("        lay:", json.dumps(w["lay"]))
print("frontage", json.dumps(a.get("frontage")))
print("streetShapes", json.dumps(a.get("streetShapes")))
