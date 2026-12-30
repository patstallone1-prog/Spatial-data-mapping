# Rooms you can walk in, walks that lie flat (29 December 2026)

From the owner's play test of the Unreal build: "some doorways were too small to fit through", "you walk straight through
interior objects as well as npc's feet sinking into them", "the lumps".

## Lumps before the houses

A house hides the ground from the lidar. The 2 m grid under one is filled in from the nearest ground there is, on a hill the
back yard a storey over the street, and between two cells that height ran out through the front wall over the pavement. Paving
is draped on the grid, so the walk heaved up before every uphill house; and a house stood on the highest ground under it, up to
three metres over its own street.

`levelStreetFronts` (module 1) works the ground before the houses out from the street, which the lidar did see:

- from the kerb to the back of the walk, and on to a front no more than 3.5 m behind it: the kerb's height, and the street's own
  fall across (5 % at most);
- a deeper front garden keeps its rise, as a bank of 55 % at most from the back of the walk, planted and not paved
  (`addFrontageSetbacks`: a front that climbs 0.45 m);
- a house stands on one level: at the street if any part of its front does; under it the ground is its front's
  (`entryFloorY`, `frontFloorY`);
- the survey is kept (`TERRAIN.surveyed`): roofs are measured from it, and stay where they were.

On the whole corridor (0.4 to 1.2 s of the load, in slices):

| | before | after |
|---|---|---|
| walk more than 0.35 m off a straight run, playable areas | 4,702 m² | 246 m² |
| doors with ground 0.35 m or more off the run from the kerb (of 2,123) | 102 | 33 |
| doors 0.6 m or more over or under their kerb | 153 | 31 |

Hard courts lie on one plane each (`levelCourts`): 23 of 104 were bent by more than 0.3 m, now 2.

What is left is mostly the hill by Lombard and Hyde (area 0:-2), and gardens that do climb.

## Furniture you walk round

The page has every piece of furniture solid (`docs/object-catalogue.mjs`). The export left it all without a body, "so no chair can
shut anyone in", and the rooms' pieces are merged by their stuff, so there was nothing to give one to. `tools/unreal/room_solids.mjs`
marks where furniture stands between a walker's shin and shoulder on a 10 cm grid, a storey at a time, and covers it with as few
boxes as will do. The insides of tall cupboards count as furniture. Nobody is shut in: every place that can be got to in the empty
rooms still can; where furniture closes a way, the narrowest gap through it is left open, and nothing stands within 0.7 m of a street
door.

The boxes are in each tile's doors file (`stands`). `room_solids_setup.py` hangs them, one `AKerbsideRoomSolids` a tile, a component
a building, streamed with the rooms. Only walkers meet them; the eye, the camera and what falls do not. Nothing is drawn.

By itself it runs over a finished map, with no model imported again:

    KERBSIDE_LEVEL=... KERBSIDE_TILES="-8:-3;0:-2" KERBSIDE_STANDS=<folder of tile_x_z.json> <editor> -run=pythonscript -script=room_solids_setup.py

and then also judges the hung doors by the new export, and lets walkers through the shops' signs.

## Doors that stayed shut

A shop's sign was filed as a wall (`storefront_sign` was `building.exterior`, now `building.sign`): 43 shops were shut by their own
sign. The player's body is as broad as everybody's (24 cm, was 32), so an 0.88 m inner door has 20 cm to spare each side.

## Feet in the floor

People were put on whatever is tagged to be walked on, and rooms are not (nothing may lift you off the street on to a floor inside).
`AKerbsideLiveCity::FindRoomFloor` finds a room's own floor for people indoors.
