# Rooms: railings, lowered ceilings, a window cut in afterwards

From the owner's play test of 31 December 2026: walls that stretch very tall, landings one falls from, a house with one window missing.

## Landings

`docs/inferred-interiors/stair-guards.mjs` puts a railing or a wall along every open edge of a stairwell. On the top storey
the half of the well over the first flight had neither, in every planned stair. `tools/unreal/check_rooms.py` finds such edges
in exported rooms, by the floor beside a fall; `tools/unreal/stair_rails.mjs` makes the railings for models that are exported
already. A door that opened straight on to the well slides along its own wall to where there is floor on both sides
(`doorsOffTheWell` in `layout-rules.mjs`; furniture gives way to it). 210 doors in 2,030 plans move, 37 find no place.

## Ceilings

A home whose storeys come out over 3.4 m high (height of the building over its number of storeys) gets a second ceiling 2.95 m
over the floor: `tools/unreal/lowered_ceilings.py`, run on a square's exported rooms, after every export. It hangs 12 cm over the
highest window or door of the room. Where a window is higher still it stops 0.9 m before that wall, with a strip up to the old
ceiling. Shops, halls, stairwells and garages without furniture stay as they are, and rooms where less than 1.5 m would be left.
`--scan` looks from every 0.6 m of each room, 1.7 m over its floor, 180 ways up and round, for a look that gets over it.
The web page does not have these ceilings: there the storeys are as high as before.
Nothing meets a lowered ceiling (`HOLDS_YOU` in `patch_tiles.py` has the rooms' structure and the railings only, and some of the ceilings are
joined with furniture into one model). In 1.3.0 the camera went through them into the hollow above: from about 30 degrees down one saw
only grey. Since then the camera's arm stays 2.77 m over your feet indoors, except in shops and the courthouse (`UKerbsideBoom::Top`).

Often the storeys are counted one too few: the front has a garage storey and three rows of windows, and three storeys are counted.
522 of 2,587 photographed fronts are so. To put that right the 318 with a stored plan have to be planned again.

## A window cut into walls that stand

`tools/unreal/window_openings.py` copies the window beside it on the same storey along the wall: glass, frame, reveal, trim,
curtain. It names the triangles that go out of the wall as boxes with a count (for `cut_openings.py`, which does nothing to a
house where the count is not right) and puts back what a wall panel had beyond the opening, its photograph running on over the
cut. A look straight through the new window must meet the same as through its neighbour, and no wall may stand close behind.
Two windows through the same panel are not done yet.

## Before anything is added to a square

Railings, ceilings and windows are made from an export and laid beside what the map has. The map may have an OLDER export in
that square. On 31 December ten squares still had the rooms of 25 December ("wallc"): mostly the same plans, but 10 to 20 cm
higher or lower, up to 1.7 m, and the first railings there stood in the floor or in the air. Names, counts and checksums of the
new folder do not show it. `tools/unreal/map_pieces.py` reads the faces out of the map's own files and compares them with the
export; it has to say "only in the map 0, only in the export 0". Rooms written out again from those faces can be given to
`stair_rails.mjs`. `lowered_ceilings.py --join` can take single homes out of a finished square, or keep only some of them and
move each to the height of the map's rooms.

Tests: `tests/stair_guards.test.mjs`, `tests/test_unreal_check_rooms.py`, `tests/test_unreal_lowered_ceilings.py`,
`tests/test_unreal_window_openings.py`, `tests/test_unreal_map_pieces.py`, `tests/house_fronts_fit.test.mjs`.
