# 105. One mind over everyone on foot near you (the NPC engine, to V3)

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

`docs/city/npc-engine.mjs` (pure, 1.6 thousand lines, imports one hash function). One engine, given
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

RESULTS

## 5. Files

- `docs/city/npc-engine.mjs`: the engine. `docs/city/npc-sim.mjs`: the test world.
- `docs/city/people.mjs`: `Streets.search` adds `avoid` costs for walkers too.
- `docs/city/npc-mind.mjs`: `createMinds({ mayMeet })`, asked before a word is begun.
- `docs/city/view.mjs`: `npcEngine`, `npcStep`, the gates above, `kerbsideCity().npcEngine()`.
- `tests/city_npc_engine.test.mjs` (15 tests of the parts), `tests/city_npc_stress.test.mjs` (the
  fifteen scenarios at 8 and 24 people, two seeds, run twice), `tests/fixtures/npc_scenarios.mjs`,
  `tools/dev/npc_stress.mjs` (the full table).
