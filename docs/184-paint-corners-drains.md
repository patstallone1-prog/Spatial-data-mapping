# 184. Straight paint, whole corners, drains where the street needs them

2026-12-26. The owner: crosswalks with zigzag edges, messy corners "above all with drains", and whatever else is wrong
with the ground. Status of each part is said at its head; numbers not yet measured are not given.

## 1. The zigzag edges of the paint (Unreal)

*Cause found and fixed in the tools. The finished map is changed by `widen_city.py`.*

The ground takes its paint from two runtime virtual textures, one of colour and one of height. It lays paint where a
height read within 5 cm of it is the paint's. Every batch of tiles imported set the size of the two textures for its own
area, while the volume that holds them stayed that of the first area: 1,500 m square, -2.4 to 36.3 m high. So

- a point of the height texture was 9.16 cm wide (4.58 was meant), wider than the 5 cm the ground reads across. At the
  end of a bar the reads fell short in steps. Worked out: up to 3.3 cm at 9.5 degrees, 5.6 cm at 45 degrees;
- everything outside that square, or above 36 m, had no paint at all.

Now the textures are sized once for the whole city (`ground_setup.fit_volumes`), the height's point is under half the
5 cm read, and a batch of tiles leaves them alone (`tests/test_unreal_ground_layers.py`).

Both textures cost nothing that could be told apart from noise: taken out and put back in one run, the graphics took
58.3 ms without and 59.6 ms with them in one place, 86.3 and 84.3 ms in another (`KerbsidePaint 0|1`).

## 2. One outline for the street (the page, so the website and Unreal)

*Module 19, `docs/street-outline.mjs`. Counted on a flat test ground; the real page and Unreal are still to be seen.*

A corner was what nine builders left: two walks, two kerbs, a square, a closing, strips, and two ramps with their
flares, each ended by its own rule. Where the rules disagreed a wedge of walk stood in the road, the kerb ended a metre
or more short, and the ramps showed their sides. A first try planned each corner from two straight kerb lines. It could
not do a bend, a fork, an island or the waterfront, and left almost half the places as they were; it is gone.

Now one rule makes them all. With everything laid and let down and the ground still flat, about each junction:

1. **The outline.** The roads there, each as wide as its street is drawn along its length, are made one shape. Kerb
   extensions are taken out of it. The shape's edge is the outline. Steps in a street's width up to 1.6 m become a 3 m
   taper, and wrinkles under 12 cm go. A thorn of ground between two roads, with no walk on it, is roadway. (More than
   4 m2 of walk on it is a refuge between a crossing's halves, and stays.)
   Where two roads of one street join, the end of the wider is cut square, and beside a bent or narrower one a wedge of
   walk stood out in the street, or a pocket of road in the walk. The kerb goes straight across (`noSwells`). A mapped
   extension, a footway, a crossing's landing and what one road's own width does are left.
   An extension's ground is walk and has its kerb all round, even where only the street's old kerb was drawn behind it.
2. **The turns.** Every corner of the outline is rounded to 3 m, or tighter where a crossing's pads or a short side
   leave less room. A round never takes more than 3 m off a corner, so a sharp nose is turned tightly, not cut off.
3. **One curve for all.** The gutter is a band inside the outline, the kerb stands on it, the walk is a band behind it as
   deep as the street's walk. So there is no gap between them, whatever the angle.
4. **Ramps** are made anew under each pad, square to the new kerb, and the kerb is pressed down flush there.
5. **The joints.** A piece runs on until the street's own kerb is seen within 10 cm of the outline with walk behind it.
6. **What is missing** along the outline is closed too: a walk with no kerb gets one, and a hole of up to 11 m in a walk
   is filled, unless a lane or a driveway goes in there.
   A missing corner of up to 22 m between two walks that both end at it is laid from those two, to the depth each has.
   Only where walk is missing: where a wide old walk stands in front of the kerb, that walk stays whole.
   Up to 2 m of low ground left between a new walk and the old one behind it is paved too, but never over a lawn.
   The round the data gives a street's end, past where the next street of the same line begins, is no lane.
7. A small island people cross to is paved whole. A larger one is a block like any other.

No walk is made where there was none: a piece needs walk along 30% of it. A place left alone is counted with its reason
(`window.kerbsideStreetCorners()`).

**What it may not take.** Outside its turns the outline is a guess from the streets' widths, so the old ground has a say:

- New walk stands on old roadway only within 3.5 m of a turn's corner. A lane's mouth and the middle of a junction are
  roadway too, though no street's width says so: a piece stops there and the old edge stays. A piece that would still
  lay more than 1 m2 on old roadway is not laid at all.
- Old walk goes only where the outline says road, and at most 3 m out from the new kerb. Where a mapped footway runs on
  it, or an island or a kerb extension is recorded, it stays. (No parklets are recorded in the data.)
- A strip of old walk in front of the outline that is 6 m long or more, runs on past the junction, or is too deep to be
  taken, is a wider walk than the street's width says, and stays whole. Only short scraps about a corner go.
- A piece that would end open in the road, because the next one is not laid, goes back to where there was a walk.
- A turning lane (one lane, one way, no name) has the whole boulevard's width in the data, 10 to 28 m. Its kerb is taken
  from the footway mapped beside it, less half a walk. That is inferred. `docs/turning-lanes.mjs` puts the width right
  once, before anything takes it: what is drawn, the City's cars (its list of the whole area too) and the live server's.
  Five of the thirteen have no measured width and were already drawn one lane wide; there the cars now get that.
- An old walk that ran across a side street's mouth goes whole once both corners there are laid (`mouthStrips`). Before,
  each corner cut its own end off and a slab was left standing in the mouth.
- The road's paint and the old gutter strip end at the new kerb. A crosswalk's stripe that the new walk covers a quarter of
  or more goes whole (`coveredStripes`), so no white stub sticks out beside a corner. Where walk was taken back, the
  gutter that ran along it goes too (`streetGroundCleared`).
- A piece round the end of a narrow island, whose walk stops there, is closed: kerb straight across, square to the island,
  and road in front of it (`closeNose`, docs/street-corners.mjs). Where walk goes on it stays open. This is done as the
  corner is laid, so the plan files stay as they are.
- A post that would stand on a yellow warning pad steps to the walk beside it (`offWarningPad`, module 19).

**The strip before the lots** (`lotStrips`). The walk often ended about a metre short of the paved lot behind it, with
only the low ground 15 cm down between. A gap of 0.25 to 1.5 m is paved up to the lot; a wider one is a yard and stays.

**Worked out ahead.** Working a junction out takes about a tenth of a second, too long for a page with a player in it.
So `docs/street-plans/` holds every junction's plan, one file for each 500 m, and a page loads only those about it. Each
plan keeps the ground it was made from: the roads, their joins, the kerb extensions and the pads about the junction.
Where the page's own lies more than 8 cm from that, it works the junction out for itself. `tools/build_street_plans.mjs` makes the files (its head says how), and
`tests/street_plans.test.mjs` fails when the streets or the rules changed and it was not run again. The page still cuts
the old ground and makes the meshes, in steps with pauses between them; `kerbsideStreetCorners()` tells the longest step
and the time by part (`by`).

A page that builds only a window of the city lacks the streets beyond its edge, so there the ground cannot match. Within 50 m
of the edge the file's plan is taken as it is: it was made from the whole city.

**What the cut costs** (`cutAwaySteps`, `joinConvex` in `docs/street-corners.mjs`). Only triangles on the edge of what is
cleared are cut; one wholly inside goes as it is, and the rest is not touched. A plan's many small rings are joined first
where they stay convex. New walk and kerb are cut fine only where their height bends by more than 3 mm. The meshes are
made a tile at a time: held for the whole city at once they took more memory than an export has.

New corners share their points where place and slope are the same, points the cut leaves unused are dropped, and a plan
that is laid keeps only its line and its turns.

**Order.** The page is one long script, and a step that reads a constant declared further down stops there. That cost a
whole export once. `tools/dev/page_order.mjs` finds such reads (`tests/page_order.test.mjs`).

**Loading.** One page, City mode, the switch off and then on, one run each (2026-12-27): ready after 168 s without the
corners and 163 s with them, heap 3,404 and 3,238 MB. The corners took 0.95 s of work, the longest step 17 ms; the strips
0.22 s and 5 ms.

**Counting.** `tools/dev/edge_audit.py` measures every place where the road's edge turns, along that edge: walk in the
road, pads in the road, kerb missing, low ground behind the kerb, steps. Old and new are held to the same edge, the
page's own (`export_tiles.mjs --street-roads`).
`tools/dev/ground_moved.py` lays the old ground beside the new and lists every patch where walk and road changed hands.
The counts say how clean a corner is; only this says whether it stands where it should. It found an alley's mouth walled
up to a third of its width, which every count had called good.
`tools/dev/corner_audit.py` is the first measure, from two straight kerb lines, and knows only plain corners.

Counted over 44 areas, on flat test ground (2026-12-27; heights and drains are not in it). Not every place can be
measured, and a few more can be with the new corners:

| | before | after |
|---|---|---|
| places measured | 360 | 367 |
| faulty places | 318 | 66 |
| missing kerb | 2,276 m | 85 m |
| low bare ground behind the kerb | 179 m2 | 32 m2 |
| walk standing on road | 96 m2 | 84 m2 |
| steps | 136 m | 82 m |

Most of the walk on road is the wide old walks that stay whole on purpose, and the count calls those places faulty. An
earlier rule had cut them back: that gave 57 faulty places, and left three slabs of walk standing alone in the road.
Road became walk in 75 places (377 m2) and walk became road in 97 (246 m2). The fourteen largest were looked at from above,
that is how the refuge at (-350, 21) was found gone, and put back. Slabs standing alone in the road: 4 before, and now
only that refuge.

Known and left, all older than this work:

- (-1294, -244) and (-353, 850): no corner is laid, because it would stand on more than 1 m2 of old roadway. The old
  corners stay as they were, with 7 to 10 m of kerb missing at each.
- (-1976, -871): a surveyed island with scraps of old walk and kerb on it. A surveyed island is left as it is.
- (-1941, -669): beside the two ramps of the crosswalk about a hand of kerb is missing at each side.
- (-653, -1152): a kerb extension recorded in the data is laid as recorded, though it looks odd there.
- (-967, -948), Fort Mason: a ragged pale rim sticks out under the kerb of the median in the car park. (In a picture of
  2026-12-27 a walker stands on top of it; in an earlier one a walker stood in it to the ankles.)
- (-1060, -835) looking north-east, Fort Mason: the car park's asphalt and the grass run up the foot of the hill in
  spikes, two sheets at different heights with a zigzag edge. The survey grid is 2 m wide, so the 8 m drop at the retaining
  wall is a steep ramp in it, and the lot's asphalt climbs that ramp. It is not the squaring of the lot (`addParkingLot`),
  as was first written here: that adds under 2 m2 on the hill.
  A rule that leaves out car park steeper than 60% was tried on the exported ground and dropped: at (-410, -890) a bluff
  runs through the middle of a mapped lot, and the rule would cut a ragged band across it (260 of the 430 m2 it takes).
- The same place, the hill's foot: pale grey peaks stand between the grass and the car park, where the grass leaves the
  ground bare. They are there with the steep asphalt and without it. Which surface they are is not known yet.
- The same place: grass blades grow through a paved strip beside the retaining wall.
- (-1872, -768), Prado at Avila: a slit about 30 cm wide between two old walks that lie side by side.

**An island's pads** (`padBareIslands`, module 15). A refuge where three crossings met had one pad, on one side: the
first took the only room. An island has a pad at every crossing that ends on it, or none.

## 3. Drains

*`placeDrains` and `drainForm` in `src/smc/waterworks/renderer.mjs`.*

The data's point is a hint, good to a few metres. The rule:

1. A drain belongs to the nearest kerb within 8 m. One in the road with no kerb is not built. A yard's or a lot's drain
   stays where it is mapped.
2. It stands in the gutter against the kerb, where 1.5 m of kerb is whole and straight: no ramp, driveway, crossing,
   tree pit's edge or sign post, and never in a turn of the outline.
3. It may be moved up to 12 m along its kerb. Near a corner both streets' gutters are asked. The nearest place wins,
   with the lower gutter preferred: a metre of fall is worth 8 m of move, 6 m at most.
4. Two on one kerb within 3 m are one.
5. Type: the data's, except that a kerb with no walk behind it for the inlet's box has a flat grate, and an opening on a
   gutter steeper than 5% gets a grate in front of it.
6. The opening lies on the kerb's leaning face, a centimetre proud. (It was a black box standing 14 cm out in the
   gutter.) The kerb runs on unbroken over it.
7. With no such place within 12 m, none is built.

A tree pit is known here only through the kerb it touches; pits are set back from the kerb, so a drain's box beside one
is not checked against it.

## 4. The rest of the ground

`tools/unreal/export_tiles.mjs --ground-shapes <dir>` writes the ground's shapes alone, small enough for the whole city.
`tools/dev/ground_sweep.py` looks for holes, surfaces that flicker and ground that sticks up.

## 5. Memory (Unreal)

*Growth stopped, measured once. The stops that clearing makes are not yet gone: the change for them is not yet run.*

The city grew from 20.5 to 30.4 GB over a round of its areas. The engine clears no memory while files are being read,
and here something is nearly always being read, so 70 areas stood in memory with 17 in the city. Now
`gc.PerformGCWhileAsyncLoading=1` lets it, and `install_runtime.py` sets the two settings beside it. Over five jumps the
memory went from 21.2 to 21.9 GB. What is freed stays with the program and is used again: it stops growing, it does not
shrink.

The cost: an area left for good is read again when one comes back. The last jump of that run, back to the start, took
longer than the ten minutes the walker waits for its ground, and so it was not measured there.

Clearing runs in slices of a few milliseconds. But the editor builds a light shape for each mesh it sees for the first
time, up to half a minute long, and five times a frame of clearing stood still (0.5 to 6.7 s) until one was done. That
it waits for the shape is inferred from those five. `UKerbsideFramePace::ClearWhenQuiet` holds clearing while any is
being built, for three minutes at most. A packaged game builds none.

`KerbsideKept [gc]` in the console tells what is held, by kind and by how far off it is.
