# 135d — Buses driven as buses (2026-12-17)

The owner, City mode in the Marina, 2026-12-16:

*"Buses need slightly different rules than normal cars. I noticed they are trying to turn the same
way, hitting sidewalks and poles, then still glitching, while normal cars have been driving well."*

## What was wrong (measured before any change)

Route buses are not driven by `fleet.mjs Drivers`. `transit.mjs busesAt` places each one from the
real clock along its line's timetable, and the page draws exactly that pose. Before this change the
pose was `busPlace`: a point on the kerb lane's line (`alongRoute`, the car's `TURN_LEAD.long`
corner curve), with the 12.2 m body laid along that line and centred on it.

Three causes, each seen in the measurements below:

1. **A car's corner, a bus's body.** The curve is sized for a car. A bus's back axle is 7.2 m
   behind its front one, so on a real bus the back wheels cut inside the curve (off-tracking).
   The old body did not follow any axle. It was a rigid stick centred on the curve, so its back
   half swung *out* of the turn and its front corner went over the inside kerb, where the poles
   are. Turning buses were off the drawn carriageway in 21.7% of samples (cars in the same page:
   about 7.8%).
2. **Each leg was a separate route.** The way into a stop's node and the way out of it were
   different routes. At every stop node the bus pivoted at once, with no corner. The yaw rate
   reached π per 0.2 s (15.7 rad/s), and the sweep found 892 jumps (drawn displacement more than
   0.6 m from speed × time).
3. **Stops.** A stand was put at the stop node with a fixed kerb offset (`BUS_KERB_M`), not at the
   pole or the kerb as drawn. In 245 of 449 stand samples there was no kerb within 4 m of the
   bus's right side: it stood in the lane. (The pole was on the bus's left in 515 of 694 samples,
   but that is mostly the pole data: see "left".) No turn slowed the bus: its median speed in a
   turn was 6.5 m/s, the same as its cruise.

## The rules (`docs/city/bus-path.mjs`, wired in `transit.mjs layLine` / `busesAt`)

- **One path per line.** The legs of a line are joined into one route (`joinRoutes`). A short
  spike (under 30 m), where a leg doubles back down a side street to a stop's node, is cut where
  it turns (`unspike`). A longer down-and-back is kept and driven: cutting it took the stop off
  the way and doubled the drive's speed. Each join is looked for no further along than the legs
  as given, not where the way passes the same node again. Clusters of tiny bends at a junction
  are merged into one corner (`MERGE`), so a stop node is just a point along the way.
- **The front axle has the path; the back axle follows it as a trailer does.** The rear axle is
  integrated as a tractrix a wheelbase behind the front, and the body is drawn from the axles.
  So the body cuts inside a turn exactly as far as a real bus does, and its pose is always the
  path's. No correction ever moves it.
- **Each corner is planned for the body** (`planCorners`):
  - The front goes further into the junction than a car before it turns (a later turn).
  - It swings out into the street it turns into (`swing_out` up to 5.5 m, `swing_in` up to 3 m),
    then comes back to its lane.
  - The legs are measured from where the swung lane lines meet (`cornerZone`).
  - Each candidate plan's whole swept outline is tested against the carriageway as drawn
    (`people.mjs carriagewayAt`, and `islandAt` for the kerb islands). Where that is not known
    yet, the streets' own widths are used.
  - The cheapest plan that clears is kept: least swing, legs nearest a car's. Crossing the
    middle line of a two-way street costs more.
  - A turn the map draws over two or three bends close together (within `MERGE.span_m`) is
    planned as one corner.
  - The sharp turns are planned first; gentle bends fill the room left.
  - A plan is kept per corner shape (`CORNER_PLANS`) for every line that meets it again.
- **Kept on the road between corners.** Where the swept body still touches a kerb (a jutting
  kerb, a lane drawn too close to it), the front path is eased sideways, up to 2.5 m, smoothed
  along 8 m (`keepOnRoad`). A lane whose edge comes within 0.25 m of the drawn kerb is moved off
  it (`nudgeLanes`).
- **Slower in turns, smooth from and to a stand.**
  - Speed is capped by curvature at `a_lat` = 1.1 m/s², about what a standing passenger takes,
    with a floor of 2.2 m/s.
  - It accelerates at 0.9 m/s² from a stand and brakes at 1.1 m/s² for the next.
  - The cruise between is bisected so the leg takes exactly the timetable's time.
  - If even the slowest cruise is early, the bus arrives early and stands, instead of crawling
    the block.
- **Stops** (`standAt`, `standD`):
  - The front door is by the pole: the pole's place along the way plus `door_m` (1.2 m).
  - The stand is clear of every junction and turn: nose short of it, or tail past it plus
    1.5 wheelbases after a turn. It is never past the turn where a line doubles back.
  - The bus pulls in over 26 m to the kerb as drawn along its whole length (minus a 0.35 m gap),
    and back out over 21 m.
  - Once the kerbs are drawn, a stand whose body would be over a kerb is moved along the way to
    the nearest place where it is not (±25 m, never within 20 m of the next stand). A place in a
    junction is accepted only if it is much better.
- **Long bodies.** `LONG_BODIES` / `longBody` give length, width, wheelbase and overhang for the
  bus (New Flyer XT40), box truck, ProMaster van, refuse truck, sweeper and ambulance. Only route
  buses use the path so far (see "left").

### In the page

- **Tracks are built ahead.** Each drive's track is built once and cached (LRU of 160). Each
  frame, `view.mjs` calls `prepareBusTracks`, which builds the tracks coming up for buses within
  600 m, for at most 3 ms. `busTrackStats` counts the builds and their time.
- **Far buses are placed roughly.** Buses more than 490 m away are only roughly placed (`near`
  in `busesAt`). Nothing is planned for them.
- **A track in use is kept.** A track a bus is driving on stays until the bus leaves it, whatever
  is drawn meanwhile (`TRACK_IN_USE_MS`). A new track under a moving bus would make it jump.
- **No step at the stand.** A dwelling bus stands where its drive brought it.
- **A held bus reports its real speed.** A bus held behind traffic or at a light reports the
  speed it is held to (`holdBuses`), so its wheels and the traffic behind it see it slow.

## Measurements

**Method.** The two sources below measured the same things.

1. *The node harness* (scratch, not committed). It ran the page's own Marina district, taken
   from a City run:
   - 56 lines, 239 routes;
   - the carriageway as drawn: `roadAt` sampled every 0.25 m over the area;
   - the 269 island rings.

   It rebuilt the lines with the old code (`busPlace`) and the new, then swept every bus for
   30 min, from Wednesday 17:00 PST, every 0.2 s. On each sample it tested the body outline
   (every 1 m along both sides, 0.1 m inset) against `roadAt` and the islands.
2. *The page.* `kb_page --mode city` ran the same sweep through `kerbsideCity().busesAt` (a
   read-only accessor; for the old run it was added to the old code for that run only). It also
   read 150 s of the live drawn cars and buses near Fillmore & Chestnut, with the frame times.

**Old vs new, the sweep (30 min, every bus in the area, every 0.2 s):**

| | old (page) | new (page) | old (harness) | new (harness) |
|---|---|---|---|---|
| moving samples with any body point off the carriageway | 5.89% | 4.49% | 6.08% | 4.49% |
| … not counting those whose own middle is off (route data) | — | — | 3.10% | 2.79% |
| turning samples off (yaw rate > 0.12 rad/s) | 20.5% | 15.1% | 21.7% | 14.8% |
| jumps | 514 (> 1 m) | 6 | 892 (> 0.6 m) | 4 |
| yaw-rate spikes | 1023 (> 1 rad/s) | 0 | 1208 (> 0.8) | 7 |
| max yaw rate | 15.7 rad/s | 1.0 rad/s | 15.7 | 0.98 |
| speed in turns p10 / p50 / p90 (m/s) | 5.6 / 6.5 / 7.3 | 2.5 / 4.1 / 6.1 | same as page | 2.4 / 4.0 / 6.1 |
| stand samples with a kerb within 4 m of its right side | 204 / 449 | 554 / 629 | 204 / 449 | 566 / 630 |
| stand samples with the body over a kerb | 0 (it stood in the lane) | 220 / 17830 | 220 / 17610 | 0 / 17610 |

The remaining sweep jumps are all one thing, and the old code has it too: a timetabled trip
ends, and the next trip of the same bus id starts at its first stop.

**Live in the page** (150 s near Fillmore & Chestnut, one read each 60 ms; old and new runs
made the same way, on the same machine):

| | old | new |
|---|---|---|
| buses: moving reads off the carriageway | 75 / 3391 (2.2%) | 58 / 3610 (1.6%) |
| buses: jumps (> 1 m off speed × time) | 252 | 19 |
| buses: yaw spikes (> 1 rad/s) | 18 | 0 |
| cars: moving reads off | 1420 / 116558 (1.2%) | 1823 / 126798 (1.4%) |
| cars: turning reads off | 332 / 5985 (5.5%) | 404 / 6654 (6.1%) |
| cars: jumps | 1374 (1.2%) | 1563 (1.2%) |
| vans and trucks (Drivers): moving reads off | 115 / 14479 | 75 / 15017 |
| frame time p50 / p99 / max (ms) | 66.6 / 333 / 10516 | 66.7 / 350 / 10450 |

- **Buses.** Of the 19 bus jumps left, 13 are a late bus making up its time at 1.25 × speed
  (`holdBuses`, unchanged) and 6 are a bus held behind a car.
- **Cars.** The cars' figures move about this much from run to run: an earlier old run had
  1.7% off and 7.7% turning off. Buses do not drive the cars; cars only meet them in `wayAhead`.
- **Frame times.** These are headless figures. The 10 s frame is in both runs.
- **Track building.** Over the whole run 944 tracks were built: 50 took over 16 ms, 6 over
  50 ms, 2 over 100 ms (the longest 295 ms, a 2 km drive). 906 of them were built by the
  measurement sweep itself. In the 150 s of play, 11 were built, all ahead by
  `prepareBusTracks`, none while placing a bus.

## Tests

`tests/city_bus_path.test.mjs`:

- A right-angle right turn on two-lane streets (9 to 14 m wide): the swept body clears the
  inside kerb (worst < 0.1 m), and the plan swings wide and turns late. The same body with its
  front on a car's corner (`planTurn`) goes more than 0.5 m over.
- Left turns clear (< 0.25 m). On a 24 m street the swing never crosses the middle line.
- It slows for the turn: below 4.5 m/s and below 0.7 × cruise. Lateral acceleration stays under
  1.35 × `a_lat`. Speed is 0 at both stands, and the leg takes exactly the timetable's time.
- Nothing jumps: every 0.1 s it moves as far as its speed says (±0.12 m) and turns slower than
  0.8 rad/s.
- `joinRoutes` cuts a leg's spike down a side street.
- At a stop on a grid town it stands:
  - with the pole on its right and its front door within 1.5 m of it;
  - square to the street, at the kerb (±0.15 m);
  - clear of the junction;
  - and back in its lane between stops.

The whole node suite passes, including `city_npc`: a rider boarding finds the bus standing at
the stop.

## What is left

- **Map and route data.** About half of what is still off is a route running where the
  carriageway is not drawn, so the bus's own middle is off the road:
  - the 43 on Bay by Buchanan;
  - hairpins of 110–140° around the wedge islands at Richardson & Lombard (Golden Gate Transit,
    the 28) and Lombard & Lyon (the 43). A 12 m bus cannot make these inside the drawn
    carriageway, and the old code only "made" them by pivoting in place.
  - The OSM centreline crosses the drawn triangle island at Fillmore & Chestnut.
  - GTFS poles on Lombard sit near the street's middle.
  - About a third of the poles within 25 m of the way lie left of its centreline, for example
    the 22 at Fillmore & Bay, 5.2 m left. The bus stands at the right kerb whatever the pole
    says, which is why the page counts the pole on the bus's left at 472 of 704 stand samples.
  - The street router sends the 22 northbound from Chestnut round by Webster and Union and back
    down Fillmore to Lombard: a turn it may not make at the Fillmore & Chestnut island.
  - Some stop nodes are on the wrong street.
  - Island, sidewalk and centre-parking geometry were not touched (outside this change).
- **No kerb returns.** The carriageway as drawn has sharp inside corners, so even on wide streets
  a bus in the kerb lane plans a 4–5.5 m swing that a real kerb radius would not need.
- **Vans and trucks driven by `Drivers`.** They do not yet use the path; `LONG_BODIES` is ready
  for them. In the page they were already off less than cars: 0.5–1.0% of moving reads,
  4–5.5% of turning reads, across the runs.
- **Buses do not yet react to traffic.** Route buses still follow the timetable along their
  path (holds add lag). They do not steer round traffic.
