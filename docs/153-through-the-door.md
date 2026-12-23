# 153. Through the door

The owner, 2026-12-22: "Add animations for entrance and exit. The player will need to first turn
towards the door they are going through, then walk through, stopping to open it when within arm's
length, and finally close the door when inside. If a door is open you should also be able to walk
the character through; currently there's a glitch that stops you."

## The glitch: why an open door stopped you

Two things in the page know where a building is.

* Its **walls** (`wallSegmentsNear`, module 23): lines, with a gap where a door stands open. These
  were right.
* Its **outline**, asked three ways each step: does this step cross it (`firstBuildingCollision`),
  is the body in it (`walkerFootprintBlocked`), is the walker inside a building they never went into
  (`keepWalkerOutside`, which puts them back on the pavement). These took the whole outline for
  solid, doorways too, unless the house was the one *entered*, and only Enter ever set that.

So the wall had a hole in it and the outline did not. Measured in the real page before any change,
with the door wide open (1.49 rad), no wall within reach and the up arrow held: the walker stopped
0.38 m short of the door at 2031 Chestnut and 0.36 m short of a house's. The same outline also kept
you out of the shallow alcoves most Marina doors stand in, so the door itself was out of reach.

You met it often because Enter could leave a door standing open with you outside: it swung the door,
waited eight seconds for the rooms, gave up, and left the door open.

**The fix** is one rule asked everywhere the outline is asked, `openDoorwayAt` (module 24): the strip
between the jambs of a door that is open, from just before the wall to just past the leaf, is a way
through. Only once the leaf is out of the way, and only where there is a room behind it. Stepping
past the leaf makes the house the one you are in (`passDoorway`), the same as Enter does. An alcove
is walked into, up to its door. A shut door, the wall beside an open one, and a door with nothing
behind it are as solid as they were.

A door with no rooms behind it and no shop used to swing open on nothing. It now says it is locked.

### Two more things in the way

Found by walking up to the same doors once their rooms were in.

* **Furniture across the doorway.** Most houses are drawn from a stored layout, furnished without
  knowing where the page cuts the front door or how far back its alcove sets it. At 2031 Chestnut a
  sofa and a side table stood right across the alcove, behind the wall, so the walker stopped at the
  pavement against something nobody could see. `clearTheWayIn` (module 23) now leaves out of the
  drawn house whatever stands in the alcove or in the first 1.5 m past the leaf, with whatever stood
  on it. Rugs stay. A house someone furnished by hand is left as they had it.
* **Doors hung above the pavement.** Where a floor is a little over the street, the rooms are brought
  down to street level. The door was not: its leaf was still hung at the floor's old height, 1.3 m
  up at 2031 Chestnut, with a gap under it and its handle over the walker's head. It now comes down
  with the rooms.

A designed shop front also drew its door where the picture had it, up to several metres from the
doorway the page cut. The page's door is now moved to the drawn one (`doorsToDrawnFront`).

## Going through a door

Enter at a door (a house, a flat, a shop, a restaurant, in or out):

1. **Turn** to it, stepping round on the spot, no faster than a person turns.
2. **Walk** up to arm's length, by the mouth of its alcove or the foot of its steps if it has them.
3. **Stop and reach** for the handle, with the hand on the handle's side.
4. **Open** it. Going in, the leaf goes ahead of the hand and you follow it. Coming out, you pull it
   toward you and step back out of its way.
5. **Walk through.** If the rooms are still loading you stand at the open door until they are in.
6. **Turn back, take the handle and shut it**, then turn to go on your way; going in, a step or two
   on into the room, so that the view has room behind you.

The walker is never moved except by a step, and a step is stopped by whatever stops anyone. The leaf
has one angle, and the hand is put on that leaf in the same frame, so they cannot come apart. Every
frame is worked out from where the walker really is and how much time has gone, so it is the same at
4 frames a second as at 60.

* **Something in the hand:** the free hand is used; with both full, an elbow.
* **An arrow pressed** gives the walker straight back, where they stand. Arrows already down when it
  starts do not count until let go. The leaf shuts by itself if they are clear of it, or stays open.
* **Cars, falls, arrests** and anything else that takes the body stop it the same way.
* **By hand:** an open door can be walked through both ways. It does not shut itself.
* **No new keys.**

## Where it is

* `docs/city/through-door.mjs`: the sequence, as plain numbers in the door's own frame.
* `docs/city/door-walk.mjs`: joins it to the walker, the leaf, the view and the arm.
* `docs/city/view.mjs`: `walkIn`, `walkOut`, `throughDoor`, `walkedInto`; which hands are free.
* Module 24: `openDoorwayAt`, `passDoorway`, `doorPassage`, and `swingFrontLeaf`.
* `docs/storefront-renderer.mjs`: notes which of a shop front's vertices are its door
  (`doorLeaves`). The drawn doors of designed shop fronts were one solid piece with the front and
  never opened. The leaf's own vertices are now turned where they are, so there is nothing more to
  draw and no new material.
* `tests/through_door.test.mjs`.

## Seen in the real page, and what is left

Seen at midday, at 4 to 14 frames a second, before the last three changes below: in and out at 2031
Chestnut and at a house, and in and out of a restaurant's room with the front's own drawn door
swinging; an arrow stopping it part way; and an open door walked through by hand, in and out, at the
first two. By hand into the restaurant was not shown: the check was spoilt there.

Tested only by the node tests, not yet looked at in the page: the step on into the room; a shut leaf
stopping the view as soon as it is shut (the view had slipped out through it for a moment); the view
turning to the side of the door that has room; and a held back arrow no longer setting you walking
out after you stop half way into a shop's room.

Not looked at: something in the hand, the elbow, sliding doors, doors up a flight of steps, a shop
front with its own fitted rooms, other players' view of it.

What is left:

* Of 63 designed fronts near Chestnut, 41 have their drawn door in the page's doorway. Nine have no
  drawn door near, and 13 have one 0.3 to 11 m off.
  There the doorway works but the drawn door does not swing.
* In the restaurant's room the view was too close to see the walker. The change above is meant to
  mend it.
* The rate the walk clip is played at (`WALK_CLIP_MS`) is a guess: the feet may slide a little.
* In the headset the old way in is kept.
