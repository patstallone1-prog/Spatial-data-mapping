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

Not measured yet. The live before-and-after (`tools/dev/traffic/audit.js`, today's fixes off then
on, back to back) could not be run on 2026-12-11: the headless city page stalled while loading on
the test machine -- with the unchanged code from main as well -- so no figure here is from the
city. One run that did finish was read before the page had loaded the streets; it showed the
survey starting before the road was drawn and banning half of all turns, which is why the survey
now waits until three quarters of the street points round you are drawn, follows each way out
40 m, and refuses to ban more than 15% of turns. To run once the machine is free:

    node tools/dev/kb_page.mjs --mode city --timeout 1500 --settle 20 \
      --eval "(window.__auditSeconds=300, globalThis.__kerbsideFixes1211=false)" --js tools/dev/traffic/audit.js > before.json
    node tools/dev/kb_page.mjs --mode city --timeout 1500 --settle 20 \
      --eval "(window.__auditSeconds=300, globalThis.__kerbsideFixes1211=true)" --js tools/dev/traffic/audit.js > after.json
    python3 tools/dev/traffic/compare.py before.json after.json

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
