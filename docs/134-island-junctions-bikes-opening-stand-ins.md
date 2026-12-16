# 134 — The island at Chestnut & Fillmore, junction order, straight bikes, the opening shot, shop stand-ins (2026-12-16)

The owner's list of 2026-12-16.

## Chestnut & Fillmore: what was left where the island used to be

*"the curb island has moved but the benches, signs and a snippet of sidewalk were left at the
previous location which is confusing traffic … wherever the actual island is all the road
furniture is moved there onto the island and all these scraps are removed."*

**Why the scraps were there.** The island is decided once, by module 15 `kbBuildIslands`. It is
built from evidence (the survey's rings, closed map dividers, the lights and crossings on them),
then cut out of junction boxes and fitted to its kerbs. So the island built does not lie exactly
where its evidence ring was drawn. Several things were laid from the evidence ring before the
build, or tested against ground that still remembered it:

- the low pavement under the ring (`walk_underlay`, `walk_fill_underlay`, `island_underlay`);
- its kerb and the gutter along it (`waterworks:gutter`);
- a mapped footpath over it;
- furniture anchored against a ring nose or a pavement-height grid that never learned the new
  island (signs, poles, benches).

From above, these showed as a grey slab beside the island and a line of kerb on the roadway.

**The rule.** A point is *where an island was said to be and is not* (`kbStaleIslandAt`, module
15) when both of these hold:

- it is inside an island ring as given: the evidence's rings, the survey's closed island rings
  and the map's closed dividers (`RAW_ISLAND_RINGS`, module 05). The roadway within 1.6 m of
  such a ring counts too.
- it is more than 0.35 m from every island built or laid, the twin dividers' pieces included.

**What is done there:**

- **Furniture.** Signs, posts, benches and other furniture through `furnitureAnchor`, and lights
  through `poleOffRoad`, are moved onto the island built: its nearest point, 0.45 m in from its
  kerb (`kbIslandSnap`), when it is within 14 m. Otherwise the furniture is treated as on the
  roadway and goes to the kerb like any sign on the road. A bus stop's bench is never set down
  there (`furnitureMisplaced` returns `road`).
- **The gutter.** It is laid along the ring's kerb, the grey strip and lip on the roadway beside
  the island at Chestnut & Fillmore. Its triangles there are cut when the waterworks load
  (`cutStaleIslandScraps`, module 18). On the roadway or the strip between a divided street's
  carriageways, any gutter within 3 m of an island's ring and more than 0.6 m from any island
  laid is cut (`kbRoadScrapAt`). A gutter along an island's own kerb is within 0.6 m and is kept.
- **Mapped footpaths.** A footpath across an island that is not there is not laid
  (`kbPathOnGoneIsland`).
- **Counts.** `kerbsideStaleIslands()` on the region's page reports what was moved and cut.
  At the start, headless: 2 pieces of furniture moved onto islands, 3 sent to the kerb, 395
  gutter triangles cut. From above, the slab beside the island is gone.

**Not done.** The low pavement laid under the old ring (`walk_underlay`, `walk_fill_underlay`)
is still there, under the road surface, where it does not show. A pass that cut it from every
mesh after the build worked, but doubled the City's load time (140 s to 262 s), so it was taken
out. The pavement-height grid (`pavedGrid`) and the carriageway edges (module 08) are still made
from the survey's rings before the build. Remaking them from the islands built would make all of
this unnecessary.

The lanes already kept to the island built (`setLaneIslands`, from the laid rings), so traffic's
own lines are unchanged. What confused drivers and walkers was the furniture and the kerb strip on
the roadway beside it.

## Junctions: who goes, and seeing what is coming

*"have cars stop before the intersection if another car or pedestrian's path within a half
block comes close, and add rules for what order cars go when multiple hit an intersection at the
same time so multiple that cannot both go do not hit in the intersection."*

Before this, a car only saw another car at a junction once that car **claimed** it. A car claims
only when it is within its stopping distance plus 8 m of its line. So a car standing at its line
saw nothing of a car coming fast 30–45 m out. Three additions (fleet.mjs, `TRAFFIC`):

1. **Half a block out (`approach_m` 55 m).** Every car coming to a junction is listed with:
   - its path through the junction;
   - when it gets there (`eta`);
   - whether it **must go** (`mustGo`): through on a green, or on an amber it can no longer stop
     for, and too near to stop short.

   A car about to go in waits at its line if a car that must go is coming across its path within
   `cross_gap_s` (4 s), however long its own turn has been. That covers a turn on red, a stop
   sign's turn, a car pushed in, and a car let through late. Cars read last frame's list, so the
   order the cars are stepped in does not matter. Counted in `gave_way_coming`.
2. **The order at an all-way stop (`tieFirst`).** First through its stop goes first, as before.
   Two cars that finish their stops within `tie_s` (1 s) of each other are ordered:
   1. the car on the other's right goes first;
   2. then a car going straight goes before one turning;
   3. then by id.

   Before, two cars a frame apart went in id order, which could mean two crossing paths at once.
3. **Walkers' paths.** A crosswalk is now watched out to the junction's reach plus 10 m (was
   plus 6 m). A walker is waited for if they are on the car's way now, or will be in 1, 2 or 3 s
   at their pace (`walk_ahead_s`). Before, only a walker already on the way was waited for.

## Bikes in straight lines

*"bikes should also travel in straight lines i saw a bike randomly going diagonal across the
lane."*

**Before.** A bike's line was its segment's own (`BIKE_LANE`). A street's segments do not all say
the same about their parking: one says parked, the next says nothing. So the line stepped 2.6 m
between two segments, and the step was tapered over 20 m or more. That is a long slant across the
lane, mid-block.

**Now (`bikeStretch`, people.mjs).** A stretch of one street keeps the line of its longest
segment. A stretch is the same class, the same width within 0.6 m, the same bike lane, and no
corner. The line changes only where the street does, and there it moves over in 3–9 m
(`BIKE_STEP`), not 4–40 m.

**Blockers.** A bike now counts something as in its way only by both their widths. Before, a bike
0.65 m wide treated anything within 1.9 m of its line as in the way: a parked car past the line
it rides made it stop, then swerve round.

## The opening shot

*"Make sure the opening shot of the player is always clear, never opens to a broken house view
or geometry, always a nice shot."*

**Before.** The first view faced whichever way the page's first free view had (a fixed yaw), and
nothing looked at what the camera saw. The start at Chestnut & Fillmore opened with a bare wall
filling a third of the frame.

**Now (module 32 `openingShot`).** It runs when the City area is ready and again when the world
has loaded, before the lobby lifts:

1. You are put out of any building first. The start was only checked against the host page's
   footprints, before the area's own were in.
2. Each of 36 ways round is scored from where the plain view's camera would stand:
   - +100 if nothing is between the camera and you (`orbitBlockedAt`);
   - plus how far the way ahead is open (the least of three rays, so a slit between two houses
     does not count as a street);
   - plus 0.6 times how open the frame's two edges are;
   - less 2 per radian of turn from the way you faced, so a saved spawn's way is kept where it is
     about as good.
3. The best way is taken, at the walk view's own distance and pitch.

`kerbsideOpeningShot()` reports the choice.

## A stand-in for every shop

*"Do not change NPC hours but give each shop a stand-in NPC that still gets paid from the
business like normal and can operate it when no one is there. These stand-ins will behave
normally but will not have real tracked lives, just appear in the backroom and walk to the
counter after the previous shift worker leaves. Their work quality can be the same as NPCs'."*

`docs/city/stand-in.mjs`:

- **Who.** One stand-in to each shop of the city's own, always the same person for the same shop
  (`standInPerson`, by the shop's id). They have no home, no day and no walk; nothing about them
  is followed.
- **When.** Each frame, for the shops near you (and the one you are in), the view notes whether
  any of the shop's own staff is in it at work.
  - Once none has been for 2 s, the stand-in comes out of the back room and walks to the counter
    at 1 m/s (`StandIns`: `coming`, then `at`).
  - When one of the shop's own comes in, the stand-in walks back and is gone (`going`, then
    `off`).
  - A shop first looked at with nobody of its own in has its stand-in at the counter already.
- **Where.** In the room you see, yours or the one behind the glass, the stand-in stands where
  that room has its staff (`placeInShop`), with the back-room door 1.6 m behind. Otherwise it is
  along the shop's own counter line (`standInSpot`).
- **Serving.** They greet you at the counter as the shop's own do (`clerkNear`).
- **Pay** (enterprise.mjs `hourOf`, `standIn`). For every open hour nobody else is on, the shop
  pays its stand-in the going rate for its first role. They work as one of its own of middling
  skill. A player's business has no stand-in: its owner staffs it.
- **Hours.** Hours are unchanged: the shop's own staff keep to its posted hours (`fitShift`).
  The stand-in is who is there outside them, so a city shop is open to you at any hour (`letIn`).
  A player's business is still shut when its owner says.

Counted in `kerbsideCity().standIns()`.
