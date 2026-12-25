# 177. The work button (`R`)

`R` names a real piece of work, only where it can be done, and says what is missing ("needs a hammer"). The table of
acts and why some have no button: docs/171, section 2.

## Where it is

| Part | File |
|---|---|
| The acts: place, tool, play, result, trades | `docs/city/work-acts.mjs` (`ACTS`) |
| The rules: when it is due, how fast a piece can go, what comes of it, pay | the same file, world command `work` |
| Where the work lies about you, what `R` offers, loads, shifts at a till | `server/live/play-work.mjs` |
| Dirt, water and paint that change where you point | `server/live/work-films.mjs` |
| Tools in the hand, things on the ground, the beat, films, hose and line | `KerbsideWork.cpp` |
| Models, moves and film materials brought into Unreal | `tools/unreal/work_setup.py` |

## How it plays

- **hold**: goes on while `R` is down and waits when you let go. **beat**: tap on the mark. **carry**: lift, walk, set
  down. **aim**: hold and point.
- At a shop's till with nothing to pay, `R` starts a shift there; with no task under way it ends it. The shift hands
  out acts of that trade, lends the tool, and shows the way to the next one.
- The world keeps the pace: a piece told of too soon does not count, and walking off ends it.
- Off a shift you use your own tools. Boarding up a window pays, unless you broke it.
- The hose and the fishing line are to be Unreal's own cable, between two real things, while the act is on.

- With several pieces of work in reach, `R` offers the nearest you have the tools for. Nobody passing starts to talk
  to you while you work, or stand at work you could do; you can still talk to them.
- With nothing offered `R` does nothing, but for loading a pistol in your hand that is not full.

## Built

| Act | Rules and sidecar | Seen in Unreal, 25 December |
|---|---|---|
| 13 stock | yes, tested | yes: the hands at the shelf, and it is full |
| 9 litter, 10 rubbish | yes, tested | yes: the bag filled, carried and left at the kerb |
| 7 sweep | yes, tested | the move and the heap; not yet with the broom in the hands |
| 14 unload | yes, tested | the box carried and set down three times; not yet the lift from the side |
| 12 board | yes, tested | not yet, first to last |
| 1, 2, 3, 6 | drafted and tested, not in the tree | no: rows, not offered |
| the rest | rows, not offered | no |

## Sources

The moves come from motion capture: the project's own takes and the CMU Graphics Lab Motion Capture Database
(mocap.cs.cmu.edu), put on the project's skeleton by `tools/unreal/work_moves.py`. The models' licences are in
`unreal/assets/work/LICENCES.json`.
