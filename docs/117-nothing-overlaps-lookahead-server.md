# 117 · Nothing overlaps, the look-ahead grid, and what a server could run

2026-12-10. The owner's ask:

> test whether modelling out a few feet ahead of agents in codes in a interactive model showing
> al agents in a grid near the character check how much of this work could be done server side
> or if the server could run it for the npc's following their normal path then local could
> overrule when a character waks in front of a car or does something which reuqires deviation
> from from set tasks and after thaty point server can resync to where eveyrone now is. that is
> just one possible solution my only =true criteria is to hit near perfection on the stats
> especially overlap which should not even be able to happen with the physics engine and npc npc
> collision system but also other cateogries. ... test with bikers as well to make sure they are
> not exlucded

## The test

`tools/dev/traffic/audit.js` (moved into the repo from the 12-09 scratch sampler) runs inside
the headless page in City mode: a 400 m box round Chestnut and Fillmore, every 250 ms for 300 s,
every car, **bicycle** and person in it checked for overlaps, kerbs crossed, roadway stood in,
buildings entered, and stalls. Counts are *episodes* (a pair or a thing staying in a bad state is
one). Run:

    node tools/dev/kb_page.mjs --mode city --timeout 1100 --settle 10 \
      --eval "(window.__auditSeconds=300, globalThis.__kerbsideFixes1210=true)" --js tools/dev/traffic/audit.js > out.json

The 12-09 sampler never saw a bicycle: the page takes the bicycles out of its vehicle list before
anything outside can see them. `kerbsideCity().bikesNow()` now hands them out, and the audit adds
them (`car_bike`, `bike_bike`, `bike_ped`, `bike_*` off-road and stall rows).

## Before and after (the same test, back to back, real time)

Before = today's fixes switched off in the page (`globalThis.__kerbsideFixes1210 = false`), after =
on; one run straight after the other, each 300 s, people counted *as drawn* (the crowd, officers,
crews, refuse workers). Raw output: `docs/traffic-audits/2026-12-10-{before,after}.json`; table by
`python3 tools/dev/traffic/compare.py before.json after.json`. Cells are episodes / agents / seconds.

| row | before | after |
|---|---|---|
| car into car | 8 / 12 / 318 | **0 / 0 / 0** |
| car into bicycle | 0 / 0 / 0 | 1 / 2 / 0 |
| bicycle into bicycle | 0 / 0 / 0 | 0 / 0 / 0 |
| car into person | 4 / 7 / 2 | **0 / 0 / 0** |
| bicycle into person | 0 / 0 / 0 | 0 / 0 / 0 |
| person into person | 79 / 92 / 460 | **0 / 0 / 0** |
| person inside a building | 0 / 0 / 0 | 0 / 0 / 0 |
| person stood in a roadway | 121 / 47 / 408 | 68 / 33 / **19** |
| car corner over the kerb | 14 / 7 / 6 | 48 / 29 / 24 |
| car centre off the road | 6 / 6 / 4 | 18 / 14 / 16 |
| car inside a building | 0 / 0 / 0 | 7 / 4 / 14 |
| car at its own spot (garage, drive, lot) | 0 / 0 / 0 | 72 / 11 / 43 |
| bicycle off the road / in a building | 0 / 0 / 0 | 15 / 10 / 20 · 14 / 5 / 12 |
| cars stalled > 120 s | 24 | **14** |
| people stalled > 120 s | 62 | 55 |
| most cars in the box at once | 31 | **126** |
| most bicycles in the box at once | 0 | 17 |
| frame rate | 21.2 | 19.8 |

Read with the traffic: *before* had at most 31 cars and no bicycle moving in the box, *after* 126
cars and 17 bicycles -- the cars that used to stand starved of a route (stalls row) now drive, so
every road row has four times the traffic to go wrong in. The overlap rows are zero with that
traffic; the one car/bicycle episode lasted under 0.25 s. The road rows are not: cars that turn
cut corners (`planTurn` uses a route's half-width, not the drawn carriageway) and pulls into and
out of garages and drives are off the carriageway by right (counted apart as "at its own spot").
That is the next piece of work, not done here.

Frame cost per frame with the pass on (after run, about 120 moving cars): city 12.1 ms, of it
planning the day 2.4 ms, driving 4.0 ms, the pass 1.6 ms. Switching the fixes off and on in one
page, 20 s windows: the frame rate follows how many cars are moving (32 fps at 45 cars, 24 at
130-165) and is the same on or off at the same traffic (24.2 vs 24.4, 24.0 vs 23.9).

## What was done

### 1. The last pass: nothing passes through anything (`docs/city/solid.mjs`)

Every place in the city is first its owner's day (fleet.mjs: seeded, the same on every machine),
then the steering on top (stride.mjs, npc-engine.mjs, Drivers). Those *try* not to meet; none of
them could promise it, because each sees only part of the picture (the body steering does not run
on the far tier, Drivers sees only the cars it drives, a car waiting for its route is not driven
at all). The pass runs last, once a frame, just before people are drawn (after they are stepped
out of walls), over everything within 320 m, and makes it so:

1. no two vehicles (bicycles included) in one space: parked ones set along the kerb to the next
   free length; one driven into another held back behind it and let go at 3 m/s (no jump forward
   when the way clears);
2. nobody inside a vehicle's body: out to its nearer side;
3. nobody out of doors inside a building: out to the nearest open ground;
4. nobody stood on a roadway (0.5 s still; those waiting to cross are stepped back up to the kerb): walked to the nearest pavement
   at 1.3 m/s, then back onto their way at a walk when they go on;
5. no two people inside one another: pushed apart to 0.44 m, never into a wall, a car or the road.

Far entries are kept between looks; each remembers what the pass added and has it taken off
before the next frame, so nothing is pushed twice. You and your car are never the ones moved.

### 2. The look-ahead, and the grid that shows it (`docs/city/lookahead-grid.mjs`)

In the same pass every walker near you is carried 1.5 s ahead at their pace and heading (six
steps of 0.25 s). Where two would come within 0.55 m, the one that would arrive later waits a
moment: its walk is *held* (`City.holdWalk`) -- its day goes on from where it waited, so it is not
put back or teleported -- unless it is in the road (nobody waits in a roadway). Two walking side by
side the same way are company and are left alone.

`?lookahead=1` in the address (or `kerbsideCity().lookahead(true)`) shows the grid: a top-down
square round you, up the way you face, a line every metre, every person, car and bicycle with a
line to where it will be 1.5 s on; red where two lines meet (the one that waits ringed); orange
squares where the pass set something right this frame. Scroll to zoom (10-120 m), click a dot to
name it. The header keeps the share of agent-frames over the last 5 s that were *only following
their day*.

### 3. Cars that stood still for minutes

The longest stalls (281 s) were cars stood on the road with no driver state at all. A car whose
route had not been worked out yet is drawn "where it was a moment ago" until it is; that moment
was renewed every frame from its own drawing, and the walkers, planned first, could use the whole
frame's planning allowance every frame. The cars now get an allowance of their own, and none waits
more than 1.5 s: past that its route is worked out whatever the allowance.

## Could a server run it?

Measured in the after run: of 2.79 million agent-frames (one thing, one frame) the pass set
something right in about 8% -- nearly all of them cars queued nose to tail where several routes
meet, which the fleet's day puts on one spot; walkers alone were set right in well under 1% of
their frames. **92% of the time everyone is only following their day.** That is the case for the
owner's idea, and how it divides:

1. **The day itself needs no server.** Every plan (fleet.mjs) is seeded: every machine already
   works out the same person in the same place at the same minute with nothing sent. A server
   running it would only send what each player already has (about 30 KB/s a player for the
   near 300 people and cars at 10 updates a second) and would need a machine always on -- today
   the city server is a Vercel function and Supabase, woken by commands, with no tick of its own.
2. **The overrule has to be local.** A car pulling up behind another or a walker stepping off the
   kerb has to be settled *in the frame it happens*; a round trip to any server is 60-200 ms, 2-6
   frames, which is exactly the overlap we are removing. The pass costs 1.6 ms a frame.
3. **The resync is the part a server is for.** What the overrule changes that lasts -- a walk
   held 2 s, a car held back 4 m -- is small and per agent (`holdWalk` keys, held metres). Those
   are what a second player has to agree on. The plan for that: send each lasting hold as a
   command through the existing `/api/city` + Supabase Realtime channel (a few bytes, a few a
   second near a player); every client applies it to its own copy of the day. Not built today:
   there is one player in the city at a time so far.

So: day on every machine, overrule on the machine that sees it, holds shared through the server
when there is more than one of you.

## Files

- `docs/city/solid.mjs`, `tests/city_solid.test.mjs`: the pass and the look-ahead.
- `docs/city/lookahead-grid.mjs`: the grid.
- `docs/city/view.mjs`: the pass wired just before `drawPeople` (`settleSolid`), cars held back
  along their own route; `bikesNow`, `solid`, `lookahead` on
  `kerbsideCity()`; the cars' own planning allowance; frame cost counters.
- `tools/dev/traffic/audit.js`, `compare.py`: the audit, with bicycles, people as drawn, and
  examples of each kind; `docs/traffic-audits/`: the before and after runs.
- `docs/city/dog-models.mjs`, `docs/city/models/dogs/`, `tools/blender/build_city_dogs.py`: the
  rigged dogs (Quaternius, CC0) with walk/gallop/sniff/sit clips, walked at heel.
- `src/smc/parks/fencing.py`: a private lot under 600 m² is not fenced unless a fence is mapped
  (the Marina 'fence square', OSM 687529439); courts and pitches keep theirs.
