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

## Good to know

- Saving the level deletes the files of actors that were taken up. A check must ask that none is left, not that it deleted them itself.
- Importing a square's rooms again takes the joined ones up with the rest (they keep the rooms' label), so the square is then joined anew.
- The furniture's solid boxes (docs/193) carry the rooms' label too and are left alone.
- The old room models stay in the project until the joining is settled.
