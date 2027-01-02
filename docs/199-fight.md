# 199. A blow is one captured move of two people

30 December 2026. Before this, X played one punch on your body and told the helper, which 260 ms later worked out
whether anyone was in reach, and Unreal drew the answer another 0.1 to 0.6 s later. So people were hit late, by a fist
that touched nothing, while the keys pushed your body along.

## The library

`tools/moves` cuts 140 moves from motion captures (ACCAD, CMU, BallPlay-M, Kimodo and the page's own takes);
`tools/moves/INDEX.md` lists them. 123 are packed in one file, `moves.bin` (1.7 MB), with 207 pairs: which answer fits
which blow, how far apart the two stand, and when it lands.

- Build: `.venv/bin/python tools/moves/build.py <library> <library>/src/page-takes.json`
- Look at it: `tools/moves/look.py <moves.bin> --check | --feet | --draw out.jpg JabLeft+HitHeadBack`
- New takes: a line in `tools/moves/takes.py`, build, then import again.
- Import: `tools/unreal/moves_setup.py`, into `/Game/KerbsideRuntime/Moves/Book`. Without it blows are the old ones.
  `-KerbsideMoves=<moves.bin>` reads the file itself, for trying a build.

Any body with the app's bones wears them (`FKerbsideWear`, the way of `docs/city/hoops/wear.mjs`). There are no copies
of clips for each person. The MetaHuman has other bones and keeps the old punch.

## A blow (`KerbsideMoves.cpp`)

1. X picks whoever is in front, not a child, not through a wall.
2. How it ends is thrown at once from what the helper said beforehand (`play.fight.near`): hit, sent back, floored,
   blocked, slipped, or struck from behind.
3. The pair that needs the least stepping is taken, never the same blow twice running.
4. Both step to their places on their own feet in half a second at most, up to 1.25 m; the striker goes most of it.
5. How far apart they stand is worked out for these two bodies (`Fit`): how long this arm is, how the other stands just then,
   and how thick they are with their clothes on. What the arm cannot get to within 4 cm is not thrown; the next best is.
6. Both halves run on one clock. Around the contact the arm is bent so that the fist is on the place it lands.
7. The helper is told 0.12 s before contact (`act: "blow"`). Hurt, law, witnesses and answers are its own.

Nobody in reach: a blow at the air, and the helper only looks for glass and cars.

For pictures: `Kerbside.Blow <you|they|down> [hit|hard|fall|behind|block|dodge] [move]` (not in a shipped build).

Since 2 January 2027 the keys are yours again as soon as it has landed, and the other reacts as it comes in: docs/232-body.md.

## Does it touch? (`tools/moves/touch.py`)

Seen in the first pictures: the fist stopped 25 to 30 cm before the face. Whoever is struck is still standing upright when
the blow comes; the mark was taken from the captured move they were about to go into, whose head is further forward, and
from one body for everybody, with no thickness. `girth.json` says how thick each of the 104 outfits is where people are
struck (`touch.py --girth <people>`, then build and import again).

`touch.py <moves.bin> <people>` does what the game does and measures on the drawn skin and clothes, for every pair on
five bodies (small 1.58 m, tall 2.0 m, heavy, thin, thickly dressed; the tall and the thickly dressed are one person at two sizes):

| | before | now |
|---|---|---|
| more than 6 cm off | 1,877 of 3,450 | 0 of 3,327 |
| deeper than 4 cm in | 211 | 0 |
| mean gap | 8.2 cm | 0.7 cm |
| worst gap, deepest | 61.5 cm, 12.3 cm | 5.1 cm, 2.4 cm |

(The 123 fewer are blows whose arm cannot get there on those two bodies; they are no longer thrown.) `tests/test_fight_touch.py`
fails above 6 cm or deeper than 4 cm. This is the rule measured outside the game, not a picture of the game.

The table is the moment it lands. For four tenths of a second after it the fist goes along the skin, not on through it
(`Touches`); some blows are still up to 12 cm in for a few frames then, mostly where the other's own arm swings by.

## Room round a fight

While two fight, and while you are taken down, nobody else comes nearer than 1.5 m (`RoomFor`, `KeepOff`): people go round
at a walk, and whoever stands inside walks out. Two seconds after a blow it is over, so that help gets to who lies there.

## Knocked down

Whoever is run into, shot, struck by a throw or felled by a blow falls by `Knock`: from the front `FallBack`, from a side `FallBackTurn`,
from behind `FallDown`, out of the pose they are in (.16 s) and carried to where the city has them lie. `play.mjs down` gives a heading that
faces what struck them. They lie till the city has them up, then `Rise`. A car that hits you is `play.fight.knocked` (`way` in Unreal's
degrees, `speed` in m/s): from 2.5 m/s you fall and get up, slower you stumble. For pictures: `Kerbside.Blow knock|knocked hit|side|behind`.

## Standing still

The standing clips are generated and tremble: a head back on itself 11 to 18 times a second. `FKerbsideSteady` follows them through two
easings; the breath and the shift of weight stay. The arms hang as at .6 of the walk, 7 degrees further out, whatever somebody wears.
`-KerbsideFeet` in a tour logs head, chest and hands; `tools/unreal/shiver.py` reads it.

## Climbs

`FenceClimb`, `FenceUp`, `WallPullUp`, `FenceVault`, `JumpCatch` and `Land` have their own travel taken out
(`root: carried`): the lower foot stays at the body's feet, and the climb (docs/200-play.md) carries the body.

## Keys

In a move the walking keys do nothing. The body goes where the captured one went, so feet stay planted. A key held
where the move may be left ends it early. The same lock holds for the older acts (reload, throw, pick up, swing).

## Who fights back (`docs/city/fighters.mjs`, `server/live/play-fight.mjs`)

Why nobody did: the helper never passed on size or strength, so men and women decided alike (22 % and 21 % of 1,491
people), and one who did "hit back" was only a line of words and lost health. Now size, strength, age and temper give how
forward somebody is, how often they block or slip, and how many blows they stand. They walk up and strike or shove with
the same captured pairs. A friend from the same home may step in. A fight ends when they have had enough, have lost
you for 3.5 s, after 45 s, or when the police have you. Children are never struck and never fight.

## Taken down

`play.fight.takedown` names the officer. Two shots: the officer pulls you round by the elbow, then stands behind you
and cuffs you, your hands put behind your back. Nobody kneels: no take of an officer over somebody on the ground was
good enough. E, Space, Enter or a click skips. The police's own clock waits for it, nine seconds at most.

How far behind you the officer stands is worked out for the two bodies (`Behind`): at least 15 cm between chest and back.
Their palms are at your wrists, and your wrists come up and back to where those arms get to (`Hold`). A very tall officer
behind a very small person still has a forearm up to 8 cm in their own coat. The camera takes the side with nobody in the
way; who still stands there is not drawn for the shot. Nothing is written over the two shots, and no answer is taken.
`touch.py <moves.bin> <people> --cuffs` measures it.
