# 121 · Every car followed in the real city: spins, jams, frozen cars, and nothing turning where it stands

2026-12-13. The owner, after walking the Marina with docs/120 deployed:

> people behind glass glitch in and out rather than being seen smoothly walking or performing
> their actions. cars are piling up everyone in traffic jams because they are unwilling to
> temporarily switch into the wrong lane when no other car is coming on the block to go past a car
> on the sidewalk. cars are pulling half onto the sidewalk then just keep rotating ... should have
> access to a list of every parking spot and be routed to correct ones and if trying to turn should
> not attempt these U turns ... test in the real city not a test environment by forcing every car
> to follow laws for a few minutes and tracking where each is then we can examine crashes long
> jams and so on. and fix as well as banning instant rotation since all in sight rotation should
> be done through the turn animation

## The test

`tools/dev/traffic/track.js`: the city as it runs (the clock is NOT held, unlike docs/120's
sampler -- which is why that round did not see most of this), a 440 m box round Chestnut and
Fillmore, every drawn frame for four minutes. Each car is followed and what goes wrong is kept as
an episode with its cause: a **stall** with the chain of who waits for whom to the head of the
queue; a **spin** (more than a full turn in 12 s within 6 m); a **snap** (turned further in a
frame than wheels can); a car **over the kerb** under way and what it was doing; a **hop**; and
the people behind shop glass who appear, vanish or are put somewhere.

    node tools/dev/kb_page.mjs --mode city --timeout 1100 --settle 10 \
      --eval "window.__trackSeconds=240" --js tools/dev/traffic/track.js > out.json

## What it found (docs/120 as deployed)

| | in four minutes |
|---|---|
| cars spinning where they stood | 59 episodes |
| turns of more than wheels allow in one frame | 1,855 (893 within 112 m of you) |
| cars stood a minute and more in the lane | 42 (8 for two minutes) |
| ... the head of the queue waiting on a parked car, or driven by nobody | 10 of the 95 half-minute stalls |
| backing up | 199 car-seconds |

**Spinning at a corner (mine, from docs/120).** `Drivers.syncTo` looked for a car drawn short of
its place anywhere along the last 160 m of its way. Part way round a tight turn the leg a car had
come in by is a few metres to its side: it was "found" there, put back, drove the turn again and
was put back again -- turning on the spot at the corner for as long as it was watched, its facing
thrown 150 degrees each way frame after frame. Now: held back by the last pass, a car is put back
by exactly that much along its way (`syncBack`); short of its place some other way, it is looked
for only 14 m back and only on a piece of its way that runs the way it faces.

**Stood half on the pavement for good (mine).** A car driven by the rules was held (docs/120's
`holdDrawn`) for any parked car its drawn body touched 0.45 m deep. Pulling in to its own spot
between two parked cars it touched one, was held, and stood there -- half in the lane, the street
queued behind it. And a car passing a parked one its body swung over was held though its driver
saw the way clear. Now a rule-driven car is **never held for a parked car**: one that stays 0.45 m
into its space for 0.6 s is told to the rules (`inWay`), whose driver stops short of it and goes
round; a touch is nothing; and a car within 12 m of its own trip's end is let finish.

**Cars driven by nobody.** A car whose day had gone on without it -- held up, then let go of by
the rules when its place by the clock passed out of their reach, or "put back on its day" because
that place could not be seen -- stood where it was drawn for as long as it was looked at ("not
driven": two minutes in the lane). Now a car drawn near you is driven by the rules whatever its
day says, comes into them **where it is drawn** (`Drivers` `drawn`, `placeOnRoute`), and is put on
to its day only where the car as drawn cannot be seen.

**Drivers waiting for people on the pavement.** A driver stops for anyone in its lane's width by
the street's *mapped* width, which is wider than the kerbs as drawn in places: someone stood at a
kerb or a bus stop held a van for a minute while they waited for it (14 of 47 minute-long stalls
in the second run). The page now says of anyone stood still whether they are on the roadway as
drawn; a driver does not wait for one who is not.

**Going round by the other lane.** The way round what stands in the lane (`planDodge`) is over the
middle line where nothing is coming. It counted a car stood at the far end of the block -- at its
light, in its own queue -- as coming at speed, so a street with a queue at its far end was never
gone round on. A standing car now only takes up the road it stands on. Why a way round was not
found is counted (`no_way_round_*` in `Drivers.tally`): most refusals are a queue (the thing
ahead is the last car of a line: not gone round), then no room (what stands is at the middle line
of a street with parked cars both sides).

**U-turns.** A way back the way it came at a crossroads cost 30 s and was planned where a block
round was longer. It is not planned at all now (`turnCost`: a banned turn) except at a street's
dead end; with a block shut ahead a driver goes on and is routed again from the next junction
(`detour`, as before).

**U-turns made of two turns, and trips that began with one.** The cars still circling in the
second run were on ways that double back by two turns a couple of metres apart (126 and 146
degrees with a 1.7 m piece between: a junction's own short link, where the turn's cost is counted
only "where it leaves the junction" and neither turn alone is back the way it came), or that
began with one: a car set off from the kerb to the end of its block and straight back, because
its way was found from that corner with no memory of where it had come from. Now two turns with
less than 9 m between them that together head back are a banned turn (`Streets.search`), so is a
turn of 145 degrees and more onto another street, and a trip from the kerb is found as from the
node behind the car (`legRoute`).

**Stood at its journey's end.** A car held or blocked within a car's length of the end of its
trip never "arrived": it stood in the lane at its destination with the street behind it (two
such for a minute and more in one run). Within 6 m of its end, stood and blocked, it is there.

**Parked cars hopping.** A parked car the close lock goes on drawing after its day has moved on
(a ghost) was drawn 9.5 m to one side and back every frame: the lock puts it at its place each
frame, and the last pass took off again what it had added the frame before (`_solid`), which was
no longer on it. (Since docs/117.) 18,254 such hops in four minutes, two cars.

**Parking.** Every car is routed to a spot of its own from the city's lists -- the kerb as SFMTA
paints it by block (`kerbSpot`, taken for the time it is used so no two share one), a car park's
stall, its garage or drive (`City.spotOf`) -- and that was so before. What looked like cars with
nowhere to go was the two bugs above: held at a parked neighbour on the way in, or turned on the
spot by the sync.

**Nothing turns where it stands.**
- A car (`view.mjs steadyYaw`, after everything that places it): drawn facing no further round
  from how it was drawn last than the ground it has covered turns it (a 2.6 m radius, the routes'
  tightest corner; a bicycle 1.2 m). Stood still it does not turn at all; a facing given all at
  once it comes to as it rolls. Only a car put somewhere else out of sight is as given.
- A person not on rails (`turnWas`): turned no quicker than 3.4 rad/s, and from 0.9 rad/s their
  legs step (the walk stepped on the spot, as the player's step turn and the rails' turn).

**People behind glass.**
- Whoever was in a shop was drawn from 22 m and dropped past 22 m: in a shop about that far off
  -- across the street -- they came and went with every step you took. Now seen from 24 m and
  kept to 36 m.
- Someone sat at a table was moved, still sitting, to the front of the counter when the room
  behind the glass was built and back when it was taken down. They keep their seat.
- A customer went between two spots of the floor in 3.5 s however far: across a deep shop at a
  run, sliding. Now at a walk (1 m/s).

## After

The same tracker on this branch, four minutes, the real clock (`docs/traffic-audits/2026-12-13-track-after.json`;
the before run's file was lost with a scratch folder, its counts are the table above):

| | before (docs/120 as deployed) | after |
|---|---|---|
| car-seconds followed (the traffic's size) | 18,953 | 24,609 |
| cars spinning where they stood | 59 | 10 |
| turns of more than wheels allow in one frame | 1,855 | 198 |
| ... within 112 m of you | 893 | 58 |
| hops within 112 m of you | 3,675 | 24 |
| car-seconds under way over the kerb | 57.7 | 20.7 |
| backing up (car-seconds) | 199 | 170.7 |
| cars stood a minute and more | 42 | 71 |
| ... two minutes and more | 8 | 10 |
| page memory after the run (MB) | 2,096 (an earlier run of this branch) | 2149 |

Read with these:

- **The jams are not fixed.** Per car-second there are as many minute-long stalls as before
  (2.2 a thousand before, 2.9 after, in heavier traffic; a lighter run of this branch had 0.6).
  What heads the queues has changed: no longer a parked car, a car driven by nobody or someone on
  the pavement, but the junctions themselves -- "giving way" for more than a light's cycle, and
  "the way out is blocked". Those were not untangled here. (One change made after this run and
  not measured: a parked car told to the rules no longer counts as the junction's way out being
  blocked.)
- The spins left are on ways with a kink through a junction's own nodes (a 52 degree turn and a
  143 degree turn 1.5 m apart, at Lombard): with `steadyYaw` a car there no longer turns on the
  spot, but its way is still crooked.
- The turns "more than wheels allow" that remain within 112 m are, by the tracker's reckoning,
  mostly cars out of sight (the page lets one that cannot be seen face as given); the tracker
  cannot tell what you can see.

## Files

- `tools/dev/traffic/track.js` (new); `tests/city_traffic_truth.test.mjs` (new).
- `docs/city/fleet.mjs`: `syncBack`, `syncTo` (short, by facing), `placeOnRoute`, a car into the
  rules where drawn, `planDodge` (standing oncoming cars, why not), a person's `road` flag.
- `docs/city/solid.mjs`: no hold for a parked car, `in_way_s`, no mutual holds.
- `docs/city/view.mjs`: `steadyYaw`, `turnWas`, drawn-near cars driven, `indoorShown`, seats kept.
- `docs/city/people.mjs`: no mid-street U-turn (`turnCost`), `INDOOR_WALK_MS`.

## Not done, and not checked

- **Junction jams** (above): the largest thing left. The next round should start from
  `why_stalled` and the stall chains in the tracker's output.
- **Nobody has watched it.** All of this is counted in a headless page. In particular the people
  behind glass: the probe that stood outside six restaurants for 22 s each saw few events at the
  level of who is where (3 put somewhere, 4 appearing, in two minutes), so what you saw may be
  something the lists do not show (how the figures are drawn through the glass, rooms built and
  taken down as you walk). The three causes fixed are the ones found in the code and the probe.
- Going round by the other lane was not seen happen; it is counted (`dodges`, `round_blocker`,
  and why not: `no_way_round_*`). 244 to 925 refusals a run are "no room": what stands is at the
  middle line of a street with parked cars both sides.
- A kinked way through a junction's own nodes is still driven as laid.
- The before-and-after are single runs at different hours of the game's day; traffic differed.
