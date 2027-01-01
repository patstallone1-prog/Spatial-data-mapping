# The first minutes, and your own home changed

## The first minutes

A new player gets this once. A save that already has play in it never does. Where it has got to is in the save (`home.json`), so it goes
on after a quit. "Skip this" ends it at any point, and nothing waits for it: walk off and the city goes on.

1. A dashed line lies on the ground from where you stand to your front door, along the walk and up the steps. "Go into your house. Hold W
   to walk."
2. Half way, tied planks lie across it: Space jumps them. Once you are in, they are taken away while nobody looks.
3. At the door: Enter. Inside, the line goes to the seat nearest the entrance.
4. Seated, you are told three things: the rent after the first two months, that what is left here is safe even if you are killed, and that
   stolen goods brought here once the police have lost you become yours.
5. Then you are asked whether you want to change your home.

What is said is true in the rules: two months without rent (`docs/city/rules.json`, `housing.lease.first_free_months`), and stolen goods
are put away at home only with no chase on (`server/live/play-robbery.mjs`).

`server/live/tutorial.mjs` decides, `KerbsideTutorial.cpp` lays the line on the ground it finds under each point, and puts the planks.

## Your home from above

Opened from the last question, or from the phone: Home & things, Change the furniture.

The camera looks straight down and sees nothing above 2.7 m over the floor, so the ceiling and the floors over it are cut away. The arrows
are bright only where there is a floor that way. A room picked fills the view. Under it are ten things for that kind of room, every kind
of furniture, and a search: type and the ten are the best matches. A thing in the room can be dragged, turned by its handle, replaced,
removed, and a rug made larger or smaller. Furniture is free: no rule puts a price on it.

`server/live/home-editor.mjs` holds the home and says what may stand where, with the interior engine's own checks: not in a door's or a
stair's way, not in another thing, not through a wall. What was changed is in `home.json` as differences from the home as it was built.

### How one home is made of pieces

In the map every block's rooms are joined into a few models, so a single sofa cannot be moved. In your own home, and no other, what
stands in the rooms is left out of that model (its material draws nothing inside a list of boxes) and stands there as pieces of its own.
Walls, floors, stairs and doors stay the map's. Until every model is in, and where they were never brought in, the map's furniture stays.

### Bringing the models in

    node tools/unreal/home_pieces.mjs <library.json> <kit.mjs> <folder> --plan server/live/homes/263347488.json.gz
    KERBSIDE_HOME_PIECES=<folder> UnrealEditor-Cmd <project> -run=pythonscript -script=tools/unreal/home_pieces_setup.py

The first writes the models (494, 125 MB) and `tools/unreal/home-pieces.json`, the list with each maker and licence. The second brings
them into `/Game/KerbsideRuntime/Home`, and makes the three masters that leave boxes out. A run cut short goes on where it stopped.

### To look at it

    Kerbside.Tutorial go | sit | told | offer | done
    Kerbside.HomeEditor | room <n> | floor <n> | pick <n> | replace | edit | offer <words> | add <n> | undo | light <lux> | back | close
