# 166. Rooms laid out in arrangements, in every home

> **Status, 2026-12-23:** BUILT. 1,926 of the city's 1,961 box homes are laid out again (20,860 rooms); 35 keep the rooms they had.

The engine used to furnish a room a piece at a time, each against the longest wall it fitted, so
every bedroom and living room came out alike. A room is now laid out the way a person would lay it
out: one of a few arrangements for its kind, tried in an order drawn from the home's own seed, and
the first that fits and leaves the room usable is kept (`src/smc/interiors/inference/arrangements.py`).

| Room | Arrangements |
| --- | --- |
| Living room | conversation (sofa, chairs, table on a rug), zones, facing, corner |
| Bedroom | bed on the headboard wall, facing the door, in the corner |
| Kitchen | one wall, ell, galley, island |
| Bathroom | bath, shower, bath and shower |
| Office | desk in the room, desk at the wall |

The pieces and room sizes are the room kits' (docs/138; ideas for them came from the owner's Spawn
library, nothing copied). A piece you must get at has a clear place to stand; a sofa behind a coffee
table is reached from its end; no door, window or way through is blocked. The house checks are as before.

## Every home, without planning it again

Finding a plan takes some twenty seconds a home and fails for about three in ten, and a plan does
not change when the furniture does. `refurnish.py` keeps a finished home's rooms, walls, doors and
stairs and furnishes its rooms again, in under a second. A room that cannot be furnished the new
way keeps what it had; a home that then fails its checks is left as it was.

    PYTHONPATH=src python tools/interiors/refurnish_homes.py --out <dir> --workers 2 --publish s3://<store>

It can be stopped and started again. The homes are published as `interiors/v4`; the page and the
Unreal export take that run before the older ones, and before a home of the site's own.

`tools/interiors/arrangement_sheet.py` draws plans of sample rooms to look at, and counts them.
Tests: `tests/test_room_arrangements.py`, `tests/test_refurnish.py`.

## What the furnished rooms cost the page

A house's furniture is some 170 models, and a model comes in as many meshes as it was drawn in: a
rug's fringe is 47, a piano has one a key. With the kits in every house the eight houses kept
drawn near the player took the page from 286 room meshes to 3,628, and from 13 frames a second to
9. `docs/joined-model.mjs` joins a model's parts as it loads: those of one material, and all plain
ones of a like finish with their colours kept in the corners. The same corner then draws at the
speed it had before the kits. `tools/dev/mesh_census.js` (run through `kb_page.mjs --js`) lists
what a frame draws, by layer, house and piece; compare two versions on the same steps.
Test: `tests/joined_model.test.mjs`.
