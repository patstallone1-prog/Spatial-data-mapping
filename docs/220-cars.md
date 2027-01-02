# 220. Cars: each its own, and what crashes leave on them

## Each car its own

`docs/city/cars.mjs` and `rules.json` (`vehicles`) hold one table: a car is its kind and its body, with a name, a price, a weight and how it
drives (top speed, push, power, brakes, grip, steering lock, how quick the wheel is). The price, the showroom, the phone, the
break-in and the driving (`KerbsideCarDrive.h`) all read it.

## On its tires

`KerbsideCarHandling.h/.cpp` (pure; 2 January 2027, the owner: "raise the base turn quickness so you can hit sharper turns when moving at speed but
also drift lose traction like a real car"). Two axles. Each holds by how far its tires are turned out of the way they go: more up to 7 degrees,
less past that. What an axle can hold is its share of the weight (`nose`), which moves back on the gas and forward on the brake by how high it lies
(`high`), and what it uses to push (`back`: which wheels) or brake it has not got for the bend. What comes of it:

- Front wheels that pull run wide; back wheels that push come round on the gas, a strong car's 20 to 40 degrees out, held there by the gas and the wheel.
- The brake into a bend brings the back out a little, in a high, short car more.
- The space bar locks the back wheels: at 40 mph with the wheel over a family car is 50 degrees round after 0.8 s, and its nose up to 75 degrees out of its way
  a moment later. Steered the other way, off the gas, it is straight again a second and a half after the hand brake is let go; a pickup takes
  longer. To stop, use the brake: the hand brake takes twice as far.
- The front wheels follow a slide by themselves, as they do with the hands off the wheel (`Catch`), and the rest is yours.

A blow is the same thing: how it leaves a car is its speed, its slide and its turning, and the tires take it from there. Below a jog the wheels roll where they point.
The law is stepped in 4 ms, so it is the same at 20 and at 60 frames a second. `tests/test_unreal_car_handling.py` builds that file and drives every car of
the table. A quarter turn by the key alone, up to 1.4.0 and now (the radius it went round by; seconds from the key; cones 18 m apart):

| | 25 mph | 40 mph | 55 mph | cones |
|---|---|---|---|---|
| Ashby (family) | 16.7 → 11.3 m, 2.9 → 1.8 s | 41 → 29 m, 4.4 → 2.8 s | 74 → 52 m, 5.9 → 3.8 s | 30 → 40 mph |
| Kitsu GT (sport, front wheels) | 13.7 → 8.8 m, 2.2 → 1.4 s | 34 → 22 m, 3.5 → 2.2 s | 61 → 41 m, 4.6 → 2.9 s | 35 → 44 mph |
| Corrente (sport, back wheels) | 12.1 → 8.2 m, 1.9 → 1.3 s | 30 → 20 m, 3.0 → 1.9 s | 54 → 37 m, 4.0 → 2.6 s | 39 → 44 mph |
| Stockman (pickup) | 18.7 → 13.4 m, 3.3 → 2.2 s | 46 → 34 m, 5.1 → 3.4 s | 83 → 61 m, 6.8 → 4.5 s | 28 → 36 mph |
| Drayman (box truck) | 21.3 → 17.3 m, 3.9 → 2.8 s | 52 → 42 m, 6.0 → 4.3 s | 93 → 77 m, 8.0 → 5.7 s | 24 → 30 mph |

The body leans on its springs, its wheels do not; the front wheels are drawn where they point, and the tires are heard while they slide.

## A blow

Unreal has the walls, the poles and the bodies, so it feels the blow (`AKerbsideCar::Met`, `UKerbsideCarMarks::Blow`): one push between
the two by their weights and where they met, with 12 % coming back. Both go off as that leaves them, sliding and turning until the tires hold
again. The helper is told once (`crash`, `server/live/car-crashes.mjs`) and works out the rest (`docs/city/car-crash.mjs`):

- The energy that is lost, `½·m·v²·(1-e²)` with the reduced mass, goes into both bodies. Each crushes by its class's stiffness at that
  end (object catalogue, `mechanics.vehicles`), the same force on both.
- The other car is shoved and turned (`impact-motion.mjs`). From 7 m/s a traffic car is a wreck and stays; below that its driver
  stops, looks, and goes on.
- Money, the law and injuries go by the same book as on the page (`cmd_collision`).

## As it happens

The blow is felt in Unreal, so what it does is worked out there, in the same tick: `KerbsideCarCrush.cpp` is the helper's law over again (the crush from both
stiffnesses, marks, glass, scrapes, and the row the drawing reads). The metal goes in over .1 to .28 s, as long as it takes to come that far at that speed,
quick at first; a pane goes half way. While it does, the car is drawn as far ahead as the metal has given, so its crushed end stays on what it met, and comes
off it after. The sound is played in that tick as well. The helper still decides and keeps the books; its answer replaces what was worked out once all of it is
in, and is the same: `tests/test_unreal_car_crush.py` puts 480 blows to both and compares every place of every row (2 mm). If it never answers, four seconds on
the car goes back to what the helper has. A blow by something with no body in the table (a bicycle) waits for the helper as before.

## What is kept

`damage.marks` on the car's record, in the model's own frame (m, x right, y up, z to the rear): dents, scrapes and bullet holes, at most 12, 10
and 24 of them; two that lie together are made one. They are in the save with the car. A car of the city keeps its own in the city's
record, a patrol car or ambulance only while the game runs.

## How it is drawn

`docs/city/car-dents.mjs` turns the marks into a lattice of 12 × 8 × 24 places: how far the body has gone there and how much the sheet is
shortened. The wheels and the people are kept clear of. Packed with the scrapes, holes and broken panes it is one line of 288 × 9 places.
The game keeps 24 such lines in one picture (about half a megabyte for all cars together).

A damaged car's parts wear the `_Hurt` twins of their own materials (`tools/unreal/car_damage_setup.py`), which bend it in the vertex
shader and show primer, steel, cracks, missing glass, broken lamps and holes. The looks are in one text, `tools/unreal/car_damage.hlsl`.
Sheet metal is folded, not rippled: two sets of straight creases that cross, two to four folds on a hood, flat between, the hood up in
its middle, and nothing behind what was crushed. A slight blow (its deepest dent under 13 cm) folds nothing.
A car as new is drawn as before, and no mesh is rebuilt. Bodies are cut finer when they are unpacked for Unreal
(`docs/city/car-splits.mjs`): a van's side was a handful of triangles, and could not be dented. The ends, which fold, are
cut finer than the middle; all eleven cars together go from 617,000 to 1,327,000 triangles.

To look at it without Unreal: `node tools/dev/car_damage.mjs --out build/cars/dmg --cases nudge,wall,pole,side,rear,shot --ids civic`.

For pictures of a crash there is `KerbsideRam.cpp` (never in the shipped game): `Kerbside.Ram sonata 30 wall 20` puts you in a car at 30 mph with a wall 20 m ahead, and
`Kerbside.BlowShots <folder> <name>` takes pictures 0, 50, 100, 200 and 400 ms after the blow. Its cars are unknown to the helper: what they show is Unreal's own work.

## A whole car to begin with

The models come from several makers, and `tools/unreal/unpack_models.mjs` mends for Unreal what is wrong with them (the files the page draws are as they
were). Found on 2 January 2027, each on more than one car:

- **See-through arches** (the Sonata, the van). A dark box as wide as the wheel stood behind it; the Sonata's arch is a third wider, and the street behind made its
  rear bumper look cut away. Each arch now has a well of its own shape, and what stands in it is dark (`car_wells.mjs`).
- **Sheets inside out** (the sports car's and others' right wheels, the GLK's tires and mirrors). Unreal draws all but the paint from one side. The car is looked at from all
  round, and what shows its back is turned over or gets a second sheet (`car_sides.mjs`).
- **Ragged lamps** (the Jeep, the small car, the sports car, the GLK's tail). The lamps we put on were coarse squares with pieces missing at their edges, over the Jeep's round ones, and on
  two of them the body came through. They are now laid on with eight times the places, over the highest of what is under each, with a smooth outline; the Jeep's is made of its own picture (`car_lamps.mjs`).
- **Ragged dark places** (the Jeep's windows, mirrors and grille). Its picture keeps how much is paint in the see-through channel, and the step from WebP to PNG multiplied every color by
  that. It goes through `sharp` now, untouched.
- **Odd bits** (`car_bits.mjs`): two police marker lamps on the sports car's roof are off it, and the bar in the Sonata's left rear door is black, where it stood in the window as a pale triangle.
- **Torn wheels** (the GLK, the Sonata). They came so thinned that the tires had gaps; the makers' files are not kept. They get a wheel of our sports car and our small car (`car_rims.mjs`).

To look at a car's file without Unreal: `node tools/unreal/car_look.mjs --out cars.jpg --views fl,rr,l,r build/unreal-models/*-full.glb`; what Unreal would leave out is magenta. `tests/car_whole.test.mjs`
finds all but the last in any of the eleven.

## What it does to the car, and the repair

`ailsOf`: less top speed and pull with the damage, a pull to the side that was hit, smoke from a badly crushed front.

At a repair shop the shop's menu has **Car repair** first: one line for each of your cars that is not brand new, with what it
costs by part. It rises with the damage and with the car's value (`vehicles.repair`). Paid, the car is as new: body, paint, glass and
how it drives. The repair-bay game (docs for the workshop) is as it was.

## Where it comes from

The way of bending a body (a lattice of displacements, each blow pressed into it, relaxed, and folds from how much the sheet is shortened)
is that of **Open Road** by Daran Jacquet, <https://github.com/daranjacquet/open-road>, MIT (`src/damage/Deformer.ts`). The code here is
written anew after it; its licence is in the app's `licences/SOURCES.txt` (`tools/unreal/bundle_helper.mjs`). The damage projects for
Unreal that were found are paid plugins, or a school project for Unreal 4.20 made mostly of assets; none was used.

## Cars are solid

On 1 January 2027 a car driven into a parked one with the foot down went through it. Two faults together: the helper counted a second shove from
where the first had already drawn the car, so it jumped back (onto yours); and a car that already stood in something was let go of by the sweep,
for which the engine only says "begun inside" when you go further in. 1.3.0 had the second one: cars that stand were solid (they were never
shoved), but one that drove into you, or met you head on, was driven through.

Now one law keeps cars apart, and nothing else does: `KerbsideCarContact.h/.cpp`, pure, boxes seen from above. Your car goes on a hand's breadth at a
time; each car it meets is struck by its weight, and it stands clear of it. Leant on, a car stays where its tires hold it; pushed harder it slides, and
a heavy car shoves a light one further. The engine's sweeps are left for walls, poles and the street. A pushed car is Unreal's to place (`FKerbsideLoose`):
it slides against walls and into other cars, the helper is told as it goes (`shoved`), and has it back once both have it in the same place. One that stands never
leaps back. A second car of yours is run into like any other: it keeps its dents in the books (`collision`, `second`) and stands where it was pushed until
the game is closed; after that it is at its parking place again. Caught up with again in the same crash, you are told once.

`tests/test_unreal_car_contact.py` builds that very file without the engine and drives it tick by tick: parked, standing, driving and left cars; from
the front, behind, the side and over a corner, and one that runs into you; 15, 30, 60 mph; 20, 30, 60 frames a second; three weights either way; foot down for
six seconds. At the end of no tick are two cars more than 3 cm in each other. The laws before it, put through the same, fail.

## Ready before the first crash

The first damaged car used to stop the picture for up to 0.8 s at a time: the twins were read from disk in that frame, and the
graphics' drawing programs for them were made when they were first drawn. The engine makes such programs ahead by itself only in the
packed game (never in an editor build), and there a part whose program is not ready is left out of the picture until it is: the
bodywork would have been missing at the very moment of a crash. So `UKerbsideCarMarks::Ready` reads the twins as the city begins and
stands one part with each of them before the camera for four seconds, the whole car a millimeter long: under a pixel. The log says
"Kerbside car damage: N looks made ready".
