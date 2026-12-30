# 167: what happens to the player, in Unreal

Unreal drew the city's people and cars, but nothing in it could happen to you. Nobody answered,
nobody called the police, no ambulance came, no court sat, and it was silent. All of that is the
page's own code, so it is not written twice: the live sidecar runs it, and Unreal shows it.

| Part | The page's code, run by `server/live/play.mjs` | Shown by |
|---|---|---|
| Police: crimes seen, units sent, the arrest, custody | `docs/city/police.mjs` | `AKerbsideLiveCity` (officers, patrol car), `AKerbsideWalker::BeHeld` (you) |
| Ambulance, paramedics, stretcher, tow truck | `crash-scene.mjs` | the same, and `play.boxes` for doors, stretcher and light bars |
| A hearing: summons, courtroom, jury, verdict | `court-session.mjs`, `courthouse.mjs` | `/Game/KerbsideRuntime/Court`, stood where the sidecar says |
| Talking by picked words, phone calls, chatter | `talk-bar.mjs`, `npc-script.json` | `AKerbsidePlay` draws the line and the words; keys 1 to 6 pick one |
| The phone: Messages, Maps, Jobs, Shop, Home & things, Money, Legal, To do, Help & sound | `server/live/phone.mjs` and its pages (`phone-maps`, `phone-shop`, `phone-things`, `phone-work`) over the streets, threads, shops and books | `AKerbsidePlay::DrawPhone`, pictures from `KerbsideIconList.h`; `T` takes it out and puts it away, its buttons are clicked |
| Voices | packs in the store | `GET /voice?n=` gives a line's samples; the jaw follows `mouth` |
| Sound | `soundscape.mjs`, `sound-levels.mjs` | sound waves imported from the same masters, same gains and fades |
| Punching, taking a parked car, buses | `hits`, `strike_vehicle`, `board` | `X`, `Enter`, `AKerbsideCar` |

Money, records, cases and fines are the same economy as before (`server/live/economy.mjs`).

## The wire

`GET /live?frame=ue` has a `play` part (its fields are at the top of `play.mjs`). What the player
does goes to `POST /command` as `{"act": …}`: `pick`, `punch`, `car`, `out`, `ride`, `hear`, `self`,
`room`, `phone`. Being held is a pose and a place: while `play.you.hold` is set, Unreal's controls are off
and the walker stands where the sidecar puts it. `place.n` counts the placings, so one missed answer
does not move you twice.

## The mouse, and walking

The mouse looks about. **Escape** frees it: a pointer shows, and what can be clicked is a button (`AKerbsideHUD`,
`KerbsidePhone.cpp`): the phone, the words you can answer with, and anyone within four and a half metres, who
shows "Talk". A click on anything that is not a button, or Escape again, goes back to looking about and puts the
phone away. `T` opens the phone and frees the mouse with it. Until 24 December any click took the mouse back, so
nothing could be pressed.

`W` `A` `S` `D` walk the way you are looking (`LookWay`, `TurnTo`): before, `W` went where the body faced and
`A` and `D` turned it on the spot. The arrow keys still steer as the app's do.

`Kerbside.Phone`, `Kerbside.Click` and `Kerbside.Type` in the console do the same for a picture tour.

## The phone

What can be pressed is a white card with an arrow, or a button that stands up a little; what is only read lies flat.
A press goes down at once, shows dots while the city works, then a tick or the reason (`AskPhone`). Every press has
a number and its answer is the page itself, so a page from before the press is not shown again (`IsPageFor`). A page
is told whole for a second after it changes and then only that it is the same (`phoneTold`).

In Maps the search line is typed in: until Escape or a press elsewhere the keys are the phone's (`PhoneKeyDown`),
and nobody walks. "Show me the way" puts the phone away and leaves the next turn at the head of the screen and a pin
at the place (`Guide`, `DrawWay`). A car bought in the Shop is stood at the kerb near you (`own-cars.mjs`). Other
systems open a page with `openPhone(play, {app, ...})`.

## Imported once

`tools/unreal/play_setup.py`, called by `setup_world.py`:

```sh
node tools/unreal/export_court.mjs build/unreal-court      # the courthouse, a file a material
ln -s /path/to/sounds/masters build/unreal-sounds          # tools/sounds/build_sounds.py's masters
node tools/unreal/build_crowd_outfits.mjs build/unreal-crowd/src/<build>/ build/unreal-crowd --per-sex 12
```

- Sounds are asked for by name, and so are the courthouse and the people's extra clips. No map leads
  the cook to them, so `play_setup.py` lists their folders in `DefaultGame.ini`
  (`DirectoriesToAlwaysCook`). Without that the packaged app would be silent and nobody would sit.
- The people have 28 more clips (`ACTS`) and three uniforms: police, paramedic, judge.

## Checks

- `tests/live_play.test.mjs`: police, crash, talk, sounds and voices, headless.
- The whole of it on the real economy: three punches, a patrol car in 3.6 s, cuffs, custody,
  a summons, a hearing of 20 beats, a verdict.
- `tests/test_unreal_play.py`, and `Kerbside.World.TakenCar` and `Kerbside.World.Acts` in Unreal.

## Cars: wheels and lettering

`tools/unreal/car_wheels.mjs` cuts each car's wheels out of its model with the page's own finder
(`wheelRig`) as the models are unpacked: an axle at the back, one wheel each side at the front, with
the hub each turns about. The game rolls them as far as the car really goes and steers the front
pair by the turn it is taking (`AKerbsideLiveCity::WheelTurn`, `SteerFor`), within 60 m; your own car
by its steering. Within 26 m a car has its number plates (the sidecar's own number for it, on the
spots the page finds), a cab its roof sign, and a bus its route and where it is going.

## Not in Unreal yet

- Drivers seen in cars: a car's glass is solid and dark here, as Nanite cannot draw it otherwise.
- Bicycles being ridden: nobody in the crowd has a riding pose, so those are left out, not drawn empty.
- Dogs and birds.
- Being led to an address step by step (the map shows where it is).
