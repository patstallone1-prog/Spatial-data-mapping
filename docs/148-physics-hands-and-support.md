# 148 — Nothing floats, Jolt, and what your hands carry

## A room's things stand where they are

A house's furniture could be walked into and shifted, and small things and lamps hung in the air.

* **Fixed.** Every piece a room is fitted with is fixed (`userData.fixed`, `world-changes.mjs`
  `isPartOfRoom`). It is not pushed, tipped, or put in the books as moved; books that hold such
  moves from before are read without them.
* **Supported.** `docs/inferred-interiors/grounding.mjs` looks at the drawn triangles, not at the
  boxes the room was planned with, and sets each piece on, against or under what can hold it:

  | Piece | Goes |
  |---|---|
  | On a table, shelf, worktop | On the real top under it, its whole foot supported; moved along to a clear place if the plan put it over the edge |
  | On the wall | Against the wall's drawn face; a picture with no wall behind it goes to the nearest bare one, clear of doors, windows and furniture |
  | A ceiling lamp | Up to the ceiling; a pendant gets its cord |
  | With no support to be found | Left out |

  It runs a few milliseconds at a time after a room's models are in. Of 112 published homes: 1,360
  small things stood more than 2 cm in the air (27 cm at the middle one) and all 1,374 ceiling lamps
  hung free. Now none do, and 144 pieces of about 11,000 are left out.

## The camera indoors

Ours was held far behind and high with a wide lens, so a room was seen from outside its own walls.
Indoors it now has the reach, angles and lens Spawn's walker uses, stops at furniture as well as
at walls, and the first drag no longer jumps (modules 21 and 32).

## Jolt

[Jolt Physics](https://github.com/jrouwe/JoltPhysics) (MIT, its WebAssembly build, 1.1.2) takes over
the solver's work from Rapier. `physics-ring.mjs` asks a small interface; `physics-jolt.mjs` is Jolt
behind it. Both were run through the same interface and the same scenes:

| | Rapier 0.14 | Jolt 1.1.2 |
|---|---|---|
| Load | 48 ms | 31 ms |
| A step, 10 / 40 / 100 things falling in a pile | 0.38 / 0.42 / 0.60 ms | 0.01 / 0.07 / 0.31 ms |
| The longest step | 5.6 to 5.9 ms | 0.15 / 0.68 / 1.50 ms |
| Deepest one thing sinks into another | 16 / 23 / 29 cm | 2 / 4 / 4 cm |
| At rest after | 2.9 / 4.4 / 6.2 s | 3.0 / 3.8 / 4.6 s |
| A stack of ten 36 cm boxes (3.60 m) | 3.553 m, 5 cm out of line | 3.595 m, 7 cm out of line |
| A thin wall stops a throw at up to 40 m/s | yes | yes |
| Download | 765 KB | 882 KB |

**Jolt does:** things falling, sliding, tipping, stacking, being stood on and climbed.

**Kerbside's own stays:** what a meeting comes to (`bodies.mjs`: slides, tips, breaks, does not
budge), the walker's own collision, cars and traffic, being hit and knocked down (captured moves),
and what a crash does. Those are decided by rules a server can check, or are moves of a person; a
rigid-body solver has no better answer.

**New with it:** what you put down, drop or throw falls and comes to rest on what is really there: a
table, a step, a slope, the floor of a room (`view.mjs` `letGo`, the ring's `release`). Where it
lies goes in the city's books (`settle_item`), so everyone sees it there. The ground under the ring
is the ground's own shape where it is not level. The marker blocks that hovered over things are gone.

## What goes in the inventory

Only things of use: tools and clothes up to 5 kg, medicine, repair materials, and a short list
(`rules.json` `inventory`). 88 items of about 380.

Everything else is carried in your hands: food, groceries, grass, twigs, things for the home, and
whatever is too big. It is one load at a time: a thing, up to four of the same, or the bag a till
packed. To take up something else, put it down first (a click on the ground or on **Hands** on the
bar), eat it, throw it or give it.

* A till bags what fits in a bag. What does not is left by the shop's door.
* A bag is put down and picked up whole, with what is in it.
* While you carry something, the inventory's tools stay in it.
* Unpacking or taking apart something with several things in it leaves them at your feet, but one.
* Each thing says where it goes before you take it: "goes in your inventory" or "carried in your hands".
* Food you had in the inventory before this is in one bag in your hands. Nothing is lost.

## The stand-in shop room

A storefront has a flat stand-in room behind its glass (a counter, white stands with coloured boxes)
until the building's own rooms are built. In the attached region (the whole Marina in City mode) nothing
ever took it away, so it stood among the real furniture of any building with a shop front. It now goes
when the building's rooms come and returns when they go (`kbRoomsBackdrop`, module 26), whoever built them.
