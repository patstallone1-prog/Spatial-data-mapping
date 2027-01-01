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
`Kerbside.Kitchen first|open|cooking|burning|built|served|end [kind]`, and `off`. The helper needs `KERBSIDE_SENSES_SHOW=1`.

## Tests
`tests/city_kitchen_line.test.mjs`, `tests/live_kitchen.test.mjs` (whole shifts in the real city), `tests/live_kitchen_stage.test.mjs`, `tests/test_unreal_kitchen.py`.
