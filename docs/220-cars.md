# 220. Cars: each its own, and what crashes leave on them

## Each car its own

`docs/city/cars.mjs` and `rules.json` (`vehicles`) hold one table: a car is its kind and its body, with a name, a price, a weight and how it
drives (top speed, push, power, brakes, grip, steering lock, how quick the wheel is). The price, the showroom, the phone, the
break-in and the driving (`KerbsideCarDrive.h`) all read it.

## A blow

Unreal has the walls, the poles and the bodies, so it feels the blow (`AKerbsideCar::Met`, `UKerbsideCarMarks::Blow`): one push between
the two by their weights and where they met, with 12 % coming back. Both go off as that leaves them, sliding and turning until the tires hold
again. The helper is told once (`crash`, `server/live/car-crashes.mjs`) and works out the rest (`docs/city/car-crash.mjs`):

- The energy that is lost, `½·m·v²·(1-e²)` with the reduced mass, goes into both bodies. Each crushes by its class's stiffness at that
  end (object catalogue, `mechanics.vehicles`), the same force on both.
- The other car is shoved and turned (`impact-motion.mjs`). From 7 m/s a traffic car is a wreck and stays; below that its driver
  stops, looks, and goes on.
- Money, the law and injuries go by the same book as on the page (`cmd_collision`).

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
