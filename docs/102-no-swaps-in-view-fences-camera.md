# 102 · Nothing swaps in view, house variety, one-walk fences, the camera at walls, door hours

This note covers the owner's list of 2026-12-04, after #280.

## 1. Houses, trees and rooms no longer change in front of you

Three things replaced something simpler while you looked at it:
- **A house's shell.** It has real openings, trim and rooms, and it stood in for the batched house within 40 m.
- **A tree drawn in full.** It stood in for its instance within 70 m.
- **A house's rooms.** They replaced the plain rooms once you had stood still for 0.6 s.

Each swap now follows one rule: it happens only while the thing is **out of the camera's view**, or
**far enough away** that the change is a pixel or two. The rule is `unseenForSwap` in module 01:
- It tests the thing's box against the view frustum.
- The box is grown by 1.5 m plus 18% of its distance, so a quick turn still finds it out of sight.
- A camera inside the box counts as seeing it.

The distances are set in `SWAP_SEEN_FAR_M`:

| What | Before | Now |
|---|---|---|
| Shells (module 25) | Built for the 8 nearest within 40 m, whether seen or not | Wanted out to 60 m (16 on desktop, 8 in the headset). Built only unseen, or when further than 52 m. Taken down only unseen, or past 78 m. Always built for the house you are in or entering. At most 2 builds every 15 frames. |
| Near trees (module 17) | 60 trees within 70 m, swapped both ways at once | 90 trees within 90 m. Swapped in only unseen, or further than 62 m. A tree you are looking at keeps its full drawing until it is 130 m away. |
| Rooms (module 24) | The 3 nearest when still, plus the 1–2 ahead while walking | Built unseen, or further than 30 m. Built ahead while you walk (out to 44 m), so they are usually ready before you look. Taken down only unseen, or far past the drop distance. |

`kerbsideHomeShells()` counts how each shell was built and how many were held because they were
being looked at. `kerbsideSwapRule(false)` lifts the rule for a test that needs a near shell at
once.

## 2. Houses

- **Garage padding.** Every garage and every made door stood in a flat-coloured pad that reached
  30 cm round it (`wallBacking*`, module 07). That pad was the "padding". It is gone: the house's
  own wall now runs to the garage's jambs and to the door's casing.
- **The black line under the white line.** The new belt courses, casings and sills cast shadows
  onto the wall. A belt's shadow lay as a black line just under it and shimmered each time the
  sun's map was redrawn. Now only a shell's walls cast shadows (`batchHomeShell(group, casting)`).
  The grime band along the foot of every wall, which read as a black line under each house, is
  gone. The streaks under the sills stay.
- **Varied lines.** `houseStyle(seed, material)` in `docs/house-detail.mjs` gives each house its own
  choice of each of the following:

  | Detail | Choices |
  |---|---|
  | Casings | plain, wide or beaded |
  | Window heads | flat, capped, crowned, keystoned or pedimented. On stucco: flat, drip, a flat surround or a keystone. |
  | Sills | depth varies by house |
  | Belt course | none, single, double or dentilled |
  | Flat-roof cornice | a plain cap, a deep frieze, or a cornice on brackets |
  | Quoins | on some stucco corners |
  | Trim colour | white, cream, a dark accent or a shade of the wall |
  | Downspouts | at either end, at both, or none |

- **Door lights.** Lamps by the door are now chosen per house. About a fifth have none. The rest
  have one sconce, two, a hanging lantern, a downlight over the door or a gooseneck. Some houses
  have a doorbell camera by the latch, a camera under the eave, or both (about half have a camera).

## 3. Property fences, rebuilt

The old path had five filters stacked on each other: `fenceRuns` sampled every 1 m, the
school-front test, `fencePieces`' own tests, the gate cutter, and then `closeFenceEnds` carrying
loose ends on to something. At Marina Middle School that broke the fence into pieces and ran
stray closings across the ground.

Now each property's line is walked once (`planLine` in `docs/property-fences.mjs`). Every half
metre of the line is one of:

| Kind | What it means |
|---|---|
| fence | open ground: the fence runs on |
| wall | a building on the line (or within a hand of it), or another fence already there |
| road | a roadway: a road out |
| way | a mapped path or a driveway crossing the line: a way in |
| front | ground between a street and the property's own building, up to 24 m deep for a school, 9 m for another chain-link yard |

Then:
- **Continuity.** A break shorter than 1.6 m (that is not a way in) is fenced over. A scrap of fence
  shorter than 1.5 m is dropped.
- **Exact ends.** Each end is found by bisection, so the fence stops on a building's wall.
- **Fronts.** Where a fence meets a front, it turns square in to the building's wall. It closes on
  the building's corner instead of running on across the front.
- **Openings.** Ways in and roads out get a post each side. A property with none gets one
  inferred gate, where people would come in (or the recorded ones it has).
- **Ends are final.** A planned fence's ends are where the walk found them; `closeFenceEnds` no
  longer extends them (`sink.planned`).

Tests: `tests/property_fence_line.test.mjs` (driveway, neighbour's wall, the front turn, noise),
plus the page pins in `tests/property_fences.test.mjs`.

## 4. The camera at walls

- **Turning toward a wall.** The turn slows as the camera nears the wall: within 1.5 m it moves at
  `(room / 1.5)²` of its speed, never below 4%. At the wall it stops at that angle. Turning back is
  always free. This applies both to dragging and to the view coming round behind you
  (`wallTurnStep`, module 32).
- **Clearance.** The camera keeps 0.75 m from a wall, up from 0.45 m, with 0.6 m of room to each
  side. Before, the near plane's corners reached into walls beside it.
- **Framing.** It now stands 6.9 m back, up from 6.2 m.
- **Looking up.** The lowest pitch under the plain views drops from 0.25 to 0.02 rad, so there is
  more room to look up.
- **Zoom.** The wheel or a pinch zooms again, in as far as before (3 m) and out to 2.2 times the
  view's own distance. The view keeps the distance you set (`plainZoom`).

## 5. Store hours on the door

Every shop front the city draws now carries a placard on its door glass:
- It sits at eye height on the latch side and shows the name, HOURS, and the week a line per group
  of days ("Mon–Fri 9am–6pm", "Sun Closed").
- The hours come from the same source the city opens and shuts the shop by. That is the owner's
  own hours, else the record's real hours, else the kind's typical week.
- Designed fronts carry one too.

The code is in `docs/city/door-hours.mjs` and `tests/door_hours.test.mjs`.
