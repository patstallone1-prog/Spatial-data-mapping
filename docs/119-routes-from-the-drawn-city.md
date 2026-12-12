# 119 · Routes from the drawn city

2026-12-12. The owner's ask, after docs/118 left cars off the road at two skewed junctions and a
few inside buildings:

> fix both and make sure the routes being given are from the drawn city not from Openstreet or
> any external service.

## Where the routes came from

No external service is asked for a route. Every car's, bicycle's and walker's way is worked out
in the page (`Streets.route`, an A* over the district's streets in `docs/city/people.mjs`), and
the district's streets are the region's own street list -- the same list the page draws the city
from (`regionData().ways`: the guest region's `DATA.ways`, or the host's).

The page does three things to that list before it draws it, and the routes had only two of them:

| what the page draws | the routes before | now |
|---|---|---|
| each street moved onto the city's kerbs (`recentreStreetsOnOfficialKerbs`) | had it (the same objects, moved in place) | the same |
| each bend rounded (`filletStreetBends`) | had it (the same) | the same |
| each street's **width as drawn**: clamped to the room between its facades and to the next street (`clampRoadWidthsToNeighbours`, `renderedRoadWidth`), and along its kerb where it follows one (`halfWidthAt`, `_spans`) | the width **as mapped** (`road_m`), then re-measured from the kerbs at each piece's middle where both kerbs were found | **the width as drawn, point by point** |

So at a junction where the page draws a street narrower than it is mapped -- the two skewed
junctions in the west of the audit's box -- the cars' lanes were laid for the mapped width and ran
a metre or three outside the drawn kerb.

## What was done

- **The page hands the city its drawn widths** (`drawnHalvesOf(way)`, module 08): the half-width
  of the carriageway at each point of a street, from the same values the carriageway itself is
  laid with. The guest regions hand it over too (`cityDrawnHalves`, module 29) and
  `regionData()` passes it on (module 30).
- **The streets are built at those widths** (`Streets.addWay`: `way.halves`, each piece the mean
  of its ends, never under `DRAWN_HALF_MIN_M` = 2.2 m), and a piece whose drawn width is known is
  not measured again from the kerbs (`calibrate`).
- **No car near you is brought to its place across what is not road.** The cars found inside
  buildings in docs/118's runs were drawn 24-98 m from their own route: the close lock
  (`close-lock.mjs`) brings a car whose place has jumped -- a jam's detour, a new trip, put back on
  its day -- to that place in a straight line at its pace, stopping only at walls. Its `open` rule
  for cars now also asks for road as drawn (`ctx.onRoad`), except within 12 m of where the car is
  going (into its garage, drive or stall); and `glideCar` likewise never steps a car off the road
  on its way. A car with no road way to its place stands, and is there once it is out of sight
  (`glideCar`'s lost-car rule, as before).

## The skewed junctions, and the rest of the Marina like them

A raster of the drawn road at the two junctions (Steiner at Chestnut, Steiner at Lombard) against
the route network showed the cars were in their lane on pieces of street the page never draws: short
unnamed links `Streets.joinEnds` adds between street ends. It joined **every** way end to the
nearest point of another street within 9 m -- also an end that already met that street at a shared
corner. At a skewed corner the nearest other point is a few metres up the cross street, and the join
ran diagonally across the corner, over the kerb; routes took it as the shorter way. Now:

- joins are tried shortest first, and one is left out where the two points are already reached by the
  streets within twice its length and 8 m (it only cuts a corner the streets meet at);
- where the road as drawn is known (`ctx.roadAt`, trusted only if most street points are on it), a
  join off the road is left out where the streets reach the same point within 60 m some other way;
- no piece of street is driven where its line runs through a building's footprint
  (`Streets.closeThroughBuildings`, after the district's buildings are known; not its first and last
  4 m, not service ways). A way mapped with few points ran its straight line across blocks the page
  draws with houses on them: 66 of 1,091 live routes at 17:30 had a 120-270 m chord, and the cars
  drawn "in buildings" were in their lane on one. It is still walked.

The same network built both ways from the Marina's streets reaches the same 4,491 drivable points
and routes the same 296 of 600 random trips: nothing is cut off. The turn survey over every Marina
corner is in the table below.

## Parked, and walked to the door

A resident's drive used to end at the door itself: the driver went in from the middle of the street.
Now (`City.walkToAndFromCar`) the car is left at its legal spot -- the kerb as SFMTA paints it, a car
park stall, the garage -- and the driver walks from it to the door, and back to it later. A stop they
went out for (`KEPT_STOPS`) is still stayed at to its end: the walk back comes out of the drive. A
spot not yet known when the day is planned (home, mostly) is found when the walker is first placed
(`carWalkEnds`), as a car's is when it is first driven: found for every driver at once while planning,
the all-day home spots took the kerb from the visitors, and half the traffic went (12-12, measured).

Getting out (view.mjs `alightFrom`): the driver stays in until the car has pulled in, however late the
traffic has it there; sits 2.5 s while it settles, readied meanwhile at the detail their distance calls
for (in the figures' plan, not drawn: `seatedInCars`), so they come out as they will be seen; opens
the door only with nothing coming in the lane beside it within 24 m (California Vehicle Code 22517),
waiting up to 12 s; gets out over 3 s -- Kimodo's `CarExit` take (copied into the crowd's move file by
`tools/avatars/add_crowd_takes.py`, with `CarEnter`) with the page placing and turning the body by
`car-entry.mjs` -- and, out on the road side, walks round behind the car to the pavement.

## Jumping, only out of sight

A car the close lock holds short of its place (the road rule above) is let go to it only when neither
where it stands nor where it goes can be seen with room to spare (`hiddenCar`): past the cars' view
margin by the angle its own length and 6 m more take up from the eye, never within that distance of
the eye. Nothing is done to the camera (no orbiting).

`?fixes1212=0` in the address (or `globalThis.__kerbsideFixes1212 = false` before the district is
built) turns all of this off for the before-and-after; `?parkwalk1212=0` the parking walks alone.

## Route chords: a sign the wrong way round

The cars still "in buildings" after all that were in their lane on route pieces 120-400 m long that
are no street at all: consecutive points of the route with no edge between them. `Streets.search`
drops the node of a *jog* -- a path doubling back by more than `ROUTE_JOG_RAD` (2.6 rad) beside a
piece shorter than `ROUTE_JOG_M` -- and the test had its sign the wrong way round: any turn of more
than 31 degrees beside a piece under 4 m lost its node. Along a curve the page draws every 3.5 m
(Toledo Way, every fillet) node after node went, until one straight chord crossed the back yards.
Fixed (`?fixes1212=0` keeps the old sign for the before).

## Before and after

`tools/dev/traffic/audit.js`, 300 s at 17:30 held, 520 m box round the Marina's middle, one page
each, back to back (`docs/traffic-audits/2026-12-12-{before,after}.json`); episodes / agents / s:

| | before (`?fixes1212=0`) | after |
|---|---|---|
| car corner over the kerb | 19 / 14 / 6 | 18 / 13 / 6 |
| car centre off the road | 28 / 12 / 26 | 8 / 6 / 5 |
| car in a building | 6 / 4 / 31 | 1 / 1 / 0 |
| car into car | 2 / 4 / 106 | 0 |
| bike in a building | 2 / 1 / 9 | 0 |
| person in a building | 1 / 1 / 6 | 0 |
| cars stood still 2 min or more | 33 | 22 |
| most cars in the box at once / all seen | 143 / 348 | 118 / 327 |

The traffic's size varies from run to run (109 to 146 at once in the befores of the day); with the
parking walks' spots found as the days were planned it fell to 62-76, and was put right before this
pair (`carWalkEnds`). Drivers got out of 3 parked cars in the box in the five minutes, 2 going round
behind theirs; 597 cars were let go to their places out of sight. The turn survey over the Marina's
corners: turns over the drawn kerb 224 -> 114, by 3 m or more 56 -> 18 (with fewer, truer corners:
the corner-cutting joins are gone).

Two runs earlier in the day had a crash in the box (people lying hurt in the road for minutes); this
pair had none, and the drivers getting out are now solid to the traffic and wait for a gap.

## Files

- `src/smc/renderer/page/module/08-keeping-things-where-they-belong.js`: `drawnHalvesOf`.
- `src/smc/renderer/page/module/29-one-world-a-region-built.js`, `30-the-living-city.js`: handed on.
- `docs/city/people.mjs`: `Streets.addWay` at the drawn width, `calibrate` leaves it.
- `docs/city/view.mjs`: the widths passed in; the close lock's and the glide's road rule; the switch.
- `docs/city/fleet.mjs`: `walkToAndFromCar`, `carWalkEnds`; the walk's car on `placeOnFoot`.
- `docs/city/people.mjs`: `joinEnds`, `reachWithin`, `closeThroughBuildings`.
- `docs/city/npc-figures.mjs`: the crowd bakes `CarExit` and `CarEnter`.
- `docs/city/models/moves/variants/crowd-{male,female}.glb`: the two takes added.
- `tools/avatars/add_crowd_takes.py`; `tools/dev/traffic/audit.js` (parked cars, get-outs, jumps, turn survey).
- `tests/city_drawn_routes.test.mjs`, `tests/city_park_and_walk.test.mjs`.
