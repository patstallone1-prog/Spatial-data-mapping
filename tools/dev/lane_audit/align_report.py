"""align_report.py run.json [run2.json]: the paint alignment audit's counts (tools/dev/lane_audit/
align.js) and its worst places, from a kb_page run's output; with two runs, side by side.
docs/137c."""
import json
import sys


def load(path):
    with open(path) as fh:
        text = fh.read()
    run = json.loads(text[text.find("{"):])
    found = [s["value"]["paintAlign"] for s in run["steps"]
             if isinstance(s.get("value"), dict) and "paintAlign" in s["value"]]
    if not found:
        sys.exit(f"no paint alignment audit in {path} (ready={run.get('ready')}, exceptions={run.get('exceptions')})")
    return run, found[-1]


def main(paths):
    runs = [load(p) for p in paths]
    for path, (run, a) in zip(paths, runs, strict=True):
        print(f"{path}: load {run.get('loadS')} s; {a['lines']} lines, {a['line_m']} m; audit {a['ms']} ms; page {a.get('paint1218')}")
    keys = sorted(set().union(*(a["counts"] for _, a in runs)))
    print(f"{'':28s}" + "".join(f"{p.split('/')[-1][:14]:>16s}" for p in paths))
    for k in keys:
        print(f"  {k:26s}" + "".join(f"{a['counts'].get(k, 0):>16}" for _, a in runs))
    for k in sorted(set().union(*(a["hist"] for _, a in runs))):
        print(f"  hist {k}:")
        for _, a in runs:
            print(f"      {a['hist'].get(k)}")
    if len(runs) == 1 or "--places" in sys.argv:
        for cat, w in runs[-1][1]["worst"].items():
            print(f"{cat}: places (10 m) {w['places'][:10]}")
            for it in w["sample"][:6]:
                print("    ", it)


if __name__ == "__main__":
    main([p for p in sys.argv[1:] if not p.startswith("--")])
