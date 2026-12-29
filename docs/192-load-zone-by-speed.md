# The load zone by speed (Unreal)

The city is read in squares of 125 m, within 200 m of the player, and four seconds ahead of them in a circle. A car goes
31 m/s at most and brakes by itself when the ground 94 m ahead (its way to a stand at that speed) is not in. Four
seconds and a circle left some three seconds to read a square in, with the squares to the sides asked for as well.

**In a car none of it had ever worked.** The way ahead goes by the pawn's `GetVelocity()`, and Unreal answers nought for a pawn
without a movement component, which the player's car (`AKerbsideCar`) is. So a car read only the ring round it. `Moving()`
now asks its body, which knows; `Kerbside.World.LookAhead` tests it. (29 December 2026: found because a measuring drive went
some hundred metres down the street and wrote no line about it.)

`KerbsideLookAhead.cpp` now goes by speed and by how long one has kept up the same way (`Going`, at most 8 s):

- **Further:** (4 s + the seconds kept up) of the speed, 450 m at the most. At top speed that is 372 m.
- **Narrower:** from 160 m either side to 70, between 6 and 18 m/s, and only after going on for four seconds. On foot
  it stays as wide as it was.
- **First:** once narrow, the strip is read before the squares to the sides. The ring of 200 m round the player is as
  it was, so nothing that is drawn changes.
- Slowing down, it shortens three times as fast as it grew; round a corner it begins again.
- Rooms behind windows (their ring is 140 m) are asked for four seconds ahead only, never along the strip.

`kerbside.LoadStrip 0` gives the old way back, nothing ahead in a car, to compare within one launch. At the end of each drive the log says how far the
road ahead was in at the least, and how long the car was held for loading ("Kerbside drive:"). `Kerbside.DriveFrom x y yaw`
puts a measuring tour into a car, with nothing in its way.

**Measured, 29 December 2026** (one straight street of 400 m, up to 108 km/h, old, new, new, old in one launch): the car was held
for loading 2.9 and 2.7 s the old way, 1.9 and 0.8 s the new. It does not yet keep up with a car at top speed: all four were
braked before the same line between two squares, some 400 m on, because 300 to 675 models were waiting to be read the whole way
and a square takes about ten seconds to come in. Asking earlier cannot mend that; fewer and larger pieces in a square can. The
drives with the new strip had more frames over 100 ms (62 and 54, against 20 and 30); frame rates differed as much between
two stops at one place, so that may be chance, and is worth watching.

**One store for built models.** The game read its own store of built models (`unreal-ddc/Zen`, 15 GB) while the importers filled
another (`unreal-zen-common`), so every model was built twice. `launch_macos.py` now gives the game the importers' store
where it lies on the same drive.

**Picture sizes by distance were looked at and left alone.** Unreal already holds each picture at the size it is seen at. In the
report of 27 December all pictures took 0.18 to 0.28 GB of 21; the streamed ones needed 29 to 51 MB of the 800 allowed.
