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
| 7 sweep | yes, tested | yes: the broom in both hands, the litter to a heap (its angle was set right after the pictures: the head stays on the ground) |
| 14 unload | yes, tested | yes: lifted at the van, carried, set down by the door |
| 12 board | yes, tested | yes: nine boards, first to last, and paid |
| 6 windows | yes, tested | yes: the sponge on the glass, and the dirt off where it goes |
| 2 wash the car | yes, tested | seen, not passed: not offered (below) |
| 1, 3 | drafted, not in the tree | no: rows, not offered |
| the rest | rows, not offered | no |

### What washing a car needs

The rules, the film of dirt and the pay all work. The move does not: `WashWindow` is a wall washed at head height, so
beside a car the sponge goes through the air above the bonnet. It wants a captured wipe bent forward over a low
surface (or that clip with the hand placed by IK), the hand put on the car's own surface where you point (a trace
against the car, as the camera does), and the person bent till the arm reaches. Then `wash_car` is `built: true`.

## Sources

The moves come from motion capture: the project's own takes and the CMU Graphics Lab Motion Capture Database
(mocap.cs.cmu.edu), put on the project's skeleton by `tools/unreal/work_moves.py`. The models' licences are in
`unreal/assets/work/LICENCES.json`.

## Finding work, and why `R` does nothing (play test, 29 December 2026)

- `server/live/jobs.mjs` is the list of places that take you on: the shops whose door opens in Unreal
  (`server/live/shop-doors.json`, made from the tiles' door files by `tools/unreal/shop_doors.mjs`) and whose
  trade a player may have, by the rules and by the world's own record of the place. The phone, the pop-up at a
  door and the line on the pavement ("Hiring: Server, 21 an hour. Ask at the counter") all ask it.
- Asked for from afar, a job marks the way there with the gold arrow; at an arrow out of sight, the edge of the
  picture and the words say which way to turn.
- There is one line for `R`, and it says whether it is held or tapped (`how` in the prompt). With nothing to do
  a press says why, and the nearest thing there is.
- In a restaurant the shift is the pavement, the window and the rubbish. The kitchen's own game is on the web page only.
- `X` is `server/live/play-blows.mjs`: a punch, or a swing of what is held, at a person, a window or a standing car.
- The keys are listed once, in `KerbsideKeys.h`; the help card draws them and `server/live/keys.mjs` reads them for
  the phone. `tests/live_keys.test.mjs` fails when the plugin reads a key that is not there.
