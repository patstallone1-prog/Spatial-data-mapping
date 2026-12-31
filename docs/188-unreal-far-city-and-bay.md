# The city past the edge, and the bay, in Unreal

## Past the built tiles

Unreal's city is 38 tiles of 250 m. Beyond them it used to end in haze. The page draws the same city on: its simple streets
and houses, the coarse landscape, the bridges. Those are taken over as they are, not made anew.

1. `tools/unreal/far_city_page.js`, run in the page by `kb_page.mjs --js`, asks the page's tile tree for every tile and sends its meshes to `far_city.mjs receive`.
2. `far_city.mjs pack` cuts out the built tiles exactly, sorts what is left into pieces of 500, 2,000 and 8,000 m, and adds a sheet of sea out to 60 km. The landscape's rough shore gives way to the built city's own water.
3. `far_city_setup.py` lays the pieces in a finished map: Nanite, no collision, always loaded, no light shapes. `KERBSIDE_FAR_CITY=0` takes them up again; `KERBSIDE_FAR_ONLY=<name>` lays one kind anew.

The walker is still stopped by the unseen wall at the edge of the built tiles.

## The bay

Three faults hid the water:

- **The ocean's outline.** In Unreal an ocean's spline is an island: water is drawn everywhere but inside it, over 512 m unless told otherwise. It had been given the bay's own outline. Now one ocean covers the whole bay (`water_setup.BAY`), and its island is ten metres of dry land inside the city.
- **The painted ground.** The page paints its ground blue where the map has water, two centimetres under the sea. In Unreal one stood on it. `seabed.mjs` lets it down three metres in every new export, in the colour of wet sand; `seabed_setup.py` does the same to the tiles of a finished map.
- **The zone.** A `WaterZone` draws only the bodies tied to it. Laid again in a finished map, the ocean found the zone just taken up, which the map's own list still held, and the new zone stood empty. `lay_bay` now names the zone (`UKerbsideWaterWaves::DrawIn`) and stops if the ocean is not in it. To check in the game: `getall WaterBodyOceanComponent OwningWaterZone` must name the zone that `getall WaterZone ZoneExtent` lists.

The ocean's shape is laid about its zone's place *as saved the last time*, so `SpreadBay` lays it twice, after `DrawIn`, and compares what came out with the bay. The chop's largest wave is 9 cm: at 22 cm it broke over Fort Mason's pier.

`bay_setup.py` lays the ocean anew in a finished map. The far stand-ins (HLOD) of the shore tiles are built again after `seabed_setup.py`.

## Room for new squares

A square added to the finished city stood in the far city's land, roads and houses, and behind the wall at the end of the map.
`far_open.mjs` cuts the squares out of the pieces that stand, without asking the page again, and writes only those that change;
`open_squares.py` lays them (by their whole names: `far_plain_500_0_1` is also the start of `_0_12`) and moves the wall, the
paint's textures and the wet film (`widen_city.py`), in one start of the editor, right before the import. For the three squares
by Moscone (-5:-3, -5:-2, -4:-3): nine pieces of 267 change, one goes.
