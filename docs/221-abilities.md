# Condition, attributes and skills (1 January 2027)

What the owner asked for: three bars and no more on the screen; attributes and skills that grow by doing, each with something
felt in play; small words that come and go; and a Health app that shows it all.

| | |
|---|---|
| numbers and words | `docs/city/rules.json` `abilities` |
| the rules, and the world that decides them | `docs/city/abilities.mjs` |
| what you do in Unreal, the breath, the words | `server/live/able.mjs` |
| the phone's Health | `server/live/phone-health.mjs` |
| the factors in Unreal | `KerbsideAble.h` |
| the figure | `KerbsidePolygon.h` |

## Three bars

- **Health**, as it was.
- **Stamina** is the breath: a sprint, a climb, hard swimming, a dive. A first sprint lasts three and a half minutes, as it did
  before; standing still it is back in under a minute. Out of it you cannot sprint; you never *walk* slower for it. It is kept by the
  helper, not in the save: after a restart you are fresh.
- **Energy** is what was called stamina before: food, drink and sleep. In the books it is still `vitals.stamina` (an old save and the
  page go on with it). Under 40 it leaves you less breath, under 15 no sprint and a slower walk, as before.

Under water there are about 80 seconds. Nearly out (`breath.rise_at`) you rise by yourself. It never costs health.

## Getting better

`gainOf` is the whole of it: work x how hard x how well x how new x how easy for you x what is left to learn x how much today x
lessons. So a high wall is worth more than a low one, the tenth time over the same one next to nothing, a day's hundredth basket
less than the first, and nothing ever stops altogether. `practise` adds it to the skill and to the attributes the skill feeds.

**Nobody can send "+1".** The world is told what was done (so many metres, a wall so high); `cmd_exert` holds it to what the
time since the last word allows. Work, kitchens, buyers and locks count by the world's own commands, as they succeed or fail.

Skills are never forgotten. An attribute unused for three days goes down a quarter of a point a day, never under six tenths
of the way to its best. Injuries and low energy make you do things less well (`formOf`, never under 0.78); what you know stays.

**The start is 1.3.0.** A new player has 20 in each attribute and 10 in each skill, and there every factor is exactly 1.
An old save keeps its strength and its energy, and begins a little further in cooking and service for the work it has done.

## Limits that are there for a reason

- Pace on foot x1.08 at the most: 3.5 m/s is where the police and the sound take it for a run.
- Walls 284 cm at the most. Sprint x1.2, bicycle x1.18: the streets load ahead of both.
- `pick_ease` x1.35 at the most: the grace at each edge of a stripe (58 to 104 ms by the price) becomes that much longer. With more, blind tapping would open the
  quickest locks (tests/city_break_in.test.mjs).

Unreal holds every factor to limits of its own as well (`FKerbsideFactors::From`).

## The figure

`figure` is a row any page of the phone can have: `{figure: {axes: [{id, name, value, on}], most}, text, sub, tint}`. The names are
laid out first and the figure is drawn as large as they leave room for (`Lay`), so none is cut or over another. Nought is a small
ring and not the very middle, so a beginner's dots can be told apart. `bar` (0 to 1) on any row draws one under its words.

## Left out, and why

- **Tennis** and other examples that are not in the game.
- **Leadership**: in Unreal nobody works for you.
- **Navigation, observation, investigation**: there is nothing to do with them.
- **Repair** as its own skill: of repairs only boarding up a window can be done by hand. That and a shop's hand work are *Handiwork*.
- Haggling over what you buy: on the phone there is nobody to talk to.

The web page's own bars are as they were.
