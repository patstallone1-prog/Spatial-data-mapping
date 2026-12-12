# 118 · Turn boxes, the kerbs as drawn, and driveways

2026-12-11. The owner's ask, after docs/117's before-and-after showed cars over kerbs, off the
road and in buildings:

> proceed with the car over curb car off road and bike through building fixes ... survey every
> marina corner then depending on the lane count how sharp the turn is each car could be given a
> turn box where it has to be in x lane x feet before then begin turn and make turn at x angle
> then slow down straighten out drive along new road and if it is not able to get into the
> correct lane by the end of box or other criterion fail beyond recoverable means the car just
> keeps going straight and recalculates the next block.

## What the audit showed was going wrong

`tools/dev/traffic/audit.js` now records, for every car or bicycle it finds off the road, where it
was on its own route: which piece, how near the corner at either end and how sharp that is, the
street's class, width and lanes, and how far the vehicle stood from the piece's centre line. A
180 s run with those details sorted the cases into three causes:

1. **Driveways through houses.** A trip from a garage, a bicycle's door or rack, or a car-park
   stall began with one straight piece from the door to the *nearest corner node* -- up to fifty
   metres, through whatever houses stood between. Every bicycle found inside a building was on
   that first piece (class `service`, half width 3 m), and so were the cars found in buildings
   near their homes.
2. **Two different streets.** The page draws each carriageway from the measured kerbs (module 08,
   `insideCarriageway`); the cars' routes follow the map's street lines and widths. The two can be
   a metre or two apart, so a car driven exactly in its lane on its route was over a kerb that
   the drawing put in its way -- on straights as well as at corners.
3. **Turns tighter than a car steers.** The turn planner (`planTurn`, 2026-11-25) tried legs as
   short as 1.5 m to keep a corner inside the kerbs; round a right angle that is a 1.8 m radius --
   a turn on the spot -- and where even that failed it took the plan least over the kerb.

## What was done

### Driveways (`Streets.nearestDriveEdge`, `City.driveOut`, fleet.mjs)

A spot with no kerb of its own (a garage, a drive, a rack, a leaning bicycle, a stall) is now left
straight out to the *nearest point of the nearest drivable street* (within 45 m), and the trip
goes on along that street to whichever of its ends it may lawfully drive towards -- the one nearer
the far end of the trip. Arriving is the same the other way about. Nothing is driven across a
block to a corner any more.

### Turn boxes (`people.mjs`: `turnBox`, `surveyTurns`, `routeTurnBox`)

Once the road is drawn round you, the page hands its carriageway test to the turn planner
(`setCarriageway`), and every turn at every junction of the district is surveyed, a few
milliseconds a frame. For each way in, way out and the lanes they have, the box holds:

| field | what it is |
|---|---|
| `laneIn`, `laneOut` | the lane the turn is made from and into (a right from the kerb lane, a left from the leftmost) |
| `entry_m` | how far before the corner the car must be in that lane: 20 m plus 30 m for each lane it may have to cross |
| `legs` | where the turn begins and ends, before and after the corner's point |
| `radius`, `deg` | how sharp it is; never under `min_radius_m` (4.2 m at the car's middle) |
| `speed` | how fast it is taken: round that radius at 2.2 m/s² sideways, between 2.2 and 4.5 m/s |
| `over`, `clear` | how far its best plan still goes over a kerb *as drawn*; clear when not at all |

The planner now checks every plan against the kerbs as drawn as well as the route's own widths,
and never plans tighter than a car can steer.

**A turn no car can make is planned round.** Where a turn's best plan is still over the kerb by
more than 0.6 m, or tighter than a car steers, and the street goes on straight, the turn is
*banned* (`Streets.turnBan`): routes are planned straight on to turn at the next block, as the
owner described. Where the street does not go on (a dead end, a bend), the turn stays, planned as
well as it can be.

**Not in the lane by the end of the box.** A driven car (Drivers, the cars near you) that is still
waiting for a gap to move into its turn lane when it reaches the junction -- within 14 m of the
corner -- goes on straight, and the rest of its trip is planned again from that junction without
that turn (`st.missTurn`, `lookAhead`, `spliceRoute`).

**Slowing down for it.** Drivers already braked for every turn to 4.5 m/s; each turn is now taken
at its own box's speed, braked down to before it.

### The last pass keeps wheels on the road (`solid.mjs`)

As the last pass keeps nothing inside anything else (docs/117), it now keeps every car and bicycle
under way on the carriageway as drawn: one whose body has gone over a kerb is set back on the road
sideways -- never along its way -- by the least that does it (0.1 m steps, at most 2.2 m), never
into another vehicle, and the shift is let go as soon as it is not needed. Cars pulling out of or
into their own spot (within 12 m of either end of the trip) are left to it: that is where they go
off the road by right.

## Before and after

Before = `?fixes1211=0` in the address (turn boxes, driveways, road keeping and missed turns off
from the page's start; docs/117's pass on in both), after = on; one run straight after the other,
300 s each, the same box round Chestnut and Fillmore. Raw output:
`docs/traffic-audits/2026-12-11-{before,after}.json`. Cells are episodes / agents / seconds.

| row | before | after |
|---|---|---|
| car corner over the kerb | 75 / 36 / 42 | **32 / 10 / 9** |
| car centre off the road | 43 / 24 / 48 | **42 / 11 / 27** |
| car inside a building | 8 / 4 / 133 | **5 / 5 / 57** |
| car at its own spot (garage, drive, lot) | 300 / 18 / 122 | 8 / 7 / 5 |
| bicycle corner over the kerb | 11 / 6 / 3 | **0 / 0 / 0** |
| bicycle off the road | 21 / 7 / 41 | **2 / 2 / 2** |
| bicycle inside a building | 7 / 5 / 49 | **1 / 1 / 4** |
| car into car / bicycle / person | 1 / 0 / 0 | 0 / 0 / 0 |
| person into person | 0 | 1 / 2 / 1 |
| person stood in a roadway | 170 / 71 / 58 | 144 / 33 / 46 |
| most cars in the box | 129 | 85 |
| city code per frame (follows the traffic) | 11.2 ms | 6.5 ms |

It was late evening and the traffic fell between the two runs (129 cars to 85). Two earlier pairs
the same night, at like traffic, went the same way: corners over the kerb 45/25/22 to 22/17/6 and
39/18/19 to 19/12/5; cars in buildings 8/5/95 to 2/2/59 and 13/6/129 to 2/2/11. The city's own
cost per frame was the same on and off at like traffic (10.9 and 10.8 ms).

The survey: 422 junctions, 2,094 turns; 1,296 clear inside the kerbs as drawn, 798 not quite,
**245 banned** (12% -- under the 15% the survey will ban). 252 turns have less straight before
them than their lane change needs (`short`).

**What is left.** Most of the cars still off the road stand at two skewed junctions in the west of
the box (near -1608, -310 and -1570, -197), where the drawn carriageway's edge cuts 1-3 m inside
the street line the routes follow; a queue waiting there is set across sideways only where the
whole queue can go together. The cars still found in buildings are a handful a run, drawn 24-98 m from
their day's route line -- most likely the cars-near-you engine driving a way of its own (a jam
detour); not yet confirmed. Both are the next
pieces: the routes' street lines taken from the drawn carriageway at skewed junctions, and the
engine's detours checked against the buildings.

## Switches

`globalThis.__kerbsideFixes1211 = false` turns all of today's off (driveways, the survey and its
bans, missed turns, the road keeping in the last pass) for the before-and-after.
`kerbsideCity().turnBoxes()` lists the survey's figures, the banned turns and the boxes that are
not clear; `turnBoxes(true)` every box.

## Files

- `docs/city/people.mjs`: `nearestDriveEdge`, the turn boxes and the survey, the carriageway check
  and the steering limit in the turn planner, the ban in `turnCost`.
- `docs/city/fleet.mjs`: `driveOut` in `legRoute`; box speeds, missed turns and `spliceRoute` in
  Drivers.
- `docs/city/solid.mjs`: vehicles kept on the road.
- `docs/city/view.mjs`: the survey wired in (`surveyCorners`); `turnBoxes` on `kerbsideCity()`;
  the bicycles carry their route for the pass and the audit.
- `tests/city_turn_boxes.test.mjs`, `tests/city_solid.test.mjs`.
- `tools/dev/traffic/audit.js`: where each off-road vehicle was on its route.
