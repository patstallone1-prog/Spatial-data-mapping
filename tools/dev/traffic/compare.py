"""Before/after table of two City traffic audits (tools/dev/traffic/audit.js outputs).

    python3 tools/dev/traffic/compare.py before.json after.json
"""
import json
import sys

ROWS = ["car_car", "car_bike", "bike_bike", "car_ped", "bike_ped", "ped_ped",
        "car_corner_over_kerb", "car_centre_off_road", "car_in_building", "car_at_its_spot",
        "bike_corner_over_kerb", "bike_centre_off_road", "bike_in_building",
        "ped_in_building", "ped_standing_in_roadway"]


def result(path):
    d = json.load(open(path))
    steps = [s for s in d.get("steps", []) if isinstance(s.get("value"), dict)]
    return steps[-1]["value"]


def main(a, b):
    A, B = result(a), result(b)
    print(f"{'':28} {'before':>18} {'after':>18}")
    print(f"{'(episodes / agents / s)':28}")
    for k in ROWS:
        def cell(R):
            return f"{R['episodes'].get(k, 0)} / {R['agents'].get(k, 0)} / {R['seconds_in_state'].get(k, 0)}"
        print(f"{k:28} {cell(A):>18} {cell(B):>18}")
    for who in ["cars", "bikes", "people"]:
        for k in ["over30", "over60", "over120"]:
            print(f"{'stalls ' + who + ' ' + k:28} {A['stalls'][who][k]:>18} {B['stalls'][who][k]:>18}")
    for k in ["cars", "bikes", "people"]:
        print(f"{'most in box ' + k:28} {A['maxIn'][k]:>18} {B['maxIn'][k]:>18}")
        print(f"{'seen in box ' + k:28} {A['distinct'][k]:>18} {B['distinct'][k]:>18}")
    print(f"{'frame fps':28} {A.get('frameFps'):>18} {B.get('frameFps'):>18}")
    print(f"{'samples':28} {A.get('samples'):>18} {B.get('samples'):>18}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
