# Tests of one corner load one corner (Unreal)

The owner, 30 December 2026: fewer and larger tests, and tests that load only the part of the city they need.

`-KerbsideSmall=<metres>` after look.sh's own arguments (`KerbsideSmall.cpp`), for example `-KerbsideSmall=80`:

- squares are read only so far from where the player is (a tour's stop); rooms by the same share of their own ring; 40 m at the least;
- nothing is made ready ahead, in view or behind;
- the far stand-ins are never read, the far city is taken out: past the edge there is sky;
- people have bodies no further off than that, and fewer of them;
- a tour begins 6 s after the start, once its squares are in, not after a fixed minute.

That minute was the largest single part of a start: on 30 December everything was in 75 s after the program began, and the first
stop came at 135 s. A run of the whole city can pass `-KerbsideShotsAfter=15` for the same.

**Not for** pictures of far streets or of the bay, nor for judging loading, memory or how fast the city runs. Those keep the whole city.

Every run says once in the log `Kerbside start: all in <s> after the program began, <MB> held; small, 80 m` (or `the whole city`).

## Measured

Not yet: it is measured once, in the next run that is needed anyway.
