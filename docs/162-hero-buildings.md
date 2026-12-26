# Hero buildings (docs/162)

The owner, 2026-12-23: "convert the files in spawn for hero buildings there should be a list of them
into an unreal readable format then put in the buildings to kerbside check for integration errors and
you can use a mix of textures to make sure it looks clean and can edit to align it with kerbsides
drawn streets. for now just take the city mode ones with a note to convert the rest of bay area later."

24 landmarks modelled in the owner's own Spawn world stand on Kerbside's streets, in place of the
houses that were generated there:

* **Marina**: Fort Mason Center, Pier 2 of Fort Mason, Pier 3 of Fort Mason, West speaker tower of Aquatic Park, West station of Aquatic Park.
* **Pacific Heights**: Temple Sherith Israel, Calvary Presbyterian Church, Swedenborgian Church, Flood Mansion on Broadway, Mrs. Doubtfire House, McElroy Octagon House, Haas-Lilienthal House, The Atherton House, Spreckels Mansion, Whittier Mansion, Bourn Mansion.
* **Russian Hill**: National Maritime Museum, Terraces of Aquatic Park, West terrace of Aquatic Park, East speaker tower of Aquatic Park, East station of Aquatic Park, Lombard Street, Ghirardelli Square, The Buena Vista.

**Still to come:** the 1,112 other Bay Area entries of the same lists, `data/heroes-to-come.json`
(San Francisco about 300 of them; Berkeley, Oakland, Stanford, San Jose and the North Bay the rest).
The nearest are Nob Hill's (Grace Cathedral, the Fairmont, the Cable Car Barn), the Haslett Warehouse
and the **Palace of Fine Arts** -- converted already, but it stands across the edge of the corridor's
own ground, so its half would hang over nothing until the Presidio's side is drawn.

## How it is done

1. **`tools/spawn-kit/landmark.mjs`** runs each shape through that world's own writer and triangle
   maker and keeps what is drawn: glTF in metres, one part a finish (brick, clay, stone, stucco, wood,
   metal, glass, ...), its own colours, no pictures. `<id>.glb` near, `<id>-far.glb` a plainer one.
   Soot and rain marks that world washes over a wall as a see-through skin are left out: drawn solid
   they were black patches.
2. **`tools/spawn-kit/place_heroes.py`** finds the houses each takes the place of, sets it on the
   footprint the city's map gives it, finds how high its floor stands from the ground before its
   front, and prints what is still in a road or on a neighbour. Nearly all lay on their footprints as
   told; the Buena Vista was turned 17.5 degrees wrong, out over Beach Street, and is turned back
   (`mended_turn`). It writes `docs/heroes.json`.
3. **The page** (module 25d) takes those houses out before anything is built (`takeHeroPlaces`, module
   00), so none of their doors, garages or rooms are left inside, and stands the hero's outline in the
   footprint index: solid, and clear of trees and lawns. Each finish wears Kerbside's own photographs
   (`NEAR_SURFACE`), so a hero's brick is the brick of the street. The model near is fetched and drawn
   within 170 m, the plain one beyond.
4. **Unreal**: they are part of the page's scene, so the export writes them into their tiles like any
   wall, and their finishes come across as skins. Unreal's city so far is the Marina's 12 tiles and
   Fort Mason's corner; the others come in with their tiles as that city grows.

## Touched up (23 December)

- **Glass** is the page's and Unreal's own glass, seen through. `panes.mjs` finds every pane, which way is out and how
  far it is to what is behind, and puts a recess there; homes get drapes and shades in most windows, warehouses and
  museums a blind in some. Real shapes, never a picture of a room. A pane that lies on a wall stays a dark sheet, as
  all are far off. Heroes have no rooms inside yet.
- **Finishes** that were lumped together are told apart: mission tile and slate roofs (two new scans, `ph-roof-clay` and
  `ph-roof-slate`), tar and gravel, cut stone, marble, rubble, cast stone, painted boards, each with its relief.
  Ghirardelli's flat roofs were brick; they are tar.
- **Hedges** have leaves of their own colour over a dark inside, in place of smooth green lumps.
- **Lawns** grow the city's own 3D grass, on the page (`heroLawnAt`) and in Unreal (they are `yard` to the exporter).

- **Fort Mason's sheds** (24 December, seen in Unreal): their windows are steel sash of many small panes, bars up and
  across cut to each arch (`barred`), and no blinds. Piers 2 and 3 stand on their own paved decks: the park the map
  draws over the whole wharf had lain a hand above them, a lawn on a pier (`over_m`, `deck`). And what is buried under
  a lawn no longer keeps the grass off it (`BURIED_M`, tools/unreal/grass_sods.mjs).

**Lombard Street** is its flower beds: laid over the hill as this page draws it, and nothing of them
on the carriageway. **Spreckels Mansion** has its own drive, which the map drew as a street through
its garden: that street is gone.

```
node tools/spawn-kit/landmark.mjs <the world's files> <rows.json> <out> [id ...]
python tools/spawn-kit/place_heroes.py <rows.json> <out> --write
```

Tests: `tests/hero_buildings.test.mjs`, `tests/test_hero_buildings.py` (on their footprints, out of the streets).

A landmark made over goes into a finished Unreal city with `tools/unreal/patch_tiles.py`: it cuts a small export to the
landmark's own surfaces and its lawn, and `setup_world.py` puts them in the old ones' place.

## On the hill (25 December)

The models have one floor each and San Francisco's streets are steep. Seen in Unreal: the Swedenborgian Church hung five
metres over Lyon Street, and the hill, measured with the real buildings on it, came up through Ghirardelli Square and hid
its lower half (5,700 of 9,200 m2).

- **`tools/spawn-kit/hero_ground.mjs --write`** (after `place_heroes.py`) finds where the ground is higher than the top of the
  model over it, and writes the grid points to let down there (`ground` in `docs/heroes.json`) and the floor each hero stood at
  before (`floor_y`). The page lets them down as it loads (`settleHeroGround`, module 00), so the ground, what lies on it, and
  Unreal all have it. Only points under the model move.
- **`tools/spawn-kit/hero_terraces.mjs`** (part of the same step, for a landmark marked `terraced`: Ghirardelli Square). The model
  leaves 1,500 m2 open between its floors, and there stood the old hill, draped with the city's mapped paths and garden walls.
  Each gap is paved: at the court's level beside it, and else in terraces 1.5 m apart as the hill was measured, a storey under a
  roof's eaves at the most, with a brick wall under each edge (`fill` in `docs/heroes.json`, drawn by `heroFill`). The city's own
  paths, steps and walls within its outline are not drawn.
  Ghirardelli's model was made for the whole hill: `LEVELS` in `place_heroes.py` gives its court's height (18.2 m), read from its
  ground-floor windows against the streets on all four sides. Before, it stood at Beach Street's height, ten metres in the ground.
  Two points of the grid beside a street stay as measured, so that a drop at a wall does not bend the pavement.
  The steps to sit on west of the Maritime Museum (`STEPPED`) get the same: a third of them lay under the lawn.
- **`heroFeet`** (module 25d): a wall that ends near the floor with nothing of the model below goes on down into the ground, in
  its own finish and colour.
