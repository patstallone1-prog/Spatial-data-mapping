# 137a — Every NPC on the drawn city's map

The owner, 2026-12-18: "fix the NPC models so that NPC pedestrians, cars, bikes, buses and taxis
are all given a map from the drawn city and lanes rather than trying to traverse OSM in the render
or another outside source", and "give me statistics on the change … especially how traffic
improves with following real lanes".

Until now the City's street graph was built from the district's OpenStreetMap ways
(`new Streets(ways)`), and every place a vehicle or a walker was put along it was an offset worked
out from the OSM centre line: `LANE(half, cls, park)` (half − 1.8 m, or half − 3.3 m beside
parking), the lanes spread between that and 1.7 m from the middle, the bike line from the OSM
`cycleway` tags, the pavement 1.6 m past the kerb. The page paints its lanes from a different
model (module 09 `laneMarkingProfile`: the travel span between the parking lanes, split into the
lanes that fit), so the lane audit found the cars a steady ~1.25 m off the middle of the painted
lane: two lane models.

Kill switch: `globalThis.__kerbsideDrawnNav1218 = false` restores every offset as before (the map
is still made, so the two can be measured against the same drawn lanes).

## The map (`docs/city/drawn-nav.mjs`)

Handed from the page to the sim once, as the district is built (module 30 `ctx.drawnNav()` →
`view.mjs buildDistrict` → `people.mjs setDrawnNav`), in the sim's x/z:

- **each street drawn, with the paint's own lane layout for it** — the guest region's
  `cityLaneLayout(way).profile`: the travel span (`left`/`right`, metres left of the way), the
  lanes painted in it, how many each way, whether a centre line divides them;
- **the painted lines** (module 05 `KB_PAINTED_LINES`: lane, centre, median-edge, edge,
  transition and fill lines, as laid — round the islands too);
- **the bike lanes' bands as laid** (module 06 `paintedBikeBands`, now in `kerbsideIslandHooks`);
- **the stop bars** (module 20's legends; laid after the district is built, so asked for again
  every 5 s until there are some) and **the crossings as drawn** (module 06 `mappedCrossingGrid`);
- **the ground's tests** — carriageway, pavement as laid, junction box — asked of the region drawn
  *now* (the region round you is built again as you go: another window with its own grids; the
  first one's answered "no" everywhere once it was let go, measured 2026-12-18).

Reading it costs ~15 ms at load (301 streets, 74,268 pieces of paint, 1,417 bike-lane bands, 362
crossings in the Marina window). The street network (which street meets which) is still the
map's; the map answers, for any stretch of a route, where things are **as metres right of that
stretch's line** — all the sim's lane functions need:

| answer | from (first that applies) |
|---|---|
| the lanes each way (kerb lane first) | the paint's layout for the street drawn under the stretch (within 2.5 m, parallel), each lane moved to the middle of the painted lines either side of it (or kept its width from the one line found — up to 1.5 m), only if every lane lies on the carriageway drawn; else the carriageway drawn, stepped across from the stretch's line (which must be on it) and split by the map's lane count; else nothing (the old offsets) |
| the bike lane | a band laid on the way's right, between its middle and its kerb; the cars' lanes are spread clear of it where they ran over it |
| the parking lane | the band between the travel span and the kerb, where it is a car wide |
| the walk | stepped out from the kerb drawn over the pavement as laid: its middle, 0.5 m–2.6 m out |
| where a car stops | the stop bar across its way in (0.8 m short of it), else the near edge of the crossing drawn there — used only where that is within 3 m nearer / 8 m further back than the junction's own line (a bar 20–30 m back was another junction's) |
| a walk's crossing | moved onto the middle line of a crossing drawn within 4 m of it; the walk still goes by the corner to it and from it |

Each stretch is read at stations every 4 m (none within 3 m of its ends, none in a junction box),
and made one: the lane count most seen, each lane's median. Where a lane bends along the stretch
(lines laid round an island, to a nose) the stations' steps are kept and a vehicle follows them
(`people.mjs drawnBend`, faded out over the last 6 m either end, where the corner takes over).
A link shorter than a junction link (a dogleg through an offset junction, a connector) is driven in the lanes of the street the car comes off (or goes on to, for a route's first piece): read off the 5 m link itself its lanes were the cross street's, a sideways step at each end, and the measured runs had cars turning on the spot there. Stretches are kept by their ends (nothing found is asked again after 15 s); every drive edge under
a drawn street is read ahead after load, 4 ms at a time between frames (`DrawnNav.warm`).

## Every NPC kind, and where its geometry comes from now

What each NPC kind read its geometry from at run time before this change (traced through
`people.mjs`, `fleet.mjs`, `transit.mjs`, `bus-path.mjs`, `view.mjs`, `walk-rails.mjs`) and what it
reads now. "OSM" is the district's OpenStreetMap ways as handed to `new Streets(ways)`; "drawn" is
what the page drew.

| NPC | path | before | now |
|---|---|---|---|
| cars, taxis, vans, trucks, patrol, police chase, crash traffic, hailed cab | `DRIVE_LANE` / `laneOffset` (`fleet.mjs` `KERB`, `laneSide`; `view.mjs` patrol, `police.mjs`, `crash-scene.mjs`) | the OSM centre line + `LANE(half, cls, park)` arithmetic (half drawn where known) | the lanes painted (the paint's layout, between the painted lines), else the drawn carriageway split by lane count; islands as before |
| the same | `laneCount` (lane choice, turn lanes, lane changes) | OSM `lanes` / `lanes_fit` | the lanes painted each way |
| the same | corners and lane changes (`alongRoute`, `laneTaper`, `planTurn`) | between OSM-derived offsets | between drawn lanes (from a drawn lane into a drawn lane); bends along a stretch followed (`drawnBend`) |
| the same | where a car waits at a junction (`Drivers.stopLine`, `endOf`) | a distance from the OSM node: the widest street across + pavement + 1.6 m | 0.8 m short of the stop bar drawn across its way in, else the crossing drawn there, where that is near the junction's own line; else as before |
| parked cars, arrivals, pull-outs | `PARK_LANE` (`fleet.mjs`, `view.mjs` parked fallbacks, pull-out `dodge`) | `half − 1.0` | the parking lane drawn (else 1.1 m in from the drawn kerb) |
| parked cars | `spotOf` / `kerbSpot` | the kerb drawn (`ctx.kerbAt`, `kerbParking`) | unchanged (already drawn) |
| buses | `busPath` lane and kerb arrays, `busSide` | `laneOffset` / `LANE` from the OSM line; in to `half − 1.45` at stops | the kerb lane painted; in to 1.45 m from the drawn kerb where a parking lane is drawn |
| buses | stop poles (`buildLines`, `standAt`) | `muni-routes.json` / GTFS, snapped to OSM nodes, settled on the drawn kerb | unchanged (outside source; see Left) |
| bicycles | `BIKE_LANE` / `bikeStretch` | OSM `cycleway` tags + the OSM half width | the bike lane's band as laid; else the kerb's side of the kerb lane painted |
| bicycles | route choice (`Streets.bikeCost`) | OSM `cycleway` tags | unchanged (see Left) |
| walkers | pavement line (`City.walkOffset` → `pavementRoute`, `walk-rails.mjs`) | the drawn kerb (stepped off `ctx.roadAt`) + half the gap to the fronts, at most 1.6 m | the middle of the walk as laid beside the drawn kerb (0.5–2.6 m out), never nearer the fronts than before |
| walkers | crossings (`pavementRoute`) | inferred corner-to-corner lines (the OSM crossing ways enter only as paths: `streets.crosswalks` is empty in the live view) | each crossing moved onto the middle line of the crossing drawn within 4 m of it (by the corners) |
| sweeper, refuse truck | `kerbProfile`, `kerbOf` | the drawn kerb along OSM street lines | unchanged |
| everyone | street graph (who meets whom), turn bans (`turn-rules.json`), signals (inferred from road class) | OSM / outside file | unchanged, by the brief (the topology may stay the map's) |

## Measured

Method: `node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 --js tools/dev/traffic/track.js --js tools/dev/drawn_nav/stats.js --js tools/dev/traffic/motion.js --js tools/dev/lane_audit/audit.js --measure`,
one headless City load per run, real clock (track.js follows the traffic round you for its own
span; stats.js samples every vehicle and walker within 150 m four times a second for 120 s).
"Off" is the same build with `globalThis.__kerbsideDrawnNav1218 = false` before load. The off code
path did not change between the builds measured (every later change is behind the switch), so the
5 off runs pool rounds final/b/c/d; the 2 on runs are the committed build (round d). Each run's
figures are in the right-hand columns; summary in
`docs/traffic-audits/2026-12-18-drawn-nav-summary.json` (`python3 tools/dev/drawn_nav/compare.py`).

The camera stands where the City puts you, and which streets the tracker follows differs run to
run (car-minutes 268–630; d-off-1 followed only 402 car samples), so the traffic-flow rows below
vary a lot between runs of the same mode. The lane rows do not.

| figure | off (5 runs) | on (2 runs) | off, each run | on, each run |
|---|---:|---:|---|---|
| City load (s) | 145.6 | 145.5 | 145 / 148 / 145 / 144 / 146 | 145 / 146 |
| car-minutes followed (track) | 414.3 | 459.1 | 462.7 / 497.8 / 387.5 / 455.4 / 268.1 | 630.0 / 288.1 |
| stalls over 30 s / 100 car-min | 11.9 | 21.6 | 11.0 / 11.9 / 1.290 / 11.0 / 24.2 | 31.4 / 11.8 |
| stalls over 60 s / 100 car-min | 3.632 | 9.920 | 0.000 / 0.000 / 0.258 / 0.000 / 17.9 | 19.8 / 0.000 |
| stalls over 120 s / 100 car-min | 1.716 | 2.381 | 0.000 / 0.000 / 0.000 / 0.000 / 8.578 | 4.762 / 0.000 |
| spins / 100 car-min | 0.311 | 2.956 | 0.216 / 0.603 / 0.516 / 0.220 / 0.000 | 1.746 / 4.166 |
| snaps near you / 100 car-min | 6.415 | 2.847 | 1.729 / 3.817 / 15.2 / 5.710 / 5.595 | 2.222 / 3.472 |
| hops near you / 100 car-min | 6.269 | 9.215 | 4.106 / 5.022 / 12.4 / 0.878 / 8.951 | 5.238 / 13.2 |
| under way over the kerb (% car-time) | 1.321 | 0.387 | 0.869 / 1.305 / 0.306 / 1.204 / 2.920 | 0.383 / 0.392 |
| queue move-off lag, mean (s) | 4.785 | 3.594 | 7.181 / 6.480 / 5.912 / 2.026 / 2.325 | 3.579 / 3.608 |
| queue move-offs over 3 s (%) | 34.0 | 21.8 | 31.1 / 37.1 / 45.5 / 18.6 / 37.5 | 26.0 / 17.6 |
| cars: mean distance from drawn lane middle (m) | 1.132 | 0.108 | 1.150 / 1.140 / 1.055 / 1.153 / 1.162 | 0.129 / 0.088 |
| cars: within 0.5 m of drawn lane middle (%) | 10.3 | 93.8 | 11.9 / 8.000 / 15.7 / 8.200 / 7.700 | 92.4 / 95.3 |
| cars: centre off drawn carriageway (%) | 2.180 | 0.150 | 4.700 / 3.000 / 0.100 / 3.100 / 0 | 0.100 / 0.200 |
| cars: samples compared | 17909.4 | 23688.5 | 21542 / 16522 / 24584 / 26497 / 402 | 27368 / 20009 |
| taxis: mean distance from drawn lane middle (m) | 1.070 | 0.084 | 0.967 / 1.104 / 1.108 / 1.102 / - | 0.122 / 0.046 |
| taxis: within 0.5 m of drawn lane middle (%) | 12.9 | 94.8 | 13.8 / 8.600 / 18.4 / 10.7 / - | 92.9 / 96.8 |
| taxis: centre off drawn carriageway (%) | 1.175 | 0.000 | 4.700 / 0 / 0 / 0 / - | 0 / 0 |
| taxis: samples compared | 1415.8 | 1423.0 | 1462 / 752 / 2294 / 1155 / - | 950 / 1896 |
| bikes: off drawn carriageway (%) | 1.040 | 5.950 | 0.600 / 0.800 / 1.100 / 2.700 / 0 | 0.900 / 11.0 |
| walkers: on the drawn walk (%) | 84.3 | 80.0 | 85.3 / 84.1 / 85.7 / 84.5 / 82.1 | 81.6 / 78.4 |
| walkers: in road at a crossing/junction (%) | 5.400 | 4.900 | 5.300 / 6.800 / 3.500 / 4.700 / 6.700 | 4.200 / 5.600 |
| walkers: in road elsewhere, astray (%) | 4.620 | 4.000 | 3.700 / 4.100 / 5.300 / 4.400 / 5.600 | 4.100 / 3.900 |
| walkers: on other ground (%) | 5.620 | 11.2 | 5.600 / 5.000 / 5.500 / 6.400 / 5.600 | 10.1 / 12.2 |
| walker samples | 37014.0 | 47439.5 | 57104 / 46454 / 28166 / 47302 / 6044 | 33570 / 61309 |
| mean moving speed (m/s) | 4.547 | 3.987 | 3.083 / 3.989 / 4.608 / 4.402 / 6.652 | 3.705 / 4.269 |
| standing in the lane (% of under-way samples) | 52.2 | 66.4 | 72.8 / 70.6 / 34.8 / 51.2 / 31.5 | 70.7 / 62.1 |
| trips completed / car-minute | 0.202 | 0.103 | 0.067 / 0.051 / 0.166 / 0.086 / 0.638 | 0.058 / 0.148 |
| buses: turning samples with body off carriageway (%) | 7.740 | 4.600 | 10.2 / 10.2 / 3.900 / 10.6 / 3.800 | 2.500 / 6.700 |
| buses: straight samples with body off carriageway (%) | 1.640 | 0.750 | 2.900 / 2.700 / 0.600 / 1.300 / 0.700 | 0.500 / 1.000 |
| frame time p50 while counting (ms) | 59.0 | 65.3 | 65.4 / 61.6 / 52.4 / 63.6 / 52.1 | 69.5 / 61.2 |
| frame time p99 while counting (ms) | 158.3 | 141.5 | 215.6 / 136.2 / 115.9 / 239.2 / 84.4 | 148.6 / 134.4 |
| cars shaking (% car-time) | 0.897 | 0.801 | 0.530 / 1.057 / 0.914 / 1.315 / 0.669 | 1.453 / 0.149 |
| car jumps / car-min | 0.499 | 0.428 | 0.679 / 1.023 / 0.070 / 0.348 / 0.376 | 0.552 / 0.303 |
| walkers astray in road (% moving) | 4.669 | 3.622 | 2.258 / 3.834 / 4.399 / 3.892 / 8.962 | 4.551 / 2.693 |
| walkers backwards (% moving) | 0.219 | 0.324 | 0.248 / 0.214 / 0.216 / 0.229 / 0.188 | 0.351 / 0.297 |
| walkers in road off a mapped crossing (% moving) | 16.4 | 16.0 | 14.7 / 14.0 / 15.2 / 13.1 / 24.9 | 16.7 / 15.3 |
| passing parked cars with under 0.2 m (%) | 38.5 | 40.9 | 51.1 / 31.0 / 35.9 / 28.8 / 45.5 | 48.4 / 33.3 |
| lane audit: city lane vs painted lane middle over 0.5 m (%) | 93.8 | 4.216 | 93.8 / 93.8 / 93.8 / 93.8 / 93.8 | 6.351 / 2.081 |
| lane audit: within 0.25 m (%) | 5.358 | 93.0 | 6.183 / 6.183 / 4.120 / 6.183 / 4.120 | 89.0 / 97.1 |
| lane audit: samples compared | 2019.0 | 3241.5 | 1019 / 1019 / 3519 / 1019 / 3519 | 4897 / 1586 |
| lane audit: city lane on a painted line (m) | 2047.0 | 152.5 | 1079 / 1079 / 3499 / 1079 / 3499 | 289 / 16 |
| lane audit: city lane within 1 m of an island (m) | 11.6 | 19.5 | 6 / 6 / 20 / 6 / 20 | 33 / 6 |
| heap after GC (MB) | 2193.0 | 2202.0 | 2178 / 2037 / 2511 / 1842 / 2397 | 2570 / 1834 |
| frames at the end (6 s): fps | 16.0 | 13.8 | 15.7 / 15.8 / 15.2 / 14.1 / 19.2 | 13.9 / 13.6 |
| frames at the end (6 s): p95 (ms) | 93.3 | 108.3 | 99.9 / 100 / 83.4 / 100 / 83.4 | 100 / 116.6 |

**Following the painted lanes** (what the owner asked about):

- cars were a steady 1.13 m off the middle of the painted lane with the map off (10% within
  0.5 m) — the sim's lanes and the paint's lanes were two models; on, 0.11 m (94% within 0.5 m);
  taxis the same (1.07 m → 0.08 m);
- the lane audit (every sim lane against the painted lane middles along the drawn streets): sim
  lane more than 0.5 m off the paint 93.8% → 4.2%; lane laid on a painted line 2,047 m → 153 m;
- cars' centres off the drawn carriageway 2.2% → 0.15%; under way over the kerb 1.3% → 0.4% of
  car-time;
- buses: body off the carriageway while turning 7.7% → 4.6% (bar ≤ 10%), straight 1.6% → 0.8%;
- queues move off sooner: mean lag 4.8 s → 3.6 s, move-offs over 3 s 34% → 22%.

**Not better, or worse, with the map on:**

- **stalls over 30 s: 11.9 → 21.6 per 100 car-minutes** (every on run measured across the rounds:
  13.6, 31.7, 9.6, 42.1, 31.4, 11.8; off: 11.0, 11.9, 1.3, 11.0, 24.2). The top reasons on are
  "the car ahead" and "red light"; not found in the time given. Spins 0.3 → 3.0 /100 car-min
  (most at one arterial dogleg, bends 94°/−89° over 4.7 + 5.3 m; the link rule above did not
  clearly remove them: on runs 3.3, 2.0, 1.9, 0.8, 1.7, 4.2);
- trips per car-minute and standing share are dominated by which streets the tracker followed
  (d-off-1: 0.64) and are not comparable here;
- walkers: on the drawn walk 84% vs 80%, "other ground" 5.6% → 11.2% in the round-d runs
  (rounds final/b/c on: 1.8–6.4%); astray in the road 4.7% → 3.6%. Mixed; see Left;
- frame time p50 59 → 65 ms, p99 158 → 142 ms, heap 2193 → 2202 MB, City load 145.6 → 145.5 s:
  no change beyond run-to-run noise (the map costs ~15 ms to read at load, warm-up 4 ms slices).

**Static checks** (`tools/dev/drawn_nav/static.js`, one load each, same drawn window;
`docs/traffic-audits/2026-12-18-drawn-nav-static.json`) — no traffic involved, so one run each:

| check | off | on |
|---|---:|---:|
| bike line inside the painted bike band (443 bands matched) | 46.7% | 93.2% |
| bike line, mean distance from band middle | 1.20 m | 0.28 m |
| walk line on the pavement as laid (1,724 street sides) | 87.3% | 87.6% |
| walk line in the road | 3.0% | 2.9% |
| approaches with a bar drawn whose first car stops 0–2 m short of it (18) | 0 | 8 |
| … stops past the bar | 18 | 10 (bars 10–30 m back; old line kept) |


## Left

- **Long stalls and spins are worse with the map on** (above). Most likely where lanes meet at
  corners and doglegs: the drawn lanes either side of a junction are not the same offsets the
  old arithmetic gave, and queues/turns were tuned on the old ones. Worth a focused pass with
  `tools/dev/traffic/track.js` episodes before relying on the switch being on.
- **Walkers on "other ground"** rose in the round-d runs (10–12% vs 2–6% in earlier on runs and
  5.6% off) — not explained; possibly the crossing moved onto the drawn one, or just where the
  camera stood.
- **The street network is still the map's.** Who meets whom, turn bans (`turn-rules.json`),
  signals (inferred from road class) and bike route choice (`Streets.bikeCost`, OSM `cycleway`
  tags) are unchanged; only where things are along and across a street comes from the drawing.
- **Only the Marina window is drawn.** The drive network covers the whole area (119 km, 9,059
  edges); every stretch outside the window has no paint and answers "none" (about half of all
  answers), and keeps the old offsets there.
- **Bus stops** are still placed from `muni-routes.json` / GTFS and snapped to the network's nodes
  (then settled on the drawn kerb, as before); the drawing has no bus zones to read yet. Buses
  drive the painted kerb lane and pull in to 1.45 m from the drawn kerb.
- **Stop bars**: only 18 of the 89 approaches measured into a junction of three or more ways have a
  bar drawn across them, and 10 of those bars lie 10–30 m back (another junction's bar, or the
  line read across a legend); the car stops at a bar only when it is within 3 m nearer / 8 m
  further back than the junction's own line, so those 10 keep the old line. Service vehicles still
  use `stop_line_m` (5 m) from the node.
- **Walkers**: the pavement line moved to the middle of the walk as laid, but the share of walk
  points on the walk barely moved (87.3% → 87.6% static): the old line, 1.6 m past the kerb, was
  already on it almost everywhere; the rest is where no walk is drawn (driveways, plazas, the
  window's edge). Walkers astray in the road did not improve measurably either.
- **Bikes in traffic**: no rider was sampled on a bike-lane street in any run (bike traffic is
  thin in the measured window), so the bike-lane figure is from the static check only.
- **The measuring tools follow the current guest.** `tools/dev/traffic/track.js` and `motion.js`
  asked the first region's carriageway after it had been replaced; their "over the kerb" and
  "off road" figures from before 2026-12-18 are suspect after the first ~3 minutes.
