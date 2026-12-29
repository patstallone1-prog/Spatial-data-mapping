# 191 · Vehicles: the red and white Jeep, the van's back doors, the bicycles, the pickup's wheels

28 Dec 2026. What the owner saw in ten minutes of the Unreal game:

> a white car kept flickering between white and red
>
> the van back was hovering slightly behind the body
>
> bikes were in the ground and missing a wheel

## The Jeep (Unreal)

It was drawn twice in one place. An import of 22 December came with the whole body as one mesh, called by
the file's name (`jeep-full`); since then the file has a body, lamps and wheels, and the body is
`paint-atlas`. `parts_named` in `live_city_setup.py` leaves out what a file no longer has, but let through
anything with the file's own name, so both bodies were in the settings and came through each other. The
file's name now counts only for a file with one mesh, which is what the importer calls by it.

A body with no colours of its own beside lamps that have some is also given white ones (`colourAll`,
`bike_parts.mjs`): Unreal keeps one list of colours a mesh and its glTF material multiplies by it, and the
lamps' red ran over the whole of today's body. That was the red one; without the old body over it every
Jeep would have been red.

## The van (page and Unreal)

The Movano was sold with its back doors open, and `blender_city_cars.py` turned them shut about a line
that is not their hinge: they stood 30 cm behind the van, a gap all round. `shutBackDoors`
(`scripts/car_lod.mjs`, asked for by `"back_doors": "shut"`) brings each forward till its outer edge is
flush with the shell, and across till the two meet, with its handle, badge and trim. All three levels are
built again. The van is 6.18 m long now, its body's own length; the city still keeps 6.36 m for it.

## The bicycles (Unreal)

Each of the six parts lies about its own pivot in the file and the page puts it in place as it draws.
Unreal drew them as they lay, both wheels at the middle of the bicycle, half in the ground.
`bikeTogether` puts them together when the file is unpacked. The wheels roll, and the crank with its
pedals goes round once to 2.4 turns of the wheels. The front wheel does not steer: its fork is one with
the frame.

## Wheels that turned in pieces (page and Unreal)

Found while checking the rest. `wheelRig` read the size of each wheel by itself. Three of the pickup's
read their rims, 26 cm of a 41 cm tyre, so a few shards turned about a point low in the wheel while the
tyre stood still; the box truck's read 35 cm of 43. A car's tyres are one size, so it is now read from all
its wheels at once (`tyreRadii`), and a wheel whose foot reads much narrower than its twin's takes the
twin's width and place. Where no size
stands out (the sports car, whose body is as dense as its tyres) each wheel is read as before.

Left: the box truck's front left tyre shares corners with the wing over it in the model, so its rim turns
and its tyre does not. It is plain black, and does not show.

## The GLK's tail lamps (Unreal)

Its lamps have clear covers at the back, so it was given the page's red lamps (`car_lamps.mjs`), and its own
covers came through them in white shards. They take the red now.

## Importing only some models

`KERBSIDE_ONLY_MODELS=jeep,bike,promaster` with `live_city_setup.py` imports those alone; the others keep
the meshes they have, and all the settings are written. `KERBSIDE_REPO` names the tree the game runs its
server from, where that is not the one imported from.

Tests: `tests/unreal_vehicle_parts.test.mjs`, `tests/test_unreal_live_city.py`,
`tests/city_car_models.test.mjs`.
