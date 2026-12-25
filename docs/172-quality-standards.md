# Quality: the standards, what was checked, what is left

25 December 2026. The pass over shopping, clothes, crime, police and dialogue together (docs/171, 173, 174, 176), in Unreal 5.8
with its rules in the sidecar (`server/live`, `docs/city`).

## 1. The standards

| | Standard | How it is checked |
|---|---|---|
| Vehicles | None stands in another. None goes through another for over half a second. | `scripts/vehicle_overlaps.mjs` |
| Traffic | It flows as well as before a change: mean speed, longest wait, waits of a minute. | the same run |
| A chase | Never made longer by force: whoever they reach is held. 3 to 8 real minutes (by how grave it was) is how long they look for you after they last saw you. | `scripts/chase_runs.mjs` |
| The police | None knows where you are unless one of them saw or heard you. Walking past one who has no report of you is nothing. | `tests/city_chase_cars.test.mjs`, `tests/city_police_senses.test.mjs` |
| Things | Real shapes, their real size; nothing through a wall, a hand or a hip; nothing floating. | pictures, near and far |
| Bodies | Motion capture only. A hand is placed on what it holds. | pictures from the side |
| Words | Plain and short. One style: white on a dark band. No two bands in one place. Prompts say the key first. | pictures |
| Being spoken to | Only by someone you went up to, or who has business with you. | `tests/city_talk_go_up.test.mjs` |
| Messages | Only from people who need something of you (`rules.json` `messages.who_writes`). | `tests/city_messages.test.mjs` |
| Frames | No slower on the same street than before the work. | the tour's own log: the same stops |

## 2. Two vehicles in one place

**The measure.** `node --max-old-space-size=700 scripts/vehicle_overlaps.mjs [minutes] [seeds] [quiet|chase|crash|drive]` runs the
Marina as the sidecar does and counts every two vehicles told to Unreal whose outlines are more than 0.3 m into each other: by kind, by what
each was doing, for how long. You walk (`quiet`), are chased (`chase`), crashes are made (`crash`), or you drive and are chased (`drive`).
`KERBSIDE_OUT=<file>` keeps each run, `told <file>` adds them up, `KERBSIDE_EACH=10` lists the longest. You stay inside the tiles that are
built, and a view's length inside the part of the district that is loaded: at its cut edge every car that leaves stands on one point.

Before and after, three seeds of two minutes each a way (25 December, before the last five causes below were put right):

| | Pairs over 0.5 s | Standing in each other | Mean speed, m/s | Longest wait, s | Waits of a minute |
|---|---|---|---|---|---|
| quiet | 298 → 11 | 23 → 3 | 2.56 → 3.14 | 115 → 92 | 136 → 21 |
| chase | 861 → 6 | 22 → 3 | 2.71 → 3.16 | 104 → 84 | 100 → 60 |
| crash | 947 → 10 | 43 → 8 | 2.84 → 3.13 | 110 → 109 | 94 → 68 |
| drive | 1710 → 19 | 26 → 12 | 3.25 → 3.11 | 115 → 115 | 16 → 8 |

**The causes, each put right where a vehicle is given its place or moves:**

| Cause | Where |
|---|---|
| Police, tow trucks and ambulances were moved along a line, looking at nothing | `way-through.mjs`: round what stands, behind what goes; they are in the street for everyone else |
| Cars far off run by the timetable and met at every junction | `solid.mjs` settles all those told of |
| A trip began in the lane whatever the car was doing at its kerb | it starts where it was last seen, at its speed |
| Outlines were rows of circles: a corner went 0.4 m in | true corners are tested as well |
| A bus kept its timetable through whoever was there | it looks along its own next three seconds |
| A wreck was forgotten when its trip was over | it stays till it is towed |
| Backing out of a car park's stall went by the clock | it is where it is drawn, and waits for who is behind it |
| Coming over after passing a queue, into the car half passed | on beside it till it is past |
| Places at the kerb were given across garages and in bus stops | `atGarage`, `atStop` (6% fewer places) |
| Two cars of one home in one place | one behind the other |
| One-way streets of one lane were driven through their parked cars | driven clear of them |
| Cars put down across each other as the city began blocked the street for good | untied in a second; none crashes in the first eight |
| A turning bus's middle was behind the car, so the car went through its near end | seen by the part of it nearest (`fleet.mjs blocking`) |

## 3. The police: what they hear, see and make of it

`docs/city/police-senses.mjs`, numbers in `rules.json` `law.senses`; `police.mjs` asks it of every officer there is: those in the chase, on
their beat, and in a patrol car on its round.

| | The rule |
|---|---|
| Hearing | Every noise has a reach: creeping 1.5 m, the game's walk (4.02 m/s) 5, its sprint (5.36) 28, something dropped 18, glass 60, a shot 250. A third of that through a building, 0.6 of it in a car. He knows only about where. |
| Sight | Sharp to 35 degrees either side, weak to 95, nothing behind. 60 m by day, 34 under a street lamp, 14 in the dark. Buildings, vans and buses hide you; a crowd, standing still or crouching helps; running does not. Whoever is driving sees 0.6 as well: an eye on the road. |
| Knowing you | Clothes and build against the report. In other clothes it takes him three times as long. |
| Suspicion | 0 to 1. From 0.25 he looks (over the shoulder it came from), from 0.55 he goes over and looks about, at 1 he calls it in and is after you. No sound alone makes 1, nor anything at all while nobody has reported you. |
| Losing you | To where he last had you, on the way you were going, a look to both sides and behind, the two nearest places to hide, then corner by corner. Not behind every wall. A car slows to 7 m/s to look along a street. |
| Tiring | Officers tire by the numbers you do (`vitals.stamina`): 0.35 a second at a run, off what their shift has left them (43 to 214 s of running). Run out, a slow walk. It does not come back within a chase. |
| Together | What one sees is on the radio 2.5 s later, and no more than he saw. One goes to the last place, one heads you off, two to the ways out, the rest where nobody has looked for a minute. |

`node scripts/officer_senses.mjs` prints one officer's suspicion as you walk past, run past, drop something, run off, and hide.

## 4. You tire

New to Unreal, and the web game's own rule and numbers (`server/live/tiring.mjs`; `rules.json` `vitals.stamina`). A sprint costs 0.35 a second. Under
15 of 100 there is no sprint and you go at 0.6 of a walk, till you have eaten, drunk or rested. The yellow bar over your health shows it coming, and turns red. You
lie down at home, from the phone's To do; walking on gets you up. Only what you walk and run yourself is counted or slowed: not driving, being held, carried or set down.
Swimming is not slowed. It is one commit (c3057fa53), so that it can be taken out.

## 5. What is not so yet

**A bus stuck at Fillmore and Chestnut.** The 22 turning left stands nose to nose with a car waiting at its red light, for good, and the street fills behind it.
Before, cars drove through the bus there, so it was not seen. The junction is two nodes 8 m apart on the map (-1451,-334 and -1453,-342): the car waits rightly at
the line of the far one, and so stands on the near one, 44 cm into the bus's way; a van parked opposite leaves the bus no room to go wider. Tried and taken out again: a line set further
back (it asked about each node by itself, and found no turn at either of these two), and a bus creeping by with 4 cm to spare (there is not that much). What it needs: such pairs of nodes taken as one
junction with one line, or the car at the front backing up two or three metres for a bus that has stood in front of it. `node scripts/vehicle_overlaps.mjs` shows it with seed 0, quiet.

The Unreal game has no crouch, so nobody is ever crouched there. The helicopter is words on the screen: it sees nothing.
