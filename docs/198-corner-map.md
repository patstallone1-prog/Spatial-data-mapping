# 198 · The map in the corner

2026-12-30. The owner's ask:

> add a map in the bottom left a rectangle in the bottom corner expandable by dragging the corner upwards with your
> mouse up to double the standard size have it display anywhere you are actively navigating to, plus up to 3 landmarks of
> important spots around you changing as you drive unless you select one to lock on to it only display the route towards a
> spot you have selected for directions but make the other landmarks clickable by mouse to switch landmarks also count as
> any assets owned by you stores houses or vehicles left on the road.

## What it does

- A dark rectangle in the lower left corner, on foot and in a car. North is up, you are the blue arrow in the middle.
  The two bars (health with the cross, stamina with the walker) are in the same frame, side by side under the map.
- **Its upper right corner is pulled** with the mouse, from its standard size to twice that each way. Larger, it shows more
  of the city, not the same larger. The size is kept for the next time (`GameUserSettings.ini`, `[Kerbside.CornerMap]`).
- **Three places at most**: the chosen one, then what is yours (home, other homes and buildings, shops, cars left on the
  road), then the city's sights. While a sight is near, two at most are yours, so that one changes as you go. A place off
  the map stands at its edge with a point towards it.
- **A click chooses a place**: the blue line goes there and it stays. A click on another switches, one on the chosen place
  lets go. Without a chosen place there is no line.
- **The mouse** is freed with Esc, as for everything else (in a car too); the line at the map's foot says so. No new key.
- It is not there indoors, in court, under a card, with the phone out, in a game of basketball and under the card of the
  keys. While a lock is being broken it is at most its standard size.
- What is said and asked at the foot of the screen stands beside the map where it would lie on it.

## One way, whoever sets it off

There is one route in the game, the phone's `Guide` (`server/live/phone-maps.mjs`). A click on the map starts or stops it,
as "Show me the way" on the phone does, so the map shows what the phone was asked for and the other way round. The phone's
Maps draws that same line now (`Guide.ahead`) on its first page and on the place's own; it drew one worked out beside it.
The words at the head of the screen ("Turn right onto ...") are shown in a car too: they were on foot only.

The line begins where you are and ends where the place is (`trimmed`), not at the next corner behind you.

**The words are the drawn line's** (`server/live/way-words.mjs`). They said "Turn sharp left now" for a home ahead on the right:
the few metres from the walk down to the street counted as the way you came. Now those metres have no turn of their own; far
from a corner its side is the line's own bend, and at a corner, or until you have once faced along the way, it is the side on
which the line goes on from the way you face. Small jogs, and the last ten metres to a door, are no turns; a way that comes back
beside itself is "Turn round". `tests/live_way_words.test.mjs` compares words and arrow with the drawn line at random starts,
facings and goals in the real city, on foot and in a car, and all the way along some of them.

## Where things are

| File | What |
|---|---|
| `server/live/corner-map.mjs` | the marks, the choice, which streets and which way, in what numbers |
| `server/live/way-words.mjs` | the next turn, out of the drawn line |
| `server/live/landmarks.mjs` | the sights by the game's own names, and `chooseMarks`: which three, held on to |
| `KerbsideCornerMap.h/.cpp` | the picture, the mouse on it, its size |
| `KerbsideMapPicture.h/.cpp` | how a map is drawn: streets, way, pins, names. The phone's Maps uses it too |
| `KerbsidePen.h` | the phone's pen, now for both |
| `tools/unreal/corner_map_pictures.mjs` | pictures of it without Unreal, from the real rules |
| `tests/live_corner_map.test.mjs`, `Kerbside.World.CornerMap` | tests |

The streets are the city's own network, the one the cars drive on. No map service is asked for anything.

## What it costs

- The snapshot carries the marks and two numbers, about 430 bytes. Streets (3 to 7 KB, up to 20 KB pulled out in a car) and
  the way are asked for only when their number has changed: every 70 m or so on foot, 150 m in a car.
- The marks are chosen twice a second; 0.02 ms a snapshot, measured on the Marina.
- In Unreal the streets and the way are one list of triangles, kept, and laid again only when you have moved a third of a
  pixel, or something else has changed. No render target. Hidden, nothing is drawn and nothing asked for.

## No flicker

A place that is shown counts as nearer than it is (`KEEP` 0.72 of the way, less 25 m). Another must be clearly nearer to
take its place. Two sights are not shown within 90 m of each other. In a car the places are looked for 5 s ahead, 90 m at most.

## Known

- A sight is reached at a distance of its own (`near`, 18 to 70 m), for its middle is inside a building or a lawn.
- Lakes, parks and the bay are not drawn: streets only.
