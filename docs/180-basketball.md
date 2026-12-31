# 180. Basketball on the city's courts

Asked for on 2026-12-25: walk onto a court, play, alone or with whoever is there. Everything about
the game is in `docs/city/hoops/`. It is engine-neutral JavaScript with no three.js in it (only
`draw.mjs`, `hud.mjs`, `avatar.mjs` and `street.mjs` there touch the page), so the page runs it, node tests it, and the Unreal sidecar
can run the same files (docs/146).

## 1. Rules this is held to

| Asked for | What makes it so |
|---|---|
| The right animation for the action | One function, `decide.mjs chooseShot`, picks the action from where the player is, how fast, which way, and who is near. It is a table with hard refusals (section 4), swept by a test over the whole court. An animation cannot start any other way. |
| Hands are never contorted, the ball is always handled as a hand could | The ball is either in a hand or in the air. In a hand it sits where the captured hand had it. In the air it obeys physics. Hands reach for it only within the arm's length and the wrist's real range; one that cannot reach does not catch, and the ball is loose. |
| The ball hits the rim, bounces, goes in | A rigid ball with spin against the ring (a torus), the board, the pole, the ground, the net and the fence, at 240 steps a second. Whether it scored is read off the ball's path, never decided. |
| Smooth movement | Motion matching over captured basketball, with inertialised joins and planted feet locked to the floor. |
| No dunks | There is no dunk clip and no dunk action. |
| Younger, more men | Section 7. |

## 2. The captured motion

Fetched by `tools/basketball/fetch_mocap.py` into `.mocap/` (not committed), made into
`docs/city/models/hoops/motion.bin` + `motion.json` by `tools/basketball/clips.py`.

| Source | Licence | What is used |
|---|---|---|
| CMU Graphics Lab, subjects 06, 102, 124 (basketball), 16, 09, 127 (running), 13, 14, 15, 141, 144 | Free for research and commercial use | Dribbling forward, back and sideways; crossovers, between the legs, spins; drives; pump fakes; defensive stance and slides; pivots; free throw, set shot, jump shot, layup; running, stopping, turning. From the last five: thirteen jumps straight up (block, rebound), twenty hands up in a shooter's face, twenty-three low reaches (steals), overhead and chest passes, calling for the ball |
| BallPlay-M (SkillMimic, Apache-2.0) | Commercial use, with the notice | Three jump shots, layup, two turning layups, pass, 12 catches, rebounds, picking the ball up, dribble runs: **with the ball's own tracked path and the fingers** |
| NVIDIA Kimodo (docs/85) | Outputs may ship | Only the cheers and the groan after a basket. Everything the ball or an opponent is touched with is a capture since 30 December 2026 |

The CMU clips have no ball. BallPlay shows the rule: the hand lets go at its fastest downward speed,
and the ball comes back to the palm where its bounce meets it. The same rule marks release and
catch in the CMU clips. Everything is stored as turns from one T-pose, so any body wears it, and
is mirrored on loading, so every move is there with either hand: 247 clips, 599 seconds, 3.9 MB.

## 3. Moving

`motion.mjs`. Ten times a second, or when the stick changes, each player's search finds the captured
frame nearest to: where the feet are and how fast they move, the hips' speed, where the player will be
and face in 0.33, 0.67 and 1 s, and where in the dribble the ball is. Searches stay inside a tag
(`dribble right`, `dribble left`, `off the ball`, `defence`, `holding`), so a defender never dribbles
air. Joins decay by springs (inertialisation), so no pose or speed ever jumps. The body moves by its
clip's own steps and is eased to where the game has it; a planted foot is locked by leg IK, and one dragged
too far from where it stood lifts and steps. An elbow or knee keeps the bend it had as its limb is moved, and
swings round no faster than a joint does (it snapped from one side to the other where the limb pointed
along its own bend).

## 4. Choosing the action

Shooting (hold Q, let go) or an NPC's shot goes through `chooseShot`. In order:

| Action | Only when |
|---|---|
| Layup (right, left, turning, reverse) | Has a live dribble or just caught it on the run, moving toward the rim faster than 2 m/s, heading within 50 degrees of it, 1.4 to 5 m out, and a captured approach fits the distance left without stretching a stride more than a quarter |
| Floater | As a layup, but a defender stands between, 2.2 to 4.5 m out |
| Close shot (hook, or a short jumper off two feet) | Within 3 m and not moving at it |
| Free throw | Alone, standing on the line |
| Pull-up jumper | Moving faster than 1.2 m/s, anywhere beyond layup range |
| Fadeaway | A defender within 1.2 m in front, 2 to 6 m out |
| Step-back | Moving away from the rim, 4 m or more out |
| Jump shot, set shot | Everything else |

Refused whatever the odds: a layup beyond 5 m or standing still; a jumper by someone driving with an
open lane inside 3.5 m; any shot without the ball; any shot while in the air already.

A pass, a swipe, a jump and a pick-up have the same kind of gate in the same file.

### Which capture (`player.mjs armOut`)

A block, a rebound, a hand in the face and a steal each have many captures. All of them are tried, in either hand, from every
frame that leaves the time. The one played starts nearest the pose the body is in, has steps of its own that end nearest the
right place, comes high enough, needs the least turning and gets there on time. Its own steps carry the body. The rest of the
way is a lunge of under a metre, and a hand is moved off its capture by 0.42 m at the most, mostly under 5 cm.

- **Block** (`jump`): the arm is where the ball will be as the shooter lets go, read off the shot they are in (`letsGo`).
- **Face** (`face`): by itself, for anybody within 2.3 m of a shooter and turned to them, you as well. The hand stays up until
  the ball has gone. It makes the shot harder, by less than half of what a jump on time does.
- **Steal** (`swipe`): the aim stays on the ball while the arm goes out. It is judged when the hand is at the ball. Beside
  a dribbler you win about one in six; before, 2 swipes in 135 were won, because the hand went where the ball had been.

## 5. Shooting

- **The bar** (`shot.mjs`) runs red, yellow, green, yellow, red. Hold Q: it fills. Let go in the
  green. It fills faster, and the green is narrower, the harder the shot: distance, speed, a hand in the
  face, a contest timed to the release, tired legs, a poor shooter.
- **The odds** come from how near the middle of the green it was let go and from the difficulty. A
  perfect release open is very nearly always in; a red one very nearly never.
- **At the rim** (`atRim`: every lay-up, and any shot from within 1.3 m, fading out by 3.2 m) the timing hardly counts. What
  keeps the ball out there is a hand in the way. Measured with a player whose timing and view are both rough: 98 in 100 go in
  under the rim (63 before 28 December 2026), about 80 with a defender on them, 74 from 2 to 3 m, 38 from 4 m, 33 from 5 to 6 m.
- **The view** need not point at the hoop: any way at all within 2.6 m, 55 degrees to each side at 5 m, 20 from 9 m (`assist`).
- **The ball** is then thrown for real. For a make, a throw is found that goes in when it is simulated
  (swish, or in off the rim or the board); for a miss, one that does not, short if let go early, long if
  late. What happens after the hand is only physics, and the score is read off the ball.
- **A defender** counts twice: how near they are makes the bar harder, and a jump timed to the release takes
  up to a quarter off the odds.
- **The line** (`shot.mjs arcLine`, drawn by `draw.mjs AimLine`) runs from the player: an arc to the rim when a shot is what the ball would do,
  a straight or bounced line to the team mate the mouse points nearest when a pass is.

## 5b. The rebound

- **You** go nowhere by yourself: no more than one full step to a ball (`FULL_STEP`, 0.75 m), and never off the ground. You turn
  to a loose ball, and when it comes near enough your arms go out for it (`reach`) and take it if a hand gets there. Space jumps
  for it: the arms go up over the head toward it by themselves, highest as the ball comes down to them.
- **The others** go for it: the nearest of each side to where it will come down, and the next to the rim. Your player used
  to run up to 2.4 m by itself and took 21 rebounds of 26 from beside one opponent. Now it is 8 of 23, standing still.

## 6. Keys, near WASD

| Key | With the ball | Without it |
|---|---|---|
| W A S D | Move | Move |
| Mouse | Aim and turn the view | The same |
| Q (hold, let go) | Shoot | Held as the ball comes: shoot as you catch it |
| Space | Shoot as well | Jump: block, rebound, arms up by themselves |
| E | Pass along the line | Ask for the ball: whoever of yours has it passes within about a second |
| F | Pump fake | |
| X | Change hands: crossover, between the legs, spin | Try to steal |
| Shift | Sprint | Sprint |
| Esc, or walking off | Put the ball down, rolling back to the middle | Leave |

One camera: behind and above, turning with the mouse, five metres back. It never stands beyond the court's fence, or the wire
would hang over the whole picture. With less room than that behind you it is drawn in over your shoulder, a little higher and
wider, and let out again as you come away (`view.mjs`; the same sums in Unreal, `AKerbsideHoops::ViewIn`).

Over the row of keys one large line says the one key that matters just now (`game.mjs tip`, the same in Unreal): Q with the
ball, E when a team mate has it, X beside a dribbler, Space for a shot or a rebound.

**Asking** did nothing until 30 December 2026. The call was made and nobody acted on it: a pass came as often without it (one
time in four). Now the team mate with the ball gives it to you, in 86 to 98 of 100 calls within three seconds.

Closed down hard (a hand near the ball, the odds of a steal over 60 per cent for a quarter of a second),
the player picks the dribble up by themself and holds the ball away.

## 7. Who is there

`crowd.mjs`. A pure function of the court, the day and the time, 0 to 10, odd numbers included and often
nobody. It rises with the people living within 400 m, after school and work and at weekends, and falls to
nothing overnight, in rain and in the dark. People come one at a time and leave one at a time, but never while you
are on the court, playing or standing there; whoever was walking off turns back. They are
the court's own people: 16 to 45 and mostly under 30, about six in seven men, dressed to play. The
residents' day no longer sends them to basketball courts (`people.mjs`, `routines.mjs`; the places are of use
`court`, not `park`), and anybody whose way crosses one is taken round its edge (`street.mjs keepOff`).

Each has their own shooting, handling, passing, defending, speed and jump, from the same seed.

With 1 they shoot around; with 2 to 5, you included, it is half a court: everybody at one basket. From 3 on 3 it is
the whole court, where there are two baskets (`FULL_FROM`), and play goes on to the other end. The sides are as even as they can be, and an odd one out makes it 3 on 2. You join the short side.

**Half a court** (`game.mjs halfAt`; the owner, 2026-12-31). By yourself the basket is the one you are nearer to. It was
always the first one before: from 4 m under the other, a shot flew 17 m down the court. A game being played keeps its basket.

**Taken back** (`mustClear`, `clearing`). At one basket, and only there, the ball has to go back behind the three-point line after every
change of sides (a steal, a rebound off the others' shot, the ball after their basket) before anybody of that side can shoot.
It is cleared as soon as one of them has it behind the line, carried there or passed there. A side's own rebound need not go
back. Q does nothing until then, no line to the rim is drawn, and over the keys it says so. The others did this already
(and gave it up after five seconds); you were never held to it. They now also throw it to a team mate who stands out there, and
those without the ball wait behind the line. With the dribble used up and nobody to give it to, you may dribble again.

The line is 6.75 m from the basket, nearer on a small court (`court.mjs arcOf`: at least 0.35 m inside the sidelines and 2.2 m
off the far end). A single basket on bare ground has no line on the page; there it is that same distance, and the
screen says how many metres. The page painted 6.75 m on every court whatever its size, up to 2.4 m further out than what
counted; it paints the counted one now, as Unreal did.

| 2 to 5 playing by themselves, and 6 at a single basket, ten games of 90 s | |
|---|---|
| Changes of sides, shots | 87, 81 |
| Shots before the ball was taken back | 0 |
| Until it was taken back | 2.2 s, nine in ten within 3.1 s | When nobody is playing, the ball lies by the side
of the court. Walk to it and you pick it up. Walk off and it rolls back toward the middle.

## 8. In the city

`street.mjs` (`createHoops`) is all `view.mjs` knows of it. Within 170 m of you each basketball court has its game;
within 75 m of the camera its people are posed live (`npc-figures.mjs`, up to 16 of each sex), further off
they are the crowd's own runners. The courts are drawn as they were, with nets added.

Your own figure plays: `avatar.mjs` reads the bones of whichever figure you wear, stands them in the captures'
T-pose once, and puts each one where the game's pose has it after the page's own clip (`afterPose`). While
you play, `view.mjs inside` is true, so the page's walk, its camera and the City's other keys stand aside.

You are in when you walk within a metre of a ball nobody has, or press Enter on a court with people on it. Esc, or
walking on over the edge of the pad, is out. The pointer is taken while you play, so turning never runs out of
desk; Esc gives it back.

The sounds are in `sound.mjs`. The ball on the board, on the rim and through the net are short clips, worked out by
`tools/unreal/hoops_sounds.py` from the things themselves and played by the page and Unreal alike; nothing is
recorded. The rest (the bounce, hands, the pole) the page makes as it goes.

* **Rim.** A short knock, then a steel ring's own pitches, which are not in tune with one another and die in 0.3 to
  0.45 s, with the loose bracket tapping after: about 0.2 s of it, or 0.45 s for a hard hit.
* **Board.** A sharp knock with the ball's hollow ping in it: a hundred ways a stiff panel shakes, crowded together so
  there is no note, all but over (20 dB down) in 0.03 to 0.06 s. A slight rattle of the frame.
* **Net.** Some 300 small snaps of cord, swelling and dying over 0.3 s, with a flick as the net's foot comes back.

Three takes of each, never the same one twice running in the page, and three more there for a hard hit or a fast clean
shot (`HARD`). A softer hit is quieter and duller. Unreal has the first three only, and picks any of them. Until the clips are
fetched (when a court is first heard), or in a browser that cannot read them, the page makes a plain knock or rustle.

The game is your own page's: somebody else online near the same
court sees the same regulars at the same hours, but not your score or your ball.

## 9. Testing without the city

`docs/hoops-sheet.html` is one court, the people and nothing else: a few tens of megabytes rather than the whole
world. `?n=0..10`, `&watch=1` (NPCs only), `&seed=`, `&s=basketball_half`; `&street=1&homes=&hour=&weekend=1` runs the
city's own `street.mjs` there with your real figure.

`tests/hoops_rules.test.mjs`: the ball (bounce, rest, rim, net), throws (makes go in, misses stay out), the bar and
its odds, the choice of action over the whole court at every speed and heading, the numbers on the court, the
players' ages, daylight, and residents staying away. `tests/hoops_play.test.mjs`: whole games of 1, 3, 4, 7 and 10
(shots go as thrown, from where that shot belongs; no joint faster than a body's; planted feet stay), a minute
of dribbling every way (palm to ball, wrist range, balls lost) and your own keys.

| Measured | |
|---|---|
| Shots that went as thrown | 212 of 212 (nine games, 2 to 10 playing) |
| Fastest any joint moved in 315,000 body-frames | 19 m/s (a swinging hand) |
| Palm to ball when it is touched | 6 cm middle, 13 cm for nine in ten |
| Players' chests, heads and legs into one another | under 4 frames in 100 of those standing close, and those by a brush |
| The dribbling palm over or behind the ball as it is sent | 95 in 100 at least, by the test |
| Dribbles lost, nobody near | 0 of 151 |
| Ten playing | under 2 per cent of one core |

## 10. How it looks

**The floor** (`docs/court-surface.mjs`, module 17). The paint is worn through to pitted concrete, bleached, stained
and cracked, and the lines flake with the paint under them. The patterns are Poly Haven scans (CC0:
`concrete_floor_worn_02`, `concrete_floor_painted`, `cracked_concrete`, `damaged_concrete_floor`), laid by the ground's own
metres, so no two courts are worn alike. `tools/materials/court_surface.py` makes the pictures.

**The ball and the baskets** (`draw.mjs`, `hardware.mjs`). Neither Poly Haven nor Quixel has a basketball or a hoop, so
both are built here to the size the physics uses. The ball is scanned leather (`brown_leather`) under a ball's own
pebbles and eight-panel seams. The basket is a bent post on a bolted foot, a framed steel board, a double ring with
its bracket, braces and net hooks; its chips and rust are a scan's (`rusty_metal_04`).

**Bodies** (`bodies.mjs`). Each limb is a round bar. Players in one another are moved apart, whoever can best give
way the most, and their own steps no longer carry them on into each other. A free arm slides off a body. Nobody
stands in the ball.

**Hands**. The captures' wrists come round the front of the ball as it is let go. `palms()` turns the dribbling palm:
over the top standing, behind the ball for the way it is sent on the move, to its outside to change hands.

**People**. The web page's players are the same bodies as everyone in its streets, in basketball clothes. Unreal's
people up close are Humanoit's, which under Epic's terms stay out of the web page (docs/168). Eight of them have
basketball clothes and high-tops cut (`tools/people/hoops.json`). With six made for
the court they play in the Unreal version, which has this same game: docs/181.

**Their light**. Everyone on the street, not only the players, shone in a building's shade: the crowd's material has a
shader hook of its own, so it missed the plain light every other surface has (module 02's `PLAIN_LIGHT`) and took the
whole sky dome's reflection as fill as well as the sky light. Turning the lights off one at a time showed it: with the
sun and the sky light both out the city went black and the people did not. The crowd now asks for the plain light too.

## 11. Left out

Dunks (asked). Fouls, free throws for fouls, and out of bounds: the pad's fence keeps the ball in, and a street
game plays on. Two people online in one game.

## The way in

A court fenced all round has a gate standing open in its fence (module 17 `courtGates`): 1.5 m wide, a post
either side, a rail over it with the wire carried on above, and its leaf open into the court. It goes where a
yard's gate would (`property-fences.mjs` `placeGates`): toward the nearest path or walk, clear of the corners,
never behind a basket, one more past 90 m of fence. `kerbsideCourtGates()` lists them. Walk in, and up to the
ball: you are playing. Enter still joins from beside the court.

In Unreal the fence between the posts could not be seen (the owner, 2026-12-28): the wires were a picture
five pixels thick in 512, which averages away a few steps off. They are worked out in the material now, as the
page's are (`surfaces_setup.py` `WIRE`): never thinner than a pixel, and a veil as dense as the wire far away.
`KERBSIDE_REFRESH=wire` (`refresh_looks.py`) moves a finished city's fences onto it.
