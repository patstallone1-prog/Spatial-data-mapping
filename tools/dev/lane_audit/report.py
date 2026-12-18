"""report.py run.json: the lane audit's counts (tools/dev/lane_audit/audit.js) and its worst
places, from a kb_page run's output. docs/136a."""
import json
import sys

text = open(sys.argv[1]).read()
run = json.loads(text[text.find("{"):])
audits = [s["value"] for s in run["steps"] if isinstance(s.get("value"), dict) and "categories" in s["value"] and "city" in s["value"]]
if not audits:
    sys.exit(f"no lane audit in {sys.argv[1]} (ready={run.get('ready')}, exceptions={run.get('exceptions')})")
a = audits[-1]
print(f"load {run.get('loadS')} s; islands laid {a['laid']}, rings said {a['said']}, near {a['near_m']} m, audit {a['ms']} ms; city {a.get('city')}")
for cat, c in sorted(a["categories"].items()):
    kinds = a["byKind"].get(cat, {})
    top = ", ".join(f"{k} {v}" for k, v in sorted(kinds.items(), key=lambda kv: -kv[1])[:8])
    print(f"  {cat:24s} {c['count']:9}   {top}")
for cat, w in a["worst"].items():
    print(f"{cat}: places (5 m) {w['places'][:12]}")
    for it in w["sample"][:8]:
        print("    ", it)
print("island paint:", a.get("paintStats"))
