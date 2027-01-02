# 174. Crime and police in Unreal: what the page has, what is missing

Asked for on 24 December 2026 (docs/171, sections 3 to 7). The page's rules run in the sidecar
(`server/live`); Unreal draws them. This list was made by reading both before anything was written.

| Part | The page's code has it | Truly missing |
|---|---|---|
| Blow on glass | `mechanics.mjs strike`: energy, face, plate bending, tempered dice; `glass_annealed`, `glass_tempered` in the catalogue; `handling.mjs throwOf` (speed by strength and weight); `cmd_throw`, `cmd_strike`, `cmd_strike_vehicle` | laminated glass that crazes and holds; which pane was struck in a tile's one glass mesh; a hole's size; who fits; cuts; boards; whole again out of sight |
| Break-in | `cmd_take`, `cmd_strike_vehicle`, `car-entry.mjs` | the bar, its scoring, its speed by value; doors |
| Reported | `police.mjs personFrame`, `law.mjs callPlan/callStep`, `cmd_report_crime`; a patrol comes from where it is | being told; more than one car; searching where it was reported and round it |
| Chase | one car on your trail, plate read, lost, stopped, on foot | parts for several cars, a time by how grave it is, the helicopter |
| Endings | the cut at the cuffs, custody, the court; `W.die` and the fatal card | held down 3 s; "Drop it!" and fire; an escape that says so |
| Robbery | cash and card kept apart (`wallet.mjs`, "robbed money will be cash"); `temperament.mjs` | all of it: threat, what they do, the till |
| Stolen goods | a record for each thing, with its owner (`things.mjs`); home storage; an arrest loses what is on you | the mark, home making it yours, the fences, the victim's trip to buy again |
| Weapons | knife, hammer, crowbar, sledgehammer with real edges and faces | the pistol, its register, aim and fire |
| Unreal | officers, patrol cars, being held, cards, sounds | everything above on the screen; a tile's pane cut out |

## What others may rely on (`docs/city/crime.mjs`)

- `W.emit("robbery", {stage, who, by, cash})`: `threat`, `comply`, `refuse`, `open_till`, `flee`. `who` was robbed,
  `by` did it, `cash` in minor units so far.
- `W.emit("glass", {pane, state})`: `broken`, `boarded`, `whole`. `pane` is `{id, x, y, z, w, h, nx, nz, kind, place}` in metres.
- `thing.hot = {from, owner, at, value, home}` on the thing's own record (`things.mjs`). `p.hotcars` has the same mark on each car.

A command runs on a copy of the world, so nobody can listen to the world itself. What it emitted comes back as
`emitted` in its answer; the sidecar tells its listeners: `play.on("robbery", (e) => …)`, `play.on("glass", …)`.

`p.hotcars` is `[{id, plate, name, value, at}]`: a car let into with the bar.

## What was built, and where

Every number is in `docs/city/rules.json`, under `crime` and `law.chase`.

| Part | Rules (`docs/city`) | Run by (`server/live`) | Shown by (the plugin) |
|---|---|---|---|
| The bar | `break-in.mjs` | `play-crime.mjs` | `KerbsideCrime` |
| Glass | `glass.mjs` | `play-glass.mjs`, `panes.mjs` | `KerbsideGlass` |
| Several cars, the search, the endings | `chase.mjs`, `police.mjs` | `play.mjs` (`makePolice`) | `KerbsideArms` (the line at the top) |
| Robbing, tills, stolen goods, fences | `robbery.mjs` | `play-robbery.mjs` | `KerbsideArms` (what `R` does) |
| The pistol and its register | `arms.mjs` | `play-robbery.mjs` | `KerbsideArms` |

**The bar, from 2 January 2027.** The owner's marks for one try of an ordinary hand without the lock skill: about 60 in a hundred on a car worth up to 20,000,
falling evenly to about 35 at 80,000, and 35 above. The stripes (4 to 7, random) and what it takes (75 % of the white, 80 % of the black) are 1.3.0's. Only two
things are set to get there. The line: 4.67 s for a cheap car (1.3.0's a tenth slower), 3.6 s at 20,000, 2.7 at 80,000, 2.35 at 122,000. And the grace: a press or a
letting go that near a stripe's edge, early or late, was on it, 59 ms up to 5,000, 75 at 10,000, 90 from 20,000, 83 at 80,000, 92 at 122,000
(`crime.break_in.grace`, `graceS`). The dearest lines are slower than a tenth under 1.3.0's (1.76 s at 122,000): with that and more grace, blind tapping opened
29 in a hundred against 35 for an honest try; now it is 14. What 1.4.0 had added is out. The hand measured by is 60 ms late and 70 ms uneven; it got into a car of 20,000 one time in seven at 1.3.0. In a
hundred tries, first hand / ordinary / practiced: 31/61/95 at 5,000, 29/59/96 at 20,000, 22/52/95 at 40,000, 16/41/92 at 61,000, 13/36/89 at 79,000, 13/37/89 at
122,000. They are simulated hands, not people.

The bar fills as far behind the line as the grace, each place in the color it keeps: by then the key has said all that can matter to it
(`corrected`, `KerbsideBreakInBar.h`, one test over both). Two thin bars under it show the white held and the black kept, with a mark where each has to end. From
one press more than there are stripes on, presses are not corrected: that is tapping.

**Glass.** `tools/unreal/panes.mjs` reads every pane of an export's tiles into `server/live/panes/`: run it again after
an export that moves windows. Unreal cuts the eight nearest broken panes out of the tiles' one glass material
(`MPC_KerbsideHoles`) and stands the same pane there, fractured in Blender (`tools/unreal/fracture_glass.py`). Boards go up, and
glass comes back, only when Unreal says the camera cannot see the pane. A shop front whose see-through glass has its own
material (`inferred_storefront`) is not cut.

**The chase.** `police.mjs` drives one car a crime on the page, as before. Given `api.chase` (the sidecar gives it), it sends
as many as the crime's gravity asks for, each with a part. Gravity 1 and 2 bring none: mail only.

**How long it lasts** (25 December; every number and its reason is in `law.chase`). At least three minutes while they have not got you, at most three to eight
by how grave it is. Two cars set off, another every 20 s, one every 12 s once you are seen; the line at the top counts those on it so far. An officer is quicker than your sprint
for the four seconds after leaving the car and a little slower after (than you really get along: round corners and between cars that is less), goes round buildings, tires after 40 s and goes back to the car.
Lost, they look where you were last seen and then along the main roads near it. `node scripts/chase_runs.mjs [seeds] [severity] [kinds]` plays many
of them on the Marina's streets; `tests/city_chase_runs.test.mjs` plays a few. Fifty each at gravity 5, minutes (shortest, middle, longest):

| You | Minutes | Ending |
|---|---|---|
| run | 3.0, 6.0, 6.0 | got away 37, held down 13 |
| drive | 3.0, 6.0, 6.0 | got away 45, pulled over 5 |
| hide | 3.0, 5.0, 6.0 | got away 33, held down 17 |
| shuffle about on the spot | 0.4, 0.5, 1.0 | held down 50 |
| keep a weapon in your hand | 0.6, 1.8, 6.0 | shot 41, got away 9 |

The same on a busy machine (4.4 m/s, steps of 0.1 to 0.3 s): run 3.0, 6.0, 6.0; drive 3.0, 6.0, 6.0; hide 3.0, 6.0, 6.0; and stopped short
now and then for up to three seconds by a pole or a car (`CHASE_SNAGS=3`): run 3.1, 3.1, 4.2; drive 3.0, 6.0, 6.0; hide 3.0, 3.1, 4.3. At gravity 6 the longest is 8.0.
The longest seen in Unreal itself is 117 s: every run there ended at a pole, a car or the edge of the city, by the rule before this one (a second and a half).

**The least of three minutes.** Till they are up, whoever keeps moving slips an officer's hand each time, standing it takes four seconds and a shout first,
and the cars stand in your way in front but keep back behind, so there is a way out. A car stopped is pulled over after eight seconds, not two and a half.
After it the four seconds wear down to half a one over two minutes.

**Not right yet.** Police cars and tow trucks still stop partly inside other cars now and then, and so, seldom, do two cars in the traffic (`DOUBLE` in the log of the last turn).

**The four endings.** Only hands up (`R`) gives yourself up, for the cuffs: standing still or swaying does not. An officer's hand on you: held down three seconds, then the
arrested card. A weapon in your hand, with a crime of 5 or 6: an officer out of the car (never the car) calls to you, closes in
to 9 m and has you under aim; 8 s after the call at the soonest "Drop it!", two seconds, one shot, the fatal card. Run, and it
is put off; put it down, and it is over. After you shoot at an officer, "Drop it!" comes at once. A shot that hits nobody is a crime of 5,
one that hits, 6. Unseen for 40 s, not found in 75 s, or out of time: "You got away."

**Doors.** A street door that opens into someone else's home is locked until its bar is won.

**What breaks glass.** A blow the glass stands still weakens it, and the next is added to it. A brick cracks a shop front whoever
throws it; three or four break it.

**At a fence** one of the city's own is stood outside the door while you are near, and gone while the police are after you.

**The till** is held up from inside the shop, within three metres of it. Whoever works there in the city's books stands at it.

**A patrol car** is the page's: `PATROL_LIVERY`'s black and white and gold star, put on by the cars' paint material where a
car asks for it (custom primitive data 5, `live_city_setup.py LIVERY_HLSL`), POLICE on its doors, and its own head and tail
lamps flashing by turns while its siren is on. A light bar for the roof is not among what we have.

**Keys.** `Q` tapped: the next weapon you carry into your hand, then none. (What you carry in your hands, a brick or a bag, is put down first; a pistol
goes in a pocket.) `Q` held and let go: thrown at what you look at. `R`: rob
them, hold up the till, hands up, sell, buy the pistol, or put a stolen thing away at your own door. Right button: aim; left: fire.

**Who tells the police.** Someone who saw it, or whoever it was done to, rings from where they have got to: ten seconds on the phone. Whoever was at a till rings once you
are 14 m away; a witness at your elbow walks off a few steps first.
Or an officer who has a clear line to you and is not facing away, two and a half seconds later. Then the cars look for you, and
only one that has you in sight says so. A crime ends a conversation, and none starts while you hold a weapon or are looked for.

**A weapon that was sold to you** (the pistol, or one bought by card) and used in a crime, or left there, names you if you get away:
a summons by post, or for a crime of 5 or 6 the police at your door the next time you are home (`arms.door_from`).

**Fences and the gun counter** (`crime.fences.places`, `crime.arms.counter`) are buildings by their OpenStreetMap number. Nobody
lives or trades in them in Unreal.

## Assets

`unreal/assets/crime/LICENCES.json` lists every model and move with its source and licence. `tools/unreal/crime_setup.py` brings them
in; the people's moves come from `KERBSIDE_CRIME_CLIPS`, a folder made by `crime_models.mjs clips` and kept out of the repository.

## Missing

- The helicopter: no CC0 model was found (Poly Haven, the project's own files, this checkout; in Objaverse those that could be
  checked are CC BY). The Spawn library's list of 145,916 files names two, `craft/heli.js` and `craft/air/heli.js`; not opened.
  `chase.helicopter` is already said.
- A holster: none by that name in the same places or in the Spawn list. Officers' pistols are seen only while they aim.
- A roof light bar: none by that name. The Spawn list has whole police cars (`bake/dress/copsedan`, `copsuv`, `copvan`, `police`,
  `farcars/cop*.js`) and `carsirens.js`; not opened, so whether a bar is among them is not known. `tools/spawn-kit` is the way in.
- Shops stay open round the clock (the owner, 6 December: `HOURS.roundTheClock`). With that off, a shut shop's door says when it opens, and its bar or its glass is the way in;
  nobody is at the till. A home's alarm is the same horn a car has.
- Cash is shown beside the bank balance, top right.

## Two cars in one space

Found with the pictures of 25 December; there were three causes, all in `docs/city/fleet.mjs`. A kerb space gone back to was not asked for its hours
(`spotOf`). A round at work ended each leg at a street corner, whoever stood there (`roamStop` gives it a space). And far cars, which
run by the timetable through each other, were both put into the driven traffic when you came to where they were (`noRoom`).

## Pictures

`Kerbside.Press <key> [s]` holds a key, `Kerbside.BesideSomeone [cm]` stands you by the nearest person, and `Kerbside.Watch 1` keeps the view on
the nearest officer or patrol car. `Kerbside.Run <file>` sprints to the point the file names, for a script to lead. They are for the picture tour, and are not in a shipped build.
