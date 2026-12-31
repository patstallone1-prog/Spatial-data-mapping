# Rooms joined into few models (Unreal, trial on one square, 30 December 2026)

A square's rooms came in as about 1,500 models, each with its own file, place in the map and materials. They are now joined per 62.5 m block and per kind of collision and drawing (`KerbsideJoin`, `tools/unreal/join_rooms.py`), with at most 60 materials each (Nanite's limit is 64). The first of each group's actors keeps its place and takes the joined model; the others go.

Before anything is saved, each joined model is compared with its pieces: triangles and area per material, outer box, collision and drawn triangles.

## Square -6:-2

| | Before | After |
|---|---|---|
| Room models | 1,474 | 48 |
| Middle of the square by day: waiting to load / all in | 605 / 5.7 s | 19 / 1.1 s |
| The same, by night | 605 / 4.3 s | 19 / 0.9 s |
| West edge by day | 594 / 27.9 s | 594 / 13.5 s |
| South edge by day | 505 / 32.2 s | 464 / 15.1 s |
| Peak memory, whole run | 17,313 MB | 17,597 MB |

"Waiting to load" and "all in" are the `Kerbside arrival` log line (`KerbsideLookAhead`), after a jump of over 100 m.

- The middle shows what joining does: the queue all but goes.
- The edges still load the unjoined squares beside them. At the west edge the queue was the same and the time still halved, so much of that gain is the state of the Mac (more battery, warmer caches), not the joining.
- **Memory did not fall.** It was 195 to 550 MB lower at the first thirteen stops and 15 to 305 MB higher at the last six.
- One run each way, the "before" with the plugin as it was before the play-test merge.
- The rooms look the same in the photos, by day and night.

## Squares -7:-2 and -6:-3 as well

3,735 room models became 120 (checked file by file: 3,615 gone, 100 changed, none added). The same route again:

| | None joined | One square | Three squares |
|---|---|---|---|
| West edge by day: waiting to load / all in | 594 / 27.9 s | 594 / 13.5 s | 321 / 11.8 s |
| South edge by day | 505 / 32.2 s | 464 / 15.1 s | 464 / 22.1 s |
| First shop by night | 1,154 / 39.6 s | 1,110 / 18.2 s | 157 / 6.5 s |
| West edge by night | 1,249 / 43.0 s | 1,169 / 39.7 s | 557 / 31.3 s |
| Middle by day | 605 / 5.7 s | 19 / 1.1 s | 19 / 2.5 s |
| Peak memory | 17,313 MB | 17,597 MB | 16,919 MB |

Memory was 0.1 to 1.0 GB lower than with none joined, at every stop. The rooms look the same.

## Why the third run drew fewer frames: the Mac was hot

It drew 32 to 57 frames a second where the second had drawn 60, with 20 ms on the render thread instead of 5. Not because of the rooms. The same four stops were recorded twice in one run (30 December, 07:28): the first shop gave 60.0 frames a second and, a minute later, 35.9. In both the render thread did the same things as often; the 34 functions called equally often each took about 2.4 times as long (half of them between 2.15 and 2.55). Nothing grew by itself. macOS's own heat level (`notifyutil -g com.apple.system.thermalpressurelevel`) stood at 2, "heavy", all through the stops, the fast one too; it had been 0 two minutes before. This Mac has no fan.

So: figures from one run on this Mac cannot be compared with another's unless both began cool and stood at the same picture step (`KerbsideQuality 4`). Counts (pieces waiting, passes, calls) can. The loading times of the third run were taken hot, so they are rather too long than too short.

## Good to know

- Saving the level deletes the files of actors that were taken up. A check must ask that none is left, not that it deleted them itself.
- Importing a square's rooms again takes the joined ones up with the rest (they keep the rooms' label), so the square is then joined anew.
- The furniture's solid boxes (docs/193) carry the rooms' label too and are left alone.
- The old room models stay in the project until the joining is settled.

## New rooms, 30 December in the afternoon

The three squares got new rooms and were joined again, with -4:-5 and -5:-5: 5,322 models became 189 in ten minutes, checked file by file (5,133
gone, 148 changed, none added). A square whose rooms come in anew must be joined anew; `KERBSIDE_TURN` gives each turn a folder of its own, so that an older copy of the map
still finds its models. All other squares follow, each after its new rooms are in.
