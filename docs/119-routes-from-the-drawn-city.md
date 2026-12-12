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

`?fixes1212=0` in the address (or `globalThis.__kerbsideFixes1212 = false` before the district is
built) turns all three off for the before-and-after.

## Before and after

RESULTS

## Files

- `src/smc/renderer/page/module/08-keeping-things-where-they-belong.js`: `drawnHalvesOf`.
- `src/smc/renderer/page/module/29-one-world-a-region-built.js`, `30-the-living-city.js`: handed on.
- `docs/city/people.mjs`: `Streets.addWay` at the drawn width, `calibrate` leaves it.
- `docs/city/view.mjs`: the widths passed in; the close lock's and the glide's road rule; the switch.
- `tests/city_drawn_routes.test.mjs`.
