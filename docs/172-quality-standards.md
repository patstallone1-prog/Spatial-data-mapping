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

Two minutes hid the jams that build up later. Twenty minutes, `quiet`, old code (ca85eaa96) and new (a1c2359fc), one run each a seed:

| | Old, seed 0 | New, seed 0 | Old, seed 1 | New, seed 1 | Old, both | New, both |
|---|---|---|---|---|---|---|
| Mean speed, m/s | 2.16 | 2.03 | 1.52 | 2.65 | 1.84 | 2.34 |
| Longest wait, s | 539 | 646 | 872 | 362 | 706 (mean) | 504 (mean) |
| Waits of a minute | 713 | 501 | 544 | 298 | 1257 | 799 |
| Pairs over 0.5 s | 1272 | 83 | 1922 | 276 | 3194 | 359 |
| Standing in each other | 57 | 106 | 60 | 186 | 117 | **292** |

So traffic flows better over the two together, but on seed 0 alone it is slower. Two seeds are few, and what else the Mac is doing can move a run a little (the day's scan
is cut by real time). **More pairs stand in each other than before**: 138 of them are timetable cars far off, 125 a bus with a timetable car, most of them short.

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
| A car backing out and the one behind it each waited for the other | after two seconds it goes off from where it is, or back into its stall to look again (`fleet.mjs`) |
| A timetable car with no room behind it was set back again and again, for ever | left where it is (`solid.mjs`); a step of the sidecar went from 345 to 64 ms |
| A car still in its stall was put in the lane by the last pass | that pass leaves it alone (`solid-street.mjs`) |
| A junction's box was entered with no room beyond it | room for its whole length, after those in the box and those rolling up (`tests/city_box_knots.test.mjs`) |
| Two blocked each other for good | after 20 s the one with more room behind backs out; out of your sight for 60 s, one ends its trip. No test of its own: seen in the runs only |
| Two given one stall: the second was set forward into the lane | not moved along its heading (`tests/city_street_stalls.test.mjs`) |
| Cars given one place in a car park stood in each other, each backing out | they get out one by one (`tests/city_pull_out.test.mjs`) |

**A bus and a car nose to nose** (`server/live/knots.mjs`). The 22 turning left at Fillmore and Chestnut met a car waiting at its red light, and both stood for good. The
junction is two nodes 8 m apart on the map (-1451,-334 and -1453,-342): the car waits rightly at the line of the far one, and so stands on the near one, 44 cm into the bus's way, with a van
parked opposite. Cars used to drive through the bus there, so it was not seen. For a knot only: after 15 seconds the car backs up as much as 6 m, those behind it first, and
waits till the bus is through. No room by 40 seconds, and the bus is let through that one car, until the two are apart. In the two 20-minute runs below: three such knots; the car
backed up in two, and the bus was let through in all three, so backing up alone is not enough yet.
Better one day: such pairs of nodes as one junction with one line. Tried and taken out: a line set further back (it asked about each node by itself and found no turn there).

## 3. The police: what they hear, see and make of it

`docs/city/police-senses.mjs`, numbers in `rules.json` `law.senses`; `police.mjs` asks it of every officer there is: those in the chase, on
their beat, and in a patrol car on its round.

| | The rule |
|---|---|
| Hearing | Every noise has a reach: creeping 1.5 m, the game's walk (4.02 m/s) 5, its sprint (5.36) 28, something dropped 18, glass 60, a shot 250. A third of that through a building, 0.6 of it in a car. He knows only about where. |
| Sight | Sharp to 35 degrees either side, weak to 95, nothing behind. 60 m by day, 34 under a street lamp, 14 in the dark. Buildings, vans and buses hide you; a crowd, standing still or crouching helps; running does not. Whoever is driving sees 0.6 as well: an eye on the road. |
| Knowing you | Clothes and build against the report. In other clothes it takes him three times as long. |
| Suspicion | 0 to 1. From 0.25 he looks (over the shoulder it came from), from 0.55 he goes over and looks about, at 1 he calls it in and is after you. No sound alone makes 1, nor anything at all while nobody has reported you. |
| Noticed | Whoever has you in view turns head and body to you, walks up facing you and stands before you; only what is behind him gets a look over the shoulder first. Somebody further down the street from what he heard is nobody to walk up to. |
| Losing you | To where he last had you, on the way you were going, a look the way you went, to both sides and behind, at head height, the two nearest places to hide, then corner by corner. Not behind every wall. A car slows to 7 m/s to look along a street. |
| Tiring | Officers tire by the numbers you do (`vitals.stamina`): 0.35 a second at a run, off what their shift has left them (43 to 214 s of running). Run out, a slow walk. It does not come back within a chase. |
| Together | What one sees is on the radio 2.5 s later, and no more than he saw. One goes to the last place, one heads you off, two to the ways out, the rest where nobody has looked for a minute. |

Twenty-five chases of each kind (`scripts/chase_runs.mjs`, seeds 0 to 24, 25 December, the evening, with tiring), ten minutes at most:

| You | Got away | Held | Still going |
|---|---|---|---|
| run on foot | 3 | 22 | 0 |
| run, then hide | 12 | 13 | 0 |
| drive | 15 | 9 | 1 |

Over 90 seeds, driving: away 48, held 36, still going 6 (it was 18, 2 and 5 of 25). A third of all drivers are never seen at all: they go off quietly before anybody is there.
No chance is thrown for it. What makes the difference (`police.mjs`): with one of them on your tail **one** other goes past you and slows in front, and the rest wait in a line;
shut in front and behind at under 2 m/s for 1.2 s, or stopped by one of them for 2.5 s, is a stop; a plate one of them read (26 m, 1.4 s) is known to every car, for that car only;
and a second car is sent to where you are heading. Tried and left out, as they did not help: the way you drove off told by the caller, slower guesses of who is where first, ways out by
who can be there before you.
**Held is 4 in 10. The owner, 25 December: that is fine, and made harder or easier in small steps later.** Those runs are on the street map with nobody else on it. In the real city (`server/live`, traffic and all) the car that goes past you
has **not been seen to happen**: in six drives of up to four minutes no car ever stood in front with another behind. Three of the six ended in a stop, three in none.
In those three the driver looked out for police cars only, and ran into other cars.
Driving is still easier here than in play: the one who drives in the run meets no traffic.

### How hard a chase is: the numbers to turn

All in `docs/city/rules.json`. Each was turned once, alone, on the street map (`scripts/chase_runs.mjs`; driving 90 seeds, on foot and hiding 25). As it is: driving away 48, held 36,
going 6; on foot held 22, away 3; hiding away 12, held 13. Chance alone moves the 90 by about 5 either way and the 25 by about 3, so only the first two are sure.

| Number | Now | What turning it does |
|---|---|---|
| `law.chase.by_severity.5.cars` | 4 | More cars, harder to drive away: 2 cars held 19, 6 held 41. The first one to turn for driving. (3 to 6 are the other grades of crime.) |
| `law.chase.run_ms` | 4.7 | Officers' running pace, on foot only: at 4.2 they held 13 of 25, not 22. The first one to turn for running. |
| `law.chase.by_severity.5.most_s` | 360 | How long they keep at it before you are away: at 240, away 55 and held 33. Probably easier; it is also what makes a chase long. |
| `law.senses.sight.reach_m.day` | 60 | How far they see by day (`lamp`, `dark` beside it): at 40, hiding got away 15, held 9. Probably easier. |
| `law.senses.suspicion.sure_s` | 0.9 | How long in view till he is certain: at 1.8, on foot held 19. Within chance; it is felt more in being noticed than in the count. |
| `law.chase.boxed_s` | 1.2 | How long shut in, before and behind, till it is a stop: at 3, held 34. Within chance. (`shut_m`, `shut_ms`: how near they must be and how slow you.) |
| `law.chase.past.brake_ms` | 5 | How much slower than you the car in front goes: at 2, held 30, still going 11. Probably easier. Street map only: not seen in the real city. |

Turned and no use for it: `law.senses.radio.fresh_s` 4 to 8 (held 31), `law.senses.area.siren_ms` 18 to 26 (held 31), `law.senses.hunt.hides` 2 to 4 (the same 13).

No id and nothing an officer thinks is ever on the screen (`tests/live_robbery.test.mjs`): what he thinks is seen from what he does.

`node scripts/officer_senses.mjs` prints one officer's suspicion as you walk past, run past, drop something, run off, and hide.

## 4. You tire

New to Unreal, and the web game's own rule and numbers (`server/live/tiring.mjs`; `rules.json` `vitals.stamina`). A sprint costs 0.35 a second. Under
15 of 100 there is no sprint and you go at 0.6 of a walk, till you have eaten, drunk or rested. The yellow bar over your health shows it coming, and turns red. You
lie down at home, from the phone's To do; walking on gets you up. Only what you walk and run yourself is counted or slowed: not driving, being held, carried or set down.
Swimming is not slowed. It is one commit (c3057fa53), so that it can be taken out.

## 5. Looked at in Unreal, and not

One turn on 25 December, by day, about 17 frames a second (`quality-1225/u3` on the drive). Seen there: an officer running after you, the clock "looking for you" with
the cars and the time left, "The police see you" in red without a clock, the yellow bar falling as you run, "R: Put your hands up".

A second turn that evening, by day (`quality-1225/u4`, 190 pictures), was for six things. **One was seen, the arrest**: the officer kneels over you as you lie in the road, then ARRESTED
over a blue screen, then the summons on the phone. It had two faults: you ran on the spot for some three seconds after you were held, and at ARRESTED you stood up through the officer.
And an officer who had noticed you showed you his back: the look over the shoulder, a captured move that turns the body, went on under his walk.

**All three put right and seen the same evening, by day** (`quality-1225/u5`):
- p132 to p143: the officer turns to you, head and body, comes up facing you with his head level, and stands before you.
- p167 to p172: from the first picture with "has you on the ground" you no longer run; you go down by the captured fall and lie there, the officer on a knee beside you.
- p173 to p179: under ARRESTED the picture goes quite dark, and comes up again under the next card with you on your feet and no officer there. Nobody is seen getting up.

**Not seen:** a group spreading out, one heading you off, one looking round for you after losing you, and the car that goes past you: those only in the rules' own tests and runs.

## 6. What is not so yet

Traffic: at the junction near -1810,-285 (seed 0) two cars stand nose to nose from minute 9 to the end. The one in the box backs out, but it is still waited for, and comes back.
Lines for it are written and not in the game: their test passed without them as well. Two parked cars at -1751,-431 stand 1.1 m in each other in both seeds.

The Unreal game has no crouch, so nobody is ever crouched there. The helicopter is words on the screen: it sees nothing.
Not looked at in this pass: the new things by night, and near and far in one place; the frames a second on the same street before the work.
