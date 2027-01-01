# 201. A day in court

30 December 2026. What the owner asked: the case must not start by itself, you must be able to open the doors, the
people you hurt must be there, what is said must be spoken, and everything from one police investigation is one case.

## How it goes

1. "Go to court" on the phone, or in the message, sets you down in the corridor of the courthouse. Nothing starts.
2. The screen says: go into the courtroom through the double doors. Enter opens a door. The low gate in the bar gives
   way when you walk against it.
3. In the courtroom a light and a marker stand over your chair, with how far it is. Walk about as long as you like.
4. By the chair the screen says "Enter: sit down. Your case starts." You sit down, the light goes out, and it begins.
5. All rise, the charges, the prosecutor, those it was done to, the defence, your word, the jury asked, the verdict, the
   sentence. "Next" goes on to the next sentence, at every press (see 1 January 2027 below). Then you are back where you were.

| You | Then |
| --- | --- |
| leave before you sat down | nothing has happened; the case stays open and you can come again |
| walk out in the middle, or stay out of the room 20 seconds | you are told first; then it is decided without you |
| never come | it is decided without you when its day is over |

So there is no case that can never start and none that can never end. The rules: `docs/city/law.mjs`
(`court_session` with `start: false` lets you in, without it opens the case; `court_leave`), `docs/city/trial.mjs`.
The hearing: `docs/city/court-session.mjs`, the same for the page and for Unreal.

## One investigation, one case

Everything the police find out in one investigation is one case (`docs/city/joined-case.mjs`): one hearing, one
verdict, one sentence. Two things are named ("Assault and theft"), the same thing twice is counted ("Theft, 2 times"),
more is "Multiple charges". Parking and camera fines stay on their own.

* **Fines** are kept as they are, one for each charge, and paid together. None is dropped and none doubled.
* **Jail** is the longest term and a third of each of the others (`rules.json` `sentencing.other_terms_share`).
* **Old saves**: open cases of one stop (the same person, within two minutes) are joined when the save is opened.
  Each old number still finds the joined case. If joining fails for any reason, the save opens as it was.

The phone, the messages and the corner map read the same title and the same sum from the case.

## Who is there

The city's own people, nobody made up. Whoever you harmed sits by the prosecutor, with their own body, clothes and
voice; they are taken out of the street while you are in court and go on with their day afterwards. The prosecutor
calls up to two of them, once: the first speaks on the stand, the other from their place. Somebody in the hospital does not come, and the prosecutor says so. (There is a sentence for
the dead too, but nobody in this city dies for good, so it is not heard today.) The judge, the lawyers, the bailiff and the jury are
residents with the day off, each on a chair or a place of their own.

They stand up, sit down and speak with the captured moves of the library (`tools/moves/INDEX.md`: SitDown, StandUp,
SpeakUp, Argue, WitnessRises, WitnessSpeaks). A move the game does not have yet is left out; the hearing does not wait for it.

## What is said

The words are in `tools/npc-voices/src/court.txt`; which is said when, in `docs/city/court-words.mjs`. There is a whole
sentence for every usual charge. With several charges, each is a sentence of its own ("You are charged with assault."
"And with theft."), so nothing is glued together in the middle of a sentence. Names, sums and days are written beside
the words and never said: "You pay the whole fine" is said, "$1,250" is read.

The judge is always one of two voices, and so is each of the others (`COURT_VOICES`). Those who were harmed have the
voice they have in the street. A sentence with no
recording is read for as long as it takes to read. Recorded on 30 December 2026: all 107 sentences, 442 clips (by the
coordinator's count). `node tools/npc-voices/cast.mjs --court` counts what is missing.

## The building

What was wrong, and why:

| Seen | Cause | Mended in |
| --- | --- | --- |
| no way to your chair | the gate in the bar was exported as one solid piece with the rest of its wood, half open | `export_court.mjs`: the gate goes out by itself, on its hinge |
| an empty doorway | the frames of the courtroom, the jury room, the judge's room and four more had no doors in them, and Enter did nothing in court | `KerbsideCourt.cpp` hangs the city's own wooden leaf in each |
| flicker | each shared wall was drawn twice in one place, once from each room; the street doors stood in the wall over them; the lift doors in the wall | `courthouse.mjs`: half a wall from each room, the hole as high as the doors |
| black or broken view from the windows | a flat picture in an endless dark, one hanging in front of another | a closed box behind each row of windows |
| dark signs, light in the wrong places | signs were lit like walls; eight lamps stood where no room was | `M_CourtLit`; `play-court.mjs` `courtLamps` from the plan |
| a mended building never came into the game | the import skipped every part that was there | `play_setup.py`: each part has a fingerprint |

The cell keeps its bars. The street doors are the way out: walk up to them and you are asked.

In Unreal the building has its own actor, `AKerbsideCourthouse`. Doors open for you (Enter) and for anybody who walks
up to one, away from them, and shut by themselves after two seconds, never on you.

## Tests

`city_joined_case`, `city_court_session`, `city_court_building` (no two faces in one place, a body gets to your chair,
every doorway has a door), `city_courthouse`, `live_legal`, `test_unreal_play.py`, and `Kerbside.Court` in the engine.

## The card you are let out under

"Released after 1 day in custody" (and the hospital's) is over the screen while the city goes on. Behind it nobody hits
or arrests you, no car hurts you, and your own blows and weapons do nothing (`play.moment` in `server/live/play.mjs`,
`play-fight.mjs`, `sheltered` in `police.mjs`). Police cars on their way to you wait; those leaving go on. It goes with
1, when you walk (1.2 s after it came up; 5 s if you were walking already), or by itself after 12 s. The veil is light, and
the words stand on plates of their own.

What you were booked for is written by `bookedFor` (`joined-case.mjs`), for the page and for Unreal: the names in it keep
their capitals. A fine names whoever it was done to once; `plain` takes the second name out of older saves.
Tests: `tests/live_release_card.test.mjs`.

## After the first pictures (30 December, evening)

- The jury box looked empty, and the public lay back: everyone sitting was put 26 cm behind their seat instead of before it, so
  they sat through the backs of their chairs. `feetOf` in `server/live/sim.mjs`. (The rule names guests at tables too, but nobody indoors is told to Unreal,
  so it has only ever moved the people in court.)
- The charges are read with the names people go by in the city, not with what the police wrote down.
- A shut door: the leaf reaches the frame, and two leaves meet. The leaf has one column of panels: between two there was a black slit.
- The view goes on round the sides of the box behind the windows; from across the room they were plain grey.
- In court the camera is 66 cm to the side and 38 cm up (`bCourtView`), 32 and 14 elsewhere.
- "Press the number" has a plate, stands clear of the answers, and of a pop-up under them.

## What court2 showed (30 December, 21:10)

- **Only a blue surface after the hearing.** That was the picture tour, not the game: `Kerbside.Still` sets its camera at a place and leaves
  it there, 70 m under the city, while you are back in the street. In court1 the same camera was let go after the hearing and you were
  seen as before it, from behind (`end-01` there). The game puts you back with the direction you had (`leave`, then `StandAt`: the view
  behind you, along your own heading, with the usual look for walls). The tour uses `Kerbside.From` there now, which goes with you.
- **The jury came back in a clump, and too late.** Twelve walked at once, each by the shortest way through seats and rail; and "Next"
  cut their walk short, so that the verdict was read and court closed with the jury still at the door. Now they stand up together and go
  one behind the other, 0.7 m apart, the back row first, both ways (`juryFile` in courthouse.mjs: out by the end of the box, through
  the door, round the table, nobody past anybody). About 16 s out, 18 s back; "Next" waits for them; between them 8 s instead of 14.
  The two alternates sit at the wall's end of the back row, so the five others get out without climbing over them.
- **The charges.** `chargesLine` in joined-case.mjs: "Charges: Battery on Jack Murphy, 2 times"; "Battery on A; battery on B".
  In court2 the script had hit two different people. The one without a name was most likely not in the room: only those in the room were
  looked up. All are looked up now.

## The room's light in Unreal (30 December, 22:10)

The same courtroom was light at 21:05 and dark at 22:05. All 22 lamps were there. What was missing is the bounced light, and that
depends on the machine's pace: `KerbsideFramePace.cpp` goes down a step whenever a frame takes too long, and its last two steps (4 and 5)
have light 1, at which the engine leaves its fine bounced light (`r.Lumen.FinalGatherMethod` 1) for a coarse grid of probes (0) with a
third of the light store behind it. In the dark run step 4 came at 22:03:54, half a minute before the building was put up, and
stayed. The log of the light run was written over, so its step is not proven; nothing about light changed in the code between the two builds.
What had pushed the pace down was a fault in the engine's map of shapes, found and mended the same evening by another session; a
slower machine can still come to steps 4 and 5.

It is missing at step 2 as well, for a while: from light 1 to 2 the pace changes the size of the engine's store of light
(`r.LumenScene.SurfaceCache.AtlasSize` 2048 to 3584), and the engine then empties the whole store and fills it anew (LumenSceneRendering.cpp,
`bReallocateAtlas`). court6 took its picture 148 slow frames after that.

So the room has its own light, at every step: `courtFills` in `server/live/play-court.mjs`, two soft lights without shadows, shine
or bounce, over the well and over the pews (30 lux, nearly the same all over the room). `SoftFor` in `KerbsideCourt.cpp`: full at steps 4
and 5, 70 % at 0 to 3, from one to the other in three seconds. `UKerbsideFramePace::FineLight` says which steps these are. The
log line "Kerbside courthouse" says how many there are, how much is on, and the pace step.
The 30 lux are worked out from the two pictures and the lamps' own numbers, and right at step 4 (court6); 70 % is not seen yet. If it is too much or too little, change `lux` there
(no build).

## 1 January 2027: "Next" that did nothing

The owner pressed "Next" over and over before the verdict. Cause: `next()` did nothing at all while twelve jurors walked out and back
(about 16 and 18 s) with 8 s between, and while the last sentence of any step was still being said; the button stood there all the same.

* The jury stays in its box. Between your last word and the verdict is one step: "Has the jury decided?" (`beatsOf`). `juryFile` is gone.
* Every press stops whoever speaks and brings the next page in the same moment (`next`, talk-bar `hush`). Somebody going back to their
  seat is not waited for. No page is empty, and no sentence comes twice: two who were harmed are called once, and say different things.
* `tests/city_court_session.test.mjs` presses through nine kinds of case, with and without a lawyer and an earlier conviction: 26 presses at most,
  each with something new.
