# 106. One mind over everyone on foot near you (the NPC engine, to V3)

2026-12-05. The owner's proposal: a single deterministic decision-maker over the walkers, through V1
(each competent alone), V2 (aware of what is going on) and V3 (settling things between them), with
"a low poly map version or only raw details to process decisions and others' positions so as to not
cause memory bloat". This is the record: what decided what before, what was built, how it is tried,
what it measured (targets not met included), and what of it runs in the page today.

## 1. Before: who decided what (the audit)

Where each walker is comes from two layers. Their **day** is a plan made from a seed and kept
(`routines.mjs dayPlan`, `fleet.mjs City.residentPlan / visitorPlan`): where they go, by when, by
what way. Their **moment** was decided a frame at a time in `view.mjs frameCity`, by a dozen pieces
that did not know of each other.

| What | Where it was decided | How it was carried out |
| --- | --- | --- |
| The day's goals: shift, errands, meals, school run, events | `routines.mjs dayPlan`, `fitShift`, `settleGaps`; `fleet.mjs City.baseDay`, `residentPlan`, `visitorPlan` | segments of the day, by the clock |
| Which shop, and whether it has room | `fleet.mjs admitShoppers / admitOne / alternativesTo / applyAdmission` (capacity books a day; `SHOP_QUEUE`) | the segment's place swapped, or made later |
| Friends meeting (planned) | `relations.mjs meetingOf / meetingPlace`, `fleet.mjs withMeetings` | a segment in both their days |
| The route over the streets | `people.mjs Streets.search` (A*), `fleet.mjs walkRoute / legRoute` | a polyline, kept on the segment |
| The line on the pavement, crossings | `people.mjs pavementRoute`, `fleet.mjs paveFor` (their own lane across it), `legalize` (lawful crossings only) | the walked way (`pave`) |
| Where they are along it | `fleet.mjs personAt / placeOnFoot` (the clock, less what they have been held: `holdWalk`) | `x, z, yaw, walk: {key, pave, d}` |
| Stood still in a roadway | `fleet.mjs offStreet` (after 3 s, walked to the pavement) | a position override |
| A step round you | `view.mjs` (inline, the `dodge` map) | a sideways offset |
| A step round someone in the way | `npc-steer.mjs swerveAhead` (called per walker in `view.mjs`) | a sideways offset (`swerved`) |
| The next six seconds: line, stop, pace on a slope, the kerb's step | `walk-plan.mjs planWalk` (`view.mjs stepPlan`, replanned by `blockedAhead`) | a sideways offset, `holdWalk`, a lift |
| Out of the way of a car; what they make of a crash or a fight | `temperament.mjs stepClear / reactionTo` (in `view.mjs`) | offsets, standing and facing, `holdWalk` |
| Stopping for a word; a household walking together; a greeting | `npc-mind.mjs` (`think`, `decide`, `startChat`, `apply`) | positions round the chat, `holdWalk` |
| Waiting at a kerb for the lights or a gap | `view.mjs waitsAtKerb` | `holdWalk` |
| One at a time through a door | `npc-steer.mjs doorHolds` | `holdWalk` |
| Not on top of one another | `view.mjs keepApart`, `spreadClumps` | positions pushed apart |
| Nothing appears, vanishes or catches up close by | `close-lock.mjs closeLock` | records of where each really is |
| The body faces the way it steps; not into a wall or a car | `stride.mjs strideStep` with `bodyOpen` | the drawn body |
| Inside a shop | `shop-floor.mjs`, `npc-steer.mjs NavGrid / Queue / steer / runTask` | walked on the room's grid |
| "Done" | the clock: a segment's end; a chat's turns; a reaction's timer | the next segment |

What was missing was not any one of these but anything over them: a stop planned by `walk-plan`
did not know it was in a crosswalk; a word begun by `npc-mind` asked only "is this the road?"; two
meeting where one could pass each chose a side for themselves; nobody knew a place was taken; and
being stuck was nobody's business at all (the walk's clock simply ran on, or was held).

## 2. What was built

`docs/city/npc-engine.mjs` (pure, 1.7 thousand lines, imports one hash function). One engine, given
once a step who is where and on what way, and asked what each is to do: `hold`, a `pace`, a `side`
(metres right of their way), a place to `goto` and stand, and why. The pieces above now propose
and carry out; it decides. Deterministic: no random numbers but those seeded from a name, no clock
but the one it is handed, everyone taken in the order of their names.

**A. The world, small.** `GroundMap`: half-metre squares that each say what the ground is
(building, roadway, crosswalk, bike lane, pavement, doorway, park, plaza, kerb ramp, island), one
byte a square, asked of the host only where someone is, kept in 16 m tiles, at most 600 of them
(0.6 MB). No geometry is held: the page answers "what is at (x, z)?" from what it already has
(footprints, the roadway test, the mapped crosswalks). From it the **Spatial Affordance System**
(`affordances(kind, width, crowd, context)`): a wide pavement: walk, stop, wait, talk; a narrow
one: walk, a brief stop; a roadway: crossed only where permitted; a crosswalk: crossed, never
waited or talked in; a doorway: in and out, the queue beside it; a park: walk, sit, talk; with a
crush taking talking away and rain taking sitting away. Everyone near is a record of a few dozen
numbers in a 2 m spatial hash, rebuilt each step; nothing scans the population.

**B. Goals and utility.** The day's errand is the goal that persists. What might be done instead
for a while (yield, wait, talk, sit, watch, queue, go somewhere else, give up) is weighed as
`utility = sum(weight x factor)` over need, urgency, opportunity, relationship, cost, feasibility,
continuity and risk (`WEIGHTS`, `factors`), after the hard rules have said whether it may be done
at all. Commitment: a new thing must beat the one being done by that thing's margin; each kind has
a least duration; and breaking off the walk needs a utility over `NPC.interrupt`. A little of each
person is their own, from their name: patience, how much they want company, when in each cycle
they look and think.

**C. The way.** The route over the streets stays the city's own (`Streets.search`), asked through
the host, now with what a stretch costs just now (`avoid`: a block is infinite, a jam so many
metres; walkers honour it as cars did). Along it the engine looks a dozen metres ahead a metre at
a time (`scan`): the ground, the clear room left and right, where a roadway is crossed and whether
that is lawful and open, where the way is shut, where it is too narrow for two. One **recovery
loop** for every kind of being stuck (`recover`, `stuck`, `safeWait`, `blockedAgain`): no progress
while meaning to move; what is in the way (a wall, a vehicle, people); will it pass (people and a
car just stopped: yes, for a while; a wall, a car long stood: no); then round it, or wait somewhere
safe and look again when the way changes, or another way, or another place that would do, or, after
a long time, give up somewhere it is right to stand.

**D. One validator** (`validate`, `mayStop`, `canMeet`, `standNear`): nobody stops in a roadway,
waits or talks in a crosswalk, stands in a doorway, a bike lane or on a ramp; standing anywhere
must leave 0.8 m of way open; a place someone has reserved is theirs; and two start a word only
with a place for both that each can walk to (`meetingPlace`), else it is put off.

**E. One prediction**: where each will be (their heading and speed, as far as where they have said
they will stop), the way left open past those standing (`passageAt`), how crowded (`crowdAt`),
where it is jammed (`jamAt`: an 8 m grid, smoothed), how full the place they are going is.

**F. One life for every action** (`propose`, `monitor`, `end`): PROPOSE, VALIDATE, SCORE, PLAN
(its place reserved), EXECUTE, MONITOR, then COMPLETE, REPLAN or ABORT, counted by kind.

**V2.** Opportunities are weighed against the errand (a word with someone known close by, a rest
when tired where there is somewhere to sit, something worth watching); a place found full or shut
before it is reached is swapped for another that would do; the late walk quicker and overtake,
and the hopelessly late go somewhere nearer; a crowd slows the pace; rain quickens it and takes
sitting away; those walking together go abreast where there is room and in file where there is not.

**V3.** What each means to do is written where everyone can read it (`INTENT`: heading, speed, side,
where they will stop, priority, giving way or going on). Two meeting where two can pass each take
the half on their own right, settled once for the pair (`pairs`), so nobody dances. A stretch only
one can walk is one thing for everyone who walks it (`passageOf`, found by its two mouths): it
runs one way at a time, people let in in the order they came, a pace apart, for at most eighteen
seconds while the other end waits; the others stand in a line beside the mouth, out of the way of
those coming out. Two who meet inside one anyway settle who backs out by one rule that gives the
same answer from either side (`givesWay`: who can stand aside, who has waited less, for whom it is
nearer, who is less pressed, then by name). Places to stand are reserved and the reservation runs
out. At a door: one through at a time, those coming out first, a line along the wall. Someone held
up by a person standing by choice asks them to make way (`askAside`); held up a second by people,
they pass shoulder to shoulder, slowly. A jam is looked for 16 to 48 m ahead and gone round if
another way is not much longer.

**Cadence.** The constraints on moving every step (never held where nobody may stand; never walked
into a body); looking round 3.3 times a second each; thinking every 2 to 5 seconds, each at their
own moment; the route over the streets only when it fails or a jam is found.

## 3. In the page today

`view.mjs` gives the engine the walkers drawn near you (not the far tier, not anyone indoors, hurt
or in a doorway) once a frame, after they are placed, with the cars within 70 m; what it decided is
read the frame after. Far people stay on their day's plan untouched.

| Decision | Before | Now |
| --- | --- | --- |
| May this planned halt be made here? | `walk-plan` alone | `npcEngine.mayStop`: not in a roadway, a crossing, or where it shuts the pavement |
| Where to stand to watch, film or call | where they were | `npcEngine.standNear`: there if it is a place for it, else the nearest that is |
| May these two stop for a word here? | "is either in the road?" | `npcEngine.canMeet` (asked by `npc-mind` before `startChat`): ground a word may be had on, the way left open; refused with a place close by, they look again in 2.5 s |
| Which side past each other, round someone standing, round a van on the pavement | each for themselves (`swerveAhead`, `planWalk`) | the engine's, once for both; where it has said, the look-ahead does not |
| Giving way where one can pass; a narrow stretch's turns; a crossing's far kerb full; a car across it | nobody | the engine's hold, carried out by the walk's own clock (`holdWalk`), never past 40 s on its say alone |

Not carried out in the page yet, though built and exercised in the tests: walking **back** to a
place to stand aside (the page holds them where they are instead, as the walk's clock only runs
forward); another route, another destination, and giving up (the page hands the engine no
`reroute` / `setDestination`: the day's plan, the shop books and `alternativesTo` remain
`fleet.mjs`'s); the engine's own door queue (shops have `SHOP_QUEUE` and the walked shop floor); its
own talking, sitting and watching (`npc-mind` and the reactions still propose those; the engine
validates them); walking in formation (households are `npc-mind`'s); weather and events as context.
`window.kerbsideCity().npcEngine()` reports what it did: counts by kind and life stage, the time it
took, and the page's own tally of anyone stood still on a roadway or a crossing.

### Nobody circles, nobody swings (second round)

Three rules where the near walkers are drawn, so that what the engine (or anything else) asks for
cannot show as circling or dithering within sight:

- `stride.mjs` (the body that follows a walker's place): the turning done while walking is added
  up since the body last faced where it is going; past 2.6 rad (about 150 degrees) it stops and
  turns on the spot, one way, until it faces its place, and only then walks. A walked circle is
  not possible (`tests/city_stride.test.mjs`: five target paths made to provoke one).
- `view.mjs npcSteady`: every step to a side a near walker is given (the engine's side and the
  look-ahead's swerve) moves at 0.9 m/s at most and is not turned back within two seconds.
- `view.mjs`: a hold once made is kept a second, and a walker let go is not held again within a
  second (except off a roadway, which is always at once).

`kerbsideCity().npcEngine()` counts both (`side_turns_held`, `stop_go_held`).

### What was checked in the running page, and what was not

Three headless runs of Kerbside City at the Marina (`tools/dev/kb_page.mjs --mode city`), each read
after about 145 s of the city running, the last with the engine and its wiring as merged:

- It runs: no exception, 173 walkers in its care at the end, 0.44 MB of ground asked for, a step
  of the engine 0.46 ms a frame on average (18 ms at worst, once), a look 0.02 ms on average.
- It decides: 10,991 times a side was settled for someone; 233 holds (204 s of standing in all,
  under 1% of those walkers' time; none ran into the 40 s cut); 2,697 frames of a planned halt
  refused because it was in a roadway and 150 because it would have shut the pavement; 8 pairs
  settled who gives way; 123 narrow stretches found and 3 turns taken at them; one word allowed
  and one stand moved off the roadway (few of either happened in those minutes).
- A mistake the first run showed and the later ones do not: the engine took every walker the page
  had stood still for its own reasons to be stuck, and held them (1,015 holds, 17 cut at 40 s).
  The page now says when a stop is its own (`hostStill`), and vouches for its own ways
  (`wayTrusted`: a walk that ends at a door inside a building's outline is not a wall across the
  pavement).
- **People still stand on the roadway in the page**: 83 times in those 145 s, 246 s in all, by the
  page's own road test. By what they were doing: a delivery driver at work 71 s, on the way home
  64 s, out for a walk 43 s, waiting to cross 22 s, a construction worker at work 18 s, the rest
  under 6 s each. None of those are the engine's holds (it holds nobody on a roadway); they are
  where the day's plan stands someone (`fleet.mjs`), which the engine does not move. Whether some
  are a kerb's edge read as roadway was not looked into. This is the largest thing left undone in
  the page.

Not checked: any of it by eye (the page's pictures are black headless; nobody has watched two
walkers meet on a narrow pavement with it on); a busy hour (the runs are at the hour the page
opens on); whether holding a walker's clock where the engine would have them step back looks
right; the frame rate's cost from the engine apart from everything else (56 to 59 fps in the last
run, with it on throughout); other regions; the desktop app; the headset build (it takes the same
path there; not run).

## 4. How it is tried

`docs/city/npc-sim.mjs` is a small world with nothing of the page in it: ground put down as
rectangles, the city's own street graph over ways drawn where people walk (so another way is found
by the search the city uses), bodies that walk as the engine tells them and cannot pass through a
wall, a car or one another (two can be as near as shoulders turned: 0.4 m between centres), and
cars that run their lanes and stop for anyone in front. `tests/fixtures/npc_scenarios.mjs` makes
the fifteen situations from a seed and a number of people; `tools/dev/npc_stress.mjs` runs them.

**What is counted, and over what.**

- A *trip* is one person with somewhere to be. *Feasible* trips are those the scenario means to be
  possible; the rest are the *impossible cases*, counted apart and never as failures.
- A *stop* is standing still (under 0.05 m/s) for a second. *Illegal roadway stopping*: stops on
  roadway or bike lane. *Illegal crosswalk stopping*: stops on a crosswalk. *Invalid stationary
  positions*: stops on any ground nobody may stand on (those two, a doorway, a ramp, a wall). Each
  is given as a count and per 100 trips.
- A *collision* is walking into someone at over 0.3 m/s (the body's core reached), per 100 trips.
- *Route completion*: feasible trips that arrived within the scenario's time (300 to 900 s; a walk
  of the longest way takes about 70).
- *Deadlock*: getting nowhere (within 1.5 m of where they were) for longer than the recovery
  threshold of 30 s while not standing somewhere it is right to stand, by the engine's own choice,
  with another try coming. That last, however long, is a *long wait* and is counted separately.
- *Route oscillation*: a way changed back to one left less than a minute before, per trip.
- *Recovery from temporary obstructions*: of those held up in the scenario whose obstruction goes
  away, the share that arrived.
- *Unnecessary replans*: ways changed and changed back (the oscillations) per trip. A search that
  finds no other way is not a replan.
- *Deterministic replay*: runs that, started again from the same seed, end with the same trace
  (every position of every step, hashed).
- *Decision time*: per look and per think, from the clock handed to the engine.

## 5. What it measured

`node tools/dev/npc_stress.mjs --seeds 8 --n 8,24,48`: the fifteen scenarios, 8 seeds each, at 8, 24, 48 people a scenario (a scenario's street is about 80 m long: 8 is a quiet street, 24 a busy one, 48 a crush), each run twice for the replay. 9648 trips in 360 runs. Measured on this M4 Air, node 25, 2026-12-05.

### Against the targets

| Target | 8 people | 24 people | 48 people | Met? |
| --- | --- | --- | --- | --- |
| Illegal roadway stopping: 0 | 1 stops (0.10 per 100 trips) | 1 stops (0.03 per 100 trips) | 99 stops (1.72 per 100 trips) | No |
| Illegal crosswalk stopping: 0 | 10 (1.0 per 100) | 266 (9.2 per 100) | 2077 (36.2 per 100) | No |
| Invalid stationary positions: 0 | 15 of 2080 stops (0.72%) | 341 of 15379 stops (2.22%) | 2380 of 73310 stops (3.25%) | No |
| Unnecessary collisions: near zero | 10 (1.0 per 100 trips) | 50 (1.7 per 100 trips) | 275 (4.8 per 100 trips) | No (8 people: 1.1 per 100 trips; more with more people) |
| Route completion, feasible trips: > 99% | 911/928 (98.2%) | 2615/2656 (98.5%) | 4650/5264 (88.3%) | No |
| Deadlocks past the 30 s recovery threshold: < 0.1% of trips | 29 (2.9%) | 151 (5.2%) | 981 (17.1%) | No |
| Route oscillation: < 0.1% of trips | 0 (0.00%) | 0 (0.00%) | 0 (0.00%) | Yes |
| Recovery from temporary obstructions: > 99% | 64/64 (100.0%) | 192/192 (100.0%) | 384/384 (100.0%) | Yes |
| Unnecessary replans: < 1% of trips | 0 of 175 changes of way (0.00% of trips) | 0 of 645 changes of way (0.00% of trips) | 0 of 1966 changes of way (0.00% of trips) | Yes |
| Deterministic replay: 100% | 120/120 | 120/120 | 120/120 | Yes |
| Impossible cases settled (not a target; counted apart) | 71/80 | 198/240 | 374/480 | n/a |
| Long waits (standing where it is right to, by choice, over 30 s; not a target) | 196 | 803 | 2531 | n/a |
| Turned more than a full circle while walking, in the test world's own bodies (not a target; the page's bodies cannot: section 3) | 1424 | 1893 | 3517 | n/a |
| A step to a side reversed within 2 s, as the engine said it (not a target; the page holds these: section 3) | 1778 | 14868 | 54533 | n/a |
| A moving car reaching someone (not a target; the cars brake) | 18 | 28 | 39 | n/a |

Decision time, all 3,619,227 looks and 342,214 thinks: a look p50 10 us, p95 26 us, p99 255 us; a think p50 2.0 us, p95 4.7 us, p99 9.0 us. **Budget: a look within 100 us and a think within 50 us at the 95th percentile: met.** At 3.3 looks a second each, 130 walkers cost about 11 ms of every second at the 95th-percentile rate.

### By scenario

| Scenario | People | Trips | Arrived (of feasible) | Roadway stops | Crosswalk stops | Invalid stops | Collisions | Deadlocks | Long waits | Ways changed (back) | Replay |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Sidewalk fully blocked | 8 | 64 | 64/64 (100.0%) | 0 | 1 | 1 | 1 | 0 | 0 | 24 (0) | 8/8 |
| 1 Sidewalk fully blocked | 24 | 192 | 190/192 (99.0%) | 0 | 4 | 4 | 5 | 0 | 2 | 88 (0) | 8/8 |
| 1 Sidewalk fully blocked | 48 | 384 | 384/384 (100.0%) | 0 | 6 | 6 | 9 | 3 | 3 | 175 (0) | 8/8 |
| 2 Two crowds on a narrow pavement | 8 | 64 | 64/64 (100.0%) | 0 | 0 | 0 | 0 | 1 | 2 | 0 (0) | 8/8 |
| 2 Two crowds on a narrow pavement | 24 | 192 | 192/192 (100.0%) | 0 | 0 | 0 | 0 | 1 | 70 | 2 (0) | 8/8 |
| 2 Two crowds on a narrow pavement | 48 | 384 | 384/384 (100.0%) | 1 | 0 | 1 | 3 | 16 | 258 | 15 (0) | 8/8 |
| 3 Two NPCs, no passing room | 8 | 32 | 32/32 (100.0%) | 0 | 0 | 0 | 0 | 2 | 3 | 0 (0) | 8/8 |
| 3 Two NPCs, no passing room | 24 | 96 | 96/96 (100.0%) | 0 | 0 | 0 | 0 | 0 | 24 | 0 (0) | 8/8 |
| 3 Two NPCs, no passing room | 48 | 192 | 192/192 (100.0%) | 0 | 0 | 0 | 0 | 1 | 50 | 0 (0) | 8/8 |
| 4 Friends meeting in a crowd | 8 | 96 | 94/96 (97.9%) | 0 | 0 | 0 | 0 | 20 | 18 | 0 (0) | 8/8 |
| 4 Friends meeting in a crowd | 24 | 256 | 252/256 (98.4%) | 0 | 0 | 0 | 6 | 11 | 9 | 8 (0) | 8/8 |
| 4 Friends meeting in a crowd | 48 | 512 | 510/512 (99.6%) | 0 | 0 | 0 | 34 | 52 | 29 | 189 (0) | 8/8 |
| 5 Shop entrance blocked by a queue | 8 | 112 | 112/112 (100.0%) | 0 | 0 | 4 | 0 | 0 | 0 | 0 (0) | 8/8 |
| 5 Shop entrance blocked by a queue | 24 | 240 | 240/240 (100.0%) | 0 | 0 | 54 | 2 | 10 | 50 | 1 (0) | 8/8 |
| 5 Shop entrance blocked by a queue | 48 | 432 | 353/432 (81.7%) | 0 | 0 | 82 | 23 | 137 | 302 | 19 (0) | 8/8 |
| 6 Crosswalk unavailable | 8 | 64 | 64/64 (100.0%) | 0 | 0 | 0 | 0 | 0 | 0 | 62 (0) | 8/8 |
| 6 Crosswalk unavailable | 24 | 192 | 192/192 (100.0%) | 0 | 11 | 11 | 0 | 0 | 0 | 192 (0) | 8/8 |
| 6 Crosswalk unavailable | 48 | 384 | 374/384 (97.4%) | 19 | 272 | 291 | 3 | 11 | 15 | 348 (0) | 8/8 |
| 7 Vehicle on a curb ramp | 8 | 64 | 57/64 (89.1%) | 1 | 6 | 7 | 2 | 1 | 10 | 32 (0) | 8/8 |
| 7 Vehicle on a curb ramp | 24 | 192 | 170/192 (88.5%) | 1 | 79 | 100 | 3 | 11 | 38 | 148 (0) | 8/8 |
| 7 Vehicle on a curb ramp | 48 | 384 | 224/384 (58.3%) | 45 | 46 | 213 | 30 | 119 | 234 | 440 (0) | 8/8 |
| 8 Dead end | 8 | 64 | 64/64 (100.0%) | 0 | 0 | 0 | 1 | 0 | 2 | 32 (0) | 8/8 |
| 8 Dead end | 24 | 192 | 189/192 (98.4%) | 0 | 0 | 0 | 8 | 3 | 5 | 98 (0) | 8/8 |
| 8 Dead end | 48 | 384 | 345/384 (89.8%) | 0 | 0 | 0 | 16 | 59 | 108 | 367 (0) | 8/8 |
| 9 Destination becomes unavailable | 8 | 64 | 48/48 (100.0%) | 0 | 0 | 0 | 2 | 3 | 32 | 0 (0) | 8/8 |
| 9 Destination becomes unavailable | 24 | 192 | 144/144 (100.0%) | 0 | 0 | 0 | 3 | 31 | 256 | 0 (0) | 8/8 |
| 9 Destination becomes unavailable | 48 | 384 | 181/288 (62.8%) | 0 | 0 | 0 | 11 | 121 | 596 | 8 (0) | 8/8 |
| 10 Far behind schedule | 8 | 64 | 64/64 (100.0%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 (0) | 8/8 |
| 10 Far behind schedule | 24 | 192 | 192/192 (100.0%) | 0 | 0 | 0 | 2 | 0 | 0 | 0 (0) | 8/8 |
| 10 Far behind schedule | 48 | 384 | 384/384 (100.0%) | 0 | 0 | 0 | 28 | 0 | 2 | 0 (0) | 8/8 |
| 11 Obstruction disappears | 8 | 64 | 64/64 (100.0%) | 0 | 0 | 0 | 0 | 0 | 0 | 4 (0) | 8/8 |
| 11 Obstruction disappears | 24 | 192 | 192/192 (100.0%) | 0 | 0 | 0 | 0 | 0 | 0 | 10 (0) | 8/8 |
| 11 Obstruction disappears | 48 | 384 | 384/384 (100.0%) | 0 | 0 | 0 | 8 | 0 | 0 | 51 (0) | 8/8 |
| 12 Several NPCs, one waiting place | 8 | 64 | 64/64 (100.0%) | 0 | 3 | 3 | 1 | 1 | 0 | 0 (0) | 8/8 |
| 12 Several NPCs, one waiting place | 24 | 192 | 192/192 (100.0%) | 0 | 153 | 153 | 7 | 31 | 24 | 2 (0) | 8/8 |
| 12 Several NPCs, one waiting place | 48 | 384 | 195/384 (50.8%) | 32 | 1583 | 1615 | 40 | 267 | 313 | 73 (0) | 8/8 |
| 13 Groups entering and leaving | 8 | 64 | 64/64 (100.0%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 (0) | 8/8 |
| 13 Groups entering and leaving | 24 | 192 | 192/192 (100.0%) | 0 | 0 | 0 | 0 | 0 | 0 | 0 (0) | 8/8 |
| 13 Groups entering and leaving | 48 | 384 | 370/384 (96.4%) | 0 | 0 | 0 | 8 | 22 | 33 | 8 (0) | 8/8 |
| 14 Several NPCs at one intersection | 8 | 64 | 56/64 (87.5%) | 0 | 0 | 0 | 2 | 0 | 59 | 0 (0) | 8/8 |
| 14 Several NPCs at one intersection | 24 | 192 | 182/192 (94.8%) | 0 | 19 | 19 | 14 | 21 | 113 | 10 (0) | 8/8 |
| 14 Several NPCs at one intersection | 48 | 384 | 370/384 (96.4%) | 2 | 170 | 172 | 52 | 66 | 229 | 81 (0) | 8/8 |
| 15 No viable route or safe place | 8 | 64 | none feasible; 55/64 settled | 0 | 0 | 0 | 1 | 1 | 70 | 21 (0) | 8/8 |
| 15 No viable route or safe place | 24 | 192 | none feasible; 150/192 settled | 0 | 0 | 0 | 0 | 32 | 212 | 86 (0) | 8/8 |
| 15 No viable route or safe place | 48 | 384 | none feasible; 285/384 settled | 0 | 0 | 0 | 10 | 107 | 359 | 192 (0) | 8/8 |

### The second round (2026-12-05, docs/107)

The table above is the engine after a second round of work in the engine itself; the first round's
figures are kept here to compare (same scenarios, same seeds):

| | 8 people | 24 people | 48 people |
| --- | --- | --- | --- |
| Arrived, first round | 915/928 (98.6%) | 2604/2656 (98.0%) | 4463/5264 (84.8%) |
| Arrived, now | 911/928 (98.2%) | 2615/2656 (98.5%) | 4650/5264 (88.3%) |
| Roadway stops, first / now | 1 / 1 | 6 / 1 | 349 / 99 |
| Crosswalk stops, first / now | 6 / 10 | 199 / 266 | 1,496 / 2,077 |
| Invalid stops, first / now | 33 / 15 | 275 / 341 | 2,050 / 2,380 |
| Collisions, first / now | 10 / 10 | 151 / 50 | 889 / 275 |
| Deadlocks, first / now | 25 / 29 | 177 / 151 | 935 / 981 |
| Ways changed back, first / now | 16 / 0 | 69 / 0 | 281 / 0 |

What changed: a way once left is never retaken and a way is asked for once per obstruction (route
oscillation is nought by rule); people who must wait at a kerb wait in file behind the one ahead
instead of beside them in the crossing's mouth; what leaves the engine passes a governor (a step
to a side at a sidestep's pace, a hold kept at least 0.8 s). Better: arrivals in a crush, far fewer
collisions, far fewer stops on the roadway. **Worse: stops on a crosswalk and invalid stops at 24
and 48 people, and deadlocks at 48**: a hold that is kept a moment is sometimes kept on a crossing.
Most targets are still not met. Tried and thrown away because they measured worse: letting late
comers into a door's queue, a longer queue, a strict no-turning-back lock on sides inside the
engine (arrivals at 48 fell to 76 to 85%), a memory of the last manoeuvre.

Two measures were added to the test world: someone turning more than a full circle while walking,
and a step to a side reversed within two seconds. Both are frequent in the engine's own output in
a jam (the rows above). In the page neither can be drawn: section 3, "Nobody circles, nobody swings".


## 7. Files

- `docs/city/npc-engine.mjs`: the engine. `docs/city/npc-sim.mjs`: the test world.
- `docs/city/people.mjs`: `Streets.search` adds `avoid` costs for walkers too.
- `docs/city/npc-mind.mjs`: `createMinds({ mayMeet })`, asked before a word is begun.
- `docs/city/view.mjs`: `npcEngine`, `npcStep`, the gates above, `kerbsideCity().npcEngine()`.
- `tests/city_npc_engine.test.mjs` (15 tests of the parts), `tests/city_npc_stress.test.mjs` (the
  fifteen scenarios at 8 and 24 people, two seeds, run twice), `tests/fixtures/npc_scenarios.mjs`,
  `tools/dev/npc_stress.mjs` (the full table).
