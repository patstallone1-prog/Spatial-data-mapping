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
5. Both halves run on one clock. Around the contact the arm is bent so that the fist is on the place it lands.
6. The helper is told 0.12 s before contact (`act: "blow"`). Hurt, law, witnesses and answers are its own.

Nobody in reach: a blow at the air, and the helper only looks for glass and cars.

For pictures: `Kerbside.Blow <you|they|down> [hit|hard|fall|behind|block|dodge] [move]` (not in a shipped build).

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
