# 158. What the buildings hide is not drawn

Down in a street, everything in front of the camera was drawn: this street, and every one behind the
houses, then painted over. `docs/sight.mjs` leaves out what is wholly behind buildings.

In order, each test only for what passed the one before:

1. **What is loaded** at all: the detailed district round you, the simple city beyond it (the tile
   tree), nothing rebuilt by looking round.
2. **What is near enough** for its size: the distance rules of module 27.
3. **What is in the camera's view**: three's own test.
4. **What is not behind buildings**: the new one.

## The skyline

Round where you stand, in 2,048 directions, how high the buildings rise: once for those within 12 m,
once within 20 m, and so on to 400 m. Something is hidden if, in every direction it takes up, the
buildings nearer than it stand higher than its top.

* **Turning costs nothing and shows nothing late.** The skyline is of a place, not of a view.
* **Walking** remakes it every 0.6 m, a part a frame. Each holds for 1.6 m round its place, so the old
  one is still true while the next is made.
* **It errs toward drawing.** A building counts 0.7 m lower than it is. It hides only what is beyond
  the whole of it, so its own rooms and front are never hidden by it. A shop with glass on two sides
  hides nothing. What cannot be told is drawn.
* **Only the main camera.** Shadows and the light off the street are still made from everything.
* **Nothing is let go.** A hidden street is there the moment it can be seen.

`?sight=0` turns it off; `kerbsideSight.stats` says what it left out.
`tools/dev/sight_check.js` draws the city twice from places round you, with and without it, and
counts the pixels that differ.
