# 206. Ways in: fences that shut a way, and ground that stops a walker

31 December 2026. The owner, playing 1.1.0: fences standing in fence entrances, and invisible walls one walks on the spot against.

## Measuring

`tools/unreal/world_solids.mjs` puts a square together as it stands in Unreal (its base and every patch over it, only what stops a body).
Three tools walk through it with the game's own body (24 cm round, 1.75 m tall, 20 cm step, 45 degrees):

* `check_ways.mjs`: every house door and garden gate from the street. A door not reached is told with what is in the way, and how far it
  would be with no fence at all. It also lists where ground stops the walker.
* `check_openings.mjs`: every hole, gate frame and court gate in a fence, both ways through.
* `fence_ways.mjs` and `open_ways.mjs`: which ways are shut, and the finished squares' fences opened there, as a patch of fences alone.

A house's inside is left out by shutting its doors. Without that, rooms were counted as gardens: the ground stops of four squares by the
owner's home were 1,952 m, and 436 m once only outdoor ground counted.

## What shut the ways

* **Court gates.** They were noted when the courts were built, after the property lines and the mapped fences had been laid. A chain link stood
  through 6 of the 10 court gates. `planCourtGates` (module 17) now notes them before any fence, `pastFenceGates` cuts the property lines at
  them, and a property's line gives way beside a court's own fence (it asked the courts' pads, which are laid later).
* **Closed holes.** The closing of leftover holes (docs/202) had a list made before the doors were hung: 13 of 732 stood in front of a house
  door. `ground_mend.mjs` now asks the doors, the garden gates and the court gates first.
* **Garden gates marked "no way".** `check_doors.mjs` started at the house's floor, up to three metres over the gate. From the gate's own
  ground 10 of the 14 open. `judge_doors.py` sets their state in a finished map.

## Ground that stops a walker

Outdoors, on the 41 squares, ground 20 to 46 cm higher with room to stand on it stopped a walker along 2,983 m:

| what one stands on | m today | m with the rule |
|---|---|---|
| a sheet of ground that runs on under another one (a yard under a yard, asphalt under a lawn) | 1,940 | 20 |
| the bare terrain or a house's slab, where walk, lawn or asphalt ends over it | 1,011 | 9 |
| within 35 cm of the edge of a square | 34 | 0 |

(Both columns are low: the count left out places near houses by a box turned the wrong way, which took in some ground outside as well.)

Such an edge is a sheet with no side: from below nothing of a step is seen. `UKerbsideMovement::StepUp` now steps up onto **ground** as high
as 46 cm, when the first thing that would stop a body behind the edge is ground too. Walls, fences, planters and kerbs keep the 20 cm.
Ground over 46 cm and steep banks stop one as before. The ground that can be reached grows by 0.8 %, most of it gardens.

Causes of another kind were looked for and not found to matter: no old tree's trunk and no hidden actor is left in the map's files; the boxes that
make furniture solid keep to their houses: 4 of 307,205 reach more than 24 cm past the outline, at three houses, and one of the four stands
at street level (263385339, square -8:-4). An earlier count here, 404 boxes at 260 houses, turned the boxes the wrong way and was wrong.
Low stamina slows the walk to 0.6 and never stops it.
