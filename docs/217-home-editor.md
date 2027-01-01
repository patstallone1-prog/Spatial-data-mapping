# The first minutes, and your own home changed

## The first minutes

A new player gets this once. A save that already has play in it never does. Where it has got to is in the save (`home.json`), so it goes
on after a quit. "Skip this" ends it at any point, and nothing waits for it: walk off and the city goes on.

The home is a modest one, for a new player only; whoever has a home keeps it. `FIRST_HOMES` in `server/live/economy.mjs` names two, of about
100 and 130 square metres a floor. They were chosen from the 133 homes of that size whose door is drawn in the game's map: no more than one
step up, every room of an ordinary size and furnished, the seat close to the door, and the walk before it free for 26 metres. Their plans
come with the game (`server/live/homes`).

1. You stand up to 20 metres up the street and look along the way to the door. A dashed line lies on the ground from where you stand to your front door, along the walk and up the steps. "Go into your house. Hold W
   to walk."
2. Half way, tied planks lie across it: Space jumps them. Once you are in, they are taken away while nobody looks. Passers-by go round them, on the street's side.
3. At the door: Enter. Inside, the line goes to the seat nearest the entrance.
4. Seated, you are told three things: the rent after the first two months, that what is left here is safe even if you are killed, and that
   stolen goods brought here once the police have lost you become yours.
5. Then you are asked whether you want to change your home.

What is said is true in the rules: two months without rent (`docs/city/rules.json`, `housing.lease.first_free_months`), and stolen goods
are put away at home only with no chase on (`server/live/play-robbery.mjs`).

`server/live/tutorial.mjs` decides, `KerbsideTutorial.cpp` lays the line on the ground it finds under each point, and puts the planks.

## Your home from above

Opened from the last question, or from the phone: Home & things, Change the furniture.

You look down at it from 51 degrees over the floor, along the house's walls, from whichever side hides least of the room (`side` in
`server/live/home-editor.mjs`); **Turn view** goes a quarter round. It is a doll's house: the walls behind the room in hand stand whole,
with what hangs on them, and every other wall ends at 20 cm. A wall that would hide part of the room itself (the side of a stairwell it
goes round) ends low too. What hangs on a low wall is seen after turning the view. In a room, the rooms round it are plain gray and out of
reach; the arrows go to the room beside it and to the floors. On a floor as a whole all walls are low.

The camera looks straight down through a shifted lens, so that the cut at 2.7 m stays level and the pointer hits what it is on. What is
drawn of the walls, and what is gray, the rooms' own masters decide from the sides of the floor's rooms (`HOME_HLSL` in
`surfaces_setup.py`). The outer walls' inner faces are the house's shell (`house_shell`). A cut wall is hollow, so a solid block stands in
each low one and behind each whole one (`Build`), from the plan's walls (`wallsOf`).

The light is the editor's own, the same at every hour: three lamps without shadows and an even light from all round, which alone is
darker where things meet; the eye is held still. The city's sun and lamps shine on no channel meanwhile and the sky's light is out
(`Light`); all are put back on leaving. The street, the house's front and the neighbours' rooms are not drawn.

It is done with a camera that looks straight down through a lens moved to the side, as for photographs of buildings. So the plane the house
is cut open at stays level, and what is under the pointer can be worked out exactly at any height (`ToWorld`, `Meets`). Which wall goes and
what is gray the rooms' own masters decide, from the sides of the floor's rooms (`HOME_HLSL` in `surfaces_setup.py`). The street, the
house's front and the neighbours' rooms are not drawn while it is open.

Only furniture and decoration can be changed; `changeable` in `home-editor.mjs` is the one list. Small things, a mug or a remote, cannot be
picked and are not offered. They go with the piece they stand on, and are gone with it, or when what takes its place has no top. Small
things on the floor step aside for furniture.

The arrows are bright only where there is a floor that way. A room picked fills the view. Under it are ten things for that kind of room, every kind
of furniture, and a search: type and the ten are the best matches. A thing in the room can be dragged, turned by its handle, replaced,
removed, and a rug made larger or smaller. The room's own kinds come first. Where a thing is the only one of its kind, Replace also offers
what could stand there instead. In your own home real pictures hang where the kit's empty frames are in the rest of the city. Furniture is free: no rule puts a price on it.

`server/live/home-editor.mjs` holds the home and says what may stand where, with the interior engine's own checks: not in a door's or a
stair's way, not in another thing, not through a wall. What was changed is in `home.json` as differences from the home as it was built.

The pictures on the cards and the names are made once, here, and need no Unreal: `tools/unreal/home_cards.mjs` draws each model from above
and to one side, and names it by the colour most of it has, how many it seats and its size. Twins, broken models and what turned out to be
something else are kept out of the choice (`hidden`).

### How one home is made of pieces

In the map every block's rooms are joined into a few models, so a single sofa cannot be moved. In your own home, and no other, what
stands in the rooms is left out of that model (its material draws nothing inside a list of boxes) and stands there as pieces of its own.
Walls, floors, stairs and doors stay the map's. Until every model is in, and where they were never brought in, the map's furniture stays.

### Bringing the models in

    node tools/unreal/home_pieces.mjs <library.json> <kit.mjs> <folder> --plan <the three in server/live/homes, with commas>
    node tools/unreal/home_cards.mjs <folder>
    KERBSIDE_HOME_PIECES=<folder> UnrealEditor-Cmd <project> -run=pythonscript -script=tools/unreal/home_pieces_setup.py

The first writes the models (502, 128 MB) and `tools/unreal/home-pieces.json`, the list with each maker and licence. The second makes the cards, the third
brings them into `/Game/KerbsideRuntime/Home`, and makes the masters that leave boxes out (`M_KerbsideHome3`, `M_KerbsideHomeBoards3`, `M_KerbsideHomeCut3`; those without the 2 are from 1.3.0) and `M_KerbsideHomeGray`. A run cut short goes on where it stopped.

### To look at it

    Kerbside.Tutorial go | sit | told | offer | done
    Kerbside.HomeEditor | room <n> | floor <n> | pick <n> | replace | edit | offer <words> | add <n> | undo | light <lux> | back | close
