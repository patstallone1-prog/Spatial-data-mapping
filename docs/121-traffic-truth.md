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

RESULTS

## Files

- `tools/dev/traffic/track.js` (new); `tests/city_traffic_truth.test.mjs` (new).
- `docs/city/fleet.mjs`: `syncBack`, `syncTo` (short, by facing), `placeOnRoute`, a car into the
  rules where drawn, `planDodge` (standing oncoming cars, why not), a person's `road` flag.
- `docs/city/solid.mjs`: no hold for a parked car, `in_way_s`, no mutual holds.
- `docs/city/view.mjs`: `steadyYaw`, `turnWas`, drawn-near cars driven, `indoorShown`, seats kept.
- `docs/city/people.mjs`: no mid-street U-turn (`turnCost`), `INDOOR_WALK_MS`.

## Not done, and not checked

NOT_DONE
