# 128 — Lanes and turn law: cars keep their lane, change it smoothly, and turn as the law and the signs say

The owner asked that NPC cars and bikes stay in their lane, change lanes smoothly and then drive straight, turn right only from the right lane and left only from the left lane, and that turns, turns on red, left turns and turns from one lane or several follow the real street: from data where it exists, otherwise from the law.

This covers:
- how it was measured (a node harness on the real street network);
- what changed in the drivers (`docs/city/people.mjs`, `docs/city/fleet.mjs`);
- the turn law (`tools/build_turn_rules.py` → `docs/city/turn-rules.json`): which rules come from data and which from the California Vehicle Code;
- the numbers before and after, and what is not checked.

## Measuring: `tools/dev/traffic/lane_sim.mjs`

```
node tools/dev/traffic/lane_sim.mjs [--cars 220] [--bikes 50] [--seconds 240] [--rules docs/city/turn-rules.json] [--hour 17.5] [--out f.json]
```

The harness takes the streets of `docs/sf-corridor-3d.json` inside City mode's box and builds them the way `view.mjs` does. It sends 220 cars and 50 bikes on random 350 m–1.6 km trips through the Marina and Cow Hollow, and steps `fleet.mjs` Drivers 20 times a second. Each step it measures every body as drawn (`alongRoute` with the car's own side function):
- **lane keeping:** distance from the lane's middle on the straight, and how often a body is over a lane line;
- **lane changes:** seconds, metres, peak sideways speed, and sideways steps over 0.5 m in one step ("jumps");
- **turns:** the lane each turn starts in (8–15 m before the corner) against the proper lane, and the lane it ends in;
- **bikes:** distance from the kerb, and how often a bike is in the traffic lane.

`--trace id,t0,t1` prints one car's state step by step. `DBG=<id>` (with the scratch `dbg.mjs` wrapper) prints its lane choices.

## What changed

**Lane changes are planned, eased and then straight** (`fleet.mjs` `pickLane`, `TRAFFIC.lane_change_s/change_min_m/change_max_m/side_ms`):
- A change runs over the road it takes at the car's speed: at least 3.5 s, and longer across a wide lane, so the body never moves sideways faster than `side_ms` (1.2 m/s) at the middle of the change. It covers 20 to 80 m.
- The car moves over only as it moves forward. Progress is counted in road covered, so a stopped car does not slide sideways.
- It is signalled first (`signal_lead_s`), made one lane at a time, and only into a gap.
- Lane offsets are tapered at map vertices where a street's width or lane count changes (`people.mjs` `laneTaper`, `taperKinds`, MUTCD shift taper of about 8:1).

**Where a change may not begin:**
- never in a junction box;
- never across the solid approach line, i.e. within `solid_m` (20 m) of a junction whose approach has turn lanes marked (`turn:lanes`);
- elsewhere, not within `clear_m` (6 m) of the box, which keeps it out of the crosswalk.

CVC 21460 forbids crossing a solid lane line. Before this change every junction had a 20 m solid line, including the many SF approaches with plain broken lines. On short blocks that left no room to change lanes at all.

**A turn from the wrong lane is not made:**
- If a car cannot reach the lane for its turn before the line (`late`), or it is still in the wrong lane while queued at the junction, it goes straight on. The rest of the trip is then planned again from that junction (`missTurn` → `lookAhead` → `Streets.detour`).
- New in this pass, `Drivers.wrongLaneForTurn` does the same check near the box, where no lane is picked. A car queued or crossing a short block in the wrong lane used to turn from it: six wrong-lane turns in 240 s, now none.

**Marked lanes** (`people.mjs` `turnLanesAt`, `parseTurnLanes`, `laneInto`):
- OpenStreetMap `turn`, `turn:lanes:forward` and `turn:lanes:backward` are read per direction.
- Where a move is marked on several lanes, any of them may be used, and two turning lanes turn together into the matching lanes.
- Where nothing is marked, CVC 22100 applies: a right turn from the kerb lane, a left from the leftmost.

**Bikes** keep their line: `BIKE_LANE` sets the offset; there is no lane picking and no lane changes.

**Turn law in traffic** (`people.mjs` `Streets.applyTurnRules`, `setRuleClock`, `redTurnOK`, `ruleInForce`; `fleet.mjs` `Drivers.redTurnOK`; `view.mjs` loads `city/turn-rules.json`):
- **Routing.** Each banned move becomes a banned turn (`p>n>to`) in `Streets.turnCost`, at `TURN_BOX.ban_s`. A ban is in force only on its days and hours; the page reads the game's weekday and hour every 15 s and replans routes when the set of bans changes.
- **Red lights.** At a red, a right turn (or a left from a one-way street onto a one-way street) is made as at a stop sign: stop fully at the line, wait `stop_sign_s`, then claim the junction like any other car. This holds unless a sign bans it at that hour.

## The turn law: `tools/build_turn_rules.py` → `docs/city/turn-rules.json`

```
SSL_CERT_FILE=$(.venv/bin/python -c "import certifi;print(certifi.where())") PYTHONPATH=src .venv/bin/python tools/build_turn_rules.py [--fetch]
```

Without `--fetch`, the script fetches only the raw files that are missing from `data/turn_rules/`. DataSF has moved from data.sfgov.org to **data.sf.gov**.

Sources (all public):

| Source | What | Grade |
|---|---|---|
| SFMTA street sign inventory, DataSF `m48z-6ji4` (`signs.json`: 980 turn-related signs in the box, as of 2026-12-01) | NO LEFT/RIGHT/U TURN, NO TURNS (with hours on the sign), NO TURN ON RED / NO RIGHT/LEFT TURN ON RED, RIGHT/LEFT LANE MUST TURN, RIGHT TURN ONLY. Each sign's facing ("NORTHBOUND TRAFFIC") picks the approach | `surveyed` |
| SFMTA traffic signals, DataSF `ybh5-27n2` (`signals.json`: 242 rows) | which junctions have signals (red-turn rules apply there) | `surveyed` |
| OpenStreetMap via Overpass (`osm.json`, ODbL) | `type=restriction` relations (`no_left_turn`, `only_straight_on`, …, `restriction:conditional` hours, `except`), `turn:lanes`, `highway=traffic_signals`, any `red_turn:*` | `mapped` |
| California Vehicle Code | defaults where nothing is posted | `law` |

**Real data on SF turn restrictions and no-turn-on-red does exist:** it is the SFMTA sign inventory. It is the main source here: 488 of the 585 bans come from it, and 90 surveyed bans on turning on red. There is no separate SFMTA turn-restriction table. Lane-use arrows painted on the road are not in any open SF dataset, so `turn:lanes` from OSM is the only lane-marking source.

**Rules from law** (written with their section in the file's `law` table):

| Rule | Section |
|---|---|
| Right on a steady red after a full stop, yielding, unless a sign prohibits it | CVC 21453(b) |
| Left on red only from a one-way street onto a one-way street, after a stop | CVC 21453(c) |
| No turn against a red arrow | CVC 21453(d) (arrows are not modelled) |
| Right turn from as close as practicable to the right kerb; left from the lane nearest the centre (left kerb on a one-way street), into the nearest lane, unless lanes are marked | CVC 22100 |
| U-turn in a business district only at an intersection or an opening, not where signed | CVC 22102 |
| U-turn in a residence district not with a vehicle within 200 ft, except at a signal- or sign-controlled intersection | CVC 22103 |
| U-turn at a signal only on green, from the far-left lane, unless prohibited | CVC 22100.5 |
| No turn across a dividing section or double lines except at an opening | CVC 21651, 21460 |

In traffic, U-turns are not planned except at a dead end (`turnCost`), which is stricter than the law.

### Counts (built 2026-12-13)

Whole box: 620 junctions, 2,079 approaches; 157 junctions (275 approaches) have a rule from data.

| | Count |
|---|---|
| Bans | 585 (488 surveyed, 97 mapped; 48 timed) |
| By move | 365 left, 138 U, 54 right, 28 through |
| Right on red | 586 allowed by law, 69 banned by sign |
| Left on red | 47 allowed by law (one-way onto one-way), 587 not allowed by law, 21 banned by sign |
| Approaches with `turn:lanes` | 96 |
| Approaches with lane-use signs | 31 |
| Signals | 203 (185 SFMTA, 73 OSM only) |
| OSM relations | 70 no_left, 6 no_right, 13 no_u, 4 only_right, 4 only_straight; 60 could not be matched to a junction |

By district (each junction assigned to the DataSF `analysis_neighborhood` of the nearest sign or signal within 200 m; Cow Hollow is inside "Marina" in that field):

| District | Junctions | Approaches | Bans surveyed / mapped (timed) | No right on red (signs) | No left on red (signs) | `turn:lanes` approaches |
|---|---|---|---|---|---|---|
| Marina + Cow Hollow | 165 | 564 | 77 / 20 (13) | 11 | 2 | 33 |
| Pacific Heights | 92 | 316 | 80 / 12 (2) | 6 | 2 | 18 |
| Russian Hill | 121 | 414 | 190 / 46 (26) | 14 | 1 | 13 |

Edge of the box (not City districts): Nob Hill 63, North Beach 40, Chinatown 19, others 24; 97 more junctions have no sign or signal within 200 m.

On the harness network, `applyTurnRules` matched all 703 approaches that carry a ban or a red rule (`unmatched` 0), giving 226 banned turns. 557 links lie inside a junction and were left unbanned because the move through them is ambiguous.

## Numbers

All runs: 240 simulated s, 220 cars and 50 bikes, seed `lanes128`, noon.

| | `origin/main` | First pass (checkpoint) | Now | Now + turn law |
|---|---|---|---|---|
| Lane changes | 68 | 76 | 52 | 53 |
| Change duration, median / p95 | 2.5 / 2.5 s | 5.0 / 17.7 s | 5.8 / 17.7 s | 5.8 s |
| Change length, median | 25.7 m | 45.8 m | 46.1 m | 46.1 m |
| Sideways speed, median / worst | 2.49 / 23.3 m/s | 1.2 / 3.16 | 1.2 / 3.14 | 1.2 / 3.14 |
| Changes under 15 m | 7 | 0 | 0 | 0 |
| Jumps: in a change / at a corner / other / put on | 8 / 14 / 2 / 0 | 0 / 0 / 5 / 1 | 0 / 1 / 5 / 1 | 0 / 2 / 6 / 2 |
| Turns started from the wrong lane | 1 of 446 | 6 of 444 | 0 of 455 | 0 of 462 |
| Turns ending in the wrong lane | 40 | 5 | 5 | 5 |
| Turns given up, then rerouted | 0 | 38 | 88 | 94 |
| Turns on red | — | — | 54 | 54 |
| Body over a lane line on the straight | 0.02% | 0.04% | 0.12% | 0.12% |
| Bikes in the traffic lane | 0.07% | 0.19% | 0.15% | 0.17% |
| Trips arrived | 125 | 118 | 108 | 112 |

**Cost.** Wall time per simulated second:
- run at the same moment on the same busy machine: `origin/main` 41.2 s / 240 = 0.17 s; now 57.4 s / 240 = 0.24 s (1.39×);
- 60 s runs in sequence: 1.45–1.65×.

The extra time is the lane taper (`laneTaper`/`taperAt`, about 4 s of a 21 s profile), already cut by caching each route's vertex kinds (`taperKinds`). The 4,089 s wall time recorded in the scratch `after4.json` was taken before that cache and was not reproduced. On a quiet machine the 240 s run takes 25–30 s with the turn law loaded.

## Tests

- New: `tests/city_turn_rules.test.mjs` covers:
  - `ruleInForce` days and hours;
  - a posted no-left that is never planned, and a timed one only in its hours, with the route planned round it;
  - right on red by law and when posted, and left on red only one-way onto one-way;
  - the built file's sources and grades.
- Changed:
  - `tests/city_chaos.test.mjs` pins the new lane-change progress, counted in road covered;
  - `tests/city_lanes_routes.test.mjs` reads the route as driven (`st.route`), because a car that gives up a turn is rerouted.

## Not done or not verified

- **Off-lane share.** The body over a line on the straight went from 0.04% to 0.12% (`off_its_lane`) with the reroute and clear-line changes. The cause is not found.
- **Car reactions with the turn law loaded.** Going round other cars rose (dodges 8 → 12, backs 3 → 8), and there is one `knot_car_by_car` jump. Turns on red are not otherwise checked for conflicts beyond the junction claims and the safety scan.
- **Marks lost on reroute.** `spliceRoute` does not carry `turns` (the lane marks) into a rerouted trip, so a rerouted car falls back to the law's lanes.
- **Many turns given up.** 88–94 turns in 240 s go straight on instead. Most are cars standing in a queue in the wrong lane, which cannot change lanes from a stop.
- **Not modelled:** red arrows, protected phases and the U-turn sections, beyond not planning U-turns at all.
- **Not seen on the page.** No headless page run was made in this pass, and the page's use of `turn-rules.json` (`view.mjs`) is untested in the browser.
