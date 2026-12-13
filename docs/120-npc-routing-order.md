# 120 · Order on the street: queues, walkers on rails, riders' routes, fence squares

2026-12-12. The owner's ask:

> for npc cars they are stopping bumper to bumper rather than following traffic laws of stop
> distance ... and are shaking violently and even briefly disappearing when they do touch ...
> NPC pedestrians are gliding going backwards and drifting into the road as well as spinning need
> to bring them order force them to follow the turning animation ... route them similarly to cars
> but along sidewalks ... constrain them to staying in the sidewalk when walking normally and only
> to the crosswalk when in road ... know a few feet ahead so they can slow down walk diagonally
> around another ped going opposite way then return to previous line. NPC bikers should follow
> very similar rules to cars except with routes weighted towards bike lanes ... squares of fence
> popping up that should not exist bay and webster ... do not increase memory heap.

Measured first, in the running city, with a new frame-by-frame sampler
(`tools/dev/traffic/motion.js`: every drawn frame for three minutes, a 300 m box round Chestnut and
Fillmore, the clock held at 17:30). `audit.js` (docs/117) looks every 250 ms at where things are;
this looks at how they move between frames, which is where shaking, sliding and hops show.

## What was wrong

**Cars: two worlds.** The traffic's rules (`fleet.mjs Drivers`) drive each car along its route. The
page then draws each car on from where it drew it last (its wheels: `glideCar`; the close lock; the
last pass that lets nothing overlap: `solid.mjs`). Where those held a car back, the rules were not
told: they drove on a car nobody saw while the one seen stood. A second, drawn-only queue grew
behind every such car, made by the last pass alone -- which sets a car 0.2 m off the next one's
bumper and lets it go again at 3 m/s, every frame:

- of 137 cars standing in the lane, 78 were drawn 20 to 106 m behind where the rules had them (the
  rules had most of them cruising at 10 m/s);
- 38 of 114 standing queue pairs stood under half a metre apart (the least 0.2 m);
- 12% of all car-time was spent shaking (three and more reversals of direction a second);
- the page's own record of where a car's wheels had it was not told of the last pass either, so
  next frame the car was drawn forward into the same car and set back again: one car measured
  hopping 3.7 m each way, frame after frame.

Two smaller causes fed it: on streets under ten metres wide the lane ran through the parked cars'
doors (every car passing one was "in its space" and held back), and three of the rules' own
overrides (a junction to be cleared, a queue let go, room being made) stopped a car only a hand's
width, 0.25 m, from the one ahead.

**Walkers: a point and a chaser.** A walker near you was a point -- where their day has them on
their way -- with a dozen sideways steps added by pieces that did not know of each other (round you,
the engine's side, a swerve, the plan's line, apart from the next one, out of a clump, short of
their day, out of the road, the close lock), and a body that chased the point (`stride.mjs`). Each
disagreement showed: 348 turn-and-turn-back pivots in three minutes among those drawn in full, 26 s
walked backwards, 54 s slid with no step, and 15 to 18% of walking time in a roadway off any mapped
crossing.

**Bicycles** took a car's route (the fastest by a car's speeds), whatever the street.

**Fences.** Four ways a closed figure of fence was made that nobody surveyed (below).

## What was done

### Cars

- **The rules are told where each car is drawn** (`Drivers.syncTo`, called from `view.mjs
  syncDrawn` after the last pass): a car drawn more than a metre back along its way from where the
  rules have it is there to the rules too. The cars behind it then queue behind what is seen, by
  the rules, with the rules' room (2.5 m standing). The last pass no longer keeps a queue of its
  own: what it holds back is handed to the rules that frame and let go (`solid.letGo`).
- **The page's own records follow the last pass** (the wheels' and the close lock's): no hop
  forward and back.
- **A queue's room in every case** (`TRAFFIC.queue_gap_m`, 1.2 m): the last check before a car
  moves (`blocking`) keeps it that far from one going its own way in its own lane, whatever let it
  on. "Clearing the junction" no longer drives a car up to the one ahead, and a queue let go still
  keeps behind the one squarely ahead of it.
- **The last pass** (`solid.mjs`): a car it holds back behind one going its way is left a queue's
  room (1.8 m), not its bumper. A car driven by the rules is never set back more than 1.6 m in a
  frame: the hops of 4 to 12 m that set one clear of a car alongside or across it were the cars
  "disappearing". Past that it stays where it is and is **held by the rules** (`Drivers.holdDrawn`,
  for as long as the other is within a metre of its nose: `limits`), and only two still in one
  another after 1.5 s are set apart after all (`car_brush` counts the frames). A rule-driven car
  is held for a parked one only where that is 0.45 m into its space, not for a mirror or a corner
  its body swings over; and what stood in a car's way that the rules do not drive is told to them
  for a few seconds (`inWay`), so a driver stops short of it and goes round.
- **A car put on past a knot** is put down with a car's room round it (it was half a metre).
- **The lane beside parked cars on a narrow street** (`people.mjs LANE`): 0.3 m clear of their
  doors down to 1.15 m from the middle line, not held 1.7 m out through them.

### Walkers on rails (`docs/city/walk-rails.mjs`)

Everyone drawn near you who is on their way along a pavement (the full and the middle tier) is now
one body on that way, driven as a car is on its route:

| | |
|---|---|
| where | a distance along their own pavement line (`paveFor`), which only ever goes forward and never past where their day has them. Behind it, their day waits (`holdWalk`); nobody is put anywhere. |
| pace | their own, eased up and down; never slower than a step (0.5 m/s): slower is a stand. They move only while their legs step, and the legs go at the pace they move. |
| the kerb | at a crossing's kerb they stand until they may go: at a light, for their green; with no light, they hesitate for a car in or coming into it no more than 3 s (`RAILS.hesitate_s`), then go unless one is on the crossing or too near to stop (the drivers brake for someone crossing). |
| a few feet ahead | they see 4 m along their way (people), and a car's body or a wall on their line up to 3 m ahead, which they walk round by the nearer clear side -- a car stood over a crossing by its nose or tail, not stood at in the road while it waits for them. Someone coming the other way: each steps to their own right, a little over half the room each, on the diagonal (0.32 m across a metre along), and comes back to their line 0.7 s after. Someone slower or stood: the nearer way round. No room: behind them at their pace, or a squeeze. One step out and one back -- never a dance (a step once begun for someone is not taken back while they are ahead). |
| the road | a step aside is only taken onto pavement (on a crossing, within 0.9 m of its line). Where the line itself runs in the roadway off any crossing, the nearest pavement within 2.6 m is walked instead. Nobody stands in a roadway: on a crossing they walk on to its far kerb whatever their day says, and wait there. |
| facing | the way they walk: the way's own corners in full (rounded over half a metre, its heading read over a metre either side so a kink of a step is not swung to), a step across only by half its angle. From a stand facing more than 70 degrees off the way, a turn on the spot, stepping round, one way, once -- as the player's step turn -- then the walk; not again within 3 s. |
| pace | their own; up to 1.3 times it where their day is ahead (their day waits: nobody runs to keep an appointment), a round at a run as run. |

The pieces it replaces for those walkers (the step round you, the engine's sides and holds, the
swerve, the plan's line and stops, `keepApart`, the clump step, the stride body, the close lock's
own motion, the last pass's pushes) no longer move them. They still place everyone who is not on a
way: stood for a word, at a door, on a court, in a shop, knocked back, the far tier. A walker
leaving any of those is taken onto their way from where they stand (the nearest point of it within
5 m, walked onto on the diagonal), else placed as before until they are near it.

`?rails1212=0` (or `globalThis.__kerbsideRails1212 = false`) turns the walkers' rails, the cars'
sync and the in-the-way blockers off: the same page as before, for the before-and-after.

### Bicycles

`Streets.search(a, b, "bike")`: lawful as a car's way (one-ways one way, a car's turns), weighed for
a rider (`BIKE_ROUTE`): a block's length at a rider's pace times 0.6 on a separated track, 0.7 in a
painted lane, 1 on a quiet street, 1.7 on one of four lanes and more, 2.4 on an arterial with no
lane of its own. A way round by a lane up to about twice as long is taken; one further is not. The
residents' bicycles are routed by it (`legRoute`). Everything else is the cars' rules, as before:
lights, stop signs, right of way, the room behind the one ahead, braking for people -- and the
room in a queue and the sync above apply to them too. And the rider stays on a bicycle that has
stopped (they were on it only while it moved: gone at every light, the bicycle left standing in
the lane as a parked one).

### Fence squares

Four makers of a closed fence nobody surveyed, each fixed at its cause:

1. **An open surveyed fence wrapped back to its start** (`property-fences.mjs planLine`): a
   distance along a line was taken modulo its length for open lines as well as rings, so a run
   broken once had its last point put back at its first -- a phantom side straight across, and the
   real last side not drawn (Moscone's dog play area: a 67 m diagonal).
2. **Corner boxes on a school's forecourt**: where a fenced line cuts the corner between two
   fronts, the short stretch that sees neither wall was fence, and its two turn-ins ran to the same
   building corner (Marina Middle School: 18, 23 and 47 m2 boxes). Left open, like the fronts.
3. **Courts caged inside a fenced school yard** (module 17 `buildCourts`): Marina Middle School's
   half courts stood in a 3 m cage of their own in the open yard by Bay and Webster. A court whose
   middle is inside a fenced school's or nursery's line is fenced by the yard, not again.
4. **Garden fences squared off onto themselves** (`closeFenceEnds`): a lot-line fence's open end
   was closed sideways onto its own other end, a fourth side on no lot line (a 7 m chain-link
   square behind Webster north of Bay). A ground fence now closes sideways only to a wall.

Kept on four sides: park courts (Moscone's tennis and basketball: 4 blocks), playgrounds, dog
runs, surveyed yards, mapped fences. In the built Marina the page counts 2 courts in fenced yards,
3 forecourt corners left open, and 292 garden closings not made (1,573 closings to walls remain).

## Before and after

`tools/dev/traffic/motion.js`, 180 s at 17:30 held, the same box, one page each (with `--measure` after).

| | before (main) | after |
|---|---|---|
| cars: standing queue pairs under 0.5 m apart / all pairs | 41 / 101 | 3 / 105 |
| ... 0.5 to 1.5 m | 6 | 2 |
| ... the least room in any standing queue (m) | 0.2 | -0.1 |
| cars: share of car-time shaking (3+ reversals a second) | 17.8% | 0.2% |
| cars: reversals of direction per car-minute | 184.8 | 2.0 |
| cars: hops (further in a frame than 25 m/s) within 112 m of you | 9 | 4 |
| car-seconds in the box (the traffic's size) | 6231.9 | 8034.5 |
| walkers drawn in full: turn-and-turn-back pivots per walking hour | 1552 | 289 |
| ... walked backwards (share of walking time) | 3.6% | 0.2% |
| ... moved with no step (share of walking time) | 7.4% | 0.2% |
| ... in a roadway off any mapped crossing | 21.0% | 13.0% |
| ... of that, off their own way's crossings too | 16.2% | 1.4% |
| ... turning in all (rad per metre walked) | 1.4 | 0.2 |
| ... stood in a roadway (person-seconds) | 8.4 | 6.4 |
| walkers middle tier: turn-and-turn-back pivots per walking hour | 471 | 260 |
| ... walked backwards (share of walking time) | 0.8% | 0.4% |
| ... moved with no step (share of walking time) | 1.9% | 0.5% |
| ... in a roadway off any mapped crossing | 17.3% | 16.3% |
| ... of that, off their own way's crossings too | 5.6% | 4.4% |
| ... turning in all (rad per metre walked) | 0.4 | 0.2 |
| ... stood in a roadway (person-seconds) | 51.4 | 82.8 |
| page memory after the run: script heap and buffers (MB) | 2128 | 2188 |
| ... the script heap alone (MB) | 1034 | 1068 |
| bicycles: share of riding time shaking | 17.3% | 0.1% |
| frame rate | 27.1 | 26.7 |

Before is `origin/main` (the same page with this round's files put back to main's), after is this
branch; one run straight after the other, the same sampler. Raw: `docs/traffic-audits/2026-12-12-motion-{before,after}.json`.
Walkers on a court (their game has them shuffle and backpedal) are counted apart and left out here.

Read with these:

- **The traffic's size varies run to run** (5,100 to 13,600 car-seconds in the after runs of the
  day; 6,200 and 7,600 in the two befores), so the rows are rates. Four more after runs gave: cars
  shaking 0.2 to 1.3% of car-time; standing pairs under 0.5 m 2 to 6 of 63 to 249; walkers drawn in
  full walked backwards 0.0 to 0.7%, slid 0.1 to 0.6%, 122 to 424 pivots an hour.
- **"In a roadway off any mapped crossing" is mostly lawful**: a corner with no paint is a crossing
  too, and the walkers' ways have them (`pave.crossings`). "Off their own way's crossings too" is
  the drift: 16.2% to 1.4% for those drawn in full. What is left is mostly ways with no pavement
  within 2.7 m either side (alleys, shared ways, car parks) and the last steps to a parked car's door.
- **Memory**: 2,128 MB before, and 2,058, 2,105 and 2,188 MB in three after runs (the script heap
  alone 1,034 before; 963, 1,012, 1,068 after). No difference outside the spread. What was added is
  one small record per walker drawn near you (about 200), swept when they are gone, and a few maps
  of at most some hundreds of entries; nothing is made per frame that was not before.
- **Bicycles**: shaking 17.3% to 0.1% of riding time. A rider used to be on a bicycle only while it
  moved: at every stop (39 times in the before run) the rider vanished and the bicycle stood alone
  in the lane. They stay on now.
- **Fences**, read from the built Marina: `kerbsideCourtFences` {fenced: 4, in_yards: 2},
  `kerbsidePropertyFences.corners_open` 3, `kerbsideFenceEnds.boxes` 292.

## Files

- `docs/city/walk-rails.mjs` (new), `tests/city_walk_rails.test.mjs`.
- `docs/city/view.mjs`: the rails wired in (`railable`, `rails.step`), `syncDrawn`, `stoodInWay`,
  `waitsAtKerb`'s hesitation, the switch.
- `docs/city/fleet.mjs`: `syncTo`, `queue_gap_m` in `blocking`, clearing and a let-go queue behind
  the car ahead, bicycles' legs routed as riders, a walk's end anchors carried with it.
- `docs/city/solid.mjs`: a queue's room, no hops, `inWay`, `letGo`, walkers on rails left be.
- `docs/city/people.mjs`: `LANE` beside parked cars, `BIKE_ROUTE`, `bikeCost`, the "bike" search.
- `docs/city/close-lock.mjs`: a way's end anchors kept.
- `docs/property-fences.mjs`, page modules 17 and 18: the fences.
- `tools/dev/traffic/motion.js`; `tests/city_queue_room.test.mjs`, `tests/city_bike_routes.test.mjs`,
  `tests/property_fence_line.test.mjs`, `tests/marina_fences_courts_trees.test.mjs`.

## Not done, and not checked

- **Nobody has watched it.** Everything above is counted in a headless page; the walkers' side
  steps, the turn on the spot (the walk clip stepped in place while the body turns, as the
  player's step turn does -- the crowd has no turn clip of its own baked) and the queues were not
  looked at by eye, and the fences were not seen, only counted.
- **Walkers not on a way are placed as before**: stood for a word, at a bus stop (those at one
  stop are still pushed about where they stand: 18 to 37 s of sliding in a run, all at one stop),
  on a court, in a shop, and anyone more than 5 m off their way (0.1 to 1% of walker-frames:
  mostly a round on foot whose next leg begins somewhere else). The far tier (past 165 m) is
  placed by their day as before.
- **Pivots are not gone**: about 290 an hour of walking for those drawn in full (1,550 before).
  Not looked into one by one; the ways themselves have short jogs (out to a door, down to a kerb
  and back) that are walked as laid.
- **Cars still wobble a little through bends** (their facing stepping at each point of a rounded
  corner: about 1% of car-time, as before), still hop where the rules put one on past a knot out
  of sight (by design, docs/119), and a car the last pass finds deep in another for 1.5 s is set
  back up to a few metres in one frame (3 to 10 such within 112 m of you in a run; 9 before).
- **Knots**: a car held where it is drawn (`holdDrawn`) is "blocked" to the rules, which put it on
  past the knot after their usual wait (out of sight, after 5 s). 2, 29 and 58 such in the last
  three after runs against 3 before: more cars are put on past a knot than were. Whether the
  junctions flow as well as before under load was not measured.
- **The stop sign and no-sign crossings are one rule** (hesitate up to 3 s, then go); only a
  light is waited for. The engine's turns at a narrow stretch (docs/106) no longer apply to
  walkers on rails: two meeting where one can pass squeeze by, the one whose name comes first.
- **Bicycles' routes** were checked on a made street grid (`tests/city_bike_routes.test.mjs`), not
  counted in the Marina. Riders still take a car's lane position rules (`BIKE_LANE`) unchanged.
- The render audit (`scripts/audit_corridor_render.py`) was left to CI.
