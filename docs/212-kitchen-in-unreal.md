# The restaurant game in Unreal (1 January 2027)

The owner: at the door of a place you work in, "employee ... puts you into the restaurant minigame". The game was the web page's only
([47](47-kitchen-game.md)); in Unreal "Employee" began an ordinary shift with a broom.

## Who does what
- **Rules**: `docs/city/kitchen.mjs`, unchanged but for one thing (below). Every press is one of its commands.
- **A press at a time**: `docs/city/kitchen-line.mjs` (pure, shared). A dish becomes a few numbered steps: what is cut, mixed or cooked the
  same way goes together, salt goes with what it is put on, and a dish built in order keeps its order. Each press of a step does its
  next thing: take it and start, chop (five times), take it off, put it on the plate. What a customer who left had ordered lies by, and is used for
  the next who wants the same. The web page's `kitchen-panel.mjs` uses its `nextProc` and `plateParts`.
- **The shift**: `server/live/play-kitchen.mjs`. `LiveWork.clockIn` sends every way of starting here (the door, the counter, the phone) when the place has a
  kitchen. It ends by Esc and one question, or by itself when you are arrested, hurt, chased, sent home or let go.
- **The kitchen**: `server/live/kitchen-stage.mjs` says which model stands where, for each kind of place, and what each ingredient looks
  like raw, cut, cooked and burnt. `KerbsideKitchen.cpp` stands it up 70 m under where you are, with a fixed camera, and puts you back to the
  centimetre after. The city is told all the while that you are in the room.
- **Models**: KayKit Restaurant Bits (CC0, in the repo since the interiors) through `tools/unreal/kitchen_setup.py`, and the shops' own food.
  A model in parts (the oven and its door, the fridge and its two) is made one mesh before it is imported: the importer makes an asset of
  every mesh, and those two were missing, with a hole in the row where they belonged.

## The room
- **Closed all round.** Floor, four walls and ceiling are one panel, the shops' stone floor (`unreal/assets/kitchen/wall.glb`, made by
  `tools/unreal/kitchen_panel.mjs`). Open, the sky shone in: it was all the light there was, and blue.
- **Light** (`kitchen-stage.mjs` `LIGHT`): two warm lamps, one beam on the plates, one on the board. The camera has an exposure of its own
  (EV 6), by day and by night. Set for the street (EV 9 and more by day) it showed a twentieth of these lamps.
- **No fog** while you are in here (`KerbsideKitchen.cpp` `Fog`). The room stands far under the street, where the city's fog is thick, and that fog
  is lit by the sky: white cupboards and all shade were blue in a closed room. Seen with the fog alone put out: the blue was gone.
- **On the plate**: what is piled lies in the order it was put there, each on the thickness of what is under it. The top half of a bun waits behind
  the plate and goes on last. A side lies beside the burger. What comes in a bottle or a pack stands next to the plate.

## You at work
`server/live/kitchen-cook.mjs` (pure) says where you stand, which way you face and which captured move your hands do; `KerbsideKitchen.cpp`
`Work` walks you there. Two kinds: where you are as long as nothing is pressed (chopping at the board, stirring at the pan, or ready at the counter), and the
errand of what was just pressed (to the stove with it, off it, on to the plate, over the counter). The food moves when the hand comes down.
- **Moves** (`tools/moves/INDEX.md`, "At a kitchen's worktop"): `CookChop`, `CookStir`, `CookStirLeft`, `CookReady`, `CookPut`, `CookServe`, asked
  of Kimodo by `tools/moves/kitchen_takes.py`. Asked for as chopping, the hand hardly moved; asked for a hatchet on a table, it has the strokes.
- **The fit**: each move's wrists are measured as it is built (`moves.json` `hands`). You are stood so that the hand is over the thing; what a worktop of
  another height lacks is carried over (`FKerbsideLimbs::Shift`), and the other hand holds the pan's handle. At a stove you stand on its outer side.

## Heard
Chopping, dishes and espresso as before (espresso and the bin's rustle were never heard: `HAPPENINGS` had neither name). New: `fry`, two CC0 recordings, goes round for as
long as something sizzles, a little louder with each.

## Your own restaurant
Its door and its counter offer "Work in your kitchen". No shift and no wage: the takings are your business's, the tips yours. With an empty pantry nobody can
order, and that is said. While you are on a shift elsewhere you are asked to end that first.

## Changed in the rules
- A plate whose meat, fish, bread, rice or noodles are missing scores 50 at most, burnt 55; anything else missing 80, burnt 75. A burger without its patty had scored 96.
- A shift in a place's game that was left open when the game was quit is paid up to two minutes after your hands stopped. It had been
  paid for the whole time away (seven hours away: about 2,470 in wages). Begun again, the shift is closed and no customer is held against you.
- `start_work` with `role` and `game: true` is the kitchen's work whatever you were taken on as there: a server from a 1.2.0 save cooks, with the same title and pay.
- Restaurants take you on as a cook (the first rung is "Dishwasher and prep cook") and no longer as a server; a deli too. Only a cook, baker, barista or server works the kitchen: a shop assistant in the same building does not.

## Without a kitchen
A bar has none in the rules, so a bartender's shift stays an ordinary one. Giving bars one would also change which rooms are behind their
doors (`hasKitchen` decides that), and those are already in the map.

## Keys
1 to 9 a step, Space or Enter serve, Tab the next order, B bin what is burnt, Esc end your shift. All of it by mouse as well.

## For the picture run
`Kerbside.Kitchen first|open|chopping|cooking|burning|built|served|end [kind]`, and `off`. The helper needs `KERBSIDE_SENSES_SHOW=1`.

## Tests
`tests/city_kitchen_line.test.mjs`, `tests/live_kitchen.test.mjs` (whole shifts in the real city), `tests/live_kitchen_stage.test.mjs`, `tests/live_kitchen_cook.test.mjs`, `tests/test_unreal_kitchen.py`.
