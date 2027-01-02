# The Hush Hush Racing Club

The owner's words (2 January 2027): a few minutes after you buy a car somebody walks up to you in the street, has just started a racing club, and asks whether you want to join. Say yes and both cars stand side by side at the start. Three, two, one, and a blue strip in the street shows the way. After that you text the club whenever you like, and it puts the next meeting place on your map.

## How it goes

| | |
|---|---|
| **He comes up to you** | Three real minutes after you have a car of your own, at the soonest. You are walking in the street, and there is no fight, chase, crime, job, court, talk, tutorial or open panel. He is one of the men who are in the street anyway, and he is the same one from then on. Say no, or walk off, and he asks again no sooner than a quarter of an hour later, three times at most each time you play. |
| **Yes** | He says where. The screen goes dark with the street's name on it, and both cars stand at Marina Boulevard by the Green. He asks whether you want to race. |
| **The first race** | Free. ₡20 if you win. |
| **After that** | Text *Hush Hush Racing Club* on your phone. It answers with a place, which is set as your destination. There: race, or ask for somewhere else. ₡5 from your Kerbcard a race, ₡20 for a win. |
| **Courses the map does not reach by road** | The built parts of the city are not joined by streets yet. For a course in another part you meet on the nearest corner and drive over together (a cut), and are brought back after. |
| **On the screen** | Place, time, laps, everybody's distance, how much is left, your speed. "Off the course" and "Wrong way" when you are. A panel offers the way back or giving up when you have left the course or stand still; Esc puts it away. At the end: place, time, top speed, average, money, and whether it was your best. |
| **The police** | Nobody stops you for how fast you drive in a race, and no camera looks. A car you hit in a race dents yours and theirs, and brings nobody after you. Somebody you run over does, as always. |
| **Damage** | What your car gets in a race stays on it, and bends its steering and its speed as ever. |

## The courses

`tools/race/courses.mjs` lays them from corners named in its `PLAN` along streets the city's own cars may use, the way they may use them, and writes `docs/city/race-courses.json` and `docs/city/race-places.mjs`. `tools/race/map.mjs <folder>` and `tools/race/draw.py <folder>` draw each on the map; look at the picture after changing one. The line is an elastic band, and it gave in round the ends of islands: where a car's side would touch for several places in a row and there is room on the other side, it is moved over (`CLEAR`), and a test looks for such places.

| | Length | Past |
|---|---|---|
| Marina Green Loop | 1.4 mi | Marina Green, the bridge, Fort Mason, Moscone Rec Center. The first race |
| Palace Run | 1.4 mi | Palace of Fine Arts, Fort Mason |
| Golden Gate Sprint | 1.4 mi | the bridge ahead of you, Marina Green, Palace of Fine Arts |
| Moscone Circuit | 2 laps, 1.6 mi | Moscone Rec Center, Fillmore Street |
| Mansion Mile | 1.4 mi | Flood, Bourn and Spreckels Mansions, Lafayette Park |
| Ghirardelli Laps | 3 laps, 1.4 mi | Ghirardelli Square, Aquatic Park, Hyde Street Pier, The Buena Vista |
| Lombard Duel | 2 laps, 0.9 mi | Hyde Street's cable car hill, Lombard's crooked block. One car wide, so one rival only |
| Grand Tour | four parts, 2.9 mi | all four parts of the city, the crooked block among them. For somebody who has won three |

One street is driven against its one way: Filbert Street up to Hyde, in the duel. There is no lawful way round that block that stays on the built map.

## The rivals

`docs/city/racing.mjs`. Eight of them, each with a side of the street, a temper and a car. They drive by the same figures as your car does (the city's table of cars), on lines of their own beside the one that is drawn for you, and keep near you: a little ahead when you are slow, a little behind when you are fast. Each asks a certain time of a course (`beats`): be slower than that and it wins, be faster and you do. The better the driver, the faster the time. Who turns up goes by how many you have won.

The race itself (`Race`) knows nothing of the city and nothing of who is at a wheel: `step(dt, poses)` takes the poses of those who are driven by people. A second player is one more pose.

One you bump is knocked aside and drives on. (Unreal held it like a parked car that was pushed: it stood before you for three seconds and more.)
Right before you in a bend it keeps at least 0.7 of its speed, and 0.4 on the straight: one that was to let you by crept round the bend and you behind it.

## The street about a race

`server/live/play-race.mjs`. While a race is on, nine in ten of the cars nobody sees are kept off its course. The rest move a metre to the side and go slowly when somebody comes up, and those about to come out of a side street wait. Cars parked on the line itself (two in the crooked block) are away from while the screen is dark till you have left. It all goes back after. Other people's cars (`peer`) are not shown while you race and only then. (There are none in the city yet: the rule is there for when there are.)

## Unreal

`KerbsideRace.cpp` reads `play.race`: the strip (flat pieces on the street, 300 m of them ahead of you, the street's height looked up under each), the checkered line, your car put at the grid once the streets there are in (`race_ready`), held until "Go", and the screen. It needs no asset of its own: the strip is the plane and the material of the tutorial's line, the three beeps are made in code.

The end of the map brakes a car by itself. On a race's course it looks less far ahead, for the street turns there.

## Words and voice

`docs/city/race-words.json`. Recorded with `tools/race/record.py` in the voice `m_andre` and in yours. They are not part of the dialogue tree.

## Trying it

```
node --test tests/city_racing.test.mjs tests/city_racing_world.test.mjs tests/live_race.test.mjs
node tools/race/drive.mjs moscone 0.6,0.75,0.9     # driven in the live city with its traffic by somebody of that skill
```

## People in the street

Near you people wait at the curb for a gap in the traffic; further off than 82 m they follow their day and do not look. At racing
speed that is under four seconds away, and somebody was run over in the middle of the street in every test race. In a race
those beside the course up to 190 m ahead wait at the curb as well (`comesBy`, walkers.mjs). That holds for
marked crossings and for everybody about to step off the curb anywhere (`steppingOut`): most who were hit had cut a corner, which is on no
crossing's list. Whoever is in the street already goes on over it; still beside the racing line, they stand and let the cars by.

## How he comes up to you

He is picked from your own sidewalk if anybody is there. As he comes near, Unreal looks for free places before you (`SpotsFor`: room for
a body, and nothing between his face and the view that will look at him) and tells them (`race_spot`); the city takes the first that is
on the sidewalk, in no car and in nobody. He walks there round parked cars. As he begins, you turn to each other, body and view, in a
second and a half, and not against you: a step of yours ends it. Everybody you race has a paint of their own, and never yours.
His own day goes on meanwhile: when it has him in a shop or on a bus, he is kept in the street till he is done with you (`kept`).

## The tour

`Kerbside.RaceLook <folder> [grip]` (KerbsideRaceLook.cpp, not in the packed game) goes through the first race by itself and takes
pictures. The helper has to be started with `KERBSIDE_TRY=1` (server/live/race-try.mjs): a car in the tour's own save, and the founder at once. The middle of the course is left out (the cars are
set down 350 m before the finish) unless `whole` is given. When the car is struck or stands, the log says what is round it.
